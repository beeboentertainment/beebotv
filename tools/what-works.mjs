#!/usr/bin/env node
// Builds the public "What we know works" page (what-works.html) from the site's own data files, never from hand-typed text:
//   site-data/checklist-scores.json   every listed check with its newest result, build and date
//   site-data/feature-check-map.json  which listed checks belong to which feature row
//   testing-status.json               the feature rows (names, open-issue counts)
//   site-data/feature-directory.json  the stable row id used to link to a feature's record
// Rule (Nick, Dec 1 and Dec 8, 2026): a feature is shown only when it has at least one listed check, every listed check's newest
// result is a Pass (on any build) and nothing has failed since (the checklist keeps only the newest result of each check). A feature
// with no listed checks is never shown. The page never says "100% working": it lists what was tested, with the build and date.
// Usage: node tools/what-works.mjs           (rewrites the generated block in what-works.html)
//        node tools/what-works.mjs --check   (exit 1 if the page is out of date)
// tools/build-status-page.mjs runs the same sync, so the existing build and check scripts keep the page current.
// After every batch of test results: update site-data/checklist-scores.json, then run  npm run refresh  (rescore, then rebuild every generated page).
// A row whose percentCap is below 100 is shown in a second group, "Passing so far, more checks to come", with its scoreNote on the card.
// Note: the Accessibility row keeps 'talkback' in its page id/file name on purpose. The id is a pinned URL; the row's displayed name no longer mentions TalkBack (Nick, Dec 8, 2026).
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadScoreProgression, scoreProgression, scoreProgressionMarkup } from './score-progression.mjs';
import progress from '../site-data/progress-score.js';

const here = dirname(dirname(fileURLToPath(import.meta.url)));
export const PAGE = 'what-works.html';
export const START = '<!--WHAT-WORKS-->';
export const END = '<!--/WHAT-WORKS-->';

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const readJson = (root, file) => JSON.parse(readFileSync(join(root, file), 'utf8'));

// Nothing private may reach the public page: no IP addresses, e-mail addresses, Wi-Fi names or long device serials.
const PRIVATE_TEXT = [
  [/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/, 'an IP address'],
  [/[^\s@]+@[^\s@]+\.[^\s@]+/, 'an e-mail address'],
  [/\bssid\b|wi-?fi (?:name|network called)/i, 'a Wi-Fi name'],
  [/\b(?:serial|imei)\b/i, 'a device serial'],
  [/\b[0-9A-Fa-f]{12,}\b/, 'a long device identifier'],
];
export function privacyProblems(text) {
  return PRIVATE_TEXT.filter(([re]) => re.test(text)).map(([, what]) => what);
}

// "2.01/174" -> "2.01 (build 174)", "0.1.157" -> "0.1.157", "Build unrecorded" -> "build not recorded".
export function buildLabel(build) {
  if (build === 'Website build unknown') return 'website build unknown';
  if (/^Website commit /.test(build)) return 'website commit ' + build.slice(15);
  if (/^Server update /.test(build)) return 'the server update of ' + build.slice(14);
  if (!build || /^build unrecorded$/i.test(build)) return 'build not recorded';
  const m = /^(\d+\.\d+)\/(\d+)$/.exec(build);
  return m ? `${m[1]} (build ${m[2]})` : build;
}

// Resolve a feature's listed checks from the map and the checklist (same spec as tools/rescore-features.mjs):
// "platform/Group" takes every check of that group; "id:N" adds one check; "-id:N" removes one.
export function listedChecksFor(spec, checklist, featureName = '') {
  const byId = new Map();
  const groups = new Map();
  for (const p of checklist.platforms) {
    for (const f of p.features) {
      groups.set(`${p.id}/${f.name}`, f.checks.map((c) => c.id));
      for (const c of f.checks) byId.set(c.id, { ...c, platformId: p.id, platformName: p.name });
    }
  }
  const ids = [];
  for (const e of spec) {
    if (/^id:\d+$/.test(e)) ids.push(e.slice(3));
    else if (/^-id:\d+$/.test(e)) continue;
    else if (groups.has(e)) ids.push(...groups.get(e));
    else throw new Error(`feature-check-map: no checklist group "${e}" (feature "${featureName}")`);
  }
  const drop = new Set(spec.filter((e) => /^-id:/.test(e)).map((e) => e.slice(4)));
  return [...new Set(ids)].filter((id) => !drop.has(id)).map((id) => {
    const c = byId.get(id);
    if (!c) throw new Error(`feature-check-map: check ${id} is not in the checklist (feature "${featureName}")`);
    return c;
  }).sort((a, b) => Number(a.id) - Number(b.id));
}

// The data the page is built from. Pure: takes the parsed JSON files, returns what to show and what was left out.
export function whatWorksData({ status, checklist, map, directory, wording = {}, scoreStages = {} }) {
  const dirById = new Map(directory.features.map((e) => [e.name, e.id]));
  const shown = [];
  const left = { noChecks: 0, notAllPass: 0 };
  for (const f of status.features) {
    const spec = map[f.name];
    const checks = spec ? listedChecksFor(spec, checklist, f.name) : [];
    if (!checks.length) { left.noChecks++; continue; }
    if (!checks.every((c) => c.result === 'Pass')) { left.notAllPass++; continue; }
    for (const c of checks) {
      if (!c.build || !c.date) throw new Error(`A pass needs a build and a date before it can be shown: check ${c.id}`);
      const bad = privacyProblems(`${wording[c.id] || c.name} ${c.build} ${c.platformName} ${f.name}`);
      if (bad.length) throw new Error(`Check ${c.id} ("${c.name}") would show ${bad.join(', ')} on the public page`);
    }
    const open = Number.isInteger(f.openIssues) ? f.openIssues : 0;
    const minor = progress.smallIssues(f).length; // only issues written out with their text and reason count as small
    const limited = Number.isInteger(f.percentCap) && f.percentCap < 100;
    const waiting = (f.openPoints || []).map((o) => o.item); // checks still to be done hold a row below 100% too
    const capped = limited || waiting.length > 0;
    const note = limited ? f.scoreNote : waiting.length ? `Not checked yet: ${waiting.join('; ')}.` : '';
    if (limited && !f.scoreNote) throw new Error(`${f.name}: percentCap needs a scoreNote to print on the page`);
    const breaking = f.issueReview?.breaking || [];
    const issueLines = [
      ...breaking.map(i => 'Important issue. ' + i.issue),
      ...(f.issueReview?.minor || []).map(i => breaking.length ? 'Small issue. ' + i.issue : i.issue),
    ];
    // Text printed from the row (the held-at note and the open-issue lines) gets the same privacy scan as the check names.
    for (const [what, text] of [...(capped ? [['scoreNote', note]] : []), ...(f.plannedLater ? [['plannedLater', f.plannedLater]] : []), ...issueLines.map((t) => ['issue line', t])]) {
      const bad = privacyProblems(String(text));
      if (bad.length) throw new Error(`${f.name}: ${what} would show ${bad.join(', ')} on the public page`);
    }
    shown.push({
      name: f.name,
      id: dirById.get(f.name) || null,
      platforms: [...new Set(checks.map((c) => c.platformName))],
      percent: f.percentComplete,
      progression: scoreProgression(f, status, scoreStages),
      openIssues: open,
      openIssuesMinor: minor,
      issueLines,
      moreToCome: capped,
      plannedLater: f.plannedLater || '',
      note,
      checks: checks.map((c) => ({ id: c.id, name: wording[c.id] || c.name, platform: c.platformName, build: c.build, date: c.date })),
    });
  }
  return {
    updatedEastern: checklist.updatedEastern,
    countedThroughEastern: checklist.countedThroughEastern,
    totalFeatures: status.features.length,
    shown,
    left,
  };
}

const openIssueLine = (f) => {
  if (!f.openIssues) return '';
  const n = f.openIssues;
  const head = f.openIssuesMinor === n ? `<strong>Small things still open: ${n}.</strong> ${n === 1 ? 'It does' : 'They do'} not stop the feature working.` : `<strong>Open known ${n === 1 ? 'issue' : 'issues'}:</strong> ${n} ${n === 1 ? 'problem is' : 'problems are'} still open for this feature${f.openIssuesMinor ? `, ${f.openIssuesMinor} of them small` : ''}.`;
  if (!f.issueLines.length) return `<p class="works-open">${head} Details are on the <a href="/testing.html#known-problems">testing page</a>.</p>`;
  return `<div class="works-open"><p>${head}</p><ul>${f.issueLines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul></div>`;
};

function card(f) {
  const recordLink = f.id ? `<a class="text-link" href="/release-evidence.html#${esc(f.id)}">See this feature&rsquo;s full record, including what is not tested yet <span aria-hidden="true">&rarr;</span></a>` : '';
  const checks = f.checks.map((c) =>
    `<li><span class="works-what">${esc(c.name)}</span><span class="works-when">${c.build === 'Website build unknown' ? 'Passed · ' : 'Passed on '}${esc(buildLabel(c.build))}, ${esc(c.date)} &middot; ${esc(c.platform)}</span></li>`).join('');
  return `<article class="panel works-card" id="works-${esc(f.id || f.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'))}">` +
    `<h3>${esc(f.name)}</h3>` +
    (f.progression ? `<p class="small">${scoreProgressionMarkup(f.progression)}</p>` : '') +
    `<p class="small works-where">Tested on: ${f.platforms.map(esc).join(', ')}</p>` +
    `<ul class="works-checks">${checks}</ul>` +
    (f.moreToCome ? `<p class="works-more"><strong>More checks to come:</strong> ${esc(f.note)}</p>` : '<p class="small works-scope">Only the checks above are covered. Other parts of this feature may not have been tested yet.</p>') +
    (f.plannedLater ? `<p class="works-later"><strong>Planned for later, not working today:</strong> ${esc(f.plannedLater)}</p>` : '') +
    openIssueLine(f) + recordLink + `</article>`;
}

export function whatWorksMarkup(d) {
  const full = d.shown.filter((f) => !f.moreToCome);
  const partial = d.shown.filter((f) => f.moreToCome);
  const group = (id, kicker, title, list, intro) => list.length
    ? `<section class="shell section works-section" aria-labelledby="${id}"><div class="section-heading"><p class="eyebrow">${kicker}</p><h2 id="${id}">${title}</h2></div>${intro}<div class="works-grid">\n${list.map(card).join('\n')}\n</div></section>`
    : '';
  const plural = (n) => `${n} ${n === 1 ? 'feature' : 'features'}`;
  const summary = `<section class="shell section works-section" aria-label="Summary"><p class="small">Showing ${d.shown.length} of ${d.totalFeatures} features. The others have a check that failed, is blocked or has not been run, or have no listed checks yet. Checklist updated ${esc(d.updatedEastern)}. Dates are Eastern time. These are checklist results. A feature with an important open issue or a missing build does not get the full score. Small open issues are listed on its card.</p></section>`;
  // Two pages count two things: here every listed check passed, on the evidence page the score is 100% (no open item either).
  const below = full.filter((f) => Number.isInteger(f.percent) && f.percent < 100).length;
  const fullIntro = below ? `<p class="small">${below} of these ${below === 1 ? 'also has an open item, so its score is' : 'also have an open item, so their score is'} below 100%. The <a href="/release-evidence.html#features">evidence page</a> counts only the features at 100%.</p>` : '';
  const empty = d.shown.length ? '' : '<section class="shell section"><div class="note"><p>No feature has every one of its listed checks passed yet. This list fills in as tests pass.</p></div></section>';
  return START + summary + empty +
    group('works-full', 'Checked and passed', `${plural(full.length)} where every check we list has passed`, full, fullIntro) +
    group('works-partial', 'Passing so far', `Passing so far, more checks to come (${partial.length})`, partial,
      '<p class="small">Every check we list for these has passed, but the feature names more than we have listed, so each card says what is still to come.</p>') + END;
}

export function loadData(root = here) {
  return {
    status: readJson(root, 'testing-status.json'),
    scoreStages: loadScoreProgression(root),
    checklist: readJson(root, 'site-data/checklist-scores.json'),
    map: readJson(root, 'site-data/feature-check-map.json').map,
    directory: readJson(root, 'site-data/feature-directory.json'),
    wording: readJson(root, 'site-data/feature-check-map.json').customerWording || {},
  };
}

// Returns true when the page is (now) up to date. In check mode nothing is written. Line endings of the page are preserved.
export function syncWhatWorksPage(root = here, check = false) {
  const path = join(root, PAGE);
  const before = readFileSync(path, 'utf8');
  const eol = before.includes('\r\n') ? '\r\n' : '\n';
  const lf = before.replace(/\r\n/g, '\n');
  const i = lf.indexOf(START), j = lf.indexOf(END);
  if (i < 0 || j < i) throw new Error(`${PAGE} needs ${START} ... ${END} markers`);
  const next = lf.slice(0, i) + whatWorksMarkup(whatWorksData(loadData(root))) + lf.slice(j + END.length);
  if (next === lf) return true;
  if (check) return false;
  writeFileSync(path, next.replace(/\n/g, eol));
  return true;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const check = process.argv.includes('--check');
  const ok = syncWhatWorksPage(here, check);
  if (check && !ok) { console.error(`${PAGE} is out of date: run node tools/what-works.mjs`); process.exit(1); }
  const d = whatWorksData(loadData(here));
  console.log(`${PAGE} ${check ? 'matches' : 'rebuilt from'} the checklist: ${d.shown.length} of ${d.totalFeatures} features shown.`);
}
