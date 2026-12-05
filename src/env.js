// env.js — 依存なしの簡易 .env ローダー。KEY=VALUE 行だけ読む。
import fs from "node:fs";
import path from "node:path";
import { HERE } from "./paths.js";

export const ENV_PATH = path.join(HERE, ".env");

const env = {};

// .env を読み直す。UIからキーを保存した直後にサーバ再起動なしで反映させるために使う。
export function reloadEnv() {
  for (const k of Object.keys(env)) delete env[k];
  try {
    const raw = fs.readFileSync(ENV_PATH, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && !line.trim().startsWith("#")) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  } catch { /* .env が無くても動く（Openverse等キー不要ソース向け） */ }
  return env;
}
reloadEnv();

export const ENV = env;
export const key = (name) => (env[name] || process.env[name] || "").trim();
