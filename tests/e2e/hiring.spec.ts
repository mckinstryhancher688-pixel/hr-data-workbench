import {test,expect} from '@playwright/test';

test('招聘需求：累计编制、JD版本、人工校准、变更失效、撤销、导出及重开',async({page,request})=>{
  const p=await(await request.post('/api/hiring/plans',{data:{name:'招聘校准测试-'+Date.now(),as_of:'2026-10-08',demo:true}})).json();
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
  try{
    await page.goto('/#/hiring');
    await page.getByRole('button').filter({has:page.getByText(p.name,{exact:true})}).click();
    await expect(page.getByText('同岗位全部有效需求合计 2 人，剩余可用编制 1 人，超出 1 人。')).toBeVisible();
    await page.locator('.demand-list button').filter({hasText:'R2'}).click();
    await page.getByRole('button',{name:'编辑需求',exact:true}).click();
    await page.getByLabel('取消这份需求',{exact:true}).check();
    await page.getByRole('button',{name:'保存需求',exact:true}).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.locator('.demand-list button').filter({hasText:'R1'}).click();
    await page.getByLabel('采用JD版本').selectOption(p.jds[1].id);
    await page.getByRole('button',{name:'与上一版比较'}).click();
    await expect(page.getByRole('dialog')).toContainText('+工作地点：上海');
    await page.getByLabel('关闭处理依据',{exact:true}).click();
    await page.getByLabel('JD核对人').fill('测试HR');
    await page.getByRole('button',{name:'确认字段与原文一致'}).click();
    await expect(page.getByText('已核对 · 测试HR',{exact:true})).toBeVisible();
    await page.getByRole('button',{name:'03 核对与交付'}).click();
    await page.getByRole('row').filter({hasText:'R1 ·'}).getByRole('button',{name:'记录校准结论'}).click();
    await page.getByLabel('校准确认人').fill('测试HR');
    await page.getByLabel('校准说明').fill('重复申请已取消，采用业务补充版');
    await page.getByRole('dialog').getByRole('checkbox').check();
    await page.getByRole('button',{name:'确认资料已校准'}).click();
    await expect(page.getByRole('row').filter({hasText:'R1 ·'})).toContainText('已校准');
    await page.getByRole('button',{name:'01 组织与编制'}).click();
    await expect(page.locator('.org-chart svg.svg-chart-container')).toBeVisible();
    await page.screenshot({path:'output/playwright/hiring-organization.png',fullPage:true});
    await page.getByRole('row').filter({hasText:'P1'}).getByRole('button',{name:'核对编制'}).click();
    await page.getByLabel('在岗人数',{exact:true}).fill('3');
    await page.getByRole('button',{name:'保存核对值'}).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('button',{name:'03 核对与交付'}).click();
    await expect(page.getByRole('row').filter({hasText:'R1 ·'})).toContainText('原结论已失效');
    await page.getByRole('button',{name:'撤销',exact:true}).click();
    await expect(page.getByRole('row').filter({hasText:'R1 ·'})).toContainText('已校准');
    const download=page.waitForEvent('download');page.once('dialog',d=>d.accept());
    await page.getByRole('button',{name:'导出招聘准备包',exact:true}).click();
    await (await download).saveAs('output/playwright/hiring-readiness.xlsx');
    await page.reload();
    await page.getByRole('button').filter({has:page.getByText(p.name,{exact:true})}).click();
    await expect(page.locator('.demand-list button').filter({hasText:'R1'})).toContainText('已校准');
    await page.screenshot({path:'output/playwright/hiring-jd.png',fullPage:true});
    expect(errors).toEqual([]);
  }finally{const current=await(await request.get(`/api/hiring/plans/${p.id}`)).json();await request.delete(`/api/hiring/plans/${p.id}?revision=${current.revision}`);}
});

test('招聘资料从真实Excel模板导入，组织图按文本显示部门名称',async({page,request})=>{
  const p=await(await request.post('/api/hiring/plans',{data:{name:'资料导入-'+Date.now(),as_of:'2026-10-08'}})).json();
  try{
    const sample=await(await request.get('/api/hiring/template?example=true')).body();
    await page.goto('/#/hiring');
    await page.getByRole('button').filter({has:page.getByText(p.name,{exact:true})}).click();
    await page.getByLabel('上传招聘资料').setInputFiles({name:'招聘资料.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:sample});
    await page.getByRole('button',{name:'检查导入资料'}).click();
    await expect(page.getByText('部门 3 条 · 岗位 2 条 · 需求 3 条 · 跳过空行 0 行')).toBeVisible();
    await page.getByRole('button',{name:'确认导入本批次'}).click();
    await expect(page.locator('.org-chart svg.svg-chart-container')).toBeVisible();
    await expect(page.locator('.org-node').filter({hasText:'业务分析部'})).toBeVisible();
    await page.getByRole('button',{name:'返回招聘名单整理'}).click();
    await expect(page.getByRole('button',{name:'新建整理任务',exact:true})).toBeVisible();
    await page.getByRole('button',{name:'进入招聘需求校准台 →'}).click();
    await expect(page.getByRole('heading',{name:/把招聘需求讲清楚/})).toBeVisible();
  }finally{const current=await(await request.get(`/api/hiring/plans/${p.id}`)).json();await request.delete(`/api/hiring/plans/${p.id}?revision=${current.revision}`);}
});

