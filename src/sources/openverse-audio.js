// openverse-audio.js — Openverse の音声エンドポイント（キー不要・CCライセンス）。
// 画像側(openverse.js)と同じく license 生文字列を保持し、判定は license.js に委ねる。
import { syncFromHeaders } from "../ratelimit.js";
import { UA_HEADERS } from "../useragent.js";
const API = "https://api.openverse.org/v1/audio/";

// length: "" | "shortest" | "short" | "medium" | "long"
//   楽曲(BGM)を探すときは medium 以上を渡すと、2秒のSFXが混ざらない。
export async function search(query, { perPage = 20, page = 1, license, length } = {}) {
  const u = new URL(API);
  u.searchParams.set("q", query);
  u.searchParams.set("page_size", String(perPage));
  u.searchParams.set("page", String(page));
  u.searchParams.set("mature", "false");
  if (length) u.searchParams.set("length", length);
  u.searchParams.set("license_type", license || "commercial,modification");
  const res = await fetch(u, { headers: UA_HEADERS });
  syncFromHeaders("openverse_audio", res.headers); // 提供元が返す残量を正として同期
  if (!res.ok) throw new Error(`Openverse audio ${res.status}: ${await res.text().catch(() => "")}`.slice(0, 200));
  const data = await res.json();
  const results = (data.results || []).map((r) => ({
    source: "openverse",
    kind: "audio",
    source_asset_id: String(r.id),
    source_url: r.foreign_landing_url || r.url,
    download_url: r.url,
    thumbnail_url: "", // 音にサムネは無い
    author: r.creator || "",
    author_url: r.creator_url || "",
    license_raw: [r.license, r.license_version].filter(Boolean).join("-") || r.license || "",
    license_url: r.license_url || "",
    title: r.title || query,
    // Openverse は duration をミリ秒で返す。秒に直して保存する。
    duration: r.duration ? Math.round(r.duration / 1000) : null,
    filename: r.filetype ? `x.${r.filetype}` : "",
  })).filter((r) => r.download_url);
  return { results, total: data.result_count ?? null };
}
