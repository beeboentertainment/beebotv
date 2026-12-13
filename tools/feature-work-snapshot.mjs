// Public, dated activity and recorded-test summaries. Activity never changes a score.
import { parse, parseFragment, serialize } from 'parse5';
import { activityMarkup } from './feature-directory.mjs';
import progress from '../site-data/progress-score.js';
import { smallIssuesMarkup } from './checklist-scores.mjs';
const STAGES = new Set(['Implementation', 'Review', 'Testing', 'Not active', 'Unverified']);
export const escapeHtml = value => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const safeText = value => typeof value === 'string' && value.length <= 600 && !/https?:\/\/|issuecomment|\/workspace\/|\b[a-f0-9]{32,40}\b|[\u0000-\u0008\u000b-\u001f]/i.test(value);
export function validateSnapshot(snapshot, features) {
  const errors = [];
  if (!Number.isFinite(Date.parse(snapshot?.capturedAt))) errors.push('Activity snapshot needs a full timestamp.');
  if (!Number.isFinite(Date.parse(snapshot?.recordsCutoff))) errors.push('Test records need a dated cutoff.');
  if (!safeText(snapshot?.displayTime) || (snapshot.integrationNote !== undefined && !safeText(snapshot.integrationNote))) errors.push('Snapshot descriptions must be public plain text.');
  if (!Number.isFinite(Date.parse(snapshot?.expiresAt)) || Date.parse(snapshot.expiresAt) <= Date.parse(snapshot.capturedAt)) errors.push('Activity snapshot needs a later verification expiry.');
  const names = new Set(features.map(f => f.name));
  const seen = new Set();
  for (const row of snapshot?.features || []) {
    if (!names.has(row.name) || seen.has(row.name)) errors.push('Activity feature names must match the feature table exactly once.');
    seen.add(row.name);
    if (![true, false, null].includes(row.active)) errors.push('Activity must be confirmed active, confirmed inactive, or unknown.');
    if (!STAGES.has(row.stage)) errors.push('Unrecognized activity stage.');
    if (row.active === true && !['Implementation', 'Review', 'Testing'].includes(row.stage)) errors.push('Assigned, held or completed work is not active work.');
    if (row.active === null && row.stage !== 'Unverified') errors.push('Unknown activity needs an unverified stage.');
    if (row.active === false && row.stage !== 'Not active') errors.push('Inactive activity needs an explicit inactive stage.');
    if (!safeText(row.reason) || !row.reason.trim()) errors.push('Activity needs a public, plain-language reason.');
    if (row.active !== null && !Number.isFinite(Date.parse(row.confirmedAt))) errors.push('Confirmed activity needs its own confirmation time.');
    if (row.active !== null && Date.parse(row.confirmedAt) > Date.parse(snapshot.capturedAt)) errors.push('Confirmation cannot be later than the snapshot.');
    const allowed = new Set(['name', 'active', 'stage', 'reason', 'confirmedAt', 'tests']);
    if (Object.keys(row).some(key => !allowed.has(key))) errors.push('Unexpected activity field.');
    for (const kind of ['automated', 'deviceWorld']) {
      const count = row.tests?.[kind];
      if (!count || !['unknown', 'partial', 'complete'].includes(count.coverage)) { errors.push('Test counts need an honest coverage label.'); continue; }
      for (const key of ['runs', 'assertions', 'datedRecords']) if (count[key] !== undefined && count[key] !== null && (!Number.isInteger(count[key]) || count[key] < 0)) errors.push('Recorded counts must be whole numbers or unknown.');
      if (count.coverage === 'unknown' && (count.runs !== null || count.assertions != null)) errors.push('Unknown counts cannot imply zero or a measured total.');
      if (!safeText(count.note)) errors.push('Test-count notes must be public plain text.');
      if (Object.keys(count).some(k=>!['runs','assertions','datedRecords','coverage','note','summary','executions'].includes(k))) errors.push('Unexpected test-count field.');
      if (count.summary !== undefined && !safeText(count.summary)) errors.push('Count summaries must be public plain text.');
      for (const r of count.executions || []) {
        if (Object.keys(r).some(k=>!['label','stage','date','passed','failed','skipped'].includes(k))) errors.push('Unexpected execution field.');
        if (!safeText(r.label) || !safeText(r.stage) || !Number.isFinite(Date.parse(r.date))) errors.push('Executions need public labels and actual recorded dates.');
        for (const key of ['passed', 'failed', 'skipped']) if (!Number.isInteger(r[key]) || r[key] < 0) errors.push('Execution outcomes must be whole counts.');
      }
      if (count.executions?.length && (count.runs !== count.executions.length || count.assertions !== count.executions.reduce((n,r) => n+r.passed+r.failed,0))) errors.push('Execution totals must exclude skipped cases.');
    }
  }
  if (seen.size !== names.size) errors.push('Every feature needs an activity entry, including unverified entries.');
  return [...new Set(errors)];
}
// Known-issue wording. Nick, Dec 13, 2026: small issues do not lower a score but are always named ("Small things still open: 2", with
// their text next to it); anything not written out as small keeps the plain "open known issue" wording.
export function knownIssueWording(f) {
  const n = Number(f?.openIssues) || 0;
  if (n <= 0) return '';
  const m = progress.smallIssues(f).length;
  const open = k => `${k} open known issue${k === 1 ? '' : 's'}`;
  if (m === 0) return open(n);
  if (m === n) return `Small things still open: ${m}`;
  return `${open(n)}, ${m} of them small`;
}
export function activityState(row, snapshot, now = snapshot.capturedAt) {
  if (![now,snapshot.expiresAt,snapshot.capturedAt].every(t=>Number.isFinite(Date.parse(t))) || Date.parse(now) > Date.parse(snapshot.expiresAt) || Date.parse(now) < Date.parse(snapshot.capturedAt)) return 'unknown';
  return row.active === true ? 'active' : row.active === false ? 'inactive' : 'unknown';
}
export function codeEstimate(feature) {
  const outstanding = feature.roadTo100?.remaining?.some(item => item.kind === 'CODE') || feature.openIssues > 0;
  return feature.codeDonePercent === 100 && outstanding
    ? 'Legacy code estimate is unverified: required code work or an open issue remains.'
    : null;
}
const robot = '<svg class="work-robot" aria-hidden="true" focusable="false" viewBox="0 0 48 48"><path d="M24 5v5M21 5h6M8 25H4v10h4m32-10h4v10h-4M17 39v5m14-5v5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><rect x="9" y="11" width="30" height="28" rx="7" fill="currentColor"/><circle cx="18" cy="22" r="2.5" class="robot-eye"/><circle cx="30" cy="22" r="2.5" class="robot-eye"/><path d="M18 31h12" stroke="var(--robot-eye, #101820)" stroke-width="2" stroke-linecap="round"/></svg>';
function countSummary(row, type) {
  const c = row.tests[type];
  if (c.summary) return c.summary;
  if (c.runs !== null) return `${c.runs} recorded run${c.runs === 1 ? '' : 's'}${type === 'automated' && c.assertions != null ? ` · ${c.assertions} assertions` : ''} (${c.coverage})`;
  return type === 'deviceWorld' && c.datedRecords > 0 ? `Run total unknown · ${c.datedRecords} dated records (partial)` : 'Run total unknown';
}
export function renderRecentEvidence(feature, automated) {
  const source = feature.sourceUpdate;
  const sourceHtml = source ? `<div class="th-sec"><h4>Recent source evidence</h4><p><time datetime="${escapeHtml(source.asOf)}">Evidence as of ${escapeHtml(source.asOf)}</time> · ${escapeHtml(source.stage)}</p><p>${escapeHtml(source.text)}</p><p><strong>Remaining:</strong> ${escapeHtml(source.remaining)}</p></div>` : '';
  const executions = automated?.executions || [];
  const checks = executions.length ? `<div class="th-sec"><h4>Recorded automated executions (partial)</h4><ul>${executions.map(r => {
    const executed = r.passed + r.failed;
    const rate = executed ? ` ${r.passed} of ${executed} executed checks passed (${Math.floor(100 * r.passed / executed)}%).` : '';
    return `<li>${escapeHtml(r.date)} · ${escapeHtml(r.label)} · ${escapeHtml(r.stage)}: ${r.passed} passed, ${r.failed} failed, ${r.skipped} skipped.${rate}</li>`;
  }).join('')}</ul><p>Failed baseline and diagnostic runs remain in this history. Skipped cases are not executed checks. App-wide cases are not feature-only tests.</p></div>` : '';
  const device = feature.recentDeviceEvidence || [];
  const deviceHtml = device.length ? `<div class="th-sec"><h4>Recent device and real-world records (partial)</h4><ul>${device.map(r=>`<li>${r.date ? `<time datetime="${escapeHtml(r.date)}">${escapeHtml(r.date)}</time>` : 'Exact action time not established'}: ${escapeHtml(r.summary)} <strong>Recorded scope:</strong> ${escapeHtml(r.counts)}</li>`).join('')}</ul><p>These bounded scenarios may overlap other features. They are not lifetime totals, and copied reports do not add executions.</p></div>` : '';
  return sourceHtml + checks + deviceHtml;
}
export function renderActivity(row, snapshot, id) {
  const state = activityState(row, snapshot);
  const label = state === 'active' ? 'AI working' : state === 'inactive' ? 'Not currently worked on' : 'Activity not verified';
  const reason = row.reason;
  return `<details class="feature-activity" data-activity="${state}" data-expires="${escapeHtml(snapshot.expiresAt)}"><summary class="activity-toggle activity-${state}" aria-describedby="${id}-activity-note" title="${escapeHtml(reason)}">${robot}<span data-activity-label>${label}</span><span class="activity-at">at snapshot</span><span class="activity-tooltip" aria-hidden="true">${escapeHtml(reason)}</span></summary><p id="${id}-activity-note" class="activity-note">${escapeHtml(reason)} <strong>Stage:</strong> ${escapeHtml(row.stage)}. Snapshot: <time datetime="${escapeHtml(snapshot.capturedAt)}">${escapeHtml(snapshot.displayTime)}</time>. This is not live activity. One worker may cover several features.</p></details>`;
}

// "Latest check" line on every card face: built from the row's latestCheck record (newest owner/device test or dated note).
const MON_ = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
function stampMs(s) {
  const m = /^([A-Z][a-z]{2}) (\d{1,2}), (\d{4}), (\d{1,2}):(\d{2})(?::(\d{2}))? (AM|PM)/.exec(s || '');
  if (!m) return null;
  const mo = MON_.indexOf(m[1]); if (mo < 0) return null;
  return Date.UTC(Number(m[3]), mo, Number(m[2]), Number(m[4]) % 12 + (m[7] === 'PM' ? 12 : 0), Number(m[5]), Number(m[6] || 0));
}
function publicBuildFor(f, data) {
  const r = data.currentRelease || {};
  if (f.group === 'Android phone app') {
    if (/Beebo Auto/.test(f.name)) return r.autoPublishedAtEastern ? { label: 'Beebo Auto ' + r.auto + ' (build ' + r.autoBuild + ')', at: r.autoPublishedAtEastern } : null;
    return r.androidPublishedAtEastern ? { label: 'Android ' + r.android + ' (build ' + r.androidBuild + ')', at: r.androidPublishedAtEastern } : null;
  }
  if (f.group === 'Windows desktop app') return r.windowsPublishedAtEastern ? { label: 'Windows ' + r.windows, at: r.windowsPublishedAtEastern } : null;
  return null;
}
export function latestCheckLine(f, data) {
  const lc = f.latestCheck;
  if (!lc) return 'Latest check: Not checked yet (no dated device or owner test is recorded for this row).';
  let s = 'Latest check: ' + [lc.at, lc.build, lc.device, lc.result, lc.who].filter(Boolean).join(' - ') + '.';
  const pb = publicBuildFor(f, data), a = stampMs(lc.at), b = pb && stampMs(pb.at);
  if (pb && a !== null && b !== null && a < b) s += ' Nothing newer than ' + lc.at + '; the public build is now ' + pb.label + ' (published ' + pb.at + ').';
  return s;
}
export function renderCards(data, snapshot, { featureId, tierFor, checksLine, leftLine, cardExtra }) {
  const errors = validateSnapshot(snapshot, data.features);
  if (errors.length) throw new Error(errors.join('\n'));
  const byName = new Map(snapshot.features.map(row => [row.name, row]));
  const card = f => {
    const id = featureId(f), entry = byName.get(f.name), tier = tierFor(f.percentComplete, data.scoring);
    const risk = progress.breakingIssues(f) ? `${knownIssueWording(f)}.` : f.openIssues ? 'No important open issue recorded.' : 'No open issue recorded.';
    const estimate = codeEstimate(f);
    return `<article class="feature-work-card tier-${escapeHtml(tier.id)}" data-tier="${escapeHtml(tier.id)}" data-feature-id="${escapeHtml(id)}" data-feature-name="${escapeHtml(f.name)}"><div class="feature-work-heading"><h4><a class="feature-work-link" href="#${escapeHtml(id)}">${escapeHtml(f.name)}</a></h4><strong class="feature-work-percent">${progress.isNotTested(f) ? 'Not tested' : `${f.percentComplete}%`}</strong></div><p class="feature-work-status">${escapeHtml(f.status)} · ${escapeHtml(f.group)}${f.scoreExcluded ? `<br><strong>${escapeHtml(f.scoreExcluded.label)}. Listed, but not counted in the scores.</strong>` : ''}</p><p class="feature-work-latest">${escapeHtml(latestCheckLine(f, data))}</p><p class="feature-work-risk">${escapeHtml(risk)}${f.scoreNote ? ' Scoped evidence; expand for tested coverage and limits.' : ''}</p>${smallIssuesMarkup(f, escapeHtml, 'h5')}${progress.isNotTested(f) ? '' : `<progress class="feature-card-progress" value="${f.percentComplete}" max="100" aria-label="Recorded readiness for ${escapeHtml(f.name)}">${f.percentComplete}%</progress>`}${cardExtra ? cardExtra(f) : ''}<a class="feature-about-link" href="features/${escapeHtml(id)}.html">See how it works<span class="sr-only">: ${escapeHtml(f.name)}</span></a>${activityMarkup(id)}<details class="earlier-activity"><summary>Older work-activity snapshot (not a test result)</summary>${renderActivity(entry, snapshot, id)}</details><p class="feature-work-counts"><span class="recorded-checks"><strong>Automated checks:</strong> ${escapeHtml(countSummary(entry, 'automated'))}</span><span class="recorded-device-runs"><strong>Device/world runs:</strong> ${escapeHtml(countSummary(entry, 'deviceWorld'))}</span></p>${estimate ? `<p class="feature-work-limit">${escapeHtml(estimate)}</p>` : ''}<details class="feature-work-details"><summary>Why this score, test records and next step</summary><p>${escapeHtml(checksLine(f))}</p>${f.scoreNote ? `<p><strong>Coverage limits:</strong> ${escapeHtml(f.scoreNote)}</p>` : ''}<p><strong>Next step:</strong> ${escapeHtml(leftLine(f))}</p>${renderRecentEvidence(f, entry.tests.automated)}<p><strong>Latest recorded test:</strong> ${escapeHtml(f.lastTested || 'Not recorded.')}</p><p><strong>Count coverage:</strong> ${escapeHtml(entry.tests.automated.note)} ${escapeHtml(entry.tests.deviceWorld.note)} Counts are partial unless explicitly marked complete; assertions are not device runs. Cutoff: <time datetime="${escapeHtml(snapshot.recordsCutoff)}">${escapeHtml(snapshot.recordsCutoff)}</time>.</p><p><a href="#${escapeHtml(id)}">Full evidence and test history for ${escapeHtml(f.name)}</a></p></details></article>`;
  };
  const groups = [
    ['accepted', '99–100%: evidence steps done or every listed check passed', f => f.percentComplete >= 99],
    ['green', '90–98%: current green tier', f => f.percentComplete >= 90 && f.percentComplete < 99],
    ['below', 'Below 90%: remaining features', f => f.percentComplete < 90]
  ];
  return `<div class="feature-work-snapshot"><h3>Features and current work</h3><p>A green dot appears only while a recent checkpoint confirms work in progress. Updates are checked while this page is visible; old or unavailable confirmations become unknown. Activity never changes the readiness score.</p><p><a href="#percentage-audit">Latest percentage review</a> · <a href="#checks-confirmed">Scoped checks confirmed working</a> · <a href="#feature-evidence">Detailed feature evidence</a> · <a href="testing-status.json">Download the public evidence data</a></p><p class="activity-snapshot-stamp">Snapshot: <time datetime="${escapeHtml(snapshot.capturedAt)}">${escapeHtml(snapshot.displayTime)}</time>. <strong>Not live.</strong> Activity may have changed. It is separate from the score or a passed test.</p><ul class="activity-legend"><li><span class="activity-active">AI working</span>: implementation, review or testing was confirmed.</li><li><span class="activity-inactive">Not currently worked on</span>: explicitly confirmed inactive, with a reason.</li><li><span class="activity-unknown">Activity not verified</span>: no confirmation, or this snapshot is stale.</li></ul><p>Open an icon for details with a tap or Enter; hover or keyboard focus also explains it. One worker can cover several features. Unverified activity does not mean the feature is broken.</p><p class="activity-stale-note" hidden>This snapshot is stale. Current activity is not verified; the dated details remain available.</p>${snapshot.integrationNote ? `<p class="feature-work-limit">${escapeHtml(snapshot.integrationNote)}</p>` : ''}<div id="feature-work-groups">${groups.map(([id, title, matches]) => { const list = data.features.filter(matches).sort((a,b) => b.percentComplete-a.percentComplete); return `<section class="feature-work-group" id="feature-work-${id}" aria-labelledby="feature-work-${id}-title"><h3 id="feature-work-${id}-title">${title} <span>(${list.length})</span></h3><div class="feature-work-grid">${list.map(card).join('')}</div></section>`; }).join('')}</div></div>`;
}

export function compactEvidenceLayout(input) {
  const document = parse(input);
  const attr = (node, name) => node.attrs?.find(a => a.name === name)?.value;
  const all = (root, match) => {
    const found = [];
    const walk = node => { if (match(node)) found.push(node); for (const child of node.childNodes || []) walk(child); };
    walk(root); return found;
  };
  const find = match => all(document, match)[0];
  const detach = node => {
    const parent = node.parentNode;
    const index = parent?.childNodes.indexOf(node) ?? -1;
    if (index >= 0) parent.childNodes.splice(index, 1);
    node.parentNode = null;
    return node;
  };
  const append = (parent, node) => { detach(node); node.parentNode = parent; parent.childNodes.push(node); };
  const text = node => node.nodeName === '#text' ? node.value : (node.childNodes || []).map(text).join('');
  const fragment = html => parseFragment(html).childNodes[0];
  const main = find(n => n.tagName === 'main');
  if (!main) throw new Error('Evidence main element missing.');
  // An earlier layout left a copy of the archive note above the current review.
  for (const note of main.childNodes.filter(n => attr(n, 'class') === 'evidence-older-note')) detach(note);
  // Unwrap only wrappers introduced by this function so generation remains idempotent.
  // The one "Older evidence" wrapper goes first, so the inner archives below are found again.
  for (const older of all(document, n => n.tagName === 'details' && attr(n, 'data-evidence-older') !== undefined)) {
    const retained = older.childNodes.filter(n => n.tagName !== 'summary' && attr(n, 'class') !== 'evidence-older-note');
    const parent = older.parentNode, at = parent.childNodes.indexOf(older);
    retained.forEach(detach); parent.childNodes.splice(at, 1, ...retained); retained.forEach(n => { n.parentNode = parent; });
  }
  for (const wrapper of all(document, n => n.tagName === 'details' && attr(n, 'data-evidence-archive'))) {
    const retained = wrapper.childNodes.filter(n => n.tagName !== 'summary');
    if (!retained.some(n => n.tagName === 'section')) { detach(wrapper); continue; }
    const parent = wrapper.parentNode, at = parent.childNodes.indexOf(wrapper);
    retained.forEach(detach); parent.childNodes.splice(at, 1, ...retained); retained.forEach(n => { n.parentNode = parent; });
  }
  const features = find(n => attr(n, 'id') === 'features');
  if (!features) throw new Error('Features section missing.');
  // Move marker comments with their chart: existing marker-based generators keep one copy.
  const moveBlock = (node, marker) => {
    const start = find(n => n.nodeName === '#comment' && n.data.trim() === marker);
    const end = find(n => n.nodeName === '#comment' && n.data.trim() === '/' + marker);
    if (!start || !end) throw new Error('Chart generation markers missing: ' + marker);
    return [start, node, end].map(detach);
  };
  const charts = [];
  for (const [id, marker] of [['platform-progress','PLATFORM-PROGRESS'], ['platform-matrix','PLATFORM-MATRIX']]) {
    const node = find(n => attr(n, 'id') === id);
    if (node) charts.push(...moveBlock(node, marker));
  }
  { const rc = find(n => n.tagName === 'section' && attr(n, 'id') === 'release-changes'); if (rc) charts.unshift(...moveBlock(rc, 'RELEASE-CHANGES')); }
  detach(features);
  const archives = [];
  const ids = ['works-today', 'oct22-retest-stage2', 'oct26-second-household', 'oct26-latest', 'oct26-runs', 'oct25-runs', 'oct24-runs', 'oct22-runs', 'release-checks-oct19', 'release-checks-oct18', 'published-run',
    // Added Dec 11, 2026: every other section whose data is from October or November joins the one "Older evidence" archive.
    'checked-today', 'needs-device', 'source-merges', 'oct26-open-failures', 'oct29-bounded-update', 'download-device-checks', 'progress', 'history', 'desktop-checks', 'current-pass', 'browser-checks', 'server-checks'];
  const MARKED = { 'works-today': 'WORKS-TODAY', 'checked-today': 'CHECKED-TODAY', 'needs-device': 'NEEDS-DEVICE', 'source-merges': 'SOURCE-MERGES' };
  for (const id of ids) {
    const node = find(n => n.tagName === 'section' && attr(n, 'id') === id);
    if (!node) continue;
    const heading = all(node, n => n.tagName === 'h2')[0];
    const wrapper = fragment(`<details class="evidence-archive" data-evidence-archive="${id}"><summary>${escapeHtml(heading ? text(heading) : 'Earlier evidence and release records')}</summary></details>`);
    const contents = MARKED[id] ? moveBlock(node, MARKED[id]) : [node];
    contents.forEach(n => append(wrapper,n)); archives.push(wrapper);
  }
  const hero = find(n => n.tagName === 'section' && attr(n, 'class')?.split(' ').includes('evidence-hero'));
  if (hero) {
    const h1 = all(hero, n => n.tagName === 'h1')[0];
    if (h1) { const header = fragment('<header class="feature-summary-header"></header>'); append(header,h1); header.parentNode=main;main.childNodes.unshift(header); }
    const wrapper = fragment('<details class="evidence-archive" data-evidence-archive="context"><summary>How to read the evidence and earlier context</summary></details>');
    append(wrapper,hero);archives.unshift(wrapper);
  }
  const summaryHeader = find(n => attr(n, 'class') === 'feature-summary-header');
  if (summaryHeader && !all(summaryHeader,n=>n.tagName==='nav').length) append(summaryHeader,fragment('<nav aria-label="Evidence sections"><a href="#platform-progress">Platform progress</a> · <a href="#platform-matrix">Platform comparison</a> · <a href="#features">All feature cards</a></nav>'));
  const ready = main.childNodes.findIndex(n => n.nodeName === '#comment' && n.data.trim() === '/READY-BANNER');
  const position = ready >= 0 ? ready + 1 : 1;
  main.childNodes.splice(position,0,...charts,features);
  for (const n of [...charts,features]) n.parentNode=main;
  if (archives.length) {
    const older = fragment('<details class="evidence-archive evidence-older" id="older-evidence" data-evidence-older=""><summary>Older evidence (October to December 2026 and earlier)</summary><p class="evidence-older-note">This archive includes the Dec 10, 2026 scoreboard and earlier test records. The scoreboard uses the rules in effect on that date. Current scores appear above.</p></details>');
    for (const n of archives) append(older, n);
    append(main, older);
  }
  const significant = main.childNodes.filter(n => n.nodeName !== '#text' || n.value.trim());
  main.childNodes = significant.flatMap(n => [{ nodeName: '#text', value: '\n', parentNode: main }, n]);
  return serialize(document).replace(/[ \t]+(?=\r?\n)/g, '');
}
