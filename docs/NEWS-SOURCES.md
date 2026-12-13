# 来源清单与核验

活动配置见 [server/config.mjs](../server/config.mjs) 和 [专科文献查询](../server/medicine.mjs)。配置中的 21 个新闻和期刊入口包括暂时不可达的来源。每轮运行的实际状态见站点 `data/health.json`。

## 启用入口

| 类型 | 来源 | 保存的证据 |
| --- | --- | --- |
| 官方发布 | OpenAI News、Google AI、Google DeepMind、NVIDIA Blog／Newsroom、Anthropic Newsroom／Engineering／Research、Kimi Research、DeepSeek Updates、Hugging Face、Microsoft Research、PyTorch | 英文标题、发布日期、链接和发布方摘录 |
| 媒体和作者 | The Decoder、Ars Technica AI、MIT Technology Review AI、TechCrunch AI、Simon Willison | 分别标为媒体报道和作者评论 |
| 期刊 | Nature、Nature Neuroscience、Nature Machine Intelligence | 官方封面说明与论文 DOI；本地三个期刊均要求公开原始 Abstract 和在线日期 |
| 专科文献 | Europe PMC 的 MED 记录，消化内科、心内科分开检索 | 期刊、PMID、DOI、索引日期、原始摘要和文献类型，单列统计 |
| 科研工具 | GitHub 搜索、GitHub Trending | 用公开仓库 API 核对身份、更新时间与热度，独立于新闻源计数 |
| 作者文章 | Bloggers | 15 个订阅源，滚动展示最近 10 篇，保留英文原标题与原站入口 |
| 独立阅读栏目 | TLDR | 首页顺序、发布方摘录、TLDR 页面和原文链接，独立于 News 排序 |

## 2026-12-13 Bloggers 本地采集核验

### 学习与科研实践

选源参考 Simon Willison 的 [Beep Locator](https://simonwillison.net/2026/Nov/9/mysterious-beeps/)。他把几台设备变成定位声源的工具，拍手测试，再移动设备缩小范围。优先寻找作者亲自遇到问题、搭出工具、检验结果并写明失败之处的记录。常规家务、旅行规划和提示词合集优先级低。

2026-12-13 用 Chrome DevTools MCP 查看下列公开原文，按作者选取 5 个 RSS 或 Atom 来源。下面是代表作，保留原始日期。日常书架按时间合并[全部 15 个来源](../server/config.mjs)，不置顶旧文，作者的其他话题也会进入候选。

| 作者与订阅 | 代表作及可借鉴的做法 |
| --- | --- |
| [Lucas Gerads](https://lucasgerads.com/atom.xml) | [让 Claude Code 对照电路仿真和示波器实测](https://lucasgerads.com/blog/lecroy-mcp-spice-demo/)。把原来靠目测的时间轴对齐交给程序，方便逐段比较预测与实测波形。 |
| [Sushmey](https://sushmey.substack.com/feed) | [只记得研究问题，如何找回那篇论文](https://sushmey.substack.com/p/i-built-a-research-agent-you-can)。作者公开了几轮无效检索和改写查询的过程。另见[从已读论文寻找可延伸的问题](https://sushmey.substack.com/p/can-ai-find-your-next-research-idea)，查新仍需人工复核。 |
| [Enrico Bertini · FILWD](https://filwd.substack.com/feed) | [把前注意加工做成视觉小实验](https://filwd.substack.com/p/teaching-data-visualization-with-f5e)。读完概念，自己试试能否一眼发现干扰项中的目标。 |
| [Thomas Marquart · tmy.se](https://tmy.se/atom) | [给天文预印本日报加一篇最值得质疑的论文](https://tmy.se/odd-jobs-for-claude)。要求模型说明质疑依据，再回到论文中检查预测是否事后调过参数。模型提出的疑点只作核查线索。 |
| [Nick Hagar · Working Copy](https://attentionmarkets.substack.com/feed) | [用 100 条科学主张测试摘要能否支持结论](https://attentionmarkets.substack.com/p/small-decisions-at-scale)。对照基准答案，观察提高置信门槛后准确率和覆盖量怎样变化。 |

延伸阅读：[Amos Grünebaum 如何用 AI 搭建 PubEvi](https://mdintelligence.substack.com/p/retracted-but-still-cited-why-i-built)。作者用实际论文测试工具能否找出引用链中的撤稿记录。发现引用关系后仍须核查原文如何使用该证据。此处仅选读单篇，未加入订阅。以上均为作者自述，未独立运行工具或复现实验。

以下结果来自本地个人采集。GitHub Pages 的博客条目通过链接打开原文。北京时间 17:41 启动本地实采。15 个来源均成功，共解析 371 条、370 条通过初筛。新选的 5 个来源共解析 62 条，62 条通过初筛，只有 Enrico Bertini 的[开源数据分析技能](https://filwd.substack.com/p/developing-and-researching-open-source)进入最近 10 篇。检查临时静态构建，书架与单篇数据一致，旧来源已移出。10 篇均取得正文，6 篇来自订阅，4 篇来自公开文章页。

按本次快照回放，截至 12 月 13 日，30 个业务日中有 42 篇、20 天更新，60 个业务日中有 85 篇、43 天更新。两个窗口最长连续空档均为 4 天。Lucas 与 Thomas 最近的订阅文章分别在 4 月和 8 月，适合作为低频来源。回放只能估计供稿频率。

### 扩充前的 10 个来源

原有来源包含 One Useful Thing、Max Woolf、Maggie Appleton、AI as Normal Technology、Simon Willison、Interconnects、Chips and Cheese、Understanding AI、Jeff Geerling、Dwarkesh Podcast。Simon 仅取文章 Atom，既有 News 仍使用包含短帖的独立入口。

北京时间 15:14 开始的本地复测读取 10 个订阅源，解析 309 条，初筛 308 条，过滤 1 条带订阅限制标记的记录。每个源最早一条均早于 60 天窗口。按规范化 URL 去重后，书架保留 10 篇，来自 Jeff Geerling 3 篇、Interconnects 2 篇、Understanding AI 2 篇、Simon Willison 2 篇、Maggie Appleton 1 篇。前两轮 Node 直连 Maggie Appleton、Dwarkesh Podcast 超时，加入限定原地址的 curl 连接超时回退后，最后一轮 10 个均成功。

| 业务日（北京时间 08:00 截止） | 去重新文 | 有新文 | 无新文 | 最长连续空档 |
| --- | ---: | ---: | ---: | ---: |
| 11 月 14 日至 12 月 13 日 | 37 | 19/30 | 11 | 4 天 |
| 10 月 15 日至 12 月 13 日 | 73 | 39/60 | 21 | 4 天 |

北京时间 15:34 启动原文复测。10 个订阅源均成功，入选文章不变。6 篇从订阅中取得正文，Jeff Geerling 的 3 篇与 Maggie Appleton 的 1 篇从公开文章页取得正文。检查了各篇开头、末尾和 Chrome 排版，未逐字核实正文完整性。

统计为本次订阅快照的发布时间回放，按前一天 08:00（含）至当天 08:00（不含）分组。部分网站可能延迟发布、删除旧文或截断 Feed。仅用于估计供稿频率，未验证每天的抓取情况、全文权限或通知送达。最近两段连续空档是 11 月 20–23 日与 12 月 4–7 日。

## 2026-12-13 专科检索抽样

核对 [Europe PMC 检索字段](https://blog.europepmc.org/2024/01/europe-pmc-2023-a-year-in-review.html)与[接口说明](https://europepmc.org/RestfulWebService)。通过公开 GET 查询 2026-11-14 至 2026-12-13 的英文记录，取回首批结果后在本地空状态运行解析、去重和排序。接口命中总数可能随索引更新变化。

| 查询 | 接口命中 | 取回 | 通过初筛 | 模拟入选 |
| --- | ---: | ---: | ---: | ---: |
| 消化内科 | 1,065 | 25 | 21 | 1 |
| 心内科 | 486 | 25 | 21 | 1 |

合并后 42 条候选。模拟入选[溃疡性结肠炎相关信号调控综述](https://europepmc.org/article/MED/43126227)和[心房颤动复发与成纤维细胞功能研究](https://europepmc.org/article/MED/43050014)。[儿科心衰药物研发综述](https://europepmc.org/article/MED/43051385)进入候选。此次核对查询返回和选稿行为，未核查全文、公开再发布许可或正式定时任务。样本通过比例不能用于估算全库召回率。

## 停用与已知访问问题

| 来源 | 2026-11-15 本机核验与处理 |
| --- | --- |
| Hugging Face | 博客和 RSS 连接超时，保留活动配置与失败状态。 |
| Hacker News | 连接超时，暂未启用。 |
| Reddit r/LocalLLaMA、r/MachineLearning | RSS 连接被重置，暂未启用。 |
| JAMA、Science、The Lancet | 实际采集器收到 HTTP 403，已停用。JAMA Editor’s Choice 能在网页工具中读取样本，实际采集器仍收到 403。 |
| NEJM | 本轮超时，早前收到 403，已停用。 |
| arXiv q-bio.NC | 已停止订阅，从新日报、阅读列表与静态导出排除。 |

停用期刊不参与采集健康度统计，也不以 RSS 目录、编辑精选或首篇文章替代官方封面证据。

## 封面与摘要的核验样本

2026-11-15 使用项目采集器核对本期封面说明、明确论文链接和刊期条目。月刊保留月份与论文在线日期。

| 来源 | 核验样本 |
| --- | --- |
| Nature | 主刊封面明确关联论文。此次提取的是封面介绍。 [刊期](https://www.nature.com/nature/volumes/659/issues/8140) |
| Nature Neuroscience | 2026 年 11 月刊，封面说明关联 DOI `10.1038/s41593-026-02429-3`，取得公开 Abstract。 [刊期](https://www.nature.com/neuro/volumes/29/issues/11) · [论文](https://www.nature.com/articles/s41593-026-02429-3) |
| Nature Machine Intelligence | 2026 年 10 月刊，封面说明关联 DOI `10.1038/s42256-026-01308-7`，取得公开 Abstract。 [刊期](https://www.nature.com/natmachintell/volumes/8/issues/10) · [论文](https://www.nature.com/articles/s42256-026-01308-7) |

同日两轮扩展采集共新增 92 条新闻／期刊记录，最后一轮 20／21 源正常，Hugging Face 超时。Trending 核对了 7 个候选，第二次抓取列表超时，复用当日先前取得的公开列表。TLDR 摘录刷新后核对了 10 条，均保留完整的发布方短摘录。后续运行可能有不同结果。

栏目选择与日期语义见[后端与内容规则](BACKEND.md)，重要新闻缺失案例见[漏报复盘](NEWS-COVERAGE.md)。
