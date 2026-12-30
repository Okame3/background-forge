// paths.js — background_assets のフォルダ規約と生成。分類は「出典元」ではなく「シーン用途」。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { KINDS, DEFAULT_KIND, normalizeKind, DEFAULT_CATEGORY_TREES } from "./kinds.js";

export const HERE = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
// 素材の置き場。既定はこの倉庫の background_assets/（Git には入れない）。
// 環境変数 BACKGROUNDFORGE_ASSETS_DIR で別の場所にできる（試験は一時フォルダを指す）。
export const ROOT = process.env.BACKGROUNDFORGE_ASSETS_DIR
  ? path.resolve(process.env.BACKGROUNDFORGE_ASSETS_DIR)
  : path.join(HERE, "background_assets");

// JSON を読む共通口。**BOM を必ず剥がす**。
// メモ帳や PowerShell の Set-Content は UTF-8 BOM を付けるので、人が config.json や
// categories.json を編集して保存すると JSON.parse が落ちる。従来は各所が catch{} で
// 握り潰していたため、**設定が丸ごと無視されたことに誰も気づけなかった**
// （config.json の port を変えたのに 7810 のまま／手で足したカテゴリが既定に戻る）。
// ※承認モードは ingest.js が `import ... with {type:"json"}` で読んでおり、
//   こちらは Node 側が BOM を剥がすので影響を受けない（2026-07-26 実測確認）。
// 読めなかった時は fallback を返しつつ、理由を stderr に出す。
export function readJson(file, fallback = null, { label = "" } = {}) {
  let text;
  try { text = fs.readFileSync(file, "utf8"); } catch { return fallback; }  // 無いのは正常
  try {
    return JSON.parse(text.replace(/^﻿/, ""));
  } catch (e) {
    console.error(`[BackgroundForge] ${label || file} を読めませんでした（既定値で続行）: ${e.message}`);
    return fallback;
  }
}

export const DIRS = {
  inbox: path.join(ROOT, "_inbox"),
  rejected: path.join(ROOT, "_rejected"),
  metadata: path.join(ROOT, "_metadata"),
  raw: path.join(ROOT, "raw"),
  ready: path.join(ROOT, "ready"),
  exports: path.join(ROOT, "exports"),
};

export const FILES = {
  sqlite: path.join(DIRS.metadata, "assets.sqlite"),
  index: path.join(DIRS.metadata, "assets.index.json"),
  credits: path.join(DIRS.metadata, "credits.md"),
  categories: path.join(DIRS.metadata, "categories.json"),
  tags: path.join(DIRS.metadata, "tags.json"),
  exportLog: path.join(DIRS.metadata, "export_log.json"),
  meta: path.join(DIRS.metadata, "assets"), // 個別 .meta.json 置き場（DBと二重化）
};

// カテゴリツリー（フォルダを掘る単位）。kind ごとに1本持つ。
// _metadata/categories.json があればそれを正とする（カテゴリ追加はファイル編集でできる）。
//
// 形式は2種類を受け付ける（後方互換）:
//   旧: { indoor:[...], outdoor:[...] }          … 値が全部配列 = 背景画像(image)の木とみなす
//   新: { image:{...}, motion:{...}, audio:{...}, ui:{...} }
// 旧形式のファイルは ensureTree() で新形式へ無損失変換する（既存のカテゴリ追加は保持される）。
function loadCategoryTrees() {
  const trees = {};
  for (const k of KINDS) trees[k] = DEFAULT_CATEGORY_TREES[k];
  // BOM 付きで保存されると、人が手で足したカテゴリが黙って消える（既定に戻る）ので readJson 経由。
  const raw = readJson(FILES.categories, null, { label: "categories.json" });
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const vals = Object.values(raw);
    if (vals.length && vals.every((v) => Array.isArray(v))) {
      trees.image = raw; // 旧形式
    } else {
      for (const k of KINDS) if (raw[k] && typeof raw[k] === "object" && !Array.isArray(raw[k])) trees[k] = raw[k];
    }
  }
  // 既定に増えたグループ／項目を足す（ファイル側の編集は消さない＝手で足したカテゴリは保持）。
  // これが無いと、エンジンに新カテゴリを追加しても既存の categories.json が古いままで効かない。
  for (const k of KINDS) {
    const def = DEFAULT_CATEGORY_TREES[k] || {};
    for (const [group, subs] of Object.entries(def)) {
      if (!trees[k][group]) { trees[k] = { ...trees[k], [group]: [...subs] }; continue; }
      const missing = subs.filter((s) => !trees[k][group].includes(s));
      if (missing.length) trees[k] = { ...trees[k], [group]: [...trees[k][group], ...missing] };
    }
  }
  return trees;
}

export const CATEGORY_TREES = loadCategoryTrees();
export const CATEGORY_TREE = CATEGORY_TREES[DEFAULT_KIND]; // 後方互換（背景画像の木）

const flatten = (tree) => Object.entries(tree || {}).flatMap(([g, subs]) => (subs || []).map((s) => `${g}/${s}`));

// kind のカテゴリ一覧（"outdoor/park" 形式）。
export function categoriesFor(kind) { return flatten(CATEGORY_TREES[normalizeKind(kind)]); }

// 全 kind のカテゴリ一覧。グループ名は kind をまたいで重複しない前提（＝カテゴリから kind が逆引きできる）。
export const CATEGORIES = KINDS.flatMap((k) => categoriesFor(k));

// カテゴリ文字列がどの kind のものかを逆引きする。不明なら null。
export function kindOfCategory(category) {
  for (const k of KINDS) if (categoriesFor(k).includes(category)) return k;
  return null;
}

// ready 配下の基点。image は既存パス（ready/<category>/）を維持し、他 kind だけ1階層挟む。
export function readyBase(kind) {
  const k = normalizeKind(kind);
  return k === DEFAULT_KIND ? DIRS.ready : path.join(DIRS.ready, k);
}

const mk = (p) => { if (!fs.existsSync(p)) fs.mkdirSync(p, { recursive: true }); };

// フォルダ一式を冪等に用意する。起動時に毎回呼んでよい。
export function ensureTree() {
  mk(ROOT);
  for (const d of Object.values(DIRS)) mk(d);
  mk(FILES.meta);
  for (const k of KINDS) for (const cat of categoriesFor(k)) mk(path.join(readyBase(k), cat));
  // categories.json を新形式で用意する（旧形式なら中身を image に移して書き直す＝カテゴリは失わない）。
  let needWrite = !fs.existsSync(FILES.categories);
  if (!needWrite) {
    try {
      const cur = readJson(FILES.categories, null, { label: "categories.json" });
      if (!cur) throw new Error("読めない");
      // 旧形式 / kind欠落 / 既定に増えたグループ・項目がファイルに無い、のいずれかなら書き戻す
      needWrite = Object.values(cur).every((v) => Array.isArray(v)) || KINDS.some((k) => !cur[k])
        || KINDS.some((k) => Object.entries(DEFAULT_CATEGORY_TREES[k] || {}).some(([g, subs]) =>
          !cur[k] || !cur[k][g] || subs.some((s) => !cur[k][g].includes(s))));
    } catch { needWrite = true; }
  }
  if (needWrite) fs.writeFileSync(FILES.categories, JSON.stringify(CATEGORY_TREES, null, 2));
  if (!fs.existsSync(FILES.tags)) fs.writeFileSync(FILES.tags, JSON.stringify({ tags: [] }, null, 2));
  return ROOT;
}

// 素材の名（asset_id）は、そのままファイルの名になる。「../」のような、フォルダを渡る字が入った名は使わない
// （入れると、台帳や倉庫の外の紙を、読む・消す・書き換える事ができてしまう）。
export const okAssetId = (id) => typeof id === "string" && id !== "" && !/[\\/:*?"<>|\x00-\x1f]/.test(id);
export function metaPath(assetId) {
  if (!okAssetId(assetId)) throw new Error("素材の名に使えない字が入っています: " + assetId);
  return path.join(FILES.meta, `${assetId}.meta.json`);
}

// asset_id からの各パス。category は "outdoor/residential_street" 形式。
// kind 省略時は image（＝既存の呼び出しはそのままの挙動）。rawExt 省略時は ext と同じ。
export function assetPaths(assetId, category, ext = "jpg", kind = DEFAULT_KIND, rawExt = ext) {
  const meta = metaPath(assetId); // 名に使えない字が在れば、ここで止まる（何も書く前）
  const base = readyBase(kind);
  const ready = path.join(base, category, `${assetId}.${ext}`);
  const thumb = path.join(base, category, `${assetId}.thumb.jpg`);
  const raw = path.join(DIRS.raw, `${assetId}.${rawExt}`);
  const rel = (p) => path.relative(ROOT, p).replaceAll("\\", "/");
  return {
    raw, ready, thumb, meta,
    readyRel: rel(ready),
    thumbRel: rel(thumb),
    rawRel: rel(raw),
  };
}
