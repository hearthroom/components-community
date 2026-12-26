import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { scan } from '../scripts/check-public-source.mjs';

const serial = String(105000 + 17);
const host = 'https://' + 'db.internal';
const token = 'ghp_' + 'Z1k6'.repeat(9);
const sample = 'demoSample';
const names = new Set([createHash('sha256').update(sample.toLowerCase()).digest('hex')]);
const check = (text, file = 'docs/demo.md') => scan(file, text, names).map(hit => hit.rule);

test('detects credential formats without depending on variable names', () => {
  for (const value of [token, 'github_pat_' + 'ab1'.repeat(28), 'sk-' + 'xB29'.repeat(12),
    'AKIA' + 'Z6Z7'.repeat(4), '-----BEGIN ' + 'OPENSSH PRIVATE KEY-----',
    '"api_key": "' + 'Ab9c'.repeat(8) + '"', 'Authorization: Bearer ' + 'z7F.'.repeat(9)]) {
    assert.ok(check(value).includes('credential'));
  }
});

test('recognizes private destinations, paths and case-insensitive project names', () => {
  for (const value of [host, 'wss://' + '192.168.2.4:81/a', 'https://' + '172.31.4.6', 'http://' + '10.0.2.3']) {
    assert.ok(check(value).includes('internal URL'));
  }
  for (const value of ['/Users' + '/demo/dev', '/home' + '/user/src', 'C:' + '\\Users\\demo\\x', 'private/' + 'studio/example']) {
    assert.ok(check(value).includes('private path'));
  }
  assert.ok(check('x/' + sample.toUpperCase() + '/a').includes('internal name'));
  assert.deepEqual(check('prefix' + sample + 'suffix'), []);
});

test('the catalog exception is for one top-level demoCard value only', () => {
  const path = 'cards/sample/component.json';
  const json = JSON.stringify({ demoCard: serial });
  assert.deepEqual(check(json, path), []);
  for (const [value, file] of [[json, 'notes.json'], [JSON.stringify({ meta: { demoCard: serial } }), path],
    [JSON.stringify({ demoCard: serial, note: serial }), path], ['卡號 ' + serial], ['cardId: ' + serial],
    ['https://sukisuki.ai/cards/' + serial], ['#' + serial], ['demo ' + serial]]) {
    assert.ok(check(value, file).includes('card number'));
  }
});

test('public examples, graphics and ordinary game numbers pass', () => {
  for (const text of ['https://github.com/hearthroom/components', 'http://localhost:8080',
    'https://example.org', 'https://172.32.1.1', 'apiKey = process.env.KEY',
    'token: "YOUR_TOKEN_HERE"', 'Authorization: Bearer <token>', 'max = 100000;',
    'color: #' + serial + ';', 'v * 104729', '{"areaKm2":109436}', 'abcdef' + serial + 'ab']) {
    assert.deepEqual(check(text), []);
  }
});

test('CLI checks tracked files and link targets without printing the matched text or reading external files', t => {
  const root = mkdtempSync(join(tmpdir(), 'source-check-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd: root });
  const run = () => spawnSync(process.execPath, [fileURLToPath(new URL('../scripts/check-public-source.mjs', import.meta.url))],
    { cwd: root, encoding: 'utf8', env: { ...process.env, BASE_COMMIT: '' } });
  git('init', '-q');
  writeFileSync(join(root, 'untracked'), token);
  symlinkSync('untracked', join(root, 'link'));
  git('add', 'link');
  assert.equal(run().status, 0);
  writeFileSync(join(root, 'new file.txt'), 'first\n' + token);
  symlinkSync('/Users' + '/demo/project', join(root, 'private-link'));
  git('add', 'new file.txt', 'private-link');
  const result = run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /new file.txt":2.*credential/);
  assert.match(result.stderr, /private-link":1.*private path/);
  assert.ok(!(result.stderr + result.stdout).includes(token));
});

test('code expressions are not tokens; assigned credentials and card links are still rejected', () => {
  assert.deepEqual(check('const token = p.captureInitialIdentity();'), []);
  assert.deepEqual(check('const n = ' + serial + ' + 17;'), []);
  assert.ok(check('name: "demo", card: ' + serial + ',').includes('card number'));
  assert.ok(check('const url = "https://example.org/play/' + serial + '";').includes('card number'));
  assert.ok(check('x = "https://test:' + 'DemoText'.repeat(3) + '@example.org"').includes('credential'));
  assert.ok(check('"' + 'apiKey' + '": "' + 'Ab.c'.repeat(8) + '"').includes('credential'));
  assert.ok(check('prefix_' + sample + '_config').includes('internal name'));
});

test('only a real root demoCard is exempt even if a nested field has the same value', () => {
  const bad = JSON.stringify({ comment: { demoCard: serial }, demoCard: serial });
  assert.ok(check(bad, 'cards/demo/component.json').includes('card number'));
});

test('a base commit exempts only unchanged non-secret lines, not copies, new paths or old credentials', t => {
  const root = mkdtempSync(join(tmpdir(), 'base-check-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });
  const write = text => writeFileSync(join(root, 'old.txt'), text);
  git('init', '-q');
  write(host + '\n' + token);
  git('add', 'old.txt');
  git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'base');
  const base = git('rev-parse', 'HEAD').trim();
  const run = () => spawnSync(process.execPath, [fileURLToPath(new URL('../scripts/check-public-source.mjs', import.meta.url))],
    { cwd: root, encoding: 'utf8', env: { ...process.env, BASE_COMMIT: base } });
  assert.match(run().stderr, /credential/);
  write('moved down one line\n' + host);
  assert.equal(run().status, 0);
  write(host + '\n' + host);
  assert.match(run().stderr, /internal URL/);
  write('ok');
  writeFileSync(join(root, token), 'ok');
  git('add', token);
  const result = run();
  assert.equal(result.status, 1);
  assert.ok(!result.stderr.includes(token));
  rmSync(join(root, token));
  const missing = run();
  assert.equal(missing.status, 1);
  assert.ok(!missing.stderr.includes(token));
});

test('common game values and property access are not leaks', () => {
  for (const text of ['const token = options.session.accessToken;', 'if (value > 100000) return;',
    '{"score": 100000 }', 'Win 100000 points', 'deal 100000 damage']) assert.deepEqual(check(text), []);
  assert.ok(check('token = "sample.fake.' + 'value.long.token"').includes('credential'));
  assert.ok(check(serial).includes('card number'));
});
