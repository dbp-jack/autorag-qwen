#!/bin/bash
# 임베딩 서버를 띄운다. 띄워 두면 `autorag lite retrieve` 한 번이 약 11.5초에서 3~6초로 줄어든다.
# 사용: tools/start_embed_server.sh   (끝낼 때는 Ctrl+C)
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
if [ ! -x "$ROOT/.autorag/bin/minsync" ]; then
  echo "검색 엔진 바이너리가 없다: $ROOT/.autorag/bin/minsync (tools/setup_index.sh 참고)" >&2
  exit 1
fi
cd "$ROOT/.autorag/minsync" || exit 1
exec "$ROOT/.autorag/bin/minsync" serve --format json --quiet
