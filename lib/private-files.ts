// Private files goodboy keeps outside a project and outside its own versioned plugin cache:
// field reports (track J, lib/field-report.ts) and update checkups (track K, lib/checkup.ts).
// A dir must be a real dir of this user that others cannot write; a file is created
// exclusively, never through a link, written whole and synced, or removed again.

import { closeSync, fsyncSync, lstatSync, mkdirSync, openSync, realpathSync, statSync, unlinkSync, writeSync, type Stats } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { readRegularBytes } from './safe-read';

/** Claude Code's config dir: CLAUDE_CONFIG_DIR when set (resolved), else `~/.claude` under
 *  HOME (or the OS home). One rule for every caller (K1a review: three variants differed). */
export function claudeConfigDir(env: NodeJS.ProcessEnv = process.env): string {
  const c = (env.CLAUDE_CONFIG_DIR ?? '').trim();
  if (c !== '') return resolve(c);
  return join((env.HOME ?? '').trim() || homedir(), '.claude');
}

/** A private dir after checkDir, made 0700 when `create`; null when it is missing and not to
 *  be made. */
export function checkedPrivateDir(dir: string, what: string, create: boolean): string | null {
  if (create) mkdirSync(dir, { recursive: true, mode: 0o700 });
  else {
    try {
      lstatSync(dir);
    } catch {
      return null;
    }
  }
  checkDir(dir, what);
  return dir;
}

/** Whether `p` is a dir, through links. */
export function isDir(p: string): boolean {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/** Whether `rel` (a `relative(root, path)`) leaves the root: `..` itself, `..` and a separator, or an absolute path (another
 *  drive). A name that merely starts with two dots (`..dd.ts`) stays inside. */
export function leavesRoot(rel: string): boolean {
  return rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel);
}

/** Whether `a` is `b` or inside it, with every link resolved as far up as each exists. */
export function isUnder(a: string, b: string): boolean {
  return !leavesRoot(relative(realDeep(b), realDeep(a)));
}

/** The bytes of `abs` when it is `root` or inside it, read so that a link cannot carry the read outside (O1b security
 *  reviews): its real path is checked, opened without following a link at its last step, and checked again after the
 *  read (the same real path, naming the same file the descriptor read). A writer that swaps a dir above the file for a
 *  link and back between those steps can still win a narrow race; such a writer runs as the user and could read the
 *  outside file itself. 'absent' also for a file outside the root. `read` is the bounded no-follow read (a test
 *  passes one that swaps the file meanwhile, to reach the checks after it). */
export function readUnder(
  root: string,
  abs: string,
  max: number,
  read: typeof readRegularBytes = readRegularBytes,
): { bytes: Buffer; st: Stats } | 'absent' | 'refused' {
  const real = realDeep(abs);
  if (!isUnder(real, root)) return 'absent';
  const r = read(real, max, true);
  if (typeof r !== 'object') return r;
  if (realDeep(abs) !== real) return 'absent';
  try {
    const now = statSync(real);
    if (now.dev !== r.st.dev || now.ino !== r.st.ino) return 'absent';
  } catch {
    return 'absent';
  }
  return r;
}

/** A directory goodboy keeps its files in: a real directory (not a link), this user's, not
 *  writable by others. Throws with `what` named otherwise. */
export function checkDir(dir: string, what: string): void {
  const st = lstatSync(dir);
  if (!st.isDirectory()) throw new Error(`${what} ${dir} is not a directory (a link or a file is at its path)`);
  if (typeof process.getuid === 'function' && st.uid !== process.getuid()) throw new Error(`${what} ${dir} belongs to another user`);
  if ((st.mode & 0o022) !== 0) throw new Error(`${what} ${dir} is writable by others (chmod 700 it)`);
}

/** Creates `path` with `text` (mode 600), written whole and synced to disk, or false when
 *  anything is already at the path: the exclusive create never follows a link there. A write
 *  that fails or stops short removes the file and throws (J2 review: a short write lost a
 *  report whose original was then removed). */
export function createNew(path: string, text: string): boolean {
  let fd: number;
  try {
    fd = openSync(path, 'wx', 0o600);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'EEXIST') return false;
    throw err;
  }
  try {
    const buf = Buffer.from(text, 'utf8');
    for (let off = 0; off < buf.length; ) {
      const k = writeSync(fd, buf, off, buf.length - off);
      if (k <= 0) throw new Error(`${path}: the write stopped short`);
      off += k;
    }
    fsyncSync(fd);
  } catch (err) {
    closeSync(fd);
    try {
      unlinkSync(path);
    } catch {
      // already gone
    }
    throw err;
  }
  closeSync(fd);
  return true;
}

/** `p` with every link resolved, as far up as it exists: a dir not made yet under a linked
 *  `~/.claude` still resolves to where it would be made (J1 review). */
export function realDeep(p: string): string {
  const abs = resolve(p);
  for (let dir = abs; ; dir = dirname(dir)) {
    try {
      return join(realpathSync(dir), relative(dir, abs));
    } catch {
      if (dirname(dir) === dir) return abs;
    }
  }
}

/** Whether a process runs (or exists under another user: EPERM). */
export function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
}
