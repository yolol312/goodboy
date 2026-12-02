// Read-before-edit (track G, O1b): the editor must know the file it edits, from its own read or its own edit.
//
// - Only inside the editing session's project: a file outside it (the scratchpad under /private/tmp, ~/.claude memory
//   files, plugin files) is not checked, and Claude Code's own Edit tool already asks for a Read. "Inside" is judged
//   against the enclosing project root (projectRoot, not the nested worktree projectDir) and CLAUDE_PROJECT_DIR, and
//   a file counts when its path as spelled (lexically, links not followed) OR its real path is under one of them: a
//   project path that is a link pointing outside is still a project file (S3 of the O1b security review), and a link
//   or `..` can not move an outside file in.
// - No turn window: a read of any age counts. What the editor knew before the last compaction does not
//   (lib/file-tracker.ts lastKnownVersion), and a record counts only for the agent that made it.
// - "Changed since" compares the file's content hash taken at the read or own edit when the mtime differs
//   (changedSinceKnown), not the mtime alone.

import { isAbsolute, relative, resolve, sep } from 'node:path';
import { changedSinceKnown, lastKnownVersion } from './file-tracker';
import { isUnder, leavesRoot } from './private-files';
import { projectRoot } from './project-dir';

export type ReadBeforeEdit =
  /** Nothing to ask: outside the project, or the editor knows the file as it is. */
  | { kind: 'pass' }
  /** The editor never read or edited the file (since the last compaction). */
  | { kind: 'unread' }
  /** The editor's read or own edit is of an older version of the file. */
  | { kind: 'stale'; via: 'read' | 'edit' };

/** The roots read-before-edit checks under for a call whose hook cwd is `cwd`: the enclosing project root, and
 *  CLAUDE_PROJECT_DIR when it is set and absolute (a hook cwd outside it still edits its files). */
export function editRoots(cwd: string, env: NodeJS.ProcessEnv = process.env): string[] {
  const roots = [resolve(projectRoot(cwd, env))];
  const p = (env.CLAUDE_PROJECT_DIR ?? '').trim();
  if (p !== '' && isAbsolute(p) && resolve(p) !== sep && !roots.includes(resolve(p))) roots.push(resolve(p));
  return roots;
}

/** Whether `absPath` is a project file: under a root by its spelled path or by its real path. */
export function inProject(absPath: string, roots: readonly string[]): boolean {
  return roots.some((r) => !leavesRoot(relative(resolve(r), resolve(absPath))) || isUnder(absPath, r));
}

/** The verdict for an edit of the existing file `absPath` (as the file tool opens it) by an editor of scope `scope`
 *  (agent_id, 'main', or undefined for any record) in the session whose project roots are `roots` (editRoots). */
export function readBeforeEdit(args: { sessionId: string; absPath: string; roots: readonly string[]; scope: string | undefined }): ReadBeforeEdit {
  if (!inProject(args.absPath, args.roots)) return { kind: 'pass' };
  const known = lastKnownVersion(args.sessionId, args.absPath, args.scope);
  if (known === null) return { kind: 'unread' };
  return changedSinceKnown(args.absPath, known) ? { kind: 'stale', via: known.via } : { kind: 'pass' };
}
