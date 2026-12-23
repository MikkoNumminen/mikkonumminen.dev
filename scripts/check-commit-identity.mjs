#!/usr/bin/env node
/**
 * Fails when a commit carries an e-mail address outside the allow-list in
 * `scripts/lib/commit-identity.mjs`, as author, committer or trailer.
 *
 *   npm run check:commits                                   # origin/master..HEAD
 *   node scripts/check-commit-identity.mjs <base> <head>    # CI, per pull request
 *
 * Only commits a branch adds are checked. Older commits on master carry other
 * addresses, and history is not rewritten for them.
 */
import { execFileSync } from 'node:child_process';
import { LOG_FORMAT, findViolations, maskEmail, parseLog } from './lib/commit-identity.mjs';

const args = process.argv.slice(2);
if (args.length !== 0 && args.length !== 2) {
  console.error('usage: check-commit-identity.mjs [<base> <head>]');
  process.exit(2);
}
const [base, head] = args.length === 2 ? args : ['origin/master', 'HEAD'];

let output;
try {
  output = execFileSync(
    'git',
    ['log', `--format=${LOG_FORMAT}`, '--end-of-options', `${base}..${head}`, '--'],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
} catch {
  // Fail closed: a missing ref must not read as "nothing to complain about".
  console.error(`check:commits: cannot read ${base}..${head}. Fetch the base first.`);
  process.exit(2);
}

const commits = parseLog(output);
if (args.length === 2 && commits.length === 0) {
  console.error(`check:commits: ${base}..${head} holds no commits, so nothing was checked.`);
  process.exit(2);
}

const violations = findViolations(commits);
for (const { sha, field, email } of violations) {
  console.error(`✗ ${sha.slice(0, 12)} ${field}: ${maskEmail(email)}`);
}
if (violations.length > 0) {
  console.error(
    '\ncheck:commits: these addresses are not on the allow-list. Set the noreply identity\n' +
      'in this repository (see CONTRIBUTING.md, Setup) and commit the work again on a new\n' +
      'branch. Do not push this one: an address that reaches GitHub stays there.',
  );
  process.exit(1);
}
console.log(`check:commits: ${commits.length} commit(s) checked, all addresses allowed.`);
