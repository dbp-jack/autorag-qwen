// 평가 문장을 한 번에 하나씩 전송하고 서버의 최종 판정과 검색 trace를 채점한다.
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const questions = require('./questions.json');

const url = 'http://127.0.0.1:' + (process.env.PORT || 3000);
const verdicts = ['충돌', '일치', '기록 없음'];
const dropLabels = {invalid_candidate:'후보에 없는 번호',quote_not_found:'후보 발췌문 또는 원문에 없는 인용구',
  missing_reason:'이유 누락',other_speaker:'발화자 불일치',unmatched_utterance:'단일 발언과 불일치',no_record_verdict:'기록 없음 판정의 인용'};
const hardIds = ['A05','A13','A16','A09','A15','B07','A17','B05'];
const norm = s => s.normalize('NFC');
const uniqueFiles = files => [...new Set(files.map(norm))];
const matches = (files, gold) => files.some(file => gold.map(norm).includes(norm(file)));
const avg = numbers => numbers.length ? numbers.reduce((a,b) => a+b, 0) / numbers.length : null;
const known = value => Number.isFinite(value) && value >= 0;
const resultPath = path.join(__dirname, 'results.json');
const reportPath = path.join(__dirname, '../docs/pitch/benchmark_report.md');

function rate(rows, predicate) {
  return { hits: rows.length ? rows.filter(predicate).length : null, total: rows.length };
}

function seconds(values) {
  const sorted = values.filter(known).sort((a,b) => a-b);
  const n = sorted.length;
  return { count: n, median: n ? (sorted[(n-1)>>1] + sorted[n>>1]) / 2000 : null,
    max: n ? sorted[n-1] / 1000 : null };
}

function score(q, result, elapsedMs, startedAt) {
  if (result.folder !== q.folder || result.input !== q.input || !['cached','live'].includes(result.mode))
    throw Error('요청과 결과가 일치하지 않습니다.');
  const cached = result.mode === 'cached';
  const trace = (cached ? result.attemptTrace : result.trace) || [];
  const step = name => trace.find(t => t.step === name) || {};
  const search = step('retrieve');
  const notice = result.notice || null;
  const queryStats = search.queryStats ?? null;
  const rawOK = queryStats?.some(s => s.kind === 'original' && s.ok);
  const candidates = !cached && search.searched ? uniqueFiles(result.sources.map(s => s.file)) : null;
  const raw = rawOK && Array.isArray(search.originalFiles) ? uniqueFiles(search.originalFiles) : search.searched && search.queries === 1 ? candidates : null;
  const extraOK = Boolean(candidates && search.queries > 1 && search.searched);
  const premises = result.premises || [];
  const actual = verdicts.find(v => premises.some(p => p.verdict === v)) ?? null;
  const judged = !cached && actual !== null;
  const status = cached ? 'cached' : judged ? 'live' : /설정이 없어/.test(notice || '') && search.searched ? 'search_only' : 'failed';
  const citations = premises.flatMap(p => p.evidence.map(({content, ...e}) => ({...e, verdict: p.verdict})));
  const conflictFiles = citations.filter(c => c.verdict === '충돌').map(c => c.file);
  return { id: q.id, folder: q.folder, input: q.input, expected: q.expected, gold: q.gold,
    distractors: q.distractors, startedAt, mode: result.mode, status, actual, notice,
    queries: queryStats?.map(s => s.query) ?? (search.queries === 1 ? [q.input] : null),
    queryStats, rawFiles: raw, candidateFiles: candidates,
    rawCount: raw?.length ?? null, candidateCount: candidates?.length ?? null,
    rawGold: raw && q.gold.length ? matches(raw, q.gold) : null,
    expanded: extraOK, mergedGold: extraOK && q.gold.length ? matches(candidates, q.gold) : null,
    premises: premises.map(({evidence, ...p}) => p), citations,
    goldConflictCitation: judged ? matches(conflictFiles, q.gold) : null,
    distractorConflictCitations: judged ? conflictFiles.filter(f => matches([f], q.distractors)).length : null,
    drops: judged ? step('judge').citationDropReasons ?? null : null,
    ms: { premises: judged ? step('premises').ms ?? null : null,
      retrieve: search.searched ? search.ms : null, judge: judged ? step('judge').ms ?? null : null,
      total: judged ? elapsedMs : null }, trace,
    cachedTrace: cached ? result.trace : undefined };
}

async function evaluate(q) {
  const attempts = [];
  const firstStart = Date.now();
  for (let n=0; n<2; n++) {
    const start = Date.now();
    const startedAt = new Date(start).toISOString();
    let row;
    try {
      const res = await fetch(url + '/api/check', { method: 'POST', headers: {'Content-Type':'application/json'},
        body: JSON.stringify({folder:q.folder,text:q.input}), signal: AbortSignal.timeout(900000) });
      if (!res.ok) throw Error('HTTP ' + res.status);
      const lines = (await res.text()).trim().split('\n');
      const result = JSON.parse(lines.at(-1));
      if (result.type !== 'result') throw Error('결과 줄 누락');
      row = score(q, result, Date.now()-firstStart, startedAt);
    } catch (err) {
      row = { id:q.id, expected:q.expected, folder:q.folder, input:q.input, gold:q.gold, status:'failed',
        actual:null, notice:err.name === 'TimeoutError' ? 'timeout' : err.message, startedAt };
    }
    attempts.push({ startedAt, status:row.status, notice:row.notice, elapsedMs:Date.now()-start });
    if (n || row.status === 'live' || !/429|408|504|시간\s*초과|timed?\s*out|timeout/i.test(row.notice || ''))
      return {...row, attempts};
  }
}

function summarize(rows, { searchRuns = rows } = {}) {
  const live = rows.filter(r => r.status === 'live');
  const hits = live.filter(r => r.expected === '충돌' && r.actual === '충돌');
  const raw = searchRuns.filter(r => typeof r.rawGold === 'boolean');
  const merged = searchRuns.filter(r => typeof r.mergedGold === 'boolean');
  const paired = merged.filter(r => typeof r.rawGold === 'boolean' && known(r.rawCount) && known(r.candidateCount));
  const checked = live.filter(r => r.drops != null);
  const reasons = {};
  for (const r of checked) for (const [reason,count] of Object.entries(r.drops)) reasons[reason] = (reasons[reason] || 0) + count;
  const counts = Object.fromEntries(['live','cached','search_only','failed'].map(s => [s,rows.filter(r=>r.status===s).length]));
  const timings = Object.fromEntries(['premises','retrieve','judge','total'].map(k => [k,seconds(rows.map(r=>r.ms?.[k]))]));
  timings.perQuery = seconds(rows.flatMap(r => r.queryStats?.filter(s => s.ok).map(s => s.ms) ?? []));
  const errors = live.filter(r=>r.expected!==r.actual).map(r=>({id:r.id,expected:r.expected,actual:r.actual,
    reason:r.distractorConflictCitations ? '충돌 근거로 방해물 인용' :
      r.gold.length && r.candidateFiles && !matches(r.candidateFiles,r.gold) ? '검색 후보에서 정답 누락' :
      r.gold.length && r.candidateFiles ? '정답이 후보에 있었으나 판정 오류' :
      r.expected === '기록 없음' ? '기록 없음 문장에 근거를 채택함' : '후보 기록 부족으로 원인 미확인'}));
  return {attempted:rows.length, counts, planned:questions.length,
    baseline:{top5:{hits:20,total:23},top10:{hits:21,total:23}, source:'docs/HANDOFF.md §5'},
    raw:rate(raw,r=>r.rawGold),rawMeanCandidates:avg(raw.map(r=>r.rawCount).filter(known)),
    merged:rate(merged,r=>r.mergedGold),mergedMeanCandidates:avg(merged.map(r=>r.candidateCount)),
    paired:{count:paired.length,raw:rate(paired,r=>r.rawGold),merged:rate(paired,r=>r.mergedGold),
      rawMean:avg(paired.map(r=>r.rawCount)),mergedMean:avg(paired.map(r=>r.candidateCount)),
      meanDifference:avg(paired.map(r=>r.candidateCount-r.rawCount))},
    matrix:Object.fromEntries(verdicts.map(e=>[e,Object.fromEntries(verdicts.map(a=>[a,live.some(r=>r.expected===e) ? live.filter(r=>r.expected===e && r.actual===a).length : null]))])),
    accuracy:rate(live,r=>r.expected===r.actual),
    goldCitationRate:rate(live.filter(r=>r.gold.length),r=>matches(r.citations.map(c=>c.file),r.gold)),
    conflictRecall:rate(live.filter(r=>r.expected==='충돌'),r=>r.actual==='충돌'),
    falseAlarms:rate(live.filter(r=>r.expected!=='충돌'),r=>r.actual==='충돌'),goldConflictCitation:rate(hits,r=>r.goldConflictCitation),
    distractorConflictCitations:live.length ? live.reduce((n,r)=>n+r.distractorConflictCitations,0) : null,
    citationChecks:checked.length,dropReasons:checked.length ? reasons : null,timings,errors };
}

const na = '미측정';
const countText = r => r.total ? r.total+'개 중 '+r.hits+'개' : na;
const numberText = n => known(n) ? Number(n.toFixed(3)).toString() : na;
const displayStatus = { live:'실시간 판정',cached:'저장된 판정',search_only:'원문 검색만',failed:'호출 실패' };
function countLabel(n) { return known(n) ? Number(n.toFixed(2)).toString() : na; }
function report(doc) {
  const {summary:s,runs,conditions:c,previousSearchOnly:prior} = doc;
  const table = (headers,rows) => [headers,headers.map(()=> '---'),...rows].map(r=>'| '+r.join(' | ')+' |').join('\n');
  const hard = hardIds.map(id => {
    const q = questions.find(q=>q.id===id), r=runs.find(r=>r.id===id && r.status==='live');
    return [id,q.note,q.expected,r?.status==='live'?r.actual:na,r?.status==='live'?(q.expected===r.actual?'통과':'실패'):na];
  });
  const result = ['# 과거 기록 대조 성능 측정','## 발표 수치',
    doc.highlights ? doc.highlights.map(line => '- '+line).join('\n') : s.counts.live ? '- 실시간 충돌 탐지 '+countText(s.conflictRecall)+'\n- 헛경보 '+countText(s.falseAlarms)+'\n- 충돌 정답의 근거 인용 '+countText(s.goldConflictCitation)+'\n- 전체 응답 중앙값 '+numberText(s.timings.total.median)+'초' :
    '- 사전 원문 검색에서 정답 근거가 있는 23문장 중 20문장은 5위 안에 정답 파일이 있었다.\n- 같은 검색에서 23문장 중 21문장은 10위 안에 정답 파일이 있었다.\n- '+(s.raw.total ? '앱 원문 검색 표본에서는 정답 파일이 지정된 '+countText(s.raw)+'에서 정답 파일을 찾았다.' : '고정 데이터는 2,000건이다.'),
    '## 측정 조건',c.description,
    '집계 시각 '+new Date(doc.measuredAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})+' KST. '+c.executionTime+
    ' 데이터 '+c.records.toLocaleString('ko-KR')+'건. 생성 모델 목표값 qwen4-max. 실제 모델 '+(c.observedModel || '확인되지 않음')+
    '. temperature '+(c.temperature ?? '확인되지 않음')+'. 검색 방식 '+(c.retrieval || '미기록')+'. 폴더별 검색어당 top-k '+c.topK+'.',
    '정답표 28문장(충돌 17, 일치 6, 기록 없음 5) 중 실행 기록은 '+runs.length+'건, 고유 문항은 '+new Set(runs.map(r=>r.id)).size+'개다. 검색어 수를 확인한 실행 '+runs.filter(r=>Array.isArray(r.queries)).length+'건의 총 검색어 수는 '+runs.reduce((n,r)=>n+(r.queries?.length || 0),0)+'개다. '+Object.entries(s.counts).map(([k,v])=>displayStatus[k]+' '+v+'개').join(', ')+'.',
    '## 검색',table(['조건','정답 파일 포함 문장','평균 고유 후보 파일 수¹'],[
      ['사전 원문 검색 · 순위 5 이내',countText(s.baseline.top5),'기록 없음'],
      ['사전 원문 검색 · 순위 10 이내',countText(s.baseline.top10),'기록 없음'],
      ...(prior ? [['기존 검색 전용 표본 · top-k '+prior.conditions.topK,countText(prior.summary.raw),countLabel(prior.summary.rawMeanCandidates)]] : []),
      [(c.searchSample || '앱')+' 원문 검색 · top-k '+c.topK,countText(s.raw),countLabel(s.rawMeanCandidates)],
      [(c.searchSample || '앱')+' 전제 확장 포함 · 검색어별 top-k '+c.topK,countText(s.merged),numberText(s.mergedMeanCandidates)]]),
    '¹ 정답 파일이 지정된 문장을 기준으로 센다. 사전 측정은 폴더 안에서 원문 검색 결과 최대 20개를 받아 순위를 확인했다. 정답 파일이 여러 개면 하나 이상 찾은 문장을 1개로 센다. '+(s.paired.count ? '같은 '+s.paired.count+'문장의 원문 평균은 '+numberText(s.paired.rawMean)+'개, 병합 평균은 '+numberText(s.paired.mergedMean)+'개, 평균 차이는 '+numberText(s.paired.meanDifference)+'개다.' : '원문·병합 후보를 함께 측정한 문장이 없어 후보 수 차이는 미측정이다.'),
    '## 판정', '실시간 판정 '+s.counts.live+'문장. 전제별 판정 중 충돌, 일치, 기록 없음 순으로 문장 판정을 정한다. 충돌 탐지 '+countText(s.conflictRecall)+'(전체 대상 17개), 헛경보 '+countText(s.falseAlarms)+'(전체 대상 11개).',
    table(['기대 ＼ 실제',...verdicts],verdicts.map(e=>[e,...verdicts.map(a=>s.matrix[e][a] ?? na)])),
    '## 근거',table(['규칙','결과'],[['충돌로 맞힌 문장의 충돌 전제에서 정답 파일 인용',countText(s.goldConflictCitation)],
      ['방해물을 충돌 근거로 쓴 횟수',numberText(s.distractorConflictCitations)],
      ...[...new Set([...Object.keys(dropLabels), ...Object.keys(s.dropReasons || {})])].map(k=>[dropLabels[k] || k,s.dropReasons ? s.dropReasons[k] || 0 : na])]),
    '인용 탈락 사유를 관측한 실시간 판정은 '+s.citationChecks+'개다. 번호·인용구 검증 실패와 발화자·서식 검증 실패를 구분한다.',
    ...(doc.evidenceReview ? ['### '+doc.evidenceReview.title,...doc.evidenceReview.paragraphs] : []),
    '## 시간',table(['구간','실측 표본 수','중앙값(초)','최댓값(초)'],Object.entries({premises:'전제 추출',retrieve:'검색 단계',perQuery:'검색어 1개',judge:'판정',total:'입력부터 최종 응답까지'}).map(([k,v])=>[v,s.timings[k].count,numberText(s.timings[k].median),numberText(s.timings[k].max)])),
    ...(doc.additionalTiming ? [doc.additionalTiming.description] : []),
    '검색 단계에 전제 추출 대기가 겹칠 수 있다. 전체 시간은 클라이언트가 받은 실시간 판정 완료 응답의 경과 시간이다.',
    '## 어려운 문장',table(['ID','검증 내용','기대','실제','판정 통과'],hard),
    '## 틀린 문장',s.errors.length ? table(['ID','기대','실제','관측된 원인'],s.errors.map(r=>[r.id,r.expected,r.actual,r.reason])) :
    s.counts.live?'실시간 판정 표본에서 오답이 없었다.':'실시간 판정이 없어 오답을 판별할 수 없다.',
    '## 측정 안 함',c.gaps,
    '실시간 판정 미확보 문장 '+questions.filter(q=>!runs.some(r=>r.id===q.id && r.status==='live')).map(q=>q.id).join(', '),
    ...(c.priorCoverage ? [c.priorCoverage] : []),
    '## 출처','[정답표](../../eval/questions.json) · [문장별 원자료](../../eval/results.json) · [사전 기준선](../HANDOFF.md#5-정답표와-검증-문장) · [기존 API 실행 기록](qa_test_cases.md)'];
  return result.join('\n\n')+'\n';
}

async function save(filename, text) {
  const temp = filename+'.'+randomUUID()+'.tmp';
  await fs.writeFile(temp,text);
  await fs.rename(temp,filename);
}
async function main(args) {
  if (args.includes('--ablation')) throw Error('원문 후보만 받는 판정 API가 필요합니다. 추가 호출 없이 종료합니다.');
  if (args.length && !(args.length===2 && args[0]==='--only')) throw Error('사용법: node eval/run_eval.js [--only A10,A11,A13,A18,B03,B06]');
  const ids=args.length ? args[1].split(',') : questions.map(q=>q.id);
  const selected=ids.map(id=>questions.find(q=>q.id===id));
  if (new Set(ids).size!==ids.length || selected.some(q=>!q)) throw Error('중복되거나 알 수 없는 문장 ID');
  const res=await fetch(url+'/api/status',{signal:AbortSignal.timeout(5000)});
  if (!res.ok) throw Error('서버 상태 확인 실패');
  const state=await res.json();
  if (!Array.isArray(state.folders) || state.indexStale) throw Error('서버 폴더 또는 색인 상태 확인 필요');
  const runs=[];
  const start=new Date().toISOString();
  for (const q of selected) {
    const row=await evaluate(q);
    runs.push(row);
    console.log(q.id,displayStatus[row.status],row.actual ?? na);
  }
  const measuredAt=new Date().toISOString();
  const conditions={description:'지정 문장을 /api/check로 하나씩 순서대로 호출했다.',
    executionTime:'실행 구간(UTC) '+start+' ~ '+measuredAt+'.',
    retrieval:state.retrieval ?? null, records:state.folders.reduce((n,f)=>n+f.count,0),topK:8,observedModel:state.model ?? null,
    temperature:state.temperature ?? null,gaps:'선택 평가(원문 후보만 사용한 추가 판정, 샘플 반복 일관성)는 실행하지 않았다. 표의 미측정 항목은 해당 실행에서 관측 가능한 자료가 없었다.'};
  const doc={measuredAt,conditions,summary:summarize(runs),runs};
  const md=report(doc);
  console.log(md);
  // 형식 점검이 제출용 원자료를 덮어쓰지 않도록 부분 실행 결과는 표준 출력에만 쓴다.
  if (args.length) console.log(JSON.stringify(doc));
  else {
    await save(resultPath,JSON.stringify(doc,null,2)+'\n');
    await save(reportPath,md);
  }
}
if (require.main===module) main(process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={score,summarize,report};
