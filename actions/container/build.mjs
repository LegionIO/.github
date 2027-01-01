import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const containers = fileURLToPath(new URL('../../containers/', import.meta.url));
const platform = 'linux/amd64';
const baseRepository = 'ghcr.io/legionio/legionio';

export function output(command, ...args) {
  return execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
}

export function docker(...args) {
  execFileSync('docker', args, { stdio: 'inherit' });
}

export function target(repository, input) {
  if (!/^LegionIO\/(?:LegionIO|lex-[a-z0-9]+(?:[-_.][a-z0-9]+)*)$/i.test(repository)) {
    throw new Error(`Unsupported container repository: ${repository}`);
  }
  const version = input.replace(/^v/, '');
  if (!/^[0-9]+(?:\.[a-zA-Z0-9]+)+$/.test(version) || version.length > 100) {
    throw new Error('Expected a gem version such as 1.2.3 or v1.2.3');
  }
  const name = repository.split('/')[1].toLowerCase();
  return { repository, name, version, release: `v${version}`, asset: `${name}-${version}.gem` };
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

function downloadGem({ repository, release, asset }, directory) {
  const data = JSON.parse(output('gh', 'api', `repos/${repository}/releases/tags/${release}`));
  const file = data.assets.find(item => item.name === asset);
  if (data.draft || data.tag_name !== release || !file) {
    throw new Error(`Expected ${asset} on published release ${repository}@${release}`);
  }

  output('gh', 'release', 'download', release, '--repo', repository, '--pattern', asset, '--dir', directory);
  const contents = readFileSync(join(directory, asset));
  const digest = `sha256:${createHash('sha256').update(contents).digest('hex')}`;
  if (contents.length !== file.size || (file.digest && file.digest !== digest)) {
    throw new Error(`Release asset verification failed for ${asset}`);
  }
  return digest;
}

// Only the release asset and the shared build files go into the Docker context.
export function buildImage(gem, tag, base) {
  const kind = gem.name === 'legionio' ? 'legionio' : 'lex';
  if (kind === 'lex' && !base) throw new Error('A worker needs a LegionIO image');
  const image = `legion-build/${gem.name}:${tag}`;
  const directory = mkdtempSync(join(tmpdir(), 'legion-image-'));
  try {
    const digest = downloadGem(gem, directory);
    copyFileSync(join(containers, 'install-gem.sh'), join(directory, 'install-gem.sh'));
    const args = [
      'buildx', 'build', '--load', '--platform', platform, '--tag', image,
      '--file', join(containers, kind, 'Dockerfile'),
      '--label', `org.opencontainers.image.source=https://github.com/${gem.repository}`,
      '--label', `org.opencontainers.image.version=${tag}`,
      '--label', `dev.legionio.gem.digest=${digest}`,
    ];
    if (kind === 'lex') {
      writeFileSync(join(directory, 'worker.json'), JSON.stringify(workerSettings(gem.name)));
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
