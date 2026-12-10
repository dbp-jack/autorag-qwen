'use strict';

// node deploy/vercel/build.cjs <새 배포 폴더>. 이 폴더만 Vercel에 배포한다.
const fs = require('node:fs');
const path = require('node:path');
const { parseRecord, folderLabels } = require('../../server.js');

const root = path.resolve(__dirname, '../..');
const out = process.argv[2];
if (!out || !path.isAbsolute(out)) throw Error('새 배포 폴더의 절대 경로를 지정하세요.');
fs.mkdirSync(out, { mode: 0o700 }); // 기존 결과물을 덮어쓰지 않는다.
const write = (name, content) => fs.writeFileSync(path.join(out, name), content, { flag: 'wx' });
for (const dir of ['api', 'lib', 'public']) fs.mkdirSync(path.join(out, dir));
const data = path.join(root, 'data');
const manifest = JSON.parse(fs.readFileSync(path.join(data, 'manifest.json'), 'utf8'));
const records = manifest.map(entry => {
  const file = entry.path.normalize('NFC');
  const parts = file.split('/');
  if (!Object.hasOwn(folderLabels, parts[0]) || parts.some(p => !p || p.startsWith('.')) ||
      !/\.(md|txt)$/.test(file)) throw Error('승인되지 않은 기록 경로');
  const abs = path.join(data, file);
  if (!fs.realpathSync(abs).normalize('NFC').startsWith(data.normalize('NFC') + '/') || fs.lstatSync(abs).isSymbolicLink()) throw Error('외부 파일 경로');
  return { file, ...parseRecord(fs.readFileSync(abs, 'utf8')) };
});
if (records.length !== 2043 || new Set(records.map(r => r.file)).size !== 2043) throw Error('공개를 검토한 합성 기록 집합과 건수가 다릅니다.');
write('lib/records.json', JSON.stringify(records));
fs.copyFileSync(path.join(root, 'server.js'), path.join(out, 'lib/server.cjs'));
for (const name of ['handler.cjs', 'search.cjs']) fs.copyFileSync(path.join(__dirname, name), path.join(out, 'lib', name));
for (const route of ['check', 'status', 'samples']) write('api/' + route + '.js', "module.exports = require('../lib/handler.cjs')." + route + ";\n");
write('vercel.json', JSON.stringify({ framework: null, outputDirectory: 'public', functions: { 'api/check.js': { maxDuration: 300 } } }, null, 2));

// 총괄에서 관리하는 로컬 화면은 그대로 두고 공개본에 운영 환경 차이를 표시한다.
let html = fs.readFileSync(path.join(root, 'web/index.html'), 'utf8');
function replaceOnce(from, to) {
  if (html.split(from).length !== 2) throw Error('공개 화면 생성 기준이 바뀌었습니다: ' + from.slice(0, 40));
  html = html.replace(from, () => to);
}
replaceOnce('<div class="onboard-meta">', '<div class="onboard-meta"><p id="publicAvailability" aria-live="polite">실시간 연결 확인 중</p>');
replaceOnce('statusInfo = status.value;', `statusInfo = status.value;
    byId('publicAvailability').textContent = statusInfo.qwen === 'ready'
      ? '실시간 Qwen 대조 가능'
      : '현재는 검색과 저장 사례를 사용할 수 있습니다.';`);
replaceOnce("if (status.status === 'fulfilled' && Array.isArray(status.value?.folders)) {", `if (status.status !== 'fulfilled' || !Array.isArray(status.value?.folders)) {
    byId('publicAvailability').textContent = '현재 자유 입력 검색을 연결할 수 없습니다. 아래에서 저장 사례와 출처를 열어 주세요.';
    byId('start').disabled = true;
  }
  if (status.status === 'fulfilled' && Array.isArray(status.value?.folders)) {`);
replaceOnce('<small>AUTORAG AGENT</small>', '<small>BM25 · 공개 서버</small>');
replaceOnce('합성 기록 평가 · 28문항', '로컬 AutoRAG 평가 · 28문항');
replaceOnce('판정 성능과 측정 방법', '로컬 AutoRAG 판정 성능과 측정 방법');
replaceOnce("function feedbackControl(input,folder,file) {","function feedbackControl(input,folder,file) {\n  if (!statusInfo?.feedback) return document.createDocumentFragment();");
replaceOnce("'서버 연결됨'", "'경량 검색 · Qwen 연결 설정됨'");
write('public/index.html', html);
console.log('공개 화면, API 3개, 서버 전용 합성 기록 ' + records.length + '건 준비 완료');
