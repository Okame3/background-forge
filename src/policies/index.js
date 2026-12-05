// policies/index.js — 取り込み元ごとの「決まりの札」を読む、ただ一つの場所。
//
// 札＝提供元の決まりを、AI と道具の両方が読める JSON にした物。src/policies/sources/*.json に一枚ずつ置く。
//   ・保存の札（store）      … 手元に保存してよいか。取り込み（ingest.js）は storageDecision() を見る。
//   ・用途の段（uses）       … AI が「こう使いたい」と言った時に、judgeUse() が三つの層に分けて答える。
//                              提供元の決まり／素材ごとのライセンス／実際の使い方。
//   ・書き出しの門           … exportDecision()。取り込みの承認（手元で使える）とは別に、公開先ごとに見る。
//   ・クレジットの型         … creditText() が、そのまま貼れる一行を作る。
//
// 大事な分け方：判断（verdict）と、進めてよいか（ok_to_proceed）は別の物。
//   likely_allowed（許される見込み）は「読み方」であって、進めてよい印ではない。
//   ok_to_proceed が true になるのは、三つの層が全部、確かめられた時だけ。
//
// このファイルは sharp などの外部の依存を読まない（札の判定だけを、依存なしで試験できるようにするため）。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { noticeFor } from "../attribution.js";

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "sources");

// ── 語彙 ────────────────────────────────────────────────────────
// 保存の札。
//   allowed   … 手元に保存してよい
//   link_only … 保存しない。提供元が返した URL をそのまま使う（置き直さない・書き換えない）
//   view_only … 探す・見るまで。URL も渡さない（出典ページだけ返す）
//   unknown   … 決まりの字からは決まらない／まだ読めていない
export const STORE = ["allowed", "link_only", "view_only", "unknown"];

// 用途（AI が頼む時に言う種類）。
export const USES = ["use_as_is", "combine", "edit_basic", "transform", "ai_training", "redistribute_raw"];
export const USE_DESCRIPTIONS = {
  use_as_is: "そのまま組み込む（背景に置く・BGM や効果音として流す）",
  combine: "ほかの素材と並べる・重ねる",
  edit_basic: "切る・長さを詰める・音量・フェード・トリミング・色合わせ",
  transform: "作り変える（アレンジ・リミックス・テンポや調を変える・別の絵にする）",
  ai_training: "モデルを作る・学習データにする（これだけを指す。AI が素材を探す・選ぶ・流す・置く・切って並べるのは ai_training ではなく、use_as_is / combine / edit_basic）",
  redistribute_raw: "素材のファイルのまま人に渡す（再配布・素材集に入れる）",
};

// 用途ごとの三つの状態。「書いていない」は not_mentioned（unknown とは呼ばない）。
export const USE_STATES = ["explicit_allow", "explicit_forbid", "not_mentioned"];

// 許しの型。書いていない使い方（not_mentioned）をどう読むかを決める。どの型でも、読み方だけでは進めない。
//   enumerated_prohibitions … 「禁止はこれだけ」と禁止を並べる型。並んでいない使い方は、許諾の範囲に入る見込み（人が確かめるまで保留）
//   standard_license        … CC・MIT など一般の許諾。提供元の札ではなく、素材のライセンスの本文で決まる
//   api_terms               … API の決まりで縛る型。書いていない事を、許されたとは読まない（保留）
//   unclear                 … 型が決まらない（保留）
export const LICENSE_STYLES = ["enumerated_prohibitions", "standard_license", "api_terms", "unclear"];

// 実際の使い方を言う語彙（判断の口に渡す条件）。
//   加工の方法
export const METHODS = ["human", "program", "generative_ai"];
export const METHOD_DESCRIPTIONS = {
  human: "人が自分の手で加工する",
  program: "決まった処理をするプログラムで加工する（切る・音量・大きさを変える、など。AI エージェントがその処理を呼ぶ場合も含む）",
  generative_ai: "生成 AI で作り変える・生成 AI の入力にする",
};
//   取得の方法
export const ACQUISITIONS = ["manual", "api", "agent"];
export const ACQUISITION_DESCRIPTIONS = {
  manual: "人が提供元のサイトから自分で落とした",
  api: "人が操作する画面から、提供元の API で取った",
  agent: "AI エージェントが自動で、提供元の API を呼んで取った",
};
//   公開先
export const DESTINATIONS = ["personal", "work", "standalone"];
export const DESTINATION_DESCRIPTIONS = {
  personal: "手元で使うだけ（公開・配布しない）",
  work: "作品の一部として公開・配布する（サイト・アプリ・動画に組み込む）",
  standalone: "素材のファイルのまま人に渡す・素材集として公開する",
};
// AI エージェントからの自動の取得についての、札の状態。
//   allowed … 許すと書いてある／pending … 提供元に確かめるまで保留（この道具は止める）／forbidden … 禁止／not_stated … 名指しの字なし
export const AGENT_USE = ["allowed", "pending", "forbidden", "not_stated"];
// 素材ごとのライセンスの持ち方。uniform＝全部の素材に同じ決まり／per_asset＝素材ごとに違う
export const ASSET_LICENSE = ["uniform", "per_asset"];
// 確かめる人。context＝条件を渡せば決まる／caller＝呼んだ側（人か AI）が元ページで確かめて記録する／human＝人が確かめて記録する
export const WHO = ["context", "caller", "human"];

// 値と根拠（basis）を持つ欄。値は札のまま持つ（true / false / "allowed" / "forbidden" / "unknown" …）。
const VALUE_FIELDS = ["redistribution", "embedding_in_app", "commercial", "youtube_monetize_ok", "content_id_risk",
  "credit", "provider_notice", "ai_training_ok", "ai_edit_ok", "platform_scope"];

const vb = (v, fallback = "unknown") => {
  const o = v && typeof v === "object" && !Array.isArray(v) ? v : { value: v };
  return { value: o.value === undefined || o.value === null || o.value === "" ? fallback : o.value, basis: String(o.basis || "") };
};

const useEntry = (r = {}) => ({
  state: USE_STATES.includes(r.state) ? r.state : "not_mentioned",
  basis: String(r.basis || ""),
  ...(r.caution ? { caution: String(r.caution) } : {}),
  ...(r.reason ? { reason: String(r.reason) } : {}),
});
const variants = (table, names) => {
  if (!table || typeof table !== "object") return null;
  const out = {};
  for (const n of names) if (table[n]) out[n] = useEntry(table[n]);
  return Object.keys(out).length ? out : null;
};

// 札を正規化する。欄が無い・語彙に無い値は、許しの側へは倒さない
// （保存＝unknown／許しの型＝unclear／用途＝not_mentioned／素材のライセンス＝素材ごと・元ページで確かめる）。
export function normalizePolicy(raw = {}) {
  const id = String(raw.id || "");
  const store = vb(raw.store);
  if (!STORE.includes(store.value)) store.value = "unknown";
  const style = vb(raw.license_style, "unclear");
  if (!LICENSE_STYLES.includes(style.value)) style.value = "unclear";

  const p = {
    id,
    name: String(raw.name || id),
    applies_to: Array.isArray(raw.applies_to) && raw.applies_to.length ? raw.applies_to.map(String) : [id],
    terms_urls: Array.isArray(raw.terms_urls) ? raw.terms_urls.map(String) : [],
    checked_on: String(raw.checked_on || "unknown"),
    license_style: style,
    store,
  };
  for (const f of VALUE_FIELDS) p[f] = vb(raw[f]);
  p.provider_notice.text = String(raw.provider_notice?.text || "");
  p.credit_text = String(raw.credit_text || "");
  p.credit_template = String(raw.credit_template || "");
  p.credit_link_params = String(raw.credit_link_params || "");

  // 素材ごとのライセンス：書いていなければ「素材ごとに違う・元ページで確かめる」に倒す。
  const al = raw.asset_license && typeof raw.asset_license === "object" ? raw.asset_license : {};
  const alValue = ASSET_LICENSE.includes(al.value) ? al.value : "per_asset";
  p.asset_license = {
    value: alValue,
    license: String(al.license || ""),
    verify_at_source: alValue === "per_asset" ? al.verify_at_source !== false : false,
    basis: String(al.basis || ""),
  };

  const aa = raw.automated_access && typeof raw.automated_access === "object" ? raw.automated_access : { api: "unknown", basis: "" };
  p.automated_access = { ...aa, agent_use: AGENT_USE.includes(aa.agent_use) ? aa.agent_use : "not_stated", agent_basis: String(aa.agent_basis || "") };

  p.uses = {};
  for (const u of USES) {
    const r = raw.uses?.[u] || {};
    const e = useEntry(r);
    const bm = variants(r.by_method, METHODS);
    const ba = variants(r.by_acquisition, ACQUISITIONS);
    if (bm) e.by_method = bm;
    if (ba) e.by_acquisition = ba;
    p.uses[u] = e;
  }
  p.other_prohibitions = (Array.isArray(raw.other_prohibitions) ? raw.other_prohibitions : [])
    .map((o) => ({ id: String(o.id || ""), summary: String(o.summary || ""), basis: String(o.basis || "") })).filter((o) => o.summary);
  p.api = { search_cache_hours: Number(raw.api?.search_cache_hours) || 0, note: String(raw.api?.note || "") };
  p.quotes = Array.isArray(raw.quotes) ? raw.quotes : [];
  p.unverified = Array.isArray(raw.unverified) ? raw.unverified.map(String) : [];
  p.notes = Array.isArray(raw.notes) ? raw.notes.map(String) : [];
  return p;
}

function loadAll() {
  const out = [];
  let files = [];
  try { files = fs.readdirSync(DIR).filter((f) => f.endsWith(".json") && !f.startsWith("_")).sort(); } catch { /* 札の棚が無い＝札なし */ }
  for (const f of files) {
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(DIR, f), "utf8").replace(/^﻿/, ""));
      out.push(normalizePolicy(raw));
    } catch (e) {
      console.error(`[BackgroundForge] 決まりの札を読めませんでした: ${f}: ${e.message}`);
    }
  }
  return out;
}

export const POLICIES = loadAll();
const BY_SOURCE = new Map();
for (const p of POLICIES) for (const s of p.applies_to) BY_SOURCE.set(String(s).toLowerCase(), p);

// 取り込み元の名前（candidate.source / meta.source）から札を引く。無ければ null。
export function policyFor(source) {
  return BY_SOURCE.get(String(source || "").toLowerCase()) || null;
}

// AI に渡す短い形（検索結果や取り込みの返り値に付ける）。
export function policySummary(source) {
  const p = policyFor(source);
  if (!p) return { source: String(source || ""), has_policy: false, store: "unknown" };
  return {
    source: String(source || ""), has_policy: true, policy_id: p.id,
    store: p.store.value,
    license_style: p.license_style.value,
    asset_license: p.asset_license.value,
    agent_use: p.automated_access.agent_use,
    credit: p.credit.value,
    provider_notice: p.provider_notice.value,
    commercial: p.commercial.value,
    redistribution: p.redistribution.value,
    youtube_monetize_ok: p.youtube_monetize_ok.value,
    uses: Object.fromEntries(USES.map((u) => [u, p.uses[u].state])),
    // 加工の方法・取得の方法で答えが分かれる用途（can_i_use に method / acquisition を渡す）
    uses_vary: Object.fromEntries(USES.filter((u) => p.uses[u].by_method || p.uses[u].by_acquisition)
      .map((u) => [u, [...(p.uses[u].by_method ? ["method"] : []), ...(p.uses[u].by_acquisition ? ["acquisition"] : [])]])),
    checked_on: p.checked_on,
  };
}

// ── 素材ごとのライセンスの字を読む ─────────────────────────────
// 分かるのは、CC の一族（BY・NC・ND・SA）・パブリックドメイン（CC0・PDM）・よくある寛容なライセンス（MIT・ISC・Apache・BSD）だけ。
// 分からない字（提供元の独自ライセンスの名前・空・unknown）は recognized:false で返す＝許しの側へは倒さない。
export function licenseTerms(license) {
  const raw = String(license || "").trim();
  const s = raw.toLowerCase();
  if (!s || s === "unknown") return { recognized: false, raw };
  if (/\bcc0\b|cc-zero|publicdomain|public domain|\bpdm\b|creative commons (0|zero)/.test(s)) return { recognized: true, family: "pd", raw };
  // URL なら /licenses/ の後ろ（by-nc/4.0）だけを見る。
  const m = s.match(/creativecommons\.org\/licenses\/([a-z-]+)/);
  const core = m ? m[1] : s;
  const tokens = new Set(core.split(/[^a-z]+/).filter(Boolean));
  const by = tokens.has("by") || /attribution/.test(core);
  const looksCC = !!m || tokens.has("cc") || /creative ?commons/.test(s) || /^by(-|$)/.test(core) || /attribution/.test(core);
  if (by && looksCC) {
    return {
      recognized: true, family: "cc", raw, by: true,
      nc: tokens.has("nc") || /non-?commercial/.test(core),
      nd: tokens.has("nd") || /no-?deriv/.test(core),
      sa: tokens.has("sa") || /share-?alike/.test(core),
    };
  }
  if (/\bmit\b|\bisc\b|\bapache\b|\bbsd\b/.test(s)) return { recognized: true, family: "permissive", raw };
  return { recognized: false, raw };
}

// 確認の記録（誰が・何を根拠に確かめたか）。by と basis の両方が要る。
// role … human＝人が自分で確かめた／agent＝呼んだ AI が確かめた。入口（MCP・CLI・REST）が付ける。
export function normalizeConfirm(confirm) {
  if (!confirm || typeof confirm !== "object") return null;
  const by = String(confirm.by || "").trim();
  const basis = String(confirm.basis || "").trim();
  if (by.length < 2 || basis.length < 4) return null;
  return { by, basis, role: confirm.role === "human" ? "human" : "agent" };
}
// 残っている未確認のうち、この確認の記録で埋まらない物を返す。
//   context（条件が足りない）は、確認では埋まらない＝条件を渡す。
//   caller は、人でも AI でも、確認の記録があれば埋まる。human は、人の確認の記録でだけ埋まる。
function remainingAfter(unconfirmed, confirm) {
  const c = normalizeConfirm(confirm);
  return unconfirmed.filter((x) => {
    if (x.who === "context") return true;
    if (!c) return true;
    if (x.who === "caller") return false;
    return c.role !== "human";
  });
}
const HOW_TO_CONFIRM = "未確認（unconfirmed）を一つずつ確かめてから、確認の記録（confirm＝誰が by・何を根拠に basis）を付けて、もう一度呼んでください。"
  + "who が context の物は、条件（license・method・acquisition・destination・commercial）を渡します。"
  + "who が caller の物は、呼んだ側（人か AI）が元ページで確かめます。who が human の物は、人が確かめて、人の確認として記録します（AI が人の確認を自分で付けてはいけません）。";

// ── 保存してよいかの判定 ────────────────────────────────────────
// 取り込みの全部の道がここを通る。
// opts.external … true＝道具が外から落として保存する道（adopt）。札が無い元は保存しない。
//                  false＝手元にあるファイルを登録する道（手動登録・パック・生成）。
// opts.license  … 候補の、素材ごとのライセンスの字。
// opts.actor    … "agent"（既定）＝AI エージェントが自動で呼んでいる／"human"＝人が自分で操作している。
// opts.confirm  … 確認の記録 { by, basis, role }。保存が札から決まらない元は、これが無ければ保存しない。
export function storageDecision(source, { external = true, license = "", actor = "agent", confirm = null } = {}) {
  const p = policyFor(source);
  const name = p?.name || String(source || "(不明)");
  if (!p) {
    return external
      ? { store: false, mode: "no_policy", reason: `「${name}」には決まりの札がありません。札の無い取り込み元からは保存しません（src/policies/sources/ に札を足してください）。` }
      : { store: true, mode: "no_policy", reason: "札の無い手元の素材（登録する人の記載に従う）" };
  }
  // AI エージェントからの自動の取得が保留・禁止の元は、エージェントの道では止める（保存の札より先に見る）。
  const gate = agentAccessGate(source, actor);
  if (external && gate) return { store: false, mode: gate.mode, reason: gate.reason };

  const basis = p.store.basis ? `（根拠: ${p.store.basis}）` : "";
  if (p.store.value === "allowed") return { store: true, mode: "allowed", reason: p.store.basis };
  if (p.store.value === "link_only") {
    return { store: false, mode: "link_only", reason: `${name} の決まりでは、素材を手元に保存できません（リンクのみ）。提供元が返した URL をそのまま使ってください。${basis}` };
  }
  if (p.store.value === "view_only") {
    return { store: false, mode: "view_only", reason: `${name} の決まりでは、探す・見るまでです（保存できません。URL を溜めて使う事もできません）。${basis}` };
  }
  // unknown：決まりの字からは決まらない。
  if (!external) return { store: true, mode: "unknown_manual", reason: `${name} の保存の可否は札からは決まりません。手元のファイルの登録なので、登録する人の責任で載せます。${basis}` };

  // 見込みでは保存しない。素材ごとのライセンスが読めて、それを元ページで確かめた記録がある時だけ保存する。
  const terms = licenseTerms(license);
  const c = normalizeConfirm(confirm);
  const byLicense = p.license_style.value === "standard_license" && terms.recognized;
  const unconfirmed = byLicense
    ? [{ code: "asset_license_unverified", layer: "asset", who: "caller",
        what: `この素材のライセンス（${terms.raw}）が、元ページの表示と合っているか`,
        how: "素材の元ページ（source_url）を開いて、ライセンスの表示を確かめる" }]
    : [{ code: terms.recognized ? "provider_store_unknown" : "asset_license_unrecognized", layer: terms.recognized ? "provider" : "asset", who: "human",
        what: terms.recognized ? `${name} が保存を許しているか（札からは決まりません）` : `この素材のライセンス（${terms.raw || "不明"}）が保存を許しているか`,
        how: "人が、提供元の決まり（terms_urls）と素材の元ページを読んで確かめる" }];
  const left = remainingAfter(unconfirmed, c);
  if (!left.length) {
    return { store: true, mode: byLicense ? "asset_license_confirmed" : "human_confirmed", confirmation: c,
      reason: `${name} の保存は札からは決まりませんが、${byLicense ? `素材のライセンス（${terms.raw}）を確かめた記録` : "人が確かめた記録"}があるので保存します。${basis}` };
  }
  return { store: false, mode: "needs_confirmation", unconfirmed: left, how_to_proceed: HOW_TO_CONFIRM,
    reason: `${name} の保存の可否は、札からは決まりません。見込みでは保存しません。${left.map((x) => x.what).join("／")} を確かめてから、確認の記録を付けて呼んでください。${basis}` };
}

// AI エージェントからの自動の取得が保留・禁止の元か。止める時は { mode, reason }、止めない時は null。
// 検索（sources/index.js）と取り込み（ingest.js）の両方が見る。
export function agentAccessGate(source, actor = "agent") {
  const p = policyFor(source);
  if (!p || actor === "human") return null;
  const au = p.automated_access.agent_use;
  if (au !== "pending" && au !== "forbidden") return null;
  const why = p.automated_access.agent_basis ? `（根拠: ${p.automated_access.agent_basis}）` : "";
  return {
    mode: au === "pending" ? "agent_pending" : "agent_forbidden",
    reason: au === "pending"
      ? `${p.name} は、AI エージェントからの自動の取得を保留にしています。提供元の決まりに合うかを確かめるまで、エージェントからは検索も取り込みもしません。人が自分で操作する画面からは使えます。${why}`
      : `${p.name} の決まりは、AI エージェントからの自動の取得を禁じています。${why}`,
  };
}

// ── 用途の判断の口 ──────────────────────────────────────────────
// 「この取り込み元の素材を、こう使ってよいか」を、三つの層に分けて、根拠と一緒に返す。
//   ① 提供元の決まり（札）    … 検索・取得・自動の取得・保存・商用の API 利用・用途ごとの状態
//   ② 素材ごとのライセンス    … CC の種類（BY・NC・ND・SA）など。提供元の札とは別に見る
//   ③ 実際の使い方            … 加工の方法・取得の方法・公開先・商用か
//
//   verdict … 全体の読み：
//     allowed        三つの層が全部、確かめられた（この用途・この条件の範囲で進めてよい）
//     forbidden      どれかの層で、明記の禁止か条件の違反
//     likely_allowed 許諾の範囲に入ると読めるが、確かめていない事が残っている（進めない）
//     ask            判断の材料が足りない（進めない）
//   ok_to_proceed … verdict が allowed の時だけ true。likely_allowed は、進めてよい印ではない。
//
// opts.license     … 素材ごとのライセンスの字（"by-nd-4.0" など）
// opts.method      … 加工の方法（human / program / generative_ai）。edit_basic・transform で要る
// opts.acquisition … 取得の方法（manual / api / agent）
// opts.destination … 公開先（personal / work / standalone）
// opts.commercial  … 商用か（true / false）
export function judgeUse(source, use, opts = {}) {
  const p = policyFor(source);
  const empty = { layers: null, unconfirmed: [], next_step: "", basis: [], cautions: [], obligations: null, other_prohibitions: [] };
  if (!USES.includes(use)) {
    return { source: String(source || ""), use, verdict: "ask", ok_to_proceed: false,
      reason: `知らない用途です。用途は次のどれかで: ${USES.join(" / ")}`, uses: USE_DESCRIPTIONS, ...empty, basis_note: BASIS_NOTE };
  }
  const out = { source: String(source || ""), use, use_means: USE_DESCRIPTIONS[use] };
  if (!p) {
    const un = [{ code: "no_policy", layer: "provider", who: "human", what: "この取り込み元の決まり（札がありません）", how: "登録した時の出典とライセンスを見て、人が確かめる" }];
    return { ...out, has_policy: false, state: "not_mentioned", verdict: "ask", ok_to_proceed: false,
      reason: "この取り込み元の札がありません。登録した時の出典とライセンスを見るか、人に聞いてください。",
      ...empty, unconfirmed: un, next_step: nextStep("ask", un),
      basis_note: BASIS_NOTE, checked_at: null, quotes: [], terms_urls: [] };
  }

  const method = METHODS.includes(opts.method) ? opts.method : "";
  const acquisition = ACQUISITIONS.includes(opts.acquisition) ? opts.acquisition : "";
  const destination = use === "redistribute_raw" ? "standalone" : DESTINATIONS.includes(opts.destination) ? opts.destination : "";
  const com = opts.commercial === true || opts.commercial === "true" ? true : opts.commercial === false || opts.commercial === "false" ? false : null;
  const license = String(opts.license || "");

  const style = p.license_style;
  const u0 = p.uses[use];
  const basis = [];
  const cautions = [];
  const forbids = [];
  const unconfirmed = [];
  const need = (code, layer, who, what, how) => { if (!unconfirmed.some((x) => x.code === code)) unconfirmed.push({ code, layer, who, what, how }); };

  // ── ① 提供元の決まり ──
  // 加工の方法・取得の方法で答えが分かれる用途は、渡された条件で札の枝を選ぶ。条件が無ければ決めない。
  let cur = { state: u0.state, basis: u0.basis, caution: u0.caution, reason: u0.reason };
  const pending = [];
  let methodResolved = false;
  for (const [dim, val, table, label, desc] of [
    ["method", method, u0.by_method, "加工の方法", METHOD_DESCRIPTIONS],
    ["acquisition", acquisition, u0.by_acquisition, "取得の方法", ACQUISITION_DESCRIPTIONS],
  ]) {
    if (!table) continue;
    if (val && table[val]) {
      const v = table[val];
      cur = { state: v.state, basis: v.basis || cur.basis, caution: v.caution, reason: v.reason };
      if (dim === "method") methodResolved = true;
    } else if (!val) {
      pending.push(`${label}（${dim}）で答えが分かれます: ${Object.entries(table).map(([k, v]) => `${k}＝${v.state}`).join("／")}`);
      need(`${dim}_missing`, "usage", "context", `${label}（${dim}）`, `${dim} を渡す: ${Object.entries(desc).map(([k, v]) => `${k}＝${v}`).join("／")}`);
    }
  }
  if (cur.basis) basis.push(`用途の根拠: ${cur.basis}`);

  let pv, preason;
  const terms = licenseTerms(p.asset_license.value === "uniform" && p.asset_license.license ? p.asset_license.license : license);
  if (pending.length) {
    pv = "ask"; preason = `この使い方は、${pending.join("。")}。条件を渡して、もう一度聞いてください。`;
  } else if (cur.state === "explicit_allow") {
    pv = "allowed"; preason = cur.reason || "提供元の決まりに、許すと書いてあります。";
  } else if (cur.state === "explicit_forbid") {
    pv = "forbidden"; preason = cur.reason || "提供元の決まりに、禁止と書いてあります。";
    forbids.push(preason);
  } else if (style.value === "standard_license" && (terms.recognized || p.asset_license.value === "per_asset")) {
    pv = "by_license";
    preason = "提供元の札には、この使い方の名指しがありません。この元は一般の許諾（ライセンス）で配っているので、素材のライセンスの本文で決まります。";
    if (style.basis) basis.push(`許しの型（${style.value}）の根拠: ${style.basis}`);
  } else if (style.value === "enumerated_prohibitions" || style.value === "standard_license") {
    pv = "likely_allowed";
    preason = style.value === "enumerated_prohibitions"
      ? "この使い方は決まりに書いていません。この元は禁止を並べる型で、並んだ禁止に入っていないので、許諾の範囲に入る見込みです。ただし、見込みは読み方です。書いていない事が全部許されるとは限りません。"
      : "この使い方は決まりに名指しでは書いていません。一般の許諾の元ですが、ライセンスの本文をこの道具は読めていないので、見込みです。";
    if (style.basis) basis.push(`許しの型（${style.value}）の根拠: ${style.basis}`);
    need("provider_not_mentioned", "provider", "human", `${p.name} の決まりが、この使い方（${use}）を許す範囲に入れているか`, "人が、元の決まり（terms_urls）を読んで確かめる");
  } else {
    pv = "ask";
    preason = `この使い方は決まりに書いていません。この元の許しの型は ${style.value} で、書いていない事を許されたとは読めません。`;
    if (style.basis) basis.push(`許しの型（${style.value}）の根拠: ${style.basis}`);
    need("provider_not_mentioned", "provider", "human", `${p.name} の決まりが、この使い方（${use}）を許しているか`, "人が、元の決まり（terms_urls）を読むか、提供元に確かめる");
  }
  if (cur.caution && pv !== "forbidden") cautions.push(cur.caution);

  // 加工の方法：切る・作り変えるは、誰が・何で加工するかで答えが変わる。
  // （札が加工の方法ごとの枝を持っていて、その枝で決まった時は、ここは通らない。枝に無い方法が渡された時は、ここで見る。）
  if ((use === "edit_basic" || use === "transform") && !methodResolved && pv !== "forbidden") {
    if (!method) {
      need("method_missing", "usage", "context", "加工の方法（method）", `method を渡す: ${Object.entries(METHOD_DESCRIPTIONS).map(([k, v]) => `${k}＝${v}`).join("／")}`);
    } else if (method === "generative_ai") {
      const ai = p.ai_edit_ok.value;
      if (ai === false) forbids.push(`${p.name} の決まりは、AI での加工を禁じています。${p.ai_edit_ok.basis ? `（根拠: ${p.ai_edit_ok.basis}）` : ""}`);
      else if (ai !== true) need("ai_edit_unknown", "provider", "human", `${p.name} の決まりが、生成 AI での加工（外の AI サービスへ素材を送る事も含む）を許しているか`, "人が、元の決まりを読むか、提供元に確かめる（改変を許す字だけでは、AI での加工まで許されたとは読みません）");
    }
  }

  // 商用：提供元の決まり（API の商用の利用も含む）。素材のライセンスの NC とは別に見る。
  const pc = p.commercial.value;
  if (pc === false && com === true) forbids.push(`${p.name} の決まりは、商用の利用を許していません。${p.commercial.basis ? `（根拠: ${p.commercial.basis}）` : ""}`);
  else if (pc !== true && pc !== false) {
    if (com === null) need("commercial_missing", "usage", "context", "商用の利用か（commercial）", "commercial を true か false で渡す");
    else if (com === true) need("provider_commercial_unknown", "provider", "human", `${p.name} が、商用の利用（API の商用の利用も含む）を許しているか`, "人が、元の決まりを読むか、提供元に確かめる（素材のライセンスが商用を許していても、提供元の API の商用の条件は別です）");
  }

  // AI エージェントからの自動の取得。
  const au = p.automated_access.agent_use;
  if (au === "pending" || au === "forbidden") {
    const why = p.automated_access.agent_basis ? `（根拠: ${p.automated_access.agent_basis}）` : "";
    if (acquisition === "agent") {
      if (au === "forbidden") forbids.push(`${p.name} の決まりは、AI エージェントからの自動の取得を禁じています。${why}`);
      else { if (pv !== "forbidden") { pv = "ask"; preason += " ただし、AI エージェントからの自動の取得は、提供元に確かめるまで保留です。"; } need("agent_access_pending", "provider", "human", `${p.name} の API を、AI エージェントが自動で呼んでよいか（保留）`, `人が、提供元に確かめて、札の automated_access.agent_use を直す${why}`); }
    } else if (!acquisition) {
      need("acquisition_missing", "usage", "context", "取得の方法（acquisition）", `acquisition を渡す: ${Object.entries(ACQUISITION_DESCRIPTIONS).map(([k, v]) => `${k}＝${v}`).join("／")}`);
    }
  } else if (au === "not_stated" && acquisition === "agent") {
    cautions.push(`${p.name} の決まりに、AI エージェントからの自動の取得を名指しした字は確かめていません${p.automated_access.agent_basis ? `（${p.automated_access.agent_basis}）` : ""}。回数の上限と、まとめて集める事の禁止は守ってください。`);
  }

  // ── ② 素材ごとのライセンス ──
  const al = p.asset_license;
  let av, areason;
  const before = unconfirmed.length, beforeF = forbids.length;
  if (al.value === "uniform" && !al.license) {
    av = "allowed";
    areason = "この元は、全部の素材に同じ決まりを当てている、と札が言っています。素材ごとの条件は、提供元の層で見ています。";
  } else if (!terms.recognized) {
    av = "ask";
    if (!license.trim()) {
      areason = "この元は、素材ごとにライセンスが違います。素材のライセンスが渡されていないので、判断できません。";
      need("asset_license_missing", "asset", "context", "素材ごとのライセンス（license）", "license を渡す（MCP なら asset_id を渡せば、台帳から読みます）");
    } else {
      areason = `この素材のライセンスの字（${license}）を、この道具は読めません。`;
      need("asset_license_unrecognized", "asset", "human", `この素材のライセンス（${license}）が、この使い方を許しているか`, "人が、素材の元ページとライセンスの本文を読んで確かめる");
    }
  } else {
    areason = assetTermsCheck(terms, use, com, { providerAllowsTraining: use === "ai_training" && cur.state === "explicit_allow", need, forbids, cautions });
    if (al.value === "per_asset" && al.verify_at_source) {
      need("asset_license_unverified", "asset", "caller", `この素材のライセンス（${terms.raw}）が、元ページの表示と合っているか`,
        `素材の元ページを開いて、ライセンスの表示を確かめる${al.basis ? `（${al.basis}）` : ""}`);
    }
    av = forbids.length > beforeF ? "forbidden" : unconfirmed.length > before ? "ask" : "allowed";
  }

  // ── ③ 実際の使い方 ──
  let uv = "allowed", ureason = "";
  if (use !== "redistribute_raw" && use !== "ai_training") {
    if (!destination) {
      need("destination_missing", "usage", "context", "公開先（destination）", `destination を渡す: ${Object.entries(DESTINATION_DESCRIPTIONS).map(([k, v]) => `${k}＝${v}`).join("／")}`);
    } else if (destination === "standalone") {
      // 素材のファイルのまま配るなら、切っても色を変えても、再配布として見る。
      const r = judgeUse(source, "redistribute_raw", { ...opts, destination: "standalone" });
      if (r.verdict === "forbidden") { uv = "forbidden"; ureason = `公開先が standalone（素材のファイルのまま配る）です。${r.reason}`; forbids.push(ureason); }
      else for (const x of r.unconfirmed) need(x.code, x.layer, x.who, x.what, x.how);
      for (const c of r.cautions || []) if (!cautions.includes(c)) cautions.push(c);
    }
  }
  const ctxMissing = unconfirmed.filter((x) => x.layer === "usage");
  if (uv !== "forbidden") {
    uv = ctxMissing.length ? "ask" : "allowed";
    ureason = ctxMissing.length ? `使い方の条件が足りません: ${ctxMissing.map((x) => x.what).join("・")}` : "渡された使い方の条件の範囲では、問題は見つかりませんでした。";
  }

  // ── 全体 ──
  let verdict, reason;
  if (forbids.length) { verdict = "forbidden"; reason = forbids.join(" "); }
  else if (!unconfirmed.length) { verdict = "allowed"; reason = `${pv === "by_license" ? areason : preason} 三つの層（提供元の決まり・素材のライセンス・実際の使い方）を、渡された条件の範囲で確かめました。`; }
  else {
    verdict = pv === "ask" || av === "ask" ? "ask" : "likely_allowed";
    reason = `${preason} 確かめていない事が ${unconfirmed.length} 件あるので、進めません: ${unconfirmed.map((x) => x.what).join("／")}`;
  }
  const left = verdict === "forbidden" ? [] : unconfirmed;

  // 根拠の字：用途の根拠と許しの型の根拠が指している引用（basis の中の「quotes:欄の名前」）を一緒に返す。
  const refs = new Set();
  for (const b of [u0.basis, cur.basis, style.basis, p.automated_access.agent_basis]) for (const m of String(b).matchAll(/quotes:([a-z0-9_]+)/g)) refs.add(m[1]);
  const quotes = p.quotes.filter((q) => refs.has(q.field));
  return {
    ...out, has_policy: true, policy_id: p.id, policy_name: p.name,
    state: cur.state, license_style: style.value,
    verdict,
    // 判断と、進めてよいかは別。進めてよいのは、三つの層が全部確かめられた時（allowed）だけ。
    ok_to_proceed: verdict === "allowed",
    reason,
    layers: {
      provider: { verdict: pv, reason: preason },
      asset: { verdict: av, reason: areason, asset_license: al.value, license: terms.raw || license || "" },
      usage: { verdict: uv, reason: ureason, given: { method: method || null, acquisition: acquisition || null, destination: destination || null, commercial: com } },
    },
    unconfirmed: left,
    next_step: nextStep(verdict, left),
    basis, cautions,
    // 表示の義務は二つに分ける：素材のライセンスが求める作者の表示／提供元（API の利用）が求める表示。
    obligations: {
      author_credit: p.credit.value, author_credit_basis: p.credit.basis,
      provider_notice: p.provider_notice.value, provider_notice_text: p.provider_notice.text, provider_notice_basis: p.provider_notice.basis,
    },
    // 用途に関係なく、この元が禁じている事（作者を偽る、など）。
    other_prohibitions: p.other_prohibitions,
    // 断り：この答えがどういう物か。必ず付ける。
    basis_note: BASIS_NOTE,
    checked_at: p.checked_on,
    quotes, terms_urls: p.terms_urls,
  };
}

// 素材のライセンス（読めた物）と用途を照らす。足りない事は need へ、違反は forbids へ、注は cautions へ。戻りは一行の説明。
function assetTermsCheck(terms, use, com, { providerAllowsTraining, need, forbids, cautions }) {
  if (terms.family === "pd") return `素材のライセンス（${terms.raw}）はパブリックドメイン相当です。`;
  if (terms.family === "permissive") {
    cautions.push(`素材のライセンス（${terms.raw}）は、配る時に著作権の表示と許諾の文を付ける事を求めます。`);
    return `素材のライセンス（${terms.raw}）は、使う・変える・配る事を広く許します（表示の条件つき）。`;
  }
  const lic = terms.raw;
  cautions.push(`素材のライセンス（${lic}）は、作者・ライセンスの表示（クレジット）を求めます。`);
  if (terms.nc) {
    if (com === true) forbids.push(`この素材のライセンス（${lic}）は NC（非営利のみ）です。商用の利用には使えません。`);
    else if (com === null) need("commercial_missing", "usage", "context", "商用の利用か（commercial）", "commercial を true か false で渡す（この素材は NC＝非営利のみ）");
  }
  if (terms.nd) {
    if (use === "transform") forbids.push(`この素材のライセンス（${lic}）は ND（改変禁止）です。作り変えた物は公開できません。`);
    else if (use === "edit_basic" || use === "combine") {
      need("nd_boundary", "asset", "human", `ND（改変禁止）の素材で、この使い方（${use}）が「改変」に当たらないか`,
        "人が確かめる（切る・詰めるは改変の境目。音楽を映像に合わせて使う事は、CC の説明では改変に当たります）。変えずに使うのが安全です");
    }
  }
  if (terms.sa) {
    if (use === "transform" || use === "edit_basic") {
      need("share_alike", "asset", "human", `SA（継承）の素材を変えた物に、同じライセンスを付けて出せるか`, "人が、作る物のライセンスと合わせて確かめる");
    } else cautions.push(`この素材のライセンス（${lic}）は SA（継承）です。変えた物を出す時は、同じライセンスを付ける義務があります。`);
  }
  if (use === "ai_training" && !providerAllowsTraining) {
    need("ai_training_license", "asset", "human", `この素材のライセンス（${lic}）の下で、学習データにしてよいか`, "人が確かめる（CC のライセンスは、学習について名指ししていません）");
  }
  return `素材のライセンス（${lic}）は CC の一族です${[terms.nc && "NC", terms.nd && "ND", terms.sa && "SA"].filter(Boolean).length ? `（${[terms.nc && "NC＝非営利のみ", terms.nd && "ND＝改変禁止", terms.sa && "SA＝継承"].filter(Boolean).join("・")}）` : "（BY＝表示）"}。`;
}

function nextStep(verdict, unconfirmed) {
  if (verdict === "forbidden") return "しない。";
  if (verdict === "allowed") return "確かめた範囲（この用途・渡した条件）で進めてよい。条件が変わったら、もう一度聞く。";
  const by = (who) => unconfirmed.filter((x) => x.who === who).map((x) => x.what);
  const parts = ["自動では進めない。"];
  if (by("context").length) parts.push(`条件を渡して、もう一度聞く: ${by("context").join("・")}。`);
  if (by("caller").length) parts.push(`呼んだ側（人か AI）が元ページで確かめる: ${by("caller").join("・")}。`);
  if (by("human").length) parts.push(`人に確かめてもらう: ${by("human").join("・")}。`);
  return parts.join(" ");
}

// 判断の口の答えに毎回付ける断り。
export const BASIS_NOTE = "これは、規約・ライセンスの字からの読み方です。法律の判断ではありません。権利の正しさを保証しません。likely_allowed（許される見込み）は読み方であって、進めてよい印ではありません（ok_to_proceed を見てください）。確かめた日（checked_at）と根拠（quotes の要約と短い引用）・元のページ（terms_urls）を一緒に返します。決まりは変わるので、大事な使い方の前には元のページを読み直すか、人に確かめてください。";

// ── 書き出しの門 ────────────────────────────────────────────────
// 取り込みの承認（approved＝手元の作業に使える）と、書き出してよいかは別。公開先ごとに、再配布の可否と札を見る。
// meta … 台帳の素材。opts.destination … 公開先（personal / work / standalone）。opts.commercial … 商用か。
// opts.confirm … 確認の記録 { by, basis, role }。
// 戻り: { ok, mode, reason, destination, use, judgement?, unconfirmed?, confirmation? }
//   mode: personal（手元だけ）／cleared（三つの層が確かめられた）／confirmed（確認の記録で通した）／
//         destination_missing／forbidden／needs_confirmation
export function exportDecision(meta = {}, { destination = "", commercial, confirm = null } = {}) {
  if (!DESTINATIONS.includes(destination)) {
    return { ok: false, mode: "destination_missing", destinations: DESTINATION_DESCRIPTIONS,
      reason: `公開先（destination）を指定してください: ${Object.entries(DESTINATION_DESCRIPTIONS).map(([k, v]) => `${k}＝${v}`).join("／")}。取り込みの承認（approved）は、手元の作業に使える印です。公開してよい印ではありません。` };
  }
  if (destination === "personal") {
    return { ok: true, mode: "personal", destination,
      reason: "手元で使うだけ（公開・配布しない）として書き出します。公開・配布する時は、公開先を work か standalone にして、もう一度書き出してください。" };
  }
  // 作品に組み込む：背景画像は 16:9 に切ってあるので「切る（プログラムで）」、ほかは「そのまま」。素材のまま配る：再配布。
  const kind = String(meta.kind || "image");
  const use = destination === "standalone" ? "redistribute_raw" : kind === "image" ? "edit_basic" : "use_as_is";
  const acquisition = meta.acquired_via === "mcp" ? "agent" : meta.acquired_via === "manual" ? "manual" : meta.acquired_via ? "api" : undefined;
  const j = judgeUse(meta.source, use, { license: meta.license || "", destination, commercial, method: use === "edit_basic" ? "program" : undefined, acquisition });
  const short = { verdict: j.verdict, reason: j.reason, layers: j.layers, cautions: j.cautions, obligations: j.obligations, terms_urls: j.terms_urls, basis_note: j.basis_note };
  if (j.verdict === "forbidden") return { ok: false, mode: "forbidden", destination, use, reason: j.reason, judgement: short };

  const unconfirmed = [...j.unconfirmed];
  // 台帳が「再配布不可」と記している素材を、素材のまま配ろうとしている時。
  if (destination === "standalone" && meta.redistribution_allowed === false && !unconfirmed.some((x) => x.code === "ledger_no_redistribution")) {
    unconfirmed.push({ code: "ledger_no_redistribution", layer: "asset", who: "human", what: "台帳では、この素材は再配布不可の印です（redistribution_allowed=false）", how: "人が、素材のライセンスを読んで確かめる" });
  }
  if (!unconfirmed.length) return { ok: true, mode: "cleared", destination, use, reason: j.reason, judgement: short };
  const c = normalizeConfirm(confirm);
  const left = remainingAfter(unconfirmed, c);
  if (!left.length) {
    return { ok: true, mode: "confirmed", destination, use, confirmation: c, confirmed_items: unconfirmed.map((x) => x.code),
      reason: `確かめていない事が ${unconfirmed.length} 件ありましたが、確認の記録（${c.role === "human" ? "人" : "呼んだ AI"}: ${c.by}）があるので書き出します。`, judgement: short };
  }
  return { ok: false, mode: "needs_confirmation", destination, use, unconfirmed: left, how_to_proceed: HOW_TO_CONFIRM,
    reason: `この公開先（${destination}）へは、まだ書き出せません。確かめていない事: ${left.map((x) => `${x.what}〔${x.who}〕`).join("／")}`, judgement: short };
}

// 検索の結果を何時間持つか（提供元がキャッシュを求める時だけ 0 より大きい）。
export function searchCacheHours(source) {
  return policyFor(source)?.api.search_cache_hours || 0;
}

// ── クレジットの文 ──────────────────────────────────────────────
// 札の credit_template から、そのまま貼れる一行を作る。
//   置き換える所: {title} {author} {author_url} {source_url} {license} {license_url}
//   " / " で区切った一区切りの中の置き換えが全部空なら、その区切りごと落とす（「by 」だけ残る、を避ける）。
const DEFAULT_TEMPLATE = "\"{title}\" by {author} / {license} ({license_url}) / {source_url}";

function withParams(url, params) {
  if (!url || !params) return url || "";
  try {
    const u = new URL(url);
    for (const [k, v] of new URLSearchParams(params)) u.searchParams.set(k, v);
    return u.href;
  } catch { return url; }
}

// item … 台帳の meta でも、検索の候補でもよい。
// opts.appName … 札の credit_link_params の {app} に入る名前（Unsplash の utm_source など）。
export function creditText(item = {}, { appName = "background-forge" } = {}) {
  const p = policyFor(item.source);
  const params = (p?.credit_link_params || "").replaceAll("{app}", encodeURIComponent(appName));
  const v = {
    title: item.title || item.display_name || "",
    author: item.author || "",
    author_url: withParams(item.author_url || "", params),
    source_url: item.source_url || "",
    license: item.license || item.license_raw || "",
    license_url: item.license_url || "",
  };
  const template = (p?.credit_template || DEFAULT_TEMPLATE).replaceAll("{params}", params);
  const parts = [];
  for (const seg of template.split(" / ")) {
    const keys = [...seg.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
    if (keys.length && keys.every((k) => !v[k])) continue;
    const text = seg.replace(/\{(\w+)\}/g, (_, k) => v[k] || "")
      .replace(/\(\s*\)/g, "").replace(/""/g, "").replace(/\s+by\s*$/i, "").replace(/\s{2,}/g, " ").trim();
    if (text) parts.push(text);
  }
  return parts.join(" / ");
}

// 保存しない元（リンクのみ・見るだけ・保留・確認待ち・決まらない・札なし）について、保存の代わりに返す物。
// ファイルも台帳も書かない。URL と出典と札だけを返す。
export function linkOnlyResult(candidate = {}, decision = {}, opts = {}) {
  const notice = noticeFor(candidate.source);
  const canLink = decision.mode === "link_only";
  return {
    stored: false,
    mode: decision.mode || "link_only",
    reason: decision.reason || "",
    ...(decision.unconfirmed ? { unconfirmed: decision.unconfirmed, how_to_proceed: decision.how_to_proceed || "" } : {}),
    source: candidate.source || "",
    source_asset_id: String(candidate.source_asset_id ?? ""),
    kind: candidate.kind || "",
    title: candidate.title || "",
    // リンクのみ＝提供元が返した URL をそのまま渡す（置き直さない・書き換えない）。それ以外は URL を渡さない。
    url: canLink ? (candidate.download_url || "") : "",
    thumbnail_url: canLink ? (candidate.thumbnail_url || "") : "",
    source_url: candidate.source_url || "",
    author: candidate.author || "",
    author_url: candidate.author_url || "",
    license: candidate.license_raw || "",
    license_url: candidate.license_url || "",
    credit_text: creditText(candidate, opts),
    platform_notice: notice ? { required: notice.required, notice: notice.notice, url: notice.url } : null,
    policy: policySummary(candidate.source),
  };
}
