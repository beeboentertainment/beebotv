/*
 * The one place that turns a feature's checks into a percentage.
 *
 * testing-status.json is the single source of truth. It holds a "scoring" block (the weights, the cap, the
 * labels, the colour tiers) and, per feature, the five "checks" plus two optional numbers:
 *   openIssues   whole number, default 0. Known errors that are still open.
 *   openIssuesMinor  optional whole number, at most openIssues, default 0. How many of those open issues are SMALL. Nick, Dec 13, 2026:
 *                a small issue no longer holds a feature below 100%, but it must stay visible on the feature's entry. So each one
 *                must be written out in issueReview.minor with its text ("issue") and the reason it is small ("evidence").
 *                An issue counted as minor without both is treated as IMPORTANT, so an unclear issue can never pass as small.
 *                Important means a person cannot use the feature, loses data, or a limit or privacy rule fails; when in doubt it
 *                is important. An important open issue costs points (see "Points" below).
 *   Points between 90 and 99 (the owner, Dec 28, 2026; scoring.points). A feature whose evidence steps reach 90 or more, so all its main parts
 *                work, and that is not at 100%, starts at 99 and loses 1 point for each open item that is repaired or ready and only waits
 *                for a check on a public version, and 2 points for each important problem or failed check that still needs a repair.
 *                It never falls below 90. Small issues cost nothing. A feature without a listed check stays at 90. Below 90 nothing changed.
 *                Each important issue carries its points next to its text: issueReview.breaking[i] = { issue, short, cost: 1|2, costWhy,
 *                coversCheck }. coversCheck is the id of the listed check that shows the same fault, so the two count once.
 *                An issue without a cost, and every important issue that is only counted, costs 2.
 *   openPoints   optional list of { item, cost: 1|2, why, coversCheck }: open items that are not issues (a check still to be done). They also
 *                hold the feature below 100%.
 *   listedChecks optional dated check results. A full score needs a nonempty list of passes, all with recorded builds and dates,
 *                no important open issue and no hold (percentCap) on the row. The build is an app version, or for a check of
 *                the website itself the commit the site was on ("Website commit 1234abcd"), or for our
 *                own server the dated update that was live ("Server update Dec 14, 2026").
 *   nextUpdate   optional { emulatorPassed, date, evidence }: newest main code passed on the emulator / test PC.
 *                Shows a tag only; never changes the percent. Cleared on release day.
 *   scoreExcluded optional { label, note }. Nick, Dec 11 and Dec 13, 2026: a feature that is retired, switched off, not submitted or not tested is
 *                NOT counted in its group average or the overall average (a "Not tested" row shows those words instead of its percent). It stays listed (with its own percent) and is shown in a
 *                "Retired or not offered" note with its status, so nothing is hidden. label is the short status shown (Retired, Switched off,
 *                Not submitted, Not tested); note is one plain sentence. Use this for any future retired or switched-off feature too.
 *   percentCap   optional whole number. An explicit upper limit that is explained by the feature's scoreNote.
 *   plannedLater optional text. A part that does not work today and is on the later list (Nick, Dec 13, 2026). It does not change the
 *                score; every page that shows the feature's record prints it after "Planned for later, not working today:".
 *
 * Works in Node (require) and in a browser (window.BeeboProgress). No dependencies.
 *   const P = require('./progress-score.js');
 *   P.percentFor(feature, data.scoring)
 *   P.problems(data)          // [] when every stored number matches the rule
 *   P.recompute(data)         // { percents, groups, overall } worked out from checks + openIssues
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BeeboProgress = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function wholeNumber(v) { return typeof v === 'number' && Number.isInteger(v) && v >= 0; }

  // The small open issues that are written out with their text and the reason they are small. These are shown on the feature's entry.
  function smallIssues(feature) {
    const n = wholeNumber(feature.openIssues) ? feature.openIssues : 0;
    const minor = wholeNumber(feature.openIssuesMinor) ? Math.min(feature.openIssuesMinor, n) : 0;
    const list = feature.issueReview && Array.isArray(feature.issueReview.minor) ? feature.issueReview.minor : [];
    return list.filter((i) => i && String(i.issue || '').trim() && String(i.evidence || '').trim()).slice(0, minor);
  }

  // Open issues that break the feature (the ones that cap the score). An issue only counts as small when its text and reason are
  // recorded; everything else is important.
  function breakingIssues(feature) {
    return (wholeNumber(feature.openIssues) ? feature.openIssues : 0) - smallIssues(feature).length;
  }

  // A recorded build: an app version ("0.1.173", "2.09/182"), or for a check of the website itself the commit it was on.
  function isRecordedBuild(build) {
    return /^\d+\.\d+(?:\.\d+|\/\d+)$/.test(build) || /^Website commit [0-9a-f]{8}$/.test(build)
      || /^Server update [A-Z][a-z]{2} \d{1,2}, \d{4}$/.test(build); // our own server: the dated update that was live
  }

  // Retired, switched-off, not-submitted or not-tested features are listed but never counted in the averages (Nick, Dec 11 and Dec 13, 2026).
  function isExcluded(feature) {
    const x = feature && feature.scoreExcluded;
    return !!(x && typeof x === 'object' && String(x.label || '').trim() && String(x.note || '').trim());
  }
  // A feature nobody could run yet (no such machine here): the pages say "Not tested" instead of showing its percent.
  const isNotTested = (feature) => isExcluded(feature) && feature.scoreExcluded.label === 'Not tested';
  const scoredFeatures = (data) => data.features.filter((f) => !isExcluded(f));

  // True when the feature lists at least one check and every listed check's newest result is a Pass.
  function allListedPass(feature) {
    const list = feature.listedChecks;
    return Array.isArray(list) && list.length > 0 && list.every((c) => c && c.result === 'Pass');
  }

  // Checklist completion, eligibility for full credit and the lower evidence steps
  // are distinct. An unknown build is a real historical gap, not a version number.
  function qualifiesForListedScore(feature) {
    return !isExcluded(feature) && breakingIssues(feature) === 0 && !(feature.openPoints || []).length &&
      allListedPass(feature) && feature.listedChecks.every(c =>
        isRecordedBuild(c.build) && /^[A-Z][a-z]{2} \d{1,2}, \d{4}$/.test(c.date));
  }

  function eligibleForFullScore(feature) {
    return qualifiesForListedScore(feature) && (feature.percentCap === undefined || feature.percentCap >= 100);
  }

  // The Real device tick only counts for the 98 step when a dated PASS on a real (non-emulator) device with a PUBLIC (published) build is recorded in the
  // feature's own device or owner tests. A tick with no such record gets no new credit (it keeps what it had).
  function hasRealDevicePass(feature) {
    return [...(feature.ownerTests || []), ...(feature.deviceTests || [])]
      .some((r) => r && r.result === 'PASS' && !/emulator|simulator/i.test(r.device || '') && /\b(public|published)\b/i.test(r.build || '') && !/\bnot public\b|private test build|unpublished/i.test(r.build || ''));
  }

  // The open items that cost points, each { item, cost, why }. A check and the fault behind it count once (coversCheck).
  function pointsFor(feature, scoring) {
    const { ready, repair } = scoring.points;
    const issues = ((feature.issueReview && feature.issueReview.breaking) || []).filter((i) => i && String(i.issue || '').trim()).slice(0, breakingIssues(feature));
    const open = feature.openPoints || [];
    const covered = new Set([...issues, ...open].map((i) => String(i.coversCheck || i.checkId || '')));
    const cost = (c) => (c === ready ? ready : repair);
    const out = issues.map((i) => ({ item: i.short || 'An important open problem', cost: cost(i.cost), why: i.costWhy || 'a repair is still needed' }));
    const gap = breakingIssues(feature) - issues.length;
    if (gap > 0) out.push({ item: `${gap} older important problem${gap === 1 ? '' : 's'} counted without an own entry`, cost: gap * repair, why: `${repair} points each until ${gap === 1 ? 'it is' : 'they are'} settled` });
    for (const o of open) out.push({ item: o.item, cost: cost(o.cost), why: o.why });
    for (const c of feature.listedChecks || []) if (c.result !== 'Pass' && !covered.has(String(c.id))) out.push({ item: `Listed check: ${c.name}`, cost: repair, why: c.result === 'Fail' ? 'the newest result is a fail' : 'there is no result yet' });
    return out;
  }
  const pointsTotal = (feature, scoring) => pointsFor(feature, scoring).reduce((s, o) => s + o.cost, 0);

  // The score from the evidence steps alone: what the points are taken from.
  function evidencePercent(feature, scoring) {
    const weights = scoring.weights;
    const checks = feature.checks || {};
    let p = 0;
    for (const name of Object.keys(weights)) if (checks[name] === true) p += weights[name];
    // Small issues never lower a score (Nick, Dec 13, 2026); the pages list them on the feature's entry.
    const em = scoring.emulator;
    const noBreakingIssues = breakingIssues(feature) === 0;
    if (em && noBreakingIssues && (checks[em.check] === true || (checks['Real device'] === true && hasRealDevicePass(feature))) && checks.Built === true && checks['Automated tests'] === true) p = Math.max(p, em.percent);
    return p;
  }
  // True when a feature stands between 90 and 99 and its points decide the score.
  function isPointsScore(feature, scoring) {
    const limit = wholeNumber(feature.percentCap) ? feature.percentCap : 100; // a row held below 90 by its own limit has no points score
    return Math.min(limit, evidencePercent(feature, scoring)) >= scoring.points.floor && !qualifiesForListedScore(feature);
  }

  function percentFor(feature, scoring) {
    let p = evidencePercent(feature, scoring);
    const { start, floor } = scoring.points;
    if (isPointsScore(feature, scoring)) {
      p = (feature.listedChecks || []).length ? Math.min(p, Math.max(floor, start - pointsTotal(feature, scoring))) : floor;
    }
    // Apply the explicit limit after awarding the listed-check step.
    if (qualifiesForListedScore(feature)) p = scoring.readyPercent;
    if (wholeNumber(feature.percentCap)) p = Math.min(p, feature.percentCap);
    return p;
  }

  // Label shown beside the bar. Only 99 and 100 get a special label; everything else shows its colour tier.
  // 99 can also reflect a missing build or a separate score limit after all listed checks passed.
  function labelFor(percent, scoring) {
    if (percent >= scoring.readyPercent) return { id: 'ready', text: scoring.readyLabel };
    if (percent === scoring.waitingPercent) return { id: 'waiting', text: scoring.waitingLabel };
    if (scoring.emulator && percent === scoring.emulator.percent) return { id: 'emulator', text: scoring.emulator.label };
    return null;
  }

  // Label beside the bar for one feature. At 98 it says what actually got the row there: a real-phone pass reads
  // "Real device passed", an emulator or test-PC pass reads "Emulator passed". Otherwise the same as labelFor.
  function stepLabel(feature, scoring) {
    const p = percentFor(feature, scoring);
    // A 98 or 99 that comes from points is not the emulator step and not "every step done".
    if (isPointsScore(feature, scoring) && pointsFor(feature, scoring).length) return { id: 'points', text: scoring.points.label };
    const l = labelFor(p, scoring);
    if (l && l.id === 'emulator' && (feature.checks || {})['Real device'] === true) return { id: 'real-device', text: scoring.emulator.realDeviceLabel };
    return l;
  }

  // Optional "Fixed in next update - emulator passed" tag. It NEVER changes the percent. feature.nextUpdate = { emulatorPassed: true, date, evidence } is recorded when the newest main code,
  // not yet public, passed on the emulator / test PC. Shown only while the public score is still below the emulator
  // step; on release day the tag is cleared and the row moves to 98 from the public build.
  function nextUpdateTag(feature, scoring) {
    const n = feature.nextUpdate;
    if (!n || n.emulatorPassed !== true || !scoring.emulator) return null;
    if (percentFor(feature, scoring) >= scoring.emulator.percent) return null;
    return scoring.emulator.nextUpdateLabel;
  }

  function tierFor(percent, scoring) {
    for (const t of scoring.tiers) if (percent >= t.min) return t;
    return scoring.tiers[scoring.tiers.length - 1];
  }

  const average = (list) => (list.length ? Math.round(list.reduce((s, n) => s + n, 0) / list.length) : 0);

  function recompute(data) {
    const percents = data.features.map((f) => percentFor(f, data.scoring));
    const groups = {};
    const counted = [];
    data.features.forEach((f, i) => {
      if (isExcluded(f)) return;
      counted.push(percents[i]);
      (groups[f.group] = groups[f.group] || []).push(percents[i]);
    });
    for (const g of Object.keys(groups)) groups[g] = average(groups[g]);
    return { percents, groups, overall: average(counted), scored: counted.length };
  }

  // Everything that must agree with the rule. Used by the page builders and by the --check script.
  function problems(data) {
    const out = [];
    const s = data.scoring;
    if (!s || !s.weights) return ['testing-status.json has no "scoring" block'];
    const total = Object.values(s.weights).reduce((a, b) => a + b, 0);
    if (s.weights['Ready to call Available'] !== undefined) out.push('scoring.weights must not include "Ready to call Available" (no longer required, Dec 8, 2026)');
    if (total !== s.waitingPercent) out.push(`the four evidence checks add up to ${total}, not ${s.waitingPercent}`);
    const pt = s.points || {};
    if (pt.start !== 99 || pt.floor !== 90 || pt.ready !== 1 || pt.repair !== 2 || !pt.label) { out.push('scoring.points must be { start: 99, floor: 90, ready: 1, repair: 2, label }'); return out; }
    const requiredTiers = [[100,'gold'],[99,'purple'],[90,'green'],[80,'teal'],[40,'yellow'],[0,'red']];
    if (JSON.stringify((s.tiers || []).map(t => [t.min,t.id])) !== JSON.stringify(requiredTiers)) out.push('tiers must separate 100, 99, 90–98, 80–89, 40–79 and 0–39');
    if (!s.emulator || s.emulator.check !== 'Emulator' || s.emulator.percent !== 98 || !s.emulator.label || !s.emulator.realDeviceLabel || !s.emulator.nextUpdateLabel) out.push('scoring.emulator must name the Emulator check, 98 percent, its label and the next-update tag label');
    else if (!(s.emulator.percent > s.waitingPercent - 2 && s.emulator.percent < s.waitingPercent)) out.push('the emulator step must sit just below the waiting mark');
    data.features.forEach((f) => {
      const c = f.checks || {};
      if (c.Emulator !== undefined && typeof c.Emulator !== 'boolean') out.push(`${f.name}: checks.Emulator must be true or false`);
      if (c.Emulator === true && !(c.Built === true && c['Automated tests'] === true)) out.push(`${f.name}: Emulator needs Built and Automated tests`);
      if (c.Emulator === true && !/emulator|test pc|dev pc|24-core/i.test(JSON.stringify(f.deviceTests || []) + JSON.stringify(f.recentDeviceEvidence || []))) out.push(`${f.name}: Emulator is true but no emulator or test-PC run is recorded in its device tests`);
      if (f.nextUpdate !== undefined) {
        const n = f.nextUpdate;
        if (!n || typeof n !== 'object' || typeof n.emulatorPassed !== 'boolean') out.push(`${f.name}: nextUpdate must be { emulatorPassed, date, evidence }`);
        else if (n.emulatorPassed && (!/Eastern/.test(n.date || '') || !String(n.evidence || '').trim())) out.push(`${f.name}: nextUpdate.emulatorPassed needs a dated Eastern "date" and an "evidence" sentence`);
        else if (n.emulatorPassed && s.emulator && percentFor(f, s) >= s.emulator.percent) out.push(`${f.name}: nextUpdate tag must be cleared once the public score is ${s.emulator.percent} or more (clear it on release day)`);
      }
      if (f.openIssues !== undefined && !wholeNumber(f.openIssues)) out.push(`${f.name}: openIssues must be a whole number, 0 or more`);
      if (f.openIssuesMinor !== undefined && (!wholeNumber(f.openIssuesMinor) || f.openIssuesMinor > (f.openIssues || 0))) out.push(`${f.name}: openIssuesMinor must be a whole number no larger than openIssues`);
      const reviewed = f.issueReview && Array.isArray(f.issueReview.minor) ? f.issueReview.minor.length : 0;
      if (reviewed !== (f.openIssuesMinor || 0) || smallIssues(f).length !== reviewed) out.push(`${f.name}: every small issue needs its text and the reason it is small in issueReview.minor (${f.openIssuesMinor || 0} counted, ${reviewed} listed)`);
      if (f.listedChecks !== undefined) {
        if (!Array.isArray(f.listedChecks) || !f.listedChecks.length) out.push(`${f.name}: listedChecks must be a non-empty list (leave it out when no checks are listed)`);
        else f.listedChecks.forEach((c) => {
          if (!c || !/^[0-9]+$/.test(String(c.id)) || !String(c.name || '').trim()) out.push(`${f.name}: a listed check needs an id and a name`);
          else if (!['Pass', 'Fail', 'Blocked', 'Pending'].includes(c.result)) out.push(`${f.name}: listed check ${c.id} has result ${JSON.stringify(c.result)}`);
          else if (c.result === 'Pass' && (!String(c.build || '').trim() || !/^[A-Z][a-z]{2} [0-9]{1,2}, [0-9]{4}$/.test(c.date || ''))) out.push(`${f.name}: listed check ${c.id} passed but has no build and date`);
        });
      }
      // Every point that decides a score between 90 and 99 has its plain words, its cost and its reason.
      const openIds = new Set((f.listedChecks || []).filter((c) => c.result !== 'Pass' || !isRecordedBuild(c.build)).map((c) => String(c.id)));
      const named = [...((f.issueReview && f.issueReview.breaking) || []).filter((i) => i.short || i.cost || i.costWhy || i.coversCheck).map((i) => [i.short, i.cost, i.costWhy, i.coversCheck]), ...(f.openPoints || []).map((o) => [o.item, o.cost, o.why, o.coversCheck])];
      for (const [item, cost, why, id] of named) {
        if (!String(item || '').trim() || !String(why || '').trim() || ![pt.ready, pt.repair].includes(cost)) out.push(`${f.name}: a point needs its plain words, a cost of ${pt.ready} or ${pt.repair} and a reason (${item || 'no words'})`);
        if (id !== undefined && !openIds.has(String(id))) out.push(`${f.name}: "${item}" covers check ${id}, which is not an open listed check of this feature`);
      }
      if (isPointsScore(f, s)) for (const i of (f.issueReview && f.issueReview.breaking) || []) if (!i.short || !i.costWhy || !i.cost) out.push(`${f.name}: an important open problem has no short words, cost and reason for its points`);
      if (f.percentComplete === 100 && !allListedPass(f)) out.push(`${f.name}: 100% needs every listed check to be a Pass`);
      if (f.percentComplete === 100 && !eligibleForFullScore(f)) out.push(`${f.name}: full score needs dated builds, no important open issue and no lower limit`);
      if (f.scoreExcluded !== undefined && !isExcluded(f)) out.push(`${f.name}: scoreExcluded must be { label, note } with both filled in`);
      if (f.percentCap !== undefined && !wholeNumber(f.percentCap)) out.push(`${f.name}: percentCap must be a whole number, 0 or more`);
      if (f.percentCap !== undefined && !f.scoreNote) out.push(`${f.name}: percentCap needs a scoreNote that explains it`);
      if (breakingIssues(f) > 0 && !/open known issue/i.test(f.leftToReach100 || '')) {
        out.push(`${f.name}: openIssues is ${f.openIssues} but leftToReach100 does not name the open issue`);
      }
    });
    const r = recompute(data);
    data.features.forEach((f, i) => {
      if (f.percentComplete !== r.percents[i]) out.push(`${f.name}: percentComplete is ${f.percentComplete}, the rule gives ${r.percents[i]}`);
    });
    for (const g of Object.keys(r.groups)) {
      if ((data.groupAveragePercent || {})[g] !== r.groups[g]) out.push(`groupAveragePercent for ${g} is ${(data.groupAveragePercent || {})[g]}, the rule gives ${r.groups[g]}`);
    }
    if (data.scoredFeatureCount !== r.scored) out.push(`scoredFeatureCount is ${data.scoredFeatureCount}, the rule gives ${r.scored} (retired, not offered or not tested features are not counted)`);
    if (data.overallAveragePercent !== r.overall) out.push(`overallAveragePercent is ${data.overallAveragePercent}, the rule gives ${r.overall}`);
    return out;
  }

  return { isExcluded, isNotTested, isRecordedBuild, scoredFeatures, smallIssues, breakingIssues, allListedPass, eligibleForFullScore, pointsFor, pointsTotal, evidencePercent, isPointsScore, percentFor, labelFor, stepLabel, hasRealDevicePass, nextUpdateTag, tierFor, average, recompute, problems };
});
