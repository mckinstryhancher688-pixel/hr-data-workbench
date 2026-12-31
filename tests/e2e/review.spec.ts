import {test,expect} from '@playwright/test';

test('核查结论、重开、撤销、数据变更失效，以及编辑草稿保护',async({page,request})=>{
  const task=await (await request.post('/api/tasks',{data:{name:'核查流程-'+Date.now()}})).json();
  try {
    const imported=await (await request.post(`/api/tasks/${task.id}/files`,{multipart:{file:{name:'review.csv',mimeType:'text/csv',buffer:Buffer.from('姓名,手机号,申请岗位\n甲,19900000001,运营\n甲,19900000001,运营\n')}}})).json();
    const source=imported.sources[0];
    await request.put(`/api/tasks/${task.id}/sources/${source.id}/mapping`,{data:{mapping:source.mapping}});
    await request.post(`/api/tasks/${task.id}/clean`,{data:{}});
    await page.goto('/');
    await page.getByRole('button').filter({has:page.getByText(task.name,{exact:true})}).click();
    await page.getByRole('button',{name:'核查并保留',exact:true}).click();
    await expect(page.getByRole('button',{name:'确认保留并记录'})).toBeDisabled();
    await page.getByLabel('核查理由').fill('已核实为两次申请，分别保留');
    // Tab must stay inside the dialog, including wrapping at the last control.
    await page.getByRole('button',{name:'确认保留并记录'}).focus();
    await page.keyboard.press('Tab');
    await expect(page.getByLabel('关闭记录核查结论',{exact:true})).toBeFocused();
    await page.getByRole('button',{name:'确认保留并记录'}).click();
    await expect(page.locator('.issue')).toHaveCount(0);
    expect((await (await request.get(`/api/tasks/${task.id}`)).json()).record_count).toBe(2);
    await page.getByLabel('核查状态').selectOption('reviewed');
    await expect(page.getByText('核查理由：已核实为两次申请，分别保留')).toBeVisible();
    await page.screenshot({path:'output/playwright/reviewed-v02.png',fullPage:true});
    await page.getByRole('button',{name:'重新核查',exact:true}).click();
    await expect(page.locator('.issue')).toHaveCount(0);
    await page.getByRole('button',{name:'撤销上一步'}).click();
    await expect(page.locator('.issue')).toHaveCount(1);
    await page.reload();
    await page.getByRole('button').filter({has:page.getByText(task.name,{exact:true})}).click();
    await page.getByLabel('核查状态').selectOption('reviewed');
    await expect(page.locator('.issue')).toHaveCount(1);
    await page.getByRole('button',{name:'修正与来源',exact:true}).first().click();
    await page.getByLabel('修正备注',{exact:true}).fill('新增信息');
    page.once('dialog',dialog=>dialog.dismiss());
    await page.getByRole('button',{name:'取消',exact:true}).click();
    await expect(page.getByLabel('修正备注',{exact:true})).toHaveValue('新增信息');
    await page.getByRole('button',{name:'保存修正'}).click();
    await expect(page.locator('.issue')).toHaveCount(0);
    await page.getByLabel('核查状态').selectOption('pending');
    await expect(page.locator('.issue')).toHaveCount(1);
    await page.getByRole('button',{name:'01 导入与映射'}).click();
    await page.getByRole('button',{name:'确认这份映射'}).click();
    await expect(page.getByRole('button',{name:'导出结果'})).toBeEnabled();
    await page.getByLabel('review.csv 表头行').fill('2');
    await expect(page.getByRole('button',{name:'确认这份映射'})).toBeDisabled();
    await expect(page.getByRole('button',{name:'预览清洗结果'})).toBeDisabled();
    // Cancelling creation must keep the active task and must not create an empty task.
    await page.getByRole('button',{name:'新建整理任务',exact:true}).click();
    await page.getByLabel('任务名称',{exact:true}).fill('不应创建');
    page.once('dialog',dialog=>dialog.dismiss());
    await page.getByRole('button',{name:'创建任务',exact:true}).click();
    expect((await (await request.get('/api/tasks')).json()).some((t:any)=>t.name==='不应创建')).toBe(false);
    await expect(page.getByRole('heading',{name:task.name,exact:true})).toBeVisible();
  } finally {await request.delete(`/api/tasks/${task.id}`);}
});
