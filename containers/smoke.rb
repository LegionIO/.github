# frozen_string_literal: true

# Run inside the built image without a broker, database, or network.
gem 'legionio'
require 'legion/settings'

name, version = ARGV
abort 'Container must run as a non-root user' if ::Process.uid.zero?
abort "Expected #{name} #{version}" unless Gem::Specification.find_by_name(name).version.to_s == version

Legion::Settings.load(config_dirs: Legion::Settings::Loader.default_directories)
require 'legion'

abort 'Missing lex-node' unless Gem::Specification.find_all_by_name('lex-node').any?
exit if name == 'legionio'

require 'legion/process_role'
require 'legion/extensions'

abort 'Expected a worker' unless Legion::ProcessRole.current == :worker
expected = ['lex-node', name].uniq.sort
selected = Legion::Extensions.find_extensions.map { |entry| entry.fetch(:gem_name) }.sort
abort "Expected #{expected.inspect}, discovered #{selected.inspect}" unless selected == expected
