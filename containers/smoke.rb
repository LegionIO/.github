# frozen_string_literal: true

# Run inside the built image without a broker, database, or network.
gem 'legionio'
require 'legion/settings'

name, version = ARGV
abort 'Container must run as a non-root user' if ::Process.uid.zero?
abort "Expected Ruby 4.x, found #{RUBY_VERSION}" unless RUBY_VERSION.start_with?('4.')
abort "Expected #{name} #{version}" unless Gem::Specification.find_by_name(name).version.to_s == version

Legion::Settings.load(config_dirs: Legion::Settings::Loader.default_directories)
require 'legion'
require 'legion/rbac'
require 'legion/extensions/node'

# Load the native drivers in the final image, after the build libraries are gone.
require 'mysql2'
require 'pg'
require 'sqlite3'
require 'snappy'
exit if name == 'legionio'

require 'legion/process_role'
require 'legion/extensions'

abort 'Expected a worker' unless Legion::ProcessRole.current == :worker
expected = ['lex-node', name].uniq.sort
selected = Legion::Extensions.find_extensions.map { |entry| entry.fetch(:gem_name) }.sort
abort "Expected #{expected.inspect}, discovered #{selected.inspect}" unless selected == expected
