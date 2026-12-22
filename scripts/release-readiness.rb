# frozen_string_literal: true
# Always-running PR gate. Selection uses the full local three-dot diff, not API polling.
require 'json'
require 'yaml'
require 'open3'

module ReleaseReadiness
  ROOT = File.expand_path('..', __dir__)
  WF = File.join(ROOT, '.github', 'workflows')
  TYPES = %w[opened synchronize reopened ready_for_review edited].freeze
  REPO = 'bsatroop120/troop120-toolbox'
  PROPOSAL = File.join(ROOT, '.github', 'branch-protection-proposal.json')
  MANIFEST = File.join(ROOT, '.github', 'release-readiness.json')

  def self.require_condition(condition, message)
    raise RuntimeError, message unless condition
  end

  def self.manifest
    data = JSON.parse(File.read(MANIFEST))
    require_condition(data.fetch('version') == 1, 'Unsupported release manifest version')
    data
  end

  def self.workflow(file)
    YAML.safe_load_file(File.join(WF, file))
  end

  def self.events(data)
    value = data.fetch('on') { data.fetch(true) }
    case value
    when Hash then value
    when String then { value => nil }
    when Array then value.to_h { |name| [name, nil] }
    else raise RuntimeError, 'Unknown event definition'
    end
  end

  def self.output_key(job)
    "result_#{job.tr('-', '_')}"
  end

  def self.matcher(pattern)
    require_condition(pattern.is_a?(String) && pattern.match?(/\A[a-zA-Z0-9._\/\-*]+\z/), "Unsupported path filter: #{pattern.inspect}")
    expression = pattern.scan(/\*\*\/|\*\*|\*|[^*]+/).map do |token|
      case token
      when '**/' then '(?:.*/)?'
      when '**' then '.*'
      when '*' then '[^/]*'
      else Regexp.escape(token)
      end
    end.join
    Regexp.new("\\A#{expression}\\z", Regexp::MULTILINE)
  end

  def self.selected(data, changed, base_branch)
    suites = data.fetch('suites')
    force_all = changed.any? do |file|
      file.start_with?('.github/workflows/', '.github/release-readiness', '.github/branch-protection-proposal', 'supabase/ci/') ||
        %w[scripts/release-readiness.rb scripts/check-ci-consolidation.rb tests/release-readiness.test.rb tests/active-assets.cjs].include?(file)
    end
    database = changed.any? { |file| file.start_with?('supabase/migrations/', 'supabase/tests/', 'supabase/functions/') }
    suites.reject { |id, _| id == 'core' }.to_h do |id, suite|
      patterns = suite.fetch('paths').map { |pattern| matcher(pattern) }
      branches = suite.fetch('branches')
      matches = (branches.empty? || branches.include?(base_branch)) &&
        changed.any? { |file| patterns.any? { |pattern| pattern.match?(file) } }
      [id, force_all || matches || (database && data.fetch('database_suites').include?(id))]
    end
  end

  def self.git(*arguments)
    stdout, stderr, status = Open3.capture3('git', '-C', ROOT, *arguments)
    require_condition(status.success?, "Git #{arguments.first} failed: #{stderr.strip}")
    stdout
  end

  def self.pr_diff(event)
    pr = event.fetch('pull_request')
    require_condition(event.fetch('repository').fetch('full_name') == REPO &&
      pr.fetch('base').fetch('repo').fetch('full_name') == REPO &&
      pr.fetch('head').fetch('repo').fetch('full_name') == REPO,
      'External/fork PRs must be reviewed and moved to a repository branch before release; restricted browser suites cannot silently skip.')
    event_base = pr.fetch('base').fetch('sha')
    head = pr.fetch('head').fetch('sha')
    require_condition([event_base, head].all? { |sha| sha.match?(/\A[0-9a-f]{40}\z/) }, 'Invalid PR commit SHA')
    commit, parent1, parent2, *extra = git('rev-list', '--parents', '-n', '1', 'HEAD').strip.split
    base_ref = pr.fetch('base').fetch('ref')
    current_base = git('rev-parse', "refs/remotes/origin/#{base_ref}").strip
    require_condition(commit == ENV.fetch('GITHUB_SHA') && parent1 == current_base && parent2 == head && extra.empty? &&
      git('merge-base', '--is-ancestor', event_base, current_base).then { true },
      'Checkout is not the exact PR merge commit for the current base and head')
    base = current_base
    changed = git('diff', '--name-only', '--no-renames', '-z', "#{base}...#{head}").split("\0")
    require_condition(changed.all? { |file| file.valid_encoding? }, 'Invalid changed path encoding')
    [changed, pr.fetch('base').fetch('ref')]
  end

  def self.verify_inventory(data)
    suites = data.fetch('suites')
    release = workflow('release-readiness.yml')
    require_condition(events(release) == { 'pull_request' => { 'types' => TYPES } }, 'Release gate must run on every PR and update only')
    require_condition(release.fetch('permissions') == { 'contents' => 'read' }, 'Release gate token must remain read-only')
    jobs = release.fetch('jobs')
    require_condition(jobs.keys.sort == (suites.keys + %w[release_plan release_readiness]).sort, 'Release gate job inventory changed')
    final = jobs.fetch('release_readiness')
    require_condition(final.fetch('name') == 'CI / Release Readiness' && final.fetch('if') == '${{ always() }}' &&
      final.fetch('needs').sort == (suites.keys + ['release_plan']).sort && !final.key?('continue-on-error'), 'Release gate must run after every suite regardless of failures')
    require_condition(final.fetch('permissions') == { 'contents' => 'read', 'statuses' => 'write' },
      'Only the final gate may write the exact required release status')
    status_step = final.fetch('steps').last
    require_condition(status_step.fetch('name') == 'Associate the successful gate with the tested merge commit' &&
      status_step.fetch('uses') == 'actions/github-script@v7' &&
      status_step.dig('with', 'script').include?("sha: context.sha") &&
      status_step.dig('with', 'script').include?("context: 'CI / Release Readiness'") &&
      status_step.dig('with', 'script').include?("state: 'success'"),
      'The final gate must associate its success with the tested PR merge commit')
    require_condition(!jobs.fetch('release_plan').key?('if') && !jobs.fetch('release_plan').key?('continue-on-error'), 'Release test planning cannot be skipped')
    Dir.glob(File.join(WF, '*.{yml,yaml}')).each do |path|
      file = File.basename(path)
      trigger = events(workflow(file))
      if file != 'release-readiness.yml'
        require_condition(!trigger.key?('pull_request') && !trigger.key?('pull_request_target') &&
          !trigger.key?('merge_group'), "Unregistered independent PR workflow: #{file}")
      end
    end
    suites.each do |id, suite|
      call = jobs.fetch(id)
      allowed_keys = id == 'core' ? ['uses'] : %w[needs if uses]
      require_condition(call.keys.sort == allowed_keys.sort && call.fetch('uses') == "./.github/workflows/#{suite.fetch('file')}", "Unexpected caller configuration for #{id}")
      unless id == 'core'
        expression = '${{ fromJSON(needs.release_plan.outputs.plan).' + id + ' }}'
        require_condition(call['needs'] == 'release_plan' && call['if'] == expression, "Suite selection changed: #{id}")
      end
      callee = workflow(suite.fetch('file'))
      require_condition(callee.fetch('permissions') == { 'contents' => 'read' }, "Unexpected permissions: #{id}")
      declared = events(callee).fetch('workflow_call').fetch('outputs')
      inner = callee.fetch('jobs')
      require_condition(inner.keys.sort == suite.fetch('jobs').sort, "Inner job inventory changed: #{id}")
      require_condition(declared.keys.sort == inner.keys.map { |job| output_key(job) }.sort, "Missing inner results: #{id}")
      inner.each do |job, config|
        output = declared.fetch(output_key(job))
        expected = '${{ jobs.' + job + '.result }}'
        require_condition(output.fetch('value') == expected, "Incorrect job result output: #{id}/#{job}")
        require_condition(!config.key?('continue-on-error') && !config.key?('environment') &&
          (!config.key?('permissions') || config['permissions'] == { 'contents' => 'read' }), "Unexpected failure suppression or privileges: #{id}/#{job}")
        guards = suite.fetch('guards').fetch(job)
        require_condition([config['if']].compact == guards.fetch('job'), "Unexpected job condition: #{id}/#{job}")
        steps = config.fetch('steps')
        require_condition(!steps.any? { |step| step.key?('continue-on-error') }, "Failure suppression in #{id}/#{job}")
        require_condition(steps.filter_map { |step| step['if'] } == guards.fetch('steps'), "Unexpected step condition: #{id}/#{job}")
      end
      source = File.read(File.join(WF, suite.fetch('file')))
      require_condition(!source.match?(/\$\{\{\s*secrets\./), "Secret reference in PR test suite: #{id}")
    end
    require_condition(suites.fetch('core').fetch('always') == true, 'Core regressions must always run')
    require_condition(suites.values.all? { |suite| suite.fetch('paths').all? { |pattern| matcher(pattern) } }, 'Invalid suite filters')
    # The privileged maintenance workflow still runs exactly the same offline tests on main.
    cache_main = workflow('github-cache-maintenance.yml').fetch('jobs').fetch('safety-tests')
    cache_pr = workflow('cache-pr-validation.yml').fetch('jobs').fetch('safety-tests')
    require_condition(cache_main == cache_pr, 'Cache safety checks differ between PR and trusted main')
    verify_proposal
    true
  end

  def self.verify_proposal
    ruleset = JSON.parse(File.read(PROPOSAL))
    require_condition(ruleset['enforcement'] == 'disabled' && ruleset['target'] == 'branch' &&
      ruleset['bypass_actors'] == [] && ruleset.dig('conditions', 'ref_name') ==
      { 'include' => ['refs/heads/main'], 'exclude' => [] }, 'Protection proposal must remain disabled, scoped to main, and have no bypass actors')
    rules = ruleset.fetch('rules')
    require_condition(rules.map { |rule| rule.fetch('type') }.sort ==
      %w[deletion non_fast_forward pull_request required_status_checks], 'Unexpected branch protection rules')
    checks = rules.find { |rule| rule['type'] == 'required_status_checks' }.fetch('parameters')
    require_condition(checks['strict_required_status_checks_policy'] == true &&
      checks['required_status_checks'] == [{ 'context' => 'CI / Release Readiness' }], 'Protection proposal must require the exact always-running gate')
  end

  def self.verify_results(data, needs)
    suites = data.fetch('suites')
    require_condition(needs.is_a?(Hash) && needs.keys.sort == (suites.keys + ['release_plan']).sort, 'Missing or unexpected job results')
    plan = needs.fetch('release_plan')
    require_condition(plan.fetch('result') == 'success', 'Release planning did not succeed')
    selection = JSON.parse(plan.fetch('outputs').fetch('plan'))
    expected = suites.keys - ['core']
    require_condition(selection.is_a?(Hash) && selection.keys.sort == expected.sort &&
      selection.values.all? { |value| value == true || value == false }, 'Incomplete or invalid release test plan')
    suites.each do |id, suite|
      result = needs.fetch(id)
      required = id == 'core' || selection.fetch(id)
      if required
        require_condition(result.fetch('result') == 'success', "Required suite #{id} did not succeed: #{result['result']}")
        outputs = result.fetch('outputs')
        suite.fetch('jobs').each do |job|
          require_condition(outputs[output_key(job)] == 'success', "Required inner job #{id}/#{job} failed, was canceled, skipped, or is missing")
        end
      else
        require_condition(result.fetch('result') == 'skipped', "Nonapplicable suite #{id} unexpectedly ran or failed")
      end
    end
    true
  end

  def self.main
    data = manifest
    case ARGV.fetch(0)
    when 'plan'
      require_condition(ENV.fetch('GITHUB_EVENT_NAME') == 'pull_request', 'Only PR events may plan release tests')
      verify_inventory(data)
      event = JSON.parse(File.read(ENV.fetch('GITHUB_EVENT_PATH')))
      changed, base = pr_diff(event)
      plan = selected(data, changed, base)
      puts "Evaluated #{changed.size} changed paths; selected #{plan.values.count(true)} feature suites plus mandatory core."
      plan.each { |id, enabled| puts "#{id}: #{enabled ? 'required' : 'not applicable'}" }
      File.open(ENV.fetch('GITHUB_OUTPUT'), 'a') { |file| file.puts("plan=#{JSON.generate(plan)}") }
    when 'gate'
      require_condition(ENV.fetch('GITHUB_EVENT_NAME') == 'pull_request', 'Only PR events may satisfy release readiness')
      verify_inventory(data)
      verify_results(data, JSON.parse(ENV.fetch('NEEDS_JSON')))
      puts 'PASS: every applicable release suite and inner job succeeded.'
    else
      raise RuntimeError, 'Unknown release readiness command'
    end
  end
end

ReleaseReadiness.main if $PROGRAM_NAME == __FILE__
