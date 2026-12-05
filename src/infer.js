// infer.js — クエリ/タイトルからカテゴリとタグを推定（採用時の摩擦減）。日本語・英語両対応。
const CAT = [
  [/教室|classroom/i, "indoor/classroom"],
  [/研究室|ラボ|laborator|\blab\b/i, "indoor/laboratory"],
  [/オフィス|事務所|office/i, "indoor/office"],
  [/廊下|hallway|corridor/i, "indoor/hallway"],
  [/カフェ|喫茶|cafe|coffee/i, "indoor/cafe"],
  [/部屋|室内|寝室|居間|リビング|\broom\b|bedroom|interior/i, "indoor/room"],
  [/住宅街|団地|集合住宅|residential|suburb|apartment/i, "outdoor/residential_street"],
  [/商店街|アーケード|arcade|shopping.?street|shotengai/i, "outdoor/shopping_arcade"],
  [/駅|ホーム|プラットフォーム|station|platform/i, "outdoor/station"],
  [/公園|遊園|park/i, "outdoor/park"],
  [/森|林|樹海|forest|woods/i, "outdoor/forest"],
  [/湖|湖畔|ほとり|lake|lakeside/i, "outdoor/lake"],
  [/海|浜|海辺|渚|beach|seaside|ocean|coast/i, "outdoor/seaside"],
  [/廃墟|廃屋|ruin|abandoned|derelict/i, "special/ruins"],
  [/幻想|ファンタジー|異世界|fantasy|magic/i, "special/fantasy"],
  [/闇|暗闇|真っ暗|dark|darkness|black/i, "special/dark"],
  [/抽象|アブストラクト|abstract|pattern/i, "special/abstract"],
];
const TAG = [
  [/夜|ナイト|night/i, "night"],
  [/夕|夕方|夕暮|夕焼|evening|sunset|dusk/i, "evening"],
  [/昼|日中|day|noon|daylight/i, "day"],
  [/雨|rain/i, "rainy"],
  [/雪|snow/i, "snowy"],
  [/曇|cloud/i, "cloudy"],
  [/晴|sunny|clear sky/i, "sunny"],
  [/静|しずか|quiet|calm|silent/i, "quiet"],
  [/寂|さびし|さみし|lonely|solitude/i, "lonely"],
  [/懐かし|ノスタル|nostalg/i, "nostalgic"],
  [/恐怖|ホラー|怖|horror|creepy|scary/i, "horror"],
  [/無人|誰もいない|no.?people|empty/i, "no_people"],
];

// kind 別の推定表。image は上の CAT/TAG をそのまま使う（既存挙動を変えない）。
const CAT_BY_KIND = {
  motion: [
    [/粒子|パーティクル|particle|sparkle|きらきら|キラキラ/i, "effect/particle"],
    [/炎|火|fire|flame|burn/i, "effect/fire"],
    [/煙|スモーク|smoke|fog|mist/i, "effect/smoke"],
    [/光|閃光|フラッシュ|light|glow|shine/i, "effect/light"],
    [/魔法|マジック|magic|spell|aura/i, "effect/magic"],
    [/雨|雪|嵐|weather|rain|snow|storm/i, "effect/weather"],
    [/フェード|fade/i, "transition/fade"],
    [/ワイプ|wipe|swipe/i, "transition/wipe"],
    [/グリッチ|glitch|noise/i, "transition/glitch"],
    [/切替|トランジション|transition/i, "transition/fade"],
    [/スピナー|ぐるぐる|spinner|loading|loader/i, "loading/spinner"],
    [/プログレス|進捗|progress/i, "loading/progress"],
    [/水|波|海|water|wave|ocean/i, "ambient/water"],
    [/雲|空|cloud|sky/i, "ambient/cloud"],
    [/人混み|群衆|crowd/i, "ambient/crowd"],
    [/背景|ループ|loop|background/i, "ambient/loop_bg"],
  ],
  audio: [
    [/クリック|click|tap/i, "se/click"],
    [/決定|確定|confirm|ok\b|accept/i, "se/confirm"],
    [/キャンセル|戻る|cancel|back/i, "se/cancel"],
    [/通知|お知らせ|notify|notification|alert/i, "se/notify"],
    [/成功|正解|success|correct|win/i, "se/success"],
    [/失敗|エラー|不正解|error|fail|wrong/i, "se/error"],
    [/衝撃|打撃|殴|impact|hit|punch|explosion|爆発/i, "se/impact"],
    [/風切|ヒュン|whoosh|swoosh/i, "se/whoosh"],
    [/雨|rain/i, "ambience/rain"],
    [/街|通り|交通|street|city|traffic/i, "ambience/street"],
    [/自然|森|鳥|川|nature|forest|bird|river/i, "ambience/nature"],
    [/雑踏|人混み|ざわ|crowd|chatter/i, "ambience/crowd"],
    [/機械|工場|machine|engine|factory/i, "ambience/machine"],
    [/室内|部屋|空調|room tone|roomtone|ambient room/i, "ambience/room_tone"],
    [/ナレーション|narration|narrator/i, "voice/narration"],
    [/セリフ|台詞|キャラ|voice|character/i, "voice/character"],
    // 楽曲ジャンル（先に判定＝「lofi」等がSFXへ誤爆しないように）
    [/穏やか|静か|癒|calm|peaceful|relax|slow/i, "bgm/calm"],
    [/緊張|不安|シリアス|tense|suspense|dark/i, "bgm/tense"],
    [/明るい|楽しい|軽快|cheerful|happy|upbeat|pop/i, "bgm/cheerful"],
    [/悲し|切な|sad|melanchol|emotional/i, "bgm/sad"],
    [/壮大|勇壮|epic|heroic|orchestral|cinematic|trailer/i, "bgm/epic"],
    [/lofi|lo-fi|chill|jazz|ジャズ|ambient|piano|ピアノ|acoustic|アコースティック|guitar|ギター|chiptune|8bit|synth|シンセ|electronic|electronica|edm|オルゴール|music box|bgm|music|楽曲|曲|テーマ|theme|loop.*music/i, "bgm/ambient_music"],
  ],
  ui: [
    [/主要|プライマリ|primary|cta/i, "button/primary"],
    [/副|セカンダリ|secondary|sub button/i, "button/secondary"],
    [/トグル|スイッチ|toggle|switch/i, "button/toggle"],
    [/アイコンボタン|icon button/i, "button/icon_button"],
    [/ボタン|button|btn/i, "button/primary"],
    [/ウィンドウ|window/i, "frame/window"],
    [/カード|card/i, "frame/card"],
    [/装飾|飾り枠|ornament|decorative/i, "frame/ornament"],
    [/枠|フレーム|ボーダー|frame|border/i, "frame/border"],
    [/ダイアログ|モーダル|dialog|modal/i, "panel/dialog"],
    [/ツールチップ|tooltip|popover/i, "panel/tooltip"],
    [/ヘッダー|header|navbar/i, "panel/header"],
    [/サイドバー|sidebar|drawer/i, "panel/sidebar"],
    [/パネル|panel/i, "panel/dialog"],
    [/区切|仕切|divider|separator|hr\b/i, "divider/line"],
    [/ナビ|メニュー|矢印|navigation|menu|arrow|chevron/i, "icon/navigation"],
    [/状態|ステータス|警告|status|warning|check|error icon/i, "icon/status"],
    [/再生|停止|音量|media|play|pause|volume/i, "icon/media"],
    [/ソーシャル|social|twitter|github|share/i, "icon/social"],
    [/アイコン|icon/i, "icon/action"],
  ],
};
const TAG_BY_KIND = {
  motion: [
    [/ループ|loop|seamless/i, "loop"],
    [/透過|背景透明|alpha|transparent/i, "alpha"],
    [/短|一瞬|short|quick/i, "short"],
    // 黒背景のエフェクト素材＝加算(screen)合成で透過のように重ねられる。使い方が変わるので印を付ける。
    [/黒背景|on black|black background|dark background|against black/i, "screen_blend"],
    [/粒子|パーティクル|particle|dust|bokeh|sparkle|glitter/i, "screen_blend"],
    [/光|閃光|フレア|light leak|lens flare|glow|rays/i, "screen_blend"],
    [/煙|スモーク|smoke|fog(?!gy)/i, "screen_blend"],
    [/炎|fire|flame|ember|spark/i, "screen_blend"],
  ],
  audio: [
    [/ループ|loop|seamless/i, "loop"],
    [/短|一瞬|short|quick/i, "short"],
    [/静|しずか|quiet|calm/i, "quiet"],
    [/レトロ|8bit|ファミコン|chiptune|retro/i, "retro"],
  ],
  ui: [
    [/丸|角丸|rounded|round/i, "rounded"],
    [/四角|角ばった|square|sharp/i, "square"],
    [/線|アウトライン|outline|stroke/i, "outline"],
    [/塗り|ベタ|filled|solid/i, "filled"],
    [/ダーク|暗|dark/i, "dark"],
    [/レトロ|ドット|pixel|retro/i, "retro"],
  ],
};
const FALLBACK = { image: "special/abstract", motion: "effect/particle", audio: "se/click", ui: "icon/action" };

// kind 省略時は image（＝既存の呼び出しはそのままの挙動）。
export function inferCategoryTags(text = "", kind = "image") {
  const t = String(text || "");
  const k = FALLBACK[kind] ? kind : "image";
  const cats = k === "image" ? CAT : CAT_BY_KIND[k];
  const tagTable = k === "image" ? TAG : [...TAG, ...(TAG_BY_KIND[k] || [])];
  let category = FALLBACK[k];
  for (const [re, c] of cats) if (re.test(t)) { category = c; break; }
  const tags = [];
  for (const [re, tag] of tagTable) if (re.test(t)) tags.push(tag);
  return { category, tags: [...new Set(tags)] };
}
