import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function claudeConfigDir() {
  return process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
}

// A path as it is written, made comparable: absolute, without a trailing slash, in one case on Windows.
// It never touches the disk.
export function writtenPathKey(p) {
  const full = path.resolve(p).replace(/[\\/]+$/, '');
  return process.platform === 'win32' ? full.toLowerCase() : full;
}

// One key per folder, however it is reached: links (macOS keeps its temp folder behind one) and Windows
// short names such as RUNNER~1 are resolved. A path that no longer exists keeps its written form. Only for
// the project at hand: resolving a folder on a network share that is away takes many seconds.
export function pathKey(p) {
  try {
    return writtenPathKey(fs.realpathSync.native(path.resolve(p)));
  } catch {
    return writtenPathKey(p);
  }
}

export function samePath(a, b) {
  if (!a || !b) return false;
  return writtenPathKey(a) === writtenPathKey(b);
}

export function exists(file) {
  try {
    fs.accessSync(file);
    return true;
  } catch {
    return false;
  }
}

export function readText(file, fallback = null) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return fallback;
  }
}

export function readJson(file, fallback = null) {
  const text = readText(file);
  if (text == null) return fallback;
  try {
    // A file that reads as empty may be saved over, and Windows PowerShell 5.1 puts a byte order mark in front.
    return JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    return fallback;
  }
}

export function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

// Temp file + rename, so a reader never sees a half-written file.
export function writeAtomic(file, content) {
  ensureDir(path.dirname(file));
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, content, 'utf8');
  try {
    fs.renameSync(tmp, file);
  } catch (err) {
    fs.rmSync(tmp, { force: true });
    // Windows refuses to rename over a file another process holds open.
    if (!['EPERM', 'EACCES', 'EBUSY'].includes(err.code)) throw err;
    fs.writeFileSync(file, content, 'utf8');
  }
}

export function appendLine(file, line) {
  ensureDir(path.dirname(file));
  fs.appendFileSync(file, line.endsWith('\n') ? line : `${line}\n`, 'utf8');
}

export function mtimeMs(file) {
  try {
    return fs.statSync(file).mtimeMs;
  } catch {
    return 0;
  }
}

const pad = (n) => String(n).padStart(2, '0');

export function dateStamp(date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function localStamp(date = new Date()) {
  return `${dateStamp(date)} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const TR_ASCII = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', Ç: 'c', Ğ: 'g', İ: 'i', Ö: 'o', Ş: 's', Ü: 'u' };

export function foldTurkish(text) {
  return String(text)
    .replace(/[çğıöşüÇĞİÖŞÜ]/g, (ch) => TR_ASCII[ch])
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '');
}

export function slugify(text, max = 60) {
  const slug = foldTurkish(text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug.slice(0, max).replace(/-+$/, '') || 'not';
}

// Cuts at a line boundary when one is close, then appends the marker line.
export function clip(text, max, marker = '…') {
  if (text.length <= max) return text;
  const room = Math.max(0, max - marker.length - 1);
  let cut = text.slice(0, room);
  const nl = cut.lastIndexOf('\n');
  if (nl > room * 0.6) cut = cut.slice(0, nl);
  return `${cut.trimEnd()}\n${marker}`;
}

export function oneLine(text, max = 160) {
  const flat = String(text).replace(/\s+/g, ' ').trim();
  return flat.length <= max ? flat : `${flat.slice(0, max - 1).trimEnd()}…`;
}

export function toPosix(p) {
  return p.split(path.sep).join('/');
}

export function compareVersions(a, b) {
  if (!a || !b) return null;
  const [x, y] = [a, b].map((v) => String(v).split('.').map((n) => parseInt(n, 10) || 0));
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0) ? 1 : -1;
  return 0;
}
