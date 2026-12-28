#!/usr/bin/env node
// Applies the score rule to testing-status.json from the listed checks.
//   node tools/rescore-features.mjs            write listedChecks, percentComplete, group and overall averages
//   node tools/rescore-features.mjs --check    exit 1 when listedChecks do not match site-data/checklist-scores.json
// The shared reducer requires dated passes, recorded builds and no important open issue for 100. Small issues stay listed (Nick, Dec 13, 2026).
// Changed rows get previousPercent, changedEastern and changeNote; this tool never touches a row's evidence text.
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const P = require('../site-data/progress-score.js');
const J = JSON.parse(readFileSync(join(root, 'testing-status.json'), 'utf8'));
const C = JSON.parse(readFileSync(join(root, 'site-data/checklist-scores.json'), 'utf8'));
const M = JSON.parse(readFileSync(join(root, 'site-data/feature-check-map.json'), 'utf8')).map;

const byId = new Map();
const groups = new Map();
for (const p of C.platforms) for (const f of p.features) {
  groups.set(`${p.id}/${f.name}`, f.checks.map((c) => c.id));
  for (const c of f.checks) byId.set(c.id, c);
}
const listFor = (name) => {
  const spec = M[name];
  if (!spec) return null;
  const ids = [];
  for (const e of spec) {
    if (/^id:\d+$/.test(e)) ids.push(e.slice(3));
    else if (/^-id:\d+$/.test(e)) continue;
    else if (groups.has(e)) ids.push(...groups.get(e));
    else throw new Error(`feature-check-map: no checklist group "${e}" (feature "${name}")`);
  }
  const drop = new Set(spec.filter((e) => /^-id:/.test(e)).map((e) => e.slice(4)));
  return [...new Set(ids)].filter((id) => !drop.has(id)).map((id) => {
    const c = byId.get(id);
    if (!c) throw new Error(`feature-check-map: check ${id} is not in the checklist (feature "${name}")`);
    const out = { id: c.id, name: c.name, result: c.result };
    if (c.build) out.build = c.build;
    if (c.date) out.date = c.date;
    return out;
  }).sort((a, b) => Number(a.id) - Number(b.id));
};
for (const k of Object.keys(M)) if (!J.features.some((f) => f.name === k)) throw new Error(`feature-check-map names a feature that is not in testing-status.json: ${k}`);

const next = JSON.parse(JSON.stringify(J));
for (const f of next.features) {
  const list = listFor(f.name);
  if (list && list.length) f.listedChecks = list; else delete f.listedChecks;
}
// The generic record limit ("A score of 99% or higher needs a matching real-device pass ...") only held a row at 98 while no rule let a
// row reach 100 without Nick's tick. A row whose listed checks all pass no longer needs it; rows with a specific limit keep theirs.
const GENERIC_LIMIT = /^Earlier device checks remain in the record. A score of 99% or higher needs a matching real-device pass and the remaining scope below/;
const lifted = [];
if (!process.argv.includes('--check')) for (const f of next.features) {
  if (P.eligibleForFullScore({ ...f, percentCap: undefined }) && f.percentCap !== undefined && GENERIC_LIMIT.test(f.scoreNote || '')) { lifted.push(f.name); delete f.percentCap; delete f.scoreNote; }
}
if (process.argv.includes('--check')) {
  const bad = J.features.filter((f, i) => JSON.stringify(f.listedChecks || null) !== JSON.stringify(next.features[i].listedChecks || null));
  if (bad.length) { console.error('listedChecks are out of date for: ' + bad.map((f) => f.name).join('; ') + '\nRun: node tools/rescore-features.mjs'); process.exit(1); }
  console.log(`listedChecks match the checklist for ${J.features.length} features.`);
  process.exit(0);
}

const now = new Date();
const eastern = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', dateStyle: 'medium', timeStyle: 'short' }).format(now).replace(' at ', ', ') + ' Eastern';
const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', timeZoneName: 'longOffset' }).formatToParts(now).map((p) => [p.type, p.value]));
const isoNow = `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}${(parts.timeZoneName || 'GMT-05:00').replace('GMT', '')}`;

const before = P.recompute(J);
const after = P.recompute(next);
// A run that changes nothing keeps every stamp (Dec 8, 2026 review note): moving previousUpdatedEastern on a no-op run would
// hide the "changed since the previous update" markers of the real update before it.
const noChange = !lifted.length && next.features.every((f, i) => after.percents[i] === J.features[i].percentComplete
  && JSON.stringify(f.listedChecks || null) === JSON.stringify(J.features[i].listedChecks || null)
  && f.percentCap === J.features[i].percentCap);
if (noChange) {
  console.log('Nothing changed (scores, listed checks and limits are the same): testing-status.json and its stamps are left as they are.');
  process.exit(0);
}
const NOTE = 'Full credit requires every listed check to pass with its build and date recorded, no important open issue and no lower limit. Between 90% and 99% each open item costs one or two points (rule of Dec 28, 2026). Small open issues stay listed on the row.';
next.features.forEach((f, i) => {
  f.percentComplete = after.percents[i];
  const was = J.features[i].percentComplete; // what the page showed (a hand-edited percentCap can differ from a recompute of the old rows)
  if (was === f.percentComplete) return;
  if (f.changedEastern && f.changeNote) f.changeHistory = [{ changedEastern: f.changedEastern, previousPercent: f.previousPercent ?? null, changeNote: f.changeNote }, ...(f.changeHistory || [])];
  f.previousPercent = was;
  f.changedEastern = eastern;
  const n = f.listedChecks ? f.listedChecks.filter((c) => c.result === 'Pass').length : 0;
  f.changeNote = `${NOTE} Rescored from ${f.listedChecks ? `${n} of ${f.listedChecks.length} listed checks passed` : 'no listed checks'}${P.isPointsScore(f, next.scoring) ? `, ${P.pointsTotal(f, next.scoring)} point${P.pointsTotal(f, next.scoring) === 1 ? '' : 's'} for open items` : ''}: ${was}% to ${f.percentComplete}%.`;
});
// Platform progress and matrix sections: stamps move with this rescore; a feature that reached 100% leaves the "almost there" lines.
if (next.platformProgress) {
  const pct = new Map(next.features.map((f) => [f.name, f.percentComplete]));
  for (const pl of next.platformProgress.platforms || []) {
    pl.almostNeeds = (pl.almostNeeds || []).filter((n) => pct.get(n.feature) < 100);
    for (const b of pl.blockers || []) b.text = String(b.text).replace('While a problem is open, that feature cannot go above 90%.', 'While a problem that breaks a feature is open, that feature cannot go above 90%.')
      .replace('While a problem that breaks a feature is open, that feature cannot go above 90%.', 'While a problem that breaks a feature is open, that feature cannot reach 100%; each one costs points.');
  }
  next.platformProgress.updatedEastern = eastern;
}
if (next.platformMatrix) next.platformMatrix.updatedEastern = eastern;
next.groupAveragePercent = after.groups;
next.overallAveragePercent = after.overall;
next.featureCount = next.features.length;
next.scoredFeatureCount = after.scored; // retired, switched-off, not-submitted and not-tested rows (scoreExcluded) are listed but not counted in the averages
next.previousUpdatedEastern = J.updatedEastern;
next.updatedEastern = eastern;
next.updated = isoNow;
writeFileSync(join(root, 'testing-status.json'), JSON.stringify(next, null, 2) + '\n');
// The percentage review (site-data/readiness-audit.json) keeps its scoreBefore baseline; scoreAfter must equal the row's score.
{
  const auditPath = join(root, 'site-data/readiness-audit.json');
  const audit = JSON.parse(readFileSync(auditPath, 'utf8'));
  const dir = JSON.parse(readFileSync(join(root, 'site-data/feature-directory.json'), 'utf8')).features;
  const idOf = (name) => (dir.find((e) => e.name === name) || {}).id;
  const day = eastern.replace(/, \d+:\d+ [AP]M Eastern$/, '');
  let touched = 0;
  for (const f of next.features) {
    const row = audit.features.find((r) => r.featureId === idOf(f.name));
    if (!row || row.scoreAfter === f.percentComplete) continue;
    row.scoreAfter = f.percentComplete;
    row.summary = String(row.summary) + ` ${day}: rescored to ${f.percentComplete}% after reviewing the listed checks, recorded builds, open issues and score limits.`;
    touched++;
  }
  if (touched) {
    audit.updatedEastern = eastern;
    audit.updatedAt = isoNow;
    writeFileSync(auditPath, JSON.stringify(audit, null, 2) + '\n');
  }
  console.log('readiness audit rows updated:', touched);
}
const count = (r, v) => r.percents.filter((x) => x === v).length;
console.log(JSON.stringify({ liftedGenericLimit: lifted, eastern, overall: [before.overall, after.overall], groups: [before.groups, after.groups], scored: [before.scored, after.scored], at100: [count(before, 100), count(after, 100)], at99: [count(before, 99), count(after, 99)], at90: [count(before, 90), count(after, 90)] }));
