import React, { lazy, Suspense, useEffect, useState, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowRight, Check, ChevronLeft, ChevronRight, Download, FileSpreadsheet, FolderClock, Layers3, ListChecks, Plus, Search, Settings2, Sparkles, Undo2, Upload, X } from 'lucide-react';
import './style.css';

type Values = Record<string, string>;
type Origin = { source_id: string; file: string; sheet: string; row: number };
type Row = { id: string; values: Values; origins: Origin[] };
type Source = { id: string; name: string; sheets: string[]; sheet: string; header_row: number; encoding: string; headers: string[]; count: number; skipped: number; mapping: Values; defaults: Values; confirmed: boolean; parse_error: string; profiles: { column: string; type: string; empty: number }[]; preview: { row: number; values: Values }[] };
type Task = { id: string; name: string; sources: Source[]; raw_count: number; record_count: number; issue_count: number; reviewed_count: number; cleaned: boolean; dirty: boolean; rules: Record<string, Values>; updated_at: string };
type Issue = { id: string; type: string; field: string; message: string; records: string[]; review?: {note:string;at:string} | null };
type Template = { id: string; name: string; headers: string[]; mapping: Values };
type History = { id: number; at: string; label: string; undone: number; detail_count: number };

async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const form = body instanceof FormData;
  const res = await fetch('/api' + path, { method, headers: body && !form ? { 'Content-Type': 'application/json' } : {}, body: body ? form ? body : JSON.stringify(body) : undefined });
  if (!res.ok) {
    const error = await res.json().catch(() => ({ detail: '服务暂时不可用，请检查本机服务。' }));
    throw new Error(typeof error.detail === 'string' ? error.detail : '输入格式有误，请检查必填项。');
  }
  return res.json();
}

function App() {
  const [fields, setFields] = useState<Values>({});
  const [aiReady, setAiReady] = useState(false);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [task, setTask] = useState<Task | null>(null);
  const [tab, setTab] = useState('import');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [filterIds, setFilterIds] = useState('');
  const [issues, setIssues] = useState<Issue[]>([]);
  const [issueCounts, setIssueCounts] = useState<Record<string, number>>({});
  const [issueTotal, setIssueTotal] = useState(0);
  const [issuePage, setIssuePage] = useState(1);
  const [kind, setKind] = useState('');
  const [issueStatus, setIssueStatus] = useState('pending');
  const [reviewIssue, setReviewIssue] = useState<Issue | null>(null);
  const [history, setHistory] = useState<History[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [selected, setSelected] = useState<Row[]>([]);
  const [edit, setEdit] = useState<Row | null>(null);
  const editInitial = useRef('');
  const editDirty = !!edit && JSON.stringify(edit.values) !== editInitial.current;
  const closeEdit = () => { if (!busy && (!editDirty || confirm('修正尚未保存，确定放弃本次修改？'))) setEdit(null); };
  const [merge, setMerge] = useState(false);
  const [preview, setPreview] = useState<{ record_count: number; change_count: number; issue_count: number; changes: { record: string; field: string; before: string; after: string; reason: string }[] } | null>(null);
  const [inspect, setInspect] = useState<{ title: string; value: unknown } | null>(null);
  const [ruleOpen, setRuleOpen] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  const [newName, setNewName] = useState('招聘名单整理');
  const [samples, setSamples] = useState<{ name: string; url: string }[]>([]);
  const [unsaved, setUnsaved] = useState<Record<string, boolean>>({});
  const hasUnsaved = Object.values(unsaved).some(Boolean);
  useEffect(() => {
    if (!hasUnsaved && !editDirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasUnsaved, editDirty]);

  const run = async (work: () => Promise<void>) => { setBusy(true); setError(''); setNotice(''); try { await work(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); } };
  const reload = async (id?: string) => {
    const list = await api<Task[]>('/tasks'); setTasks(list);
    if (id) setTask(await api<Task>('/tasks/' + id));
  };
  useEffect(() => { void run(async () => { const meta = await api<{ fields: Values; ai_configured: boolean }>('/meta'); setFields(meta.fields); setAiReady(meta.ai_configured); await reload(); setSamples(await api('/samples')); setTemplates(await api('/templates')); }); }, []);
  useEffect(() => {
    if (!task) return;
    let current = true;
    const base = '/tasks/' + task.id;
    Promise.all([
      api<{ items: Row[]; total: number }>(`${base}/records?page=${page}&search=${encodeURIComponent(search)}&ids=${encodeURIComponent(filterIds)}`),
      api<{ items: Issue[]; total: number; counts: Record<string, number>; page: number }>(`${base}/issues?status=${issueStatus}&page=${issuePage}&kind=${encodeURIComponent(kind)}`),
      api<History[]>(base + '/history'),
    ]).then(([r, i, h]) => { if (current) { setRows(r.items); setTotal(r.total); setIssues(i.items); setIssueTotal(i.total); setIssuePage(i.page); setIssueCounts(i.counts); setHistory(h); } }).catch(e => { if (current) setError(e.message); });
    return () => { current = false; };
  }, [task, page, search, filterIds, kind, issuePage, issueStatus]);

  const chooseTask = (t: Task, skipCheck=false) => { if(!skipCheck && hasUnsaved && !confirm('有未确认的字段映射，切换任务会放弃这些草稿。继续？'))return; setUnsaved({});setTask(t); setTab(t.cleaned ? 'review' : 'import'); setPage(1); setIssuePage(1); setSearch(''); setKind(''); setIssueStatus('pending'); setFilterIds(''); setSelected([]); setError(''); setNotice(''); };
  const mutate = async (path: string, method: string, body?: unknown) => { const updated = await api<Task>(`/tasks/${task!.id}${path}`, method, body); setTask(updated); setSelected([]); await reload(updated.id); };
  const exportFile = () => void run(async () => {
    if (!confirm(`将导出标准名单和 ${task!.issue_count} 项未解决问题。未解决记录仍会保留，是否继续？`)) return;
    const res = await fetch(`/api/tasks/${task!.id}/export`);
    if (!res.ok) throw new Error((await res.json()).detail);
    const url = URL.createObjectURL(await res.blob()); const anchor = document.createElement('a'); anchor.href = url; anchor.download = '招聘名单-标准化结果.xlsx'; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); setNotice('已导出：标准名单、未解决问题、处理记录与原始来源。');
  });

  return <div className="app">
    <aside className="sidebar">
      <div className="brand"><div className="brand-icon"><Layers3 size={23} /></div><div>归一<span>HR 数据工作台</span></div></div>
      <button className="primary full new-task" onClick={() => setNewOpen(true)} disabled={busy}><Plus size={17} />新建整理任务</button>
      <div className="nav-label"><FolderClock size={15} />最近任务<span>{tasks.length}</span></div>
      <div className="task-list">{tasks.map(t => <button key={t.id} className={`task-link ${task?.id === t.id ? 'active' : ''}`} onClick={() => chooseTask(t)} disabled={busy}><FileSpreadsheet size={17}/><div><strong>{t.name}</strong><small>{t.raw_count} 条原始记录 · {new Date(t.updated_at).toLocaleDateString('zh-CN')}</small></div></button>)}{!tasks.length && <p className="side-empty">任务会保存在这台电脑上，<br/>下次打开可以继续整理。</p>}</div>
      <div className="sidebar-footer"><button onClick={()=>{if(!hasUnsaved || confirm('有未确认的映射草稿，离开会放弃草稿。继续？'))location.hash='/hiring';}}>进入招聘需求校准台 →</button><small>本机保存 · 名单 AI 仅接收列名和类型</small></div>
    </aside>
    <main>
      <header className="topbar"><span>工作区 <span className="slash">/</span> 招聘数据整理</span><span className="local-badge">LOCAL WORKSPACE</span></header>
      {error && <div className="message error" role="alert">{error}<button aria-label="关闭错误" onClick={() => setError('')}><X size={16}/></button></div>}
      {notice && <div className="message success" role="status">{notice}</div>}
      {busy && <div className="working" role="status">正在处理，请稍候…</div>}
      {!task ? <section className="welcome">
        <div className="eyebrow">从杂乱表格，到清晰名单</div><h1>让每一条招聘数据<br/>都有据可查。</h1><p>统一不同来源的字段，找出缺失与重复。<br/>每一次修改都保留记录，每一个判断都由你确认。</p>
        <button className="primary" onClick={() => setNewOpen(true)}><Plus size={18}/>开始整理第一份名单<ArrowRight size={17}/></button>
        <div className="welcome-flow">{[['01','导入名单','Excel / CSV'],['02','统一字段','AI 建议 · 人工确认'],['03','核查问题','原值对照 · 可撤销'],['04','导出结果','标准名单 · 完整来源']].map(([n,a,b]) => <div key={n}><span>{n}</span><h3>{a}</h3><p>{b}</p></div>)}</div>
        <div className="sample-box"><FileSpreadsheet size={23}/><div><strong>先用合成样例体验</strong><p>三个来源，共 300 条合成记录。包含重名、日期不明与信息冲突。</p><div className="sample-links">{samples.filter(s => !s.name.includes('10000') && !s.name.includes('expected')).map(s => <a key={s.name} href={s.url} download>{s.name}</a>)}</div></div></div>
      </section> : <div className="workspace">
        <div className="page-title"><div><div className="eyebrow">招聘名单 / 整理任务</div><h1>{task.name}</h1><p>原始数据始终保留。请核查建议后再确认处理。</p></div><div className="actions"><button disabled={busy || hasUnsaved || !history.some(h => !h.undone)} onClick={() => void run(async () => { await mutate('/undo', 'POST'); setNotice('已撤销最近一次操作，可在处理记录中查看。'); })}><Undo2 size={16}/>撤销上一步</button><button className="primary" disabled={busy || hasUnsaved || !task.cleaned || task.dirty} onClick={exportFile}><Download size={16}/>导出结果</button></div></div>
        <div className="stats">{[['来源文件',String(task.sources.length),'最多 5 份'],['原始记录',task.raw_count.toLocaleString(),'完整保留来源'],['标准申请',task.record_count.toLocaleString(),task.cleaned ? '同人多岗位独立保留':'清洗后生成'],['待核查项',task.issue_count.toLocaleString(),'不自动删除问题记录']].map(([a,b,c],i) => <div key={a} className={i===3 && task.issue_count ? 'stat-warn':''}><span>{a}</span><strong>{b}</strong><small>{c}</small></div>)}</div>
        <nav className="tabs">{[['import','01','导入与映射'],['review','02','核查与修正'],['history','03','处理记录']].map(([id,n,label]) => <button key={id} className={tab===id?'active':''} onClick={()=>{if(id===tab)return;if(hasUnsaved&&!confirm('有未确认的映射草稿，离开此页会放弃草稿。继续？'))return;setUnsaved({});setTab(id);}}><span>{n}</span>{label}{id==='review' && task.issue_count>0 && <i>{task.issue_count}</i>}</button>)}</nav>
        {task.cleaned && task.dirty && <div className="message warning">来源或规则已改变。下面保留的是上次清洗结果；请重新预览并清洗后继续修正或导出。</div>}
        {tab==='import' && <>
          <div className="section-heading"><div><h2>导入招聘名单</h2><p>支持 XLSX、CSV · 每份不超过 10 MB · 合计不超过 10,000 条</p></div><button onClick={()=>setRuleOpen(true)}><Settings2 size={16}/>标准化词典</button></div>
          <label className={`upload-zone ${busy ? 'disabled':''}`}><Upload size={28}/><strong>点击选择名单文件</strong><span>不同来源分别导入，保留原始列和工作表信息</span><input aria-label="上传名单" type="file" accept=".xlsx,.csv" multiple disabled={busy || task.sources.length>=5} onChange={e=>{const files=Array.from(e.target.files||[]);e.target.value=''; void run(async()=>{let completed=0;try{for(const file of files){const form=new FormData();form.append('file',file); await api(`/tasks/${task.id}/files`,'POST',form);completed++;}}finally{await reload(task.id);}setNotice(`已导入 ${completed} 份名单，请检查数据区域并确认映射。`);});}}/></label>
          {task.sources.map(s=><SourceCard key={`${task.id}-${s.id}`} source={s} fields={fields} templates={templates} busy={busy} aiReady={aiReady} run={run} mutate={mutate} taskId={task.id} onTemplates={async()=>setTemplates(await api('/templates'))} inspect={setInspect} onDirty={dirty=>setUnsaved(prev=>({...prev,[s.id]:dirty}))}/>)}
          <div className="clean-footer"><div><strong>{task.sources.filter(s=>s.confirmed && !unsaved[s.id]).length} / {task.sources.length} 份映射已确认</strong><p>{hasUnsaved?'存在尚未确认的映射草稿，请逐份确认。':'先查看处理预览，再执行清洗。已有修改会保存为可撤销版本。'}</p></div><button className="primary" disabled={busy || hasUnsaved || !task.sources.length || task.sources.some(s=>!s.confirmed)} onClick={()=>void run(async()=>setPreview(await api(`/tasks/${task.id}/preview`,'POST')))}>预览清洗结果<ArrowRight size={16}/></button></div>
        </>}
        {tab==='review' && <>
          {!task.cleaned ? <div className="empty"><ListChecks size={35}/><h2>先完成导入与字段映射</h2><p>执行清洗后，在这里逐项核查数据。</p><button onClick={()=>setTab('import')}>返回导入</button></div> : <>
            <div className="section-heading"><div><h2>{issueStatus==='pending'?'待核查问题':'已核查并保留'}</h2><p>确认保留时记录理由；相关记录变更后会要求重新核查。</p></div><div className="actions"><select aria-label="核查状态" value={issueStatus} onChange={e=>{setIssueStatus(e.target.value);setKind('');setIssuePage(1);}}><option value="pending">待核查（{task.issue_count}）</option><option value="reviewed">已核查并保留（{task.reviewed_count||0}）</option></select><select aria-label="问题类型" value={kind} onChange={e=>{setKind(e.target.value);setIssuePage(1);}}><option value="">全部类型</option>{kind && !(kind in issueCounts) && <option value={kind}>{kind}（0）</option>}{Object.entries(issueCounts).map(([k,n])=><option key={k} value={k}>{k}（{n}）</option>)}</select></div></div>
            <div className="issue-list">{issues.map(i=><div className="issue" key={i.id}><span className="issue-tag">{i.type}</span><div><strong>{i.message}</strong><small>{i.records.length} 条相关记录 · {fields[i.field]}</small>{i.review && <p className="review-note">核查理由：{i.review.note}</p>}</div><button onClick={()=>{setFilterIds(i.records.join(','));setPage(1);setSearch('');setSelected([]);document.getElementById('records')?.scrollIntoView({behavior:'smooth'});}}>查看记录<ArrowRight size={14}/></button>{i.review ? <button disabled={busy || task.dirty} onClick={()=>void run(()=>mutate(`/issues/${i.id}/review`,'DELETE'))}>重新核查</button> : <button disabled={busy || task.dirty} onClick={()=>setReviewIssue(i)}>核查并保留</button>}</div>)}{!issues.length && <div className="empty small"><Check size={22}/>当前筛选下没有待核查项。</div>}</div>
            <Pager page={issuePage} total={issueTotal} onChange={setIssuePage}/>
            <div id="records" className="section-heading"><div><h2>标准申请名单</h2><p>点击“修正与来源”查看原始行，或勾选同次申请进行合并。</p></div><div className="actions"><button disabled={busy || selected.length<2 || task.dirty} onClick={()=>setMerge(true)}>合并所选（{selected.length}）</button>{filterIds && <button onClick={()=>{setFilterIds('');setPage(1);}}>清除问题筛选</button>}<div className="search"><Search size={16}/><input aria-label="搜索名单" placeholder="搜索姓名、岗位或联系方式" value={search} onChange={e=>{setSearch(e.target.value);setPage(1);}}/></div></div></div>
            <div className="table-wrap"><table><thead><tr><th>选择</th>{Object.entries(fields).map(([k,v])=><th key={k}>{v}</th>)}<th className="sticky-right">操作</th></tr></thead><tbody>{rows.map(r=><tr key={r.id}><td><input type="checkbox" aria-label={`选择 ${r.id}`} checked={selected.some(s=>s.id===r.id)} onChange={e=>setSelected(e.target.checked ? [...selected,r] : selected.filter(s=>s.id!==r.id))}/></td>{Object.keys(fields).map(k=><td key={k} title={r.values[k]}>{r.values[k] || <span className="missing">—</span>}</td>)}<td className="sticky-right"><button className="text-button" onClick={()=>{editInitial.current=JSON.stringify(r.values);setEdit(structuredClone(r));}}>修正与来源</button></td></tr>)}</tbody></table>{!rows.length && <div className="empty small">没有匹配记录。</div>}</div><Pager page={page} total={total} onChange={setPage}/>
          </>}
        </>}
        {tab==='history' && <><div className="section-heading"><div><h2>每一步都有记录</h2><p>修改前后的值、合并来源和撤销状态会随结果一同导出。</p></div><button disabled={busy} onClick={()=>void run(async()=>setInspect({title:'AI 建议与采纳记录（不代表数据正确率）',value:await api(`/tasks/${task.id}/ai-history`)}))}>查看 AI 建议记录</button><button className="danger" disabled={busy} onClick={()=>void run(async()=>{if(!confirm('删除整个任务及其上传文件、处理结果和历史？此操作不可撤销。'))return;await api(`/tasks/${task.id}`,'DELETE');setTask(null);await reload();})}>删除任务</button></div><div className="history-list">{history.map(h=><div key={h.id} className={`history-item ${h.undone?'undone':''}`}><div className="history-dot"/><div><strong>{h.label}</strong><small>{new Date(h.at).toLocaleString('zh-CN')}{h.detail_count>0?` · ${h.detail_count} 项字段变更`:''}</small></div><span>{h.undone?'已撤销':'已记录'}</span><button onClick={()=>void run(async()=>setInspect({title:`${h.label} · 前 100 项变更`,value:await api(`/tasks/${task.id}/history/${h.id}`)}))}>查看详情</button></div>)}</div></>}
      </div>}
    </main>
    {newOpen && <Modal title="新建整理任务" onClose={()=>setNewOpen(false)}><label className="field-label">任务名称<input autoFocus aria-label="任务名称" value={newName} maxLength={100} onChange={e=>setNewName(e.target.value)}/></label><p className="muted">每个任务最多 5 份名单。样例与真实数据建议分开整理。</p><div className="modal-actions"><button onClick={()=>setNewOpen(false)}>取消</button><button className="primary" disabled={busy || !newName.trim()} onClick={()=>void run(async()=>{if(hasUnsaved && !confirm('有未确认的字段映射，新建任务会放弃这些草稿。继续？'))return;const t=await api<Task>('/tasks','POST',{name:newName});chooseTask(t,true);await reload(t.id);setNewOpen(false);})}>创建任务</button></div></Modal>}
    {preview && <Modal title="清洗预览" wide onClose={()=>setPreview(null)}><p>将生成 <b>{preview.record_count}</b> 条标准申请，应用 <b>{preview.change_count}</b> 项字段转换，产生 <b>{preview.issue_count}</b> 项待核查问题。</p>{task?.cleaned && <div className="message warning">重新清洗会替换现有人工修正和合并，旧版本可通过撤销恢复。</div>}<div className="table-wrap preview-table"><table><thead><tr><th>字段</th><th>原值</th><th>新值</th><th>原因</th></tr></thead><tbody>{preview.changes.map((c,i)=><tr key={i}><td>{fields[c.field]}</td><td>{c.before||'空'}</td><td>{c.after||'空'}</td><td>{c.reason}</td></tr>)}</tbody></table></div><p className="muted">展示前 100 项转换。完整变更保存在处理记录中。</p><div className="modal-actions"><button onClick={()=>setPreview(null)}>返回修改</button><button className="primary" disabled={busy} onClick={()=>void run(async()=>{await mutate('/clean','POST',{confirm_replace:!!task?.cleaned});setPreview(null);setTab('review');setPage(1);setIssuePage(1);setFilterIds('');})}>确认执行清洗</button></div></Modal>}
    {edit && <Modal title="修正记录与查看来源" wide onClose={closeEdit}><div className="edit-grid">{Object.entries(fields).map(([k,v])=><label key={k} className="field-label">{v}<input aria-label={`修正${v}`} value={edit.values[k]} onChange={e=>setEdit({...edit,values:{...edit.values,[k]:e.target.value}})}/></label>)}</div><h3>原始来源</h3>{edit.origins.map((o,i)=><div className="origin" key={i}><span>{o.file} / {o.sheet} / 第 {o.row} 行</span><button onClick={()=>void run(async()=>setInspect({title:'原始行（只读）',value:await api(`/tasks/${task!.id}/sources/${o.source_id}/rows?row=${o.row}`)}))}>查看原始行</button></div>)}<div className="modal-actions"><button onClick={closeEdit} disabled={busy}>取消</button><button className="primary" disabled={busy || task!.dirty} onClick={()=>void run(async()=>{await mutate(`/records/${edit.id}`,'PATCH',{values:edit.values});setEdit(null);})}>保存修正</button></div></Modal>}
    {reviewIssue && <ReviewModal issue={reviewIssue} busy={busy} onClose={()=>setReviewIssue(null)} onSave={note=>void run(async()=>{await mutate(`/issues/${reviewIssue.id}/review`,'PUT',{note});setReviewIssue(null);})}/>}
    {merge && <MergeModal selected={selected} fields={fields} busy={busy} onClose={()=>setMerge(false)} onSave={values=>void run(async()=>{await mutate('/merge','POST',{ids:selected.map(r=>r.id),values,confirmed_same_application:true});setMerge(false);setFilterIds('');setPage(1);})}/>}
    {ruleOpen && task && <RulesModal rules={task.rules} fields={fields} busy={busy} onClose={()=>setRuleOpen(false)} onSave={rules=>void run(async()=>{await mutate('/rules','PUT',{rules});setRuleOpen(false);})}/>}
    {inspect && <Modal title={inspect.title} wide onClose={()=>setInspect(null)}><pre className="json-view">{JSON.stringify(inspect.value,null,2)}</pre></Modal>}
  </div>;
}

function SourceCard({source:s,fields,templates,busy,aiReady,run,mutate,taskId,onTemplates,inspect,onDirty}:{source:Source;fields:Values;templates:Template[];busy:boolean;aiReady:boolean;run:(f:()=>Promise<void>)=>Promise<void>;mutate:(p:string,m:string,b?:unknown)=>Promise<void>;taskId:string;onTemplates:()=>Promise<void>;inspect:(x:{title:string;value:unknown})=>void;onDirty:(dirty:boolean)=>void}) {
  const [mapping,setMapping]=useState<Values>(s.mapping), [defaults,setDefaults]=useState<Values>(s.defaults);
  const [sheet,setSheet]=useState(s.sheet), [header,setHeader]=useState(s.header_row), [encoding,setEncoding]=useState(s.encoding);
  const [ai,setAi]=useState<{run_id:string;mode:string;suggestions:{column:string;field:string;reason:string}[]} | null>(null);
  const [changed,setChanged]=useState(false);
  const [aiRunId,setAiRunId]=useState<string | null>(null);
  useEffect(()=>{setMapping(s.mapping);setDefaults(s.defaults);setSheet(s.sheet);setHeader(s.header_row);setEncoding(s.encoding);setChanged(false);setAi(null);setAiRunId(null);},[JSON.stringify([s.mapping,s.defaults,s.sheet,s.header_row,s.encoding,s.confirmed])]);
  const areaChanged=sheet!==s.sheet || header!==s.header_row || encoding!==s.encoding;
  useEffect(()=>{onDirty(changed || areaChanged);},[changed,areaChanged]);
  const matching=templates.filter(t=>JSON.stringify([...t.headers].sort())===JSON.stringify([...s.headers].sort()));
  return <article className="source-card"><div className="source-top"><div className="source-title"><div className="file-icon"><FileSpreadsheet size={24}/></div><div><h3>{s.name}</h3><p>{s.count} 条记录 · 跳过 {s.skipped} 个空行</p></div></div><span className={`pill ${s.confirmed && !changed && !areaChanged?'done':''}`}>{s.confirmed && !changed && !areaChanged?'映射已确认':'待确认映射'}</span></div>
    <div className="source-options"><label>工作表<select aria-label={`${s.name} 工作表`} value={sheet} onChange={e=>setSheet(e.target.value)}>{s.sheets.map(n=><option key={n}>{n}</option>)}</select></label><label>表头行<input aria-label={`${s.name} 表头行`} type="number" min={1} max={50} value={header} onChange={e=>setHeader(Number(e.target.value))}/></label>{s.name.toLowerCase().endsWith('.csv') && <label>编码<select value={encoding} onChange={e=>setEncoding(e.target.value)}><option value="utf-8-sig">UTF-8</option><option value="gb18030">GB18030</option></select></label>}<button disabled={busy} onClick={()=>void run(async()=>{if(changed && !confirm('重新读取会放弃这份未确认的映射草稿，继续？'))return;await mutate(`/sources/${s.id}/select`,'POST',{sheet,header_row:header,encoding});setChanged(false);})}>重新读取</button><button disabled={busy || !s.headers.length} onClick={()=>void run(async()=>inspect({title:'原始数据预览（前 50 行）',value:await api(`/tasks/${taskId}/sources/${s.id}/rows`)}))}>查看原表</button></div>
    {s.parse_error ? <div className="message warning">{s.parse_error}</div> : <>
    <div className="mapping-toolbar"><strong>原始字段 <ArrowRight size={14}/> 标准字段</strong><div className="actions">{matching.length>0 && <select aria-label="复用映射模板" defaultValue="" onChange={e=>{const t=matching.find(t=>t.id===e.target.value);if(t){setMapping(t.mapping);setChanged(true);}}}><option value="">发现 {matching.length} 个匹配模板</option>{matching.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select>}<button disabled={busy} onClick={()=>void run(async()=>setAi(await api(`/tasks/${taskId}/sources/${s.id}/ai`,'POST',{mode:'demo'})))}><Sparkles size={14}/>演示建议</button><button disabled={busy} title={aiReady?'已配置模型':'未配置模型，可手动操作'} onClick={()=>void run(async()=>setAi(await api(`/tasks/${taskId}/sources/${s.id}/ai`,'POST',{mode:'live'})))}><Sparkles size={14}/>AI 映射建议</button></div></div>
    {ai && <div className="ai-suggestion"><strong>{ai.mode==='demo'?'演示模式 · 本地规则，未调用模型':'模型建议 · 尚未应用'}</strong>{ai.suggestions.map(x=><p key={x.column}>{x.column} → {fields[x.field]} <small>{x.reason}</small></p>)}{!ai.suggestions.length&&<p>没有明确建议，请手动映射。</p>}<button onClick={()=>{setMapping(Object.fromEntries(ai.suggestions.map(x=>[x.column,x.field])));setAiRunId(ai.run_id);setChanged(true);setAi(null);}}>采用建议后检查</button></div>}
    <div className="mapping-grid">{s.headers.map(col=><div className="mapping-row" key={col}><div><strong>{col}</strong><small>{s.profiles.find(p=>p.column===col)?.type} · {s.profiles.find(p=>p.column===col)?.empty} 个空值</small><span title={s.preview[0]?.values[col]}>{s.preview[0]?.values[col] || '—'}</span></div><ArrowRight size={15}/><select aria-label={`${s.name} ${col} 映射`} value={mapping[col]||''} onChange={e=>{setMapping({...mapping,[col]:e.target.value});setChanged(true);}}><option value="">保留原列，不映射</option>{Object.entries(fields).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></div>)}</div>
    <div className="defaults"><label>缺失岗位的统一值<input placeholder="可选，已有值不覆盖" value={defaults.job||''} onChange={e=>{setDefaults({...defaults,job:e.target.value});setChanged(true);}}/></label><label>缺失渠道的统一值<input placeholder="可选，已有值不覆盖" value={defaults.channel||''} onChange={e=>{setDefaults({...defaults,channel:e.target.value});setChanged(true);}}/></label><button disabled={busy || changed || areaChanged || !s.confirmed} onClick={()=>void run(async()=>{const name=prompt('模板名称（仅保存列名映射，不保存人员信息和统一值）',s.name.replace(/\.[^.]+$/,''));if(!name)return;await api(`/tasks/${taskId}/sources/${s.id}/template`,'POST',{name,mapping,defaults:{}});await onTemplates();})}>保存映射模板</button><button className="primary" disabled={busy || areaChanged} title={areaChanged?'请先重新读取所选数据区域':''} onClick={()=>void run(async()=>{await mutate(`/sources/${s.id}/mapping`,'PUT',{mapping,defaults,ai_run_id:aiRunId});setChanged(false);setAiRunId(null);})}><Check size={15}/>确认这份映射</button></div>
    </>}
  </article>;
}

function Modal({title,children,onClose,wide=false}:{title:string;children:React.ReactNode;onClose:()=>void;wide?:boolean}) {
  const section = useRef<HTMLElement>(null);
  useEffect(()=>{
    const previous = document.activeElement as HTMLElement | null;
    const root=section.current!;
    if (!root.contains(document.activeElement)) root.focus();
    const trap=(event:KeyboardEvent)=>{
      const dialogs=document.querySelectorAll('[role="dialog"]');
      if (dialogs[dialogs.length-1]!==root || event.key!=='Tab') return;
      const controls=Array.from(root.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [href]')).filter(el=>el.getClientRects().length>0);
      const first=controls[0],last=controls[controls.length-1];
      if(!first){event.preventDefault();root.focus();return;}
      if(event.shiftKey && (document.activeElement===first || document.activeElement===root)){event.preventDefault();last.focus();}
      else if(!event.shiftKey && (document.activeElement===last || document.activeElement===root)){event.preventDefault();first.focus();}
    };
    document.addEventListener('keydown',trap);
    return ()=>{document.removeEventListener('keydown',trap);if(previous?.isConnected) previous.focus();};
  },[]);
  return <div className="overlay"><section ref={section} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className={`modal ${wide?'wide':''}`}><div className="modal-title"><h2>{title}</h2><button aria-label={`关闭${title}`} onClick={onClose}><X size={20}/></button></div>{children}</section></div>;
}

function ReviewModal({issue,busy,onClose,onSave}:{issue:Issue;busy:boolean;onClose:()=>void;onSave:(note:string)=>void}) {
  const [note,setNote]=useState('');
  const close=()=>{if(!busy && (!note.trim() || confirm('核查理由尚未保存，确定放弃？')))onClose();};
  return <Modal title="记录核查结论" onClose={close}>
    <p>{issue.message}</p><p className="muted">保留现有记录和字段值，并把此提示移入“已核查并保留”。这不代表信息已经补全；相关记录变更后需重新核查。</p>
    <label className="field-label">核查理由<textarea autoFocus aria-label="核查理由" rows={4} maxLength={1000} value={note} onChange={e=>setNote(e.target.value)} placeholder="例如：已核实为同一人的两次独立申请，分别保留。"/></label>
    <div className="modal-actions"><button disabled={busy} onClick={close}>取消</button><button className="primary" disabled={busy || !note.trim()} onClick={()=>onSave(note.trim())}>确认保留并记录</button></div>
  </Modal>;
}
function Pager({page,total,onChange}:{page:number;total:number;onChange:(p:number)=>void}) { const max=Math.max(1,Math.ceil(total/50));return <div className="pager"><span>共 {total} 项 · 第 {page} / {max} 页</span><button aria-label="上一页" disabled={page<=1} onClick={()=>onChange(page-1)}><ChevronLeft size={16}/></button><button aria-label="下一页" disabled={page>=max} onClick={()=>onChange(page+1)}><ChevronRight size={16}/></button></div>; }
function MergeModal({selected,fields,busy,onClose,onSave}:{selected:Row[];fields:Values;busy:boolean;onClose:()=>void;onSave:(v:Values)=>void}) {
  const [values,setValues]=useState<Values>({}),[confirmed,setConfirmed]=useState(false);
  const conflicts=Object.keys(fields).filter(k=>new Set(selected.map(r=>r.values[k])).size>1);
  const jobs=new Set(selected.map(r=>r.values.job));const allowed=jobs.size===1 && !!selected[0]?.values.job;
  return <Modal title="确认同一次申请的合并" wide onClose={onClose}><p>{selected.length} 条记录将合并为 1 条，所有原始来源仍保留。</p>{!allowed&&<div className="message error">存在不同岗位或岗位缺失，无法合并。请先核实岗位。</div>}<div className="merge-sources">{selected.map(r=><div key={r.id}>{r.values.name} · {r.values.job} · {r.values.phone} <small>{r.origins.map(o=>`${o.file} 第${o.row}行`).join('；')}</small></div>)}</div>{conflicts.map(k=><label className="field-label" key={k}>{fields[k]}：请选择保留值<select aria-label={`合并${fields[k]}`} value={values[k]===undefined?'__UNSET__':values[k]} onChange={e=>setValues({...values,[k]:e.target.value})}><option value="__UNSET__" disabled>请选择，不自动覆盖</option>{[...new Set(selected.map(r=>r.values[k]))].map(v=><option key={v} value={v}>{v || '（空值）'}</option>)}</select></label>)}<label className="check-label"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>我已核实这些记录属于同一个人的同一次岗位申请</label><div className="modal-actions"><button onClick={onClose}>取消</button><button className="primary" disabled={busy || !allowed || !confirmed || conflicts.some(k=>values[k]===undefined)} onClick={()=>onSave(values)}>确认合并</button></div></Modal>;
}
function RulesModal({rules,fields,busy,onClose,onSave}:{rules:Record<string,Values>;fields:Values;busy:boolean;onClose:()=>void;onSave:(r:Record<string,Values>)=>void}) {
  const [draft,setDraft]=useState(Object.fromEntries(['job','channel','stage','result'].map(k=>[k,Object.entries(rules[k]||{}).map(([a,b])=>`${a} => ${b}`).join('\n')])));
  const [error,setError]=useState('');
  return <Modal title="标准化词典" wide onClose={onClose}><p className="muted">每行一条，格式：原值 =&gt; 标准值。岗位对应关系由你确认；未列出的值保持不变。</p><div className="edit-grid">{Object.entries(draft).map(([k,v])=><label key={k} className="field-label">{fields[k]}<textarea aria-label={`${fields[k]}词典`} rows={5} value={v} onChange={e=>setDraft({...draft,[k]:e.target.value})}/></label>)}</div>{error&&<p className="error-text">{error}</p>}<div className="modal-actions"><button onClick={onClose}>取消</button><button className="primary" disabled={busy} onClick={()=>{try{const parsed:Record<string,Values>={};for(const [k,text]of Object.entries(draft)){parsed[k]={};for(const line of text.split('\n').filter(x=>x.trim())){const pair=line.split('=>').map(x=>x.trim());if(pair.length!==2 || !pair[0] || !pair[1] || pair[0] in parsed[k])throw new Error('请检查词条格式、空值或重复原值。');parsed[k][pair[0]]=pair[1];}}onSave(parsed);}catch(e){setError((e as Error).message);}}}>保存词典</button></div></Modal>;
}

const HiringApp=lazy(()=>import('./HiringApp'));
function Root(){
  const[hash,setHash]=useState(location.hash);
  useEffect(()=>{const change=()=>setHash(location.hash);window.addEventListener('hashchange',change);return()=>window.removeEventListener('hashchange',change);},[]);
  return hash==='#/hiring'?<Suspense fallback={<p>正在加载招聘需求校准台…</p>}><HiringApp/></Suspense>:<App/>;
}
createRoot(document.getElementById('root')!).render(<Root/>);
