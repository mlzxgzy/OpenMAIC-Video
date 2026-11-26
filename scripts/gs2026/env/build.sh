#!/bin/sh
# 构建实验镜像（需要 Docker；apt 走国内镜像 + IPv4）
set -eu
cd "$(dirname "$0")/../../.."
docker build -t gs2026-linux-lab:V1.0 scripts/gs2026/env
docker run -d --name gs2026-lab --cap-add LINUX_IMMUTABLE gs2026-linux-lab:V1.0
docker exec gs2026-lab sh -c 'id alice 2>/dev/null || echo "lab ready: no alice yet"'
