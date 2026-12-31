"""Versioned file contract; no framework, credentials or candidate data."""
import hashlib
import json
from datetime import date, datetime

FIELDS = {"title", "responsibilities", "requirements", "location"}

def validate_package(raw):
    if not isinstance(raw, str) or len(raw.encode("utf-8")) > 100000: raise ValueError("交接包不能超过 100 KB。")
    try: p=json.loads(raw)
    except (ValueError, TypeError): raise ValueError("交接包不是有效 JSON。") from None
    def keys(obj, names):
        if not isinstance(obj,dict) or set(obj)!=set(names.split()): raise ValueError("交接包字段或版本不符合约定。")
    def text(v, limit=200):
        if not isinstance(v,str) or not v.strip() or len(v)>limit: raise ValueError("岗位资料包含空值或过长字段。")
    keys(p,"format source position jd calibration simulation")
    if p["format"]!="hr-job-handoff/1" or type(p["simulation"]) is not bool: raise ValueError("不支持的交接包格式。")
    s=p["source"];keys(s,"system batch_id request_id revision as_of")
    if s["system"]!="hr-data-workbench": raise ValueError("来源系统不受支持。")
    for k in ("batch_id","request_id"):text(s[k],80)
    if type(s["revision"]) is not int or s["revision"]<1:raise ValueError("来源版本必须是正整数。")
    text(s["as_of"],10)
    try:date.fromisoformat(s["as_of"])
    except ValueError:raise ValueError("数据日期无效。") from None
    pos=p["position"];keys(pos,"id title department")
    for v in pos.values():text(v)
    jd=p["jd"];keys(jd,"id name text fields checked_by checked_at")
    for k in ("id","name","checked_by"):text(jd[k])
    text(jd["text"],12000)
    if not isinstance(jd["fields"],dict) or set(jd["fields"])!=FIELDS:raise ValueError("JD 必须包含四个已核对字段。")
    for item in jd["fields"].values():
        keys(item,"value quote");text(item["value"],12000);text(item["quote"],12000)
        if item["value"] not in item["quote"] or item["quote"] not in jd["text"]:raise ValueError("JD 摘录或引用不在原文中。")
    if jd["fields"]["title"]["value"]!=pos["title"]:raise ValueError("岗位名称与 JD 不一致。")
    c=p["calibration"];keys(c,"by note at");text(c["by"]);text(c["note"],1000)
    for v in (jd["checked_at"],c["at"]):
        text(v,60)
        try:datetime.fromisoformat(v.replace("Z","+00:00"))
        except ValueError:raise ValueError("确认时间无效。") from None
    canonical=json.dumps(p,ensure_ascii=False,sort_keys=True,separators=(",",":"))
    return p,hashlib.sha256(canonical.encode()).hexdigest()
