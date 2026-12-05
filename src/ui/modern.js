// modern.js — BackgroundForge の画面（第2世代）。
//
// 考え方:
//   このアプリは素材を管理する道具なので、画面そのものを「自分が管理している素材」で組む。
//   ・背景 … 台帳の approved 背景画像から1枚（クリックで舞台替え）
//   ・配色 … その背景の主要色を sharp で抜き、UI全体のアクセントに使う（舞台が変わると画面の色も変わる）
//   ・空気 … 光マスク素材を screen 合成でゆっくり漂わせる
//   ・音   … Kenney の効果音を操作音に使う（消音可）
//   ・待機 … 読み込み表示は svggen が生成するアニメーションSVG
//
// 注意（この文字列はテンプレートリテラル）:
//   バックスラッシュを書くと Node に食われて画面のJSが全滅する。正規表現は使わない。
//   起動時に server.js が構文検査するので、壊れていれば起動ログに出る。

const SHELL = `<!doctype html><html lang="ja"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>BackgroundForge</title>
<style>
:root{
  --h:212; --s:80%; --l:66%;
  --accent:hsl(var(--h) var(--s) var(--l));
  --accent-soft:hsl(var(--h) var(--s) var(--l) / .16);
  --accent-line:hsl(var(--h) var(--s) var(--l) / .38);
  --ink:#f2f4f8; --mut:#98a1b4; --dim:#6c7688;
  --panel:rgba(16,19,26,.62); --panel2:rgba(255,255,255,.05);
  --line:rgba(255,255,255,.10); --line2:rgba(255,255,255,.16);
  --ok:#5fd39a; --warn:#f0c05a; --bad:#f2777f;
  --r:18px; --r2:12px;
  --shadow:0 24px 60px rgba(0,0,0,.55), 0 2px 8px rgba(0,0,0,.4);
  --ease:cubic-bezier(.22,.72,.28,1);
}
*{box-sizing:border-box}
html,body{height:100%}
body{margin:0;background:#06080c;color:var(--ink);overflow:hidden;
  font:15px/1.65 "Yu Gothic UI","Hiragino Kaku Gothic ProN",system-ui,-apple-system,"Segoe UI",sans-serif;
  -webkit-font-smoothing:antialiased}
button,input,select,textarea{font:inherit;color:inherit}
a{color:var(--accent);text-decoration:none}
a:hover{text-decoration:underline}

/* ── 舞台（背景） ───────────────────────────── */
#stage{position:fixed;inset:0;z-index:0;overflow:hidden;background:#06080c}
#stage .img{position:absolute;inset:-6%;background-size:cover;background-position:center;
  opacity:0;transition:opacity 1.4s var(--ease);animation:drift 60s ease-in-out infinite alternate;
  filter:saturate(.85) contrast(1.05)}
#stage .img.on{opacity:1}
@keyframes drift{0%{transform:scale(1.06) translate3d(-1%,-1%,0)}100%{transform:scale(1.14) translate3d(1.5%,1%,0)}}
#stage .veil{position:absolute;inset:0;
  background:radial-gradient(120% 90% at 20% 0%, transparent 0%, rgba(4,6,10,.55) 55%, rgba(4,6,10,.92) 100%),
             linear-gradient(180deg, rgba(4,6,10,.72) 0%, rgba(4,6,10,.30) 40%, rgba(4,6,10,.86) 100%)}
#stage .tint{position:absolute;inset:0;mix-blend-mode:soft-light;opacity:.5;
  background:linear-gradient(140deg, hsl(var(--h) 70% 40%) 0%, transparent 60%)}
/* 光の素材（screen合成＝黒が抜けて透過のように乗る） */
#stage .glow{position:absolute;mix-blend-mode:screen;opacity:.30;pointer-events:none;
  background-size:contain;background-repeat:no-repeat;background-position:center;
  animation:float 34s ease-in-out infinite alternate}
@keyframes float{0%{transform:translate3d(0,0,0) scale(1)}100%{transform:translate3d(4vw,-3vh,0) scale(1.25)}}
#grain{position:fixed;inset:0;z-index:1;pointer-events:none;opacity:.16;mix-blend-mode:overlay;
  background-image:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3'/></filter><rect width='160' height='160' filter='url(%23n)' opacity='0.55'/></svg>")}

/* ── 骨格 ───────────────────────────── */
#app{position:relative;z-index:2;height:100%;display:grid;grid-template-columns:78px 1fr;
  opacity:0;transform:translateY(10px);transition:opacity .7s var(--ease),transform .7s var(--ease)}
#app.ready{opacity:1;transform:none}

#rail{display:flex;flex-direction:column;align-items:center;gap:6px;padding:18px 0;
  background:linear-gradient(180deg, rgba(10,13,19,.72), rgba(10,13,19,.42));
  backdrop-filter:blur(18px) saturate(140%);border-right:1px solid var(--line)}
#rail .mark{width:38px;height:38px;border-radius:11px;display:grid;place-items:center;margin-bottom:14px;
  background:linear-gradient(145deg,var(--accent),hsl(var(--h) 70% 42%));color:#06080c;font-weight:800;
  box-shadow:0 6px 18px hsl(var(--h) 80% 50% / .35);transition:background .8s var(--ease)}
.nav{position:relative;width:52px;height:46px;border:0;background:transparent;border-radius:13px;cursor:pointer;
  display:grid;place-items:center;color:var(--dim);transition:color .25s,background .25s}
.nav svg{width:21px;height:21px;stroke:currentColor;fill:none;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
.nav:hover{color:var(--ink);background:var(--panel2)}
.nav.on{color:#06080c;background:var(--accent);box-shadow:0 6px 16px hsl(var(--h) 80% 50% / .3)}
.nav .tip{position:absolute;left:60px;white-space:nowrap;background:rgba(10,13,19,.92);color:var(--ink);
  padding:5px 10px;border-radius:8px;font-size:12.5px;border:1px solid var(--line);opacity:0;pointer-events:none;
  transform:translateX(-6px);transition:.18s var(--ease);z-index:9}
.nav:hover .tip{opacity:1;transform:none}
#rail .sp{flex:1}

#main{overflow:auto;padding:26px 34px 40px;scrollbar-width:thin;scrollbar-color:var(--line2) transparent}
#main::-webkit-scrollbar{width:10px}
#main::-webkit-scrollbar-thumb{background:var(--line2);border-radius:9px;border:3px solid transparent;background-clip:content-box}

/* ── 見出し ───────────────────────────── */
header{display:flex;align-items:flex-end;gap:18px;flex-wrap:wrap;margin-bottom:22px}
h1{margin:0;font-size:27px;font-weight:800;letter-spacing:-.02em;line-height:1.2}
h1 small{display:block;font-size:12px;font-weight:500;letter-spacing:.16em;color:var(--accent);margin-bottom:5px}
.sub{color:var(--mut);font-size:13.5px;margin-top:4px}
#stageinfo{margin-left:auto;display:flex;align-items:center;gap:10px;font-size:12px;color:var(--mut);
  background:var(--panel);border:1px solid var(--line);border-radius:99px;padding:7px 8px 7px 14px;
  backdrop-filter:blur(14px)}
#stageinfo b{color:var(--ink);font-weight:600}
.icobtn{width:30px;height:30px;border-radius:50%;border:1px solid var(--line);background:var(--panel2);
  cursor:pointer;display:grid;place-items:center;color:var(--mut);transition:.2s}
.icobtn:hover{color:var(--ink);border-color:var(--accent-line);background:var(--accent-soft)}
.icobtn svg{width:15px;height:15px;stroke:currentColor;fill:none;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}

/* ── 種別セレクタ ───────────────────────────── */
.kinds{display:flex;gap:4px;background:var(--panel);border:1px solid var(--line);border-radius:99px;padding:4px;
  backdrop-filter:blur(14px)}
.kinds button{border:0;background:transparent;color:var(--mut);padding:7px 15px;border-radius:99px;cursor:pointer;
  font-size:13px;font-weight:600;transition:.22s var(--ease);white-space:nowrap}
.kinds button:hover{color:var(--ink)}
.kinds button.on{background:var(--accent);color:#06080c}

/* ── 面 ───────────────────────────── */
.card{background:var(--panel);border:1px solid var(--line);border-radius:var(--r);padding:20px 22px;
  backdrop-filter:blur(22px) saturate(150%);box-shadow:var(--shadow)}
.rise{animation:rise .55s var(--ease) both}
@keyframes rise{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}
.row{display:flex;gap:10px;flex-wrap:wrap;align-items:center}
.field{display:flex;flex-direction:column;gap:5px;min-width:150px}
.field span{font-size:11.5px;color:var(--mut);letter-spacing:.04em}
input,select,textarea{background:rgba(0,0,0,.30);border:1px solid var(--line);border-radius:var(--r2);
  padding:9px 12px;transition:.2s;outline:none}
input:focus,select:focus,textarea:focus{border-color:var(--accent);background:rgba(0,0,0,.42);
  box-shadow:0 0 0 3px var(--accent-soft)}
input[type=color]{padding:3px;height:38px;cursor:pointer}
select option{background:#121620}
button.btn{border:1px solid var(--line2);background:var(--panel2);border-radius:var(--r2);padding:9px 16px;
  cursor:pointer;font-weight:600;font-size:13.5px;transition:.2s var(--ease)}
button.btn:hover{border-color:var(--accent-line);background:var(--accent-soft);transform:translateY(-1px)}
button.btn:active{transform:none}
button.btn:disabled{opacity:.45;cursor:default;transform:none}
button.pri{background:var(--accent);border-color:transparent;color:#06080c;
  box-shadow:0 8px 22px hsl(var(--h) 80% 50% / .28)}
button.pri:hover{background:hsl(var(--h) var(--s) 72%);color:#06080c}
button.gho{background:transparent;border-color:var(--line)}
button.dan{background:transparent;border-color:rgba(242,119,127,.42);color:var(--bad)}
label.chk{display:flex;align-items:center;gap:7px;color:var(--mut);font-size:13px;cursor:pointer;user-select:none}
label.chk input{accent-color:var(--accent);width:15px;height:15px}
.hint{color:var(--mut);font-size:12.5px;line-height:1.7}
.hidden{display:none !important}
.pill{font-size:11px;padding:2.5px 9px;border-radius:99px;border:1px solid var(--line);color:var(--mut);
  display:inline-flex;align-items:center;gap:5px;white-space:nowrap}
.pill.ok{color:var(--ok);border-color:rgba(95,211,154,.34);background:rgba(95,211,154,.08)}
.pill.warn{color:var(--warn);border-color:rgba(240,192,90,.34);background:rgba(240,192,90,.08)}
.pill.bad{color:var(--bad);border-color:rgba(242,119,127,.34);background:rgba(242,119,127,.08)}
.pill.acc{color:var(--accent);border-color:var(--accent-line);background:var(--accent-soft)}

/* ── 玄関 ───────────────────────────── */
.hero{display:grid;grid-template-columns:1.25fr .85fr;gap:20px;align-items:stretch}
.hero .lead{padding:34px 34px 30px}
.hero h2{margin:0 0 10px;font-size:34px;line-height:1.25;letter-spacing:-.02em;font-weight:800}
.hero p{margin:0 0 22px;color:var(--mut);font-size:14px;max-width:44ch}
.big{font-size:15px;padding:14px 28px;border-radius:14px}
.stat{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.stat div{background:rgba(0,0,0,.24);border:1px solid var(--line);border-radius:var(--r2);padding:13px 15px}
.stat b{display:block;font-size:23px;font-weight:800;letter-spacing:-.02em}
.stat span{font-size:11.5px;color:var(--mut)}

/* ── 一覧 ───────────────────────────── */
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(198px,1fr));gap:15px;margin-top:18px}
.tile{position:relative;background:rgba(10,13,19,.55);border:1px solid var(--line);border-radius:15px;
  overflow:hidden;transition:.3s var(--ease);animation:rise .5s var(--ease) both}
.tile:hover{border-color:var(--accent-line);transform:translateY(-3px);box-shadow:0 18px 38px rgba(0,0,0,.5)}
.tile .media{position:relative;aspect-ratio:16/9;background:#080a0f;overflow:hidden;display:block}
.tile img,.tile video{width:100%;height:100%;object-fit:cover;display:block;transition:transform .5s var(--ease)}
.tile:hover img{transform:scale(1.06)}
.tile img.fit{object-fit:contain;padding:16px;
  background:repeating-conic-gradient(rgba(255,255,255,.045) 0% 25%, transparent 0% 50%) 50%/16px 16px}
.tile .snd{aspect-ratio:16/9;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:9px;
  background:linear-gradient(160deg, hsl(var(--h) 40% 16%), #080a0f)}
.tile .snd svg{width:26px;height:26px;stroke:var(--accent);fill:none;stroke-width:1.6}
.tile audio{width:90%;height:30px}
.tile .body{padding:10px 12px 12px;display:flex;flex-direction:column;gap:6px}
.tile .t{font-size:13px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tile .meta{display:flex;gap:5px;flex-wrap:wrap}
.badge{position:absolute;top:9px;right:9px;background:rgba(0,0,0,.66);backdrop-filter:blur(6px);
  border-radius:7px;padding:2px 8px;font-size:11px;pointer-events:none;border:1px solid var(--line)}
.play{position:absolute;inset:0;display:grid;place-items:center;cursor:pointer}
.play i{width:46px;height:46px;border-radius:50%;background:rgba(0,0,0,.5);backdrop-filter:blur(8px);
  border:1px solid rgba(255,255,255,.3);display:grid;place-items:center;transition:.25s}
.play:hover i{background:var(--accent);border-color:transparent;transform:scale(1.08)}
.play svg{width:16px;height:16px;fill:#fff;stroke:none;margin-left:2px}
.play:hover svg{fill:#06080c}

/* ── 補助 ───────────────────────────── */
.pager{display:flex;justify-content:center;align-items:center;gap:14px;margin:26px 0 6px}
.empty{text-align:center;padding:54px 20px;color:var(--mut)}
.empty svg{width:38px;height:38px;stroke:var(--dim);fill:none;stroke-width:1.3;margin-bottom:12px}
.sheet{position:fixed;inset:0;z-index:60;background:rgba(4,6,10,.72);backdrop-filter:blur(6px);
  display:flex;align-items:flex-start;justify-content:center;padding:34px 20px;overflow:auto;
  animation:fade .3s var(--ease)}
@keyframes fade{from{opacity:0}to{opacity:1}}
.sheet .box{width:100%;max-width:880px;background:rgba(14,17,24,.94);border:1px solid var(--line2);
  border-radius:22px;padding:24px;box-shadow:var(--shadow);animation:rise .4s var(--ease) both}
.sheet .box img,.sheet .box video{width:100%;max-height:340px;object-fit:contain;background:#080a0f;border-radius:14px}
.two{display:grid;grid-template-columns:1fr 1fr;gap:12px}
#toasts{position:fixed;right:20px;bottom:20px;z-index:90;display:flex;flex-direction:column;gap:9px;align-items:flex-end}
.toast{background:rgba(14,17,24,.94);border:1px solid var(--accent-line);border-left:3px solid var(--accent);
  padding:11px 16px;border-radius:12px;box-shadow:var(--shadow);font-size:13.5px;max-width:380px;
  animation:slide .38s var(--ease) both;backdrop-filter:blur(14px)}
@keyframes slide{from{opacity:0;transform:translateX(20px)}to{opacity:1;transform:none}}
.loading{display:flex;align-items:center;gap:12px;color:var(--mut);font-size:13px;padding:22px 0}
.loading svg{width:26px;height:26px}
.list>div{margin-bottom:12px}
code{background:rgba(0,0,0,.35);padding:2px 6px;border-radius:6px;font-size:12.5px;
  font-family:ui-monospace,Consolas,monospace}
@media (max-width:820px){
  #app{grid-template-columns:64px 1fr}
  #main{padding:18px}
  .hero{grid-template-columns:1fr}
  .hero h2{font-size:26px}
  .two{grid-template-columns:1fr}
}
</style></head>
<body>
<div id="stage"><div class="tint"></div><div class="veil"></div></div>
<div id="grain"></div>

<div id="app">
  <nav id="rail">
    <div class="mark">B</div>
    <div id="navs"></div>
    <div class="sp"></div>
    <button class="nav" id="mute" onclick="toggleMute()"><span class="tip">操作音</span></button>
  </nav>
  <main id="main"><div id="view"></div></main>
</div>

<div id="toasts"></div>
<div id="sheets"></div>
`;

const SCRIPT = `<script>
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const el=h=>{const d=document.createElement('div');d.innerHTML=h.trim();return d.firstElementChild;};
const esc=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const api=async(u,o)=>{try{return await (await fetch(u,o)).json();}catch(e){return {ok:false,error:String(e.message||e)};}};
const post=(u,b)=>api(u,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)});

let KIT=null, KIND='image', VIEW='home', CATS={}, SOURCES=[], MUTE=localStorage.getItem('bgf_mute')==='1';
let SND={}, SPIN='', RESULTS=[], LASTQ='', PAGER=null;
const PER=20;
const KLABEL={image:'背景画像',motion:'動的素材',audio:'音素材',ui:'UI素材'};

/* ── 図像（軽いので画面に直接書く） ───────────── */
const I={
  home:'<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/>',
  search:'<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  spark:'<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M18 6l-2.5 2.5M8.5 15.5 6 18"/>',
  book:'<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M4 20.5A2.5 2.5 0 0 1 6.5 18H20v3H6.5A2.5 2.5 0 0 0 4 20.5z"/>',
  out:'<path d="M12 3v12"/><path d="m8 11 4 4 4-4"/><path d="M4 17v3h16v-3"/>',
  box:'<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5 12 12l8-4.5M12 12v9"/>',
  key:'<circle cx="8" cy="12" r="4"/><path d="M12 12h9M18 12v3M15 12v2"/>',
  sound:'<path d="M11 5 6.5 9H3v6h3.5L11 19z"/><path d="M15.5 9.5a4 4 0 0 1 0 5M18 7a7.5 7.5 0 0 1 0 10"/>',
  mute:'<path d="M11 5 6.5 9H3v6h3.5L11 19z"/><path d="m16 10 5 5M21 10l-5 5"/>',
  play:'<path d="M7 4v16l13-8z"/>',
  shuffle:'<path d="M3 6h4l10 12h4M3 18h4l3-3.5M21 6h-4l-3 3.5"/><path d="m18 3 3 3-3 3M18 15l3 3-3 3"/>',
  empty:'<circle cx="12" cy="12" r="9"/><path d="M9 15h6M9 9h.01M15 9h.01"/>',
  link:'<path d="M10 13a4 4 0 0 0 6 .5l2-2a4 4 0 1 0-5.7-5.7l-1 1"/><path d="M14 11a4 4 0 0 0-6-.5l-2 2a4 4 0 1 0 5.7 5.7l1-1"/>',
};
const ico=(n,c)=>'<svg viewBox="0 0 24 24" class="'+(c||'')+'">'+I[n]+'</svg>';

const NAVS=[['home','玄関','home'],['search','捜査','search'],['generate','生成','spark'],
  ['library','図鑑','book'],['export','書き出し','out'],['packs','パック','box'],['keys','キー','key']];

/* ── 音 ───────────── */
function play(k,v){ if(MUTE||!SND[k])return; try{const a=new Audio(SND[k]);a.volume=v==null?.3:v;a.play().catch(()=>{});}catch(e){} }
function toggleMute(){ MUTE=!MUTE; localStorage.setItem('bgf_mute',MUTE?'1':'0'); paintMute(); if(!MUTE)play('select'); }
function paintMute(){ const b=$('#mute'); b.innerHTML='<span class="tip">'+(MUTE?'操作音: 切':'操作音: 入')+'</span>'+ico(MUTE?'mute':'sound'); b.classList.toggle('on',!MUTE); }

/* ── 通知 ───────────── */
function toast(msg,kind){ const t=el('<div class="toast">'+esc(msg)+'</div>');
  if(kind==='bad')t.style.borderLeftColor='var(--bad)';
  $('#toasts').append(t); play(kind==='bad'?'ng':'ok',.32);
  setTimeout(()=>{t.style.opacity='0';t.style.transform='translateX(20px)';setTimeout(()=>t.remove(),400);},3600); }
const spinner=(label)=>'<div class="loading">'+(SPIN||'')+'<span>'+esc(label||'読み込んでいます')+'</span></div>';

/* ── 舞台（背景・配色・光） ───────────── */
function applyAccent(a){ const r=document.documentElement.style;
  r.setProperty('--h',a.h); r.setProperty('--s',a.s+'%'); r.setProperty('--l',a.l+'%'); }
function paintStage(kit){
  const st=$('#stage');
  st.querySelectorAll('.img,.glow').forEach(n=>{ n.classList.remove('on'); setTimeout(()=>n.remove(),1500); });
  if(kit.stage){
    const img=el('<div class="img"></div>');
    img.style.backgroundImage='url("/img?path='+encodeURIComponent(kit.stage.path)+'")';
    st.prepend(img);
    // 一度レイアウトを確定させてから .on を付ける（requestAnimationFrame は
    // 描画されていないタブでは発火しないので、それに頼らない）
    void img.offsetWidth;
    img.classList.add('on');
    img.style.opacity='1'; // 最終状態を明示（アニメーションが走らない環境でも必ず出る）
  }
  (kit.glow||[]).slice(0,3).forEach((g,i)=>{
    const n=el('<div class="glow"></div>');
    n.style.backgroundImage='url("/img?path='+encodeURIComponent(g.path)+'")';
    const size=[46,62,38][i]||44;
    n.style.width=size+'vw'; n.style.height=size+'vw';
    n.style.left=[-8,52,18][i]+'vw'; n.style.top=[-14,26,44][i]+'vh';
    n.style.animationDuration=(28+i*11)+'s'; n.style.animationDelay=(-i*7)+'s';
    n.style.opacity=[.30,.20,.14][i];
    st.append(n);
  });
  const s=$('#stageinfo');
  if(s&&kit.stage) s.querySelector('b').textContent=kit.stage.name;
}
async function shuffleStage(){ play('select'); const k=await api('/api/ui/stage'); if(!k.ok)return;
  KIT=Object.assign(KIT||{},k); applyAccent(k.accent); paintStage(k);
  if(VIEW==='home')render(); }

/* ── 起動 ───────────── */
(async()=>{
  const kit=await api('/api/ui/stage');
  if(kit.ok){ KIT=kit; applyAccent(kit.accent); paintStage(kit);
    const s=kit.sounds||{};
    for(const k of ['tick','select','ok','ng']) if(s[k]) SND[k]='/img?path='+encodeURIComponent(s[k].path);
  }
  const c=await api('/api/categories'); CATS=c.by_kind||{};
  const sp=await post('/api/ui/preview',{type:'spinner',params:{size:26,thickness:3,speed:1,color:'hsl('+(kit.accent?kit.accent.h:212)+' 80% 66%)'}});
  if(sp.ok)SPIN=sp.svg;
  $('#navs').innerHTML=NAVS.map(n=>'<button class="nav" data-v="'+n[0]+'"><span class="tip">'+n[1]+'</span>'+ico(n[2])+'</button>').join('');
  $$('#navs .nav').forEach(b=>{ b.onclick=()=>go(b.dataset.v); b.onmouseenter=()=>play('tick',.11); });
  paintMute();
  await loadSources();
  go('home');
  $('#app').classList.add('ready');
})();

async function loadSources(){ const s=await api('/api/sources?kind='+KIND); SOURCES=s.sources||[]; }
function go(v){ if(v!==VIEW)play('select',.26); VIEW=v;
  $$('#navs .nav').forEach(b=>b.classList.toggle('on',b.dataset.v===v)); render(); }
async function setKind(k){ if(k===KIND)return; KIND=k; play('tick',.2); await loadSources();
  RESULTS=[];PAGER=null; render(); }

const head=(sup,title,sub)=>'<header><div><h1><small>'+esc(sup)+'</small>'+esc(title)+'</h1>'+
  (sub?'<div class="sub">'+sub+'</div>':'')+'</div>'+
  '<div id="stageinfo" title="舞台に使っている背景">舞台 <b>'+esc(KIT&&KIT.stage?KIT.stage.name:'—')+'</b>'+
  '<button class="icobtn" onclick="shuffleStage()" title="舞台を変える">'+ico('shuffle')+'</button></div></header>';
const kindBar=()=>'<div class="kinds">'+Object.keys(KLABEL).map(k=>
  '<button class="'+(k===KIND?'on':'')+'" onclick="setKind(&quot;'+k+'&quot;)">'+KLABEL[k]+'</button>').join('')+'</div>';

function render(){ const v=$('#view');
  v.innerHTML='';
  const fn={home:vHome,search:vSearch,generate:vGenerate,library:vLibrary,export:vExport,packs:vPacks,keys:vKeys}[VIEW];
  fn(v);
}

/* ── 玄関 ───────────── */
function vHome(v){
  const c=(KIT&&KIT.counts)||{}, total=(KIT&&KIT.total)||0;
  const empty=total===0;
  const lead=empty
    ? {t:'まず、素材を入れましょう',p:'パックからまとめて取り込めます。エフェクトも効果音もUI部品も、すべて CC0（クレジット不要・商用可）。APIキーは要りません。',b:'パックを開く',v:'packs'}
    : {t:'次に必要な素材を、ここから。',p:'背景・動くもの・音・UI部品を、出典を保ったまま探して、採り、書き出せます。持っていなければ外へ捜しに行き、無いものは作ります。',b:'素材を探す',v:'search'};
  v.innerHTML=head('BACKGROUNDFORGE','素材の工房','サイトやアプリに要るものは、まずここから')+
    '<div class="hero">'+
      '<div class="card lead rise"><h2>'+esc(lead.t)+'</h2><p>'+esc(lead.p)+'</p>'+
        '<div class="row"><button class="btn pri big" onclick="go(&quot;'+lead.v+'&quot;)">'+lead.b+'</button>'+
        (empty?'':'<button class="btn gho big" onclick="go(&quot;generate&quot;)">作る</button>')+'</div></div>'+
      '<div class="card rise" style="animation-delay:.08s"><div class="hint" style="margin-bottom:12px">いま持っているもの</div>'+
        '<div class="stat">'+Object.keys(KLABEL).map(k=>
          '<div><b>'+(c[k]||0)+'</b><span>'+KLABEL[k]+'</span></div>').join('')+'</div>'+
        '<div class="hint" style="margin-top:14px">合計 <b style="color:var(--ink)">'+total+'</b> 点'+
        (KIT&&KIT.stage?' ／ 舞台は「'+esc(KIT.stage.name)+'」（'+esc(KIT.stage.source)+'）':'')+'</div></div>'+
    '</div>';
}

/* ── 見せ方（種別ごと） ───────────── */
function media(m,big){
  const k=m.kind||'image', p=encodeURIComponent(m.ready_path||''), t=encodeURIComponent(m.thumb_path||'');
  if(k==='audio')return '<div class="snd">'+ico('sound')+'<audio controls preload="none" src="/img?path='+p+'"></audio></div>';
  if(k==='ui')return '<div class="media"><img class="fit" src="/img?path='+p+'" loading="lazy"></div>';
  if(k==='motion'){
    if(big)return '<video src="/img?path='+p+'" controls loop muted autoplay playsinline></video>';
    return '<div class="media"><img src="/img?path='+(m.thumb_path?t:p)+'" loading="lazy"><span class="badge">動画</span></div>';
  }
  return '<div class="media"><img src="/img?path='+(big||!m.thumb_path?p:t)+'" loading="lazy"></div>';
}
const lpill=m=>{const s=m.license_status;const c=(s==='public_domain'||s==='commercial_ok')?'ok':((s==='needs_review'||s==='rejected')?'bad':'warn');
  return '<span class="pill '+c+'">'+s+'</span>';};

/* ── 捜査 ───────────── */
function vSearch(v){
  const src=SOURCES.map(s=>'<option value="'+s.name+'">'+s.name+(s.keyReady?'':' ・要キー')+'</option>').join('')
    ||'<option value="">この種別に捜査ソースがありません</option>';
  const ph={image:'夜の住宅街 / empty classroom',motion:'雨 / 粒子 / ローディング',audio:'決定音 / 静かなBGM / lofi / 壮大なオーケストラ',ui:'設定 / 矢印 / 閉じる'}[KIND];
  v.innerHTML=head('SEARCH','捜査','外から探して、出典ごと連れて帰る')+
    '<div class="card rise"><div class="row" style="margin-bottom:12px">'+kindBar()+'</div>'+
    '<div class="row"><select id="s-src" style="min-width:190px">'+src+'</select>'+
      '<input id="s-q" placeholder="'+ph+'" style="flex:1;min-width:230px">'+
      '<label class="chk hidden" id="s-tw"><input type="checkbox" id="s-t"> 透過のみ</label>'+
      '<label class="chk hidden" id="s-lw"><input type="checkbox" id="s-l"> 楽曲だけ（30秒〜）</label>'+
      '<button class="btn pri" onclick="doSearch()">捜す</button></div>'+
    '<div class="hint" style="margin-top:10px" id="s-info">キー不要で使えるもの: Openverse（画像・音）／ Lucide・Bootstrap Icons（アイコン）。1ページ20件で、続きは下から。</div>'+
    '<div id="s-onhand" class="hidden" style="margin-top:12px"></div>'+
    '<div class="row hidden" id="s-bulk" style="margin-top:12px">'+
      '<label class="chk"><input type="checkbox" id="s-all" onchange="selAll(this.checked)"> すべて選ぶ</label>'+
      '<input id="s-tags" placeholder="共通タグ（任意）" style="width:180px">'+
      '<button class="btn" onclick="bulkAdopt()">選んだものを採る</button>'+
      '<span class="hint" id="s-bi"></span></div>'+
    '</div><div class="grid" id="s-grid"></div><div id="s-pager"></div>';
  const sel=$('#s-src'), sync=()=>{const s=SOURCES.find(x=>x.name===sel.value);
    $('#s-tw').classList.toggle('hidden',!(s&&s.supportsTransparent));
    $('#s-lw').classList.toggle('hidden',!(s&&s.supportsLength));};
  sel.onchange=sync; sync();
  $('#s-q').onkeydown=e=>{if(e.key==='Enter')doSearch();};
  if(RESULTS.length){ RESULTS.forEach((c,i)=>$('#s-grid').append(cand(c,i))); drawPager(); $('#s-bulk').classList.remove('hidden'); }
}
async function doSearch(more){
  const source=$('#s-src').value, q=$('#s-q').value.trim();
  if(!source)return toast('この種別に捜査ソースがありません','bad');
  if(!q)return toast('探したいものを入れてください','bad');
  const page=more&&PAGER?PAGER.page+1:1;
  if(!more)checkOnHand(q); // 外へ行く前に「手持ちに無いか」を先に見せる（並行・非ブロッキング）
  $('#s-info').innerHTML=spinner(more?'続きを取得しています':'捜しています');
  const j=await post('/api/search/external',{actor:'human',source,query:q,kind:KIND,page,perPage:PER,
    transparent:$('#s-t')&&$('#s-t').checked, length:($('#s-l')&&$('#s-l').checked)?'medium':''});
  if(!j.ok){ $('#s-info').innerHTML='<span style="color:var(--bad)">'+esc(j.error)+'</span>'; play('ng'); drawPager(); return; }
  if(!more){ $('#s-grid').innerHTML=''; RESULTS=[]; }
  LASTQ=j.query; PAGER={page:j.page,total:j.total,hasMore:j.hasMore};
  const base=RESULTS.length; RESULTS=RESULTS.concat(j.results);
  j.results.forEach((c,n)=>$('#s-grid').append(cand(c,base+n)));
  const rate=j.rate&&j.rate.windows&&j.rate.windows.length
    ? ' <span class="pill">残り '+j.rate.windows.map(w=>w.remaining+'（'+w.label+'）').join(' / ')+'</span>' : '';
  $('#s-info').innerHTML='「'+esc(j.query)+'」→ <code>'+esc(j.usedQuery)+'</code> ／ '+
    (j.total!=null?'全'+j.total+'件のうち '+RESULTS.length+'件':RESULTS.length+'件')+rate;
  $('#s-bulk').classList.toggle('hidden',!RESULTS.length);
  drawPager(); if(!more)play('ok',.22);
}
// 外へ捜しに行く前に、同じ語で手持ち（図鑑）を照会する。
// パック取り込み済みの Kenney 等は「捜査」には出ないので、ここで気づけるようにする。
async function checkOnHand(q){
  const box=$('#s-onhand'); if(!box)return;
  const j=await api('/api/assets/search?approvedOnly=1&kind='+KIND+'&q='+encodeURIComponent(q));
  const list=(j.assets||[]);
  if(!list.length){ box.classList.add('hidden'); box.innerHTML=''; return; }
  const bySrc={}; list.forEach(m=>bySrc[m.source]=(bySrc[m.source]||0)+1);
  const top=Object.entries(bySrc).sort((a,b)=>b[1]-a[1]).slice(0,3).map(x=>x[0]+' '+x[1]).join(' / ');
  box.classList.remove('hidden');
  box.innerHTML='<div class="card" style="border-color:var(--accent-line);background:var(--accent-soft);padding:12px 16px">'+
    '<div class="row" style="justify-content:space-between;align-items:center">'+
    '<div class="hint" style="color:var(--ink)">🗂 手持ちに <b>'+list.length+'</b> 件あります（'+esc(top)+'）。外へ捜しに行く前に、これで足りるかも。</div>'+
    '<button class="btn" data-a="lib">図鑑で見る</button></div></div>';
  box.querySelector('[data-a="lib"]').onclick=()=>{ play('select'); openLibraryWith(q); };
}
// 図鑑へ、この語で絞った状態で移動する
function openLibraryWith(q){ PENDING_LIB_Q=q; go('library'); }
let PENDING_LIB_Q='';

function drawPager(){ const h=$('#s-pager'); if(!h)return; h.innerHTML='';
  if(!PAGER)return;
  if(PAGER.hasMore){
    const b=el('<button class="btn">つづきを見る（次の'+PER+'件）</button>');
    b.onclick=async()=>{b.disabled=true;b.textContent='取得中…';await doSearch(true);};
    const p=el('<div class="pager"></div>'); p.append(b);
    if(PAGER.total!=null)p.append(el('<span class="hint">残り '+Math.max(0,PAGER.total-RESULTS.length)+' 件</span>'));
    h.append(p);
  }else if(RESULTS.length){ h.innerHTML='<div class="pager"><span class="hint">これで全部です（'+RESULTS.length+'件）</span></div>'; }
}
function selAll(v){ $$('#s-grid .sel').forEach(x=>x.checked=v); }
function cand(c,i){
  const k=c.kind||KIND;
  const isGif=String(c.download_url||'').toLowerCase().split('?')[0].endsWith('.gif');
  let prev;
  if(k==='audio') prev='<div class="snd">'+ico('sound')+'<audio controls preload="none" src="'+esc(c.download_url)+'"></audio></div>';
  else if(k==='ui') prev='<div class="media"><img class="fit" src="'+esc(c.download_url)+'" loading="lazy"></div>';
  else if(k==='motion'&&isGif) prev='<div class="media"><img src="'+esc(c.download_url)+'" loading="lazy"><span class="badge">GIF</span></div>';
  else if(k==='motion') prev='<div class="media vw"><img src="'+esc(c.thumbnail_url||'')+'" loading="lazy"><div class="play"><i>'+ico('play')+'</i></div></div>';
  else prev='<div class="media"><img src="'+esc(c.thumbnail_url||'')+'" loading="lazy"></div>';
  const size=(c.width&&c.height)?c.width+'×'+c.height:(c.duration?c.duration+'秒':'');
  const t=el('<div class="tile">'+prev+
    '<div class="body"><div class="t" title="'+esc(c.title)+'">'+esc(c.title||'（無題）')+'</div>'+
    '<div class="meta"><span class="pill">'+esc(c.source)+'</span>'+(size?'<span class="pill">'+size+'</span>':'')+'</div>'+
    '<div class="meta"><span class="pill">'+esc(c.license_raw||'?')+'</span>'+
      (c.storage&&c.storage!=='allowed'?'<span class="pill">'+(c.storage==='link_only'?'リンクのみ':c.storage==='view_only'?'見るだけ':'保存は未確認')+'</span>':'')+'</div>'+
    '<div class="row" style="margin-top:2px;gap:6px">'+
      '<label class="chk"><input type="checkbox" class="sel" data-i="'+i+'"> 選ぶ</label>'+
      '<button class="btn" style="padding:5px 12px;font-size:12.5px;margin-left:auto" data-a="adopt">採る</button>'+
      '<a class="pill" href="'+esc(c.source_url)+'" target="_blank" title="出典ページ">'+ico('link')+'</a>'+
    '</div></div></div>');
  const vw=t.querySelector('.vw');
  if(vw)vw.onclick=()=>{ if(vw.dataset.on)return; vw.dataset.on='1';
    vw.innerHTML='<video src="'+esc(c.download_url)+'" controls autoplay loop muted playsinline></video>'; };
  t.querySelector('[data-a="adopt"]').onclick=()=>adoptSheet(c);
  return t;
}
async function adoptSheet(c){
  const inf=await api('/api/infer?kind='+KIND+'&text='+encodeURIComponent((LASTQ||'')+' '+(c.title||'')+' '+((c.tags_hint||[]).join(' '))));
  const cats=(CATS[KIND]||[]).map(x=>'<option'+(x===inf.category?' selected':'')+'>'+x+'</option>').join('');
  const s=el('<div class="sheet"><div class="box">'+
    '<h2 style="margin:0 0 4px;font-size:19px">この素材を採る</h2>'+
    '<div class="hint" style="margin-bottom:14px">'+esc(c.title||'')+' ／ '+esc(c.license_raw||'')+' ／ '+esc(c.author||'作者不明')+'　<span class="pill acc">分類は自動推定・直せます</span></div>'+
    '<div class="two"><div class="field"><span>表示名</span><input id="a-n" value="'+esc(c.title||'')+'"></div>'+
    '<div class="field"><span>分類</span><select id="a-c">'+cats+'</select></div></div>'+
    '<div class="field" style="margin-top:12px"><span>タグ（カンマ区切り）</span><input id="a-t" value="'+esc((inf.tags||[]).join(','))+'"></div>'+
    '<div class="row" style="margin-top:18px"><button class="btn pri" id="a-go">採って加工する</button>'+
    '<button class="btn gho" id="a-x">やめる</button><span class="hint" id="a-m"></span></div></div></div>');
  s.querySelector('#a-x').onclick=()=>s.remove();
  s.onclick=e=>{if(e.target===s)s.remove();};
  s.querySelector('#a-go').onclick=async()=>{
    s.querySelector('#a-m').innerHTML=spinner('取得して加工しています');
    const opts={kind:KIND,display_name:s.querySelector('#a-n').value,
      category:s.querySelector('#a-c').value,tags:s.querySelector('#a-t').value.split(',').map(x=>x.trim()).filter(Boolean)};
    const j=await post('/api/assets/adopt',{actor:'human',candidate:c,opts:opts});
    if(!j.ok){ s.querySelector('#a-m').innerHTML='<span style="color:var(--bad)">'+esc(j.error)+'</span>'; play('ng'); return; }
    if(j.stored===false){ s.remove(); linkSheet(j.link,c,opts); return; }
    s.remove(); toast(j.asset.duplicate?'すでに持っていました':'採りました: '+j.asset.display_name);
    refreshCounts();
  };
  $('#sheets').append(s);
}
// 決まりの札で保存できない元（リンクのみ等）。保存の代わりに、URL と出典とクレジットの文を見せる。
function linkSheet(l,c,opts){
  const wait=l.mode==='needs_confirmation'&&c;
  const s=el('<div class="sheet"><div class="box">'+
    '<h2 style="margin:0 0 4px;font-size:19px">'+(wait?'この素材は、確かめてから保存します':'この素材は保存しません')+'</h2>'+
    '<div class="hint" style="margin-bottom:14px">'+esc(l.reason||'')+'</div>'+
    (l.unconfirmed?'<div class="hint" style="margin-bottom:12px">'+l.unconfirmed.map(x=>'・'+esc(x.what)+' → '+esc(x.how)).join('<br>')+'</div>':'')+
    (wait?'<div class="two"><div class="field"><span>確かめた人</span><input id="l-by"></div>'+
      '<div class="field"><span>何を見て確かめたか（開いたページと、そこに書いてあったライセンス）</span><input id="l-bs"></div></div>'+
      '<div class="row" style="margin:12px 0"><button class="btn pri" id="l-go">元ページで確かめたので、採る</button><span class="hint" id="l-m"></span></div>':'')+
    (l.url?'<div class="field"><span>そのまま使う URL（落として置き直さない・書き換えない）</span><input readonly value="'+esc(l.url)+'"></div>':'')+
    '<div class="field" style="margin-top:12px"><span>出典ページ</span><input readonly value="'+esc(l.source_url||'')+'"></div>'+
    '<div class="field" style="margin-top:12px"><span>クレジットの文</span><input readonly value="'+esc(l.credit_text||'')+'"></div>'+
    (l.platform_notice?'<div class="hint" style="margin-top:12px">'+esc(l.platform_notice.notice)+'</div>':'')+
    '<div class="row" style="margin-top:18px"><button class="btn gho" id="l-x">閉じる</button></div></div></div>');
  s.querySelector('#l-x').onclick=()=>s.remove();
  s.onclick=e=>{if(e.target===s)s.remove();};
  if(wait)s.querySelector('#l-go').onclick=async()=>{
    const j=await post('/api/assets/adopt',{actor:'human',candidate:c,opts:opts,
      confirm:{by:s.querySelector('#l-by').value.trim(),basis:s.querySelector('#l-bs').value.trim(),role:'human'}});
    if(!j.ok){ s.querySelector('#l-m').textContent=j.error; play('ng'); return; }
    if(j.stored===false){ s.querySelector('#l-m').textContent=j.link.reason; play('ng'); return; }
    s.remove(); toast(j.asset.duplicate?'すでに持っていました':'採りました: '+j.asset.display_name); refreshCounts();
  };
  $('#sheets').append(s);
}
async function bulkAdopt(){
  const sel=$$('#s-grid .sel:checked').map(x=>+x.dataset.i);
  if(!sel.length)return toast('採るものを選んでください','bad');
  const common=$('#s-tags').value.split(',').map(s=>s.trim()).filter(Boolean);
  let ok=0,dup=0,ng=0,lk=0;
  for(let n=0;n<sel.length;n++){
    const c=RESULTS[sel[n]];
    $('#s-bi').textContent='採っています… '+(n+1)+' / '+sel.length;
    const inf=await api('/api/infer?kind='+KIND+'&text='+encodeURIComponent((LASTQ||'')+' '+(c.title||'')+' '+((c.tags_hint||[]).join(' '))));
    const j=await post('/api/assets/adopt',{actor:'human',candidate:c,opts:{kind:KIND,display_name:c.title,category:inf.category,
      tags:[...new Set([...(inf.tags||[]),...common])]}});
    if(!j.ok)ng++; else if(j.stored===false)lk++; else if(j.asset.duplicate)dup++; else ok++;
  }
  $('#s-bi').textContent='完了: 採取'+ok+' ／ 既存'+dup+(lk?' ／ 保存しない・確かめてから採る元'+lk+'（一つずつ「採る」で）':'')+(ng?' ／ 失敗'+ng:'');
  toast('まとめて採りました（'+ok+'点）'); refreshCounts();
}
async function refreshCounts(){ const k=await api('/api/ui/stage?asset_id='+encodeURIComponent(KIT&&KIT.stage?KIT.stage.asset_id:''));
  if(k.ok){ KIT.counts=k.counts; KIT.total=k.total; } }

/* ── 生成 ───────────── */
const ANIM=['spinner','dots','pulse','ring','shine','sparkle'];
function vGenerate(v){
  v.innerHTML=head('GENERATE','生成','無いものは、その場で作る')+
    '<div class="card rise"><div class="hint" style="margin-bottom:14px">ボタンや枠、読み込み中の表示は素材サイトに落ちていません。ここで作って台帳に載せます（出典は自作・CC0）。</div>'+
    '<div class="row">'+
      '<div class="field"><span>種類</span><select id="g-t">'+
        '<optgroup label="静止">'+[['button','ボタン'],['frame','フレーム'],['panel','パネル'],['divider','区切り線']].map(x=>'<option value="'+x[0]+'">'+x[1]+'</option>').join('')+'</optgroup>'+
        '<optgroup label="動くもの">'+[['spinner','スピナー'],['dots','3点ドット'],['pulse','波紋'],['ring','進捗リング'],['shine','光沢'],['sparkle','きらめき']].map(x=>'<option value="'+x[0]+'">'+x[1]+'</option>').join('')+'</optgroup>'+
      '</select></div>'+
      '<div class="field" id="f-w"><span>幅</span><input id="g-w" type="number" value="240"></div>'+
      '<div class="field" id="f-h"><span>高さ</span><input id="g-h" type="number" value="64"></div>'+
      '<div class="field" id="f-r"><span>角丸</span><input id="g-r" type="number" value="12"></div>'+
      '<div class="field" id="f-sw"><span>線幅</span><input id="g-sw" type="number" value="2"></div>'+
      '<div class="field" id="f-size"><span>大きさ</span><input id="g-size" type="number" value="96"></div>'+
      '<div class="field" id="f-speed"><span>速さ(秒)</span><input id="g-speed" type="number" step="0.1" value="1.2"></div>'+
      '<div class="field" id="f-count"><span>個数</span><input id="g-count" type="number" value="3"></div>'+
    '</div>'+
    '<div class="row" style="margin-top:12px">'+
      '<div class="field"><span>主色</span><input id="g-fill" type="color" value="#4f8ff7"></div>'+
      '<div class="field" id="f-stroke"><span>線色</span><input id="g-stroke" type="color" value="#1a4a80"></div>'+
      '<div class="field" id="f-c2"><span>差し色</span><input id="g-c2" type="color" value="#e6b450"></div>'+
      '<div class="field" id="f-text"><span>文字</span><input id="g-text" placeholder="決定"></div>'+
      '<div class="field" id="f-tc"><span>文字色</span><input id="g-tc" type="color" value="#ffffff"></div>'+
      '<label class="chk" id="f-sh"><input type="checkbox" id="g-sh"> 影</label>'+
      '<label class="chk" id="f-gr"><input type="checkbox" id="g-gr"> 立体感</label>'+
    '</div>'+
    '<div class="row" style="margin-top:18px;align-items:stretch">'+
      '<div id="g-prev" style="flex:1;min-width:280px;min-height:170px;display:grid;place-items:center;border:1px solid var(--line);border-radius:14px;background:repeating-conic-gradient(rgba(255,255,255,.045) 0% 25%, transparent 0% 50%) 50%/18px 18px"></div>'+
      '<div class="field" style="flex:1"><span>表示名</span><input id="g-name" placeholder="決定ボタン（青）">'+
        '<span style="margin-top:10px">タグ</span><input id="g-tags" placeholder="rounded,filled">'+
        '<div class="row" style="margin-top:14px"><button class="btn pri" onclick="genAdopt()">作って台帳に入れる</button></div>'+
        '<div class="hint" id="g-msg" style="margin-top:10px"></div></div>'+
    '</div></div>';
  $$('#view input,#view select').forEach(e=>e.addEventListener('input',genPrev));
  genPrev();
}
const isAnim=()=>ANIM.includes($('#g-t').value);
function genParams(){
  const f=$('#g-fill').value;
  if(isAnim())return {size:+$('#g-size').value,speed:+$('#g-speed').value,thickness:+$('#g-sw').value,
    count:+$('#g-count').value,color:f,color2:$('#g-c2').value,width:+$('#g-w').value,height:+$('#g-h').value,radius:+$('#g-r').value};
  return {width:+$('#g-w').value,height:+$('#g-h').value,radius:+$('#g-r').value,stroke_width:+$('#g-sw').value,
    fill:f,stroke:$('#g-stroke').value,text:$('#g-text').value,text_color:$('#g-tc').value,
    shadow:$('#g-sh').checked,gradient:$('#g-gr').checked};
}
async function genPrev(){
  const a=isAnim(), t=$('#g-t').value, shine=t==='shine';
  const show=(id,on)=>{const n=$(id); if(n)n.classList.toggle('hidden',!on);};
  show('#f-size',a); show('#f-speed',a); show('#f-count',a); show('#f-c2',a);
  show('#f-stroke',!a); show('#f-text',!a); show('#f-tc',!a); show('#f-sh',!a); show('#f-gr',!a);
  show('#f-w',!a||shine); show('#f-h',!a||shine); show('#f-r',!a||shine);
  const j=await post('/api/ui/preview',{type:t,params:genParams()});
  if(j.ok)$('#g-prev').innerHTML=j.svg;
}
async function genAdopt(){
  const t=$('#g-t').value;
  $('#g-msg').innerHTML=spinner('作っています');
  const j=await post('/api/assets/generate',{type:t,params:genParams(),
    opts:{display_name:$('#g-name').value||t,tags:$('#g-tags').value.split(',').map(s=>s.trim()).filter(Boolean),slug:t}});
  if(!j.ok){ $('#g-msg').innerHTML='<span style="color:var(--bad)">'+esc(j.error)+'</span>'; play('ng'); return; }
  $('#g-msg').innerHTML='<span style="color:var(--ok)">台帳に入りました → '+esc(j.asset.scene_category)+'</span>';
  toast('作りました: '+j.asset.display_name); refreshCounts();
}

/* ── 図鑑 ───────────── */
function vLibrary(v){
  const cats=(CATS[KIND]||[]).map(x=>'<option>'+x+'</option>').join('');
  v.innerHTML=head('LIBRARY','図鑑','持っているものを、ぜんぶ')+
    '<div class="card rise"><div class="row" style="margin-bottom:12px">'+kindBar()+'</div>'+
    '<div class="row"><select id="f-cat"><option value="">すべての分類</option>'+cats+'</select>'+
      '<select id="f-ap"><option value="">承認: すべて</option><option>approved</option><option>needs_review</option></select>'+
      '<select id="f-lic"><option value="">権利: すべて</option><option>public_domain</option><option>commercial_ok</option><option>credit_required</option><option>free_with_conditions</option><option>needs_review</option></select>'+
      '<input id="f-q" placeholder="名前・タグで絞る" style="flex:1;min-width:160px">'+
      '<button class="btn pri" onclick="loadLib()">絞る</button><span class="hint" id="l-info"></span></div></div>'+
    '<div class="grid" id="l-grid"></div>';
  ['#f-cat','#f-ap','#f-lic'].forEach(s=>$(s).onchange=loadLib);
  $('#f-q').onkeydown=e=>{if(e.key==='Enter')loadLib();};
  if(PENDING_LIB_Q){ $('#f-q').value=PENDING_LIB_Q; PENDING_LIB_Q=''; } // 捜査から「図鑑で見る」で来た語
  loadLib();
}
async function loadLib(){
  const p=new URLSearchParams({kind:KIND});
  const m={category:'#f-cat',approval_status:'#f-ap',license_status:'#f-lic',q:'#f-q'};
  for(const k in m){const val=$(m[k]).value; if(val)p.set(k,val);}
  $('#l-info').innerHTML=spinner('探しています');
  const j=await api('/api/assets/search?'+p.toString());
  const list=j.assets||[];
  $('#l-info').textContent=list.length+' 件';
  const g=$('#l-grid'); g.innerHTML='';
  if(!list.length){ g.innerHTML='<div class="empty" style="grid-column:1/-1">'+ico('empty')+'<div>まだ何もありません。<br>「捜査」で探すか、「パック」から取り込んでください。</div></div>'; return; }
  list.slice(0,240).forEach((m2,i)=>{
    const t=el('<div class="tile" style="animation-delay:'+Math.min(i*18,420)+'ms">'+media(m2)+
      '<div class="body"><div class="t" title="'+esc(m2.display_name)+'">'+esc(m2.display_name)+'</div>'+
      '<div class="meta">'+lpill(m2)+'<span class="pill">'+esc(m2.scene_category)+'</span></div></div></div>');
    const clickable=t.querySelector('.media');
    if(clickable)clickable.style.cursor='pointer';
    if(clickable)clickable.onclick=()=>detail(m2.asset_id);
    t.querySelector('.t').style.cursor='pointer';
    t.querySelector('.t').onclick=()=>detail(m2.asset_id);
    g.append(t);
  });
}
async function detail(id){
  const j=await api('/api/assets/'+encodeURIComponent(id)); if(!j.ok)return toast('取得できません','bad');
  const m=j.asset, mk=m.kind||'image', cats=(CATS[mk]||[]).map(x=>'<option'+(x===m.scene_category?' selected':'')+'>'+x+'</option>').join('');
  const visual=(mk==='image'||mk==='motion');
  const cb=(k,l)=>'<label class="chk"><input type="checkbox" data-k="'+k+'"'+(m[k]?' checked':'')+'> '+l+'</label>';
  const s=el('<div class="sheet"><div class="box">'+
    '<div class="row" style="justify-content:space-between;align-items:flex-start">'+
      '<div><h2 style="margin:0;font-size:20px">'+esc(m.display_name)+'</h2>'+
      '<div class="hint">'+esc(mk)+' ／ '+esc(m.asset_id)+(m.duration?' ／ '+m.duration+'秒':'')+'</div></div>'+
      '<button class="icobtn" id="d-x">✕</button></div>'+
    '<div style="margin:14px 0">'+media(m,true)+'</div>'+
    '<div class="two">'+
      '<div class="field"><span>表示名</span><input data-k="display_name" value="'+esc(m.display_name)+'"></div>'+
      '<div class="field"><span>分類</span><select data-k="scene_category">'+cats+'</select></div>'+
      '<div class="field"><span>タグ</span><input data-k="tags" value="'+esc((m.tags||[]).join(','))+'"></div>'+
      '<div class="field"><span>作者</span><input data-k="author" value="'+esc(m.author||'')+'"></div>'+
      '<div class="field"><span>ライセンス</span><input data-k="license" value="'+esc(m.license||'')+'"></div>'+
      '<div class="field"><span>出典URL</span><input data-k="source_url" value="'+esc(m.source_url||'')+'"></div>'+
    '</div>'+
    '<div class="row" style="margin-top:12px">'+cb('commercial_use','商用可')+cb('credit_required','クレジット要')+
      (visual?cb('people_checked','人物確認済')+cb('logo_checked','ロゴ確認済')+cb('watermark_checked','透かし確認済'):'')+'</div>'+
    (visual?'':'<div class="hint" style="margin-top:8px">この種別では人物・ロゴ・透かしの確認は承認条件になりません</div>')+
    '<div class="row" style="margin-top:18px"><button class="btn pri" id="d-s">保存</button>'+
      '<span class="pill '+(m.approval_status==='approved'?'ok':'warn')+'">'+m.approval_status+'</span>'+
      '<button class="btn dan" id="d-d" style="margin-left:auto">削除</button></div>'+
    '<div class="hint" id="d-m" style="margin-top:10px"></div></div></div>');
  s.querySelector('#d-x').onclick=()=>s.remove();
  s.onclick=e=>{if(e.target===s)s.remove();};
  const collect=()=>{const o={};s.querySelectorAll('[data-k]').forEach(e=>o[e.dataset.k]=e.type==='checkbox'?e.checked:e.value);return o;};
  s.querySelector('#d-s').onclick=async()=>{const r=await post('/api/assets/'+encodeURIComponent(id)+'/update',collect());
    if(r.ok){toast('保存しました');s.remove();loadLib();}else{s.querySelector('#d-m').textContent=r.error;play('ng');}};
  s.querySelector('#d-d').onclick=async()=>{ if(!confirm('この素材を完全に削除しますか？'))return;
    const r=await post('/api/assets/'+encodeURIComponent(id)+'/delete',{});
    if(r.ok){toast('削除しました');s.remove();loadLib();refreshCounts();} };
  $('#sheets').append(s);
}

/* ── 書き出し ───────────── */
function vExport(v){
  v.innerHTML=head('EXPORT','書き出し','使う場所へ、出典ごと')+
    '<div class="card rise"><div class="row" style="margin-bottom:12px">'+kindBar()+'</div>'+
    '<div class="hint" style="margin-bottom:14px">承認済みの素材だけを書き出せます。<b>承認は「手元の作業に使える」印で、公開してよい印ではありません。</b>'+
      '公開先を選ぶと、公開先ごとに、再配布の可否・提供元の決まりの札・素材のライセンスを見ます。拡張子は中身に合わせて出ます（.jpg / .mp4 / .mp3 / .svg）。'+
      '書き出し先の credits.md には、作者クレジットに加えて<b>提供元の表示義務</b>も自動で入ります。</div>'+
    '<div class="field" style="margin-bottom:12px"><span>素材</span><select id="e-a"></select></div>'+
    '<div class="row"><div class="field"><span>プロジェクト</span><select id="e-p">'+
        ['conversation_app','interview_app','game_project','custom'].map(x=>'<option>'+x+'</option>').join('')+'</select></div>'+
      '<div class="field" style="flex:1"><span>出力先（絶対パス可）</span><input id="e-d" value="backgrounds"></div>'+
      '<label class="chk" style="align-self:end"><input type="checkbox" id="e-c" checked> credits を書く</label></div>'+
    '<div class="row" style="margin-top:12px"><div class="field"><span>公開先</span><select id="e-dst">'+
        '<option value="personal">手元で使うだけ（公開・配布しない）</option>'+
        '<option value="work">作品の一部として公開・配布する</option>'+
        '<option value="standalone">素材のファイルのまま配る・素材集にする</option></select></div>'+
      '<div class="field"><span>商用の利用</span><select id="e-com"><option value="">未指定</option><option value="no">いいえ</option><option value="yes">はい</option></select></div>'+
      '<button class="btn pri" style="align-self:end" onclick="doExport()">書き出す</button></div>'+
    '<div class="two" style="margin-top:12px"><div class="field"><span>確かめた人（確かめていない事があった時だけ）</span><input id="e-by"></div>'+
      '<div class="field"><span>何を見て確かめたか</span><input id="e-bs"></div></div>'+
    '<div class="hint" id="e-m" style="margin-top:12px"></div></div>';
  $('#e-d').value={image:'backgrounds',motion:'motion',audio:'audio',ui:'ui'}[KIND];
  loadExport();
}
async function loadExport(){
  const j=await api('/api/assets/search?approval_status=approved&kind='+KIND);
  const a=j.assets||[];
  $('#e-a').innerHTML=a.length?a.map(m=>'<option value="'+m.asset_id+'">'+esc(m.display_name)+' — '+m.scene_category+'</option>').join('')
    :'<option value="">承認済みの素材がありません</option>';
}
async function doExport(){
  const id=$('#e-a').value; if(!id)return toast('書き出せる素材がありません','bad');
  $('#e-m').innerHTML=spinner('書き出しています');
  const com=$('#e-com').value, by=$('#e-by').value.trim(), bs=$('#e-bs').value.trim();
  const body={target_project:$('#e-p').value,target_dir:$('#e-d').value.trim(),include_credit:$('#e-c').checked,destination:$('#e-dst').value};
  if(com)body.commercial=(com==='yes');
  if(by||bs)body.confirm={by:by,basis:bs,role:'human'};
  const j=await post('/api/assets/'+encodeURIComponent(id)+'/export',body);
  if(!j.ok){
    const g=j.gate||{};
    $('#e-m').innerHTML='<span style="color:var(--bad)">書き出していません：'+esc(j.error)+'</span>'+
      (g.unconfirmed?'<br>'+g.unconfirmed.map(x=>'・〔'+esc(x.who)+'〕'+esc(x.what)+' → '+esc(x.how)).join('<br>')+
        '<br>確かめたら、「確かめた人」と「何を見て確かめたか」を書いて、もう一度「書き出す」。':'');
    play('ng');return;}
  $('#e-m').innerHTML='<span style="color:var(--ok)">書き出しました</span><br><code>'+esc(j.export.exported_path)+'</code>';
  toast('書き出しました');
}

/* ── パック ───────────── */
async function vPacks(v){
  v.innerHTML=head('PACKS','パック','まとめて手に入れる')+'<div id="p-list">'+spinner('一覧を読んでいます')+'</div>';
  const j=await api('/api/packs');
  const done=(j.packs||[]).filter(p=>p.imported>0).length;
  const h=$('#p-list'); h.innerHTML='<div class="card rise" style="margin-bottom:16px"><div class="hint">'+
    '検索の口を持たない提供元から、<b>権利がはっきりしたパックだけ</b>をまとめて取り込みます。すべて <span class="pill ok">CC0</span> ＝ '+
    'クレジット不要・商用可・再配布可。APIキーは要りません。出典は1点ずつ台帳に残ります。<br>'+
    (j.packs||[]).length+' パック中 <b style="color:var(--ink)">'+done+'</b> パック取り込み済み。</div></div>'+
    '<div class="list" id="p-items"></div>';
  const items=$('#p-items');
  (j.packs||[]).forEach((p,i)=>{
    const c=el('<div class="card rise" style="animation-delay:'+Math.min(i*40,400)+'ms">'+
      '<div class="row" style="justify-content:space-between"><b style="font-size:15px">'+esc(p.label)+'</b>'+
        (p.imported?'<span class="pill ok">取り込み済み '+p.imported+'点</span>':'<span class="pill">未取り込み</span>')+'</div>'+
      '<div class="hint" style="margin:8px 0">'+esc(p.about)+'</div>'+
      '<div class="row"><span class="pill acc">'+KLABEL[p.kind]+'</span><span class="pill">'+esc(p.category)+'</span>'+
        '<span class="pill ok">CC0</span>'+
        '<button class="btn gho" style="margin-left:auto" data-a="page">配布ページ</button>'+
        '<button class="btn pri" data-a="go">'+(p.imported?'取り込み直す':'取り込む')+'</button></div>'+
      '<div class="hint" data-f="m" style="margin-top:10px"></div></div>');
    c.querySelector('[data-a="page"]').onclick=()=>window.open(p.page,'_blank');
    c.querySelector('[data-a="go"]').onclick=async()=>{
      const b=c.querySelector('[data-a="go"]'); b.disabled=true;
      c.querySelector('[data-f="m"]').innerHTML=spinner('取得して展開しています（数十MBのことがあります）');
      const r=await post('/api/packs/import',{id:p.id});
      b.disabled=false;
      if(!r.ok){c.querySelector('[data-f="m"]').innerHTML='<span style="color:var(--bad)">'+esc(r.error)+'</span>';play('ng');return;}
      c.querySelector('[data-f="m"]').innerHTML='<span style="color:var(--ok)">'+r.result.zipMB+'MB を取得 → '+r.result.imported+'点を取り込みました</span>';
      toast(p.label+' を取り込みました（'+r.result.imported+'点）'); refreshCounts(); setTimeout(()=>go('packs'),1400);
    };
    items.append(c);
  });
}

/* ── キー ───────────── */
async function vKeys(v){
  v.innerHTML=head('KEYS','キー','要るものだけ、無料で')+'<div id="k-list">'+spinner('状態を確認しています')+'</div>';
  const j=await api('/api/keys');
  const need=(j.keys||[]).filter(k=>!k.optional), opt=(j.keys||[]).filter(k=>k.optional);
  const filled=need.filter(k=>k.filled).length;
  const h=$('#k-list');
  h.innerHTML='<div class="card rise" style="margin-bottom:16px"><div class="hint">'+
    'キーを入れると使える素材が増えます。<b>すべて無料</b>で、貼って保存すると実際に繋がるか確認し、再起動なしで有効になります。値は画面に出しません。<br>'+
    '必要なキー <b style="color:var(--ink)">'+filled+' / '+need.length+'</b> 件 入力済み。</div></div><div class="list" id="k-items"></div>';
  const items=$('#k-items');
  [...need,...opt].forEach(k=>items.append(keyCard(k)));
  const groups=new Set((j.keys||[]).map(k=>k.group).filter(Boolean));
  const rest=(j.limits||[]).filter(l=>!groups.has(l.group));
  if(rest.length){
    items.append(el('<div class="hint" style="margin:22px 0 10px">キー不要で使えるもの（上限はアプリが自動で守ります）</div>'));
    rest.forEach(l=>items.append(el('<div class="card"><div class="row" style="justify-content:space-between">'+
      '<b style="font-size:15px">'+esc(l.label)+'</b><span class="pill ok">キー不要</span></div>'+
      '<div class="row" style="margin-top:8px">'+rateBar(l)+'</div>'+
      (l.note?'<div class="hint" style="margin-top:8px">'+esc(l.note)+'</div>':'')+'</div>')));
  }
}
function rateBar(r){
  if(!r||!r.windows||!r.windows.length)return '<span class="pill ok">実質制限なし</span>';
  return r.windows.map(w=>{const ratio=w.max?w.used/w.max:0;
    const c=w.remaining<=0?'bad':(ratio>=.8?'warn':'ok');
    return '<span class="pill '+c+'">'+w.label+' 残り '+w.remaining+'</span>';}).join('');
}
function keyCard(k){
  const c=el('<div class="card">'+
    '<div class="row" style="justify-content:space-between"><b style="font-size:15px">'+esc(k.label)+'</b>'+
      (k.filled?'<span class="pill ok">入力済み '+k.length+'文字</span>':(k.optional?'<span class="pill">任意</span>':'<span class="pill warn">未入力</span>'))+'</div>'+
    '<div class="hint" style="margin:8px 0">'+esc(k.unlocks)+'</div>'+
    '<div class="row">'+(k.rate?rateBar(k.rate):'')+'<span class="pill">'+esc(k.cost)+'</span></div>'+
    (k.obligation?'<div class="hint" style="margin-top:8px">公開時の表示義務: '+esc(k.obligation)+'</div>':'')+
    (k.note?'<div class="hint" style="margin-top:6px;color:var(--warn)">'+esc(k.note)+'</div>':'')+
    '<div class="row" style="margin-top:12px"><button class="btn gho" data-a="open">発行ページを開く</button>'+
      '<input data-f="v" type="password" placeholder="'+(k.filled?'新しいキーで上書き':'ここに貼る')+'" style="flex:1;min-width:200px">'+
      '<button class="btn pri" data-a="save">保存して確認</button>'+
      (k.filled?'<button class="btn dan" data-a="clr">消す</button>':'')+'</div>'+
    '<div class="hint" data-f="m" style="margin-top:10px"></div></div>');
  const m=c.querySelector('[data-f="m"]'), inp=c.querySelector('[data-f="v"]');
  c.querySelector('[data-a="open"]').onclick=()=>window.open(k.issueUrl,'_blank');
  c.querySelector('[data-a="save"]').onclick=async()=>{
    if(!inp.value.trim())return toast('キーを貼ってください','bad');
    m.innerHTML=spinner('保存して接続を確かめています');
    const j=await post('/api/keys',{env:k.env,value:inp.value.trim()});
    if(!j.ok){m.innerHTML='<span style="color:var(--bad)">'+esc(j.error)+'</span>';play('ng');return;}
    inp.value=''; const vf=j.verified;
    m.innerHTML=vf&&vf.ok?'<span style="color:var(--ok)">つながりました — '+esc(vf.message)+'</span>'
      :'<span style="color:var(--bad)">保存しましたが繋がりません — '+esc(vf?vf.message:'')+'</span>';
    toast(vf&&vf.ok?'キーが有効になりました':'保存しました'); setTimeout(()=>go('keys'),1600);
  };
  const clr=c.querySelector('[data-a="clr"]');
  if(clr)clr.onclick=async()=>{ if(!confirm(k.label+' のキーを消しますか？'))return;
    await post('/api/keys',{env:k.env,value:'',verify:false}); toast('消しました'); go('keys'); };
  return c;
}
</script>`;

export const PAGE = SHELL + SCRIPT;
