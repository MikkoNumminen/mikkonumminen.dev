/**
 * The Node version is written in three places because each has its own reader:
 * `.nvmrc` (CI and nvm), `engines` (Vercel, npm and check:env) and `volta`
 * (Volta, which reads nothing else). A bump that misses one leaves two machines
 * on different versions without any error.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => readFileSync(path.join(root, file), 'utf8');

describe('Node version pins', () => {
  it('agree across .nvmrc, engines and volta', () => {
    const version = read('.nvmrc').trim();
    const pkg = JSON.parse(read('package.json'));
    expect(version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(pkg.engines.node).toBe(`^${version}`);
    expect(pkg.volta.node).toBe(version);
  });
});
