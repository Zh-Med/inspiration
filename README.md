# Inspiration

为 iPhone 设计的 AI 晨报、医学选读与科研工具雷达。每天花约 5 分钟浏览重要进展，保留英文标题、来源和原文入口。

| 栏目 | 内容 |
| --- | --- |
| News | AI 模型、芯片与算力、行业人物、新交互和应用。北京时间 08:00 划分日报，每期最多 5 条。 |
| Skills | 从公开 GitHub 仓库发现可用于科研的工具和工作流。 |
| Medicine | 重点检索消化内科和心内科，兼顾医学 AI、脑科学。各主题都关注疾病为何引发症状、药物或技术作用于哪个环节。论文保留英文原始摘要和出处。 |
| TLDR | 按发布方首页顺序筛选，每日最多 10 条英文摘录，附 TLDR 和原站入口。 |
| Bloggers | 每天检查 15 个订阅源，保留最近 10 篇，未读优先。点标题下的来源阅读原文。Summary 只显示根据完整原文生成的英文摘要。摘要暂缺时先看 Reading guide，根据公开订阅简介、小标题或仅标题判断是否值得细读。 |

[打开 Inspiration](https://zh-med.github.io/inspiration/) · [iPhone 安装、自动更新与排错](docs/DEPLOYMENT.md)

GitHub Pages 提供阅读与主屏幕安装。应用支持有限的离线阅读，收藏保存在当前设备。系统 Web Push 尚未实现。

本地 v83 的五栏阅读页共用底栏。点赞或踩后可改选，再点同一项可撤销。选中文字后点左下书签保存摘录。没有选文时，点书签可保存链接（Save link）、粘贴原站摘录（Paste from original）或查看全部收藏（All bookmarks）。

在全部收藏中打开 Preferences → Export bookmarks 可导出收藏和摘录。赞踩仅保存在本机，不参与推荐。Obsidian 交接与跨设备同步尚未启用。

## 实际运行演示

![Inspiration 从总览进入 TLDR 书架，拖动纸页并打开文章](docs/demo.gif)

本地运行录制，使用 390 × 844 的移动端视口和已采集的 TLDR 内容。

## 在 Mac 上运行

需要 Node.js 22+ 和 Python 3。项目没有 npm 运行依赖，可直接打开本机服务。

```sh
npm start  # http://localhost:4173
```

| 操作 | 命令 |
| --- | --- |
| 采集公开内容到本地 | `npm run collect` |
| 只刷新新闻和当日 TLDR | `npm run collect -- --news-only` |
| 立即复查 Bloggers 并统计最近 30／60 个业务日 | `npm run collect -- --bloggers-only` |
| 只刷新当日 TLDR | `npm run collect -- --tldr-only` |
| 用已有采集内容生成静态站点 `dist/` | `npm run build` |
| 在同一 Wi-Fi 下用 iPhone 预览 `dist/` | `npm run preview:phone` |
| 检查语法与运行测试 | `npm run check`、`npm test` |

采集退出码 `2` 表示部分来源失败，已成功取得的内容仍会保存。`1` 表示任务失败。完整采集包含两路医学文献检索和 Bloggers 每日检查。采集、筛选与构建均无需模型，保留英文原标题。公开构建与本地阅读的区别见[后端与内容规则](docs/BACKEND.md)。

## 文档

| 我想了解 | 去哪里看 |
| --- | --- |
| 如何安装、更新或定位漏更 | [部署与运行](docs/DEPLOYMENT.md) |
| 数据从哪里来，日报如何分日、去重和入选 | [后端与内容规则](docs/BACKEND.md) |
| 哪些来源启用、停用或已实际核验 | [来源清单与核验](docs/NEWS-SOURCES.md) |
| 如何维护书架与转场性能 | [前端性能](docs/PERFORMANCE.md) |
