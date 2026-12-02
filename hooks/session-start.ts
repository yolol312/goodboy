#!/usr/bin/env bun
// SessionStart hook (track G §10.5) — configuration warnings for new and resumed sessions:
// environment settings that override goodboy's routing policy (user-facing, so Korean). After
// a compaction (source "compact", G0 M17) it resets what read-before-edit counts as known:
// file contents read or edited before it left the context. In a project it also puts the content of the
// knowledge files into the context (H2, O1b: lib/knowledge-inject.ts; the files, the decision authority
// (H3), the tier advice (H6) and the inbox notice share one 9,500 character budget), and sends the user's
// CLAUDE.md notice (H4). It pins the coverage exemptions and the start
// HEAD (I1); a session's first start also freezes the ref tips and pins every existing worktree,
// each with a start of its own (#33, lib/start-pins.ts). In goodboy's own repo it says when
// field reports wait in the inbox (J2). Never blocks.

import { pinCommitIssueSettings } from '../lib/commit-issue';
import { pinProjectMode, projectMode } from '../lib/project-mode';
// After a compact or a resume the shell may still be in a model's `cd` subdir (I10).
import { projectDir } from '../lib/project-dir';
import { knowledgeRoot } from '../lib/project-knowledge';
import { composeSessionContext, knowledgeInjectionOn, knowledgeSessionNotice } from '../lib/knowledge-inject';
import { claudeMdNotice } from '../lib/doc-map';
import { tierAdvice } from '../lib/test-profile';
import { decisionAuthorityContext } from '../lib/decision-authority';
import { clearReadRecords } from '../lib/file-tracker';
import { pinCoverageStart } from '../lib/changed-coverage';
import { notePolicySeen } from '../lib/deferral';
import { pinSessionCriteria } from '../lib/session-criteria';
import { HOOK_CLOCK_MS, startHookClock } from '../lib/hook-clock';
import { START_PIN_BUDGET_MS, startPinDeadline, withSharedWorktreeList } from '../lib/start-pins';
import { inboxNotice } from '../lib/field-report';
import { MAX_NESTED_DEPTH, MAX_NESTED_DIRS, MAX_NESTED_REPOS } from '../lib/nested-repos';
import { hookError } from '../lib/gate-log';

interface SessionStartInput {
  session_id?: string;
  source?: string;
  cwd?: string;
}

/** Warnings for the current environment (exported for tests). */
export function configWarnings(env: Record<string, string | undefined>): string[] {
  const out: string[] = [];
  const effort = (env.CLAUDE_CODE_EFFORT_LEVEL ?? '').trim();
  if (effort !== '') {
    out.push(
      `[goodboy] 환경변수 CLAUDE_CODE_EFFORT_LEVEL=${effort}이 모든 effort 설정(스킬·에이전트 포함)을 덮어써요. goodboy의 역할별 effort가 적용되지 않아요.`,
    );
  }
  const subagentModel = (env.CLAUDE_CODE_SUBAGENT_MODEL ?? '').trim();
  if (subagentModel !== '') {
    out.push(
      `[goodboy] 환경변수 CLAUDE_CODE_SUBAGENT_MODEL=${subagentModel}이 모든 서브에이전트의 모델을 덮어써요. goodboy의 역할별 모델이 적용되지 않아요.`,
    );
  }
  const depthRaw = (env.CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH ?? '').trim();
  const depth = parseInt(depthRaw, 10);
  if (depthRaw !== '' && Number.isFinite(depth) && depth < 2) {
    out.push(
      `[goodboy] CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH=${depthRaw}이라 리드 에이전트가 멤버를 부를 수 없어요(2 이상이 필요해요).`,
    );
  }
  return out;
}

/** (#39) The project dir is no repo, so its repos are found by a bounded walk; one cap stopped it. User-facing, so Korean. */
export const WALK_CAP_NOTICE = `[goodboy] 프로젝트 폴더 아래 git 저장소 탐색이 한도(깊이 ${MAX_NESTED_DEPTH} · 폴더 ${MAX_NESTED_DIRS}개 · 저장소 ${MAX_NESTED_REPOS}개)에 걸려, 못 찾은 저장소는 세션 시작 시점이 고정되지 않았어요.`;

async function readStdin(): Promise<string> {
  let data = '';
  for await (const chunk of process.stdin) data += chunk;
  return data;
}

if (import.meta.main) {
  // (J3) The session for the fatal path's hook-error record (lib/gate-log.ts hookError).
  let errorSession: string | null = null;
  readStdin()
    .then((raw) => {
      // (#39, plan §15.30 item 2b) One clock for the whole hook (its timeout is 15 s): the nested walk and the
      //   start pins stop at it. The start pins' own 8 s budget below stays whole inside it.
      startHookClock(HOOK_CLOCK_MS.sessionStart);
      let input: SessionStartInput = {};
      try {
        input = raw.trim() === '' ? {} : (JSON.parse(raw) as SessionStartInput);
      } catch {
        input = {};
      }
      const source = input.source ?? 'startup';
      const sessionId = typeof input.session_id === 'string' && input.session_id !== '' ? input.session_id : null;
      errorSession = sessionId;
      if (source === 'compact' && sessionId) clearReadRecords(sessionId);
      // (#39) The project dir is no repo and the walk down for its repos hit a cap: said below.
      let walkCapped = false;
      // A new, resumed or cleared session uses the commit issue settings on disk now
      //   (lib/commit-issue.ts; `/clear` starts a new session id).
      if ((source === 'startup' || source === 'resume' || source === 'clear') && sessionId) {
        // (#33) One deadline for the start-pin git calls (the hook's own timeout is 15 s; past it
        //   no snapshot is taken), and one `git worktree list` per repository (since #35 only the
        //   tip snapshot lists worktrees).
        startPinDeadline(START_PIN_BUDGET_MS.sessionStart);
        withSharedWorktreeList(() => {
          try {
            pinCommitIssueSettings(sessionId, projectDir(input.cwd ?? process.cwd(), process.env));
          } catch {
            // best-effort: without pins, a later file counts only when unchanged since the session dir was made
          }
          // …and the project mode its cwd has now (lib/project-mode.ts; not on compact, which
          //   would trust a marker written during the session).
          pinProjectMode(sessionId, projectDir(input.cwd ?? process.cwd(), process.env));
          // …and the user's policy globs with the start HEAD (I1, lib/changed-coverage.ts). Pinned
          //   whatever the changed-line mode: the static previews (I3a) count without it.
          walkCapped = pinCoverageStart(sessionId, projectDir(input.cwd ?? process.cwd(), process.env));
          // …and the requirement rows and policy `test:` lines it starts from (I2).
          pinSessionCriteria(sessionId, projectDir(input.cwd ?? process.cwd(), process.env));
          // …and the policy file as the policy watch's start (N8b, lib/deferral.ts; not on compact, which can come in
          //   the middle of the model's turn).
          notePolicySeen(sessionId, projectDir(input.cwd ?? process.cwd(), process.env));
        });
      }
      const warnings = source === 'startup' || source === 'resume' ? configWarnings(process.env) : [];
      // (H3) Every source, project mode: which checks are ai and which the user decides
      //   (lib/decision-authority.ts); not tied to the knowledge switch (GOODBOY_POLICY_GATE).
      let decisions: string | null = null;
      if (sessionId) {
        try {
          decisions = decisionAuthorityContext(projectDir(input.cwd ?? process.cwd(), process.env), sessionId);
        } catch {
          decisions = null;
        }
      }
      // (H4) The user's CLAUDE.md notice: /init once per project, or over its size budget.
      //   (H6) The test tier advice, once a session, when the measured tests are long.
      let claudeMd: string | null = null;
      let tier: { context: string; systemMessage: string } | null = null;
      if (sessionId) {
        const dir = projectDir(input.cwd ?? process.cwd(), process.env);
        try {
          if (projectMode(dir, sessionId) !== 'non-project') {
            const root = knowledgeRoot(dir).root;
            claudeMd = claudeMdNotice(root, source, process.env, dir);
            tier = tierAdvice(root, sessionId);
          }
        } catch {
          // best-effort notices
        }
      }
      // (J2) In goodboy's own repo, at a new or resumed session: untriaged field reports in the
      //   inbox (lib/field-report.ts). Only a notice; nothing runs by itself.
      let inbox: { systemMessage: string; context: string } | null = null;
      if (source === 'startup' || source === 'resume' || source === 'clear') {
        try {
          inbox = inboxNotice(projectDir(input.cwd ?? process.cwd(), process.env));
        } catch {
          inbox = null;
        }
      }
      // (H2, O1b) Every source, project mode: the project's knowledge files' content, or the skill to create them
      //   (lib/knowledge-inject.ts). The other parts above are built first and the files get what is left of the one
      //   9,500 character budget (Claude Code cuts a longer additionalContext to a preview).
      let knowledge: { context?: string; systemMessage?: string } = {};
      const context = composeSessionContext([decisions, tier?.context, inbox?.context], (budget) => {
        if (!sessionId || !knowledgeInjectionOn()) return undefined;
        try {
          knowledge = knowledgeSessionNotice(projectDir(input.cwd ?? process.cwd(), process.env), sessionId, budget);
        } catch {
          knowledge = {};
        }
        return knowledge.context;
      });
      const messages = [
        ...warnings,
        ...(knowledge.systemMessage ? [knowledge.systemMessage] : []),
        ...(claudeMd ? [claudeMd] : []),
        ...(tier ? [tier.systemMessage] : []),
        ...(inbox ? [inbox.systemMessage] : []),
        ...(walkCapped ? [WALK_CAP_NOTICE] : []),
      ];
      const out: Record<string, unknown> = {};
      if (messages.length > 0) out.systemMessage = messages.join('\n');
      if (context !== '') out.hookSpecificOutput = { hookEventName: 'SessionStart', additionalContext: context };
      process.stdout.write(JSON.stringify(out));
    })
    .catch((err) => {
      hookError(errorSession, 'session-start', 'fatal', err);
      process.stdout.write('{}');
    });
}
