# This is a disposable negative canary, not a production release policy.
require 'json'
require_relative '../scripts/release-readiness'
actual = JSON.parse(ENV.fetch('NEEDS_JSON'))
data = {'suites' => {'core' => {'jobs' => ['verify']}, 'candidate' => {'jobs' => ['verify']}}}
base = {'release_plan' => actual.fetch('plan'), 'core' => actual.fetch('actual_success')}
ReleaseReadiness.verify_results(data, base.merge('candidate' => actual.fetch('actual_success')))
puts 'PASS: real successful job with inner result accepted'
{
  'actual_failure' => ['failure', 'Required suite candidate did not succeed: failure'],
  'actual_skip' => ['skipped', 'Required suite candidate did not succeed: skipped'],
  'actual_missing_output' => ['success', 'Required inner job candidate/verify failed, was canceled, skipped, or is missing']
}.each do |job, (status, message)|
  observed = actual.fetch(job)
  raise "Unexpected real result for #{job}: #{observed['result']}" unless observed.fetch('result') == status
  begin
    ReleaseReadiness.verify_results(data, base.merge('candidate' => observed))
  rescue RuntimeError => error
    raise unless error.message == message
    puts "PASS: real #{job} rejected: #{error.message}"
    next
  end
  raise "UNSAFE: #{job} accepted"
end
begin
  ReleaseReadiness.verify_results(data, base)
rescue RuntimeError => error
  raise unless error.message == 'Missing or unexpected job results'
  puts 'PASS: absent required result rejected'
else
  raise 'UNSAFE: missing suite accepted'
end
