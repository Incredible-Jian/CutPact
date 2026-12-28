# 使用与第三方组件

本仓库公开供查看和评估。项目自有代码与设计暂未附加 MIT、Apache 等通用开源许可证。除平台条款、适用法律或权利人另行许可外，未在此授予改作后分发、转售或商业托管的权利。需要再分发或商用时，请先与仓库维护者确认范围。公开演示不含真实客户素材。

## 随包与按需安装的内容

- 编译后的前端包含 React、React DOM、Scheduler、clsx、Lucide React 与构建运行时代码。相应声明见 [THIRD-PARTY-NOTICES.txt](web/public/THIRD-PARTY-NOTICES.txt)。前端依赖可由 [npm 锁文件](web/package-lock.json) 核对。
- 网页和离线快检使用 [ONNX Runtime Web](https://github.com/microsoft/onnxruntime)（MIT）、经 [RapidOCR 转换的 PP-OCRv4 检测与识别权重](https://rapidai.github.io/RapidOCRDocs/main/en/model_licenses/)（Apache-2.0）和 [Zipformer Small CTC 中文模型](https://huggingface.co/csukuangfj/sherpa-onnx-streaming-zipformer-small-ctc-zh-2025-04-01)（Apache-2.0）。语音权重经过本项目 int8 量化，原词表未改。连续解码使用未改动的 [Mediabunny 1.66.8 源码包](https://registry.npmjs.org/mediabunny/-/mediabunny-1.66.8.tgz)（MPL-2.0）。上游文件、修改、许可证与声明见[浏览器引擎记录](web/engine-notices/README.txt)和[文件校验表](scripts/web_models.py)。这些第三方授权与项目自有代码分开适用。
- Python 包从 [运行依赖锁文件](requirements.txt)安装，遵循各自的上游许可。OCR 使用 [RapidOCR](https://github.com/RapidAI/RapidOCR) 与 [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR) 系列模型。语音运行时为 [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx)。FFmpeg 由使用者或系统包管理器提供，分发自行构建的容器前需核对[实际构建选项和许可](https://ffmpeg.org/legal.html)。
- 可选语音识别模型 **SenseVoiceSmall** 由 [FunAudioLLM / SenseVoice 团队](https://github.com/FunAudioLLM/SenseVoice)提供。感谢该团队及 [sherpa-onnx 转换与发布者](https://k2-fsa.github.io/sherpa/onnx/sense-voice/index.html)。使用前请阅读[模型卡及 FunASR Model License v1.1 和相关说明](https://huggingface.co/FunAudioLLM/SenseVoiceSmall)。本项目保留模型原名与来源，安装器从[上游模型发行页](https://github.com/k2-fsa/sherpa-onnx/releases/tag/asr-models)下载并校验文件。发布包不内置这些权重。
- 可选语言模型由部署者配置。研究使用 [Qwen3-4B-Instruct-2507](https://huggingface.co/Qwen/Qwen3-4B-Instruct-2507)，没有随包分发。示例配音使用 [Kokoro-82M-v1.1-zh](https://huggingface.co/hexgrad/Kokoro-82M-v1.1-zh)。参见[样片制作记录](docs/ASSETS.md)。

以上记录用于追踪组件来源。上游模型、商标、合成素材、字体及第三方软件的权利分别适用，项目自己的许可选择不会改变第三方条款。
