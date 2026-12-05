// 決まりの札の試験（保存の札・用途の判断の口・検索のキャッシュ）。
// 外へは出ない・npm の依存を読まない。作り物の名前は全部ダミー。
// 実行: node --test tests/policies.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// 素材の置き場を一時フォルダへ向ける（この倉庫の background_assets/ には書かない）。
process.env.BACKGROUNDFORGE_ASSETS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "bgf-test-policies-"));

const { POLICIES, policyFor, policySummary, storageDecision, agentAccessGate, judgeUse, normalizePolicy, linkOnlyResult, searchCacheHours,
  licenseTerms, STORE, USES, USE_STATES, LICENSE_STYLES, METHODS, ACQUISITIONS, DESTINATIONS, AGENT_USE, ASSET_LICENSE, BASIS_NOTE } = await import("../src/policies/index.js");
const { SOURCES, SOURCE_NAMES } = await import("../src/sources/index.js");
const { cachedSearch } = await import("../src/cache.js");

const DUMMY_AGENT = { by: "dummy-agent", basis: "ダミーの元ページを開いて、ライセンスの表示を見た", role: "agent" };
const DUMMY_HUMAN = { by: "dummy person", basis: "ダミーの規約のページを人が読んだ", role: "human" };
const codes = (j) => j.unconfirmed.map((x) => x.code);

// ── 札の形 ──────────────────────────────────────────────────────
test("検索できる取り込み元には、全部に札がある", () => {
  for (const name of SOURCE_NAMES) assert.ok(policyFor(name), `札が無い: ${name}`);
});

test("札の値は語彙の中にある。用途は六つ全部に状態がある。「書いていない」を unknown と呼んでいない", () => {
  assert.ok(POLICIES.length >= 19);
  for (const p of POLICIES) {
    assert.ok(STORE.includes(p.store.value), `${p.id}.store`);
    assert.ok(LICENSE_STYLES.includes(p.license_style.value), `${p.id}.license_style`);
    assert.ok(p.license_style.basis, `${p.id}.license_style.basis`);
    assert.ok(ASSET_LICENSE.includes(p.asset_license.value), `${p.id}.asset_license`);
    assert.ok(p.asset_license.basis, `${p.id}.asset_license.basis`);
    assert.ok(AGENT_USE.includes(p.automated_access.agent_use), `${p.id}.agent_use`);
    assert.ok(p.checked_on, `${p.id}.checked_on`);
    for (const u of USES) {
      assert.ok(USE_STATES.includes(p.uses[u].state), `${p.id}.uses.${u}`);
      assert.ok(p.uses[u].basis, `${p.id}.uses.${u}.basis`);
      for (const [table, names] of [[p.uses[u].by_method, METHODS], [p.uses[u].by_acquisition, ACQUISITIONS]]) {
        for (const [k, v] of Object.entries(table || {})) {
          assert.ok(names.includes(k), `${p.id}.uses.${u} の枝の名前: ${k}`);
          assert.ok(USE_STATES.includes(v.state) && v.basis, `${p.id}.uses.${u}.${k}`);
        }
      }
    }
  }
  assert.ok(!USE_STATES.includes("unknown"));
});

test("札の中の「quotes:欄」の指し先は、その札の引用に在る（用途の枝・素材のライセンス・表示・自動の取得の根拠も）", () => {
  for (const p of POLICIES) {
    const fields = new Set(p.quotes.map((q) => q.field));
    const texts = [p.license_style.basis, p.asset_license.basis, p.provider_notice.basis, p.credit.basis, p.automated_access.agent_basis,
      ...p.other_prohibitions.map((o) => o.basis)];
    for (const u of USES) {
      texts.push(p.uses[u].basis);
      for (const v of Object.values({ ...(p.uses[u].by_method || {}), ...(p.uses[u].by_acquisition || {}) })) texts.push(v.basis);
    }
    for (const t of texts) for (const m of String(t).matchAll(/quotes:([a-z0-9_]+)/g)) {
      assert.ok(fields.has(m[1]), `${p.id}: quotes:${m[1]} が引用に無い`);
    }
  }
});

test("引用は最小限：どの引用にも自分の言葉の要約があり、元の字の引用は 160 字まで・出どころの URL つき", () => {
  let n = 0;
  for (const p of POLICIES) for (const q of p.quotes) {
    n++;
    assert.ok(q.summary && q.summary.length >= 6, `${p.id}.${q.field}: 要約が無い`);
    assert.ok(typeof q.text === "string" && q.text.length <= 160, `${p.id}.${q.field}: 引用が長い（${q.text.length} 字）`);
    assert.match(q.url, /^https:\/\//, `${p.id}.${q.field}: URL`);
  }
  assert.ok(n > 50);
});

test("札の書き忘れは「許可」に化けない", () => {
  const p = normalizePolicy({ id: "dummy_card", store: "yes", license_style: { value: "anything_goes" }, uses: { transform: { state: "ok" } },
    asset_license: { value: "whatever" }, automated_access: { agent_use: "sure" } });
  assert.equal(p.store.value, "unknown");
  assert.equal(p.license_style.value, "unclear");
  assert.equal(p.uses.transform.state, "not_mentioned");
  assert.equal(p.uses.use_as_is.state, "not_mentioned");
  assert.equal(p.commercial.value, "unknown");
  assert.equal(p.provider_notice.value, "unknown");
  assert.equal(p.asset_license.value, "per_asset", "素材のライセンスは「素材ごと」に倒す");
  assert.equal(p.asset_license.verify_at_source, true, "元ページで確かめる側に倒す");
  assert.equal(p.automated_access.agent_use, "not_stated");
  assert.equal(p.checked_on, "unknown");
  assert.deepEqual(p.applies_to, ["dummy_card"]);
});

test("見本の札（_ で始まるファイル）は読み込まれない", () => {
  assert.equal(policyFor("your_source_id"), null);
});

// ── 保存の札 ────────────────────────────────────────────────────
test("リンクのみ（Unsplash）・見るだけ（GIPHY）の元は、どの道でも・確認の記録があっても、保存しない", () => {
  assert.equal(policyFor("unsplash").store.value, "link_only");
  assert.equal(policyFor("giphy").store.value, "view_only");
  for (const [s, mode] of [["unsplash", "link_only"], ["giphy", "view_only"]]) {
    for (const external of [true, false]) {
      const d = storageDecision(s, { external, actor: "human", confirm: DUMMY_HUMAN });
      assert.equal(d.store, false, `${s} external=${external}`);
      assert.equal(d.mode, mode);
      assert.match(d.reason, /保存できません/);
    }
  }
});

test("Unsplash：AI エージェントからの自動の取得は保留＝エージェントの道では、検索も取り込みも止める（人の画面は別）", () => {
  assert.equal(policyFor("unsplash").automated_access.agent_use, "pending");
  assert.equal(policySummary("unsplash").agent_use, "pending");
  const g = agentAccessGate("unsplash", "agent");
  assert.equal(g.mode, "agent_pending");
  assert.match(g.reason, /保留/);
  assert.equal(agentAccessGate("unsplash", "human"), null);
  assert.equal(agentAccessGate("unsplash").mode, "agent_pending", "既定（actor を言わない）は、エージェントとして扱う");
  const d = storageDecision("unsplash");
  assert.equal(d.store, false);
  assert.equal(d.mode, "agent_pending", "既定（actor を言わない）は、エージェントとして扱う");
  assert.equal(storageDecision("unsplash", { confirm: DUMMY_AGENT }).mode, "agent_pending", "AI の確認の記録では開かない");
  // ほかの検索できる元は、止めていない
  for (const s of SOURCE_NAMES.filter((n) => n !== "unsplash")) assert.equal(agentAccessGate(s, "agent"), null, s);
});

test("保存してよい元は保存する", () => {
  for (const s of ["pexels", "pexels_video", "pixabay", "freesound", "wikimedia", "lucide", "bootstrap_icons", "kenney", "generated", "manual"]) {
    assert.equal(storageDecision(s).store, true, s);
    assert.equal(storageDecision(s).mode, "allowed", s);
  }
});

test("保存が札から決まらない元（Openverse）：見込みでは保存しない。素材のライセンスが読めて、確かめた記録がある時だけ保存する", () => {
  assert.equal(policyFor("openverse_audio").store.value, "unknown");
  // 記録なし＝保存しない
  const o = storageDecision("openverse_audio", { license: "by-4.0" });
  assert.equal(o.store, false);
  assert.equal(o.mode, "needs_confirmation");
  assert.deepEqual(o.unconfirmed.map((x) => [x.code, x.who]), [["asset_license_unverified", "caller"]]);
  assert.match(o.reason, /見込みでは保存しません/);
  // 呼んだ側（AI でもよい）が元ページで確かめた記録があれば、保存する
  const ok = storageDecision("openverse_audio", { license: "by-4.0", confirm: DUMMY_AGENT });
  assert.equal(ok.store, true);
  assert.equal(ok.mode, "asset_license_confirmed");
  assert.equal(ok.confirmation.by, "dummy-agent");
  // 中身の無い記録は、記録として受けない
  assert.equal(storageDecision("openverse_audio", { license: "by-4.0", confirm: { by: "", basis: "" } }).store, false);
  assert.equal(storageDecision("openverse_audio", { license: "by-4.0", confirm: { by: "dummy-agent" } }).store, false);
  // ライセンスが読めない・無い素材は、AI の確認では通らない（人の確認だけ）
  for (const license of ["", "unknown", "Dummy License"]) {
    const d = storageDecision("openverse", { license, confirm: DUMMY_AGENT });
    assert.equal(d.store, false, license);
    assert.equal(d.unconfirmed[0].who, "human");
    assert.equal(storageDecision("openverse", { license, confirm: DUMMY_HUMAN }).mode, "human_confirmed");
  }
});

test("保存も型も決まらない元：人の確認の記録がある時だけ。設定でまとめて通す口は無い", () => {
  const y = storageDecision("youtube_audio_library", { license: "by-4.0" });
  assert.equal(y.store, false);
  assert.equal(y.mode, "needs_confirmation");
  assert.equal(y.unconfirmed[0].who, "human");
  assert.equal(storageDecision("youtube_audio_library", { license: "by-4.0", confirm: DUMMY_AGENT }).store, false, "AI の確認では通らない");
  assert.equal(storageDecision("youtube_audio_library", { license: "by-4.0", confirm: DUMMY_HUMAN }).store, true);
  assert.equal(storageDecision("youtube_audio_library", { allowUnknown: true }).store, false, "昔の設定の名前を渡しても通らない");
  // 手元にあるファイルを登録する道は、登録する人の責任で通す
  assert.equal(storageDecision("youtube_audio_library", { external: false }).store, true);
});

test("札の無い元：外から落とす道は保存しない（確認の記録があっても）／手元のファイルの登録は通す", () => {
  const ext = storageDecision("dummy_shelf_no_card", { external: true, confirm: DUMMY_HUMAN });
  assert.equal(ext.store, false);
  assert.equal(ext.mode, "no_policy");
  assert.equal(storageDecision("dummy_shelf_no_card", { external: false }).store, true);
});

test("保存しない時に返す物：リンクのみは URL をそのまま返す。見るだけ・保留・確認待ち・札なしは URL を返さない", () => {
  const cand = {
    source: "unsplash", kind: "image", source_asset_id: "DUMMY123",
    title: "dummy photo", author: "Dummy Author", source_url: "https://example.invalid/photos/DUMMY123",
    download_url: "https://example.invalid/media/DUMMY123?ixid=dummy&w=1080",
    thumbnail_url: "https://example.invalid/media/DUMMY123?w=200",
  };
  const r = linkOnlyResult(cand, storageDecision("unsplash", { actor: "human" }));
  assert.equal(r.stored, false);
  assert.equal(r.mode, "link_only");
  assert.equal(r.url, cand.download_url, "URL は書き換えない");
  assert.match(r.credit_text, /^Photo by Dummy Author on Unsplash/);
  assert.equal(r.platform_notice.required, true);
  assert.equal(r.policy.store, "link_only");

  const a = linkOnlyResult(cand, storageDecision("unsplash", { actor: "agent" }));
  assert.equal(a.mode, "agent_pending");
  assert.equal(a.url, "", "保留の元は、エージェントに URL を渡さない");
  assert.equal(a.thumbnail_url, "");

  const g = linkOnlyResult({ ...cand, source: "giphy" }, storageDecision("giphy"));
  assert.equal(g.mode, "view_only");
  assert.equal(g.url, "");
  assert.equal(g.source_url, cand.source_url);
  assert.match(g.credit_text, /Powered By GIPHY/);

  const w = linkOnlyResult({ ...cand, source: "openverse", license_raw: "by-4.0" }, storageDecision("openverse", { license: "by-4.0" }));
  assert.equal(w.mode, "needs_confirmation");
  assert.equal(w.url, "");
  assert.equal(w.unconfirmed[0].code, "asset_license_unverified");
  assert.ok(w.how_to_proceed);

  const n = linkOnlyResult({ ...cand, source: "dummy_shelf_no_card" }, storageDecision("dummy_shelf_no_card"));
  assert.equal(n.url, "");
  assert.equal(n.policy.has_policy, false);
});

test("AI に渡す札の要約に、保存・許しの型・素材のライセンスの持ち方・表示の二つ・用途ごとの状態・確かめた日が入る", () => {
  const s = policySummary("pixabay_video");
  assert.equal(s.has_policy, true);
  assert.equal(s.policy_id, "pixabay");
  assert.equal(s.store, "allowed");
  assert.equal(s.license_style, "enumerated_prohibitions");
  assert.equal(s.asset_license, "uniform");
  assert.equal(s.uses.redistribute_raw, "explicit_forbid");
  assert.equal(s.uses.combine, "explicit_allow");
  assert.deepEqual(s.uses_vary.ai_training, ["acquisition"]);
  assert.ok(s.checked_on);
  assert.deepEqual(policySummary("maou").uses_vary, { edit_basic: ["method"], transform: ["method"] });
});

// ── 用途の判断の口 ──────────────────────────────────────────────
test("【芯】判断と実行は別：ok_to_proceed が true なのは verdict が allowed の時だけ。どの札・どの用途・どの条件でも、見込み（likely_allowed）と ask は進めない", () => {
  const optsList = [
    {},
    { destination: "work" },
    { destination: "work", method: "program", acquisition: "api", commercial: false },
    { destination: "work", method: "generative_ai", acquisition: "agent", commercial: true, license: "by-4.0" },
    { destination: "standalone", method: "human", acquisition: "manual", commercial: true, license: "by-nc-nd-4.0" },
    { destination: "personal", method: "human", acquisition: "manual", commercial: false, license: "cc0" },
  ];
  let seen = { allowed: 0, forbidden: 0, likely_allowed: 0, ask: 0 };
  for (const p of POLICIES) for (const s of p.applies_to) for (const u of USES) for (const o of optsList) {
    const j = judgeUse(s, u, o);
    const at = `${s} ${u} ${JSON.stringify(o)}`;
    seen[j.verdict]++;
    assert.equal(j.ok_to_proceed, j.verdict === "allowed", at);
    if (j.verdict === "allowed") assert.equal(j.unconfirmed.length, 0, at);
    if (j.verdict === "likely_allowed" || j.verdict === "ask") {
      assert.equal(j.ok_to_proceed, false, at);
      assert.ok(j.unconfirmed.length > 0, `${at}: 進めない訳（未確認）が付く`);
      assert.match(j.next_step, /自動では進めない/, at);
    }
    // 提供元の層が「見込み」か「ask」なら、全体は決して進めない
    if (["likely_allowed", "ask"].includes(j.layers.provider.verdict)) assert.equal(j.ok_to_proceed, false, at);
    assert.equal(j.basis_note, BASIS_NOTE);
  }
  for (const v of Object.keys(seen)) assert.ok(seen[v] > 0, `${v} が一度も出ていない＝試験が片寄っている`);
});

test("判断の口：三つの層を別々に返す（提供元の決まり・素材ごとのライセンス・実際の使い方）", () => {
  const j = judgeUse("pexels", "combine");
  assert.equal(j.state, "explicit_allow");
  assert.equal(j.layers.provider.verdict, "allowed");
  assert.equal(j.layers.asset.verdict, "allowed");
  assert.equal(j.layers.asset.asset_license, "uniform");
  assert.equal(j.layers.usage.verdict, "ask", "公開先を言っていない");
  // 提供元が許すと書いていても、使い方が揃うまでは進めない
  assert.equal(j.verdict, "likely_allowed");
  assert.equal(j.ok_to_proceed, false);
  assert.deepEqual(j.unconfirmed.map((x) => [x.code, x.who]), [["destination_missing", "context"]]);
  // 三つが揃ったら、確かめた範囲で進めてよい
  const a = judgeUse("pexels", "combine", { destination: "work" });
  assert.equal(a.verdict, "allowed");
  assert.equal(a.ok_to_proceed, true);
  assert.deepEqual(a.layers.usage.given, { method: null, acquisition: null, destination: "work", commercial: null });
  const f = judgeUse("pexels", "redistribute_raw");
  assert.equal(f.state, "explicit_forbid");
  assert.equal(f.verdict, "forbidden");
  assert.equal(f.ok_to_proceed, false);
  assert.equal(f.unconfirmed.length, 0);
});

test("判断の口：禁止を並べる型の「書いていない」は見込み＝人が確かめるまで保留（根拠・断り・確かめた日・引用つき）", () => {
  const p = judgeUse("minchiri", "transform", { destination: "work", method: "human", license: "dummy" });
  assert.equal(p.state, "not_mentioned");
  assert.equal(p.license_style, "enumerated_prohibitions");
  assert.equal(p.layers.provider.verdict, "likely_allowed");
  assert.equal(p.ok_to_proceed, false);
  assert.match(p.reason, /見込み/);
  assert.ok(p.unconfirmed.some((x) => x.code === "provider_not_mentioned" && x.who === "human"));
  assert.ok(p.basis.some((b) => b.includes("許しの型")), "許しの型の根拠が付く");
  assert.match(p.basis_note, /法律の判断ではありません/);
  assert.match(p.basis_note, /進めてよい印ではありません/);
  assert.equal(p.checked_at, policyFor("minchiri").checked_on);
  assert.ok(p.terms_urls.length > 0);
});

test("判断の口：一般の許諾の元の「書いていない」は、素材のライセンスの本文で決まる（読めて、条件を満たした時だけ進める）", () => {
  // CC0 のパック：提供元の札に名指しは無いが、ライセンス（CC0）で決まる
  const k = judgeUse("kenney", "combine", { destination: "work" });
  assert.equal(k.state, "not_mentioned");
  assert.equal(k.license_style, "standard_license");
  assert.equal(k.layers.provider.verdict, "by_license");
  assert.equal(k.verdict, "allowed");
  assert.ok(Array.isArray(k.quotes) && k.quotes.length > 0, "根拠が指す引用が付く");
  assert.ok(k.quotes.every((q) => q.url && q.field && q.summary));
  // 素材ごとにライセンスが違う元：ライセンスを渡さなければ、判断できない
  const o = judgeUse("openverse", "use_as_is", { destination: "work", commercial: false });
  assert.equal(o.verdict, "ask");
  assert.ok(codes(o).includes("asset_license_missing"));
  // 一般の許諾だが、この道具が本文を読めないライセンスの元：見込みのまま
  const l = judgeUse("lottiefiles", "combine", { destination: "work" });
  assert.equal(l.layers.provider.verdict, "likely_allowed");
  assert.equal(l.ok_to_proceed, false);
});

test("判断の口：API の決まりの元・型が決まらない元では、書いていない用途は進めない（ask）", () => {
  const u = judgeUse("unsplash", "combine", { destination: "work", acquisition: "api" });
  assert.equal(u.state, "not_mentioned");
  assert.equal(u.license_style, "api_terms");
  assert.equal(u.verdict, "ask");
  assert.equal(u.ok_to_proceed, false);
  assert.equal(judgeUse("giphy", "use_as_is").verdict, "ask");
  assert.equal(judgeUse("manual", "transform").verdict, "ask");
  assert.equal(judgeUse("youtube_audio_library", "edit_basic").verdict, "ask");
});

test("魔王魂の札：AI でのアレンジと通常の編集を分ける（人の手＝可／生成 AI＝禁止／決まった処理のプログラム＝境目で保留）", () => {
  const w = { destination: "work" };
  // 加工の方法を言わなければ、決めない
  const t0 = judgeUse("maou", "transform", w);
  assert.equal(t0.verdict, "ask");
  assert.ok(codes(t0).includes("method_missing"));
  assert.match(t0.layers.provider.reason, /加工の方法/);
  // 人の手でのアレンジは許す
  const th = judgeUse("maou", "transform", { ...w, method: "human" });
  assert.equal(th.verdict, "allowed");
  assert.equal(th.ok_to_proceed, true);
  // 生成 AI でのアレンジは禁止（切る・音量だけでも）
  assert.equal(judgeUse("maou", "transform", { ...w, method: "generative_ai" }).verdict, "forbidden");
  assert.equal(judgeUse("maou", "edit_basic", { ...w, method: "generative_ai" }).verdict, "forbidden");
  // AI エージェントが呼ぶ、決まった処理のプログラム（音量・フェード）は境目＝見込みで自動通過させない
  const e = judgeUse("maou", "edit_basic", { ...w, method: "program" });
  assert.equal(e.state, "not_mentioned");
  assert.equal(e.verdict, "likely_allowed");
  assert.equal(e.ok_to_proceed, false);
  assert.ok(e.cautions.some((c) => c.includes("境目")), "アレンジとの境目の注が付く");
  assert.ok(e.unconfirmed.some((x) => x.who === "human"));
  assert.equal(judgeUse("maou", "edit_basic", { ...w, method: "human" }).verdict, "allowed");
  // 流す・並べるは許す。学習・素材としての再配布は禁止
  assert.equal(judgeUse("maou", "use_as_is", w).verdict, "allowed");
  assert.equal(judgeUse("maou", "combine", w).verdict, "allowed");
  assert.equal(judgeUse("maou", "ai_training").verdict, "forbidden");
  assert.equal(judgeUse("maou", "redistribute_raw").verdict, "forbidden");
  assert.equal(judgeUse("maou", "use_as_is", { destination: "standalone" }).verdict, "forbidden", "曲のまま配る公開先は禁止");
  // 作者を偽る事の禁止は、用途に関係なく返す
  assert.ok(th.other_prohibitions.some((o) => o.id === "false_authorship"));
  // 自動で取る口は無い（人が落とした曲を、手で登録するだけ）
  assert.equal(SOURCES.maou, undefined);
  assert.equal(policyFor("maou").automated_access.agent_use, "not_stated");
});

test("Unsplash の札：API の条件つき・エージェントの自動の取得は保留・通常の経路からの学習は許可しない", () => {
  const w = { destination: "work" };
  // 取得の方法を言わなければ進めない。エージェントの自動の取得は、人が提供元に確かめるまで保留
  assert.ok(codes(judgeUse("unsplash", "use_as_is", w)).includes("acquisition_missing"));
  const ag = judgeUse("unsplash", "use_as_is", { ...w, acquisition: "agent" });
  assert.equal(ag.verdict, "ask");
  assert.equal(ag.ok_to_proceed, false);
  assert.deepEqual(ag.unconfirmed.map((x) => [x.code, x.who]), [["agent_access_pending", "human"]]);
  assert.ok(ag.quotes.some((q) => q.field === "automated_access"), "保留の根拠の引用が付く");
  // 人が操作する画面から API で取る使い方は、API の条件（注）つきで可
  const hu = judgeUse("unsplash", "use_as_is", { ...w, acquisition: "api" });
  assert.equal(hu.verdict, "allowed");
  assert.ok(hu.cautions.some((c) => c.includes("API の利用条件")));
  assert.equal(hu.obligations.provider_notice, "required");
  // 学習：ただの「書いていない」ではない＝通常の API の経路では許可しない
  const tr = judgeUse("unsplash", "ai_training", { acquisition: "api" });
  assert.equal(tr.verdict, "forbidden");
  assert.match(tr.reason, /通常の API の経路は、学習用のデータを作る経路ではありません/);
  // 再配布：API 経由は不可。人がサイトから落とした写真は、札からは決めない（進めない）
  assert.equal(judgeUse("unsplash", "redistribute_raw", { acquisition: "api" }).verdict, "forbidden");
  assert.equal(judgeUse("unsplash", "redistribute_raw", { acquisition: "manual" }).ok_to_proceed, false);
  assert.equal(policyFor("unsplash").redistribution.value, "restricted");
});

test("Pexels の札：Standalone の再配布は禁止・API の表示義務は作者の表示と別・学習用の自動の収集は禁止", () => {
  // 作品に組み込むのは可。素材のまま配る公開先は、切っても色を変えても禁止
  assert.equal(judgeUse("pexels", "use_as_is", { destination: "work" }).verdict, "allowed");
  for (const use of ["use_as_is", "combine", "edit_basic", "transform"]) {
    const s = judgeUse("pexels", use, { destination: "standalone", method: "program" });
    assert.equal(s.verdict, "forbidden", use);
    assert.match(s.reason, /Standalone/);
  }
  assert.equal(policyFor("pexels").redistribution.value, "forbidden_standalone");
  // 表示：素材のライセンスの上の作者の表示は任意／API を使う時の提供元の表示は必須
  const o = judgeUse("pexels", "use_as_is", { destination: "work" }).obligations;
  assert.equal(o.author_credit, "optional");
  assert.equal(o.provider_notice, "required");
  assert.match(o.provider_notice_text, /Pexels/);
  // 学習：取得の方法で分かれる。API・エージェントでの自動の収集は禁止。人が別に手に入れた物は、札からは決めない
  const t0 = judgeUse("pexels", "ai_training");
  assert.equal(t0.verdict, "ask");
  assert.ok(codes(t0).includes("acquisition_missing"));
  assert.equal(judgeUse("pexels", "ai_training", { acquisition: "api" }).verdict, "forbidden");
  assert.equal(judgeUse("pexels_video", "ai_training", { acquisition: "agent" }).verdict, "forbidden");
  const tm = judgeUse("pexels", "ai_training", { acquisition: "manual" });
  assert.equal(tm.verdict, "likely_allowed");
  assert.equal(tm.ok_to_proceed, false);
  // 改変を許す字だけでは、生成 AI での加工まで許されたとは読まない
  const ai = judgeUse("pexels", "transform", { destination: "work", method: "generative_ai" });
  assert.equal(ai.ok_to_proceed, false);
  assert.ok(ai.unconfirmed.some((x) => x.code === "ai_edit_unknown" && x.who === "human"));
  assert.equal(judgeUse("pexels", "transform", { destination: "work", method: "human" }).verdict, "allowed");
});

test("判断の口：ai_training は「モデルを作る・学習データにする」だけ。流す・置く・切って並べるは別の用途", () => {
  const a = judgeUse("soundeffect_lab", "ai_training");
  assert.equal(a.verdict, "forbidden");
  assert.match(a.use_means, /モデルを作る・学習データにする/);
  assert.match(a.use_means, /ai_training ではなく/);
  // 学習を禁じる元でも、流す・並べる・切るは別に判断される
  const w = { destination: "work" };
  assert.equal(judgeUse("soundeffect_lab", "use_as_is", w).verdict, "allowed");
  assert.equal(judgeUse("soundeffect_lab", "combine", w).verdict, "allowed");
  assert.equal(judgeUse("soundeffect_lab", "edit_basic", { ...w, method: "program" }).verdict, "allowed");
  // ただし、切る・作り変えるは、加工の方法を言うまで進めない（生成 AI での加工は、別に判断される）
  assert.ok(codes(judgeUse("soundeffect_lab", "edit_basic", w)).includes("method_missing"));
  assert.equal(judgeUse("soundeffect_lab", "edit_basic", { ...w, method: "generative_ai" }).ok_to_proceed, false);
});

test("判断の口：提供元の札と、素材ごとのライセンス（CC の BY・NC・ND・SA）を、別々に判定して両方返す", () => {
  const base = { destination: "work", commercial: false, method: "human" };
  // ND：作り変えは禁止。切る・並べるは境目＝人が確かめる
  const nd = judgeUse("openverse", "transform", { ...base, license: "by-nd-4.0" });
  assert.equal(nd.verdict, "forbidden");
  assert.equal(nd.layers.provider.verdict, "by_license", "提供元の札は、ライセンスに委ねている");
  assert.equal(nd.layers.asset.verdict, "forbidden", "止めたのは素材のライセンスの層");
  const cut = judgeUse("openverse", "edit_basic", { ...base, license: "by-nd-4.0" });
  assert.equal(cut.ok_to_proceed, false);
  assert.ok(cut.unconfirmed.some((x) => x.code === "nd_boundary" && x.who === "human"));
  // NC：商用は禁止。商用かどうかを言わなければ、進めない
  assert.equal(judgeUse("openverse", "use_as_is", { destination: "work", commercial: true, license: "by-nc-4.0" }).verdict, "forbidden");
  assert.ok(codes(judgeUse("openverse", "use_as_is", { destination: "work", license: "by-nc-4.0" })).includes("commercial_missing"));
  // SA：変えた物には同じライセンス＝人が確かめる
  assert.ok(codes(judgeUse("wikimedia", "edit_basic", { ...base, method: "program", license: "CC BY-SA 4.0" })).includes("share_alike"));
  // ライセンスの表示だけでは、権利を確かめた事にしない（Openverse は正しさを保証しない）＝元ページで確かめるまで進めない
  const by = judgeUse("openverse", "use_as_is", { destination: "work", commercial: false, license: "by-4.0" });
  assert.equal(by.ok_to_proceed, false);
  assert.deepEqual(by.unconfirmed.map((x) => [x.code, x.who]), [["asset_license_unverified", "caller"]]);
  assert.ok(by.cautions.some((c) => c.includes("クレジット")));
  // 素材のライセンスが商用を許していても、提供元の API の商用の条件は別（Freesound）
  const fs1 = judgeUse("freesound", "use_as_is", { destination: "work", commercial: false, license: "https://creativecommons.org/licenses/by/4.0/" });
  assert.equal(fs1.verdict, "allowed");
  assert.equal(fs1.layers.asset.verdict, "allowed");
  const fs2 = judgeUse("freesound", "use_as_is", { destination: "work", commercial: true, license: "http://creativecommons.org/publicdomain/zero/1.0/" });
  assert.equal(fs2.ok_to_proceed, false);
  assert.ok(fs2.unconfirmed.some((x) => x.code === "provider_commercial_unknown" && x.layer === "provider" && x.who === "human"));
  // 読めないライセンスの字は、許しの側へ倒さない
  const un = judgeUse("openverse", "use_as_is", { destination: "work", commercial: false, license: "Dummy License" });
  assert.equal(un.verdict, "ask");
  assert.ok(codes(un).includes("asset_license_unrecognized"));
});

test("ライセンスの字の読み方：CC の一族・パブリックドメイン・寛容なライセンスだけを読む。ほかは「読めない」", () => {
  assert.deepEqual(licenseTerms("by-nc-nd-4.0"), { recognized: true, family: "cc", raw: "by-nc-nd-4.0", by: true, nc: true, nd: true, sa: false });
  assert.equal(licenseTerms("CC BY-SA 4.0").sa, true);
  assert.equal(licenseTerms("https://creativecommons.org/licenses/by-nc/4.0/").nc, true);
  assert.equal(licenseTerms("https://creativecommons.org/licenses/by/4.0/").nc, false, "URL の licenses の字を NC と読み違えない");
  for (const pd of ["cc0-1.0", "CC0", "pdm-1.0", "Public domain", "http://creativecommons.org/publicdomain/zero/1.0/"]) assert.equal(licenseTerms(pd).family, "pd", pd);
  for (const pm of ["MIT", "ISC", "Apache-2.0"]) assert.equal(licenseTerms(pm).family, "permissive", pm);
  for (const no of ["", "unknown", "Dummy License", "Dummy Stock License", "all rights reserved", "Photo by Dummy Author"]) assert.equal(licenseTerms(no).recognized, false, no);
});

test("判断の口：札の無い元・知らない用途は、進めない", () => {
  const n = judgeUse("dummy_shelf_no_card", "use_as_is", { destination: "work" });
  assert.equal(n.verdict, "ask");
  assert.equal(n.has_policy, false);
  assert.equal(n.ok_to_proceed, false);
  assert.equal(n.unconfirmed[0].who, "human");
  assert.equal(n.basis_note, BASIS_NOTE);
  const x = judgeUse("pexels", "dummy_use");
  assert.equal(x.verdict, "ask");
  assert.equal(x.ok_to_proceed, false);
});

// ── 読み物（README）に、札の引用の扱いが書いてある ─────────────────
test("README：第三者の規約の引用は MIT の対象外・権利は各提供元、と明記している", () => {
  const readme = fs.readFileSync(new URL("../README.md", import.meta.url), "utf8");
  assert.match(readme, /MIT の対象外/);
  assert.match(readme, /権利は、それぞれの提供元にあります/);
  assert.match(readme, /研究・レビュー用の未完成版/);
});

// ── 検索の結果のキャッシュ ──────────────────────────────────────
test("検索の結果のキャッシュ：Pixabay だけ 24 時間。ほかは持たない", () => {
  assert.equal(searchCacheHours("pixabay"), 24);
  assert.equal(searchCacheHours("pixabay_video"), 24);
  assert.equal(searchCacheHours("giphy"), 0);
  assert.equal(searchCacheHours("pexels"), 0);
});

test("cachedSearch：時間の中は取りに行かず、過ぎたら取り直す。0 時間は毎回取りに行く", async () => {
  let calls = 0;
  const fn = async () => ({ results: [{ n: ++calls }] });
  const params = { query: "dummy query", perPage: 3, page: 1 };
  const t0 = 1_000_000_000_000;

  const a = await cachedSearch("dummy_cached_source", params, 24, fn, t0);
  const b = await cachedSearch("dummy_cached_source", params, 24, fn, t0 + 23 * 3600 * 1000);
  assert.equal(a.cached, false);
  assert.equal(b.cached, true);
  assert.equal(calls, 1);
  assert.deepEqual(b.value, a.value);

  const c = await cachedSearch("dummy_cached_source", params, 24, fn, t0 + 25 * 3600 * 1000);
  assert.equal(c.cached, false);
  assert.equal(calls, 2);

  await cachedSearch("dummy_uncached_source", params, 0, fn, t0);
  await cachedSearch("dummy_uncached_source", params, 0, fn, t0);
  assert.equal(calls, 4);
});

test("札の枝に無い加工の方法が渡された時も、生成 AI での加工は素通りしない", () => {
  // 作り物の札：transform は許す、枝は human だけ、AI での加工は札に書いていない
  const p = normalizePolicy({ id: "dummy_branch_card", license_style: { value: "enumerated_prohibitions", basis: "dummy" },
    asset_license: { value: "uniform", basis: "dummy" }, commercial: { value: true },
    uses: { transform: { state: "explicit_allow", basis: "dummy", by_method: { human: { state: "explicit_allow", basis: "dummy" }, dummy_method: { state: "explicit_allow", basis: "dummy" } } } } });
  assert.deepEqual(Object.keys(p.uses.transform.by_method), ["human"], "知らない名前の枝は捨てる");
  // 本物の札で同じ形の物（Pexels：改変は許すが、AI での加工は書いていない）
  const j = judgeUse("pexels", "transform", { destination: "work", method: "generative_ai" });
  assert.equal(j.ok_to_proceed, false);
  assert.ok(codes(j).includes("ai_edit_unknown"));
});
