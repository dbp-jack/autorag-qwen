'use strict';

// 폴더 안에서 한국어 단어와 인접 두 글자를 함께 비교한다.
function tokens(text) {
  const terms = [];
  for (const word of text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []) {
    terms.push(word);
    if (!/[가-힣]/.test(word) || word.length <= 2) continue;
    for (let i = 1; i < word.length; i++) terms.push(word.slice(i - 1, i + 1));
  }
  return terms;
}

function passages(body) {
  const chunks = [];
  let start = 0;
  while (start < body.length) {
    let end = Math.min(body.length, start + 1000);
    if (end < body.length) {
      const lineEnd = body.lastIndexOf('\n', end);
      if (lineEnd > start + 500) end = lineEnd;
    }
    chunks.push(body.slice(start, end));
    if (end === body.length) break;
    start = end - 160;
  }
  return chunks;
}

function buildSearch(records) {
  const chunks = [];
  const frequency = new Map();
  let totalLength = 0;
  for (const record of records) {
    for (const snippet of passages(record.body)) {
      const terms = tokens(snippet);
      const counts = new Map();
      for (const term of terms) counts.set(term, (counts.get(term) || 0) + 1);
      for (const term of counts.keys()) frequency.set(term, (frequency.get(term) || 0) + 1);
      chunks.push({ record, snippet, counts, length: terms.length });
      totalLength += terms.length;
    }
  }
  const average = totalLength / chunks.length || 1;
  return function collect(folder, query, files) {
    const weights = new Map();
    for (const term of new Set(tokens(query.normalize('NFC')))) {
      const df = frequency.get(term);
      if (df) weights.set(term, Math.log1p((chunks.length - df + 0.5) / (df + 0.5)));
    }
    const hits = [];
    for (const chunk of chunks) {
      if (!chunk.record.file.startsWith(folder + '/')) continue;
      let score = 0;
      const norm = 1.2 * (0.25 + 0.75 * chunk.length / average);
      for (const [term, weight] of weights) {
        const count = chunk.counts.get(term);
        if (count) score += weight * count * 2.2 / (count + norm);
      }
      if (score > 0) hits.push({ chunk, score });
    }
    hits.sort((a, b) => b.score - a.score);
    const matched = new Set();
    for (const { chunk: { record, snippet } } of hits) {
      if (matched.has(record.file)) continue;
      if (!files.has(record.file)) {
        if (files.size >= 12) continue;
        files.set(record.file, { ...record, number: files.size + 1, snippets: [] });
      }
      const candidate = files.get(record.file);
      if (!candidate.snippets.includes(snippet)) candidate.snippets.push(snippet);
      matched.add(record.file);
      if (matched.size === 5) break;
    }
    return [...matched];
  };
}

module.exports = { buildSearch };
