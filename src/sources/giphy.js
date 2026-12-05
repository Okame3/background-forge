// giphy.js — Giphy API（GIPHY_API_KEY 必須・無料枠あり）。
// 決まりの札＝リンクのみ：GIF も応答も手元に保存・キャッシュしない。返された URL は書き換えずにそのまま渡す
// （src/policies/sources/giphy.json）。権利は投稿者由来で一定しない。
import { key } from "../env.js";
const API = "https://api.giphy.com/v1/gifs/search";

export async function search(query, { perPage = 20, page = 1 } = {}) {
  const k = key("GIPHY_API_KEY");
  if (!k) throw new Error("GIPHY_API_KEY 未設定（.env）");
  const u = new URL(API);
  u.searchParams.set("api_key", k);
  u.searchParams.set("q", query);
  u.searchParams.set("limit", String(perPage));
  u.searchParams.set("offset", String((page - 1) * perPage));
  u.searchParams.set("rating", "g");
  const res = await fetch(u);
  if (!res.ok) throw new Error(`Giphy ${res.status}`);
  const data = await res.json();
  const results = (data.data || []).map((g) => {
    const o = g.images?.original || {};
    return {
      source: "giphy",
      kind: "motion",
      source_asset_id: String(g.id),
      source_url: g.url || "",
      download_url: o.url || "",
      thumbnail_url: g.images?.original_still?.url || o.url || "",
      author: g.username || g.user?.display_name || "",
      author_url: g.user?.profile_url || "",
      license_raw: "Giphy (投稿者由来・要確認)",
      license_url: "https://support.giphy.com/hc/en-us/articles/360020027752-GIPHY-User-Terms-of-Service",
      title: g.title || query,
      width: Number(o.width) || null,
      height: Number(o.height) || null,
      filename: "x.gif", // 拡張子ヒント（URLにクエリが付くため）
    };
  }).filter((r) => r.download_url);
  return { results, total: data.pagination?.total_count ?? null };
}
