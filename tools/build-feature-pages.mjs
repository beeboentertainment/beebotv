import { listedBuildLabel, listedIssue, listedScore, pointsMarkup, smallIssuesMarkup } from './checklist-scores.mjs';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { featureDirectory, escape as esc, activityMarkup, activityDirectoryMarkup } from './feature-directory.mjs';
import { loadScoreProgression, scoreProgression, scoreProgressionMarkup } from './score-progression.mjs';
import progress from '../site-data/progress-score.js';
import { knownIssueWording } from './feature-work-snapshot.mjs';
import { featureAuditMarkup, validateReadinessAudit } from './readiness-audit.mjs';
import { closeoutMarkup } from './feature-closeout.mjs';
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const data = JSON.parse(readFileSync(join(root, 'testing-status.json'), 'utf8'));
validateReadinessAudit(data);
const scoreStages = loadScoreProgression(root);
const check = process.argv.includes('--check');
const kinds = { CODE: 'Implementation or fixes', DEVICE: 'Device and real-world checks', NICK: 'Owner decision or acceptance', BLOCKED: 'Unresolved prerequisites' };
const checks = { Built: 'Built', 'Automated tests': 'Automated checks', Emulator: 'Emulator or test-PC checks', 'Real device': 'Real-device checks', 'Real-world check': 'Real-world checks' };
const ids = new Set(), names = new Set();
// Listed checks (Nick, Dec 8, 2026): each check behind the 100% rule, with its newest result and, for a pass, its build and date.
function listedChecksSection(f) {
  const list = f.listedChecks || [];
  if (!list.length) return '<section><h2>Listed checks</h2><p>' + listedScore(f, data.scoring) + ' No checks are listed for this feature yet.</p></section>';
  const pass = list.filter(c => c.result === 'Pass').length;
  const words = { Fail: 'Failed, still open', Blocked: 'Not run: blocked', Pending: 'No conclusive result' };
  const items = list.map(c => `<li><strong>${c.result === 'Pass' ? 'Pass' : esc(words[c.result] || c.result)}</strong> — ${esc(c.name)}${c.build && c.date ? ` (${esc(listedBuildLabel(c.build))}, ${esc(c.date)})` : c.date ? ` (${esc(c.date)})` : ''}${listedIssue(f, c, esc)}</li>`).join('');
  return `<section><h2>Listed checks: ${pass} of ${list.length} passed</h2><p>${listedScore(f, data.scoring)} The build is the app version that was tested, which can be a test build that is not public yet.</p><ul>${items}</ul></section>`;
}
export function renderFeature(f, entry) {
  const video = entry.demoVideo;
  const demo = video ? `
<figure class="feature-demo">
  <video controls playsinline preload="none" poster="../${esc(video.poster)}" aria-labelledby="feature-demo-caption">
    <source src="../${esc(video.source)}" type="video/mp4">
    <track kind="captions" src="../${esc(video.captions)}" srclang="en" label="English">
    <a href="../${esc(video.source)}">Open the ${esc(f.name)} video (MP4)</a>
  </video>
  <figcaption id="feature-demo-caption">${esc(video.caption)}</figcaption>
</figure>` : '';
  const remaining = f.roadTo100?.remaining || [];
  const counts = Object.entries(kinds).map(([kind, name]) => [remaining.filter(r => r.kind === kind).length, name]).filter(([count]) => count);
  const unavailable = /^(Planned|In development|Retired)\b/.test(f.status);
  const steps = unavailable ? '<p>This entry is not presented as ready for current use. Its status and remaining requirements are shown here; the related guide is background information.</p>' : entry.steps?.length ? `<ol>${entry.steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol>` : '<p>Use the linked guide for the current setup and controls. The status and outstanding checks on this page still apply.</p>';
  const gallery = entry.gallery.length ? `<div class="feature-gallery">${[...entry.gallery].sort((a,b) => a.order-b.order).map(g => `<figure><img src="../${esc(g.image)}" alt="${esc(g.alt)}" loading="lazy"><figcaption>${esc(g.caption)} · ${esc(g.platform)} · ${esc(g.build)} · captured ${esc(g.capturedAt)}</figcaption></figure>`).join('')}</div>` : '<div class="feature-gallery-placeholder"><strong>Screenshots coming soon</strong><p>Real screenshots will be added after the app layout settles. No app screen is being simulated here.</p></div>';
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(f.name)} — Beebo</title><meta name="description" content="${esc(entry.purpose)}"><link rel="stylesheet" href="../assets/feature-detail.css"><script src="../assets/feature-activity.js" defer></script></head>
<body class="feature-detail-page"><main class="feature-detail-wrap"><nav aria-label="Breadcrumb"><a href="../release-evidence.html#features">All features and progress</a> / <span>${esc(f.name)}</span></nav>
<header><p class="eyebrow">${esc(f.group)} · ${esc(f.status)}</p><h1>${esc(f.name)}</h1><p class="feature-detail-intro">${esc(entry.purpose)}</p></header>${demo}
<section class="feature-progress" aria-label="Recorded readiness"><div class="feature-progress-top"><span>Recorded readiness · ${esc(f.status)}</span><strong>${progress.isNotTested(f) ? 'Not tested' : `${f.percentComplete}%`}</strong></div>${progress.isNotTested(f) ? '' : `<progress value="${f.percentComplete}" max="100" aria-label="Recorded readiness">${f.percentComplete}%</progress>`}<p>${progress.breakingIssues(f) ? `${knownIssueWording(f)} recorded.` : f.openIssues ? 'No important open issue recorded.' : 'No open known issue recorded.'} ${progress.isNotTested(f) ? 'This is not a release date or a time estimate.' : 'This score is the same as the feature list. It is not a release date or a time estimate.'}${f.scoreExcluded ? ` <strong>${esc(f.scoreExcluded.label)}: not counted in the group or overall averages.</strong> ${esc(f.scoreExcluded.note)}` : ''}</p>${scoreProgressionMarkup(scoreProgression(f, data, scoreStages))}${pointsMarkup(f, data.scoring, esc, 'h2')}${smallIssuesMarkup(f, esc, 'h2')}<p>Evidence record updated: ${esc(f.changedEastern || data.updatedEastern)}. This is the record date, not a new device test.</p></section>
${featureAuditMarkup(entry.id, f)}
${activityMarkup(entry.id)}<p>Activity comes from dated confirmations. A green dot only means a work step was recently confirmed running; it does not mean the feature has passed its checks.</p>
${closeoutMarkup(f, esc, "h2")}
<div class="feature-detail-grid"><div><section><h2>What works today</h2><p>${esc(entry.current || `The recorded status is ${f.status}. The checks below show which kinds of evidence have been recorded; they do not guarantee every device or scenario.`)}</p><ul>${Object.entries(checks).map(([key, label]) => `<li>${esc(label)}: <strong>${f.checks[key] ? 'recorded' : 'not yet recorded'}</strong></li>`).join('')}</ul></section>
${listedChecksSection(f)}<section><h2>How to use it</h2>${steps}<p><a href="../${esc(entry.guide)}">${esc(entry.guideLabel)}</a></p></section>
<section><h2>What remains</h2>${f.plannedLater ? `<p><strong>Planned for later, not working today:</strong> ${esc(f.plannedLater)}</p>` : ''}${entry.limits?.length ? `<ul>${entry.limits.map(s => `<li>${esc(s)}</li>`).join('')}</ul>` : ''}<ul>${counts.map(([count,label]) => `<li>${esc(label)}: ${count} recorded item${count === 1 ? '' : 's'}.</li>`).join('')}</ul><p>${counts.length ? 'These are remaining checks or prerequisites, not a forecast of when the feature will be finished.' : 'No further roadmap item is listed here. Read the full evidence record for any qualifications.'}</p><p><a href="../release-evidence.html#${esc(entry.id)}">Read the dated evidence and known limits for this feature</a></p></section></div>
<aside><section class="feature-detail-panel"><h2>Platforms and requirements</h2><p>${esc(entry.requirements || `This record covers ${f.group.toLowerCase()}. Support and readiness on other platforms must be checked separately.`)}</p><p><a href="../platforms.html">Compare platform support</a></p></section><section class="feature-detail-panel"><h2>About the progress</h2><p>Implementation, automated checks, device checks and real-world checks are separate milestones. A 100% score requires a dated pass and recorded build for every listed check, no later failure, no important open issue and no lower score limit. Once the main parts work, each open item costs one or two points. Small open issues stay listed on this page and do not lower the score (rule of Dec 13, 2026). Dated results apply to the builds shown. A new build or a work update does not add a checkmark.</p></section></aside></div>
<section><h2>Screenshots</h2>${video && !entry.gallery.length ? '<div class="feature-gallery-placeholder"><strong>Screenshots coming soon</strong><p>The video above illustrates the steps. Screenshots from the Android app will follow.</p></div>' : gallery}</section>
<details class="feature-detail-panel"><summary>Technical details and evidence</summary><h2>What completion means</h2><p>${esc(f.roadTo100?.means || 'See “About the progress” for the full scoring requirements.')}</p><p>The original dated test history, failures, scope limits and remaining checks are kept in the <a href="../release-evidence.html#${esc(entry.id)}">full evidence record</a>.</p><p><a href="../testing-status.json">Public readiness data</a> · <a href="../site-data/feature-activity.json">Public activity confirmations</a></p></details>
<footer><a href="../release-evidence.html#features">Back to all features</a> · <a href="../help.html">Help</a><p>Progress describes recorded evidence. It does not promise a completion date.</p></footer></main>${activityDirectoryMarkup()}</body></html>
`;
}
for (const entry of featureDirectory) {
  if (!/^feature-[a-z0-9-]+$/.test(entry.id) || ids.has(entry.id) || names.has(entry.name)) throw Error('Feature IDs and names must be unique.');
  ids.add(entry.id); names.add(entry.name);
  const f = data.features.find(f => f.name === entry.name);
  if (!f || !entry.purpose || !Array.isArray(entry.gallery) || !existsSync(join(root, entry.guide))) throw Error('Incomplete feature directory entry.');
  if (entry.demoVideo) {
    const { source, poster, captions, caption } = entry.demoVideo;
    if (!caption?.trim() || ![source, poster, captions].every((file, i) =>
      typeof file === 'string' && /^assets\/videos\/[a-z0-9-]+\.(mp4|jpg|vtt)$/.test(file) &&
      file.endsWith(['.mp4', '.jpg', '.vtt'][i]) && existsSync(join(root, file))
    )) throw Error('Feature video requires local media, a poster, captions and a description.');
  }
  for (const g of entry.gallery) {
    if (!/^assets\/[a-zA-Z0-9/_-]+\.(png|jpe?g|webp)$/.test(g.image) || !existsSync(join(root,g.image)) || !g.alt || !g.caption || !g.platform || !g.build || !Number.isFinite(Date.parse(g.capturedAt)) || !Number.isInteger(g.order)) throw Error('Gallery requires a real local image and capture metadata.');
  }
  const path = join(root, 'features', entry.id + '.html'), html = renderFeature(f, entry);
  if (check) { if (!existsSync(path) || readFileSync(path,'utf8').replace(/\r\n/g, '\n') !== html) throw Error('Feature page is out of date: ' + entry.id); }
  else { mkdirSync(dirname(path), { recursive:true }); writeFileSync(path, html); }
}
if (names.size !== data.features.length) throw Error('Feature directory must cover the complete evidence list.');
console.log(`${featureDirectory.length} feature pages ${check ? 'match' : 'built from'} the unchanged readiness source.`);
