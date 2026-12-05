// zip.js — 依存なしの最小ZIP読み取り（展開のみ）。
// 素材パックの取り込みに使う。書き込みは不要なので読み取りだけ実装する。
// 対応: 無圧縮(0) と deflate(8)。ZIP64 と暗号化は対象外（素材パックでは使われない）。
import zlib from "node:zlib";

const EOCD_SIG = 0x06054b50;
const CEN_SIG = 0x02014b50;
const LOC_SIG = 0x04034b50;

// 末尾から End Of Central Directory を探す（コメントがあると末尾ぴったりに無い）。
function findEocd(buf) {
  const max = Math.min(buf.length, 0xffff + 22);
  for (let i = buf.length - 22; i >= buf.length - max; i--) {
    if (i >= 0 && buf.readUInt32LE(i) === EOCD_SIG) return i;
  }
  throw new Error("ZIPの終端(EOCD)が見つかりません（壊れているか、ZIPではありません）");
}

// エントリ一覧を返す（中身はまだ展開しない）。
export function listEntries(buf) {
  const eocd = findEocd(buf);
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const entries = [];
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== CEN_SIG) break;
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const rawSize = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nameLen);
    entries.push({ name, method, compSize, rawSize, localOffset, isDir: name.endsWith("/") });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

// 1エントリを展開して Buffer で返す。
export function readEntry(buf, entry) {
  const off = entry.localOffset;
  if (buf.readUInt32LE(off) !== LOC_SIG) throw new Error("ローカルヘッダが不正: " + entry.name);
  const nameLen = buf.readUInt16LE(off + 26);
  const extraLen = buf.readUInt16LE(off + 28);
  const start = off + 30 + nameLen + extraLen;
  const data = buf.subarray(start, start + entry.compSize);
  if (entry.method === 0) return Buffer.from(data);
  if (entry.method === 8) return zlib.inflateRawSync(data);
  throw new Error(`未対応の圧縮方式(${entry.method}): ${entry.name}`);
}

// 拡張子で絞ってまとめて展開する。
// onlyDirs を指定すると、そのフォルダに入っているものだけを取り出す
// （同じ素材の別バリエーションを複数フォルダに同梱するパックがあるため）。
export function extractFiles(buf, { exts = [], skipDirs = [], onlyDirs = [] } = {}) {
  const want = exts.map((e) => e.toLowerCase().replace(/^\./, ""));
  return listEntries(buf)
    .filter((e) => !e.isDir)
    .filter((e) => !onlyDirs.length || onlyDirs.some((d) => e.name.toLowerCase().includes(d.toLowerCase() + "/")))
    .filter((e) => !skipDirs.some((d) => e.name.toLowerCase().includes(d.toLowerCase())))
    .filter((e) => {
      const ext = (e.name.split(".").pop() || "").toLowerCase();
      return !want.length || want.includes(ext);
    })
    .map((e) => ({ name: e.name, base: e.name.split("/").pop(), size: e.rawSize, buf: readEntry(buf, e) }));
}
