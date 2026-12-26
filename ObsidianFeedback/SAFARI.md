# 从原站摘一句

2026-12-26 核对。Inspiration 只能取得自己页面里的选区。跨站窗口的读取受[浏览器同源策略](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Same-origin_policy)限制。原站选区要由读者主动带回来。无需上传网页或保存整篇内容。

## 直接粘贴

1. 在 Safari 原站选中文字，点「拷贝」。
2. 回到对应文章。可点 **Paste…** 或点左下书签，再选 **Paste from original**。
3. 粘贴后核对 B 版预览中的原话，点 **Save**。手动输入时先点 **Preview**。再点左下书签和 **Markdown** 核对同篇笔记。

纯文本没有可核验的网址，需要手动确认出处。原站不允许选文、内容是图片、内嵌阅读器没有提供文字等情况不自动抓取。预览内的 Example Journal 是本地样例，点来源后在独立标签页试选。可直接拷贝，也可用模拟网页特有的「连同出处复制」测试带网址回填。阅读页只用临时内存，刷新后清空。

## Safari 快捷指令样例

目标是让同一条选文带着网址返回，减少误存。以下代码供真机验证，尚未安装或运行在 iPhone。先用无私人资料的测试文章。Apple 的[操作说明](https://support.apple.com/en-us/guide/shortcuts/apdb71a01d93/ios)介绍如何从 Safari 共享表单运行网页脚本和所需权限，[脚本介绍](https://support.apple.com/en-us/guide/shortcuts/apd218e2187d/ios)说明如何交回结果。

- 在「快捷指令」中用「在网页上运行 JavaScript」，显示在共享表单中，只接收 Safari 浏览器网页。把快捷指令输入作为网页传入。
- 脚本只取当前选区、网址和页面标题。输出非空时可先快速查看，再用「拷贝到剪贴板」交回。空结果提示重新选择并停止，保留原剪贴板。仅在愿意分享该网址和选文的页面使用，留意网址内的私人参数和跨设备剪贴板。
- 在 Safari 选中原话，从网页共享表单运行。回到文章按上面的操作粘贴。如果分享时 Safari 已经收起选区，直接使用普通拷贝。选区在分享期间能否保留，需在目标设备实测。

```js
const text = window.getSelection()?.toString().trim();
const url = new URL(location.href);
url.hash = "";
if (!text || !["http:", "https:"].includes(url.protocol) || url.username || url.password) {
  completion("");
} else {
  completion("InspirationClip:" + JSON.stringify({url: url.href, title: document.title, text}));
}
```

预览忽略网址片段，保留查询参数。网址不一致时停止，不自动合并重定向、转载或同名文章。来自网页的标题不能修改当前笔记的标题和 ID。未主动读取剪贴板，没有联网、唤起 Obsidian 或尝试写入云端。

## 离线测试

打开[阅读样例](preview.html)，点左下角书签，进入 **Paste from original**。粘贴以下合成数据可测试对应文章。

```text
InspirationClip:{"url":"https://example.org/notes/quiet-week#monday","title":"Notes from a Quiet Week","text":"A bench in the shade changed the way people used the whole square."}
```

把网址末尾的 `quiet-week` 改为 `other`，应当提示文章不匹配。切回普通文本时，只粘贴引文，手动核对当前文章。
