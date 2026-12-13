const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');

const workflow = JSON.parse(readFileSync(process.env.PAGES_WORKFLOW_JSON, 'utf8'));
const release = JSON.parse(readFileSync(process.env.PAGES_RELEASE_WORKFLOW_JSON, 'utf8'));
const validation = JSON.parse(readFileSync(process.env.PAGES_VALIDATION_WORKFLOW_JSON, 'utf8'));
const plan = JSON.parse(readFileSync('.github/release-readiness.json', 'utf8'));
const { prepare, deploy } = workflow.jobs;
const { validate } = validation.jobs;
const comparison = prepare.steps.find(step => step.id === 'compare');
const upload = prepare.steps.find(step => step.uses?.startsWith('actions/upload-pages-artifact@'));
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const shouldPublish = new AsyncFunction('github', 'context', 'core', 'process', comparison.with.script);

test('workflow queues deploys and keeps PR validation separate from publishing', () => {
  const triggers = workflow.on;
  assert.equal(triggers.pull_request, undefined);
  assert.deepEqual(plan.suites.pages_validation.branches, ['main']);
  assert.ok(plan.suites.pages_validation.paths.includes('.github/workflows/publish-pages.yml'));
  assert.ok(plan.suites.pages_validation.paths.includes('tests/pages-workflow.test.cjs'));
  assert.deepEqual(release.on.pull_request.types, ['opened', 'synchronize', 'reopened', 'ready_for_review', 'edited']);
  assert.equal(release.on.pull_request.paths, undefined);
  assert.equal(release.jobs.pages_validation.uses, './.github/workflows/pages-pr-validation.yml');
  assert.deepEqual(Object.keys(validation.on), ['workflow_call']);
  assert.deepEqual(triggers.push.branches, ['main']);
  assert.equal(triggers.workflow_dispatch.inputs.force_deploy.type, 'boolean');
  assert.equal(triggers.workflow_dispatch.inputs.force_deploy.default, false);
  assert.equal(workflow.concurrency.queue, 'max');
  assert.equal(workflow.concurrency['cancel-in-progress'], false);
  assert.match(workflow.concurrency.group, /custom-github-pages-pr-/);
  assert.deepEqual(workflow.permissions, {});
  assert.equal(validate.if, undefined);
  assert.deepEqual(validation.permissions, { contents: 'read' });
  assert.deepEqual(Object.keys(validation.jobs), ['validate']);
  assert.deepEqual(validate.permissions, { contents: 'read' });
  assert.equal(prepare.if, "github.event_name != 'pull_request' && github.ref == 'refs/heads/main'");
  assert.equal(prepare.outputs.publish, '${{ steps.compare.outputs.result }}');
  assert.equal(upload.if, "steps.compare.outputs.result == 'true'");
  assert.equal(upload.with.path, 'docs');
  assert.equal(upload.with['retention-days'], 1);
  assert.equal(deploy.needs, 'prepare');
  assert.equal(deploy.if, "needs.prepare.outputs.publish == 'true'");
  assert.equal(deploy.environment.name, 'github-pages');
});

function decide({
  mode = 'workflow',
  main = 'current',
  current = 'published-tree',
  previous = 'published-tree',
  force = false,
  states = ['success'],
  historyUnavailable = false,
} = {}) {
  const trees = { current, previous, failed: 'failed-tree' };
  const github = {
    request: async () => ({ data: { build_type: mode } }),
    rest: {
      repos: {
        getBranch: async () => ({ data: { commit: { sha: main } } }),
        listDeployments: async () => {
          if (historyUnavailable) throw new Error('Deployment history unavailable');
          return {
            data: states.map((state, index) => ({
              id: index,
              sha: state === 'success' ? 'previous' : 'failed',
            })),
          };
        },
        listDeploymentStatuses: async ({ deployment_id }) => ({
          data: [{ state: states[deployment_id] }],
        }),
      },
      git: {
        getCommit: async ({ commit_sha }) => ({ data: { tree: { sha: commit_sha } } }),
        getTree: async ({ tree_sha }) => ({
          data: { tree: trees[tree_sha] ? [{ path: 'docs', type: 'tree', sha: trees[tree_sha] }] : [] },
        }),
      },
    },
  };
  return shouldPublish(
    github,
    { repo: { owner: 'example', repo: 'site' }, sha: 'current' },
    { notice() {}, warning() {} },
    { env: { FORCE_DEPLOY: String(force) } },
  );
}

for (const [name, scenario, expected] of [
  ['unchanged docs skip publishing', {}, false],
  ['changed docs publish', { current: 'new-tree' }, true],
  ['a forced run publishes unchanged docs', { force: true }, true],
  ['branch publishing suppresses even a forced run', { mode: 'legacy', force: true }, false],
  ['an older commit cannot publish', { main: 'newer', force: true }, false],
  ['a failed deployment is ignored when choosing the baseline', { states: ['failure', 'success'] }, false],
  ['files from a failed deployment are retried', { current: 'failed-tree', states: ['failure', 'success'] }, true],
  ['missing deployment history allows a first publish', { states: [] }, true],
  ['an unavailable baseline allows publication', { historyUnavailable: true }, true],
]) {
  test(name, async () => assert.equal(await decide(scenario), expected));
}

test('a missing docs directory fails before uploading', async () => {
  await assert.rejects(decide({ current: null }), /missing the docs/);
});

test('resource management database release gate precedes upload and cannot run in PR validation', () => {
  const gate = prepare.steps.find(step => step.name?.startsWith('Require verified database release'));
  assert.ok(gate);
  assert.equal(gate.if, "steps.compare.outputs.result == 'true'");
  assert.equal(gate.run, 'python3 supabase/ci/resource_pages_gate.py');
  assert.equal(gate.env.SUPABASE_DB_URL, '${{ secrets.SUPABASE_DB_URL }}');
  assert.ok(prepare.steps.indexOf(gate) < prepare.steps.indexOf(upload));
  assert.ok(!validate.steps.some(step => step.env?.SUPABASE_DB_URL));
});
