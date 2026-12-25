import progress from '../site-data/progress-score.js';

// Keep this view informational. It never sets scores or check outcomes.
export function closeoutMarkup(f, esc, heading = 'h4') {
  const plan = f.closeoutPlan;
  const review = f.issueReview || {};
  const important = (review.breaking || []).filter(i => i && String(i.issue || '').trim());
  const minor = progress.smallIssues(f);
  const closed = (review.closed || []).filter(i => i && String(i.issue || '').trim() && String(i.evidence || '').trim());
  const expectedImportant = progress.breakingIssues(f);
  if (!plan && !expectedImportant && !minor.length && !closed.length) return '';
  const checks = f.listedChecks || [], passed = checks.filter(c => c.result === 'Pass').length;
  const item = i => '<li>' + esc(i.issue) + (i.evidence ? '<br><strong>Evidence:</strong> ' + esc(i.evidence) : '') + '</li>';
  const list = (items) => items?.length ? '<ul>' + items.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>' : '';
  const section = (label, inside) => '<div class="th-sec"><' + heading + '>' + esc(label) + '</' + heading + '>' + inside + '</div>';
  const gaps = Math.max(0, expectedImportant - important.length);
  let body = '<p><strong>Checklist:</strong> ' + (checks.length ? passed + ' of ' + checks.length + ' listed checks passed.' : 'No mapped listed checks yet.') +
    ' <strong>Recorded issues:</strong> ' + expectedImportant + ' important, ' + minor.length + ' small. Individual test observations do not change these counts by themselves.</p>';
  if (plan) {
    body += section('Latest verified observations', list(plan.verified) || '<p>No newer acceptance evidence recorded here.</p>');
    body += section('Repaired or prepared, still awaiting verification', list(plan.awaiting) || '<p>No additional repair confirmed in this update.</p>');
    body += section('Remaining acceptance', list(plan.remaining));
    body += section('Estimated effort, not a release date', '<p>' + esc(plan.estimate) + '</p><p><strong>Prerequisites:</strong> ' + esc(plan.dependencies) + '</p><p>Estimate updated ' + esc(plan.asOf) + '. Excludes unknown repair time and waiting for builds, equipment or approvals.</p>');
  }
  body += section('Important open issues (' + expectedImportant + ')',
    (important.length ? '<ol>' + important.map(item).join('') + '</ol>' : '<p>No individual important issue entries recorded here.</p>') +
    (gaps ? '<p><strong>' + gaps + ' more recorded important issue' + (gaps === 1 ? ' is' : 's are') + ' not itemized in this source snapshot.</strong> The full recorded count stays open until reconciled.</p>' : ''));
  body += section('Small open issues (' + minor.length + ')', minor.length ? '<ul>' + minor.map(item).join('') + '</ul>' : '<p>None recorded.</p>');
  body += '<details><summary>Verified closed issue history (' + closed.length + ' itemized)</summary>' +
    (closed.length ? '<ol>' + closed.map(item).join('') + '</ol>' : '<p>No individually verified closure recorded in this source.</p>') + '</details>';
  return '<details class="feature-details feature-closeout"><summary>Completion plan and issue history</summary><div class="feature-details-body">' + body + '</div></details>';
}
