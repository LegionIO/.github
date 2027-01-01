// Exercise the real Docker and Skopeo commands against a disposable loopback registry.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { buildImage, pullBase, target } from './build.mjs';
import { listTags, nextTag, publish, push } from './publish.mjs';

const registry = '127.0.0.1:5000';
const localTags = repo => listTags(`${registry}/${repo}`, (file, [cmd, ...args], options) =>
  spawnSync(file, [cmd, '--tls-verify=false', ...args], options));

const gem = target('LegionIO/LegionIO', '1.9.52');
const revision = publish(gem, '', {
  buildImage,
  listTags: localTags,
  push: (image, destination) => push(image, `${registry}/${destination}`),
  output: () => gem.release,
});
assert.equal(revision, 'v1.9.52-1');
for (const repo of ['ghcr.io/legionio/legionio', 'docker.io/legionio/legionio']) {
  const tags = localTags(repo);
  assert.deepEqual(tags.sort(), ['latest', gem.release, revision]);
  assert.equal(nextTag(gem.release, tags), 'v1.9.52-2');
}

const base = pullBase('latest', `${registry}/ghcr.io/legionio/legionio`);
for (const [name, version] of Object.entries({
  'lex-tasker': '0.4.19',
  'lex-scheduler': '0.4.8',
  'lex-conditioner': '0.3.5',
  'lex-transformer': '0.3.8',
})) {
  buildImage(target(`LegionIO/${name}`, version), 'test', base);
}
