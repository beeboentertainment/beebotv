// The open items on what-works.html: every group is there, every verified line has a version and a date, no internal word slips in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import P from '../site-data/progress-score.js';
import { GROUPS, loadOpenItems, openItemProblems, openItemsData, openItemsMarkup, publicVersions, syncOpenItems, verifiedFor, wordingProblems } from '../tools/open-items.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const real = loadOpenItems(root), copy = () => structuredClone(real.items);
const page = new JSDOM(readFileSync(join(root, 'what-works.html'), 'utf8')).window.document;
const fake = (over = {}, items = {}) => ({
  status: { features: [{ name: 'Alpha', percentComplete: 90, openIssues: 2, listedChecks: [{ id: '1', name: 'x', result: 'Pass', build: '2.18/199', date: 'Dec 24, 2026' }] }, { name: 'Beta', percentComplete: 100 }] },
  items: { updatedEastern: 'Dec 28, 2026, 12:00 PM Eastern', publicVersions: { windows: '0.1.181', android: '2.18', auto: '1.25' }, features: [{ name: 'Alpha', sorted: true, needsCoding: [{ check: 'A film plays, 1 of 1.', on: ['TV'] }], readyToTest: [], waitingForBuild: [], ...over }], ...items },
  directory: { features: [{ name: 'Alpha', id: 'alpha' }, { name: 'Beta', id: 'beta' }] }, history: '<h2>Android 2.18 (build 199)</h2>',
});

test('the page is up to date with its data, and every open item is on it once', () => {
  assert.equal(syncOpenItems(root, true), true, 'run npm run build');
  const section = page.getElementById('open-items'), text = section.textContent;
  assert.ok(text.includes('Updated ' + real.items.updatedEastern));
  assert.equal(section.querySelectorAll('[id^="stands-"]').length, real.status.features.length, 'every feature is shown');
  for (const f of real.items.features) for (const [key] of GROUPS.slice(0, 3)) for (const i of f[key]) assert.ok(text.includes(i.check), i.check);
});

test('every sorted feature shows all four groups with a number and a label; an unsorted one never shows 0', () => {
  const ids = new Map(real.directory.features.map((e) => [e.name, e.id])), sorted = new Map(real.items.features.filter((f) => f.sorted).map((f) => [f.name, f]));
  for (const f of real.status.features) {
    const heads = [...page.getElementById('stands-' + ids.get(f.name)).querySelectorAll('h4')].map((h) => h.textContent);
    if (sorted.has(f.name)) {
      const verified = verifiedFor(f, (v) => publicVersions(real.history).has(v)).count, own = sorted.get(f.name);
      assert.deepEqual(heads, GROUPS.map(([key, label]) => `${key === 'verified' ? verified : own[key].length} ${label}`), f.name);
    } else {
      assert.ok(heads.includes('Not sorted yet'), f.name);
      for (const h of heads) assert.doesNotMatch(h, /^0 (?!Verified)/, f.name);
    }
  }
});

test('the scores on the page are the scores in the record', () => {
  const ids = new Map(real.directory.features.map((e) => [e.name, e.id]));
  for (const f of real.status.features) {
    const text = page.getElementById('stands-' + ids.get(f.name)).textContent;
    if (P.isExcluded(f)) assert.match(text, /Not in the score/, f.name); else assert.ok(text.includes(`Score ${f.percentComplete}%`), f.name);
  }
});

test('a verified line always has a public version and a date; private and unrecorded passes are left out', () => {
  for (const li of page.querySelectorAll('.os-verified li')) assert.match(li.textContent, /^(?:Windows \d+\.\d+\.\d+|Android \d+\.\d+ \(build \d+\)|Beebo Auto \d+\.\d+ \(build \d+\)|Our server|Our website), [A-Z][a-z]{2} \d{1,2}, \d{4}: \d+ checks?$/);
  const pass = (build, date) => ({ id: '1', name: 'x', result: 'Pass', build, date }), isPublic = (v) => v === 'Android 2.18 (build 199)';
  const v = verifiedFor({ listedChecks: [pass('2.18/199', 'Dec 24, 2026'), pass('2.18/197', 'Dec 23, 2026'), pass('Build unrecorded', 'Dec 23, 2026'), pass('2.18/199', ''), { id: '2', name: 'x', result: 'Fail', build: '2.18/199', date: 'Dec 24, 2026' }] }, isPublic);
  assert.deepEqual([v.count, v.privateBuild, v.unrecorded], [1, 1, 2]);
});

test('a missing group, a missing check or a wrong wait stops the build', () => {
  const bad = (change, re) => { const items = copy(); change(items); assert.match(openItemProblems(items, real.status).join('\n'), re); assert.throws(() => openItemsData({ ...real, items }), re); };
  assert.deepEqual(openItemProblems(real.items, real.status), []);
  for (const [key] of GROUPS.slice(0, 3)) bad((i) => { delete i.features[0][key]; }, new RegExp(`group ${key} is missing`));
  bad((i) => { i.features[0].name = 'Something else'; }, /no such feature/);
  bad((i) => { i.features.push(i.features[0]); }, /listed twice/);
  bad((i) => { i.updatedEastern = 'Dec 28, 2026'; }, /date and time in Eastern/);
  const f = (o) => openItemProblems(fake(o).items, fake().status).join('\n'), item = { check: 'A film plays, 1 of 1.', on: ['TV'] };
  assert.match(f({ needsCoding: [{ ...item, check: ' ' }] }), /has no check/);
  assert.match(f({ needsCoding: [{ ...item, on: ['Moon'] }] }), /where the check is done/);
  assert.match(f({ waitingForBuild: [item] }), /must name a version that is not public yet/);
  assert.match(f({ waitingForBuild: [{ ...item, needs: 'Windows 0.1.181' }] }), /not public yet/);
  assert.match(f({ readyToTest: [{ ...item, needs: 'Windows 0.1.182' }] }), /must not wait/);
  assert.match(f({ readyToTest: [{ ...item, privatePass: '3 of 3' }] }), /privatePass/);
  assert.equal(f({ waitingForBuild: [{ ...item, needs: 'Windows 0.1.182 and a later Android version', privatePass: '3 of 3' }] }), '');
  assert.equal(f({ waitingForBuild: [{ ...item, needs: 'a later server update' }] }), '');
});

test('an internal name, an address, a person or another company stops the build', () => {
  const codes = ['ABC1' + '23', 'S' + '99', 'AWAY-' + '5', 'the t' + '6 build', 'on the 24' + '-core', 'fix a1b2c3d4', 'this card', 'name.beebo.tv', 'a@b.com', '10.0.0.1', 'a Galaxy phone', 'in Chrome', 'without a password', 'Nick listens'];
  for (const c of codes) assert.ok(wordingProblems(`A film plays: ${c}.`).length, c);
  for (const ok of ['Beebo on a Chromecast plays a film in Original.', 'Films start within 20 seconds on mobile data, 6 of 6.', 'A safety repair is waiting for its version.']) assert.deepEqual(wordingProblems(ok), []);
  const text = [...page.querySelectorAll('.os-needsCoding li,.os-readyToTest li,.os-waitingForBuild li')].map((li) => li.textContent).join('\n');
  assert.deepEqual(wordingProblems(text), []);
});

test('markup: labels in words, private passes named as private, no bare claims', () => {
  const d = openItemsData(fake({ waitingForBuild: [{ check: 'The place is kept, 3 of 3.', on: ['Phone'], needs: 'Android 2.19', privatePass: '3 of 3' }] })), html = openItemsMarkup(d);
  assert.match(html, /<span class="os-n">1<\/span> Needs coding/);
  assert.match(html, /<span class="os-n">0<\/span> Ready to test/);
  assert.match(html, /waits for Android 2\.19 &middot; passed on a private test build, 3 of 3/);
  assert.match(html, /Android 2\.18 \(build 199\), Dec 24, 2026: 1 check</);
  assert.match(html, /Not sorted yet/);
  assert.doesNotMatch(html, /100% working|kid-safe/i);
});
