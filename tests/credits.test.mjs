// クレジットの文を作る所の試験。外へは出ない・npm の依存を読まない。名前は全部ダミー。
// 実行: node --test tests/credits.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.BACKGROUNDFORGE_ASSETS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "bgf-test-credits-"));

const { creditText } = await import("../src/policies/index.js");
const { creditBlock } = await import("../src/catalog.js");

const base = {
  title: "Dummy Title",
  author: "Dummy Author",
  author_url: "https://example.invalid/people/dummy-author",
  source_url: "https://example.invalid/works/dummy-1",
  license: "by-4.0",
  license_url: "https://example.invalid/licenses/by/4.0/",
};

test("CC の素材：題・作者・ライセンス名とその URL・元ページが一行に入る", () => {
  const t = creditText({ ...base, source: "openverse" });
  assert.equal(t, "\"Dummy Title\" by Dummy Author / by-4.0 (https://example.invalid/licenses/by/4.0/) / https://example.invalid/works/dummy-1");
});

test("欠けた所は、かけらを残さずに落とす（「by 」や空の括弧が残らない）", () => {
  const noAuthor = creditText({ ...base, source: "openverse", author: "" });
  assert.equal(noAuthor, "\"Dummy Title\" / by-4.0 (https://example.invalid/licenses/by/4.0/) / https://example.invalid/works/dummy-1");

  const noLicenseUrl = creditText({ ...base, source: "wikimedia", license_url: "" });
  assert.equal(noLicenseUrl, "\"Dummy Title\" by Dummy Author / by-4.0 / https://example.invalid/works/dummy-1");

  const onlyUrl = creditText({ source: "openverse", source_url: base.source_url });
  assert.equal(onlyUrl, "https://example.invalid/works/dummy-1");
});

test("台帳の meta（title が無く display_name・license_raw を持つ形）からも作れる", () => {
  const t = creditText({ source: "dummy_shelf_no_card", display_name: "ダミーの背景", author: "Dummy Author", license_raw: "CC0", source_url: base.source_url });
  assert.equal(t, "\"ダミーの背景\" by Dummy Author / CC0 / https://example.invalid/works/dummy-1");
});

test("Unsplash：撮影者と Unsplash へのリンクに utm_source（自分のアプリ名）と utm_medium=referral が付く", () => {
  const t = creditText({ ...base, source: "unsplash" }, { appName: "dummy app" });
  assert.match(t, /^Photo by Dummy Author \(/);
  assert.match(t, /on Unsplash \(https:\/\/unsplash\.com\/\?utm_source=dummy%20app&utm_medium=referral\)$/);
  const authorUrl = new URL(t.match(/Photo by Dummy Author \((\S+)\)/)[1]);
  assert.equal(authorUrl.hostname, "example.invalid");
  assert.equal(authorUrl.searchParams.get("utm_source"), "dummy app");
  assert.equal(authorUrl.searchParams.get("utm_medium"), "referral");
});

test("GIPHY：「Powered By GIPHY」が必ず先頭に入る", () => {
  const t = creditText({ source: "giphy", title: "dummy loop", source_url: "https://example.invalid/gifs/DUMMY123" });
  assert.equal(t, "Powered By GIPHY / dummy loop / https://example.invalid/gifs/DUMMY123");
  assert.equal(creditText({ source: "giphy" }), "Powered By GIPHY");
});

test("書き出し用のクレジットの塊に、作者の URL・ライセンスの URL・クレジットの文が出る", () => {
  const block = creditBlock({
    asset_id: "bg_dummy__openverse__dummy_1", display_name: "ダミーの背景", kind: "image", source: "openverse",
    author: base.author, author_url: base.author_url, source_url: base.source_url,
    license: base.license, license_url: base.license_url, license_status: "credit_required", credit_required: true, tags: [],
  });
  assert.match(block, /- Author URL: https:\/\/example\.invalid\/people\/dummy-author/);
  assert.match(block, /- License URL: https:\/\/example\.invalid\/licenses\/by\/4\.0\//);
  assert.match(block, /- Credit text: "ダミーの背景" by Dummy Author \/ by-4\.0 \(https:\/\/example\.invalid\/licenses\/by\/4\.0\/\) \/ https:\/\/example\.invalid\/works\/dummy-1/);
  assert.match(block, /- Platform notice: /);
});

test("URL の無い素材では、URL の行を出さない", () => {
  const block = creditBlock({ asset_id: "ui_dummy__generated__dummy_2", display_name: "ダミーのボタン", kind: "ui", source: "generated", license: "CC0", license_status: "public_domain", tags: [] });
  assert.doesNotMatch(block, /Author URL/);
  assert.doesNotMatch(block, /License URL/);
  assert.match(block, /- Credit text: Generated with BackgroundForge \(CC0\)/);
});
