// ratelimit.js — 各サービスの利用上限を持ち、超える前にこちらで止める。
// 429 を食らってから気づくのではなく、残り回数を常に見せて、上限に達したら手前で断る。
//
// 数値の出どころ（2026-07-22 時点）:
//   openverse … 実測レスポンスヘッダ x-ratelimit-limit-anon_burst=20/min, anon_sustained=200/day
//   pexels    … 公式ドキュメント 200/時・20,000/月（写真と動画で同じキー＝同じ枠）
//   unsplash  … Demo 50/時（本番申請が通れば 1,000/時）
//   giphy     … ベータキー 100/時
//   freesound … 60/分・2,000/日
//   wikimedia … 明示の上限は無いが行儀として 60/分に自主制限
// 変わりうる値なので、ここ1か所を直せば全体に効くようにしてある。
import fs from "node:fs";
import path from "node:path";
import { DIRS, ensureTree } from "./paths.js";

const MIN = 60 * 1000, HOUR = 60 * MIN, DAY = 24 * HOUR, MONTH = 30 * DAY;

// group … キーや枠を共有する単位（pexels の写真と動画は同じキー＝同じ枠）
export const LIMITS = {
  openverse: {
    label: "Openverse（画像・音）", sources: ["openverse", "openverse_audio"], keyless: true,
    windows: [{ name: "minute", ms: MIN, max: 20, label: "20回/分" }, { name: "day", ms: DAY, max: 200, label: "200回/日" }],
    note: "キー不要。匿名利用の実測値です。1検索＝1回（採用時のダウンロードは枠を使いません）。",
  },
  pexels: {
    label: "Pexels（写真・動画）", sources: ["pexels", "pexels_video"],
    windows: [{ name: "hour", ms: HOUR, max: 200, label: "200回/時" }, { name: "month", ms: MONTH, max: 20000, label: "20,000回/月" }],
    note: "写真と動画は同じキー＝同じ枠を使います。",
  },
  pixabay: {
    label: "Pixabay（画像・動画）", sources: ["pixabay", "pixabay_video"],
    windows: [{ name: "minute", ms: MIN, max: 100, label: "100回/分" }],
    note: "画像と動画は同じキー＝同じ枠。透過PNG(colors=transparent)を絞り込めるのでエフェクトの切り抜き探しに向きます。",
  },
  unsplash: {
    label: "Unsplash", sources: ["unsplash"],
    windows: [{ name: "hour", ms: HOUR, max: 50, label: "50回/時（Demo）" }],
    note: "新規キーは Demo 扱いで 50回/時。本番申請が通れば 1,000回/時（その場合は src/ratelimit.js の値を上げてください）。",
  },
  giphy: {
    label: "Giphy", sources: ["giphy"],
    windows: [{ name: "hour", ms: HOUR, max: 100, label: "100回/時" }],
    note: "ベータキーは無料で 100回/時。これを超える利用は Giphy と料金の相談になります。",
  },
  freesound: {
    label: "Freesound", sources: ["freesound"],
    windows: [{ name: "minute", ms: MIN, max: 60, label: "60回/分" }, { name: "day", ms: DAY, max: 2000, label: "2,000回/日" }],
    note: "無料。ただし API の商用利用は Freesound(UPF) との個別交渉が必要です。",
  },
  wikimedia: {
    label: "Wikimedia Commons", sources: ["wikimedia"], keyless: true,
    windows: [{ name: "minute", ms: MIN, max: 60, label: "60回/分（自主制限）" }],
    note: "公表された上限はありませんが、行儀として自主的に制限しています。",
  },
  iconsets: {
    label: "Lucide / Bootstrap Icons", sources: ["lucide", "bootstrap_icons"], keyless: true,
    windows: [],
    note: "APIではなくCDNからのファイル取得。一覧は初回だけ取得して以後は再利用するため、実質の制限はありません。",
  },
};

// source名 -> group名
const GROUP_OF = {};
for (const [g, spec] of Object.entries(LIMITS)) for (const s of spec.sources) GROUP_OF[s] = g;
export const groupOf = (source) => GROUP_OF[source] || null;

// ── 使用量の保存（プロセスを再起動しても日次カウントが続くようにファイルへ置く） ──
const FILE = () => path.join(DIRS.metadata, "rate_usage.json");
let USAGE = null;

function load() {
  if (USAGE) return USAGE;
  ensureTree();
  try { USAGE = JSON.parse(fs.readFileSync(FILE(), "utf8")); } catch { USAGE = {}; }
  return USAGE;
}
function save() { try { fs.writeFileSync(FILE(), JSON.stringify(USAGE, null, 2)); } catch { /* 保存失敗は致命でない */ } }

// 固定窓カウンタ。窓が明けたら 0 に戻す。
function bucket(group, w, now) {
  const u = load();
  u[group] = u[group] || {};
  const b = u[group][w.name];
  if (!b || now - b.start >= w.ms) { u[group][w.name] = { start: now, n: 0 }; }
  return u[group][w.name];
}

// 今の残量。消費はしない。
export function status(source) {
  const g = typeof source === "string" && LIMITS[source] ? source : groupOf(source);
  if (!g) return null;
  const spec = LIMITS[g];
  const now = Date.now();
  const windows = spec.windows.map((w) => {
    const b = bucket(g, w, now);
    return {
      name: w.name, label: w.label, max: w.max, used: b.n,
      remaining: Math.max(0, w.max - b.n),
      resetInSec: Math.max(0, Math.ceil((b.start + w.ms - now) / 1000)),
    };
  });
  return { group: g, label: spec.label, keyless: !!spec.keyless, note: spec.note, windows, blocked: windows.some((w) => w.remaining <= 0) };
}

export function allStatus() {
  return Object.keys(LIMITS).map((g) => status(g));
}

const fmt = (sec) => (sec >= 3600 ? `約${Math.ceil(sec / 3600)}時間` : sec >= 60 ? `約${Math.ceil(sec / 60)}分` : `${sec}秒`);

// 1回ぶん消費する。上限に達していれば例外を投げて外部APIを叩かせない。
export function consume(source) {
  const g = groupOf(source);
  if (!g) return null;               // 制限を定義していないソースは素通し
  const spec = LIMITS[g];
  if (!spec.windows.length) return null;
  const now = Date.now();

  // 先に全窓を検査してから加算する（片方だけ増える事故を防ぐ）
  for (const w of spec.windows) {
    const b = bucket(g, w, now);
    if (b.n >= w.max) {
      const wait = Math.max(0, Math.ceil((b.start + w.ms - now) / 1000));
      const e = new Error(`${spec.label} の利用上限に達しました（${w.label}）。あと ${fmt(wait)} で回復します。`);
      e.rateLimited = true; e.group = g; e.resetInSec = wait;
      throw e;
    }
  }
  for (const w of spec.windows) bucket(g, w, now).n += 1;
  save();
  return status(g);
}

// 提供元がヘッダで残量を教えてくれる場合、そちらを正として上書きする（Openverse等）。
// 手元のカウンタとズレても、常に厳しい側（残りが少ない方）を採用する。
export function syncFromHeaders(source, headers) {
  const g = groupOf(source);
  if (!g || !headers) return;
  const get = (k) => { try { return headers.get(k); } catch { return null; } };
  const pairs = [
    ["minute", get("x-ratelimit-available-anon_burst")],
    ["day", get("x-ratelimit-available-anon_sustained")],
  ];
  const spec = LIMITS[g];
  const now = Date.now();
  let changed = false;
  for (const [name, availRaw] of pairs) {
    if (availRaw == null) continue;
    const w = spec.windows.find((x) => x.name === name);
    if (!w) continue;
    const used = w.max - Number(availRaw);
    if (!Number.isFinite(used)) continue;
    const b = bucket(g, w, now);
    if (used > b.n) { b.n = Math.min(w.max, used); changed = true; } // 厳しい方に寄せる
  }
  if (changed) save();
}
