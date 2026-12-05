// packs.js — CC0素材パックの取り込み。
// 検索APIを持たない提供元（Kenney等）から、決まったパックだけを取り込むための口。
// クローラではなく「既知のパックの取り込み」に限定する理由:
//   ・出典（作者・ライセンス・配布ページ）を必ず記録できる＝BackgroundForgeの前提を壊さない
//   ・ライセンスが確定しているものだけを対象にできる（混在サイトから拾わない）
import { extractFiles } from "./zip.js";
import { adoptManual } from "./ingest.js";
import { allMeta, rebuildIndex, rebuildCredits } from "./catalog.js";
import { UA_HEADERS } from "./useragent.js";

// 取り込めるパックの台帳。増やす時はここに1行足す。
// exts は優先順（先に見つかった形式だけを使う＝ogg/wav両方入っているパックで二重取り込みを防ぐ）
export const PACKS = [
  // ── エフェクト（透過PNG。kind=ui にするのは、image だと16:9加工で潰れて透過も失われるため） ──
  // 注意: Kenneyのエフェクト系は「透過版」と「黒背景版」を同じファイル名で二重に同梱している。
  // 透過版だけを取り込む（黒背景版は screen 合成前提で、透過版があれば不要）。
  { id: "kenney-particles", label: "Kenney Particle Pack", page: "https://kenney.nl/assets/particle-pack",
    kind: "ui", category: "effect/particle", exts: [["png"]], tags: ["alpha", "sprite"],
    skipDirs: ["Black background", "Unity samples", "Spritesheet"], about: "粒子・光・煙の素材 96点（512×512・透過PNG）" },
  { id: "kenney-smoke", label: "Kenney Smoke Particles", page: "https://kenney.nl/assets/smoke-particles",
    kind: "ui", category: "effect/smoke", exts: [["png"]], tags: ["alpha", "sprite"],
    skipDirs: ["Black background", "Unity samples", "Spritesheet"], about: "煙のパーティクル素材" },
  // Light Masks は同じ152枚を Default / Inverted / Transparent の3種で同梱している。透過版だけ取る。
  { id: "kenney-light-masks", label: "Kenney Light Masks", page: "https://kenney.nl/assets/light-masks",
    kind: "ui", category: "effect/light", exts: [["png"]], tags: ["alpha", "sprite"],
    onlyDirs: ["Transparent"], about: "光・フレアのマスク素材 152点（透過版）" },
  { id: "kenney-splat", label: "Kenney Splat Pack", page: "https://kenney.nl/assets/splat-pack",
    kind: "ui", category: "effect/splat", exts: [["png"]], tags: ["alpha", "sprite"],
    skipDirs: ["Black background", "Unity samples", "Spritesheet"], about: "飛沫・インクの素材" },
  // ── 音（効果音。CC0なのでクレジット不要・再配布可） ──
  { id: "kenney-interface-sounds", label: "Kenney Interface Sounds", page: "https://kenney.nl/assets/interface-sounds",
    kind: "audio", category: "se/click", exts: [["ogg"], ["wav"], ["mp3"]], tags: ["ui_sound"], about: "UI操作音（クリック・決定・キャンセル）" },
  { id: "kenney-ui-audio", label: "Kenney UI Audio", page: "https://kenney.nl/assets/ui-audio",
    kind: "audio", category: "se/click", exts: [["ogg"], ["wav"], ["mp3"]], tags: ["ui_sound"], about: "UI音の別バリエーション" },
  { id: "kenney-impact-sounds", label: "Kenney Impact Sounds", page: "https://kenney.nl/assets/impact-sounds",
    kind: "audio", category: "se/impact", exts: [["ogg"], ["wav"], ["mp3"]], tags: [], about: "衝撃・打撃音" },
  { id: "kenney-digital-audio", label: "Kenney Digital Audio", page: "https://kenney.nl/assets/digital-audio",
    kind: "audio", category: "se/notify", exts: [["ogg"], ["wav"], ["mp3"]], tags: [], about: "電子音・通知音" },
  { id: "kenney-sci-fi-sounds", label: "Kenney Sci-fi Sounds", page: "https://kenney.nl/assets/sci-fi-sounds",
    kind: "audio", category: "se/notify", exts: [["ogg"], ["wav"], ["mp3"]], tags: [], about: "SF風の効果音" },
  { id: "kenney-rpg-audio", label: "Kenney RPG Audio", page: "https://kenney.nl/assets/rpg-audio",
    kind: "audio", category: "se/confirm", exts: [["ogg"], ["wav"], ["mp3"]], tags: [], about: "RPG向けの効果音" },
  { id: "kenney-music-jingles", label: "Kenney Music Jingles", page: "https://kenney.nl/assets/music-jingles",
    kind: "audio", category: "bgm/cheerful", exts: [["ogg"], ["wav"], ["mp3"]], tags: ["short"], about: "短い楽曲（勝利・失敗などの区切り音）" },
  // ── UI部品 ──
  // UI Pack は 82部品 × 5色 × 2形式（PNG/Vector）を同梱している。
  // 全部入れると800点超えて図鑑が使い物にならないので、ベクター(SVG)のグレー1色だけ取る。
  // SVGなので使う側で好きな色に変えられる＝色違いを持つ意味が薄い。
  { id: "kenney-ui-pack", label: "Kenney UI Pack", page: "https://kenney.nl/assets/ui-pack",
    kind: "ui", category: "frame/card", exts: [["svg"], ["png"]], tags: ["sprite"],
    onlyDirs: ["Vector/Grey"], about: "ボタン・枠・パネルの部品 82点（SVG・グレー／色は自由に変更可）" },
];

export const packById = (id) => PACKS.find((p) => p.id === id) || null;

const UA = UA_HEADERS;

// 配布ページから .zip の直リンクを解決する（URLにハッシュが入るため決め打ちできない）。
export async function resolveZipUrl(pack) {
  const res = await fetch(pack.page, { headers: UA });
  if (!res.ok) throw new Error(`配布ページを開けません: ${pack.page} (${res.status})`);
  const html = await res.text();
  const m = html.match(/https?:\/\/[^"'\s]+\.zip/i) || html.match(/href="([^"]+\.zip)"/i);
  if (!m) throw new Error(`ZIPのリンクが見つかりません: ${pack.page}`);
  const url = m[0].startsWith("http") ? m[0] : new URL(m[1], pack.page).href;
  return url.replace(/&amp;/g, "&");
}

// パックを取り込む。onProgress({phase, done, total, name}) で進捗を通知。
export async function importPack(id, { onProgress = () => {}, limit = 0 } = {}) {
  const pack = packById(id);
  if (!pack) throw new Error("未知のパック: " + id);

  onProgress({ phase: "resolve", done: 0, total: 0 });
  const zipUrl = await resolveZipUrl(pack);

  onProgress({ phase: "download", done: 0, total: 0, name: zipUrl.split("/").pop() });
  const res = await fetch(zipUrl, { headers: UA, redirect: "follow" });
  if (!res.ok) throw new Error(`ZIPを取得できません (${res.status})`);
  const zip = Buffer.from(await res.arrayBuffer());

  // 形式は優先順に試し、最初に見つかった1種類だけを使う（ogg/wav 二重取り込みの回避）
  let files = [];
  const skipDirs = ["__MACOSX", ...(pack.skipDirs || [])];
  for (const exts of pack.exts) {
    files = extractFiles(zip, { exts, skipDirs, onlyDirs: pack.onlyDirs || [] });
    if (files.length) break;
  }
  if (!files.length) throw new Error("取り込める形式のファイルが見つかりません");
  // パックの見本画像（Preview.png 等）は素材ではないので除く
  files = files.filter((f) => !/^(preview|sample|thumbnail|banner)/i.test(f.base));
  if (limit > 0) files = files.slice(0, limit);

  const result = { pack: pack.id, label: pack.label, zipUrl, zipMB: +(zip.length / 1024 / 1024).toFixed(1), total: files.length, imported: 0, skipped: 0, failed: 0, errors: [] };

  // 取り込み済みの一覧を先に1回だけ作る。
  // 1点ごとに台帳を検索すると全 .meta.json を読み直すので、点数が増えるほど猛烈に遅くなる。
  const already = new Set(allMeta().filter((m) => m.source === "kenney").map((m) => String(m.source_asset_id)));

  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    // ZIP内のパスまで含めて識別する（同名ファイルが別フォルダにあるパックがあるため）
    const srcId = `${pack.id}/${f.name}`;
    onProgress({ phase: "import", done: i, total: files.length, name: f.base });
    try {
      if (already.has(srcId)) { result.skipped++; continue; } // 取り込み済み
      already.add(srcId);
      await adoptManual(f.buf, {
        source: "kenney",
        source_asset_id: srcId,
        source_url: pack.page,
        author: "Kenney",
        license_raw: "CC0",
        title: f.base.replace(/\.[a-z0-9]+$/i, ""),
        filename: f.base,
      }, {
        kind: pack.kind,
        category: pack.category,
        tags: [...(pack.tags || []), "kenney"],
        display_name: f.base.replace(/\.[a-z0-9]+$/i, "").replace(/[_-]+/g, " "),
        slug: f.base.replace(/\.[a-z0-9]+$/i, ""),
        notes: `${pack.label} より取り込み（CC0）`,
        deferCatalog: true, // カタログ再生成は最後に1回だけ（1点ごとにやると固まる）
      });
      result.imported++;
    } catch (e) {
      result.failed++;
      if (result.errors.length < 5) result.errors.push(`${f.base}: ${e.message}`);
    }
  }
  // まとめて1回だけカタログを作り直す
  onProgress({ phase: "catalog", done: files.length, total: files.length });
  rebuildIndex();
  rebuildCredits();

  onProgress({ phase: "done", done: files.length, total: files.length });
  return result;
}
