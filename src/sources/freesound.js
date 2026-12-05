// freesound.js — Freesound API（FREESOUND_API_KEY 必須・無料登録）。効果音・環境音に強い。
// 注意: 原音のダウンロードは OAuth2 が要るため、ここでは公開されている高音質プレビュー(mp3)を取得する。
//       出典・作者・ライセンスは原音のものをそのまま記録する。
import { key } from "../env.js";
const API = "https://freesound.org/apiv2/search/text/";

// length: "medium" 以上を渡すと 30秒以上に絞る（楽曲探し）。Freesound は filter=duration で指定する。
const LEN_MIN = { medium: 30, long: 120 };

export async function search(query, { perPage = 20, page = 1, length } = {}) {
  const k = key("FREESOUND_API_KEY");
  if (!k) throw new Error("FREESOUND_API_KEY 未設定（.env）");
  const u = new URL(API);
  u.searchParams.set("query", query);
  u.searchParams.set("page_size", String(perPage));
  u.searchParams.set("page", String(page));
  u.searchParams.set("fields", "id,name,username,license,previews,duration,url,filesize");
  if (LEN_MIN[length]) u.searchParams.set("filter", `duration:[${LEN_MIN[length]} TO *]`);
  u.searchParams.set("token", k);
  const res = await fetch(u);
  if (!res.ok) throw new Error(`Freesound ${res.status}`);
  const data = await res.json();
  const results = (data.results || []).map((s) => ({
    source: "freesound",
    kind: "audio",
    source_asset_id: String(s.id),
    source_url: s.url || `https://freesound.org/s/${s.id}/`,
    download_url: s.previews?.["preview-hq-mp3"] || s.previews?.["preview-lq-mp3"] || "",
    thumbnail_url: "",
    author: s.username || "",
    author_url: s.username ? `https://freesound.org/people/${s.username}/` : "",
    license_raw: s.license || "",
    license_url: s.license || "",
    title: s.name || query,
    duration: s.duration ? Math.round(s.duration) : null,
    filename: "x.mp3",
    notes: "Freesound の高音質プレビュー(mp3)を取得。原音が必要な場合は source_url から手動取得。",
  })).filter((r) => r.download_url);
  return { results, total: data.count ?? null };
}
