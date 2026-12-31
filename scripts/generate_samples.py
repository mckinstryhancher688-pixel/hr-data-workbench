"""Deterministic synthetic fixtures. Expected values are authored before dirty formatting.
No production normalizer is imported, so reference answers do not mirror implementation.
"""
import csv
import json
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill

ROOT = Path(__file__).resolve().parent.parent / 'samples'
FIELDS = ['name', 'phone', 'email', 'job', 'channel', 'applied_at', 'stage', 'result', 'updated_at', 'note']
HEADERS = [
    ['候选人姓名','联系电话','电子邮件','应聘职位','来源','投递时间','当前阶段','阶段结果','最近联系日期','备注'],
    ['姓名','手机','邮箱','面试岗位','渠道','申请日期','招聘阶段','面试结论','最近跟进日期','跟进备注'],
    ['应聘者','手机号','邮箱','职位名称','招聘渠道','投递日期','当前阶段','阶段结果','最近联系日期','备注'],
]


def xlsx(path, headers, rows, title=False):
    wb = Workbook()
    ws = wb.active
    ws.title = '名单'
    if title:
        ws.append(['合成面试台账：请选择第 2 行为表头'])
    ws.append(headers)
    for row in rows:
        ws.append(row)
        for cell in ws[ws.max_row]:
            cell.data_type = 's'
    h = 2 if title else 1
    for cell in ws[h]:
        cell.fill = PatternFill('solid', fgColor='21634F')
        cell.font = Font(bold=True, color='FFFFFF')
        ws.column_dimensions[cell.column_letter].width = 24
    ws.freeze_panes = f'A{h+1}'
    wb.save(path)


def main():
    ROOT.mkdir(exist_ok=True)
    expected = []
    names = ['01-渠道名单.xlsx','02-面试名单.xlsx','03-人工台账.csv']
    for batch in range(3):
        rows = []
        for i in range(1, 101):
            person = i if batch == 0 or (batch == 1 and i <= 20) else batch * 100 + i
            v = dict(zip(FIELDS, [f'合成人员{person:03}', f'199{person:08}', f'person{person}@example.invalid', '内容运营' if i % 2 else '数据分析', '员工推荐', '2026-09-18', '一面', '通过', '2026-09-20', '仅供合成数据演示']))
            if batch == 0 and i == 3: v['name'] = ''
            if batch == 0 and i == 4: v['applied_at'] = '9月18日'
            if batch == 0 and i == 5: v['email'] = 'invalid-email'
            if batch == 0 and i == 6: v['phone'] = '1.99E+10'
            if batch == 0 and i == 7: v['note'] = '=1+1'
            if batch == 0 and i == 8: v['job'] = ''
            if batch == 1 and i == 2: v['note'] = '二次核查记录，合并需选择备注'
            if batch == 1 and i == 10: v['job'] = '招聘专员'
            if batch == 1 and i == 12: v['email'] = 'another@example.invalid'
            if batch == 2 and i == 1: v['name'] = '合成人员001'  # same name, different contacts
            if batch == 2 and i == 2: v['phone'], v['email'] = '', ''
            dirty = v.copy()
            if dirty['name']: dirty['name'] = ' ' + dirty['name'] + ' '
            if dirty['phone'].isdigit(): dirty['phone'] = '+86 ' + dirty['phone'][:3] + '-' + dirty['phone'][3:]
            dirty['channel'], dirty['stage'], dirty['result'] = '内推', '初试', 'pass'
            if dirty['applied_at'] == '2026-09-18': dirty['applied_at'] = '2026年9月18日'
            dirty['updated_at'] = '2026/9/20'
            if dirty['email'].endswith('@example.invalid'): dirty['email'] = dirty['email'].replace('@example.invalid','@EXAMPLE.INVALID')
            rows.append([dirty[k] for k in FIELDS])
            expected.append({'file': names[batch], 'row': i + (2 if batch == 1 else 1), 'values': v})
        if batch < 2:
            xlsx(ROOT / names[batch], HEADERS[batch], rows, title=batch == 1)
        else:
            with (ROOT / names[batch]).open('w', encoding='utf-8-sig', newline='') as f:
                writer = csv.writer(f); writer.writerow(HEADERS[batch]); writer.writerows(rows)
    (ROOT / 'expected.json').write_text(json.dumps(expected, ensure_ascii=False, indent=2), encoding='utf-8')
    with (ROOT / 'capacity-10000.csv').open('w', encoding='utf-8-sig', newline='') as f:
        writer = csv.writer(f); writer.writerow(['姓名','手机号','申请岗位'])
        writer.writerows([[f'容量样例{i}', f'199{i:08}', '测试岗位'] for i in range(1, 10001)])
    (ROOT / '样例说明.md').write_text('''# 合成样例说明

全部记录为程序合成，不对应真实求职者。邮箱使用 example.invalid。

- 01-渠道名单.xlsx：名单工作表，第 1 行表头，100 条。
- 02-面试名单.xlsx：名单工作表，第 2 行表头，100 条。导入后先选择表头行 2。
- 03-人工台账.csv：UTF-8，100 条。
- expected.json：根据预先定义的干净值编写的逐行参考答案，不调用生产清洗函数生成。
- capacity-10000.csv：单独任务的 10,000 条容量数据。

渠道名单的第 4 行缺姓名，第 5 行缺日期年份，第 6 行邮箱格式不明，第 7 行手机号已变成科学计数文本，第 8 行备注以等号开头，第 9 行缺岗位。上述不确定内容应保持原值并产生问题。

前两份名单有 20 个共同联系人。其中第 10 位的岗位不同，必须保留独立申请；第 12 位邮箱有差异；第 2 位备注不同。人工台账第一位与其他来源重名但联系方式不同。

导出前未进行人工合并时必须为 300 条标准申请。系统只能建议，不能自动删除任何一条。
''', encoding='utf-8')
    print(f'Created 300 reference records and 10,000-row capacity fixture in {ROOT}')


if __name__ == '__main__':
    main()
