'use strict';

const { check, ready, qwenModel, samples, folderLabels } = require('./server.cjs');
const records = require('./records.json');
const { buildSearch } = require('./search.cjs');
const folders = Object.entries(folderLabels).map(([id, label]) => ({
  id, label, count: records.filter(record => record.file.startsWith(id + '/')).length,
}));
let collect;

exports.status = (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') return res.status(405).end();
  res.json({ folders, qwen: ready() ? 'ready' : 'missing', model: qwenModel(), retrieval: 'bm25', indexStale: false, feedback: false });
};

exports.samples = (req, res) => {
  if (req.method !== 'GET') return res.status(405).end();
  res.json(samples);
};

function collectRecords(folder, query, files) {
  collect ||= buildSearch(records);
  return collect(folder, query, files);
}

exports.check = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).end();
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') return res.status(415).json({ error: 'JSON 입력이 필요합니다.' });
  const folder = req.body?.folder;
  const input = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
  if (!Object.hasOwn(folderLabels, folder) || !input || input.length > 2000) {
    return res.status(400).json({ error: '폴더와 1~2000자 문장을 확인해 주세요.' });
  }
  res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
  const emit = row => res.write(JSON.stringify(row) + '\n');
  try {
    emit(await check(folder, input, emit, { collect: collectRecords, cacheResults: false }));
  } finally {
    res.end();
  }
};
