// db.js — SQLite（better-sqlite3）は任意。未インストールでも engine は動く（ファイル真実が正）。
// 入っていれば台帳検索の補助として使う。
import { FILES, ensureTree } from "./paths.js";

let DB = null;
let available = false;

try {
  ensureTree();
  const mod = await import("better-sqlite3");
  const Database = mod.default;
  DB = new Database(FILES.sqlite);
  DB.pragma("journal_mode = WAL");
  DB.exec(`
    CREATE TABLE IF NOT EXISTS assets (
      asset_id TEXT PRIMARY KEY, kind TEXT, display_name TEXT, source TEXT, source_asset_id TEXT,
      source_url TEXT, author TEXT, license TEXT, license_url TEXT, license_status TEXT,
      credit_required INTEGER, credit_recommended INTEGER, commercial_use INTEGER,
      redistribution_allowed INTEGER, downloaded_at TEXT, category TEXT,
      raw_path TEXT, ready_path TEXT, thumb_path TEXT, approval_status TEXT,
      people_detected INTEGER, logo_detected INTEGER, watermark_detected INTEGER,
      people_checked INTEGER, logo_checked INTEGER, watermark_checked INTEGER,
      notes TEXT, created_at TEXT, updated_at TEXT
    );
    CREATE TABLE IF NOT EXISTS asset_tags ( asset_id TEXT, tag TEXT );
    CREATE TABLE IF NOT EXISTS rejected_assets (
      source TEXT, source_asset_id TEXT, source_url TEXT, reason TEXT, rejected_at TEXT
    );
    CREATE TABLE IF NOT EXISTS exports (
      export_id INTEGER PRIMARY KEY AUTOINCREMENT, asset_id TEXT, target_project TEXT,
      target_dir TEXT, exported_path TEXT, include_credit INTEGER, exported_at TEXT
    );
  `);
  available = true;
} catch (e) {
  available = false; // better-sqlite3 未導入時はここに来る。致命ではない。
}

const b = (v) => (v ? 1 : 0);

export const dbAvailable = () => available;

export function upsertAsset(m) {
  if (!available) return;
  DB.prepare(`INSERT OR REPLACE INTO assets
    (asset_id,kind,display_name,source,source_asset_id,source_url,author,license,license_url,license_status,
     credit_required,credit_recommended,commercial_use,redistribution_allowed,downloaded_at,category,
     raw_path,ready_path,thumb_path,approval_status,people_detected,logo_detected,watermark_detected,
     people_checked,logo_checked,watermark_checked,notes,created_at,updated_at)
    VALUES (@asset_id,@kind,@display_name,@source,@source_asset_id,@source_url,@author,@license,@license_url,@license_status,
     @credit_required,@credit_recommended,@commercial_use,@redistribution_allowed,@downloaded_at,@category,
     @raw_path,@ready_path,@thumb_path,@approval_status,@people_detected,@logo_detected,@watermark_detected,
     @people_checked,@logo_checked,@watermark_checked,@notes,@created_at,@updated_at)`).run({
    asset_id: m.asset_id, kind: m.kind || "image", display_name: m.display_name, source: m.source, source_asset_id: m.source_asset_id,
    source_url: m.source_url, author: m.author, license: m.license, license_url: m.license_url, license_status: m.license_status,
    credit_required: b(m.credit_required), credit_recommended: b(m.credit_recommended), commercial_use: b(m.commercial_use),
    redistribution_allowed: b(m.redistribution_allowed), downloaded_at: m.downloaded_at, category: m.scene_category,
    raw_path: m.raw_path, ready_path: m.ready_path, thumb_path: m.thumb_path, approval_status: m.approval_status,
    people_detected: b(m.people_detected), logo_detected: b(m.logo_detected), watermark_detected: b(m.watermark_detected),
    people_checked: b(m.people_checked), logo_checked: b(m.logo_checked), watermark_checked: b(m.watermark_checked),
    notes: m.notes || "", created_at: m.created_at, updated_at: m.updated_at,
  });
  DB.prepare("DELETE FROM asset_tags WHERE asset_id=?").run(m.asset_id);
  const ins = DB.prepare("INSERT INTO asset_tags (asset_id,tag) VALUES (?,?)");
  for (const t of m.tags || []) ins.run(m.asset_id, t);
}

export function recordReject(r) {
  if (!available) return;
  DB.prepare("INSERT INTO rejected_assets (source,source_asset_id,source_url,reason,rejected_at) VALUES (?,?,?,?,?)")
    .run(r.source, r.source_asset_id, r.source_url || "", r.reason || "", new Date().toISOString());
}

export function isRejected(source, sourceAssetId) {
  if (!available) return false;
  return !!DB.prepare("SELECT 1 FROM rejected_assets WHERE source=? AND source_asset_id=? LIMIT 1").get(source, sourceAssetId);
}

export function recordExport(e) {
  if (!available) return;
  DB.prepare("INSERT INTO exports (asset_id,target_project,target_dir,exported_path,include_credit,exported_at) VALUES (?,?,?,?,?,?)")
    .run(e.asset_id, e.target_project, e.target_dir, e.exported_path, b(e.include_credit), new Date().toISOString());
}
