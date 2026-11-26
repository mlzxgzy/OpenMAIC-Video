# GS-2026 世赛网管集训：Linux 用户/权限实训环境 V1.0
# 基线：Debian 12 (bookworm-slim)
FROM debian:bookworm-slim

# 国内镜像 + 强制 IPv4，避免 apt 在 IPv6 上长时间等待
RUN printf 'Acquire::ForceIPv4 "true";\n' > /etc/apt/apt.conf.d/99force-ipv4 \
 && sed -i 's|deb.debian.org|mirrors.aliyun.com|g' /etc/apt/sources.list.d/debian.sources \
 && apt-get update \
 && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
      acl sudo libpam-modules libpam-pwquality procps \
 && rm -rf /var/lib/apt/lists/*

# 实训辅助脚本（reset 允许学员一键恢复）
COPY reset.sh /opt/lab/reset.sh
RUN chmod 0755 /opt/lab/reset.sh

# 训练约定：容器常驻，命令通过 docker exec 进入；不暴露端口
ENV LANG=C.UTF-8
CMD ["sleep", "infinity"]
