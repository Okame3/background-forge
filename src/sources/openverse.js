// openverse.js — Openverse API（キー無しで動く。CCライセンス素材）。
// 返すのは正規化済み候補。license 生文字列を保持し、判定は license.js に委ねる。
import { syncFromHeaders } from "../ratelimit.js";
import { UA_HEADERS } from "../useragent.js";
const API = "https://api.openverse.org/v1/images/";

export async function search(query, { perPage = 20, page = 1, license } = {}) {
  const u = new URL(API);
  u.searchParams.set("q", query);
  u.searchParams.set("page_size", String(perPage));
  u.searchParams.set("page", String(page));
  u.searchParams.set("mature", "false");
  // 既定は商用利用可＆改変可に寄せて拾う（それでも承認は人間）。
  u.searchParams.set("license_type", license || "commercial,modification");
  const res = await fetch(u, { headers: UA_HEADERS });
  syncFromHeaders("openverse", res.headers); // 提供元が返す残量を正として同期
  if (!res.ok) throw new Error(`Openverse ${res.status}: ${await res.text().catch(() => "")}`.slice(0, 200));
  const data = await res.json();
  const results = (data.results || []).map((r) => ({
    source: "openverse",
    source_asset_id: String(r.id),
    source_url: r.foreign_landing_url || r.url,
    download_url: r.url,
    thumbnail_url: r.thumbnail || r.url,
    author: r.creator || "",
    author_url: r.creator_url || "",
    license_raw: [r.license, r.license_version].filter(Boolean).join("-") || r.license || "",
    license_url: r.license_url || "",
    title: r.title || query,
    width: r.width || null,
    height: r.height || null,
  }));
  return { results, total: data.result_count ?? null };
}
