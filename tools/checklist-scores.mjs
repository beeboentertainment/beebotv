import progress from '../site-data/progress-score.js';
// The public snapshot contains only reviewed check names, outcomes, dates and build labels.
const PASS = 'Pass';
const RESULTS = new Set([PASS, 'Fail', 'Blocked', 'Partial', 'Pending']);
const SCORED = new Set(['android-phone', 'windows', 'chrome', 'google-tv']);
const BUILD = /^(?:\d+\.\d+(?:\.\d+|\/\d+)|Build unrecorded|Website build unknown)$/;
const DATE = /^[A-Z][a-z]{2} \d{1,2}, \d{4}$/;

// Both views use the score from the same reducer as the progress bar.
// A complete checklist can coexist with a breaking issue or a lower limit.
export function listedScore(feature, scoring) {
  const score = progress.percentFor(feature, scoring);
  const parts = [`Feature score <strong>${score}%</strong>.`];
  if (progress.breakingIssues(feature)) parts.push(`A known problem caps the score at ${scoring.openIssuesCap}%.`);
  if (Number.isInteger(feature.percentCap) && feature.percentCap < 100) parts.push(`This feature has a separate limit of ${feature.percentCap}%.`);
  if (feature.openIssues && !progress.breakingIssues(feature)) {
    parts.push(feature.openIssues === 1 ? 'One minor open issue remains.' : 'Minor open issues remain.');
    parts.push('Full credit requires resolving all open issues.');
  }
  if (feature.listedChecks?.some(c => c.build === 'Website build unknown')) {
    parts.push('The website build for these checks is unknown.');
  }
  return parts.join(' ');
}

export function listedBuildLabel(build) {
  if (build === 'Website build unknown') return 'website build unknown';
  return build === 'Build unrecorded' ? 'build not recorded' : 'build ' + build;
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
  const passRecord = ({build, date}) => `${esc(build === 'Website build unknown' ? listedBuildLabel(build) : build)} · ${esc(date)}`;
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
<p>Each score uses the newest conclusive result for each listed check across the builds we tested. A failed check stays open until it passes. A blocked, partial or unrun attempt adds no pass. A 100% feature score requires a dated pass with a recorded build for each listed check, no later failure, no open issues and no lower score limit. Older build results describe the builds and test setups shown; a build label is the app version that was tested, which can be a test build that is not public yet. One check that Nick deferred (captions on a TV) is left out of the lists.</p>
<p>Some website checks in the Windows and Chrome lists have no recorded website build. The browser version does not identify the website build. Earlier dated passes with a recorded build are shown where available. Android Auto and other TV checks are listed separately from the four-platform total.</p>
${platformRows}
</section><!--/CHECKLIST-SCORES-->`;
}
