"""Hiring-readiness rules. Headcount arithmetic and decisions never depend on an LLM."""
import hashlib
import io
import json
import re
import zipfile
from collections import Counter
from datetime import date

from openpyxl import load_workbook
from pydantic import BaseModel, ConfigDict, Field

JD_FIELDS = {'title': '岗位名称', 'responsibilities': '工作职责', 'requirements': '任职要求', 'location': '工作地点'}
ID_PATTERN = r'^[A-Za-z0-9_\-\u4e00-\u9fff]+$'
SHEETS = {
    'departments': ('部门', {'id':'部门编号','name':'部门名称','parent_id':'上级部门编号'}),
    'positions': ('岗位编制', {'id':'岗位编号','department_id':'部门编号','title':'岗位名称','approved':'核定编制','current':'在岗人数','inflight':'已占用待入职人数'}),
    'requests': ('招聘需求', {'id':'需求编号','position_id':'岗位编号','count':'需求人数','owner':'用人负责人','reason':'招聘原因','desired_date':'期望到岗日期'}),
}


class Input(BaseModel):
    model_config = ConfigDict(extra='forbid', str_strip_whitespace=True)


class Department(Input):
    id: str = Field(min_length=1, max_length=80, pattern=ID_PATTERN)
    name: str = Field(min_length=1, max_length=100)
    parent_id: str = Field(default='', max_length=80, pattern=r'^[A-Za-z0-9_\-\u4e00-\u9fff]*$')


class Position(Input):
    id: str = Field(min_length=1, max_length=80, pattern=ID_PATTERN)
    department_id: str = Field(min_length=1, max_length=80, pattern=ID_PATTERN)
    title: str = Field(min_length=1, max_length=100)
    approved: int = Field(ge=0, le=100000, strict=True)
    current: int = Field(ge=0, le=100000, strict=True)
    inflight: int = Field(ge=0, le=100000, strict=True)


class Demand(Input):
    id: str = Field(min_length=1, max_length=80, pattern=ID_PATTERN)
    position_id: str = Field(min_length=1, max_length=80, pattern=ID_PATTERN)
    count: int = Field(ge=1, le=100000, strict=True)
    owner: str = Field(default='', max_length=100)
    reason: str = Field(default='', max_length=2000)
    desired_date: str = Field(default='', max_length=30)


def fingerprint(value):
    return hashlib.sha256(json.dumps(value, ensure_ascii=False, sort_keys=True).encode()).hexdigest()


def validate_links(data):
    for kind in SHEETS:
        ids = [x['id'] for x in data[kind]]
        if len(ids) != len(set(ids)):
            raise ValueError(f'{SHEETS[kind][0]}存在重复编号。')
        if len(ids) > 500:
            raise ValueError('每张表首版最多 500 行。')
    departments = {x['id']: x for x in data['departments']}
    positions = {x['id']: x for x in data['positions']}
    for dep in departments.values():
        seen, current = set(), dep['id']
        while current:
            if current in seen:
                raise ValueError(f"部门 {dep['id']} 的上级关系存在循环。")
            if current not in departments:
                raise ValueError(f'上级部门 {current} 不存在。')
            seen.add(current)
            current = departments[current]['parent_id']
    for pos in positions.values():
        if pos['department_id'] not in departments:
            raise ValueError(f"岗位 {pos['id']} 的部门不存在。")
    for demand in data['requests']:
        if demand['position_id'] not in positions:
            raise ValueError(f"需求 {demand['id']} 的岗位不存在。")


def parse_workbook(content, filename):
    if len(content) > 5 * 1024 * 1024:
        raise ValueError('编制工作簿不能超过 5 MB。')
    try:
        with zipfile.ZipFile(io.BytesIO(content)) as z:
            if sum(f.file_size for f in z.infolist()) > 30 * 1024 * 1024:
                raise ValueError('工作簿解压后过大。')
        book = load_workbook(io.BytesIO(content), read_only=True, data_only=False)
    except ValueError:
        raise
    except Exception:
        raise ValueError('请上传未加密的标准 XLSX 工作簿。')
    data, errors, raw, skipped = {}, [], [], 0
    try:
        for kind, (sheet, columns) in SHEETS.items():
            data[kind] = []
            if sheet not in book.sheetnames:
                errors.append(f'缺少工作表：{sheet}')
                continue
            ws = book[sheet]
            if (ws.max_row or 0) > 550 or (ws.max_column or 0) > 30:
                errors.append(f'{sheet}超出首版范围：500 条数据、30 列。')
                continue
            rows = ws.iter_rows(values_only=True)
            headers = [str(v or '').strip() for v in next(rows, ())]
            while headers and not headers[-1]: headers.pop()
            if not headers or len(set(headers)) != len(headers) or '' in headers:
                errors.append(f'{sheet}第一行需为无空列、无重复名称的表头。')
                continue
            missing = set(columns.values()) - set(headers)
            if missing:
                errors.append(f'{sheet}缺少列：' + '、'.join(sorted(missing)))
                continue
            for number, row in enumerate(rows, 2):
                if not any(v is not None and str(v).strip() for v in row):
                    skipped += 1
                    continue
                if any(v is not None and str(v).strip() for v in row[len(headers):]):
                    errors.append(f'{sheet}第 {number} 行存在没有表头的内容。')
                    continue
                original = {h: str(v.isoformat() if hasattr(v, 'isoformat') else v) if v is not None else '' for h, v in zip(headers, row)}
                raw.append({'file':filename,'sheet':sheet,'row':number,'values':original})
                value = {key: original.get(label, '').strip() for key, label in columns.items()}
                try:
                    for key in ('approved','current','inflight','count'):
                        if key in value:
                            if not re.fullmatch(r'\d+(?:\.0+)?', value[key]):
                                raise ValueError(f'{columns[key]}必须是非负整数，不能留空或使用公式。')
                            value[key] = int(value[key].split('.')[0])
                    if kind == 'requests' and re.fullmatch(r'\d{4}-\d{2}-\d{2}T00:00:00', value['desired_date']):
                        value['desired_date'] = value['desired_date'][:10]
                    model = {'departments':Department,'positions':Position,'requests':Demand}[kind]
                    parsed = model.model_validate(value).model_dump()
                    parsed['origin'] = {'file':filename,'sheet':sheet,'row':number}
                    data[kind].append(parsed)
                except ValueError as exc:
                    # Pydantic validation text may be verbose; errors still identify the source row.
                    errors.append(f'{sheet}第 {number} 行：{str(exc)[:350]}')
        if not errors:
            try:
                validate_links(data)
                if not data['departments'] or not data['positions']:
                    raise ValueError('至少需要一个部门和一个岗位。')
            except ValueError as exc:
                errors.append(str(exc))
    finally:
        book.close()
    return {'data':data, 'errors':errors, 'raw':raw, 'skipped':skipped, 'counts':{k:len(v) for k,v in data.items()}}


def extract_local(text):
    """Exact-span extraction of explicitly labelled sections; no generated candidate data."""
    labels = '|'.join(JD_FIELDS.values())
    matches = list(re.finditer(rf'(?m)^\s*({labels})\s*[:：]\s*', text))
    output = {}
    for i, match in enumerate(matches):
        key = next(k for k,v in JD_FIELDS.items() if v == match[1])
        value = text[match.end():matches[i+1].start() if i+1 < len(matches) else len(text)].strip()
        # Repeated headings are ambiguous: leave that field for manual review.
        if sum(m[1] == match[1] for m in matches) == 1 and value:
            output[key] = {'value':value,'quote':value}
    return output


def validate_evidence(text, fields):
    if not isinstance(fields, dict) or set(fields) - set(JD_FIELDS):
        raise ValueError('提取结果含未知字段。')
    for key, item in fields.items():
        if not isinstance(item, dict) or set(item) != {'value','quote'}:
            raise ValueError('每个提取项必须包含值和原文依据。')
        value, quote = item['value'], item['quote']
        if not isinstance(value,str) or not isinstance(quote,str) or not value.strip() or not quote.strip() or len(quote)>12000 or value not in quote or quote not in text:
            raise ValueError(f'{JD_FIELDS[key]}的值或引用不在原文中，请直接摘录原文。')
    return fields


def analyse(state):
    departments = {d['id']:d for d in state['departments']}
    totals = Counter()
    for r in state['requests']:
        if not r.get('cancelled'): totals[r['position_id']] += r['count']
    capacity = []
    for p in state['positions']:
        available = p['approved']-p['current']-p['inflight']
        capacity.append({**p, 'department':departments[p['department_id']]['name'], 'available':available,
                         'requested':totals[p['id']], 'remaining':available-totals[p['id']]})
    positions = {p['id']:p for p in capacity}
    requests = []
    for r in state['requests']:
        p = positions[r['position_id']]
        versions = [v for v in state['jds'] if v['request_id']==r['id']]
        jd = next((v for v in versions if v['id']==r.get('selected_jd')), None)
        problems, warnings = [], []
        if p['remaining'] < 0:
            problems.append(f"同岗位全部有效需求合计 {p['requested']} 人，剩余可用编制 {p['available']} 人，超出 {-p['remaining']} 人。")
        if not r['owner'].strip(): problems.append('请补充用人负责人。')
        if not r['reason'].strip(): problems.append('请补充招聘原因。')
        try:
            if not re.fullmatch(r'\d{4}-\d{2}-\d{2}',r['desired_date']): raise ValueError()
            desired = date.fromisoformat(r['desired_date'])
            if desired < date.fromisoformat(state['as_of']): problems.append('期望到岗日期早于本批次数据日期。')
        except ValueError:
            problems.append('请填写明确的期望到岗日期 YYYY-MM-DD。')
        if not jd:
            problems.append('请保存并选择一版岗位说明书。')
        else:
            for key,label in JD_FIELDS.items():
                if not jd['fields'].get(key,{}).get('value','').strip(): problems.append(f'岗位说明书缺少：{label}。')
            title = jd['fields'].get('title',{}).get('value','')
            if title and title != p['title']: problems.append('所选 JD 岗位名称与编制岗位不一致，请核实原文和岗位。')
            if not jd.get('confirmed_by'): problems.append('请人工核对并确认 JD 提取字段及原文依据。')
            if versions and jd['id'] != versions[-1]['id']: warnings.append('当前选择的是较早版本，请核实本次招聘采用的版本。')
        payload = {'request':{k:r.get(k) for k in ('id','position_id','count','owner','reason','desired_date','selected_jd','cancelled')},
                   'position':p,'jd':jd,'as_of':state['as_of']}
        signature = fingerprint(payload)
        confirmed = r.get('confirmation')
        valid = bool(confirmed and confirmed.get('fingerprint')==signature and not problems)
        status = '已取消' if r.get('cancelled') else '已校准' if valid else '待补齐' if problems else '待确认'
        requests.append({**r,'title':p['title'],'department':p['department'],'problems':problems,'warnings':warnings,'status':status,
                         'fingerprint':signature,'confirmation_valid':valid,'confirmation_stale':bool(confirmed and not valid),'version_count':len(versions)})
    return {'capacity':capacity,'requests':requests,'summary':{'total':len(requests),'ready':sum(r['status']=='已校准' for r in requests),
            'blocked':sum(r['status']=='待补齐' for r in requests),'pending':sum(r['status']=='待确认' for r in requests),
            'cancelled':sum(r['status']=='已取消' for r in requests),'requested':sum(totals.values())}}


def demo_data():
    return {
        'departments':[{'id':'D0','name':'示例公司（合成）','parent_id':''},{'id':'D1','name':'业务分析部','parent_id':'D0'},{'id':'D2','name':'人力资源部','parent_id':'D0'}],
        'positions':[{'id':'P1','department_id':'D1','title':'数据分析师','approved':3,'current':2,'inflight':0},
                     {'id':'P2','department_id':'D2','title':'招聘专员','approved':2,'current':2,'inflight':0}],
        'requests':[{'id':'R1','position_id':'P1','count':1,'owner':'业务负责人（合成）','reason':'补齐经营分析岗位','desired_date':'2026-11-08'},
                    {'id':'R2','position_id':'P1','count':1,'owner':'业务负责人（合成）','reason':'重复提交待核查','desired_date':'2026-11-08'},
                    {'id':'R3','position_id':'P2','count':1,'owner':'','reason':'','desired_date':''}],
    }


DEMO_JD = '岗位名称：数据分析师\n工作职责：维护经营指标口径，分析业务数据，输出周度分析报告。\n任职要求：能够使用 SQL 和 Excel，能清晰说明分析结论及依据。\n工作地点：上海'
