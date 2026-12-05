// pexels-video.js — Pexels Videos API（背景画像と同じ PEXELS_API_KEY を使う）。
// 動画は本体からサムネを作れないので、API が返す静止画 URL を thumbnail_url に載せる（ffmpeg 不要）。
import { key } from "../env.js";
const API = "https://api.pexels.com/videos/search";

// 大きすぎるファイルを避けつつ、1920 以下で最大の mp4 を選ぶ。
function pickFile(files = []) {
  const mp4 = files.filter((f) => (f.file_type || "").includes("mp4") && f.link);
  if (!mp4.length) return null;
  const fit = mp4.filter((f) => (f.width || 0) <= 1920).sort((a, b) => (b.width || 0) - (a.width || 0));
  return (fit[0] || mp4.sort((a, b) => (a.width || 0) - (b.width || 0))[0]);
}

export async function search(query, { perPage = 20, page = 1 } = {}) {
  const k = key("PEXELS_API_KEY");
  if (!k) throw new Error("PEXELS_API_KEY 未設定（.env）");
  const u = new URL(API);
  u.searchParams.set("query", query);
  u.searchParams.set("per_page", String(perPage));
  u.searchParams.set("page", String(page));
  u.searchParams.set("orientation", "landscape");
  const res = await fetch(u, { headers: { Authorization: k } });
  if (!res.ok) throw new Error(`Pexels Videos ${res.status}`);
  const data = await res.json();
  const results = (data.videos || []).map((v) => {
    const f = pickFile(v.video_files);
    return {
      source: "pexels_video",
      kind: "motion",
      source_asset_id: String(v.id),
      source_url: v.url,
      download_url: f?.link || "",
      thumbnail_url: v.image || "",
      author: v.user?.name || "",
      author_url: v.user?.url || "",
      license_raw: "Pexels License",
      license_url: "https://www.pexels.com/license/",
      title: (v.url || "").split("/").filter(Boolean).pop()?.replace(/-\d+$/, "").replaceAll("-", " ") || query,
      width: f?.width || v.width || null,
      height: f?.height || v.height || null,
      duration: v.duration || null,
    };
  }).filter((r) => r.download_url);
  return { results, total: data.total_results ?? null };
}
