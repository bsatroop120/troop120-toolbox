# frozen_string_literal: true
# Keep the standalone push/manual workflows and consolidated PR suites in parity.
require 'yaml'

ROOT = File.expand_path('..', __dir__)
WORKFLOWS = File.join(ROOT, '.github', 'workflows')
SUITES = {
  'mobile-eagle-workbook-tests' => ['fast-regressions', "Mobile Eagle workbook checks"],
  'mobile-rank-emblem-tests' => ['fast-regressions', "Mobile rank emblem checks"],
  'trip-layout-optional-tests' => ['fast-regressions', "Trip Planner optional layout checks"],
  'personal-dashboard-tests' => ['fast-regressions', "Personal dashboard checks"],
  'photo-upload-tests' => ['fast-regressions', "Photo upload shortcut checks"],
  'advancement-note-sizing-tests' => ['browser-158', "Advancement note sizing checks"],
  'leadership-permissions-draft-tests' => ['browser-158', "Leadership Permissions draft checks"],
  'member-role-editor-tests' => ['browser-158', "Member role editor checks"],
  'roles-permissions-layout-tests' => ['browser-158', "Roles and Permissions layout checks"],
  'communication-actions-tests' => ['browser-156', "Post and chat edit-delete checks"],
  'unit-branding-tests' => ['browser-156', "Unit branding checks"],
}.freeze
# Only the audited per-workflow driver installations may be replaced by one shared setup.
INSTALLS = {
  'advancement-note-sizing-tests' => ["npm install --ignore-scripts --no-save --no-package-lock --no-audit --no-fund playwright@1.58.2"],
  'leadership-permissions-draft-tests' => ["npm install --no-audit --no-fund --no-save --no-package-lock playwright@1.58.2"],
  'member-role-editor-tests' => ["npm install --no-audit --no-fund --prefix \"$RUNNER_TEMP/role-editor-qa\" --no-save --package-lock=false playwright@1.58.2"],
  'roles-permissions-layout-tests' => ["npm install --no-audit --no-fund --prefix \"$RUNNER_TEMP/roles-layout-qa\" --no-save --package-lock=false playwright@1.58.2"],
  'communication-actions-tests' => ["npm install --no-audit --no-fund --prefix \"$RUNNER_TEMP/communication-actions-qa\" --no-save --package-lock=false playwright@1.56.1"],
  'unit-branding-tests' => ["npm install --no-audit --no-fund --prefix \"$RUNNER_TEMP/mobile-header-qa\" --no-save --package-lock=false playwright@1.56.1"],
}.freeze

def workflow(name)
  YAML.safe_load_file(File.join(WORKFLOWS, "#{name}.yml"))
end

def events(data)
  data.fetch('on') { data.fetch(true) }
end

def lines(steps)
  steps.flat_map do |step|
    step.fetch('run', '').lines.map(&:strip).reject { |line| line.empty? || line.start_with?('#') }
  end
end

def normalize(line)
  line.sub(/\ANODE_PATH="(?:\$RUNNER_TEMP\/[^"]+|\$PWD\/node_modules)" /, '')
end

combined = workflow('ci-pr-regressions')
trigger = events(combined)
expected_types = %w[opened synchronize reopened ready_for_review edited]
abort 'Consolidated PR checks must be callable and retain manual testing' unless trigger.key?('workflow_call') && trigger.key?('workflow_dispatch') && !trigger.key?('pull_request')
abort 'Release readiness must run on every PR and update' unless events(workflow('release-readiness')).fetch('pull_request') == { 'types' => expected_types }
abort 'Consolidated permissions must remain read-only' unless combined.fetch('permissions') == { 'contents' => 'read' }
jobs = combined.fetch('jobs')
abort 'Unexpected job layout' unless jobs.keys.sort == %w[browser-156 browser-158 fast-regressions]
SUITES.each do |file, (group, label)|
  legacy = workflow(file)
  abort "Legacy PR trigger restored: #{file}" if events(legacy).key?('pull_request')
  abort "Legacy non-PR triggers missing: #{file}" unless events(legacy).keys.any? { |event| %w[push workflow_dispatch].include?(event) }
  abort "Unexpected standalone job count: #{file}" unless legacy.fetch('jobs').length == 1
  standalone = legacy.fetch('jobs').values.first
  original_steps = standalone.fetch('steps')
  abort "Unexpected legacy action: #{file}" if original_steps.any? { |step| step['uses'] && !step['uses'].match?(/\Aactions\/(checkout|cache)@/) }
  abort "Unexpected conditional legacy test: #{file}" if original_steps.any? { |step| step['run'] && (step.key?('if') || step.key?('continue-on-error')) }
  original = lines(original_steps)
  INSTALLS.fetch(file, []).each do |setup|
    abort "Expected setup changed: #{file}" unless original.count(setup) == 1
    original.delete(setup)
  end
  candidates = jobs.fetch(group).fetch('steps').select { |step| step['name'] == label }
  abort "Missing or duplicate PR suite: #{label}" unless candidates.length == 1
  candidate = candidates.first
  abort "Failure suppression detected: #{label}" if candidate.key?('continue-on-error') || jobs.fetch(group).key?('continue-on-error')
  expected_condition = group == 'fast-regressions' ? '${{ !cancelled() && steps.checkout.outcome == \'success\' }}' : '${{ !cancelled() && steps.checkout.outcome == \'success\' && steps.deps.outcome == \'success\' }}'
  abort "Suite execution condition changed: #{label}" unless candidate['if'] == expected_condition
  actual = lines([candidate])
  abort "Test command mismatch: #{label}" unless !original.empty? && original.map { |line| normalize(line) } == actual.map { |line| normalize(line) }
  puts "PASS: #{label} (#{actual.length} commands)"
end
%w[1.58.2 1.56.1].zip(%w[browser-158 browser-156]).each do |version, group|
  job = jobs.fetch(group)
  abort "Browser image mismatch: #{group}" unless job.fetch('container').fetch('image') == "mcr.microsoft.com/playwright:v#{version}-noble"
  setup = job.fetch('steps').find { |step| step['id'] == 'deps' }
  abort "Shared driver pin mismatch: #{group}" unless setup && setup['run'] == "npm install --ignore-scripts --no-audit --no-fund --no-save --no-package-lock playwright@#{version}"
end
puts "All #{SUITES.length} standalone suites match the consolidated PR test commands."
