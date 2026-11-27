#!/bin/sh
# 把实训容器恢复到「干净起点」：删除账号、组、目录与 sudo 片段，并解除不可变位。
set -u

# 解除不可变属性（忽略不存在）
if [ -e /srv/app/app.conf ]; then chattr -i /srv/app/app.conf 2>/dev/null || true; fi

# 删除 sudo 片段
rm -f /etc/sudoers.d/devops 2>/dev/null || true

# 删除目录
rm -rf /srv/app 2>/dev/null || true

# 删除账号（先删家目录，再删用户）
for u in alice bob carol; do
  if id "$u" >/dev/null 2>&1; then
    userdel -r "$u" >/dev/null 2>&1 || userdel "$u" >/dev/null 2>&1 || true
  fi
done

# 删除组
if getent group devops >/dev/null 2>&1; then groupdel devops >/dev/null 2>&1 || true; fi

# 清理可能残留的锁文件
rm -f /etc/.pwd.lock /etc/passwd- /etc/shadow- /etc/group- 2>/dev/null || true

echo "reset done: users=$(getent passwd | wc -l) groups=$(getent group | wc -l)"
