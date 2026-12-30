// catalog.js — ファイル真実の管理。assets.index.json / credits.md / .meta.json。
// SQLite が無くても、ここだけで素材台帳が成立する（DBは検索補助）。
import fs from "node:fs";
import { FILES, ROOT, okAssetId, metaPath } from "./paths.js";
import path from "node:path";
import { noticeBlock, noticeFor, usageHints } from "./attribution.js";
import { creditText } from "./policies/index.js";
import cfg from "../config.json" with { type: "json" };

// そのまま貼れるクレジットの一行。取り込みの時に作った物があればそれ、無ければ札の型から今作る。
const creditLine = (m) => m.credit_text || creditText({ ...m, title: m.display_name }, { appName: cfg.appName || "background-forge" });

const readJson = (p, fb) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return fb; } };

// 個別 .meta.json を書く（DBと二重化。エラー時にmetaだけ欠落を避けるため先に確実に残す）。
export function writeMeta(metaPath, meta) {
  fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2));
}

// 全 .meta.json を走査して軽量カタログ index.json を再生成。
export function rebuildIndex() {
  const dir = FILES.meta;
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(".meta.json")) : [];
  const assets = files.map((f) => readJson(path.join(dir, f), null)).filter(Boolean).map((m) => ({
    asset_id: m.asset_id,
    kind: m.kind || "image", // kind が無い＝既存の背景画像（メタは書き換えない）
    display_name: m.display_name,
    category: m.scene_category,
    tags: m.tags || [],
    ready_path: m.ready_path,
    thumb_path: m.thumb_path,
    source: m.source,
    license_status: m.license_status,
    credit_required: m.credit_required,
    commercial_use: m.commercial_use,
    approval_status: m.approval_status,
  }));
  fs.writeFileSync(FILES.index, JSON.stringify({ generated_at: new Date().toISOString(), count: assets.length, assets }, null, 2));
  // タグ集計も更新
  const tagSet = new Set();
  assets.forEach((a) => (a.tags || []).forEach((t) => tagSet.add(t)));
  fs.writeFileSync(FILES.tags, JSON.stringify({ tags: [...tagSet].sort() }, null, 2));
  return assets.length;
}

// credits.md を全 .meta.json から再生成。
export function rebuildCredits() {
  const dir = FILES.meta;
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(".meta.json")) : [];
  const metas = files.map((f) => readJson(path.join(dir, f), null)).filter(Boolean);
  let md = "# Background Credits\n\n";
  md += `> 自動生成。最終更新 ${new Date().toISOString()}\n\n`;
  md += noticeBlock(metas); // 提供元プラットフォームの表示義務（素材ごとのクレジットとは別）
  for (const m of metas) {
    md += `## ${m.asset_id}\n\n`;
    md += `- Display name: ${m.display_name}\n`;
    md += `- Kind: ${m.kind || "image"}\n`;
    md += `- Source: ${m.source}\n`;
    md += `- Author: ${m.author || "(unknown)"}\n`;
    if (m.author_url) md += `- Author URL: ${m.author_url}\n`;
    md += `- URL: ${m.source_url || ""}\n`;
    md += `- License: ${m.license || ""}\n`;
    if (m.license_url) md += `- License URL: ${m.license_url}\n`;
    md += `- Credit text: ${creditLine(m)}\n`;
    md += `- License status: ${m.license_status}\n`;
    md += `- Credit required: ${m.credit_required ? "Yes" : "No"}\n`;
    md += `- Credit recommended: ${m.credit_recommended ? "Yes" : "No"}\n`;
    md += `- Downloaded: ${m.downloaded_at || ""}\n\n`;
  }
  fs.writeFileSync(FILES.credits, md);
  return metas.length;
}

// 指定素材の1エントリ分の credit テキスト（export先への追記用）。
export function creditBlock(meta) {
  const n = noticeFor(meta.source);
  return [
    `## ${meta.asset_id}`,
    ``,
    `- Display name: ${meta.display_name}`,
    `- Kind: ${meta.kind || "image"}`,
    `- Source: ${meta.source}`,
    `- Author: ${meta.author || "(unknown)"}`,
    // 作者のページとライセンスの URL（CC BY は、ライセンスの名前とその URI の両方を求める）
    ...(meta.author_url ? [`- Author URL: ${meta.author_url}`] : []),
    `- URL: ${meta.source_url || ""}`,
    `- License: ${meta.license || ""} (${meta.license_status})`,
    ...(meta.license_url ? [`- License URL: ${meta.license_url}`] : []),
    `- Credit text: ${creditLine(meta)}`,
    `- Credit required: ${meta.credit_required ? "Yes" : "No"}`,
    // 提供元プラットフォームの表示義務（作者クレジットとは別に課されるもの）
    ...(n ? [`- Platform notice: ${n.required ? "【必須】" : "【推奨】"} ${n.notice}${n.url ? " — " + n.url : ""}`] : []),
    // 組み込み方が普通と違う素材（黒背景の加算合成など）は使い方も残す
    ...usageHints(meta).map((h) => `- 使い方（${h.label}）: ${h.how}`),
    ``,
  ].join("\n");
}

// 名に使えない字が在る物は「無い」と答える（更新・承認・書き出し・削除は、みなここを先に通る）。
export function loadMeta(assetId) {
  return okAssetId(assetId) ? readJson(metaPath(assetId), null) : null;
}

// 同一素材（source + source_asset_id）を既存台帳から探す。重複採用の検知に使う。
export function findBySource(source, sourceAssetId) {
  return allMeta().find((m) => m.source === source && String(m.source_asset_id) === String(sourceAssetId)) || null;
}

export function allMeta() {
  const dir = FILES.meta;
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(".meta.json")) : [];
  return files.map((f) => readJson(path.join(dir, f), null)).filter(Boolean);
}

export { ROOT };
