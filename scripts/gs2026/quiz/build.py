#!/usr/bin/env python3
"""由 JSON 生成章节题库 xlsx（试点样章可复制流程的一部分）。

用法：
  python3 scripts/gs2026/quiz/build.py \
      --data scripts/gs2026/quiz/chapter2.json \
      --out "docs/gs2026/samples/2-用户权限与文件访问控制-题库.xlsx"
"""
import argparse
import json

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

HEAD = ["序号", "题型", "单元", "难度", "题干", "选项A", "选项B", "选项C", "选项D", "答案", "解析", "分值"]
KEYS = ["no", "type", "unit", "difficulty", "stem", "A", "B", "C", "D", "answer", "explain", "points"]
WIDTH = [6, 8, 8, 6, 46, 18, 18, 18, 18, 8, 40, 8]

THIN = Side(style="thin", color="D6DCE6")
BORDER = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", required=True)
    ap.add_argument("--out", required=True)
    args = ap.parse_args()

    data = json.load(open(args.data, encoding="utf-8"))
    items = data["items"]
    total = sum(float(it["points"]) for it in items)

    wb = Workbook()
    ws = wb.active
    ws.title = "题目"
    ws.append(HEAD)
    for col, width in enumerate(WIDTH, start=1):
        ws.column_dimensions[get_column_letter(col)].width = width
    head_fill = PatternFill("solid", fgColor="1F3A5F")
    for cell in ws[1]:
        cell.font = Font(bold=True, color="FFFFFF", size=11)
        cell.fill = head_fill
        cell.alignment = Alignment(horizontal="center", vertical="center")
    ws.freeze_panes = "A2"

    for it in items:
        ws.append([it.get(k, "") for k in KEYS])
    for row in ws.iter_rows(min_row=2, max_row=ws.max_row, max_col=len(HEAD)):
        for cell in row:
            cell.border = BORDER
            cell.alignment = Alignment(vertical="top", wrap_text=cell.column in (5, 6, 7, 8, 9, 11))
        row[4].font = Font(size=10)
        row[9].alignment = Alignment(horizontal="center", vertical="center")
        row[11].alignment = Alignment(horizontal="center", vertical="center")

    info = wb.create_sheet("组卷说明")
    info.column_dimensions["A"].width = 18
    info.column_dimensions["B"].width = 76
    rows = [
        ("范围", data.get("chapter", "")),
        ("题量", f"{len(items)} 题（单选 {sum(1 for i in items if i['type']=='单选题')} / 多选 {sum(1 for i in items if i['type']=='多选题')} / 判断 {sum(1 for i in items if i['type']=='判断题')}）"),
        ("总分", f"{total:g} 分"),
        ("建议时长", "45 分钟（闭卷）；操作题另配实验环境"),
        ("难度", "以基础与中档为主，覆盖三个单元的必会命令与排错点"),
        ("使用方式", "可按单元抽题组成 20 题随堂测；多选题漏选不得分、错选不得分；判断题答错倒扣 0 分"),
        ("维护", "题目改这份 JSON 后重新运行 build.py 即可，不用手改 xlsx"),
    ]
    for k, v in rows:
        info.append([k, v])
    for cell in info["A"]:
        cell.font = Font(bold=True)

    wb.save(args.out)
    print(f"题库：{args.out}（{len(items)} 题 / {total:g} 分）")


if __name__ == "__main__":
    main()
