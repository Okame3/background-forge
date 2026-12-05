// uisets.js — UI素材（アイコン）のセット取り込み。キー不要。
// 画像のような「検索API」は存在しないので、セットの一覧(マニフェスト)を取得して名前・タグで絞る。
// SVG は原本のまま採用する（ラスタ化しない）。ライセンスは license.js の寛容ライセンス判定に載る。

import { UA_HEADERS } from "../useragent.js";

const CACHE = new Map(); // url -> parsed json（プロセス内だけの簡易キャッシュ）

async function fetchJson(url) {
  if (CACHE.has(url)) return CACHE.get(url);
  const res = await fetch(url, { redirect: "follow", headers: UA_HEADERS });
  if (!res.ok) throw new Error(`${url} -> ${res.status}`);
  const j = await res.json();
  CACHE.set(url, j);
  return j;
}

// クエリ語（英語想定・空白区切り）で name/tags を採点する。
function score(name, tags, terms) {
  const n = name.toLowerCase();
  let s = 0;
  for (const t of terms) {
    if (!t) continue;
    if (n === t) s += 10;
    else if (n.startsWith(t)) s += 6;
    else if (n.includes(t)) s += 4;
    if (tags.some((g) => g === t)) s += 3;
    else if (tags.some((g) => g.includes(t))) s += 1;
  }
  return s;
}

const terms = (q) => String(q).toLowerCase().split(/[\s,_-]+/).filter(Boolean);

// ── Lucide（ISC・約1600アイコン。tags.json に検索用キーワードがある） ──
const LUCIDE_BASE = "https://unpkg.com/lucide-static@latest";
export const lucide = {
  async search(query, { perPage = 20, page = 1 } = {}) {
    const tags = await fetchJson(`${LUCIDE_BASE}/tags.json`);
    const ts = terms(query);
    const hits = Object.entries(tags)
      .map(([name, kw]) => ({ name, kw: kw || [], s: score(name, kw || [], ts) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s);
    const results = hits
      .slice((page - 1) * perPage, page * perPage)
      .map((x) => ({
        source: "lucide",
        kind: "ui",
        source_asset_id: x.name,
        source_url: `https://lucide.dev/icons/${x.name}`,
        download_url: `${LUCIDE_BASE}/icons/${x.name}.svg`,
        thumbnail_url: "",
        author: "Lucide Contributors",
        author_url: "https://lucide.dev/",
        license_raw: "ISC",
        license_url: "https://github.com/lucide-icons/lucide/blob/main/LICENSE",
        title: x.name,
        filename: "x.svg",
        tags_hint: x.kw.slice(0, 6),
      }));
    return { results, total: hits.length };
  },
};

// ── Bootstrap Icons（MIT・約2000アイコン。json は name -> codepoint の一覧） ──
const BI_BASE = "https://unpkg.com/bootstrap-icons@latest";
export const bootstrapIcons = {
  async search(query, { perPage = 20, page = 1 } = {}) {
    const map = await fetchJson(`${BI_BASE}/font/bootstrap-icons.json`);
    const ts = terms(query);
    const hits = Object.keys(map)
      .map((name) => ({ name, s: score(name, name.split("-"), ts) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s);
    const results = hits
      .slice((page - 1) * perPage, page * perPage)
      .map((x) => ({
        source: "bootstrap_icons",
        kind: "ui",
        source_asset_id: x.name,
        source_url: `https://icons.getbootstrap.com/icons/${x.name}/`,
        download_url: `${BI_BASE}/icons/${x.name}.svg`,
        thumbnail_url: "",
        author: "The Bootstrap Authors",
        author_url: "https://github.com/twbs/icons",
        license_raw: "MIT",
        license_url: "https://github.com/twbs/icons/blob/main/LICENSE",
        title: x.name,
        filename: "x.svg",
        tags_hint: x.name.split("-"),
      }));
    return { results, total: hits.length };
  },
};
