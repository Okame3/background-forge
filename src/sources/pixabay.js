// pixabay.js — Pixabay API（PIXABAY_API_KEY 必須・無料）。画像と動画で同じキーを使う。
// エフェクト用途で効くのは colors=transparent（背景が抜かれた素材だけを拾える）。
// Pixabay Content License はクレジット不要（推奨）。API規約上、画像は取得して保管する使い方が前提。
import { key } from "../env.js";
const API_IMAGE = "https://pixabay.com/api/";
const API_VIDEO = "https://pixabay.com/api/videos/";

const common = (u, k, query, perPage, page) => {
  u.searchParams.set("key", k);
  u.searchParams.set("q", query);
  u.searchParams.set("per_page", String(Math.min(200, Math.max(3, perPage))));
  u.searchParams.set("page", String(page));
  u.searchParams.set("safesearch", "true");
};

// opts.transparent=true で背景が抜かれた素材のみ（エフェクトの切り抜き探しに効く）
export async function search(query, { perPage = 20, page = 1, transparent = false } = {}) {
  const k = key("PIXABAY_API_KEY");
  if (!k) throw new Error("PIXABAY_API_KEY 未設定（.env）");
  const u = new URL(API_IMAGE);
  common(u, k, query, perPage, page);
  u.searchParams.set("image_type", transparent ? "all" : "photo");
  if (transparent) u.searchParams.set("colors", "transparent");
  const res = await fetch(u);
  if (!res.ok) throw new Error(`Pixabay ${res.status}`);
  const data = await res.json();
  const results = (data.hits || []).map((p) => ({
    source: "pixabay",
    kind: "image",
    source_asset_id: String(p.id),
    source_url: p.pageURL,
    download_url: p.largeImageURL || p.webformatURL,
    thumbnail_url: p.previewURL || p.webformatURL,
    author: p.user || "",
    author_url: p.user_id ? `https://pixabay.com/users/-${p.user_id}/` : "https://pixabay.com/",
    license_raw: "Pixabay Content License",
    license_url: "https://pixabay.com/service/license-summary/",
    title: p.tags || query,
    width: p.imageWidth || null,
    height: p.imageHeight || null,
    // 透過検索で拾ったものは PNG のことが多い。拡張子ヒントとして渡す。
    filename: transparent ? "x.png" : "",
    tags_hint: String(p.tags || "").split(",").map((s) => s.trim()).filter(Boolean).slice(0, 6),
  })).filter((r) => r.download_url);
  return { results, total: data.totalHits ?? null };
}
