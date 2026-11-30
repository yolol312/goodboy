// Full regression before a push (track I, I4; plan §15.7). The push test check (track G,
// lib/push-test.ts) needs a passing layer-1 result for the exact tree handed off; that result
// covers the change's own tests. I4 adds the rest of the suite: goodboy itself runs the
// project's whole test command (`cli.ts regression`, by the test agent), times it, and records
// the exit codes with the tree it ran on. The push check then needs a passing regression of the
// tree handed off. Past the one-hour tier (a regression goodboy timed over an hour), the
// layer-1 result suffices until I5 selects the affected tests.

import { existsSync, mkdirSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runBounded } from './bounded';
import { findSensitive, redactText } from './pii-patterns';
import { OBJECT_ID } from './push-test';
import { type RecordSchema, sanitizeRecord } from './record-sanitize';
import { readRegular } from './safe-read';
import { GRADLE_FILES } from './test-validator';

export const REGRESSION_DIR = join('.claude', 'tests', 'regression');
/** Regression records kept per project (newest by name); older ones are pruned. */
const KEEP = 20;
const MAX_RECORD_BYTES = 256 * 1024;
const MAX_MANIFEST_BYTES = 1_000_000;
/** The output kept per command: the last characters of stdout, then of stderr (kept apart,
 *  so stderr noise does not push the failing lines out). */
export const STDOUT_TAIL = 6_000;
export const STDERR_TAIL = 2_000;
/** Read past each tail by this much, so a number or a token that straddles the start of the tail is seen whole
 *  before the tail is cut (M6d). A span longer than this that straddles the start of the window can still be
 *  seen only in part: the detectors' unbounded patterns (a PEM key to its END line, a `Bearer` or `password`
 *  value) can run that long, and `redactedTail` then cuts after the part it sees. */
const CAPTURE_MARGIN = 16_384;
/** Past this, a full regression is too long to ask before every push (plan §15.1, H6 tiers). */
export const ONE_HOUR_MS = 60 * 60_000;
/** A run is stopped after this long (`--timeout-min`, at most a day: a longer timer overflows
 *  and fires at once); it then fails. */
export const DEFAULT_TIMEOUT_MS = 180 * 60_000;
export const MAX_TIMEOUT_MS = 24 * 60 * 60_000;

export type RegressionMode = 'on' | 'warn' | 'off';

/** `GOODBOY_PUSH_REGRESSION`: on (default) denies the hand-off, warn tells, off skips. */
export function regressionMode(env: Record<string, string | undefined> = process.env): RegressionMode {
  const v = (env.GOODBOY_PUSH_REGRESSION ?? 'on').trim().toLowerCase();
  return v === 'off' || v === 'warn' ? v : 'on';
}

export interface RegressionRun {
  command: string;
  /** Where the command's program resolved on PATH when it ran (evidence; null: not found). */
  program?: string | null;
  exit_code: number;
  /** From the start to the command's exit. */
  duration_ms: number;
  output_tail: string;
}

/** Written only by `cli.ts regression` (the agent supplies nothing but the call). */
export interface RegressionRecord {
  timestamp: string;
  /** HEAD and the working tree (lib/push-test.ts workTreeState) when the run started. */
  commit: string | null;
  tree: string;
  /** The tree when it ended. A run that changed the tree proves nothing about either tree, so
   *  it fails (`changed_files` says which). */
  tree_after: string | null;
  changed_files?: string[];
  /** Where the commands came from (`package.json scripts.test`, `go.mod` …). */
  source: string;
  /** (#41) `regression --worktree`: the clean linked worktree of the project's repo the run took place in. */
  worktree?: string;
  /** (#42) The real top of the repo outside the session's project dir the run took place in, on the copy of the
   *  record stored in the project dir. */
  repo?: string;
  runs: RegressionRun[];
  duration_ms: number;
  verdict: 'pass' | 'fail';
}

/** `regression` (lib/record-sanitize.ts): goodboy's own measurement, no caller text; only the commands' output
 *  and the names of the files a run changed are text. Never refused: nothing here is the caller's. */
export const REGRESSION_SCHEMA: RecordSchema<RegressionRecord> = {
  computed: ['timestamp', 'commit', 'tree', 'tree_after', 'source'],
  ids: ['verdict'],
  paths: ['worktree', 'repo', 'runs.[].program'],
  commands: ['runs.[].command'],
  display: ['changed_files.[]', 'runs.[].output_tail'],
};

// npm's default `test` script, which runs nothing.
const NPM_PLACEHOLDER = /^echo\s+["']?Error: no test specified["']?\s*&&\s*exit\s+1$/;

function readJson(p: string, max: number): unknown {
  const r = readRegular(p, max);
  if (typeof r === 'string') return null;
  try {
    return JSON.parse(r.text) as unknown;
  } catch {
    return null;
  }
}

function readText(p: string, max: number): string | null {
  const r = readRegular(p, max);
  return typeof r === 'string' ? null : r.text;
}

/** `./<name> test` for a build tool wrapper script at the repo top (`sh ./<name> test` when it
 *  is not executable, as in a checkout made on Windows), or null when there is none. */
function wrapper(top: string, name: string): string | null {
  try {
    const st = statSync(join(top, name));
    if (!st.isFile()) return null;
    return (st.mode & 0o111) !== 0 ? `./${name} test` : `sh ./${name} test`;
  } catch {
    return null;
  }
}

/** The project's whole test suite as commands run from the repo top, or null when goodboy
 *  finds none. Every ecosystem found counts (a repo with package.json, pytest and Go runs all
 *  three): package.json's `test:all`, else `test`, then an e2e script, by the lockfile's
 *  package manager; pytest; Go; Cargo; Gradle; Maven. A Makefile `test` target only when
 *  nothing else is found (it often wraps the others). */
export function regressionCommands(top: string): { commands: string[]; source: string } | null {
  const commands: string[] = [];
  const sources: string[] = [];
  const pkg = readJson(join(top, 'package.json'), MAX_MANIFEST_BYTES) as { scripts?: Record<string, unknown> } | null;
  const scripts = pkg && typeof pkg.scripts === 'object' && pkg.scripts !== null ? pkg.scripts : {};
  const script = (name: string): boolean => {
    const v = scripts[name];
    return typeof v === 'string' && v.trim() !== '' && !NPM_PLACEHOLDER.test(v.trim());
  };
  const main = script('test:all') ? 'test:all' : script('test') ? 'test' : null;
  if (main) {
    const pm = existsSync(join(top, 'bun.lock')) || existsSync(join(top, 'bun.lockb'))
      ? 'bun'
      : existsSync(join(top, 'pnpm-lock.yaml'))
        ? 'pnpm'
        : existsSync(join(top, 'yarn.lock'))
          ? 'yarn'
          : 'npm';
    const run = (name: string) => (pm === 'yarn' ? `yarn ${name}` : `${pm} run ${name}`);
    const e2e = ['test:e2e', 'e2e', 'test-e2e'].find(script);
    commands.push(run(main), ...(e2e ? [run(e2e)] : []));
    sources.push(`package.json scripts.${main}${e2e ? ` + scripts.${e2e}` : ''}`);
  }
  const pyproject = readText(join(top, 'pyproject.toml'), MAX_MANIFEST_BYTES);
  if (['pytest.ini', 'conftest.py', 'tox.ini'].some((f) => existsSync(join(top, f))) || (pyproject !== null && /\[tool\.pytest/.test(pyproject))) {
    commands.push('python3 -m pytest');
    sources.push('pytest');
  }
  if (existsSync(join(top, 'go.mod'))) {
    commands.push('go test ./...');
    sources.push('go.mod');
  }
  if (existsSync(join(top, 'Cargo.toml'))) {
    commands.push('cargo test');
    sources.push('Cargo.toml');
  }
  // JVM (#14: a Gradle project had no regression, so every push needed the user's marker):
  //   the repo's wrapper when it has one (it pins the tool's version), else the tool on PATH.
  //   Gradle skips a test task whose inputs match a run that passed, which is a pass too.
  if (GRADLE_FILES.some((f) => existsSync(join(top, f)))) {
    commands.push(wrapper(top, 'gradlew') ?? 'gradle test');
    sources.push('Gradle');
  }
  if (existsSync(join(top, 'pom.xml'))) {
    commands.push(wrapper(top, 'mvnw') ?? 'mvn test');
    sources.push('pom.xml');
  }
  if (commands.length === 0) {
    const make = readText(join(top, 'Makefile'), MAX_MANIFEST_BYTES);
    if (make !== null && /^test\s*:/m.test(make)) {
      commands.push('make test');
      sources.push('Makefile test');
    }
  }
  return commands.length > 0 ? { commands, source: sources.join(' + ') } : null;
}

/** The last `n` characters of `raw`, redacted (M6d). The cut is made in `raw`, never in the redacted text, and moved
 *  past any span it falls in: a cut first would leave the end of a value no pattern matches, and redacting first and
 *  keeping the last `n` of the result would keep the head of the window (which can start inside a value) whenever
 *  the redaction shrank it below `n`. `raw` is the captured window, longer than `n` by CAPTURE_MARGIN when the
 *  output was longer than that, so the part before the cut holds any span that straddles it. */
export function redactedTail(raw: string, n: number): string {
  if (raw.length <= n) return redactText(raw).slice(-n);
  let cut = raw.length - n;
  for (const s of findSensitive(raw)) {
    if (s.start >= cut) break;
    if (s.end > cut) {
      cut = s.end;
      break;
    }
  }
  // a placeholder is longer than a short value it replaced: the result is cut to `n` again (only redacted text is cut here)
  return redactText(raw.slice(cut)).slice(-n);
}

/** Runs the commands one after another from `top` (all of them, so one failure does not hide
 *  another), each through `sh -c`, keeping the last characters of their output. A command
 *  still running at `timeoutMs` is killed and fails (exit 124). Known limit: killing `sh` may
 *  leave its children running. */
export async function runCommands(top: string, commands: readonly string[], timeoutMs = DEFAULT_TIMEOUT_MS): Promise<RegressionRun[]> {
  const out: RegressionRun[] = [];
  for (const command of commands) {
    const word = command.split(/\s+/)[0] ?? '';
    const program = Bun.which(word, { PATH: process.env.PATH ?? '', cwd: top }) ?? null;
    const r = await runBounded(['sh', '-c', command], { cwd: top, timeoutMs, max: { stdout: STDOUT_TAIL + CAPTURE_MARGIN, stderr: STDERR_TAIL + CAPTURE_MARGIN }, keep: 'tail', killSignal: 'SIGKILL' });
    const stdout = redactedTail(r.stdout, STDOUT_TAIL);
    const stderr = redactedTail(r.stderr, STDERR_TAIL);
    const note = r.timedOut ? `\n[goodboy] stopped after ${Math.round(timeoutMs / 60_000)} min` : r.error ? `\n[goodboy] could not start: ${r.error}` : '';
    const exit_code = r.timedOut ? 124 : (r.code ?? 127);
    out.push({ command, program, exit_code, duration_ms: r.ms, output_tail: stdout + (stderr ? `\n[stderr]\n${stderr}` : '') + note });
  }
  return out;
}

/** Writes a record under `dir`'s REGRESSION_DIR (the CLI's cwd, like test-write) and prunes all
 *  but the newest KEEP. */
export function writeRegressionRecord(dir: string, rec: RegressionRecord): string {
  const at = join(dir, REGRESSION_DIR);
  mkdirSync(at, { recursive: true });
  const base = rec.timestamp.replace(/[:.]/g, '-');
  let path = join(at, `${base}.json`);
  for (let i = 1; existsSync(path); i++) path = join(at, `${base}-${i}.json`);
  // (M6d) Every string and key redacted on the way to disk (the output tails were redacted before their cut).
  writeFileSync(path, JSON.stringify(sanitizeRecord(rec, REGRESSION_SCHEMA), null, 2) + '\n', 'utf8');
  try {
    const names = readdirSync(at).filter((n) => n.endsWith('.json')).sort().reverse();
    for (const n of names.slice(KEEP)) unlinkSync(join(at, n));
  } catch {
    // pruning is hygiene
  }
  return path;
}

const isRun = (v: unknown): v is RegressionRun => {
  const r = v as RegressionRun;
  return !!r && typeof r.command === 'string' && Number.isInteger(r.exit_code) && Number.isFinite(r.duration_ms) && r.duration_ms >= 0 && typeof r.output_tail === 'string';
};

/** The well-formed regression records under `dir` (the session's cwd: another checkout's
 *  records never count), newest first (by name, as written). */
export function readRegressionRecords(dir: string): RegressionRecord[] {
  const at = join(dir, REGRESSION_DIR);
  let names: string[];
  try {
    if (!statSync(at).isDirectory()) return [];
    names = readdirSync(at).filter((n) => n.endsWith('.json')).sort().reverse().slice(0, KEEP * 2);
  } catch {
    return [];
  }
  const out: RegressionRecord[] = [];
  for (const n of names) {
    const v = readJson(join(at, n), MAX_RECORD_BYTES) as RegressionRecord | null;
    if (
      v &&
      typeof v.timestamp === 'string' &&
      typeof v.tree === 'string' &&
      OBJECT_ID.test(v.tree) &&
      Array.isArray(v.runs) &&
      v.runs.length > 0 &&
      v.runs.every(isRun) &&
      Number.isFinite(v.duration_ms) &&
      (v.verdict === 'pass' || v.verdict === 'fail')
    ) {
      out.push(v);
    }
  }
  return out;
}

/** A pass that holds up: the verdict says pass, every run exited 0, and the tree was the same
 *  when the run ended. */
export function regressionPassed(r: RegressionRecord): boolean {
  return r.verdict === 'pass' && r.runs.every((x) => x.exit_code === 0) && r.tree_after === r.tree;
}

export type RegressionOutcome =
  | { ok: true; relaxed?: boolean }
  | { ok: false; why: 'none' | 'failed'; rev: string; tree: string; failed?: RegressionRecord };

/** Whether `tree` (handed off as `rev`) has a passing full regression. Past the one-hour tier
 *  (the newest passing regression goodboy timed took over an hour, on any tree) the layer-1
 *  result suffices: `relaxed`. A failing run proves no length: a crafted one could be slow.
 *  (#42) The tier is per repo: only the records of the repo handed off count for it (`repo`, the real top of
 *  a repo outside the project dir, or null for the project dir's own repos), so one repo's slow suite never
 *  relaxes another's. */
export function checkRegression(rev: string, tree: string, records: readonly RegressionRecord[], repo: string | null = null): RegressionOutcome {
  const forTree = records.filter((r) => r.tree === tree);
  if (forTree.some(regressionPassed)) return { ok: true };
  const lastPass = records.find((r) => regressionPassed(r) && (typeof r.repo === 'string' ? r.repo : null) === repo);
  if (lastPass && lastPass.duration_ms > ONE_HOUR_MS) return { ok: true, relaxed: true };
  const failed = forTree.find((r) => !regressionPassed(r));
  return failed ? { ok: false, why: 'failed', rev, tree, failed } : { ok: false, why: 'none', rev, tree };
}

/** The model-facing denial (English, per the repo rule). */
/** A run's output for a message: the end of its stdout, then the end of its stderr, so stderr
 *  noise does not hide the failing lines (round-2 review). */
export function outputSummary(tail: string, out = 600, err = 200): string {
  // (M6d) A record from before the redaction may hold raw text: redacted here too, before the cut.
  const [so = '', se = ''] = redactText(tail).split('\n[stderr]\n');
  return so.slice(-out) + (se ? ` [stderr] ${se.slice(-err)}` : '');
}

/** (#48, v0.38.4) Whether a regression block failed on a test run (a run exited non-zero), the one case where the
 *  base may fail the same way. Not a run that only changed the working tree. */
function failedOnARun(o: RegressionOutcome | null): boolean {
  return o !== null && !o.ok && o.why === 'failed' && o.failed !== undefined && o.failed.runs.some((x) => x.exit_code !== 0);
}

/** (#48, v0.38.4) The user's notice for a regression that failed on a test run (Korean, user-visible): the warn switch
 *  for failures the base has too, until goodboy counts only new failures (plan N30). Empty for any other block. */
export function regressionNoticeHint(o: RegressionOutcome | null): string {
  return failedOnARun(o)
    ? ' 바뀌기 전 커밋에서도 같은 테스트가 실패한다면 GOODBOY_PUSH_REGRESSION=warn으로 경고만 받을 수 있어요(새로 생긴 실패만 세는 기능이 나오기 전까지).'
    : '';
}

/** `warned`: the hook's warn mode is on (`GOODBOY_PUSH_REGRESSION=warn`), so the message is a warning and never offers
 *  the switch again. */
export function regressionMessage(
  what: string,
  o: Extract<RegressionOutcome, { ok: false }>,
  cliPath: string,
  tester: string,
  warned = false,
): string {
  const rev = o.rev === ':worktree' ? 'the working tree as it is' : o.rev;
  if (o.why === 'failed') {
    const bad = o.failed!.runs.find((x) => x.exit_code !== 0);
    const why = bad
      ? `\`${bad.command}\` exited ${bad.exit_code}. Last output: ${outputSummary(bad.output_tail)}`
      : `the run changed the working tree (${(o.failed!.changed_files ?? []).slice(0, 5).join(', ') || 'unknown files'}), so it proves neither tree; ignore or commit what the tests generate`;
    // (#48) Failures the base has too are not the change's; until goodboy counts only new failures, the user may switch
    //   the check to a warning. Only the user: the model never sets it.
    const baseHint =
      failedOnARun(o) && !warned
        ? ' If the same runs fail the same way on the commit the change started from, the failures are not this ' +
          "change's: tell the user, who may set `GOODBOY_PUSH_REGRESSION=warn` (this check then only warns, about any " +
          'failure, new ones too) until goodboy counts only new failures; ' +
          'never set it yourself.'
        : '';
    return (
      `${what} hands off ${rev}, whose full regression failed: ${why} Fix the cause (a failing test is never ` +
      `weakened or skipped to pass), run the regression again, then hand off.${baseHint} (push regression check, I4)`
    );
  }
  return (
    `${what} hands off ${rev} without a passing full regression of exactly that content ` +
    `(tree ${o.tree.slice(0, 10)}). Have ${tester} run \`bun "${cliPath}" regression\` from this session's directory ` +
    '(the check reads the records there): goodboy runs the ' +
    "project's whole test command, times it and records it with the tree (run it in the background when the suite is long). " +
    'A commit made after it still matches; any edit after it does not. (push regression check, I4)'
  );
}
