# LegionIO container builds

These workflows build standard Linux images for Intel and AMD hosts (`linux/amd64`).
The gem version identifies the application. A separate revision identifies the
image built from that release.

| Release source | Shared workflow | Image on both registries |
| --- | --- | --- |
| `LegionIO/LegionIO` | [legionio-container.yml](../.github/workflows/legionio-container.yml) | `legionio/legionio` |
| A `LegionIO/lex-*` repo | [lex-container.yml](../.github/workflows/lex-container.yml) | `legionio/<repo>`, e.g. `legionio/lex-tasker` |

## Build and publish directly from LegionIO/.github

Open [Actions in LegionIO/.github](https://github.com/LegionIO/.github/actions)
and select **Run workflow** on `main`. Both workflows push to **GHCR and Docker Hub**
after smoke tests pass. Neither needs a workflow or commit in the gem repository.

1. Run [Build LegionIO Container](https://github.com/LegionIO/.github/actions/workflows/legionio-container.yml)
   first. Leave `version` at `latest` for the latest published LegionIO release,
   or enter a specific version such as `1.9.52`.
2. Once the base is available, run [Build LEX Container](https://github.com/LegionIO/.github/actions/workflows/lex-container.yml).
   Enter the bare repository name in `extension`, e.g. `lex-tasker`. Here `version`
   selects the extension release and `base-tag` selects the LegionIO image.
   Both default to `latest`. Use the numbered base tag to test a specific build.

The same commands work from the CLI. Wait for the base build to finish before
starting the worker.

```sh
gh workflow run legionio-container.yml --repo LegionIO/.github --ref main -f version=latest
gh workflow run lex-container.yml --repo LegionIO/.github --ref main -f extension=lex-tasker
```

Direct runs use the Docker Hub secrets available to `LegionIO/.github` and its
own `GITHUB_TOKEN`. If a GHCR package already exists, ensure the repository
running the job has [Actions access](https://docs.github.com/en/packages/learn-github-packages/configuring-a-packages-access-control-and-visibility)
to write that package and read the base.

## Enable automatic builds in a gem repository

1. In `LegionIO/LegionIO`, replace the inline Docker job with the
   [post-release job](../README.md#opt-in-to-container-builds) using
   `LegionIO/.github/.github/workflows/legionio-container.yml@main`. Keep the existing
   release checks and Homebrew job.
2. In each participating extension, add the same post-release job using
   `lex-container.yml`. Each worker can be enabled independently, including
   `lex-tasker`, `lex-scheduler`, `lex-conditioner` and `lex-transformer`.
   If replacing the legacy `lex-release-container.yml`, use `release.yml` for the
   gem and a separate job for the image. Keep a single publisher per image.

The release job must finish successfully and report `released == 'true'`. The
build installs the named gem from RubyGems at the release version. It retries
while RubyGems indexes the new release and checks the installed package against
the GitHub release asset's SHA-256 when available. The shared workflow checks out
its own commit for build files. No consumer Dockerfile or RubyGems publishing key
is needed by the image job.

The caller grants `contents: read` and `packages: write`. Its `GITHUB_TOKEN`
publishes to GHCR. Pass `DOCKERHUB_USERNAME` and `DOCKERHUB_TOKEN` as
`dockerhub-username` and `dockerhub-token` with access to the Docker Hub
`legionio` namespace.

## Optional manual runs from the gem repository

To also offer a local **Run workflow** button, copy the [manual base caller](../workflow-templates/legionio-container.yml)
or [manual worker caller](../workflow-templates/lex-container.yml) into the gem repo's
`.github/workflows/` directory. Reusable calls always build the calling repo.

Use **Actions → Rebuild LEX Container → Run workflow** on the extension's `main`
branch or dispatch the manual caller through the GitHub API. The base has its own
**Rebuild LegionIO Container** workflow. Both accept `version` with or without
the leading `v`. Only the worker accepts `base-tag`, which defaults to `latest`.

```sh
gh workflow run lex-container.yml --repo LegionIO/lex-tasker --ref main -f version=1.2.3
```

A base release only publishes a new base. A worker resolves the selected GHCR base
to a digest at build time and records it in the OCI image metadata. To automate
rebuilds later, dispatch the opted-in callers with their existing gem `version` and
the base workflow's numbered `tag` output as `base-tag`.

## Tags and deployment

| Action | Numbered tag | Moving tag |
| --- | --- | --- |
| Release gem 1.2.3 | `v1.2.3-1` | `v1.2.3` |
| Rebuild gem 1.2.3 | `v1.2.3-2` | `v1.2.3` |
| Release gem 1.2.4 | `v1.2.4-1` | `v1.2.4` |

Builds queue per image within the repository running the workflow. Avoid starting
the same image from two repos simultaneously. GitHub queues are repository-scoped.
The build chooses one higher than the largest revision for that gem version on
either registry and stops if the revision changed during the build.
The same tested image goes to both registries
before either moving tag is updated. Only the latest stable GitHub release also
updates `latest`. The workflow returns the numbered `tag`.

Publishing to two registries is not atomic. If a push fails, a numbered tag may
exist on just one registry. Rebuilding allocates the next revision and leaves
the earlier tag in place. Pin a successful numbered tag or digest in Nomad,
e.g. `ghcr.io/legionio/lex-tasker:v1.2.3-2`.

## Worker runtime

The Ruby 4.0 base installs `legionio`, `legion-rbac` and `lex-node`. It includes the
MySQL-compatible MariaDB client library and PostgreSQL libpq. The build compiles
`mysql2` and `pg` against those libraries and tests both drivers in the runtime image.

The image runs `legionio start` as the `legion` user. A worker defaults to
`process.role = worker` and a custom extension list containing `lex-node` and
the selected gem. The HTTP API and Gaia default to disabled. Mount deployment
settings under `/etc/legionio/settings`. They load after the worker defaults in
`/opt/legion/defaults`. Supply broker, data and cache configuration at runtime.

The [container check](../.github/workflows/container-test.yml) runs
`node --test actions/container/container.test.mjs` and builds a local base
and four workers from published gems. Each image runs the CLI and an
offline check of the installed gem and extension selection. Tagging, pushing and
pulling by digest use a disposable registry on the runner's loopback interface.
The check has no publishing credentials and never pushes to a public registry.
