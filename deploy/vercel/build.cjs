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
if (records.length !== 2040 || new Set(records.map(r => r.file)).size !== 2040) throw Error('공개를 검토한 합성 기록 집합과 건수가 다릅니다.');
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
replaceOnce('<div class="case-actions">', '<p id="publicAvailability" aria-live="polite">저장된 사례와 출처를 바로 볼 수 있습니다. 자유 입력 검색의 연결 상태를 확인하고 있습니다.</p><div class="case-actions">');
replaceOnce('statusInfo = status.value;', `statusInfo = status.value;
    byId('publicAvailability').textContent = statusInfo.qwen === 'ready'
      ? '새 문장을 입력하면 합성 기록을 검색하고 Qwen이 출처와 함께 판정합니다. 저장 사례도 바로 볼 수 있습니다.'
      : '새 문장을 입력하면 합성 기록에서 근거 후보를 찾습니다. 현재 Qwen 판정은 미설정이며, 아래에서 이전 판정과 인용을 열 수 있습니다.';`);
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
html = html.replace(/<span class="autorag"><img[^>]*>[\s\S]*?<\/span>/, '<span class="autorag">BM25 검색</span>');
write('public/index.html', html);
console.log('공개 화면, API 3개, 서버 전용 합성 기록 ' + records.length + '건 준비 완료');
