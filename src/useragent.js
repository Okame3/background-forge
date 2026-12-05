// useragent.js — 外へ取りに行く時の名乗り。全部の取り込み元がここの一つを使う。
// Wikimedia の決まりは「クライアント名/版（連絡先）」の形を求める（連絡先はメール・サイト・利用者名のどれか）。
// 連絡先には、この道具の公開の倉庫の URL を入れる。自分で作り変えて配る時は、ここを自分の連絡先に変えること。
import pkg from "../package.json" with { type: "json" };

export const CONTACT_URL = "https://github.com/Okame3/background-forge";
export const USER_AGENT = `BackgroundForge/${pkg.version} (${CONTACT_URL})`;
export const UA_HEADERS = { "User-Agent": USER_AGENT };
