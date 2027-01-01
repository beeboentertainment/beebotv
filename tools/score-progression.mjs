import P from '../site-data/progress-score.js';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const path = 'site-data/score-progression.json';
const wholeScore = n => Number.isInteger(n) && n >= 0 && n <= 100;
// Dates are real days, not just a permissive Date.parse string.
const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
function dayKey(s) {
  const m = typeof s === 'string' && /^([A-Z][a-z]{2}) (\d{1,2}), (\d{4})$/.exec(s);
  if (!m || !months.includes(m[1])) return null;
  const date = new Date(Date.UTC(Number(m[3]), months.indexOf(m[1]), Number(m[2])));
  return date.getUTCFullYear() === Number(m[3]) && date.getUTCMonth() === months.indexOf(m[1])
    && date.getUTCDate() === Number(m[2]) ? date.toISOString().slice(0,10) : null;
}
const stamp = s => typeof s === 'string' && /^[A-Z][a-z]{2} \d{1,2}, \d{4}, \d{1,2}:\d{2} (AM|PM) Eastern$/.test(s);
const stampDay = s => stamp(s) ? dayKey(s.split(',').slice(0,2).join(',')) : null;
const testNumber = n => Number.isInteger(n) && n > 0 && n < 100000;
const build = s => typeof s === 'string' && /^\d{1,4}\.\d{1,4}(?:\.\d{1,4}|\/\d{1,5})$/.test(s);
const digest = s => typeof s === 'string' && /^sha256:[0-9a-f]{64}$/.test(s);
const receiptId = s => typeof s === 'string' && /^receipt:[0-9a-f]{64}$/.test(s);
const fields = ['product','build','testNumber','artifactDigest'];
const sameArtifact = (a,b) => !!a && !!b && fields.every(k => a[k] === b[k]);
const sameComponent = (a,b) => sameArtifact(a,b) && a.signedReceipt === b.signedReceipt && a.installedReceipt === b.installedReceipt;
const sameComponents = (expected,actual) => Array.isArray(actual) && expected.length === actual.length &&
  expected.every(c => actual.filter(x => sameComponent(c,x)).length === 1);

// Only an approved, check-specific scope may enter this path. There is no fallback
// inferred from a feature title, a listed check's platform, or an author boolean.
// 484 is a real paired check: a physical phone on cellular THROUGH Relay to a
// Windows host, six real fallback starts <=20s, moving picture, pause/seek, restore.
const CHECK_SCOPES = Object.freeze({
  '484': Object.freeze({
    id:'relay-mobile-fallback-v1',
    name:'On mobile data the phone app plays a film from the home PC through Beebo Relay, with pause and seek',
    features:Object.freeze(['Beebo Relay (fallback connection)','Away from home (direct, then relay)']),
    products:Object.freeze(['android','windows']), primary:'android'
  })
});

function validateRelayMeasurements(data, result, fail) {
  if (!data || !Array.isArray(data.starts) || data.starts.length !== 6
      || !['Pass','Fail','NotRun'].includes(data.pause) || !['Pass','Fail','NotRun'].includes(data.seek)
      || !['none','observed-and-recorded'].includes(data.rebuffer) || data.handback !== 'restored-direct-route') {
    fail('484 requires six real starts, playback controls, rebuffer note and restored direct route');
  }
  for (const [i, start] of data.starts.entries()) {
    if (!start || start.attempt !== i+1 || start.route !== 'Beebo Relay' || typeof start.movingPicture !== 'boolean'
        || (start.movingPicture ? !Number.isFinite(start.secondsToPicture) || start.secondsToPicture < 0 : start.secondsToPicture !== null)) {
      fail('484 start witness must bind distinct Relay attempt and actual movement/timing');
    }
  }
  const startsPassed = data.starts.every(x => x.movingPicture && x.secondsToPicture <= 20);
  const controlsPassed = data.pause === 'Pass' && data.seek === 'Pass';
  if (result === 'Pass' && (!startsPassed || !controlsPassed)) fail('484 pass requires all six fallback starts within 20 seconds and witnessed pause/seek');
  if (result === 'Fail' && startsPassed && data.pause !== 'Fail' && data.seek !== 'Fail') fail('484 incomplete or unrun controls are not a conclusive failure');
}

const esc = s => String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');

export function loadScoreProgression(root) {
  const file = join(root, path);
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
}

// The website is an untrusted presentation/shape checker, not an authenticator.
// A trusted release/evidence producer must privately verify and retain the exact
// signed and installed artifact receipts, inclusion receipts, physical route logs
// and mapped test witness, then provide only opaque receipt digests and public-safe
// artifact SHA-256s. An independent reviewer resolves those opaque digests against
// the private evidence before a score update. The structural guard below validates
// cross-references, identities, dates, scope and result; it cannot prove the private
// receipt contents or verify a signature cryptographically.
// No private source SHA, workroom link, serial or path belongs in this public file.
// Receipt kinds: signed-artifact, installed-artifact, check-inclusion, relay-route,
// mapped-check. All use forPublicSnapshot and date. Targets and row/witness
// components share product/build/testNumber/artifactDigest/signedReceipt/installedReceipt.
// Missing/stale/unknown scope yields no verified number; malformed active evidence
// stops generation. Public score data is never mutated.
function projectedTest(feature, status, data) {
  const test = data?.testBuild;
  const row = test?.features?.[feature.name];
  if (!row || test.forPublicSnapshot !== status.updatedEastern || row.publicBaselinePercent !== feature.percentComplete) return null;
  const fail = message => { throw Error('Invalid test score record for ' + feature.name + ': ' + message); };
  const publicDay = stampDay(status.updatedEastern), asOf = dayKey(test.asOf), testedOn = dayKey(row.date);
  const today = new Date().toISOString().slice(0,10);
  if (!publicDay || !asOf || !testedOn || asOf > today || asOf < publicDay || testedOn < publicDay || testedOn > asOf || !build(row.build)) {
    fail('real test date in current public evidence window and exact check build required');
  }
  if (!Array.isArray(row.components) || !row.components.length || row.components.length > 3) fail('name every required signed test candidate');
  const components = row.components;
  const products = new Set();
  const publicBuilds = {
    windows:status.currentRelease?.windows,
    android:status.currentRelease?.android && (status.currentRelease.android + '/' + status.currentRelease.androidBuild),
    auto:status.currentRelease?.auto && (status.currentRelease.auto + '/' + status.currentRelease.autoBuild)
  };
  function receipt(ref, kind) {
    if (!receiptId(ref)) fail('opaque ' + kind + ' receipt reference required');
    const r = Object.hasOwn(test.receipts || {},ref) && test.receipts[ref];
    const d = dayKey(r?.date);
    if (!r || r.kind !== kind || r.forPublicSnapshot !== status.updatedEastern || !d || d < publicDay || d > testedOn) {
      fail('missing, wrong-kind, stale or out-of-window ' + kind + ' receipt');
    }
    return r;
  }
  for (const c of components) {
    const { product, build:version, testNumber:sequence, artifactDigest, signedReceipt, installedReceipt } = c || {};
    if (!['windows','android','auto'].includes(product) || products.has(product) || !build(version) || !testNumber(sequence)
        || !digest(artifactDigest) || !receiptId(signedReceipt) || !receiptId(installedReceipt) || signedReceipt === installedReceipt) {
      fail('exact unique candidate product/build/test number, signed artifact digest and distinct signed/installed receipts required');
    }
    products.add(product);
    if (publicBuilds[product] === version) fail('public build is not a separate test candidate');
    const active = test.targets?.[product];
    if (!active) fail('no current eligible candidate target for ' + product);
    // A row for a retired artifact is stale, never promoted to the new candidate.
    if (!sameComponent(c,active)) return null;
    const signed = receipt(signedReceipt,'signed-artifact'), installed = receipt(installedReceipt,'installed-artifact');
    if (!sameArtifact(c,signed) || signed.result !== 'Verified'
        || !sameArtifact(c,installed) || installed.result !== 'Verified' || installed.signedReceipt !== signedReceipt
        || dayKey(installed.date) < dayKey(signed.date)) fail('signed and installed artifact receipt identities, outcome or order disagree');
  }
  if (components[0].build !== row.build) fail('primary candidate build must match the check build');
  if (!Array.isArray(row.checks) || !row.checks.length) fail('explicit listed check outcomes required');
  const hypothetical = structuredClone(feature);
  const checks = new Map((hypothetical.listedChecks || []).map(c => [String(c.id), c]));
  const seen = new Set(), removedIssues = new Set(), removedPoints = new Set();
  const breaking = hypothetical.issueReview?.breaking || [], points = hypothetical.openPoints || [];
  // Never use unverified arbitrary text/indices to remove an open issue.
  for (const r of row.checks) {
    if (!r || typeof r !== 'object') fail('malformed listed check outcome');
    const id = String(r.id), c = checks.get(id);
    if (!c || seen.has(id) || !['Pass','Fail'].includes(r.result)) fail('unknown/duplicate check or nonconclusive result');
    const spec = Object.hasOwn(CHECK_SCOPES,id) && CHECK_SCOPES[id];
    if (!spec || c.name !== spec.name || !spec.features.includes(feature.name)) fail('no approved exact component/scope mapping for listed check');
    if (products.size !== spec.products.length || !spec.products.every(p => products.has(p)) || components[0].product !== spec.primary) {
      fail('484 requires exact paired Android and Windows candidates');
    }
    const witness = receipt(r.witnessReceipt,'mapped-check');
    if (witness.checkId !== id || witness.scope !== spec.id || witness.result !== r.result || witness.date !== row.date
        || !sameComponents(components,witness.components)) fail('mapped check witness must match exact check, scope, outcome, date and component receipts');
    // Effective inclusion is checked per artifact, including both sides of 484.
    for (const component of components) {
      const signed = receipt(component.signedReceipt,'signed-artifact');
      const installed = receipt(component.installedReceipt,'installed-artifact');
      if (dayKey(installed.date) > dayKey(witness.date)) fail('check cannot predate installed artifact');
      const inclusion = receipt(witness.inclusionReceipts?.[component.product],'check-inclusion');
      if (!sameArtifact(component,inclusion) || inclusion.checkId !== id || inclusion.scope !== spec.id
          || inclusion.signedReceipt !== component.signedReceipt || inclusion.result !== 'Verified effective inclusion'
          || dayKey(inclusion.date) < dayKey(signed.date)) {
        fail('missing/mismatched verified effective check inclusion per component');
      }
    }
    const route = receipt(witness.routeReceipt,'relay-route');
    if (route.checkId !== id || route.scope !== spec.id || route.date !== row.date
        || route.environment !== 'physical-phone-and-windows-host' || route.connection !== 'mobile-data' || route.wifi !== 'off'
        || route.route !== 'Beebo Relay' || !sameComponents(components,route.components)) {
      fail('484 requires actual mobile Relay route witness for the same exact component receipts');
    }
    validateRelayMeasurements(witness.measurements,r.result,fail);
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
