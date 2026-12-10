# 사용: source tools/env.sh
# AutoRAG Agent의 설정과 색인 위치를 이 저장소 안으로 고정한다. (~/.autorag를 건드리지 않는다)
_SELF="${BASH_SOURCE[0]:-$0}"
AUTORAG_PROJECT_ROOT="$(cd "$(dirname "$_SELF")/.." && pwd)"
export AUTORAG_PROJECT_ROOT
export AUTORAG_HOME="$AUTORAG_PROJECT_ROOT/.autorag-home"
export AUTORAG_CONFIG="$AUTORAG_PROJECT_ROOT/.autorag-home/config.json"
