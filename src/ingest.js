// ingest.js — 採用パイプラインの核: 決まりの札→取得→加工→raw/ready/thumb→.meta.json→DB→index→credits。
// 出典を失わない・失敗時にmetaだけ欠落させない を守る。
// 保存する前に必ず決まりの札（src/policies/）を見る。保存してよくない元（リンクのみ・見るだけ・札から決まらない元・
// AI エージェントからの自動の取得が保留の元）は、落とさず・書かず、出典と札だけを返す。
// 見込みでは保存しない：保存が札から決まらない元は、素材のライセンスを確かめた記録（confirm）がある時だけ保存する。
// ここでの承認（approved）は「手元の作業に使える」印。公開してよいかは、書き出しの門（store.js の exportAsset）が別に見る。
import fs from "node:fs";
import path from "node:path";
import cfg from "../config.json" with { type: "json" };
import { ensureTree, assetPaths, DIRS, categoriesFor } from "./paths.js";
import { normalizeKind, KIND_PREFIX, guessExt, readyExt, processAsset } from "./kinds.js";
import { evaluateLicense } from "./license.js";
import { generateUiSvg, isAnimType } from "./svggen.js";
import { writeMeta, rebuildIndex, rebuildCredits, findBySource } from "./catalog.js";
import * as db from "./db.js";
import { UA_HEADERS } from "./useragent.js";
import { storageDecision, linkOnlyResult, creditText, policyFor } from "./policies/index.js";

const appName = () => cfg.appName || "background-forge";

const today = () => new Date().toISOString().slice(0, 10);
const nowIso = () => new Date().toISOString();

// 説明文 -> ファイル名用スラグ（英数と_のみ、短く）。
function slugify(s = "") {
  return String(s).toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "").slice(0, 48) || "bg";
}

// asset_id = {prefix}_{description}__{source}__{source_asset_id}
// prefix は kind 別（image=bg / motion=mo / audio=au / ui=ui）。
export function makeAssetId(description, source, sourceAssetId, kind = "image") {
  const pre = KIND_PREFIX[normalizeKind(kind)];
  return `${pre}_${slugify(description)}__${source}__${slugify(String(sourceAssetId))}`;
}

// download: buffer と content-type を返す（拡張子判定に使う）。
async function download(url) {
  const res = await fetch(url, { headers: UA_HEADERS });
  if (!res.ok) throw new Error(`download ${res.status} ${url}`.slice(0, 160));
  return { buf: Buffer.from(await res.arrayBuffer()), mime: res.headers.get("content-type") || "" };
}

// kind ごとの既定カテゴリ（推定に失敗した時の落とし所）。
const FALLBACK_CATEGORY = {
  image: "special/abstract", motion: "effect/particle", audio: "se/click", ui: "icon/action",
};

function validCategory(c, kind) {
  const k = normalizeKind(kind);
  return categoriesFor(k).includes(c) ? c : FALLBACK_CATEGORY[k];
}

// buffer から採用パイプラインを回す共通核（外部取得・手動登録の両方が使う）。
// candidate: { source, source_asset_id, source_url, author, license_raw, license_url, title, kind?, ... }
// opts: { kind, category, tags, display_name, notes }
// extra: { mime, thumbBuf }  … 拡張子判定と動画サムネ用（外部取得時のみ渡す）
export async function adoptFromBuffer(buf, candidate, opts = {}, extra = {}) {
  const source = candidate.source;
  const srcId = candidate.source_asset_id;
  // 決まりの札：札があって「保存してよい」でない元は、手で渡されたファイルでも保存しない。
  // （札の無い手元の素材＝登録する人の責任、は通す。外から落とす道は adopt() が先に見ている。）
  const decision = storageDecision(source, { external: false });
  if (!decision.store) throw new Error(decision.reason);
  ensureTree();
  if (isRejected(source, srcId)) throw new Error("この素材は rejected 記録済み（再取得しない）");

  const kind = normalizeKind(opts.kind || candidate.kind);

  // 表示名は日本語可。ファイル名スラグは英語寄りの素材タイトルから作る（display_nameが日本語だと空スラグになるため）。
  const displayName = opts.display_name || candidate.title || "background";
  const idBase = opts.slug || candidate.title || opts.display_name || "background";
  const assetId = makeAssetId(idBase, source, srcId, kind);
  const category = validCategory(opts.category, kind);

  // 拡張子: image は従来通り jpg へ正規化。それ以外は原本の形式を保つ。
  const srcExt = guessExt(kind, { url: candidate.download_url || "", mime: extra.mime || "", filename: candidate.filename || "" });
  const ext = readyExt(kind, srcExt);
  const P = assetPaths(assetId, category, ext, kind, srcExt);

  // 1) raw 保存 + 2) kind 別の加工（image=16:9加工 / motion,audio,ui=原本のまま）
  fs.mkdirSync(path.dirname(P.ready), { recursive: true });
  const proc = await processAsset(kind, buf, P, cfg, extra.thumbBuf || null);

  // 3) ライセンス判定
  const lic = evaluateLicense(source, candidate.license_raw);

  // 個人モード(既定): 採用した時点で approved。出典は常に記録済みなので「出典が分かる＝止めない」。
  // rejected ライセンスだけは自動承認しない。配布モード(curated/autoApprove:false)では needs_review で止め、人間が承認。
  const autoApprove = cfg.autoApprove !== false && (cfg.mode || "personal") !== "curated";
  const canAuto = autoApprove && lic.license_status !== "rejected";
  const approval = canAuto ? "approved" : "needs_review";

  // 4) metadata 構築（人物/ロゴ/透かしは記録用。個人モードでは承認を止めない）
  const meta = {
    asset_id: assetId,
    kind,
    display_name: displayName,
    source,
    source_asset_id: String(srcId),
    source_url: candidate.source_url || "",
    author: candidate.author || "",
    author_url: candidate.author_url || "",
    license: lic.license,
    license_url: candidate.license_url || "",
    // そのまま貼れるクレジットの一行（札の型から作る）と、どの札で取り込んだか。
    credit_text: creditText({ ...candidate, title: candidate.title || displayName, license: lic.license }, { appName: appName() }),
    policy_id: policyFor(source)?.id || "",
    license_status: lic.license_status,
    credit_required: lic.credit_required,
    credit_recommended: lic.credit_recommended,
    commercial_use: lic.commercial_use,
    redistribution_allowed: lic.redistribution_allowed,
    downloaded_at: today(),
    scene_category: category,
    tags: opts.tags || [],
    people_checked: false, people_detected: false,
    logo_checked: false, logo_detected: false,
    watermark_checked: false, watermark_detected: false,
    // approved＝手元の作業に使える（取り込みの承認）。公開・配布してよい印ではない（書き出しの門が、公開先ごとに見る）。
    approval_status: approval,
    approved_by: canAuto ? "auto(personal)" : "",
    // どの入口から取ったか（mcp＝AI エージェント／cli・rest＝人が操作する口／manual＝手元のファイルの登録）と、確認の記録。
    acquired_via: String(extra.via || ""),
    confirmations: extra.confirmation ? [extra.confirmation] : [],
    raw_path: P.rawRel, ready_path: P.readyRel,
    // サムネ: image/motion は生成物、ui は ready 自体、audio は無し（UIがアイコン表示で代替）。
    thumb_path: proc.thumbIsReady ? P.readyRel : proc.thumbMade ? P.thumbRel : "",
    file_ext: ext,
    // 素材の実測値（APIが返す時だけ入る。ffmpeg等は使わない）
    width: candidate.width || null,
    height: candidate.height || null,
    duration: candidate.duration || null,
    notes: opts.notes || "",
    created_at: nowIso(), updated_at: nowIso(),
  };

  // 5) 先に .meta.json（真実）→ DB → カタログ。meta欠落を防ぐため順序固定。
  writeMeta(P.meta, meta);
  db.upsertAsset(meta);
  // 一括取り込み（パック）では1点ごとの再生成をやめ、終わってから1回だけ作り直す。
  // 毎回やると全 .meta.json を読み直すので、100点の取り込みで O(n^2) になり固まる。
  if (!opts.deferCatalog) {
    rebuildIndex();
    rebuildCredits();
  }
  return meta;
}

// 外部候補を採用（決まりの札 → download → 共通核）。
// candidate は download_url を持つ。
// 戻り: 保存した時は meta。保存しない元の時は { stored:false, mode, reason, url, credit_text, policy, ... }
//       （ファイルも台帳も書かない。呼ぶ側は stored === false を見て分ける）。
// opts.actor   … "agent"（既定）＝AI エージェントが自動で呼んでいる／"human"＝人が自分で操作している
// opts.confirm … 確認の記録 { by, basis, role }。保存が札から決まらない元は、これが無ければ保存しない
// opts.via     … 入口の名前（mcp / cli / rest）。台帳に残す
export async function adopt(candidate, opts = {}) {
  if (!candidate || !candidate.source) throw new Error("candidate（search_external の結果の 1 件）が要ります");
  const decision = storageDecision(candidate.source, {
    external: true, license: candidate.license_raw || "", actor: opts.actor === "human" ? "human" : "agent", confirm: opts.confirm || null,
  });
  if (!decision.store) {
    const out = linkOnlyResult(candidate, decision, { appName: appName() });
    // 「リンクで使う」と決めた事を、提供元が求めるなら知らせる（Unsplash の download_location）。失敗しても返す。
    if (decision.mode === "link_only") {
      try {
        const { reportUse } = await import("./sources/index.js");
        out.usage_reported = await reportUse(candidate);
      } catch { out.usage_reported = false; }
    }
    return out;
  }
  // 重複検知: 同じ素材を別クエリで再採用しない（ダウンロード前に弾く）。
  const dup = findBySource(candidate.source, candidate.source_asset_id);
  if (dup) return { ...dup, duplicate: true };
  const { buf, mime } = await download(candidate.download_url);
  // 動画は本体からサムネを作れないので、API が返す静止画URLを取りに行く（ffmpeg 不要）。
  let thumbBuf = null;
  const kind = normalizeKind(opts.kind || candidate.kind);
  if (kind === "motion" && candidate.thumbnail_url) {
    try { thumbBuf = (await download(candidate.thumbnail_url)).buf; } catch { /* サムネ失敗は致命でない */ }
  }
  const confirmation = decision.confirmation
    ? { step: "ingest", mode: decision.mode, ...decision.confirmation, via: String(opts.via || ""), at: nowIso() } : null;
  return adoptFromBuffer(buf, candidate, opts, { mime, thumbBuf, via: opts.via || "api", confirmation });
}

// 手動登録（ローカル素材を buffer で受けて採用）。source は "manual" 既定。
// info: { source_asset_id?, source_url?, author?, author_url?, license_raw?, license_url?, title?, filename?, mime? }
export async function adoptManual(buf, info = {}, opts = {}) {
  const candidate = {
    source: info.source || "manual",
    source_asset_id: info.source_asset_id || `local_${Date.now()}`,
    source_url: info.source_url || "",
    author: info.author || "",
    author_url: info.author_url || "",
    license_raw: info.license_raw || "",
    license_url: info.license_url || "",
    title: info.title || opts.display_name || "manual asset",
    filename: info.filename || "",
    duration: info.duration || null,
  };
  return adoptFromBuffer(buf, candidate, opts, { mime: info.mime || "", via: "manual" });
}

// 生成して採用（UI素材）。フレーム/ボタン/パネル/区切り線は素材サイトに落ちていないので、
// パラメータから SVG を作ってそのまま台帳に載せる。出典は自作(generated)として記録する。
// type: button/frame/panel/divider, params: svggen のオプション
export async function adoptGenerated(type, params = {}, opts = {}) {
  const svg = generateUiSvg(type, params);
  const info = {
    source: "generated",
    source_asset_id: `${type}_${Date.now()}`,
    source_url: "generated://backgroundforge/svggen",
    author: "BackgroundForge (自作)",
    license_raw: "CC0",
    title: opts.slug || `${type} ${params.text || ""}`.trim(),
    filename: "x.svg",
  };
  // 種別ごとの既定カテゴリ。動く部品（spinner等）は ui の effect 配下へ。
  const DEFAULT_CAT = {
    button: "button/primary", frame: "frame/border", panel: "panel/dialog", divider: "divider/line",
  };
  const category = opts.category || DEFAULT_CAT[type] || (isAnimType(type) ? `effect/${type}` : "icon/action");
  return adoptManual(Buffer.from(svg, "utf8"), info, {
    ...opts,
    kind: "ui",
    category,
    tags: [...new Set([...(opts.tags || []), ...(isAnimType(type) ? ["animated"] : [])])],
    notes: opts.notes || `svggen: ${JSON.stringify(params)}`,
  });
}

// ── 不採用の台帳（ファイル真実）。SQLite未導入でも再取得防止が効くように JSON で持つ。 ──
const rejectedFile = () => path.join(DIRS.rejected, "rejected.json");

function loadRejected() {
  try { return JSON.parse(fs.readFileSync(rejectedFile(), "utf8")); } catch { return []; }
}

export function isRejected(source, sourceAssetId) {
  if (db.isRejected(source, sourceAssetId)) return true; // DBがあれば併用
  return loadRejected().some((r) => r.source === source && r.source_asset_id === String(sourceAssetId));
}

// 不採用: 再取得防止に記録（JSON台帳＋人間可読log＋DB）。
export function reject(candidate, reason = "") {
  db.recordReject({ source: candidate.source, source_asset_id: candidate.source_asset_id, source_url: candidate.source_url, reason });
  const list = loadRejected();
  if (!list.some((r) => r.source === candidate.source && r.source_asset_id === String(candidate.source_asset_id))) {
    list.push({ source: candidate.source, source_asset_id: String(candidate.source_asset_id), source_url: candidate.source_url || "", reason, rejected_at: nowIso() });
    fs.writeFileSync(rejectedFile(), JSON.stringify(list, null, 2));
  }
  const line = `${nowIso()}\t${candidate.source}\t${candidate.source_asset_id}\t${candidate.source_url || ""}\t${reason}\n`;
  fs.appendFileSync(path.join(DIRS.rejected, "rejected.log"), line);
  return { ok: true };
}
