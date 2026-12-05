// sources/index.js — ソース横断の検索ディスパッチ。日本語は英語へ展開して投げる。
import * as openverse from "./openverse.js";
import * as pexels from "./pexels.js";
import * as unsplash from "./unsplash.js";
import * as wikimedia from "./wikimedia.js";
import * as pexelsVideo from "./pexels-video.js";
import * as giphy from "./giphy.js";
import * as openverseAudio from "./openverse-audio.js";
import * as freesound from "./freesound.js";
import { lucide, bootstrapIcons } from "./uisets.js";
import * as pixabay from "./pixabay.js";
import * as pixabayVideo from "./pixabay-video.js";
import { expandQuery } from "../query.js";
import { key } from "../env.js";
import { normalizeKind } from "../kinds.js";
import { consume, status } from "../ratelimit.js";
import { cachedSearch } from "../cache.js";
import { policySummary, searchCacheHours, agentAccessGate } from "../policies/index.js";

export const SOURCES = {
  openverse, pexels, unsplash, wikimedia,
  pexels_video: pexelsVideo, giphy,
  openverse_audio: openverseAudio, freesound,
  lucide, bootstrap_icons: bootstrapIcons,
  pixabay, pixabay_video: pixabayVideo,
};
export const SOURCE_NAMES = Object.keys(SOURCES);

// 各ソースがどの kind の素材を返すか。既存4本はすべて背景画像。
// 種別を追加する時はここに1行足す（他は触らない）。
export const SOURCE_KIND = {
  openverse: "image", pexels: "image", unsplash: "image", wikimedia: "image",
  pexels_video: "motion", giphy: "motion",
  openverse_audio: "audio", freesound: "audio",
  lucide: "ui", bootstrap_icons: "ui",
  pixabay: "image", pixabay_video: "motion",
};

// 透過素材だけに絞り込める（＝エフェクトの切り抜き探しに使える）ソース
export const SUPPORTS_TRANSPARENT = new Set(["pixabay"]);
// 長さで絞り込める（＝短いSFXを除いてBGM/楽曲だけを探せる）ソース
export const SUPPORTS_LENGTH = new Set(["openverse_audio", "freesound"]);

// 各ソースが要求する APIキーの環境変数名。無い＝キー不要。
const SOURCE_KEY = {
  pexels: "PEXELS_API_KEY", unsplash: "UNSPLASH_ACCESS_KEY",
  pexels_video: "PEXELS_API_KEY", giphy: "GIPHY_API_KEY",
  freesound: "FREESOUND_API_KEY",
  pixabay: "PIXABAY_API_KEY", pixabay_video: "PIXABAY_API_KEY",
};

// kind でソースを絞る（省略時は全部）。
export function sourcesFor(kind) {
  if (!kind) return SOURCE_NAMES;
  const k = normalizeKind(kind);
  return SOURCE_NAMES.filter((n) => SOURCE_KIND[n] === k);
}

// 各ソースがキー無しで使えるか（UI表示・事前案内用）。kind 省略時は全ソース。
export function sourceStatus(kind = "") {
  return sourcesFor(kind).map((n) => ({
    name: n,
    kind: SOURCE_KIND[n],
    keyReady: SOURCE_KEY[n] ? !!key(SOURCE_KEY[n]) : true,
    // 決まりの札：保存してよいか（allowed / link_only / view_only / unknown）・許しの型・用途ごとの状態 ほか
    policy: policySummary(n),
    // AI エージェントからの自動の取得が保留・禁止の元（エージェントからは検索も取り込みもしない）
    agentBlocked: !!agentAccessGate(n, "agent"),
    supportsTransparent: SUPPORTS_TRANSPARENT.has(n),
    supportsLength: SUPPORTS_LENGTH.has(n),
  }));
}

// source: "openverse" 等 / query: 日本語可 / opts: { perPage, page, kind, actor }
//   actor … "agent"（既定）＝AI エージェントが自動で呼んでいる／"human"＝人が自分で操作している。
//           AI エージェントからの自動の取得が保留・禁止の元は、エージェントからは検索もしない（API を呼ばない）。
// 戻り: { results, total, page, hasMore, ... }
//   total … APIが総ヒット数を返す場合のみ数値（Commons等は null）
//   hasMore … 「もっと見る」を出してよいか。total が無い時は取得件数から推定する。
export async function searchSource(source, query, opts = {}) {
  const mod = SOURCES[source];
  if (!mod) throw new Error(`未知のソース: ${source}`);
  const gate = agentAccessGate(source, opts.actor === "human" ? "human" : "agent");
  if (gate) { const e = new Error(gate.reason); e.code = gate.mode; throw e; }
  const kind = SOURCE_KIND[source] || "image";
  const queries = expandQuery(query, kind);
  const primary = queries[0] || query;
  const perPage = opts.perPage || 20;
  const page = Math.max(1, Number(opts.page) || 1);

  // 提供元が検索の結果のキャッシュを求める時だけ持つ（札の api.search_cache_hours。Pixabay は 24 時間）。
  // 持っている間は API を叩かない＝上限の回数も使わない。
  const cacheParams = { query: primary, perPage, page, transparent: !!opts.transparent, length: opts.length || "" };
  const { value: raw, cached } = await cachedSearch(source, cacheParams, searchCacheHours(source), async () => {
    // 利用上限を超える前にこちら側で止める（429を食らってから気づかないように）。
    consume(source);
    return mod.search(primary, { ...opts, perPage, page });
  });
  // 旧形式（配列を返すソース）にも耐える
  const results = Array.isArray(raw) ? raw : (raw.results || []);
  const total = Array.isArray(raw) ? null : (raw.total ?? null);
  const hasMore = Array.isArray(raw) ? results.length >= perPage
    : raw.hasMore != null ? raw.hasMore
    : total != null ? page * perPage < total
    : results.length >= perPage;

  // 候補に kind を載せる（採用時に種別を指定し忘れても正しい種別で取り込まれる）。
  return {
    source, kind, query, usedQuery: primary, expandedFrom: queries,
    page, perPage, total, hasMore,
    rate: status(source), // 残り回数（UIに出す）
    cached,
    // 決まりの札（この取り込み元の素材を、保存してよいか・どう表示するか）。候補にも storage を付ける。
    policy: policySummary(source),
    results: results.map((r) => ({ kind, storage: policySummary(r.source || source).store, ...r })),
  };
}

// 「この素材を使う」と決めた事を、提供元が求めるなら知らせる。知らせたら true。口を持たない元は null。
export async function reportUse(candidate = {}) {
  const mod = SOURCES[candidate.source];
  if (!mod || typeof mod.reportUse !== "function") return null;
  return mod.reportUse(candidate);
}
