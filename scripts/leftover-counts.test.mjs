// Finds scores, counts and versions that a page still says although its data has moved on.
// The number patterns use digits only, so they also catch a translated page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import P from '../site-data/progress-score.js';
import { featureDirectory } from '../tools/feature-directory.mjs';

const root = new URL('../', import.meta.url);
const read = f => readFileSync(new URL(f, root), 'utf8');
const json = f => JSON.parse(read(f));
const data = json('testing-status.json');
const checklist = json('site-data/checklist-scores.json');
const listed = execFileSync('git', ['ls-files', '*.html', '*.txt'], { cwd: root, encoding: 'utf8', windowsHide: true }).trim().split('\n');
// Dated histories keep the numbers of their day; games, drafts and layouts hold no scores.
const pages = listed.filter(f => !/^(updates\.html|release-history\.html|_scratch\/|design-lab\/|play-games\/)/.test(f));
const squash = s => s.replace(/\s+/g, ' ').trim();
// Visible words plus the structured data that search engines read.
const text = f => {
  const raw = read(f);
  if (!f.endsWith('.html')) return squash(raw);
  const doc = new JSDOM(raw).window.document;
  const ld = [...doc.querySelectorAll('script[type="application/ld+json"]')].map(s => s.textContent).join(' ');
  const meta = [...doc.querySelectorAll('meta[content]')].map(m => m.content).join(' ');
  doc.querySelectorAll('script,style').forEach(s => s.remove());
  return squash([doc.title, meta, doc.body.textContent, ld].join(' '));
};
const texts = new Map(pages.map(f => [f, text(f)]));
const counted = P.scoredFeatures(data).length, total = data.features.length;

// "60 of the 70", "60 von 70", "60 / 70": any number shown as a part of all features, in any language.
export const wrongCounts = s => [...s.matchAll(/\b(\d{2})(?:\D{1,24})\b(\d{2})\b(?=\s*(?:features|Funktionen|fonctionnalités|funciones|recursos|funzioni|機能|기능|功能|of|rows|\.|,|\)))/g)]
  .filter(m => +m[2] === total && +m[1] >= 50 && +m[1] < total && +m[1] !== counted && !/[.;%]|\bto\b/.test(m[0].slice(2, -2))).map(m => m[0]);

test('no page or data text still gives an old number of counted features', () => {
  assert.equal(counted, 57); assert.equal(total, 70);
  assert.deepEqual(wrongCounts('the current scores count 60 of the 70 features'), ['60 of the 70']);
  assert.deepEqual(wrongCounts('60 von 70 Funktionen'), ['60 von 70']);
  assert.deepEqual(wrongCounts('57 of the 70 features'), []);
  for (const [f, s] of [...texts, ['testing-status.json', squash(read('testing-status.json'))], ['what-we-offer.json', squash(read('site-data/what-we-offer.json'))]]) {
    assert.deepEqual(wrongCounts(s), [], f);
    // "N features" as a present total: 60 may only stand in the note that explains the change.
    for (const m of s.matchAll(/.{0,60}\b60 features\b.{0,40}/g)) assert.match(m[0], /Before this change the page showed 16 of 60 features/, f + ': ' + m[0]);
    if (/^(?:release-evidence|testing-status)\./.test(f)) continue; // its dated log keeps the averages of each day
    for (const m of s.matchAll(/.{0,110}\b(?:across|averaged?\D{0,30}) 70 features?\b/g)) assert.match(m[0], /\bwas\b|\bwere\b|older/i, f + ': ' + m[0]);
  }
  assert.ok(data.codeVsHuman.method.includes(`count ${counted} of the ${total} features`));
});

test('no feature text repeats an old score or issue count', () => {
  for (const entry of featureDirectory) {
    const f = data.features.find(x => x.name === entry.name);
    const own = JSON.stringify(entry);
    assert.doesNotMatch(own, /\d+\s?%/, entry.id + ': a customer text must not type a score');
    assert.doesNotMatch(own, /\b\d+ (?:known |open |minor )*issues?\b/i, entry.id + ': a customer text must not type an issue count');
    const doc = new JSDOM(read('features/' + entry.id + '.html')).window.document;
    const head = squash(doc.querySelector('.feature-progress').textContent + ' ' + (doc.querySelector('.feature-detail-grid')?.textContent || ''));
    for (const m of head.matchAll(/(?:(?<!caps the )score|stays at|held at|now)\D{0,20}(\d+)%/gi)) {
      if (/limit|caps the score|A 100% score/i.test(m[0])) continue;
      assert.equal(+m[1], f.percentComplete, entry.id + ': ' + m[0]);
    }
    for (const m of head.matchAll(/Small things still open: (\d+)/g)) assert.equal(+m[1], P.smallIssues(f).length, entry.id);
    if (P.isNotTested(f)) {
      doc.querySelectorAll('script,style').forEach(s => s.remove());
      const all = squash(doc.body.textContent);
      assert.match(all, /Not tested/, entry.id);
      // "100%" only explains the rule; no score of its own may be on the page
      assert.deepEqual((all.match(/\d+\s?%/g) || []).filter(x => x !== '100%'), [], entry.id);
    }
  }
  const evidence = new JSDOM(read('release-evidence.html')).window.document;
  for (const f of data.features.filter(P.isNotTested)) {
    const id = featureDirectory.find(e => e.name === f.name).id;
    const row = evidence.getElementById(id).closest('tbody').textContent;
    assert.doesNotMatch(row, /(?:score|reads) (?:is )?\d+%/i, id);
    const audit = [...evidence.querySelectorAll('#percentage-audit li')].find(li => li.querySelector('a').getAttribute('href').includes(id)).textContent;
    assert.doesNotMatch(audit, /\d+%/, id);
  }
});

test('the newest entry of a full-score row does not say it is still held lower', () => {
  for (const f of data.features.filter(x => x.percentComplete === 100)) {
    for (const key of ['leftToReach100', 'lastTested', 'scoreNote', 'changeNote']) {
      const newest = String(f[key] || '').split(/Earlier (?:record|note|review)|; earlier:/)[0];
      assert.doesNotMatch(newest, /\b(?:still held|stays|is held|remains) at (?:[1-9]?\d)%/i, f.name + ' ' + key);
    }
  }
});

test('check names carry no code references', () => {
  const ref = /\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}\b/;
  for (const c of checklist.platforms.flatMap(p => p.features.flatMap(g => g.checks))) assert.doesNotMatch(c.name, ref, c.id);
  for (const c of data.features.flatMap(f => f.listedChecks || [])) assert.doesNotMatch(c.name, ref, c.id);
});

test('every page that names the current downloads names the ones in the update feeds', () => {
  const windows = json('desktop-version.json').version, android = json('downloads/app-build.json');
  const phone = android.versionName || android.version;
  for (const [f, s] of texts) {
    for (const m of s.matchAll(/current downloads?(?: are|:)? Windows (\d+\.\d+\.\d+)/gi)) assert.equal(m[1], windows, f);
    for (const m of s.matchAll(/current downloads?(?: are|:)? Windows [\d.]+[^;]{0,60}?[,;] Android (\d+\.\d+)/gi)) assert.equal(m[1], phone, f);
    for (const m of s.matchAll(/current (?:Windows|Beebo for Windows)(?: app| download)?(?: is)? \(?(\d+\.\d+\.\d+)/gi)) assert.equal(m[1], windows, f + ': ' + m[0]);
    for (const m of s.matchAll(/current (?:Windows )?download is (?:Windows |Beebo for Windows )?(\d+\.\d+\.\d+)/gi)) assert.equal(m[1], windows, f + ': ' + m[0]);
  }
  assert.match(texts.get('llms.txt'), new RegExp(`Windows ${windows.replace(/\./g, '\\.')}: Available`));
});

test('all pages agree on what can be downloaded for Linux', () => {
  assert.equal((read('linux.html').match(/href="https:\/\/github\.com\/beeboentertainment\/beebotv\/releases\/download\/Beebo-Linux-[^"]+\.(?:AppImage|deb)"/g) || []).length, 2);
  for (const [f, s] of texts) {
    if (/^testing-evidence-|^features\/|^release-evidence/.test(f)) continue;
    assert.doesNotMatch(s, /Linux and Docker\/NAS are Beta with no download|Linux \(no download|Linux\s?Beta\s?No download|Linux desktop (?:version|beta) and a Docker image[^.]{0,40}(?:neither|not offered)/i, f);
    assert.doesNotMatch(s, /neither is offered for download/i, f);
  }
  for (const f of ['help.html', 'features.html', 'download.html', 'linux.html', 'llms.txt']) assert.match(texts.get(f), /not tested on a real Linux computer/i, f);
  for (const f of ['help.html', 'features.html', 'download.html']) assert.ok(read(f).includes('href="/linux.html"'), f);
});

test('Live TV says that no real tuner has been tried', () => {
  const tv = data.features.find(f => f.name.startsWith('Live TV'));
  assert.ok(tv.issueReview.minor.some(i => /No real tuner/.test(i.issue)));
  assert.ok(tv.roadTo100.remaining.some(i => /real tuner/.test(i.text)));
  assert.match(read('features/' + featureDirectory.find(e => e.name === tv.name).id + '.html'), /No real tuner has been tried yet/);
});
