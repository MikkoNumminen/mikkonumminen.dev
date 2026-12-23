/**
 * Which e-mail addresses may appear in this repository's commits.
 *
 * The repository is public, and an address in a commit cannot be taken back
 * without rewriting history. Git invents one when none is configured (on a
 * domain-joined Windows machine it takes the work address from the login), and
 * a squash merge then copies every author on the branch into a Co-authored-by
 * line on master. So the list says what is allowed, not what is forbidden.
 *
 * Pure functions; `scripts/check-commit-identity.mjs` does the git and the
 * printing.
 */

export const ALLOWED_EMAILS = [
  // The owner, as GitHub's noreply address.
  '78312739+MikkoNumminen@users.noreply.github.com',
  // Dependabot: author and co-author, then the address it signs off with.
  '49699333+dependabot[bot]@users.noreply.github.com',
  'support@github.com',
  // GitHub itself: the committer of anything made in the web interface.
  'noreply@github.com',
  // GitHub Actions.
  '41898282+github-actions[bot]@users.noreply.github.com',
];

const ALLOWED = new Set(ALLOWED_EMAILS.map((email) => email.toLowerCase()));

/** `git log --format` for `parseLog`. NUL cannot occur in a commit message. */
export const LOG_FORMAT = '%H%x00%ae%x00%ce%x00%B%x00';

/** @returns {{sha: string, author: string, committer: string, message: string}[]} */
export function parseLog(output) {
  const fields = output.split('\0');
  const commits = [];
  for (let i = 0; i + 3 < fields.length; i += 4) {
    commits.push({
      sha: fields[i].trim(),
      author: fields[i + 1],
      committer: fields[i + 2],
      message: fields[i + 3],
    });
  }
  return commits;
}

/**
 * Every address in a trailer-shaped line: any `Something-by:` line, and any
 * other `Token:` line holding an address in angle brackets.
 *
 * The whole message is read, not only its last paragraph as git does: a squash
 * merge concatenates messages, so a trailer can end up in the middle.
 */
export function trailerEmails(message) {
  const found = [];
  for (const line of message.split(/\r?\n/)) {
    const trailer = /^\s*([A-Za-z][A-Za-z0-9-]*)\s*:\s*(.*)$/.exec(line);
    if (!trailer) continue;
    const [, token, value] = trailer;
    const pattern = /-by$/i.test(token) ? /[^\s<>,;"]+@[^\s<>,;"]+/g : /<([^<>]*@[^<>]*)>/g;
    for (const match of value.matchAll(pattern)) {
      found.push({ field: token, email: (match[1] ?? match[0]).trim() });
    }
  }
  return found;
}

export function isAllowed(email) {
  return ALLOWED.has(email.trim().toLowerCase());
}

/** The domain alone: CI logs are public, so the address itself is never printed. */
export function maskEmail(email) {
  const at = email.lastIndexOf('@');
  return at === -1 ? '(no valid address)' : `***@${email.slice(at + 1)}`;
}

/** @returns {{sha: string, field: string, email: string}[]} one per disallowed address */
export function findViolations(commits) {
  return commits.flatMap(({ sha, author, committer, message }) =>
    [
      { field: 'author', email: author },
      { field: 'committer', email: committer },
      ...trailerEmails(message),
    ]
      .filter(({ email }) => !isAllowed(email))
      .map((entry) => ({ sha, ...entry })),
  );
}
