// 書き出しの門の試験：取り込みの承認（approved＝手元の作業に使える）が、公開用の書き出しを素通りしない事。
// 外へは出ない・npm の依存を読まない（画像の加工は通らない道だけ試す）。作り物の名前・URL は全部ダミー。
// 素材の置き場と書き出し先は OS の一時フォルダ（後片付けはしない）。
// 実行: node --test tests/export-gate.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "bgf-test-export-"));
const OUT = fs.mkdtempSync(path.join(os.tmpdir(), "bgf-test-export-out-"));
process.env.BACKGROUNDFORGE_ASSETS_DIR = TMP;
globalThis.fetch = async () => { throw new Error("この試験は外へ出ない"); };

const { adoptManual } = await import("../src/ingest.js");
const { exportAsset, ExportBlocked, getAsset } = await import("../src/store.js");
const { exportDecision } = await import("../src/policies/index.js");

const AGENT = { by: "dummy-agent", basis: "ダミーの元ページを開いて、ライセンスの表示を見た", role: "agent" };
const HUMAN = { by: "dummy person", basis: "ダミーの規約のページと元ページを人が読んだ", role: "human" };
const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="#888"/></svg>', "utf8");
let n = 0;
const register = (source, license_raw) => adoptManual(svg, {
  source, source_asset_id: `dummy_export_${++n}`, title: `dummy export ${n}`, filename: "dummy.svg",
  author: "Dummy Author", source_url: "https://example.invalid/works/dummy-export", license_raw,
}, { kind: "ui", category: "icon/action" });
const blocked = (fn) => { try { fn(); } catch (e) { assert.ok(e instanceof ExportBlocked, e.message); return e.gate; } assert.fail("書き出しが止まらなかった"); };
const files = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir) : []);

test("公開先を言わない書き出しは、承認済み（approved）でも止まる", async () => {
  const m = await register("pexels", "");
  assert.equal(m.approval_status, "approved", "個人モードでは、取り込みの承認は通る");
  const dir = path.join(OUT, "a");
  const g = blocked(() => exportAsset(m.asset_id, { target_dir: dir }));
  assert.equal(g.mode, "destination_missing");
  assert.match(g.reason, /公開してよい印ではありません/);
  assert.deepEqual(files(dir), [], "何も書き出していない");
});

test("Pexels の素材：手元と、作品への組み込みは書き出せる。素材のまま配る公開先（Standalone）は、確認の記録があっても書き出さない", async () => {
  const m = await register("pexels", "");
  const p = exportAsset(m.asset_id, { target_dir: path.join(OUT, "b1"), destination: "personal" });
  assert.equal(p.gate_mode, "personal");
  const w = exportAsset(m.asset_id, { target_dir: path.join(OUT, "b2"), destination: "work" });
  assert.equal(w.gate_mode, "cleared");
  assert.equal(w.destination, "work");
  assert.ok(fs.existsSync(w.exported_path));
  assert.match(fs.readFileSync(path.join(OUT, "b2", "credits.md"), "utf8"), /Pexels/, "提供元の表示義務が credits.md に入る");

  const dir = path.join(OUT, "b3");
  for (const confirm of [null, AGENT, HUMAN]) {
    const g = blocked(() => exportAsset(m.asset_id, { target_dir: dir, destination: "standalone", confirm }));
    assert.equal(g.mode, "forbidden");
    assert.match(g.reason, /Standalone/);
  }
  assert.deepEqual(files(dir), []);
});

test("NC の素材（個人モードで approved）：公開用の書き出しは素通りしない＝商用は禁止・商用かを言わなければ止まる・非商用でも元ページの確かめが要る", async () => {
  const m = await register("openverse", "by-nc-4.0");
  assert.equal(m.license_status, "needs_review");
  assert.equal(m.approval_status, "approved", "個人モードでは approved になる（手元の作業用）");
  const dir = path.join(OUT, "c");
  // 手元だけなら出せる
  assert.equal(exportAsset(m.asset_id, { target_dir: path.join(OUT, "c0"), destination: "personal" }).gate_mode, "personal");
  // 公開：商用は、人の確認の記録があっても禁止
  assert.equal(blocked(() => exportAsset(m.asset_id, { target_dir: dir, destination: "work", commercial: true, confirm: HUMAN })).mode, "forbidden");
  // 公開：商用かを言わなければ止まる（確認の記録では埋まらない＝条件を渡す）
  const g1 = blocked(() => exportAsset(m.asset_id, { target_dir: dir, destination: "work", confirm: HUMAN }));
  assert.equal(g1.mode, "needs_confirmation");
  assert.deepEqual(g1.unconfirmed.map((x) => x.code), ["commercial_missing"]);
  // 公開・非商用：ライセンスの表示を元ページで確かめるまで止まる
  const g2 = blocked(() => exportAsset(m.asset_id, { target_dir: dir, destination: "work", commercial: false }));
  assert.equal(g2.mode, "needs_confirmation");
  assert.deepEqual(g2.unconfirmed.map((x) => [x.code, x.who]), [["asset_license_unverified", "caller"]]);
  assert.deepEqual(files(dir), [], "ここまで、何も書き出していない");
  // 確かめた記録（呼んだ側）があれば出せる。誰が・何を根拠に、が書き出しの記録と台帳に残る
  const rec = exportAsset(m.asset_id, { target_dir: dir, destination: "work", commercial: false, confirm: AGENT, via: "mcp" });
  assert.equal(rec.gate_mode, "confirmed");
  assert.equal(rec.confirmation.by, "dummy-agent");
  assert.deepEqual(rec.confirmed_items, ["asset_license_unverified"]);
  assert.ok(rec.cautions.some((c) => c.includes("クレジット")));
  const log = JSON.parse(fs.readFileSync(path.join(TMP, "_metadata", "export_log.json"), "utf8"));
  assert.equal(log.at(-1).destination, "work");
  assert.equal(log.at(-1).confirmation.role, "agent");
  const saved = getAsset(m.asset_id);
  assert.equal(saved.confirmations.at(-1).step, "export");
  assert.equal(saved.confirmations.at(-1).via, "mcp");
});

test("人が確かめる事（SA の継承・札の無い元・手で登録した素材）は、AI の確認の記録では通らない。人の確認の記録で通る", async () => {
  for (const [source, license] of [["dummy_own_shelf", "CC0"], ["manual", "CC0"]]) {
    const m = await register(source, license);
    const dir = path.join(OUT, `d_${source}`);
    const g = blocked(() => exportAsset(m.asset_id, { target_dir: dir, destination: "work", commercial: false, confirm: AGENT }));
    assert.equal(g.mode, "needs_confirmation", source);
    assert.ok(g.unconfirmed.every((x) => x.who === "human"), source);
    assert.deepEqual(files(dir), []);
    const rec = exportAsset(m.asset_id, { target_dir: dir, destination: "work", commercial: false, confirm: HUMAN });
    assert.equal(rec.gate_mode, "confirmed", source);
    assert.equal(rec.confirmation.role, "human");
  }
});

test("書き出しの門の判定（台帳の形だけで見る）：背景画像は「切る」で見る／ND・SA は人へ／素材のまま配るのは再配布として見る", () => {
  const meta = (o) => ({ asset_id: "bg_dummy", kind: "image", source: "openverse", license: "by-4.0", acquired_via: "rest", ...o });
  // 背景画像は 16:9 に切ってあるので、公開は edit_basic（プログラムで）として見る
  const by = exportDecision(meta(), { destination: "work", commercial: false });
  assert.equal(by.use, "edit_basic");
  assert.equal(by.ok, false);
  assert.deepEqual(by.unconfirmed.map((x) => x.code), ["asset_license_unverified"]);
  assert.equal(exportDecision(meta(), { destination: "work", commercial: false, confirm: AGENT }).ok, true);
  // ND の画像を切った物：境目＝人が確かめる（AI の確認では通らない）
  const nd = exportDecision(meta({ license: "by-nd-4.0" }), { destination: "work", commercial: false, confirm: AGENT });
  assert.equal(nd.ok, false);
  assert.deepEqual(nd.unconfirmed.map((x) => [x.code, x.who]), [["nd_boundary", "human"]]);
  // SA の画像を切った物：同じライセンスを付けられるか＝人が確かめる
  const sa = exportDecision(meta({ source: "wikimedia", license: "CC BY-SA 4.0" }), { destination: "work", commercial: false, confirm: AGENT });
  assert.equal(sa.ok, false);
  assert.ok(sa.unconfirmed.some((x) => x.code === "share_alike"));
  assert.equal(exportDecision(meta({ source: "wikimedia", license: "CC BY-SA 4.0" }), { destination: "work", commercial: false, confirm: HUMAN }).ok, true);
  // 素材のまま配る：禁止の元は、どの記録でも通らない。CC0 のパックと自作は通る
  for (const source of ["pexels", "pixabay", "soundeffect_lab", "maou"]) {
    const d = exportDecision({ kind: "audio", source, license: "" }, { destination: "standalone", confirm: HUMAN });
    assert.equal(d.mode, "forbidden", source);
    assert.equal(d.use, "redistribute_raw");
  }
  assert.equal(exportDecision({ kind: "ui", source: "kenney", license: "CC0", redistribution_allowed: true }, { destination: "standalone" }).mode, "cleared");
  assert.equal(exportDecision({ kind: "ui", source: "generated", license: "CC0", redistribution_allowed: true }, { destination: "standalone" }).mode, "cleared");
  // 台帳が「再配布不可」と記している素材は、札が許していても、人が確かめるまで素材のまま配らない
  const led = exportDecision({ kind: "ui", source: "kenney", license: "CC0", redistribution_allowed: false }, { destination: "standalone", confirm: AGENT });
  assert.equal(led.ok, false);
  assert.equal(led.unconfirmed[0].code, "ledger_no_redistribution");
  // 知らない公開先は、言っていないのと同じ
  assert.equal(exportDecision(meta(), { destination: "dummy_place" }).mode, "destination_missing");
});

// ── 入口（REST）の配線：門で止まった事と、申告の読み方が、入口まで届いている ──────────────
const { handleApi } = await import("../src/http.js");
const call = async (method, url, body) => {
  const req = { method, headers: {}, on(ev, cb) { if (ev === "data" && body !== undefined) cb(JSON.stringify(body)); if (ev === "end") cb(); return this; } };
  let status = 0, text = "";
  const res = { writeHead(c) { status = c; }, end(b) { text = b ? b.toString("utf8") : ""; } };
  await handleApi(req, res, new URL(url, "http://dummy.invalid"));
  return { status, json: text ? JSON.parse(text) : null };
};

test("REST の入口：判断の口は条件を受ける／書き出しは門で止まると 409 と訳を返す／役を言わない確認は AI の確認／エージェントの検索は保留の元で止まる", async () => {
  // 判断の口：公開先を言わなければ進めない。言えば、確かめた範囲で進める
  const j0 = await call("GET", "/api/policies/judge?source=pexels&use=combine");
  assert.equal(j0.json.judgement.verdict, "likely_allowed");
  assert.equal(j0.json.judgement.ok_to_proceed, false);
  const j1 = await call("GET", "/api/policies/judge?source=pexels&use=combine&destination=work");
  assert.equal(j1.json.judgement.ok_to_proceed, true);

  // 書き出し：公開先なしは 409
  const m = await register("manual", "CC0");
  const id = encodeURIComponent(m.asset_id);
  const dir = path.join(OUT, "rest");
  const e0 = await call("POST", `/api/assets/${id}/export`, { target_dir: dir });
  assert.equal(e0.status, 409);
  assert.equal(e0.json.ok, false);
  assert.equal(e0.json.gate.mode, "destination_missing");
  // 役（role）を言わない確認の記録は、AI の確認として読む＝人が確かめる事は埋まらない
  const e1 = await call("POST", `/api/assets/${id}/export`, { target_dir: dir, destination: "work", commercial: false, confirm: { by: "dummy caller", basis: "ダミーの確認の根拠" } });
  assert.equal(e1.status, 409);
  assert.equal(e1.json.gate.mode, "needs_confirmation");
  assert.ok(e1.json.gate.unconfirmed.every((x) => x.who === "human"));
  assert.deepEqual(files(dir), []);
  // 人の確認として申告された記録なら通り、記録に残る
  const e2 = await call("POST", `/api/assets/${id}/export`, { target_dir: dir, destination: "work", commercial: false, confirm: { ...HUMAN } });
  assert.equal(e2.status, 200);
  assert.equal(e2.json.export.gate_mode, "confirmed");
  assert.equal(e2.json.export.confirmation.role, "human");
  assert.equal(getAsset(m.asset_id).confirmations.at(-1).via, "rest");

  // 検索：actor を言わなければ AI エージェントとして扱い、保留の元は検索しない（外へ出ていない＝作り物の fetch が投げていない）
  const s = await call("POST", "/api/search/external", { source: "unsplash", query: "dummy query" });
  assert.equal(s.status, 403);
  assert.equal(s.json.blocked, true);
  assert.equal(s.json.mode, "agent_pending");
});
