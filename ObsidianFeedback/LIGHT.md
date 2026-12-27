# 星云里的侧光

[打开六版交互预览](light-study.html) · [单独看自然飞行](light-sky.html?light=3&pace=flight#collections)

2026-12-27，首页选定 **03 受光云壁**，采用自然飞行。正式总览和 03 预览共用[星云、相机与 B 版折射](../app/nebula.js)。本页保留原侧光研究。新版首页的五种受光气体和更短间隔见[渲染记录](PERFORMANCE.md)。静态导出和离线缓存只包含选定的效果。六版对照使用合成数据，仅供本地预览。

## 体验方式

- 默认自然飞行，两次相遇间隔约 29 至 46 秒。每次经过时，云壁的倾角和位置有所变化。连续预览约每 16 秒经过一次，便于比较。时间为动画时钟读数，后台和暂停时间不计入。
- 点当前方案或重播，立即回到一处有光的区域。暂停后点「仅星云」，可以在同一帧切换有光和无光的画面。键盘可用 1 至 6 或左右键切换。
- 减少动态效果时显示静帧。高对比度或减少透明度时沿用首页的实色处理。点「单独打开」可去掉预览控制台。

## 六种现象与画面取舍

以下观测资料于 2026-12-27 核对。几何关系来自观测现象，蓝金配色、材质亮度、观测角度、时间和空间尺度均为设计选择。红外观测的颜色经过可视化处理。光从星体、尘埃或气体而来，界面玻璃只对已绘制的画面做折射。

| 方案 | 观测依据 | 在画面里看什么 |
| --- | --- | --- |
| [01 尘盘投影](light-study.html?light=1) | 年轻恒星的尘盘在远方云层上投影。[NASA · HBC 672](https://science.nasa.gov/asset/hubble/bat-shadow/) | 两片受光尘埃之间留出楔形暗区。边界方向从恒星位置计算，近似参考图的双侧光。 |
| [02 反射尘丝](light-study.html?light=2) | 昴宿星团附近，星光照亮尘埃，辐射压对不同粒径的作用有差别。[NASA · Merope](https://science.nasa.gov/missions/hubble/reflecting-merope/) | 银蓝尘丝位于不同深度，靠近时出现视差。 |
| [03 受光云壁](light-study.html?light=3) | 年轻星团的紫外辐射作用在致密分子云表面。[NASA · Orion Bar](https://science.nasa.gov/asset/webb/orion-bar-nircam-image/) | 云壁的起伏决定亮边形状，蓝色雾气、窄亮边和暖尘逐层展开。 |
| [04 双极空腔](light-study.html?light=4) | 原恒星外流形成空腔，光从尘盘上下方照入。[NASA · L1527](https://science.nasa.gov/asset/webb/webb-telescope-reveals-the-protostar-l1527-irs/) | 两侧腔壁在细腰处收束，透过不同厚度的尘埃呈现明暗差别。 |
| [05 恒星弓激波](light-study.html?light=5) | 高速恒星的星风压缩并加热前方的星际物质。[NASA · ζ Ophiuchi](https://science.nasa.gov/image-article/apod-2024-january-4-zeta-oph-runaway-star/) | 星前压缩层用局部抛物线近似，弧顶亮，向两侧衰减。 |
| [06 星际光回声](light-study.html?light=6) | 一次增亮依次照亮周围已有的尘埃。[NASA · V838 Mon](https://science.nasa.gov/missions/hubble/light-echoes-from-v838-mon/) | 在远观近似下，光程差为 L，恒星前方尘层距离为 d，受光环半径满足 r² = L(2d + L)。用两层尘埃表现不同到达时间。 |

## 运动与资源

[light.js](light.js)与[预览时钟](skies.js)共用每秒 0.12 个场景单位的前进速度和同一消失点。每个物体依深度投影，进入近裁剪面前逐渐淡出。光回声额外按光程差移动。侧光不读取控件坐标。先画星云和受光区域，再画星点，最后由 B 版透镜折射。组件字形独立渲染。

每帧只绘制所选方案。共用原画布、云团纹理和折射缓冲，不增加动画循环、全屏模糊或离屏光照贴图。云壁缓存十层轮廓，共 10,200 字节，投影复用 1,360 字节的浮点数组。星云纹理按四行分块生成。以上数组、噪声表和临时条带合计最多 20,520 字节，在既有 24 KiB 的预留内。绘制时仍有路径、渐变与临时对象的开销。Chrome 模拟只能核对已知缓冲和时钟，无法证明 iPhone 的实际 GPU 负载与峰值内存不变。

在小写仓库运行 `node --test ObsidianFeedback/sky.test.mjs`。覆盖星点与云团轨迹、六种绘制路径、暂停对照、自然间隔、后台停止及纹理复用。iPhone 真机仍需核对耗电、内存、帧时间和文字对比度。
