#!/usr/bin/env node
// Builds "Where each feature stands" on what-works.html: per feature the number of items in four groups, with the short check that is missing.
//   site-data/open-items.json         the open items: needs coding, ready to test, waiting for a new build
//   testing-status.json               the feature rows, their scores and their listed checks (the verified checks are counted from here)
//   release-history.html              which versions were ever public: a pass on any other build is not counted as verified
// A feature that nobody has sorted into the groups yet says "Not sorted yet", never "0". Scores are only shown here, never changed.
// Usage: node tools/open-items.mjs [--check]     tools/build-status-page.mjs runs the same sync.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadScoreProgression, scoreProgression, scoreProgressionMarkup } from './score-progression.mjs';
import progress from '../site-data/progress-score.js';
import { PAGE, buildLabel, privacyProblems } from './what-works.mjs';

const here = dirname(dirname(fileURLToPath(import.meta.url)));
export const START = '<!--OPEN-ITEMS-->';
export const END = '<!--/OPEN-ITEMS-->';
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const GROUPS = [
  ['needsCoding', 'Needs coding', 'A repair still has to be written, finished or reviewed.'],
  ['readyToTest', 'Ready to test on the current version', 'The check can be done today, on the version that is public now.'],
  ['waitingForBuild', 'Waiting for a new build', 'The change exists. The version that carries it is not out yet.'],
  ['verified', 'Verified on a public version', 'Listed checks that passed, each with its version and date.'],
];
const OPEN = GROUPS.slice(0, 3).map((g) => g[0]);
const PLACES = ['Phone', 'Two phones', 'TV', 'Windows PC', 'Browser', 'Car', 'Second home'];
const STAMP = /^[A-Z][a-z]{2} \d{1,2}, \d{4}, \d{1,2}:\d{2} [AP]M Eastern$/;
const DATE = /^[A-Z][a-z]{2} \d{1,2}, \d{4}$/;

// Words that belong to our own work lists or to other companies. An open item is written for customers.
const NOT_PUBLIC = [
  [/\b[A-Z]+-?\d+\b/, 'an internal id or device code'], [/\b[tv]\d+\b/, 'a private version name'], [/\b\d+-core\b/i, 'an internal computer name'],
  [/\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}\b/, 'a code reference'], [/\b(?:lane|card|branch|commit|merge)\b/i, 'an internal word'],
  [/\b(?:[\w-]+\.)?(?:beebo\.tv|beebotv\.com)\b|https?:/i, 'an address'], [/\b(?:password|token|session|exploit|bypass|port)s?\b/i, 'a sign-in or network detail'],
  [/\b(?:pixel|galaxy|samsung|sony|roku|apple|iphone|ipad|google|chrome|firefox|edge|dts|truehd|dolby|netflix|plex|jellyfin|emby|kodi|sonos|spotify|youtube|amazon|fire tv)\b/i, 'another company or its product'],
  [/\bNick\b/i, 'a person'],
];
export const wordingProblems = (text) => [...privacyProblems(text), ...NOT_PUBLIC.filter(([re]) => re.test(text)).map(([, what]) => what)];

const compare = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); return 0; };
const isLater = (need, pub) => { // "Windows 0.1.182 and Android 2.19", "a later Windows version"
  const parts = need.split(' and ');
  return parts.length > 0 && parts.every((p) => {
    if (/^a later (?:(?:Windows|Android|Beebo Auto) version|server update)$/.test(p)) return true;
    const m = /^(Windows|Android|Beebo Auto) (\d+(?:\.\d+)+)$/.exec(p);
    return !!m && compare(m[2], { Windows: pub.windows, Android: pub.android, 'Beebo Auto': pub.auto }[m[1]]) > 0;
  });
};

// Everything that must be right in site-data/open-items.json. Returns the list of what is wrong.
export function openItemProblems(items, status) {
  const out = [], names = new Set(status.features.map((f) => f.name)), seen = new Set(), pub = items.publicVersions || {};
  if (!STAMP.test(items.updatedEastern || '')) out.push('updatedEastern must be a date and time in Eastern');
  for (const k of ['windows', 'android', 'auto']) if (!/^\d+(?:\.\d+)+$/.test(pub[k] || '')) out.push(`publicVersions.${k} is missing`);
  if (out.length) return out;
  for (const f of items.features || []) {
    if (!names.has(f.name)) out.push(`${f.name}: no such feature on the site`);
    if (seen.has(f.name)) out.push(`${f.name}: listed twice`);
    seen.add(f.name);
    if (typeof f.sorted !== 'boolean') out.push(`${f.name}: sorted must be true or false`);
    for (const g of OPEN) {
      if (!Array.isArray(f[g])) { out.push(`${f.name}: group ${g} is missing`); continue; }
      for (const i of f[g]) {
        const at = `${f.name}, ${g}`;
        if (!String(i.check || '').trim()) out.push(`${at}: an item has no check`);
        if (!Array.isArray(i.on) || !i.on.length || i.on.some((p) => !PLACES.includes(p))) out.push(`${at}: say where the check is done (${PLACES.join(', ')})`);
        for (const w of wordingProblems(String(i.check))) out.push(`${at}: "${i.check}" shows ${w}`);
        if (g === 'waitingForBuild' ? !i.needs || !isLater(i.needs, pub) : i.needs !== undefined) out.push(`${at}: "${i.check}" ${g === 'waitingForBuild' ? 'must name a version that is not public yet' : 'must not wait for a version'}`);
        if (i.privatePass !== undefined && (g !== 'waitingForBuild' || !/^\d+ of \d+$/.test(i.privatePass))) out.push(`${at}: privatePass is "n of n" and only for an item that waits for a build`);
      }
    }
  }
  return out;
}

export function publicVersions(historyHtml) {
  const set = new Set();
  for (const [, title] of historyHtml.matchAll(/<h[23][^>]*>((?:Windows|Android|Beebo Auto) \d[^<]*?)\s*</g)) set.add(title.trim());
  return set;
}
const versionName = (build) => /^Server update /.test(build) ? 'Our server' : /^Website commit /.test(build) ? 'Our website'
  : /^\d+\.\d+\.\d+$/.test(build) ? 'Windows ' + build : `${Number(build.split('.')[0]) >= 2 || Number(build.split('/')[1]) > 100 ? 'Android' : 'Beebo Auto'} ${buildLabel(build)}`;

// Splits the passed checks of a feature: verified on a public version, or passed without proof of that.
export function verifiedFor(feature, isPublic) {
  const groups = new Map(); let privateBuild = 0, unrecorded = 0;
  for (const c of (feature.listedChecks || []).filter((x) => x.result === 'Pass')) {
    if (!progress.isRecordedBuild(c.build) || !DATE.test(c.date || '')) { unrecorded++; continue; }
    const name = versionName(c.build);
    if (!/^Our /.test(name) && !isPublic(name)) { privateBuild++; continue; }
    const key = name + '|' + c.date;
    groups.set(key, { version: name, date: c.date, count: (groups.get(key)?.count || 0) + 1 });
  }
  const list = [...groups.values()].sort((a, b) => Date.parse(b.date) - Date.parse(a.date) || compare(b.version.replace(/[^\d.]*([\d.]*).*/, '$1'), a.version.replace(/[^\d.]*([\d.]*).*/, '$1')));
  return { count: list.reduce((n, g) => n + g.count, 0), list, privateBuild, unrecorded };
}

export function openItemsData({ status, items, directory, history, scoreStages = {} }) {
  const bad = openItemProblems(items, status);
  if (bad.length) throw new Error('site-data/open-items.json:\n' + bad.join('\n'));
  const known = publicVersions(history), byName = new Map(items.features.map((f) => [f.name, f]));
  const ids = new Map(directory.features.map((e) => [e.name, e.id]));
  const rows = status.features.map((f) => ({
    name: f.name, id: ids.get(f.name), score: progress.isExcluded(f) ? null : f.percentComplete, off: progress.isExcluded(f) ? f.scoreExcluded.label : '',
    progression: scoreProgression(f, status, scoreStages),
    open: byName.get(f.name) || null, sorted: byName.get(f.name)?.sorted === true, record: f.openIssues || 0,
    allPassed: (f.listedChecks || []).length > 0 && f.listedChecks.every((c) => c.result === 'Pass'),
    verified: verifiedFor(f, (v) => known.has(v)),
  }));
  const total = (key) => rows.filter((r) => r.sorted).reduce((n, r) => n + (key === 'verified' ? r.verified.count : r.open[key].length), 0);
  return { updated: items.updatedEastern, pub: items.publicVersions, rows, totals: Object.fromEntries(GROUPS.map(([k]) => [k, total(k)])) };
}

const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const verifiedList = (r) => {
  const v = r.verified, notes = [];
  if (v.privateBuild) notes.push(`${plural(v.privateBuild, 'more check')} passed on a private test build. ${v.privateBuild === 1 ? 'It is' : 'They are'} not counted here.`);
  if (v.unrecorded) notes.push(`${plural(v.unrecorded, 'more check')} passed without a recorded version. ${v.unrecorded === 1 ? 'It is' : 'They are'} not counted here.`);
  const link = r.id && v.count ? `<p class="os-sub"><a href="${r.allPassed ? '#works-' : '/release-evidence.html#'}${esc(r.id)}">Read these checks</a></p>` : '';
  return (v.list.length ? `<ul>${v.list.map((g) => `<li>${esc(g.version)}, ${esc(g.date)}: ${plural(g.count, 'check')}</li>`).join('')}</ul>` : '<p class="os-sub">No listed check has passed on a public version yet.</p>') +
    notes.map((n) => `<p class="os-sub">${esc(n)}</p>`).join('') + link;
};
const itemList = (list) => list.length ? `<ul>${list.map((i) => `<li>${esc(i.check)}<span class="os-sub">${esc(i.on.join(', '))}${i.needs ? ` &middot; waits for ${esc(i.needs)}` : ''}${i.privatePass ? ` &middot; passed on a private test build, ${esc(i.privatePass)}` : ''}</span></li>`).join('')}</ul>` : '';
const box = (key, label, count, body) => `<div class="os-group os-${key}"><h4><span class="os-n">${count}</span> ${label}</h4>${body}</div>`;
const scoreText = (r) => r.off ? `Not in the score: ${esc(r.off).toLowerCase()}` : `Score ${r.score}%` + (r.progression ? '<br>' + scoreProgressionMarkup(r.progression) : '');
const recordLink = (r) => `<p class="os-sub"><a href="/release-evidence.html#${esc(r.id)}">Full record${r.record ? `, with ${plural(r.record, 'known point')}, small ones included` : ''}</a></p>`;

function card(r) {
  return `<article class="panel os-card" id="stands-${esc(r.id)}"><div class="os-head"><h3>${esc(r.name)}</h3><p class="os-score">${scoreText(r)}</p></div><div class="os-groups">` +
    GROUPS.map(([key, label]) => key === 'verified' ? box(key, label, r.verified.count, verifiedList(r)) : box(key, label, r.open[key].length, itemList(r.open[key]))).join('') +
    `</div>${recordLink(r)}</article>`;
}
function smallCard(r) {
  const some = r.open ? GROUPS.slice(0, 3).filter(([k]) => r.open[k].length).map(([k, label]) => box(k, label, r.open[k].length, itemList(r.open[k]))).join('') : '';
  return `<li id="stands-${esc(r.id)}"><h3>${esc(r.name)}</h3><p class="os-sub">${scoreText(r)}</p><div class="os-groups">${some}` +
    `<div class="os-group os-unsorted"><h4>Not sorted yet</h4><p class="os-sub">${some ? 'Other open' : 'Open'} points of this feature are not in these groups yet.</p></div>` +
    `${box('verified', GROUPS[3][1], r.verified.count, verifiedList(r))}</div>${recordLink(r)}</li>`;
}

export function openItemsMarkup(d) {
  const sorted = d.rows.filter((r) => r.sorted), rest = d.rows.filter((r) => !r.sorted);
  return START + `<section class="shell section os" id="open-items" aria-labelledby="open-items-title"><div class="section-heading"><div><p class="eyebrow">What is still open</p><h2 id="open-items-title">Where each feature stands</h2></div></div>` +
    `<p>Every item is in one of four groups. In the first three, each line is the check that must still pass before we call it done.</p>` +
    `<dl class="os-legend">${GROUPS.map(([key, label, what]) => `<div class="os-${key}"><dt><span class="os-n">${d.totals[key]}</span> ${label}</dt><dd>${what}</dd></div>`).join('')}</dl>` +
    `<p class="small">The totals are for the ${sorted.length} features sorted so far. Updated ${esc(d.updated)}. Public versions at that time: Windows ${esc(d.pub.windows)}, Android ${esc(d.pub.android)} and Beebo Auto ${esc(d.pub.auto)}. A check that passed on an older public version stays listed with that version. A pass on a private test build is never counted as verified. Scores are worked out separately; a newly found fault here can lower a score at the next update.</p>` +
    `<p><a class="text-link" href="#works-full">Go to the features where every listed check has passed <span aria-hidden="true">&darr;</span></a></p>\n` +
    sorted.map(card).join('\n') +
    `\n<details class="panel os-rest"><summary>The other ${rest.length} features</summary><p>The open points of these features are not sorted into the groups yet. That does not mean there are none.</p><ul class="os-list">\n${rest.map(smallCard).join('\n')}\n</ul></details></section>` + END;
}

const readJson = (root, file) => JSON.parse(readFileSync(join(root, file), 'utf8'));
export const loadOpenItems = (root = here) => ({
  scoreStages: loadScoreProgression(root),
  status: readJson(root, 'testing-status.json'), items: readJson(root, 'site-data/open-items.json'),
  directory: readJson(root, 'site-data/feature-directory.json'), history: readFileSync(join(root, 'release-history.html'), 'utf8'),
});
export function syncOpenItems(root = here, check = false) {
  const path = join(root, PAGE), before = readFileSync(path, 'utf8'), lf = before.replace(/\r\n/g, '\n');
  const i = lf.indexOf(START), j = lf.indexOf(END);
  if (i < 0 || j < i) throw new Error(`${PAGE} needs ${START} ... ${END} markers`);
  const next = lf.slice(0, i) + openItemsMarkup(openItemsData(loadOpenItems(root))) + lf.slice(j + END.length);
  if (next === lf) return true;
  if (check) return false;
  writeFileSync(path, before.includes('\r\n') ? next.replace(/\n/g, '\r\n') : next);
  return true;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (!syncOpenItems(here, process.argv.includes('--check'))) { console.error(`${PAGE} is out of date: run node tools/open-items.mjs`); process.exit(1); }
  console.log('Open items by feature: up to date.');
}
