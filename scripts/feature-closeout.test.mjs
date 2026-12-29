import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
const data = JSON.parse(readFileSync(new URL('../testing-status.json', import.meta.url), 'utf8'));
const doc = new JSDOM(readFileSync(new URL('../release-evidence.html', import.meta.url), 'utf8')).window.document;
test('the features from 90% to 99% have distinct dated closeout plans in the feature table', () => {
  const priority = data.features.filter(f => f.percentComplete >= 90 && f.percentComplete < 100);
  assert.equal(priority.length, 13); // Dec 28, 2026: Podcasts, Campsite games and Beebo Relay left 100%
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
  assert.equal(f.listedChecks.filter(x => x.result === 'Pass').length, 16); // checks 24 and 322 failed on Android 2.18 (Dec 28, 2026)
  assert.equal(f.listedChecks.length, 21);
  assert.equal(f.listedChecks.find(x => x.id === '102').result, 'Pass');
  // Dec 28, 2026: three small problems added (black Cast screen after a film, wrong notice, no choices in Chrome while casting).
  // Later the same day: the picture freeze in a converted film, and a Cast button that does nothing right after Stop.
  // Afternoon of Dec 28, 2026: four important problems and a small one closed on public versions, four important and two small ones newly listed.
  assert.equal(f.openIssues, 33);
  assert.equal(f.openIssuesMinor, 15);
  const has = (kind, re) => f.issueReview[kind].some(i => re.test(i.issue));
  for (const re of [/With the film paused on the TV, a jump back/, /When the TV gave up on a film/, /A jump made 5 seconds before Stop/, /Choosing the same TV again 9 to 17 seconds/]) {
    assert.ok(has('closed', re) && !has('breaking', re), String(re));
  }
  // what that round did not cover stays open: no Wi-Fi drop, no video from Photos, no lock screen; one long film is one pass
  for (const re of [/does not get control of the TV back/, /Play on this phone did not stop the TV, 2 of 2/, /A video from Photos never played on the TV/, /The lock screen still needs one look/, /for 90 minutes to its end, 1 of 1\. It passed once/, /seen three times on one afternoon, not brought back in 17 tries/, /at the place where the film before it had been.*Seen twice/, /it is still there: on Dec 28, 2026, on a Pixel 3 .*3 of 3, while the TV played on/]) {
    assert.ok(has('breaking', re), String(re));
  }
  // Evening of Dec 28, 2026: a finished repair that no public version has must not make a problem cheaper.
  for (const re of [/notice “Preparing your TV/, /at the place where the film before it had been/]) {
    assert.equal(f.issueReview.breaking.find(i => re.test(i.issue)).cost, 2);
  }
  const th = [...doc.querySelectorAll('tr.feat th')].find(el => el.textContent.startsWith(f.name));
  const plan = th.closest('tr').nextElementSibling.querySelector('.feature-closeout');
  assert.match(plan.textContent, /five Stop-after-Replay/i);
  assert.match(plan.textContent, /intermittent/i);
  assert.match(plan.textContent, /long film/i);
  assert.match(plan.textContent, /two members/i);
  assert.match(plan.textContent, /20-second.*2 of 2/i);
  assert.match(plan.textContent, /0 of 2/i);
  assert.match(plan.textContent, /7 minutes 38 seconds/i);
  // the later pass on another Chromecast does not close the long-film problem
  assert.match(plan.textContent, /ended after 3 minutes 32 seconds/i);
  assert.match(plan.textContent, /played to its end on another Chromecast \(1 of 1\)\. Status Dec 28: still open/i);
  // Dec 28, 2026, Android 2.18: the failed repair is said in plain words, and what is repaired costs one point, not two
  assert.match(plan.textContent, /did not stop the TV, 2 of 2/i);
  assert.match(plan.textContent, /does not get control of the TV back/i);
  assert.match(th.closest('tr').nextElementSibling.querySelector('.score-points').textContent, /repaired in the public version; one check is still owed/i);
});
test('each score from 90% to 99% shows its open items and their points on the feature page and in the table', () => {
  const want = { 'Playing films, seeking, picture-in-picture': 90, 'Away from home (direct, then relay)': 90, Audiobooks: 93, Chromecast: 90, 'Beebo Auto (Android Auto)': 93, 'Packing List (shared between phones)': 98, 'Installer and self-update': 94, 'Update modes and start with Windows': 95, 'Library sharing with another household': 90, 'Online games (play with others)': 90, 'Podcasts and radio': 94, 'Campsite games': 97, 'Beebo Relay (fallback connection)': 98 };
  const directory = JSON.parse(readFileSync(new URL('../site-data/feature-directory.json', import.meta.url), 'utf8')).features;
  for (const [name, score] of Object.entries(want)) {
    const f = data.features.find(x => x.name === name), id = directory.find(x => x.name === name).id;
    assert.equal(f.percentComplete, score, name);
    const own = new JSDOM(readFileSync(new URL('../features/' + id + '.html', import.meta.url), 'utf8')).window.document;
    const row = doc.getElementById(id).nextElementSibling;
    for (const box of [own.querySelector('.score-points'), row.querySelector('.score-points')]) {
      const lines = [...box.querySelectorAll('li')].map(li => li.textContent);
      const total = lines.reduce((n, t) => n + Number(/^−(\d+) /.exec(t)[1]), 0);
      if (f.listedChecks?.length) assert.equal(Math.max(90, 99 - total), score, name + ': the points on the page give the score');
      else assert.match(box.textContent, /No check is listed for this feature yet, so its score stays at 90%/, name);
      for (const t of lines) assert.match(t, /^−\d+ .+: .+\.$/, name);
    }
  }
  assert.equal(doc.querySelectorAll('.score-points').length, 13);
});
test('the 14 older sharing problems each have their own entry, and unlisted ones are still said elsewhere', () => {
  const th = [...doc.querySelectorAll('tr.feat th')].find(el => el.textContent.startsWith('Library sharing with another household'));
  const plan = th.closest('tr').nextElementSibling.querySelector('.feature-closeout');
  assert.doesNotMatch(plan.textContent, /not itemized/i);
  const f = data.features.find(x => x.name === 'Library sharing with another household'), r = f.issueReview;
  const older = l => l.filter(i => /one of 14 older problems/.test(i.issue)).length;
  assert.deepEqual([older(r.breaking), older(r.minor), older(r.closed)], [6, 1, 7]);
  assert.equal(f.openIssues, r.breaking.length + r.minor.length);
  // other rows with problems that are only counted still say so
  const gap = data.features.find(x => (x.openIssues || 0) - (x.openIssuesMinor || 0) > (x.issueReview?.breaking || []).length);
  const own = readFileSync(new URL('../features/' + JSON.parse(readFileSync(new URL('../site-data/feature-directory.json', import.meta.url), 'utf8')).features.find(x => x.name === gap.name).id + '.html', import.meta.url), 'utf8');
  assert.match(own, /not itemized/i, gap.name);
});
