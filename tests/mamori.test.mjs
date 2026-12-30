// 守りの試験（2026-12-31）。node --test tests/mamori.test.mjs
// 画面の口を、一時フォルダの作り物の倉庫で本当に起こして叩く。本物の棚・.env・7810 の口には触らない。外へも行かない。
// 見る物：①よそのサイトからの命令 ②書き出し先の「..」 ③/img の隣のフォルダ ④読めない形の住所で落ちない ⑤素材の名の「../」。と、今までの使い方が通る事。
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const BASE = path.join(os.tmpdir(), "bgf-test-mamori");   // 毎回同じ場所に上書きする（溜めない）
const SOKO = path.join(BASE, "BackgroundForge");                        // 作り物の倉庫
const EXPORTS = path.join(SOKO, "background_assets", "exports");
const KAI = `kai_${Date.now()}`;                                        // この回だけの名（前の回の残りと混ざらない）
let port, server, assetId, readyPath;
const META = path.join(SOKO, "background_assets", "_metadata");

function call(method, url, { body, headers = {} } = {}) {
  return new Promise((ok, ng) => {
    const data = body === undefined ? null : Buffer.from(JSON.stringify(body), "utf8");
    const req = http.request({ host: "127.0.0.1", port, method, path: url, agent: false, headers: { Host: `localhost:${port}`, ...(data ? { "Content-Length": data.length } : {}), ...headers } }, (res) => {
      const b = []; res.on("data", (c) => b.push(c)); res.on("end", () => ok({ status: res.statusCode, text: Buffer.concat(b).toString("utf8") }));
    });
    req.on("error", ng); req.end(data);
  });
}
const tensu = async () => JSON.parse((await call("GET", "/api/assets/search")).text).assets.length;
const kakidasu = (opts) => call("POST", `/api/assets/${encodeURIComponent(assetId)}/export`, { body: { destination: "personal", ...opts } });

before(async () => {
  fs.mkdirSync(SOKO, { recursive: true });
  // 一枚ずつ写す（Node 24 の cpSync は、日本語の道でフォルダごと写すと node ごと落ちる）
  const src = fs.readdirSync(path.join(HERE, "src"), { recursive: true }).map((f) => path.join("src", f));
  for (const f of ["server.js", "package.json", ...src]) {
    if (fs.statSync(path.join(HERE, f)).isDirectory()) continue;
    fs.mkdirSync(path.dirname(path.join(SOKO, f)), { recursive: true });
    fs.writeFileSync(path.join(SOKO, f), fs.readFileSync(path.join(HERE, f)));
  }
  port = await new Promise((r) => { const s = net.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => r(p)); }); });
  fs.writeFileSync(path.join(SOKO, "config.json"), JSON.stringify({ port, mode: "personal", autoApprove: true }));

  server = spawn(process.execPath, ["server.js"], { cwd: SOKO, windowsHide: true, stdio: ["ignore", "pipe", "inherit"] });
  await new Promise((ok, ng) => {
    server.stdout.on("data", (d) => String(d).includes("BackgroundForge ->") && ok());
    server.on("exit", (c) => ng(new Error("作り物の倉庫が起きない: " + c)));
  });
  const made = JSON.parse((await call("POST", "/api/assets/generate", { body: { type: "button", params: { text: "dummy" }, opts: { slug: `dummy ${KAI}` } } })).text);
  assert.equal(made.ok, true, made.error);
  assetId = made.asset.asset_id; readyPath = made.asset.ready_path;
});
after(() => { server?.kill(); server?.stdout.destroy(); });

test("よそのサイトからの命令は、書く前に断る", async () => {
  const mae = await tensu();
  const yoso = ["https://example.invalid", "null", `http://localhost:${port + 1}`, `https://localhost:${port}`, `http://localhost.example.invalid:${port}`, `http://localhost:${port}.example.invalid`];
  for (const Origin of yoso) {
    const headers = { Origin, "Content-Type": "text/plain" };   // 形（form）や no-cors の fetch が送れる種類
    assert.equal((await call("POST", "/api/assets/generate", { headers, body: { type: "button", params: { text: "yoso" } } })).status, 403, Origin);
    assert.equal((await call("POST", "/api/keys", { headers, body: { env: "PEXELS_API_KEY", value: "dummy", verify: false } })).status, 403, Origin);
  }
  assert.equal(await tensu(), mae);
  assert.equal(fs.existsSync(path.join(SOKO, ".env")), false);
});
test("よその名前でこの機械を指した要求（DNS の付け替え）も断る", async () => {
  for (const Host of [`example.invalid:${port}`, `localhost.example.invalid:${port}`, `127.0.0.1.example.invalid:${port}`]) {
    assert.equal((await call("GET", "/api/assets/search", { headers: { Host } })).status, 403, Host);
    assert.equal((await call("GET", "/api/assets/search", { headers: { Host, Origin: `http://${Host}` } })).status, 403, Host);
  }
});
test("今までの使い方は通る：自分の画面（localhost・127.0.0.1）と、Origin の無い curl・ほかのアプリ", async () => {
  const body = { type: "button", params: {} };
  for (const h of [`localhost:${port}`, `127.0.0.1:${port}`]) {
    assert.match((await call("GET", "/", { headers: { Host: h } })).text, /<script>/);
    assert.equal((await call("POST", "/api/ui/preview", { headers: { Host: h, Origin: `http://${h}` }, body })).status, 200);
    assert.equal((await call("POST", "/api/ui/preview", { headers: { Host: h }, body })).status, 200);
  }
});

test("相対の書き出し先で exports の外へは書かない", async () => {
  const soto = [
    { target_dir: `../../../${KAI}` }, { target_dir: `..\\..\\..\\${KAI}` }, { target_dir: `a/../../../../${KAI}` },
    { target_dir: `../../exports_tonari/${KAI}` },              // 名前の頭が同じ隣
    { target_project: `../../${KAI}` }, { target_project: "../..", target_dir: KAI },   // 企画の名の方に入れても同じ
  ];
  const mieru = [BASE, SOKO, path.dirname(EXPORTS), path.join(path.dirname(EXPORTS), "exports_tonari")].map((d) => path.join(d, KAI));
  for (const o of soto) {
    const r = await kakidasu(o);
    assert.deepEqual(mieru.filter((d) => fs.existsSync(d)), [], JSON.stringify(o));
    assert.equal(r.status, 400, JSON.stringify(o));
    assert.match(JSON.parse(r.text).error, /exports/);
  }
});
test("今までの書き出しは通る：既定・相対・中で戻る「..」・絶対の道", async () => {
  const zettai = path.join(BASE, "zettai");
  for (const [o, dir] of [
    [{ target_project: KAI }, path.join(EXPORTS, KAI, "ui")],
    [{ target_project: KAI, target_dir: "src/assets/backgrounds" }, path.join(EXPORTS, KAI, "src", "assets", "backgrounds")],
    [{ target_project: KAI, target_dir: "a/../b" }, path.join(EXPORTS, KAI, "b")],
    [{ target_project: KAI, target_dir: ".." }, EXPORTS],
    [{ target_project: KAI, target_dir: zettai }, zettai],
  ]) {
    const r = JSON.parse((await kakidasu(o)).text);
    assert.equal(r.ok, true, r.error);
    assert.equal(path.dirname(r.export.exported_path), dir);
    assert.ok(fs.existsSync(r.export.exported_path));
  }
});

test("/img は background_assets の中だけ", async () => {
  const tonari = path.join(SOKO, "background_assets_tonari");
  fs.mkdirSync(tonari, { recursive: true });
  fs.writeFileSync(path.join(tonari, "dummy.txt"), "tonari");
  const img = (p, headers) => call("GET", "/img?path=" + encodeURIComponent(p), { headers });
  for (const p of ["../background_assets_tonari/dummy.txt", "..\\background_assets_tonari\\dummy.txt", path.join(tonari, "dummy.txt"), "../config.json", ""]) {
    const r = await img(p);
    assert.equal(r.status, 403, p); assert.equal(r.text, "forbidden");
  }
  assert.equal((await img(readyPath)).status, 200);
  assert.equal((await img(readyPath, { Range: "bytes=0-3" })).status, 206);
  assert.equal((await img("ready/nai.svg")).status, 404);
});

test("読めない形の住所でも、落ちずに断る", async () => {
  const hen = [
    "//", "///", "//?a=1", "//:0", "//[", "http://", "http://[", "http://a:99999/", "http://%/", "//%00/", "//a b/".replace(" ", "%20"),   // 住所として読めない
    "/%", "/%zz", "/api/assets/%", "/api/assets/%E0%A4%A", "/api/assets/%E0%A4%A/delete", "/api/assets/%00", "/img?path=%", "/img?path=%00", "/img",
  ];
  for (const method of ["GET", "POST"]) for (const u of hen) {
    const r = await call(method, u).catch((e) => ({ status: e.code }));
    assert.ok([400, 403, 404].includes(r.status), `${method} ${u} → ${r.status}`);
    assert.equal(server.exitCode, null, `${method} ${u} で落ちた`);
  }
  for (const p of ["ready", "_metadata", "ready/ui", "_metadata/assets"]) for (const h of [{}, { Range: "bytes=0-0" }, { Range: "bytes=0-" }]) {   // フォルダを画像として頼む
    const r = await call("GET", "/img?path=" + encodeURIComponent(p), { headers: h }).catch((e) => ({ status: e.code }));
    assert.equal(r.status, 404, p + JSON.stringify(h));
  }
  assert.equal((await call("GET", "/api/kinds")).status, 200);   // まだ生きている
});

test("素材の名の「../」で、台帳のフォルダの外を読まない・消さない・書き換えない", async () => {
  const soto = path.join(META, "soto_dummy.meta.json"), e = path.join(META, "..", "soto_e.svg");
  const naka = JSON.stringify({ asset_id: "../soto_dummy", kind: "ui", display_name: "soto himitsu", source: "manual", approval_status: "approved", raw_path: "soto_e.svg", ready_path: "soto_e.svg", thumb_path: "" });
  const kesenai = () => { assert.equal(fs.readFileSync(soto, "utf8"), naka); assert.ok(fs.existsSync(e)); };
  for (const na of ["../soto_dummy", "..\\soto_dummy", "a/../../soto_dummy", soto.replace(/\.meta\.json$/, "")]) {
    fs.writeFileSync(soto, naka); fs.writeFileSync(e, "<svg/>");
    const u = "/api/assets/" + encodeURIComponent(na);
    assert.equal((await call("GET", u)).status, 404, na);
    assert.doesNotMatch((await call("GET", "/api/credits?asset_id=" + encodeURIComponent(na))).text, /himitsu/);
    for (const [k, body] of [["update", { display_name: "kaeta" }], ["approve", {}], ["unapprove", {}], ["export", { target_project: KAI, target_dir: "soto", destination: "personal" }], ["delete", {}]]) {
      const r = await call("POST", `${u}/${k}`, { body });
      kesenai();
      assert.equal(r.status, 400, `${k} ${na}`);
    }
  }
});
test("登録の時の提供元の名に「../」を入れても、倉庫の外・台帳の外へ書かない", async () => {
  const mae = [BASE, SOKO, path.join(SOKO, "background_assets"), META].map((d) => [d, fs.readdirSync(d).sort()]);
  for (const source of [`x/../../../${KAI}`, `x\\..\\..\\..\\${KAI}`, `x/../../${KAI}`]) {
    const r = await call("POST", "/api/assets/register", { body: { image: Buffer.from("<svg/>").toString("base64"), info: { source, title: "dummy", filename: "x.svg" }, opts: { kind: "ui" } } });
    for (const [d, f] of mae) assert.deepEqual(fs.readdirSync(d).sort(), f, source);
    assert.equal(r.status, 400, source);
  }
});
test("ふつうの名の素材は、今までどおり読めて、書き換えられて、消せる", async () => {
  const u = "/api/assets/" + encodeURIComponent(assetId);
  assert.equal(JSON.parse((await call("GET", u)).text).asset.asset_id, assetId);
  assert.equal(JSON.parse((await call("POST", `${u}/update`, { body: { display_name: "ダミーの名", scene_category: "icon/action" } })).text).asset.display_name, "ダミーの名");
  assert.equal(JSON.parse((await call("POST", `${u}/unapprove`, { body: {} })).text).ok, true);
  assert.equal(JSON.parse((await call("POST", `${u}/approve`, { body: {} })).text).meta.asset_id, assetId);
  const t = JSON.parse((await call("POST", "/api/assets/register", { body: { image: Buffer.from("<svg/>").toString("base64"), info: { title: "dummy touroku", filename: "x.svg" }, opts: { kind: "ui" } } })).text);
  assert.equal(t.ok, true, t.error);
  assert.equal(JSON.parse((await call("POST", `/api/assets/${encodeURIComponent(t.asset.asset_id)}/delete`)).text).ok, true);
  assert.equal(fs.existsSync(path.join(META, "assets", `${t.asset.asset_id}.meta.json`)), false);
});

test("Origin の付かない GET（よそのページの画像の札・ただのリンク）では、どの口も何も書き換えない", async () => {
  const src = fs.readFileSync(path.join(SOKO, "src", "http.js"), "utf8");   // 口の名は、コードから拾う（後から足した口も見る）
  const kuchi = [...new Set([...src.matchAll(/p === "([^"]+)"/g)].map((m) => m[1]))], meirei = [...new Set([...src.matchAll(/action === "(\w+)"/g)].map((m) => m[1]))];
  assert.ok(kuchi.length >= 15 && meirei.includes("delete"));
  const id = encodeURIComponent(assetId), q = `?asset_id=${id}&env=PEXELS_API_KEY&value=dummy&type=button&display_name=kaeta&target_project=${KAI}`;
  const sugata = () => fs.readdirSync(SOKO, { recursive: true }).filter((f) => !f.startsWith("node_modules")).sort().map((f) => { const s = fs.statSync(path.join(SOKO, f)); return [f, s.isFile() ? s.mtimeMs : 0]; });
  const mae = sugata();
  for (const u of [...kuchi, ...["", ...meirei.map((m) => "/" + m)].map((m) => `/api/assets/${id}${m}`)]) await call("GET", u + q);
  assert.deepEqual(sugata(), mae);
});
