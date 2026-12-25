import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
const data = JSON.parse(readFileSync(new URL('../testing-status.json', import.meta.url), 'utf8'));
const doc = new JSDOM(readFileSync(new URL('../release-evidence.html', import.meta.url), 'utf8')).window.document;
test('ten 90% features have distinct dated closeout plans in the feature table', () => {
  const priority = data.features.filter(f => f.percentComplete === 90);
  assert.equal(priority.length, 10);
  for (const f of priority) {
    assert.ok(f.closeoutPlan?.estimate && f.closeoutPlan?.remaining?.length, f.name);
    const th = [...doc.querySelectorAll('tr.feat th')].find(el => el.textContent.startsWith(f.name));
    assert.ok(th, f.name);
    const plan = th.closest('tr').nextElementSibling.querySelector('.feature-closeout');
    assert.ok(plan, f.name);
    assert.match(plan.textContent, /Remaining acceptance/);
    assert.match(plan.textContent, /Estimated effort, not a release date/);
    assert.match(plan.textContent, /Important open issues/);
  }
});
test('Cast exact reopen retest counts once, while remaining failures keep the score at 90%', () => {
  const f = data.features.find(x => x.name === 'Chromecast');
  assert.equal(f.percentComplete, 90);
  assert.equal(f.listedChecks.filter(x => x.result === 'Pass').length, 18);
  assert.equal(f.listedChecks.length, 21);
  assert.equal(f.listedChecks.find(x => x.id === '102').result, 'Pass');
  assert.equal(f.openIssues, 27);
  assert.equal(f.openIssuesMinor, 10);
  const th = [...doc.querySelectorAll('tr.feat th')].find(el => el.textContent.startsWith(f.name));
  const plan = th.closest('tr').nextElementSibling.querySelector('.feature-closeout');
  assert.match(plan.textContent, /five Stop-after-Replay/i);
  assert.match(plan.textContent, /intermittent/i);
  assert.match(plan.textContent, /long film/i);
  assert.match(plan.textContent, /two members/i);
  assert.match(plan.textContent, /20-second.*2 of 2/i);
  assert.match(plan.textContent, /0 of 2/i);
  assert.match(plan.textContent, /7 minutes 38 seconds/i);
});
test('incomplete issue inventories do not silently imply every issue is itemized', () => {
  const th = [...doc.querySelectorAll('tr.feat th')].find(el => el.textContent.startsWith('Library sharing with another household'));
  const plan = th.closest('tr').nextElementSibling.querySelector('.feature-closeout');
  assert.match(plan.textContent, /14 more recorded important issues are not itemized/i);
});
