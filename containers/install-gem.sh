#!/bin/sh
# This runs only in the builder stage. The runtime inherits no compiler or gem archive.
set -eu

name=${1:?expected a gem name}
version=${GEM_VERSION:?expected the released gem version}

apt-get update
apt-get install -y --no-install-recommends \
  build-essential git default-libmysqlclient-dev libffi-dev libpq-dev \
  libsnappy-dev libsqlite3-dev libssl-dev libyaml-dev

# RubyGems may still be indexing a version just pushed by the release job.
for attempt in 1 2 3 4 5; do
  if gem install --remote --no-document "$name" --version "=$version"; then
    break
  fi
  [ "$attempt" -lt 5 ] || exit 1
  sleep "$((attempt * 10))"
done

# Compare the package RubyGems installed with the release before exporting the image.
if [ -n "${GEM_SHA256:-}" ]; then
  printf '%s  %s\n' "$GEM_SHA256" "$GEM_HOME/cache/$name-$version.gem" | sha256sum --check -
fi
