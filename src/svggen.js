// svggen.js — フレーム/ボタン/パネル/区切り線の SVG をパラメータから生成する。
// 素材サイトに「このアプリ用のボタン」は落ちていないので、ここが実質の供給源になる。
// 生成物も外部素材と同じ台帳に載る（source="generated"・出典は自作として記録）。

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// 共通の既定値。色は CSS 変数ではなく実値で持つ（素材として単体で成立させるため）。
const D = {
  width: 240, height: 64, radius: 12,
  fill: "#2b6cb0", stroke: "#1a4a80", stroke_width: 2,
  text: "", text_color: "#ffffff", font_size: 18,
  shadow: false, gradient: false, opacity: 1,
};

function shadowDefs(id, on) {
  if (!on) return "";
  return `<defs><filter id="${id}" x="-20%" y="-20%" width="140%" height="140%">` +
    `<feDropShadow dx="0" dy="2" stdDeviation="3" flood-opacity="0.25"/></filter></defs>`;
}

function gradientDefs(id, on, fill) {
  if (!on) return "";
  return `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">` +
    `<stop offset="0%" stop-color="#ffffff" stop-opacity="0.25"/>` +
    `<stop offset="100%" stop-color="#000000" stop-opacity="0.15"/></linearGradient></defs>`;
}

function label(o, cx, cy) {
  if (!o.text) return "";
  return `<text x="${cx}" y="${cy}" fill="${esc(o.text_color)}" font-family="sans-serif" font-size="${o.font_size}"` +
    ` font-weight="600" text-anchor="middle" dominant-baseline="central">${esc(o.text)}</text>`;
}

// type: button / frame / panel / divider / spinner / dots / pulse / ring / shine / sparkle
export function generateUiSvg(type, opts = {}) {
  if (isAnimType(type)) return generateAnimSvg(type, opts); // 動く部品はこちらへ
  const o = { ...D, ...opts };
  const w = Math.max(8, Number(o.width) || D.width);
  const h = Math.max(4, Number(o.height) || D.height);
  const r = Math.max(0, Number(o.radius));
  const sw = Math.max(0, Number(o.stroke_width));
  const inset = sw / 2;
  const sid = "sh", gid = "gr";
  const filter = o.shadow ? ` filter="url(#${sid})"` : "";
  const head = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img">`;
  const defs = shadowDefs(sid, o.shadow) + gradientDefs(gid, o.gradient, o.fill);

  if (type === "divider") {
    const y = h / 2;
    return `${head}${defs}<line x1="0" y1="${y}" x2="${w}" y2="${y}" stroke="${esc(o.stroke)}" stroke-width="${sw || 1}" stroke-linecap="round" opacity="${o.opacity}"/></svg>`;
  }

  const rect = (fill, extra = "") =>
    `<rect x="${inset}" y="${inset}" width="${w - sw}" height="${h - sw}" rx="${r}" ry="${r}"` +
    ` fill="${fill}" stroke="${esc(o.stroke)}" stroke-width="${sw}" opacity="${o.opacity}"${extra}/>`;

  if (type === "frame") {
    // 枠だけ（中身は透過）。背景や画像の上に重ねて使う。
    return `${head}${defs}${rect("none", filter)}</svg>`;
  }

  if (type === "panel") {
    // 面を持つ器。ヘッダー帯を任意で付ける。
    const bar = o.header_height
      ? `<path d="M ${inset} ${inset + r} a ${r} ${r} 0 0 1 ${r} ${-r} h ${w - sw - 2 * r} a ${r} ${r} 0 0 1 ${r} ${r} v ${Number(o.header_height) - r} h ${-(w - sw)} z"` +
        ` fill="${esc(o.header_fill || o.stroke)}" opacity="${o.opacity}"/>`
      : "";
    return `${head}${defs}${rect(esc(o.fill), filter)}${bar}${label(o, w / 2, h / 2)}</svg>`;
  }

  // button（既定）
  const g = o.gradient ? `<rect x="${inset}" y="${inset}" width="${w - sw}" height="${h - sw}" rx="${r}" ry="${r}" fill="url(#${gid})"/>` : "";
  return `${head}${defs}${rect(esc(o.fill), filter)}${g}${label(o, w / 2, h / 2)}</svg>`;
}

// ── 動くUI部品（アニメーションSVG） ────────────────────────────────
// CSS の @keyframes を SVG 内に埋め込む。<img src="...svg"> で読んでも動く（外部ライブラリ不要）。
// 素材サイトで探すより、色・速さ・大きさを指定して作る方が速くて権利もクリーンなので生成にした。

const ANIM_DEFAULTS = { size: 96, color: "#6ea8fe", color2: "#e6b450", speed: 1.2, thickness: 8, count: 3 };

// 個々の要素に遅延を散らすための小道具
const delay = (i, n, dur) => `-${((i / n) * dur).toFixed(2)}s`;

function animSvg(w, h, css, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img">` +
    `<style>${css}</style>${body}</svg>`;
}

function genSpinner(o) {
  const s = o.size, r = (s - o.thickness) / 2, c = s / 2;
  const circ = 2 * Math.PI * r;
  const css = `@keyframes sp{to{transform:rotate(360deg)}}` +
    `.r{transform-origin:${c}px ${c}px;animation:sp ${o.speed}s linear infinite}`;
  const body =
    `<circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="${o.color}" stroke-opacity="0.18" stroke-width="${o.thickness}"/>` +
    `<circle class="r" cx="${c}" cy="${c}" r="${r}" fill="none" stroke="${o.color}" stroke-width="${o.thickness}"` +
    ` stroke-linecap="round" stroke-dasharray="${(circ * 0.28).toFixed(1)} ${circ.toFixed(1)}"/>`;
  return animSvg(s, s, css, body);
}

function genDots(o) {
  const n = Math.max(2, Math.min(8, o.count));
  const r = o.thickness, gap = r * 3, w = gap * n, h = r * 4, cy = h / 2;
  const css = `@keyframes bo{0%,80%,100%{transform:translateY(0);opacity:.35}40%{transform:translateY(-${r}px);opacity:1}}` +
    `.d{animation:bo ${o.speed}s ease-in-out infinite}`;
  let body = "";
  for (let i = 0; i < n; i++) {
    body += `<circle class="d" cx="${gap * i + gap / 2}" cy="${cy}" r="${r}" fill="${o.color}" style="animation-delay:${delay(i, n, o.speed)}"/>`;
  }
  return animSvg(w, h, css, body);
}

function genPulse(o) {
  const s = o.size, c = s / 2, r = s / 2 - o.thickness;
  const css = `@keyframes pu{0%{transform:scale(.35);opacity:.9}100%{transform:scale(1);opacity:0}}` +
    `.p{transform-origin:${c}px ${c}px;animation:pu ${o.speed}s ease-out infinite}`;
  let body = "";
  for (let i = 0; i < 3; i++) {
    body += `<circle class="p" cx="${c}" cy="${c}" r="${r}" fill="none" stroke="${o.color}" stroke-width="${o.thickness / 2}" style="animation-delay:${delay(i, 3, o.speed)}"/>`;
  }
  body += `<circle cx="${c}" cy="${c}" r="${(r * 0.3).toFixed(1)}" fill="${o.color}"/>`;
  return animSvg(s, s, css, body);
}

function genRing(o) {
  const s = o.size, c = s / 2, r = (s - o.thickness) / 2;
  const circ = 2 * Math.PI * r;
  const css = `@keyframes dash{0%{stroke-dashoffset:${circ.toFixed(1)}}100%{stroke-dashoffset:0}}` +
    `@keyframes rot{to{transform:rotate(360deg)}}` +
    `.g{transform-origin:${c}px ${c}px;transform:rotate(-90deg)}` +
    `.a{animation:dash ${o.speed * 2}s ease-in-out infinite}`;
  const body = `<g class="g">` +
    `<circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="${o.color}" stroke-opacity="0.18" stroke-width="${o.thickness}"/>` +
    `<circle class="a" cx="${c}" cy="${c}" r="${r}" fill="none" stroke="${o.color}" stroke-width="${o.thickness}"` +
    ` stroke-linecap="round" stroke-dasharray="${circ.toFixed(1)}"/></g>`;
  return animSvg(s, s, css, body);
}

// ボタンや枠の上を光が走る演出。幅広の板として作る。
function genShine(o) {
  const w = o.width || 240, h = o.height || 64, r = o.radius == null ? 10 : o.radius;
  const css = `@keyframes sh{0%{transform:translateX(-${w}px)}60%,100%{transform:translateX(${w}px)}}` +
    `.b{animation:sh ${o.speed * 2}s ease-in-out infinite}`;
  const body =
    `<defs><clipPath id="c"><rect x="0" y="0" width="${w}" height="${h}" rx="${r}" ry="${r}"/></clipPath>` +
    `<linearGradient id="g" x1="0" y1="0" x2="1" y2="0">` +
    `<stop offset="0%" stop-color="${o.color2}" stop-opacity="0"/>` +
    `<stop offset="50%" stop-color="${o.color2}" stop-opacity="0.75"/>` +
    `<stop offset="100%" stop-color="${o.color2}" stop-opacity="0"/></linearGradient></defs>` +
    `<g clip-path="url(#c)">` +
    `<rect x="0" y="0" width="${w}" height="${h}" rx="${r}" ry="${r}" fill="${o.color}"/>` +
    `<rect class="b" x="0" y="0" width="${(w * 0.45).toFixed(0)}" height="${h}" fill="url(#g)"/></g>`;
  return animSvg(w, h, css, body);
}

// きらめき（4方向の光条が明滅する星）。演出の差し色に。
function genSparkle(o) {
  const s = o.size, n = Math.max(1, Math.min(12, o.count));
  const css = `@keyframes tw{0%,100%{transform:scale(.2);opacity:0}50%{transform:scale(1);opacity:1}}` +
    `.t{animation:tw ${o.speed * 1.6}s ease-in-out infinite}`;
  const star = (cx, cy, k) =>
    `<path d="M ${cx} ${cy - k} Q ${cx + k * 0.18} ${cy - k * 0.18} ${cx + k} ${cy} Q ${cx + k * 0.18} ${cy + k * 0.18} ${cx} ${cy + k}` +
    ` Q ${cx - k * 0.18} ${cy + k * 0.18} ${cx - k} ${cy} Q ${cx - k * 0.18} ${cy - k * 0.18} ${cx} ${cy - k} Z"`;
  let body = "";
  // 中央に大きいものを1つ、周囲に小さいものを散らす
  body += `<g class="t" style="transform-origin:${s / 2}px ${s / 2}px">${star(s / 2, s / 2, s * 0.34)} fill="${o.color}"/></g>`;
  for (let i = 1; i < n; i++) {
    const a = (i / (n - 1 || 1)) * Math.PI * 2;
    const cx = s / 2 + Math.cos(a) * s * 0.33, cy = s / 2 + Math.sin(a) * s * 0.33, k = s * 0.11;
    body += `<g class="t" style="transform-origin:${cx}px ${cy}px;animation-delay:${delay(i, n, o.speed * 1.6)}">${star(cx, cy, k)} fill="${o.color2}"/></g>`;
  }
  return animSvg(s, s, css, body);
}

const ANIM = { spinner: genSpinner, dots: genDots, pulse: genPulse, ring: genRing, shine: genShine, sparkle: genSparkle };

export const UI_GEN_TYPES = ["button", "frame", "panel", "divider"];
export const UI_ANIM_TYPES = Object.keys(ANIM);
export const ALL_GEN_TYPES = [...UI_GEN_TYPES, ...UI_ANIM_TYPES];
export const isAnimType = (t) => !!ANIM[t];

// アニメーションSVGを生成する。params: size,color,color2,speed,thickness,count（shineはwidth/height/radius）
export function generateAnimSvg(type, opts = {}) {
  const fn = ANIM[type];
  if (!fn) throw new Error("未知のアニメーション種別: " + type);
  const o = { ...ANIM_DEFAULTS, ...opts };
  o.size = Math.max(16, Number(o.size) || ANIM_DEFAULTS.size);
  o.speed = Math.min(10, Math.max(0.2, Number(o.speed) || ANIM_DEFAULTS.speed));
  o.thickness = Math.max(1, Number(o.thickness) || ANIM_DEFAULTS.thickness);
  o.count = Math.max(1, Number(o.count) || ANIM_DEFAULTS.count);
  return fn(o);
}
