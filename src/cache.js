// cache.js — 検索の結果の、時間つきの小さなキャッシュ（ファイル）。
// 使うのは、提供元の決まりが「検索の結果をキャッシュせよ」と求める時だけ（札の api.search_cache_hours）。
// 既定は 0 時間＝持たない（GIPHY のように、応答のキャッシュを禁じる提供元があるため）。
// キャッシュの名前にも中身にも API キーは入れない（名前は、取り込み元と検索の条件のハッシュ）。
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { ROOT } from "./paths.js";

const dir = () => path.join(ROOT, "_cache", "search");

function fileFor(source, params) {
  const id = crypto.createHash("sha256").update(JSON.stringify([source, params])).digest("hex").slice(0, 24);
  return path.join(dir(), `${String(source).replace(/[^a-z0-9_]/gi, "_")}__${id}.json`);
}

// hours が 0 以下なら fn をそのまま呼ぶ。戻り: { value, cached }
export async function cachedSearch(source, params, hours, fn, now = Date.now()) {
  if (!(hours > 0)) return { value: await fn(), cached: false };
  const file = fileFor(source, params);
  try {
    const j = JSON.parse(fs.readFileSync(file, "utf8"));
    if (now - j.saved_at < hours * 3600 * 1000) return { value: j.value, cached: true, saved_at: j.saved_at };
  } catch { /* 無い・壊れている＝取りに行く */ }
  const value = await fn();
  try {
    fs.mkdirSync(dir(), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ saved_at: now, source, params, value }));
  } catch { /* 書けなくても検索の結果は返す */ }
  return { value, cached: false };
}
