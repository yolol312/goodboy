// End-to-end read-record chain (stabilization plan A2, A7).
// PostToolUse writes read records; PreToolUse gates on them (read-before-edit; the re-Read denial, H2-01,
// was removed in O1a, plan §22.3, and a full re-Read passes now). Other tests seed reads.jsonl
// directly, so a PostToolUse that stopped recording reads would break every real session
// (all edits of existing files denied) while the suite stayed green. These tests run both
// real hooks in sequence against one TMPDIR.

import { afterEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const PRE = resolve(import.meta.dir, '..', 'hooks', 'pre-tool-use.ts');
const POST = resolve(import.meta.dir, '..', 'hooks', 'post-tool-use.ts');
const tmpDirs: string[] = [];

afterEach(() => {
  while (tmpDirs.length) {
    const d = tmpDirs.pop()!;
    try {
      rmSync(d, { recursive: true, force: true });
    } catch {
      // best-effort
    }
  }
});

function newSandbox(): { tmp: string; cwd: string; sessionId: string; file: string } {
  const tmp = mkdtempSync(join(tmpdir(), 'goodboy-chain-tmp-'));
  tmpDirs.push(tmp);
  const cwd = mkdtempSync(join(tmpdir(), 'goodboy-chain-cwd-'));
  tmpDirs.push(cwd);
  const file = join(cwd, 'a.ts');
  writeFileSync(file, Array.from({ length: 50 }, (_, i) => `const v${i} = ${i};`).join('\n'), 'utf8');
  return { tmp, cwd, sessionId: `sess-${Math.random().toString(36).slice(2)}`, file };
}

interface Out {
  hookSpecificOutput?: { permissionDecision?: string; permissionDecisionReason?: string };
}

async function runHook(
  hook: string,
  box: { tmp: string; cwd: string; sessionId: string },
  toolName: string,
  toolInput: Record<string, unknown>,
): Promise<Out> {
  const payload = JSON.stringify({
    session_id: box.sessionId,
    cwd: box.cwd,
    tool_name: toolName,
    tool_input: toolInput,
    tool_response: { success: true },
  });
  const proc = Bun.spawn(['bun', hook], {
    cwd: box.cwd,
    env: {
      ...process.env,
      TMPDIR: box.tmp,
      HOME: box.tmp,
      GOODBOY_DISABLE_DELEGATION: '1',
      GOODBOY_AUTOVALIDATE: 'off',
    },
    stdin: new TextEncoder().encode(payload),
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

const denied = (o: Out): boolean => o.hookSpecificOutput?.permissionDecision === 'deny';
const edit = (file: string): Record<string, unknown> => ({ file_path: file, old_string: 'v0', new_string: 'w0' });

describe('read-record chain: PostToolUse record -> PreToolUse decision (A2)', () => {
  test('a Read recorded by PostToolUse satisfies read-before-edit', async () => {
    const box = newSandbox();
    await runHook(POST, box, 'Read', { file_path: box.file });
    expect(denied(await runHook(PRE, box, 'Edit', edit(box.file)))).toBe(false);
  });

  test('control: without the Read, the Edit is denied', async () => {
    const box = newSandbox();
    expect(denied(await runHook(PRE, box, 'Edit', edit(box.file)))).toBe(true);
  });

  test('a Bash cat recorded by PostToolUse satisfies read-before-edit', async () => {
    const box = newSandbox();
    await runHook(POST, box, 'Bash', { command: `cat ${box.file}` });
    expect(denied(await runHook(PRE, box, 'Edit', edit(box.file)))).toBe(false);
  });
});

/** The read records the PostToolUse hooks wrote for the sandbox's session. */
function readRecords(box: { tmp: string; sessionId: string }): Array<{ file: string; partial?: boolean; range?: [number, number]; mtime?: number }> {
  const path = join(box.tmp, `goodboy-session-${box.sessionId}`, 'reads.jsonl');
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
}

describe('read records tell a full read from a partial one (A7)', () => {
  test('a full Read is recorded without the partial flag, with the file mtime', async () => {
    const box = newSandbox();
    await runHook(POST, box, 'Read', { file_path: box.file });
    const [rec, ...rest] = readRecords(box);
    expect(rest).toEqual([]);
    expect(rec!.file).toBe(box.file);
    expect(rec!.partial).toBeUndefined();
    expect(typeof rec!.mtime).toBe('number');
  });

  test('a full Read after a full Read is not denied: the re-Read denial is gone (O1a)', async () => {
    const box = newSandbox();
    await runHook(POST, box, 'Read', { file_path: box.file });
    expect(denied(await runHook(PRE, box, 'Read', { file_path: box.file }))).toBe(false);
  });

  test('Read(limit) is recorded as partial with its line range', async () => {
    const box = newSandbox();
    await runHook(POST, box, 'Read', { file_path: box.file, limit: 20 });
    expect(readRecords(box).map((r) => [r.partial, r.range])).toEqual([[true, [1, 20]]]);
  });

  test('head -n is recorded as partial; cat as full', async () => {
    const box = newSandbox();
    await runHook(POST, box, 'Bash', { command: `head -n 3 ${box.file}` });
    expect(readRecords(box).map((r) => r.partial)).toEqual([true]);

    const box2 = newSandbox();
    await runHook(POST, box2, 'Bash', { command: `cat ${box2.file}` });
    expect(readRecords(box2).map((r) => r.partial)).toEqual([undefined]);
  });

  test('Read with pages is recorded as partial (a PDF range), without a line range', async () => {
    const box = newSandbox();
    await runHook(POST, box, 'Read', { file_path: box.file, pages: '6-10' });
    expect(readRecords(box).map((r) => [r.partial, r.range])).toEqual([[true, undefined]]);
  });
});
