// license.js — ソース/ライセンス文字列から license_status と各フラグを判定する。
// 方針: 不明・複雑は必ず needs_review。Wikimedia は常に needs_review。安全側に倒す。
import { visualChecksRequired } from "./kinds.js";

// license_status の語彙（UIの雑な「著作権フリー」表現を禁じる内部ステータス）
export const LICENSE_STATUS = [
  "public_domain", "commercial_ok", "credit_required", "credit_recommended",
  "free_with_conditions", "needs_review", "rejected",
];

// approval_status の語彙。engine が自動で approved にすることは無い（人間承認必須）。
export const APPROVAL_STATUS = ["inbox", "needs_review", "approved", "rejected"];

const base = () => ({
  license_status: "needs_review",
  credit_required: true,
  credit_recommended: true,
  commercial_use: false,
  redistribution_allowed: false,
});

// CreativeCommons 系（Openverse/Wikimedia が返す "cc0","by","by-sa","by-nc","by-nd","pdm" 等）
function fromCC(licRaw = "") {
  const lic = String(licRaw).toLowerCase();
  const o = base();
  if (lic.startsWith("cc0") || lic.startsWith("pdm") || lic.includes("public")) {
    return { license_status: "public_domain", credit_required: false, credit_recommended: true, commercial_use: true, redistribution_allowed: true };
  }
  const nc = lic.includes("nc"); // 非商用
  const nd = lic.includes("nd"); // 改変不可（=16:9加工が不可、危険）
  const sa = lic.includes("sa"); // 継承（プロジェクトに伝播、危険）
  o.credit_required = true;
  o.credit_recommended = true;
  o.commercial_use = !nc;
  o.redistribution_allowed = !nd; // nd は再配布した派生を作れない
  if (nd || sa || nc) o.license_status = "needs_review"; // 罠になる条件は人間確認へ
  else o.license_status = "credit_required"; // 素の CC-BY
  return o;
}

// 寛容なオープンソースライセンス（アイコンセット等のUI素材で使われる）。
// 表記が明確なものだけを判定し、曖昧なものは従来通り needs_review に落とす。
function fromPermissive(licRaw = "") {
  const lic = String(licRaw).toLowerCase();
  if (/\bmit\b/.test(lic)) {
    return { license_status: "commercial_ok", credit_required: false, credit_recommended: true, commercial_use: true, redistribution_allowed: true };
  }
  if (/apache/.test(lic)) {
    return { license_status: "commercial_ok", credit_required: false, credit_recommended: true, commercial_use: true, redistribution_allowed: true };
  }
  if (/\bisc\b|\bbsd\b/.test(lic)) {
    return { license_status: "commercial_ok", credit_required: false, credit_recommended: true, commercial_use: true, redistribution_allowed: true };
  }
  if (/\bofl\b|open font license/.test(lic)) {
    return { license_status: "free_with_conditions", credit_required: false, credit_recommended: true, commercial_use: true, redistribution_allowed: true };
  }
  return null;
}

// ソース別の既定。license には API 由来の生ライセンス文字列を渡す。
export function evaluateLicense(source, licenseRaw = "") {
  const s = String(source || "").toLowerCase();
  if (s === "pexels") {
    return { license_status: "free_with_conditions", credit_required: false, credit_recommended: true, commercial_use: true, redistribution_allowed: false, license: licenseRaw || "Pexels License" };
  }
  if (s === "unsplash") {
    return { license_status: "free_with_conditions", credit_required: false, credit_recommended: true, commercial_use: true, redistribution_allowed: false, license: licenseRaw || "Unsplash License" };
  }
  if (s === "openverse") {
    return { ...fromCC(licenseRaw), license: licenseRaw || "unknown" };
  }
  if (s === "pixabay" || s === "pixabay_video") {
    // Pixabay Content License: 商用可・クレジット不要（推奨）。素材そのものの再配布は不可。
    return { license_status: "commercial_ok", credit_required: false, credit_recommended: true, commercial_use: true, redistribution_allowed: false, license: licenseRaw || "Pixabay Content License" };
  }
  if (s === "pexels_video") {
    return { license_status: "free_with_conditions", credit_required: false, credit_recommended: true, commercial_use: true, redistribution_allowed: false, license: licenseRaw || "Pexels License" };
  }
  if (s === "giphy") {
    // Giphy は投稿者由来で権利が一定しない。安全側に倒して常に人間確認へ。
    return { ...base(), license_status: "needs_review", license: licenseRaw || "Giphy (要確認)" };
  }
  if (s === "freesound") {
    return { ...fromCC(licenseRaw), license: licenseRaw || "unknown" };
  }
  if (s === "wikimedia") {
    // Commons はライセンスが多様で継承条件も絡む。engine では常に needs_review 固定。
    return { ...base(), license_status: "needs_review", license: licenseRaw || "Wikimedia (要確認)" };
  }
  // 未知ソース（アイコンセット・manual 等）。明確な寛容ライセンス表記だけ拾い、他は needs_review。
  const perm = fromPermissive(licenseRaw);
  if (perm) return { ...perm, license: licenseRaw };
  const cc = String(licenseRaw).toLowerCase();
  if (/^cc|creative ?commons|\bpdm\b/.test(cc)) return { ...fromCC(licenseRaw), license: licenseRaw };
  return { ...base(), license: licenseRaw || "unknown" };
}

// approved にしてよいかの門番。engine 全体で唯一の判定点。
// people/logo/watermark の目視確認は「写っているもの」がある種別（image/motion）にだけ課す。
// audio/ui に課すと配布モードで永久に承認できなくなるため、kind で出し分ける。
export function approvalGate(meta) {
  const reasons = [];
  if (!meta.license || meta.license_status === "needs_review" || meta.license_status === "rejected")
    reasons.push("license_status が承認可能でない");
  if (visualChecksRequired(meta.kind)) {
    if (!meta.people_checked) reasons.push("people_checked が未完了");
    if (!meta.logo_checked) reasons.push("logo_checked が未完了");
    if (!meta.watermark_checked) reasons.push("watermark_checked が未完了");
  }
  if (!meta.source || !meta.source_url) reasons.push("出典情報が不足");
  return { ok: reasons.length === 0, reasons };
}
