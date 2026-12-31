"""Generate synthetic hiring inputs; no personal or company data."""
import json
import sys
from pathlib import Path
from openpyxl import Workbook

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from backend.hiring import SHEETS, DEMO_JD, demo_data

target = ROOT / 'samples' / 'hiring'
target.mkdir(parents=True, exist_ok=True)
data = demo_data()
for example, name in [(True, '招聘资料-合成样例.xlsx'), (False, '招聘资料-空白模板.xlsx')]:
    book = Workbook(); book.remove(book.active)
    for kind, (sheet, columns) in SHEETS.items():
        ws = book.create_sheet(sheet); ws.append(list(columns.values()))
        for row in data[kind] if example else []:
            ws.append([row[key] for key in columns])
        ws.freeze_panes = 'A2'
        for cell in ws[1]: ws.column_dimensions[cell.column_letter].width = 26
    book.save(target / name)
(target / 'JD-业务补充版.txt').write_text(DEMO_JD, encoding='utf-8')
(target / 'JD-初稿.txt').write_text(DEMO_JD.rsplit('\n', 1)[0], encoding='utf-8')
(target / '标准答案.json').write_text(json.dumps({
    'as_of':'2026-10-08',
    'initial':{'departments':3,'positions':2,'requests':3,'P1':{'available':1,'requested':2,'remaining':-1},'P2':{'available':0,'requested':1,'remaining':-1}},
    'after_cancel_R2':{'P1':{'available':1,'requested':1,'remaining':0},'requests_retained':3},
    'after_select_latest_and_confirm_R1':{'ready':1,'cancelled':1,'blocked':1},
    'after_P1_current_becomes_3':{'R1_confirmation_valid':False},
    'after_undo':{'R1_confirmation_valid':True},
    'note':'Excel 导入不自动附加 JD；可粘贴本目录的两个文本。页面体验合成案例已附加两版 JD。'
}, ensure_ascii=False, indent=2), encoding='utf-8')
print('Synthetic hiring samples written to samples/hiring')
