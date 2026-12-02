// O1b (plan §22.3): read-before-edit by content. Only a file inside the editing session's project is
// checked; there is no turn window (a read of any age counts); the agent scope and the compaction epoch
// stay; "changed since" compares a content hash taken at the read or the own edit when the mtime
// differs (the same text rewritten, as by a git autostash, is not a change; #36).
//
// The lib logic runs in process; the hook wiring in spawned hooks with TMPDIR at a temp dir.
import { afterEach, describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { changedSinceKnown, clearReadRecords, lastKnownVersion, recordEdit, recordRead } from '../lib/file-tracker';
import { editRoots, inProject, readBeforeEdit } from '../lib/read-before-edit';
import { isUnder, leavesRoot } from '../lib/private-files';
import { fileSha256, HASH_MAX_BYTES } from '../lib/safe-read';

const ROOT = resolve(import.meta.dir, '..');
const dirs: string[] = [];
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

function tmp(): string {
  const d = realpathSync(mkdtempSync(join(tmpdir(), 'goodboy-o1brbe-')));
  dirs.push(d);
  return d;
}
function sid(): string {
  const s = `o1brbe${Math.random().toString(36).slice(2, 10)}`;
  dirs.push(join(tmpdir(), `goodboy-session-${s}`));
  return s;
}
const sha = (text: string): string => createHash('sha256').update(text).digest('hex');
const mtimeOf = (f: string): number => statSync(f).mtimeMs;
/** Rewrites a file and moves its mtime to another value. */
function touch(file: string, text: string | null, ahead = 7): void {
  if (text !== null) writeFileSync(file, text);
  const t = new Date(Date.now() + ahead * 1000);
  utimesSync(file, t, t);
}

describe('the content hash', () => {
  test('fileSha256: the sha256 of the bytes; null over the cap, for a FIFO, a directory or an absent file', () => {
    const d = tmp();
    writeFileSync(join(d, 'a.txt'), 'hello');
    expect(fileSha256(join(d, 'a.txt'))).toBe(sha('hello'));
    // Bytes that are no UTF-8 still hash as bytes.
    writeFileSync(join(d, 'b.bin'), Buffer.from([0x80]));
    writeFileSync(join(d, 'c.bin'), Buffer.from([0x81]));
    expect(fileSha256(join(d, 'b.bin'))).not.toBe(fileSha256(join(d, 'c.bin')));
    expect(HASH_MAX_BYTES).toBe(4 * 1024 * 1024);
    writeFileSync(join(d, 'big.txt'), Buffer.alloc(HASH_MAX_BYTES + 1, 0x61));
    expect(fileSha256(join(d, 'big.txt'))).toBeNull();
    writeFileSync(join(d, 'max.txt'), Buffer.alloc(HASH_MAX_BYTES, 0x61));
    expect(fileSha256(join(d, 'max.txt'))).not.toBeNull();
    expect(fileSha256(d)).toBeNull();
    expect(fileSha256(join(d, 'absent'))).toBeNull();
    const fifo = join(d, 'fifo');
    if (Bun.spawnSync(['mkfifo', fifo]).exitCode === 0) expect(fileSha256(fifo)).toBeNull(); // never waited on
  });

  test('read and edit records carry the hash; lastKnownVersion returns it with the mtime', () => {
    const d = tmp();
    const f = join(d, 'a.md');
    writeFileSync(f, 'one');
    const s = sid();
    recordRead(s, f, 1, mtimeOf(f), undefined, sha('one'));
    expect(lastKnownVersion(s, f)).toEqual({ via: 'read', mtime: mtimeOf(f), hash: sha('one') });
    writeFileSync(f, 'two');
    recordEdit(s, f, 2, undefined, mtimeOf(f), sha('two'));
    expect(lastKnownVersion(s, f)).toEqual({ via: 'edit', mtime: mtimeOf(f), hash: sha('two') });
    // An old line (no hash) and a record with no hash at all still parse.
    const old = join(d, 'old.md');
    writeFileSync(old, 'x');
    recordRead(s, old, 1, mtimeOf(old));
    expect(lastKnownVersion(s, old)).toEqual({ via: 'read', mtime: mtimeOf(old), hash: null });
    expect(lastKnownVersion(s, join(d, 'never.md'))).toBeNull();
  });
});

describe('changed since the read', () => {
  test('same mtime passes; other mtime with the same content passes; other content is stale', () => {
    const d = tmp();
    const f = join(d, 'a.md');
    writeFileSync(f, 'hello');
    const known = { mtime: mtimeOf(f), hash: sha('hello') };
    expect(changedSinceKnown(f, known)).toBe(false);
    touch(f, 'hello'); // rewritten with the same text (a git autostash)
    expect(changedSinceKnown(f, known)).toBe(false);
    touch(f, 'hello!', 9);
    expect(changedSinceKnown(f, known)).toBe(true);
  });

  test('without a hash (an old record) or over the hash cap the mtime rule decides, as before', () => {
    const d = tmp();
    const f = join(d, 'a.md');
    writeFileSync(f, 'hello');
    const mtime = mtimeOf(f);
    touch(f, 'hello');
    expect(changedSinceKnown(f, { mtime, hash: null })).toBe(true); // other mtime, no hash: changed
    expect(changedSinceKnown(f, { mtime: null, hash: null })).toBe(false); // nothing to compare: fail open
    const big = join(d, 'big.txt');
    writeFileSync(big, Buffer.alloc(HASH_MAX_BYTES + 1, 0x61));
    const known = { mtime: mtimeOf(big), hash: null };
    expect(changedSinceKnown(big, known)).toBe(false);
    touch(big, null);
    expect(changedSinceKnown(big, known)).toBe(true);
    // The hash decides even with no mtime recorded; a file that cannot be statted fails open.
    expect(changedSinceKnown(f, { mtime: null, hash: sha('other') })).toBe(true);
    expect(changedSinceKnown(f, { mtime: null, hash: sha('hello') })).toBe(false);
    expect(changedSinceKnown(join(d, 'gone'), { mtime, hash: sha('x') })).toBe(false);
  });
});

describe('readBeforeEdit', () => {
  test('a read of any age counts (no turn window)', () => {
    const d = tmp();
    const f = join(d, 'a.md');
    writeFileSync(f, 'hello');
    const s = sid();
    recordRead(s, f, 1, mtimeOf(f), undefined, sha('hello'));
    for (let i = 0; i < 3; i++) {
      // The turn counter far ahead of the read: 1 → 900 turns.
      mkdirSync(join(tmpdir(), `goodboy-session-${s}`), { recursive: true });
      writeFileSync(join(tmpdir(), `goodboy-session-${s}`, 'turn.txt'), String(300 * (i + 1)));
      expect(readBeforeEdit({ sessionId: s, absPath: f, roots: [d], scope: 'main' })).toEqual({ kind: 'pass' });
    }
    expect(readBeforeEdit({ sessionId: s, absPath: join(d, 'other.md'), roots: [d], scope: 'main' })).toEqual({ kind: 'unread' });
  });

  test('the compaction epoch voids what was read before it', () => {
    const d = tmp();
    const f = join(d, 'a.md');
    writeFileSync(f, 'hello');
    const s = sid();
    recordRead(s, f, 1, mtimeOf(f), undefined, sha('hello'));
    expect(readBeforeEdit({ sessionId: s, absPath: f, roots: [d], scope: 'main' }).kind).toBe('pass');
    clearReadRecords(s);
    expect(readBeforeEdit({ sessionId: s, absPath: f, roots: [d], scope: 'main' }).kind).toBe('unread');
  });

  test('the agent scope: a record counts for the agent that made it; no scope sees any', () => {
    const d = tmp();
    const f = join(d, 'a.md');
    writeFileSync(f, 'hello');
    const s = sid();
    recordRead(s, f, 1, mtimeOf(f), 'agent-a', sha('hello'));
    const verdict = (scope: string | undefined) => readBeforeEdit({ sessionId: s, absPath: f, roots: [d], scope }).kind;
    expect(verdict('agent-a')).toBe('pass');
    expect(verdict('agent-b')).toBe('unread');
    expect(verdict('main')).toBe('unread');
    expect(verdict(undefined)).toBe('pass'); // a subagent without agent_id
  });

  test('a stale read or own edit says which it was', () => {
    const d = tmp();
    const f = join(d, 'a.md');
    writeFileSync(f, 'hello');
    const s = sid();
    recordRead(s, f, 1, mtimeOf(f), undefined, sha('hello'));
    touch(f, 'changed');
    expect(readBeforeEdit({ sessionId: s, absPath: f, roots: [d], scope: 'main' })).toEqual({ kind: 'stale', via: 'read' });
    recordEdit(s, f, 2, undefined, mtimeOf(f), sha('changed'));
    expect(readBeforeEdit({ sessionId: s, absPath: f, roots: [d], scope: 'main' })).toEqual({ kind: 'pass' });
    touch(f, 'changed again', 12);
    expect(readBeforeEdit({ sessionId: s, absPath: f, roots: [d], scope: 'main' })).toEqual({ kind: 'stale', via: 'edit' });
  });

  test('a file outside the project is not checked, also through ..; a link into the project is', () => {
    const base = tmp();
    const project = join(base, 'proj');
    const outside = join(base, 'out');
    mkdirSync(join(project, 'sub'), { recursive: true });
    mkdirSync(outside);
    writeFileSync(join(project, 'in.md'), 'in');
    writeFileSync(join(outside, 'out.md'), 'out');
    symlinkSync(project, join(outside, 'to-proj')); // a link outside to the project
    const s = sid();
    const verdict = (absPath: string) => readBeforeEdit({ sessionId: s, absPath, roots: [project], scope: 'main' }).kind;
    expect(verdict(join(project, 'in.md'))).toBe('unread');
    expect(verdict(join(outside, 'out.md'))).toBe('pass');
    expect(verdict(join(outside, 'to-proj', 'in.md'))).toBe('unread'); // looks outside, is inside
    expect(verdict(resolve(project, 'sub', '..', '..', 'out', 'out.md'))).toBe('pass'); // `..` out of the project
    expect(verdict(resolve(outside, '..', 'proj', 'in.md'))).toBe('unread'); // `..` back in
    // A file that does not exist yet under the project is inside.
    expect(verdict(join(project, 'sub', 'new', 'x.md'))).toBe('unread');
  });

  test('S3 (c): a project path that is a link pointing outside is still a project file', () => {
    const base = tmp();
    const project = join(base, 'proj');
    const outside = join(base, 'out');
    mkdirSync(project);
    mkdirSync(outside);
    writeFileSync(join(outside, 'out.md'), 'out');
    symlinkSync(outside, join(project, 'to-out'));
    const s = sid();
    expect(readBeforeEdit({ sessionId: s, absPath: join(project, 'to-out', 'out.md'), roots: [project], scope: 'main' }).kind).toBe('unread');
    expect(readBeforeEdit({ sessionId: s, absPath: join(outside, 'out.md'), roots: [project], scope: 'main' }).kind).toBe('pass'); // by its own name it is outside
  });

  test('S3 (a): the hook cwd outside CLAUDE_PROJECT_DIR still checks files under CLAUDE_PROJECT_DIR', () => {
    const base = tmp();
    const project = join(base, 'proj');
    const elsewhere = join(base, 'elsewhere');
    mkdirSync(project);
    mkdirSync(elsewhere);
    writeFileSync(join(project, 'in.md'), 'in');
    writeFileSync(join(elsewhere, 'e.md'), 'e');
    const roots = editRoots(elsewhere, { CLAUDE_PROJECT_DIR: project });
    expect(roots).toEqual([elsewhere, project]);
    expect(inProject(join(project, 'in.md'), roots)).toBe(true);
    expect(inProject(join(elsewhere, 'e.md'), roots)).toBe(true);
    expect(inProject(join(base, 'other.md'), roots)).toBe(false);
    // Not set, relative or `/`: only the cwd's root.
    expect(editRoots(elsewhere, {})).toEqual([elsewhere]);
    expect(editRoots(elsewhere, { CLAUDE_PROJECT_DIR: 'rel' })).toEqual([elsewhere]);
    expect(editRoots(elsewhere, { CLAUDE_PROJECT_DIR: '/' })).toEqual([elsewhere]);
  });

  test('S3 (b): a session in a nested worktree edits the main checkout by absolute path: checked', () => {
    const base = tmp();
    const project = join(base, 'proj');
    const worktree = join(project, '.claude', 'worktrees', 'w1');
    mkdirSync(worktree, { recursive: true });
    writeFileSync(join(project, 'main.md'), 'main');
    // The enclosing project root, not the worktree: the main checkout's file is a project file.
    const roots = editRoots(worktree, { CLAUDE_PROJECT_DIR: project });
    expect(roots).toEqual([project]);
    expect(readBeforeEdit({ sessionId: sid(), absPath: join(project, 'main.md'), roots, scope: 'main' }).kind).toBe('unread');
  });

  test('S2: a name that starts with two dots is inside; only `..` and `../` leave', () => {
    const d = tmp();
    writeFileSync(join(d, '..dd.ts'), 'x');
    expect(leavesRoot('..')).toBe(true);
    expect(leavesRoot(`..${'/'}x`)).toBe(true);
    expect(leavesRoot('/abs')).toBe(true);
    expect(leavesRoot('..dd.ts')).toBe(false);
    expect(leavesRoot('...')).toBe(false);
    expect(leavesRoot('')).toBe(false);
    expect(isUnder(join(d, '..dd.ts'), d)).toBe(true);
    expect(isUnder(join(d, '..'), d)).toBe(false);
    expect(inProject(join(d, '..dd.ts'), [d])).toBe(true);
    expect(readBeforeEdit({ sessionId: sid(), absPath: join(d, '..dd.ts'), roots: [d], scope: 'main' }).kind).toBe('unread');
  });
});

// ── the hooks ───────────────────────────────────────────────────────────────────────────────────

interface Out {
  hookSpecificOutput?: { permissionDecision?: string; permissionDecisionReason?: string };
}

async function run(hookName: string, base: string, cwd: string, payload: Record<string, unknown>, env: Record<string, string> = {}): Promise<Out> {
  const proc = Bun.spawn(['bun', join(ROOT, 'hooks', `${hookName}.ts`)], {
    cwd,
    env: { ...process.env, TMPDIR: base, CLAUDE_PROJECT_DIR: '', GOODBOY_DISABLE_DELEGATION: '1', GOODBOY_AUTOVALIDATE: 'off', ...env },
    stdin: new TextEncoder().encode(JSON.stringify({ cwd, ...payload })),
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const stdout = await new Response(proc.stdout).text();
  await proc.exited;
  try {
    return JSON.parse(stdout) as Out;
  } catch {
    return {};
  }
}

const isDenied = (o: Out): boolean => o.hookSpecificOutput?.permissionDecision === 'deny';
const reasonOf = (o: Out): string => o.hookSpecificOutput?.permissionDecisionReason ?? '';

/** An Edit of a .md file: the reasoning gate exempts documents, so only read-before-edit is judged. */
const edit = (base: string, cwd: string, s: string, file: string, extra: Record<string, unknown> = {}) =>
  run('pre-tool-use', base, cwd, { session_id: s, tool_name: 'Edit', tool_input: { file_path: file, old_string: 'hello', new_string: 'world' }, ...extra });

function sessionDirOf(base: string, s: string): string {
  const dir = join(base, `goodboy-session-${s}`);
  mkdirSync(dir, { recursive: true });
  return dir;
}

/** Seeds a read record, and the turn counter. */
function seed(base: string, s: string, file: string, rec: { turn: number; now: number; mtime?: number; hash?: string; agent?: string }): void {
  const dir = sessionDirOf(base, s);
  writeFileSync(join(dir, 'turn.txt'), String(rec.now));
  const line: Record<string, unknown> = { file: resolve(file), turn: rec.turn, timestamp: new Date().toISOString() };
  if (rec.mtime !== undefined) line.mtime = rec.mtime;
  if (rec.hash !== undefined) line.hash = rec.hash;
  if (rec.agent !== undefined) line.agent = rec.agent;
  appendFileSync(join(dir, 'reads.jsonl'), JSON.stringify(line) + '\n');
}

describe('through the pre-tool-use hook', () => {
  test('a read from many turns ago still counts; the old window variable does nothing', async () => {
    const base = tmp();
    const cwd = tmp();
    const f = join(cwd, 'notes.md');
    writeFileSync(f, 'hello');
    const s = sid();
    seed(base, s, f, { turn: 1, now: 400, mtime: mtimeOf(f), hash: sha('hello') });
    expect(isDenied(await edit(base, cwd, s, f))).toBe(false);
    expect(isDenied(await run('pre-tool-use', base, cwd, { session_id: s, tool_name: 'Edit', tool_input: { file_path: f, old_string: 'hello', new_string: 'world' } }, { GOODBOY_READ_BEFORE_EDIT_WINDOW: '1' }))).toBe(false);
  });

  test('never read: denied with the partial-read advice', async () => {
    const base = tmp();
    const cwd = tmp();
    const f = join(cwd, 'notes.md');
    writeFileSync(f, 'hello');
    const out = await edit(base, cwd, sid(), f);
    expect(isDenied(out)).toBe(true);
    expect(reasonOf(out)).toContain('partial read');
  });

  test('same content with another mtime passes; other content is denied as changed since the read', async () => {
    const base = tmp();
    const cwd = tmp();
    const f = join(cwd, 'notes.md');
    writeFileSync(f, 'hello');
    const s = sid();
    seed(base, s, f, { turn: 3, now: 3, mtime: mtimeOf(f), hash: sha('hello') });
    touch(f, 'hello'); // git autostash: the same text, a new mtime
    expect(isDenied(await edit(base, cwd, s, f))).toBe(false);
    touch(f, 'hello, someone else was here', 9);
    const out = await edit(base, cwd, s, f);
    expect(isDenied(out)).toBe(true);
    expect(reasonOf(out)).toContain('changed after you last read');
  });

  test('a record without a hash keeps the mtime rule', async () => {
    const base = tmp();
    const cwd = tmp();
    const f = join(cwd, 'notes.md');
    writeFileSync(f, 'hello');
    const s = sid();
    seed(base, s, f, { turn: 3, now: 3, mtime: mtimeOf(f) - 5000 });
    expect(isDenied(await edit(base, cwd, s, f))).toBe(true);
    const s2 = sid();
    seed(base, s2, f, { turn: 3, now: 3 }); // no mtime either: fail open
    expect(isDenied(await edit(base, cwd, s2, f))).toBe(false);
  });

  test('a file outside the project is not checked; a project path or a link into the project is', async () => {
    const base = tmp();
    const parent = tmp();
    const project = join(parent, 'proj');
    const outside = join(parent, 'scratch');
    mkdirSync(project);
    mkdirSync(outside);
    writeFileSync(join(outside, 'note.md'), 'hello');
    writeFileSync(join(project, 'in.md'), 'hello');
    symlinkSync(outside, join(project, 'linked'));
    symlinkSync(project, join(outside, 'back'));
    const s = sid();
    expect(isDenied(await edit(base, project, s, join(outside, 'note.md')))).toBe(false); // a scratchpad file
    expect(isDenied(await edit(base, project, s, join(project, 'linked', 'note.md')))).toBe(true); // inside by name (a link pointing out): a project path
    expect(isDenied(await edit(base, project, s, join(outside, 'back', 'in.md')))).toBe(true); // outside by name, inside by link
    expect(isDenied(await edit(base, project, s, join(project, 'in.md')))).toBe(true);
  });

  test('S3 (a): the hook cwd outside CLAUDE_PROJECT_DIR still checks a file under it', async () => {
    const base = tmp();
    const parent = tmp();
    const project = join(parent, 'proj');
    const elsewhere = join(parent, 'elsewhere');
    mkdirSync(project);
    mkdirSync(elsewhere);
    writeFileSync(join(project, 'in.md'), 'hello');
    const s = sid();
    const asEdit = (file: string) =>
      run('pre-tool-use', base, elsewhere, { session_id: s, tool_name: 'Edit', tool_input: { file_path: file, old_string: 'hello', new_string: 'world' } }, { CLAUDE_PROJECT_DIR: project });
    expect(isDenied(await asEdit(join(project, 'in.md')))).toBe(true);
    writeFileSync(join(parent, 'loose.md'), 'hello');
    expect(isDenied(await asEdit(join(parent, 'loose.md')))).toBe(false); // under neither root
  });

  test('the compaction epoch voids an earlier read', async () => {
    const base = tmp();
    const cwd = tmp();
    const f = join(cwd, 'notes.md');
    writeFileSync(f, 'hello');
    const s = sid();
    seed(base, s, f, { turn: 3, now: 3, mtime: mtimeOf(f), hash: sha('hello') });
    expect(isDenied(await edit(base, cwd, s, f))).toBe(false);
    await new Promise((r) => setTimeout(r, 5));
    writeFileSync(join(sessionDirOf(base, s), 'knowledge-epoch.txt'), new Date().toISOString());
    expect(isDenied(await edit(base, cwd, s, f))).toBe(true);
  });

  test('the agent scope: a subagent needs its own read', async () => {
    const base = tmp();
    const cwd = tmp();
    const f = join(cwd, 'notes.md');
    writeFileSync(f, 'hello');
    const s = sid();
    seed(base, s, f, { turn: 3, now: 3, mtime: mtimeOf(f), hash: sha('hello'), agent: 'agent-a' });
    const asAgent = (id: string) => edit(base, cwd, s, f, { agent_id: id, agent_type: 'goodboy:build-backend' });
    expect(isDenied(await asAgent('agent-a'))).toBe(false);
    expect(isDenied(await asAgent('agent-b'))).toBe(true);
    expect(isDenied(await edit(base, cwd, s, f))).toBe(true); // the main session never read it
  });
});

describe('through the post-tool-use hook', () => {
  test('a Read, a Bash read and an Edit record the content hash; the next edit follows the content', async () => {
    const base = tmp();
    const cwd = tmp();
    const f = join(cwd, 'notes.md');
    writeFileSync(f, 'hello');
    const s = sid();
    const post = (extra: Record<string, unknown>) => run('post-tool-use', base, cwd, { session_id: s, tool_response: {}, ...extra });
    const reads = (): { hash?: string }[] =>
      existsSync(join(base, `goodboy-session-${s}`, 'reads.jsonl'))
        ? readFileSync(join(base, `goodboy-session-${s}`, 'reads.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
        : [];
    await post({ tool_name: 'Read', tool_input: { file_path: f } });
    expect(reads().map((r) => r.hash)).toEqual([sha('hello')]);
    expect(isDenied(await edit(base, cwd, s, f))).toBe(false);
    touch(f, 'hello'); // the same text again
    expect(isDenied(await edit(base, cwd, s, f))).toBe(false);
    touch(f, 'hello there', 9);
    expect(isDenied(await edit(base, cwd, s, f))).toBe(true);
    // A read through the shell records it too.
    await post({ tool_name: 'Bash', tool_input: { command: `cat ${f}` } });
    expect(reads().map((r) => r.hash)).toEqual([sha('hello'), sha('hello there')]);
    expect(isDenied(await edit(base, cwd, s, f))).toBe(false);
    // The own edit records the content after it (the main session's next edit needs no new read).
    writeFileSync(f, 'edited');
    await post({ tool_name: 'Edit', tool_input: { file_path: f, old_string: 'a', new_string: 'b' } });
    const edits = readFileSync(join(base, `goodboy-session-${s}`, 'edits.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as { hash?: string });
    expect(edits.map((e) => e.hash)).toEqual([sha('edited')]);
    expect(isDenied(await edit(base, cwd, s, f))).toBe(false);
    touch(f, 'edited by someone', 11);
    expect(isDenied(await edit(base, cwd, s, f))).toBe(true);
  }, 90_000);
});
