#!/usr/bin/env bash
# 检查某课件里是否残留旧技术基线表述（Debian 12 / bookworm）。
# 用法: scripts/gs2026/verify/deck-baseline.sh <stageId> [stageId...]
# 输出每个 stage 的 页面(content) 与 旁白(actions) 命中数；任一 >0 则退出码 1。
set -euo pipefail
DB_CONTAINER="${DB_CONTAINER:-openmaic-dev-postgres-1}"
COLS="stage_id, count(*) FILTER (WHERE (data->'content')::text LIKE '%Debian 12%' OR (data->'content')::text LIKE '%bookworm%') AS content_hits, count(*) FILTER (WHERE (data->'actions')::text LIKE '%Debian 12%' OR (data->'actions')::text LIKE '%bookworm%') AS action_hits"
fail=0
for STAGE in "$@"; do
  OUT=$(docker exec "$DB_CONTAINER" psql -U openmaic -d openmaic -t -A -F$'\t' -c \
    "SELECT stage_id, count(*) FILTER (WHERE (data->'content')::text LIKE '%Debian 12%' OR (data->'content')::text LIKE '%bookworm%'), count(*) FILTER (WHERE (data->'actions')::text LIKE '%Debian 12%' OR (data->'actions')::text LIKE '%bookworm%') FROM document_scenes WHERE stage_id='$STAGE' GROUP BY stage_id")
  if [[ -z "$OUT" ]]; then
    echo -e "$STAGE\tNO_SCENES\t-"
    fail=1
    continue
  fi
  echo "$OUT"
  if awk -F'\t' '{exit !($2==0 && $3==0)}' <<<"$OUT"; then :; else fail=1; fi
done
if [[ "$fail" == "0" ]]; then echo "基线表述干净（Debian 12 / bookworm 0 处）。"; else echo "发现旧基线表述，需重做或修正。" >&2; fi
exit "$fail"
