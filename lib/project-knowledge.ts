// Project knowledge (track H §14.3): `.goodboy/policy.md` (the project's policies and past
// decisions, each tagged `decide: ai|human`) and `.goodboy/docs.json` (the doc map), both
// git-managed. The files a session starts with (policy.md and the doc map's session-start docs) are put into its
// context by SessionStart and again when they change (lib/knowledge-inject.ts, O1b; it replaced the read gate that
// denied the main session's other tools until each had a full Read). Non-project directories (lib/project-mode.ts)
// get none. The skill `keep-project-knowledge` writes both files.

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve as resolvePath } from 'node:path';
import { isUnder, leavesRoot } from './private-files';
import { readRegular } from './safe-read';

export const POLICY_FILE = join('.goodboy', 'policy.md');
export const DOC_MAP_FILE = join('.goodboy', 'docs.json');
export const KNOWLEDGE_SKILL = 'keep-project-knowledge';
/** policy.md is read every session, so it has a budget (lines). */
export const POLICY_LINE_BUDGET = 200;
/** The largest knowledge file a session takes in (a larger one is not required, and the notice names it). */
export const MAX_KNOWLEDGE_BYTES = 256 * 1024;

export interface DocEntry {
  path: string;
  session_start: boolean;
  covers: string[];
  /** When the doc was last checked against a change to what it covers (a UTC time; the docs
   *  rule, lib/doc-map.ts). */
  checked?: string;
}

/** The directory whose `.goodboy/` the session uses: the nearest one with policy.md from cwd
 *  up (a sub-repo uses its parent's), else the nearest git top-level, else cwd. */
export function knowledgeRoot(cwd: string): { root: string; policyExists: boolean } {
  let gitTop: string | null = null;
  for (let d = resolvePath(cwd); ; d = dirname(d)) {
    if (existsSync(join(d, POLICY_FILE))) return { root: d, policyExists: true };
    if (gitTop === null && existsSync(join(d, '.git'))) gitTop = d;
    if (dirname(d) === d) break;
  }
  return { root: gitTop ?? resolvePath(cwd), policyExists: false };
}

/** The doc map's entries; a missing map is empty, an unreadable or invalid one says why. */
export function readDocMap(root: string): { docs: DocEntry[]; problem?: string } {
  const p = join(root, DOC_MAP_FILE);
  // Read without blocking and bounded through one descriptor: a FIFO hung the hook, and a link
  //   to /dev/zero passed a size check (Codex review).
  const r = readRegular(p, MAX_KNOWLEDGE_BYTES);
  if (r === 'absent') return { docs: [] };
  if (r === 'refused') return { docs: [], problem: `${DOC_MAP_FILE} is not a regular file of up to ${MAX_KNOWLEDGE_BYTES} bytes` };
  try {
    const parsed = JSON.parse(r.text) as { docs?: unknown };
    if (!Array.isArray(parsed.docs)) return { docs: [], problem: `${DOC_MAP_FILE} has no "docs" list` };
    const docs: DocEntry[] = [];
    for (const d of parsed.docs as Record<string, unknown>[]) {
      if (!d || typeof d.path !== 'string' || d.path.trim() === '') continue;
      docs.push({
        path: d.path,
        session_start: d.session_start === true,
        covers: Array.isArray(d.covers) ? d.covers.filter((c): c is string => typeof c === 'string') : [],
        ...(typeof d.checked === 'string' ? { checked: d.checked } : {}),
      });
    }
    return { docs };
  } catch (err) {
    return { docs: [], problem: `${DOC_MAP_FILE} cannot be read: ${String(err).slice(0, 80)}` };
  }
}

/** Whether the bytes of the file at `abs` are text that can be put into the context: no NUL in the first 8 KB and
 *  not a PDF, notebook or image by name. */
export function isKnowledgeText(abs: string, bytes: Buffer): boolean {
  return !bytes.subarray(0, 8192).includes(0) && !/\.(?:pdf|ipynb|png|jpe?g|gif|webp)$/i.test(abs);
}

/** The files the knowledge may hold, whether or not they exist or can be read: policy.md, then the doc map's
 *  session-start docs (absolute paths). Only the project's own files: by name inside the root, and by real path too (a
 *  link at policy.md or at a doc entry that points outside the project would put another file's content into the
 *  context; S1 of the O1b security review). A link that stays inside the root is fine. */
export function listedKnowledgeFiles(root: string): string[] {
  const out: string[] = [];
  const add = (abs: string): void => {
    if (!out.includes(abs) && isUnder(abs, root)) out.push(abs);
  };
  add(join(root, POLICY_FILE));
  for (const d of readDocMap(root).docs) {
    if (!d.session_start) continue;
    const abs = resolvePath(root, d.path);
    if (leavesRoot(relative(root, abs))) continue;
    add(abs);
  }
  return out;
}

export function lineCount(text: string): number {
  if (text === '') return 0;
  return text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
}

export interface PolicyEntry {
  /** The `## ` line without the hashes: `<id> <title>`. */
  heading: string;
  id: string;
  title: string;
  /** The entry's `- key: value` lines (the first of each key; an empty value is no field). */
  fields: Record<string, string>;
}

/** The entries of a policy file, one per `## <id> <title>` section. Shared by the done check
 *  and the decision list (lib/decision-authority.ts), so the two read entries alike. */
export function parsePolicyEntries(text: string): PolicyEntry[] {
  return text
    .split(/^## /m)
    .slice(1)
    .map((s) => {
      const [first = '', ...rest] = s.split(/\r\n|\r|\n/);
      const heading = first.trim();
      const sp = heading.search(/\s/);
      const fields: Record<string, string> = {};
      for (const line of rest) {
        // `[ \t]*`, not `\s*`: an empty `- source:` line must not borrow the next line's text.
        //   `s`: a value may hold U+2028, which `.` would not match.
        const m = line.match(/^- ([a-z][a-z_-]*):[ \t]*(\S.*)$/s); // keys like `coverage-exempt` (I1)
        if (m && !(m[1]! in fields)) fields[m[1]!] = m[2]!.trim();
      }
      return { heading, id: sp < 0 ? heading : heading.slice(0, sp), title: sp < 0 ? '' : heading.slice(sp).trim(), fields };
    });
}

/** The skill's done criteria, checkable: the files exist, every policy entry has its
 *  `decide`, `source`, `date` and `checked` lines, and docs.json marks policy.md
 *  session-start. Problems, or [] when done. */
export function validateKnowledge(root: string): string[] {
  const problems: string[] = [];
  const policy = join(root, POLICY_FILE);
  if (!existsSync(policy)) return [`${POLICY_FILE} is missing`];
  const text = readFileSync(policy, 'utf8');
  const entries = parsePolicyEntries(text);
  if (entries.length === 0) problems.push(`${POLICY_FILE} has no entries (## <id> <title>)`);
  for (const e of entries) {
    for (const field of ['decide', 'source', 'date', 'checked']) {
      if (!(field in e.fields)) problems.push(`entry "${e.heading}" has no ${field}: line`);
    }
    const decide = e.fields.decide?.split(/\s/)[0];
    if (decide && decide !== 'ai' && decide !== 'human') problems.push(`entry "${e.heading}" has decide: ${decide} (ai or human)`);
    if (decide === 'ai' && !('evidence' in e.fields)) problems.push(`entry "${e.heading}" is ai but names no evidence: line`);
  }
  if (lineCount(text) > POLICY_LINE_BUDGET) problems.push(`${POLICY_FILE} is over ${POLICY_LINE_BUDGET} lines`);
  const map = readDocMap(root);
  if (map.problem) problems.push(map.problem);
  if (!map.docs.some((d) => resolvePath(root, d.path) === policy && d.session_start)) {
    problems.push(`${DOC_MAP_FILE} does not list ${POLICY_FILE} with "session_start": true`);
  }
  return problems;
}
