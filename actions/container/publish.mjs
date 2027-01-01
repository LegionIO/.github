import { spawnSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildImage, docker, output, pullBase, workflowTarget } from './build.mjs';

export function listTags(repository, run = spawnSync) {
  const result = run('skopeo', ['list-tags', '--retry-times', '3', `docker://${repository}`], {
    encoding: 'utf8',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    // A new repository may not exist yet. Never treat an auth or network failure as revision zero.
    if (/name unknown|name_unknown|repository name not known|404 not found/i.test(result.stderr)) return [];
    throw new Error(`Could not list tags for ${repository}: ${result.stderr}`);
  }
  const { Tags: tags } = JSON.parse(result.stdout);
  if (!Array.isArray(tags)) throw new Error(`Invalid tag list from ${repository}`);
  return tags;
}

export function nextTag(release, tags) {
  const prefix = `${release}-`;
  let revision = 0n;
  for (const tag of tags) {
    if (!tag.startsWith(prefix)) continue;
    const suffix = tag.slice(prefix.length);
    if (/^\d+$/.test(suffix) && BigInt(suffix) > revision) revision = BigInt(suffix);
  }
  return `${prefix}${revision + 1n}`;
}

export function push(image, destination) {
  docker('tag', image, destination);
  docker('push', destination);
}

export function publish(gem, baseTag, commands = { listTags, pullBase, buildImage, push, output }) {
  const repositories = [`ghcr.io/legionio/${gem.name}`, `docker.io/legionio/${gem.name}`];
  const availableTag = () => nextTag(gem.release, repositories.flatMap(repo => commands.listTags(repo)));
  const revision = availableTag();
  const base = gem.name === 'legionio' ? undefined : commands.pullBase(baseTag);
  const image = commands.buildImage(gem, revision, base);

  // GitHub concurrency groups don't span the org repository and a consuming repo.
  if (availableTag() !== revision) throw new Error(`Revision changed during the build of ${revision}. Retry the run.`);

  // Confirm the numbered push on both registries before moving either alias.
  const publishTag = tag => {
    for (const repo of repositories) commands.push(image, `${repo}:${tag}`);
  };
  publishTag(revision);
  publishTag(gem.release);
  if (/^[0-9.]+$/.test(gem.version) &&
      commands.output('gh', 'api', `repos/${gem.repository}/releases/latest`, '--jq', '.tag_name') === gem.release) {
    publishTag('latest');
  }
  return revision;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const gem = workflowTarget(process.env);
  const tag = publish(gem, process.env.BASE_TAG);
  appendFileSync(process.env.GITHUB_OUTPUT, `tag=${tag}\n`);
  appendFileSync(process.env.GITHUB_STEP_SUMMARY,
    `Published \`ghcr.io/legionio/${gem.name}:${tag}\` and \`docker.io/legionio/${gem.name}:${tag}\` for linux/amd64.\n`);
}
