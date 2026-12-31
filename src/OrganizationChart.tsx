import {useEffect,useRef} from 'react';
import {OrgChart} from 'd3-org-chart';

type Department={id:string;name:string;parent_id:string};
type Position={department_id:string;approved:number;current:number};
const escape=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));

export default function OrganizationChart({departments,positions}:{departments:Department[];positions:Position[]}) {
  const ref=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(!ref.current || !departments.length)return;
    const data=[{id:'company-root',parentId:'',label:'组织资料总览',detail:'部门层级 · 岗位编制快照'},...departments.map(d=>{
      const p=positions.filter(x=>x.department_id===d.id);
      return {id:`dep-${d.id}`,parentId:d.parent_id?`dep-${d.parent_id}`:'company-root',label:d.name,
        detail:`本部门 ${p.length} 个岗位 · 在岗 ${p.reduce((n,x)=>n+x.current,0)} / 编制 ${p.reduce((n,x)=>n+x.approved,0)}`};
    })];
    const chart=new OrgChart().duration(0).container(ref.current).data(data).nodeWidth(()=>230).nodeHeight(()=>84).svgHeight(360)
      .nodeContent(({data})=>`<div class="org-node"><strong>${escape(data.label)}</strong><span>${escape(data.detail)}</span></div>`)
      .render().expandAll().fit();
    return ()=>chart.clear();
  },[departments,positions]);
  return <div ref={ref} className="org-chart" aria-label="部门组织架构图"/>;
}
