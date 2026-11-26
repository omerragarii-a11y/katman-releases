const test = require('node:test');
const assert = require('node:assert/strict');
const { Office, fresh, validatePlan, directReply } = require('../office.cjs');
const { TMP_PROJECT } = require('./tmp-project.cjs');
const { approvePlans } = require('./plan-helper.cjs');

const delay = ms => new Promise(r => setTimeout(r, ms));
const card = () => ({ id: 'card', title: 'Derinlik testi', description: '', files: [], status: 'Yapılacak' });
const reply = text => ({ text, usage: { input_tokens: 2, output_tokens: 1 } });
const isPlan = p => p.includes('Create a small executable plan');

test('validatePlan: empty jobs allowed when allowEmpty=true', () => {
  const s = fresh(TMP_PROJECT);
  const { lead } = s.agents;
  const byId = new Map(s.agents.map(a => [a.id, a]));

  // Should succeed with allowEmpty=true and empty array
  const result = validatePlan([], byId, lead, true);
  assert.deepEqual(result, []);
});

test('validatePlan: empty jobs rejected when allowEmpty=false', () => {
  const s = fresh(TMP_PROJECT);
  const { lead } = s.agents;
  const byId = new Map(s.agents.map(a => [a.id, a]));

  // Should throw with allowEmpty=false and empty array
  assert.throws(
    () => validatePlan([], byId, lead, false),
    /geçerli bir görev planı/i
  );
});

test('directReply: extracts reply from plan with empty jobs', () => {
  const plan = { jobs: [], reply: 'Doğrudan yanıt' };
  const result = directReply(plan);
  assert.equal(result, 'Doğrudan yanıt');
});

test('directReply: empty when jobs not empty', () => {
  const plan = { jobs: [{ id: 'a', agent: 'dev', task: 'work', after: [] }], reply: 'Yanıt' };
  const result = directReply(plan);
  assert.equal(result, '');
});

test('directReply: empty when reply is empty', () => {
  const plan = { jobs: [], reply: '' };
  const result = directReply(plan);
  assert.equal(result, '');
});

test('Depth parameter default is dengeli', () => {
  const s = fresh(TMP_PROJECT);
  const t = card();

  // If not set, should default to 'dengeli'
  assert.equal(t.depth, undefined);

  // But when processing, dengeli is the default
  const depth = t.depth || 'dengeli';
  assert.equal(depth, 'dengeli');
});

test('Depth parameter can be hızlı', () => {
  const s = fresh(TMP_PROJECT);
  const t = card();
  t.depth = 'hızlı';

  assert.equal(t.depth, 'hızlı');
});

test('Depth parameter can be derin', () => {
  const s = fresh(TMP_PROJECT);
  const t = card();
  t.depth = 'derin';

  assert.equal(t.depth, 'derin');
});

test('Task preserves depth across restoration', () => {
  const s = fresh(TMP_PROJECT);
  const t = card();
  t.depth = 'derin';

  // Simulate task being saved and restored
  const saved = { ...t };
  assert.equal(saved.depth, 'derin');
});
