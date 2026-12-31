import {test,expect} from '@playwright/test';
import fs from 'node:fs';

test('岗位交接包：校准后下载，可选验证 Frappe 预览导入与真实目标建议',async({page,request,browser})=>{
  page.setDefaultTimeout(15000);
  let p=await(await request.post('/api/hiring/plans',{data:{name:'岗位交接演示-'+Date.now(),as_of:'2026-10-08',demo:true}})).json();
  const mutate=async(path:string,data:unknown,method='POST')=>{
    const response=await request.fetch(`/api/hiring/plans/${p.id}${path}`,{method,data:{revision:p.revision,...data as object}});expect(response.ok()).toBeTruthy();p=await response.json();
  };
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
  try{
    const r=p.requests.find((r:any)=>r.id==='R2');
    await mutate('/requests/R2',{data:{id:r.id,position_id:r.position_id,count:r.count,owner:r.owner,reason:r.reason,desired_date:r.desired_date},cancelled:true},'PUT');
    const jd=p.jds[1];await mutate(`/jds/${jd.id}/select`,{});
    await mutate(`/jds/${jd.id}/fields`,{fields:jd.fields,by:'模拟核对HR'},'PUT');
    await mutate('/requests/R1/confirm',{by:'模拟需求负责人',note:'已核对岗位原文与数据日期，仅作教学交接'});
    await page.goto('/#/hiring');await page.getByRole('button').filter({has:page.getByText(p.name,{exact:true})}).click();
    await page.locator('.demand-list button').filter({hasText:'R1'}).click();
    const downloadPromise=page.waitForEvent('download');page.once('dialog',d=>d.accept());
    await page.getByRole('button',{name:'导出所选岗位交接包',exact:true}).click();
    const file='output/playwright/hr-job-handoff.json';await(await downloadPromise).saveAs(file);
    const pkg=JSON.parse(fs.readFileSync(file,'utf8'));expect(pkg.format).toBe('hr-job-handoff/1');expect(pkg.position.title).toBe('数据分析师');
    await page.screenshot({path:'output/playwright/handoff-export.png',fullPage:true});
    if(process.env.HR_GROWTH_HANDOFF_E2E==='1'){
      const context=await browser.newContext({viewport:{width:1440,height:1000}});const growth=await context.newPage();growth.setDefaultTimeout(15000);growth.on('pageerror',e=>errors.push(e.message));
      try{
        await growth.goto('http://localhost:18080/login');await growth.locator('#login_email').fill('hr@growth.example.test');await growth.locator('#login_password').fill('GrowthDemo!2026');await growth.locator('section:visible button[type=submit]').click();
        await growth.waitForURL(/\/(desk|app)/);await growth.waitForFunction(()=>!!(window as any).frappe?.call);
        const call=async(method:string,args:object)=>growth.evaluate(async({method,args})=>{const r=await (window as any).frappe.call({method,args,type:'POST'});return r.message;},{method,args});
        const original=await call('frappe.client.get',{doctype:'Growth Plan',name:'GP-00001'});
        const doc=await call('frappe.client.insert',{doc:JSON.stringify({doctype:'Growth Plan',title:'【模拟融合】数据分析师新人培养 '+Date.now(),employee:original.employee,manager:original.manager,hr_owner:original.hr_owner,role_title:'数据分析师',start_date:'2026-11-01',status:'Draft',stage:'30',is_simulation:1,goals:[
          {stage:'30',goal:'整理经营指标口径表',acceptance:'与经理核对指标定义、来源和示例，待人工验收',progress:0},
          {stage:'60',goal:'在指导下完成一次数据分析',acceptance:'说明数据来源、分析步骤与限制，待人工验收',progress:0},
          {stage:'90',goal:'完成约定范围的分析报告',acceptance:'按双方约定标准复核报告并记录意见',progress:0}]} )});
        await growth.goto('http://localhost:18080/app/growth-plan/'+doc.name);
        await growth.getByRole('button',{name:'导入岗位交接包',exact:true}).click();
        const dialog=growth.locator('.modal:visible').last();await dialog.locator('input[type=file]').setInputFiles(file);
        await expect(dialog).toContainText('岗位：数据分析师');await expect(dialog).toContainText('外部自填核对人：模拟核对HR');
        await dialog.locator('[data-fieldname=confirmed] input:visible').check();await dialog.locator('[data-fieldname=allow_ai] input:visible').check();
        await growth.screenshot({path:'output/playwright/handoff-preview.png',fullPage:true});
        await dialog.getByRole('button',{name:'确认导入岗位背景',exact:true}).click();
        await expect(growth.locator('.modal:visible').last()).toContainText('已保存岗位背景');
        await growth.locator('.modal:visible').last().locator('.btn-modal-close').click();
        await expect(growth.getByRole('button',{name:'查看岗位背景',exact:true})).toBeVisible();
        const saved=await call('frappe.client.get',{doctype:'Growth Plan',name:doc.name});expect(saved.goals).toHaveLength(3);expect(saved.job_context).toBeTruthy();
        const preview=await call('hr_growth.handoff.preview_job_handoff',{growth_plan:doc.name,package:JSON.stringify(pkg)});
        const again=await call('hr_growth.handoff.import_job_handoff',{growth_plan:doc.name,package:JSON.stringify(pkg),preview_hash:preview.preview_hash,expected_modified:preview.expected_modified,confirmed:1});expect(again.duplicate).toBe(true);
        let taskId=null;
        if(process.env.HR_GROWTH_LIVE_AI==='1'){
          const task=await call('hr_growth.api.generate_goal_suggestions',{growth_plan:doc.name,stage:'30'});taskId=task.task_id;
          let result:any;
          for(let i=0;i<80;i++){result=await call('hr_growth.api.get_generation_task',{task_id:taskId});if(['Succeeded','Failed'].includes(result.status))break;await new Promise(r=>setTimeout(r,1000));}
          expect(result.status,result.error_message).toBe('Succeeded');expect(JSON.parse(result.snapshot).sources.some((s:any)=>s.id.startsWith('job:'))).toBe(true);
          fs.writeFileSync('output/playwright/handoff-ai-result.json',JSON.stringify(result,null,2));
        }
        fs.writeFileSync('output/playwright/handoff-integration.json',JSON.stringify({growth_plan:doc.name,job_context:saved.job_context,ai_task:taskId,duplicate:true,goals_preserved:true},null,2));
        await growth.screenshot({path:'output/playwright/handoff-imported.png',fullPage:true});
      }finally{await context.close();}
    }
    expect(errors).toEqual([]);
  }finally{const latest=await(await request.get(`/api/hiring/plans/${p.id}`)).json();await request.delete(`/api/hiring/plans/${p.id}?revision=${latest.revision}`);}
});
