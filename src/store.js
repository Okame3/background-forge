// store.js — ローカル素材台帳の操作（検索/取得/更新/承認/export/シーン提案）。
// 真実は .meta.json。ここは meta を読み書きし、書いたら index/credits を再生成する。
import fs from "node:fs";
import path from "node:path";
import { FILES, DIRS, ROOT, CATEGORIES, categoriesFor, assetPaths, metaPath } from "./paths.js";
import { allMeta, loadMeta, writeMeta, rebuildIndex, rebuildCredits, creditBlock } from "./catalog.js";
import { normalizeKind, KINDS } from "./kinds.js";
import { noticeFor } from "./attribution.js";
import { approvalGate } from "./license.js";
import { exportDecision } from "./policies/index.js";
import { expandQuery } from "./query.js";
import * as db from "./db.js";

const nowIso = () => new Date().toISOString();
const asBool = (v) => v === true || v === "true" || v === "1" || v === 1;

// ── 検索/絞り込み ──
// filters: { category, tags(csv), source, license_status, approval_status,
//            commercial_use, credit_required, people_detected, logo_detected, q, approvedOnly }
export function searchAssets(filters = {}) {
  let items = allMeta();
  const f = filters;
  // kind: 省略＝全種別。カンマ区切りで複数指定可（例 "audio,motion"）。
  if (f.kind) {
    const want = String(f.kind).split(",").map((s) => s.trim()).filter(Boolean).map(normalizeKind);
    items = items.filter((m) => want.includes(normalizeKind(m.kind)));
  }
  if (f.category) items = items.filter((m) => m.scene_category === f.category || m.scene_category?.startsWith(f.category + "/") || m.scene_category?.split("/")[0] === f.category);
  if (f.source) items = items.filter((m) => m.source === f.source);
  if (f.license_status) items = items.filter((m) => m.license_status === f.license_status);
  if (f.approval_status) items = items.filter((m) => m.approval_status === f.approval_status);
  if (f.approvedOnly) items = items.filter((m) => m.approval_status === "approved");
  if (f.commercial_use != null && f.commercial_use !== "") items = items.filter((m) => m.commercial_use === asBool(f.commercial_use));
  if (f.credit_required != null && f.credit_required !== "") items = items.filter((m) => m.credit_required === asBool(f.credit_required));
  if (f.people_detected != null && f.people_detected !== "") items = items.filter((m) => m.people_detected === asBool(f.people_detected));
  if (f.logo_detected != null && f.logo_detected !== "") items = items.filter((m) => m.logo_detected === asBool(f.logo_detected));
  if (f.tags) {
    const want = String(f.tags).split(",").map((s) => s.trim()).filter(Boolean);
    items = items.filter((m) => want.every((t) => (m.tags || []).includes(t)));
  }
  if (f.q) {
    const q = String(f.q).toLowerCase();
    items = items.filter((m) => (m.display_name || "").toLowerCase().includes(q) || (m.asset_id || "").toLowerCase().includes(q) || (m.tags || []).some((t) => t.includes(q)));
  }
  items.sort((a, b) => (b.created_at || "").localeCompare(a.created_at || ""));
  return items;
}

export function getAsset(id) { return loadMeta(id); }

// ── 更新 ── 編集可能フィールドだけ patch。承認は別関数（approveAsset）経由に限定。
const EDITABLE = new Set([
  "display_name", "scene_category", "tags", "author", "author_url", "license", "license_url", "license_status",
  "credit_required", "credit_recommended", "commercial_use", "redistribution_allowed",
  "people_checked", "people_detected", "logo_checked", "logo_detected", "watermark_checked", "watermark_detected",
  "notes", "source", "source_url",
]);

export function updateAsset(id, patch = {}) {
  const meta = loadMeta(id);
  if (!meta) throw new Error("素材が無い: " + id);
  for (const [k, v] of Object.entries(patch)) {
    if (!EDITABLE.has(k)) continue;
    if (k === "tags") meta.tags = Array.isArray(v) ? v : String(v).split(",").map((s) => s.trim()).filter(Boolean);
    else if (["credit_required", "credit_recommended", "commercial_use", "redistribution_allowed", "people_checked", "people_detected", "logo_checked", "logo_detected", "watermark_checked", "watermark_detected"].includes(k)) meta[k] = asBool(v);
    else meta[k] = v;
  }
  // category 変更時は ready/thumb を移動しておく（パスの一貫性）。同じ kind のカテゴリにだけ移せる。
  if (patch.scene_category && categoriesFor(meta.kind).includes(patch.scene_category)) {
    moveCategory(meta, patch.scene_category);
  }
  meta.updated_at = nowIso();
  persist(meta);
  return meta;
}

function moveCategory(meta, newCat) {
  const kind = normalizeKind(meta.kind);
  const ext = meta.file_ext || "jpg";
  const thumbWasReady = !!meta.thumb_path && meta.thumb_path === meta.ready_path; // ui: ready 自体がサムネ
  const P = assetPaths(meta.asset_id, newCat, ext, kind, ext);
  const oldReady = path.join(ROOT, meta.ready_path);
  try { fs.mkdirSync(path.dirname(P.ready), { recursive: true }); } catch {}
  try { if (fs.existsSync(oldReady)) fs.renameSync(oldReady, P.ready); } catch {}
  if (meta.thumb_path && !thumbWasReady) {
    const oldThumb = path.join(ROOT, meta.thumb_path);
    try { if (fs.existsSync(oldThumb)) fs.renameSync(oldThumb, P.thumb); } catch {}
  }
  meta.scene_category = newCat;
  meta.ready_path = P.readyRel;
  meta.thumb_path = thumbWasReady ? P.readyRel : meta.thumb_path ? P.thumbRel : "";
}

// ── 承認 ── 唯一のゲート。people/logo/watermark チェック＋ライセンス充足が無いと通さない。
export function approveAsset(id) {
  const meta = loadMeta(id);
  if (!meta) throw new Error("素材が無い: " + id);
  const gate = approvalGate(meta);
  if (!gate.ok) return { ok: false, reasons: gate.reasons, meta };
  meta.approval_status = "approved";
  meta.updated_at = nowIso();
  persist(meta);
  return { ok: true, meta };
}

// approved を取り消す（needs_review へ戻す）。
export function unapproveAsset(id) {
  const meta = loadMeta(id);
  if (!meta) throw new Error("素材が無い: " + id);
  meta.approval_status = "needs_review";
  meta.updated_at = nowIso();
  persist(meta);
  return meta;
}

function persist(meta) {
  writeMeta(metaPath(meta.asset_id), meta);
  db.upsertAsset(meta);
  rebuildIndex();
  rebuildCredits();
}

// 書き出しの門で止まった時の知らせ。gate に、止めた訳・未確認の一覧・進め方が入る。
export class ExportBlocked extends Error {
  constructor(gate) { super(gate.reason); this.name = "ExportBlocked"; this.gate = gate; }
}

// ── export ── approved のみ。ready を target_dir へコピー、credit 追記、履歴記録。
// opts: { target_project, target_dir, include_credit, out_name, destination, commercial, confirm }
//   destination … 公開先（personal＝手元だけ／work＝作品の一部として公開／standalone＝素材のまま配る）。必ず要る。
//   commercial  … 商用か。confirm … 確認の記録 { by, basis, role }。
// 取り込みの承認（approved）は「手元の作業に使える」印。公開先が work / standalone の時は、
// 書き出しの門（policies の exportDecision）が、再配布の可否・提供元の札・素材のライセンスを見る。通らなければ ExportBlocked を投げる。
export function exportAsset(id, opts = {}) {
  const meta = loadMeta(id);
  if (!meta) throw new Error("素材が無い: " + id);
  if (meta.approval_status !== "approved") throw new Error("approved でない素材は export できない: " + meta.approval_status);
  const gate = exportDecision(meta, { destination: opts.destination, commercial: opts.commercial, confirm: opts.confirm });
  if (!gate.ok) throw new ExportBlocked(gate);

  const project = opts.target_project || "game_project";
  const kind = normalizeKind(meta.kind);
  // 既定の出力先フォルダ名は kind 別（背景は従来通り backgrounds）。
  const DEFAULT_DIR = { image: "backgrounds", motion: "motion", audio: "audio", ui: "ui" };
  // target_dir が絶対パスならそこへ。相対なら exports/<project>/<target_dir> 配下へ。
  let destDir;
  if (opts.target_dir && path.isAbsolute(opts.target_dir)) destDir = opts.target_dir;
  else {
    destDir = path.join(DIRS.exports, project, opts.target_dir || DEFAULT_DIR[kind]);
    // 相対の道は exports/ の中だけ。「..」で外へ出る時は、書く前に止める（企画の名の方に入っていても同じ）。
    const rel = path.relative(DIRS.exports, destDir);
    if (rel === ".." || rel.startsWith(".." + path.sep) || path.isAbsolute(rel)) {
      throw new Error("相対の書き出し先で exports/ の外へは書き出せません（外へ出す時は絶対パスで指定してください）: " + [project, opts.target_dir].filter(Boolean).join(" / "));
    }
  }
  fs.mkdirSync(destDir, { recursive: true });

  const src = path.join(ROOT, meta.ready_path);
  // 拡張子は実ファイルに合わせる（決め打ちだと mp3 が .jpg で出てしまう）。
  const ext = (path.extname(src) || ".jpg").replace(/^\./, "");
  // out_name で出力ファイル名を差し替え可（長大な asset_id 名の回避）。パス区切り等は除去
  const base = opts.out_name
    ? String(opts.out_name).replace(/[\\/:*?"<>|]/g, "_").replace(new RegExp(`\\.${ext}$|\\.jpe?g$`, "i"), "")
    : meta.asset_id;
  const destFile = path.join(destDir, `${base}.${ext}`);
  fs.copyFileSync(src, destFile);

  // credits: 素材のクレジットに加えて、提供元プラットフォームの表示義務も残す。
  // 表示義務は素材のライセンスに関係なく課されるので、include_credit の条件とは別に必ず書く。
  // 表示義務はファイル先頭の専用ブロックに集約する（公開前にそこだけ見れば済むように）。
  const creditsPath = path.join(destDir, "credits.md");
  const wantCredit = opts.include_credit !== false && (meta.credit_required || opts.include_credit === true || meta.credit_recommended);
  const notice = noticeFor(meta.source);
  if (wantCredit || notice) {
    writeCredits(creditsPath, project, notice, wantCredit ? creditBlock(meta) : "");
  }

  const rec = { asset_id: id, target_project: project, target_dir: destDir, exported_path: destFile, include_credit: opts.include_credit !== false, exported_at: nowIso(),
    // どの公開先として、どの門の通り方で出したか（確認の記録で通した時は、誰が・何を根拠に、も残す）。
    destination: gate.destination, gate_mode: gate.mode, gate_reason: gate.reason,
    ...(gate.confirmation ? { confirmation: gate.confirmation, confirmed_items: gate.confirmed_items } : {}),
    cautions: gate.judgement?.cautions || [] };
  if (gate.confirmation) {
    meta.confirmations = [...(meta.confirmations || []), { step: "export", destination: gate.destination, items: gate.confirmed_items, ...gate.confirmation, via: String(opts.via || ""), at: rec.exported_at }];
    meta.updated_at = rec.exported_at;
    writeMeta(metaPath(meta.asset_id), meta);
    db.upsertAsset(meta);
  }
  appendExportLog(rec);
  db.recordExport(rec);
  return rec;
}

// 書き出し先の credits.md を組み立てる。
// 構成: 見出し → 【表示義務】ブロック（提供元ごとに1回だけ） → 素材ごとのクレジット（追記）
const NOTICE_BEGIN = "<!-- platform-notices -->";
const NOTICE_END = "<!-- /platform-notices -->";

function writeCredits(creditsPath, project, notice, assetBlock) {
  let text = "";
  try { text = fs.readFileSync(creditsPath, "utf8"); } catch { text = ""; }

  if (!text.includes(NOTICE_BEGIN)) {
    text = `# Credits (${project})\n\n` +
      `## 提供元プラットフォームの表示義務\n\n` +
      `> 素材ごとの作者クレジットとは別に、提供元が利用規約で求めている表示です。\n` +
      `> 公開・配布するときは、下記を画面またはクレジット表記に掲示してください。\n\n` +
      `${NOTICE_BEGIN}\n${NOTICE_END}\n\n---\n\n` + text;
  }

  if (notice && !text.includes(notice.notice)) {
    let line = `- ${notice.required ? "**【必須】**" : "【推奨】"} ${notice.notice}`;
    if (notice.url) line += ` — ${notice.url}`;
    line += "\n";
    if (notice.detail) line += `  - ${notice.detail}\n`;
    text = text.replace(NOTICE_END, line + NOTICE_END);
  }

  if (assetBlock) {
    if (!text.endsWith("\n")) text += "\n";
    text += assetBlock;
  }
  fs.writeFileSync(creditsPath, text);
}

function appendExportLog(rec) {
  let log = [];
  try { log = JSON.parse(fs.readFileSync(FILES.exportLog, "utf8")); } catch {}
  log.push(rec);
  fs.writeFileSync(FILES.exportLog, JSON.stringify(log, null, 2));
}

// ── 削除 ── raw/ready/thumb/meta を消してカタログ再生成。台帳から完全に外す。
export function deleteAsset(id) {
  const meta = loadMeta(id);
  if (!meta) throw new Error("素材が無い: " + id);
  for (const rel of [meta.raw_path, meta.ready_path, meta.thumb_path]) {
    if (!rel) continue;
    try { fs.unlinkSync(path.join(ROOT, rel)); } catch {}
  }
  try { fs.unlinkSync(metaPath(id)); } catch {}
  rebuildIndex();
  rebuildCredits();
  return { ok: true, deleted: id };
}

// kind 省略時は全種別のカテゴリ（従来と同じく単純な配列）。kind 指定でその種別だけ。
export function categories(kind) { return kind ? categoriesFor(kind) : CATEGORIES; }
// kind 別に分けた形（UIのタブ用）。
export function categoriesByKind() {
  return Object.fromEntries(KINDS.map((k) => [k, categoriesFor(k)]));
}
export function tags() {
  const set = new Set();
  allMeta().forEach((m) => (m.tags || []).forEach((t) => set.add(t)));
  return [...set].sort();
}
export function credits(id) {
  if (id) { const m = loadMeta(id); return m ? creditBlock(m) : ""; }
  try { return fs.readFileSync(FILES.credits, "utf8"); } catch { return ""; }
}

// ── シーン提案 ── 自然文から approved 素材を推す（クエリ展開＋タグ/カテゴリ/avoid でスコア）。
// input: { scene, mood, aspect_ratio, avoid[] }
export function suggestForScene(input = {}) {
  const text = `${input.scene || ""} ${input.mood || ""}`.trim();
  const terms = new Set();
  expandQuery(text).forEach((q) => q.toLowerCase().split(/\s+/).forEach((w) => w && terms.add(w)));
  text.toLowerCase().split(/\s+/).forEach((w) => w && terms.add(w));
  const avoid = (input.avoid || []).map((s) => String(s).toLowerCase());

  const pool = searchAssets({ approvedOnly: true, kind: input.kind || "" });
  const scored = pool.map((m) => {
    let score = 0;
    const hay = `${m.display_name} ${m.scene_category} ${(m.tags || []).join(" ")}`.toLowerCase();
    for (const t of terms) if (t.length > 1 && hay.includes(t)) score += 2;
    // avoid: 人物/ロゴ/透かしを避ける
    if (avoid.includes("people") && m.people_detected) score -= 100;
    if (avoid.includes("logo") && m.logo_detected) score -= 100;
    if (avoid.includes("watermark") && m.watermark_detected) score -= 100;
    return { m, score };
  }).filter((x) => x.score > -50).sort((a, b) => b.score - a.score);

  return scored.slice(0, 8).map(({ m }) => ({
    asset_id: m.asset_id, kind: normalizeKind(m.kind), display_name: m.display_name, path: m.ready_path,
    source: m.source, license_status: m.license_status, credit_required: m.credit_required, tags: m.tags,
  }));
}

export { ROOT };
