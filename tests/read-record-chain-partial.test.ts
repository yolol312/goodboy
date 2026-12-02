// Partial reads through the real hooks (stabilization plan A7), PostToolUse -> PreToolUse.
// Complements read-record-chain.test.ts: PDF page ranges (the plan's "pages 6-10 after 1-5"
// case), the PostToolUse side of `pages`, and read-before-edit still accepting partial reads.
// (The re-Read denial these once fed, H2-01, was removed in O1a, plan §22.3.)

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

interface Box {
  tmp: string;
  cwd: string;
  sessionId: string;
  file: string;
  pdf: string;
}

function newSandbox(): Box {
  const tmp = mkdtempSync(join(tmpdir(), 'goodboy-chainp-tmp-'));
  tmpDirs.push(tmp);
  const cwd = mkdtempSync(join(tmpdir(), 'goodboy-chainp-cwd-'));
  tmpDirs.push(cwd);
  const file = join(cwd, 'a.ts');
  writeFileSync(file, Array.from({ length: 50 }, (_, i) => `const v${i} = ${i};`).join('\n'), 'utf8');
  const pdf = join(cwd, 'manual.pdf');
  writeFileSync(pdf, '%PDF-1.4 fixture', 'utf8');
  return { tmp, cwd, sessionId: `sess-${Math.random().toString(36).slice(2)}`, file, pdf };
}

interface Out {
  hookSpecificOutput?: { permissionDecision?: string; permissionDecisionReason?: string };
}

async function runHook(hook: string, box: Box, toolName: string, toolInput: Record<string, unknown>): Promise<Out> {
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

function readRecords(box: Box): Array<{ file: string; partial?: boolean; range?: [number, number] }> {
  const path = join(box.tmp, `goodboy-session-${box.sessionId}`, 'reads.jsonl');
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
}

describe('PDF page ranges (A7)', () => {
  test('Read pages 1-5, then pages 6-10 of the same PDF is allowed', async () => {
    const box = newSandbox();
    expect(denied(await runHook(PRE, box, 'Read', { file_path: box.pdf, pages: '1-5' }))).toBe(false);
    await runHook(POST, box, 'Read', { file_path: box.pdf, pages: '1-5' });
    expect(denied(await runHook(PRE, box, 'Read', { file_path: box.pdf, pages: '6-10' }))).toBe(false);
  });

  test('a pages read is recorded as partial, so it does not stand for a full view', async () => {
    const box = newSandbox();
    await runHook(POST, box, 'Read', { file_path: box.pdf, pages: '1-5' });
    await runHook(POST, box, 'Read', { file_path: box.pdf });
    expect(readRecords(box).map((r) => r.partial)).toEqual([true, undefined]);
  });
});

describe('partial reads elsewhere (A7)', () => {
  test('read-before-edit still accepts a partial Read (limit)', async () => {
    const box = newSandbox();
    await runHook(POST, box, 'Read', { file_path: box.file, limit: 20 });
    const out = await runHook(PRE, box, 'Edit', { file_path: box.file, old_string: 'v0', new_string: 'w0' });
    expect(denied(out)).toBe(false);
  });

  test('an offset/limit Read is recorded with its range next to the full read of the same file', async () => {
    const box = newSandbox();
    await runHook(POST, box, 'Read', { file_path: box.file });
    await runHook(POST, box, 'Read', { file_path: box.file, offset: 1, limit: 5 });
    expect(readRecords(box).map((r) => [r.partial, r.range])).toEqual([[undefined, undefined], [true, [1, 5]]]);
  });
});
