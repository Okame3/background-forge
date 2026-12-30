// http.js — REST 配線。server.js から createServer に渡すハンドラ。ロジックは store/ingest/sources に委譲。
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./paths.js";
import * as store from "./store.js";
import { adopt, adoptManual, adoptGenerated, reject } from "./ingest.js";
import { generateUiSvg, UI_GEN_TYPES } from "./svggen.js";
import { searchSource, SOURCE_NAMES, sourceStatus } from "./sources/index.js";
import { KINDS, KIND_LABEL } from "./kinds.js";
import { keyStatus, saveKey, verifyKey } from "./keys.js";
import { allStatus } from "./ratelimit.js";
import { PACKS, importPack } from "./packs.js";
import { stageKit } from "./uikit.js";
import { POLICIES, policyFor, judgeUse } from "./policies/index.js";

// パックごとの取り込み済み点数。台帳の走査は1回だけにする（パック数ぶん繰り返すと遅い）。
function importedCounts() {
  const counts = {};
  for (const m of store.searchAssets({ source: "kenney" })) {
    const id = String(m.source_asset_id || "").split("/")[0];
    if (id) counts[id] = (counts[id] || 0) + 1;
  }
  return counts;
}
import { inferCategoryTags } from "./infer.js";

// 入口での申告の読み方：actor は "human" と書かれた時だけ人、ほかは全部 AI エージェント。確認の記録の role も同じ。
const humanOr = (v) => (v === "human" ? "human" : "agent");
const confirmOf = (c) => (c && typeof c === "object" ? { by: c.by, basis: c.basis, role: humanOr(c.role) } : null);

const readBody = (req) => new Promise((r) => { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => r(b)); });
const json = (res, o, code = 200) => { const b = Buffer.from(JSON.stringify(o), "utf8"); res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Content-Length": b.length }); res.end(b); };
const err = (res, e, code = 400) => json(res, { ok: false, error: e.message || String(e) }, code);

const MIME = {
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp",
  // 動的素材
  ".gif": "image/gif", ".apng": "image/apng", ".webm": "video/webm", ".mp4": "video/mp4",
  // 音素材
  ".mp3": "audio/mpeg", ".ogg": "audio/ogg", ".wav": "audio/wav", ".m4a": "audio/mp4", ".flac": "audio/flac",
  // UI素材
  ".svg": "image/svg+xml", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8",
};

// background_assets 配下のファイルだけ配信（パストラバーサル遮断）。
// 音/動画は <audio>/<video> のシーク要求に応えるため Range に対応する。
function serveImage(res, rel, range = "") {
  const abs = path.resolve(ROOT, rel);
  // 区切りまで見る（見ないと、名前の頭が同じ隣のフォルダも通ってしまう）
  if (!abs.startsWith(path.resolve(ROOT) + path.sep)) { res.writeHead(403); return res.end("forbidden"); }
  if (!fs.statSync(abs, { throwIfNoEntry: false })?.isFile()) { res.writeHead(404); return res.end("not found"); }
  const type = MIME[path.extname(abs).toLowerCase()] || "application/octet-stream";
  const size = fs.statSync(abs).size;
  const m = /^bytes=(\d*)-(\d*)$/.exec(range || "");
  if (m) {
    const start = m[1] ? parseInt(m[1], 10) : 0;
    const end = m[2] ? parseInt(m[2], 10) : size - 1;
    if (start >= size || end >= size || start > end) {
      res.writeHead(416, { "Content-Range": `bytes */${size}` });
      return res.end();
    }
    res.writeHead(206, {
      "Content-Type": type, "Content-Length": end - start + 1,
      "Content-Range": `bytes ${start}-${end}/${size}`, "Accept-Ranges": "bytes", "Cache-Control": "no-cache",
    });
    // 読み始めてからの失敗は、受け手が居ないとサーバーごと落ちる
    return fs.createReadStream(abs, { start, end }).on("error", () => res.destroy()).pipe(res);
  }
  const buf = fs.readFileSync(abs);
  res.writeHead(200, { "Content-Type": type, "Content-Length": buf.length, "Accept-Ranges": "bytes", "Cache-Control": "no-cache" });
  res.end(buf);
}

// 戻り値 true = このモジュールが処理した。false = 未処理（server.js が PAGE 等を返す）。
export async function handleApi(req, res, u) {
  const p = u.pathname;
  try {
    if (p === "/img") { return serveImage(res, u.searchParams.get("path") || "", req.headers.range || ""), true; }

    if (p === "/api/assets/search" && req.method === "GET") {
      const f = Object.fromEntries(u.searchParams.entries());
      return json(res, { ok: true, assets: store.searchAssets(f) }), true;
    }
    // kind 省略時は従来通り全カテゴリの配列を返す（後方互換）。by_kind は追加情報。
    if (p === "/api/categories") return json(res, { ok: true, categories: store.categories(u.searchParams.get("kind") || ""), by_kind: store.categoriesByKind() }), true;
    if (p === "/api/kinds") return json(res, { ok: true, kinds: KINDS.map((k) => ({ kind: k, label: KIND_LABEL[k] })) }), true;
    // APIキー: 一覧/保存/疎通確認。値そのものは返さない（filled と文字数のみ）。
    // 各サービスの利用上限と残り回数
    if (p === "/api/limits") return json(res, { ok: true, limits: allStatus() }), true;
    // 用途の判断の口：この取り込み元の素材を、こう使ってよいか（根拠・断り・確かめた日・元の字つき）
    if (p === "/api/policies/judge" && req.method === "GET") {
      const q = (k) => u.searchParams.get(k) || "";
      return json(res, { ok: true, judgement: judgeUse(q("source"), q("use"), {
        license: q("license"), method: q("method"), acquisition: q("acquisition"), destination: q("destination"),
        commercial: q("commercial") === "true" ? true : q("commercial") === "false" ? false : undefined }) }), true;
    }
    // 決まりの札（取り込み元ごとの、保存してよいか・クレジットの型・商用・AI 利用・再配布・出典 URL・確かめた日）
    if (p === "/api/policies" && req.method === "GET") {
      const s = u.searchParams.get("source") || "";
      return json(res, s ? { ok: true, policy: policyFor(s) } : { ok: true, policies: POLICIES }), true;
    }
    // 画面が自分の素材庫から舞台（背景・光・音・配色）を組むための一式
    if (p === "/api/ui/stage") return json(res, { ok: true, ...(await stageKit(u.searchParams.get("asset_id") || "")) }), true;
    // CC0素材パックの取り込み（検索APIを持たない提供元から、決まったパックだけを取る口）
    if (p === "/api/packs" && req.method === "GET") {
      const counts = importedCounts();
      return json(res, { ok: true, packs: PACKS.map((k) => ({ ...k, imported: counts[k.id] || 0 })) }), true;
    }
    if (p === "/api/packs/import" && req.method === "POST") {
      const b = JSON.parse(await readBody(req) || "{}");
      const r = await importPack(b.id, { limit: b.limit || 0 });
      return json(res, { ok: true, result: r }), true;
    }
    if (p === "/api/keys" && req.method === "GET") return json(res, { ok: true, keys: keyStatus(), limits: allStatus() }), true;
    if (p === "/api/keys" && req.method === "POST") {
      const b = JSON.parse(await readBody(req) || "{}");
      const saved = saveKey(b.env, b.value);
      const verified = b.verify === false ? null : await verifyKey(b.env);
      return json(res, { ok: true, saved, verified, keys: keyStatus() }), true;
    }
    if (p === "/api/keys/verify" && req.method === "POST") {
      const b = JSON.parse(await readBody(req) || "{}");
      return json(res, { ok: true, verified: await verifyKey(b.env) }), true;
    }
    if (p === "/api/tags") return json(res, { ok: true, tags: store.tags() }), true;
    if (p === "/api/sources") return json(res, { ok: true, sources: sourceStatus(u.searchParams.get("kind") || "") }), true;
    if (p === "/api/infer") return json(res, { ok: true, ...inferCategoryTags(u.searchParams.get("text") || "", u.searchParams.get("kind") || "") }), true;
    if (p === "/api/credits" && req.method === "GET") return json(res, { ok: true, credits: store.credits(u.searchParams.get("asset_id") || "") }), true;

    if (p === "/api/search/external" && req.method === "POST") {
      const b = JSON.parse(await readBody(req) || "{}");
      // actor:"human" は、人が画面を自分で操作している、という申告。無ければ AI エージェントの呼び出しとして扱う
      // （エージェントからの自動の取得が保留の元は、検索しない）。
      try {
        const r = await searchSource(b.source, b.query, { perPage: b.perPage || 20, page: b.page || 1, kind: b.kind || "", transparent: !!b.transparent, length: b.length || "", actor: humanOr(b.actor) });
        return json(res, { ok: true, ...r }), true;
      } catch (e) {
        if (e.code === "agent_pending" || e.code === "agent_forbidden") return json(res, { ok: false, blocked: true, mode: e.code, error: e.message }, 403), true;
        throw e;
      }
    }
    if (p === "/api/assets/adopt" && req.method === "POST") {
      const b = JSON.parse(await readBody(req) || "{}");
      const r = await adopt(b.candidate, { ...(b.opts || {}), actor: humanOr(b.actor), confirm: confirmOf(b.confirm), via: "rest" });
      // 決まりの札で保存できない元（リンクのみ等）は、保存せずに URL と出典を返す。
      if (r && r.stored === false) return json(res, { ok: true, stored: false, link: r }), true;
      return json(res, { ok: true, stored: true, asset: r }), true;
    }
    if (p === "/api/assets/register" && req.method === "POST") {
      const b = JSON.parse(await readBody(req) || "{}");
      const base64 = String(b.image || "").replace(/^data:[^;]+;base64,/, "");
      if (!base64) throw new Error("画像データが無い");
      const buf = Buffer.from(base64, "base64");
      const meta = await adoptManual(buf, b.info || {}, b.opts || {});
      return json(res, { ok: true, asset: meta }), true;
    }
    // UI素材の生成採用（フレーム/ボタン/パネル/区切り線）。外部に検索APIが無い領域の供給源。
    if (p === "/api/assets/generate" && req.method === "POST") {
      const b = JSON.parse(await readBody(req) || "{}");
      const meta = await adoptGenerated(b.type || "button", b.params || {}, b.opts || {});
      return json(res, { ok: true, asset: meta }), true;
    }
    // 生成プレビュー（採用せずに SVG だけ返す）
    if (p === "/api/ui/preview" && req.method === "POST") {
      const b = JSON.parse(await readBody(req) || "{}");
      return json(res, { ok: true, svg: generateUiSvg(b.type || "button", b.params || {}) }), true;
    }
    if (p === "/api/assets/reject" && req.method === "POST") {
      const b = JSON.parse(await readBody(req) || "{}");
      reject(b.candidate, b.reason || "manual");
      return json(res, { ok: true }), true;
    }

    // /api/assets/:id/...  および /api/assets/:id
    const m = p.match(/^\/api\/assets\/([^/]+)(?:\/(\w+))?$/);
    if (m) {
      const id = decodeURIComponent(m[1]);
      const action = m[2];
      if (!action && req.method === "GET") { const a = store.getAsset(id); return a ? json(res, { ok: true, asset: a }) : err(res, new Error("not found"), 404), true; }
      if (action === "update" && req.method === "POST") { const b = JSON.parse(await readBody(req) || "{}"); return json(res, { ok: true, asset: store.updateAsset(id, b) }), true; }
      if (action === "approve" && req.method === "POST") { const r = store.approveAsset(id); return json(res, { ...r }), true; }
      if (action === "unapprove" && req.method === "POST") { return json(res, { ok: true, asset: store.unapproveAsset(id) }), true; }
      if (action === "export" && req.method === "POST") {
        const b = JSON.parse(await readBody(req) || "{}");
        try {
          return json(res, { ok: true, export: store.exportAsset(id, { ...b, confirm: confirmOf(b.confirm), via: "rest" }) }), true;
        } catch (e) {
          // 書き出しの門で止まった：書き出していない。訳・未確認の一覧・進め方を返す。
          if (e instanceof store.ExportBlocked) return json(res, { ok: false, error: e.message, gate: e.gate }, 409), true;
          throw e;
        }
      }
      if (action === "delete" && req.method === "POST") { return json(res, store.deleteAsset(id)), true; }
    }
    return false;
  } catch (e) { return err(res, e), true; }
}
