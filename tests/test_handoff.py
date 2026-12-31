import copy
from .test_hiring import ready, mutate, create
from .test_workbench import client
from backend.handoff_contract import validate_package
import json
import pytest

def test_export_ready_job_only_and_deterministic(client):
    p=ready(client);url=f"/api/hiring/plans/{p['id']}/requests/R1/handoff"
    a=client.post(url,json={"revision":p["revision"]});assert a.status_code==200
    b=client.post(url,json={"revision":p["revision"]});assert a.content==b.content
    package,digest=validate_package(a.text)
    assert package["simulation"] is True and package["position"]["title"]=="数据分析师"
    assert set(package)=={"format","source","position","jd","calibration","simulation"}
    assert not {"current","approved","inflight","owner","candidates"}&set(package["position"])
    package["candidates"]=[]
    with pytest.raises(ValueError):validate_package(json.dumps(package))

def test_unready_cancelled_and_stale_export_denied(client):
    p=create(client);url=f"/api/hiring/plans/{p['id']}/requests/R1/handoff"
    assert client.post(url,json={"revision":p["revision"]}).status_code==400
    p=ready(client);url=f"/api/hiring/plans/{p['id']}/requests/R1/handoff"
    assert client.post(url,json={"revision":p["revision"]-1}).status_code==409
    assert client.post(f"/api/hiring/plans/{p['id']}/requests/R2/handoff",json={"revision":p["revision"]}).status_code==400

def test_change_invalidates_export_and_forged_evidence_rejected(client):
    p=ready(client);url=f"/api/hiring/plans/{p['id']}/requests/R1/handoff"
    package=client.post(url,json={"revision":p["revision"]}).json()
    package["jd"]["fields"]["title"]["quote"]="伪造原文"
    with pytest.raises(ValueError):validate_package(json.dumps(package))
    position={k:p["positions"][0][k] for k in ('id','department_id','title','approved','current','inflight')};position['current']=3
    p=mutate(client,p,'/positions/P1','PUT',data=position)
    assert client.post(url,json={"revision":p["revision"]}).status_code==400
