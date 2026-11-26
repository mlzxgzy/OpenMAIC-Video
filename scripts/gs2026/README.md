# 试点样章产线脚本

这套脚本把「一个章节」变成可复制的生产单元：课程条目 → AI 课件 → 讲解视频 → 终端操作视频 → 培训手册 → 题库。

## 目录

```
docs/gs2026/import/chapter2.json                     课程条目（导入课程台）
scripts/gs2026/terminal-video/chapter2-lab.json      终端操作视频 spec（命令 + 旁白）
scripts/gs2026/terminal-video/render.mjs             操作视频渲染器（真实命令回放）
scripts/gs2026/handbook/chapter2.json                培训手册内容（结构化 JSON）
scripts/gs2026/handbook/build.mjs                    手册 docx 生成器
scripts/gs2026/quiz/chapter2.json                    题库内容（题目 + 答案 + 解析）
scripts/gs2026/quiz/build.py                         题库 xlsx 生成器
scripts/gs2026/taskbook/chapter2.json               实训任务书内容
scripts/gs2026/taskbook/build.mjs                    任务书 docx 生成器
scripts/gs2026/scoring/chapter2.json                 评分细则内容（任务 / 判分点 / 分值）
scripts/gs2026/scoring/build.py                      评分细则 xlsx 生成器
scripts/gs2026/exam/build.mjs                        试题册 docx 生成器（从题库 JSON）
scripts/gs2026/env/                                  在线实验环境（Dockerfile / 重置 / 打包 / 部署说明）
scripts/gs2026/pack/manifest.mjs                     交付清单 + SHA-256 + 目录结构说明
docs/gs2026/samples/                                 样章产物（视频 / docx / xlsx / pdf / 环境包）
```

## 一、建课与导入

1. 在 `/courses` 新建课程，填标题、目标、音色（课程级 TTS 音色）。
2. 详情页点「导入」，选 `docs/gs2026/import/chapter2.json`，预览「新增 N 条」后导入。
3. 点「确认并排产」，3 条 explain 进入生成队列，lab 保持待产出。

## 二、讲课视频（平台内置）

课件生成完成后（条目变成「已就绪」），在详情页点「出片」→「开始出片」，浏览器队列会依次打包、调用渲染服务、回传成片。页面需保持打开；完成后条目自动带上 `videoFileName`，可直接播放。

## 三、终端操作视频

```bash
# 1) 准备 Debian 12 容器（需 useradd/chage/chattr/sudo/faillock，acl 可选）
docker rm -f gs2026-lab 2>/dev/null
docker run -d --name gs2026-lab --cap-add LINUX_IMMUTABLE --entrypoint sleep <你构建的镜像> infinity

# 2) 渲染
node scripts/gs2026/terminal-video/render.mjs \
  --spec scripts/gs2026/terminal-video/chapter2-lab.json \
  --out "docs/gs2026/samples/2.4-lab.mp4"

# 3) 上传并登记到实操条目
curl -X POST "http://127.0.0.1:3000/api/courses/<courseId>/videos?fileName=2.4-lab.mp4&itemId=<itemId>&durationSeconds=176" \
  -H "cookie: anonymous_id=<你的 owner cookie>" -H "content-type: video/mp4" --data-binary @docs/gs2026/samples/2.4-lab.mp4
```

spec 字段：`title`、`chapter`、`reset[]`（渲染前清理，允许失败）、`steps[] = {cmd, cwd, narration, note?}`。渲染器会用 `docker exec` 取真实输出、截图（自动缩字号避免截断）、逐段 TTS、ffmpeg 合成。

## 四、培训手册

```bash
node scripts/gs2026/handbook/build.mjs \
  --content scripts/gs2026/handbook/chapter2.json \
  --out "docs/gs2026/samples/2-用户权限与文件访问控制-培训手册.docx"
```

## 五、题库

```bash
python3 scripts/gs2026/quiz/build.py \
  --data scripts/gs2026/quiz/chapter2.json \
  --out "docs/gs2026/samples/2-用户权限与文件访问控制-题库.xlsx"
```

## 六、复制到下一章

1. 复制 `chapter2.json` → `chapterN.json`（三处：import / terminal-video / handbook / quiz）；
2. 改条目、命令、旁白、手册正文、题目；
3. 按上面顺序跑一遍；
4. 换课程后重复「导入 → 排产 → 出片 → 操作视频登记」。

## 环境前提

- `openmaic.yml` 已按百炼配置 LLM / TTS（本地文件，不提交）；
- 渲染服务 `127.0.0.1:9000` 可用（`/api/export-video/capability` 返回 enabled）；
- ffmpeg/ffprobe、`/usr/bin/google-chrome-stable`、`@playwright/test` 可用。

## 七、实训任务书与评分细则

```bash
node scripts/gs2026/taskbook/build.mjs \
  --content scripts/gs2026/taskbook/chapter2.json \
  --out "docs/gs2026/samples/2-用户权限与文件访问控制-实训任务书.docx"

python3 scripts/gs2026/scoring/build.py \
  --content scripts/gs2026/scoring/chapter2.json \
  --out "docs/gs2026/samples/2-用户权限与文件访问控制-评分细则.xlsx"
```

任务书覆盖：任务背景、训练目标、环境与账号、6 个任务、验证判据、评分与提交。评分细则含总览、分步得分、判分记录、说明四个 sheet。

## 八、试题册（Word 版）

```bash
node scripts/gs2026/exam/build.mjs \
  --content scripts/gs2026/quiz/chapter2.json \
  --out "docs/gs2026/samples/2-用户权限与文件访问控制-试题册.docx"
```

试卷前半为题目、后半为答案与解析；与 Excel 题库共用同一份 JSON，避免两处维护。

## 九、在线实验环境与交付清单

```bash
# 构建 + 启动（Debian 12，含 acl/sudo/pwquality；需 --cap-add LINUX_IMMUTABLE）
sh scripts/gs2026/env/build.sh

# 打包成可交付镜像 + SHA-256
sh scripts/gs2026/env/package.sh

# 生成交付清单、校验值与目录结构说明
node scripts/gs2026/pack/manifest.mjs --root docs/gs2026/samples --module M2 --chapter 2
```

DOCX → PDF：

```bash
soffice --headless --convert-to pdf --outdir docs/gs2026/samples "docs/gs2026/samples/<name>.docx"
```

## 十、全章模板化（内容工厂）

章节的单一事实源是 `scripts/gs2026/chapters/<module>.json`：

```json
{
  "module": "M2",
  "name": "Linux 系统管理",
  "chapters": [
    {"code": "M2-1", "title": "第1章 系统部署与基础环境",
     "units": [{"title": "1.1 Debian 12 安装", "objective": "...", "topics": ["..."], "commands": ["..."], "lab": "..."}]}
  ]
}
```

由它生成课程台可导入的条目（每单元 1 条讲解 + 每章 1 条实操）：

```bash
node scripts/gs2026/factory/scaffold.mjs --spec scripts/gs2026/chapters/linux-m2.json --out docs/gs2026/import
```

产物：`docs/gs2026/import/M2-M2-<n>.json`（单章）与 `docs/gs2026/import/M2.json`（全模块）。

批量出课的顺序（每章一遍）：

1. 在课程台建课，`导入` 本章条目（或 `POST /api/courses/<id>/items`）；
2. `POST /api/courses/<id>/plan {start:true}` 排产讲解条目（并发 2，其余排队）；
3. 课程详情页点「出片」批量导出成片（浏览器需保持打开）；
4. 实验容器里录 `scripts/gs2026/terminal-video/chapterX-lab.json`，用 `render.mjs` 出操作片；
5. `POST /api/courses/<id>/videos?itemId=...` 上传登记；
6. 用 `handbook`/`quiz`/`taskbook`/`scoring` 生成器出本章文档；
7. `pack/manifest.mjs` 刷新交付清单与 SHA-256。

Windows / Cisco / 华为模块复用同一模板，只需新增 `chapters/<module>.json`。

## 十一、单章交付包与覆盖检查

单章的可交付实物（视频 + DOCX/PDF + XLSX + 环境包 + 清单/校验）由登记表驱动：

```bash
node scripts/gs2026/pack/sample-pack.mjs --list      # 看已登记的章
node scripts/gs2026/pack/sample-pack.mjs 2           # 生成第 2 章交付包目录
(cd docs/gs2026/deliver && zip -qr9 GS2026-LINUX-M2-CH02-V1.0.zip GS2026-LINUX-M2-CH02-V1.0)
```

换章只改 `scripts/gs2026/pack/chapters.json` 里的条目（章 id、标题、视频/文档/环境映射），packer 不写死章号。
包结构固定为 `00-清单与校验 / 01-教学资源包 / 02-实训资源包 / 03-在线实验环境`，`sha256sum -c 00-清单与校验/SHA256SUMS` 自校验。

覆盖检查（只读，不触发生成）：

```bash
node scripts/gs2026/factory/check-chapter.mjs          # Markdown 表
node scripts/gs2026/factory/check-chapter.mjs --json   # 机读
```

输出每章的「条目 / 操作片 / 手册 / 任务书 / 试题册 / 题库 / 评分 / 交付包」齐备情况；环境列是六章共用的 Linux 实验镜像。

## 十二、一条命令重出本章文档

```bash
node scripts/gs2026/factory/build-chapter-docs.mjs --all       # 报告每章缺哪些内容 JSON
node scripts/gs2026/factory/build-chapter-docs.mjs --chapter 2 # 生成 DOCX + 同源 PDF + XLSX
```

约定：内容 JSON 放在 `scripts/gs2026/{handbook,taskbook,quiz,scoring}/chapter<N>.json`；
生成器输出到 `docs/gs2026/samples/<N>-<章标题>-<类别>.{docx,pdf,xlsx}`，PDF 用独立 LibreOffice profile 转换（避免锁冲突）。
补齐另一章时只需增加对应 `chapter<N>.json`，再执行 `--chapter <N>`，然后 `sample-pack.mjs <N>` 打包。

## 十三、交付包验收

```bash
node scripts/gs2026/pack/verify-pack.mjs   docs/gs2026/deliver/GS2026-LINUX-M2-CH02-V1.0   --report docs/gs2026/deliver/CH02-验收报告.md
```

检查 29 项：清单/校验文件、视频 1920×1080 h264+音轨、DOCX/XLSX 合法 zip、PDF 头、DOCX↔PDF 同名校验、一级目录、环境包与校验文件、包命名。
退出码非 0 表示有项失败，可直接接进 CI 或交付前自检。
