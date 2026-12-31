"""Explicit, minimal job-only handoff; no candidates or headcount exported."""
import json
from .hiring import analyse
from .handoff_contract import validate_package

def build_handoff(state, request_id):
    request=next((r for r in analyse(state)["requests"] if r["id"]==request_id),None)
    if not request:raise ValueError("招聘需求不存在。")
    if request["status"]!="已校准" or not request["confirmation_valid"]:raise ValueError("请先完成并确认当前版本的招聘资料校准，再导出岗位交接包。")
    position=next(p for p in state["positions"] if p["id"]==request["position_id"])
    department=next(d for d in state["departments"] if d["id"]==position["department_id"])
    jd=next(j for j in state["jds"] if j["id"]==request["selected_jd"])
    confirmation=request["confirmation"]
    package={"format":"hr-job-handoff/1","simulation":bool(state.get("demo")),
      "source":{"system":"hr-data-workbench","batch_id":state["id"],"request_id":request_id,"revision":state["revision"],"as_of":state["as_of"]},
      "position":{"id":position["id"],"title":position["title"],"department":department["name"]},
      "jd":{k:jd[k] for k in ("id","name","text","fields")}|{"checked_by":jd["confirmed_by"],"checked_at":jd["confirmed_at"]},
      "calibration":{k:confirmation[k] for k in ("by","note","at")}}
    validate_package(json.dumps(package,ensure_ascii=False))
    return package
