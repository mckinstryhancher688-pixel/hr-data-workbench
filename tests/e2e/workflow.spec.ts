import { test, expect } from '@playwright/test';
import path from 'node:path';

test('真实界面：三来源导入、纠错、合并、撤销、导出与重开', async ({ page, request }) => {
  const errors: string[]=[];
  page.on('pageerror', e=>errors.push(e.message));
  await page.goto('/');
  await page.getByRole('button',{name:'新建整理任务',exact:true}).click();
  const name='浏览器验收-'+Date.now();
  await page.getByLabel('任务名称',{exact:true}).fill(name);
  await page.getByRole('button',{name:'创建任务',exact:true}).click();
  await expect(page.getByRole('heading',{name,exact:true})).toBeVisible();
  const tasks=await (await request.get('/api/tasks')).json();
  const task=tasks.find((t:any)=>t.name===name);
  try {
    await page.getByLabel('上传名单',{exact:true}).setInputFiles(['01-渠道名单.xlsx','02-面试名单.xlsx','03-人工台账.csv'].map(n=>path.resolve('samples',n)));
    await expect(page.locator('.source-card')).toHaveCount(3);
    await expect(page.getByText('已导入 3 份名单，请检查数据区域并确认映射。')).toBeVisible();
    const cards=page.locator('.source-card');
    const interview=cards.filter({has:page.getByRole('heading',{name:'02-面试名单.xlsx'})});
    await interview.getByLabel('02-面试名单.xlsx 表头行').fill('2');
    await interview.getByRole('button',{name:'重新读取',exact:true}).click();
    await expect(interview.getByText('100 条记录 · 跳过 0 个空行')).toBeVisible();
    const first=cards.nth(0);
    await first.getByRole('button',{name:'演示建议',exact:true}).click();
    await expect(page.getByText('演示模式 · 本地规则，未调用模型')).toBeVisible();
    await first.getByRole('button',{name:'采用建议后检查'}).click();
    for(let i=0;i<3;i++) {
      await cards.nth(i).getByRole('button',{name:'确认这份映射'}).click();
      await expect(cards.nth(i).getByText('映射已确认',{exact:true})).toBeVisible();
    }
    const aiRuns=await (await request.get(`/api/tasks/${task.id}/ai-history`)).json();
    expect(aiRuns[0].confirmations[0].decisions.every((d:any)=>d.accepted)).toBe(true);
    await first.getByLabel('01-渠道名单.xlsx 候选人姓名 映射',{exact:true}).selectOption('');
    await expect(page.getByRole('button',{name:'预览清洗结果'})).toBeDisabled();
    await expect(page.getByRole('button',{name:'撤销上一步'})).toBeDisabled();
    await first.getByLabel('01-渠道名单.xlsx 候选人姓名 映射',{exact:true}).selectOption('name');
    await first.getByRole('button',{name:'确认这份映射'}).click();
    await page.getByRole('button',{name:'预览清洗结果'}).click();
    await expect(page.getByRole('dialog',{name:'清洗预览'})).toBeVisible();
    await page.getByRole('button',{name:'确认执行清洗'}).click();
    await expect(page.getByRole('heading',{name:'标准申请名单',exact:true})).toBeVisible();
    expect((await (await request.get(`/api/tasks/${task.id}`)).json()).issue_count).toBe(26);
    await page.getByRole('button',{name:'修正与来源',exact:true}).first().click();
    await page.getByLabel('修正备注',{exact:true}).fill('浏览器人工核对');
    await page.getByRole('button',{name:'查看原始行',exact:true}).click();
    await expect(page.getByRole('dialog',{name:'原始行（只读）'})).toBeVisible();
    await page.getByLabel('关闭原始行（只读）',{exact:true}).click();
    await page.getByRole('button',{name:'保存修正'}).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByLabel('问题类型',{exact:true}).selectOption('疑似重复');
    await page.locator('.issue').first().getByRole('button',{name:'查看记录'}).click();
    await expect(page.locator('#records + .table-wrap tbody tr')).toHaveCount(2);
    await page.locator('#records + .table-wrap input[type=checkbox]').nth(0).check();
    await page.locator('#records + .table-wrap input[type=checkbox]').nth(1).check();
    await page.getByRole('button',{name:'合并所选（2）'}).click();
    const dialog=page.getByRole('dialog',{name:'确认同一次申请的合并'});
    await dialog.getByLabel('合并备注',{exact:true}).selectOption('浏览器人工核对');
    await dialog.getByRole('checkbox').check();
    await dialog.getByRole('button',{name:'确认合并',exact:true}).click();
    await expect.poll(async()=> (await (await request.get(`/api/tasks/${task.id}`)).json()).record_count).toBe(299);
    await page.getByRole('button',{name:'撤销上一步'}).click();
    await expect.poll(async()=> (await (await request.get(`/api/tasks/${task.id}`)).json()).record_count).toBe(300);
    page.once('dialog',d=>d.accept());
    const downloadPromise=page.waitForEvent('download');
    await page.getByRole('button',{name:'导出结果',exact:true}).click();
    const download=await downloadPromise;
    await download.saveAs('output/playwright/browser-export.xlsx');
    await page.reload();
    await page.getByRole('button').filter({has:page.getByText(name,{exact:true})}).click();
    await expect(page.getByRole('heading',{name:'标准申请名单',exact:true})).toBeVisible();
    await page.screenshot({path:'output/playwright/review.png',fullPage:true});
    await page.getByRole('button',{name:'01 导入与映射'}).click();
    await page.screenshot({path:'output/playwright/import.png',fullPage:true});
    expect(errors).toEqual([]);
  } finally {
    await request.delete(`/api/tasks/${task.id}`);
  }
});

test('欢迎页与窄屏布局', async ({page})=>{
  await page.goto('/');
  await expect(page.getByText('让每一条招聘数据')).toBeVisible();
  await page.screenshot({path:'output/playwright/welcome.png',fullPage:true});
  await page.setViewportSize({width:390,height:844});
  await expect(page.getByRole('button',{name:'开始整理第一份名单'})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:'output/playwright/mobile.png',fullPage:true});
});
