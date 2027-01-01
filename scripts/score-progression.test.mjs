import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import P from '../site-data/progress-score.js';
import { scoreProgression, scoreProgressionMarkup } from '../tools/score-progression.mjs';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const publicStatus = JSON.parse(read('testing-status.json'));
const stored = JSON.parse(read('site-data/score-progression.json'));

// ALL candidate identities, receipt digests and measurements below are synthetic
// regression fixtures. None is added to actual published evidence or built pages.
const scope='relay-mobile-fallback-v1';
const opaque=n=>'receipt:'+String(n).padStart(64,'0');
const artifact=n=>'sha256:'+String(n).padStart(64,'0');
const realRelay=()=>structuredClone(publicStatus.features.find(f=>f.name==='Beebo Relay (fallback connection)'));
const canonicalCheck=()=>realRelay().listedChecks.find(c=>c.id==='484');
function fixture(real=false) {
  const syntheticIssue='Synthetic failure on test check';
  const feature = real ? realRelay() : {
    name:'Beebo Relay (fallback connection)', percentComplete:95,
    checks:{Built:true,'Automated tests':true,'Real device':true,'Real-world check':true},
    listedChecks:[structuredClone(canonicalCheck())],
    openIssues:3, issueReview:{breaking:[
      {issue:syntheticIssue,short:syntheticIssue,cost:1,coversCheck:'484'},
      {issue:'Other ready issue',short:'Other',cost:1},
      {issue:'Still needs repair',short:'Still needs repair',cost:2}
    ]}
  };
  const issue=feature.issueReview.breaking.find(i=>i.coversCheck==='484').issue;
  const status={...publicStatus,features:[feature]};
  // Same-day synthetic fixture, deliberately independent of the environment's clock
  // in tests; no represented current candidate is real.
  const date='Dec 28, 2026';
  const components=[
    {product:'android',build:'2.19/212',testNumber:13,artifactDigest:artifact(1),signedReceipt:opaque(11),installedReceipt:opaque(12)},
    {product:'windows',build:'0.1.184',testNumber:6,artifactDigest:artifact(2),signedReceipt:opaque(21),installedReceipt:opaque(22)}
  ];
  const receipts={};
  const make=(kind,extra)=>({kind,date,forPublicSnapshot:status.updatedEastern,...extra});
  for (const c of components) {
    receipts[c.signedReceipt]=make('signed-artifact',{...c,result:'Verified'});
    receipts[c.installedReceipt]=make('installed-artifact',{...c,result:'Verified'});
  }
  const inclusionReceipts={android:opaque(31),windows:opaque(32)};
  for(const c of components) receipts[inclusionReceipts[c.product]]=make('check-inclusion',{
    ...c,checkId:'484',scope,result:'Verified effective inclusion'
  });
  receipts[opaque(40)]=make('relay-route',{checkId:'484',scope,environment:'physical-phone-and-windows-host',
    connection:'mobile-data',wifi:'off',route:'Beebo Relay',components:structuredClone(components)});
  const witness=make('mapped-check',{checkId:'484',scope,result:'Pass',components:structuredClone(components),
    inclusionReceipts,routeReceipt:opaque(40),measurements:{
      starts:[5,7,8,9,10,11].map((secondsToPicture,i)=>({attempt:i+1,route:'Beebo Relay',movingPicture:true,secondsToPicture})),
      pause:'Pass',seek:'Pass',rebuffer:'none',handback:'restored-direct-route'
    }});
  receipts[opaque(50)]=witness;
  const row={publicBaselinePercent:feature.percentComplete,build:'2.19/212',date,
    components,checks:[{id:'484',result:'Pass',witnessReceipt:opaque(50),resolveIssues:[issue]}]};
  const stages={previousPublic:{updatedEastern:status.previousUpdatedEastern,forPublicSnapshot:status.updatedEastern,scores:{[feature.name]:94}},
    testBuild:{forPublicSnapshot:status.updatedEastern,asOf:date,
      targets:Object.fromEntries(components.map(c=>[c.product,{...c}])),
      receipts,features:{[feature.name]:row}}};
  return {feature,status,stages,row,witness,receipts};
}
const compute=({feature,status,stages})=>scoreProgression(feature,status,stages);
test('three-stage synthetic score derives 94 → 95 → 96 with exact paired receipts; public unchanged',()=>{
  const f=fixture(),{feature,status}=f;
  assert.equal(P.percentFor(feature,status.scoring),95);
  const original=JSON.stringify(status), result=compute(f);
  assert.equal(result.previous.percent,94); assert.equal(result.current.percent,95); assert.equal(result.test.percent,96);
  const markup=scoreProgressionMarkup(result);
  assert.match(markup,/94%.*previous public.*95%.*current public.*96%.*verified test-build projection/s);
  assert.match(markup,/Android 2\.19\/212 \(test 13\) \+ Windows 0\.1\.184 \(test 6\)/);
  assert.match(markup,/Not public/); assert.doesNotMatch(markup,/sha256:|receipt:/);
  assert.equal(JSON.stringify(status),original);
});
test('real Relay row can reach 100 only in synthetic paired complete control; no public credit',()=>{
  const f=fixture(true),original=JSON.stringify(f.status);
  assert.equal(P.percentFor(f.feature,f.status.scoring),98);
  assert.equal(compute(f).test.percent,100);
  assert.equal(compute(f).current.percent,98);assert.equal(JSON.stringify(f.status),original);
});
test('real 484 Android-only with otherwise valid component receipts and witness is rejected by required pair',()=>{
  const f=fixture(true);
  f.row.components=f.row.components.slice(0,1);
  f.witness.components=structuredClone(f.row.components);
  f.receipts[opaque(40)].components=structuredClone(f.row.components);
  delete f.stages.testBuild.targets.windows;
  assert.throws(()=>compute(f),/paired Android and Windows/);
});
test('missing or stale test evidence does not become a projected number',()=>{
  const f=fixture();
  f.stages.testBuild.targets.android.testNumber=14;
  assert.equal(compute(f).test,null);
  f.stages.testBuild.targets.android.testNumber=13;
  f.stages.testBuild.targets.android.artifactDigest=artifact(99);
  assert.equal(compute(f).test,null);
  f.stages.testBuild.targets.android.artifactDigest=artifact(1);
  f.feature.percentComplete=94; assert.equal(compute(f).test,null); f.feature.percentComplete=95;
  f.stages.testBuild.forPublicSnapshot='old';
  const result=compute(f);assert.equal(result.test,null);
  assert.match(scoreProgressionMarkup(result),/no verified test score yet/);
  f.stages.previousPublic.forPublicSnapshot='old';assert.equal(compute(f).previous,null);
});
test('signed/installed artifact and effective inclusion identities are mandatory for every component',()=>{
  for(const mutate of [
    f=>{delete f.stages.testBuild.targets.windows},
    f=>{delete f.receipts[opaque(21)]},
    f=>{delete f.receipts[opaque(22)]},
    f=>{f.receipts[opaque(21)].artifactDigest=artifact(99)},
    f=>{f.receipts[opaque(22)].artifactDigest=artifact(99)},
    f=>{f.receipts[opaque(22)].build='0.1.185'},
    f=>{f.receipts[opaque(22)].signedReceipt=opaque(11)},
    f=>{f.receipts[opaque(22)].forPublicSnapshot='old'},
    f=>{delete f.witness.inclusionReceipts.windows},
    f=>{delete f.receipts[opaque(32)]},
    f=>{f.receipts[opaque(32)].artifactDigest=artifact(99)},
    f=>{f.receipts[opaque(32)].checkId='111'}
  ]) {const f=fixture(true);mutate(f);assert.throws(()=>compute(f),/Invalid test score record/);}
});
test('mapped witness and mapped real Relay route required, unknown check scopes fail closed',()=>{
  for(const mutate of [
    f=>{delete f.row.checks[0].witnessReceipt},
    f=>{delete f.receipts[opaque(50)]},
    f=>{f.witness.components[1].artifactDigest=artifact(99)},
    f=>{f.witness.scope='unknown-scope'},
    f=>{f.witness.checkId='111'},
    f=>{f.witness.date='Dec 27, 2026'},
    f=>{f.witness.routeReceipt=opaque(99)},
    f=>{f.receipts[opaque(40)].scope='unknown-scope'},
    f=>{f.receipts[opaque(40)].route='Direct'},
    f=>{f.receipts[opaque(40)].environment='emulator'},
    f=>{f.receipts[opaque(40)].connection='wifi'},
    f=>{f.receipts[opaque(40)].components[1].installedReceipt=opaque(99)},
    f=>{f.feature.listedChecks.find(c=>c.id==='484').name='a different check'},
    f=>{f.row.checks[0].id='9999';f.feature.listedChecks.find(c=>c.id==='484').id='9999'},
    f=>{f.row.checks.push({...f.row.checks[0]})},
    f=>{f.row.checks[0].resolveIssues=['not a mapped issue']}
  ]) {const f=fixture(true);mutate(f);assert.throws(()=>compute(f),/Invalid test score record/);}
});
test('real route evidence is incomplete unless six distinct bounded moving-picture starts and pause/seek are witnessed',()=>{
  for(const mutate of [
    f=>{f.witness.measurements.starts.pop()},
    f=>{f.witness.measurements.starts[1].attempt=1},
    f=>{f.witness.measurements.starts[1].secondsToPicture=21},
    f=>{f.witness.measurements.starts[1].route='Direct'},
    f=>{f.witness.measurements.starts[1].movingPicture=false},
    f=>{f.witness.measurements.pause='NotRun'},
    f=>{f.witness.measurements.seek='NotRun'},
    f=>{delete f.witness.measurements.rebuffer},
    f=>{f.witness.measurements.handback='not-restored'},
    f=>{f.row.date='Feb 31, 2027'},
    f=>{f.row.date='Jan 1, 2099';f.stages.testBuild.asOf=f.row.date}
  ]) {const f=fixture(true);mutate(f);assert.throws(()=>compute(f),/Invalid test score record/);}
});
test('paired, mapped conclusive failure is represented but a partial unrun control is not',()=>{
  const f=fixture();
  f.row.checks[0].result='Fail';f.witness.result='Fail';delete f.row.checks[0].resolveIssues;
  f.witness.measurements.starts[0].secondsToPicture=21;
  assert.equal(compute(f).test.percent,95);
  f.witness.measurements.starts[0].secondsToPicture=10;f.witness.measurements.seek='NotRun';
  assert.throws(()=>compute(f),/not a conclusive failure/);
});
test('excluded and not-tested features do not gain a score',()=>{
  const f=fixture();f.feature.scoreExcluded={label:'Not tested',note:'no device'};
  assert.equal(compute(f),null);
  assert.equal(scoreProgressionMarkup(null),'');
});
test('published snapshot scores remain canonical; every active row has honest separate prior and unknown test data',()=>{
  assert.deepEqual(P.problems(publicStatus),[]);
  assert.equal(Object.keys(stored.previousPublic.scores).length,57);
  assert.equal(stored.previousPublic.updatedEastern, publicStatus.previousUpdatedEastern);
  assert.deepEqual(stored.testBuild.features,{});
  assert.deepEqual(stored.testBuild.targets,{});
  assert.deepEqual(stored.testBuild.receipts,{});
  assert.equal(stored.testBuild.asOf,null);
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

test('real Relay 484 rejects Android-only self-attestation even when it resolves the linked issue',()=>{
  const feature=publicStatus.features.find(f=>f.name==='Beebo Relay (fallback connection)');
  const issue=feature.issueReview.breaking.find(i=>i.coversCheck==='484').issue;
  const row={publicBaselinePercent:98,build:'2.19/212',date:'Jan 1, 2027',signedInstalled:true,effectiveInclusion:true,completeScope:true,
    components:[{product:'android',build:'2.19/212',testNumber:13}],checks:[{id:'484',result:'Pass',resolveIssues:[issue]}]};
  const stages={testBuild:{forPublicSnapshot:publicStatus.updatedEastern,targets:{android:{build:'2.19/212',testNumber:13,signedInstalledVerified:true}},features:{[feature.name]:row}}};
  assert.throws(()=>scoreProgression(feature,publicStatus,stages),/Invalid test score record/);
});
