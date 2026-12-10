#!/usr/bin/env node
// 목 데이터 생성기. 사전 준비물이며 서비스 코드가 아니다.
// 사용: node tools/generate_data.js [--personal 1800] [--requirements 200] [--seed 20261210]
// 결과: data/personal_history, data/project_requirements, data/manifest.json, eval/ledger.json, eval/questions.json
const fs = require("fs");
const path = require("path");
const personal = require("./seed_personal");
const req = require("./seed_requirements");
const evalSeed = require("./seed_eval");
const P = require("./pools");

const arg = (name, def) => { const i = process.argv.indexOf("--" + name); return i > 0 ? Number(process.argv[i + 1]) : def; };
const N_PERSONAL = arg("personal", 1800);
const N_REQ = arg("requirements", 200);
let seed = arg("seed", 20261210);
const ROOT = path.resolve(__dirname, "..");
const DATA = path.join(ROOT, "data");
const EVAL = path.join(ROOT, "eval");

const rnd = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const pad = (n, w = 2) => String(n).padStart(w, "0");
const DAY = 86400000;
const randDate = (from, to) => { const a = Date.parse(from + "T00:00:00Z"), b = Date.parse(to + "T00:00:00Z"); return new Date(a + Math.floor(rnd() * ((b - a) / DAY + 1)) * DAY).toISOString().slice(0, 10); };
const fill = (s, extra = {}) => s
  .replace(/\{feat2\}/g, () => pick(P.feats)).replace(/\{feat\}/g, () => pick(P.feats))
  .replace(/\{rfeat\}/g, () => pick(P.rfeats)).replace(/\{proj\}/g, () => extra.proj || pick(P.projects))
  .replace(/\{who\}/g, () => extra.who || pick(P.who)).replace(/\{kw\}/g, () => extra.kw || "").replace(/\{n\}/g, () => int(2, 9));

const manifest = [];
const used = new Set();
function write(rel, content, date) {
  let r = rel, i = 2;
  while (used.has(r)) { const e = path.extname(rel); r = rel.slice(0, -e.length) + "_" + i++ + e; }
  used.add(r);
  const abs = path.join(DATA, r);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
  const when = new Date(`${date}T${pad(int(8, 23))}:${pad(int(0, 59))}:00+09:00`);
  fs.utimesSync(abs, when, when);
  manifest.push({ path: r, mtime: when.toISOString() });
  return r;
}
const md = (d, source, project, speaker, title, body) => `---\ndate: ${d}\nsource: ${source}\nproject: ${project}\nspeaker: ${speaker}\n---\n\n# ${title}\n\n${body}\n`;
function chatDay(d, lines, startHour) {
  const [y, m, dd] = d.split("-").map(Number);
  let h = startHour || int(9, 22), min = int(0, 50);
  const out = [`--------------- ${y}년 ${m}월 ${dd}일 ---------------`];
  for (const line of lines) {
    const k = line.indexOf(": "); const who = line.slice(0, k), text = line.slice(k + 2);
    const ap = h < 12 ? "오전" : "오후"; const h12 = h % 12 === 0 ? 12 : h % 12;
    out.push(`[${who}] [${ap} ${h12}:${pad(min)}] ${text}`);
    min += int(0, 2); if (min > 59) { min -= 60; h = Math.min(23, h + 1); }
  }
  return out.join("\n");
}
const chatFile = (w, d, body) => `카카오톡 대화 - ${w}\n저장한 날짜 : ${d}\n\n${body}\n`;

fs.rmSync(DATA, { recursive: true, force: true });
fs.mkdirSync(EVAL, { recursive: true });

// 1) 시나리오 A 핵심 사건
const ledger = [];
let nSignalA = 0;
for (const ev of personal) {
  const recs = [];
  for (const r of ev.records) {
    const fixed = /\.(md|txt)$/.test(r.s);
    const isChat = Array.isArray(r.t);
    const name = fixed ? r.s : `${r.d}_${r.s}${isChat ? ".txt" : ".md"}`;
    const proj = r.role === "trap" ? "예약온" : ev.project;
    const content = isChat ? chatFile(r.w, r.d, chatDay(r.d, r.t))
      : md(r.d, r.k, proj, "나", (fixed ? r.s.replace(/\.md$/, "") : r.s).replace(/_/g, " "), r.t);
    const rel = write(path.join("personal_history", r.f, name), content, r.d);
    recs.push({ path: rel, date: r.d, role: r.role, kind: r.k });
    nSignalA++;
  }
  ledger.push({ id: ev.id, folder: "personal_history", type: ev.type, project: ev.project, keywords: ev.kw, gold: ev.gold, records: recs });
}

// 2) 시나리오 A 방해물: 키워드만 스치는 기록
let nMention = 0;
for (const ev of personal) {
  for (let i = 0; i < 4; i++) {
    const kw = ev.kw[i % ev.kw.length];
    const d = randDate("2025-06-01", "2026-12-08");
    if (i === 3) {
      const who = pick(P.who);
      const lines = pick(P.mentionChat).map((l) => fill(l, { kw, who })).concat(fill(pick(P.chatPairs)[0], { who }), "나: 응");
      write(path.join("personal_history", "noise", "chat", `${d}_kakao_${who}.txt`), chatFile(who, d, chatDay(d, lines)), d);
    } else {
      const body = [fill(pick(P.mention), { kw }), fill(pick(P.memo))].join(" ");
      write(path.join("personal_history", "noise", "memo", `${d}_메모.md`), md(d, "메모", "공통", "나", `${d} 메모`, body), d);
    }
    nMention++;
  }
}

// 3) 시나리오 A 배경 기록
const noiseA = N_PERSONAL - nSignalA - nMention;
for (let i = 0; i < noiseA; i++) {
  const d = randDate("2025-06-01", "2026-12-08");
  const x = rnd();
  if (x < 0.4) {
    const proj = pick(P.projects);
    const body = Array.from({ length: int(2, 4) }, () => "- " + fill(pick(P.dev), { proj })).join("\n");
    write(path.join("personal_history", "noise", "devlog", `${d}_작업로그.md`), md(d, "개발 로그", proj, "나", `${d} 작업 로그`, body), d);
  } else if (x < 0.7) {
    const body = Array.from({ length: int(2, 4) }, () => fill(pick(P.memo))).join(" ");
    write(path.join("personal_history", "noise", "memo", `${d}_메모.md`), md(d, "메모", "공통", "나", `${d} 메모`, body), d);
  } else if (x < 0.9) {
    const who = pick(P.who);
    const lines = Array.from({ length: int(2, 3) }, () => pick(P.chatPairs)).flat().map((l) => fill(l, { who }));
    write(path.join("personal_history", "noise", "chat", `${d}_kakao_${who}.txt`), chatFile(who, d, chatDay(d, lines)), d);
  } else {
    const done = Array.from({ length: 3 }, () => "- " + fill(pick(P.weeklyDone))).join("\n");
    const next = Array.from({ length: 2 }, () => "- " + fill(pick(P.weeklyNext))).join("\n");
    write(path.join("personal_history", "noise", "weekly", `${d}_주간점검.md`), md(d, "주간 점검", "공통", "나", `${d} 주간 점검`, `한 일\n${done}\n\n다음 주\n${next}`), d);
  }
}

// 4) 시나리오 B 핵심 파일
let nSignalB = 0;
const RQ = "project_requirements";
write(path.join(RQ, req.spec.file), md(req.spec.d, "요구사항 명세서", "예약온", "합의 문서", req.spec.title, req.spec.intro + "\n\n" + req.spec.items.map(([h, t]) => `## ${h}\n\n${t}`).join("\n\n")), req.spec.d); nSignalB++;
write(path.join(RQ, req.octChat.file), chatFile(req.octChat.with, "2026-10-31", req.octChat.days.map(([d, lines]) => chatDay(d, lines)).join("\n\n")), "2026-10-31"); nSignalB++;
write(path.join(RQ, req.novMeeting.file), md(req.novMeeting.d, "회의록", "예약온", "회의 참석자", req.novMeeting.title, req.novMeeting.intro + "\n\n" + req.novMeeting.items.map((t, i) => `${i + 1}. ${t}`).join("\n")), req.novMeeting.d); nSignalB++;
for (const r of req.extra) {
  const isChat = Array.isArray(r.t);
  const content = isChat ? chatFile(r.w, r.d, chatDay(r.d, r.t)) : md(r.d, r.k, "예약온", "나", r.s.replace(/_/g, " "), r.t);
  write(path.join(RQ, r.f, `${r.d}_${r.s}${isChat ? ".txt" : ".md"}`), content, r.d); nSignalB++;
}
for (const ev of req.events) {
  const recs = ev.sources.map((s) => ({ path: path.join(RQ, s), role: "core" }));
  for (const r of recs) if (!used.has(r.path)) throw new Error("원장에 적힌 파일이 없다: " + r.path);
  ledger.push({ id: ev.id, folder: RQ, type: ev.type, project: "예약온", keywords: ev.kw, gold: ev.gold, records: recs });
}

// 5) 시나리오 B 배경 기록
for (let i = 0; i < N_REQ - nSignalB; i++) {
  const d = randDate("2026-08-20", "2026-12-08");
  const x = rnd();
  if (x < 0.45) {
    const lines = Array.from({ length: int(1, 3) }, () => pick(P.clientPairs)).flat();
    write(path.join(RQ, "chats", `${d}_kakao_박실장.txt`), chatFile("박 실장", d, chatDay(d, lines)), d);
  } else if (x < 0.9) {
    const body = Array.from({ length: int(2, 3) }, () => "- " + fill(pick(P.worklog))).join("\n");
    write(path.join(RQ, "worklog", `${d}_작업메모.md`), md(d, "작업 메모", "예약온", "나", `${d} 예약온 작업 메모`, body), d);
  } else {
    const body = Array.from({ length: 3 }, () => "- " + pick(P.meetingBits)).join("\n");
    write(path.join(RQ, "meetings", `${d}_짧은회의.md`), md(d, "회의 메모", "예약온", "회의 참석자", `${d} 짧은 회의`, body), d);
  }
}

// 6) 정답표와 검증 문장
const byId = Object.fromEntries(ledger.map((e) => [e.id, e]));
const questions = evalSeed.map((q) => {
  const evs = q.events.map((id) => { if (!byId[id]) throw new Error("없는 사건: " + id); return byId[id]; });
  const gold = q.expected === "기록 없음" ? [] : evs.flatMap((e) => e.records.filter((r) => r.role === q.goldRole).map((r) => r.path));
  const distractors = evs.flatMap((e) => e.records.filter((r) => r.role !== q.goldRole && r.role !== "support").map((r) => r.path));
  return { ...q, gold, distractors };
});
fs.writeFileSync(path.join(EVAL, "ledger.json"), JSON.stringify(ledger, null, 2));
fs.writeFileSync(path.join(EVAL, "questions.json"), JSON.stringify(questions, null, 2));
fs.writeFileSync(path.join(DATA, "manifest.json"), JSON.stringify(manifest));

const count = (prefix) => manifest.filter((m) => m.path.startsWith(prefix)).length;
console.log(JSON.stringify({
  total: manifest.length,
  personal_history: count("personal_history"), project_requirements: count(RQ),
  A_핵심기록: nSignalA, A_키워드방해물: nMention, A_배경: noiseA, B_핵심파일: nSignalB, B_배경: N_REQ - nSignalB,
  사건수: ledger.length, 검증문장: questions.length,
  폴더별: Object.fromEntries(["personal_history/notes", "personal_history/chats", "personal_history/issues", "personal_history/noise", RQ + "/chats", RQ + "/worklog", RQ + "/meetings"].map((p) => [p, count(p + "/")])),
}, null, 1));
