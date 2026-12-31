import {lazy,Suspense,useEffect,useRef,useState} from 'react';
import {ArrowLeft,ArrowRight,Check,Download,FileText,GitBranch,Layers3,Plus,RefreshCw,Undo2,Upload,X} from 'lucide-react';
import './hiring.css';

const OrganizationChart=lazy(()=>import('./OrganizationChart'));
type Department={id:string;name:string;parent_id:string};
type Position={id:string;department_id:string;title:string;approved:number;current:number;inflight:number};
type Capacity=Position & {department:string;available:number;requested:number;remaining:number};
type Demand={id:string;position_id:string;count:number;owner:string;reason:string;desired_date:string;cancelled?:boolean;selected_jd?:string};
type Assessed=Demand & {title:string;department:string;status:string;problems:string[];warnings:string[];confirmation_stale:boolean;confirmation_valid:boolean;confirmation?:{by:string;note:string;at:string}};
type Evidence=Record<string,{value:string;quote:string}>;
type JD={id:string;request_id:string;name:string;text:string;fields:Evidence;confirmed_by:string;confirmed_at?:string;created_at:string};
type Summary={total:number;ready:number;blocked:number;pending:number;cancelled:number;requested:number};
type Plan={id:string;name:string;as_of:string;revision:number;imported:boolean;demo:boolean;departments:Department[];positions:Position[];capacity:Capacity[];requests:Assessed[];jds:JD[];summary:Summary};
type Brief={id:string;name:string;as_of:string;summary:Summary};
type Audit={id:number;label:string;at:string;undone:boolean;details:unknown};
const fields:Record<string,string>={title:'岗位名称',responsibilities:'工作职责',requirements:'任职要求',location:'工作地点'};
async function api<T>(url:string,method='GET',body?:unknown):Promise<T>{
  const form=body instanceof FormData;
  const response=await fetch(`/api/hiring${url}`,{method,headers:body&&!form?{'Content-Type':'application/json'}:{},body:body?form?body:JSON.stringify(body):undefined});
  if(!response.ok){const data=await response.json().catch(()=>({detail:'服务不可用，请检查本机服务。'}));throw new Error(typeof data.detail==='string'?data.detail:'输入有误，请检查必填项、整数人数和内容长度。');}
  return response.json();
}
function requestData(r:Demand):Demand{return {id:r.id,position_id:r.position_id,count:r.count,owner:r.owner,reason:r.reason,desired_date:r.desired_date};}

export default function HiringApp(){
  const[plans,setPlans]=useState<Brief[]>([]),[plan,setPlan]=useState<Plan|null>(null),[tab,setTab]=useState('organization');
  const[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const[newOpen,setNewOpen]=useState(false),[name,setName]=useState('招聘需求核对'),[asOf,setAsOf]=useState(new Date().toLocaleDateString('en-CA'));
  const[file,setFile]=useState<File|null>(null),[preview,setPreview]=useState<{errors:string[];counts:Record<string,number>;skipped:number;data:{requests:Demand[]}}|null>(null);
  const[active,setActive]=useState(''),[editDemand,setEditDemand]=useState<Demand|null>(null),[newDemand,setNewDemand]=useState(false),[editPosition,setEditPosition]=useState<Position|null>(null);
  const[confirmDemand,setConfirmDemand]=useState<Assessed|null>(null),[history,setHistory]=useState<Audit[]>([]);
  const[inspect,setInspect]=useState<unknown|null>(null),[jdDirty,setJdDirty]=useState(false);
  const run=async(fn:()=>Promise<void>)=>{setBusy(true);setError('');setNotice('');try{await fn();}catch(e){setError((e as Error).message);}finally{setBusy(false);}};
  const reloadList=async()=>setPlans(await api('/plans'));
  useEffect(()=>{void run(reloadList);},[]);
  useEffect(()=>{if(!plan)return;let current=true;api<Audit[]>(`/plans/${plan.id}/history`).then(h=>{if(current)setHistory(h);}).catch(e=>{if(current)setError(e.message);});return()=>{current=false;};},[plan]);
  const hasDraft=jdDirty || !!editDemand || !!editPosition;
  useEffect(()=>{if(!hasDraft)return;const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue='';};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[hasDraft]);
  const leaveDraft=()=>!jdDirty || confirm('JD 字段草稿尚未确认，离开会放弃草稿。继续？');
  const choose=async(id:string)=>{if(!leaveDraft())return;const p=await api<Plan>(`/plans/${id}`);setPlan(p);setTab(p.imported?'requests':'organization');setActive(p.requests[0]?.id||'');setJdDirty(false);setFile(null);setPreview(null);};
  const apply=async(path:string,method:string,body:Record<string,unknown>={})=>{const p=await api<Plan>(`/plans/${plan!.id}${path}`,method,{...body,revision:plan!.revision});setPlan(p);await reloadList();};
  const create=async(demo:boolean)=>{if(!leaveDraft())return;const p=await api<Plan>('/plans','POST',{name:demo?'招聘准备演示（合成）':name,as_of:asOf,demo});setPlan(p);setTab(demo?'requests':'organization');setActive(p.requests[0]?.id||'');setJdDirty(false);setNewOpen(false);setFile(null);setPreview(null);await reloadList();};
  const demand=plan?.requests.find(r=>r.id===active);
  const exportFile=()=>void run(async()=>{
    if(!confirm(`已校准 ${plan!.summary.ready} 项，待补齐 ${plan!.summary.blocked} 项，待确认 ${plan!.summary.pending} 项。将导出全部状态和问题，作为内部核对资料，继续？`))return;
    const response=await fetch(`/api/hiring/plans/${plan!.id}/export`);if(!response.ok)throw new Error((await response.json()).detail);
    const url=URL.createObjectURL(await response.blob());const a=document.createElement('a');a.href=url;a.download='招聘准备包.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);setNotice('已导出招聘清单、编制核对、JD 依据、原文和处理记录。');
  });
  const exportHandoff=()=>void run(async()=>{
    if(!plan||!demand)return;
    if(!confirm('导出所选岗位的 JD 原文、版本、摘录依据与本机核对说明。请检查文本不含人员敏感资料；导入成长助手后仍需 HR 确认，不会自动建立员工或目标。继续？'))return;
    const response=await fetch(`/api/hiring/plans/${plan.id}/requests/${demand.id}/handoff`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:plan.revision})});
    if(!response.ok)throw new Error((await response.json()).detail);
    const url=URL.createObjectURL(await response.blob());const a=document.createElement('a');a.href=url;a.download='hr-job-handoff.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    setNotice('岗位交接包已导出。到成长助手打开已保存的计划，点击“导入岗位交接包”，核对预览后确认。');
  });
  return <div className="app hiring">
    <aside className="sidebar"><div className="brand"><div className="brand-icon"><Layers3 size={23}/></div><div>归一<span>招聘需求校准台</span></div></div>
      <button className="primary full new-task" disabled={busy} onClick={()=>setNewOpen(true)}><Plus size={17}/>新建招聘批次</button>
      <button className="full" disabled={busy} onClick={()=>void run(()=>create(true))}>体验合成案例</button>
      <div className="nav-label hiring-nav">最近招聘批次</div><div className="task-list">{plans.map(p=><button key={p.id} className={`task-link ${plan?.id===p.id?'active':''}`} disabled={busy} onClick={()=>void run(()=>choose(p.id))}><FileText size={17}/><div><strong>{p.name}</strong><small>{p.summary.total} 项需求 · {p.summary.ready} 项已校准</small></div></button>)}</div>
      <div className="sidebar-footer"><button className="text-button" onClick={()=>{if(leaveDraft())location.hash='';}}><ArrowLeft size={14}/>返回招聘名单整理</button><small>本机保存 · 内部资料核对</small></div>
    </aside>
    <main><header className="topbar"><span>招聘准备 <span className="slash">/</span> 组织 · 编制 · 岗位要求</span><span className="local-badge">归一 0.3</span></header>
      {error&&<div role="alert" className="message error">{error}<button onClick={()=>setError('')} aria-label="关闭错误"><X size={16}/></button></div>}{notice&&<div role="status" className="message success">{notice}</div>}{busy&&<div className="working" role="status">正在处理，请稍候…</div>}
      {!plan?<section className="welcome hiring-welcome"><div className="eyebrow">让每一次招聘，都有明确依据</div><h1>把招聘需求讲清楚，<br/>再开始招人。</h1><p>部门有几个空缺？两张申请是否重复占用编制？<br/>用人经理补充的岗位要求，到底采用哪一版？</p>
        <div className="actions"><button className="primary" disabled={busy} onClick={()=>void run(()=>create(true))}>用一个合成案例走完整流程<ArrowRight size={17}/></button><button onClick={()=>setNewOpen(true)}>导入自己的资料</button></div>
        <div className="welcome-flow">{[['01','组织与编制','核对来源与人数'],['02','招聘需求','按岗位合并计算需求'],['03','JD 与依据','选择版本，核对原文'],['04','招聘准备包','带结论和问题一起交付']].map(([n,title,text])=><div key={n}><span>{n}</span><h3>{title}</h3><p>{text}</p></div>)}</div>
        <div className="sample-box"><GitBranch size={25}/><div><strong>围绕招聘前的反复确认，串起一条工作流</strong><p>借鉴 Frappe HR 的编制模型、Horilla 的流程思路，使用 d3-org-chart 展示组织。以合成数据验证；真实业务效果仍需 HR 试用。</p><div className="sample-links"><a href="/api/hiring/template" download>下载空白导入模板</a><a href="/api/hiring/template?example=true" download>下载三表合成样例</a></div></div></div>
      </section>:<div className="workspace">
        <div className="page-title"><div><div className="eyebrow">招聘准备 / 数据日期 {plan.as_of}{plan.demo?' / 合成演示':''}</div><h1>{plan.name}</h1><p>已校准表示资料已由本机使用者核对，不等同于公司审批通过。</p></div><div className="actions"><button disabled={busy||jdDirty} onClick={()=>void run(async()=>{setPlan(await api(`/plans/${plan.id}`));await reloadList();})}><RefreshCw size={15}/>刷新</button><button disabled={busy||jdDirty||!history.some(h=>!h.undone)} onClick={()=>void run(()=>apply('/undo','POST'))}><Undo2 size={15}/>撤销</button><button className="primary" disabled={busy||jdDirty||!plan.imported} onClick={exportFile}><Download size={15}/>导出招聘准备包</button></div></div>
        <div className="actions"><button disabled={busy||jdDirty||!demand||demand.status!=='已校准'} onClick={exportHandoff}><Download size={15}/>导出所选岗位交接包</button><span className="muted">当前需求：{demand?.id||'未选择'}；先校准，再交接到新人培养。</span></div>
        <div className="stats">{[['有效需求人数',plan.summary.requested,'按岗位合计核对'],['待补齐',plan.summary.blocked,'编制、负责人或 JD 有缺项'],['待确认',plan.summary.pending,'条件齐备，等待人工核对'],['已校准',plan.summary.ready,'原文与结论可追溯']].map(([label,value,note])=><div key={label}><span>{label}</span><strong>{value}</strong><small>{note}</small></div>)}</div>
        <nav className="tabs">{[['organization','01','组织与编制'],['requests','02','需求与 JD'],['delivery','03','核对与交付']].map(([id,n,label])=><button className={tab===id?'active':''} key={id} disabled={busy} onClick={()=>{if(id!==tab&&leaveDraft()){setTab(id);setJdDirty(false);}}}><span>{n}</span>{label}</button>)}</nav>
        {tab==='organization'&&<>
          {!plan.imported?<section className="hiring-panel"><h2>导入一份招聘资料工作簿</h2><p className="muted">含“部门”“岗位编制”“招聘需求”三张表，第一行为模板表头；每张最多 500 条。原始值和来源行保留，错误修正后再导入。</p><div className="sample-links"><a href="/api/hiring/template" download>下载空白模板</a><a href="/api/hiring/template?example=true" download>下载合成样例</a></div>
            <label className="upload-zone"><Upload size={25}/><strong>{file?.name||'选择 XLSX 工作簿'}</strong><span>先预览检查，再确认导入</span><input type="file" aria-label="上传招聘资料" accept=".xlsx" disabled={busy} onChange={e=>{setFile(e.target.files?.[0]||null);setPreview(null);}}/></label>
            <button disabled={busy||!file} onClick={()=>void run(async()=>{const f=new FormData();f.append('file',file!);setPreview(await api(`/plans/${plan.id}/import?revision=${plan.revision}`,'POST',f));})}>检查导入资料</button>
            {preview&&<div className="import-preview"><p>部门 {preview.counts.departments} 条 · 岗位 {preview.counts.positions} 条 · 需求 {preview.counts.requests} 条 · 跳过空行 {preview.skipped} 行</p>{preview.errors.length?<div className="message error"><div>{preview.errors.map((e,i)=><p key={i}>{e}</p>)}</div></div>:<><div className="message success">结构与关联检查通过。编制是否充足、JD 是否完整会在导入后继续核查。</div><div className="table-wrap"><table><thead><tr><th>需求编号</th><th>岗位编号</th><th>人数</th><th>用人负责人</th></tr></thead><tbody>{preview.data.requests.slice(0,10).map(r=><tr key={r.id}><td>{r.id}</td><td>{r.position_id}</td><td>{r.count}</td><td>{r.owner||'待补齐'}</td></tr>)}</tbody></table></div></>}
              <button className="primary" disabled={busy||preview.errors.length>0} onClick={()=>void run(async()=>{const f=new FormData();f.append('file',file!);const p=await api<Plan>(`/plans/${plan.id}/import?revision=${plan.revision}&apply=true`,'POST',f);setPlan(p);setActive(p.requests[0]?.id||'');setPreview(null);await reloadList();})}>确认导入本批次</button></div>}
          </section>:<><div className="section-heading"><div><h2>部门与岗位分布</h2><p>人数为所导入岗位的汇总；同名岗位按编号分别核算。</p></div><span className="pill">{plan.departments.length} 个部门 · {plan.positions.length} 个岗位</span></div><Suspense fallback={<p>正在加载组织图…</p>}><OrganizationChart departments={plan.departments} positions={plan.positions}/></Suspense>
            <div className="section-heading"><div><h2>编制核对表</h2><p>可用 = 核定 − 在岗 − 已占用待入职；剩余 = 可用 − 本批次未取消需求。</p></div></div><div className="message warning">“已占用待入职”填写本批次需求以外的既有承诺，避免重复计数。不同招聘批次的编制占用不联动。</div>
            <div className="table-wrap"><table><thead><tr>{['部门 / 岗位','核定','在岗','已占用待入职','可用','本批次需求','剩余','操作'].map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{plan.capacity.map(p=><tr key={p.id}><td>{p.department} / {p.title}<small className="block">{p.id}</small></td><td>{p.approved}</td><td>{p.current}</td><td>{p.inflight}</td><td>{p.available}</td><td>{p.requested}</td><td className={p.remaining<0?'error-text':''}>{p.remaining}</td><td><button onClick={()=>setEditPosition({id:p.id,department_id:p.department_id,title:p.title,approved:p.approved,current:p.current,inflight:p.inflight})}>核对编制</button></td></tr>)}</tbody></table></div></>}
        </>}
        {tab==='requests'&&<><div className="section-heading"><div><h2>逐项校准招聘需求</h2><p>每份需求绑定一个岗位编号和一版 JD。需要调整时保留修改记录。</p></div><button disabled={busy||!plan.imported||jdDirty} onClick={()=>{setNewDemand(true);setEditDemand({id:'',position_id:plan.positions[0]?.id||'',count:1,owner:'',reason:'',desired_date:''});}}><Plus size={15}/>新增需求</button></div>
          {!plan.imported?<div className="empty">请先在“组织与编制”导入资料。</div>:<div className="demand-layout"><div className="demand-list">{plan.requests.map(r=><button className={r.id===active?'active':''} disabled={busy} key={r.id} onClick={()=>{if(leaveDraft()){setActive(r.id);setJdDirty(false);}}}><div><strong>{r.title}</strong><span>{r.id} · {r.department} · {r.count} 人</span></div><i className={`status-chip ${r.status==='已校准'?'ready':''}`}>{r.status}</i></button>)}{!plan.requests.length&&<p className="muted">暂无需求，点击“新增需求”。</p>}</div>
            {demand&&<div className="demand-detail"><div className="hiring-panel"><div className="section-heading"><div><h2>{demand.title} · {demand.id}</h2><p>{demand.owner||'负责人待补齐'} · 期望到岗 {demand.desired_date||'待补齐'}</p></div><button disabled={busy||jdDirty} onClick={()=>{setNewDemand(false);setEditDemand({...requestData(demand),cancelled:demand.cancelled});}}>编辑需求</button></div><p>{demand.reason||'尚未填写招聘原因'}</p>
              {demand.cancelled?<div className="message warning">这份需求已取消，人数不计入本批次需求合计。可通过编辑需求恢复。</div>:<>{demand.problems.length>0&&<div className="check-items">{demand.problems.map(x=><p key={x}><span>待补齐</span>{x}</p>)}</div>}{demand.warnings.map(x=><div className="message warning" key={x}>{x}</div>)}{demand.confirmation_stale&&<div className="message warning">资料或编制已变化，之前的校准结论需要重新确认。</div>}{!demand.problems.length&&<div className="message success">基础条件已齐备，可前往“核对与交付”记录本次人工校准结论。</div>}</>}
            </div><JDEditor key={`${plan.id}-${demand.id}`} plan={plan} request={demand} busy={busy} run={run} apply={apply} onDirty={setJdDirty} inspect={setInspect}/></div>}
          </div>}
        </>}
        {tab==='delivery'&&<><div className="section-heading"><div><h2>招聘准备清单</h2><p>逐项核对编制、负责人、招聘原因与采用的 JD 版本，再记录校准结论。</p></div></div><div className="table-wrap"><table><thead><tr><th>需求</th><th>人数</th><th>状态</th><th>校准记录</th><th>操作</th></tr></thead><tbody>{plan.requests.map(r=><tr key={r.id}><td>{r.id} · {r.title}</td><td>{r.count}</td><td>{r.status}</td><td>{r.confirmation_valid?`${r.confirmation?.by}：${r.confirmation?.note}`:r.confirmation_stale?'原结论已失效':'尚未确认'}</td><td><button disabled={busy||r.status!=='待确认'} onClick={()=>setConfirmDemand(r)}>记录校准结论</button><button className="text-button" onClick={()=>{setActive(r.id);setTab('requests');}}>查看依据</button></td></tr>)}</tbody></table></div>
          <div className="section-heading"><div><h2>资料与结论的变更记录</h2><p>旧版本和撤销记录随招聘准备包导出。</p></div><button className="danger" disabled={busy} onClick={()=>void run(async()=>{if(!confirm('删除这个招聘批次及其原始资料、JD 与全部处理记录？不可撤销。'))return;await api(`/plans/${plan.id}?revision=${plan.revision}`,'DELETE');setPlan(null);await reloadList();})}>删除招聘批次</button></div><div className="history-list">{history.map(h=><div key={h.id} className={`history-item ${h.undone?'undone':''}`}><div className="history-dot"/><div><strong>{h.label}</strong><small>{new Date(h.at).toLocaleString('zh-CN')}</small></div><span>{h.undone?'已撤销':'已记录'}</span><button onClick={()=>setInspect(h.details)}>查看详情</button></div>)}{!history.length&&<p className="muted">尚未产生修改记录。</p>}</div>
        </>}
      </div>}
    </main>
    {newOpen&&<Dialog title="新建招聘批次" busy={busy} close={()=>setNewOpen(false)}><label className="field-label">批次名称<input aria-label="招聘批次名称" value={name} maxLength={100} onChange={e=>setName(e.target.value)}/></label><label className="field-label">编制数据日期<input aria-label="编制数据日期" type="date" value={asOf} onChange={e=>setAsOf(e.target.value)}/></label><p className="muted">同一份编制快照和相关需求放在同一批次。新快照请另建批次，批次间不自动累计人数。</p><div className="modal-actions"><button className="primary" disabled={busy||!name.trim()||!asOf} onClick={()=>void run(()=>create(false))}>创建招聘批次</button></div></Dialog>}
    {editDemand&&plan&&<DemandDialog initial={editDemand} positions={plan.positions} isNew={newDemand} busy={busy} close={()=>setEditDemand(null)} save={(data,cancelled)=>void run(async()=>{await apply(newDemand?'/requests':`/requests/${data.id}`,newDemand?'POST':'PUT',{data,cancelled});setActive(data.id);setEditDemand(null);})}/>}
    {editPosition&&<PositionDialog initial={editPosition} busy={busy} close={()=>setEditPosition(null)} save={data=>void run(async()=>{await apply(`/positions/${data.id}`,'PUT',{data});setEditPosition(null);})}/>}
    {confirmDemand&&<ConfirmationDialog request={confirmDemand} busy={busy} close={()=>setConfirmDemand(null)} save={(by,note)=>void run(async()=>{await apply(`/requests/${confirmDemand.id}/confirm`,'POST',{by,note});setConfirmDemand(null);})}/>}
    {inspect!==null&&<Dialog title="处理依据" busy={busy} close={()=>setInspect(null)} wide><pre className="json-view">{typeof inspect==='string'?inspect:JSON.stringify(inspect,null,2)}</pre></Dialog>}
  </div>;
}

function JDEditor({plan,request,busy,run,apply,onDirty,inspect}:{plan:Plan;request:Assessed;busy:boolean;run:(f:()=>Promise<void>)=>Promise<void>;apply:(p:string,m:string,b?:Record<string,unknown>)=>Promise<void>;onDirty:(v:boolean)=>void;inspect:(v:unknown)=>void}){
  const versions=plan.jds.filter(j=>j.request_id===request.id),jd=versions.find(j=>j.id===request.selected_jd);
  const[draft,setDraft]=useState<Evidence>(jd?.fields||{}),[changed,setChanged]=useState(false),[by,setBy]=useState(''),[consent,setConsent]=useState(false),[newOpen,setNewOpen]=useState(false),[mode,setMode]=useState('本地标题规则提取，未调用模型');
  const signature=JSON.stringify([jd?.id,jd?.fields,jd?.confirmed_at]);
  useEffect(()=>{setDraft(jd?.fields||{});setChanged(false);setConsent(false);setMode('已保存的字段与原文依据');onDirty(false);},[signature]);
  const update=(v:Evidence)=>{setDraft(v);setChanged(true);onDirty(true);};
  return <section className="hiring-panel jd-panel"><div className="section-heading"><div><h2>岗位说明书与原文依据</h2><p>保存原文为新版本，摘录字段，最后人工核对。</p></div><button disabled={busy||changed} onClick={()=>setNewOpen(true)}><Plus size={15}/>保存 JD 新版本</button></div>
    {jd?<><div className="actions"><label className="inline-label">采用版本<select aria-label="采用JD版本" value={jd.id} disabled={busy||changed} onChange={e=>void run(()=>apply(`/jds/${e.target.value}/select`,'POST'))}>{versions.map(v=><option key={v.id} value={v.id}>{v.name}{v.confirmed_by?' · 已核对':' · 待核对'}</option>)}</select></label><button disabled={busy} onClick={()=>void run(async()=>{const diff=await api<{diff:string}>(`/plans/${plan.id}/jds/${jd.id}/diff`);inspect(diff.diff||'与上一版本没有文本差异。');})}>与上一版比较</button><span className={`pill ${jd.confirmed_by&&!changed?'done':''}`}>{jd.confirmed_by&&!changed?`已核对 · ${jd.confirmed_by}`:'待人工核对'}</span></div>
      <div className="jd-columns"><div><h3>保存的原文（只读）</h3><pre className="jd-original">{jd.text}</pre></div><div><h3>标准字段</h3><p className="muted">{mode}。手动修正请直接摘录原文；缺失内容请补充原文并保存新版本。</p>{Object.entries(fields).map(([key,label])=><label className="field-label" key={key}>{label}<textarea aria-label={`JD${label}`} rows={key==='title'||key==='location'?2:4} value={draft[key]?.value||''} onChange={e=>{const next={...draft};if(e.target.value)next[key]={value:e.target.value,quote:e.target.value};else delete next[key];update(next);}}/>{draft[key]&&<small className="evidence">原文依据：{draft[key].quote}</small>}</label>)}</div></div>
      <div className="ai-boundary"><div className="actions"><button disabled={busy} onClick={()=>void run(async()=>{const result=await api<{fields:Evidence;message:string}>(`/plans/${plan.id}/jds/${jd.id}/extract`,'POST',{mode:'local'});update(result.fields);setMode(result.message);})}>重新按标题提取</button><button disabled={busy||!consent} onClick={()=>void run(async()=>{const result=await api<{fields:Evidence;message:string}>(`/plans/${plan.id}/jds/${jd.id}/extract`,'POST',{mode:'live',consent});update(result.fields);setMode(result.message);})}>申请真实 AI 提取</button></div><label className="check-label"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/>允许把这份 JD 全文发送给本机配置的模型服务</label><p className="muted">不会发送编制表或招聘名单。无密钥或调用失败时，仍可手动摘录并完成核对。</p></div>
      <div className="defaults"><label>本机核对人<input aria-label="JD核对人" value={by} maxLength={100} onChange={e=>setBy(e.target.value)}/></label><button className="primary" disabled={busy||!by.trim()} onClick={()=>void run(async()=>{await apply(`/jds/${jd.id}/fields`,'PUT',{fields:draft,by});setChanged(false);onDirty(false);})}><Check size={15}/>确认字段与原文一致</button></div>
    </>:<div className="empty small"><FileText size={28}/><p>还没有岗位说明书。保存一版原文后开始核对。</p></div>}
    {newOpen&&<NewJDDialog busy={busy} close={()=>setNewOpen(false)} save={(name,text)=>void run(async()=>{await apply(`/requests/${request.id}/jds`,'POST',{name,text});setNewOpen(false);})}/>}
  </section>;
}

function Dialog({title,children,close,busy,wide=false}:{title:string;children:React.ReactNode;close:()=>void;busy:boolean;wide?:boolean}){
  const ref=useRef<HTMLElement>(null);
  useEffect(()=>{const previous=document.activeElement as HTMLElement|null;const root=ref.current!;root.focus();const listener=(e:KeyboardEvent)=>{if(e.key!=='Tab')return;const all=document.querySelectorAll('[role="dialog"]');if(all[all.length-1]!==root)return;const nodes=Array.from(root.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),textarea:not(:disabled),select:not(:disabled),a[href]')).filter(n=>n.getClientRects().length);const first=nodes[0],last=nodes[nodes.length-1];if(!first){e.preventDefault();return;}if(e.shiftKey&&(document.activeElement===first||document.activeElement===root)){e.preventDefault();last.focus();}else if(!e.shiftKey&&(document.activeElement===last||document.activeElement===root)){e.preventDefault();first.focus();}};document.addEventListener('keydown',listener);return()=>{document.removeEventListener('keydown',listener);if(previous?.isConnected)previous.focus();};},[]);
  return <div className="overlay"><section ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className={`modal ${wide?'wide':''}`}><div className="modal-title"><h2>{title}</h2><button disabled={busy} aria-label={`关闭${title}`} onClick={close}><X size={20}/></button></div>{children}</section></div>;
}
function DemandDialog({initial,positions,isNew,busy,close,save}:{initial:Demand;positions:Position[];isNew:boolean;busy:boolean;close:()=>void;save:(d:Demand,c:boolean)=>void}){
  const[data,setData]=useState(requestData(initial)),[cancelled,setCancelled]=useState(!!initial.cancelled);
  const discard=()=>{if(JSON.stringify(data)!==JSON.stringify(requestData(initial))||cancelled!==!!initial.cancelled){if(!confirm('放弃未保存的需求修改？'))return;}close();};
  return <Dialog title={isNew?'新增招聘需求':'编辑招聘需求'} busy={busy} close={discard}><div className="edit-grid"><label className="field-label">需求编号<input aria-label="需求编号" disabled={!isNew} value={data.id} onChange={e=>setData({...data,id:e.target.value})}/></label><label className="field-label">岗位<select aria-label="需求岗位" value={data.position_id} onChange={e=>setData({...data,position_id:e.target.value})}>{positions.map(p=><option value={p.id} key={p.id}>{p.id} · {p.title}</option>)}</select></label><label className="field-label">需求人数<input aria-label="需求人数" type="number" min={1} max={100000} value={data.count} onChange={e=>setData({...data,count:Number(e.target.value)})}/></label><label className="field-label">用人负责人<input aria-label="用人负责人" value={data.owner} maxLength={100} onChange={e=>setData({...data,owner:e.target.value})}/></label><label className="field-label">期望到岗日期<input aria-label="期望到岗日期" type="date" value={data.desired_date} onChange={e=>setData({...data,desired_date:e.target.value})}/></label></div><label className="field-label">招聘原因<textarea aria-label="招聘原因" value={data.reason} rows={3} maxLength={2000} onChange={e=>setData({...data,reason:e.target.value})}/></label><label className="check-label"><input aria-label="取消这份需求" type="checkbox" checked={cancelled} onChange={e=>setCancelled(e.target.checked)}/>取消这份需求，保留记录并释放本批次需求人数</label><div className="modal-actions"><button disabled={busy} onClick={discard}>返回</button><button className="primary" disabled={busy||!data.id.trim()||!data.position_id||data.count<1} onClick={()=>save(data,cancelled)}>保存需求</button></div></Dialog>;
}
function PositionDialog({initial,busy,close,save}:{initial:Position;busy:boolean;close:()=>void;save:(p:Position)=>void}){
  const[data,setData]=useState(initial);
  const discard=()=>{if(JSON.stringify(data)!==JSON.stringify(initial)&&!confirm('放弃未保存的编制修改？'))return;close();};
  return <Dialog title="核对岗位编制" busy={busy} close={discard}><p>{data.id} · {data.title}</p><p className="muted">录入经核实的编制快照，系统不会替你批准扩编。修改会使受影响需求的校准结论失效。</p>{(['approved','current','inflight'] as const).map((key,i)=><label className="field-label" key={key}>{['核定编制','在岗人数','已占用待入职人数'][i]}<input aria-label={['核定编制','在岗人数','已占用待入职人数'][i]} type="number" min={0} max={100000} value={data[key]} onChange={e=>setData({...data,[key]:Number(e.target.value)})}/></label>)}<div className="modal-actions"><button className="primary" disabled={busy||[data.approved,data.current,data.inflight].some(n=>!Number.isInteger(n)||n<0)} onClick={()=>save(data)}>保存核对值</button></div></Dialog>;
}
function NewJDDialog({busy,close,save}:{busy:boolean;close:()=>void;save:(name:string,text:string)=>void}){
  const[name,setName]=useState('业务确认版'),[text,setText]=useState('');
  const discard=()=>{if(text&&!confirm('放弃尚未保存的 JD 原文？'))return;close();};
  return <Dialog title="保存 JD 新版本" busy={busy} close={discard} wide><label className="field-label">版本名称<input aria-label="JD版本名称" value={name} maxLength={100} onChange={e=>setName(e.target.value)}/></label><label className="field-label">岗位说明书原文<textarea aria-label="JD原文" rows={12} maxLength={12000} value={text} onChange={e=>setText(e.target.value)} placeholder={'岗位名称：数据分析师\n工作职责：……\n任职要求：……\n工作地点：……'}/></label><p className="muted">直接粘贴岗位文本，最多 12,000 字。保存只在本机进行；四个明确标题可本地提取，其他格式可手动摘录或申请 AI 提取。</p><div className="modal-actions"><button className="primary" disabled={busy||!name.trim()||!text.trim()} onClick={()=>save(name,text)}>保存原文与版本</button></div></Dialog>;
}
function ConfirmationDialog({request,busy,close,save}:{request:Assessed;busy:boolean;close:()=>void;save:(by:string,note:string)=>void}){
  const[by,setBy]=useState(''),[note,setNote]=useState(''),[checked,setChecked]=useState(false);
  return <Dialog title="记录招聘校准结论" busy={busy} close={close}><p>{request.id} · {request.title} · {request.count} 人</p><label className="field-label">本机确认人<input aria-label="校准确认人" value={by} maxLength={100} onChange={e=>setBy(e.target.value)}/></label><label className="field-label">核对说明<textarea aria-label="校准说明" rows={3} value={note} maxLength={1000} onChange={e=>setNote(e.target.value)}/></label><label className="check-label"><input type="checkbox" checked={checked} onChange={e=>setChecked(e.target.checked)}/>我已核对编制口径、负责人和本次采用的 JD 版本</label><p className="muted">这是本机资料校准记录，不会代替企业审批，也不会对外发布岗位。</p><div className="modal-actions"><button className="primary" disabled={busy||!by.trim()||!note.trim()||!checked} onClick={()=>save(by,note)}>确认资料已校准</button></div></Dialog>;
}
