// 取り込み（ingest）が、決まりの札で保存を止める所の試験。
// 外へは出ない（fetch は作り物に差し替える）・npm の依存を読まない（画像の加工は通らない道だけ試す）。
// 作り物の名前・URL・キーは全部ダミー。素材の置き場は OS の一時フォルダ（後片付けはしない）。
// 実行: node --test tests/ingest-gate.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "bgf-test-ingest-"));
process.env.BACKGROUNDFORGE_ASSETS_DIR = TMP;
process.env.UNSPLASH_ACCESS_KEY = "dummy-not-a-real-key";

// fetch の作り物：呼ばれた先を覚えるだけ。本物のネットには出ない。
const calls = [];
globalThis.fetch = async (url, init = {}) => {
  calls.push({ url: String(url), headers: init.headers || {} });
  return { ok: true, status: 200, headers: new Map(), arrayBuffer: async () => new ArrayBuffer(0), json: async () => ({}) };
};

const { adopt, adoptManual } = await import("../src/ingest.js");
const { searchSource, sourceStatus } = await import("../src/sources/index.js");

const metaDir = path.join(TMP, "_metadata", "assets");
const rawDir = path.join(TMP, "raw");
const count = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).length : 0);
const HUMAN = { actor: "human" };

const dummy = (source, extra = {}) => ({
  source, kind: "image", source_asset_id: "DUMMY-" + source,
  title: "dummy asset", author: "Dummy Author", author_url: "https://example.invalid/people/dummy-author",
  source_url: "https://example.invalid/works/dummy", download_url: "https://example.invalid/files/dummy.bin?x=1",
  thumbnail_url: "https://example.invalid/files/dummy_thumb.bin", license_raw: "Dummy License", license_url: "https://example.invalid/license",
  ...extra,
});

test("Unsplash：AI エージェントの道（既定）では、検索しない・取り込まない・URL も渡さない・提供元へ何も送らない", async () => {
  calls.length = 0;
  await assert.rejects(() => searchSource("unsplash", "dummy query"), (e) => e.code === "agent_pending" && /保留/.test(e.message));
  await assert.rejects(() => searchSource("unsplash", "dummy query", { actor: "agent" }), (e) => e.code === "agent_pending");
  assert.equal(calls.length, 0, "検索の API を呼んでいない");

  const r = await adopt(dummy("unsplash", { download_location: "https://api.unsplash.com/photos/DUMMY/download?ixid=dummy" }), { category: "outdoor/park" });
  assert.equal(r.stored, false);
  assert.equal(r.mode, "agent_pending");
  assert.equal(r.url, "", "URL を渡さない");
  assert.equal(r.usage_reported, undefined, "使うと知らせる口も呼ばない");
  assert.equal(calls.length, 0);
  assert.equal(count(metaDir), 0);
  // AI の確認の記録を付けても、開かない
  const c = await adopt(dummy("unsplash"), { confirm: { by: "dummy-agent", basis: "ダミーの確認の根拠", role: "agent" } });
  assert.equal(c.mode, "agent_pending");
  // 一覧に、止めている元として出る
  const st = sourceStatus("image");
  assert.equal(st.find((x) => x.name === "unsplash").agentBlocked, true);
  assert.equal(st.find((x) => x.name === "pexels").agentBlocked, false);
});

test("Unsplash：人が自分で操作する道（actor:human）では、検索できる", async () => {
  calls.length = 0;
  const r = await searchSource("unsplash", "dummy query", { actor: "human" });
  assert.equal(calls.length, 1);
  assert.equal(new URL(calls[0].url).hostname, "api.unsplash.com");
  assert.deepEqual(r.results, []);
  assert.equal(r.policy.store, "link_only");
});

test("Unsplash（リンクのみ・人の道）の候補は、落とさず・書かずに、URL と出典を返す", async () => {
  calls.length = 0;
  const cand = dummy("unsplash");
  const r = await adopt(cand, { category: "outdoor/park", ...HUMAN });
  assert.equal(r.stored, false);
  assert.equal(r.mode, "link_only");
  assert.equal(r.url, cand.download_url, "提供元が返した URL をそのまま返す");
  assert.equal(r.source_url, cand.source_url);
  assert.match(r.credit_text, /^Photo by Dummy Author \(/);
  assert.equal(r.asset_id, undefined);
  assert.equal(r.usage_reported, false, "download_location が無ければ、知らせない");
  assert.equal(calls.length, 0, "ダウンロードしていない");
  assert.equal(count(metaDir), 0, "台帳に書いていない");
  assert.equal(count(rawDir), 0, "ファイルを置いていない");
});

test("GIPHY（見るだけ）の候補は、保存せず、URL も返さない（出典ページとクレジットだけ）", async () => {
  calls.length = 0;
  const cand = dummy("giphy", { kind: "motion" });
  const r = await adopt(cand, { kind: "motion", category: "effect/particle" });
  assert.equal(r.stored, false);
  assert.equal(r.mode, "view_only");
  assert.equal(r.url, "");
  assert.equal(r.source_url, cand.source_url);
  assert.match(r.credit_text, /Powered By GIPHY/);
  assert.equal(calls.length, 0);
  assert.equal(count(metaDir), 0);
  assert.equal(count(rawDir), 0);
});

test("Unsplash：使うと決めた知らせは、Unsplash の API 宛ての時だけ、キーを付けて一回呼ぶ（人の道）", async () => {
  calls.length = 0;
  const ok = await adopt(dummy("unsplash", { download_location: "https://api.unsplash.com/photos/DUMMY/download?ixid=dummy" }), HUMAN);
  assert.equal(ok.stored, false);
  assert.equal(ok.usage_reported, true);
  assert.equal(calls.length, 1);
  assert.equal(new URL(calls[0].url).hostname, "api.unsplash.com");
  assert.match(calls[0].headers.Authorization, /^Client-ID /);
  assert.equal(count(metaDir), 0, "知らせても保存はしない");
});

test("Unsplash：知らせの宛先がよそのホストなら呼ばない（キーをよそへ送らない）", async () => {
  for (const bad of ["https://example.invalid/photos/DUMMY/download", "http://api.unsplash.com/photos/DUMMY/download", "https://api.unsplash.com.example.invalid/x", "not a url"]) {
    calls.length = 0;
    const r = await adopt(dummy("unsplash", { download_location: bad }), HUMAN);
    assert.equal(r.usage_reported, false, bad);
    assert.equal(calls.length, 0, bad);
  }
});

test("保存が札から決まらない元（Openverse）：見込みでは落とさない。確かめた記録が無ければ、何も取らず・書かずに、確かめる事を返す", async () => {
  calls.length = 0;
  const cand = dummy("openverse_audio", { kind: "audio", license_raw: "by-4.0" });
  const r = await adopt(cand, { kind: "audio", category: "se/click" });
  assert.equal(r.stored, false);
  assert.equal(r.mode, "needs_confirmation");
  assert.equal(r.url, "");
  assert.deepEqual(r.unconfirmed.map((x) => [x.code, x.who]), [["asset_license_unverified", "caller"]]);
  assert.match(r.how_to_proceed, /確認の記録/);
  assert.equal(calls.length, 0, "ダウンロードしていない");
  assert.equal(count(metaDir), 0);
  // ライセンスが読めない候補は、AI の確認の記録を付けても落とさない（人の確認だけ）
  const u = await adopt(dummy("openverse_audio", { kind: "audio" }), { kind: "audio", confirm: { by: "dummy-agent", basis: "ダミーの確認の根拠", role: "agent" } });
  assert.equal(u.stored, false);
  assert.equal(u.unconfirmed[0].who, "human");
  assert.equal(calls.length, 0);
  assert.equal(count(metaDir), 0);
});

test("保存も型も決まらない元・札の無い元は、外から落として保存しない", async () => {
  calls.length = 0;
  const a = await adopt(dummy("youtube_audio_library", { kind: "audio" }));
  assert.equal(a.stored, false);
  assert.equal(a.mode, "needs_confirmation");
  assert.equal(a.url, "");
  const b = await adopt(dummy("dummy_shelf_no_card"));
  assert.equal(b.stored, false);
  assert.equal(b.mode, "no_policy");
  assert.equal(calls.length, 0);
  assert.equal(count(metaDir), 0);
});

test("手で渡したファイルでも、リンクのみ・見るだけの元の名前では保存しない", async () => {
  const buf = Buffer.from("GIF89a-dummy");
  await assert.rejects(() => adoptManual(buf, { source: "giphy", title: "dummy gif", filename: "dummy.gif" }, { kind: "motion", category: "effect/particle" }), /保存できません/);
  await assert.rejects(() => adoptManual(buf, { source: "unsplash", title: "dummy photo" }, { kind: "ui", category: "icon/action" }), /保存できません/);
  assert.equal(count(metaDir), 0);
  assert.equal(count(rawDir), 0);
});

// ここから下は、台帳に書く試験（上の「何も書いていない」の確かめの後に置く）。
test("Openverse：素材の元ページでライセンスを確かめた記録があれば保存し、誰が・何を根拠に・どの入口から、を台帳に残す", async () => {
  calls.length = 0;
  const before = count(metaDir);
  const cand = dummy("openverse_audio", { kind: "audio", license_raw: "by-4.0", download_url: "https://example.invalid/files/dummy.mp3" });
  const meta = await adopt(cand, { kind: "audio", category: "se/click", via: "mcp",
    confirm: { by: "dummy-agent", basis: "https://example.invalid/works/dummy を開いて CC BY 4.0 の表示を見た", role: "agent" } });
  assert.equal(meta.stored, undefined);
  assert.equal(calls.length, 1, "確かめた記録があって初めて落とす");
  assert.equal(count(metaDir), before + 1);
  assert.equal(meta.acquired_via, "mcp");
  assert.equal(meta.confirmations.length, 1);
  const c = meta.confirmations[0];
  assert.equal(c.step, "ingest");
  assert.equal(c.mode, "asset_license_confirmed");
  assert.equal(c.by, "dummy-agent");
  assert.equal(c.role, "agent");
  assert.equal(c.via, "mcp");
  assert.match(c.basis, /CC BY 4\.0/);
  assert.ok(c.at);
  const saved = JSON.parse(fs.readFileSync(path.join(metaDir, `${meta.asset_id}.meta.json`), "utf8"));
  assert.equal(saved.confirmations[0].by, "dummy-agent", "台帳のファイルに残っている");
});

test("保存してよい元（手で登録した素材）は今まで通り保存され、台帳にクレジットの文と札の名前が入る", async () => {
  const before = count(metaDir);
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="#888"/></svg>', "utf8");
  const meta = await adoptManual(svg, {
    source: "manual", source_asset_id: "dummy_icon_1", title: "dummy icon", filename: "dummy.svg",
    author: "Dummy Author", author_url: "https://example.invalid/people/dummy-author",
    source_url: "https://example.invalid/works/dummy-icon", license_raw: "CC0", license_url: "https://example.invalid/cc0",
  }, { kind: "ui", category: "icon/action", display_name: "ダミーのアイコン" });

  assert.equal(meta.stored, undefined);
  assert.equal(meta.policy_id, "manual");
  assert.equal(meta.acquired_via, "manual");
  assert.deepEqual(meta.confirmations, []);
  assert.equal(meta.author_url, "https://example.invalid/people/dummy-author");
  assert.equal(meta.credit_text, "\"dummy icon\" by Dummy Author / CC0 (https://example.invalid/cc0) / https://example.invalid/works/dummy-icon");
  assert.ok(fs.existsSync(path.join(TMP, meta.ready_path)), "ready に置かれている");
  assert.equal(count(metaDir), before + 1);

  const credits = fs.readFileSync(path.join(TMP, "_metadata", "credits.md"), "utf8");
  assert.match(credits, /- License URL: https:\/\/example\.invalid\/cc0/);
  assert.match(credits, /- Author URL: https:\/\/example\.invalid\/people\/dummy-author/);
  assert.match(credits, /- Credit text: "dummy icon" by Dummy Author/);
});

test("手元にあるファイルの登録は、札から保存が決まらない元の名前でも通る（登録する人の責任）", async () => {
  const before = count(metaDir);
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>', "utf8");
  const meta = await adoptManual(svg, { source: "dummy_own_shelf", source_asset_id: "dummy_2", title: "dummy two", filename: "dummy2.svg", license_raw: "CC0" },
    { kind: "ui", category: "icon/action" });
  assert.equal(meta.policy_id, "");
  assert.equal(count(metaDir), before + 1);
});
