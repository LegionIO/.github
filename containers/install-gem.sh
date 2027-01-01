#!/bin/sh
# This runs only in the builder stage. The runtime inherits no compiler or gem archive.
set -eu

apt-get update
apt-get install -y --no-install-recommends \
  build-essential git default-libmysqlclient-dev libffi-dev libpq-dev \
  libsnappy-dev libsqlite3-dev libssl-dev libyaml-dev

# The gem comes from the GitHub release. Only dependencies and drivers need RubyGems.
gem install --no-document /tmp/build/*.gem "$@"
rm -f "$GEM_HOME"/cache/*.gem
