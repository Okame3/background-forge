// pixabay-video.js — Pixabay の動画エンドポイント。画像と同じ PIXABAY_API_KEY を使う。
// Pexels Videos とは品揃えが違い、エフェクト寄り（粒子・光・煙のループ）が拾いやすい。
import { key } from "../env.js";
const API = "https://pixabay.com/api/videos/";

// 1920以下で最大のものを選ぶ（large > medium > small）。
function pickFile(videos = {}) {
  const order = ["large", "medium", "small", "tiny"];
  const cands = order.map((k) => videos[k]).filter((v) => v && v.url);
  const fit = cands.filter((v) => (v.width || 0) <= 1920);
  return fit[0] || cands[0] || null;
}

export async function search(query, { perPage = 20, page = 1 } = {}) {
  const k = key("PIXABAY_API_KEY");
  if (!k) throw new Error("PIXABAY_API_KEY 未設定（.env）");
  const u = new URL(API);
  u.searchParams.set("key", k);
  u.searchParams.set("q", query);
  u.searchParams.set("per_page", String(Math.min(200, Math.max(3, perPage))));
  u.searchParams.set("page", String(page));
  u.searchParams.set("safesearch", "true");
  const res = await fetch(u);
  if (!res.ok) throw new Error(`Pixabay Videos ${res.status}`);
  const data = await res.json();
  const results = (data.hits || []).map((v) => {
    const f = pickFile(v.videos);
    return {
      source: "pixabay_video",
      kind: "motion",
      source_asset_id: String(v.id),
      source_url: v.pageURL,
      download_url: f?.url || "",
      // サムネは API が返した URL だけを使う（自分で URL を組み立てない）。無ければサムネ無し。
      thumbnail_url: f?.thumbnail || "",
      author: v.user || "",
      author_url: v.user_id ? `https://pixabay.com/users/-${v.user_id}/` : "https://pixabay.com/",
      license_raw: "Pixabay Content License",
      license_url: "https://pixabay.com/service/license-summary/",
      title: v.tags || query,
      width: f?.width || null,
      height: f?.height || null,
      duration: v.duration || null,
      filename: "x.mp4",
      tags_hint: String(v.tags || "").split(",").map((s) => s.trim()).filter(Boolean).slice(0, 6),
    };
  }).filter((r) => r.download_url);
  return { results, total: data.totalHits ?? null };
}
