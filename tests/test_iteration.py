import io

from openpyxl import Workbook, load_workbook
from fastapi.testclient import TestClient
from backend.main import create_app
from backend.storage import dump

from tests.test_workbench import client, task, upload, confirm, simple, all_records


def test_review_keeps_records_exports_reason_reopens_and_undoes(client):
    tid, _ = simple(client)
    issue = client.get(f'/api/tasks/{tid}/issues').json()['items'][0]
    endpoint = f"/api/tasks/{tid}/issues/{issue['id']}/review"
    assert client.put(endpoint, json={'note': '   '}).status_code == 400
    result = client.put(endpoint, json={'note': '经核实是同一岗位的两次独立申请，分别保留'})
    assert result.status_code == 200, result.text
    assert result.json()['record_count'] == 2
    assert result.json()['issue_count'] == 0
    reviewed = client.get(f'/api/tasks/{tid}/issues?status=reviewed').json()
    assert reviewed['total'] == 1
    assert reviewed['items'][0]['review']['note'].startswith('经核实')
    book = load_workbook(io.BytesIO(client.get(f'/api/tasks/{tid}/export').content))
    assert book['未解决问题'].max_row == 1
    assert '经核实' in str(list(book['处理记录'].values))
    assert book['标准申请名单'].max_row == 3
    assert client.delete(endpoint).json()['issue_count'] == 1
    assert client.post(f'/api/tasks/{tid}/undo').json()['issue_count'] == 0
    assert client.post(f'/api/tasks/{tid}/undo').json()['issue_count'] == 1


def test_changed_records_invalidate_reviews_and_stale_requests(client):
    tid, _ = simple(client)
    issue = client.get(f'/api/tasks/{tid}/issues').json()['items'][0]
    endpoint = f"/api/tasks/{tid}/issues/{issue['id']}/review"
    client.put(endpoint, json={'note': '已联系核实，分别保留'})
    rid = all_records(client, tid)[0]['id']
    result = client.patch(f'/api/tasks/{tid}/records/{rid}', json={'values': {'note': '新的核查信息'}})
    assert result.json()['issue_count'] == 1
    assert client.get(f'/api/tasks/{tid}/issues?status=reviewed').json()['total'] == 0
    assert client.put(endpoint, json={'note': '旧页面确认'}).status_code == 409
    assert client.post(f'/api/tasks/{tid}/undo').json()['issue_count'] == 0
    client.post(f'/api/tasks/{tid}/clean', json={'confirm_replace': True})
    assert client.get(f'/api/tasks/{tid}').json()['issue_count'] == 1


def test_default_values_have_per_record_audit(client):
    tid = task(client)
    source = upload(client, tid, 'default.csv', '姓名,申请岗位\n甲,   \n乙,原有岗位\n'.encode())
    confirm(client, tid, source, {'job': '招聘专员'})
    changes = client.post(f'/api/tasks/{tid}/preview').json()['changes']
    filled = [c for c in changes if c['field'] == 'job']
    assert len(filled) == 1
    assert filled[0]['before'] == '   ' and filled[0]['after'] == '招聘专员'
    assert '统一值' in filled[0]['reason']


def test_first_sheet_invalid_can_select_later_sheet(client):
    book = Workbook()
    book.active.title = '格式过宽的说明页'
    book.active.cell(1, 101, '说明')
    ws = book.create_sheet('招聘数据')
    ws.append(['姓名', '申请岗位'])
    ws.append(['甲', '运营'])
    output = io.BytesIO()
    book.save(output)
    tid = task(client)
    source = upload(client, tid, 'mixed.xlsx', output.getvalue())
    assert source['parse_error'] and source['sheets'] == ['格式过宽的说明页', '招聘数据']
    response = client.post(f"/api/tasks/{tid}/sources/{source['id']}/select", json={'sheet': '招聘数据'})
    assert response.status_code == 200
    assert response.json()['sources'][0]['count'] == 1


def test_mapping_reconfirmation_does_not_destroy_edit_work(client):
    tid, source = simple(client)
    rid = all_records(client, tid)[0]['id']
    client.patch(f'/api/tasks/{tid}/records/{rid}', json={'values': {'note': '人工核查结论'}})
    confirm(client, tid, source)
    assert not client.get(f'/api/tasks/{tid}').json()['dirty']
    assert client.get(f'/api/tasks/{tid}/export').status_code == 200
    assert all_records(client, tid)[0]['values']['note'] == '人工核查结论'


def test_old_tasks_migrate_without_loss_and_reviews_survive_restart(client):
    tid, _ = simple(client)
    state = client.app.state.store.get(tid)
    state.pop('reviews')
    state['issues'][0]['id'] = 'issue-1'
    with client.app.state.store.connect() as db:
        db.execute('UPDATE tasks SET state=? WHERE id=?', (dump(state), tid))
    issue = client.get(f'/api/tasks/{tid}/issues').json()['items'][0]
    assert len(issue['id']) == 70
    client.put(f"/api/tasks/{tid}/issues/{issue['id']}/review", json={'note':'独立申请，保留'})
    with TestClient(create_app(client.app.state.store.root)) as reopened:
        assert reopened.get(f'/api/tasks/{tid}').json()['reviewed_count'] == 1
        assert len(all_records(reopened, tid)) == 2


def test_unrelated_edit_does_not_invalidate_review(client):
    tid, _ = simple(client, '甲,19900000001,运营\n甲,19900000001,运营\n,19900000003,财务\n')
    issue = next(i for i in client.get(f'/api/tasks/{tid}/issues').json()['items'] if i['type'] == '疑似重复')
    client.put(f"/api/tasks/{tid}/issues/{issue['id']}/review", json={'note':'独立申请，保留'})
    rid = all_records(client, tid)[-1]['id']
    client.patch(f'/api/tasks/{tid}/records/{rid}', json={'values':{'name':'丙'}})
    assert client.get(f'/api/tasks/{tid}').json()['issue_count'] == 0
    assert client.get(f'/api/tasks/{tid}').json()['reviewed_count'] == 1


def test_malformed_csv_has_actionable_error(client):
    tid = task(client)
    source = upload(client, tid, 'broken.csv', '姓名,岗位\n"甲,运营'.encode())
    assert 'CSV 引号' in source['parse_error']
    assert source['count'] == 0 and not source['confirmed']


def test_reviews_blocked_when_source_changes(client):
    tid, source = simple(client)
    issue = client.get(f'/api/tasks/{tid}/issues').json()['items'][0]
    confirm(client, tid, source, {'channel':'员工推荐'})
    assert client.put(f"/api/tasks/{tid}/issues/{issue['id']}/review", json={'note':'需要重新清洗'}).status_code == 400
