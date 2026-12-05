// uikit.js — BackgroundForge 自身のUIが、自分の素材庫から「舞台」を組む。
// 背景画像・光の素材・効果音を台帳から選び、背景の主要色を抜き出してUIの配色に使う。
// ＝このアプリのUIは、このアプリが管理している素材でできている。
import path from "node:path";
import { ROOT } from "./paths.js";
import * as store from "./store.js";

// RGB -> HSL（画面のCSS変数に流し込みやすい形にする）
function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0;
  const l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (d !== 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
  }
  h = Math.round(h * 60);
  if (h < 0) h += 360;
  return { h, s: Math.round(s * 100), l: Math.round(l * 100) };
}

// 背景から主要色を取り出す。
// 注意: 主要色は「一番多い色」なので、暗い写真だとほぼ無彩色（灰）になり、
//       そのまま使うと色相が 0（赤）に落ちて事故に見える。
//       彩度が足りない時は画面全体の平均色に切り替え、それでも駄目なら既定の青へ逃がす。
const DEFAULT_ACCENT = { h: 205, s: 78, l: 64 };

async function accentFrom(meta) {
  try {
    const src = path.join(ROOT, meta.thumb_path || meta.ready_path);
    const sharp = (await import("sharp")).default; // 入っていなければ下の catch で既定の色へ
    const st = await sharp(src).stats();
    const cands = [];
    if (st.dominant) cands.push(rgbToHsl(st.dominant.r, st.dominant.g, st.dominant.b));
    if (st.channels && st.channels.length >= 3) {
      cands.push(rgbToHsl(st.channels[0].mean, st.channels[1].mean, st.channels[2].mean));
    }
    // 彩度が一番高い候補を採る（無彩色に引っ張られないように）
    const best = cands.sort((a, b) => b.s - a.s)[0];
    if (!best || best.s < 12) return { ...DEFAULT_ACCENT, raw: st.dominant || null };
    return {
      h: best.h,
      s: Math.min(90, Math.max(52, best.s + 22)), // 彩度に下限を作る（灰色だとUIが死ぬ）
      l: Math.min(70, Math.max(54, best.l + 14)), // 明度は中庸へ寄せる（文字が読める帯域）
      raw: st.dominant || null,
    };
  } catch {
    return { ...DEFAULT_ACCENT, raw: null };
  }
}

const pick = (arr, n) => {
  const a = [...arr];
  const out = [];
  while (a.length && out.length < n) out.push(...a.splice(Math.floor(Math.random() * a.length), 1));
  return out;
};

const slim = (m) => (m ? { asset_id: m.asset_id, name: m.display_name, path: m.ready_path, source: m.source, author: m.author, license: m.license_status, url: m.source_url } : null);

// 画面が使う素材一式を1回で返す。
export async function stageKit(assetId = "") {
  const images = store.searchAssets({ kind: "image", approvedOnly: true });
  let stage = assetId ? images.find((m) => m.asset_id === assetId) : null;
  if (!stage) stage = pick(images, 1)[0] || null;

  const accent = stage ? await accentFrom(stage) : { h: 212, s: 80, l: 66, raw: null };

  // 光・粒子は screen 合成で重ねる前提の素材。UIの空気づくりに使う。
  const glow = pick(store.searchAssets({ kind: "ui", category: "effect/light", approvedOnly: true }), 3).map(slim);
  const dust = pick(store.searchAssets({ kind: "ui", category: "effect/particle", approvedOnly: true }), 2).map(slim);

  // 操作音。候補を順に試し、無ければ黙るだけ（音が無くても動作に影響しない）。
  const one = (q, cat) => slim(pick(store.searchAssets({ kind: "audio", category: cat, q, approvedOnly: true }), 1)[0]);
  const first = (...tries) => { for (const [q, c] of tries) { const r = one(q, c); if (r) return r; } return null; };
  const sounds = {
    tick: first(["click", "se/click"], ["tick", ""], ["", "se/click"]),
    select: first(["mouseclick", "se/click"], ["switch", "se/click"], ["", "se/click"]),
    ok: first(["confirm", "se/confirm"], ["", "se/confirm"], ["success", ""], ["chime", ""], ["", "se/notify"]),
    ng: first(["error", ""], ["back", "se/click"], ["", "se/notify"]),
  };

  const counts = {};
  for (const m of store.searchAssets({})) counts[m.kind || "image"] = (counts[m.kind || "image"] || 0) + 1;

  return {
    stage: slim(stage),
    accent,
    glow, dust, sounds, counts,
    total: Object.values(counts).reduce((a, b) => a + b, 0),
    stageCount: images.length,
  };
}
