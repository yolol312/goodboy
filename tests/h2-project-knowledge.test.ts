// H2 project knowledge (track H §14.3): the policy file and doc map, the files a session starts
// with, what SessionStart puts in (O1b replaced the read gate; the injection itself is in
// o1b-knowledge-injection.test.ts), and the skill's done check. Repos and session dirs are temporary.
import { afterEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { knowledgeRoot, readDocMap, validateKnowledge } from '../lib/project-knowledge';
import { loadRequired } from '../lib/knowledge-inject';

/** The files SessionStart puts in (absolute paths, in order), through the loader the hooks use. */
const requiredKnowledgeFiles = (root: string): string[] => loadRequired(root).loaded.map((f) => f.abs);
/** The listed files that exist but cannot be put in, for the notice. */
const unreadableKnowledgeFiles = (root: string): string[] => loadRequired(root).unreadable;

const ROOT = resolve(import.meta.dir, '..');
const dirs: string[] = [];
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
  delete process.env.GOODBOY_POLICY_GATE;
});

function tmp(): string {
  const d = realpathSync(mkdtempSync(join(tmpdir(), 'goodboy-h2-')));
  dirs.push(d);
  return d;
}
function sid(): string {
  const s = `h2${Math.random().toString(36).slice(2, 10)}`;
  dirs.push(join(tmpdir(), `goodboy-session-${s}`));
  return s;
}

const POLICY = [
  '# Policy',
  '',
  '## P1 Tests before push',
  '- decide: ai',
  '- source: CLAUDE.md:12',
  '- date: 2026-10-15',
  '- checked: 2026-10-15',
  '- evidence: bun test',
  'Every push carries a passing layer-1 result.',
  '',
].join('\n');

/** A project with policy.md and a doc map naming ARCH.md as session-start. */
function project(): string {
  const d = tmp();
  mkdirSync(join(d, '.git'));
  mkdirSync(join(d, '.goodboy'));
  writeFileSync(join(d, '.goodboy', 'policy.md'), POLICY);
  writeFileSync(join(d, 'ARCH.md'), 'a\nb\nc\n');
  writeFileSync(
    join(d, '.goodboy', 'docs.json'),
    JSON.stringify({ docs: [{ path: '.goodboy/policy.md', session_start: true, covers: [] }, { path: 'ARCH.md', session_start: true, covers: ['src/**'] }, { path: '../outside.md', session_start: true }] }),
  );
  return d;
}

describe('files', () => {
  test('the root: the nearest policy file up, else the git top, else the cwd', () => {
    const d = project();
    mkdirSync(join(d, 'pkg', 'src'), { recursive: true });
    expect(knowledgeRoot(join(d, 'pkg', 'src'))).toEqual({ root: d, policyExists: true });
    const g = tmp();
    mkdirSync(join(g, '.git'));
    mkdirSync(join(g, 'sub'));
    expect(knowledgeRoot(join(g, 'sub'))).toEqual({ root: g, policyExists: false });
  });

  test('required files: the policy and existing session-start docs inside the project', () => {
    const d = project();
    expect(requiredKnowledgeFiles(d)).toEqual([join(d, '.goodboy', 'policy.md'), join(d, 'ARCH.md')]);
    writeFileSync(join(d, '.goodboy', 'docs.json'), '{oops');
    expect(readDocMap(d).problem).toContain('cannot be read');
    expect(requiredKnowledgeFiles(d)).toEqual([join(d, '.goodboy', 'policy.md')]);
  });
});

describe('files that cannot be put in', () => {
  test('a file that is no readable text is not required; the notice names it', () => {
    const d = project();
    mkdirSync(join(d, 'DIR.md'));
    writeFileSync(join(d, 'BIN.md'), Buffer.from([0x50, 0x00, 0x01]));
    writeFileSync(join(d, 'SPEC.pdf'), '%PDF-1.4');
    writeFileSync(
      join(d, '.goodboy', 'docs.json'),
      JSON.stringify({ docs: ['.goodboy/policy.md', 'DIR.md', 'BIN.md', 'SPEC.pdf'].map((path) => ({ path, session_start: true })) }),
    );
    expect(requiredKnowledgeFiles(d)).toEqual([join(d, '.goodboy', 'policy.md')]);
    expect(unreadableKnowledgeFiles(d).sort()).toEqual([join(d, 'BIN.md'), join(d, 'DIR.md'), join(d, 'SPEC.pdf')]);
  });
});

async function hook(name: string, cwd: string, payload: Record<string, unknown>) {
  const p = Bun.spawn(['bun', join(ROOT, 'hooks', `${name}.ts`)], {
    cwd,
    stdin: new TextEncoder().encode(JSON.stringify({ cwd, ...payload })),
    stdout: 'pipe',
    stderr: 'pipe',
    env: { ...process.env, GOODBOY_DISABLE_DELEGATION: '1', GOODBOY_REASONING_GATE: 'off', GOODBOY_AUTOVALIDATE: 'off' },
  });
  const out = await new Response(p.stdout).text();
  await p.exited;
  return JSON.parse(out || '{}') as { systemMessage?: string; hookSpecificOutput?: { additionalContext?: string; permissionDecision?: string } };
}

describe('through the hooks', () => {
  test('SessionStart puts the files in; no tool is denied for not having read them', async () => {
    const d = project();
    const s = sid();
    const start = await hook('session-start', d, { session_id: s, hook_event_name: 'SessionStart', source: 'startup' });
    const ctx = start.hookSpecificOutput?.additionalContext ?? '';
    expect(ctx).toContain('<<< BEGIN .goodboy/policy.md');
    expect(ctx).toContain('<<< BEGIN ARCH.md');
    const bash = { session_id: s, hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'ls' }, tool_use_id: 'b1' };
    expect((await hook('pre-tool-use', d, bash)).hookSpecificOutput?.permissionDecision).not.toBe('deny');
    const agent = { session_id: s, hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_input: { subagent_type: 'goodboy:build-backend', prompt: 'do it', description: 'x' }, tool_use_id: 'a1' };
    expect((await hook('pre-tool-use', d, agent)).hookSpecificOutput?.permissionDecision).not.toBe('deny');
  }, 60_000);

  test('a project without a policy file gets the create-mode notice, in Korean for the user', async () => {
    const g = tmp();
    mkdirSync(join(g, '.git'));
    const start = await hook('session-start', g, { session_id: sid(), hook_event_name: 'SessionStart', source: 'compact' });
    expect(start.hookSpecificOutput?.additionalContext ?? '').toContain('keep-project-knowledge skill in create mode');
    expect(start.systemMessage ?? '').toContain('정책 파일');
  }, 20_000);
});

describe("the skill's done check", () => {
  test('entries need decide, source, date, checked (and evidence for ai); the map marks the policy', () => {
    const d = project();
    expect(validateKnowledge(d)).toEqual([]);
    writeFileSync(join(d, '.goodboy', 'policy.md'), '## P2 Naming\n- decide: maybe\n- source: x\n');
    expect(validateKnowledge(d)).toEqual(['entry "P2 Naming" has no date: line', 'entry "P2 Naming" has no checked: line', 'entry "P2 Naming" has decide: maybe (ai or human)']);
    // An empty value does not borrow the next line.
    writeFileSync(join(d, '.goodboy', 'policy.md'), '## P3 X\n- decide: human\n- source:\n- date: 2026-10-15\n- checked: 2026-10-15\n');
    expect(validateKnowledge(d)).toEqual(['entry "P3 X" has no source: line']);
    writeFileSync(join(d, '.goodboy', 'docs.json'), JSON.stringify({ docs: [] }));
    expect(validateKnowledge(d)).toContain('.goodboy/docs.json does not list .goodboy/policy.md with "session_start": true');
    const cli = Bun.spawnSync(['bun', join(ROOT, 'lib', 'cli.ts'), 'knowledge-check'], { cwd: d, stdout: 'pipe', stderr: 'pipe' });
    expect(cli.exitCode).toBe(1);
    expect(JSON.parse(cli.stdout.toString()).ok).toBe(false);
  });
});
