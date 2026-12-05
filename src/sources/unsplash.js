// unsplash.js — Unsplash API（UNSPLASH_ACCESS_KEY 必須）。
// 決まりの札＝リンクのみ：写真は手元に保存せず、API が返した URL をそのまま使う（src/policies/sources/unsplash.json）。
// 写真を「使う」と決めた時は、API が返す download_location へ知らせる（reportUse）。
// AI エージェントからの自動の取得は保留（札の automated_access.agent_use: pending）。止める所は sources/index.js の searchSource と ingest.js の adopt。
import { key } from "../env.js";
const API = "https://api.unsplash.com/search/photos";
const API_HOST = "api.unsplash.com";

export async function search(query, { perPage = 20, page = 1 } = {}) {
  const k = key("UNSPLASH_ACCESS_KEY");
  if (!k) throw new Error("UNSPLASH_ACCESS_KEY 未設定（.env）");
  const u = new URL(API);
  u.searchParams.set("query", query);
  u.searchParams.set("per_page", String(perPage));
  u.searchParams.set("page", String(page));
  u.searchParams.set("orientation", "landscape");
  const res = await fetch(u, { headers: { Authorization: `Client-ID ${k}` } });
  if (!res.ok) throw new Error(`Unsplash ${res.status}`);
  const data = await res.json();
  const results = (data.results || []).map((p) => ({
    source: "unsplash",
    source_asset_id: String(p.id),
    source_url: p.links?.html,
    // API が返した URL をそのまま持つ（書き換えない）。
    download_url: p.urls?.regular || p.urls?.full || p.urls?.raw,
    thumbnail_url: p.urls?.small || p.urls?.thumb,
    // 使うと決めた時に知らせる口（reportUse が使う）。
    download_location: p.links?.download_location || "",
    author: p.user?.name || "",
    author_url: p.user?.links?.html || "",
    license_raw: "Unsplash License",
    license_url: "https://unsplash.com/license",
    title: p.description || p.alt_description || query,
    width: p.width || null,
    height: p.height || null,
  }));
  return { results, total: data.total ?? null };
}

// 写真を使うと決めた事を Unsplash に知らせる。戻り: 知らせたら true。
// candidate は外から渡される物なので、宛先が Unsplash の API の時だけ鍵を付けて呼ぶ（鍵をよそへ送らない）。
export async function reportUse(candidate = {}) {
  const k = key("UNSPLASH_ACCESS_KEY");
  if (!k || !candidate.download_location) return false;
  let u;
  try { u = new URL(candidate.download_location); } catch { return false; }
  if (u.protocol !== "https:" || u.hostname !== API_HOST) return false;
  try {
    const res = await fetch(u, { headers: { Authorization: `Client-ID ${k}` } });
    return res.ok;
  } catch { return false; }
}
