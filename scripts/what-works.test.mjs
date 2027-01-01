import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { whatWorksData, whatWorksMarkup, buildLabel, privacyProblems, loadData, syncWhatWorksPage, START, END } from '../tools/what-works.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const check = (id, result, extra = {}) => ({ id, name: `Check ${id} works`, result, ...(result === 'Pass' ? { build: '2.01/174', date: 'Nov 30, 2026' } : {}), ...extra });
const fixture = (checks, over = {}) => ({
  status: { features: [{ name: 'Alpha', openIssues: 0 }, { name: 'Beta' }, { name: 'Gamma' }, ...(over.extraFeatures || [])] },
  checklist: { updatedEastern: 'Dec 8, 2026, 10:53 AM Eastern', platforms: [{ id: 'android-phone', name: 'Android phone', features: [{ name: 'A', checks: checks.a }, { name: 'B', checks: checks.b || [] }] }] },
  map: { Alpha: ['android-phone/A'], Beta: ['android-phone/B'], ...(over.map || {}) },
  directory: { features: [{ name: 'Alpha', id: 'feature-alpha' }, { name: 'Beta', id: 'feature-beta' }] },
});

test('a feature shows only when every listed check newest result is a Pass', () => {
  const d = whatWorksData(fixture({ a: [check('1', 'Pass'), check('2', 'Pass')], b: [check('3', 'Pass'), check('4', 'Fail')] }));
  assert.deepEqual(d.shown.map((f) => f.name), ['Alpha']);
  assert.equal(d.left.notAllPass, 1);
  assert.equal(d.left.noChecks, 1, 'Gamma has no map entry');
});

test('Blocked, Pending and Partial results keep a feature off the page', () => {
  for (const r of ['Blocked', 'Pending', 'Partial']) {
    const d = whatWorksData(fixture({ a: [check('1', 'Pass'), check('2', r)] }));
    assert.equal(d.shown.length, 0, r);
  }
});

test('a feature with no listed checks, or an empty group, is never shown', () => {
  const d = whatWorksData(fixture({ a: [] }));
  assert.equal(d.shown.length, 0);
});

test('a pass without a build or date stops the build instead of being shown', () => {
  const bad = fixture({ a: [{ id: '1', name: 'No stamp', result: 'Pass' }] });
  assert.throws(() => whatWorksData(bad), /needs a build and a date/);
});

test('private details in a check name stop the build', () => {
  for (const name of ['Phone at 192.168.1.20 plays', 'Mail nick@example.com', 'Joined Wi-Fi name HomeNet', 'Device 0123456789ab plays']) {
    assert.throws(() => whatWorksData(fixture({ a: [check('1', 'Pass', { name })] })), /public page/, name);
  }
  assert.deepEqual(privacyProblems('Pixel 3 starts, loads Home and plays a film'), []);
});

test('markup lists each pass with its build, Eastern date and device type, and never claims 100% working', () => {
  const d = whatWorksData(fixture({ a: [check('1', 'Pass'), check('2', 'Pass', { build: '1.97/170', date: 'Nov 26, 2026' })] }));
  const html = whatWorksMarkup(d);
  assert.match(html, /Passed on 2\.01 \(build 174\), Nov 30, 2026 &middot; Android phone/);
  assert.match(html, /Passed on 1\.97 \(build 170\), Nov 26, 2026/);
  assert.match(html, /Tested on: Android phone/);
  assert.match(html, /href="\/release-evidence\.html#feature-alpha"/);
  assert.match(html, /Showing 1 of 3 features/);
  assert.match(html, /1 feature where every check we list has passed/);
  assert.doesNotMatch(html, /100\s?%|working perfectly|kid-safe|price|\$\d/i);
});

test('a feature whose listed checks pass but whose score is below 100 is counted and explained', () => {
  const src = fixture({ a: [check('1', 'Pass')] });
  src.status.features[0].percentComplete = 94;
  const html = whatWorksMarkup(whatWorksData(src));
  assert.match(html, /1 of these also has an open item, so its score is below 100%/);
  assert.match(html, /href="\/release-evidence\.html#features"/);
  src.status.features[0].percentComplete = 100;
  assert.doesNotMatch(whatWorksMarkup(whatWorksData(src)), /also has an open item/);
});

test('open known issues are shown as plain lines, or point to the testing page', () => {
  const f = fixture({ a: [check('1', 'Pass')] });
  f.status.features[0].openIssues = 2;
  f.status.features[0].openIssuesMinor = 2;
  f.status.features[0].issueReview = { minor: [{ issue: 'First open problem.', evidence: 'x' }, { issue: 'Second open problem.', evidence: 'y' }] };
  const html = whatWorksMarkup(whatWorksData(f));
  assert.match(html, /<strong>Small things still open: 2\.<\/strong> They do not stop the feature working\./);
  assert.match(html, /<li>First open problem\.<\/li><li>Second open problem\.<\/li>/);
  // counted as small but with no text: shown as an open issue, never as small
  const unclear = fixture({ a: [check('1', 'Pass')] });
  Object.assign(unclear.status.features[0], { openIssues: 1, openIssuesMinor: 1 });
  assert.doesNotMatch(whatWorksMarkup(whatWorksData(unclear)), /Small things still open/);
  const noReview = fixture({ a: [check('1', 'Pass')] });
  noReview.status.features[0].openIssues = 1;
  assert.match(whatWorksMarkup(whatWorksData(noReview)), /Details are on the <a href="\/testing\.html#known-problems">testing page<\/a>/);
  assert.doesNotMatch(whatWorksMarkup(whatWorksData(fixture({ a: [check('1', 'Pass')] }))), /Open known issue/);
});

test('a row held by percentCap goes in the "more checks to come" group with its note', () => {
  const f = fixture({ a: [check('1', 'Pass')], b: [check('3', 'Pass')] });
  f.status.features[0].percentCap = 99;
  f.status.features[0].scoreNote = 'Held at 99%: radio has no listed check yet.';
  const d = whatWorksData(f);
  assert.deepEqual(d.shown.map((x) => [x.name, x.moreToCome]), [['Alpha', true], ['Beta', false]]);
  const html = whatWorksMarkup(d);
  assert.match(html, /Passing so far, more checks to come \(1\)/);
  assert.match(html, /More checks to come:<\/strong> Held at 99%: radio has no listed check yet\./);
  assert.match(html, /1 feature where every check we list has passed/);
  const bad = fixture({ a: [check('1', 'Pass')] });
  bad.status.features[0].percentCap = 99;
  assert.throws(() => whatWorksData(bad), /needs a scoreNote/);
});

test('private details in a held-at note or an open-issue line stop the build', () => {
  const note = fixture({ a: [check('1', 'Pass')] });
  note.status.features[0].percentCap = 99;
  note.status.features[0].scoreNote = 'Held at 99%: seen on 192.168.1.20.';
  assert.throws(() => whatWorksData(note), /scoreNote would show an IP address/);
  const issue = fixture({ a: [check('1', 'Pass')] });
  issue.status.features[0].issueReview = { minor: [{ issue: 'Reported by nick@example.com', evidence: 'x' }] };
  assert.throws(() => whatWorksData(issue), /issue line would show an e-mail address/);
});

test('plain customer wording replaces a check name that reads like the old problem', () => {
  const f = fixture({ a: [check('1', 'Pass', { name: 'Keep me signed in said not available' })] });
  f.wording = { 1: 'Keep me signed in is available' };
  const html = whatWorksMarkup(whatWorksData(f));
  assert.match(html, /Keep me signed in is available/);
  assert.doesNotMatch(html, /said not available/);
});

test('an empty list says so instead of showing an empty grid', () => {
  const html = whatWorksMarkup(whatWorksData(fixture({ a: [check('1', 'Fail')] })));
  assert.match(html, /No feature has every one of its listed checks passed yet/);
  assert.doesNotMatch(html, /works-grid/);
});

test('build labels read in customer words', () => {
  assert.equal(buildLabel('2.01/174'), '2.01 (build 174)');
  assert.equal(buildLabel('0.1.157'), '0.1.157');
  assert.equal(buildLabel('Build unrecorded'), 'build not recorded');
});

test('real data: a capped row prints its scoreNote on the page and the page never calls a capped row complete', () => {
  const data = loadData(root);
  const html = readFileSync(join(root, 'what-works.html'), 'utf8');
  for (const f of data.status.features) {
    if (Number.isInteger(f.percentCap) && f.percentCap < 100 && f.listedChecks && f.listedChecks.every((c) => c.result === 'Pass')) {
      assert.ok(html.includes(f.scoreNote.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')), f.name + ': scoreNote printed');
    }
  }
});

test('real data: shown features are exactly those whose listed checks all Pass, and each pass has a build and date', () => {
  const data = loadData(root);
  const d = whatWorksData(data);
  const byName = new Map(data.status.features.map((f) => [f.name, f]));
  const shownNames = new Set(d.shown.map((f) => f.name));
  for (const f of data.status.features) {
    const list = f.listedChecks || [];
    const all = list.length > 0 && list.every((c) => c.result === 'Pass');
    assert.equal(shownNames.has(f.name), all, `${f.name}: shown must equal "every listed check passed"`);
  }
  for (const f of d.shown) {
    assert.deepEqual(f.checks.map((c) => c.id), byName.get(f.name).listedChecks.map((c) => c.id), `${f.name}: same checks as testing-status.json`);
    for (const c of f.checks) { assert.ok(c.build, c.id); assert.match(c.date, /^[A-Z][a-z]{2} \d{1,2}, \d{4}$/); }
  }
  assert.ok(d.shown.length > 0);
});

test('what-works.html is up to date with the checklist and keeps its markers', () => {
  const html = readFileSync(join(root, 'what-works.html'), 'utf8');
  assert.ok(html.includes(START) && html.includes(END));
  assert.equal(syncWhatWorksPage(root, true), true, 'run node tools/what-works.mjs');
});

test('the generator repairs a stale page, and --check fails on it first', () => {
  const dir = mkdtempSync(join(tmpdir(), 'beebo-what-works-'));
  try {
    for (const f of ['what-works.html', 'testing-status.json', 'site-data/checklist-scores.json', 'site-data/feature-check-map.json', 'site-data/feature-directory.json', 'site-data/progress-score.js', 'site-data/score-progression.json', 'tools/score-progression.mjs', 'tools/what-works.mjs']) {
      mkdirSync(dirname(join(dir, f)), { recursive: true });
      cpSync(join(root, f), join(dir, f));
    }
    const page = join(dir, 'what-works.html');
    const good = readFileSync(page, 'utf8');
    writeFileSync(page, good.replace(/<!--WHAT-WORKS-->[\s\S]*<!--\/WHAT-WORKS-->/, '<!--WHAT-WORKS--><p>stale</p><!--/WHAT-WORKS-->'));
    const run = (...a) => spawnSync(process.execPath, ['tools/what-works.mjs', ...a], { cwd: dir, encoding: 'utf8' });
    assert.equal(run('--check').status, 1);
    assert.equal(run().status, 0);
    assert.equal(run('--check').status, 0);
    assert.equal(readFileSync(page, 'utf8').replace(/\r\n/g, '\n'), good.replace(/\r\n/g, '\n'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
