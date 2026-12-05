// install-consumer-doc.mjs — 利用側アプリへ BackgroundForge の規約文書を設置する。
//
// なぜ要るか: templates/CONSUMER_AGENTS.md に「利用側の直下に置く」と書いてあるだけでは、
// 誰も置かない。素材を使うアプリのどこにも置かれていないまま、規約を知らないAIが
// 「架空データで素材棚だけ作る」事故が起きた。手作業の指示は腐る。
//
//   node tools/install-consumer-doc.mjs --all            点検だけ（既定＝書き込まない）
//   node tools/install-consumer-doc.mjs --all --write     未設置のところへ設置
//   node tools/install-consumer-doc.mjs <アプリのパス> --write
//   node tools/install-consumer-doc.mjs <アプリのパス> --write --engine "<表記>"
//
// 設置する文書には、エンジン（この倉庫）の場所を「設置先から見た相対の道」で書く。
// 絶対の道は書かない（動かした人の利用者名やフォルダ名が、相手の文書に入ってしまうため）。
// 相対にできない時（別のドライブなど）は場所の行を省く。--engine "<表記>" で自分の書き方に差し替えられる。
//
// CLAUDE.md（Claude Code）と AGENTS.md（Codex）の両方へ、マーカーで囲んだ節を入れる。
// 既存の内容は消さない。再実行するとマーカー内だけが最新テンプレに差し替わる（冪等）。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ENGINE = path.resolve(HERE, "..");
const WORKSPACE = path.resolve(ENGINE, "..");          // この倉庫の一つ上（--all が隣り合うアプリを探す所）
const TEMPLATE = path.join(ENGINE, "templates", "CONSUMER_AGENTS.md");

const BEGIN = "<!-- backgroundforge:begin -->";
const END = "<!-- backgroundforge:end -->";
const TARGETS = ["CLAUDE.md", "AGENTS.md"];

const args = process.argv.slice(2);
const write = args.includes("--write");
const all = args.includes("--all");
// --engine <表記> … 設置する文書に書く、エンジンの場所の表記（省略時は設置先からの相対の道）
const engineAt = args.indexOf("--engine");
const engineLabel = engineAt >= 0 ? (args[engineAt + 1] || "") : null;
const explicit = args.filter((a, i) => !a.startsWith("--") && !(engineAt >= 0 && i === engineAt + 1));

// 設置先の文書に書く、エンジンの場所。絶対の道は返さない。
function engineRef(dir) {
  if (engineLabel != null) return engineLabel;
  const rel = path.relative(dir, ENGINE).replaceAll("\\", "/");
  if (!rel) return ".";
  return path.isAbsolute(rel) || /^[A-Za-z]:/.test(rel) ? "" : rel;
}

function block(dir) {
  // テンプレ冒頭の前書き（「このファイルを利用側に置く」という設置指示）は、
  // 置かれた後の文書には不要なので落とす。最初の見出し `## ` から本文とみなす。
  // ※行末が CRLF でも効くように、行単位で切る（正規表現で改行を数えない）。
  const raw = fs.readFileSync(TEMPLATE, "utf8");
  const lines = raw.split(/\r?\n/);
  const start = lines.findIndex((l) => l.startsWith("## "));
  const body = (start === -1 ? lines : lines.slice(start)).join("\n");
  const ref = engineRef(dir);
  return [
    BEGIN,
    "# 素材の扱い（BackgroundForge 規約）",
    "",
    `> このアプリの素材は BackgroundForge から供給する。${ref ? `エンジン＝ \`${ref}\`${engineLabel != null ? "" : "（このファイルから見た相対の道）"}` : ""}`.trimEnd(),
    "> この節は `node tools/install-consumer-doc.mjs` が自動設置している（手で書き換えず、エンジン側のテンプレを直す）。",
    "",
    body.trim(),
    END,
    "",
  ].join("\n");
}

// BackgroundForge の素材を使っている（＝規約が要る）プロジェクトか
function usesEngine(dir) {
  if (fs.existsSync(path.join(dir, "public", "backgroundforge"))) return true;
  // 走査に上限を置くと、ファイルの多いプロジェクトが
  // 打ち切りで「使っていない」と判定されて静かに漏れる。上限は置かない。
  const stack = [dir];
  while (stack.length) {
    const cur = stack.pop();
    let ents;
    try { ents = fs.readdirSync(cur, { withFileTypes: true }); } catch { continue; }
    for (const e of ents) {
      const p = path.join(cur, e.name);
      if (e.isDirectory()) {
        if (/^(node_modules|\.git|\.next|dist|build)$/.test(e.name)) continue;
        stack.push(p);
      } else {
        if (e.name === "credits.md") return true;
        if (!/\.(md|js|mjs|ts|tsx|json|html)$/.test(e.name)) continue;
        if (e.name === "package-lock.json") continue;
        try {
          if (fs.statSync(p).size > 2_000_000) continue;   // 巨大データは判定材料にしない
          if (fs.readFileSync(p, "utf8").includes("ackgroundForge")) return true;
        } catch { /* 読めないものは判定に使わない */ }
      }
    }
  }
  return false;
}

function install(dir) {
  const results = [];
  for (const name of TARGETS) {
    const file = path.join(dir, name);
    const blk = block(dir);
    let next, action;
    if (!fs.existsSync(file)) {
      next = blk;
      action = "新規作成";
    } else {
      const cur = fs.readFileSync(file, "utf8");
      if (cur.includes(BEGIN) && cur.includes(END)) {
        const re = new RegExp(`${BEGIN}[\\s\\S]*?${END}\\n?`);
        next = cur.replace(re, blk);
        action = next === cur ? "変更なし" : "更新";
      } else {
        next = cur.trimEnd() + "\n\n" + blk;
        action = "追記";
      }
    }
    if (write && action !== "変更なし") fs.writeFileSync(file, next, "utf8");
    results.push(`${name}:${action}`);
  }
  return results.join(" / ");
}

// --all は「隣り合うアプリ群を一括で点検する」ための口。
// 配布ZIPを展開した先には隣にアプリが無い（同梱の node/ しか無い）ので、
// そこで --all を勧めると必ず空振りする。配布物ではパス指定に倒す。
const siblings = fs.existsSync(WORKSPACE)
  ? fs.readdirSync(WORKSPACE, { withFileTypes: true })
      .filter((e) => e.isDirectory() && e.name !== "node")
      .map((e) => path.join(WORKSPACE, e.name))
      .filter((p) => path.resolve(p) !== ENGINE)   // この倉庫自身は対象にしない
  : [];
const bundled = siblings.length === 0;   // 隣にアプリが無い＝配布物として単独で置かれている

const dirs = explicit.length
  ? explicit.map((p) => path.resolve(p))
  : all
    ? siblings.filter(usesEngine)
    : [];

if (!dirs.length) {
  if (all && bundled) {
    console.log([
      "隣にアプリが見つかりません（配布物として単独で置かれている状態）。",
      "素材を使うアプリのパスを直接指定してください:",
      "  node tools/install-consumer-doc.mjs <アプリのフォルダ> --write",
    ].join("\n"));
  } else if (all) {
    console.log(`対象なし（${path.basename(WORKSPACE)} 配下に BackgroundForge を使うアプリが見つからない）。`);
  } else {
    console.log("使い方: --all で隣接アプリを点検、またはアプリのパスを指定（--write で実際に設置）。");
  }
  process.exit(0);
}

console.log(write ? "== 設置 ==" : "== 点検のみ（設置するには --write）==");
for (const d of dirs) console.log(`  ${path.basename(d).padEnd(20)} ${install(d)}`);
console.log(`\n${dirs.length} プロジェクト`);
