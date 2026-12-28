// The import records a close on the provider even when the to-do is done here, so a later reopen there brings it back
// (server/issueimport.ts, the closure lookup: `openImported` in server/issues.ts, issue #8643).
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.TZ = 'UTC';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-issueimport-reopen-'));
process.env.TASKDESK_DATA = path.join(dir, 'data');
process.env.HOME = dir;
fs.mkdirSync(path.join(dir, 'data'), { recursive: true });
after(() => fs.rmSync(dir, { recursive: true, force: true }));

const { fromGithub } = await import('./issueimport.ts');
const issues = await import('./issues.ts');

test('GitHub: an issue done here still records a close there, so a reopen brings it back', async () => {
  const issue = (number: number, state: 'open' | 'closed') => ({ number, title: `Issue ${number}`, state, labels: [], assignees: [], url: '', created: '2026-01-01T00:00:00Z' });
  issues.importIssues(null, [fromGithub('acme/reopen', issue(17, 'open'), () => null)]);
  const mine = () => issues.listIssues(null).issues.find((i) => i.ext?.github === 'acme/reopen#17')!;
  issues.updateIssue({ person: null }, mine().id, { status: 'done' });
  // A stand-in for gh on the PATH the service gives it: the open list it prints, and the answer for issue 17.
  const bin = path.join(dir, '.local', 'bin');
  fs.mkdirSync(bin, { recursive: true });
  const stub = (openList: string, closedAnswer: string) =>
    fs.writeFileSync(path.join(bin, 'gh'), `#!/bin/sh\ncase "$*" in *state=open*) ${openList} ;; *issues/17*) ${closedAnswer} ;; esac\n`, { mode: 0o755 });
  const { importGithub } = await import('./issueimport.ts');
  // Closed there while done here: it was last seen open there, so the lookup asks for it and records the close.
  stub('', `echo '${JSON.stringify(issue(17, 'closed'))}'`);
  await importGithub(null, ['acme/reopen']);
  assert.equal(mine().status, 'done');
  // Reopened there: the close above is what makes this a change, and the to-do comes back to the list.
  stub(`echo '${JSON.stringify(issue(17, 'open'))}'`, '');
  await importGithub(null, ['acme/reopen']);
  assert.equal(mine().status, 'backlog');
});
