#!/bin/sh
# 把镜像打包成可交付的 tar.gz + SHA-256 校验值（交付物：在线实验环境·容器镜像）
set -eu
cd "$(dirname "$0")/../../.."
OUT="${1:-docs/gs2026/samples/env}"
mkdir -p "$OUT"
IMG=gs2026-linux-lab:V1.0
NAME=gs2026-linux-lab-V1.0.tar.gz
docker save "$IMG" | gzip -9 > "$OUT/$NAME"
( cd "$OUT" && sha256sum "$NAME" > "$NAME.sha256" )
ls -lh "$OUT/$NAME"
echo "已生成 $OUT/$NAME 与校验值"
