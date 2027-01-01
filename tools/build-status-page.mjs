#!/usr/bin/env node
// Rebuilds the generated parts of release-evidence.html from testing-status.json, so the JSON is the
// one source of truth: the "Site last updated" stamp, the per-feature progress tables (bars, ticks,
// averages), the description dates and the JSON-LD list.
//
// TEMPORARY testing-phase feature: when testing-status.json has "showChangeMarkers": true, features
// that carry changedEastern / previousPercent / changeNote are drawn with an "Updated" design.
// To switch the markers off, set "showChangeMarkers": false (or delete the key) and re-run this script.
// Missing optional fields never break the page.
//
// The hero block ("Current record", Builds, Last tested, "Newer:") and the newest history entries
// ("historyNew" in the JSON) are generated too. Builds are READ from desktop-version.json and
// downloads/app-build.json, so after each release only the "hero" text and "historyNew" need a look.
// Usage: node tools/build-status-page.mjs        (writes release-evidence.html)
//        node tools/build-status-page.mjs --check (exit 1 if the page is out of date)
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const P = require('../site-data/progress-score.js');
import { platformProgressHtml, platformMatrixHtml } from './platform-sections.mjs';
import { checklistMarkup, checklistSummary, listedBuildLabel, listedScore, listedIssue, pointsMarkup, smallIssuesMarkup } from './checklist-scores.mjs';
import { featureId, activityDirectoryMarkup } from './feature-directory.mjs';
import { readinessAuditMarkup, validateReadinessAudit } from './readiness-audit.mjs';
import { renderCards, compactEvidenceLayout, codeEstimate, renderRecentEvidence, knownIssueWording } from './feature-work-snapshot.mjs';
import { join, dirname } from 'node:path';
import { loadAiTested, validateAiTested, aiTestedBlock, needsDeviceSection } from './ai-tested.mjs';
import { fileURLToPath } from 'node:url';
import { loadScoreProgression, scoreProgression, scoreProgressionMarkup } from './score-progression.mjs';
import { syncWhatWorksPage } from './what-works.mjs';
import { syncOpenItems } from './open-items.mjs';
import { closeoutMarkup } from './feature-closeout.mjs';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const J = JSON.parse(readFileSync(join(root, 'testing-status.json'), 'utf8'));
const scoreStages = loadScoreProgression(root);
const stageMarkup = f => scoreProgressionMarkup(scoreProgression(f, J, scoreStages));
const checklist = JSON.parse(readFileSync(join(root, 'site-data/checklist-scores.json'), 'utf8'));
const checklistScore = checklistSummary(checklist);
const workSnapshot = JSON.parse(readFileSync(join(root, 'site-data/feature-work-snapshot.json'), 'utf8'));
const problems = P.problems(J); if (problems.length) throw Error(problems.join('\n'));
validateReadinessAudit(J);
const AIT = loadAiTested(root);
validateAiTested(J, AIT);
const pagePath = join(root, 'release-evidence.html');
let html = readFileSync(pagePath, 'utf8');
const crlf = html.includes('\r\n');
html = html.replace(/\r\n/g, '\n');

const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const markers = J.showChangeMarkers === true;
const CH = ['Built', 'Automated tests', 'Emulator', 'Real device', 'Real-world check'];
const SHORT = { 'Built': 'Built', 'Automated tests': 'Tests', 'Emulator': 'Emulator', 'Real device': 'Device', 'Real-world check': 'Real-world' };
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// "Oct 6, 2026, 9:30 PM Eastern" -> ISO with an Eastern offset (approximate DST window; display text is the source).
function iso(stamp) {
  const m = /^([A-Z][a-z]{2}) (\d{1,2}), (\d{4}), (\d{1,2}):(\d{2}) (AM|PM)/.exec(stamp || '');
  if (!m) return null;
  const mo = MON.indexOf(m[1]); if (mo < 0) return null;
  let h = Number(m[4]) % 12 + (m[6] === 'PM' ? 12 : 0);
  const d = Number(m[2]);
  const dst = (mo > 2 && mo < 10) || (mo === 2 && d >= 8) || (mo === 10 && d <= 1);
  const p = n => String(n).padStart(2, '0');
  return `${m[3]}-${p(mo + 1)}-${p(d)}T${p(h)}:${m[5]}:00${dst ? '-04:00' : '-05:00'}`;
}
// OWNER RULE (Nick, Oct 13, 2026): every "updated" stamp shows the DATE AND TIME in Eastern, e.g. "Oct 13, 2026, 2:00 PM Eastern".
// The author writes the real time into testing-status.json when the content changes; this script only formats what is stored,
// so --check never depends on the clock. A stamp with a date but no time stops the build.
const STAMP_RE = /^[A-Z][a-z]{2} \d{1,2}, \d{4}, \d{1,2}:\d{2} (AM|PM) Eastern$/;
const ISO_FULL_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?[+-]\d{2}:\d{2}$/;
const stampProblems = [];
function requireStamp(label, v) { if (v !== undefined && v !== null && !STAMP_RE.test(String(v))) stampProblems.push(`${label}: ${JSON.stringify(v)} needs a date AND time, like "Oct 13, 2026, 2:00 PM Eastern"`); }
function requireIso(label, v) { if (v !== undefined && v !== null && !ISO_FULL_RE.test(String(v))) stampProblems.push(`${label}: ${JSON.stringify(v)} needs a full ISO timestamp with the Eastern offset, like "2026-10-13T14:00:00-04:00"`); }
function checkStamps(Jd) {
  for (const key of ['updatedEastern', 'countedThroughEastern']) requireStamp('checklist.' + key, checklist[key] || '');
  requireStamp('updatedEastern', Jd.updatedEastern);
  requireStamp('verifiedResults.updatedEastern', Jd.verifiedResults?.updatedEastern || '');
  requireStamp('previousUpdatedEastern', Jd.previousUpdatedEastern);
  requireIso('updated', Jd.updated);
  requireStamp('fullProgress.updatedEastern', Jd.fullProgress?.updatedEastern);
  if (Jd.hero) { requireStamp('hero.lastTested', Jd.hero.lastTested); requireIso('hero.lastTestedIso', Jd.hero.lastTestedIso); }
  for (const f of Jd.features || []) {
    requireStamp(`features[${f.name}].changedEastern`, f.changedEastern);
    for (const h of f.changeHistory || []) requireStamp(`features[${f.name}].changeHistory.changedEastern`, h.changedEastern);
  }
  if (stampProblems.length) { console.error('testing-status.json has stamps without a time:\n  ' + stampProblems.join('\n  ')); process.exit(1); }
}
checkStamps(J);
const shortDate = stamp => { const m = /^([A-Z][a-z]{2} \d{1,2}, \d{4})/.exec(stamp || ''); return m ? m[1] : ''; };
const tier = (p, f) => { const t=P.tierFor(p,J.scoring); const l=f ? P.stepLabel(f,J.scoring) : P.labelFor(p,J.scoring); return [t.id, l && (l.id === 'emulator' || l.id === 'real-device' || l.id === 'points') ? l.text : t.label]; };
const SCORED = Object.keys(J.scoring.weights);
// A feature is "updated in this update" only when it changed after the page's previous update
// (changedEastern later than previousUpdatedEastern), or when it carries "updatedThisRun": true.
// Older changes keep their dated note as quiet history, without the tag or highlight.
const ts = stamp => { const i = iso(stamp); return i ? Date.parse(i) : NaN; };
const isChanged = f => {
  if (!markers) return false;
  if (f.updatedThisRun === true) return true;
  if (!f.changedEastern) return false;
  const prev = ts(J.previousUpdatedEastern);
  if (Number.isNaN(prev)) return true;
  return ts(f.changedEastern) > prev;
};

const KINDS = [
  ['CODE', '&#128736;&#65039;', 'Build or fix (we can do this)', 'code'],
  ['DEVICE', '&#128241;', 'Test on a real device', 'device'],
  ['NICK', '&#129489;', 'Needs Nick', 'nick'],
  ['BLOCKED', '&#128679;', 'Blocked', 'blocked'],
];
// Expandable "what 100% means and what is left" box (native details/summary, no script).
function road(f) {
  const r = f.roadTo100;
  if (!r) return '';
  let h = `<div class="road"><p class="road-title">What 100% means and what is left</p><div class="road-body"><p class="road-means"><strong>What 100% means:</strong> ${esc(r.means)}</p>`;
  if ((r.done || []).length) h += `<p class="road-h">Done so far</p><ul class="road-done">${r.done.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;
  const rem = r.remaining || [];
  h += '<p class="road-h">Still to do</p>';
  if (!rem.length) h += '<p>Nothing listed.</p>';
  for (const [k, icon, label, cls] of KINDS) {
    const items = rem.filter(x => x.kind === k);
    if (items.length) h += `<div class="road-group road-${cls}"><p class="road-label"><span aria-hidden="true">${icon}</span> ${label}</p><ul>${items.map(x => `<li>${esc(x.text)}</li>`).join('')}</ul></div>`;
  }
  if ((f.changeHistory || []).length) h += `<p class="road-h">Earlier updates</p><ul class="road-hist">${f.changeHistory.map(x => `<li><time>${esc(x.changedEastern)}</time> &mdash; ${esc(x.changeNote)}</li>`).join('')}</ul>`;
  for (const [key,title] of [['ownerTests','Nick’s own observations'],['deviceTests','Device test records']]) {
    if ((f[key] || []).length) h += '<h4>'+title+'</h4>'+f[key].map(r => '<details class="dated-record"><summary>'+esc(r.result)+' — '+esc(r.date)+'</summary><p>'+esc(r.evidence || r.did)+'</p><p>'+esc(r.device)+' '+esc(r.build || '')+'</p>'+(r.notes ? '<p>'+esc(r.notes)+'</p>' : '')+'<p>Ticks added: '+esc((r.ticks || []).join(', ') || 'none')+'</p></details>').join('');
  }
  return h + '</div></div>';
}

// "Last tested" is stored as dated entries joined with "; earlier: ", newest first. The table cell shows only a short summary
// derived from the first (newest) entry; the full, unshortened text is printed once in the notes row below (see testHistory()).
const ENTRY_SEP = '; earlier: ';
const WHEN_RE = /^[A-Z][a-z]{2} \d{1,2}(?:, \d{4}| to [A-Z][a-z]{2} \d{1,2}, \d{4})/;
const DATE_AHEAD_RE = /^[A-Z][a-z]{2} \d{1,2}(?:,| to )/;
const RESULT_RE = /\b(PASS|FAIL|PARTIAL|PARTLY|passed|failed)\b/;
const HEADLINE_CAP = 140;
// Split the stored text into its dated entries: at every "; earlier: ", and at "; " followed by a date when that "; " is not inside brackets.
// Nothing is dropped or reworded: the entries joined back with their separators are the stored text.
function splitHistory(s) {
  s = String(s ?? '');
  const out = []; let depth = 0, start = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '(') depth++;
    else if (c === ')') depth = Math.max(0, depth - 1);
    else if (c === ';' && s[i + 1] === ' ') {
      const rest = s.slice(i + 2);
      if (rest.startsWith(ENTRY_SEP.slice(2))) { out.push(s.slice(start, i)); start = i + ENTRY_SEP.length; i = start - 1; }
      else if (depth === 0 && DATE_AHEAD_RE.test(rest)) { out.push(s.slice(start, i)); start = i + 2; i = start - 1; }
    }
  }
  out.push(s.slice(start));
  return out.map(x => x.trim()).filter(Boolean);
}
// If the text is wrapped in one pair of parentheses (optionally followed by a full stop), return the inside.
function unwrapParens(t) {
  if (t[0] !== '(') return t;
  let depth = 0;
  for (let i = 0; i < t.length; i++) {
    if (t[i] === '(') depth++;
    else if (t[i] === ')' && --depth === 0) return /^[.\s]*$/.test(t.slice(i + 1)) ? t.slice(1, i).trim() : t;
  }
  return t;
}
// Cut at a word boundary with an ellipsis. A clear result phrase (PASS, FAIL, passed, failed) is kept when it ends within 220 characters.
function clipHeadline(s) {
  if (s.length <= HEADLINE_CAP) return s;
  const r = RESULT_RE.exec(s), rEnd = r ? r.index + r[0].length : 0;
  let cut;
  if (r && rEnd > HEADLINE_CAP && rEnd <= 220) cut = s.slice(0, rEnd);
  else cut = s.slice(0, HEADLINE_CAP).replace(/\s+\S*$/, '');
  cut = cut.replace(/[\s,;:.–—-]+$/, '');
  if (cut[0] === '(' && !cut.includes(')')) cut = cut.slice(1); // a clipped opening bracket would be left unbalanced
  return cut + '…';
}
function lastTestedCell(f) {
  const entries = splitHistory(f.lastTested);
  if (!entries.length) return '<td class="lt-cell"></td>';
  const first = entries[0];
  let when = '', head = first;
  if (WHEN_RE.test(first)) {
    const k = first.indexOf(' (');
    if (k >= 0) { when = first.slice(0, k); head = first.slice(k + 1); } else { when = first; head = ''; }
  }
  head = clipHeadline(unwrapParens(head.trim()));
  const dated = entries.filter(e => WHEN_RE.test(e)).length;
  return '<td class="lt-cell">' + (when ? `<span class="lt-when">${esc(when)}</span>` : '') + (head ? `<span class="lt-head">${esc(head)}</span>` : '') +
    (dated ? `<span class="lt-count">${dated} dated record${dated === 1 ? '' : 's'}</span>` : '') + '</td>';
}
// The full text of the row, once, below the row: every dated entry (newest first), then what is left, the record limit, open issues, and the
// longer notes (what changed, what 100% means, owner observations, device test records).
// Listed checks (Nick, Dec 8, 2026): the checks behind the 100% rule, each with its newest result, and for a pass its build and date.
function listedChecksBlock(f) {
  const list = f.listedChecks || [];
  if (!list.length) return '<div class="th-sec listed-checks"><h4 class="th-h">Listed checks</h4><p>' + listedScore(f, J.scoring) + ' No checks are listed for this feature yet.</p></div>';
  const pass = list.filter(c => c.result === 'Pass').length;
  const words = { Pass: 'Pass', Fail: 'Failed, still open', Blocked: 'Not run: blocked', Pending: 'No conclusive result' };
  const items = list.map(c => '<li>' + (c.result === 'Pass' ? '<strong>Pass</strong>' : esc(words[c.result] || c.result)) + ' &mdash; ' + esc(c.name) + (c.build && c.date ? ' <span class="lc-when">(' + esc(listedBuildLabel(c.build)) + ', ' + esc(c.date) + ')</span>' : c.date ? ' <span class="lc-when">(' + esc(c.date) + ')</span>' : '') + listedIssue(f, c, esc) + '</li>').join('');
  return '<div class="th-sec listed-checks"><h4 class="th-h">Listed checks (' + pass + ' of ' + list.length + ' passed)</h4><p>' + listedScore(f, J.scoring) + ' The build is the app version that was tested, which can be a test build that is not public yet.</p><ul class="lc-list">' + items + '</ul></div>';
}
function testHistory(f, note) {
  const entries = splitHistory(f.lastTested);
  const n = Number(f.openIssues) || 0;
  let h = renderRecentEvidence(f, workSnapshot.features.find(r=>r.name===f.name)?.tests.automated);
  if (entries.length) h += `<div class="th-sec"><h4 class="th-h">Test history, newest first</h4><ol class="th-list">${entries.map(e => `<li>${esc(e)}</li>`).join('')}</ol></div>`;
  h += listedChecksBlock(f);
  if (f.leftToReach100) h += `<div class="th-sec feature-left"><h4 class="th-h">Left to reach 100%</h4><p>${esc(f.leftToReach100)}</p></div>`;
  if (f.scoreNote) h += `<div class="th-sec score-note"><h4 class="th-h">Record limit</h4><p>${esc(f.scoreNote)}</p></div>`;
  if (n > 0) h += `<div class="th-sec"><h4 class="th-h">${!P.breakingIssues(f) ? 'Small issues recorded' : 'Open issues recorded'}</h4>${P.breakingIssues(f) ? `<p>${P.smallIssues(f).length ? knownIssueWording(f) : `${n} open issue${n === 1 ? '' : 's'}`} recorded for this feature.</p>` : ''}${smallIssuesMarkup(f, esc, 'h5')}</div>`;
  if (note || f.roadTo100) h += `<div class="th-sec">${note}${road(f)}</div>`;
  return `<details class="feature-details test-history"><summary>Test history and notes (${entries.length})</summary><div class="feature-details-body">${h}</div></details>`;
}


function row(f) {
  const [t, label] = tier(f.percentComplete, f);
  const checks = f.checks || {};
  const aria = CH.map(k => `${k} ${checks[k] ? 'passed' : 'not yet'}`).join(', ');
  const chips = CH.map(k => `<span class="chk ${checks[k] ? 'ok' : 'no'}" title="${k}: ${checks[k] ? 'passed' : 'not yet'}" aria-hidden="true"><b>${SHORT[k]}</b>${checks[k] ? '✓' : '–'}</span>`).join('');
  const ch = isChanged(f);
  const prev = ch && Number.isFinite(f.previousPercent) ? f.previousPercent : null;
  let delta = '', prevTick = '', note = '', badge = '';
  const changeNote = f.changeNote;
  if (ch) {
    badge = '<span class="upd-badge">Updated</span>';
    if (f.previousPercent === null) delta = '<span class="upd-delta">New row</span>';
    else if (prev !== null && prev !== f.percentComplete) delta = `<span class="upd-delta">was ${prev}% &rarr; now ${f.percentComplete}%</span>`;
    else delta = `<span class="upd-delta">details updated (still ${f.percentComplete}%)</span>`;
    if (prev !== null && prev !== f.percentComplete) prevTick = `<b class="bar-prev" style="left:${prev}%" title="Previous: ${prev}%"></b>`;
    const dt = iso(f.changedEastern);
    note = `<p class="upd-note">${badge} <time${dt ? ` datetime="${dt}"` : ''}>${esc(f.changedEastern)}</time>${f.changeNote ? `<br>${esc(changeNote)}` : ''}</p>`;
  } else if (markers && f.changedEastern) {
    const dt = iso(f.changedEastern);
    note = `<p class="upd-note upd-old">Earlier update: <time${dt ? ` datetime="${dt}"` : ''}>${esc(f.changedEastern)}</time>${f.changeNote ? ` &mdash; ${esc(changeNote)}` : ''}</p>`;
  }
  const id = esc(featureId(f));
  return `<tr id="${id}" class="feat tier-${t}${f.percentComplete === 99 ? ' is-99' : f.percentComplete === 100 ? ' is-100' : ''}${ch ? ' is-updated' : ''}"><th id="${id}-name" scope="row">${esc(f.name)}${ch ? `<br>${badge}` : ''}</th><td>${esc(f.status)}</td>` +
    `<td class="done-cell">${P.isNotTested(f) ? '<strong>Not tested</strong>' : `<strong>${f.percentComplete}%</strong> <span class="tier-tag tier-${t}">${label}</span>`}${P.isExcluded(f) ? ` <span class="tier-tag not-counted-tag" title="${esc(f.scoreExcluded.note)}">Not counted${P.isNotTested(f) ? '' : `: ${esc(f.scoreExcluded.label)}`}</span>` : ''}${P.nextUpdateTag(f, J.scoring) ? ` <span class="tier-tag next-update-tag" title="${esc(f.nextUpdate.evidence)} (${esc(f.nextUpdate.date)}). This tag does not change the percentage.">${esc(P.nextUpdateTag(f, J.scoring))}</span>` : ''}${delta ? `<br>${delta}` : ''}` +
    (P.isNotTested(f) ? '' : `<span class="bar" aria-hidden="true"><i style="width:${f.percentComplete}%"></i>${prevTick}</span>`) + stageMarkup(f) + '</td>' +
    `<td class="chk-cell" aria-label="${aria}">${chips}</td>${lastTestedCell(f)}</tr>` +
    `<tr class="feature-notes"><td colspan="5" headers="${id}-name"><div class="feature-notes-content"><p class="feature-left-short"><strong>Left to reach 100%:</strong> ${esc(leftLine(f))}</p>${f.plannedLater ? `<p class="planned-later"><strong>Planned for later, not working today:</strong> ${esc(f.plannedLater)}</p>` : ''}${pointsMarkup(f, J.scoring, esc)}${closeoutMarkup(f, esc)}${testHistory(f, note)}</div></td></tr>`;
}

const features = J.features || [];
const groups = [...new Set(features.map(f => f.group))];
// Retired, switched-off, not-ready and not-submitted rows (scoreExcluded) stay listed but are never counted in an average (Nick, Dec 11 and Dec 13, 2026).
const scoredOf = a => a.filter(f => !P.isExcluded(f));
const avg = a => { const l = scoredOf(a); return l.length ? Math.round(l.reduce((s, f) => s + f.percentComplete, 0) / l.length) : 0; };
const notOffered = features.filter(f => P.isExcluded(f));
const notOfferedNote = notOffered.length ? `<aside class="not-offered-note" id="retired-or-not-offered" aria-labelledby="not-offered-title"><h3 id="not-offered-title">Listed but not counted in the scores</h3><p>${notOffered.length === 1 ? 'This row is' : `These ${notOffered.length} rows are`} listed so nothing is hidden. None of this is offered as a finished feature: it is retired, switched off, not ready, not submitted or not tested. “Not tested” means we have no such machine here yet. Nick decided on Dec 11 and Dec 13, 2026 to leave ${notOffered.length === 1 ? 'it' : 'them'} out of every group average and the overall average. The averages count ${scoredOf(features).length} of the ${features.length} features.</p><ul>${notOffered.map(f => `<li><strong>${esc(f.name)}</strong> &mdash; ${esc(f.scoreExcluded.label)}. Status on its row: ${esc(f.status)}; ${P.isNotTested(f) ? 'it shows no percentage' : `the row itself reads ${f.percentComplete}%`}. ${esc(f.scoreExcluded.note)}</li>`).join('')}</ul></aside>` : '';
const overall = Number.isFinite(J.overallAveragePercent) ? J.overallAveragePercent : avg(features);
const kindTotals = Object.fromEntries(['CODE', 'DEVICE', 'NICK', 'BLOCKED'].map(k => [k, features.reduce((n, f) => n + (f.roadTo100?.remaining || []).filter(x => x.kind === k).length, 0)]));
const withRoad = features.filter(f => f.roadTo100).length;
const changedCount = features.filter(isChanged).length;
const upd = J.updatedEastern || '';
const THEAD = '<thead><tr><th scope="col">Feature</th><th scope="col">Status</th><th scope="col" aria-label="Progress">Done</th><th scope="col">Checks<span class="feature-check-legend"> (Built / Automated tests / Real device / Real-world check)</span></th><th scope="col">Last tested</th></tr></thead>';

// Website checks whose proof names no website commit: counted from the checklist, never typed.
function unknownWebsiteBuilds() {
  const found = checklist.platforms.flatMap(p => p.features.flatMap(g => g.checks.filter(c => c.build === 'Website build unknown').map(c => ({ ...c, game: /^Website games/.test(g.name) }))));
  if (!found.length) return 'Website checks name the website commit that was live.';
  const n = game => found.filter(c => c.game === game).length;
  const count = (k, what) => k ? `${k} ${what}${k === 1 ? '' : 's'}` : '';
  return `The website build is unknown for ${[count(n(true), 'game check'), count(n(false), 'website check')].filter(Boolean).join(' and ')} of ${[...new Set(found.map(c => c.date))].join(' and ')}.`;
}
// How many features the scores count, and how many are listed but not counted: shown open, right under the heading.
const countLine = notOffered.length ? `<p class="feature-count-line"><strong>${scoredOf(features).length} of the ${features.length} features are counted in the scores. ${notOffered.length} ${notOffered.length === 1 ? 'is' : 'are'} listed but not counted</strong>, because ${notOffered.length === 1 ? 'it is' : 'they are'} retired, switched off, not ready, not submitted or not tested. <a href="#retired-or-not-offered">See which ones</a>.${J.countNote ? ` ${esc(J.countNote)}` : ''}</p>\n` : '';
function latestResults(report) {
  const groups = report.groups.map(group => {
    if (!group.items.length || !group.title || !group.line) throw new Error('Incomplete result group');
    const rows = group.items.map(({title, when, result, limit}) => {
      if (![title, when, result, limit].every(v => typeof v === 'string' && v.trim())) {
        throw new Error('Each test result needs a title, date, observation and limit');
      }
      return `<li><h3>${esc(title)}</h3><small>${esc(when)}</small><p>${esc(result)}</p><p class="result-limit">${esc(limit)}</p></li>`;
    });
    return `<details><summary><strong>${esc(group.title)}</strong><span>${esc(group.line)}</span></summary><ul>${rows.join('\n')}</ul></details>`;
  });
  return `<div id="latest-results">
<span class="evidence-kicker">Test results · <time datetime="${iso(report.updatedEastern)}">${esc(report.updatedEastern)}</time></span>
<h2 id="results-title">${esc(report.headline)}</h2>
<p>${esc(report.summary)}</p>
${groups.join('\n')}
<p class="results-note">These results cover the checks described above. The <a href="#score-snapshot">earlier scores</a> include passes on older versions. We’ll only mark a feature complete after checking every listed use on the current build and resolving all known issues.</p>
</div>`;
}
let sec = `<section class="evidence-section" id="features" aria-labelledby="results-title features-title">
<span class="evidence-kicker" id="score-snapshot">Weighted snapshot${upd ? ` · ${esc(upd)}` : ''}</span><h2 id="features-title">Readiness scores for all ${features.length} features</h2>
<p><a href="#checklist-scores">See the latest test checklist scores and dated pass records.</a></p>
<p><strong>How the percentage works.</strong> ${esc(J.scoring.rule)} Rows show pass dates and build labels where recorded. ${unknownWebsiteBuilds()} The browser and download versions do not identify the deployed website.</p>
`;
if (markers) {
  sec += `<p class="upd-summary"><span class="upd-badge">Updated</span> <strong>${changedCount} of ${features.length} features changed since the previous update${J.previousUpdatedEastern ? ` (${esc(J.previousUpdatedEastern)})` : ''}.</strong> Highlighted rows (only those changed in this latest update) show the old and new percentage (the small mark on the bar is the old position), what changed in one sentence, and the date and time in Eastern. Older changes stay in each row&rsquo;s notes as &ldquo;Earlier update&rdquo; notes. This temporary marker is shown while testing is under way.</p>\n`;
}
if (withRoad) {
  const t = kindTotals;
  sec += `<aside class="road-intro" aria-labelledby="road-intro-title"><h3 id="road-intro-title">How to read the &ldquo;Left to reach 100%&rdquo; column</h3><p><strong>A full score applies only to the listed checks and requires that nothing important is broken. Small open issues stay listed on the row.</strong> Each row has a one-line summary and an expandable box, &ldquo;What 100% means and what is left&rdquo;, with what is already done and what is still to do. The remaining work comes in four kinds:</p><ul class="road-kinds"><li class="road-code"><span aria-hidden="true">${KINDS[0][1]}</span> <strong>Build or fix (we can do this):</strong> code or tests that a developer or AI helper can write.</li><li class="road-device"><span aria-hidden="true">${KINDS[1][1]}</span> <strong>Test on a real device:</strong> needs a real phone, PC, TV or car; a computer test cannot replace it.</li><li class="road-nick"><span aria-hidden="true">${KINDS[2][1]}</span> <strong>Needs Nick:</strong> his decision, an account, money or a legal question.</li><li class="road-blocked"><span aria-hidden="true">${KINDS[3][1]}</span> <strong>Blocked:</strong> waiting on something else, such as a careful security review or a decision.</li></ul><p class="road-totals"><strong>Remaining items across all ${withRoad} features:</strong> ${t.CODE} to build or fix, ${t.DEVICE} real-device tests, ${t.NICK} for Nick, ${t.BLOCKED} blocked.</p></aside>\n`;
}
// Tier boundaries, names and colours all come from J.scoring.tiers (the same list progress-score.js uses for the row colours).
// Each key chip is a real button; its feature list is generated here with the same P.tierFor() as every row, so the numbers can never drift.
const tierShort = t => String(t.label).split(':')[0];
const tierMembers = t => features.filter(f => P.tierFor(f.percentComplete, J.scoring).id === t.id).sort((a, b) => b.percentComplete - a.percentComplete);
// ONE set of controls: an "All features" chip plus one chip per tier (same order as the key: 100, 99, 90 to 98, 80 to 89, 40 to 79, 0 to 39).
// A tier chip opens that tier's list under the key AND filters the feature tables below to it. A tier with no features stays visible but disabled.
const tierKey = '<button type="button" class="tier-chip tier-chip-all" data-tier-chip="all" disabled aria-pressed="false" aria-controls="tier-results">All features <span class="chip-count">('+features.length+')</span></button>' + J.scoring.tiers.map(t => {
  const n = tierMembers(t).length;
  const sparkle = (t.id === 'gold' || t.id === 'purple') ? '<i class="glit" aria-hidden="true"></i>' : '';
  const empty = n === 0;
  return '<button type="button" class="tier-tag tier-'+esc(t.id)+' tier-chip'+(empty ? ' is-empty' : '')+'" data-tier-chip="'+esc(t.id)+'" disabled aria-pressed="false" aria-controls="tier-key-panel tier-results" data-heading="'+esc(t.range+' · '+t.label)+'">'+esc(t.range)+': '+esc(t.label)+' <span class="chip-count">('+n+')</span>'+(empty ? ' <span class="chip-none">none right now</span>' : '')+sparkle+'</button>';
}).join('');
const REMAIN_WORDS = { CODE: ['to build or fix', 'to build or fix'], DEVICE: ['real-device test', 'real-device tests'], NICK: ['for Nick', 'for Nick'], BLOCKED: ['blocked', 'blocked'] };
// One short line of "what is left", built only from the roadTo100 data already shown in each feature's own row.
function leftLine(f) {
  if (P.isNotTested(f)) return 'it has to run on a real machine first. ' + f.scoreExcluded.note;
  if (f.percentComplete >= 100) { const k = P.smallIssues(f).length; return `no listed check is open; ${k ? `small things still open: ${k}, listed in the row; ` : ''}the row says what it does not cover.`; }
  const rem = f.roadTo100?.remaining || [];
  if (!rem.length) return 'see the full row.';
  return rem.length + (rem.length === 1 ? ' item' : ' items') + ': ' + Object.keys(REMAIN_WORDS).map(k => [k, rem.filter(x => x.kind === k).length]).filter(([, n]) => n).map(([k, n]) => n + ' ' + REMAIN_WORDS[k][n === 1 ? 0 : 1]).join(', ') + '.';
}
function checksLine(f) {
  const c = f.checks || {};
  const ok = CH.filter(k => c[k]).map(k => SHORT[k]), no = CH.filter(k => !c[k]).map(k => SHORT[k]);
  return 'Checks passed: ' + (ok.join(', ') || 'none yet') + (no.length ? '. Not yet: ' + no.join(', ') : '') + '.';
}
const workCards = renderCards(J, workSnapshot, { featureId, tierFor: P.tierFor, checksLine, leftLine, cardExtra: f => (stageMarkup(f) ? `<p class="feature-work-score-stages">${stageMarkup(f)}</p>` : '') + aiTestedBlock(f, J, AIT) });
sec += '<aside class="meaning-box" aria-labelledby="meaning-score-title"><h3 id="meaning-score-title">What the tiers mean</h3><p>Green covers 90–98%: the main parts of the feature work. The score starts at 99% there and loses 1 point for each open item that is repaired or ready and only waits for a check on a public version, and 2 points for each important problem or failed check that still needs a repair. It does not go below 90%. A feature without a listed check stays at 90%. A recorded test on an emulator, a test PC or a real device alone supports at most 98%. Teal covers 80–89%.</p><p>At 99%, a missing build or a separate limit still stands in the way. A full score requires dated passes on recorded builds for all listed checks, no important open issue and no lower limit. Small open issues do not lower a score since Dec 13, 2026; each one is listed on its feature.</p></aside>';
const workLegend = '<div class="status-legend" role="group" aria-label="Colour key and filter"><strong>Colour key</strong><div class="tier-chips">'+tierKey+'</div><p class="tier-result-count" role="status" aria-live="polite">Showing all '+features.length+' features.</p><span class="legend-note">Every feature keeps its percentage and recorded checks. Activity icons are separate from passed-check ticks.<span class="legend-hint"> Select a colour to filter the cards and detailed tables; select it again or choose &ldquo;All features&rdquo; to see every feature.</span></span></div>';
// "Checks confirmed working": individual passed checks (with build, date, device and limits), generated from J.checksConfirmed so the
// list cannot drift from the feature tables. Each entry must name a real feature row (linked by its row id), carry a real Eastern
// date AND time, and any recordQuotes it lists must still appear in that feature's own record. The "row score today" line is read
// live from the feature (percentComplete and openIssues), never typed.
const WHEN_CHECK_RE = /^([A-Z][a-z]{2} \d{1,2}, \d{4}), (?:about )?(\d{1,2}:\d{2})(?: (AM|PM))?(?: to (\d{1,2}:\d{2}) (AM|PM))? Eastern(?: \([^)]*\))?$/;
function checksConfirmedBlock(d) {
  if (!d?.lists?.length) return '';
  const bad = [];
  requireStamp('checksConfirmed.updatedEastern', d.updatedEastern);
  requireStamp('checksConfirmed.countedUpToEastern', d.countedUpToEastern);
  if (stampProblems.length) { console.error(stampProblems.join('\n')); process.exit(1); }
  const seen = new Set();
  let total = 0;
  const scoreLine = f => {
    const p = f.percentComplete, n = Number(f.openIssues) || 0;
    if (P.isNotTested(f)) return 'The row is not tested and shows no percentage.';
    if (p >= 100) return `Row is at 100%: every listed check passed.${P.smallIssues(f).length ? ` Small things still open: ${P.smallIssues(f).length}.` : ''}`;
    if (n > 0) return `Row stays at ${p}%: ${n} open issue${n === 1 ? '' : 's'} recorded for this feature, and this check does not clear ${n === 1 ? 'it' : 'them'}.`;
    return `Row stays at ${p}%: other checks are still open (see its “Left to reach 100%”).`;
  };
  const item = e => {
    const f = features.find(x => x.name === e.feature);
    if (!f) { bad.push(`${e.id}: no feature named "${e.feature}"`); return ''; }
    if (!/^[a-z0-9-]+$/.test(e.id || '') || seen.has(e.id)) bad.push(`${e.id}: id missing, not a slug, or duplicated`);
    seen.add(e.id);
    for (const k of ['check', 'build', 'when', 'device', 'notCovered', 'sound']) if (!String(e[k] || '').trim()) bad.push(`${e.id}: "${k}" is empty`);
    const w = WHEN_CHECK_RE.exec(e.when || '');
    if (!w) { bad.push(`${e.id}: "when" needs a date AND an Eastern time, like "Oct 27, 2026, 3:56 to 4:06 PM Eastern"`); return ''; }
    const blob = JSON.stringify(f);
    for (const q of e.recordQuotes || []) if (!blob.includes(JSON.stringify(q).slice(1, -1))) bad.push(`${e.id}: "${q}" is no longer in the record of "${f.name}"`);
    total++;
    if (!w[3] && !w[5]) { bad.push(`${e.id}: "when" needs AM or PM`); return ''; }
    const dt = iso(`${w[1]}, ${w[2]} ${w[3] || w[5]}`);
    return `<li class="cc-item" id="check-${esc(e.id)}"><p class="cc-check">${esc(e.check)}</p><dl class="cc-facts">` +
      `<div><dt>Feature row</dt><dd><a href="#${esc(featureId(f))}">${esc(f.name)}</a></dd></div>` +
      `<div><dt>Build</dt><dd>${esc(e.build)}</dd></div>` +
      `<div><dt>When</dt><dd><time${dt ? ` datetime="${dt}"` : ''}>${esc(e.when)}</time></dd></div>` +
      `<div><dt>Device</dt><dd>${esc(e.device)}</dd></div>` +
      `<div><dt>Does not cover</dt><dd>${esc(e.notCovered)}</dd></div>` +
      `<div><dt>Sound heard?</dt><dd>${esc(e.sound)}</dd></div>` +
      `</dl><p class="cc-score"><strong>Row score today: ${P.isNotTested(f) ? 'not tested' : `${f.percentComplete}%`}.</strong> ${esc(scoreLine(f))}${e.stays ? ' ' + esc(e.stays) : ''}</p></li>`;
  };
  const blocks = d.lists.map((l, i) => {
    const items = l.entries.map(item).join('');
    return `<section class="cc-list-block" id="checks-${esc(l.id)}" aria-labelledby="checks-${esc(l.id)}-title"><h4 id="checks-${esc(l.id)}-title"><span class="cc-num">${i + 1}.</span> ${esc(l.title)} <span class="cc-count">(${l.entries.length} ${l.entries.length === 1 ? 'check' : 'checks'})</span></h4><p class="cc-rule"><strong>Historical rule (${esc(d.updatedEastern)})</strong> ${esc(l.rule)}</p><ul class="cc-list">${items}</ul></section>`;
  }).join('');
  if (bad.length) throw new Error('checksConfirmed problems:\n  ' + bad.join('\n  '));
  const t = iso(d.countedUpToEastern);
  const jump = d.lists.map((l, i) => `<li><a href="#checks-${esc(l.id)}">${i + 1}. ${esc(l.title.replace(/ \(.*\)$/, ''))} (${l.entries.length})</a></li>`).join('');
  return `<!--CHECKS-CONFIRMED--><section class="checks-confirmed" id="checks-confirmed" aria-labelledby="checks-confirmed-title"><span class="evidence-kicker">Individual checks that passed · ${total} listed · counted up to <time${t ? ` datetime="${t}"` : ''}>${esc(d.countedUpToEastern)}</time> · section updated <time${iso(d.updatedEastern) ? ` datetime="${iso(d.updatedEastern)}"` : ''}>${esc(d.updatedEastern)}</time></span><h3 id="checks-confirmed-title">${esc(d.title)}</h3><p class="cc-intro">The headings and rules below describe the original tests. Each “Row score today” uses the current <a href="#meaning-score-title">scoring rules</a>.</p><p class="cc-intro"><strong>Original guidance (${esc(d.updatedEastern)})</strong> ${esc(d.intro)}</p><nav class="cc-jump" aria-label="Lists of confirmed checks"><ul>${jump}</ul></nav>${blocks}</section><!--/CHECKS-CONFIRMED-->`;
}
sec += checksConfirmedBlock(J.checksConfirmed);
sec += '<div id="tier-results">';
for (const g of groups) {
  const list = features.filter(f => f.group === g);
  const gAvg = Number.isFinite(J.groupAveragePercent?.[g]) ? J.groupAveragePercent[g] : avg(list);
  sec += `<div class="feature-group"><h3>${esc(g)} · ${scoredOf(list).length ? `average ${gAvg}% across ${scoredOf(list).length} features` : 'no feature counted'}${scoredOf(list).length !== list.length ? ` (${list.length - scoredOf(list).length} listed but not counted)` : ''}</h3>\n<div class="notes-toolbar" hidden><button type="button" class="notes-toggle" aria-expanded="false">Show all notes</button></div>\n<div class="evidence-table-wrap" role="region" aria-label="Progress for ${esc(g)}"><table class="evidence-table feature-progress-table">\n<caption>${esc(g)}: progress by feature</caption>\n${THEAD}\n${list.map(f => `<tbody class="feature-entry" data-tier="${P.tierFor(f.percentComplete,J.scoring).id}">${row(f)}</tbody>`).join('\n')}\n</table></div></div>\n`;
}
sec += '</div>';
const top = features.filter(f => f.percentComplete >= 100).length;
sec += `<p><strong>The weighted snapshot averaged ${overall}% across ${scoredOf(features).length} features${notOffered.length ? ` (${features.length} are listed; ${notOffered.length} ${notOffered.length === 1 ? 'is' : 'are'} not counted)` : ''}.</strong> ${top} showed 100% (every listed check passed).</p>\n`;
sec += '<p id="data-download">Machine-readable copy of this progress data: <a href="/testing-status.json">testing-status.json</a> (feature, status, percent, the checks, last tested date, what is left and, while markers are on, what changed and when). Search engines and tools can read it.</p>\n    </section>';
const workHeaderEnd = sec.indexOf('</h2>') + '</h2>'.length;
const workFooterStart = sec.indexOf('<p id="data-download">');
sec = sec.slice(0, workHeaderEnd) + countLine + workLegend + '<div id="tier-key-panel" class="tier-key-panel">' + workCards + '</div>' + notOfferedNote +
  '<details class="feature-evidence" id="feature-evidence"><summary>Detailed checks, explanations and test history for all 70 features</summary>' +
  sec.slice(workHeaderEnd, workFooterStart) + '</details>' + sec.slice(workFooterStart);
// Keep new observations outside the dated score calculations and their expandable history.
sec = sec.replace('<span class="evidence-kicker" id="score-snapshot">', marker => latestResults(J.verifiedResults) + marker);

// The features section now holds a nested <section> (Checks confirmed working), so match through its own tail (the data-download line), not the first </section>.
const secRe = /<section class="evidence-section" id="features"[\s\S]*?<p id="data-download">[\s\S]*?<\/p>\s*<\/section>/;
if (!secRe.test(html)) throw new Error('features section not found');
html = html.replace(secRe, () => sec);

function releaseChangesSection(data) {
  if (!data?.title || !data?.summary) return '';
  return `<section class="evidence-section" id="release-changes" aria-labelledby="release-changes-title"><span class="evidence-kicker">Since the last release</span><h2 id="release-changes-title">${esc(data.title)}</h2><p>${esc(data.summary)}</p>${data.sourceNote ? `<p>${esc(data.sourceNote)}</p>` : ''}</section>`;
}
function checkedTodaySection(d) {
  if (!d?.items?.length) return '';
  const li = x => `<li><time${iso(x.at) ? ` datetime="${iso(x.at)}"` : ''}>${esc(x.at)}</time> &mdash; <strong>${esc(x.what)}</strong>. Build: ${esc(x.build)}. Device: ${esc(x.device)}. Who: ${esc(x.who)}. Result: ${esc(x.result)}.${x.nick ? ` Nick: ${esc(x.nick)}.` : ''} <em>Where it landed:</em> ${esc(x.landed)} <span class="checked-ref">(test-channel receipt ${esc(x.id)})</span></li>`;
  return `<section class="evidence-section" id="checked-today" aria-labelledby="checked-today-title"><span class="evidence-kicker">Checked since ${esc(d.sinceEastern)}</span><h2 id="checked-today-title">${esc(d.title)}</h2><p>${esc(d.intro)}</p><details open><summary>All ${d.items.length} results, oldest first</summary><ol class="checked-today-list">${d.items.map(li).join('')}</ol></details><p class="checked-legend">${esc(d.legend)}</p></section>`;
}
const checkedToday = checkedTodaySection(J.checkedToday);
html = html.replace(/<!--CHECKED-TODAY-->[\s\S]*?<!--\/CHECKED-TODAY-->/, '');
const releaseChanges = releaseChangesSection(J.releaseChanges);
const releaseChangesRe = /<!--RELEASE-CHANGES-->[\s\S]*?<!--\/RELEASE-CHANGES-->/;
html = html.replace(releaseChangesRe, '');
if (!html.includes('<!--/PLATFORM-MATRIX-->')) throw new Error('PLATFORM-MATRIX marker not found');
html = html.replace('<!--/PLATFORM-MATRIX-->', () => `<!--/PLATFORM-MATRIX--><!--CHECKED-TODAY-->${checkedToday}<!--/CHECKED-TODAY--><!--RELEASE-CHANGES-->${releaseChanges}<!--/RELEASE-CHANGES-->`);

// The old "Recorded checks and remaining work" (codeVsHuman) section is retired (Dec 11, 2026): it used the Nov 26 checklist and contradicted the current feature scores. The data key stays in testing-status.json for the other pages.

// Hero block, built from the JSON "hero" plus the real release feeds.
if (J.hero) {
  const hv = JSON.parse(readFileSync(join(root, 'desktop-version.json'), 'utf8'));
  const ab = JSON.parse(readFileSync(join(root, 'downloads', 'app-build.json'), 'utf8'));
  const desk = `Windows ${hv.version}`;
  const andr = `Android ${ab.versionName} (build ${ab.versionCode})`;
  const hr = J.hero;
  const newer = hr.newerText.replaceAll('{desktop}', hv.version).replaceAll('{android}', `${ab.versionName} (build ${ab.versionCode})`);
  html = html.replace(/<!--HERO-NEWER-->[\s\S]*?<!--\/HERO-NEWER-->/, () => `<!--HERO-NEWER--><p><strong>Newer:</strong> ${newer}</p><!--/HERO-NEWER-->`);
  html = html.replace(/<!--HERO-LEDGER-->[\s\S]*?<!--\/HERO-LEDGER-->/, () => `<!--HERO-LEDGER--><header><span class="evidence-label">Record of Nov 25–26, 2026 (kept)</span><h2>${esc(hr.recordName)}</h2></header>
        <dl>
          <div><dt>Review scope</dt><dd>${esc(hr.scope)}</dd></div><div><dt>Builds</dt><dd>Published: ${esc(desk)}, ${esc(andr)}</dd></div><div><dt>Broader testing</dt><dd>${esc(hr.broader)}</dd></div><div><dt>Last tested</dt><dd><time datetime="${esc(hr.lastTestedIso)}">${esc(hr.lastTested)}</time> (previous: ${esc(hr.previousTested)}, see history)</dd></div>
        </dl><!--/HERO-LEDGER-->`);
}
const hn = (J.historyNew || []).map(e => `<details class="history-entry"><summary><span class="history-date"><time datetime="${esc(e.iso)}">${esc(e.date)}</time></span><span class="history-headline">${esc(e.headline)}</span></summary><div class="history-body"><p><strong>What was tested:</strong> ${esc(e.tested)}</p><p><strong>What happened:</strong> ${esc(e.happened)}</p></div></details>`).join('\n');
html = html.replace(/<!--HISTORY-NEW-->[\s\S]*?<!--\/HISTORY-NEW-->/, () => `<!--HISTORY-NEW-->${hn}<!--/HISTORY-NEW-->`);

const pageUpdated = [checklist.updatedEastern, J.updatedEastern, J.verifiedResults.updatedEastern]
  .sort((a, b) => Date.parse(iso(b)) - Date.parse(iso(a)))[0];
const stampHtml = `<!--STATUS-STAMP--><p class="site-stamp" id="site-updated"><strong>Site last updated:</strong> <time datetime="${iso(pageUpdated)}">${esc(pageUpdated)}</time> · <a href="#latest-results">Latest test results</a> · <a href="#checklist-scores">Checklist scores</a></p><!--/STATUS-STAMP-->`;
if (html.includes('<!--STATUS-STAMP-->')) html = html.replace(/<!--STATUS-STAMP-->[\s\S]*?<!--\/STATUS-STAMP-->/, () => stampHtml);
else html = html.replace('<section class="evidence-hero"', () => `${stampHtml}\n    <section class="evidence-hero"`);

// Current downloads strip (Dec 11, 2026): read from the real feeds so it can never go stale.
{
  const hv = JSON.parse(readFileSync(join(root, 'desktop-version.json'), 'utf8'));
  const ab = JSON.parse(readFileSync(join(root, 'downloads', 'app-build.json'), 'utf8'));
  const au = JSON.parse(readFileSync(join(root, 'downloads', 'auto-build.json'), 'utf8'));
  const when = v => v ? ` (published <time${iso(v) ? ` datetime="${iso(v)}"` : ''}>${esc(v)}</time>)` : '';
  const block = `<!--CURRENT-DOWNLOADS--><section class="current-downloads" id="current-downloads" aria-labelledby="current-downloads-title"><h2 id="current-downloads-title">Current downloads</h2><ul><li><strong>Windows</strong> ${esc(hv.version)}${when(hv.publishedAtEastern)}</li><li><strong>Android phone</strong> ${esc(ab.versionName)} (build ${esc(ab.versionCode)})${when(ab.publishedAtEastern)}</li><li><strong>Beebo Auto</strong> ${esc(au.versionName)} (build ${esc(au.versionCode)})${when(au.publishedAtEastern)}</li></ul><p>See the <a href="#latest-results">latest results on phones, TVs and computers</a>. The scores for ${features.length} features reflect the ${esc(upd)} snapshot. <a href="#older-evidence">See the previous scoreboard and older evidence</a>.</p></section><!--/CURRENT-DOWNLOADS-->`;
  if (html.includes('<!--CURRENT-DOWNLOADS-->')) html = html.replace(/<!--CURRENT-DOWNLOADS-->[\s\S]*?<!--\/CURRENT-DOWNLOADS-->/, () => block);
  else html = html.replace('<!--/STATUS-STAMP-->', () => `<!--/STATUS-STAMP-->\n${block}`);
}


// Gold banner at the very top: how many features are Ready (100%), generated from the data so it can never go stale.
{
  const ready = features.filter(f => f.percentComplete === 100 && P.eligibleForFullScore(f));
  const readySmall = ready.filter(f => P.smallIssues(f).length).length;
  const list = ready.map(f => `<li><a href="#${featureId(f)}">${esc(f.name)}</a>${P.smallIssues(f).length ? ` <span class="ready-small">Small things still open: ${P.smallIssues(f).length}</span>` : ''}${f.plannedLater ? ' <span class="ready-small">One part does not work today and is planned for later, see its row</span>' : ''}</li>`).join('');
  const bannerHtml = ready.length
    ? `<!--READY-BANNER--><section class="ready-banner" aria-labelledby="ready-banner-title"><i class="glit" aria-hidden="true"></i><p class="ready-banner-star" aria-hidden="true">&#9733; &#9733; &#9733;</p><h2 id="ready-banner-title">${ready.length} feature${ready.length === 1 ? '' : 's'} scored 100% in the earlier snapshot</h2><p>The ${esc(upd)} snapshot counted passes across versions. The rows show pass dates and build labels where recorded. ${readySmall ? `${readySmall} of them had open notes. ` : ''}See the <a href="#latest-results">new test results and remaining issues</a> for the latest checks.</p><ul class="ready-banner-list">${list}</ul></section><!--/READY-BANNER-->`
    : '<!--READY-BANNER--><!--/READY-BANNER-->';
  if (html.includes('<!--READY-BANNER-->')) html = html.replace(/<!--READY-BANNER-->[\s\S]*?<!--\/READY-BANNER-->/, () => bannerHtml);
  else html = html.replace('<section class="evidence-hero"', () => `${bannerHtml}\n    <section class="evidence-hero"`);
}

// "Does it work today?" box near the top. All wording lives in testing-status.json ("windowsToAndroid"); percentages and labels are read
// live from the feature rows ({pct:Feature name}, {status:Feature name}), and every listed fact must still appear in the named feature's
// own record, so the box can never say more than the data does (it never claims a flat "100% working").
function worksTodaySection(d) {
  if (!d) return '';
  const feat = n => { const f = features.find(x => x.name === n); if (!f) throw new Error(`windowsToAndroid: no feature named "${n}"`); return f; };
  requireStamp('windowsToAndroid.testsUpToEastern', d.testsUpToEastern);
  if (stampProblems.length) { console.error(stampProblems.join('\n')); process.exit(1); }
  const fill = t => String(t).replace(/\{(pct|status):([^}]+)\}/g, (_m, kind, n) => kind === 'pct' ? String(feat(n).percentComplete) : String(feat(n).status));
  const items = list => (list || []).map(x => {
    if (!JSON.stringify(feat(x.from)).includes(x.quote)) throw new Error(`windowsToAndroid: "${x.quote}" is not in the record of "${x.from}"`);
    return `<li>${esc(fill(x.text))}</li>`;
  }).join('');
  const t = iso(d.testsUpToEastern);
  return `<!--WORKS-TODAY--><section class="works-today" id="works-today" aria-labelledby="works-today-title"><h2 id="works-today-title">${esc(d.title)}</h2>` +
    `<p class="wt-answer"><strong>${esc(d.answer)}</strong></p>` +
    `<p class="wt-stamp">Based on tests up to <time${t ? ` datetime="${t}"` : ''}>${esc(d.testsUpToEastern)}</time>. ${esc(d.scope)}</p>` +
    `<h3>What real people have already tried</h3><ul class="wt-list wt-tried">${items(d.tried)}</ul>` +
    `<h3>What is still open</h3><ul class="wt-list wt-open">${items(d.open)}</ul>` +
    `<p class="wt-score">${esc(fill(d.scoreLine))}</p><p class="wt-status">${esc(fill(d.statusLine))}</p>` +
    `<p class="wt-more">${J.platformProgress ? `<a href="#platform-progress">${esc(J.platformProgress.title)}</a> · ` : ''}${J.platformMatrix ? `<a href="#platform-matrix">${esc(J.platformMatrix.title)}: a check and cross chart</a> · ` : ''}<a href="#features">See every feature, test record and open item below</a>${J.checksConfirmed?.lists?.length ? ` · <a href="#checks-confirmed">${esc(J.checksConfirmed.title)}: individual passed checks, with dates and limits</a>` : ''}</p></section><!--/WORKS-TODAY-->`;
}
{
  const box = worksTodaySection(J.windowsToAndroid);
  if (html.includes('<!--WORKS-TODAY-->')) html = html.replace(/<!--WORKS-TODAY-->[\s\S]*?<!--\/WORKS-TODAY-->/, () => box);
  else html = html.replace('<!--/READY-BANNER-->', () => `<!--/READY-BANNER-->\n    ${box}`);
}

// "How close are Windows and Android to 100%?" and "What works, platform by platform": two plain-English sections right after the
// "Does it work today?" box, generated from testing-status.json (platformProgress, platformMatrix) so they can never drift from the rows.
{
  const ctx = { esc, featureId, iso, requireStamp: (l, v) => { requireStamp(l, v); if (stampProblems.length) { console.error(stampProblems.join('\n')); process.exit(1); } } };
  const pp = platformProgressHtml(J, ctx), pm = platformMatrixHtml(J, ctx);
  html = html.replace(/\s*<!--PLATFORM-PROGRESS-->[\s\S]*?<!--\/PLATFORM-PROGRESS-->/, '').replace(/\s*<!--PLATFORM-MATRIX-->[\s\S]*?<!--\/PLATFORM-MATRIX-->/, '')
    .replace(/\s*<!--NEEDS-DEVICE-->[\s\S]*?<!--\/NEEDS-DEVICE-->/, '');
  // "Built, waiting for someone with the device" (site-data/ai-tested.json), right after the platform chart.
  const nd = needsDeviceSection(J, AIT, { featureId });
  if (pp || pm || nd) {
    if (!html.includes('<!--/WORKS-TODAY-->')) throw new Error('WORKS-TODAY marker not found for the platform sections');
    html = html.replace('<!--/WORKS-TODAY-->', () => `<!--/WORKS-TODAY-->\n    ${pp}\n    ${pm}${nd ? `\n    ${nd}` : ''}`);
  }
}

// The Code-status summary ("Code completion: not yet verified. Device and real-world checks recorded: N%") is retired too: the section and its hero line are removed.
html = html.replace(/<!--CODE-STATUS-SUMMARY-->[\s\S]*?<!--\/CODE-STATUS-SUMMARY-->/, '');

const checklistBlock = checklistMarkup(checklist, checklistScore, esc);
html = html.replace(/\s*<!--CHECKLIST-SCORES-->[\s\S]*?<!--\/CHECKLIST-SCORES-->/, '');
if (!html.includes('<!--/READY-BANNER-->')) throw new Error('Missing checklist insertion marker');
html = html.replace('<!--/READY-BANNER-->', () => `<!--/READY-BANNER-->\n    ${checklistBlock}`);

// Description dates and JSON-LD.
const sd = pageUpdated;
const STAMP_IN_TEXT = '[A-Z][a-z]{2} \\d{1,2}, \\d{4}(?:, \\d{1,2}:\\d{2} (?:AM|PM) Eastern)?';
if (sd) html = html.replace(new RegExp(`Beebo testing status, updated ${STAMP_IN_TEXT}:`, 'g'), `Beebo testing status, updated ${sd}:`);
html = html.replace(/(<script type="application\/ld\+json" id="testing-ld">)([\s\S]*?)(<\/script>)/, (all, a, body, c) => {
  const ld = JSON.parse(body);
  if (sd) ld.description = ld.description.replace(new RegExp(`updated ${STAMP_IN_TEXT}:`), `updated ${sd}:`);
  if (iso(sd)) ld.dateModified = iso(sd);
  ld.mainEntity.numberOfItems = features.length;
  ld.mainEntity.itemListElement = features.map((f, i) => {
    const n = SCORED.filter(k => f.checks?.[k]).length;
    let d = `${f.group}. Status: ${f.status}. Progress: ${P.isNotTested(f) ? 'not tested and not counted' : `${f.percentComplete}%`} (${n} of 5 checks recorded). Last tested: ${f.lastTested}. Left to reach 100%: ${f.leftToReach100}${f.scoreNote ? ' Record limit: ' + f.scoreNote : ''}`;
    if (isChanged(f)) d += ` Updated ${f.changedEastern}${Number.isFinite(f.previousPercent) && f.previousPercent !== f.percentComplete ? ` (was ${f.previousPercent}%)` : ''}.`;
    return { '@type': 'ListItem', position: i + 1, name: f.name, description: d };
  });
  return a + JSON.stringify(ld) + c;
});
// Label the responsive cards from their real column headings. Keep captions,
// header scope and all cell contents; this also covers the historical tables.
function responsiveTables(page) {
  page = page.replace(/(<div\b[^>]*class="evidence-table-wrap"[^>]*)(>)/g,
    (_all, attrs, end) => attrs.replace(/ tabindex="0"/g, '').replace(/Scrollable /g, '') + end);
  page = page.replace(/<table\b[^>]*class="[^"]*\b(?:evidence-table|rl-table)\b[^"]*"[^>]*>[\s\S]*?<\/table>/g, (table) => {
    const head = /<thead>[\s\S]*?<\/thead>/.exec(table)?.[0] || '';
    const labels = [...head.matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/g)].map((m) =>
      m[1].replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim());
    return table.replace(/<tbody\b([^>]*)>([\s\S]*?)<\/tbody>/g, (_all, attrs, body) => `<tbody${attrs}>` +
      body.replace(/<tr\b[^>]*>[\s\S]*?<\/tr>/g, (row) => {
        let col = 0;
        return row.replace(/<(td|th)\b([^>]*)>/g, (_cell, tag, attrs) => {
          if (/\bcolspan=/.test(attrs)) return `<${tag}${attrs.replace(/ data-label="[^"]*"/g, '')}>`;
          const label = labels[col++] || '';
          attrs = attrs.replace(/ data-label="[^"]*"/g, '');
          return `<${tag}${attrs} data-label="${label.replace(/"/g, '&quot;')}">`;
        });
      }) + '</tbody>');
  });
  return page;
}
html = responsiveTables(html);
html=html.replace(/<script>\(function\(\)\{try\{document\.querySelectorAll\('tr\.feat'\)[\s\S]*?<\/script>/g,'');
html=html.replace(/testing-evidence\.css\?v=[A-Za-z0-9]*/,'testing-evidence.css?v=20261220results');
if(J.platformMatrix){ if(!html.includes('src="/assets/platform-matrix.js?v=')) html=html.replace('</body>','<script src="/assets/platform-matrix.js?v=20261028a" defer></script></body>'); else html=html.replace(/(platform-matrix\.js\?v=)[A-Za-z0-9]*/,(_m,a)=>a+'20261028a'); }
if(!html.includes('src="/assets/evidence-tier-tabs.js?v=')) html=html.replace(/<script src="\/assets\/evidence-tier-tabs\.js[^"]*" defer><\/script>/, '').replace('</body>','<script src="/assets/evidence-tier-tabs.js?v=20261029work" defer></script></body>');
else html=html.replace(/(evidence-tier-tabs\.js\?v=)[A-Za-z0-9]*/,(_m,a)=>a+'20261029work');


function sourceMerges(page) {
 if (!J.sourceMerges?.length) return page;
 const block='<!--SOURCE-MERGES--><section class="evidence-section" id="source-merges"><h2>Source work merged; device results remain separate</h2><p>Report timestamps are shown in Eastern. A source merge is not a public release, deployment or a new device tick. Failures in the tested builds stay open until a matching retest clears them.</p><ul>'+J.sourceMerges.map(r=>'<li><time datetime="'+esc(r.iso)+'">'+esc(r.date)+'</time> — '+esc(r.summary)+'</li>').join('')+'</ul></section><!--/SOURCE-MERGES-->';
 const re=/<!--SOURCE-MERGES-->[\s\S]*?<!--\/SOURCE-MERGES-->/;
 if(re.test(page))return page.replace(re,()=>block);
 return page.replace('</main>',block+'</main>');
}

html = sourceMerges(html);
html = html.replace(/<!--READINESS-AUDIT-->[\s\S]*?<!--\/READINESS-AUDIT-->/g, '');
html = html.replace('</main>', readinessAuditMarkup(J) + '</main>');
html = html.replace(/<script id="feature-activity-ids" type="application\/json">[\s\S]*?<\/script>/g, '');
html = html.replace(/<script src="\/assets\/feature-activity\.js" defer(?:="")?><\/script>/g, '');
html = html.replace(/<link rel="stylesheet" href="\/assets\/feature-detail\.css">/g, '');
html = html.replace(/<link rel="stylesheet" href="\/assets\/ai-tested\.css[^"]*">/g, '');
html = html.replace('</head>', '<link rel="stylesheet" href="/assets/feature-detail.css"><link rel="stylesheet" href="/assets/ai-tested.css?v=20261110"></head>');
html = html.replace('</body>', activityDirectoryMarkup() + '<script src="/assets/feature-activity.js" defer></script></body>');
html = compactEvidenceLayout(html);
const out = crlf ? html.replace(/\n/g, '\r\n') : html;
if (process.argv.includes('--check')) {
  if (readFileSync(pagePath, 'utf8') !== out) { console.error('release-evidence.html is out of date: run node tools/build-status-page.mjs'); process.exit(1); }
  console.log('release-evidence.html matches testing-status.json');
} else {
  writeFileSync(pagePath, out);
  console.log(`release-evidence.html rebuilt: ${features.length} features, overall ${overall}%, ${changedCount} marked updated, stamp ${upd}`);
}

// The related static evidence page shares the same responsive table markup.
for (const relatedName of ['whats-tested.html', 'platforms.html']) {
const relatedPath = join(root, relatedName);
const related = readFileSync(relatedPath, 'utf8');
let relatedOut = responsiveTables(related);
if (relatedName === 'whats-tested.html') relatedOut = sourceMerges(relatedOut);

if (process.argv.includes('--check')) {
  if (related !== relatedOut) { console.error(`${relatedName} needs responsive labels: run node tools/build-status-page.mjs`); process.exit(1); }
} else if (related !== relatedOut) writeFileSync(relatedPath, relatedOut);
}

// Keep the linked dated report explicit about which numbers are current. Its
// historical body is preserved; only this generated summary follows the data.
const progressPath = join(root, 'progress-update.html');
const progressBefore = readFileSync(progressPath, 'utf8');
const currentProgress = `<!--CURRENT-EVIDENCE--><aside class="progress-note" aria-label="Current evidence summary"><p><strong>${checklistScore.headline}.</strong> Checklist updated ${esc(checklist.updatedEastern)}. <a href="release-evidence.html#checklist-scores">See the scores, builds and dates by platform and feature</a>. <a href="/what-works.html#open-items">See what is still open, feature by feature</a>.</p><p>Code completion: not yet verified.</p><p>The ${esc(upd)} weighted snapshot averaged ${overall}% across ${J.scoredFeatureCount} of ${features.length} features. Device and real-world checklist records: ${J.codeVsHuman.overall.humanTestingDone}%. The report below is dated history.</p></aside><!--/CURRENT-EVIDENCE-->`;
const progressOut = progressBefore.includes('<!--CURRENT-EVIDENCE-->')
  ? progressBefore.replace(/<!--CURRENT-EVIDENCE-->[\s\S]*?<!--\/CURRENT-EVIDENCE-->/, () => currentProgress)
  : progressBefore.replace(/(<main\b[^>]*>)/, (_, tag) => tag + '\n' + currentProgress);
if (process.argv.includes('--check')) {
  if (progressBefore.replace(/\r/g, '') !== progressOut.replace(/\r/g, '')) {
    console.error('progress-update.html current summary is out of date'); process.exitCode = 1;
  }
} else if (progressBefore !== progressOut) writeFileSync(progressPath, progressOut);

// A CRLF working copy (Windows autocrlf) is the same page: compare without line-ending noise.
const sameText = (a, b) => a.replace(/\r\n/g, '\n') === b.replace(/\r\n/g, '\n');
const testingPath = join(root, 'testing.html');
const testingBefore = readFileSync(testingPath, 'utf8');
const testingSummary = `<!--CHECKLIST-SUMMARY--><section class="note evidence-scope" aria-labelledby="checklist-summary-title"><h2 id="checklist-summary-title">Latest test checklist scores</h2><p><strong>${checklistScore.headline}.</strong> Updated ${esc(checklist.updatedEastern)}.</p><p><a href="/release-evidence.html#checklist-scores">See scores and dated test records by platform and feature</a> · <a href="/what-works.html#open-items">What is still open, feature by feature</a> · <a href="/what-works.html">What we know works</a></p></section><!--/CHECKLIST-SUMMARY-->`;
const testingBase = testingBefore.replace(/<!--CHECKLIST-SUMMARY-->[\s\S]*?<!--\/CHECKLIST-SUMMARY-->\r?\n/, '');
const exampleSection = '<section class="section" aria-labelledby="examples-title">';
if (!testingBase.includes(exampleSection)) throw new Error('Missing testing checklist insertion marker');
const testingOut = testingBase.replace(exampleSection, () => testingSummary + '\n' + exampleSection);
if (process.argv.includes('--check')) {
  if (!sameText(testingBefore, testingOut)) {
    console.error('testing.html checklist summary is out of date'); process.exitCode = 1;
  }
} else if (!sameText(testingBefore, testingOut)) writeFileSync(testingPath, testingOut);

// The public "What we know works" page is generated from the same checklist (tools/what-works.mjs).
if (!syncWhatWorksPage(root, process.argv.includes('--check'))) { console.error('what-works.html is out of date: run node tools/build-status-page.mjs'); process.exitCode = 1; }
if (!syncOpenItems(root, process.argv.includes('--check'))) { console.error('the open items on what-works.html are out of date: run node tools/build-status-page.mjs'); process.exitCode = 1; }
