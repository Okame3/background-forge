// cli.js — BackgroundForge エンジンのCLI駆動。
//   node cli.js search <source> "<query>" [--per 12] [--page 2] [--length medium]  (楽曲だけ=medium/long)
//   node cli.js adopt  <source> "<query>" --pick <n> --category outdoor/residential_street --tags night,quiet [--name "夜の住宅街"]
//   node cli.js policy [source]
//   node cli.js list
//   node cli.js rebuild
import { searchSource } from "./src/sources/index.js";
import { POLICIES, policyFor, judgeUse, USES } from "./src/policies/index.js";
import { adopt, adoptGenerated, reject } from "./src/ingest.js";
import { allMeta, rebuildIndex, rebuildCredits } from "./src/catalog.js";
import { exportAsset, ExportBlocked } from "./src/store.js";
import { dbAvailable } from "./src/db.js";
import { ensureTree, ROOT } from "./src/paths.js";

const args = process.argv.slice(2);
const cmd = args[0];

function flag(name, def) {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : def;
}

// 人が自分で操作している、という申告（--human）。無ければ、AI エージェントが呼んでいる物として扱う。
const actor = () => (args.includes("--human") ? "human" : "agent");
// 確認の記録（--confirm-by 誰が --confirm-basis 何を根拠に [--confirm-role human]）。
function confirmFlag() {
  const by = flag("confirm-by", ""), basis = flag("confirm-basis", "");
  if (!by && !basis) return null;
  return { by, basis, role: flag("confirm-role", "agent") === "human" ? "human" : "agent" };
}
function printBlocked(g) {
  console.log(`書き出していません（${g.mode}）: ${g.reason}`);
  for (const x of g.unconfirmed || []) console.log(`  ・未確認〔${x.who}〕${x.what} → ${x.how}`);
  if (g.how_to_proceed) console.log(`  ${g.how_to_proceed}`);
}

function positionals() {
  const out = [];
  for (let i = 1; i < args.length; i++) {
    if (args[i].startsWith("--")) {
      // 値ありフラグ（--per 12）は次を飛ばす。値なしフラグ（--credit）は飛ばさない
      if (args[i + 1] && !args[i + 1].startsWith("--")) i++;
      continue;
    }
    out.push(args[i]);
  }
  return out;
}

async function main() {
  ensureTree();
  if (cmd === "search") {
    const [source, query] = positionals();
    const r = await searchSource(source, query, { perPage: Number(flag("per", 12)), page: Number(flag("page", 1)), length: flag("length", ""), actor: actor() });
    console.log(`[${source}] "${query}" -> "${r.usedQuery}"  ${r.results.length}件` +
      (r.total != null ? `（全${r.total}件中 ページ${r.page}）` : `（ページ${r.page}）`) +
      (r.hasMore ? `  ※続きあり: --page ${r.page + 1}` : ""));
    if (r.policy && r.policy.store !== "allowed") console.log(`  ※決まりの札: 保存=${r.policy.store}（node cli.js policy ${source} で札を確かめてください）`);
    r.results.forEach((c, i) => {
      console.log(`  #${i}  ${c.source_asset_id}  ${c.width || "?"}x${c.height || "?"}  ${c.license_raw}  by ${c.author || "?"}`);
      console.log(`       ${c.title?.slice(0, 60) || ""}`);
      console.log(`       ${c.source_url}`);
    });
    return;
  }
  if (cmd === "adopt") {
    const [source, query] = positionals();
    const r = await searchSource(source, query, { perPage: Number(flag("per", 12)), page: Number(flag("page", 1)), length: flag("length", ""), actor: actor() });
    // --id <source_asset_id> があれば ID で特定（検索順のズレに強い）。無ければ --pick <n>
    const wantId = flag("id", null);
    let c;
    if (wantId) {
      c = r.results.find((x) => String(x.source_asset_id) === String(wantId));
      if (!c) throw new Error(`id=${wantId} が検索結果に無い（${r.results.length}件。--per を増やして再試行を）`);
    } else {
      const pick = Number(flag("pick", 0));
      c = r.results[pick];
      if (!c) throw new Error(`#${pick} が検索結果に無い（${r.results.length}件）`);
    }
    const meta = await adopt(c, {
      kind: flag("kind", c.kind || "image"),
      category: flag("category", ""),
      tags: (flag("tags", "") || "").split(",").map((s) => s.trim()).filter(Boolean),
      display_name: flag("name", c.title),
      notes: flag("notes", ""),
      actor: actor(), via: "cli", confirm: confirmFlag(),
    });
    if (meta.stored === false) {
      console.log(`保存しません（${meta.mode}）: ${meta.reason}`);
      for (const x of meta.unconfirmed || []) console.log(`  ・未確認〔${x.who}〕${x.what} → ${x.how}`);
      if (meta.unconfirmed) console.log(`  確かめたら: --confirm-by <誰が> --confirm-basis "<何を見て確かめたか>"（人が確かめた時は --confirm-role human）を付けて、もう一度。`);
      if (meta.url) console.log(`  そのまま使う URL: ${meta.url}`);
      console.log(`  出典ページ: ${meta.source_url}`);
      console.log(`  クレジット: ${meta.credit_text}`);
      if (meta.platform_notice) console.log(`  表示義務: ${meta.platform_notice.notice}`);
      return;
    }
    console.log(`採用: ${meta.asset_id}`);
    console.log(`  kind:   ${meta.kind}${meta.duration ? `  ${meta.duration}秒` : ""}`);
    console.log(`  ready:  ${meta.ready_path}`);
    console.log(`  thumb:  ${meta.thumb_path || "(なし)"}`);
    console.log(`  license: ${meta.license} / ${meta.license_status}  商用:${meta.commercial_use}  クレジット要:${meta.credit_required}`);
    console.log(`  approval: ${meta.approval_status}${meta.approved_by ? " by " + meta.approved_by : ""}`);
    return;
  }
  if (cmd === "reject") {
    const [source, query] = positionals();
    const pick = Number(flag("pick", 0));
    const r = await searchSource(source, query, { perPage: Number(flag("per", 12)), page: Number(flag("page", 1)), length: flag("length", ""), actor: actor() });
    const c = r.results[pick];
    if (!c) throw new Error("対象なし");
    reject(c, flag("reason", "manual"));
    console.log(`不採用記録: ${c.source}/${c.source_asset_id}`);
    return;
  }
  if (cmd === "export") {
    // node cli.js export <asset_id または一意な部分文字列> --to <出力先(絶対パス推奨)> [--name 出力名] [--credit|--no-credit] [--project 名]
    const [idArg] = positionals();
    if (!idArg) throw new Error("asset_id（または一意な部分文字列）を指定してください");
    const metas = allMeta();
    let hits = metas.filter((m) => m.asset_id === idArg);
    if (!hits.length) hits = metas.filter((m) => m.asset_id.includes(idArg));
    if (!hits.length) throw new Error(`該当素材なし: ${idArg}`);
    if (hits.length > 1) throw new Error(`曖昧（${hits.length}件一致）。もう少し長く指定を:\n` + hits.slice(0, 8).map((m) => "  " + m.asset_id).join("\n"));
    const to = flag("to", null);
    if (!to) throw new Error("--to <出力先ディレクトリ> を指定してください");
    let credit; // 未指定=既定（required/recommended のみ追記）
    if (args.includes("--credit")) credit = true;
    if (args.includes("--no-credit")) credit = false;
    const com = flag("commercial", null);
    let rec;
    try {
      rec = exportAsset(hits[0].asset_id, {
        target_project: flag("project", "custom"),
        target_dir: to,
        include_credit: credit,
        out_name: flag("name", null),
        destination: flag("destination", ""),
        commercial: com === "yes" || com === "true" ? true : com === "no" || com === "false" ? false : undefined,
        confirm: confirmFlag(), via: "cli",
      });
    } catch (e) {
      if (e instanceof ExportBlocked) { printBlocked(e.gate); process.exitCode = 2; return; }
      throw e;
    }
    console.log(`書き出し: ${rec.exported_path}`);
    console.log(`  公開先: ${rec.destination}（${rec.gate_mode}）`);
    for (const c of rec.cautions || []) console.log(`  注: ${c}`);
    console.log(`  credit追記: ${rec.include_credit !== false ? "規定どおり（required/recommended時 or --credit時）" : "なし"}`);
    return;
  }
  if (cmd === "generate") {
    // node cli.js generate <button|frame|panel|divider> --text 決定 --width 240 --height 64 --fill #2b6cb0 ...
    const [type] = positionals();
    if (!type) throw new Error("種類を指定してください（button|frame|panel|divider）");
    const num = (n) => (flag(n, null) == null ? undefined : Number(flag(n)));
    const params = {
      width: num("width"), height: num("height"), radius: num("radius"), stroke_width: num("stroke-width"),
      fill: flag("fill", undefined), stroke: flag("stroke", undefined), text: flag("text", undefined),
      text_color: flag("text-color", undefined), font_size: num("font-size"),
      shadow: args.includes("--shadow"), gradient: args.includes("--gradient"),
    };
    for (const k of Object.keys(params)) if (params[k] === undefined) delete params[k];
    const meta = await adoptGenerated(type, params, {
      display_name: flag("name", `${type}`),
      tags: (flag("tags", "") || "").split(",").map((s) => s.trim()).filter(Boolean),
      category: flag("category", ""), slug: type,
    });
    console.log(`生成して採用: ${meta.asset_id}`);
    console.log(`  category: ${meta.scene_category}`);
    console.log(`  ready:    ${meta.ready_path}`);
    return;
  }
  if (cmd === "pack") {
    // node cli.js pack list / node cli.js pack <id>
    const { PACKS, importPack } = await import("./src/packs.js");
    const [arg] = positionals();
    if (!arg || arg === "list") {
      console.log(`取り込めるCC0パック（${PACKS.length}件）`);
      for (const p of PACKS) console.log(`  ${p.id.padEnd(26)} ${p.kind.padEnd(6)} ${p.category.padEnd(18)} ${p.about}`);
      console.log(`\n取り込み: node cli.js pack <id>`);
      return;
    }
    let last = "";
    const r = await importPack(arg, {
      limit: Number(flag("limit", 0)),
      onProgress: (p) => { if (p.phase !== last) { process.stdout.write(`\n  [${p.phase}] ${p.name || ""}`); last = p.phase; } },
    });
    console.log(`\n${r.label}: ${r.zipMB}MB → 取込${r.imported} / 既存${r.skipped} / 失敗${r.failed}`);
    if (r.errors.length) console.log("  " + r.errors.join("\n  "));
    return;
  }
  if (cmd === "policy") {
    // node cli.js policy          全部の札の一覧
    // node cli.js policy <source> その取り込み元の札（JSON）
    const [src] = positionals();
    if (src) {
      const p = policyFor(src);
      if (!p) throw new Error(`この取り込み元の札はありません: ${src}`);
      console.log(JSON.stringify(p, null, 2));
      return;
    }
    console.log(`決まりの札（${POLICIES.length}件）  保存 / 許しの型 / 再配布 / 確かめた日`);
    for (const p of POLICIES) console.log(`  ${p.id.padEnd(22)} ${String(p.store.value).padEnd(10)} ${p.license_style.value.padEnd(24)} ${String(p.redistribution.value).padEnd(28)} ${p.checked_on}`);
    return;
  }
  if (cmd === "can") {
    // node cli.js can <source> <use> [--license by-nd-4.0] [--method human|program|generative_ai] [--acquisition manual|api|agent]
    //                 [--destination personal|work|standalone] [--commercial yes|no]   この元の素材を、この用途で使ってよいか（根拠つき）
    const [src, use] = positionals();
    if (!src || !use) throw new Error(`使い方: node cli.js can <source> <use>   use = ${USES.join(" | ")}`);
    const com = flag("commercial", null);
    console.log(JSON.stringify(judgeUse(src, use, {
      license: flag("license", ""), method: flag("method", ""), acquisition: flag("acquisition", ""), destination: flag("destination", ""),
      commercial: com === "yes" || com === "true" ? true : com === "no" || com === "false" ? false : undefined,
    }), null, 2));
    return;
  }
  if (cmd === "list") {
    const metas = allMeta();
    const kf = flag("kind", null);
    const list = kf ? metas.filter((m) => (m.kind || "image") === kf) : metas;
    console.log(`素材 ${list.length}件${kf ? `（kind=${kf}）` : ""} (SQLite:${dbAvailable() ? "有" : "無"})  root=${ROOT}`);
    for (const m of list) console.log(`  ${(m.kind || "image").padEnd(7)} ${m.approval_status.padEnd(12)} ${m.scene_category.padEnd(28)} ${m.asset_id}`);
    return;
  }
  if (cmd === "rebuild") {
    const n = rebuildIndex(); rebuildCredits();
    console.log(`index/credits 再生成: ${n}件`);
    return;
  }
  console.log(`BackgroundForge エンジン
使い方:
  node cli.js search <source> "<query>" [--per 12] [--page 2] [--length medium]  (楽曲だけ=medium/long)
  node cli.js adopt  <source> "<query>" (--pick <n> | --id <source_asset_id>) [--kind <種別>] --category <cat> --tags a,b [--name "表示名"]
  node cli.js reject <source> "<query>" --pick <n> --reason "理由"
  node cli.js pack list                     取り込めるCC0パック一覧
  node cli.js pack <id> [--limit N]         パックを取り込む（例: kenney-particles）
  node cli.js generate <button|frame|panel|divider> [--text 決定 --width 240 --height 64 --radius 12 --fill #2b6cb0 --stroke #1a4a80 --shadow --gradient --name "表示名"]
  node cli.js export <asset_id|一意な部分文字列> --to <出力先dir> --destination <personal|work|standalone> [--commercial yes|no]
                     [--name 出力名] [--credit|--no-credit] [--project 名]
                     [--confirm-by <誰が> --confirm-basis "<何を見て確かめたか>" [--confirm-role human]]
                                            公開先（destination）は必ず要る。personal＝手元だけ / work＝作品の一部として公開 / standalone＝素材のまま配る
  node cli.js policy [source]               決まりの札（保存してよいか・許しの型・クレジット・再配布…）
  node cli.js can <source> <use> [--license <字>] [--method human|program|generative_ai] [--acquisition manual|api|agent]
                 [--destination personal|work|standalone] [--commercial yes|no]
                                            その元の素材を、その用途で使ってよいか（根拠つき。進めてよいのは ok_to_proceed が true の時だけ）
                                            use = use_as_is | combine | edit_basic | transform | ai_training | redistribute_raw
  --human                                   人が自分で操作している、という申告（search / adopt）。無ければ AI エージェントの呼び出しとして扱い、
                                            エージェントからの自動の取得が保留の元（unsplash）は、検索も取り込みもしない
  node cli.js list [--kind <種別>]
  node cli.js rebuild

種別(kind): image=背景画像 / motion=GIF・動画 / audio=BGM・効果音・環境音 / ui=フレーム・ボタン・アイコン
source:
  image  : openverse（確認の記録が要る） | pexels | pixabay | wikimedia | unsplash（リンクのみ・--human の時だけ）
  motion : pexels_video | pixabay_video | giphy（見るだけ）
  audio  : openverse_audio | freesound
  ui     : lucide | bootstrap_icons   （+ generate コマンドで自作）
キー不要: openverse / openverse_audio / wikimedia / lucide / bootstrap_icons
保存してよいかは取り込み元ごとの札で決まります（node cli.js policy）。`);
}

main().catch((e) => { console.error("ERROR:", e.message); process.exit(1); });
