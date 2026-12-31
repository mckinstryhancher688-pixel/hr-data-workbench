import io
import json
import time
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient
from openpyxl import Workbook, load_workbook

from backend.domain import FIELDS, normalize
from backend.main import create_app

ROOT = Path(__file__).resolve().parent.parent


@pytest.fixture
def client(tmp_path):
    with TestClient(create_app(tmp_path / 'data')) as client:
        yield client


def task(client):
    return client.post('/api/tasks', json={'name': '测试任务'}).json()['id']


def upload(client, tid, name, data):
    result = client.post(f'/api/tasks/{tid}/files', files={'file': (name, data)})
    assert result.status_code == 200, result.text
    return result.json()['sources'][-1]


def confirm(client, tid, source, defaults=None):
    result = client.put(f"/api/tasks/{tid}/sources/{source['id']}/mapping", json={'mapping': source['mapping'], 'defaults': defaults or {}})
    assert result.status_code == 200, result.text


def simple(client, rows='甲,19900000001,运营\n甲,19900000001,运营\n'):
    tid = task(client)
    source = upload(client, tid, 'sample.csv', ('姓名,手机号,申请岗位\n' + rows).encode())
    confirm(client, tid, source)
    assert client.post(f'/api/tasks/{tid}/clean', json={}).status_code == 200
    return tid, source


def all_records(client, tid):
    output = []
    page = 1
    while True:
        result = client.get(f'/api/tasks/{tid}/records?page={page}').json()
        output.extend(result['items'])
        if len(output) >= result['total']: return output
        page += 1


def test_three_sources_match_independent_expected(client):
    tid = task(client)
    for name in ['01-渠道名单.xlsx', '02-面试名单.xlsx', '03-人工台账.csv']:
        source = upload(client, tid, name, (ROOT / 'samples' / name).read_bytes())
        if name.startswith('02'):
            selected = client.post(f"/api/tasks/{tid}/sources/{source['id']}/select", json={'sheet': '名单', 'header_row': 2}).json()
            source = selected['sources'][-1]
        confirm(client, tid, source)
    preview = client.post(f'/api/tasks/{tid}/preview').json()
    assert preview['record_count'] == 300 and preview['issue_count'] > 5
    assert client.get(f'/api/tasks/{tid}').json()['record_count'] == 0
    result = client.post(f'/api/tasks/{tid}/clean', json={})
    assert result.status_code == 200, result.text
    expected = json.loads((ROOT / 'samples/expected.json').read_text(encoding='utf-8'))
    actual = all_records(client, tid)
    actual_by_origin = {(r['origins'][0]['file'], r['origins'][0]['row']): r['values'] for r in actual}
    assert len(actual_by_origin) == 300
    for r in expected:
        assert actual_by_origin[(r['file'], r['row'])] == r['values']
    exported = client.get(f'/api/tasks/{tid}/export')
    assert exported.status_code == 200, exported.text[:100]
    book = load_workbook(io.BytesIO(exported.content), data_only=False)
    assert book.sheetnames == ['标准申请名单', '未解决问题', '处理记录', '原始记录及来源']
    assert book.worksheets[0].max_row == 301
    assert book.worksheets[3].max_row == 3001
    assert any(c.value == '=1+1' for row in book.worksheets[0] for c in row)
    assert not any(c.data_type == 'f' for sheet in book for row in sheet for c in row)
    assert all(row[4] for row in book.worksheets[3].iter_rows(min_row=2, values_only=True))


def test_merge_edit_undo_persistence_and_reclean(client):
    tid, source = simple(client)
    rows = all_records(client, tid)
    result = client.patch(f"/api/tasks/{tid}/records/{rows[0]['id']}", json={'values': {'note': '已核对'}})
    assert result.status_code == 200
    assert client.post(f'/api/tasks/{tid}/merge', json={'ids': [r['id'] for r in rows], 'values': {}, 'confirmed_same_application': True}).status_code == 400
    result = client.post(f'/api/tasks/{tid}/merge', json={'ids': [r['id'] for r in rows], 'values': {'note': '已核对'}, 'confirmed_same_application': True})
    assert result.status_code == 200
    assert result.json()['record_count'] == 1
    assert len(all_records(client, tid)[0]['origins']) == 2
    with TestClient(create_app(client.app.state.store.root)) as reopened:
        assert reopened.get(f'/api/tasks/{tid}').json()['record_count'] == 1
    assert client.post(f'/api/tasks/{tid}/undo').json()['record_count'] == 2
    assert all_records(client, tid)[0]['values']['note'] == '已核对'
    assert client.post(f'/api/tasks/{tid}/clean', json={}).status_code == 409
    assert client.post(f'/api/tasks/{tid}/clean', json={'confirm_replace': True}).status_code == 200
    assert all_records(client, tid)[0]['values']['note'] == ''
    client.post(f'/api/tasks/{tid}/undo')
    assert all_records(client, tid)[0]['values']['note'] == '已核对'
    client.post(f'/api/tasks/{tid}/undo')
    assert all_records(client, tid)[0]['values']['note'] == ''
    assert client.get(f"/api/tasks/{tid}/sources/{source['id']}/rows").json()['total'] == 2


def test_same_person_different_jobs_and_same_name_not_merged(client):
    tid, _ = simple(client, '甲,19900000001,运营\n甲,19900000001,招聘\n甲,19900000002,财务\n')
    rows = all_records(client, tid)
    assert len(rows) == 3
    result = client.post(f'/api/tasks/{tid}/merge', json={'ids': [r['id'] for r in rows[:2]], 'values': {'job': '运营'}, 'confirmed_same_application': True})
    assert result.status_code == 400
    issues = client.get(f'/api/tasks/{tid}/issues').json()['items']
    assert any(i['type'] == '同名提示' for i in issues)
    assert any('不同岗位' in i['message'] for i in issues)


def test_encoding_header_and_unmapped_original(client):
    tid = task(client)
    source = upload(client, tid, 'gb.csv', '标题\n姓名,申请岗位,不相关列\n甲,运营,原始信息\n,,\n'.encode('gb18030'))
    assert source['parse_error']
    r = client.post(f"/api/tasks/{tid}/sources/{source['id']}/select", json={'header_row': 2, 'encoding': 'gb18030'})
    assert r.status_code == 200
    source = r.json()['sources'][0]
    assert source['skipped'] == 1
    confirm(client, tid, source)
    client.post(f'/api/tasks/{tid}/clean', json={})
    assert all_records(client, tid)[0]['origins'][0]['row'] == 3
    assert client.get(f"/api/tasks/{tid}/sources/{source['id']}/rows").json()['items'][0]['values']['不相关列'] == '原始信息'


@pytest.mark.parametrize('value,expected', [('2026年9月18日','2026-09-18'),('2026/9/18','2026-09-18'),('9月18日','9月18日'),('09/10/2026','09/10/2026'),('2026-02-30','2026-02-30'),('2026-09-18T00:00:00','2026-09-18')])
def test_dates(value, expected):
    assert normalize('applied_at', value, {}) == expected


def test_validation_rules_defaults_templates(client):
    tid = task(client)
    s = upload(client, tid, 'test.csv', '姓名,来源,面试日期\n甲,内推,2026-09-18\n'.encode())
    assert '面试日期' not in s['mapping']
    assert client.put(f"/api/tasks/{tid}/sources/{s['id']}/mapping", json={'mapping': {'姓名':'name','来源':'name'}}).status_code == 400
    confirm(client, tid, s, {'job':'数据分析'})
    client.post(f'/api/tasks/{tid}/clean', json={})
    row = all_records(client, tid)[0]['values']
    assert row['job'] == '数据分析' and row['channel'] == '员工推荐' and row['applied_at'] == ''
    assert client.post(f"/api/tasks/{tid}/sources/{s['id']}/template", json={'name':'测试模板','mapping':s['mapping']}).status_code == 200
    assert client.get('/api/templates').json()[0]['mapping'] == s['mapping']
    result = client.put(f'/api/tasks/{tid}/rules', json={'rules': {'channel': {'内推':'推荐渠道'}}})
    assert result.json()['dirty']
    assert client.get(f'/api/tasks/{tid}/export').status_code == 400
    client.post(f'/api/tasks/{tid}/undo')
    assert not client.get(f'/api/tasks/{tid}').json()['dirty']


def test_input_limits_and_deletion(client):
    tid = task(client)
    assert client.post(f'/api/tasks/{tid}/files', files={'file': ('bad.pdf',b'x')}).status_code == 400
    assert client.post(f'/api/tasks/{tid}/files', files={'file': ('bad.xlsx',b'x')}).status_code == 400
    assert client.post(f'/api/tasks/{tid}/files', files={'file': ('big.csv',b'x'*(10*1024*1024+1))}).status_code == 400
    for i in range(5): upload(client, tid, f'{i}.csv', '姓名\n甲\n'.encode())
    assert client.post(f'/api/tasks/{tid}/files', files={'file': ('six.csv',b'name\na')}).status_code == 400
    directory = client.app.state.store.root / tid
    assert directory.exists()
    assert client.delete(f'/api/tasks/{tid}').status_code == 200
    assert not directory.exists()
    assert client.get(f'/api/tasks/{tid}').status_code == 404


def test_ai_failure_modes_and_metadata_only(client, monkeypatch):
    tid, s = simple(client)
    path = f"/api/tasks/{tid}/sources/{s['id']}/ai"
    monkeypatch.delenv('LLM_API_KEY', raising=False)
    assert client.post(path, json={'mode':'live'}).status_code == 400
    assert client.post(path, json={'mode':'demo'}).json()['mode'] == 'demo'
    for key, value in {'LLM_BASE_URL':'https://model.invalid/v1','LLM_MODEL':'test','LLM_API_KEY':'test-key'}.items(): monkeypatch.setenv(key,value)
    original = client.get(f'/api/tasks/{tid}').json()
    captured = {}
    def reply(self, url, **kwargs):
        captured.update(kwargs['json'])
        return httpx.Response(200, json={'choices':[{'message':{'content':json.dumps({'suggestions':[{'column':'姓名','field':'name','reason':'同义列名'}]},ensure_ascii=False)}}]}, request=httpx.Request('POST',url))
    monkeypatch.setattr(httpx.Client, 'post', reply)
    # Use request so the mock doesn't intercept TestClient.post itself.
    assert client.request('POST', path, json={'mode':'live'}).status_code == 200
    payload = captured['messages'][1]['content']
    assert '甲' not in payload and '19900000001' not in payload and 'rows' not in payload
    def invalid(self,url,**kwargs): return httpx.Response(200,json={'choices':[{'message':{'content':'{"suggestions":[{"column":"姓名","field":"invented","reason":"x"}]}'}}]},request=httpx.Request('POST',url))
    monkeypatch.setattr(httpx.Client,'post',invalid)
    assert client.request('POST',path,json={'mode':'live'}).status_code == 502
    def timeout(self,url,**kwargs): raise httpx.ReadTimeout('timeout')
    monkeypatch.setattr(httpx.Client,'post',timeout)
    assert client.request('POST',path,json={'mode':'live'}).status_code == 502
    assert client.get(f'/api/tasks/{tid}').json() == original


def test_10000_capacity(client):
    start = time.perf_counter()
    tid = task(client)
    s = upload(client,tid,'capacity.csv',(ROOT/'samples/capacity-10000.csv').read_bytes())
    confirm(client,tid,s)
    assert client.post(f'/api/tasks/{tid}/clean',json={}).json()['record_count'] == 10000
    assert client.get(f'/api/tasks/{tid}/records?page=200').json()['items'][-1]['values']['name'] == '容量样例10000'
    assert client.post(f'/api/tasks/{tid}/files',files={'file':('extra.csv','姓名\n甲'.encode())}).status_code == 400
    result = client.get(f'/api/tasks/{tid}/export')
    assert result.status_code == 200
    book = load_workbook(io.BytesIO(result.content),read_only=True)
    assert book.worksheets[0].max_row == 10001
    book.close()
    print(f'10k import/clean/export: {time.perf_counter()-start:.2f}s')


def test_local_origin_guard(client):
    assert client.post('/api/tasks',json={'name':'x'},headers={'Origin':'https://evil.invalid'}).status_code == 403


def test_contact_conflict_and_issue_refresh(client):
    tid=task(client)
    s=upload(client,tid,'contacts.csv','姓名,手机号,邮箱,申请岗位\n甲,19900000001,a@example.invalid,运营\n乙,19900000001,b@example.invalid,运营\n'.encode())
    confirm(client,tid,s)
    client.post(f'/api/tasks/{tid}/clean',json={})
    issue=client.get(f'/api/tasks/{tid}/issues').json()['items'][0]
    assert '信息差异' in issue['message']
    rid=all_records(client,tid)[1]['id']
    client.patch(f'/api/tasks/{tid}/records/{rid}',json={'values':{'phone':'19900000002'}})
    assert client.get(f'/api/tasks/{tid}/issues').json()['total']==0


def test_ai_adoption_is_separate_auditable_and_undoable(client):
    tid, source = simple(client)
    prefix = f"/api/tasks/{tid}/sources/{source['id']}"
    suggestion = client.post(prefix + '/ai', json={'mode': 'demo'}).json()
    mapping = {**source['mapping'], '姓名': ''}
    result = client.put(prefix + '/mapping', json={'mapping': mapping, 'ai_run_id': suggestion['run_id']})
    assert result.status_code == 200
    run = client.get(f'/api/tasks/{tid}/ai-history').json()[0]
    assert run['result']['mode'] == 'demo'
    decisions = run['confirmations'][0]['decisions']
    assert any(x['column'] == '姓名' and not x['accepted'] for x in decisions)
    assert any(x['column'] == '手机号' and x['accepted'] for x in decisions)
    client.post(f'/api/tasks/{tid}/undo')
    assert client.get(f'/api/tasks/{tid}/ai-history').json()[0]['confirmations'][0]['undone']
    assert client.get(f'/api/tasks/{tid}/export').status_code == 200
    client.delete(f'/api/tasks/{tid}')
    with client.app.state.store.connect() as db:
        assert db.execute('SELECT count(*) FROM ai_runs WHERE task=?', (tid,)).fetchone()[0] == 0


@pytest.mark.parametrize('content', ['not json', '{"suggestions":[{"column":"姓名","field":"name","reason":"a"},{"column":"手机号","field":"name","reason":"b"}]}'])
def test_ai_malformed_and_repeated_targets(client, monkeypatch, content):
    tid, source = simple(client)
    for key, value in {'LLM_BASE_URL':'https://model.invalid/v1','LLM_MODEL':'test','LLM_API_KEY':'test-key'}.items():
        monkeypatch.setenv(key, value)
    def reply(self, url, **kwargs):
        return httpx.Response(200, json={'choices': [{'message': {'content': content}}]}, request=httpx.Request('POST', url))
    monkeypatch.setattr(httpx.Client, 'post', reply)
    assert client.request('POST', f"/api/tasks/{tid}/sources/{source['id']}/ai", json={'mode':'live'}).status_code == 502
    assert client.get(f'/api/tasks/{tid}').json()['sources'][0]['mapping'] == source['mapping']
    assert client.get(f'/api/tasks/{tid}/ai-history').json()[0]['result']['status'] == 'invalid_or_failed'


def test_excel_control_characters_fail_explicitly(client):
    tid, _ = simple(client, '甲,19900000001,运营\x01\n')
    response = client.get(f'/api/tasks/{tid}/export')
    assert response.status_code == 400 and '控制字符' in response.json()['detail']
