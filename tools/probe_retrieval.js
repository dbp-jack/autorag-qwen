// 기준선 점검: 검증 문장을 그대로(폴더만 한정해서) 검색했을 때 정답 기록이 몇 위에 나오는지 본다.
// 사전 준비물이며 서비스 코드가 아니다. 4개씩 동시에 돌리므로 4~5분 걸리고, 건당 시간은 실제 사용 때보다 길게 나온다.
// 사용: node tools/probe_retrieval.js
const { execFile } = require("child_process");
const fs = require("fs"), path = require("path");
const P = process.argv[2] || path.resolve(__dirname, "..");
const qs = JSON.parse(fs.readFileSync(path.join(P, "eval/questions.json"), "utf8"));
const env = { ...process.env, AUTORAG_HOME: path.join(P, ".autorag-home"), AUTORAG_CONFIG: path.join(P, ".autorag-home/config.json") };
const run = (q) => new Promise((res) => {
  const t0 = Date.now();
  execFile("autorag", ["lite", "retrieve", q.input, "--top-k", "20", "--scope", q.folder, "--json", "--workspace", P], { env, maxBuffer: 1 << 26 }, (err, out) => {
    let r = []; try { r = JSON.parse(out).results || []; } catch (e) { return res({ q, err: String(err || e).slice(0, 200) }); }
    const inFolder = r.filter((x) => x.source.includes("/" + q.folder + "/"));
    const rel = (s) => s.slice(s.indexOf("/data/") + 6);
    const ranks = q.gold.map((g) => { const i = inFolder.findIndex((x) => rel(x.source) === g.normalize("NFC") || rel(x.source).normalize("NFC") === g.normalize("NFC")); return i < 0 ? null : i + 1; });
    res({ q, ms: Date.now() - t0, n: r.length, nIn: inFolder.length, ranks, top: inFolder.slice(0, 3).map((x) => rel(x.source)) });
  });
});
(async () => {
  const out = []; const pool = 4;
  for (let i = 0; i < qs.length; i += pool) out.push(...await Promise.all(qs.slice(i, i + pool).map(run)));
  let hit5 = 0, hit10 = 0, withGold = 0;
  for (const o of out) {
    if (o.err) { console.log(o.q.id, "ERR", o.err); continue; }
    const best = o.ranks.filter((x) => x).sort((a, b) => a - b)[0];
    if (o.q.gold.length) { withGold++; if (best && best <= 5) hit5++; if (best && best <= 10) hit10++; }
    console.log(o.q.id, o.q.expected.padEnd(5), "정답순위=" + JSON.stringify(o.ranks), "폴더내결과=" + o.nIn + "/" + o.n, (o.ms / 1000).toFixed(1) + "s", "| 1위:", o.top[0] || "-");
  }
  console.log(`정답이 있는 문장 ${withGold}개 중 5위 안 ${hit5}개, 10위 안 ${hit10}개`);
})();
