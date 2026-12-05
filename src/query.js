// query.js — 日本語シーン語を英語検索語へ展開する簡易辞書（初期版）。
// ヒットしなければ入力をそのまま使う。将来 LLM 展開に差し替え可能。
const DICT = [
  [/夜.*住宅街|住宅街.*夜/, ["night residential street", "quiet suburb night", "empty street night"]],
  [/放課後.*教室|教室.*放課後|夕方.*教室/, ["empty classroom evening", "after school classroom", "classroom sunset"]],
  [/(古い)?商店街/, ["old shopping arcade", "japanese shopping street", "shotengai"]],
  [/雨.*路地|路地.*雨/, ["rainy alley", "wet backstreet night", "rain narrow street"]],
  [/(大学)?研究室/, ["university laboratory", "research lab room", "science laboratory"]],
  [/ホテル.*廊下|廊下/, ["hotel hallway", "long corridor", "empty hallway"]],
  [/湖.*ほとり|湖畔|湖/, ["lakeside", "calm lake shore", "lake nature"]],
  [/教室/, ["classroom", "empty classroom"]],
  [/オフィス|事務所/, ["office room", "empty office interior"]],
  [/駅|ホーム/, ["train station platform", "empty station"]],
  [/公園/, ["park", "quiet park"]],
  [/森|林|樹海/, ["forest", "deep forest path"]],
  [/海|海辺|浜|渚/, ["seaside", "beach shore", "ocean coast"]],
  [/廃墟/, ["ruins", "abandoned building", "derelict interior"]],
  [/カフェ|喫茶/, ["cafe interior", "cozy coffee shop"]],
  [/図書館/, ["library interior", "quiet library"]],
  [/神社|寺|鳥居/, ["shinto shrine", "japanese temple"]],
  [/病院/, ["hospital corridor", "clinic interior"]],
  [/屋上/, ["rooftop city view", "building rooftop"]],
  [/路地|裏通り/, ["back alley", "narrow street"]],
  [/桜|花見/, ["cherry blossom street", "sakura park"]],
  [/雪|雪景色/, ["snowy town", "snow street"]],
  [/夜景/, ["city night view", "night skyline"]],
  [/カフェテリア|食堂/, ["cafeteria", "canteen interior"]],
  [/夜/, ["night"]],
  [/夕方|夕暮れ|夕焼け/, ["evening", "sunset"]],
  [/雨/, ["rain", "rainy"]],
];

// kind 別の辞書。背景画像(DICT)より先に引く。ヒットしなければ DICT → 入力そのまま。
const DICT_BY_KIND = {
  motion: [
    [/粒子|パーティクル|きらきら|キラキラ/, ["particles", "sparkle particles", "glitter"]],
    [/炎|火/, ["fire flames", "burning fire", "flame loop"]],
    [/煙|スモーク/, ["smoke", "smoke fog", "smoke loop"]],
    [/爆発/, ["explosion", "explosion effect"]],
    [/光|閃光/, ["light rays", "glowing light", "light flare"]],
    [/魔法/, ["magic effect", "magic aura", "energy swirl"]],
    [/雨/, ["rain falling", "rain loop"]],
    [/雪/, ["snow falling", "snow loop"]],
    [/読み込み|ローディング|ぐるぐる/, ["loading spinner", "loader animation"]],
    [/波|水面/, ["water waves", "water surface loop"]],
    [/雲|空/, ["clouds timelapse", "sky clouds loop"]],
    [/グリッチ|ノイズ/, ["glitch effect", "digital noise"]],
    [/背景.*動|動.*背景|ループ背景/, ["abstract background loop", "seamless background motion"]],
  ],
  audio: [
    [/クリック|押した|タップ/, ["click", "ui click", "button click"]],
    [/決定|確定/, ["confirm", "ui confirm", "select"]],
    [/キャンセル|戻る/, ["cancel", "ui back", "dismiss"]],
    [/通知|お知らせ/, ["notification", "ui notify", "alert"]],
    [/成功|正解/, ["success", "correct", "achievement"]],
    [/失敗|エラー|不正解/, ["error", "wrong", "fail buzzer"]],
    [/爆発/, ["explosion", "blast"]],
    [/足音/, ["footsteps", "walking steps"]],
    [/扉|ドア/, ["door open", "door close"]],
    [/風/, ["wind", "wind ambience"]],
    [/雨/, ["rain ambience", "rain loop"]],
    [/雑踏|人混み|ざわ/, ["crowd ambience", "cafe chatter"]],
    [/街|交通/, ["city street ambience", "traffic ambience"]],
    [/森|鳥|自然/, ["forest ambience", "birds nature"]],
    [/波|海/, ["ocean waves", "sea ambience"]],
    [/穏やか|静か|癒/, ["calm music", "peaceful ambient"]],
    [/緊張|不安|シリアス/, ["tense music", "suspense ambient"]],
    [/明るい|楽しい|軽快/, ["upbeat music", "cheerful tune"]],
    [/悲し|切な/, ["sad music", "melancholic"]],
    [/壮大|勇壮/, ["epic music", "orchestral"]],
    // 楽曲ジャンル（日本語→英語）
    [/ピアノ/, ["piano solo", "piano music"]],
    [/ギター|アコースティック/, ["acoustic guitar", "guitar music"]],
    [/ジャズ/, ["jazz music", "smooth jazz"]],
    [/オルゴール/, ["music box", "lullaby"]],
    [/和風|純和風|琴|尺八/, ["japanese traditional music", "koto shakuhachi"]],
    [/かわいい|ほのぼの|日常/, ["cute music", "cozy tune"]],
    [/民族|エスニック/, ["ethnic music", "folk"]],
    [/効果音/, ["sound effect"]],
    [/bgm|曲|音楽|楽曲/i, ["background music", "ambient music"]],
  ],
  ui: [
    [/ボタン/, ["button"]],
    [/枠|フレーム/, ["frame", "border"]],
    [/パネル|ダイアログ|モーダル/, ["panel", "dialog"]],
    [/アイコン/, ["icon"]],
    [/区切|仕切/, ["divider", "separator"]],
    [/矢印/, ["arrow", "chevron"]],
    [/メニュー/, ["menu", "hamburger"]],
    [/検索/, ["search", "magnifier"]],
    [/設定/, ["settings", "gear"]],
    [/閉じる|バツ/, ["close", "x mark"]],
    [/再生/, ["play"]],
    [/停止/, ["stop", "pause"]],
    [/音量/, ["volume", "speaker"]],
  ],
};

const hasJa = (s) => /[぀-ヿ一-鿿]/.test(s);

// 入力語 -> 検索に使う英語クエリ配列（先頭が主クエリ）。
// kind 省略時は背景画像（＝既存の呼び出しはそのままの挙動）。
export function expandQuery(input = "", kind = "image") {
  const q = input.trim();
  if (!q) return [];
  if (!hasJa(q)) return [q];
  const kd = DICT_BY_KIND[kind];
  if (kd) for (const [re, outs] of kd) if (re.test(q)) return outs;
  for (const [re, outs] of DICT) if (re.test(q)) return outs;
  return [q]; // 辞書外の日本語はそのまま（外部APIが拾える場合もある）
}
