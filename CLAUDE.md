# .github — LegionIO Org-Wide GitHub Configuration

**Level 3 Documentation**
- **Parent**: `/Users/miverso2/rubymine/legion/CLAUDE.md`
- **GitHub**: https://github.com/LegionIO/.github

## Purpose

This repo holds organization-wide GitHub configuration for the LegionIO org. GitHub automatically applies community health files to all repos in the org that don't define their own.

## Directory Layout

```
.github/
├── profile/
│   └── README.md              # Org profile page (github.com/LegionIO)
├── .github/
│   └── workflows/
│       ├── ci.yml             # Reusable CI workflow (RSpec + RuboCop)
│       └── release.yml        # Reusable release workflow (gem push)
├── actions/
│   └── legion-eval/
│       ├── action.yml         # Composite action: LLM eval CI gate (legion eval run)
│       └── README.md          # Usage documentation
├── nomad/
│   └── github_runners.nomad.hcl  # Nomad job spec for self-hosted GitHub Actions runners
├── workflow-templates/
│   ├── rubocop.yml            # Starter template for new repos
│   ├── rubocop.svg            # Badge for the rubocop template
│   ├── rspec.yml              # Starter template for new repos
│   ├── rspec.svg              # Badge for the rspec template
│   └── sourcehawk-scan.yml    # Sourcehawk starter template
├── ISSUE_TEMPLATE/
│   ├── bug_report.yml         # Structured bug report form
│   └── feature_request.yml    # Structured feature request form
├── scripts/
│   ├── sync-github-labels-topics.sh  # Org-wide label and topic sync (--labels, --topics, --all)
│   └── apply-labels-one-repo.sh      # Per-repo label worker (called by sync script via xargs -P 5)
├── codeowners-generated/      # Auto-generated CODEOWNERS data for org repos
├── CONTRIBUTING.md            # Org-wide contribution guide
├── PULL_REQUEST_TEMPLATE.md   # Default PR checklist
├── SECURITY.md                # Vulnerability reporting policy
├── GOVERNANCE.md              # Project governance policy
├── CODE_OF_CONDUCT.md         # Contributor code of conduct
├── labels.yml                 # Canonical label definitions (24 standardized labels)
├── lint-patterns.yml          # Shared lint pattern definitions
├── team-config.yml            # Team configuration for org-wide tools
├── README.md                  # This repo's own README
└── LICENSE                    # Apache-2.0
```

## Reusable Workflows

The two workflows under `.github/workflows/` are `workflow_call` targets — they run in other repos, not in this one.

### `ci.yml` — Ruby CI

Parameterized RSpec + RuboCop runner. All LegionIO gems should use this.

Inputs:
- `ruby-version` (default: `'3.4'`) — single version, used when `ruby-versions` is empty
- `ruby-versions` (default: `'["3.4", "4.0"]'`) — JSON array for matrix testing
- `run-rspec` / `run-rubocop` — booleans, both default true
- `needs-redis` / `needs-memcached` / `needs-rabbitmq` — spin up service containers

Usage in a consuming repo:
```yaml
jobs:
  ci:
    uses: LegionIO/.github/.github/workflows/ci.yml@main
    with:
      ruby-versions: '["3.4", "4.0"]'
```

### `release.yml` — Gem Release

Auto-detects version from `version.rb`, creates git tag if new, extracts changelog notes, builds gem, and publishes to both RubyGems and GitHub Packages. Triggered via `workflow_call` — the calling repo decides when to invoke it (typically on push to main).

Inputs:
- `ruby-version` (default: `'3.4'`) — Ruby version for building
- `changelog-file` (default: `'CHANGELOG.md'`) — path to changelog for release notes extraction

Required secret: `rubygems-api-key` (org-level secret `RUBYGEMS_API_KEY`)
Required permissions: `contents: write` (for git tags), `packages: write` (for GitHub Packages)

Release pipeline steps:
1. Read `version.rb` to detect current version
2. Check if `v{version}` tag exists — skip if already released
3. Extract changelog section for this version (falls back to generic note)
4. Build gem from `*.gemspec`
5. Create and push git tag
6. Create GitHub release with changelog notes and gem artifact
7. Publish to RubyGems
8. Publish to GitHub Packages

Usage in a consuming repo:
```yaml
on:
  push:
    branches: [main]
jobs:
  release:
    uses: LegionIO/.github/.github/workflows/release.yml@main
    secrets:
      rubygems-api-key: ${{ secrets.RUBYGEMS_API_KEY }}
```

Gems are published to:
- **RubyGems**: `https://rubygems.org/gems/<gem-name>`
- **GitHub Packages**: `https://rubygems.pkg.github.com/LegionIO`

### `claude-review.yml` — Claude Code Review

Full code review of a pull request by `anthropics/claude-code-action@v1`. Posts inline review comments only where a concrete change is needed (bugs, security, error handling, missing tests, contract breaks, clear readability fixes), then one summary comment that it edits on each run, ending `Reviewed by Claude Duet`. Skips fork and Dependabot PRs, which get no Actions secrets.

Runs Claude on Amazon Bedrock. Needs the `AWS_BEARER_TOKEN_BEDROCK` secret (an Amazon Bedrock API key, org or repo) and the Claude GitHub App on the repo. The key's AWS account needs access to the model in `aws-region`. Callers must grant `contents: read`, `pull-requests: write`, `issues: write`, `id-token: write`, `actions: read`.

Inputs: `model` (Bedrock inference profile id, default `us.anthropic.claude-opus-5-5`), `aws-region` (default `us-east-1`), `runner`, `timeout-minutes` (default 30), `extra-instructions`.

Caller: copy `workflow-templates/claude-review.yml` to `.github/workflows/claude-review.yml`, or run `scripts/rollout-claude-review.sh` to open that PR across the org.

## Composite Actions

### `actions/legion-eval` — LLM Eval CI Gate

Runs `legion eval run` as a CI quality gate. Fails the workflow if the evaluator pass rate falls below the threshold.

```yaml
- uses: LegionIO/.github/actions/legion-eval@main
  with:
    evaluator: my-evaluator      # required
    dataset: my-dataset          # required
    threshold: '0.9'             # optional, default 0.8
    ruby-version: '3.4'          # optional
    model: claude-3-5-haiku      # optional
```

## Nomad Self-Hosted Runners

`nomad/github_runners.nomad.hcl` defines a Nomad job for running self-hosted GitHub Actions runners within the LegionIO infrastructure cluster. Allows CI jobs to run in the same network as RabbitMQ, Vault, and other services.

## Workflow Templates

`workflow-templates/` contains starter workflows shown in the GitHub Actions "new workflow" picker for org repos. These are now superseded by the reusable `ci.yml` and `release.yml` above. New repos should use the reusable workflows, not these starters.

## Maintenance Scripts

`scripts/` contains org-wide maintenance tools for managing all LegionIO repos.

### `sync-github-labels-topics.sh`

Syncs standardized labels and topics across all active repos in the LegionIO org. Uses `gh` CLI with parallel execution (`xargs -P 5`).

```bash
./scripts/sync-github-labels-topics.sh --labels   # sync 24 labels to all repos
./scripts/sync-github-labels-topics.sh --topics    # sync topics to all repos
./scripts/sync-github-labels-topics.sh --all       # both labels and topics
```

**24 standardized labels:**
- Type: `type:bug`, `type:enhancement`, `type:docs`, `type:chore`, `type:breaking`
- Priority: `priority:critical`, `priority:high`, `priority:medium`, `priority:low`
- Area: `area:transport`, `area:crypt`, `area:data`, `area:cache`, `area:settings`, `area:logging`, `area:json`, `area:cli`, `area:api`, `area:mcp`, `area:extensions`, `area:actors`, `area:runners`
- Community: `good first issue`, `help wanted`

### `apply-labels-one-repo.sh`

Per-repo worker called by the sync script. Not intended to be run directly.

## Community Health Files

`CONTRIBUTING.md`, `SECURITY.md`, `PULL_REQUEST_TEMPLATE.md`, and `ISSUE_TEMPLATE/` are GitHub's community health file mechanism. They apply org-wide unless a specific repo overrides them.

**Key content in each:**
- `CONTRIBUTING.md`: Dev workflow (`bundle exec rspec`, `bundle exec rubocop`), commit message conventions, LEX scaffold instructions, extension category table
- `SECURITY.md`: Vuln reporting (GitHub advisories preferred, email fallback), response SLAs, security notes for Vault/transport/API components
- `PULL_REQUEST_TEMPLATE.md`: Minimal checklist (tests, rubocop, changelog)

## Lint Pattern Categories

The `lint-patterns.yml` file defines regex-based anti-pattern rules checked on PRs. Rules are grouped by category, and each category maps to a workflow job defined in `.github/workflows/lint-patterns.yml`:

| Job | Categories | Severity escalation |
|-----|-----------|---------------------|
| `helper-migration` | `helper-migration` | `error` in lex-* repos |
| `constant-safety` | `constant-resolution`, `singleton` | as declared |
| `rescue-logging` | `rescue-logging` | `error` in lex-* repos |
| `framework-conventions` | `api`, `sequel`, `cli`, `extension`, `concurrency`, `cache`, `actor`, `runner` | as declared |

The `rescue-logging` job also runs a multi-line Ruby script (`scripts/check-rescue-logging.rb`) that detects rescue blocks that capture an exception variable but never log or re-raise it. This goes beyond what single-line regex can detect.

**Rescue logging rule**: All rescue blocks in `lib/**/*.rb` must either log the exception (via `Legion::Logging.*` or `log.*` helper) or re-raise it. Bare `rescue` without a variable capture is a warning. `legion-logging/lib/**` is excluded to prevent recursive logging.

## What Not to Change

- Do not add repo-specific logic to the reusable workflows — they serve all 300 repos
- Do not hardcode gem names in issue templates — they ask the reporter to specify
- The org profile README (`profile/README.md`) is the public face of the org — keep it current with actual architecture
- The canonical TODO tracker lives in the `docs` repo (`/Users/miverso2/rubymine/legion/docs/TODO.md`), not here

## Related

- All repos consuming `ci.yml`: Every gem in the LegionIO org with a CI workflow
- Homebrew tap: `/Users/miverso2/rubymine/legion/homebrew-tap/`
- Framework entry point: `/Users/miverso2/rubymine/legion/LegionIO/`
