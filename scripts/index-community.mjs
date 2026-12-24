import { setTimeout as delay } from 'node:timers/promises';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const origin = 'https://sukisuki.ai';
const repository = 'hearthroom/components-community';
const source = `github:${repository}`;
const number = '(?:0|[1-9][0-9]*)';
const prereleaseId = `(?:${number}|[0-9]*[a-zA-Z-][0-9a-zA-Z-]*)`;
const buildId = '[0-9a-zA-Z-]+';
const version = `${number}\\.${number}\\.${number}(?:-${prereleaseId}(?:\\.${prereleaseId})*)?(?:\\+${buildId}(?:\\.${buildId})*)?`;
const releaseRef = new RegExp(`^refs/tags/([a-z0-9-]{2,48})@(${version})(?![\\s\\S])`);

function gitCommand(...args) {
  return execFileSync('git', args, { encoding: 'utf8', timeout: 30_000, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

export function resolveIndexTarget({ event, ref, tag, sha }, git = gitCommand) {
  if (event === 'push' || event === 'schedule') {
    if (ref === 'refs/heads/main') {
      return {
        ref,
        commit: git('rev-parse', '--verify', 'HEAD^{commit}'),
        autoTag: event === 'push',
      };
    }
    if (!releaseRef.test(ref)) throw new Error('invalid release tag');
    const commit = git('rev-parse', '--verify', ref + '^{commit}');
    if (commit !== sha) throw new Error('release tag moved');
    return { ref, commit, autoTag: false };
  }
  if (event !== 'workflow_dispatch' || ref !== 'refs/heads/main') throw new Error('manual indexing requires main');

  const tagRef = `refs/tags/${tag}`;
  if (!releaseRef.test(tagRef)) throw new Error('invalid release tag');
  try {
    git('fetch', '--no-tags', `https://github.com/${repository}.git`, tagRef);
    return { ref: tagRef, commit: git('rev-parse', '--verify', 'FETCH_HEAD^{commit}'), autoTag: false };
  } catch {
    throw new Error('could not resolve release tag');
  }
}

export async function indexCommunity({ ref, commit, key, languages = [] }, request = fetch, wait = delay) {
  const snapshot = ref === 'refs/heads/main';
  const tag = releaseRef.exec(ref);
  if (!snapshot && !tag) return 'index skipped for unrelated ref';

  if (!/^(?!0{40}$)[0-9a-f]{40}$/.test(commit)) throw new Error('invalid commit');
  if (!key) throw new Error('missing GAME_COMPONENT_INDEX_KEY');

  const path = snapshot ? '/internal/components/index-source/community' : '/internal/components/index-community';
  const body = { source, commit };
  if (tag) {
    body.component = tag[1];
    body.version = tag[2];
    if (languages.length) body.expectedReadmes = languages;
  }

  let response;
  const pauses = [0, 5000, 20000];
  for (const [attempt, pause] of pauses.entries()) {
    if (pause) await wait(pause);
    try {
      response = await request(origin + path, {
        method: 'POST',
        redirect: 'error',
        headers: { 'Content-Type': 'application/json', 'X-Component-Index-Key': key },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(90_000),
      });
    } catch {
      response = undefined;
    }
    if (response && response.status < 500 && response.status !== 429) break;
    if (attempt < pauses.length - 1) await response?.body?.cancel().catch(() => {});
  }
  if (!response) throw new Error('catalog request failed');

  const result = await response.json().catch(() => null);
  if (snapshot && response.status === 409) {
    if (result?.error === 'source_commit_changed') return 'source snapshot superseded';
  }
  if (response.status !== 200 && (snapshot || response.status !== 201)) {
    const known = ['github_rate_limited', 'source_unreachable', 'component_source_unreachable',
      'component_version_conflict', 'component_manifest_invalid', 'source_blocked'];
    const reason = known.includes(result?.error) ? ` (${result.error})` : '';
    throw new Error(`Catalog returned HTTP ${response.status}${reason}`);
  }

  if (snapshot) {
    if (result?.name !== 'community' || result.commit !== commit) throw new Error('unexpected catalog response');
    return 'source indexed';
  }
  const id = `community/${body.component}`;
  if (result?.id !== id || result.version !== body.version) throw new Error('unexpected catalog response');
  if (result.status !== 'approved' || result.commit !== commit || !Array.isArray(result.readmeLanguages) ||
      languages.some((lang) => !result.readmeLanguages.includes(lang))) {
    throw new Error('catalog readback mismatch');
  }
  return `${id}@${body.version} indexed`;
}

export function orderByDependencies(entries, loadManifest) {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const state = new Map();
  const ordered = [];
  function visit(entry) {
    const mark = state.get(entry.id);
    if (mark === 'done' || mark === 'visiting') return;
    state.set(entry.id, 'visiting');
    const manifest = loadManifest(entry);
    const deps = Object.keys(manifest?.requires?.components ?? {});
    for (const depId of deps) {
      const dep = byId.get(depId);
      if (dep) visit(dep);
    }
    state.set(entry.id, 'done');
    ordered.push(entry);
  }
  for (const entry of entries) visit(entry);
  return ordered;
}

function releaseLanguages({ ref, commit }, git) {
  const [, name, version] = releaseRef.exec(ref);
  const index = JSON.parse(git('show', commit + ':hearthroom-index.json'));
  const entry = index.components.find((item) => item.id === 'community/' + name && item.version === version);
  if (!entry) throw new Error('release missing from tagged index');
  const files = git('ls-tree', '--name-only', commit + ':' + entry.dir).split('\n');
  return ['default', 'zh-Hant', 'zh-Hans', 'en', 'ja', 'ko'].filter((lang) =>
    files.includes(lang === 'default' ? 'README.md' : 'README.' + lang + '.md'));
}

// A main merge publishes source metadata, creates missing immutable release tags
// (when autoTag is enabled on push:main), and indexes/reconciles all releases in
// dependency order. Existing release tags are never moved or overwritten.
// Many new releases in one push can make GitHub refuse the catalog's reads for a
// few minutes, so whatever failed gets one more round after the rest are done.
export async function syncCommunity(target, git = gitCommand, submit = indexCommunity, wait = delay) {
  let failures = 0;
  const retries = [];
  async function register(ref, resolve, last = false) {
    try {
      const commit = resolve();
      const languages = ref === 'refs/heads/main' ? [] : releaseLanguages({ ref, commit }, git);
      console.log(await submit({ ref, commit, languages, key: target.key }));
    } catch (error) {
      const reason = `${ref} — ${error.message.split('\n')[0]}`;
      if (last) {
        failures++;
        console.error(`::error::${reason}`);
      } else {
        retries.push([ref, resolve]);
        console.log(`will retry: ${reason}`);
      }
    }
  }
  await register(target.ref, () => target.commit);
  if (target.ref === 'refs/heads/main') {
    const rawTags = git('tag', '--list');
    const tags = new Set(rawTags ? rawTags.split('\n').filter(Boolean) : []);
    const index = JSON.parse(git('show', target.commit + ':hearthroom-index.json'));
    const entries = orderByDependencies(index.components ?? [], (entry) => {
      try {
        return JSON.parse(git('show', `${target.commit}:${entry.dir}/component.json`));
      } catch {
        return null;
      }
    });
    for (const { id, version } of entries) {
      const tag = id.slice('community/'.length) + '@' + version;
      const ref = 'refs/tags/' + tag;
      if (!id.startsWith('community/') || !releaseRef.test(ref)) throw new Error('invalid community index');
      if (!tags.has(tag) && target.autoTag) {
        try {
          git('tag', '-a', '-m', `Release ${id}@${version}`, '--', tag, target.commit);
          git('push', 'origin', ref);
          tags.add(tag);
        } catch (error) {
          failures++;
          console.error(`::error::${ref} — ${error.message.split('\n')[0]}`);
          continue;
        }
      }
      if (tags.has(tag)) await register(ref, () => git('rev-parse', '--verify', ref + '^{commit}'));
    }
  }
  if (retries.length) await wait(60_000);
  for (const [ref, resolve] of retries.splice(0)) await register(ref, resolve, true);
  if (failures) throw new Error(`${failures} catalog registration(s) failed`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const target = resolveIndexTarget({
      event: process.env.GITHUB_EVENT_NAME,
      ref: process.env.GITHUB_REF,
      sha: process.env.GITHUB_SHA,
      tag: process.env.GAME_COMPONENT_TAG,
    });
    await syncCommunity({ ...target, key: process.env.GAME_COMPONENT_INDEX_KEY });
  } catch (error) {
    console.error('::error::' + error.message.split('\n')[0]);
    process.exitCode = 1;
  }
}
