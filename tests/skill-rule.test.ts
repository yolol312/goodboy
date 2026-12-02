import { afterEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { isWorkflowSkill, validateSkillGapNote } from '../lib/skill-rule';

// Track G workflow skills (plan §10.4). Since O1a (plan §22.3) no edit waits for a workflow skill; the
// skill records and the skill-gap note stay.

const ROOT = resolve(import.meta.dir, '..');
const tmpDirs: string[] = [];
afterEach(() => {
  while (tmpDirs.length) rmSync(tmpDirs.pop()!, { recursive: true, force: true });
});

describe('isWorkflowSkill', () => {
  test('current and renamed workflow skills, bare or goodboy-namespaced', () => {
    for (const s of ['fix-bug', 'goodboy:fix-bug', '/goodboy:add-feature', 'diagnose-failure', 'goodboy:prepare-migration']) {
      expect([s, isWorkflowSkill(s)]).toEqual([s, true]);
    }
  });

  test('tool skills, setup-statusline and other plugins do not count', () => {
    for (const s of ['check-security', 'goodboy:record-review', 'setup-statusline', 'other:fix-bug', 'codex']) {
      expect([s, isWorkflowSkill(s)]).toEqual([s, false]);
    }
  });
});

describe('validateSkillGapNote', () => {
  const good = {
    considered: [{ skill: 'fix-bug', why_not: 'nothing is broken; this is a rename' }],
    would_fit: 'a rename skill that updates references',
    task: 'rename review-changes',
  };

  test('a complete note passes', () => {
    expect(validateSkillGapNote(good)).toMatchObject({ ok: true, value: good });
  });

  test('missing parts, short reasons and unknown skills fail', () => {
    expect(validateSkillGapNote({ ...good, considered: [] }).ok).toBe(false);
    expect(validateSkillGapNote({ ...good, considered: [{ skill: 'fix-bug', why_not: 'no' }] }).errors.join()).toContain('why_not');
    expect(validateSkillGapNote({ ...good, considered: [{ skill: 'make-change', why_not: 'it does not fit at all' }] }).errors.join()).toContain('not a workflow skill');
    expect(validateSkillGapNote({ ...good, would_fit: 'x' }).errors.join()).toContain('would_fit');
    expect(validateSkillGapNote('text').ok).toBe(false);
  });
});

function setup() {
  const base = mkdtempSync(join(tmpdir(), 'goodboy-skill-'));
  tmpDirs.push(base);
  const cwd = join(base, 'repo');
  mkdirSync(join(cwd, 'src'), { recursive: true });
  mkdirSync(join(cwd, 'docs'), { recursive: true });
  const logDir = join(base, 'logs');
  const sid = `skill-${Math.random().toString(36).slice(2)}`;
  const env = { ...process.env, TMPDIR: base, GOODBOY_LOG_DIR: logDir, GOODBOY_REASONING_GATE: 'off', CLAUDE_PLUGIN_ROOT: ROOT };
  const hook = async (name: string, payload: Record<string, unknown>, extra: Record<string, string> = {}) => {
    const proc = Bun.spawn(['bun', join(ROOT, 'hooks', `${name}.ts`)], {
      cwd,
      stdin: new TextEncoder().encode(JSON.stringify({ session_id: sid, cwd, ...payload })),
      stdout: 'pipe',
      stderr: 'pipe',
      env: { ...env, ...extra },
    });
    const out = JSON.parse((await new Response(proc.stdout).text()) || '{}') as Record<string, unknown>;
    await proc.exited;
    return out;
  };
  const write = async (rel: string, extra: Record<string, unknown> = {}, envExtra: Record<string, string> = {}) => {
    const out = await hook('pre-tool-use', { tool_name: 'Write', tool_input: { file_path: join(cwd, rel), content: 'x' }, ...extra }, envExtra);
    const h = (out.hookSpecificOutput ?? {}) as Record<string, string>;
    return { denied: h.permissionDecision === 'deny', reason: h.permissionDecisionReason ?? '', context: h.additionalContext ?? '' };
  };
  const cliRaw = async (args: string[], stdin: string) => {
    const proc = Bun.spawn(['bun', join(ROOT, 'lib', 'cli.ts'), 'skill-gap', ...args], {
      cwd,
      stdin: new TextEncoder().encode(stdin),
      stdout: 'pipe',
      stderr: 'pipe',
      env,
    });
    const stdout = await new Response(proc.stdout).text();
    const stderr = await new Response(proc.stderr).text();
    return { code: await proc.exited, stdout, stderr };
  };
  const cli = (note: unknown, session = sid) => cliRaw(['--session', session], JSON.stringify(note));
  return { cwd, sid, base, logDir, hook, write, cli, cliRaw };
}

describe('skill records and the absent rule in the hooks', () => {
  const evidence = (s: ReturnType<typeof setup>): { k: string; name?: string; typed?: boolean }[] => {
    const p = join(s.base, `goodboy-session-${s.sid}`, 'skill-evidence.jsonl');
    return existsSync(p) ? readFileSync(p, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
  };

  test('a main-session Write of a project code file with no workflow skill is not denied for a skill', async () => {
    const { write } = setup();
    const r = await write('src/a.ts');
    expect(r.reason).not.toContain('skill rule');
    expect(r.reason).not.toContain('skill-gap');
    expect(r.context).not.toContain('skill rule');
  });

  test('the same holds when the gate switch of the removed rule is still set in the environment', async () => {
    const { write } = setup();
    const r = await write('src/a.ts', {}, { GOODBOY_SKILL_GATE: 'on' });
    expect(r.reason).not.toContain('skill rule');
  });

  test('a workflow Skill call in the main session is recorded; a tool skill or a subagent call is not', async () => {
    const s = setup();
    await s.hook('post-tool-use', { tool_name: 'Skill', tool_input: { skill: 'goodboy:check-security' } });
    await s.hook('post-tool-use', { tool_name: 'Skill', tool_input: { skill: 'goodboy:fix-bug' }, agent_type: 'goodboy:test-unit', agent_id: 't1' });
    expect(evidence(s)).toEqual([]);
    await s.hook('post-tool-use', { tool_name: 'Skill', tool_input: { skill: 'goodboy:fix-bug' } });
    expect(evidence(s)).toMatchObject([{ k: 'skill', name: 'fix-bug' }]);
  });

  test('a typed workflow command is recorded', async () => {
    const s = setup();
    await s.hook('user-prompt-submit', { prompt: '/goodboy:refactor-code split the parser' });
    expect(evidence(s)).toMatchObject([{ k: 'skill', name: 'refactor-code', typed: true }]);
  });

  test('a skill-gap note is recorded and logged for the monthly review', async () => {
    const s = setup();
    const bad = await s.cli({ considered: [], would_fit: '' });
    expect(bad.code).toBe(1);
    expect(bad.stderr).toContain('considered');
    expect(evidence(s)).toEqual([]);
    const ok = await s.cli({
      considered: [{ skill: 'refactor-code', why_not: 'behavior changes on purpose here' }],
      would_fit: 'a skill for policy-table edits',
      task: 'tune the caps',
    });
    expect(ok.code).toBe(0);
    expect(evidence(s)).toMatchObject([{ k: 'skill-gap' }]);
    const log = readFileSync(join(s.logDir, 'skill-gaps.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ session: s.sid, note: { would_fit: 'a skill for policy-table edits' } });
  });

  test('skill-gap without --session or with a non-JSON note fails and records nothing', async () => {
    const s = setup();
    const note = JSON.stringify({
      considered: [{ skill: 'refactor-code', why_not: 'behavior changes on purpose here' }],
      would_fit: 'a skill for policy-table edits',
    });
    const noSession = await s.cliRaw([], note);
    expect(noSession.code).toBe(1);
    expect(noSession.stderr).toContain('--session');
    const emptySession = await s.cliRaw(['--session'], note);
    expect(emptySession.code).toBe(1);
    const notJson = await s.cliRaw(['--session', s.sid], 'refactor does not fit');
    expect(notJson.code).toBe(1);
    expect(notJson.stderr).toContain('not JSON');
    expect(evidence(s)).toEqual([]);
    expect(existsSync(join(s.logDir, 'skill-gaps.jsonl'))).toBe(false);
  });
});
