// attribution.js — 提供元プラットフォームが利用規約で求めている表示義務。
// 素材ごとの「作者・ライセンス」とは別に、プラットフォーム側が課す表示（例:「Powered By GIPHY」）がある。
// credits に自動で載せて、公開時に気づかず違反することを防ぐ。

// notice … 書き出し先 credits.md に載せる文言 / url … 併記するリンク
// required=true は規約上の必須、false は推奨。
export const PLATFORM_NOTICE = {
  pexels: {
    required: true,
    notice: "Photos provided by Pexels（Pexels への目立つリンクの掲示が必要）",
    url: "https://www.pexels.com/",
    detail: "撮影者のクレジット表示も推奨されています。Pexels の中核機能の複製・壁紙アプリとしての配布は不可。",
  },
  pexels_video: {
    required: true,
    notice: "Videos provided by Pexels（Pexels への目立つリンクの掲示が必要）",
    url: "https://www.pexels.com/",
    detail: "撮影者のクレジット表示も推奨されています。",
  },
  pixabay: {
    required: false,
    notice: "Images from Pixabay（クレジット不要・表示は任意）",
    url: "https://pixabay.com/",
    detail: "素材そのものを再配布・販売することはできません（作品に組み込む使い方はOK）。",
  },
  pixabay_video: {
    required: false,
    notice: "Videos from Pixabay（クレジット不要・表示は任意）",
    url: "https://pixabay.com/",
    detail: "素材そのものを再配布・販売することはできません（作品に組み込む使い方はOK）。",
  },
  unsplash: {
    required: true,
    notice: "Photos provided by Unsplash（撮影者と Unsplash への帰属表示が必要）",
    url: "https://unsplash.com/",
    detail: "API の指針に沿って、撮影者名と Unsplash へのリンクを併記します（リンクには utm_source / utm_medium=referral を付ける）。写真は保存せず、API が返した URL をそのまま使います。",
  },
  giphy: {
    required: true,
    notice: "Powered By GIPHY（この表示を目立つ場所に掲示することが必要）",
    url: "https://giphy.com/",
    detail: "GIF は保存せず、API が返した URL をそのまま使います。GIF の権利は投稿者由来で一定しません。公開前に個別確認してください。",
  },
  freesound: {
    required: false,
    notice: "Sounds from Freesound（各音源の CC ライセンスに従った表示が必要）",
    url: "https://freesound.org/",
    detail: "API の商用利用は Freesound(UPF) との個別交渉が必要です。",
  },
  openverse: {
    required: false,
    notice: "Found via Openverse（各素材の CC ライセンス表示に従ってください）",
    url: "https://openverse.org/",
    detail: "",
  },
  wikimedia: {
    required: true,
    notice: "Images from Wikimedia Commons（各ファイルのライセンス条件に従った表示が必要）",
    url: "https://commons.wikimedia.org/",
    detail: "CC BY-SA 等は継承条件が付きます。公開前に必ず個別確認してください。",
  },
  lucide: {
    required: true,
    notice: "Icons by Lucide (ISC License) — 再配布時は LICENSE の同梱が必要",
    url: "https://lucide.dev/",
    detail: "この道具の書き出しに、許諾文（LICENSE の本文）は付きません。アイコンを含む物を配る時は、https://github.com/lucide-icons/lucide/blob/main/LICENSE の本文を自分で同梱してください。",
  },
  bootstrap_icons: {
    required: true,
    notice: "Icons by Bootstrap Icons (MIT License) — 再配布時は LICENSE の同梱が必要",
    url: "https://github.com/twbs/icons",
    detail: "この道具の書き出しに、許諾文（LICENSE の本文）は付きません。アイコンを含む物を配る時は、https://github.com/twbs/icons/blob/main/LICENSE の本文を自分で同梱してください。",
  },
  kenney: {
    required: false,
    notice: "Assets by Kenney (CC0 / パブリックドメイン相当・クレジット不要)",
    url: "https://kenney.nl/",
    detail: "CC0なので表示義務も再配布制限もありません（配布物への同梱も可）。任意でクレジットを書くと喜ばれます。",
  },
  generated: {
    required: false,
    notice: "BackgroundForge で生成（自作・表示義務なし）",
    url: "",
    detail: "",
  },
  manual: { required: false, notice: "手動登録（出典は登録者の記載に従う）", url: "", detail: "" },
};

// タグから導く「使い方の注意」。素材の権利ではなく、組み込み方が普通と違うものに付ける。
export const USAGE_HINT = {
  screen_blend: {
    label: "黒背景のエフェクト素材",
    how: "背景に重ねて使います。CSS なら `mix-blend-mode: screen`（または `filter: screen` 相当の合成）を指定すると黒が抜けて透過素材のように乗ります。透明度チャンネルは入っていないので、明るい背景の上に重ねると黒が残ります。",
    css: "mix-blend-mode: screen;",
  },
  alpha: {
    label: "透過付き素材",
    how: "アルファチャンネルを持つので、そのまま重ねられます（合成指定は不要）。",
    css: "",
  },
  loop: {
    label: "ループ素材",
    how: "`<video loop muted autoplay playsinline>` で継ぎ目なく回せます。",
    css: "",
  },
  animated: {
    label: "アニメーションSVG",
    how: "`<img src=\"...svg\">` でそのまま動きます。追加のライブラリは不要です。色を変えたい場合はインラインSVGとして埋め込んでください。",
    css: "",
  },
};

export function usageHints(meta) {
  return (meta?.tags || []).map((t) => USAGE_HINT[t]).filter(Boolean);
}

export function noticeFor(source) {
  return PLATFORM_NOTICE[String(source || "").toLowerCase()] || null;
}

// 素材の集合から、必要な表示義務を重複なく集める。
export function noticesForAssets(metas = []) {
  const seen = new Map();
  for (const m of metas) {
    const n = noticeFor(m.source);
    if (n && !seen.has(m.source)) seen.set(m.source, n);
  }
  return [...seen.entries()].map(([source, n]) => ({ source, ...n }));
}

// credits.md の先頭に置く「プラットフォーム表示義務」ブロックを作る。
export function noticeBlock(metas = []) {
  const list = noticesForAssets(metas);
  if (!list.length) return "";
  let md = "## 提供元プラットフォームの表示義務\n\n";
  md += "> 素材ごとの作者クレジットとは別に、提供元が利用規約で求めている表示です。\n";
  md += "> このアプリを公開・配布する場合は、下記を画面またはクレジット表記に掲示してください。\n\n";
  for (const n of list) {
    md += `- ${n.required ? "**【必須】**" : "【推奨】"} ${n.notice}`;
    if (n.url) md += ` — ${n.url}`;
    md += "\n";
    if (n.detail) md += `  - ${n.detail}\n`;
  }
  md += "\n";
  return md;
}
