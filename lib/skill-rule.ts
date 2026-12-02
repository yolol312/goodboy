// Workflow skill use (track G §10.4). Until O1a (plan §22.3) a main-session code edit was denied
// without a workflow skill for the change; the denial is gone and the records stay:
//   - the main session invoked a workflow skill (Skill tool, recorded by PostToolUse);
//   - the user typed a workflow command (`/goodboy:fix-bug …`, recorded by UserPromptSubmit:
//     the typed text arrives as the prompt, G0 M12, and the skill runs without a Skill call);
//   - a skill-gap note through `cli.ts skill-gap`: the skills considered, why each did not
//     fit, and what skill would. The notes also go to a persistent log for the monthly
//     review, which uses them to improve or add skills.
// The session records are facts for the work checkpoint (O5).

import { appendFileSync, existsSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { ensureSessionDir } from './file-tracker';
import { readStateText } from './safe-read';
import { bareSkillName } from './role-limits';

/** Workflow skills that count as evidence (the G3 names). */
export const WORKFLOW_SKILLS: readonly string[] = [
  'add-feature',
  'fix-bug',
  'diagnose-failure',
  'refactor-code',
  'prepare-migration',
  'write-doc',
  'request-review',
  // Track L (§18): the main session sets up test tools (build files, configs) in it.
  'backfill-tests',
];

/** The pre-G3 names a session started before an upgrade may still invoke. They count only
 *  with the `goodboy:` prefix: bare, `debug` is Claude Code's own bundled skill (G3 review). */
const LEGACY_WORKFLOW_SKILLS: readonly string[] = ['debug', 'refactor', 'migrate'];

/** bareSkillName strips only `goodboy:`, so `other:fix-bug` matches nothing. */
export function isWorkflowSkill(skill: string): boolean {
  const name = bareSkillName(skill);
  return WORKFLOW_SKILLS.includes(name) || (skill.startsWith('goodboy:') && LEGACY_WORKFLOW_SKILLS.includes(name));
}

export interface SkillGapNote {
  considered: { skill: string; why_not: string }[];
  would_fit: string;
  task?: string;
}

export type SkillEvidence =
  | { k: 'skill'; t: number; name: string; typed?: boolean }
  | { k: 'skill-gap'; t: number; note: SkillGapNote };

const EVIDENCE_FILE = 'skill-evidence.jsonl';
const MIN_REASON = 15;

export function recordSkillEvidence(sessionId: string, rec: SkillEvidence): void {
  try {
    appendFileSync(join(ensureSessionDir(sessionId), EVIDENCE_FILE), JSON.stringify(rec) + '\n', 'utf8');
  } catch {
    // best-effort
  }
}

export function readSkillEvidence(sessionId: string): SkillEvidence[] {
  try {
    const p = join(ensureSessionDir(sessionId), EVIDENCE_FILE);
    if (!existsSync(p)) return [];
    const out: SkillEvidence[] = [];
    for (const line of readStateText(p).split(/\r?\n/)) {
      if (line.trim() === '') continue;
      try {
        const r = JSON.parse(line) as SkillEvidence;
        if (r && typeof r.t === 'number' && (r.k === 'skill' || r.k === 'skill-gap')) out.push(r);
      } catch {
        continue;
      }
    }
    return out;
  } catch {
    return [];
  }
}

/** Checks a skill-gap note: at least one workflow skill considered, each with a reason, and
 *  the skill that would fit. Reasons shorter than 15 characters do not count. */
export function validateSkillGapNote(parsed: unknown): { ok: boolean; errors: string[]; value?: SkillGapNote } {
  const errors: string[] = [];
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, errors: ['the note must be a JSON object'] };
  }
  const o = parsed as Record<string, unknown>;
  const considered = Array.isArray(o.considered) ? o.considered : null;
  if (!considered || considered.length === 0) errors.push('considered: list at least one workflow skill you considered');
  const items: { skill: string; why_not: string }[] = [];
  (considered ?? []).forEach((c, i) => {
    const item = (c && typeof c === 'object' ? c : {}) as Record<string, unknown>;
    const skill = typeof item.skill === 'string' ? item.skill.trim() : '';
    const why = typeof item.why_not === 'string' ? item.why_not.trim() : '';
    if (!isWorkflowSkill(skill)) errors.push(`considered[${i}].skill: "${skill}" is not a workflow skill (${WORKFLOW_SKILLS.join(', ')})`);
    if (why.length < MIN_REASON) errors.push(`considered[${i}].why_not: say why it does not fit (at least ${MIN_REASON} characters)`);
    items.push({ skill, why_not: why });
  });
  const wouldFit = typeof o.would_fit === 'string' ? o.would_fit.trim() : '';
  if (wouldFit.length < MIN_REASON) errors.push(`would_fit: describe the skill that would fit (at least ${MIN_REASON} characters)`);
  if (errors.length > 0) return { ok: false, errors };
  const value: SkillGapNote = { considered: items, would_fit: wouldFit };
  if (typeof o.task === 'string' && o.task.trim() !== '') value.task = o.task.trim();
  return { ok: true, errors: [], value };
}

/** Persistent log dir for the monthly review (GOODBOY_LOG_DIR, default ~/.claude/goodboy/logs). */
export function goodboyLogDir(): string {
  const env = (process.env.GOODBOY_LOG_DIR ?? '').trim();
  return env !== '' ? env : join(homedir(), '.claude', 'goodboy', 'logs');
}

export function appendSkillGapLog(entry: { ts: string; session: string; cwd: string; note: SkillGapNote }): void {
  try {
    const dir = goodboyLogDir();
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    appendFileSync(join(dir, 'skill-gaps.jsonl'), JSON.stringify(entry) + '\n', 'utf8');
  } catch {
    // best-effort: the note is advice for the monthly review, nothing waits for it
  }
}
