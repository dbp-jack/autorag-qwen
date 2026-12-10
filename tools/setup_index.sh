#!/bin/bash
# 새 컴퓨터에서 색인을 처음 만들 때 쓴다. 2,000건 기준 약 30분이 걸린다.
# 주의: 아래 절차는 2026-12-10에 손으로 한 단계씩 수행해 확인했다. 이 스크립트를 통째로 돌려 본 적은 없다.
# 준비: Node.js 24 이상, `npm install -g @autorag/librarian`
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
. "$ROOT/tools/env.sh"
mkdir -p "$AUTORAG_HOME"

# 1) 기록 날짜로 파일 수정 시각을 되돌린다. (기간 검색은 수정 시각만 본다)
node "$ROOT/tools/restore_mtime.js" || exit 1

# 2) 검색 설정을 만든다.
if [ ! -f "$AUTORAG_CONFIG" ]; then
  autorag lite init --search-paths "$ROOT/data/personal_history,$ROOT/data/project_requirements" --workspace "$ROOT" || exit 1
fi

# 3) 색인. 첫 실행 때 모델 약 1.9GB와 검색 엔진 바이너리 388MB를 내려받는다.
LOG="$AUTORAG_HOME/refresh.json"
autorag refresh --json --workspace "$ROOT" > "$LOG" 2>&1

# 4) 일부 맥에서는 뉴럴 엔진 자체 검사가 실패한다. 그때는 키워드 모델을 CPU로 돌리고 다시 색인한다.
if grep -q "ANE self-test failed" "$LOG"; then
  CONF="$ROOT/.autorag/minsync/.minsync/config.toml"
  if ! grep -q '^device = "cpu"' "$CONF"; then
    node -e 'const fs=require("fs");const p=process.argv[1];fs.writeFileSync(p,fs.readFileSync(p,"utf8").replace("[sparse]\n","[sparse]\ndevice = \"cpu\"\n"))' "$CONF"
  fi
  autorag refresh --json --workspace "$ROOT" > "$LOG" 2>&1
fi

if grep -q "release request failed" "$LOG"; then
  echo "검색 엔진 바이너리 다운로드가 실패했다(GitHub 요청 한도). 잠시 뒤 다시 실행하거나 'cargo install minsync'로 설치한다." >&2
fi
autorag status --json --workspace "$ROOT" | head -8
