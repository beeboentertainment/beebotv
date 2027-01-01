import P from '../site-data/progress-score.js';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const path = 'site-data/score-progression.json';
const wholeScore = n => Number.isInteger(n) && n >= 0 && n <= 100;
const day = s => typeof s === 'string' && /^[A-Z][a-z]{2} \d{1,2}, \d{4}$/.test(s) && Number.isFinite(Date.parse(s));
const stamp = s => typeof s === 'string' && /^[A-Z][a-z]{2} \d{1,2}, \d{4}, \d{1,2}:\d{2} (AM|PM) Eastern$/.test(s);
const testNumber = n => Number.isInteger(n) && n > 0 && n < 100000;
const build = s => typeof s === 'string' && /^\d{1,4}\.\d{1,4}(?:\.\d{1,4}|\/\d{1,5})$/.test(s);
const esc = s => String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');

export function loadScoreProgression(root) {
  const file = join(root, path);
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
}

// Public and test-build evidence never share a score field. A separate test record is
// accepted only after a release lead binds the exact signed installed build, effective
// inclusion, and complete listed-check scope to the current public snapshot. That
// record may resolve only exact matching points/important issues linked to the
// tested check. Unmapped points, minor issues, caps and missing checks stay open.
// Nothing here writes back to testing-status.json.
function projectedTest(feature, status, data) {
  const row = data?.testBuild?.features?.[feature.name];
  if (!row || data.testBuild.forPublicSnapshot !== status.updatedEastern || row.publicBaselinePercent !== feature.percentComplete) return null;
  const fail = message => { throw Error(`Invalid test score record for ${feature.name}: ${message}`); };
  if (!build(row.build) || !day(row.date) || row.signedInstalled !== true
    || row.effectiveInclusion !== true || row.completeScope !== true) fail('exact signed installed build, date, inclusion and full check scope are required');
  if (!Array.isArray(row.components) || !row.components.length || row.components.length > 3) fail('name every relevant signed test candidate');
  const products = new Set();
  for (const component of row.components) {
    const { product, build: version, testNumber: sequence } = component || {};
    if (!['windows','android','auto'].includes(product) || products.has(product) || !build(version) || !testNumber(sequence)) fail('invalid or duplicate candidate component');
    products.add(product);
    const active = data.testBuild.targets?.[product];
    // Stale proof belongs to the retired candidate, not the current one.
    if (!active || active.build !== version || active.testNumber !== sequence || active.signedInstalledVerified !== true) return null;
  }
  if (row.components[0].build !== row.build) fail('primary candidate build must match the check build');
  const publicBuilds = [status.currentRelease?.windows,
    status.currentRelease?.android && `${status.currentRelease.android}/${status.currentRelease.androidBuild}`,
    status.currentRelease?.auto && `${status.currentRelease.auto}/${status.currentRelease.autoBuild}`];
  if (row.components.some(component => publicBuilds.includes(component.build))) fail('public build is not a separate test candidate');
  if (!Array.isArray(row.checks) || !row.checks.length) fail('explicit listed check outcomes required');
  const hypothetical = structuredClone(feature);
  const checks = new Map((hypothetical.listedChecks || []).map(c => [String(c.id), c]));
  const seen = new Set(), removedIssues = new Set(), removedPoints = new Set();
  const breaking = hypothetical.issueReview?.breaking || [], points = hypothetical.openPoints || [];
  // Never use unverified arbitrary text/indices to remove an open issue.
  for (const r of row.checks) {
    const id = String(r.id), c = checks.get(id);
    if (!c || seen.has(id) || !['Pass','Fail'].includes(r.result)) fail('unknown/duplicate check or nonconclusive result');
    seen.add(id); c.result = r.result; c.build = row.build; c.date = row.date;
    for (const key of ['resolveIssues','resolvePoints']) {
      const targets = r[key] || [];
      if (!Array.isArray(targets) || (targets.length && r.result !== 'Pass')) fail('only a confirmed pass can resolve a mapped issue or point');
      for (const target of targets) {
        const list = key === 'resolveIssues' ? breaking : points;
        const used = key === 'resolveIssues' ? removedIssues : removedPoints;
        const matches = list.filter(item => String(item.coversCheck || item.checkId || '') === id && (key === 'resolveIssues' ? item.issue : item.item) === target);
        if (matches.length !== 1 || used.has(matches[0])) fail('resolution must be an exact, unique, linked open item');
        used.add(matches[0]);
      }
    }
  }
  if (removedIssues.size > P.breakingIssues(feature)) fail('cannot remove more recorded important issues than exist');
  if (removedIssues.size) {
    hypothetical.issueReview.breaking = breaking.filter(i => !removedIssues.has(i));
    hypothetical.openIssues -= removedIssues.size;
  }
  if (removedPoints.size) hypothetical.openPoints = points.filter(i => !removedPoints.has(i));
  return { percent:P.percentFor(hypothetical, status.scoring), components:row.components.map(c => ({ product:c.product, build:c.build, testNumber:c.testNumber })), date:row.date, count:seen.size };
}

export function scoreProgression(feature, status, data = {}) {
  // Never make a percentage look available on an excluded/not-tested row.
  if (P.isExcluded(feature) || !wholeScore(feature.percentComplete)) return null;
  const previous = data.previousPublic;
  const prior = stamp(previous?.updatedEastern) && previous.updatedEastern === status.previousUpdatedEastern
    && previous?.forPublicSnapshot === status.updatedEastern
    && wholeScore(previous.scores?.[feature.name])
    ? {percent:previous.scores[feature.name], date:previous.updatedEastern} : null;
  return { previous:prior, current:{percent:feature.percentComplete, date:stamp(status.updatedEastern) ? status.updatedEastern : null},
    test:projectedTest(feature,status,data) };
}

export function scoreProgressionMarkup(value) {
  if (!value) return '';
  const { previous, current, test } = value;
  const candidateNames = {windows:'Windows', android:'Android', auto:'Beebo Auto'};
  const testLabel = test?.components.map(c => `${candidateNames[c.product]} ${esc(c.build)} (test ${c.testNumber})`).join(' + ');
  return '<span class="score-progression">' +
    `<strong>${previous ? previous.percent + '%' : '—'}</strong> previous public &rarr; <strong>${current.percent}%</strong> current public &rarr; ` +
    (test ? `<strong>${test.percent}%</strong> verified test-build projection` : '<strong>—</strong> no verified test score yet') +
    '<br><small>' +
    (previous ? `Previous: ${esc(previous.date)}. ` : 'Previous public snapshot unavailable. ') +
    (current.date ? `Current: ${esc(current.date)}. ` : '') +
    (test ? `${testLabel}, ${esc(test.date)} (${test.count} mapped check${test.count === 1 ? '' : 's'}). Not public; projection uses recorded public checks plus confirmed candidate results, not a release forecast.` : 'No matching signed installed candidate evidence mapped to this score.') +
    '</small></span>';
}
