#!/usr/bin/env node
/*
 * Render the archived scoreboard independently of today’s scores.
 * Usage: node site-data/build-scoreboard.js [--check]
 * Only the text between <!--SCOREBOARD--> and <!--/SCOREBOARD--> changes.
 */
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const data = JSON.parse(fs.readFileSync(path.join(root, 'testing-status.json'), 'utf8'));
const { at, tiers, groups } = data.scoreboardHistory;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const lines = [...tiers, ...groups].map(([title, text]) =>
  `<li><strong>${esc(title)}</strong>${text ? ' ' + esc(text) : ''}</li>`);
const html = [
  '<!--SCOREBOARD-->',
  '<section class="evidence-scoreboard" id="scoreboard" aria-labelledby="scoreboard-title" style="margin:18px 0;padding:16px 18px;border:1px solid currentColor;border-radius:10px">',
  `<h2 id="scoreboard-title" style="margin-top:0">Scoreboard history · <time>${esc(at)}</time></h2>`,
  '<p>This earlier snapshot used the scoring rules in effect on that date. It included all 70 features and allowed minor issues at full credit. See <a href="#features">current scores and open issues</a> for the latest review.</p>',
  '<ul>', ...lines, '</ul>',
  '</section>',
  '<!--/SCOREBOARD-->',
].join('\n');
const file = path.join(root, 'release-evidence.html');
const before = fs.readFileSync(file, 'utf8');
let page = before;
if (page.includes('<!--SCOREBOARD-->')) {
  page = page.replace(/<!--SCOREBOARD-->[\s\S]*?<!--\/SCOREBOARD-->/, () => html);
} else {
  const marker = '<!--/HERO-NEWER-->';
  if (!page.includes(marker)) { console.error('hero marker missing'); process.exit(1); }
  page = page.replace(marker, () => marker + '\n        ' + html);
}
if (process.argv.includes('--check')) {
  if (before.replace(/\r/g,'') !== page.replace(/\r/g,'')) { console.error('scoreboard is out of date'); process.exit(1); }
} else fs.writeFileSync(file, page, 'utf8');
console.log('Historical scoreboard:', at);
