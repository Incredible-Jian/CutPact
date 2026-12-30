<div align="center">

<img src="web/public/mark.svg" width="64" alt="帧契标志"/>

# 帧契 CutPact

[![构建与回归测试](https://github.com/Incredible-Jian/CutPact/actions/workflows/verify.yml/badge.svg?branch=main)](https://github.com/Incredible-Jian/CutPact/actions/workflows/verify.yml)　[![发布版本](https://img.shields.io/github/v/release/Incredible-Jian/CutPact?color=194e3b&label=release)](https://github.com/Incredible-Jian/CutPact/releases/latest)

**口播说 39 元，画面写 59 元。交片前，点开证据看一眼。**

在浏览器里核对自己的短片和封面。素材留在本机，修改意见能直接放进剪辑时间轴。<br>
个人快检 · 客户核对 · 团队复核 · 可复现的选帧实验

[**打开本机快检**](https://incredible-jian.github.io/CutPact/)　·　[**试试客户核对**](https://incredible-jian.github.io/CutPact/#feedback)　·　[**下载离线快检**](https://github.com/Incredible-Jian/CutPact/releases/download/v0.4.1/CutPact-0.4.1-portable.zip)　·　[**选帧实验室**](https://incredible-jian.github.io/CutPact/#demo=v1&lab=1)　·　[**下载发布包**](https://github.com/Incredible-Jian/CutPact/releases/latest)　·　[研究记录](docs/RESEARCH.md)　·　[English](docs/EN.md)

</div>

[![本机快检首页。点回听原声可以听见口播报 39 元，画面却是 59 元。](docs/images/quick-home.png)](https://incredible-jian.github.io/CutPact/)

**报价核对更新**　如果用过 v0.4.0 或更早的工作台，请复核含千位逗号、会员价或费用的历史商单。v0.4.1 修复了「1,299 元」被截成「299 元」的问题，遇到首购、邮费、起步价等条件时会提示人工确认。已有记录不会自动重算。[用六张价签复查](research/PRICE_CHECK.md)

## 先查一条自己的片

1. 用桌面版 Chrome 或 Edge [打开快检](https://incredible-jian.github.io/CutPact/)。选择本机视频或封面，也可以点「用样片试试」。支持 90 秒、200 MB 以内的视频和 20 MB 以内的 JPG、PNG。推荐 H.264 + AAC 的 MP4。
2. 粘贴品牌要求，确认价格、避用词及片头片尾文案，按需附上字幕。点「开始本机检查」。网页首次加载画面引擎约 30.5 MB，勾选普通话另需约 26.4 MB。用于识别的文件、文字与意见留在浏览器里。无需登录或模型密钥。
3. 点时间码回听、暂停补查，也能在画面上点明要改的位置。把意见导成图文报告，或将 SRT 放进剪辑软件的**参考字幕轨**。
4. 明天接着审同一版，保存**本版草稿**。剪辑师交回了新版本，导入**上版复查单**。两者单独保存，快检没有后台项目库。

[![本机检查结果，跳到原片听口播、看价签、给剪辑师留言](docs/images/quick-result.png)](docs/BROWSER.md)

| 想做什么 | 打开哪个版本 | 运行方式 |
|---|---|---|
| 检查自己的素材 | [网页快检](https://incredible-jian.github.io/CutPact/) · [离线快检](https://github.com/Incredible-Jian/CutPact/releases/download/v0.4.1/CutPact-0.4.1-portable.zip) | 浏览器实际运行 OCR 和普通话识别。离线 ZIP 解压后双击 `CutPact.html`，模型已内置 |
| 发给客户收意见 | [客户核对](https://incredible-jian.github.io/CutPact/#feedback) · [离线阅读器](https://github.com/Incredible-Jian/CutPact/releases/download/v0.4.1/CutPact-0.4.1-feedback.zip) | 只打开核对单、回看本机原件和汇总意见，无需识别模型。支持 12 份回复 |
| 先看看团队怎么复核 | [三版交互样片](https://incredible-jian.github.io/CutPact/#demo=v1) · [离线样片](https://github.com/Incredible-Jian/CutPact/releases/download/v0.4.1/CutPact-0.4.1-offline-demo.zip) | 展示虚构素材的预计算报告，可以看每轮取证和改稿。不能导入自己的文件 |
| 多人审片、签核、留档 | [团队工作台](https://github.com/Incredible-Jian/CutPact/releases/download/v0.4.1/CutPact-0.4.1-studio.zip) · [部署步骤](#quickstart) | 自托管 FastAPI 和 LangGraph 任务服务，支持项目权限、复核历史与审阅包 |

### 价格到底改不改？

品牌方说「商单是 39 元」，制片说「我拿到的清单是 59 元」。[打开客户核对](https://incredible-jian.github.io/CutPact/#feedback)，点 **试用示例单 → 汇总回复 → 载入两份示例回复**。两种意见留在同一个时间点，价签被标为「需讨论」，两人都想去掉的贴片才归入「建议修改」。样例使用虚构素材，打开时无需下载识别模型。

检查自己的片子后，点 **导出清单 → 生成客户核对单**。保留原件，把同一份 JSON 发给每位复核人。收回回复后导出文字汇总与 SRT 参考轨。默认不带原片、截图或内部留言。代号未经身份核验，正式批准须另走签核流程。[收发步骤、回看片段与隐私边界](docs/FEEDBACK.md)

遇到模型下载失败、字幕格式错误或重开项目的问题，可先看[快检指南和示例商单](docs/BROWSER.md)。提交[使用反馈](https://github.com/Incredible-Jian/CutPact/issues/new/choose)时请用虚构资料，保护未发布的客户信息。

## 用一分钟试完三个版本

| 样片 | 你可以怎么查 | 实际初检结果 |
| --- | --- | --- |
| [V1 · 首稿](https://incredible-jian.github.io/CutPact/#demo=v1) | 点「口播」回听，再点「画面」跳到 5.25 秒。打开第二张冲突卡 | 口播是 39 元，贴片是 59 元。商单避用词「全网最低」在 7.25–7.75 秒短暂出现 |
| [V2 · 修改](https://incredible-jian.github.io/CutPact/#demo=v2) | 打开「版本对比」，点新增问题 | 两处原问题改善。片尾变为「探索更多」，商单指定的画面文案「立即选购」证据不足 |
| [V3 · 复查](https://incredible-jian.github.io/CutPact/#demo=v3) | 检查片尾，再试「提交审阅」 | 找回指定文案。所有初检项均有匹配或抽样未见，仍须人工复核才能批准 |

**要在没有网络的会议室演示？** [下载离线交互样片](https://github.com/Incredible-Jian/CutPact/releases/download/v0.4.1/CutPact-0.4.1-offline-demo.zip)，解压后用 Chrome 或 Edge 打开 `CutPact-offline-demo.html`。三版视频、口播、取证轨迹和逐帧实验均内置，不需要安装 Python。

[![团队复核工作台，左边标出 59 元，右边保留口播 39 元与人工审阅入口。](docs/images/review.png)](https://incredible-jian.github.io/CutPact/#demo=v1)

以上时间码来自团队版预先保存的真实运行记录。快检使用独立的浏览器引擎，命中时刻及转写可能不同。演示素材、商品与语音来源见[素材记录](docs/ASSETS.md)。

## 能交给团队什么

- **一份可核对的商单**。保留原句，生成价格、指定文字、避用词、时间窗口、时长、画幅、黑场、静音和人工项。支持手动修正，在项目内按同一清单复检。可选语言模型只接收本地规则未解析的句子。
- **可回到原片的证据**。LangGraph 先扫描画面和音轨，再在有限 OCR 预算内选帧、核对、补查。点击命中框看对应帧，点击转写回听原声。原价、优惠、低置信度、缺失通道和混合金额保留给人核实。
- **指定一帧追问**。看到疑似漏检，暂停并点「补查这一帧」，逐帧微调，说明要核对哪条要求。系统保留初检和追加的截图、文字、操作者及理由。受影响的确认或豁免会重开，须写明依据再签核。
- **版本之间的差异**。以同一要求的稳定标识对齐初检变化。改进、退步和证据不足分别列示，上一版的批准不会带到新版。
- **能交接的记录**。四种角色、可选双人复核、修订号冲突检测、任务恢复、工作区配额、操作摘要链。ZIP 含可打印 HTML、证据图、CSV、待修改项 SRT、完整 JSON 与 SHA-256 清单。默认不打包客户原片。
- **可以反驳的实验**。提供生成器、冻结协议、每次选帧及失败样本。没有把对话生成的结论当作实际检测记录。

<details>
<summary>查看指定帧补查、第二版对比和取证轨迹</summary>

![在 F127 追加价格证据，初检报告仍完整保留](docs/images/reinspect.png)

![新版本修复价格却引入片尾遗漏](docs/images/compare.png)

![可逐个点击候选时刻的执行轨迹](docs/images/trace.png)

</details>

<a id="quickstart"></a>

## 启动自托管版

### Windows 发布包

1. 从 [Releases](https://github.com/Incredible-Jian/CutPact/releases/latest) 下载 `CutPact-0.4.1-studio.zip` 并解压到可写目录。预先安装 64 位 Python 3.12 或 3.13，以及包含 ffprobe、libx264 和 AAC 的 FFmpeg，并加入 PATH。主要验证环境为 Python 3.12。
2. 双击 `start-with-speech.cmd` 运行完整体验。首次会安装锁定的依赖，下载并校验约 158 MiB 的 SenseVoiceSmall 压缩包。仅需画面检查可用 `start.cmd`，口播相关项会提示证据不足。首次联网安装完成后，核心分析可离线运行。大文件下载受限时可以[离线安装语音模型](docs/OPERATIONS.md#offline-model)。
3. 打开 [本机工作台](http://127.0.0.1:8793)，右上角点击「开始审片」，设置管理员，无默认密码。新建项目 → 填入样例 → 解析要求 → 逐项检查并确认 → 依次提交 `examples/yuzu-v1.mp4` 至 `yuzu-v3.mp4`。每次分析完成后再加下一版。

只想看交接效果，可直接[下载 V1 的离线审阅包](https://github.com/Incredible-Jian/CutPact/releases/download/v0.4.1/CutPact-0.4.1-sample-review.zip)，解压打开 `index.html`。不含原片和客户数据。

**发布包内置前端，无需 Node 或付费模型密钥。** 请留出足够的磁盘空间。启动器只写入本项目的 `.runtime`、`.data`、`models` 等本地目录。源代码 ZIP 不含编译后的页面。

### 从源码运行

需要 Python 3.12、Node.js 22.12+、FFmpeg。以下命令适用于已激活 Python 3.12 的环境。

```bash
git clone https://github.com/Incredible-Jian/CutPact.git
cd CutPact
python launch.py --speech
```

已有隔离环境可以直接运行以下命令。

```bash
python -m pip install -r requirements-dev.txt
npm --prefix web ci
npm --prefix web run build
python -m scripts.fetch_asr
python -m scripts.doctor
python -m cutpact
```

Docker Compose、反向代理、离线模型、备份和故障恢复参见[运行手册](docs/OPERATIONS.md)。自托管版默认为单机小团队试点，先阅读[安全边界](SECURITY.md)。

## 给第一支试用团队

[下载双人试点工具包](https://github.com/Incredible-Jian/CutPact/releases/download/v0.2.0/CutPact-0.2.0-pilot-kit.zip) · [字段与试点方法](docs/PILOT.md) · [源文件](examples/pilot-workbench.html)

完整解压，先看两页试用指南，再用 Chrome 或 Edge 打开「02-离线试点评估.html」。先为两位审核人生成独立任务单，协调人再把每支片的两份记录配对。可导入导出 CSV、逐条查新增漏检、分开计算操作与等待时间，并按自己填的假设试算成本。关闭前先导出，表内不需要客户原片。工具包与自托管工作台分开下载。

<details>
<summary>查看为什么两组召回率相同，仍可能新增漏检</summary>

![离线试点表展示虚构记录，两组召回率相同，辅助组多找到一项又漏掉另一项](docs/images/pilot.png)

</details>

## 浏览器里能看见和听见多少

- **短贴片。** [WebFlash 首轮](research/WEBFLASH.md)用 72 支独立生成的短片，每种策略每片限 10 次 OCR。48 个目标中，等间隔定位到 21 个，普通快检定位到 30 个。只闪一帧的 8 个目标，普通快检仅定位到 1 个。[第二轮](research/WEBFLASH_2.md)换一批 72 支片，普通模式定位到 27/48，逐帧浏览 34/48。仅出现 1–2 帧的目标从 3/16 到 11/16，仍有两支片只有普通模式找到了。
- **口播。** [普通话合成小测](research/BROWSER_SPEECH.md)包含 54 段短句。量化前后各读对 41/48 组金额和 10/12 个否定线索。两者都曾把“十九点九元”听成“九点九元”。金额请点击原声复核。

[![逐帧复查第 027 支实验片，普通抽查跳过了只出现一帧的“售价 29 元”，逐帧模式在 2.938 秒读到了它。](docs/images/webflash.png)](https://incredible-jian.github.io/CutPact/webflash/#027)

[复查第 027 支 · 一帧的价签](https://incredible-jian.github.io/CutPact/webflash/#027)　·　[看第 002 支反例](https://incredible-jian.github.io/CutPact/webflash/#002)　·　[打包下载全部 72 支实测片与离线查看器](https://github.com/Incredible-Jian/CutPact/releases/download/v0.4.1/CutPact-0.4.1-webflash2.zip)

实验数据由程序生成，没有使用客户片。两种产品的推理引擎、输入分布、OCR 预算都不同，下面的团队版结果单独计算。

## 为什么要专门研究选帧

一条短片可能有数百帧，错误价格只闪一瞬。在第一批低难度片上，旧策略看起来很好。换成小字和快速切换的 60 支难例后，旧策略只定位到 10/40 个目标。复盘发现这 30 次漏检都出在取帧阶段。于是增加逐帧低清扫描，寻找短时出现的局部笔画变化，再用新一批数据验证。

[![选帧实验室。可查看四组方法分别选择的 8 帧，以及新方法漏掉的反例。](docs/images/lab.png)](https://incredible-jian.github.io/CutPact/#demo=v1&lab=1)

**独立合成留出集 FlashCheck-H** · 108 支、每支 8 秒、24 fps。72 个错误价格或指定避用词事件，36 个阴性对照。每支每组恰好 8 次 OCR。报警且支撑帧落在真实区间才算定位命中。

| 同一批视频 | 定位命中 / 72 | 定位召回 | 阴性误报 / 36 | 本机分析中位耗时 |
|---|---:|---:|---:|---:|
| 等间隔取帧 | 31 | 43.1% | 0 | 3.30 秒 |
| 原有变化与覆盖策略 | 28 | 38.9% | 0 | 3.28 秒 |
| 提高到 24 Hz，屏蔽笔画信号 | 28 | 38.9% | 0 | 4.10 秒 |
| **逐帧笔画变化引导** | **61** | **84.7%** | **0** | **4.14 秒** |

相对均匀取帧增加 41.7 个百分点，视频级配对重抽样 95% 百分位区间为 29.2–54.2 个百分点。仍有 11 个漏检，其中 8 个来自描边字。第 073 号是旧方法赢的反例。OCR 次数相同，CPU 成本不同。**这是合成短时文字定位实验，未衡量真实广告通过率、客户节省工时或收入。**

**亲手复查一次漏检。** 打开[选帧实验室](https://incredible-jian.github.io/CutPact/#demo=v1&lab=1) →「四组都漏检」→「补读当前帧 · F101」。四组都错过了只出现一帧的“限时加赠”。已知真值后再读这一帧能找回文字，说明这一次失败发生在选帧阶段。补读使用另外保存的 OCR 记录，计分仍为 61/72。

<details>
<summary>查看这个反例的逐帧记录</summary>

![第 014 支样片的 32 个取帧点均在真实事件之外，补读 F101 找回文字](docs/images/lab-recheck.png)

</details>

```bash
python -m scripts.verify_research
python -m pytest -q
npm --prefix web test
```

校验脚本会从 240 支合成片、6,048 次 OCR 调用的已保存记录重新计算三组统计，不会重新调用模型。完整重跑、字体差异、配对统计和带模型的商单小测见[研究说明](docs/RESEARCH.md)。浏览器测试需先安装 Playwright 支持的浏览器，详见[贡献与测试](CONTRIBUTING.md)。

## 代码入口

| 想了解的部分 | 从这里开始 |
|---|---|
| 本机快检 | [取帧和回查](web/src/quick/analyze.ts) · [本地推理](web/src/quick/engine.worker.ts) · [证据判定](web/src/quick/verdict.ts) · [快检回归](web/quick-tests/review.spec.ts) |
| 有限预算的二次取证 | [LangGraph 图](cutpact/agent.py) · [笔画变化](cutpact/vision.py) · [媒体工具](cutpact/media.py) |
| 原句约束和判定边界 | [商单解析](cutpact/brief.py) · [结构与标识](cutpact/schema.py) · [判定及版本差异](cutpact/verdict.py) |
| 人工审批、异步任务和导出 | [路由](cutpact/api.py) · [任务处理](cutpact/worker.py) · [补查与重开](cutpact/supplements.py) · [审阅包](cutpact/reports.py) |
| 工作台与交互实验 | [React](web/src) · [浏览器验收](web/tests/review.spec.ts) · [可复现研究](research) |
| 试点与恢复 | [配对工时与漏检统计](scripts/pilot_metrics.py) · [双人试点模板](examples/pilot-template.csv) · [离线快照](scripts/snapshot.py) |
| 研究和试点 | [论文与方法](docs/LITERATURE.md) · [架构决策](docs/ARCHITECTURE.md) · [试点方案](docs/PILOT.md) |

## 使用边界

只核对项目中确认的文字与技术要求。中文识别会受口音、字号、压缩、旋转、转场和背景干扰影响。没有安装语音模型就不能证明口播内容。系统没有验证商品事实、法规或平台投放资格。团队版源片代理会转换为 24 fps，极短事件可能在转码时丢失。高风险场景请逐帧核对原文件。

本项目公开源码用于查看与评估。第三方模型、依赖、代码授权和素材说明见 [RIGHTS.md](RIGHTS.md)。请勿向公开问题区上传客户视频、凭据或日志原件。
