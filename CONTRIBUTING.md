# 本地开发和验证

复现问题时请用虚构素材、版本号、操作步骤、预期与实际结果。敏感问题见 [SECURITY.md](SECURITY.md)。提供改动前请先了解[权利说明](RIGHTS.md)。

推荐 64 位 Python 3.12、新的虚拟环境、Node 22.12+、FFmpeg 和 ffprobe。Linux 运行 OpenCV 需要相应的 GL、GLib 与 OpenMP 库。生成研究样片还需中文字体。

```bash
python -m pip install --only-binary=:all: -r requirements-dev.txt
python -m pip check
npm --prefix web ci
npm --prefix web run build
npm --prefix web run showcase
python -m scripts.web_models
npm --prefix web run test:logic
ruff check cutpact scripts tests research launch.py
ruff format --check cutpact scripts tests research launch.py
python -m scripts.doctor
python -m scripts.verify_research
python -m pytest -q -m "not speech"
```

可选的真实语音链路测试需要运行 `python -m scripts.fetch_asr`，随后执行 `python -m pytest -q`。测试使用临时数据目录。默认没有语音权重时相应测试会跳过。重新生成公开样例需要显式执行 `python -m scripts.build_demo`，该命令会改写展示数据，提交前务必核对差异。

浏览器验收会另起仅监听回环端口 18937 的测试服务，覆盖窄屏、键盘可达的控件、可访问性扫描、实验回放、真实上传、复核、成员与导出。需要能播放 H.264 的浏览器。已有 Google Chrome 时，PowerShell 可用以下命令。

```powershell
$env:CUTPACT_CHROME = "chrome"
$env:CUTPACT_TEST_PYTHON = (Get-Command python).Source
npm --prefix web test
```

在 Linux 可用 `CUTPACT_CHROME=chrome npm --prefix web test`。也可在 web 目录执行 `npx playwright install chromium`，具体浏览器发行版需支持样片编码。设置 `CUTPACT_TEST_URL` 指向已部署的静态演示时会跳过写入测试。不要将测试账号创建在真实工作区。

### 打包离线交互演示

```bash
npm --prefix web run offline
python -m scripts.offline_demo
```

这两步从虚构样片生成一个可直接打开的 HTML 和一个带第三方声明的 ZIP，保存在被忽略的 `delivery/offline`。单页将静态素材按需解码为浏览器 Blob，限制网络与可执行脚本。文件模式的 Playwright 测试会主动关闭浏览器网络。它不会创建账号、写入审批或接收客户文件。PowerShell 验收命令如下。

```powershell
$env:CUTPACT_CHROME = "chrome"
$env:CUTPACT_TEST_URL = ([uri](Resolve-Path delivery/offline/CutPact-offline-demo.html).Path).AbsoluteUri
npm --prefix web test
Remove-Item Env:CUTPACT_TEST_URL
```

### 网页与单文件快检

构建网页后先运行 `python -m scripts.web_models`，它会校验模型、词表和 WebAssembly 的字节并放在同源目录。测试需要桌面 Chrome 和本机文件权限。PowerShell 例子如下。

```powershell
$env:CUTPACT_CHROME = "chrome"
npm --prefix web run test:quick
npm --prefix web run portable
python -m scripts.portable_check
$env:CUTPACT_QUICK_URL = ([uri](Resolve-Path delivery/portable/CutPact.html).Path).AbsoluteUri
npm --prefix web run test:quick
Remove-Item Env:CUTPACT_QUICK_URL
```

首次运行会检查真实像素与语音、补查和意见导出、重开本版草稿、跨版本复查、失败降级与设备布局。第二次以文件模式断网运行，网络故障注入的三个场景仅属于网页构建。正式站点访问只请求同源静态资源。检查、操作和导出请用虚构文件。

### 单文件客户核对

```powershell
npm --prefix web run feedback
python -m scripts.feedback_reader
$env:CUTPACT_CHROME = "chrome"
$env:CUTPACT_REPLY_ONLY = "1"
$env:CUTPACT_QUICK_URL = ([uri](Resolve-Path delivery/feedback/CutPact-Feedback.html).Path).AbsoluteUri
npm --prefix web run test:quick -- feedback.spec.ts -g "customer review works|private original"
Remove-Item Env:CUTPACT_REPLY_ONLY, Env:CUTPACT_QUICK_URL
```

阅读器不含模型。文件模式下，测试断网打开示例单、汇总相反意见、拒绝不同单号和重复代号，并用两版视频验证本机回看。生成真实封面核对单的测试在网页和完整离线快检中运行。协议与边界参见[客户核对](docs/FEEDBACK.md)。

### WebFlash 2 实验查看器

[下载实测输入](https://github.com/Incredible-Jian/CutPact/releases/download/v0.3.0/CutPact-0.3.0-webflash2.zip)，完整解压到 `.data`，确认存在 `.data/WebFlash-2/clips/000.mp4`。执行下面的命令。生成器会核对全部视频哈希。查看器与快检构建独立，重新生成网页时请最后再构建查看器。

```powershell
python -m scripts.webflash_viewer --clips .data/WebFlash-2/clips --output web/showcase-dist/webflash
$env:CUTPACT_TEST_EVERY_CLIP = "1"
node web/check-webflash.cjs web/showcase-dist/webflash/index.html
```

### 打包自托管工作台

独立试点表位于 `examples/pilot-workbench.html`，无构建步骤。安装上述浏览器依赖后，从仓库根目录运行 `node web/check-pilot.cjs`。使用已安装 Chrome 时将 `CUTPACT_CHROME` 设为 `chrome`。如需指定 Python 解释器，将 `CUTPACT_TEST_PYTHON` 设为完整路径。测试使用离线浏览器验证两份任务单、录入、回读、错误表拒绝、打印行为和成本试算，调用 `scripts.pilot_metrics` 独立核对结果。

工作台、离线样片与报告样例可用 `python -m scripts.package_release --output .studio/release-build` 组包。追加 `--include-portable --include-feedback` 纳入离线快检和客户核对阅读器。另有当次实测片时追加 `--webflash-clips .data/WebFlash-2/clips`，随包生成第六个 ZIP 与统一校验表。使用干净的已提交版本，先完成上述构建和测试，并选择尚不存在的输出目录。脚本从当前 Git 提交和已编译前端组包，独立核对样例报告的初检、补查与原片摘要。工作台、离线交互样片和审阅样例的 SHA-256 均在同一个清单中。

如要重建逐帧演示，在干净的工作副本上运行 `python -m scripts.build_replays`。已有记录的版本、源片摘要和长度必须一致才会跳过。构建器拒绝替换不匹配的记录。需要更换公开素材时，保留旧记录副本并为新素材准备空输出目录。与评测分开核对 `tests/test_replays.py` 和 `tests/test_research.py`。

查看 [.github/workflows/verify.yml](.github/workflows/verify.yml) 了解 Ubuntu 与容器的检查流程。研究改动先冻结协议、约束、负例与预期指标，另选输出目录，保留不理想的结果。禁止把个人数据、真实商单、私有权重、本机绝对路径或凭据放入公开仓库。
