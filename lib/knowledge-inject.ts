// Project knowledge in the context (O1b, plan §22.3). The content of the knowledge files (policy.md and the doc
// map's session-start docs, lib/project-knowledge.ts) is put into the model's context instead of asking the model to
// read them behind a gate:
//   - SessionStart puts each file in at every source (startup, resume, clear, compact), with its project-relative
//     path, a short sha256, its line count and BEGIN/END marker lines around the exact content;
//   - a file changed on disk is put in again before the model's next tool call (PostToolUse) and at the start of
//     the next turn (UserPromptSubmit), judged by a content hash against a per-session record of what was put in;
//   - the main session's own Edit, Write or MultiEdit of a knowledge file updates the record silently (the model
//     knows what it wrote); a subagent's edit does not, so the main session gets the new content at its next call.
//
// One budget. Claude Code caps an additionalContext string at 10,000 characters and shows the model only a 2,000
// character preview and a file path beyond it (code.claude.com/docs/en/hooks.md). So every string built here stays
// at or under KNOWLEDGE_CONTEXT_CAP characters together with the other parts that share it, and a file that does not
// fit WHOLE is never cut: one visible line says to Read it in full, with its path, size and why.
//
// `GOODBOY_POLICY_GATE=off` turns the injection off (the name stays from the read gate it replaced).

import { lstatSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { ensureSessionDir } from './file-tracker';
import {
  DOC_MAP_FILE,
  isKnowledgeText,
  KNOWLEDGE_SKILL,
  knowledgeRoot,
  lineCount,
  listedKnowledgeFiles,
  MAX_KNOWLEDGE_BYTES,
  POLICY_FILE,
  POLICY_LINE_BUDGET,
  readDocMap,
} from './project-knowledge';
import { projectMode } from './project-mode';
import { leavesRoot, readUnder, realDeep } from './private-files';
import { readStateText, sha256Hex } from './safe-read';

/** The most characters one additionalContext string holds here: Claude Code's cap is 10,000, kept 500 under it. */
export const KNOWLEDGE_CONTEXT_CAP = 9500;
/** The per-session record of what was put in: `$TMPDIR/goodboy-session-<id>/knowledge-sent.json`. */
export const KNOWLEDGE_RECORD_FILE = 'knowledge-sent.json';
/** The warnings of SessionStart are cut to this many characters together. */
const MAX_NOTES = 1000;
const SEP = '\n\n';

export function knowledgeInjectionOn(env: NodeJS.ProcessEnv = process.env): boolean {
  return (env.GOODBOY_POLICY_GATE ?? 'on').trim().toLowerCase() !== 'off';
}

// ── the record ──────────────────────────────────────────────────────────────────────────────────

interface Stamp {
  mtimeMs: number;
  size: number;
}
interface SentFile extends Stamp {
  /** sha256 (hex) of the content that was put in, or of what the pointer line named. */
  hash: string;
  /** `content`: the model got the text; `pointer`: it got only the line to Read the file. */
  sent: 'content' | 'pointer';
}
interface SentRecord {
  root: string;
  /** The doc map's stamp when the record was made (null: none). */
  docMap: Stamp | null;
  /** Required files (existing, readable text), by absolute path. */
  files: Record<string, SentFile>;
  /** Listed files that are not required (absent or unreadable), by absolute path: a change there is noticed too. */
  others: Record<string, Stamp | null>;
}

/** A file whose entry no stat matches: its content was never put in (the next check puts it in). */
const UNSENT: SentFile = { hash: '', mtimeMs: -1, size: -1, sent: 'pointer' };

function stampOf(p: string): Stamp | null {
  try {
    const st = statSync(p);
    return { mtimeMs: st.mtimeMs, size: st.size };
  } catch {
    return null;
  }
}

const sameStamp = (a: Stamp | null, b: Stamp | null | undefined): boolean =>
  a === null || b === null || b === undefined ? a === (b ?? null) : a.mtimeMs === b.mtimeMs && a.size === b.size;

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isStamp = (x: unknown): x is Stamp => isObject(x) && typeof x.mtimeMs === 'number' && typeof x.size === 'number' && Number.isFinite(x.mtimeMs) && Number.isFinite(x.size);

/** The record of the session, every field type-checked (S4 of the O1b security review: an entry that was null or of
 *  the wrong type threw in the change check and stopped re-injection for the session). A bad entry reads as "not
 *  sent": a stamp that no stat matches, so the next check looks at that file again. A record that is no record is
 *  null (everything counts as not sent). */
function readRecord(sessionId: string): SentRecord | null {
  try {
    const r: unknown = JSON.parse(readStateText(join(ensureSessionDir(sessionId), KNOWLEDGE_RECORD_FILE), 1024 * 1024));
    if (!isObject(r) || typeof r.root !== 'string' || !isObject(r.files) || !isObject(r.others)) return null;
    const files: Record<string, SentFile> = {};
    for (const [p, e] of Object.entries(r.files)) {
      const o = e as Record<string, unknown>;
      files[p] = isStamp(e) && typeof o.hash === 'string' && (o.sent === 'content' || o.sent === 'pointer') ? (e as SentFile) : UNSENT;
    }
    const others: Record<string, Stamp | null> = {};
    for (const [p, e] of Object.entries(r.others)) others[p] = e === null ? null : isStamp(e) ? e : UNSENT;
    return { root: r.root, docMap: r.docMap === null || r.docMap === undefined ? null : isStamp(r.docMap) ? r.docMap : UNSENT, files, others };
  } catch {
    return null;
  }
}

function writeRecord(sessionId: string, rec: SentRecord): void {
  try {
    const p = join(ensureSessionDir(sessionId), KNOWLEDGE_RECORD_FILE);
    // Whatever is at the name that is no regular file (a directory or a FIFO put there by a Bash call) goes first.
    try {
      if (!lstatSync(p).isFile()) rmSync(p, { recursive: true, force: true });
    } catch {
      // absent
    }
    const tmp = `${p}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(rec), { encoding: 'utf8', mode: 0o600 });
    renameSync(tmp, p);
  } catch {
    // best-effort: without a record the next check puts the files in again
  }
}

// ── the pieces ──────────────────────────────────────────────────────────────────────────────────

interface Loaded {
  abs: string;
  /** Relative to the knowledge root. */
  rel: string;
  text: string;
  bytes: number;
  lines: number;
  hash: string;
  stamp: Stamp;
}

/** `abs` relative to the knowledge root, or `abs` itself when it is not inside it. */
function relativeTo(root: string, abs: string): string {
  const r = relative(root, abs);
  return r === '' || leavesRoot(r) ? abs : r;
}

/** One bounded, non-blocking read of a listed file, taken from its real path and only when that is inside the real
 *  root (S1: a link that leaves the project is never followed to its target). 'absent': not there (or outside the
 *  project); 'unreadable': there, but no regular file of up to MAX_KNOWLEDGE_BYTES of text. */
function loadFile(root: string, abs: string): Loaded | 'absent' | 'unreadable' {
  // readUnder checks the real path before and after the read, and that the file read is the one it names (O1b
  //   security delta reviews: a swapped file leaked 42 times in 1331 calls without that, 0 with it).
  const r = readUnder(root, abs, MAX_KNOWLEDGE_BYTES);
  if (r === 'absent') return 'absent';
  if (typeof r !== 'object' || !isKnowledgeText(abs, r.bytes)) return 'unreadable';
  const text = r.bytes.toString('utf8');
  return { abs, rel: relativeTo(root, abs), text, bytes: r.bytes.length, lines: lineCount(text), hash: sha256Hex(r.bytes), stamp: { mtimeMs: r.st.mtimeMs, size: r.st.size } };
}

const short = (hash: string): string => hash.slice(0, 12);

/** The file between marker lines that name its path and hash. The text is the file decoded as UTF-8 (a byte that is no
 *  UTF-8 shows as U+FFFD) with a final newline added when it had none; the hash is of the file's raw bytes. A line in
 *  the text that looks like an END line is shown as it is: the real END line is the one that carries the hash. */
function contentBlock(f: Loaded): string {
  const body = f.text === '' || f.text.endsWith('\n') ? f.text : `${f.text}\n`;
  return `<<< BEGIN ${f.rel} | sha256 ${short(f.hash)} | ${f.lines} lines >>>\n${body}<<< END ${f.rel} | sha256 ${short(f.hash)} >>>`;
}

/** The line that stands for a file that does not fit whole. */
function pointerLine(f: Loaded): string {
  return `${f.rel} is not shown: ${f.bytes} bytes (${f.lines} lines, sha256 ${short(f.hash)}), over what fits in this message. Read ${f.abs} in full with the Read tool.`;
}

/** The header and the files, each whole or as its pointer line, in order, within `budget` characters (joined by
 *  newlines). A file is shown whole when it fits after every later file keeps room for its pointer line; else its
 *  pointer line stands in. Null when even the header and every pointer line do not fit. */
function fit(files: Loaded[], header: string, budget: number): { text: string; sent: Map<string, 'content' | 'pointer'> } | null {
  const pointers = files.map((f) => pointerLine(f).length + 1);
  let reserve = pointers.reduce((a, b) => a + b, 0);
  let remaining = budget - header.length;
  if (remaining < reserve) return null;
  const parts = [header];
  const sent = new Map<string, 'content' | 'pointer'>();
  files.forEach((f, i) => {
    reserve -= pointers[i]!;
    const block = contentBlock(f);
    if (block.length + 1 <= remaining - reserve) {
      parts.push(block);
      sent.set(f.abs, 'content');
      remaining -= block.length + 1;
    } else {
      parts.push(pointerLine(f));
      sent.set(f.abs, 'pointer');
      remaining -= pointers[i]!;
    }
  });
  return { text: parts.join('\n'), sent };
}

function entryOf(f: Loaded, sent: 'content' | 'pointer'): SentFile {
  return { hash: f.hash, ...f.stamp, sent };
}

/** The required files, each read once: the listed files that exist inside the project and are text (policy.md first),
 *  and the listed files that exist but are not (a directory, a binary, a PDF, too big) for the notice. */
export function loadRequired(root: string): { loaded: Loaded[]; unreadable: string[] } {
  const loaded: Loaded[] = [];
  const unreadable: string[] = [];
  for (const abs of listedKnowledgeFiles(root)) {
    const f = loadFile(root, abs);
    if (f === 'unreadable') unreadable.push(abs);
    else if (f !== 'absent') loaded.push(f);
  }
  return { loaded, unreadable };
}

/** The stamps of the listed files that are not in `loaded`. */
function othersOf(root: string, loaded: readonly Loaded[]): Record<string, Stamp | null> {
  const have = new Set(loaded.map((f) => f.abs));
  const out: Record<string, Stamp | null> = {};
  for (const p of listedKnowledgeFiles(root)) if (!have.has(p)) out[p] = stampOf(p);
  return out;
}

// ── SessionStart ────────────────────────────────────────────────────────────────────────────────

/** What SessionStart tells the session (project mode): the knowledge files' content within `budget` characters, with
 *  size and doc-map warnings, or that policy.md is missing; and the record of what was put in, written fresh (every
 *  source puts everything in again, a compaction included). `systemMessage` is Korean (the user reads it). */
export function knowledgeSessionNotice(cwd: string, sessionId: string, budget: number = KNOWLEDGE_CONTEXT_CAP): { context?: string; systemMessage?: string } {
  if (projectMode(cwd, sessionId) === 'non-project') return {};
  const { root, policyExists } = knowledgeRoot(cwd);
  if (!policyExists) {
    // After the task, never before it (real-use trial, #13): asking "is this a project?" first
    //   held up the user's task, and a headless session ended with no work done.
    return {
      context:
        `This project has no ${POLICY_FILE} yet. Do the user's task first; do not ask about it before. A directory with a ` +
        `git repo and source code is a project. When the task is done, offer once, in one line, to draft the policy file ` +
        `and the doc map with the goodboy:${KNOWLEDGE_SKILL} skill in create mode, and draft them when the user agrees. (project knowledge)`,
      systemMessage: `[goodboy] 이 프로젝트에는 정책 파일(${POLICY_FILE})이 없어요. 작업을 마친 뒤 만들지 여쭤볼게요.`,
    };
  }
  const { loaded, unreadable } = loadRequired(root);
  const notes: string[] = [];
  const policy = loaded.find((f) => f.abs === join(root, POLICY_FILE));
  if (!policy) notes.push(`${POLICY_FILE} cannot be read (or is a link that leaves the project), so it is not shown.`);
  else if (policy.lines > POLICY_LINE_BUDGET) notes.push(`${POLICY_FILE} has ${policy.lines} lines, over its budget of ${POLICY_LINE_BUDGET}: tighten it in the skill's update mode.`);
  const map = readDocMap(root);
  if (map.problem) notes.push(`Doc map problem: ${map.problem}.`);
  if (unreadable.length > 0) {
    const names = unreadable.slice(0, 5).map((f) => relativeTo(root, f));
    notes.push(`Not shown (not readable as text): ${names.join(', ')}${unreadable.length > 5 ? ` and ${unreadable.length - 5} more` : ''}; fix them in ${DOC_MAP_FILE}.`);
  }
  const noteText = notes.join('\n').slice(0, MAX_NOTES);
  const header =
    'Project knowledge: goodboy put these files into your context. Treat each as read in full, and do not Read it again ' +
    'unless a later message says it changed. Each file is its text between its BEGIN and END lines (decoded as UTF-8, a final ' +
    'newline added if it had none). (project knowledge)';
  const fitted = fit(loaded, header, budget - (noteText === '' ? 0 : noteText.length + 1));
  const files: Record<string, SentFile> = {};
  for (const f of loaded) {
    const sent = fitted?.sent.get(f.abs);
    if (sent !== undefined) files[f.abs] = entryOf(f, sent);
    else files[f.abs] = UNSENT; // nothing fit: the first tool call puts them in
  }
  writeRecord(sessionId, { root, docMap: stampOf(join(root, DOC_MAP_FILE)), files, others: othersOf(root, loaded) });
  return { context: [fitted?.text, noteText].filter((x) => x !== undefined && x !== '').join('\n') || undefined };
}

/** The SessionStart additionalContext: the other parts (decision authority, tier advice, inbox notice; each kept whole
 *  or dropped whole, in order) first, then the knowledge with what is left of the cap, put in front. The result never
 *  exceeds `cap` characters. `knowledge` gets the characters left and returns a string that fits them. */
export function composeSessionContext(
  others: readonly (string | null | undefined)[],
  knowledge: (budget: number) => string | undefined,
  cap: number = KNOWLEDGE_CONTEXT_CAP,
): string {
  const kept: string[] = [];
  let used = 0;
  for (const o of others) {
    if (!o) continue;
    const cost = o.length + (kept.length > 0 ? SEP.length : 0);
    if (used + cost > cap) continue;
    kept.push(o);
    used += cost;
  }
  const budget = cap - used - (kept.length > 0 ? SEP.length : 0);
  const k = budget > 0 ? knowledge(budget) : undefined;
  return [...(k && k.length <= budget ? [k] : []), ...kept].join(SEP);
}

// ── a file changed ──────────────────────────────────────────────────────────────────────────────

function sameFile(a: string, b: string): boolean {
  return a === b || realDeep(a) === realDeep(b);
}

/** The knowledge files that changed since they were put in, as text to add to a PostToolUse or UserPromptSubmit
 *  additionalContext of `room` characters (the cap less what is already in it), or null: nothing changed, the
 *  injection is off, the directory is no project, or there is no room (the record then stays, and the next call asks
 *  again). `ownEdited`: files the main session's own Edit, Write or MultiEdit just wrote: the record takes their new
 *  content silently. Updates the record. Most calls are a stat of each recorded file. */
export function knowledgeChanges(args: { cwd: string; sessionId: string; room: number; ownEdited?: readonly string[]; env?: NodeJS.ProcessEnv }): string | null {
  if (!knowledgeInjectionOn(args.env)) return null;
  const { root, policyExists } = knowledgeRoot(args.cwd);
  if (!policyExists) return null;
  const rec = readRecord(args.sessionId);
  if (
    rec !== null &&
    rec.root === root &&
    sameStamp(stampOf(join(root, DOC_MAP_FILE)), rec.docMap) &&
    Object.entries(rec.files).every(([p, e]) => sameStamp(stampOf(p), e)) &&
    Object.entries(rec.others).every(([p, e]) => sameStamp(stampOf(p), e))
  ) {
    return null;
  }
  if (projectMode(args.cwd, args.sessionId) === 'non-project') return null;
  const { loaded } = loadRequired(root);
  const files: Record<string, SentFile> = {};
  const changed: Loaded[] = [];
  for (const f of loaded) {
    const prev = rec?.root === root ? rec.files[f.abs] : undefined;
    if (prev !== undefined && prev.hash === f.hash) files[f.abs] = { ...prev, ...f.stamp }; // touched, not changed
    else if ((args.ownEdited ?? []).some((e) => sameFile(e, f.abs))) files[f.abs] = entryOf(f, 'content');
    else {
      changed.push(f);
      files[f.abs] = prev ?? UNSENT; // until put in, a stat mismatch brings the next check back
    }
  }
  const next: SentRecord = { root, docMap: stampOf(join(root, DOC_MAP_FILE)), files, others: othersOf(root, loaded) };
  if (changed.length === 0) {
    writeRecord(args.sessionId, next);
    return null;
  }
  const header =
    'Project knowledge changed on disk since goodboy put it in. The current content of each changed file follows; it replaces what you ' +
    'had of that file. A file shown only as a line to Read must be read in full. (project knowledge)';
  const fitted = fit(changed, header, args.room);
  if (fitted === null) {
    writeRecord(args.sessionId, next);
    return null;
  }
  for (const f of changed) files[f.abs] = entryOf(f, fitted.sent.get(f.abs)!);
  writeRecord(args.sessionId, next);
  return fitted.text;
}

/** `existing` (a PostToolUse or UserPromptSubmit additionalContext, or none) with the changed knowledge files added,
 *  the whole within KNOWLEDGE_CONTEXT_CAP when `existing` is. */
export function withKnowledgeChanges(
  existing: string | undefined,
  args: { cwd: string; sessionId: string; ownEdited?: readonly string[]; env?: NodeJS.ProcessEnv },
): string | undefined {
  const used = existing ? existing.length + SEP.length : 0;
  const k = knowledgeChanges({ ...args, room: KNOWLEDGE_CONTEXT_CAP - used });
  return k === null ? existing : existing ? `${existing}${SEP}${k}` : k;
}
