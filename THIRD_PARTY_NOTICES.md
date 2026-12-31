# 开源来源与使用方式

本项目的招聘需求业务代码独立实现，没有整体复制第三方 HR 系统。

| 来源 | 本项目如何使用 |
|---|---|
| [Frappe HR](https://github.com/frappe/hrms) / [Staffing Plan 文档](https://docs.frappe.io/hr/staffing-plan) | 参考部门、岗位、编制和空缺的建模思路；未引入其业务代码 |
| [Horilla HR](https://github.com/horilla/horilla-hr) | 参考企业招聘流程的组织方式；未引入其业务代码 |
| [d3-org-chart](https://github.com/bumbeishvili/org-chart) 3.1.1 | 实际安装并集成的组织架构图组件，MIT 许可 |

Frappe HR 与 Horilla 的许可证不因本说明而改变；若以后直接复制或分发其代码，应按对应仓库的许可证处理。当前版本没有把这些系统的源代码合并进来。

## d3-org-chart 许可原文

来源：https://github.com/bumbeishvili/org-chart/blob/master/LICENSE.md

MIT License

Copyright (c) 2019 bumbeishvili

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:
The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.
THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

其他运行依赖以 package-lock.json、requirements.txt 和各依赖随包附带的许可证为准。
