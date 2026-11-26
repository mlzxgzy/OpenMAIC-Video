# 在线实验环境（Linux 系统管理）——带 systemd 的 Debian 12 基线镜像。
#
# 用途：
#   1) 课程台「终端操作视频」的真实录制环境（systemctl / nginx / bind9 / mariadb 都能跑）；
#   2) 交付给客户的实验环境镜像（OVA/容器二选一，容器版即本镜像）。
#
# 运行（需要 privileged，systemd 才能接管容器 1 号进程）：
#   docker run -d --name gs2026-lab2 --privileged --tmpfs /run --tmpfs /run/lock \
#     -v /sys/fs/cgroup:/sys/fs/cgroup:ro -p 127.0.0.1:2222:22 gs2026-linux-lab:V2
#
# 说明：本镜像预设了各服务的最小可运行配置，reset.sh 用于回滚学员操作。

FROM debian:bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive
ENV LANG=C.UTF-8

# 国内源 + 强制 IPv4（构建环境对 IPv6 不稳）
RUN if [ -f /etc/apt/sources.list.d/debian.sources ]; then \
      sed -i 's|deb.debian.org|mirrors.aliyun.com|g' /etc/apt/sources.list.d/debian.sources; \
    fi

# postfix / samba 的交互式提问预设，避免构建卡住
RUN echo "postfix postfix/main_mailer_type select Internet Site" | debconf-set-selections \
 && echo "postfix postfix/mailname string lab.example" | debconf-set-selections \
 && echo "samba-common samba-common/workgroup string WORKGROUP" | debconf-set-selections \
 && echo "samba-common samba-common/dhcp boolean false" | debconf-set-selections

RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      systemd systemd-sysv dbus acl sudo nftables iproute2 iputils-ping curl ca-certificates \
      openssh-server nginx vsftpd samba bind9 bind9utils dnsutils \
      postfix dovecot-imapd dovecot-pop3d mariadb-server \
      rsyslog cron logrotate procps vim less tar rsync \
 && dpkg-reconfigure -f noninteractive postfix >/dev/null 2>&1 || true; \
    apt-get clean \
 && rm -rf /var/lib/apt/lists/*

# 建一个交付用的基线账号，并给 sudo 最小权限示例
RUN useradd -m -s /bin/bash trainee \
 && echo 'trainee:Training#2026' | chpasswd \
 && echo 'trainee ALL=(root) NOPASSWD: /usr/bin/systemctl restart nginx' > /etc/sudoers.d/trainee \
 && chmod 440 /etc/sudoers.d/trainee

# 开机自启的服务；systemd 在容器里需要显式 enable
RUN systemctl enable ssh nginx 2>/dev/null || true

# 快照/重置脚本：删学员残留、恢复服务与关键配置
COPY reset.sh /usr/local/bin/lab-reset
RUN chmod +x /usr/local/bin/lab-reset

STOPSIGNAL SIGRTMIN+3
CMD ["/sbin/init"]
