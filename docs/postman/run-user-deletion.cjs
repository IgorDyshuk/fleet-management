// Requires Newman on NODE_PATH or in the caller's installed dependencies.
// Persists only status/code/requestId, fixture IDs and assertion names.
const fs = require('node:fs');
const path = require('node:path');
const newman = require('newman');
const args = process.argv.slice(2);
const option = (name) => args[args.indexOf(name) + 1];
if (!args.includes('--environment') || !option('--environment')) {
  throw new Error('Usage: node run-user-deletion.cjs --environment /private/local-env.json --report /tmp/report.json');
}
const environment = JSON.parse(fs.readFileSync(option('--environment'), 'utf8'));
const destination = path.resolve(args.includes('--report') ? option('--report') : '/tmp/fleet-user-deletion-report.json');
const collection = JSON.parse(fs.readFileSync(path.join(__dirname, 'user-deletion.postman_collection.json'), 'utf8'));
const report = { startedAt: new Date().toISOString(), requests: [], assertions: [], scriptErrors: [], fixtures: { users: [] } };
const save = () => fs.writeFileSync(destination, JSON.stringify(report, null, 2) + '\n', { mode: 0o600 });
const run = newman.run({ collection, environment, timeoutRequest: 20_000, timeoutScript: 10_000, delayRequest: 80, reporters: [] }, (error, summary) => {
  report.finishedAt = new Date().toISOString();
  report.stats = summary?.run?.stats;
  report.failureCount = summary?.run?.failures?.length ?? 1;
  save();
  console.log(JSON.stringify({ requests: report.requests.length, assertions: report.assertions.length, failures: report.failureCount, report: destination }));
  if (error || report.failureCount) process.exitCode = 1;
});
run.on('request', (error, args) => {
  let body = {};
  try { body = JSON.parse(args.response?.stream?.toString() || '{}'); } catch { /* Transport errors have no JSON. */ }
  const row = { name: args.item?.name || 'sandbox subrequest', status: args.response?.code, requestId: body.error?.requestId || body.meta?.requestId, code: body.error?.code };
  if (body.data?.user?.id && /Create isolated|Recreate contacts|Create pending/.test(row.name)) {
    report.fixtures.users.push({ id: body.data.user.id, name: body.data.user.fullName });
  }
  if (row.name === 'Create isolated blocker-test vehicle' && body.data?.id) report.fixtures.vehicle = { id: body.data.id, name: body.data.name };
  if (row.name === 'Create isolated unfinished-work order' && body.data?.id) report.fixtures.order = { id: body.data.id, publicNumber: body.data.publicNumber };
  report.requests.push(row);
  save();
  console.log(JSON.stringify(row));
});
run.on('assertion', (error, args) => {
  report.assertions.push({ request: args.item?.name, name: args.assertion, passed: !error });
});
run.on('exception', (error, args) => {
  report.scriptErrors.push({ name: args.error?.name || 'Error' });
});
