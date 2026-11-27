# 网络与账号规划（Linux 用户/权限 V1.0）

## 网络

| 项 | 值 | 说明 |
|---|---|---|
| 网络模式 | 不暴露端口 | 训练全部通过 `docker exec` 进入容器，无需 SSH 与外网 |
| 容器名 | `gs2026-lab` | 任务书中的命令均假设该名称 |
| 出网 | 不需要 | 所有依赖已预装在镜像内 |
| 与其它模块隔离 | 独立容器 | 不与 Cisco/华为仿真环境共享网络 |

## 账号

| 账号 | 角色 | 初始口令 | 说明 |
|---|---|---|---|
| root | 管理员 | 容器内免密 | 通过 `docker exec` 进入即为 root |
| alice | 业务运维 | `Alice@2026` | 由任务一创建，加入 devops |
| bob | 只读审计 | `Bob@2026` | 由任务一创建，加入 devops |
| carol | 临时账号 | `Carol@2026` | 由任务一创建，不加入 devops，30 天后过期 |

> 口令仅用于实训环境；生产部署时必须更换，并启用 pwquality 强口令策略。

## 基线

- 操作系统：Debian 12.15 (bookworm-slim)
- 关键包：acl、sudo、libpam-modules、libpam-pwquality、procps
- 文件系统：overlayfs（`chattr +i` 可用，需 LINUX_IMMUTABLE 能力）
