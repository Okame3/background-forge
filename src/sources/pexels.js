// pexels.js — Pexels API（PEXELS_API_KEY 必須）。
import { key } from "../env.js";
const API = "https://api.pexels.com/v1/search";

export async function search(query, { perPage = 20, page = 1 } = {}) {
  const k = key("PEXELS_API_KEY");
  if (!k) throw new Error("PEXELS_API_KEY 未設定（.env）");
  const u = new URL(API);
  u.searchParams.set("query", query);
  u.searchParams.set("per_page", String(perPage));
  u.searchParams.set("page", String(page));
  u.searchParams.set("orientation", "landscape");
  const res = await fetch(u, { headers: { Authorization: k } });
  if (!res.ok) throw new Error(`Pexels ${res.status}`);
  const data = await res.json();
  const results = (data.photos || []).map((p) => ({
    source: "pexels",
    source_asset_id: String(p.id),
    source_url: p.url,
    download_url: (p.src && (p.src.original || p.src.large2x)) || p.src?.large,
    thumbnail_url: p.src?.medium || p.src?.small,
    author: p.photographer || "",
    author_url: p.photographer_url || "",
    license_raw: "Pexels License",
    license_url: "https://www.pexels.com/license/",
    title: p.alt || query,
    width: p.width || null,
    height: p.height || null,
  }));
  return { results, total: data.total_results ?? null };
}
