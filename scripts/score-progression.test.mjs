import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import P from '../site-data/progress-score.js';
import { scoreProgression, scoreProgressionMarkup } from '../tools/score-progression.mjs';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const publicStatus = JSON.parse(read('testing-status.json'));
const stored = JSON.parse(read('site-data/score-progression.json'));

// Synthetic, never added to any public evidence or generated page.
function fixture() {
  const issue = 'Synthetic failure on test check';
  const feature = {
    name:'Synthetic feature', percentComplete:95,
    checks:{Built:true,'Automated tests':true,'Real device':true,'Real-world check':true},
    listedChecks:[{id:'9999',name:'Synthetic check',result:'Fail',build:'2.18/199',date:'Dec 28, 2026'}],
    openIssues:3, issueReview:{breaking:[
      {issue,short:issue,cost:1,coversCheck:'9999'},
      {issue:'Other ready issue',short:'Other',cost:1},
      {issue:'Still needs repair',short:'Still needs repair',cost:2}
    ]}
  };
  const status={...publicStatus,features:[feature]};
  const components=[{product:'android',build:'2.19/212',testNumber:13}];
  const row={publicBaselinePercent:95,build:'2.19/212',date:'Jan 1, 2027',signedInstalled:true,effectiveInclusion:true,completeScope:true,
    components,checks:[{id:'9999',result:'Pass',resolveIssues:[issue]}]};
  const stages={previousPublic:{updatedEastern:status.previousUpdatedEastern,forPublicSnapshot:status.updatedEastern,scores:{[feature.name]:94}},
    testBuild:{forPublicSnapshot:status.updatedEastern,targets:{android:{build:'2.19/212',testNumber:13,signedInstalledVerified:true}},features:{[feature.name]:row}}};
  return {feature,status,stages,row};
}
test('three-stage score derives 94 → 95 → 96 on exact verified candidate only, does not change public data',()=>{
  const {feature,status,stages}=fixture();
  assert.equal(P.percentFor(feature,status.scoring),95);
  const original=JSON.stringify(status), result=scoreProgression(feature,status,stages);
  assert.equal(result.previous.percent,94); assert.equal(result.current.percent,95); assert.equal(result.test.percent,96);
  const markup=scoreProgressionMarkup(result);
  assert.match(markup,/94%.*previous public.*95%.*current public.*96%.*verified test-build projection/s);
  assert.match(markup,/Android 2\.19\/212 \(test 13\)/);
  assert.match(markup,/Not public/); assert.equal(JSON.stringify(status),original);
});
test('missing or stale test evidence does not become a projected number',()=>{
  const {feature,status,stages}=fixture();
  stages.testBuild.targets.android.testNumber=14;
  assert.equal(scoreProgression(feature,status,stages).test,null);
  stages.testBuild.targets.android.testNumber=13; feature.percentComplete=94; assert.equal(scoreProgression(feature,status,stages).test,null); feature.percentComplete=95; stages.testBuild.forPublicSnapshot='old';
  const result=scoreProgression(feature,status,stages);
  assert.equal(result.test,null);
  assert.match(scoreProgressionMarkup(result),/no verified test score yet/);
  stages.previousPublic.forPublicSnapshot='old';
  assert.equal(scoreProgression(feature,status,stages).previous,null);
});
test('rejects partial, wrong, duplicate, unlinked, or public-only evidence',()=>{
  for(const mutate of [
    (f,s,t,r)=>{r.completeScope=false},
    (f,s,t,r)=>{r.signedInstalled=false},
    (f,s,t,r)=>{r.effectiveInclusion=false},
    (f,s,t,r)=>{r.checks[0].id='123'},
    (f,s,t,r)=>{r.checks.push({...r.checks[0]})},
    (f,s,t,r)=>{r.checks[0].resolveIssues=['Other ready issue']},
    (f,s,t,r)=>{r.checks[0].result='Fail'},
    (f,s,t,r)=>{r.components[0].build='2.18/199';r.build='2.18/199';t.testBuild.targets.android.build='2.18/199'}
  ]) {
    const {feature,status,stages,row}=fixture();mutate(feature,status,stages,row);
    assert.throws(()=>scoreProgression(feature,status,stages),/Invalid test score record/);
  }
});
test('excluded and not-tested features do not gain a score',()=>{
  const {feature,status,stages}=fixture();feature.scoreExcluded={label:'Not tested',note:'no device'};
  assert.equal(scoreProgression(feature,status,stages),null);
  assert.equal(scoreProgressionMarkup(null),'');
});
test('published snapshot scores remain canonical; every active row has honest separate prior and unknown test data',()=>{
  assert.deepEqual(P.problems(publicStatus),[]);
  assert.equal(Object.keys(stored.previousPublic.scores).length,57);
  assert.equal(stored.previousPublic.updatedEastern, publicStatus.previousUpdatedEastern);
  assert.deepEqual(stored.testBuild.features,{});
  for (const f of publicStatus.features) {
    const stages = scoreProgression(f,publicStatus,stored);
    if(P.isExcluded(f)) assert.equal(stages,null);
    else {assert.equal(stages.current.percent,f.percentComplete);assert.equal(stages.test,null);}
  }
});
test('generated page entry points expose the progression, without changing current or marking a private pass',()=>{
  const release = new JSDOM(read('release-evidence.html')).window.document;
  const works = new JSDOM(read('what-works.html')).window.document;
  assert.equal(release.querySelectorAll('.feature-work-card .score-progression').length,57);
  assert.equal(release.querySelectorAll('.done-cell .score-progression').length,57);
  assert.equal(works.querySelectorAll('#open-items .score-progression').length,57);
  for(const node of [...release.querySelectorAll('.score-progression'),...works.querySelectorAll('.score-progression')]){
    assert.match(node.textContent,/previous public.*current public.*no verified test score yet/);
    assert.doesNotMatch(node.textContent,/verified test-build projection/);
  }
  const feature = new JSDOM(read('features/feature-android-phone-app-podcasts-and-radio.html')).window.document;
  const stage=feature.querySelector('.feature-progress .score-progression');
  assert.match(stage.textContent,/94% current public.*no verified test score yet/);
  assert.match(stage.textContent,/Dec 28, 2026, 5:52 PM Eastern/);
});
