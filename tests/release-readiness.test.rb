# frozen_string_literal: true
require_relative '../scripts/release-readiness'
require 'json'

RR = ReleaseReadiness
DATA = RR.manifest
COUNT = { pass: 0 }

def check(label)
  yield
  COUNT[:pass] += 1
  puts "PASS: #{label}"
rescue StandardError => e
  abort "FAIL: #{label}: #{e.message}"
end

def expect(condition)
  raise 'assertion failed' unless condition
end

def rejects
  begin
    yield
  rescue StandardError
    return
  end
  raise 'expected rejection'
end

def copy(value)
  JSON.parse(JSON.generate(value))
end

def successful_needs(selection)
  needs = { 'release_plan' => { 'result' => 'success', 'outputs' => { 'plan' => JSON.generate(selection) } } }
  DATA.fetch('suites').each do |id, suite|
    required = id == 'core' || selection.fetch(id)
    needs[id] = {
      'result' => required ? 'success' : 'skipped',
      'outputs' => required ? suite.fetch('jobs').to_h { |job| [RR.output_key(job), 'success'] } : {}
    }
  end
  needs
end

check('all current workflows, reusable inner results and disabled protection proposal match') { expect(RR.verify_inventory(DATA)) }
check('single star cannot cross directories') { expect(RR.matcher('docs/*.css').match?('docs/test.css')); expect(!RR.matcher('docs/*.css').match?('docs/a/test.css')) }
check('globstar matches nested paths') { expect(RR.matcher('supabase/functions/a/**').match?('supabase/functions/a/nested/file.ts')) }
check('globstar slash permits zero or many directories') { expect(RR.matcher('a/**/b.js').match?('a/b.js')); expect(RR.matcher('a/**/b.js').match?('a/x/y/b.js')) }
check('unknown filter syntax fails closed') { rejects { RR.matcher('!docs/*.js') }; rejects { RR.matcher('docs/[ab].js') } }
check('README-only PR still requires core but no unnecessary feature suites') { expect(RR.selected(DATA, ['README.md'], 'main').values.none?) }
check('calendar change selects original applicable calendar tests') { expect(RR.selected(DATA, ['docs/annual-calendar-v999.js'], 'main').fetch('annual_calendar_checks')) }
check('security/database changes expand isolated database coverage') { selection = RR.selected(DATA, ['supabase/migrations/example.sql'], 'main'); expect(DATA.fetch('database_suites').all? { |id| selection[id] }) }
check('shared workflow changes force every suite') { expect(RR.selected(DATA, ['.github/workflows/example.yml'], 'main').values.all?) }
check('cache code selects offline cache validation') { expect(RR.selected(DATA, ['scripts/cache_maintenance.py'], 'main').fetch('cache_validation')) }
check('all selected suites and their inner results succeed') do
  selection = RR.selected(DATA, ['.github/workflows/example.yml'], 'main')
  expect(RR.verify_results(DATA, successful_needs(selection)))
end
check('intentionally nonapplicable skipped suites are allowed') do
  selection = RR.selected(DATA, ['README.md'], 'main')
  expect(RR.verify_results(DATA, successful_needs(selection)))
end
all = RR.selected(DATA, ['.github/workflows/example.yml'], 'main')
good = successful_needs(all)
%w[failure cancelled skipped neutral timed_out].each do |result|
  check("required suite #{result} cannot pass") do
    needs = copy(good)
    needs['annual_calendar_checks']['result'] = result
    rejects { RR.verify_results(DATA, needs) }
  end
  check("required inner job #{result} cannot pass despite outer success") do
    needs = copy(good)
    needs['annual_calendar_checks']['outputs']['result_archive_database'] = result
    rejects { RR.verify_results(DATA, needs) }
  end
end
check('missing suite cannot pass') { needs = copy(good); needs.delete('event_chat'); rejects { RR.verify_results(DATA, needs) } }
check('missing inner result cannot pass') { needs = copy(good); needs['core']['outputs'].delete('result_browser_158'); rejects { RR.verify_results(DATA, needs) } }
check('blank inner result cannot pass') { needs = copy(good); needs['core']['outputs']['result_browser_158'] = ''; rejects { RR.verify_results(DATA, needs) } }
check('failed planning cannot pass') { needs = copy(good); needs['release_plan']['result'] = 'failure'; rejects { RR.verify_results(DATA, needs) } }
check('missing selection cannot pass') { needs = copy(good); needs['release_plan']['outputs']['plan'] = '{}'; rejects { RR.verify_results(DATA, needs) } }
check('unexpected selection cannot pass') { needs = copy(good); needs['release_plan']['outputs']['plan'] = JSON.generate(all.merge('extra' => false)); rejects { RR.verify_results(DATA, needs) } }
check('string boolean cannot silently skip a suite') { needs = copy(good); needs['release_plan']['outputs']['plan'] = JSON.generate(all.merge('event_chat' => 'false')); rejects { RR.verify_results(DATA, needs) } }
check('unexpected skipped core cannot pass') { needs = copy(good); needs['core']['result'] = 'skipped'; rejects { RR.verify_results(DATA, needs) } }
check('nonapplicable failed suite cannot pass') do
  needs = successful_needs(RR.selected(DATA, ['README.md'], 'main'))
  needs['event_chat']['result'] = 'failure'
  rejects { RR.verify_results(DATA, needs) }
end
puts "#{COUNT[:pass]} release readiness fixture checks passed."
