import progress from '../site-data/progress-score.js';
// The public snapshot contains only reviewed check names, outcomes, dates and build labels.
const PASS = 'Pass';
const RESULTS = new Set([PASS, 'Fail', 'Blocked', 'Partial', 'Pending']);
const SCORED = new Set(['android-phone', 'windows', 'chrome', 'google-tv']);
// A build is an app version, or for a check of the website itself the commit it was on. The two "not known" labels are kept but never earn 100%.
const BUILD = { test: build => progress.isRecordedBuild(build) || build === 'Build unrecorded' || build === 'Website build unknown' };
const DATE = /^[A-Z][a-z]{2} \d{1,2}, \d{4}$/;

// Both views use the score from the same reducer as the progress bar.
// A complete checklist can coexist with a breaking issue or a lower limit.
export function listedScore(feature, scoring) {
  if (progress.isNotTested(feature)) return 'Not tested, so no feature score is shown.';
  const score = progress.percentFor(feature, scoring);
  const parts = [`Feature score <strong>${score}%</strong>.`];
  if (progress.isPointsScore(feature, scoring)) {
    if (progress.pointsFor(feature, scoring).length) parts.push('“How this score is worked out” names each open item and its points.');
  } else if (progress.breakingIssues(feature)) parts.push('An important problem is still open.');
  if (Number.isInteger(feature.percentCap) && feature.percentCap < 100) parts.push(`This feature has a separate limit of ${feature.percentCap}%.`);
  const small = progress.smallIssues(feature).length;
  if (small) parts.push(`Small things still open: ${small}. They are listed on this page and do not lower the score.`);
  if (feature.listedChecks?.some(c => c.build === 'Website build unknown')) {
    parts.push('The website build for at least one of these checks is unknown, so the full score is not given yet.');
  }
  return parts.join(' ');
}

// "How this score is worked out": the open items behind a score between 90 and 99 in plain words (the owner, Dec 28, 2026).
export function pointsMarkup(feature, scoring, esc, tag = 'h4') {
  if (progress.isNotTested(feature) || !progress.isPointsScore(feature, scoring)) return '';
  const { start, floor } = scoring.points, list = progress.pointsFor(feature, scoring), total = progress.pointsTotal(feature, scoring);
  if (!list.length) return '';
  const pts = n => `${n} point${n === 1 ? '' : 's'}`;
  const end = !(feature.listedChecks || []).length ? `No check is listed for this feature yet, so its score stays at ${floor}% whatever is open.`
    : start - total >= floor ? `${start} minus ${total} gives ${start - total}%.`
    : `Together that is ${pts(total)}. The main parts work, so the score does not go below ${floor}%.`;
  return `<div class="small-open score-points"><${tag}>How this score is worked out</${tag}><p>The main parts work, so the count starts at ${start}. An item that is repaired or ready and only waits for a check on a public version costs 1 point. An important problem or failed check that still needs a repair costs 2.</p><ul>${list.map(o => `<li><strong>−${o.cost}</strong> ${esc(o.item)}: ${esc(o.why)}.</li>`).join('')}</ul><p>${end}</p></div>`;
}

export function listedBuildLabel(build) {
  if (build === 'Website build unknown') return 'website build unknown';
  if (/^Website commit /.test(build)) return 'website commit ' + build.slice(15);
  if (/^Server update /.test(build)) return 'the server update of ' + build.slice(14);
  return build === 'Build unrecorded' ? 'build not recorded' : 'build ' + build;
}

// "Small things still open": shown on every entry that has them, each with the reason it is small (Nick, Dec 13, 2026).
export function smallIssuesMarkup(feature, esc, tag = 'h4') {
  const small = progress.smallIssues(feature);
  if (!small.length) return '';
  return `<div class="small-open"><${tag}>Small things still open: ${small.length}</${tag}><ul>${small.map(i => `<li>${esc(i.issue)} <span class="small-why">Why it is small: ${esc(i.evidence)}</span></li>`).join('')}</ul></div>`;
}

export function listedIssue(feature, check, esc) {
  const issues = feature.issueReview?.breaking || [];
  return issues.filter(i => i.checkId === check.id).map(i => ' <strong>Separate failure.</strong> ' + esc(i.issue)).join('');
}

export function checklistSummary(data) {
  const ids = new Set();
  for (const platform of data.platforms) {
    for (const feature of platform.features) {
      if (!feature.checks.length) throw new Error('Empty checklist feature: ' + feature.name);
      for (const check of feature.checks) {
        if (ids.has(check.id) || !RESULTS.has(check.result)) throw new Error('Invalid checklist result: ' + check.id);
        ids.add(check.id);
        if (check.result === PASS && (!BUILD.test(check.build) || !DATE.test(check.date))) {
          throw new Error('A pass needs a build label and date: ' + check.id);
        }
        if (check.earlierPass && (check.result !== PASS || !BUILD.test(check.earlierPass.build) || !DATE.test(check.earlierPass.date))) {
          throw new Error('Invalid earlier pass: ' + check.id);
        }
      }
    }
  }
  const platforms = data.platforms.map(platform => {
    const checks = platform.features.flatMap(feature => feature.checks);
    return { ...platform, passed: checks.filter(check => check.result === PASS).length, total: checks.length };
  });
  const scored = platforms.filter(platform => SCORED.has(platform.id));
  if (scored.length !== SCORED.size || new Set(scored.map(platform => platform.id)).size !== SCORED.size) {
    throw new Error('The checklist needs one record per scored platform.');
  }
  const passed = scored.reduce((sum, platform) => sum + platform.passed, 0);
  const total = scored.reduce((sum, platform) => sum + platform.total, 0);
  return { platforms, headline: `${passed} of ${total} listed checks passed (${Math.round(100 * passed / total)}%)` };
}

export function checklistMarkup(data, summary, esc) {
  const passRecord = ({build, date}) => `${esc(/^Website (?:build unknown|commit )/.test(build) ? listedBuildLabel(build) : build)} · ${esc(date)}`;
  const checkRow = check => {
    const record = check.result === PASS ? passRecord(check) : esc(check.date || '');
    const earlier = check.earlierPass ? ` Earlier pass: ${passRecord(check.earlierPass)}.` : '';
    const scope = check.scope ? ' ' + esc(check.scope) : '';
    const status = check.result === 'Pending' ? 'No conclusive result' : check.result;
    return `<li><strong>${esc(check.name)}</strong> — ${status}${record ? ` · ${record}` : ''}.${scope}${earlier}</li>`;
  };
  const featureRows = platform => platform.features.map(feature => {
    const {checks} = feature;
    const passed = checks.filter(check => check.result === PASS).length;
    return `<details><summary>${esc(feature.name)} · ${passed}/${checks.length} passed (${Math.round(100 * passed / checks.length)}%)</summary><ul>${checks.map(checkRow).join('')}</ul></details>`;
  }).join('\n');
  const platformRows = summary.platforms.map(platform => `<details><summary><strong>${esc(platform.name)} · ${platform.passed}/${platform.total} passed</strong></summary>${featureRows(platform)}</details>`).join('\n');
  return `<!--CHECKLIST-SCORES--><section class="platform-progress evidence-section" id="checklist-scores" aria-labelledby="checklist-scores-title">
<span class="evidence-kicker">Checklist updated <time>${esc(data.updatedEastern)}</time></span>
<h2 id="checklist-scores-title">Latest test checklist scores</h2>
<p><strong>${summary.headline}</strong> across Android phone, Windows app, Chrome player and Google TV. Results counted through ${esc(data.countedThroughEastern)}.</p>
<p>Each score uses the newest conclusive result for each listed check across the builds we tested. A failed check stays open until it passes. A blocked, partial or unrun attempt adds no pass. A 100% feature score requires a dated pass with a recorded build for each listed check, no later failure, no important open issue and no lower score limit. Small open issues stay listed on the feature. Older build results describe the builds and test setups shown; a build label is the app version that was tested, which can be a test build that is not public yet. One check that Nick deferred (captions on a TV) is left out of the lists.</p>
<p>Some website checks in the Windows and Chrome lists have no recorded website build; the others name the website commit that was live. The browser version does not identify the website build. Earlier dated passes with a recorded build are shown where available. Android Auto and other TV checks are listed separately from the four-platform total.</p>
${platformRows}
</section><!--/CHECKLIST-SCORES-->`;
}
