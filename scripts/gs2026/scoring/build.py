#!/usr/bin/env python3
"""评分细则生成器：把 chapter2.json 渲染成可直接判分的 Excel。

用法：
  python3 scripts/gs2026/scoring/build.py \
    --content scripts/gs2026/scoring/chapter2.json \
    --out docs/gs2026/samples/2-用户权限与文件访问控制-评分细则.xlsx
"""
import argparse, json
from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

NAVY = "1F3A5F"; BLUE = "2E5C8A"; LIGHT = "EAF1F8"; GREY = "F2F4F7"
thin = Side(style="thin", color="C9D3DD")
BORDER = Border(left=thin, right=thin, top=thin, bottom=thin)
HEAD_FONT = Font(name="微软雅黑", bold=True, size=10, color="FFFFFF")
BODY_FONT = Font(name="微软雅黑", size=9)
TITLE_FONT = Font(name="微软雅黑", bold=True, size=16, color=NAVY)

def style_header(ws, row, ncols, fill=NAVY):
    for c in range(1, ncols + 1):
        cell = ws.cell(row=row, column=c)
        cell.fill = PatternFill("solid", fgColor=fill)
        cell.font = HEAD_FONT
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = BORDER

def style_body(ws, r0, r1, ncols, wrap=True):
    for r in range(r0, r1 + 1):
        for c in range(1, ncols + 1):
            cell = ws.cell(row=r, column=c)
            cell.font = BODY_FONT
            cell.border = BORDER
            cell.alignment = Alignment(vertical="top", wrap_text=wrap)

def widths(ws, spec):
    for i, w in enumerate(spec, start=1):
        ws.column_dimensions[get_column_letter(i)].width = w

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--content", required=True)
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    d = json.load(open(a.content, encoding="utf-8"))
    m = d["meta"]
    wb = Workbook()

    # ---------- 总览 ----------
    ws = wb.active; ws.title = "总览"
    ws.merge_cells("A1:E1"); ws["A1"] = m["title"]; ws["A1"].font = TITLE_FONT
    ws["A2"] = f"文件编号：{m['code']}    版本：{m['version']}    日期：{m['date']}"
    ws["A2"].font = Font(name="微软雅黑", size=9, color="5A6B7B")
    ws["A4"] = "任务"; ws["B4"] = "分值"; ws["C4"] = "设计用时（分钟）"; ws["D4"] = "占比"
    style_header(ws, 4, 4)
    total = m["total"]
    for i, t in enumerate(d["tasks"], start=5):
        ws.cell(i, 1, t["title"]); ws.cell(i, 2, t["points"]); ws.cell(i, 3, t["minutes"]); ws.cell(i, 4, f"{t['points']/total:.0%}")
    end = 4 + len(d["tasks"])
    style_body(ws, 5, end, 4)
    ws.cell(end + 1, 1, "合计").font = Font(name="微软雅黑", bold=True, size=9)
    ws.cell(end + 1, 2, total).font = Font(name="微软雅黑", bold=True, size=9)
    ws.cell(end + 1, 3, sum(t["minutes"] for t in d["tasks"]))
    style_body(ws, end + 1, end + 1, 4)

    r = end + 3
    ws.cell(r, 1, "评分维度")
    for i, dim in enumerate(m["dimensions"], start=2):
        ws.cell(r, i, f"{dim['name']} {dim['points']}")
    style_header(ws, r, len(m["dimensions"]) + 1, BLUE)
    widths(ws, [44, 8, 14, 10, 22])

    # ---------- 分步得分 ----------
    ws2 = wb.create_sheet("分步得分")
    head = ["编号", "任务", "评分点", "验证命令", "期望结果", "分值", "类型", "维度", "自评", "裁判分", "备注"]
    ws2.append(head); style_header(ws2, 1, len(head))
    for row in d["rows"]:
        ws2.append([row["id"], row["task"], row["point"], row["check"], row["expected"],
                    row["points"], row["kind"], row["dim"], None, None, None])
    style_body(ws2, 2, 1 + len(d["rows"]), len(head))
    for i in range(2, 2 + len(d["rows"])):
        ws2.cell(i, 9).fill = PatternFill("solid", fgColor=GREY)
        ws2.cell(i, 10).fill = PatternFill("solid", fgColor=GREY)
        ws2.cell(i, 11).fill = PatternFill("solid", fgColor=GREY)
        ws2.cell(i, 6).alignment = Alignment(horizontal="center", vertical="top")
    # 合计行
    tr = 2 + len(d["rows"])
    ws2.cell(tr, 1, "合计").font = Font(name="微软雅黑", bold=True, size=9)
    ws2.cell(tr, 6, f"=SUM(F2:F{tr-1})").font = Font(name="微软雅黑", bold=True, size=9)
    ws2.cell(tr, 9, f"=SUM(I2:I{tr-1})")
    ws2.cell(tr, 10, f"=SUM(J2:J{tr-1})")
    style_body(ws2, tr, tr, len(head))
    ws2.freeze_panes = "C2"
    ws2.auto_filter.ref = f"A1:K{tr-1}"
    widths(ws2, [8, 10, 40, 40, 34, 7, 7, 14, 7, 8, 20])

    # ---------- 判分记录 ----------
    ws3 = wb.create_sheet("判分记录")
    ws3["A1"] = "判分记录"; ws3["A1"].font = TITLE_FONT
    rows = [
        ("学员姓名", ""), ("班级/批次", ""), ("训练日期", ""),
        ("任务一得分", ""), ("任务二得分", ""), ("任务三得分", ""),
        ("任务四得分", ""), ("任务五得分", ""), ("任务六得分", ""),
        ("总分", "=SUM(B5:B10)"), ("裁判签字", ""), ("学员签字", ""),
        ("备注", ""),
    ]
    for i, (k, v) in enumerate(rows, start=3):
        ws3.cell(i, 1, k).font = Font(name="微软雅黑", bold=True, size=10)
        ws3.cell(i, 2, v).font = BODY_FONT
        ws3.cell(i, 1).border = BORDER; ws3.cell(i, 2).border = BORDER
    widths(ws3, [18, 30])

    # ---------- 说明 ----------
    ws4 = wb.create_sheet("说明")
    ws4["A1"] = "计分说明"; ws4["A1"].font = TITLE_FONT
    for i, note in enumerate(d["notes"], start=3):
        ws4.cell(i, 1, f"{i-2}. {note}").font = BODY_FONT
        ws4.cell(i, 1).alignment = Alignment(wrap_text=True, vertical="top")
    ws4.merge_cells("A3:F3")
    for i in range(3, 3 + len(d["notes"])):
        ws4.merge_cells(start_row=i, start_column=1, end_row=i, end_column=6)
        ws4.row_dimensions[i].height = 30
    widths(ws4, [20, 20, 20, 20, 20, 20])

    wb.save(a.out)
    print("[scoring]", a.out)

if __name__ == "__main__":
    main()
