#!/usr/bin/env node
// 저장소를 내려받으면 파일 수정 시각이 초기화된다. AutoRAG의 기간 검색은 수정 시각만 보므로,
// data/manifest.json에 적힌 기록 날짜로 수정 시각을 되돌린다.
// 사용: node tools/restore_mtime.js
const fs = require("fs");
const path = require("path");
const DATA = path.resolve(__dirname, "..", "data");
const manifest = JSON.parse(fs.readFileSync(path.join(DATA, "manifest.json"), "utf8"));
let ok = 0, missing = 0;
for (const m of manifest) {
  const abs = path.join(DATA, m.path);
  if (!fs.existsSync(abs)) { missing++; continue; }
  const when = new Date(m.mtime);
  fs.utimesSync(abs, when, when);
  ok++;
}
console.log(`수정 시각 복원: ${ok}개, 없는 파일: ${missing}개`);
