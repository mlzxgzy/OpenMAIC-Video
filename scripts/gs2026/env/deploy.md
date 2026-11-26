# 在线实验环境部署说明（Linux 用户/权限 V1.0）

## 1. 环境要求

- Docker 24+（Linux 宿主机；Windows 可用 WSL2 + Docker Desktop）
- 磁盘 ≥ 2 GB（镜像约 160 MB，运行后最多 400 MB）
- 内核需支持 `chattr +i`：容器以 `--cap-add LINUX_IMMUTABLE` 启动

## 2. 导入镜像

```bash
docker load -i gs2026-linux-lab-V1.0.tar.gz
sha256sum -c gs2026-linux-lab-V1.0.tar.gz.sha256   # 校验值必须一致
```

## 3. 启动容器

```bash
docker run -d --name gs2026-lab --cap-add LINUX_IMMUTABLE gs2026-linux-lab:V1.0
docker exec -it gs2026-lab bash
```

## 4. 重置环境

```bash
docker exec gs2026-lab sh /opt/lab/reset.sh
```

重置会删除 alice/bob/carol、devops 组、/srv/app 与 /etc/sudoers.d/devops，便于同一容器反复训练。

## 5. 连通性自检

```bash
docker exec gs2026-lab sh -c 'id; which useradd setfacl chattr visudo; getent group devops || echo clean'
```

## 6. 常见问题

- `setfacl: command not found`：镜像未含 acl 包，请使用 V1.0 镜像或 `apt-get install acl`。
- `chattr: Operation not supported`：容器启动时缺少 `--cap-add LINUX_IMMUTABLE`。
- 容器名冲突：`docker rm -f gs2026-lab` 后重新启动。
