import { afterEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { revisionTree } from '../lib/push-test';
import { type RegressionOutcome, type RegressionRecord, regressionMessage, regressionNoticeHint, writeRegressionRecord } from '../lib/regression';

// v0.38.4 (#48 item 4, plan §20.13): a regression that fails the same way on the commit the change started from
// is not this change's. The model is told to tell the user, who may set GOODBOY_PUSH_REGRESSION=warn until N30;
// the user's push notice names that switch. The model never sets it.

const ROOT = resolve(import.meta.dir, '..');
const HOOK = join(ROOT, 'hooks', 'pre-tool-use.ts');
const CLI = join(ROOT, 'lib', 'cli.ts');
const dirs: string[] = [];
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});
function tmp(): string {
  const d = mkdtempSync(join(tmpdir(), 'goodboy-v0384-'));
  dirs.push(d);
  return d;
}
function git(cwd: string, ...args: string[]): string {
  const p = Bun.spawnSync(['git', ...args], { cwd, stdout: 'pipe', stderr: 'pipe' });
  if (p.exitCode !== 0) throw new Error(`git ${args.join(' ')}: ${p.stderr.toString()}`);
  return p.stdout.toString().trim();
}

const TREE = 'a'.repeat(40);
function rec(over: Partial<RegressionRecord> = {}): RegressionRecord {
  return {
    timestamp: new Date().toISOString(),
    commit: null,
    tree: TREE,
    tree_after: over.tree ?? TREE,
    source: 'package.json scripts.test',
    runs: [{ command: 'bun run test', exit_code: 0, duration_ms: 1000, output_tail: '3 pass' }],
    duration_ms: 1000,
    verdict: 'pass',
    ...over,
  };
}
const failedRec = rec({ verdict: 'fail', runs: [{ command: 'bun run test', exit_code: 1, duration_ms: 5, output_tail: 'expected 2' }] });
const FAILED: RegressionOutcome = { ok: false, why: 'failed', rev: 'main', tree: TREE, failed: failedRec };
// A failed variant where no run exited non-zero: the run only changed the working tree, so the base proves nothing.
const treeChangedRec = rec({ verdict: 'fail', changed_files: ['src/generated.ts'] });
const TREE_CHANGED: RegressionOutcome = { ok: false, why: 'failed', rev: 'main', tree: TREE, failed: treeChangedRec };
const NONE: RegressionOutcome = { ok: false, why: 'none', rev: 'main', tree: TREE };
const HINT = 'GOODBOY_PUSH_REGRESSION=warn';
const MAY_SET = 'may set `GOODBOY_PUSH_REGRESSION=warn`';

describe('v0.38.4: the model-facing message', () => {
  test('a failed regression tells the model to hand the warn switch to the user, never to set it', () => {
    const msg = regressionMessage('`git push`', FAILED as Extract<RegressionOutcome, { ok: false }>, '/x', 'goodboy:test-unit');
    expect(msg).toContain('If the same runs fail the same way on the commit the change started from');
    expect(msg).toContain('tell the user');
    expect(msg).toContain(MAY_SET);
    // The switch counts every failure, not only new ones (a live probe read the first wording as "new failures only").
    expect(msg).toContain('(this check then only warns, about any failure, new ones too)');
    expect(msg).toContain('never set it yourself');
    // The earlier text stays.
    expect(msg).toContain('never weakened or skipped');
  });

  test('a missing regression does not mention the warn switch', () => {
    const msg = regressionMessage('`git push`', NONE as Extract<RegressionOutcome, { ok: false }>, '/gb/lib/cli.ts', 'goodboy:test-unit');
    expect(msg).toContain('without a passing full regression');
    expect(msg).not.toContain(HINT);
    expect(msg).not.toContain('never set it yourself');
  });

  test('a failed variant with no non-zero run (the run changed the working tree) has no warn sentence', () => {
    const msg = regressionMessage('`git push`', TREE_CHANGED as Extract<RegressionOutcome, { ok: false }>, '/x', 'goodboy:test-unit');
    expect(msg).toContain('the run changed the working tree (src/generated.ts)');
    expect(msg).not.toContain(HINT);
    expect(msg).not.toContain('never set it yourself');
  });

  test('warn mode (warned = true) leaves the sentence out; the default and false keep it', () => {
    const o = FAILED as Extract<RegressionOutcome, { ok: false }>;
    const warned = regressionMessage('`git push`', o, '/x', 'goodboy:test-unit', true);
    expect(warned).toContain('whose full regression failed');
    expect(warned).toContain('never weakened or skipped');
    expect(warned).not.toContain(HINT);
    expect(warned).not.toContain('never set it yourself');
    expect(regressionMessage('`git push`', o, '/x', 'goodboy:test-unit', false)).toContain(MAY_SET);
    expect(regressionMessage('`git push`', o, '/x', 'goodboy:test-unit')).toContain(MAY_SET);
  });
});

describe('v0.38.4: the user notice hint', () => {
  test('regressionNoticeHint names the warn switch only for a failed regression', () => {
    const hint = regressionNoticeHint(FAILED);
    expect(hint).toContain(HINT);
    expect(hint.startsWith(' ')).toBe(true);
    expect(regressionNoticeHint(null)).toBe('');
    expect(regressionNoticeHint({ ok: true })).toBe('');
    expect(regressionNoticeHint({ ok: true, relaxed: true })).toBe('');
    expect(regressionNoticeHint(NONE)).toBe('');
    // A failed variant where only the working tree changed (no run exited non-zero) or with no record at all.
    expect(regressionNoticeHint(TREE_CHANGED)).toBe('');
    expect(regressionNoticeHint({ ok: false, why: 'failed', rev: 'main', tree: TREE })).toBe('');
    // The kind decides, not a stray record on a missing-regression outcome.
    expect(regressionNoticeHint({ ok: false, why: 'none', rev: 'main', tree: TREE, failed: failedRec })).toBe('');
  });
});

describe('v0.38.4: the push notice of a spawned PreToolUse hook', () => {
  async function setup() {
    const base = tmp();
    const cwd = join(base, 'repo');
    mkdirSync(join(cwd, 'src'), { recursive: true });
    git(cwd, 'init', '-q', '-b', 'main');
    git(cwd, 'config', 'user.email', 't@example.com');
    git(cwd, 'config', 'user.name', 't');
    git(cwd, 'config', 'commit.gpgsign', 'false');
    writeFileSync(join(cwd, 'src', 'a.ts'), 'export const a = 1;\n');
    writeFileSync(join(cwd, 'a.test.ts'), 'test("a", () => {});\n');
    writeFileSync(join(cwd, 'package.json'), JSON.stringify({ scripts: { test: 'echo whole-suite' } }));
    writeFileSync(join(cwd, 'bun.lock'), '');
    writeFileSync(join(cwd, '.gitignore'), '.claude/\n');
    git(cwd, 'add', '-A');
    git(cwd, 'commit', '-q', '-m', 'init');
    const env = { ...process.env, TMPDIR: base, GOODBOY_OUTWARD_GATE: 'off', GOODBOY_PUSH_REGRESSION: 'on' } as Record<string, string>;
    const result = {
      tested_files: [join(cwd, 'src', 'a.ts')],
      category: 'add-feature',
      test_files: [join(cwd, 'a.test.ts')],
      environment: { mode: 'local' },
      suites: [{ name: 'unit', command: 'bun test', passed: 1, failed: 0, output: '1 pass', type: 'unit', duration_ms: 10 }],
      acceptance: [
        {
          id: 'AC-1',
          description: 'a is 1',
          test: 'a.test.ts',
          red: { command: 'bun test a.test.ts', output: '1 fail', exit_code: 1 },
          green: { command: 'bun test a.test.ts', output: '1 pass', exit_code: 0 },
        },
      ],
      verdict: 'pass',
    };
    const w = Bun.spawnSync(['bun', CLI, 'test-write'], { cwd, env, stdin: new TextEncoder().encode(JSON.stringify(result)), stdout: 'pipe', stderr: 'pipe' });
    if (w.exitCode !== 0) throw new Error(w.stderr.toString());
    const sid = `v0384-${Math.random().toString(36).slice(2)}`;
    const push = async (extra: Record<string, string> = {}) => {
      const payload = { session_id: sid, cwd, hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'git push origin main' } };
      const proc = Bun.spawn(['bun', HOOK], { cwd, stdin: new TextEncoder().encode(JSON.stringify(payload)), stdout: 'pipe', stderr: 'pipe', env: { ...env, ...extra } });
      const out = JSON.parse((await new Response(proc.stdout).text()) || '{}') as Record<string, unknown>;
      await proc.exited;
      const h = (out.hookSpecificOutput ?? {}) as Record<string, string>;
      return { denied: h.permissionDecision === 'deny', reason: h.permissionDecisionReason ?? '', system: String(out.systemMessage ?? ''), raw: JSON.stringify(out) };
    };
    return { cwd, push };
  }

  test('a push denied by a failed regression record: the notice names the warn switch, the reason tells the model to ask the user', async () => {
    const { cwd, push } = await setup();
    const tree = revisionTree(cwd, 'main')!;
    writeRegressionRecord(cwd, rec({ tree, verdict: 'fail', runs: [{ command: 'bun run test', exit_code: 1, duration_ms: 5, output_tail: 'expected 2' }] }));
    const out = await push();
    expect(out.denied).toBe(true);
    expect(out.reason).toContain('full regression failed');
    expect(out.reason).toContain(MAY_SET);
    expect(out.reason).toContain('never set it yourself');
    expect(out.system).toContain(HINT);
    // The older notice text stays, with the hint after it.
    expect(out.system).toContain('GOODBOY_PUSH_REGRESSION=off');
    expect(out.system.indexOf(HINT)).toBeGreaterThan(out.system.indexOf('=off'));
  }, 60_000);

  test('warn mode with a failed regression record: the push goes through, the warning has no warn sentence', async () => {
    const { cwd, push } = await setup();
    const tree = revisionTree(cwd, 'main')!;
    writeRegressionRecord(cwd, rec({ tree, verdict: 'fail', runs: [{ command: 'bun run test', exit_code: 1, duration_ms: 5, output_tail: 'expected 2' }] }));
    const out = await push({ GOODBOY_PUSH_REGRESSION: 'warn' });
    expect(out.denied).toBe(false);
    expect(out.raw).toContain('whose full regression failed');
    expect(out.raw).toContain('push regression check, warn mode');
    expect(out.raw).not.toContain(MAY_SET);
    expect(out.raw).not.toContain('never set it yourself');
  }, 60_000);

  test('a failed record whose runs all exited 0 (the run changed the tree): denied, no warn sentence or hint', async () => {
    const { cwd, push } = await setup();
    const tree = revisionTree(cwd, 'main')!;
    writeRegressionRecord(cwd, rec({ tree, verdict: 'fail', changed_files: ['src/generated.ts'] }));
    const out = await push();
    expect(out.denied).toBe(true);
    expect(out.reason).toContain('the run changed the working tree');
    expect(out.reason).not.toContain('never set it yourself');
    expect(out.system).toContain('GOODBOY_PUSH_REGRESSION=off');
    expect(out.system).not.toContain(HINT);
  }, 60_000);

  test('control: no regression record at all: denied, the notice has no warn switch', async () => {
    const { push } = await setup();
    const out = await push();
    expect(out.denied).toBe(true);
    expect(out.reason).toContain('without a passing full regression');
    expect(out.reason).not.toContain('never set it yourself');
    expect(out.system).toContain('GOODBOY_PUSH_REGRESSION=off');
    expect(out.system).not.toContain(HINT);
  }, 60_000);
});
