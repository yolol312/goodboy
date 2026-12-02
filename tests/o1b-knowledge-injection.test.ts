// O1b (plan §22.3): the project knowledge files' content is put into the session's context instead of
// a read gate: SessionStart at every source, again before the next tool call (PostToolUse) and at the
// next turn (UserPromptSubmit) when a file changed, all within one 9,500 character budget; the main
// session's own edit updates the record silently, a subagent's does not.
//
// The lib logic runs in process (real files, a session dir under the OS temp dir); the hook wiring runs
// in spawned hooks with TMPDIR pointed at a temp dir of the test.
import { afterEach, describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  composeSessionContext,
  KNOWLEDGE_CONTEXT_CAP,
  KNOWLEDGE_RECORD_FILE,
  knowledgeChanges,
  knowledgeInjectionOn,
  knowledgeSessionNotice,
  withKnowledgeChanges,
} from '../lib/knowledge-inject';
import { restoreGateState, snapshotGateState } from '../lib/state-guard';
import { readUnder } from '../lib/private-files';
import { readRegularBytes } from '../lib/safe-read';

const ROOT = resolve(import.meta.dir, '..');
const dirs: string[] = [];
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
  delete process.env.GOODBOY_POLICY_GATE;
});

function tmp(): string {
  const d = realpathSync(mkdtempSync(join(tmpdir(), 'goodboy-o1b-')));
  dirs.push(d);
  return d;
}
function sid(): string {
  const s = `o1b${Math.random().toString(36).slice(2, 10)}`;
  dirs.push(join(tmpdir(), `goodboy-session-${s}`));
  return s;
}
const sha = (text: string): string => createHash('sha256').update(text).digest('hex');

const POLICY = ['# Policy', '', '## P1 Tests before push', '- decide: ai', '- source: CLAUDE.md:12', '- date: 2026-10-15', '- checked: 2026-10-15', '- evidence: bun test', 'Every push carries a passing layer-1 result.', ''].join('\n');

/** A project with policy.md and a doc map listing it and `docs` (path to text) as session-start. */
function project(docs: Record<string, string> = {}, policy = POLICY): string {
  const d = tmp();
  mkdirSync(join(d, '.git'));
  mkdirSync(join(d, '.goodboy'));
  writeFileSync(join(d, '.goodboy', 'policy.md'), policy);
  for (const [path, text] of Object.entries(docs)) writeFileSync(join(d, path), text);
  writeFileSync(join(d, '.goodboy', 'docs.json'), JSON.stringify({ docs: [{ path: '.goodboy/policy.md', session_start: true, covers: [] }, ...Object.keys(docs).map((path) => ({ path, session_start: true, covers: [] }))] }));
  return d;
}

/** Rewrites a file and moves its mtime forward, so the change is seen whatever the clock's grain. */
function change(file: string, text: string, ahead = 5): void {
  writeFileSync(file, text);
  const t = new Date(Date.now() + ahead * 1000);
  utimesSync(file, t, t);
}

describe('SessionStart content', () => {
  test('each file with its relative path, a 12-hex sha256, its line count and markers around the exact content', () => {
    const arch = 'alpha\nbeta\ngamma';
    const d = project({ 'ARCH.md': arch });
    const n = knowledgeSessionNotice(d, sid());
    const ctx = n.context!;
    expect(ctx).toContain(`<<< BEGIN .goodboy/policy.md | sha256 ${sha(POLICY).slice(0, 12)} | 9 lines >>>\n${POLICY}<<< END .goodboy/policy.md | sha256 ${sha(POLICY).slice(0, 12)} >>>`);
    // A file without a final newline gets one before the END line; the hash is of the file as it is.
    expect(ctx).toContain(`<<< BEGIN ARCH.md | sha256 ${sha(arch).slice(0, 12)} | 3 lines >>>\n${arch}\n<<< END ARCH.md | sha256 ${sha(arch).slice(0, 12)} >>>`);
    // policy.md comes first.
    expect(ctx.indexOf('<<< BEGIN .goodboy/policy.md')).toBeLessThan(ctx.indexOf('<<< BEGIN ARCH.md'));
    expect(ctx).not.toContain('Read these project knowledge files');
    expect(ctx.length).toBeLessThanOrEqual(KNOWLEDGE_CONTEXT_CAP);
  });

  test('the size and doc-map warnings stay; a file that is no text is named, not shown', () => {
    const long = ['# P', ...Array.from({ length: 205 }, (_, i) => `l${i}`)].join('\n') + '\n';
    const d = project({}, long);
    writeFileSync(join(d, 'BIN.md'), Buffer.from([0x50, 0x00, 0x01]));
    writeFileSync(join(d, '.goodboy', 'docs.json'), JSON.stringify({ docs: [{ path: '.goodboy/policy.md', session_start: true }, { path: 'BIN.md', session_start: true }] }));
    const ctx = knowledgeSessionNotice(d, sid()).context!;
    expect(ctx).toContain('.goodboy/policy.md has 206 lines, over its budget of 200');
    expect(ctx).toContain('Not shown (not readable as text): BIN.md');
    expect(ctx).not.toContain('<<< BEGIN BIN.md');
    writeFileSync(join(d, '.goodboy', 'docs.json'), '{oops');
    expect(knowledgeSessionNotice(d, sid()).context!).toContain('Doc map problem: .goodboy/docs.json cannot be read');
  });

  test('no policy file: the create-mode offer, as before; a non-project directory: nothing', () => {
    const g = tmp();
    mkdirSync(join(g, '.git'));
    const n = knowledgeSessionNotice(g, sid());
    expect(n.context).toContain('keep-project-knowledge skill in create mode');
    expect(n.systemMessage).toContain('정책 파일');
    const d = project();
    writeFileSync(join(d, 'CLAUDE.md'), 'goodboy: non-project\n');
    expect(knowledgeSessionNotice(d, sid())).toEqual({});
  });

  test('GOODBOY_POLICY_GATE=off turns the injection off', () => {
    expect(knowledgeInjectionOn({})).toBe(true);
    expect(knowledgeInjectionOn({ GOODBOY_POLICY_GATE: ' OFF ' })).toBe(false);
    const d = project();
    const s = sid();
    knowledgeSessionNotice(d, s);
    change(join(d, '.goodboy', 'policy.md'), POLICY + 'more\n');
    expect(knowledgeChanges({ cwd: d, sessionId: s, room: 9000, env: { GOODBOY_POLICY_GATE: 'off' } })).toBeNull();
    expect(knowledgeChanges({ cwd: d, sessionId: s, room: 9000 })).not.toBeNull();
  });
});

describe('the budget', () => {
  const big = (n: number, tag: string) => Array.from({ length: n }, (_, i) => `${tag} line ${i} ${'x'.repeat(40)}`).join('\n') + '\n';

  test('a file that does not fit WHOLE is never cut: one line says to Read it, with path, size and why', () => {
    const text = big(400, 'BIGDOC'); // about 19 KB
    const d = project({ 'BIG.md': text });
    const ctx = knowledgeSessionNotice(d, sid()).context!;
    expect(ctx.length).toBeLessThanOrEqual(KNOWLEDGE_CONTEXT_CAP);
    expect(ctx).toContain('<<< BEGIN .goodboy/policy.md'); // the small one still fits
    expect(ctx).not.toContain('<<< BEGIN BIG.md');
    expect(ctx).not.toContain('BIGDOC line 0 '); // no part of it
    const line = ctx.split('\n').find((l) => l.startsWith('BIG.md is not shown'))!;
    expect(line).toContain(`${Buffer.byteLength(text)} bytes`);
    expect(line).toContain('400 lines');
    expect(line).toContain('over what fits in this message');
    expect(line).toContain(`Read ${join(d, 'BIG.md')} in full`);
  });

  test('no budget cuts a file: whole between its markers or one line, and the total never exceeds the budget', () => {
    const a = big(30, 'AAA');
    const b = big(12, 'BBB');
    const d = project({ 'A.md': a, 'B.md': b });
    const wholeLength = knowledgeSessionNotice(d, sid(), 1_000_000).context!.length;
    let sawWhole = 0;
    let sawPointer = 0;
    for (let budget = 0; budget <= wholeLength + 5; budget += 37) {
      const { context } = knowledgeSessionNotice(d, sid(), budget);
      if (context === undefined) continue;
      expect(context.length).toBeLessThanOrEqual(budget);
      for (const [name, text, tag] of [['.goodboy/policy.md', POLICY, 'P1 Tests before push'], ['A.md', a, 'AAA line 0 '], ['B.md', b, 'BBB line 0 ']] as const) {
        const whole = context.includes(`${text}<<< END ${name} |`);
        const pointer = context.includes(`${name} is not shown`);
        // Exactly one of the two, and a file that is not whole shows none of its lines.
        expect([name, whole !== pointer]).toEqual([name, true]);
        if (!whole) expect(context.includes(tag)).toBe(false);
        if (whole) sawWhole++;
        else sawPointer++;
      }
    }
    expect(sawWhole).toBeGreaterThan(0);
    expect(sawPointer).toBeGreaterThan(0);
  });

  test('a file fits at exactly its size and is a pointer one character below', () => {
    const d = project();
    const s = sid();
    const exact = knowledgeSessionNotice(d, s, 1_000_000).context!.length;
    expect(knowledgeSessionNotice(d, s, exact).context).toContain('<<< END .goodboy/policy.md');
    expect(knowledgeSessionNotice(d, s, exact - 1).context).not.toContain('<<< END .goodboy/policy.md');
  });

  test('the joined SessionStart context never exceeds the cap, whatever the other parts hold', () => {
    const d = project({ 'BIG.md': big(400, 'BIGDOC'), 'MID.md': big(60, 'MIDDOC') });
    const decisions = 'D'.repeat(2600);
    for (const others of [[], [decisions], [decisions, 'T'.repeat(400), 'I'.repeat(300)], ['D'.repeat(4000), 'T'.repeat(3000), 'I'.repeat(2400)], ['Z'.repeat(9400)], ['Z'.repeat(9600), 'small']]) {
      const out = composeSessionContext(others, (budget) => knowledgeSessionNotice(d, sid(), budget).context);
      expect(out.length).toBeLessThanOrEqual(KNOWLEDGE_CONTEXT_CAP);
    }
    // The others are built first: they are whole and in order, and the knowledge takes the rest.
    const out = composeSessionContext([decisions, 'tier', null, 'inbox'], (budget) => knowledgeSessionNotice(d, sid(), budget).context);
    expect(out.endsWith(`${decisions}\n\ntier\n\ninbox`)).toBe(true);
    expect(out.length).toBeGreaterThan(decisions.length + 100);
    expect(composeSessionContext(['a', 'b'], () => undefined)).toBe('a\n\nb');
    // A part that does not fit is dropped whole, never cut.
    expect(composeSessionContext(['x'.repeat(9400), 'y'.repeat(200), 'z'], () => undefined, 9500)).toBe(`${'x'.repeat(9400)}\n\nz`);
    expect(composeSessionContext(['x'.repeat(9600)], (b) => 'k'.repeat(b))).toBe('k'.repeat(9500));
    // A knowledge string longer than its budget is dropped.
    expect(composeSessionContext(['a'], (b) => 'k'.repeat(b + 1))).toBe('a');
  });

  test('the cap is the documented one', () => {
    expect(KNOWLEDGE_CONTEXT_CAP).toBe(9500);
  });
});

describe('a changed file is put in again', () => {
  test('after an outside change the new content comes once, then nothing until the next change', () => {
    const d = project({ 'ARCH.md': 'a\nb\n' });
    const s = sid();
    knowledgeSessionNotice(d, s);
    expect(knowledgeChanges({ cwd: d, sessionId: s, room: 9000 })).toBeNull(); // nothing changed: a stat
    change(join(d, 'ARCH.md'), 'a\nb\nc\n');
    const text = knowledgeChanges({ cwd: d, sessionId: s, room: 9000 })!;
    expect(text).toContain('changed on disk');
    expect(text).toContain(`<<< BEGIN ARCH.md | sha256 ${sha('a\nb\nc\n').slice(0, 12)} | 3 lines >>>\na\nb\nc\n<<< END ARCH.md`);
    expect(text).not.toContain('<<< BEGIN .goodboy/policy.md'); // only the changed one
    expect(knowledgeChanges({ cwd: d, sessionId: s, room: 9000 })).toBeNull();
    change(join(d, 'ARCH.md'), 'a\nb\nc\nd\n', 10);
    expect(knowledgeChanges({ cwd: d, sessionId: s, room: 9000 })).toContain('d\n<<< END ARCH.md');
  });

  test('the same content rewritten (a new mtime) is not put in again', () => {
    const d = project();
    const s = sid();
    knowledgeSessionNotice(d, s);
    change(join(d, '.goodboy', 'policy.md'), POLICY);
    expect(knowledgeChanges({ cwd: d, sessionId: s, room: 9000 })).toBeNull();
    // …and the record took the new stat, so the next call is a plain stat again.
    expect(knowledgeChanges({ cwd: d, sessionId: s, room: 9000 })).toBeNull();
  });

  test('a file that got only the Read line is not repeated until it changes; a change that fits is put in whole', () => {
    const d = project({ 'BIG.md': 'b'.repeat(11_000) + '\n' });
    const s = sid();
    expect(knowledgeSessionNotice(d, s).context).toContain('BIG.md is not shown');
    expect(knowledgeChanges({ cwd: d, sessionId: s, room: 9000 })).toBeNull();
    change(join(d, 'BIG.md'), 'b'.repeat(12_000) + '\n');
    const again = knowledgeChanges({ cwd: d, sessionId: s, room: 9000 })!;
    expect(again).toContain('BIG.md is not shown');
    expect(knowledgeChanges({ cwd: d, sessionId: s, room: 9000 })).toBeNull();
    change(join(d, 'BIG.md'), 'small now\n', 10);
    expect(knowledgeChanges({ cwd: d, sessionId: s, room: 9000 })).toContain('<<< BEGIN BIG.md');
  });

  test('a new session-start doc, a listed file that appears, and a new policy file are put in', () => {
    const d = project();
    const s = sid();
    knowledgeSessionNotice(d, s);
    writeFileSync(join(d, 'NEW.md'), 'new doc\n');
    change(join(d, '.goodboy', 'docs.json'), JSON.stringify({ docs: [{ path: '.goodboy/policy.md', session_start: true }, { path: 'NEW.md', session_start: true }, { path: 'LATER.md', session_start: true }] }));
    const first = knowledgeChanges({ cwd: d, sessionId: s, room: 9000 })!;
    expect(first).toContain('<<< BEGIN NEW.md');
    expect(first).not.toContain('<<< BEGIN .goodboy/policy.md');
    expect(knowledgeChanges({ cwd: d, sessionId: s, room: 9000 })).toBeNull();
    writeFileSync(join(d, 'LATER.md'), 'later doc\n'); // listed, absent at the record, now there
    expect(knowledgeChanges({ cwd: d, sessionId: s, room: 9000 })).toContain('<<< BEGIN LATER.md');
  });

  test('no record at all (a session from before the update) puts every file in', () => {
    const d = project({ 'ARCH.md': 'a\n' });
    const text = knowledgeChanges({ cwd: d, sessionId: sid(), room: 9000 })!;
    expect(text).toContain('<<< BEGIN .goodboy/policy.md');
    expect(text).toContain('<<< BEGIN ARCH.md');
  });

  test('without room, nothing is sent and the record stays, so a later call with room sends it', () => {
    const d = project();
    const s = sid();
    knowledgeSessionNotice(d, s);
    change(join(d, '.goodboy', 'policy.md'), POLICY + 'more\n');
    expect(knowledgeChanges({ cwd: d, sessionId: s, room: 20 })).toBeNull();
    expect(knowledgeChanges({ cwd: d, sessionId: s, room: 9000 })).toContain('more\n<<< END');
    // A room for the pointer line only: the file is not cut; the line stands in and is not repeated.
    change(join(d, '.goodboy', 'policy.md'), POLICY + `${'even more '.repeat(100)}\n`, 10);
    const tight = knowledgeChanges({ cwd: d, sessionId: s, room: 700 })!;
    expect(tight.length).toBeLessThanOrEqual(700);
    expect(tight).toContain('.goodboy/policy.md is not shown');
    expect(knowledgeChanges({ cwd: d, sessionId: s, room: 9000 })).toBeNull();
  });

  test('withKnowledgeChanges joins what is there with the new content within the cap', () => {
    const d = project({ 'BIG.md': 'b'.repeat(12_000) + '\n' });
    const s = sid();
    knowledgeSessionNotice(d, s);
    expect(withKnowledgeChanges('existing', { cwd: d, sessionId: s })).toBe('existing');
    expect(withKnowledgeChanges(undefined, { cwd: d, sessionId: s })).toBeUndefined();
    change(join(d, '.goodboy', 'policy.md'), POLICY + 'one\n');
    change(join(d, 'BIG.md'), 'c'.repeat(13_000) + '\n');
    const out = withKnowledgeChanges('E'.repeat(500), { cwd: d, sessionId: s })!;
    expect(out.startsWith('E'.repeat(500) + '\n\n')).toBe(true);
    expect(out.length).toBeLessThanOrEqual(KNOWLEDGE_CONTEXT_CAP);
    expect(out).toContain('one\n<<< END .goodboy/policy.md');
    expect(out).toContain('BIG.md is not shown'); // too big for what is left: the line, never a cut file
    expect(out).not.toContain('cccc');
    // What is already there leaves no room: nothing is added, and the change waits for a call with room.
    change(join(d, '.goodboy', 'policy.md'), POLICY + 'two\n', 10);
    expect(withKnowledgeChanges('E'.repeat(9400), { cwd: d, sessionId: s })).toBe('E'.repeat(9400));
    expect(withKnowledgeChanges(undefined, { cwd: d, sessionId: s })).toContain('two\n<<< END');
  });

  test('a non-project directory and a project without a policy file get nothing', () => {
    const d = project();
    const s = sid();
    knowledgeSessionNotice(d, s);
    change(join(d, '.goodboy', 'policy.md'), POLICY + 'more\n');
    writeFileSync(join(d, 'CLAUDE.md'), 'goodboy: non-project\n');
    expect(knowledgeChanges({ cwd: d, sessionId: sid(), room: 9000 })).toBeNull();
    const g = tmp();
    mkdirSync(join(g, '.git'));
    expect(knowledgeChanges({ cwd: g, sessionId: sid(), room: 9000 })).toBeNull();
  });

  test('the main session\'s own edit updates the record silently; another file\'s change still comes', () => {
    const d = project({ 'ARCH.md': 'a\n' });
    const s = sid();
    knowledgeSessionNotice(d, s);
    const policy = join(d, '.goodboy', 'policy.md');
    change(policy, POLICY + 'mine\n');
    expect(knowledgeChanges({ cwd: d, sessionId: s, room: 9000, ownEdited: [policy] })).toBeNull();
    expect(knowledgeChanges({ cwd: d, sessionId: s, room: 9000 })).toBeNull(); // and it stays known
    change(policy, POLICY + 'mine\nand a subagent\'s\n', 10);
    change(join(d, 'ARCH.md'), 'a\nb\n');
    const text = knowledgeChanges({ cwd: d, sessionId: s, room: 9000, ownEdited: [join(d, 'ARCH.md')] })!;
    expect(text).toContain("and a subagent's\n<<< END .goodboy/policy.md");
    expect(text).not.toContain('<<< BEGIN ARCH.md');
  });

  test('SessionStart writes the record fresh (a compaction puts everything in again)', () => {
    const d = project({ 'ARCH.md': 'a\n' });
    const s = sid();
    knowledgeSessionNotice(d, s);
    change(join(d, 'ARCH.md'), 'a\nb\n');
    expect(knowledgeChanges({ cwd: d, sessionId: s, room: 9000 })).not.toBeNull();
    const again = knowledgeSessionNotice(d, s).context!;
    expect(again).toContain('<<< BEGIN ARCH.md');
    expect(again).toContain('<<< BEGIN .goodboy/policy.md');
    expect(knowledgeChanges({ cwd: d, sessionId: s, room: 9000 })).toBeNull();
  });
});

describe('review fixes (O1b security and quality reviews)', () => {
  const SECRET = 'TOP-SECRET-OUTSIDE-CONTENT';

  test('S1: a link at policy.md that points outside the project is not followed', () => {
    const d = project();
    const outside = tmp();
    writeFileSync(join(outside, 'secret.md'), `${SECRET}\n`);
    rmSync(join(d, '.goodboy', 'policy.md'));
    symlinkSync(join(outside, 'secret.md'), join(d, '.goodboy', 'policy.md'));
    const s = sid();
    const n = knowledgeSessionNotice(d, s);
    expect(n.context ?? '').not.toContain(SECRET);
    expect(n.context ?? '').toContain('link that leaves the project');
    expect(knowledgeChanges({ cwd: d, sessionId: sid(), room: 9000 }) ?? '').not.toContain(SECRET);
  });

  test('S1: a link at a session-start doc entry that points outside is not followed, and a link that stays inside works', () => {
    const d = project({ 'REAL.md': 'real doc\n' });
    const outside = tmp();
    writeFileSync(join(outside, 'secret.md'), `${SECRET}\n`);
    symlinkSync(join(outside, 'secret.md'), join(d, 'OUT.md'));
    symlinkSync(join(d, 'REAL.md'), join(d, 'IN.md'));
    writeFileSync(join(d, '.goodboy', 'docs.json'), JSON.stringify({ docs: ['.goodboy/policy.md', 'OUT.md', 'IN.md'].map((path) => ({ path, session_start: true })) }));
    const s = sid();
    const ctx = knowledgeSessionNotice(d, s).context!;
    expect(ctx).not.toContain(SECRET);
    expect(ctx).not.toContain('<<< BEGIN OUT.md');
    expect(ctx).toContain('<<< BEGIN IN.md');
    expect(ctx).toContain('real doc\n<<< END IN.md');
    // A file that turns into an outside link after the record is not put in either.
    unlinkSync(join(d, 'IN.md'));
    symlinkSync(join(outside, 'secret.md'), join(d, 'IN.md'));
    expect(knowledgeChanges({ cwd: d, sessionId: s, room: 9000 }) ?? '').not.toContain(SECRET);
  });

  test('S1: a linked .goodboy directory that points outside is not followed either', () => {
    const d = tmp();
    mkdirSync(join(d, '.git'));
    const outside = tmp();
    writeFileSync(join(outside, 'policy.md'), `${SECRET}\n`);
    symlinkSync(outside, join(d, '.goodboy'));
    expect(knowledgeSessionNotice(d, sid()).context ?? '').not.toContain(SECRET);
  });

  test('S2: a doc whose name starts with two dots is listed, one that leaves the root by .. is not', () => {
    const d = project({ '..notes.md': 'dots doc\n' });
    writeFileSync(join(d, '..up.md'), 'x');
    const ctx = knowledgeSessionNotice(d, sid()).context!;
    expect(ctx).toContain('<<< BEGIN ..notes.md');
    writeFileSync(join(d, '.goodboy', 'docs.json'), JSON.stringify({ docs: [{ path: '.goodboy/policy.md', session_start: true }, { path: '../outside.md', session_start: true }] }));
    expect(knowledgeSessionNotice(d, sid()).context!).not.toContain('outside.md');
  });

  test('S4: a record with a null, mistyped or missing entry does not stop re-injection; the bad entry counts as not sent', () => {
    const d = project({ 'ARCH.md': 'a\n' });
    const s = sid();
    knowledgeSessionNotice(d, s);
    const rec = join(tmpdir(), `goodboy-session-${s}`, KNOWLEDGE_RECORD_FILE);
    const good = JSON.parse(readFileSync(rec, 'utf8')) as { root: string; docMap: unknown; files: Record<string, Record<string, unknown>>; others: Record<string, unknown> };
    const policy = join(d, '.goodboy', 'policy.md');
    const arch = join(d, 'ARCH.md');
    const bad: Record<string, unknown>[] = [
      { ...good, files: { [policy]: null, [arch]: good.files[arch] } },
      { ...good, files: { [policy]: 'x', [arch]: { hash: 1, sent: 'content', mtimeMs: 'a', size: null } } },
      { ...good, files: [] },
      { ...good, others: { 'x.md': 'bad' }, docMap: 'bad' },
      { ...good, files: { [policy]: { ...good.files[policy], sent: 'maybe' }, [arch]: good.files[arch] } },
      null as unknown as Record<string, unknown>,
    ];
    for (const r of bad) {
      writeFileSync(rec, JSON.stringify(r));
      // Whatever the record says, the call returns (no throw), and a file the record cannot vouch for is put in.
      const out = knowledgeChanges({ cwd: d, sessionId: s, room: 9000 });
      if (r !== null && Array.isArray((r as { files: unknown }).files) === false && (r as { files: Record<string, unknown> }).files[policy] !== good.files[policy]) {
        expect(out ?? '').toContain('<<< BEGIN .goodboy/policy.md');
      }
      // After it, the record is whole again and the next call is quiet.
      expect(knowledgeChanges({ cwd: d, sessionId: s, room: 9000 })).toBeNull();
    }
    // A later change is still put in.
    change(arch, 'a\nb\n');
    expect(knowledgeChanges({ cwd: d, sessionId: s, room: 9000 })).toContain('b\n<<< END ARCH.md');
  });

  test('Q4: non-UTF-8 bytes show as U+FFFD while the hash is of the raw bytes; a missing final newline is added', () => {
    const d = project();
    const raw = Buffer.concat([Buffer.from('caf'), Buffer.from([0xe9]), Buffer.from('\nlast')]);
    writeFileSync(join(d, 'LATIN.md'), raw);
    writeFileSync(join(d, '.goodboy', 'docs.json'), JSON.stringify({ docs: ['.goodboy/policy.md', 'LATIN.md'].map((path) => ({ path, session_start: true })) }));
    const ctx = knowledgeSessionNotice(d, sid()).context!;
    const hash = createHash('sha256').update(raw).digest('hex').slice(0, 12);
    expect(ctx).toContain(`<<< BEGIN LATIN.md | sha256 ${hash} | 2 lines >>>\ncaf\ufffd\nlast\n<<< END LATIN.md | sha256 ${hash} >>>`);
    expect(ctx).toContain('decoded as UTF-8');
    expect(ctx).not.toContain('exactly the text');
  });
});

describe('the record is guarded', () => {
  test('a Bash call that rewrites or removes it is put back, and one that makes it is undone', () => {
    const d = project();
    const s = sid();
    knowledgeSessionNotice(d, s);
    const rec = join(tmpdir(), `goodboy-session-${s}`, KNOWLEDGE_RECORD_FILE);
    const original = readFileSync(rec, 'utf8');
    snapshotGateState(s, 'toolu_k1');
    writeFileSync(rec, JSON.stringify({ root: d, docMap: null, files: {}, others: {} }));
    expect(restoreGateState(s, 'toolu_k1')).toContain(KNOWLEDGE_RECORD_FILE);
    expect(readFileSync(rec, 'utf8')).toBe(original);
    snapshotGateState(s, 'toolu_k2');
    rmSync(rec);
    expect(restoreGateState(s, 'toolu_k2')).toContain(KNOWLEDGE_RECORD_FILE);
    expect(readFileSync(rec, 'utf8')).toBe(original);
  });
});

// ── the hooks ───────────────────────────────────────────────────────────────────────────────────

interface HookOut {
  systemMessage?: string;
  hookSpecificOutput?: { additionalContext?: string; permissionDecision?: string };
}

async function hook(name: string, cwd: string, base: string, payload: Record<string, unknown>, env: Record<string, string> = {}): Promise<HookOut> {
  const p = Bun.spawn(['bun', join(ROOT, 'hooks', `${name}.ts`)], {
    cwd,
    stdin: new TextEncoder().encode(JSON.stringify({ cwd, ...payload })),
    stdout: 'pipe',
    stderr: 'pipe',
    env: { ...process.env, TMPDIR: base, GOODBOY_DISABLE_DELEGATION: '1', GOODBOY_REASONING_GATE: 'off', GOODBOY_AUTOVALIDATE: 'off', ...env },
  });
  const out = await new Response(p.stdout).text();
  await p.exited;
  return JSON.parse(out || '{}') as HookOut;
}

const ctxOf = (o: HookOut): string => o.hookSpecificOutput?.additionalContext ?? '';

describe('through the hooks', () => {
  test('SessionStart puts the content in at every source, within the cap, and writes the record', async () => {
    const d = project({ 'ARCH.md': 'a\nb\n' });
    for (const source of ['startup', 'resume', 'clear', 'compact']) {
      const base = tmp();
      const s = sid();
      const out = await hook('session-start', d, base, { session_id: s, hook_event_name: 'SessionStart', source });
      const ctx = ctxOf(out);
      expect([source, ctx.includes(`<<< BEGIN .goodboy/policy.md | sha256 ${sha(POLICY).slice(0, 12)} | 9 lines >>>`)]).toEqual([source, true]);
      expect([source, ctx.includes('<<< BEGIN ARCH.md')]).toEqual([source, true]);
      expect([source, ctx.includes('Decision authority')]).toEqual([source, true]);
      expect([source, ctx.length <= KNOWLEDGE_CONTEXT_CAP]).toEqual([source, true]);
      expect([source, existsSync(join(base, `goodboy-session-${s}`, KNOWLEDGE_RECORD_FILE))]).toEqual([source, true]);
    }
  }, 60_000);

  test('the cap holds with a big file in the project, and the file is one Read line', async () => {
    const d = project({ 'BIG.md': Array.from({ length: 500 }, (_, i) => `row ${i} ${'y'.repeat(30)}`).join('\n') + '\n' });
    const out = await hook('session-start', d, tmp(), { session_id: sid(), hook_event_name: 'SessionStart', source: 'startup' });
    const ctx = ctxOf(out);
    expect(ctx.length).toBeLessThanOrEqual(KNOWLEDGE_CONTEXT_CAP);
    expect(ctx).toContain('BIG.md is not shown');
    expect(ctx).not.toContain('row 0 ');
  }, 30_000);

  test('the off switch and a non-project directory put nothing in', async () => {
    const d = project();
    const off = await hook('session-start', d, tmp(), { session_id: sid(), hook_event_name: 'SessionStart', source: 'startup' }, { GOODBOY_POLICY_GATE: 'off' });
    expect(ctxOf(off)).toContain('Decision authority');
    expect(ctxOf(off)).not.toContain('<<< BEGIN');
    const np = project();
    writeFileSync(join(np, 'CLAUDE.md'), 'goodboy: non-project\n');
    const out = await hook('session-start', np, tmp(), { session_id: sid(), hook_event_name: 'SessionStart', source: 'startup' });
    expect(ctxOf(out)).not.toContain('<<< BEGIN');
  }, 30_000);

  test('PostToolUse: an outside change comes before the next call; none after the main session\'s own edit; a subagent\'s edit comes at the main session\'s next call', async () => {
    const d = project();
    const base = tmp();
    const s = sid();
    const policy = join(d, '.goodboy', 'policy.md');
    await hook('session-start', d, base, { session_id: s, hook_event_name: 'SessionStart', source: 'startup' });
    const post = (extra: Record<string, unknown>) => hook('post-tool-use', d, base, { session_id: s, hook_event_name: 'PostToolUse', tool_response: {}, ...extra });
    const ls = { tool_name: 'Bash', tool_input: { command: 'ls' } };
    expect(ctxOf(await post(ls))).toBe('');
    // An outside change (the user, a git operation): put in at the next call, once.
    change(policy, POLICY + 'user line\n');
    const first = ctxOf(await post(ls));
    expect(first).toContain('changed on disk');
    expect(first).toContain(`<<< BEGIN .goodboy/policy.md | sha256 ${sha(POLICY + 'user line\n').slice(0, 12)} | 10 lines >>>`);
    expect(first).toContain('user line\n<<< END');
    expect(ctxOf(await post(ls))).toBe('');
    // The main session's own Edit: silent.
    change(policy, POLICY + 'user line\nmy line\n', 10);
    expect(ctxOf(await post({ tool_name: 'Edit', tool_input: { file_path: policy, old_string: 'a', new_string: 'b' } }))).toBe('');
    expect(ctxOf(await post(ls))).toBe('');
    // A subagent's edit: its own call says nothing and keeps the record, the main session's next call gets it.
    change(policy, POLICY + 'user line\nmy line\nagent line\n', 20);
    const sub = { agent_id: 'agent-1', agent_type: 'goodboy:build-backend' };
    expect(ctxOf(await post({ ...sub, tool_name: 'Edit', tool_input: { file_path: policy, old_string: 'a', new_string: 'b' } }))).toBe('');
    expect(ctxOf(await post({ ...sub, tool_name: 'Bash', tool_input: { command: 'ls' } }))).toBe('');
    const next = ctxOf(await post(ls));
    expect(next).toContain('agent line\n<<< END .goodboy/policy.md');
    expect(ctxOf(await post(ls))).toBe('');
  }, 90_000);

  test('PostToolUse: a Write of a knowledge file by the main session is silent too; a Bash write is not', async () => {
    const d = project({ 'ARCH.md': 'a\n' });
    const base = tmp();
    const s = sid();
    await hook('session-start', d, base, { session_id: s, hook_event_name: 'SessionStart', source: 'startup' });
    const post = (extra: Record<string, unknown>) => hook('post-tool-use', d, base, { session_id: s, hook_event_name: 'PostToolUse', tool_response: {}, ...extra });
    change(join(d, 'ARCH.md'), 'a\nw\n');
    expect(ctxOf(await post({ tool_name: 'Write', tool_input: { file_path: join(d, 'ARCH.md'), content: 'a\nw\n' } }))).toBe('');
    change(join(d, 'ARCH.md'), 'a\nw\nsh\n', 10);
    expect(ctxOf(await post({ tool_name: 'Bash', tool_input: { command: 'echo sh >> ARCH.md' } }))).toContain('sh\n<<< END ARCH.md');
  }, 60_000);

  test('PostToolUse: the off switch and a non-project directory stay silent', async () => {
    const d = project();
    const base = tmp();
    const s = sid();
    await hook('session-start', d, base, { session_id: s, hook_event_name: 'SessionStart', source: 'startup' });
    change(join(d, '.goodboy', 'policy.md'), POLICY + 'x\n');
    const ls = { session_id: s, hook_event_name: 'PostToolUse', tool_response: {}, tool_name: 'Bash', tool_input: { command: 'ls' } };
    expect(ctxOf(await hook('post-tool-use', d, base, ls, { GOODBOY_POLICY_GATE: 'off' }))).toBe('');
    writeFileSync(join(d, 'CLAUDE.md'), 'goodboy: non-project\n');
    // The session started as a project and the marker came later without the user's evidence: still a project.
    expect(ctxOf(await hook('post-tool-use', d, base, ls))).toContain('x\n<<< END');
    const np = project();
    writeFileSync(join(np, 'CLAUDE.md'), 'goodboy: non-project\n');
    const base2 = tmp();
    const s2 = sid();
    await hook('session-start', np, base2, { session_id: s2, hook_event_name: 'SessionStart', source: 'startup' });
    change(join(np, '.goodboy', 'policy.md'), POLICY + 'x\n');
    expect(ctxOf(await hook('post-tool-use', np, base2, { ...ls, session_id: s2 }))).toBe('');
  }, 90_000);

  test('UserPromptSubmit: a change between turns comes with the next prompt, once', async () => {
    const d = project();
    const base = tmp();
    const s = sid();
    await hook('session-start', d, base, { session_id: s, hook_event_name: 'SessionStart', source: 'startup' });
    const prompt = (text: string) => hook('user-prompt-submit', d, base, { session_id: s, hook_event_name: 'UserPromptSubmit', prompt: text });
    expect(ctxOf(await prompt('hello'))).not.toContain('<<< BEGIN');
    change(join(d, '.goodboy', 'policy.md'), POLICY + 'edited between turns\n');
    const out = ctxOf(await prompt('hello again'));
    expect(out).toContain('edited between turns\n<<< END .goodboy/policy.md');
    expect(out.length).toBeLessThanOrEqual(KNOWLEDGE_CONTEXT_CAP);
    expect(ctxOf(await prompt('and again'))).not.toContain('<<< BEGIN');
    // A workflow command's prompt gets it too.
    change(join(d, '.goodboy', 'policy.md'), POLICY + 'edited again\n', 10);
    expect(ctxOf(await prompt('/goodboy:fix-bug the login fails'))).toContain('edited again\n<<< END');
  }, 60_000);
});

describe('readUnder: a read that a link cannot carry outside the project (O1b security delta review)', () => {
  test('a file inside is read; a link out, a linked dir out and a FIFO are not; a link that stays inside is', () => {
    const d = tmp();
    const out = tmp();
    writeFileSync(join(out, 'secret.md'), 'OUTSIDE\n');
    mkdirSync(join(out, 'sub'));
    writeFileSync(join(out, 'sub', 'doc.md'), 'OUTSIDE DIR\n');
    writeFileSync(join(d, 'in.md'), 'INSIDE\n');
    const got = readUnder(d, join(d, 'in.md'), 1024);
    expect(typeof got === 'object' ? got.bytes.toString('utf8') : got).toBe('INSIDE\n');
    symlinkSync(join(out, 'secret.md'), join(d, 'link.md'));
    expect(readUnder(d, join(d, 'link.md'), 1024)).toBe('absent');
    symlinkSync(join(out, 'sub'), join(d, 'sub'));
    expect(readUnder(d, join(d, 'sub', 'doc.md'), 1024)).toBe('absent');
    symlinkSync(join(d, 'in.md'), join(d, 'alias.md'));
    const alias = readUnder(d, join(d, 'alias.md'), 1024);
    expect(typeof alias === 'object' ? alias.bytes.toString('utf8') : alias).toBe('INSIDE\n');
    expect(readUnder(d, join(d, 'missing.md'), 1024)).toBe('absent');
    expect(readUnder(d, join(d, 'in.md'), 3)).toBe('refused');
    const fifo = join(d, 'pipe.md');
    if (Bun.spawnSync(['mkfifo', fifo]).exitCode === 0) expect(readUnder(d, fifo, 1024)).toBe('refused');
  });

  test('a link loop is refused and a path through a file is absent', () => {
    const d = tmp();
    symlinkSync(join(d, 'loop.md'), join(d, 'loop.md'));
    expect(readUnder(d, join(d, 'loop.md'), 1024)).toBe('refused');
    writeFileSync(join(d, 'plain.md'), 'x\n');
    expect(readUnder(d, join(d, 'plain.md', 'below.md'), 1024)).toBe('absent');
  });

  // The checks after the read, reached without a race: the read function swaps the file meanwhile.
  test('a dir swapped for an outside link during the read drops the read', () => {
    const d = tmp();
    const out = tmp();
    mkdirSync(join(d, 'sub'));
    writeFileSync(join(d, 'sub', 'doc.md'), 'INSIDE\n');
    mkdirSync(join(out, 'sub'));
    writeFileSync(join(out, 'sub', 'doc.md'), 'OUTSIDE\n');
    const swapDir: typeof readRegularBytes = (p, max, noFollow) => {
      const r = readRegularBytes(p, max, noFollow);
      renameSync(join(d, 'sub'), join(d, 'sub-real'));
      symlinkSync(join(out, 'sub'), join(d, 'sub'));
      return r;
    };
    expect(readUnder(d, join(d, 'sub', 'doc.md'), 1024, swapDir)).toBe('absent');
  });

  test('a file replaced by another during the read drops the read; so does one that is gone after it', () => {
    const d = tmp();
    const f = join(d, 'doc.md');
    writeFileSync(f, 'FIRST\n');
    const replace: typeof readRegularBytes = (p, max, noFollow) => {
      const r = readRegularBytes(p, max, noFollow);
      unlinkSync(f);
      writeFileSync(f, 'SECOND\n'); // a new file: another inode at the same real path
      return r;
    };
    expect(readUnder(d, f, 1024, replace)).toBe('absent');
    const remove: typeof readRegularBytes = (p, max, noFollow) => {
      const r = readRegularBytes(p, max, noFollow);
      unlinkSync(f);
      return r;
    };
    expect(readUnder(d, f, 1024, remove)).toBe('absent');
    writeFileSync(f, 'THIRD\n');
    const kept = readUnder(d, f, 1024, readRegularBytes);
    expect(typeof kept === 'object' ? kept.bytes.toString('utf8') : kept).toBe('THIRD\n');
  });
});
