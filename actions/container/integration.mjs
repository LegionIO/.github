// Exercise the real Docker and Skopeo commands against a disposable loopback registry.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { buildImage, pullBase, workflowTarget } from './build.mjs';
import { listTags, nextTag, publish, push } from './publish.mjs';

const registry = '127.0.0.1:5000';
const localTags = repo => listTags(`${registry}/${repo}`, (file, [cmd, ...args], options) =>
  spawnSync(file, [cmd, '--tls-verify=false', ...args], options));

const dispatch = { GITHUB_REPOSITORY: 'LegionIO/.github', GITHUB_EVENT_NAME: 'workflow_dispatch' };
const gem = workflowTarget({ ...dispatch, IMAGE_KIND: 'legionio', GEM_VERSION: '1.9.52' });
const localCommands = {
  buildImage,
  pullBase: tag => pullBase(tag, `${registry}/ghcr.io/legionio/legionio`),
  listTags: localTags,
  push: (image, destination) => push(image, `${registry}/${destination}`),
  output: () => gem.release,
};
const revision = publish(gem, '', localCommands);
assert.equal(revision, 'v1.9.52-1');
for (const repo of ['ghcr.io/legionio/legionio', 'docker.io/legionio/legionio']) {
  const tags = localTags(repo);
  assert.deepEqual(tags.sort(), ['latest', gem.release, revision]);
  assert.equal(nextTag(gem.release, tags), 'v1.9.52-2');
}

const base = localCommands.pullBase('latest');
for (const [name, version] of Object.entries({
  'lex-tasker': '0.4.19',
  'lex-scheduler': '0.4.8',
  'lex-conditioner': '0.3.5',
  'lex-transformer': '0.3.8',
})) {
  const worker = workflowTarget({ ...dispatch, IMAGE_KIND: 'lex', LEX_REPOSITORY: name, GEM_VERSION: version });
  if (name === 'lex-tasker') {
    const tag = publish(worker, revision, { ...localCommands, output: () => worker.release });
    assert.equal(tag, `v${version}-1`);
    for (const host of ['ghcr.io', 'docker.io']) {
      assert.deepEqual(localTags(`${host}/legionio/${name}`).sort(), ['latest', worker.release, tag]);
    }
  } else {
    buildImage(worker, 'test', base);
  }
}
