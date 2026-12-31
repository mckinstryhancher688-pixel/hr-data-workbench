import io
import json
from unittest.mock import MagicMock, patch

import httpx
import pytest
from openpyxl import load_workbook
from fastapi.testclient import TestClient

from backend.main import create_app
from backend.hiring import Demand, Position, extract_local, DEMO_JD, parse_workbook
from tests.test_workbench import client


def create(client, demo=True):
    response = client.post('/api/hiring/plans', json={'name':'测试招聘批次','as_of':'2026-10-08','demo':demo})
    assert response.status_code == 200, response.text
    return response.json()


def mutate(client, p, path, method='POST', **data):
    result = client.request(method, f"/api/hiring/plans/{p['id']}{path}", json={'revision':p['revision'],**data})
    assert result.status_code == 200, result.text
    return result.json()


def ready(client):
    p=create(client)
    p=mutate(client,p,'/requests/R2','PUT',data=Demand.model_validate({k:p['requests'][1][k] for k in Demand.model_fields}).model_dump(),cancelled=True)
    jd=p['jds'][-1]
    p=mutate(client,p,f"/jds/{jd['id']}/select")
    p=mutate(client,p,f"/jds/{jd['id']}/fields",'PUT',fields=jd['fields'],by='核对员')
    assert p['requests'][0]['status']=='待确认'
    return mutate(client,p,'/requests/R1/confirm',by='负责人',note='已核对编制、版本与原文')


def test_capacity_confirmation_invalidation_and_undo(client):
    p=create(client)
    assert p['summary']['blocked']==3
    assert p['capacity'][0]['remaining']==-1
    assert '较早版本' in p['requests'][0]['warnings'][0]
    p=ready(client)
    assert p['summary']['ready']==1 and len(p['requests'])==3
    pos={k:p['positions'][0][k] for k in Position.model_fields}
    pos['current']=3
    previous=p
    p=mutate(client,p,'/positions/P1','PUT',data=pos)
    assert p['summary']['ready']==0 and p['requests'][0]['confirmation_stale']
    stale=client.post(f"/api/hiring/plans/{p['id']}/undo",json={'revision':previous['revision']})
    assert stale.status_code==409
    p=mutate(client,p,'/undo')
    assert p['summary']['ready']==1 and p['revision']>previous['revision']
    p=mutate(client,p,'/requests/R2','PUT',data={k:p['requests'][1][k] for k in Demand.model_fields},cancelled=False)
    assert p['summary']['ready']==0


def test_new_jd_invalidates_confirmation_and_evidence_cannot_be_invented(client):
    p=ready(client)
    p=mutate(client,p,'/requests/R1/jds',name='新工作地点',text=DEMO_JD.replace('上海','北京'))
    assert p['requests'][0]['confirmation_stale']
    jid=p['jds'][-1]['id']
    result=client.put(f"/api/hiring/plans/{p['id']}/jds/{jid}/fields",json={'revision':p['revision'],'fields':{'location':{'value':'深圳','quote':'深圳'}},'by':'甲'})
    assert result.status_code==400
    assert client.get(f"/api/hiring/plans/{p['id']}").json()['revision']==p['revision']
    diff=client.get(f"/api/hiring/plans/{p['id']}/jds/{jid}/diff").json()['diff']
    assert '+工作地点：北京' in diff and '-工作地点：上海' in diff


def test_import_preview_atomic_validation_sources_and_undo(client):
    p=create(client,False)
    data=client.get('/api/hiring/template?example=true').content
    url=f"/api/hiring/plans/{p['id']}/import?revision={p['revision']}"
    preview=client.post(url,files={'file':('合成.xlsx',data)}).json()
    assert preview['counts']=={'departments':3,'positions':2,'requests':3}
    assert not client.get(f"/api/hiring/plans/{p['id']}").json()['imported']
    wb=load_workbook(io.BytesIO(data));wb['岗位编制']['D2']='=1+2'
    invalid=io.BytesIO();wb.save(invalid)
    assert client.post(url+'&apply=true',files={'file':('bad.xlsx',invalid.getvalue())}).status_code==400
    p=client.post(url+'&apply=true',files={'file':('合成.xlsx',data)}).json()
    assert len(p['raw'])==8 and p['positions'][0]['origin']['row']==2
    assert p['raw'][0]['file']=='合成.xlsx'
    p=mutate(client,p,'/undo')
    assert not p['imported'] and p['raw']==[]


@pytest.mark.parametrize('change,expected',[
    (lambda w: setattr(w['部门']['C2'],'value','D1'),'循环'),
    (lambda w: setattr(w['招聘需求']['B2'],'value','missing'),'岗位不存在'),
    (lambda w: setattr(w['招聘需求']['A3'],'value','R1'),'重复编号'),
    (lambda w: setattr(w['岗位编制']['D2'],'value',1.5),'整数'),
])
def test_invalid_import_preserves_errors(client,change,expected):
    wb=load_workbook(io.BytesIO(client.get('/api/hiring/template?example=true').content))
    change(wb);data=io.BytesIO();wb.save(data)
    result=parse_workbook(data.getvalue(),'test.xlsx')
    assert expected in str(result['errors'])


def test_export_retains_cancelled_raw_versions_and_formula_text(client):
    p=ready(client)
    r={k:p['requests'][0][k] for k in Demand.model_fields};r['reason']='=HYPERLINK("test")'
    p=mutate(client,p,'/requests/R1','PUT',data=r)
    wb=load_workbook(io.BytesIO(client.get(f"/api/hiring/plans/{p['id']}/export").content))
    assert len(wb.sheetnames)==7
    assert wb['招聘准备清单'].max_row==4 and wb['JD原文'].max_row==3
    assert wb['招聘准备清单']['F2'].value==r['reason']
    assert all(c.data_type!='f' for s in wb for row in s for c in row)
    assert '已取消' in str(list(wb['招聘准备清单'].values))
    assert wb['原始资料'].max_row>8


def test_model_failure_and_data_boundary(client,monkeypatch):
    p=create(client);jid=p['jds'][-1]['id'];url=f"/api/hiring/plans/{p['id']}/jds/{jid}/extract"
    monkeypatch.delenv('LLM_API_KEY',raising=False)
    assert client.post(url,json={'mode':'live','consent':True}).status_code==400
    assert client.post(url,json={'mode':'local'}).json()['fields']==extract_local(DEMO_JD)
    for key,value in {'LLM_BASE_URL':'https://provider.invalid/v1','LLM_MODEL':'demo','LLM_API_KEY':'test-key'}.items():monkeypatch.setenv(key,value)
    with patch('backend.hiring_api.httpx.Client') as factory:
        model=factory.return_value.__enter__.return_value
        assert client.post(url,json={'mode':'live'}).status_code==400
        model.post.assert_not_called()
        reply=MagicMock();reply.json.return_value={'choices':[{'message':{'content':json.dumps({'fields':extract_local(DEMO_JD)})}}]}
        model.post.return_value=reply
        assert client.post(url,json={'mode':'live','consent':True}).status_code==200
        payload=model.post.call_args.kwargs['json']
        assert payload['messages'][1]['content']==DEMO_JD
        assert '业务负责人（合成）' not in json.dumps(payload,ensure_ascii=False)
        reply.json.return_value={'choices':[{'message':{'content':'{"fields":{"invented":{}}}'}}]}
        assert client.post(url,json={'mode':'live','consent':True}).status_code==502
        reply.json.return_value={'choices':[{'message':{'content':'not json'}}]}
        assert client.post(url,json={'mode':'live','consent':True}).status_code==502
        model.post.side_effect=httpx.ReadTimeout('timeout')
        assert client.post(url,json={'mode':'live','consent':True}).status_code==502
    assert client.get(f"/api/hiring/plans/{p['id']}").json()['revision']==p['revision']


def test_restart_and_delete_isolation(tmp_path):
    path=tmp_path/'persistent'
    with TestClient(create_app(path)) as c:
        p=ready(c);old=c.post('/api/tasks',json={'name':'原有名单'}).json()
    with TestClient(create_app(path)) as c:
        assert c.get(f"/api/hiring/plans/{p['id']}").json()['summary']['ready']==1
        assert c.delete(f"/api/hiring/plans/{p['id']}?revision={p['revision']}").status_code==200
        assert c.get(f"/api/hiring/plans/{p['id']}/history").status_code==404
        assert c.get(f"/api/tasks/{old['id']}").status_code==200


def test_identifiers_are_addressable_and_same_titles_stay_separate(client):
    p=create(client)
    data={k:p['requests'][0][k] for k in Demand.model_fields};data['id']='R/4'
    result=client.post(f"/api/hiring/plans/{p['id']}/requests",json={'revision':p['revision'],'data':data})
    assert result.status_code==422
    assert client.get(f"/api/hiring/plans/{p['id']}").json()['revision']==p['revision']
    pos={k:p['positions'][1][k] for k in Position.model_fields};pos['title']='数据分析师'
    p=mutate(client,p,'/positions/P2','PUT',data=pos)
    assert p['capacity'][0]['requested']==2 and p['capacity'][1]['requested']==1
