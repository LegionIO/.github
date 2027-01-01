import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const containers = fileURLToPath(new URL('../../containers/', import.meta.url));
const platform = 'linux/amd64';
const baseRepository = 'ghcr.io/legionio/legionio';
const extensionRepo = /^LegionIO\/lex-[a-z0-9]+(?:[-_.][a-z0-9]+)*$/i;

export function output(command, ...args) {
  return execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
}

export function docker(...args) {
  execFileSync('docker', args, { stdio: 'inherit' });
}

export function target(repository, input) {
  if (!/^LegionIO\/LegionIO$/i.test(repository) && !extensionRepo.test(repository)) {
    throw new Error(`Unsupported container repository: ${repository}`);
  }
  const version = input.replace(/^v/, '');
  if (!/^[0-9]+(?:\.[a-zA-Z0-9]+)+$/.test(version) || version.length > 100) {
    throw new Error('Expected a gem version such as 1.2.3 or v1.2.3');
  }
  const name = repository.split('/')[1].toLowerCase();
  return { repository, name, version, release: `v${version}`, asset: `${name}-${version}.gem` };
}

// Only a direct dispatch in the org repository can select another repository.
// A reusable workflow always builds its caller, even on a manual caller run.
export function workflowTarget(env, run = output) {
  const central = env.GITHUB_REPOSITORY === 'LegionIO/.github';
  let repository = env.GITHUB_REPOSITORY;
  let version = env.GEM_VERSION;
  if (central) {
    if (env.GITHUB_EVENT_NAME !== 'workflow_dispatch') throw new Error('Expected a manual dispatch');
    repository = env.IMAGE_KIND === 'legionio' ? 'LegionIO/LegionIO' : `LegionIO/${env.LEX_REPOSITORY}`;
  }
  if (env.IMAGE_KIND === 'lex') {
    if (!extensionRepo.test(repository)) throw new Error('Expected a LegionIO extension name such as lex-tasker');
  } else if (env.IMAGE_KIND !== 'legionio' || !/^LegionIO\/LegionIO$/i.test(repository)) {
    throw new Error('Expected the LegionIO base repository');
  }
  if (central && (!version || version === 'latest')) {
    version = run('gh', 'api', `repos/${repository}/releases/latest`, '--jq', '.tag_name');
  }
  return target(repository, version);
}

export function workerSettings(name) {
  return {
    process: { role: 'worker' },
    role: { profile: 'custom', extensions: [...new Set(['lex-node', name])] },
    api: { enabled: false },
    gaia: { enabled: false },
  };
}

export function pullBase(tag, repository = baseRepository) {
  if (!/^(?:latest|v[0-9]+(?:\.[a-zA-Z0-9]+)+(?:-[1-9][0-9]*)?)$/.test(tag)) {
    throw new Error('Expected latest or a LegionIO image tag');
  }
  const image = `${repository}:${tag}`;
  docker('pull', '--platform', platform, image);
  const digests = JSON.parse(output('docker', 'image', 'inspect', '--format', '{{json .RepoDigests}}', image));
  const pinned = digests.find(value => value.startsWith(`${repository}@sha256:`));
  if (!pinned) throw new Error(`Could not pin ${image} to its digest`);
  return pinned;
}

export function releaseChecksum({ repository, release, asset }, data) {
  const file = data.assets.find(item => item.name === asset);
  if (data.draft || data.tag_name !== release || !file) {
    throw new Error(`Expected ${asset} on published release ${repository}@${release}`);
  }
  // Older releases may predate GitHub's asset digests.
  if (file.digest == null) return null;
  if (!/^sha256:[0-9a-f]{64}$/.test(file.digest)) throw new Error(`Invalid digest for ${asset}`);
  return file.digest.slice('sha256:'.length);
}

// Pass an exact RubyGems version. No packages or caller files enter the build context.
export function buildImage(gem, tag, base) {
  const kind = gem.name === 'legionio' ? 'legionio' : 'lex';
  if (kind === 'lex' && !base) throw new Error('A worker needs a LegionIO image');
  const image = `legion-build/${gem.name}:${tag}`;
  const directory = mkdtempSync(join(tmpdir(), 'legion-image-'));
  try {
    const release = JSON.parse(output('gh', 'api', `repos/${gem.repository}/releases/tags/${gem.release}`));
    const checksum = releaseChecksum(gem, release);
    copyFileSync(join(containers, 'install-gem.sh'), join(directory, 'install-gem.sh'));
    const args = [
      'buildx', 'build', '--load', '--platform', platform, '--tag', image,
      '--file', join(containers, kind, 'Dockerfile'),
      '--build-arg', `GEM_VERSION=${gem.version}`,
      '--label', `org.opencontainers.image.source=https://github.com/${gem.repository}`,
      '--label', `org.opencontainers.image.version=${tag}`,
    ];
    if (checksum) {
      args.push('--build-arg', `GEM_SHA256=${checksum}`, '--label', `dev.legionio.gem.digest=sha256:${checksum}`);
    }
    if (kind === 'lex') {
      writeFileSync(join(directory, 'worker.json'), JSON.stringify(workerSettings(gem.name)));
      args.push('--build-arg', `GEM_NAME=${gem.name}`);
      args.push('--build-arg', `BASE_IMAGE=${base}`, '--label', `org.opencontainers.image.base.name=${base}`);
      if (base.includes('@')) args.push('--label', `org.opencontainers.image.base.digest=${base.split('@')[1]}`);
    }
    docker(...args, directory);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }

  const run = ['run', '--rm', '--network', 'none', '--env', 'LEGION_DNS_BOOTSTRAP=false'];
  docker(...run, image, 'legionio', 'version');
  execFileSync('docker', [...run, '-i', image, 'ruby', '-', gem.name, gem.version], {
    input: readFileSync(join(containers, 'smoke.rb')),
    stdio: ['pipe', 'inherit', 'inherit'],
  });
  return image;
}
