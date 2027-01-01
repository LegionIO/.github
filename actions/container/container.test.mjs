import assert from 'node:assert/strict';
import test from 'node:test';
import { buildImage, pullBase, releaseChecksum, target, workerSettings, workflowTarget } from './build.mjs';
import { listTags, nextTag, publish } from './publish.mjs';

const worker = target('LegionIO/lex-tasker', 'v1.2.3');
const base = target('LegionIO/LegionIO', '1.9.52');
const digest = `ghcr.io/legionio/legionio@sha256:${'a'.repeat(64)}`;
const dispatch = {
  GITHUB_REPOSITORY: 'LegionIO/.github',
  GITHUB_EVENT_NAME: 'workflow_dispatch',
  GEM_VERSION: 'latest',
};

test('central dispatch looks up latest in the selected release repository', () => {
  for (const [kind, gem] of [['legionio', base], ['lex', worker]]) {
    const env = { ...dispatch, IMAGE_KIND: kind, LEX_REPOSITORY: 'lex-tasker' };
    const resolved = workflowTarget(env, (...args) => {
      assert.deepEqual(args, ['gh', 'api', `repos/${gem.repository}/releases/latest`, '--jq', '.tag_name']);
      return gem.release;
    });
    assert.deepEqual(resolved, gem);
    assert.deepEqual(workflowTarget({ ...env, GEM_VERSION: gem.version }, assert.fail), gem);
  }
});

test('central dispatch rejects invalid extension names and other events before any lookup', () => {
  const env = { ...dispatch, IMAGE_KIND: 'lex' };
  for (const name of ['', 'LegionIO', 'legion-data', 'other/lex-test', 'lex-../test', 'lex-a?ref=main']) {
    assert.throws(() => workflowTarget({ ...env, LEX_REPOSITORY: name }, assert.fail), /extension name/);
  }
  assert.throws(() => workflowTarget({ ...env, GITHUB_EVENT_NAME: 'push' }, assert.fail), /manual dispatch/);
});

test('reusable calls keep the caller as the source and cannot choose a different image', () => {
  const env = {
    ...dispatch, GITHUB_REPOSITORY: worker.repository, IMAGE_KIND: 'lex',
    GEM_VERSION: worker.release, LEX_REPOSITORY: 'lex-other',
  };
  assert.deepEqual(workflowTarget(env, assert.fail), worker);
  assert.deepEqual(workflowTarget({ ...env, GITHUB_EVENT_NAME: 'push' }, assert.fail), worker);
  assert.throws(() => workflowTarget({ ...env, IMAGE_KIND: 'legionio' }), /base repository/);
  assert.throws(() => workflowTarget({ ...env, GITHUB_REPOSITORY: 'Other/lex-tasker' }), /extension name/);
});

test('uses the released gem name and version for the image and asset', () => {
  assert.equal(base.name, 'legionio');
  assert.equal(base.asset, 'legionio-1.9.52.gem');
  assert.equal(worker.asset, 'lex-tasker-1.2.3.gem');
  assert.equal(target('LegionIO/lex-microsoft_teams', '1.0.0').name, 'lex-microsoft_teams');
  assert.deepEqual(worker, target('LegionIO/lex-tasker', '1.2.3'));
});

test('only accepts matching published gem metadata and well-formed checksums', () => {
  const sha = 'f'.repeat(64);
  const asset = { name: worker.asset, digest: `sha256:${sha}` };
  const release = { draft: false, tag_name: worker.release, assets: [asset] };
  assert.equal(releaseChecksum(worker, release), sha);
  assert.equal(releaseChecksum(worker, { ...release, assets: [{ name: worker.asset }] }), null);
  for (const override of [{ draft: true }, { tag_name: 'v1.2.4' }, { assets: [{ name: base.asset }] }]) {
    assert.throws(() => releaseChecksum(worker, { ...release, ...override }), /published release/);
  }
  const invalid = { ...asset, digest: 'sha256:bad' };
  assert.throws(() => releaseChecksum(worker, { ...release, assets: [invalid] }), /Invalid digest/);
});

test('rejects unrelated repositories and invalid release and parent inputs before invoking Docker', () => {
  for (const repo of ['Other/lex-tasker', 'LegionIO/legion-data', 'LegionIO/lex-a/b']) {
    assert.throws(() => target(repo, '1.2.3'), /repository/);
  }
  for (const version of ['', 'latest', '1.2.3-2', '../a', '1.2.3\nTAG=x', 'v1.2.*']) {
    assert.throws(() => target(worker.repository, version), /version/);
  }
  assert.throws(() => pullBase('example.org/other:latest'), /image tag/);
  assert.throws(() => buildImage(worker, 'v1.2.3-1'), /needs a LegionIO image/);
});

test('selects only node and the requested worker by default', () => {
  assert.deepEqual(workerSettings(worker.name), {
    process: { role: 'worker' },
    role: { profile: 'custom', extensions: ['lex-node', 'lex-tasker'] },
    api: { enabled: false },
    gaia: { enabled: false },
  });
  assert.deepEqual(workerSettings('lex-node').role.extensions, ['lex-node']);
});

test('revisions are numeric, independent per gem version, and ignore aliases', () => {
  const tags = ['latest', 'v1.2.3', 'v1.2.3-1', 'v1.2.3-10', 'v1.2.3-9', 'v1.2.30-28', 'v1.2.3-12-test'];
  assert.equal(nextTag('v1.2.3', tags), 'v1.2.3-11');
  assert.equal(nextTag('v1.2.4', tags), 'v1.2.4-1');
});

test('only an absent image or an empty tag list starts a fresh sequence', () => {
  const lookup = (status, stdout, stderr) => listTags('example/image', () => ({ status, stdout, stderr }));
  assert.deepEqual(lookup(0, '{"Tags":["v1.0.0-1"]}'), ['v1.0.0-1']);
  assert.deepEqual(lookup(1, '', 'name unknown: repository name not known to registry'), []);
  for (const message of ['unauthorized', 'denied', 'timeout', 'too many requests']) {
    assert.throws(() => lookup(1, '', message), /Could not list/);
  }
  assert.throws(() => lookup(0, '{}'), /Invalid tag list/);
});

function fixture(latest = worker.release) {
  const builds = [];
  const pushes = [];
  const commands = {
    listTags: repo => repo.startsWith('ghcr.io/') ? ['v1.2.3-1'] : ['v1.2.3-2'],
    pullBase: tag => {
      assert.equal(tag, 'latest');
      return digest;
    },
    buildImage: (...args) => { builds.push(args); return 'tested-image'; },
    push: (image, ref) => { assert.equal(image, 'tested-image'); pushes.push(ref); },
    output: () => latest,
  };
  return { commands, builds, pushes };
}

test('builds once on a pinned base and publishes both numbered tags before moving aliases', () => {
  const { commands, builds, pushes } = fixture();
  assert.equal(publish(worker, 'latest', commands), 'v1.2.3-3');
  assert.deepEqual(builds, [[worker, 'v1.2.3-3', digest]]);
  assert.deepEqual(pushes, ['v1.2.3-3', 'v1.2.3', 'latest'].flatMap(tag => [
    `ghcr.io/legionio/lex-tasker:${tag}`, `docker.io/legionio/lex-tasker:${tag}`,
  ]));
});

test('a base rebuild skips parent lookup and an older release never changes latest', () => {
  const { commands, builds, pushes } = fixture('v1.9.53');
  assert.equal(publish(base, '', commands), 'v1.9.52-1');
  assert.deepEqual(builds, [[base, 'v1.9.52-1', undefined]]);
  assert.equal(pushes.length, 4);
  assert.ok(pushes.every(ref => ref.includes('/legionio/legionio:v1.9.52')));
});

test('a competing publisher claiming a revision during the build stops both pushes', () => {
  const { commands, pushes } = fixture();
  commands.buildImage = () => {
    commands.listTags = () => ['v1.2.3-3'];
    return 'tested-image';
  };
  assert.throws(() => publish(worker, 'latest', commands), /Revision changed/);
  assert.deepEqual(pushes, []);
});

test('a failed smoke test prevents all pushes, a failed numbered push prevents alias updates', () => {
  const { commands, pushes } = fixture();
  const fail = () => { throw new Error('failed'); };
  assert.throws(() => publish(worker, 'latest', { ...commands, buildImage: fail }), /failed/);
  assert.deepEqual(pushes, []);
  assert.throws(() => publish(worker, 'latest', {
    ...commands, push: (image, ref) => ref.startsWith('docker.io/') ? fail() : commands.push(image, ref),
  }), /failed/);
  assert.deepEqual(pushes, ['ghcr.io/legionio/lex-tasker:v1.2.3-3']);
});
