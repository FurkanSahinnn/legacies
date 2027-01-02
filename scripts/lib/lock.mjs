import fs from 'node:fs';
import path from 'node:path';
import { ensureDir, exists, mtimeMs, readJson, readText } from './util.mjs';

// A lock file that names the process holding it, so it stops counting as soon as that process ends; a lock
// older than any real run never counts.
const MAX_AGE = 30 * 60 * 1000;
// A lock that cannot be read is one being written right now, unless it stays that way.
const UNREADABLE_GRACE = 10 * 1000;

function processAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    // A container's PID 1 may leave an exited child in the process table. Signal 0
    // still succeeds for it. Keep the lock if procfs is unavailable or restricted.
    if (process.platform === 'linux' && /^State:\s*[ZX]\b/m.test(readText(`/proc/${pid}/status`, ''))) return false;
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
}

function leftBehind(file) {
  const lock = readJson(file, null);
  if (lock) return Date.now() - lock.at >= MAX_AGE || !processAlive(lock.pid);
  const writtenAt = mtimeMs(file);
  return writtenAt > 0 && Date.now() - writtenAt >= UNREADABLE_GRACE;
}

// Created with 'wx', so of two sessions taking the lock at once only one gets it.
export function takeLock(file) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      fs.writeFileSync(file, JSON.stringify({ pid: process.pid, at: Date.now() }), { flag: 'wx' });
      return true;
    } catch (err) {
      if (err.code !== 'EEXIST') return false;
      if (leftBehind(file)) fs.rmSync(file, { force: true });
      else if (exists(file)) return false;
    }
  }
  return false;
}

// Runs `fn`, which reads a shared file and saves it again, while no other session does the same.
export function withLock(file, fn, { waitMs = 10 * 1000 } = {}) {
  ensureDir(path.dirname(file));
  const giveUpAt = Date.now() + waitMs;
  while (!takeLock(file)) {
    if (Date.now() > giveUpAt) throw new Error(`Başka bir oturum bu dosyayı hâlâ güncelliyor; biraz sonra yeniden dene (${file})`);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
  }
  try {
    return fn();
  } finally {
    try {
      fs.rmSync(file, { force: true });
    } catch {
      // Windows may refuse while another session reads it; it stops counting when this process ends.
    }
  }
}
