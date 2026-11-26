#!/usr/bin/env bash
# 打印某课件里所有 code 元素的几何，并标出不合格项（P2 布局返修用）。
# 用法: scripts/gs2026/verify/code-rects.sh <stageId>
# 画布是 1000×562.5 单位。合格标准: width>=860（≈1080p 1650px）, height>=120, top+height<=540。
set -euo pipefail
STAGE="${1:?用法: $0 <stageId>}"
DB_CONTAINER="${DB_CONTAINER:-openmaic-dev-postgres-1}"
QUERY=$(cat <<'SQL'
SELECT s.scene_order,
       e.el->>'id'   AS id,
       (e.el->>'top')::numeric    AS top_px,
       (e.el->>'left')::numeric   AS left_px,
       (e.el->>'width')::numeric  AS width_px,
       (e.el->>'height')::numeric AS height_px,
       CASE
         WHEN (e.el->>'width')::numeric  < 860 THEN 'W<860'
         WHEN (e.el->>'height')::numeric < 120   THEN 'H<120'
         WHEN (e.el->>'top')::numeric + (e.el->>'height')::numeric > 540 THEN 'BOTTOM>540'
         ELSE 'ok'
       END AS verdict
FROM document_scenes s,
     jsonb_array_elements(s.data->'content'->'canvas'->'elements') AS e(el)
WHERE s.stage_id = '__STAGE__'
  AND e.el->>'type' = 'code'
ORDER BY s.scene_order, (e.el->>'top')::numeric;
SQL
)
echo -e "scene\ttop\tleft\twidth\theight\tverdict\tid"
QUERY="${QUERY//__STAGE__/$STAGE}"
OUT=$(docker exec "$DB_CONTAINER" psql -U openmaic -d openmaic -t -A -F$'\t' -c "$QUERY")
if [[ -z "$OUT" ]]; then
  echo "（该课件没有 code 元素）"
  exit 0
fi
echo "$OUT"
if grep -qE "W<860|H<120|BOTTOM>540" <<<"$OUT"; then
  echo "发现不合格代码块，按 QA §10 规则返修。" >&2
  exit 1
fi
echo "全部代码块几何合格。"
