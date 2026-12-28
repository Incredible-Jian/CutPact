# WebFlash 2 · 连续扫描能否找回单帧贴片

2026-12-28，生成第二组视频前固定。第一组数据已用于发现漏检和确定改进方向，故不把旧结果当作新方法的验证。新组复用相同渲染器、版式和词表，用新种子 2710943 随机化事件起止、干扰、压缩与样式参数。仅检验相同生成分布下的泛化。

两组都在浏览器中使用同一个画面文字引擎。普通模式先看 48 个低分辨率时刻，连续模式通过 WebCodecs 顺序读出全部 192 个显示帧，只保留每帧 16 × 16 的局部对比度描述。后者另加入 75 毫秒和 160 毫秒的对比窗口。两组都只允许对 10 个时刻做文字识别，使用相同的价格、关键词和人工复核规则。该实验检验两项变化的组合效果，不能分别归因。

- 主指标和计分规则与[第 1 组](WEBFLASH.md)一致。总计 72 个新片段，48 个正例、24 个负例。主指标须在时间窗内产生带原文的明确差异提示。另单列 1 帧和 2 帧共 16 个正例的定位数，并报告负例误报、待确认、中位耗时及全部配对增减。按视频编号交替方法顺序，配对重抽样固定种子 812、5,000 次。
- 每个视频都必须产出两组数据。若连续解码器回退、未得到 192 个候选帧或超出文字识别预算，停止并记录原因，不丢弃样本。硬件、媒体编码、浏览器版本都会影响解码，尤其不能将这一合成结果解释成对全部真实帧的检测保证。
- 复现前按[第一组](WEBFLASH.md)准备依赖和静态引擎。脚本只从临时回环地址提供本组合成视频，隐藏真值和文件名。请从仓库根目录运行。

```sh
python -m research.webflash --sequential --generate .data/webflash2
node research/browser_vision.cjs .data/webflash2 .data/webflash2/raw.jsonl --sequential
python -m research.webflash --sequential --score .data/webflash2/raw.jsonl
```

模型与画面解码的依据见 [WebCodecs 接口](https://developer.mozilla.org/en-US/docs/Web/API/WebCodecs_API)、[Mediabunny 本机读取](https://mediabunny.dev/guide/reading-media-files)及[媒体输出接口](https://mediabunny.dev/guide/media-sinks)。
