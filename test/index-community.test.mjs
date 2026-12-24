import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  indexCommunity,
  orderByDependencies,
  resolveIndexTarget,
  syncCommunity,
} from '../scripts/index-community.mjs';

const commit = '1'.repeat(40);
const key = 'fixture-community-index-key';
const input = (ref) => ({ ref, commit, key });
const reply = (response, calls = []) => async (url, request) => {
  calls.push({ url, ...request, body: JSON.parse(request.body) });
  return response();
};

test('manual indexing resolves an existing exact tag from a workflow on main', () => {
  const calls = [];
  const git = (...args) => { calls.push(args); return commit; };
  const target = resolveIndexTarget({ event: 'workflow_dispatch', ref: 'refs/heads/main', tag: 'game-barrier@1.1.4' }, git);
  assert.deepEqual(target, { ref: 'refs/tags/game-barrier@1.1.4', commit, autoTag: false });
  assert.deepEqual(calls, [
    ['fetch', '--no-tags', 'https://github.com/hearthroom/components-community.git', 'refs/tags/game-barrier@1.1.4'],
    ['rev-parse', '--verify', 'FETCH_HEAD^{commit}'],
  ]);
});

test('manual indexing rejects non-release tags and workflow runs outside main before using Git', () => {
  const noGit = () => assert.fail('unexpected Git command');
  const req = { event: 'workflow_dispatch', ref: 'refs/heads/main', tag: 'game-barrier@1.1.4' };
  assert.throws(() => resolveIndexTarget({ ...req, ref: 'refs/heads/topic' }, noGit), /requires main/);
  for (const tag of ['', 'main', 'refs/tags/game-barrier@1.1.4', 'game-barrier@1.1.4\n', 'game-barrier@1.1.4\nother=x']) {
    assert.throws(() => resolveIndexTarget({ ...req, tag }, noGit), /invalid release tag/);
  }
  assert.throws(() => resolveIndexTarget(req, () => { throw new Error('Git error'); }), /could not resolve release tag/);
});

test('push on main enables autoTag while schedule disables autoTag', () => {
  const git = () => commit;
  assert.deepEqual(resolveIndexTarget({ event: 'push', ref: 'refs/heads/main', sha: commit }, git), {
    ref: 'refs/heads/main', commit, autoTag: true,
  });
  assert.deepEqual(resolveIndexTarget({ event: 'schedule', ref: 'refs/heads/main', sha: commit }, git), {
    ref: 'refs/heads/main', commit, autoTag: false,
  });
});

test('a pushed tag must still point at the pushed commit', () => {
  const ref = 'refs/tags/game-barrier@1.1.4';
  const git = (...args) => {
    assert.deepEqual(args, ['rev-parse', '--verify', ref + '^{commit}']);
    return commit;
  };
  assert.throws(() => resolveIndexTarget({ event: 'push', ref, sha: '2'.repeat(40) }, git), /moved/);
  assert.deepEqual(resolveIndexTarget({ event: 'push', ref, sha: commit }, git), { ref, commit, autoTag: false });
});

test('a main push submits the exact community source snapshot', async () => {
  const calls = [];
  const request = reply(() => Response.json({ name: 'community', commit }), calls);
  assert.equal(await indexCommunity(input('refs/heads/main'), request), 'source indexed');
  assert.equal(calls.length, 1);
  const [call] = calls;
  assert.equal(call.url, 'https://sukisuki.ai/internal/components/index-source/community');
  assert.equal(call.method, 'POST');
  assert.equal(call.redirect, 'error');
  assert.equal(call.headers['X-Component-Index-Key'], key);
  assert.deepEqual(call.body, { source: 'github:hearthroom/components-community', commit });
});

test('a version tag registers the same payload on an idempotent retry and checks readback', async () => {
  const calls = [];
  const item = { id: 'community/game-barrier', version: '1.1.4-rc.1+build.2', status: 'approved', commit, readmeLanguages: ['default', 'zh-Hant'] };
  const tag = { ...input('refs/tags/game-barrier@1.1.4-rc.1+build.2'), languages: ['default', 'zh-Hant'] };
  for (const status of [201, 200]) {
    const request = reply(() => Response.json(item, { status }), calls);
    assert.equal(await indexCommunity(tag, request), 'community/game-barrier@1.1.4-rc.1+build.2 indexed');
  }
  assert.equal(calls.length, 2);
  for (const call of calls) {
    assert.equal(call.url, 'https://sukisuki.ai/internal/components/index-community');
    assert.deepEqual(call.body, {
      source: 'github:hearthroom/components-community',
      component: 'game-barrier',
      version: item.version,
      commit,
      expectedReadmes: ['default', 'zh-Hant'],
    });
  }
});

test('checks durable approved release, pinned commit and README languages on readback', async () => {
  const target = { ...input('refs/tags/demo@1.0.0'), languages: ['default', 'ja'] };
  const item = { id: 'community/demo', version: '1.0.0', status: 'approved', commit, readmeLanguages: ['default', 'ja'] };
  for (const change of [{ commit: '2'.repeat(40) }, { status: 'delisted' }, { readmeLanguages: ['default'] }]) {
    await assert.rejects(indexCommunity(target, reply(() => Response.json({ ...item, ...change }))), /readback/);
  }
});

test('only the expected stale snapshot conflict is skipped and secrets are never leaked', async () => {
  const stale = () => Response.json({ error: 'source_commit_changed' }, { status: 409 });
  assert.equal(await indexCommunity(input('refs/heads/main'), reply(stale)), 'source snapshot superseded');
  await assert.rejects(indexCommunity(input('refs/tags/demo@1.0.0'), reply(stale)), /HTTP 409/);
  const denied = () => Response.json({ error: key }, { status: 401 });
  await assert.rejects(indexCommunity(input('refs/heads/main'), reply(denied)), { message: 'Catalog returned HTTP 401' });
  for (const [error, expected] of [['github_rate_limited', ' (github_rate_limited)'], [key, '']]) {
    const request = reply(() => Response.json({ error, detail: key }, { status: 503 }));
    await assert.rejects(indexCommunity(input('refs/heads/main'), request, async () => {}),
      { message: 'Catalog returned HTTP 503' + expected });
  }
});

test('ignores unrelated refs and rejects invalid configuration before network access', async () => {
  const noNetwork = () => assert.fail('unexpected request');
  for (const ref of ['refs/heads/topic', 'refs/tags/docs@draft', 'refs/tags/core@01.2.3']) {
    assert.equal(await indexCommunity(input(ref), noNetwork), 'index skipped for unrelated ref');
  }
  await assert.rejects(indexCommunity({ ...input('refs/heads/main'), key: '' }, noNetwork), /missing GAME_COMPONENT_INDEX_KEY/);
  await assert.rejects(indexCommunity({ ...input('refs/heads/main'), commit: '0'.repeat(40) }, noNetwork), /invalid commit/);
});

test('bounded retry for transient 5xx/429 failures only', async () => {
  const calls = [];
  const target = input('refs/heads/main');
  const transient = reply(() => calls.length === 1 ? new Response(null, { status: 503 }) : Response.json({ name: 'community', commit }), calls);
  assert.equal(await indexCommunity(target, transient, async () => {}), 'source indexed');
  assert.equal(calls.length, 2);
  calls.length = 0;
  await assert.rejects(indexCommunity(target, reply(() => new Response(null, { status: 401 }), calls)), /401/);
  assert.equal(calls.length, 1);
});

test('orderByDependencies places community dependencies before their dependents', () => {
  const entries = [
    { id: 'community/chat-check-roll', version: '1.0.0', dir: 'components/chat-check-roll' },
    { id: 'community/game-hud-kit', version: '1.0.1', dir: 'components/game-hud-kit' },
    { id: 'community/game-barrier', version: '1.1.4', dir: 'components/game-barrier' },
    { id: 'community/game-rng-kit', version: '1.0.0', dir: 'components/game-rng-kit' },
  ];
  const manifests = {
    'components/chat-check-roll/component.json': { requires: { components: { 'community/game-rng-kit': '^1.0.0' } } },
    'components/game-hud-kit/component.json': { requires: { components: { 'community/game-barrier': '^1.1.4' } } },
    'components/game-barrier/component.json': { requires: { components: { 'official/game-core': '^1.0.0' } } },
    'components/game-rng-kit/component.json': { requires: { components: {} } },
  };
  const ordered = orderByDependencies(entries, (entry) => manifests[entry.dir + '/component.json']);
  const ids = ordered.map((e) => e.id);
  assert.ok(ids.indexOf('community/game-rng-kit') < ids.indexOf('community/chat-check-roll'));
  assert.ok(ids.indexOf('community/game-barrier') < ids.indexOf('community/game-hud-kit'));
});

test('orderByDependencies terminates cleanly on cyclic dependencies', () => {
  const entries = [
    { id: 'community/a', version: '1.0.0', dir: 'components/a' },
    { id: 'community/b', version: '1.0.0', dir: 'components/b' },
  ];
  const manifests = {
    'components/a/component.json': { requires: { components: { 'community/b': '^1.0.0' } } },
    'components/b/component.json': { requires: { components: { 'community/a': '^1.0.0' } } },
  };
  const ordered = orderByDependencies(entries, (entry) => manifests[entry.dir + '/component.json']);
  assert.equal(ordered.length, 2);
  assert.deepEqual(new Set(ordered.map((e) => e.id)), new Set(['community/a', 'community/b']));
});

test('syncCommunity handles empty components list cleanly', async () => {
  const submitted = [];
  const git = (cmd) => {
    if (cmd === 'show') return JSON.stringify({ protocol: 1, components: [] });
    if (cmd === 'tag') return '';
    assert.fail('unexpected git cmd: ' + cmd);
  };
  await syncCommunity({ ...input('refs/heads/main'), autoTag: true }, git, async (t) => {
    submitted.push(t.ref);
    return 'source indexed';
  });
  assert.deepEqual(submitted, ['refs/heads/main']);
});

test('syncCommunity on push main auto-tags missing releases in dependency order without overwriting existing tags', async () => {
  const index = {
    protocol: 1,
    components: [
      { id: 'community/chat-check-roll', version: '1.0.0', dir: 'components/chat-check-roll' },
      { id: 'community/game-rng-kit', version: '1.0.0', dir: 'components/game-rng-kit' },
      { id: 'community/existing-kit', version: '1.0.0', dir: 'components/existing-kit' },
    ],
  };
  const manifests = {
    'components/chat-check-roll/component.json': { requires: { components: { 'community/game-rng-kit': '^1.0.0' } } },
    'components/game-rng-kit/component.json': { requires: { components: {} } },
    'components/existing-kit/component.json': { requires: { components: {} } },
  };
  const existingCommit = '2'.repeat(40);
  const tagMap = new Map([['existing-kit@1.0.0', existingCommit]]);
  const gitOps = [];
  const git = (cmd, ...args) => {
    if (cmd === 'show') {
      const target = args[0];
      if (target.endsWith(':hearthroom-index.json')) return JSON.stringify(index);
      for (const [k, v] of Object.entries(manifests)) {
        if (target.endsWith(':' + k)) return JSON.stringify(v);
      }
      assert.fail('unexpected show: ' + target);
    }
    if (cmd === 'tag' && args[0] === '--list') return [...tagMap.keys()].join('\n');
    if (cmd === 'tag' && args[0] === '-a') {
      const sep = args.indexOf('--');
      assert.ok(sep > 0, 'expected -- before tag name');
      const name = args[sep + 1];
      const targetCommit = args[sep + 2];
      assert.ok(!tagMap.has(name), 'must never overwrite existing tag ' + name);
      gitOps.push(['tag', name, targetCommit]);
      tagMap.set(name, targetCommit);
      return '';
    }
    if (cmd === 'push') {
      gitOps.push(['push', ...args]);
      return '';
    }
    if (cmd === 'rev-parse') {
      const name = args[1].replace(/^refs\/tags\//, '').replace(/\^\{commit\}$/, '');
      return tagMap.get(name);
    }
    if (cmd === 'ls-tree') return 'README.md\nREADME.zh-Hant.md';
    assert.fail('unexpected git: ' + cmd + ' ' + args.join(' '));
  };
  const submitted = [];
  await syncCommunity({ ...input('refs/heads/main'), autoTag: true }, git, async (t) => {
    submitted.push({ ref: t.ref, commit: t.commit, languages: t.languages });
    return 'ok';
  });
  assert.deepEqual(gitOps, [
    ['tag', 'game-rng-kit@1.0.0', commit],
    ['push', 'origin', 'refs/tags/game-rng-kit@1.0.0'],
    ['tag', 'chat-check-roll@1.0.0', commit],
    ['push', 'origin', 'refs/tags/chat-check-roll@1.0.0'],
  ]);
  assert.deepEqual(submitted.map((s) => s.ref), [
    'refs/heads/main',
    'refs/tags/game-rng-kit@1.0.0',
    'refs/tags/chat-check-roll@1.0.0',
    'refs/tags/existing-kit@1.0.0',
  ]);
  assert.equal(submitted[1].commit, commit);
  assert.equal(submitted[3].commit, existingCommit);
  assert.deepEqual(submitted[1].languages, ['default', 'zh-Hant']);
});

test('syncCommunity with autoTag false reconciles only existing tags and never creates tags', async () => {
  const index = {
    protocol: 1,
    components: [
      { id: 'community/ready', version: '1.0.0', dir: 'components/ready' },
      { id: 'community/untagged', version: '1.0.0', dir: 'components/untagged' },
    ],
  };
  const git = (cmd, ...args) => {
    if (cmd === 'show') {
      if (args[0].endsWith(':hearthroom-index.json')) return JSON.stringify(index);
      return JSON.stringify({ requires: { components: {} } });
    }
    if (cmd === 'tag' && args[0] === '--list') return 'ready@1.0.0';
    if (cmd === 'rev-parse') return '2'.repeat(40);
    if (cmd === 'ls-tree') return 'README.md';
    assert.fail('unexpected git command in read-only reconcile: ' + cmd + ' ' + args.join(' '));
  };
  const submitted = [];
  await syncCommunity({ ...input('refs/heads/main'), autoTag: false }, git, async (t) => {
    submitted.push(t.ref);
    return 'ok';
  });
  assert.deepEqual(submitted, ['refs/heads/main', 'refs/tags/ready@1.0.0']);
});

test('syncCommunity tries failed registrations once more after a pause, keeping dependency order', async () => {
  const components = ['base', 'steady', 'kit'].map((name) => ({ id: `community/${name}`, version: '1.0.0', dir: `components/${name}` }));
  const git = (cmd, ...args) => {
    if (cmd === 'show') {
      if (args[0].endsWith(':hearthroom-index.json')) return JSON.stringify({ protocol: 1, components });
      return JSON.stringify({ requires: { components: args[0].includes('/kit/') ? { 'community/base': '^1.0.0' } : {} } });
    }
    if (cmd === 'tag') return components.map(({ id, version }) => `${id.slice(10)}@${version}`).join('\n');
    if (cmd === 'rev-parse') return commit;
    if (cmd === 'ls-tree') return '';
    assert.fail('unexpected git: ' + cmd);
  };
  const run = async (failing) => {
    const steps = [];
    const submit = async ({ ref }) => {
      const name = ref.replace(/^refs\/(heads|tags)\//, '');
      steps.push(name);
      if (failing(name, steps)) throw new Error('Catalog returned HTTP 503 (component_source_unreachable)');
      return 'ok';
    };
    const result = syncCommunity({ ...input('refs/heads/main'), autoTag: false }, git, submit, async (ms) => { steps.push(ms); });
    return { steps, result: await result.then(() => 'done', (error) => error.message) };
  };
  const first = ['main', 'base@1.0.0', 'steady@1.0.0', 'kit@1.0.0'];
  const again = [60_000, 'base@1.0.0', 'kit@1.0.0'];

  assert.deepEqual(await run(() => false), { steps: first, result: 'done' });
  assert.deepEqual(await run((name, steps) => /base|kit/.test(name) && !steps.includes(60_000)), { steps: [...first, ...again], result: 'done' });
  assert.deepEqual(await run((name) => /base|kit/.test(name)), { steps: [...first, ...again], result: '2 catalog registration(s) failed' });
});
