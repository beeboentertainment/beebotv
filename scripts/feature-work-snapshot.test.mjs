import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { JSDOM } from 'jsdom';
import { validateSnapshot, activityState, codeEstimate, renderActivity, latestCheckLine } from '../tools/feature-work-snapshot.mjs';
import { readinessAudit, validateReadinessAudit } from '../tools/readiness-audit.mjs';
import { featureId } from '../tools/feature-directory.mjs';
import { aiTestedBlock } from '../tools/ai-tested.mjs';
const require = createRequire(import.meta.url);
const data = JSON.parse(readFileSync(new URL('../testing-status.json', import.meta.url), 'utf8'));
const page = readFileSync(new URL('../release-evidence.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../testing-evidence.css', import.meta.url), 'utf8');
const cards = [...page.matchAll(/<article\b[^>]*class="feature-work-card\b[^>]*>[\s\S]*?<\/article>/g)].map(m => m[0]);
const escape = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const snapshot = JSON.parse(readFileSync(new URL('../site-data/feature-work-snapshot.json',import.meta.url),'utf8'));
const script = readFileSync(new URL('../assets/evidence-tier-tabs.js',import.meta.url),'utf8');
function domAt(time=snapshot.capturedAt) {
 const dom=new JSDOM(page,{url:'http://localhost/release-evidence.html',runScripts:'outside-only'});
 dom.window.Date.now=()=>Date.parse(time);
 dom.window.setTimeout=()=>0;
 dom.window.eval(script);
 return dom;
}

test('dated results separate public devices, private tests and remaining work from the score snapshot', () => {
  const dom = new JSDOM(page);
  const doc = dom.window.document;
  const report = doc.querySelector('#features > #latest-results');
  assert.equal(doc.querySelectorAll('#latest-results').length, 1);
  assert.equal(report.nextElementSibling.id, 'score-snapshot');
  assert.ok(report.nextElementSibling.textContent.includes(data.updatedEastern));
  assert.equal(report.querySelector('time').textContent, data.verifiedResults.updatedEastern);
  assert.ok(doc.querySelector('#site-updated a[href="#latest-results"]'));
  const panels = [...report.querySelectorAll('details')];
  assert.equal(panels.length, data.verifiedResults.groups.length);
  for (const [index, group] of data.verifiedResults.groups.entries()) {
    const panel = panels[index];
    assert.equal(panel.querySelector('summary strong').textContent, group.title);
    const entries = [...panel.querySelectorAll('li')];
    assert.deepEqual(entries.map(row => [...row.children].map(el => el.textContent)),
      group.items.map(({title, when, result, limit}) => [title, when, result, limit]));
  }
  assert.match(panels[0].textContent, /Public downloads/);
  assert.match(panels[1].textContent, /Private Android/);
  assert.equal(report.querySelectorAll('a:not([href^="#"]), img, iframe, script, form').length, 0);
  assert.doesNotMatch(report.textContent, /[0-9a-f]{40}|\.apk\b|[a-z]:[\\/]|github\.com|https?:\/\//i);
  dom.window.close();
});

test('all 70 original feature rows remain unique and obey the existing rubric', () => {
  assert.equal(data.features.length, 70);
  assert.equal(new Set(data.features.map(f => f.name)).size, 70);
  assert.deepEqual(require('../site-data/progress-score.js').problems(data), []);
  for (const feature of data.features.filter(f => !Object.values(f.checks).some(Boolean))) {
    assert.ok(feature.roadTo100.done.includes('Checks passed: none yet.'), feature.name);
  }
  assert.equal((page.match(/<tr id="[^"]+" class="feat tier-/g) || []).length, 70);
});
test('all 70 concise feature cards are visible in the initial generated page', () => {
  assert.equal(cards.length, 70);
  assert.match(page, /id="feature-work-groups"/);
  assert.doesNotMatch(page, /id="feature-work-groups"[^>]*\bhidden/);
  assert.doesNotMatch(page, /class="tier-key-data" hidden/);
});
test('each card preserves its exact score, name and real evidence anchor', () => {
  assert.equal(cards.length, 70);
  for (const f of data.features) {
    const card = cards.find(c => c.includes(`data-feature-name="${escape(f.name)}"`));
    assert.ok(card, f.name);
    assert.ok(card.includes(f.scoreExcluded?.label === 'Not tested' ? '<strong class="feature-work-percent">Not tested</strong>' : `${f.percentComplete}%`), f.name + ' score');
    const target = /class="feature-work-link" href="#([^"]+)"/.exec(card)?.[1];
    assert.ok(target && page.includes(`id="${target}"`), f.name + ' evidence anchor');
    assert.ok(card.includes(escape(f.status)), f.name + ' status');
    if (f.openIssues) assert.match(card, /open known issue|Small things still open: \d/);
  }
});
test('green and lower-percentage sections are adjacent and include every tier', () => {
  assert.match(page, /id="feature-work-green"/);
  assert.match(page, /id="feature-work-below"/);
  assert.ok(page.indexOf('id="feature-work-green"') < page.indexOf('id="feature-work-below"'));
  assert.match(page, /id="feature-work-accepted"/);
});
test('robots use visible state labels and native focusable/tappable details', () => {
  assert.equal((page.match(/<details class="feature-activity"/g) || []).length, 70);
  assert.equal((page.match(/class="work-robot"[^>]*aria-hidden="true"/g) || []).length, 70);
  assert.equal((page.match(/<summary class="activity-toggle\b/g) || []).length, 70);
  assert.match(page, /AI working/);
  assert.match(page, /Not currently worked on/);
  assert.match(page, /Activity not verified/);
  assert.match(page, /not live/i);
});
test('count summaries distinguish automated checks from device/world runs', () => {
  assert.equal((page.match(/class="recorded-checks"/g) || []).length, 70);
  assert.equal((page.match(/class="recorded-device-runs"/g) || []).length, 70);
  assert.match(page, /partial|unknown/i);
  assert.match(page, /dated records|recorded runs/i);
});
test('long evidence is collapsed below prominent charts and feature cards', () => {
  assert.match(page, /<details class="feature-evidence" id="feature-evidence">/);
  assert.ok(page.indexOf('id="platform-matrix"') < page.indexOf('id="feature-work-groups"'));
  // Dec 11, 2026: the current downloads and what is new in them come before the cards; every October and November section sits in ONE
  // collapsed archive at the bottom, and no retired code-completion boxes remain.
  assert.ok(page.indexOf('id="release-changes"') < page.indexOf('id="feature-work-groups"'));
  assert.ok(page.indexOf('id="feature-work-groups"') < page.indexOf('id="older-evidence"'));
  assert.ok(page.includes('<details class="evidence-archive evidence-older" id="older-evidence" data-evidence-older="">'));
  for (const id of ['checked-today', 'needs-device', 'source-merges', 'oct26-open-failures', 'oct29-bounded-update', 'download-device-checks', 'progress', 'history', 'desktop-checks', 'current-pass', 'browser-checks', 'server-checks', 'works-today', 'oct24-runs', 'oct22-runs'])
    assert.ok(page.indexOf('id="' + id + '"') > page.indexOf('id="older-evidence"'), id + ' belongs in the older archive');
  assert.equal((page.match(/id="older-evidence"/g) || []).length, 1);
  assert.doesNotMatch(page, /code-vs-human|id="code-status"|Recorded checks and remaining work|Device and real-world checks recorded/);
});
test('testing FAQ separates full score eligibility from checkmarks and final acceptance', () => {
  const testing = readFileSync(new URL('../testing.html', import.meta.url), 'utf8');
  const faq = JSDOM.fragment(testing).querySelectorAll('.faq-list details');
  const matches = [...faq].filter(item => item.querySelector('summary').textContent === 'Why can a feature have checkmarks and open issues?');
  assert.equal(matches.length, 1);
  const answer = matches[0].querySelector('p').textContent;
  const rule = 'Since Dec 13, 2026, a feature shows 100% when the newest result of every listed check is a pass and nothing important is broken; small things that are still open stay listed on the feature.';
  assert.ok(data.scoring.rule.includes(rule));
  assert.ok(answer.includes(rule), answer);
  assert.match(answer, /covers only the listed checks/);
  assert.match(answer, /Nick’s final acceptance is separate/);
  assert.doesNotMatch(answer, /on any build/i);
});

test('older evidence heading and link include the December scoreboard without misdating the current review', () => {
  const link = page.split('<!--CURRENT-DOWNLOADS-->')[1].split('<!--/CURRENT-DOWNLOADS-->')[0];
  const archive = page.split('id="older-evidence"')[1];
  assert.ok(link.includes('href="#older-evidence"'));
  assert.ok(link.includes('scoreboard'));
  assert.equal(archive.match(/<summary>(.*?)<\/summary>/)[1], 'Older evidence (October to December 2026 and earlier)');
  const note = archive.match(/<p class="evidence-older-note">([^<]+)<\/p>/)[1];
  assert.match(note, /Dec 10, 2026 scoreboard/);
  assert.equal((page.match(/class="evidence-older-note"/g) || []).length, 1);
  assert.ok(!page.includes('October to November 2026') && !page.includes('October and November 2026 or earlier'));
  assert.ok(archive.includes('Scoreboard history · <time>' + data.scoreboardHistory.at + '</time>'));
});

test('confirmed checks label the original rules separately from current scores', () => {
  const { updatedEastern, intro, lists } = data.checksConfirmed;
  const section = page.split('<!--CHECKS-CONFIRMED-->')[1].split('<!--/CHECKS-CONFIRMED-->')[0];
  assert.ok(section.includes('Each “Row score today” uses the current <a href="#meaning-score-title">scoring rules</a>'));
  assert.ok(section.includes('Original guidance (' + updatedEastern + ')</strong> ' + escape(intro)));
  for (const {rule, id} of lists) {
    assert.ok(section.includes('Historical rule (' + updatedEastern + ')</strong> ' + escape(rule)), id);
  }
});

test('card and activity styles include narrow-screen wrapping and visible focus', () => {
  assert.match(css, /\.feature-work-card/);
  assert.match(css, /\.activity-toggle:focus-visible/);
  assert.match(css, /@media[^{}]*max-width[^{}]*\{[\s\S]*?\.feature-work/);
  assert.match(css, /\.activity-inactive/);
  assert.match(css, /\.activity-unknown/);
});
test('public snapshot has exactly the public feature names and no private provenance', () => {
  const path = new URL('../site-data/feature-work-snapshot.json', import.meta.url);
  assert.equal(existsSync(path), true);
  const text = readFileSync(path, 'utf8');
  const snapshot = JSON.parse(text);
  assert.deepEqual(snapshot.features.map(f => f.name).sort(), data.features.map(f => f.name).sort());
  assert.ok(Number.isFinite(Date.parse(snapshot.capturedAt)));
  assert.doesNotMatch(text, /github\.com[^\s"]*\/issues|issuecomment|taskId|\/workspace\/|\b[a-f0-9]{40}\b/i);
  for (const f of snapshot.features) assert.ok([true, false, null].includes(f.active));
});
// The dated data changes over time. Guard public readiness against the previous
// published record rather than pinning the live data to an obsolete November 7 snapshot.
// Dec 8, 2026: Nick removed TalkBack from the Accessibility row's name; older published snapshots still use the old name.
const RENAMED={'Accessibility choices (large text, high contrast, reduced motion, TalkBack)':'Accessibility choices (large text, high contrast, reduced motion)'};
const renameRows=(d)=>{for(const f of d.features)if(RENAMED[f.name])f.name=RENAMED[f.name];return d;};
const PRIOR14=renameRows(JSON.parse(execFileSync('git',['show','95ac8f2433c57dd9cf30a7d172609ddabab3c5d1:testing-status.json'],{cwd:new URL('..',import.meta.url),encoding:'utf8',maxBuffer:10*1024*1024,windowsHide:true})));
// Dec 28, 2026: one label for phone speakers everywhere. The feature is in the public Android app and people have listened to it, so its row says Beta like the pages about it.
const RELABELLED={'Wireless speakers':'Beta'};
test('new evidence preserves availability and final acceptance while requiring recorded support for new checks',()=>{
 for(const old of PRIOR14.features){
  const current=data.features.find(f=>f.name===old.name);
  assert.equal(current.status,RELABELLED[old.name]||old.status,old.name+': no release inferred');
  assert.ok(!(current.checks['Ready to call Available']&&!old.checks['Ready to call Available']),old.name+': no new owner acceptance');
  // A breaking open issue costs at least 1 of the 99 points (Dec 28, 2026); minor issues (openIssuesMinor, Nick Dec 8, 2026) cost nothing.
  if((current.openIssues||0)-(current.openIssuesMinor||0)>0)assert.ok(current.percentComplete<=98,old.name+': unresolved failure costs points');
  for(const check of ['Real device','Real-world check','Emulator']){
   if(current.checks[check]&&!old.checks[check]){
    assert.ok(current.deviceTests.some(r=>r.result==='PASS'&&r.ticks?.includes(check)&&r.sourceCommentIds?.length&&/PUBLIC/.test(r.build)),old.name+': new '+check+' needs a dated public-build report');
   }
  }
 }
 const car=data.features.find(f=>f.name==='Car party (host and passengers)');
 assert.equal(car.checks['Real-world check'],false,'untried passenger video must not receive whole-feature real-world credit');
 // Dec 13, 2026 (Nick): joining with no internet moved to the later list, so it no longer holds the score. It must stay named as not working.
 assert.ok(car.percentCap===undefined&&/no internet/.test(car.plannedLater),'Car party names joining with no internet as planned for later');
 const tv=data.features.find(f=>f.name==='Android TV and Fire TV screens');
 assert.equal(tv.checks['Real device'],true);assert.equal(tv.checks['Real-world check'],false);
});

test('evidence updates preserve every previously published owner and device observation',()=>{
 for(const old of PRIOR14.features){
  const current=data.features.find(f=>f.name===old.name);
  for(const key of ['ownerTests','deviceTests']){
   const records=new Set((current[key]||[]).map(r=>JSON.stringify(r)));
   for(const record of old[key]||[])assert.ok(records.has(JSON.stringify(record)),old.name+': preserve '+key+' dated '+record.date);
  }
 }
});

test('the newest same-day real-device failure stays visible ahead of an earlier pass',()=>{
 const f={name:'Dated example',checks:{},deviceTests:[
  {date:'Nov 14, 2026, 2:07 AM Eastern',reportedAt:'2026-11-14T07:07:00Z',device:'Real TV',build:'PUBLIC build',result:'PASS',evidence:'Earlier pairing passed'},
  {date:'Nov 14, 2026, 3:38 AM Eastern',reportedAt:'2026-11-14T08:38:00Z',device:'Real TV',build:'PUBLIC build',result:'FAIL',evidence:'Later search failed'}
 ]};
 const html=aiTestedBlock(f,{},{});
 assert.ok(html.includes('Later search failed'));
 assert.ok(!html.includes('Earlier pairing passed'));
 const legacy=structuredClone(f);for(const r of legacy.deviceTests)delete r.reportedAt;
 assert.ok(aiTestedBlock(legacy,{},{}).includes('Later search failed'));
});

test('every feature card face shows a Latest check line, with honesty when nothing is newer than the public build',()=>{
 assert.equal((page.match(/class="feature-work-latest">Latest check: /g)||[]).length,70);
 for(const f of data.features){
  const card=cards.find(c=>c.includes(`data-feature-name="${escape(f.name)}"`));
  assert.ok(card.includes('Latest check:'),f.name);
  if(!f.latestCheck)assert.ok(card.includes('Not checked yet'),f.name);
 }
 const wireless=cards.find(c=>c.includes('data-feature-name="Wireless speakers"'));
 assert.ok(wireless.includes(escape(data.features.find(f=>f.name==='Wireless speakers').latestCheck.at)));
 const androidBuild=JSON.parse(readFileSync(new URL('../downloads/app-build.json',import.meta.url),'utf8'));
 assert.match(wireless,/PASS/,'the newest result is shown');
 assert.match(cards.find(c=>c.includes('data-feature-name="Online games (play with others)"')),/FAIL/,'newer failure is visible rather than an old accepted result');
 const currentCheck={name:'Chromecast',group:'Android phone app',latestCheck:{at:androidBuild.publishedAtEastern}};
 assert.doesNotMatch(latestCheckLine(currentCheck,data),/Nothing newer than/);
});
test('Checked today lists every receipt since Nov 8, 12:02 PM, with where it landed, and publishes no private links',()=>{
 assert.match(page,/id="checked-today"/);
 const start=page.indexOf('id="checked-today"');
 const section=page.slice(start,page.indexOf('</section>',start));
 assert.ok(data.checkedToday.items.length>=70);
 assert.equal((section.match(/<li>/g)||[]).length,data.checkedToday.items.length);
 for(const id of ['6739703832','6740330602','6740490436','6740961540','6739366247','6741362989','6742969006','6731971385','6727088817','6726779418','6726485009'])assert.ok(section.includes(id),id);
 for(const word of ['Read It To Me','Wireless speakers','Drop Four','Tic-Tac-Toe','Reversi','ingerprint','F32','updated itself','installer']) assert.ok(section.includes(word),word);
 for(const it of data.checkedToday.items){assert.ok(/^(MOVED|RECORDED|LISTED|NOT SCORED|NOT COUNTED)/.test(it.landed),it.id+' landing');assert.ok(it.at&&it.what&&it.build&&it.device&&it.result,it.id);}
 const privateName=new RegExp('beebo-app-'+'private');assert.ok(!privateName.test(page));
 assert.ok(!privateName.test(JSON.stringify(data)));assert.ok(!/issuecomment/.test(page+JSON.stringify(data)));
});

test('the dated percentage audit accounts for all 70 rows and keeps evidence gaps explicit',()=>{
 validateReadinessAudit(data);
 assert.equal(readinessAudit.features.length,70);
 assert.equal(readinessAudit.features.filter(f=>f.outcome==='evidence-gap').length,7);
 // Each row compares against the immediately preceding published evidence update on November 19.
 const prior=renameRows(JSON.parse(execFileSync('git',['show','65f6473a7ecd2da355ba11d42c851571c9693b27:testing-status.json'],{cwd:new URL('..',import.meta.url),encoding:'utf8',maxBuffer:10*1024*1024,windowsHide:true})));
 for(const current of data.features){
  const previous=prior.features.find(f=>f.name===current.name);
  const row=readinessAudit.features.find(f=>f.featureId===featureId(current));
  assert.equal(row.scoreBefore,previous.percentComplete,current.name+' before');
  assert.equal(row.scoreAfter,current.percentComplete,current.name+' after');
 }
 assert.match(page,/id="percentage-audit"/);
 for(const row of readinessAudit.features){
  const detail=readFileSync(new URL('../features/'+row.featureId+'.html',import.meta.url),'utf8');
  assert.ok(detail.includes(escape(row.summary)),row.featureId);
  assert.ok(detail.includes(readinessAudit.updatedEastern),row.featureId);
 }
 const missing=structuredClone(readinessAudit);missing.features.pop();assert.throws(()=>validateReadinessAudit(data,missing));
 const wrong=structuredClone(readinessAudit);wrong.features[0].scoreAfter++;assert.throws(()=>validateReadinessAudit(data,wrong));
});
test('legacy 100% code estimates with outstanding required work are visibly qualified',()=>{
 const contradicted=data.features.filter(f=>codeEstimate(f));
 assert.ok(contradicted.length>0); // Nov 10, 2026: rows with a 100% code estimate gained open issues (one in the review, three by Nick's decision, one in the daytime record: Android TV and Fire TV screens)
 for(const f of contradicted){const card=cards.find(c=>c.includes(`data-feature-name="${escape(f.name)}"`));assert.ok(card.includes('Legacy code estimate is unverified'),f.name);}
 const method=data.codeVsHuman.method;
 for(const fact of ['Built and Automated tests checks','Real device, Real-world check and Ready to call Available','Group figures are the average of their features and are never rounded up to 100','Remaining counts are open road-to-100 items','All 70 features are counted, including those that are planned or on hold'])assert.ok(method.includes(fact),fact);
 const generator=readFileSync(new URL('../site-data/build-what-we-offer.js',import.meta.url),'utf8');
 assert.doesNotMatch(generator,/\$\{c\.waiting\} code complete/);
});

test('all recorded device/world percentages and summary averages follow their actual checkmarks',()=>{
 const average=values=>{const value=values.reduce((a,b)=>a+b,0)/values.length;return value===100?100:Math.min(99,Math.round(value));};
 for(const feature of data.features){
  const expected=Math.floor(100*['Real device','Real-world check','Ready to call Available'].filter(key=>feature.checks[key]).length/3);
  assert.equal(feature.realWorldDonePercent,expected,feature.name);
  assert.equal(feature.codeItemsLeft,feature.roadTo100.remaining.filter(item=>item.kind==='CODE').length,feature.name);
 }
 for(const group of data.codeVsHuman.groups){
  const rows=data.features.filter(feature=>feature.group===group.name);
  assert.equal(100-group.humanTestingLeft,average(rows.map(feature=>feature.realWorldDonePercent)),group.name);
  for(const row of group.features)assert.equal(row.humanTestingLeft,100-data.features.find(feature=>feature.name===row.name).realWorldDonePercent,row.name);
 }
 assert.equal(data.codeVsHuman.overall.humanTestingDone,average(data.features.map(feature=>feature.realWorldDonePercent)));
 assert.equal(data.codeVsHuman.overall.codeItemsLeft,data.features.reduce((total,feature)=>total+feature.codeItemsLeft,0));
});

test('current summaries show code completion as unknown and preserve the dated progress report',()=>{
 // The Nov 26 code-completion boxes are retired from release-evidence.html (Dec 11, 2026); the data key stays for the other pages.
 assert.ok(!page.includes('id="code-status"')&&!page.includes('id="code-vs-human"')&&!page.includes('<!--CODE-STATUS-SUMMARY-->'));
 for(const feature of data.features)assert.equal(feature.codeCompletionPercent,null,feature.name);
 const report=readFileSync(new URL('../progress-update.html',import.meta.url),'utf8');
 assert.equal((report.match(/<!--CURRENT-EVIDENCE-->/g)||[]).length,1);
 assert.ok(report.includes(`The ${data.updatedEastern} weighted snapshot averaged ${data.overallAveragePercent}% across ${data.scoredFeatureCount} of ${data.features.length} features.`));
 assert.match(report, /listed checks passed.*release-evidence\.html#checklist-scores/);
 assert.ok(report.includes(`Device and real-world checklist records: ${data.codeVsHuman.overall.humanTestingDone}%.`));
 assert.match(report,/The report below is dated history/);
 assert.match(report,/October 23 and October 24/);
});
test('activity validation rejects assignment, invalid timestamps and private provenance',()=>{
 assert.deepEqual(validateSnapshot(snapshot,data.features),[]);
 for(const modify of [s=>s.features[1].stage='Assigned',s=>s.features[1].confirmedAt='2027-01-01T00:00:00Z',s=>s.features[1].reason='https://github.com/private/issues/1',s=>s.recordsCutoff='unknown',s=>s.features.push(s.features[0])]){
  const altered=structuredClone(snapshot);modify(altered);assert.ok(validateSnapshot(altered,data.features).length);
 }
});
test('active, inactive, unknown and expired activity remain distinct without changing readiness',()=>{
 const row=snapshot.features.find(f=>f.active===true);
 assert.equal(activityState(row,snapshot),'active');
 assert.equal(activityState({...row,active:false},snapshot),'inactive');
 assert.equal(activityState({...row,active:null},snapshot),'unknown');
 for(const time of ['invalid','2027-01-01T00:00:00Z','2026-01-01T00:00:00Z'])assert.equal(activityState(row,snapshot,time),'unknown');
 const rendered=renderActivity({...row,active:false,stage:'Not active',reason:'Accepted; no current repair task.'},snapshot,'fixture');
 assert.match(rendered,/activity-inactive/);assert.match(rendered,/Not currently worked on/);assert.match(rendered,/Accepted; no current repair task/);
});
test('counted source executions exclude skipped cases and retain failed diagnostics',()=>{
 const counted=snapshot.features.filter(f=>f.tests.automated.executions?.length);
 assert.ok(counted.length>0);
 assert.ok(counted.some(f=>f.tests.automated.executions.some(r=>r.failed>0)));
 assert.ok(counted.some(f=>f.tests.automated.executions.some(r=>r.skipped>0)));
 for(const f of counted){const c=f.tests.automated;assert.equal(c.runs,c.executions.length);assert.equal(c.assertions,c.executions.reduce((n,r)=>n+r.passed+r.failed,0));assert.equal(c.coverage,'partial');}
 assert.equal(snapshot.features.find(f=>f.name==='Story Studio').tests.automated.assertions,240);
 assert.match(snapshot.integrationNote,/537/);assert.match(snapshot.integrationNote,/not 537 device runs/);
 assert.ok(data.features.every(f=>!f.sourceUpdate || Date.parse(f.sourceUpdate.asOf)<=Date.parse(snapshot.recordsCutoff)),'latest included source evidence fits the stated cutoff');
 assert.match(snapshot.integrationNote,/reconciliations ended at 3:58 PM and 3:55 PM/);
});
test('tier filtering, Escape and evidence links update the rendered DOM coherently',()=>{
 const dom=domAt();try{
  const {document:d,KeyboardEvent,MouseEvent}=dom.window;
  const green=d.querySelector('[data-tier-chip="green"]');green.click();
  assert.equal(d.querySelectorAll('.feature-work-card:not([hidden])').length,data.features.filter(f=>f.percentComplete>=90&&f.percentComplete<99).length);
  assert.equal(green.getAttribute('aria-pressed'),'true');
  green.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  assert.equal(d.querySelectorAll('.feature-work-card:not([hidden])').length,70);assert.equal(d.activeElement,green);
  const first=d.querySelector('.feature-work-link');first.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}));
  assert.equal(d.querySelector('#feature-evidence').open,true);
  const target=d.getElementById(first.hash.slice(1));assert.ok(target);assert.equal(target.closest('tbody').hidden,false);
 }finally{dom.window.close();}
});
test('native expanders support click and focus while long evidence starts collapsed',()=>{
 const dom=domAt();try{const d=dom.window.document;
  for(const el of d.querySelectorAll('.evidence-archive,.feature-evidence,.feature-work-details,.feature-activity'))assert.equal(el.open,false);
  const summary=d.querySelector('.activity-toggle');summary.focus();assert.equal(d.activeElement,summary);assert.ok(summary.getAttribute('aria-describedby'));assert.ok(summary.title);
  summary.click();assert.equal(summary.parentElement.open,true);summary.click();assert.equal(summary.parentElement.open,false);
 }finally{dom.window.close();}
});
test('stale snapshots become visibly neutral in the rendered DOM',()=>{
 const dom=domAt('2027-01-01T00:00:00Z');try{const d=dom.window.document;
  assert.equal(d.querySelectorAll('.feature-activity[data-activity="active"]').length,0);
  assert.equal(d.querySelectorAll('.feature-activity[data-activity="unknown"]').length,70);
  assert.equal(d.querySelector('.activity-stale-note').hidden,false);
  assert.ok([...d.querySelectorAll('[data-activity-label]')].every(n=>n.textContent==='Activity not verified'));
 }finally{dom.window.close();}
});
test('every newly displayed card link has a real destination and evidence survives relocation',()=>{
 const dom=domAt();try{const d=dom.window.document;
  const aboutLinks=[];
  for(const a of d.querySelectorAll('.feature-work-card a')){
   const href=a.getAttribute('href');
   if(href.startsWith('#'))assert.ok(d.getElementById(a.hash.slice(1)),a.textContent);
   else {
    const id=a.closest('.feature-work-card').dataset.featureId;
    assert.match(id,/^feature-[a-z0-9-]+$/);
    assert.equal(href,`features/${id}.html`);
    assert.ok(existsSync(new URL('../'+href,import.meta.url)),a.textContent);
    aboutLinks.push(href);
   }
  }
  assert.equal(aboutLinks.length,70);assert.equal(new Set(aboutLinks).size,70);
  const baseline=new JSDOM(execFileSync('git',['show','debf65d2c47fb8900dbaa0d71994c3dba473e8aa:release-evidence.html'],{cwd:new URL('..',import.meta.url),encoding:'utf8',maxBuffer:10*1024*1024,windowsHide:true}));
  try{
   for(const el of baseline.window.document.querySelectorAll('section[id]'))if(!['code-status','code-vs-human'].includes(el.id))assert.ok(d.getElementById(el.id),'retained section '+el.id);
   const links=new Set([...d.querySelectorAll('a[href]')].map(a=>a.getAttribute('href')));
   for(const a of baseline.window.document.querySelectorAll('a[href]'))assert.ok(links.has(a.getAttribute('href')),'retained evidence link '+a.getAttribute('href'));
   const normalized=el=>el.textContent.replace(/\s+/g,' ').trim();
   for(const id of ['oct22-runs','release-checks-oct19','release-checks-oct18','published-run','oct29-bounded-update'])assert.equal(normalized(d.getElementById(id)),normalized(baseline.window.document.getElementById(id)),'retained evidence text '+id);
  }finally{baseline.window.close();}
  assert.ok(d.querySelector('#platform-matrix'));assert.equal(d.querySelector('#code-vs-human'),null);assert.ok(d.querySelector('#older-evidence #works-today'));assert.ok(d.querySelector('#works-today').closest('details'));
 }finally{dom.window.close();}
});

test('retired, switched-off, not-ready, not-submitted and not-tested rows stay listed but are not counted in any average (Nick, Dec 11 and Dec 13, 2026)', () => {
  const P = require('../site-data/progress-score.js');
  const out = data.features.filter(f => P.isExcluded(f));
  assert.deepEqual(out.map(f => f.name).sort(), ['3D characters and story videos', 'Beebo Play (hosted game servers)', 'Google Assistant and Alexa', 'Google Play version', 'Linux desktop app', 'Linux server (headless, Docker)', 'Managed hosting', 'Phone Help (show your screen to another phone)', 'Portrait Party (turn a photo into a card)', 'Rewards, ads and credit', 'Stream from my PC (old button)', 'Walkie-talkie from anywhere', 'macOS desktop']);
  assert.deepEqual(out.map(f => f.scoreExcluded.label).sort(), ['Not ready', 'Not ready', 'Not ready', 'Not ready', 'Not submitted', 'Not tested', 'Not tested', 'Not tested', 'Retired', 'Switched off', 'Switched off', 'Switched off', 'Switched off']);
  for (const f of out) assert.ok(f.percentComplete < 90 && (P.isNotTested(f) || !/^(Available|Beta)/.test(f.status)), f.name);
  assert.equal(data.scoredFeatureCount, data.features.length - out.length);
  const scored = data.features.filter(f => !P.isExcluded(f));
  const avg = list => Math.round(list.reduce((s, f) => s + f.percentComplete, 0) / list.length);
  assert.equal(data.overallAveragePercent, avg(scored));
  assert.equal(data.groupAveragePercent['Android phone app'], avg(scored.filter(f => f.group === 'Android phone app')));
  // a row that is not excluded again counts again; an excluded row never moves an average
  const copy = structuredClone(data);
  copy.features.find(f => f.name === 'Stream from my PC (old button)').percentComplete = 100;
  assert.equal(P.recompute(copy).groups['Android phone app'], data.groupAveragePercent['Android phone app']);
  delete copy.features.find(f => f.name === 'Stream from my PC (old button)').scoreExcluded;
  assert.notEqual(P.recompute(copy).overall + ':' + P.recompute(copy).scored, data.overallAveragePercent + ':' + data.scoredFeatureCount);
  // nothing is hidden: the page names every excluded row with its status
  const note = page.slice(page.indexOf('id="retired-or-not-offered"'));
  const aside = note.slice(0, note.indexOf('</aside>'));
  for (const f of out) assert.ok(aside.includes('<strong>' + escape(f.name) + '</strong> — ' + f.scoreExcluded.label), f.name);
  for (const f of out) assert.ok(cards.find(c => c.includes('data-feature-name="' + escape(f.name) + '"')).includes('<strong>' + f.scoreExcluded.label + '. Listed, but not counted in the scores.</strong>'), f.name);
  assert.ok(page.includes('Listed but not counted in the scores'));
  assert.ok(page.indexOf('class="feature-count-line"') < page.indexOf('class="status-legend"'));
  assert.ok(page.includes('57 of the 70 features are counted in the scores. 13 are listed but not counted'));
  // the rise of the average is explained by the count, not by passes
  const oldCount = structuredClone(data);
  for (const f of oldCount.features) if (f.scoreExcluded && !['Google Play version', 'Phone Help (show your screen to another phone)', 'Stream from my PC (old button)'].includes(f.name)) delete f.scoreExcluded;
  assert.ok(page.includes('If those ten rows still counted, the average would be ' + P.recompute(oldCount).overall + '%.'));
  // the three platforms nobody here can run show words, not a percentage, and their group claims no average
  for (const f of out.filter(P.isNotTested)) {
    assert.match(f.scoreExcluded.note, /we have no (Linux computer|Mac)/, f.name);
    const row = page.split('<tr id="' + featureId(f) + '"')[1].split('</tr>')[0];
    assert.ok(row.includes('<strong>Not tested</strong>') && !row.includes('<strong>' + f.percentComplete + '%'), f.name);
  }
  assert.equal(data.groupAveragePercent['Other systems'], undefined);
  assert.match(page, /<h3>Other systems · no feature counted \(3 listed but not counted\)<\/h3>/);
});

test('listed score and pass fraction agree with the reducer on every summary and detail page', () => {
  const P = require('../site-data/progress-score.js');
  const failures = [];
  const cases = new Set();
  const banner = page.split('<!--READY-BANNER-->')[1].split('<!--/READY-BANNER-->')[0];
  assert.equal(data.features.length, 70);
  for (const f of data.features) {
    const id = featureId(f);
    const score = P.percentFor(f, data.scoring);
    assert.equal(f.percentComplete, score, id);
    const list = f.listedChecks || [];
    const passed = list.filter(c => c.result === 'Pass').length;
    const start = page.indexOf('<tr id="' + id + '"');
    assert.ok(start >= 0, id);
    const summary = page.slice(start, page.indexOf('</tr>', page.indexOf('<tr class="feature-notes"', start)));
    const detail = readFileSync(new URL('../features/' + id + '.html', import.meta.url), 'utf8');
    if (P.isNotTested(f)) assert.ok(summary.includes('<strong>Not tested</strong>') && detail.includes('<strong>Not tested</strong>'), id);
    else {
      assert.equal(summary.match(/class="done-cell"[^>]*><strong>(\d+)%/)?.[1], String(score), id);
      assert.ok(detail.includes('aria-label="Recorded readiness">' + score + '%</progress>'), id);
    }
    const sections = [
      summary.match(/<div class="th-sec listed-checks">([\s\S]*?)<\/div>/)?.[1],
      detail.match(/<section><h2>Listed checks([\s\S]*?)<\/section>/)?.[1],
    ];
    for (const [i, section] of sections.entries()) {
      assert.ok(section, id);
      if (list.length) assert.ok(section.includes(passed + ' of ' + list.length + ' passed'), id);
      else assert.match(section, /No checks are listed/);
      const text = section.match(/<p>(.*?)<\/p>/)?.[1];
      if (P.isNotTested(f)) assert.ok(text?.includes('Not tested, so no feature score is shown.') && !/\d%/.test(text), id);
      else if (!text?.includes('Feature score <strong>' + score + '%</strong>') ||
          (score < 100 && text.includes('100%'))) failures.push(id + (i ? ' detail' : ' summary'));
      if (score === 100) assert.equal(P.breakingIssues(f), 0, id);
    }
    if (score === 100) {
      const item = banner.split('href="#' + id + '"')[1].split('</li>')[0];
      assert.ok(!item.includes('issues still open'), id);
    }
    if (list.length && passed === list.length) {
      if (score === 100) cases.add('full');
      if (score === 99 && f.percentCap === 99) cases.add('99 cap');
      if (score < 90 && f.percentCap === score) cases.add('lower cap');
      if (passed === 8 && P.breakingIssues(f) === 1 && score === 90) cases.add('8 passes with failure');
    }
  }
  assert.deepEqual(cases, new Set(['full', 'lower cap']));
  assert.deepEqual(failures, []);
});

test('listed score distinguishes the November audit from the immediately preceding Music score', () => {
  const m = data.features.find(f => f.name.startsWith('Music on the phone'));
  const id = featureId(m);
  const detail = readFileSync(new URL('../features/' + id + '.html', import.meta.url), 'utf8');
  const audit = page.split('id="percentage-audit"')[1].split('href="features/' + id + '.html"')[1].split('</li>')[0];
  for (const text of [audit, detail]) {
    assert.match(text, /Nov 19, 2026 baseline 90% · Current score 100%/);
    assert.match(text, /Dec 11, 2026.*100%.*Dec 12, 2026.*90%/);
    assert.doesNotMatch(text, /90% retained/);
  }
});

test('Music closes the keyboard problem on 2.11 and the film handoff failure on 2.12', () => {
  const m = data.features.find(f => f.name.startsWith('Music on the phone'));
  const id = featureId(m);
  assert.deepEqual([m.openIssues, m.openIssuesMinor, m.issueReview.minor.length, m.issueReview.breaking.length, m.percentComplete], [4, 4, 4, 0, 100]); // Dec 28, 2026: Repeat all is off again after the app was closed (small)
  assert.match(m.issueReview.closed[0].issue, /Dec 13, 2026.*Android 2\.09 \(build 182\).*film took over.*older song.*not proven/);
  assert.match(m.issueReview.closed[0].evidence, /Galaxy S24 Ultra with the public Android 2\.12 \(build 185\), Dec 14, 2026.*same song went on from 23 seconds/);
  assert.match(m.issueReview.closed[1].issue, /Android 2\.11 \(build 184\).*album radio stopped/);
  assert.match(m.issueReview.closed[1].evidence, /Android 2\.12 \(build 185\), Dec 14, 2026/);
  assert.match(m.issueReview.closed[2].issue, /search keyboard covered Pause/);
  assert.match(m.issueReview.closed[2].evidence, /Passed on a Pixel 3 on the public Android 2\.11 \(build 184\), Dec 13, 2026/);
  assert.match(JSON.stringify(m.issueReview.minor), /jumps to the top.*message.*cut off/);
  assert.match(m.issueReview.history[0].minor[0].issue, /Dec 11, 2026.*album/);
  assert.match(m.issueReview.history[1].minor[0].issue, /Away Cast/);
  const checklist = JSON.parse(readFileSync(new URL('../site-data/checklist-scores.json', import.meta.url)));
  const checks = checklist.platforms.flatMap(p => p.features.flatMap(g => g.checks));
  for (const [number, result, build, scope] of [['116','Pass','2.07/180',/Resume.*film/], ['163','Pass','2.01/174',/Dec 12, 2026.*keyboard.*Pause.*2\.11 \(build 184\).*no longer covers Pause/], ['578','Pass','2.12/185',/Earlier pass \(2\.02\/175, Dec 9, 2026\)/], ['579','Pass','2.02/175',/Long Album/]]) {
    const check = checks.find(c => c.id === number);
    assert.deepEqual([check.result, check.build], [result, build], number);
    assert.match(check.scope, scope, number);
  }
  // Every listed check passes again, so the feature is back on the "What we know works" page.
  assert.ok(readFileSync(new URL('../what-works.html', import.meta.url), 'utf8').includes('id="works-' + id + '"'));
});

test('check 192 states the home Wi-Fi goal and still counts as a failure', () => {
  const checklist = JSON.parse(readFileSync(new URL('../site-data/checklist-scores.json', import.meta.url)));
  const check = checklist.platforms.flatMap(p => p.features.flatMap(g => g.checks)).find(c => c.id === '192');
  assert.equal(check.name, "Movie Night guests join by QR on the host's home Wi-Fi. Opened from outside, the invite says so.");
  assert.deepEqual([check.result, check.build, check.date], ['Fail', '0.1.176', 'Dec 14, 2026']);
  assert.match(check.scope, /^Windows 0\.1\.176\. At home.*one guest joined.*From another house.*Page not found.*stays a failure.*This is the goal of the check since Dec 13, 2026/);
});

test('listed pass provenance distinguishes recorded builds from dated website checks without a build', () => {
  const games = data.features.find(f => f.name === 'Website and browser games');
  const missing = games.listedChecks.filter(c => c.result === 'Pass' && c.build === 'Website build unknown');
  // All three listed checks have a pass whose proof names the website commit (511 in Firefox since Dec 14, 2026), so the row may show 100%.
  assert.deepEqual(missing.map(c => c.id), []);
  assert.deepEqual(games.listedChecks.filter(c => /^Website commit /.test(c.build)).map(c => [c.id, c.build, c.date]), [['511', 'Website commit ad59fc4d', 'Dec 14, 2026'], ['572', 'Website commit f2370886', 'Dec 13, 2026'], ['573', 'Website commit f2370886', 'Dec 13, 2026']]);
  assert.equal(games.percentComplete, 100);
  const views = f => {
    const id = featureId(f);
    const summary = page.split('<tr id="' + id + '"')[1].split('<tr id="')[0];
    const detail = readFileSync(new URL('../features/' + id + '.html', import.meta.url), 'utf8');
    return [summary, detail];
  };
  for (const html of views(games)) {
    const section = html.match(/<[^>]+>Listed checks[\s\S]*?<\/ul>/)[0];
    assert.doesNotMatch(section, /build build/i);
    assert.equal(section.match(/\(website build unknown, /g), null);
    assert.equal(section.match(/\(website commit ad59fc4d, Dec 14, 2026\)/g)?.length, 1);
    assert.equal(section.match(/\(website commit f2370886, Dec 13, 2026\)/g)?.length, 2);
    for (const c of missing) {
      const item = section.split(escape(c.name))[1].split('</li>')[0];
      assert.ok(item.includes('(website build unknown, ' + c.date + ')'), c.id);
    }
  }
  const music = data.features.find(f => f.name.startsWith('Music on the phone'));
  for (const html of views(music)) {
    const item = html.split('Music search, playback, Next, pause, queue and Start radio')[1].split('</li>')[0];
    assert.match(item, /\(build 2\.01\/174, Nov 30, 2026\)/);
    assert.doesNotMatch(item, /build not recorded/i);
  }
  const banner = page.split('<!--READY-BANNER-->')[1].split('<!--/READY-BANNER-->')[0];
  const guide = page.split('How the percentage works.</strong>')[1].split('</p>')[0];
  for (const text of [banner, guide]) {
    assert.doesNotMatch(text, /build and date of each pass|each pass is shown with its build and date/i);
    assert.match(text, /build labels where recorded/i);
  }
  assert.ok(banner.includes(featureId(games)));
  assert.match(guide, /website build is unknown for 2 website checks of Dec 9, 2026/);
  const works = readFileSync(new URL('../what-works.html', import.meta.url), 'utf8');
  assert.doesNotMatch(works.split('<!--WHAT-WORKS-->')[0], /build and date of each pass|on which build, and when/i);
  const card = works.split('id="works-' + featureId(games) + '"')[1].split('</article>')[0];
  assert.equal(card.match(/Passed on website commit ad59fc4d, Dec 14, 2026/g)?.length, 1);
  assert.equal(card.match(/Passed on website commit f2370886, Dec 13, 2026/g)?.length, 2);
});

test('important open issues cost points; small ones stay listed and no longer hold it (Nick, Dec 13, 2026)', () => {
  const P = require('../site-data/progress-score.js');
  const rows = [
    ['Playing films, seeking, picture-in-picture', 11, 90, 28],
    ['Audiobooks', 6, 93, 11], ['Campsite games', 4, 97, 6],
    ['Keyboard and screen-reader support', 2, 100],
    ['Campsite host start and stop', 8, 100], ['Music on the PC (library, mixes, desktop player)', 1, 100],
    ['Our own servers and DNS', 1, 100], ['Website and browser games', 1, 100],
  ];
  const banner = page.split('<!--READY-BANNER-->')[1].split('<!--/READY-BANNER-->')[0];
  for (const [name, minor, score, total = minor] of rows) {
    const f = data.features.find(x => x.name === name);
    assert.deepEqual([f.openIssues, f.openIssuesMinor || 0, f.percentComplete], [total, minor, score], name);
    assert.ok(P.allListedPass(f), name);
    assert.equal(P.percentFor(f, data.scoring), score);
    assert.equal(banner.includes(featureId(f)), score === 100, name);
    assert.ok(P.percentFor({...f, openIssuesMinor: 0}, data.scoring) <= Math.min(97, score), name);
  }
  // every small issue is on the feature's row, card and own page, with the plain count line and its text
  for (const f of data.features.filter(x => x.openIssuesMinor > 0)) {
    const id = featureId(f), line = 'Small things still open: ' + f.openIssuesMinor;
    const card = cards.find(c => c.includes(`data-feature-name="${escape(f.name)}"`));
    const row = page.split('<tr id="' + id + '"')[1].split('</tbody>')[0];
    const own = readFileSync(new URL('../features/' + id + '.html', import.meta.url), 'utf8');
    for (const html of [card, row, own]) {
      assert.ok(html.includes(line), id);
      for (const i of f.issueReview.minor) assert.ok(html.includes(escape(i.issue)) && html.includes('Why it is small: ' + escape(i.evidence)), id + ': ' + i.issue);
    }
    assert.doesNotMatch(JSON.stringify(f.issueReview.minor), /#\d{3}|[0-9a-f]{9,}|github|\.js\b|@|\b\d{1,3}(?:\.\d{1,3}){3}\b/, id);
  }
  // Dec 20, 2026: Packing List left 100% (a phone's right to join runs out after seven days, an important open problem).
  assert.equal(data.features.filter(f => f.percentComplete === 100).length, 31); // Dec 28, 2026: Podcasts and radio, Campsite games and Beebo Relay left 100%.
  // today's known failures: none of these features may show 100%
  // (Dec 21, 2026: the Chromecast issue "did not find the TV again" is closed by check 322 passing 3 of 3 on Android 2.16; Playing films' slow-jump issue is closed by 11 of 11 fast jumps.)
  for (const [name, text] of [['Chromecast', /A long film lost the TV after 3 to 8 minutes/], ['Audiobooks', /closing the small player puts the old place back/], ['Playing films', /Four listed films could not be played/], ['Library, player and web player', /A tap on Play jumped the film/]]) {
    const f = data.features.find(x => x.name.startsWith(name));
    assert.ok(f.percentComplete <= 98 && f.issueReview.breaking.some(i => text.test(i.issue)), name);
  }
  // Dec 13, 2026: a newer failure on a listed check, or a new breaking issue, takes a row down to the cap.
  const opening = data.features.find(f => f.name === 'Opening the app and the five tabs');
  assert.deepEqual([opening.previousPercent, opening.percentComplete, opening.openIssues, opening.openIssuesMinor], [100, 100, 2, 2]);
  const keep = opening.listedChecks.find(c => c.id === '73');
  assert.deepEqual([keep.result, keep.build, keep.date], ['Pass', '2.12/185', 'Dec 14, 2026']);
  // Dec 14, 2026: Library health lost its 98% limit only after the all-clear page was seen. Away from home keeps its older open issues.
  const health = data.features.find(f => f.name === 'Library health');
  assert.deepEqual([health.previousPercent, health.percentComplete, health.percentCap, health.openIssues], [98, 100, undefined, 1]);
  assert.match(health.lastTested, /^Dec 14, 2026, 6:53 PM Eastern · PUBLIC Android 2\.13 \(build 186\).*“All clear”/, 'the last missing view was seen before the limit went away');
  const away = data.features.find(f => f.name.startsWith('Away from home'));
  assert.deepEqual([away.percentComplete, away.openIssues, P.breakingIssues(away)], [90, 11, 10]);
  const online = data.features.find(f => f.name === 'Online games (play with others)');
  assert.deepEqual([online.previousPercent, online.percentComplete, online.openIssues], [90, 90, 2]);
  assert.doesNotMatch(page, /An open issue always caps the score at 90%/);
  // Dec 13, 2026 (Nick): these two holds are lifted. What does not work today stays in plain words on every page that shows the feature.
  for (const [name, later] of [['Car party (host and passengers)', /no internet/], ['Trip Journal link away from home', /through Beebo Relay/]]) {
    const f = data.features.find(x => x.name === name), id = featureId(f);
    assert.equal(P.percentFor(f, data.scoring), 100, name);
    assert.match(f.plannedLater, later, name);
    assert.doesNotMatch(f.status, /^(Available|Beta)/, name);
    const line = 'Planned for later, not working today:</strong> ' + escape(f.plannedLater);
    const row = page.split('<tr id="' + id + '"')[1].split('</tbody>')[0].split('<tr id="')[0];
    const own = readFileSync(new URL('../features/' + id + '.html', import.meta.url), 'utf8');
    const works = readFileSync(new URL('../what-works.html', import.meta.url), 'utf8').split('id="works-' + id + '"')[1].split('</article>')[0];
    for (const html of [row, own, works]) assert.ok(html.includes(line), name);
    assert.match(banner.split('href="#' + id + '"')[1].split('</li>')[0], /One part does not work today and is planned for later/, name);
  }
  assert.deepEqual(data.features.filter(f => f.plannedLater).map(f => f.name), ['Car party (host and passengers)', 'Trip Journal link away from home']);
  const games = data.features.find(f => f.name === rows.at(-1)[0]);
  const clear = {...games, openIssues: 0, openIssuesMinor: 0};
  assert.equal(P.percentFor(clear, data.scoring), 100);
  assert.equal(P.percentFor({...clear, listedChecks: clear.listedChecks.map(c => c.id === '511' ? {...c, build: 'Website build unknown'} : c)}, data.scoring), 99, 'an unknown website build still keeps a row below 100');
  const dated = {...clear, listedChecks: [{id:'1', name:'Example', result:'Pass', build:'2.09/182', date:'Dec 12, 2026'}]};
  assert.equal(P.percentFor(dated, data.scoring), 100);
  assert.equal(P.percentFor({...dated, listedChecks: []}, data.scoring), 90); // no listed check: stays at 90 (Dec 28, 2026)
  assert.equal(P.percentFor({...dated, percentCap: 98}, data.scoring), 98);
  const small = {issueReview: {minor: [{issue: 'A label is cut off.', evidence: 'Looks only.'}]}};
  assert.equal(P.percentFor({...dated, openIssues: 1, openIssuesMinor: 1, ...small}, data.scoring), 100);
  // counted as small but not written out, or with no reason: important
  assert.equal(P.percentFor({...dated, openIssues: 1, openIssuesMinor: 1, issueReview: {}}, data.scoring), 97);
  assert.equal(P.percentFor({...dated, openIssues: 1, openIssuesMinor: 1, issueReview: {minor: [{issue: 'A label is cut off.', evidence: ''}]}}, data.scoring), 97);
  assert.equal(P.percentFor({...dated, openIssues: 2, openIssuesMinor: 1, ...small}, data.scoring), 97);
  for (const [build, ok] of [['Website commit f2370886', true], ['Website build unknown', false], ['Build unrecorded', false], ['Website commit', false], ['commit f2370886', false]]) assert.equal(P.percentFor({...dated, listedChecks: [{...dated.listedChecks[0], build}]}, data.scoring), ok ? 100 : 99, build);
  assert.equal(P.percentFor({...dated, openIssues: 1}, data.scoring), 97);
});

test('the resize problem is closed by a pass in the installed app and stays on record', () => {
  const P = require('../site-data/progress-score.js');
  const f = data.features.find(row => row.name === 'Keyboard and screen-reader support');
  assert.deepEqual([f.previousPercent, f.percentComplete, f.openIssues, f.openIssuesMinor], [100, 100, 2, 2]);
  assert.deepEqual(f.issueReview.breaking, []);
  assert.equal(f.issueReview.minor.length, 2); // Dec 28, 2026: the Cast button's double Tab stop
  assert.equal(P.percentFor(f, data.scoring), 100);
  assert.equal(P.percentFor({...f, openIssues: 3}, data.scoring), 74);
  assert.ok(P.allListedPass(f));
  assert.equal(f.listedChecks.length, 8);
  assert.match(f.issueReview.closed[0].issue, /Dec 12, 2026.*Edge 159.*real Movies component.*synthetic films/);
  assert.match(f.issueReview.closed[0].evidence, /installed public Windows 0\.1\.173.*Dec 13, 2026.*180 test films/);
  assert.match(f.deviceTests[0].build, /^PUBLIC Windows 0\.1\.173$/);
  assert.match(f.changeHistory[0].changeNote, /74% to 100%/);
  assert.match(f.changeHistory[1].changeNote, /98% to 74%/);
  const id = featureId(f);
  const works = readFileSync(new URL('../what-works.html', import.meta.url), 'utf8');
  const card = works.split('id="works-' + id + '"')[1].split('</article>')[0];
  assert.ok(!card.includes('Important issue.') && card.includes('Small things still open: 2.'));
});

test('passes on replaced builds count with their own build and date, and open questions stay open', () => {
  const checklist = JSON.parse(readFileSync(new URL('../site-data/checklist-scores.json', import.meta.url)));
  const by = id => checklist.platforms.flatMap(p => p.features.flatMap(g => g.checks)).find(c => c.id === id);
  for (const id of ['84', '177', '180', '184', '195', '213', '257', '258']) assert.deepEqual([by(id).result, by(id).build, by(id).date], ['Pass', '0.1.173', 'Dec 13, 2026'], id);
  for (const id of ['177', '180', '184', '195', '213']) assert.match(by(id).scope, /test home.*not the signed installer/, id);
  assert.deepEqual([by('196').result, by('197').result, by('198').result, by('614').result], ['Blocked', 'Fail', 'Pass', 'Fail']);
  assert.deepEqual([by('598').result, by('598').build, by('598').earlierPass.build], ['Pass', '0.1.174', '0.1.173']);
  for (const id of ['266', '323', '547', '605']) assert.deepEqual([by(id).result, by(id).build, by(id).date], ['Pass', '0.1.176', 'Dec 14, 2026'], id);
  // Only this general sentence is public until the repair is out.
  assert.equal(by('614').scope, 'A backup saved without a passphrase still contains some sign-in data that it should leave out; repair planned.');
  for (const [id, result, build] of [['46', 'Pass', '2.12/185'], ['623', 'Pass', '2.12/185'], ['198', 'Pass', '0.1.176'], ['185', 'Pass', '0.1.176'], ['130', 'Pass', '0.1.176'], ['112', 'Pass', '2.12/185'], ['324', 'Fail', '0.1.176'], ['83', 'Pass', '2.12/185'], ['586', 'Fail', '0.1.176']]) assert.deepEqual([by(id).result, by(id).build, by(id).date], [result, build, 'Dec 14, 2026'], id);
  // Dec 20, 2026 public 2.15 results: 152 failed at 3:01 PM, then passed after a new sign-in; 322 failed on a Google TV.
  for (const [id, result] of [['152', 'Pass'], ['346', 'Pass']]) assert.deepEqual([by(id).result, by(id).build, by(id).date], [result, '2.15/190', 'Dec 20, 2026'], id);
  // Dec 21, 2026 public 2.16 (build 191) results on a Google TV: 322 passes again (3 of 3), a film that ended on the TV opened at its end again (102).
  for (const [id, result] of [['320', 'Pass'], ['523', 'Pass'], ['488', 'Pass']]) assert.deepEqual([by(id).result, by(id).build, by(id).date], [result, '2.16/191', 'Dec 21, 2026'], id);
  assert.deepEqual([by('102').result, by('102').build, by('102').date], ['Pass', '2.18/199', 'Dec 24, 2026']);
  assert.match(by('102').scope, /2 of 2/);
  assert.match(by('102').scope, /0 of 2/);
  assert.match(by('102').scope, /2\.16.*191/);
  assert.deepEqual([by('306').result, by('306').build, by('306').date], ['Pass', '1.24/25', 'Dec 28, 2026']);
  assert.match(by('306').scope, /no car.*6 of 6 rounds/);
  assert.match(by('306').scope, /had failed on Beebo Auto 1\.22 \(build 23\) on Dec 21, 2026/);
  assert.deepEqual([by('501').result, by('501').build, by('501').date], ['Pass', '0.1.178', 'Dec 21, 2026']);
  // Dec 22, 2026 public 2.17 (build 193): 322 failed with music (3 of 3); 317, 487, 490 and 524 passed. The owner's car report (307) names no version.
  // Dec 23, 2026: 322 passed on private build 197 of 2.18 (casting session code as released).
  // Dec 28, 2026: it failed on the public Android 2.18 (build 199), like 24, 484 and the podcast queue; a newer failure replaces the older pass.
  for (const [id, result] of [['24', 'Fail'], ['322', 'Fail'], ['484', 'Fail'], ['56', 'Pass'], ['68', 'Pass'], ['317', 'Pass'], ['487', 'Pass'], ['489', 'Pass'], ['490', 'Pass'], ['521', 'Pass'], ['100', 'Pass'], ['101', 'Pass'], ['321', 'Pass']]) {
    assert.deepEqual([by(id).result, by(id).build, by(id).date], [result, '2.18/199', 'Dec 28, 2026'], id);
    assert.match(by(id).scope, / Earlier \(pass on /, id);
  }
  // Checks run while the home PC had a private version say so; the podcast failure says where it was seen.
  for (const id of ['24', '322', '56']) assert.match(by(id).scope, /The home PC ran a private test version of Windows; /, id);
  assert.deepEqual([by('164').result, by('164').build], ['Fail', '2.18/199']);
  assert.match(by('164').scope, /0 of 3.*The repair passed 3 of 3 on a private test version of Android.*not public yet/);
  assert.match(by('164').scope, /private test version \(not public\).*public Android 2\.18 \(build 199\) has the same code/);
  for (const [id, result] of [['524', 'Pass']]) assert.deepEqual([by(id).result, by(id).build, by(id).date], [result, '2.17/193', 'Dec 22, 2026'], id);
  assert.deepEqual([by('307').result, by('307').build, by('307').date], ['Pass', 'Build unrecorded', 'Dec 23, 2026']);
  // The Google TV home row failed again on a real TV (2.16).
  assert.deepEqual([by('622').result, by('622').build], ['Fail', '2.16/191']);
  // A picture at home does not make Remote Desktop ready: it is not available from outside the home.
  const desk = data.features.find(f => f.name.startsWith('Remote Desktop'));
  assert.ok(desk.percentComplete === 49 && desk.issueReview.breaking.some(i => /not available from outside the home yet/.test(i.issue)));
});

test('modeled sign-out issues are distinct from recorded device checks and earlier passes', () => {
  const progress = require('../site-data/progress-score.js');
  const books = data.features.find(f => f.name === 'Audiobooks');
  const cast = data.features.find(f => f.name === 'Chromecast');
  for (const [f, total, minor, before, score] of [[books, 11, 6, 95, 93], [cast, 33, 15, 90, 90]]) {
    assert.deepEqual([f.openIssues, f.openIssuesMinor || 0, f.previousPercent, f.percentComplete], [total, minor, before, score]);
    assert.equal(progress.breakingIssues(f), total - minor);
    assert.equal(progress.percentFor(f, data.scoring), score);
    const finding = f.issueReview.breaking.at(-1);
    assert.equal(finding.checkId, undefined);
    assert.match(finding.issue, /Dec 12, 2026.*Android Web 2\.09 \(build 182\)/);
    assert.match(finding.issue, /No device sign-out was tested/);
    assert.ok(!JSON.stringify([f.deviceTests, f.ownerTests, f.latestCheck, f.listedChecks]).includes(finding.issue));
    const id = featureId(f);
    const row = page.split('<tr id="' + id + '"')[1].split('</tbody>')[0];
    const detail = readFileSync(new URL('../features/' + id + '.html', import.meta.url), 'utf8');
    for (const html of [row, detail]) {
      assert.ok(html.includes(escape(finding.issue)), id);
      assert.ok(html.includes(total + ' open known issues' + (minor ? ', ' + minor + ' of them small' : '')), id);
      assert.ok(html.includes(`Feature score <strong>${score}%</strong>. “How this score is worked out” names each open item and its points.`), id);
    }
  }
  assert.equal(books.listedChecks.length, 6);
  assert.ok(progress.allListedPass(books));
  const resume = books.listedChecks.find(c => c.id === '487');
  assert.deepEqual([resume.result, resume.build, resume.date], ['Pass','2.18/199','Dec 28, 2026']);
  assert.equal(progress.percentFor({...books, openIssues: 0}, data.scoring), 100);
  assert.equal(cast.listedChecks.find(c => c.id === '318').result, 'Fail');
  assert.match(cast.changeHistory[11].changeNote, /choosing the TV before starting music failed/);
});

// Dec 28, 2026: results of the public versions from Dec 24 to 28.
test('new problems of the public versions are listed, and problems known only from automated tests say so', () => {
  const by = n => data.features.find(f => f.name.startsWith(n));
  const has = (n, kind, re) => assert.ok(by(n).issueReview[kind].some(i => re.test(i.issue)), n + ' ' + re);
  has('Playing films', 'breaking', /always after 636 seconds/);
  has('Playing films', 'breaking', /built-in subtitle track.*breaks off before its end/);
  has('Android TV', 'breaking', /always after 636 seconds/);
  has('Audiobooks', 'breaking', /song from the queue plays between two parts/);
  has('Beebo Auto', 'closed', /clock/);
  for (const [n, count] of [['Playing films', 6], ['Podcasts', 2], ['Audiobooks', 3], ['Chromecast', 2], ['Beebo Auto', 5], ['Installer and', 1], ['Update modes', 3]]) {
    const f = by(n), modeled = [...f.issueReview.breaking, ...f.issueReview.minor].filter(i => /Found by our automated tests with the code of this version; not yet seen on a real (?:device|PC)\./.test(i.issue));
    assert.equal(modeled.length, count, n);
    for (const i of modeled) assert.ok(!JSON.stringify([f.deviceTests, f.listedChecks]).includes(i.issue), n);
  }
  // Auto: both listed checks have a pass, but one names no version, so the row cannot be at 100%.
  const auto = by('Beebo Auto');
  assert.deepEqual(auto.listedChecks.map(c => [c.id, c.result, c.build]), [['306', 'Pass', '1.24/25'], ['307', 'Pass', 'Build unrecorded']]);
  assert.ok(auto.percentComplete < 100);
});

test('modeled playback risks explain the limits of earlier audiobook and Cast results', () => {
  const books = data.features.find(f => f.name === 'Audiobooks');
  const cast = data.features.find(f => f.name === 'Chromecast');
  const works = readFileSync(new URL('../what-works.html', import.meta.url), 'utf8');
  const card = works.split('id="works-' + featureId(books) + '"')[1].split('</article>')[0];
  assert.ok(card.includes('11 problems are still open for this feature'));
  assert.ok(card.includes(escape(books.issueReview.breaking.at(-1).issue)));
  assert.match(card, /actual server.*modeled Android events.*137 seconds.*Mark finished.*Mark not started.*sign-out.*background/i);
  assert.ok(card.includes("11 problems are still open for this feature, 6 of them small"));
  assert.match(cast.issueReview.breaking.at(-1).issue, /simulated receiver.*no Stop.*real TV.*unverified/i);
  assert.match(cast.changeHistory[8].changeNote, /separate from the music transfer failure/i);
  assert.match(cast.changeHistory[7].changeNote, /separate from the music transfer failure/i);
  assert.equal(books.changeHistory[12].previousPercent, 100);
  assert.match(books.changeHistory[12].changeNote, /100% to 99%/);
});

test('website gaps keep their dates, Cast music stays failed and the scoreboard stays historical', () => {
  const checklist = JSON.parse(readFileSync(new URL('../site-data/checklist-scores.json', import.meta.url)));
  const checks = checklist.platforms.flatMap(p => p.features.flatMap(g => g.checks));
  const gaps = checks.filter(c => c.build === 'Website build unknown');
  assert.deepEqual(gaps.map(c => c.id).sort(), ['553','554']);
  const rendered = page.split('<!--CHECKLIST-SCORES-->')[1].split('<!--/CHECKLIST-SCORES-->')[0];
  for (const c of gaps) {
    assert.deepEqual([c.result,c.date], ['Pass','Dec 9, 2026']);
    assert.match(rendered.split(escape(c.name))[1].split('</li>')[0], /Pass · website build unknown · Dec 9, 2026/i);
  }
  const cast = data.features.find(f => f.name === 'Chromecast');
  const failed = cast.listedChecks.find(c => c.id === '318');
  assert.deepEqual([cast.percentComplete,failed.result,failed.build,failed.date],[90,'Fail','2.09/182','Dec 12, 2026']);
  const detail = readFileSync(new URL('../features/' + featureId(cast) + '.html', import.meta.url), 'utf8');
  for (const html of [detail, page.split('<tr id="' + featureId(cast) + '"')[1]]) {
    assert.match(html, /Failed, still open[^<]*(?:<\/strong>)?[^<]*Away Music Cast reaches the selected local TV.*?2\.09\/182, Dec 12, 2026/);
  }
  const history = page.split('<!--SCOREBOARD-->')[1].split('<!--/SCOREBOARD-->')[0];
  assert.match(history, /Scoreboard history.*Dec 10, 2026, 9:52 AM Eastern/);
  assert.match(history, /At 100% \(10\)/);
  assert.match(history, /At 99% \(11\)/);
  assert.ok(!history.includes(data.updatedEastern));
  assert.doesNotMatch(history, /build and date of each pass|from the rows below/);
});

test('the server row has three dated passes and says how the copy tool was checked', () => {
  const P = require('../site-data/progress-score.js');
  const f = data.features.find(x => x.name === 'Our own servers and DNS');
  assert.deepEqual(f.listedChecks.map(c => [c.id, c.result, c.build, c.date]), ['627', '628', '629'].map(id => [id, 'Pass', 'Server update Dec 14, 2026', 'Dec 14, 2026']));
  assert.deepEqual([f.previousPercent, f.percentComplete, f.percentCap, f.issueReview.breaking.length], [90, 100, undefined, 0]);
  assert.match(f.issueReview.closed[0].evidence, /16 of 16 automatic tests.*not tried with a real failed copy on the live server/);
  for (const build of ['Server update', 'Server update Dec 2026', 'server update Dec 14, 2026']) assert.equal(P.percentFor({...f, listedChecks: f.listedChecks.map(c => ({...c, build}))}, data.scoring), 99, build);
  const own = readFileSync(new URL('../features/' + featureId(f) + '.html', import.meta.url), 'utf8');
  const works = readFileSync(new URL('../what-works.html', import.meta.url), 'utf8').split('id="works-' + featureId(f) + '"')[1].split('</article>')[0];
  assert.match(works, /Passed on the server update of Dec 14, 2026/);
  assert.match(page.split('<!--CHECKLIST-SCORES-->')[1], /checked by automatic tests, not with a real failed copy on the live server/);
  for (const text of [own, works]) assert.match(text, /automatic tests, not a real failed copy on the live server/);
});

test('every link inside the evidence page has a target', () => {
  const ids = new Set([...page.matchAll(/ id="([^"]+)"/g)].map(m => m[1]));
  assert.deepEqual([...new Set([...page.matchAll(/href="#([^"]+)"/g)].map(m => m[1]))].filter(id => !ids.has(id)), []);
});
