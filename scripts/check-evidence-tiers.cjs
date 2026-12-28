const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const P = require('../site-data/progress-score.js');
const root = path.join(__dirname, '..');
const d = JSON.parse(fs.readFileSync(path.join(root, 'testing-status.json')));
assert.deepEqual(P.problems(d), []);
for (const [value, tier] of [[0,'red'],[39,'red'],[40,'yellow'],[79,'yellow'],[80,'teal'],[89,'teal'],[90,'green'],[98,'green'],[99,'purple'],[100,'gold']]) {
  assert.equal(P.tierFor(value,d.scoring).id,tier, 'tier boundary '+value);
}
const checks=Object.fromEntries(Object.keys(d.scoring.weights).map(k=>[k,true]));
assert.equal(P.evidencePercent({checks},d.scoring),99,'the four evidence checks give 99, never 100 on their own');
assert.equal(P.percentFor({checks,openIssues:1},d.scoring),90,'a feature with no listed check stays at 90');
assert.equal(P.percentFor({checks},d.scoring),90,'also with nothing open');
// 100% rule (Nick, Dec 8, 2026): every listed check's newest result is a Pass; Nick's Ready tick is not needed and not counted.
{
 const sc=d.scoring, pass=id=>({id:String(id),name:'Check '+id,result:'Pass',build:'2.01/174',date:'Nov 30, 2026'});
 assert.equal(sc.weights['Ready to call Available'],undefined,'no Ready weight');
 assert.equal(Object.values(sc.weights).reduce((a,b)=>a+b,0),99);
 assert.equal(P.percentFor({checks:{},listedChecks:[pass(1),pass(2)]},sc),100,'all listed checks passed gives 100 without any tick');
 assert.equal(P.percentFor({checks:{Built:true},listedChecks:[pass(1)]},sc),100);
 assert.equal(P.percentFor({checks,listedChecks:[pass(1),{id:'2',name:'b',result:'Fail'}]},sc),97,'one failed listed check blocks 100 and costs 2');
 assert.equal(P.percentFor({checks,listedChecks:[pass(1),{id:'2',name:'b',result:'Blocked'}]},sc),97,'a blocked listed check blocks 100 and costs 2 unless its record says it only waits for a check');
 assert.equal(P.percentFor({checks,listedChecks:[pass(1),{id:'2',name:'b',result:'Pending'}]},sc),97,'a listed check with no result blocks 100 and costs 2');
 assert.equal(P.percentFor({checks},sc),90,'a feature with no listed checks stays at 90');
 assert.equal(P.percentFor({checks,listedChecks:[]},sc),90,'an empty list stays at 90');
 assert.equal(P.percentFor({checks,listedChecks:[pass(1)],openIssues:1},sc),97,'an open issue (breaking by default) blocks 100 and costs 2 even when every listed check passed');
 const small=n=>({openIssuesMinor:n,issueReview:{minor:Array.from({length:n},(_,i)=>({issue:'Label '+i+' is cut off.',evidence:'Looks only.'}))}});
 assert.equal(P.percentFor({checks,listedChecks:[pass(1)],openIssues:2,...small(1)},sc),97,'one important issue left costs 2, the small one nothing');
 assert.equal(P.percentFor({checks,listedChecks:[pass(1)],openIssues:2,...small(2)},sc),100,'small issues no longer hold a feature below 100 (Nick, Dec 13, 2026)');
 assert.equal(P.percentFor({checks,listedChecks:[pass(1)],openIssues:2,openIssuesMinor:2},sc),95,'an issue without its text and reason is important, never silently small');
 assert.equal(P.percentFor({checks,listedChecks:[pass(1)],openIssues:2,...small(2),percentCap:98},sc),98,'a hold still applies with only small issues');
 assert.equal(P.percentFor({checks,openIssues:3,...small(3)},sc),90,'no listed check means 90, with small issues too');
 assert.equal(P.percentFor({checks,listedChecks:[{...pass(1),build:'Build unrecorded'}],openIssues:3,...small(3)},sc),99,'small issues cost nothing; a pass without a recorded build stays at 99');
 // Points between 90 and 99 (the owner, Dec 28, 2026).
 {
  const issue=(cost,more)=>({issue:'x',short:'Item',cost,costWhy:'why',...more}), f=(breaking,more={})=>({checks,listedChecks:[pass(1)],openIssues:breaking.length,issueReview:{breaking},...more});
  assert.equal(P.percentFor(f([issue(1)]),sc),98,'repaired and waiting for a check: 1 point');
  assert.equal(P.percentFor(f([issue(1),issue(2)]),sc),96,'a repair still needed: 2 points');
  assert.equal(P.percentFor(f([issue(undefined)]),sc),97,'an issue without a cost counts 2');
  assert.equal(P.percentFor(f(Array.from({length:9},()=>issue(2))),sc),90,'never below 90');
  assert.equal(P.percentFor(f([],{openPoints:[{item:'Search in the car',cost:1,why:'not tried'}]}),sc),98,'a check still to be done holds the row below 100');
  const failed={id:'2',name:'b',result:'Fail'};
  assert.equal(P.percentFor(f([issue(1,{coversCheck:'2'})],{listedChecks:[pass(1),failed]}),sc),98,'a check and the fault behind it count once');
  assert.equal(P.percentFor(f([issue(1)],{listedChecks:[pass(1),failed]}),sc),96,'a failed check with another cause counts on its own');
  assert.equal(P.percentFor({...f([issue(1)]),openIssues:3},sc),94,'important issues that are only counted cost 2 each');
  assert.equal(P.percentFor({...f([issue(2)]),checks:{Built:true,'Automated tests':true,'Real device':true}},sc),74,'below 90 nothing changed');
  assert.equal(P.stepLabel(f([issue(1)]),sc).id,'points','a 98 from points is not called an emulator pass');
  const broken=JSON.parse(JSON.stringify(d)), row=broken.features.find(x=>x.name==='Audiobooks');
  delete row.issueReview.breaking[0].costWhy; assert.ok(P.problems(broken).some(x=>/Audiobooks: .*reason/.test(x)),'a point without its reason is a problem');
  row.issueReview.breaking[0].costWhy='why'; row.issueReview.breaking[0].coversCheck='487'; assert.ok(P.problems(broken).some(x=>/covers check 487/.test(x)),'a point cannot cover a check that has passed');
  // the words on the pages come from the same list as the score
  for(const x of d.features.filter(x=>P.isPointsScore(x,sc))) assert.equal(x.percentComplete,(x.listedChecks||[]).length?Math.max(90,99-P.pointsTotal(x,sc)):90,x.name);
 }
 {const bad3=JSON.parse(JSON.stringify(d));const r=bad3.features.find(f=>f.openIssuesMinor>0);r.issueReview.minor[0].evidence='';assert.ok(P.problems(bad3).some(x=>/reason it is small/.test(x)),'a small issue without a reason is a problem');}
 assert.equal(P.percentFor({checks,listedChecks:[pass(1)],percentCap:98},sc),98,'an explicit record limit still applies');
 assert.equal(P.labelFor(100,sc).text,'Every listed check passed');
 const bad=JSON.parse(JSON.stringify(d)); bad.features[0].percentComplete=100; bad.features[0].listedChecks=[{id:'1',name:'x',result:'Fail'}];
 assert.ok(P.problems(bad).some(x=>/100% needs every listed check/.test(x)),'a stored 100 without all passes is a problem');
 const bad2=JSON.parse(JSON.stringify(d)); bad2.features[0].listedChecks=[{id:'1',name:'x',result:'Pass'}];
 assert.ok(P.problems(bad2).some(x=>/no build and date/.test(x)),'a listed pass needs its build and date');
 for(const f of d.features) for(const c of f.listedChecks||[]) if(c.result==='Pass') assert.ok(c.build&&c.date,'pass has build and date: '+f.name+' '+c.id);
 for(const f of d.features) if(f.percentComplete===100) assert.ok(P.eligibleForFullScore(f)&&P.breakingIssues(f)===0,'100 needs recorded passes and no important open issue: '+f.name);
}
// Emulator step (98) and the "Fixed in next update" tag.
{
 const sc=d.scoring, B={Built:true,'Automated tests':true}, lc=[{id:'1',name:'x',result:'Pass',build:'Build unrecorded',date:'Nov 30, 2026'}];
 assert.equal(P.percentFor({checks:{...B}},sc),49);
 assert.equal(P.percentFor({checks:{...B,Emulator:true},listedChecks:lc},sc),98,'emulator step is 98');
 assert.equal(P.percentFor({checks:{...B,Emulator:true},openIssues:1},sc),49,'a row with an open known problem does not get the 98 step');
 assert.equal(P.percentFor({checks:{...B,'Real device':true,'Real-world check':true,Emulator:true},listedChecks:lc,openIssues:1},sc),97,'an open issue costs 2 points of the 99 sum');
 assert.equal(P.percentFor({checks:{...B,Emulator:true},percentCap:60},sc),60,'percentCap still applies');
 const dev=[{result:'PASS',device:'Pixel 3 (real phone)',build:'public Android 1.56 (build 128)'}];
 assert.equal(P.percentFor({checks:{...B,'Real device':true},deviceTests:[{result:'PASS',device:'Pixel 3',build:'Android 1.56, a private test build, not public'}]},sc),74,'a PASS on a build recorded as not public does not count for the 98 step');
 assert.equal(P.percentFor({checks:{...B,'Real device':true},deviceTests:[{result:'PASS',device:'Galaxy S9+',build:'Android 1.51-tester35 (an unpublished test build)'}]},sc),74,'a PASS on an unpublished test build does not count for the 98 step');
 assert.equal(P.percentFor({checks:{...B,'Real device':true},deviceTests:dev,listedChecks:lc},sc),98,'a real-device pass also reaches the 98 step');
 assert.equal(P.percentFor({checks:{...B,'Real device':true},deviceTests:[{result:'PASS',device:'Android 11 emulator'}]},sc),74,'an emulator record does not count as a real-device pass');
 assert.equal(P.percentFor({checks:{...B,'Real device':true}},sc),74,'a Real device tick with no recorded PASS gets no new credit (keeps 74)');
 assert.equal(P.stepLabel({checks:{...B,'Real device':true},deviceTests:dev,listedChecks:lc},sc).text,'Real device passed – real-world check next');
 assert.equal(P.percentFor({checks:{...B,'Real device':true},deviceTests:dev,openIssues:1},sc),74,'a real-device row with an open known problem keeps its plain 74 (no 98 step)');
 assert.equal(P.percentFor({checks:{'Real device':true,Built:true},deviceTests:dev},sc),49,'real device without Automated tests gets no 98 step');
 assert.equal(P.percentFor({checks:{...B,Emulator:true,'Real device':true,'Real-world check':true},listedChecks:lc},sc),99,'real device + real-world stays 99');
 assert.equal(P.percentFor({checks:{Emulator:true,Built:true}},sc),24,'emulator needs Built and Automated tests');
 assert.equal(P.percentFor({checks:{...B,Emulator:true,'Real device':true},listedChecks:lc},sc),98);
 assert.equal(P.stepLabel({checks:{...B,Emulator:true},listedChecks:lc},sc).text,'Emulator passed – phone test next');
 assert.equal(P.labelFor(98,sc).text,'Emulator passed – phone test next');
 assert.equal(P.tierFor(98,sc).id,'green');
 const nu={emulatorPassed:true,date:'Nov 12, 2026, 1:00 PM Eastern',evidence:'x'};
 assert.equal(P.nextUpdateTag({checks:{...B},nextUpdate:nu},sc),'Fixed in next update – emulator passed');
 assert.equal(P.percentFor({checks:{...B},nextUpdate:nu},sc),49,'the tag never changes the percent');
 assert.equal(P.nextUpdateTag({checks:{...B,Emulator:true},listedChecks:lc,nextUpdate:nu},sc),null,'no tag when the public score is already 98 or more');
 assert.equal(P.nextUpdateTag({checks:{...B},nextUpdate:{...nu,emulatorPassed:false}},sc),null);
 const bad=JSON.parse(JSON.stringify(d)); bad.features[0].nextUpdate=nu; bad.features[0].checks.Emulator=true; bad.features[0].percentComplete=98; bad.features[0].openIssues=0;
 assert.ok(P.problems(bad).some(x=>/must be cleared/.test(x)),'a stale tag at 98 or more is a problem');
 for(const f of d.features) if(f.checks.Emulator) assert.ok(f.deviceTests.concat(f.recentDeviceEvidence||[]).some(r=>r.result==='PASS'&&/emulator|test PC/i.test(r.device)&&/\b(public|published)\b/i.test(r.build)&&!/\bnot public\b|private test build|unpublished/i.test(r.build)),'Emulator tick needs a PASS on a public build: '+f.name);
}
const html=fs.readFileSync(path.join(root,'release-evidence.html'),'utf8');
assert.ok(!/mostly proven|Green 80/.test(html),'superseded tier wording');
assert.equal((html.match(/class="feature-entry" data-tier=/g)||[]).length,d.features.length);
// ONE control set: the Colour key chips both list a tier and filter the tables. The old second row of tab buttons must be gone.
for(const t of d.scoring.tiers) {
 assert.ok(html.includes(t.label), 'visible tier name '+t.id);
 assert.ok(html.includes('data-tier-chip="'+t.id+'"'), 'colour key chip / filter '+t.id);
}
assert.ok(html.includes('data-tier-chip="all"'), 'All features chip');
const chipOrder=[...html.matchAll(/class="[^"]*tier-chip[^"]*" data-tier-chip="([a-z]+)"/g)].map(m=>m[1]);
assert.deepEqual(chipOrder,['all',...d.scoring.tiers.map(t=>t.id)],'chips are All features then the key order');
assert.equal((html.match(/data-tier-chip="all"/g)||[]).length,1,'one All features chip');
assert.ok(!html.includes('role="tablist"')&&!html.includes('role="tabpanel"')&&!html.includes('tier-tab-')&&!html.includes('class="tier-tabs"'), 'the duplicate second row of tier tab buttons is gone');
assert.equal((html.match(/class="tier-result-count" role="status" aria-live="polite"/g)||[]).length,1,'one polite Showing N of M status line');
assert.ok(html.includes('id="tier-results"'), 'filtered tables wrapper');
for(const t of d.scoring.tiers) {
 const n=d.features.filter(f=>P.tierFor(f.percentComplete,d.scoring).id===t.id).length;
 const chip=html.match(new RegExp('<button[^>]*data-tier-chip="'+t.id+'"[^>]*>[^]*?</button>'))[0];
 assert.ok(chip.includes('('+n+')'), 'chip count '+t.id);
 assert.equal(/ is-empty/.test(chip), n===0, 'empty tier chip is muted/disabled with none right now: '+t.id);
 if(n===0)assert.ok(chip.includes('none right now'));
}
for(const f of d.features) {
 if(f.percentComplete>=99)assert.equal(P.breakingIssues(f),0,'open breaking issue at 99/100: '+f.name);
 for(const r of f.ownerTests||[]) assert.ok(r.date.includes(' Eastern')&&/\d+:\d+/.test(r.date),'dated owner observation');
 if (f.checks['Real-world check'] && !d.checksBaseline.features[f.name]?.['Real-world check']) {
  assert.ok([...(f.ownerTests||[]),...(f.deviceTests||[])].some(r=>r.result==='PASS'&&r.ticks?.includes('Real-world check')&&/Eastern/.test(r.date)), 'post-baseline Real-world tick needs dated realistic PASS evidence: '+f.name);
 }
}
if(d.windowsToAndroid){
 assert.ok(html.includes('id="works-today"'),'the "Does it work today?" box is on the page');
 for(const m of (d.windowsToAndroid.scoreLine+d.windowsToAndroid.statusLine).matchAll(/\{pct:([^}]+)\}/g)) {
  const f=d.features.find(x=>x.name===m[1]); assert.ok(f,'works-today names a real feature: '+m[1]);
  assert.ok(html.includes(m[1].split(' (')[0].split(',')[0]) && html.includes(f.percentComplete+'%'),'live percent for '+m[1]);
 }
 assert.ok(!/100% working/i.test(html),'no flat "100% working" claim');
}
// "Checks confirmed working": generated from testing-status.json checksConfirmed, so every entry must be on the page, point at a real feature row, and keep its limits.
if(d.checksConfirmed){
 const cc=d.checksConfirmed;
 const start=html.indexOf('<!--CHECKS-CONFIRMED-->'), end=html.indexOf('<!--/CHECKS-CONFIRMED-->');
 assert.ok(start>0&&end>start,'Checks confirmed working section is on the page');
 const block=html.slice(start,end);
 assert.ok(block.includes('id="checks-confirmed-title">'+cc.title+'</h3>'),'section heading');
 assert.ok(/href="#checks-confirmed"/.test(html.slice(0,start)),'the section is linked from the page top (hero buttons and the works-today box)');
 const total=cc.lists.reduce((a,l)=>a+l.entries.length,0);
 assert.equal((block.match(/<li class="cc-item"/g)||[]).length,total,'one list item per entry');
 assert.deepEqual(cc.lists.map(l=>l.id),['both','alone','phones'],'the three lists, in order');
 const WHEN=/^[A-Z][a-z]{2} \d{1,2}, \d{4}, (about )?\d{1,2}:\d{2}( (AM|PM))?( to \d{1,2}:\d{2} (AM|PM))? Eastern( \([^)]*\))?$/;
 const seen=new Set();
 for(const l of cc.lists) {
  assert.ok(block.includes('id="checks-'+l.id+'"')&&block.includes(l.title.replace(/&/g,'&amp;')),'list '+l.id);
  for(const e of l.entries) {
   assert.ok(!seen.has(e.id)&&/^[a-z0-9-]+$/.test(e.id),'unique slug '+e.id); seen.add(e.id);
   const f=d.features.find(x=>x.name===e.feature); assert.ok(f,'entry names a real feature: '+e.id);
   assert.match(e.when,WHEN,'date AND Eastern time on '+e.id);
   for(const k of ['check','build','device','notCovered','sound']) assert.ok(String(e[k]||'').trim(),k+' on '+e.id);
   const li=block.slice(block.indexOf('id="check-'+e.id+'"'));
   const li1=li.slice(0,li.indexOf('</li>'));
   assert.ok(li1.includes('Row score today: '+f.percentComplete+'%'),'live row score on '+e.id);
   const m=/<dt>Feature row<\/dt><dd><a href="#([^"]+)">/.exec(li1); assert.ok(m&&html.includes('<tr id="'+m[1]+'" class="feat'),'link goes to the feature row: '+e.id);
   for(const q of e.recordQuotes||[]) assert.ok(JSON.stringify(f).includes(JSON.stringify(q).slice(1,-1)),'record quote still present: '+e.id);
  }
 }
 // public-safety scan of the section
 assert.ok(!/(?:^|[^0-9])(?:10\.\d{1,3}|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}/.test(block),'no private IP addresses');
 assert.ok(!/[A-Za-z0-9._-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/.test(block),'no e-mail addresses');
 assert.ok(!/kid-safe|100% working|Google Play/i.test(block),'no forbidden wording');
 assert.ok(!/\$\d|price/i.test(block),'no prices');
}
// "How close are Windows and Android to 100%?" and "What works, platform by platform": generated from platformProgress / platformMatrix.
{
 const PP=require('../site-data/platform-progress.js'), PM=require('../site-data/platform-matrix.js');
 const section=(a,b)=>{const s=html.indexOf(a),e=html.indexOf(b);assert.ok(s>0&&e>s,'section markers '+a);return html.slice(s,e);};
 const featIdx=html.indexOf('id="features"'), keyIdx=html.indexOf('Colour key');
 const privacy=(txt,label)=>{
  assert.ok(!/(?:^|[^0-9])(?:10\.\d{1,3}|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}/.test(txt),label+': no private IP addresses');
  assert.ok(!/[A-Za-z0-9._-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/.test(txt),label+': no e-mail addresses');
  assert.ok(!/kid-safe|100% working|dlink|IMEI|serial number|\bS25\b|PLACEHOLDER|TODO|issue #|SITE-LINE|jsdom|\bgate\b/i.test(txt),label+': forbidden or internal wording');
  assert.ok(!/\$\d|\bprice/i.test(txt),label+': no prices');
  assert.ok(!/DESKTOP-[A-Z0-9]/.test(txt),label+': no PC host names');
 };
 const tierOf=p=>p>=100?'ready':p>=90?'almost':'building';
 // ---- progress section
 const pp=d.platformProgress;
 assert.ok(pp,'platformProgress data');
 const R=PP.compute(d); assert.deepEqual(R.problems,[],'platformProgress problems');
 const pb=section('<!--PLATFORM-PROGRESS-->','<!--/PLATFORM-PROGRESS-->');
 assert.ok(html.indexOf('<!--PLATFORM-PROGRESS-->')<keyIdx && html.indexOf('<!--PLATFORM-PROGRESS-->')<featIdx,'progress section sits before the colour key and the feature tables');
 assert.ok(html.indexOf('<!--PLATFORM-PROGRESS-->')<html.indexOf('class="evidence-hero"')+1000000,'progress section present');
 assert.ok(pb.includes('id="platform-progress-title">'+pp.title+'</h2>'),'progress heading');
 assert.match(pp.updatedEastern,/^[A-Z][a-z]{2} \d{1,2}, \d{4}, \d{1,2}:\d{2} (AM|PM) Eastern$/,'progress stamp has date and Eastern time');
 assert.ok(pb.includes(pp.updatedEastern),'progress stamp is shown');
 assert.equal(pp.platforms.length,2);
 for(const p of pp.platforms){
  const list=d.features.filter(f=>f.group===p.group && !/^Retired/i.test(f.status||'') && !P.isExcluded(f));
  const n={ready:0,almost:0,building:0}; for(const f of list) n[tierOf(f.percentComplete)]++;
  const total=list.length, is=k=>k===1?'is':'are';
  const sentence=p.name+': '+n.ready+' of '+total+' features '+is(n.ready)+' at 100% (every listed check passed); '+n.almost+' more '+is(n.almost)+' almost there (90 to 99%); '+n.building+' '+is(n.building)+' earlier on (below 90%).';
  assert.ok(pb.includes('<p class="pp-sentence"><strong>'+sentence+'</strong></p>'),'sentence counts equal the data for '+p.name+': '+sentence);
  assert.ok(pb.includes('aria-label="'+p.name+': '+n.ready+' Ready, '+n.almost+' almost there, '+n.building+' earlier on, out of '+total+' features."'),'bar aria-label for '+p.name);
  const card=pb.slice(pb.indexOf('id="platform-'+p.id+'"'));
  const card1=card.slice(0,card.indexOf('</article>'));
  // every feature of the group is listed exactly once, in its own tier list, and links to a real row
  const links=[...card1.matchAll(/<li><a href="#([^"]+)">([^<]*)<\/a> <span class="pp-pct">(\d+)%<\/span>/g)];
  assert.equal(links.length,total,'every counted feature is listed once for '+p.name);
  for(const m of links){ const f=list.find(x=>x.name===m[2].replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;/g,"'")); assert.ok(f,'listed feature exists: '+m[2]); assert.equal(Number(m[3]),f.percentComplete,'listed percent is live: '+f.name); assert.ok(html.includes('<tr id="'+m[1]+'" class="feat'),'link goes to the feature row: '+f.name); }
  for(const f of list.filter(x=>tierOf(x.percentComplete)==='almost')) assert.ok(p.almostNeeds.some(x=>x.feature===f.name&&x.need.length<=PP.NEED_MAX),'plain line for '+f.name);
  assert.ok(p.blockers.length>=3&&p.blockers.length<=5,'3 to 5 blockers for '+p.name);
  const open=list.reduce((a,f)=>a+(Number(f.openIssues)||0),0);
  assert.ok(card1.includes(open+' known problems are open across '+list.filter(f=>f.openIssues>0).length+' of the '+total),'open-problem count equals the data for '+p.name);
 }
 assert.ok(pb.includes('not on Google Play yet'),'the test-download note is shown');
 privacy(pb.replace(/Google Play/g,'GP'),'progress section');
 assert.ok(!/\b(tier|row|merged|jsdom|gate)\b/i.test(pb.replace(/<[^>]+>/g,' ').replace(/Home layouts and Customize layout[^<]*/g,'')),'no jargon words in the progress section');
 // ---- matrix section
 const m=d.platformMatrix; assert.ok(m,'platformMatrix data');
 const M=PM.compute(d); assert.deepEqual(M.problems,[],'platformMatrix problems');
 const mb=section('<!--PLATFORM-MATRIX-->','<!--/PLATFORM-MATRIX-->');
 assert.ok(html.indexOf('<!--PLATFORM-MATRIX-->')>html.indexOf('<!--/PLATFORM-PROGRESS-->')&&html.indexOf('<!--PLATFORM-MATRIX-->')<keyIdx&&html.indexOf('<!--PLATFORM-MATRIX-->')<featIdx,'matrix follows the progress section, before the colour key');
 assert.equal((mb.match(/class="pm-cell pm-s-/g)||[]).length,M.rows.length*M.columns.length,'one box per row and platform');
 assert.equal(M.columns.length,6); assert.deepEqual(M.columns.map(c=>c.id),['win','and','tv','web','auto','ios']);
 const cnt={works:0,mostly:0,fails:0,untested:0,na:0};
 for(const r of m.rows) for(const c of M.columns){ const cell=r.cells[c.id]; cnt[cell.state]++;
  const sym=PM.STATES[cell.state].symbol, word=cell.word||PM.STATES[cell.state].word;
  assert.ok(mb.includes('data-pm="pm-d-'+r.id+'-'+c.id+'"'),'box exists '+r.id+'/'+c.id);
  assert.ok(mb.includes('<span class="pm-sym" aria-hidden="true">'+sym+'</span><span class="pm-word">'+word+'</span>'),'symbol and word on '+r.id+'/'+c.id);
  const li=mb.slice(mb.indexOf('id="pm-d-'+r.id+'-'+c.id+'"')); const li1=li.slice(0,li.indexOf('</li>'));
  assert.ok(li1.length>50,'full detail listed under the table for '+r.id+'/'+c.id);
  if(cell.state==='works'){ assert.ok(/Eastern/.test(li1)&&/\d{1,2}:\d{2}/.test(li1),'tick has a dated record: '+r.id+'/'+c.id);
   for(const n of cell.rows) { const f=d.features.find(x=>x.name===n); assert.ok(f.percentComplete>=100&&!(f.openIssues>0),'tick maps only to Ready rows without open issues: '+r.id+'/'+c.id); } }
  if(cell.state==='mostly'||cell.state==='fails'){ assert.ok(li1.includes('<dt>Still open</dt>')&&li1.includes('<dt>Result</dt>'),'reason and open problem named: '+r.id+'/'+c.id); assert.ok(/Eastern/.test(li1),'dated: '+r.id+'/'+c.id); }
  if(cell.state==='untested'||cell.state==='na') assert.ok(li1.includes('<dt>Result</dt>'),'reason given: '+r.id+'/'+c.id);
 }
 assert.deepEqual(cnt,M.counts,'counts');
 const applicable=cnt.works+cnt.mostly+cnt.fails+cnt.untested;
 assert.ok(mb.includes(cnt.works+' of the '+applicable+' boxes that apply say Works, '+cnt.mostly+' say Mostly works, '+cnt.fails+' say Does not work and '+cnt.untested+' say Not tested yet. '+cnt.na+' boxes do not apply or are not available yet.'),'summary sentence matches the boxes');
 assert.ok(mb.includes('The owner also tried an old Samsung Galaxy S3 (released 2012). Beebo did not work on it, and other major websites did not work on it either, so we consider phones that old too old for any modern app. Beebo needs Android 7.0 or newer.'),'Galaxy S3 note is shown exactly');
 assert.ok(mb.includes('Owner’s own test; exact date not recorded.'),'owner-test label');
 assert.ok(!/repeated|again tried|tested again/i.test(m.oldPhone.text),'the S3 test is not claimed to be repeated');
 assert.ok(!('dateNote_DATA_ONLY' in m.oldPhone)&&!/PLACEHOLDER|TODO/i.test(JSON.stringify([d.platformProgress,d.platformMatrix])),'no placeholder text in the public JSON');
 assert.ok(mb.includes('did not work in our last test (Oct 26, 2026, build 0.1.102)')&&mb.includes('Newer builds were not retested'),'Jellyfin cross states its age');
 assert.ok(/id="pm-pop"/.test(mb)&&html.includes('/assets/platform-matrix.js'),'pop-up panel and its script');
 privacy(mb,'matrix section');
 for(const f of ['Samsung Galaxy S24 Ultra','Google Pixel 3','Samsung Galaxy S9+','i7-4790K','Core Ultra 7 270K Plus']) assert.ok(mb.includes(f),'device spec shown: '+f);
 // links from the page top and the works-today box
 const top=html.slice(0,html.indexOf('<!--PLATFORM-PROGRESS-->'));
 assert.ok(/href="#platform-progress"/.test(top)&&/href="#platform-matrix"/.test(top),'both sections are linked from the page top');
 // Redesigned Home and Testing keep their generated feature-list counts and
 // known problems. Recompute from the source, including the stricter-label rule.
 const idx=fs.readFileSync(path.join(root,'index.html'),'utf8');
 const testing=fs.readFileSync(path.join(root,'testing.html'),'utf8');
 const generatedBlock=(text,name)=>{
  const start='<!-- WWO:'+name+':START -->', end='<!-- WWO:'+name+':END -->';
  assert.equal(text.split(start).length,2,'one generated start marker: '+name);
  assert.equal(text.split(end).length,2,'one generated end marker: '+name);
  assert.ok(text.indexOf(end)>text.indexOf(start),'ordered generated markers: '+name);
  return text.slice(text.indexOf(start)+start.length,text.indexOf(end));
 };
 const home=generatedBlock(idx,'HOME'), status=generatedBlock(testing,'TESTING');
 const offers=JSON.parse(fs.readFileSync(path.join(root,'site-data/what-we-offer.json'),'utf8'));
 const mapping=JSON.parse(fs.readFileSync(path.join(root,'site-data/evidence-map.json'),'utf8')).map;
 const labels=['Available','Beta','In development','Planned'];
 const rows=offers.features.map(feature=>{
  const evidence=d.features.find(item=>item.name===mapping[feature.id]);
  const other=labels.find(label=>String(evidence?.status).startsWith(label));
  return {...feature,status:labels[Math.max(labels.indexOf(feature.status),labels.indexOf(other))]};
 });
 const counts=features=>labels.map(label=>features.filter(feature=>feature.status===label).length+' '+label).join(', ')+'.';
 const escape=text=>String(text).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
 for(const [name,block] of [['Home',home],['Testing',status]]) {
  assert.ok(block.includes(rows.length+' features'),'feature-list total on '+name);
  assert.ok(block.includes(counts(rows)),'live stricter-label counts on '+name);
  assert.ok(block.includes(offers.meta.updatedEastern),'source stamp on '+name);
  assert.ok(block.includes('the stricter label is shown'),'label disagreement caveat on '+name);
  assert.ok(/not (a claim that every path or current download has been tested|acceptance of every current download)/.test(block),'no current-build acceptance from historical labels on '+name);
  privacy(block,name+' generated feature summary');
 }
 assert.ok(home.includes('/testing.html#known-problems'),'Home links to generated status and known problems');
 assert.equal((status.match(/data-offer-area=/g)||[]).length,offers.areas.length,'every feature-list area appears once');
 for(const area of offers.areas) {
  const areaRows=rows.filter(feature=>feature.area===area.id);
  assert.ok(status.includes('<li data-offer-area="'+area.id+'"><strong>'+escape(area.name)+'</strong><p>'+areaRows.length+' listed: '+counts(areaRows)+'</p></li>'),'live area counts: '+area.id);
 }
 const problems=/<ul data-offer-problems>([^]*?)<\/ul>/.exec(status)?.[1];
 assert.ok(problems,'generated known-problems list');
 assert.equal((problems.match(/<li>/g)||[]).length,offers.knownProblems.length,'every known-problem record appears once');
 for(const problem of offers.knownProblems) assert.ok(problems.includes('<li>'+escape(problem)+'</li>'),'known-problem text retained: '+problem.slice(0,60));
 assert.ok(status.includes('without a matching retest')&&status.includes('not run is unknown, not broken'),'testing limits remain visible');
 const llms=fs.readFileSync(path.join(root,'llms.txt'),'utf8');
 assert.ok(llms.includes('# WWO:LLMS:START')&&llms.includes('# WWO:LLMS:END'),'machine-readable summary remains generated');
 assert.ok(llms.includes(counts(rows))&&llms.includes('/testing.html#known-problems'),'machine-readable live counts and known-problem link');
 // section stamps must be real Eastern times: not in the future, and not before the newest evidence stamp they count
 {
  const MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const toMs=s=>{const x=/^([A-Z][a-z]{2}) (\d{1,2}), (\d{4}), (\d{1,2}):(\d{2}) (AM|PM) Eastern$/.exec(s); assert.ok(x,'stamp format: '+s);
   const mo=MON.indexOf(x[1]), day=+x[2], dst=(mo>2&&mo<10)||(mo===2&&day>=8)||(mo===10&&day<=1);
   return Date.UTC(+x[3],mo,day,(+x[4]%12)+(x[6]==='PM'?12:0),+x[5])+(dst?4:5)*3600000;};
  const now=Date.now(), evidenceMs=toMs(d.updatedEastern);
  for(const [label,s] of [['platformProgress',d.platformProgress.updatedEastern],['platformMatrix',d.platformMatrix.updatedEastern]]){
   assert.ok(toMs(s)<=now+60000,label+' stamp is not in the future (real Eastern time): '+s);
   assert.ok(toMs(s)>=evidenceMs,label+' stamp is not earlier than the evidence it counts ('+d.updatedEastern+'): '+s);
  }
 }
 // the page-wide stamp is untouched by this work
 assert.ok(/<strong>Site last updated:<\/strong> <time datetime="[^"]+">/.test(html),'page stamp present');
}
console.log('PASS: tier boundaries, open-issue cap, 100% rule, minor issues, generated rows, labels and the single colour-key filter');
