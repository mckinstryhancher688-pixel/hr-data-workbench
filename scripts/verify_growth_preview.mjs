import {chromium} from '@playwright/test';
import fs from 'node:fs';
const demo=JSON.parse(fs.readFileSync('output/playwright/handoff-integration.json','utf8'));
const browser=await chromium.launch({channel:'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1440,height:1000}});page.setDefaultTimeout(15000);
try{
 await page.goto('http://localhost:18080/login');await page.locator('#login_email').fill('hr@growth.example.test');await page.locator('#login_password').fill('GrowthDemo!2026');await page.locator('section:visible button[type=submit]').click();await page.waitForURL(/\/(desk|app)/);
 await page.goto('http://localhost:18080/app/growth-plan/'+demo.growth_plan);await page.getByRole('button',{name:'导入岗位交接包',exact:true}).click();const dialog=page.locator('.modal:visible').last();const ctx=await page.evaluate(async(name)=>(await window.frappe.call({method:'frappe.client.get',args:{doctype:'Growth Job Context',name}})).message,demo.job_context);await dialog.locator('input[type=file]').setInputFiles({name:'hr-job-handoff.json',mimeType:'application/json',buffer:Buffer.from(ctx.package)});await dialog.getByRole('heading',{name:'岗位要求与原文依据'}).waitFor();await page.screenshot({path:'output/playwright/handoff-preview.png',fullPage:true});await dialog.locator('.btn-modal-close').click();
 await page.evaluate(async(taskId)=>{const t=(await window.frappe.call({method:'hr_growth.api.get_generation_task',args:{task_id:taskId}})).message;window.hrGrowth.showResult(t);},demo.ai_task);await page.getByText('检查 AI 草稿与依据',{exact:true}).waitFor();await page.screenshot({path:'output/playwright/handoff-ai-goals.png',fullPage:true});
 console.log('Updated preview and saved real AI result verified');
}finally{await browser.close();}
