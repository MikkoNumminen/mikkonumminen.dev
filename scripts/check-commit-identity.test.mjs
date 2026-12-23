import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  ALLOWED_EMAILS,
  findViolations,
  isAllowed,
  maskEmail,
  parseLog,
  trailerEmails,
} from './lib/commit-identity.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(ROOT, 'scripts', 'check-commit-identity.mjs');
const OWNER = ALLOWED_EMAILS[0];
const WORK = 'someone@work.example';

const commit = (over = {}) => ({
  sha: 'a'.repeat(40),
  author: OWNER,
  committer: OWNER,
  message: 'fix: something',
  ...over,
});

describe('trailerEmails', () => {
  it.each([
    ['Co-authored-by: A B <someone@work.example>', 'Co-authored-by'],
    ['co-authored-by: someone@work.example', 'co-authored-by'],
    ['Signed-off-by: A B <someone@work.example>', 'Signed-off-by'],
    ['Reviewed-by: A B <someone@work.example>', 'Reviewed-by'],
    ['Cc: A B <someone@work.example>', 'Cc'],
  ])('reads %s', (line, field) => {
    expect(trailerEmails(`subject\n\n${line}\n`)).toEqual([{ field, email: WORK }]);
  });

  it('finds a trailer in the middle of a squash message', () => {
    const message = `one\n\nCo-authored-by: A <${WORK}>\n\n* two\n\nmore text\n`;
    expect(trailerEmails(message)).toHaveLength(1);
  });

  it('ignores prose and action refs', () => {
    expect(trailerEmails('uses: actions/checkout@v7\nask me at someone@work.example')).toEqual(
      [],
    );
  });
});

describe('findViolations', () => {
  it('accepts the owner and the bots, whatever the case', () => {
    for (const email of ALLOWED_EMAILS) {
      expect(isAllowed(email.toUpperCase())).toBe(true);
      expect(findViolations([commit({ author: email, committer: email })])).toEqual([]);
    }
  });

  it.each(['author', 'committer'])('reports a foreign %s', (field) => {
    expect(findViolations([commit({ [field]: WORK })])).toEqual([
      { sha: 'a'.repeat(40), field, email: WORK },
    ]);
  });

  it('reports a foreign trailer on an otherwise clean commit', () => {
    const message = `fix: x\n\nCo-authored-by: A <${WORK}>`;
    expect(findViolations([commit({ message })]).map((v) => v.field)).toEqual([
      'Co-authored-by',
    ]);
  });

  it('reports an empty address and a look-alike of an allowed one', () => {
    expect(findViolations([commit({ author: '' })])).toHaveLength(1);
    expect(isAllowed(`x${OWNER}`)).toBe(false);
    expect(isAllowed(`${OWNER}.evil.example`)).toBe(false);
  });
});

describe('maskEmail', () => {
  it('keeps the domain only', () => {
    expect(maskEmail(WORK)).toBe('***@work.example');
    expect(maskEmail('nonsense')).toBe('(no valid address)');
  });
});

describe('parseLog', () => {
  it('splits commits whose messages span lines', () => {
    const log = `s1\0a\0b\0one\n\nbody\n\0\ns2\0c\0d\0two\n\0\n`;
    expect(parseLog(log).map((c) => [c.sha, c.author, c.committer])).toEqual([
      ['s1', 'a', 'b'],
      ['s2', 'c', 'd'],
    ]);
  });
});

describe('the script against a real repository', () => {
  let repo;
  const env = (email) => ({
    ...process.env,
    GIT_AUTHOR_NAME: 'T',
    GIT_COMMITTER_NAME: 'T',
    GIT_AUTHOR_EMAIL: email,
    GIT_COMMITTER_EMAIL: email,
    GIT_CONFIG_GLOBAL: path.join(repo, 'no-such-config'),
    GIT_CONFIG_NOSYSTEM: '1',
  });
  const git = (email, ...args) =>
    execFileSync('git', args, { cwd: repo, env: env(email), encoding: 'utf8' }).trim();
  const add = (email, message) => {
    git(email, 'commit', '-q', '--allow-empty', '-m', message);
    return git(email, 'rev-parse', 'HEAD');
  };
  const run = (...args) =>
    spawnSync(process.execPath, [SCRIPT, ...args], { cwd: repo, encoding: 'utf8' });
  let old, clean, bad;

  beforeAll(() => {
    repo = mkdtempSync(path.join(tmpdir(), 'commit-identity-'));
    git(OWNER, 'init', '-q');
    old = add(WORK, 'old commit on master');
    clean = add(OWNER, 'clean');
    bad = add(OWNER, `bad\n\nCo-authored-by: A <${WORK}>`);
  });
  afterAll(() => rmSync(repo, { recursive: true, force: true }));

  it('passes a clean range and leaves older commits alone', () => {
    const result = run(old, clean);
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('1 commit(s) checked');
  });

  it('fails on a foreign trailer without printing the address', () => {
    const result = run(old, bad);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Co-authored-by: ***@work.example');
    expect(result.stdout + result.stderr).not.toContain(WORK);
  });

  it('fails closed on an unknown base and on an empty range', () => {
    expect(run('0'.repeat(40), clean).status).toBe(2);
    expect(run(clean, clean).status).toBe(2);
  });
});

describe('the CI job', () => {
  const ci = readFileSync(path.join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8');

  it('runs the script with the full history of the pull request', () => {
    const job = /\n {2}commit-identity:\n[\s\S]*?(?=\n {2}\S|$)/.exec(ci)?.[0] ?? '';
    expect(job).toContain('fetch-depth: 0');
    expect(job).toContain('scripts/check-commit-identity.mjs "$BASE_SHA" "$HEAD_SHA"');
  });
});
