// wikimedia.js — Wikimedia Commons（キー不要）。ライセンスが多様なので license_status は常に needs_review。
import { UA_HEADERS } from "../useragent.js";
const API = "https://commons.wikimedia.org/w/api.php";

export async function search(query, { perPage = 20, page = 1 } = {}) {
  const u = new URL(API);
  if (page > 1) u.searchParams.set("gsroffset", String((page - 1) * perPage));
  u.searchParams.set("action", "query");
  u.searchParams.set("format", "json");
  u.searchParams.set("generator", "search");
  u.searchParams.set("gsrsearch", `filetype:bitmap ${query}`);
  u.searchParams.set("gsrnamespace", "6"); // File:
  u.searchParams.set("gsrlimit", String(perPage));
  u.searchParams.set("prop", "imageinfo");
  u.searchParams.set("iiprop", "url|extmetadata|size");
  u.searchParams.set("iiurlwidth", "400");
  const res = await fetch(u, { headers: UA_HEADERS });
  if (!res.ok) throw new Error(`Wikimedia ${res.status}`);
  const data = await res.json();
  const pages = data.query?.pages || {};
  const results = Object.values(pages).map((p) => {
    const ii = (p.imageinfo || [])[0] || {};
    const ex = ii.extmetadata || {};
    return {
      source: "wikimedia",
      source_asset_id: String(p.pageid),
      source_url: ii.descriptionurl || `https://commons.wikimedia.org/?curid=${p.pageid}`,
      download_url: ii.url,
      thumbnail_url: ii.thumburl || ii.url,
      author: (ex.Artist?.value || "").replace(/<[^>]+>/g, "").trim(),
      author_url: "",
      license_raw: (ex.LicenseShortName?.value || ex.License?.value || "Wikimedia").trim(),
      license_url: ex.LicenseUrl?.value || "",
      title: (p.title || query).replace(/^File:/, ""),
      width: ii.width || null,
      height: ii.height || null,
    };
  });
  // Commons は総数を返さないので、続きがあるかは continue の有無で判断する。
  return { results, total: null, hasMore: !!data.continue };
}
