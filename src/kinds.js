// kinds.js — 素材種別(kind)の定義と、種別ごとの内部処理を集約する唯一の場所。
// 思想: 台帳・出典・ライセンス・承認・export は全種別で共通（既存のまま）。
//       種別で違うのは「加工の仕方」と「プレビューの仕方」だけ。その差異をここに閉じ込める。
import fs from "node:fs";

// sharp（画像の加工）は、加工する時にだけ読む。ネイティブの部品なので、入っていない機械でも
// 検索・決まりの札の判定・音や SVG の取り込みは動くようにしておく。
let _sharp = null;
async function loadSharp() {
  if (!_sharp) _sharp = (await import("sharp")).default;
  return _sharp;
}

export const KINDS = ["image", "motion", "audio", "ui"];
export const DEFAULT_KIND = "image"; // kind 未指定＝背景画像（既存素材との互換）
export const isKind = (k) => KINDS.includes(k);
export const normalizeKind = (k) => (isKind(k) ? k : DEFAULT_KIND);

// 表示用の日本語名（UI/CLI用）。
export const KIND_LABEL = { image: "背景画像", motion: "動的素材", audio: "音素材", ui: "UI素材" };

// asset_id の接頭辞。image は、種別を足す前からある素材と揃えるため "bg" を維持する。
export const KIND_PREFIX = { image: "bg", motion: "mo", audio: "au", ui: "ui" };

// kind 別の既定カテゴリ木。_metadata/categories.json があればそちらが正（paths.js が読む）。
export const DEFAULT_CATEGORY_TREES = {
  image: {
    indoor: ["room", "classroom", "office", "laboratory", "hallway", "cafe"],
    outdoor: ["residential_street", "shopping_arcade", "station", "park", "forest", "lake", "seaside"],
    special: ["dark", "fantasy", "ruins", "abstract"],
  },
  motion: {
    effect: ["particle", "fire", "smoke", "light", "magic", "weather"],
    transition: ["fade", "wipe", "glitch", "flash"],
    loading: ["spinner", "progress", "dots"],
    ambient: ["loop_bg", "water", "cloud", "crowd"],
  },
  audio: {
    bgm: ["calm", "tense", "cheerful", "sad", "epic", "ambient_music"],
    se: ["click", "confirm", "cancel", "notify", "success", "error", "impact", "whoosh"],
    ambience: ["room_tone", "street", "nature", "rain", "crowd", "machine"],
    voice: ["narration", "character", "system"],
  },
  ui: {
    button: ["primary", "secondary", "icon_button", "toggle"],
    frame: ["window", "card", "border", "ornament"],
    panel: ["dialog", "tooltip", "header", "sidebar"],
    icon: ["action", "navigation", "status", "media", "social"],
    divider: ["line", "ornament_divider"],
    // エフェクト。生成する動くもの（spinner〜sparkle）と、
    // 取り込んだ透過PNGスプライト（particle〜splat）が同居する。
    // 透過PNGを image ではなく ui に置くのは、image だと16:9加工で潰れて透過も失われるため。
    effect: ["spinner", "dots", "pulse", "ring", "shine", "sparkle", "particle", "smoke", "light", "splat", "flare"],
  },
};

// 受け入れる拡張子（取り込み時の判定用）。
export const KIND_EXT = {
  image: ["jpg", "jpeg", "png", "webp"],
  motion: ["gif", "webm", "mp4", "apng"],
  audio: ["mp3", "ogg", "wav", "m4a", "flac"],
  ui: ["svg", "png", "webp", "css", "json"],
};

// kind 別の既定拡張子（拡張子が判別できなかった時の落とし所）。
const FALLBACK_EXT = { image: "jpg", motion: "mp4", audio: "mp3", ui: "svg" };

// URL / MIME / ファイル名から拡張子を拾う。取れなければ kind の既定。
export function guessExt(kind, { url = "", mime = "", filename = "" } = {}) {
  const k = normalizeKind(kind);
  const allowed = KIND_EXT[k];
  const fromMime = String(mime).toLowerCase().split(";")[0].split("/")[1] || "";
  const norm = (e) => {
    let x = String(e).toLowerCase().replace(/^\./, "");
    if (x === "jpeg") x = k === "image" ? "jpg" : x;
    if (x === "quicktime") x = "mp4";
    if (x === "mpeg") x = "mp3";
    if (x === "x-wav" || x === "wave") x = "wav";
    if (x === "svg+xml") x = "svg";
    return x;
  };
  const candidates = [
    norm(fromMime),
    norm((String(filename).match(/\.([a-z0-9]+)$/i) || [])[1] || ""),
    norm((String(url).split("?")[0].match(/\.([a-z0-9]+)$/i) || [])[1] || ""),
  ];
  for (const c of candidates) if (c && allowed.includes(c)) return c;
  return FALLBACK_EXT[k];
}

// ready に置く時の拡張子。image だけは従来通り常に jpg へ正規化する（既存挙動を変えない）。
export function readyExt(kind, srcExt) {
  return normalizeKind(kind) === "image" ? "jpg" : srcExt;
}

// ── 加工 ──────────────────────────────────────────────────────────
// P は paths.assetPaths() の戻り。thumbBuf は動画向け（APIが返す静止画）。
// 戻り値: { thumbMade: bool, thumbIsReady: bool }  ※thumbIsReady = ready 自体をサムネに使う
export async function processAsset(kind, buf, P, cfg, thumbBuf = null) {
  const k = normalizeKind(kind);
  fs.writeFileSync(P.raw, buf); // raw（オリジナル）は全種別で必ず残す

  if (k === "image") {
    // 既存の背景画像パイプライン。ここは一切変えない。
    const sharp = await loadSharp();
    await sharp(buf).resize(cfg.readyWidth, cfg.readyHeight, { fit: "cover", position: "attention" }).jpeg({ quality: 88 }).toFile(P.ready);
    await sharp(buf).resize(cfg.thumbWidth, cfg.thumbHeight, { fit: "cover", position: "attention" }).jpeg({ quality: 80 }).toFile(P.thumb);
    return { thumbMade: true, thumbIsReady: false };
  }

  // image 以外は「原本のまま」置く。変換するとアニメーションや音が壊れるため。
  fs.copyFileSync(P.raw, P.ready);

  if (k === "motion") {
    // サムネ: APIの静止画があればそれを、無ければ 1 フレーム目を sharp で抜く（gif/apng は読める）。
    try {
      const src = thumbBuf || buf;
      const sharp = await loadSharp();
      await sharp(src, { animated: false }).resize(cfg.thumbWidth, cfg.thumbHeight, { fit: "cover", position: "attention" }).jpeg({ quality: 80 }).toFile(P.thumb);
      return { thumbMade: true, thumbIsReady: false };
    } catch {
      // webm/mp4 で静止画が無い場合。サムネ無しでも台帳としては成立させる（UI側で代替表示）。
      return { thumbMade: false, thumbIsReady: false };
    }
  }

  if (k === "ui") {
    // SVG/PNG はその形式のまま。ready 自体をサムネとして使う（劣化させない）。
    return { thumbMade: false, thumbIsReady: true };
  }

  // audio: サムネ無し。UI 側はアイコン表示＋<audio> で試聴する。
  return { thumbMade: false, thumbIsReady: false };
}

// ── 承認ゲートの対象項目 ──────────────────────────────────────────
// people/logo/watermark の目視確認は「写っているもの」がある種別にしか意味が無い。
// audio/ui にこれを課すと配布モードで永久に承認できなくなるため、種別で出し分ける。
export function visualChecksRequired(kind) {
  const k = normalizeKind(kind);
  return k === "image" || k === "motion";
}
