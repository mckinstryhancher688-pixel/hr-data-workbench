"""Pure, deterministic transformations. The model never runs these rules."""
import csv
import hashlib
import io
import json
import re
import unicodedata
import zipfile
from collections import defaultdict
from datetime import date, datetime
from pathlib import Path

import pandas as pd
from openpyxl import load_workbook

FIELDS = {
    'name': '姓名', 'phone': '手机号', 'email': '邮箱', 'job': '申请岗位',
    'channel': '招聘渠道', 'applied_at': '投递日期', 'stage': '当前阶段',
    'result': '阶段结果', 'updated_at': '最近跟进日期', 'note': '备注',
}
ALIASES = {
    'name': ['姓名', '候选人姓名', '应聘者', 'name'],
    'phone': ['手机号', '手机', '联系电话', 'phone'],
    'email': ['邮箱', '电子邮件', 'email'],
    'job': ['申请岗位', '应聘职位', '面试岗位', '职位名称', '岗位', 'job'],
    'channel': ['招聘渠道', '来源', '渠道', 'channel'],
    'applied_at': ['投递日期', '投递时间', '申请日期', 'applied_at'],
    'stage': ['当前阶段', '招聘阶段', 'stage'],
    'result': ['阶段结果', '面试结论', 'result'],
    'updated_at': ['最近跟进日期', '最近联系日期', 'updated_at'],
    'note': ['备注', '跟进备注', 'note'],
}
DEFAULT_RULES = {
    'channel': {'内推': '员工推荐', '员工内推': '员工推荐'},
    'stage': {'初试': '一面', '复试': '二面'},
    'result': {'pass': '通过', 'fail': '未通过'},
    'job': {},
}


def string(value):
    if value is None:
        return ''
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value)


def read_grid(path: Path, sheet=None, encoding='utf-8-sig', list_only=False):
    if path.suffix == '.csv':
        if encoding not in ('utf-8-sig', 'gb18030'):
            raise ValueError('仅支持 UTF-8 或 GB18030 编码。')
        try:
            content = path.read_text(encoding=encoding)
        except UnicodeDecodeError:
            raise ValueError('CSV 编码无法识别，请切换 GB18030 后重试。')
        reader = csv.reader(io.StringIO(content), strict=True)
        rows = []
        try:
            for i, row in enumerate(reader):
                if i >= 10050 or len(row) > 100:
                    raise ValueError('单表最多 10,000 条记录、100 列；请先拆分文件。')
                rows.append(row)
        except csv.Error:
            raise ValueError('CSV 引号不完整或单元格过长，请检查文件后重新导入。')
        return ['CSV'], rows
    try:
        with zipfile.ZipFile(path) as archive:
            if sum(x.file_size for x in archive.infolist()) > 100 * 1024 * 1024:
                raise ValueError('工作簿解压后过大，请缩小文件。')
        workbook = load_workbook(path, read_only=True, data_only=False)
    except ValueError:
        raise
    except Exception:
        raise ValueError('无法读取工作簿；首版不支持加密、损坏或非标准 XLSX 文件。')
    try:
        names = workbook.sheetnames
        if list_only:
            return names, []
        selected = sheet or names[0]
        if selected not in names:
            raise ValueError('工作表不存在。')
        ws = workbook[selected]
        if (ws.max_row or 0) > 10050 or (ws.max_column or 0) > 100:
            raise ValueError('单表最多 10,000 条记录、100 列；请先拆分工作表。')
        return names, [[string(v) for v in row] for row in ws.iter_rows(values_only=True)]
    finally:
        workbook.close()


def parse_table(grid, header_row):
    if not 1 <= header_row <= min(50, len(grid)):
        raise ValueError('请选择存在的表头行（1—50）。')
    header = [string(v).strip() for v in grid[header_row - 1]]
    while header and not header[-1]:
        header.pop()
    if not header or any(not x for x in header) or len(set(header)) != len(header):
        raise ValueError('表头有空列或重复名称；请选择单行完整表头，复杂多层表头请先整理。')
    rows, skipped = [], 0
    for number, row in enumerate(grid[header_row:], header_row + 1):
        values = [string(x) for x in row]
        if not any(x.strip() for x in values):
            skipped += 1
            continue
        if any(x.strip() for x in values[len(header):]):
            raise ValueError(f'第 {number} 行有无表头的数据，请修正表头。')
        rows.append({'row': number, 'values': dict(zip(header, values + [''] * (len(header) - len(values))))})
    if len(rows) > 10000:
        raise ValueError('单表超过 10,000 条记录。')
    frame = pd.DataFrame([r['values'] for r in rows], columns=header)
    profiles = []
    for col in header:
        series = frame[col].astype(str).str.strip()
        nonempty = series[series != '']
        dtype = '空列' if nonempty.empty else ('数字文本' if nonempty.str.fullmatch(r'\d+(\.\d+)?').all() else '文本')
        profiles.append({'column': col, 'empty': int((series == '').sum()), 'type': dtype})
    return header, rows, skipped, profiles


def suggest(headers):
    found = {}
    for header in headers:
        for field, aliases in ALIASES.items():
            if header.lower().strip() in aliases and field not in found.values():
                found[header] = field
                break
    return found


def normalize(field, value, rules):
    value = string(value).strip()
    if not value:
        return ''
    if field == 'phone':
        value = unicodedata.normalize('NFKC', value)
        value = re.sub(r'[\s\-()]', '', value)
        if value.startswith('+86') and len(value) == 14:
            value = value[3:]
    elif field == 'email':
        value = unicodedata.normalize('NFKC', value)
        # Local part is not universally case-insensitive. Preserve it.
        if '@' in value:
            local, domain = value.rsplit('@', 1)
            value = local + '@' + domain.lower()
    elif field in ('applied_at', 'updated_at'):
        match = re.fullmatch(r'(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})日?(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)?', value)
        if match:
            try:
                return date(*map(int, match.groups())).isoformat()
            except ValueError:
                pass
    return rules.get(field, {}).get(value, value)


def clean(sources, rules):
    records, changes = [], []
    for source in sources:
        if not source.get('confirmed'):
            raise ValueError(f"请先确认 {source['name']} 的字段映射。")
        for raw in source['rows']:
            values = {k: '' for k in FIELDS}
            for column, field in source['mapping'].items():
                if field:
                    values[field] = raw['values'][column]
            before_defaults = values.copy()
            for field, value in source['defaults'].items():
                if not values[field].strip():
                    values[field] = value
            record_id = f"{source['id']}-{raw['row']}"
            normalized = {k: normalize(k, v, rules) for k, v in values.items()}
            for key in FIELDS:
                if normalized[key] != before_defaults[key]:
                    reason = '已确认统一值 / 字段标准化' if values[key] != before_defaults[key] else '字段标准化 / 已确认词典'
                    changes.append({'record': record_id, 'field': key, 'before': before_defaults[key], 'after': normalized[key], 'reason': reason})
            records.append({'id': record_id, 'values': normalized, 'origins': [{'source_id': source['id'], 'file': source['name'], 'sheet': source['sheet'], 'row': raw['row']}]})
    return records, changes


def issues_for(records):
    issues, indexes = [], {k: defaultdict(list) for k in ('phone', 'email', 'name')}
    for record in records:
        values, rid = record['values'], record['id']
        for key in ('name', 'job'):
            if not values[key]:
                issues.append({'type': '缺失', 'field': key, 'message': f'{FIELDS[key]}待补充', 'records': [rid]})
        for key in ('phone', 'email'):
            value = values[key]
            pattern = r'1[3-9]\d{9}' if key == 'phone' else r'[^\s@]+@[^\s@]+\.[^\s@]+'
            if value and not re.fullmatch(pattern, value):
                issues.append({'type': '格式', 'field': key, 'message': f'{FIELDS[key]}格式需核查，保留原值', 'records': [rid]})
            elif value:
                indexes[key][value].append(record)
        if values['name']:
            indexes['name'][values['name']].append(record)
        for key in ('applied_at', 'updated_at'):
            if values[key]:
                try:
                    if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', values[key]):
                        raise ValueError()
                    date.fromisoformat(values[key])
                except ValueError:
                    issues.append({'type': '日期', 'field': key, 'message': f'{FIELDS[key]}不明确或无效，请确认完整年月日', 'records': [rid]})
        if all(re.fullmatch(r'\d{4}-\d{2}-\d{2}', values[k]) for k in ('applied_at', 'updated_at')) and values['updated_at'] < values['applied_at']:
            issues.append({'type': '日期', 'field': 'updated_at', 'message': '最近跟进早于投递日期，请核实', 'records': [rid]})
    seen = set()
    for key, index in indexes.items():
        for group in index.values():
            if len(group) < 2:
                continue
            ids = tuple(sorted(r['id'] for r in group))
            if ids in seen:
                continue
            seen.add(ids)
            conflicts = [FIELDS[k] for k in ('name', 'phone', 'email') if len({r['values'][k] for r in group if r['values'][k]}) > 1]
            cross_job = len({r['values']['job'] for r in group}) > 1
            weak = key == 'name'
            message = '姓名相同仅为弱提示，不足以确认同一人' if weak else f'{FIELDS[key]}相同，需核查是否同一申请'
            if cross_job:
                message += '；不同岗位必须保留独立申请'
            if conflicts:
                message += '；信息差异：' + '、'.join(conflicts)
            issues.append({'type': '同名提示' if weak else '疑似重复', 'field': key, 'message': message, 'records': list(ids)})
    record_index = {r['id']: r for r in records}
    for issue in issues:
        # A review is valid only for this exact group and the values the user saw.
        payload = [issue, [record_index[rid] for rid in sorted(issue['records'])]]
        issue['id'] = 'issue-' + hashlib.sha256(json.dumps(payload, sort_keys=True, ensure_ascii=False).encode()).hexdigest()
    return issues
