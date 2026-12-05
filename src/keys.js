// keys.js — APIキーの一覧・状態・保存・疎通確認。
// 「どこで発行するか」「今入っているか」「入れた値が本当に通るか」を1か所に集める。
// 値そのものは画面へ返さない（入力済みかどうかと文字数だけ返す）。
import fs from "node:fs";
import { ENV_PATH, key, reloadEnv } from "./env.js";
import { status as rateStatus } from "./ratelimit.js";

// 発行元と、そのキーで何が使えるようになるか。
export const KEY_SPECS = [
  {
    env: "PEXELS_API_KEY", label: "Pexels", kinds: ["image", "motion"],
    unlocks: "背景写真（pexels）と動画（pexels_video）の両方。1つのキーで2ソース分。",
    issueUrl: "https://www.pexels.com/api/new/",
    steps: ["Pexelsのアカウントを作る（無料）", "上のリンクで用途を書いて申請するとその場でキーが出る", "表示された長い文字列をコピーして貼り付け"],
    cost: "無料", verifiable: true, group: "pexels",
    obligation: "公開時は Pexels への目立つリンクの掲示が必要（撮影者クレジットも推奨）。Pexels の中核機能の複製・壁紙アプリとしての配布は不可。",
  },
  {
    env: "PIXABAY_API_KEY", label: "Pixabay", kinds: ["image", "motion"],
    unlocks: "背景写真と動画に加えて、**透過PNGの絞り込み**ができます。エフェクトの切り抜き素材を探せるのはここだけ。1つのキーで画像と動画の両方。",
    issueUrl: "https://pixabay.com/api/docs/",
    steps: ["Pixabayのアカウントを作る（無料）", "ログインした状態で上のリンク（APIドキュメント）を開く", "ページ内の「Your API key」に自分のキーが表示されるのでコピー"],
    cost: "無料", verifiable: true, group: "pixabay",
    obligation: "クレジット表示は不要（任意）。ただし素材そのものの再配布・販売は不可（作品に組み込むのはOK）。",
  },
  {
    env: "UNSPLASH_ACCESS_KEY", label: "Unsplash", kinds: ["image"],
    unlocks: "背景写真（unsplash）の捜索。保存はせず、URL と出典を返します（リンクのみ）。",
    issueUrl: "https://unsplash.com/oauth/applications",
    steps: ["ログイン後「New Application」を作る", "規約に全部チェックしてアプリ名を入力", "作成後のページの Access Key（Secret keyではない）をコピー"],
    cost: "無料", verifiable: true, group: "unsplash",
    obligation: "写真は手元に保存しない（API が返した URL をそのまま使う）。公開時は撮影者と Unsplash への帰属表示が必要（APIガイドライン）。",
  },
  {
    env: "GIPHY_API_KEY", label: "Giphy", kinds: ["motion"],
    unlocks: "GIF素材の捜索（giphy）。保存はせず、URL と出典を返します（リンクのみ）。",
    issueUrl: "https://developers.giphy.com/dashboard/",
    steps: ["ログインして「Create an App」", "「API」を選ぶ（SDKではない）", "アプリ名を入れて作成 → 表示される API Key をコピー"],
    cost: "無料（ベータキー）", verifiable: true, group: "giphy",
    note: "Giphy の決まりは、GIF や応答を手元に保存・キャッシュすることを禁じています。この道具は Giphy の素材を保存しません。ベータキーの上限を超える利用は Giphy との料金相談になります（無料のままとは限りません）。",
    obligation: "GIF は手元に保存しない。公開時は「Powered By GIPHY」の表示が必要。",
  },
  {
    env: "FREESOUND_API_KEY", label: "Freesound", kinds: ["audio"],
    unlocks: "効果音・環境音の捜索（freesound）。音素材はここが一番厚い。",
    issueUrl: "https://freesound.org/apiv2/apply/",
    steps: ["Freesoundのアカウントを作る（無料）", "上のリンクで「New API key」を申請", "発行された Client secret/Api key をコピー"],
    cost: "無料（個人利用）", verifiable: true, group: "freesound",
    note: "規約上、上限を繰り返し超過した場合に新たな経済条件を課す可能性があると明記されています。",
    obligation: "API の商用利用は Freesound(UPF) との個別交渉が必要。音源ごとの CC ライセンス表示も必要。",
  },
  {
    env: "OPENVERSE_CLIENT_ID", label: "Openverse クライアントID", kinds: ["image", "audio"],
    unlocks: "（任意）Openverseのレート制限を緩める。無くても画像・音とも使えます。",
    issueUrl: "https://api.openverse.org/v1/#tag/auth",
    steps: ["登録は任意。今は未使用なので、急ぎでなければ空のままで問題ありません"],
    cost: "無料", verifiable: false, optional: true, group: "openverse",
    note: "現在のコードはこの値を使っていません（匿名アクセスで動作中）。匿名は 20回/分・200回/日 で、日常利用なら足ります。ここが足りなくなったら OAuth 対応を実装します。",
  },
  {
    env: "OPENVERSE_CLIENT_SECRET", label: "Openverse シークレット", kinds: ["image", "audio"],
    unlocks: "（任意）上とセットで使う。",
    issueUrl: "https://api.openverse.org/v1/#tag/auth",
    steps: ["クライアントIDとセットで発行される"],
    cost: "無料", verifiable: false, optional: true,
    note: "現在のコードはこの値を使っていません。",
  },
];

// 一覧＋状態。値は返さない（入力済みかどうかと文字数だけ）。
export function keyStatus() {
  reloadEnv();
  return KEY_SPECS.map((s) => {
    const v = key(s.env);
    return { ...s, filled: !!v, length: v.length, hint: v ? maskHint(v) : "", rate: s.group ? rateStatus(s.group) : null };
  });
}

// 「本人が入れた値かどうか」の目視確認用に、先頭2文字だけ見せる。
function maskHint(v) {
  return v.slice(0, 2) + "…" + "*".repeat(Math.max(0, Math.min(8, v.length - 2)));
}

// .env に1件書き込む。既存行があれば値だけ差し替え、無ければ末尾に追記。
// コメントや他のキー、改行コードは壊さない。
export function saveKey(name, value) {
  if (!KEY_SPECS.some((s) => s.env === name)) throw new Error("未知のキー名: " + name);
  const val = String(value == null ? "" : value).trim().replace(/^["']|["']$/g, "");
  if (/[\r\n]/.test(val)) throw new Error("改行を含む値は保存できません");

  let raw = "";
  try { raw = fs.readFileSync(ENV_PATH, "utf8"); } catch { raw = "# BackgroundForge APIキー（Git除外）\n"; }
  const eol = raw.includes("\r\n") ? "\r\n" : "\n";
  const lines = raw.split(/\r?\n/);
  let done = false;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim().startsWith("#")) continue;
    const m = lines[i].match(/^\s*([A-Z0-9_]+)\s*=/);
    if (m && m[1] === name) { lines[i] = `${name}=${val}`; done = true; break; }
  }
  if (!done) {
    if (lines.length && lines[lines.length - 1].trim() !== "") lines.push("");
    lines.push(`${name}=${val}`);
  }
  while (lines.length && lines[lines.length - 1].trim() === "") lines.pop();
  fs.writeFileSync(ENV_PATH, lines.join(eol) + eol);
  reloadEnv(); // サーバを再起動せずに反映させる
  return { ok: true, env: name, filled: !!val };
}

// 実際に外部APIを叩いて、そのキーが通るか確かめる。
export async function verifyKey(name) {
  const spec = KEY_SPECS.find((s) => s.env === name);
  if (!spec) throw new Error("未知のキー名: " + name);
  if (!spec.verifiable) return { ok: true, skipped: true, message: "このキーは疎通確認の対象外（現在未使用）" };
  if (!key(name)) return { ok: false, message: "キーが未入力です" };

  const { SOURCES } = await import("./sources/index.js");
  const probe = { PEXELS_API_KEY: "pexels", UNSPLASH_ACCESS_KEY: "unsplash", GIPHY_API_KEY: "giphy", FREESOUND_API_KEY: "freesound", PIXABAY_API_KEY: "pixabay" }[name];
  try {
    const r = await SOURCES[probe].search("sky", { perPage: 1 });
    const n = Array.isArray(r) ? r.length : (r.results || []).length;
    return { ok: true, message: `${spec.label} に接続できました（候補${n}件を取得）`, source: probe };
  } catch (e) {
    return { ok: false, message: `${spec.label} が応答しません: ${e.message}`.slice(0, 200), source: probe };
  }
}
