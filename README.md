# 蒸煮排程台

冻煮金枪鱼生产排程工具。纯静态网页，按生产日期交替锅号方向，支持轮次、规格时长库、逐锅进锅时间、蒸煮/喷淋冲突检查和 CSV 导出。

## 使用

打开 `index.html`，或访问 GitHub Pages：

https://whale47-x.github.io/tuna-loin-scheduler/

计划与规格库保存在当前浏览器的 `localStorage`。本地文件和 GitHub Pages 属于不同站点，数据不会自动同步；清除浏览器数据也会删除计划。发布的只是源码和内置示例，不会上传浏览器中填写的生产计划。

## 更新发布

先运行 `node --test schedule.test.js`，再执行：

```powershell
.\deploy.ps1 "更新说明"
```

GitHub Pages 使用 `main` 分支根目录。此仓库的 `.gitignore` 只允许网页代码和部署文件，工作区里的 Word 文档不会被提交。
