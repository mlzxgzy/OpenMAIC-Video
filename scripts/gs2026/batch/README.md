# 批量生产脚本

四个小工具，全部只走课程台公开接口（Cookie 用浏览器里的 `anonymous_id`），
不碰数据库。在仓库根目录运行。

```bash
export COURSE_DESK_COOKIE="anonymous_id=…"   # 浏览器 Application → Cookies
COURSE=course-xxxxxxxx

# 1) 体检：状态、时长、缺课件/缺成片、失败原因
node scripts/gs2026/batch/check-course.mjs --course $COURSE

# 2) 排产并盯到收尾：可重复执行；失败条目自动重做（默认最多 3 次）
node scripts/gs2026/batch/run-course.mjs --course $COURSE --start --hours 10

# 3) 无人值守出片：开一个常驻页面点「出片」，直到没有可出片条目
node scripts/gs2026/batch/export-course.mjs --course $COURSE --hours 6

# 4) 逐章手册：缺稿的章先起草，再渲染 DOCX/PDF
node scripts/gs2026/batch/handbooks.mjs --course $COURSE --draft
```

## 建议顺序

1. `check-course` 看基线；
2. `run-course --start` 跑到 queued/producing 归零（生成在服务端，脚本只是保活队列）；
3. `export-course` 出片（浏览器常开是本步的前提）；
4. `handbooks --draft` 出手册；
5. 再跑一次 `check-course`，应为全 ready。

## 注意

- 生成并发上限是 `OPENMAIC_MAX_ACTIVE_RUNS_PER_OWNER`（默认 2）。机器空的时候可以调到 3–4，
  改 `.env.local` 后重启 dev server 生效。
- `run-course` 重做的是「失败的条目」；如果某条一直失败（例如上游 429），先看 `lastError`，
  修完再跑，避免空转。
- `export-course` 默认 headless；需要看画面时加 `--headed`。Chrome 路径可用 `CHROME_PATH` 覆盖。
- 出片依赖渲染服务（`RENDER_SERVICE_URL`，默认 `http://127.0.0.1:9000`）。批量前先
  `curl -s localhost:9000/health`，`accepting` 为 true 再开跑。
