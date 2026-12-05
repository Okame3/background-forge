// server.js — BackgroundForge UI + REST。 実行: node server.js -> http://localhost:7810
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ensureTree, readJson } from "./src/paths.js";
import { handleApi } from "./src/http.js";
import { PAGE as MODERN_PAGE } from "./src/ui/modern.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
let CONFIG = { port: 7810 };
// config.json は人が手で編集する。BOM や書き損じで読めない時に黙って既定へ落ちると、
// port を変えたのに 7810 で上がる（＝別インスタンスと混線する）。readJson が理由を出す。
Object.assign(CONFIG, readJson(path.join(HERE, "config.json"), {}, { label: "config.json" }));
const PORT = CONFIG.port || 7810;

ensureTree();

const sendPage = (res, html) => {
  const b = Buffer.from(html, "utf8");
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Content-Length": b.length, "Cache-Control": "no-cache, no-store, must-revalidate" });
  res.end(b);
};

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://x");
  if (u.pathname === "/") return sendPage(res, MODERN_PAGE);
  const handled = await handleApi(req, res, u);
  if (handled) return;
  res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
  res.end("not found");
});

// 画面はテンプレートリテラルなので、うっかり書いたバックスラッシュ（正規表現など）が
// 消えてJSが丸ごと死ぬ事故が起きうる。起動時に構文だけ検査して即座に気づけるようにする。
function checkPageScript() {
  const m = MODERN_PAGE.match(/<script>([\s\S]*?)<\/script>/);
  if (!m) return console.error("⚠ 画面に <script> が見つからない");
  try {
    new Function(m[1]);
  } catch (e) {
    console.error("⚠ 画面スクリプトに構文エラー:", e.message);
    console.error("  （画面内でバックスラッシュを使う場合は \\\\ と二重にする必要があります）");
    process.exitCode = 1;
  }
}
// 待ち受けは 127.0.0.1 だけ。宛先なしだと同じネットの他の機械からも届き、POST /api/keys で .env が書き換えられる。
// この画面と REST は、この機械の中だけで使う前提（認証は無い）。
server.listen(PORT, "127.0.0.1", () => {
  checkPageScript();
  console.log(`BackgroundForge -> http://localhost:${PORT}`);
});
