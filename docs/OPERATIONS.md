# 运行、交接与恢复手册

推荐先使用[交互样片](https://incredible-jian.github.io/CutPact/)，确认流程符合需要，再在一台可信设备上运行自托管版。请先阅读[安全边界](../SECURITY.md)与[第三方说明](../RIGHTS.md)。下面的命令均在解压目录或仓库根目录执行。示例中的本机地址仅供本机访问。

## 1 · Windows 发布包

1. 从 [Releases](https://github.com/Incredible-Jian/CutPact/releases/latest) 同时下载工作台 ZIP 与 `SHA256SUMS.txt`。用 `Get-FileHash .\CutPact-0.4.0-studio.zip -Algorithm SHA256` 比对摘要。校验文件与 ZIP 来自同一发布渠道，核对能发现下载损坏，不能代替签名。
2. 将 ZIP 完整解压到本机可写目录。使用 64 位 Python 3.12，确保 `py -3.12 -V`、`ffmpeg -version` 和 `ffprobe -version` 可运行。FFmpeg 需包含 libx264、AAC 编码器。安装工具后请重新打开终端以加载 PATH。
3. 双击 `start-with-speech.cmd` 或运行 `py -3.12 launch.py --speech`。只需画面检查可双击 `start.cmd`。依据锁文件安装至独立的 `.runtime`。首次准备需能访问 Python 包源，可选 ASR 另从上游下载并校验。启动时的诊断不会上传使用记录。
4. 访问 [127.0.0.1:8793](http://127.0.0.1:8793)，点击「开始审片」。首次需创建管理员，密码至少 12 位。不要多人共用账号。安装器不提供默认账号。多人共用的主机首次启动之前请设置随机 `CUTPACT_SETUP_CODE`，并将值保存在私有密码管理器。
5. 关闭服务请在启动窗口按 Ctrl+C。保留 `.data` 以及已有模型。升级前停止进程并做快照，解压到新目录后用恢复命令接入副本，同时保留原目录以便回退。

只验证安装可执行 `py -3.12 launch.py --prepare` 或 `start-with-speech.cmd --prepare`。加入 `--speech` 可同时准备口播引擎，`--no-browser` 可关闭自动开页。首次安装结束后，原生发布包中的 Python 管理命令应使用 `.\.runtime\Scripts\python.exe`。后文用 `python` 表示已安装项目依赖的解释器。源码方式另需 Node.js 22.12+，见[开发说明](../CONTRIBUTING.md)。

**从 0.2 升到 0.3**　团队版数据库结构版本仍为 2。停止旧进程，备份并在新目录演练恢复。网页快检不会连接团队数据库。草稿、复查单与导出的人工意见需单独保管。

**从 0.1 升到 0.2**　先按第 6 节停止服务并备份。用 0.2 的恢复工具把旧快照还原到新目录，指向副本首次启动会自动把数据库从版本 1 升到 2，新增补查表。旧审阅不变。回退请启动旧程序并指向保留的旧数据，切勿让旧版打开升级后的库。切换后新增的记录不会自动同步回旧副本。

## 2 · 用三版样片做验收

新建项目，在商单中点击填入样例，检查 7 条要求和时间窗口，再确认建项。依次上传 `examples/yuzu-v1.mp4`、`yuzu-v2.mp4` 和 `yuzu-v3.mp4`。同一项目一次只处理一版。未安装语音模型时请预期口播证据不足。

| 步骤 | 有语音模型时应看到的内容 |
|---|---|
| V1 | 一条 39 与 59 元的冲突、一条“全网最低”命中。点两张证据卡能独立跳转和回听 |
| V2 | 版本对比可见两处改善与一处新增问题。片尾只读到了“探索更多” |
| V3 | 指定的片尾文案恢复。审核人需逐条确认，存在待修改项不能批准 |
| 导出 | 导出 ZIP 并解压打开 `index.html`。可打印成 PDF。把 `review-markers.srt` 作为临时参考字幕轨导入剪辑器，交片前移除 |

**复验补查**　V1 在 5.25 秒处暂停，点「补查这一帧」后前进一帧至 F0127，选择价格条款，填写理由并提交。检查截图中“59 元”与初检并列显示。已确认或豁免的对应条款会重开，提交新判断必须写依据。已终审的版本不可追加。每版单独允许 12 条补查。导出时检查 ZIP 内的 `supplements/`、JSON、CSV 和待处理 SRT 标记。公开演示只在页面内模拟这一过程，刷新后重置。

用 `python -m scripts.verify_bundle review.zip --source examples/yuzu-v1.mp4` 验证首版审阅包，其他版本请换成对应原片。报告内含商单、复核意见、文件名和截图，应视作客户资料。审阅 ZIP 不包含原片。独立示例报告无需登录即可从发布页下载。

## 3 · 单机 Compose

准备 Docker Engine 和 Compose v2。把 `.env.example` 复制为本地 `.env`，将 `CUTPACT_SETUP_CODE` 设为私有随机值，可通过 `python -c "import secrets; print(secrets.token_hex(24))"` 在本地生成。禁止把该文件提交或发给外部人员。Compose 强制需要非空初始化码，原生 Python 则读取进程环境变量，不自动读取 `.env`。

```bash
# Optional on the host, before starting the service
python -m scripts.fetch_asr
docker compose config --quiet
docker compose up --build -d --wait
docker compose exec -T studio python -m scripts.doctor
docker compose ps
```

Compose 只将 8793 映射到主机回环地址。运行用户为 11001，根文件系统只读，媒体放在命名卷 `studio-data`，宿主机 `models` 以只读方式挂载。配置了 4 GiB 内存上限与 640 MiB 临时目录。`docker compose stop` 停止容器并保留卷，不要在需要数据时执行带卷删除的操作。

局域网多用户访问应先配置可信反向代理与 TLS。保留真实 Host，限制访问地址，在代理侧设置上传上限、稳定的 Content-Length、请求超时和速率限制。配置 `CUTPACT_HOSTS=studio.example.org,127.0.0.1,localhost`、`CUTPACT_PUBLIC_ORIGIN=https://studio.example.org` 与 `CUTPACT_SECURE_COOKIE=1`，将示例主机替换为实际域名。保留回环主机名供健康检查使用。应用不会直接信任转发头。同源站点部署在域名根目录。

## 4 · 运行选项

| 环境变量 | 默认值或行为 |
|---|---|
| `CUTPACT_DATA`、`CUTPACT_MODELS` | 原生默认使用项目的 `.data`、`models`。生产应显式指向权限受限的本机目录 |
| `CUTPACT_BIND`、`CUTPACT_PORT` | 127.0.0.1 和 8793。启动器只用回环地址 |
| `CUTPACT_SETUP_CODE` | 首个管理员的初始化码。在共享机器或代理后务必启用 |
| `CUTPACT_FOUR_EYES` | `1` 时提交人不能确认、豁免或批准自己提交的版本。先配置另一名审核人 |
| `CUTPACT_WORKSPACE_MIB` | 默认每工作区 2048 MiB 原片配额。代理、截图、数据库、临时文件和备份另计 |
| `CUTPACT_SCAN` | `precise` 逐帧低清扫描。`adaptive` 改为 8 Hz 候选，可能遗漏瞬时贴片 |
| `CUTPACT_WORKER` | `1` 在 API 进程中启动后台处理器。原生分离运行时 API 设为 `0`，同机另起 `python -m cutpact.worker`，两边使用相同数据、模型目录和分析选项 |
| `CUTPACT_LLM_BASE`、`CUTPACT_LLM_MODEL`、`CUTPACT_LLM_KEY` | 默认未启用。可配置兼容聊天补全及 JSON 输出的本机服务。密钥只用服务端环境提供 |

上传接受 MP4、MOV、M4V、WebM，单条 0.5–180 秒、最高 250 MiB、最大 3840×2160 等量像素、长边不超过 4096、最多 10,800 帧。单工作区在排队和处理中的版本共不超过 8 个。可用空间低于 512 MiB 会拒收。建议保持更大的磁盘余量。每项目最多 24 条要求，商单最多 4,000 字，每句最多 400 字。

| 操作 | 管理员 | 编辑 | 审核人 | 查看者 |
|---|:---:|:---:|:---:|:---:|
| 查看、回放与导出 | ✓ | ✓ | ✓ | ✓ |
| 建项、解析、上传、取消、重试 | ✓ | ✓ | | |
| 确认、退修、豁免或批准 | ✓ | | ✓ | |
| 成员、删除项目、查看审计 | ✓ | | | |

查看者也可以导出。若项目禁止外带，应当在受控设备上限制下载与文件流转。首次创建的成员请通过安全渠道交接临时密码，登录后修改。

<a id="offline-model"></a>

## 5 · 本机模型与离线使用

[语音安装脚本](../scripts/fetch_asr.py)只取指定归档中的 `model.int8.onnx` 与 `tokens.txt`。已联网安装的机器可将经过核对的 `models/sensevoice` 目录离线移入指定模型目录。原生环境执行 `python -m scripts.doctor` 检查是否真正加载。下载失败不会自动替换成云端识别。安装器会尝试续传网络中断的下载。若当前网络不适合下载大文件，可在另一台联网设备从 [k2-fsa 官方归档](https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2025-09-09.tar.bz2) 取得文件，拷到审片电脑，运行 `python -m scripts.fetch_asr --archive /path/to/model.tar.bz2`。请把示例路径换成实际文件路径。脚本校验归档长度、归档 SHA-256 和两个模型文件的摘要，校验不通过时保留现有模型。

若已有本机 llama.cpp 与符合授权的 GGUF 文件，可参考以下原生命令。只为解析商单需要，自托管工作台及取证流程可以独立运行。

```bash
llama-server -m /path/to/model.gguf --host 127.0.0.1 --port 18953 -t 5 -c 4096 -ngl 0 --parallel 1 --alias cutpact-qwen --no-webui
```

另开 PowerShell，在启动工作台前设置如下变量。

```powershell
$env:CUTPACT_LLM_BASE = "http://127.0.0.1:18953/v1"
$env:CUTPACT_LLM_MODEL = "cutpact-qwen"
py -3.12 launch.py
```

勾选模型辅助解析才发送未识别句子。接入外部服务前需确认商单允许离开本机及对方的数据使用约定。不要在前端或 Git 仓库里写令牌。Compose 默认不透传模型变量，若要启用，在私有覆盖配置中为 studio 明确加入这些环境变量。容器中的 `127.0.0.1` 指向容器自身。

## 6 · 可验证的离线快照

先让队列完成，停止 API 和所有处理器。备份包含客户素材、商单、密码哈希与审阅意见，**不加密**。使用可信、加密且与源目录分离的存储。只恢复自己控制的快照。下面的示例在当前项目的 `.data` 下读取主库，输出目录必须尚不存在。

```bash
python -m scripts.snapshot create ../private-backups/studio-01
python -m scripts.snapshot check ../private-backups/studio-01
python -m scripts.snapshot restore ../private-backups/studio-01 ../restored-studio-01
```

[快照脚本](../scripts/snapshot.py)拒绝运行中或排队中的记录，检查 SQLite 完整性、外键、审计链、原片摘要、报告内部证据指纹、补查记录与截图及实际引用文件。它排除登录会话、尝试记录、心跳、临时上传、无主媒体和可重新计算的检查点。先在新目录校验再发布副本，不覆盖现有目录。模型、配置与外部密钥另行保管。摘要用于一致性核对，不能验证外部来源。

恢复后把 `CUTPACT_DATA` 指向新目录，在隔离端口启动并重新登录，抽查权限、版本、回放、审计和导出。确认无误再切换。失败时停止新实例，继续使用保留的旧目录。Compose 用户可在宿主机先停止服务，使用 `docker compose cp studio:/var/lib/cutpact/. ./private-volume-copy` 将完整数据复制到新的受控目录，原生安装依赖后把 `CUTPACT_DATA` 指向该目录运行快照流程。恢复时先在新环境验证，并确认挂载目录对容器用户 11001 可写。

## 7 · 排障

| 现象 | 检查 |
|---|---|
| `/api/health` 的 `worker` 为 false | 先等处理器首次心跳。确认未禁用后台进程、存储可写且指向同一个数据库。`ok` 只表示基本响应与媒体命令可用 |
| 没有口播结果 | 检查原片是否有音轨、`scripts.doctor` 是否显示 SenseVoiceSmall。补装权重后重新提交为新版本 |
| 请求返回 403 或 409 | 核对 Cookie、外部 Origin 和角色，刷新后重读最新修订号。不要用旧意见直接覆盖并发变更 |
| 分析中断 | 处理器重新启动后可在 100 秒租约到期后接管。多次中断后查看错误，检查磁盘、FFmpeg 和模型再手动重试 |
| 安装包打不开或缺库 | 检查 Python 版本、PATH、可写目录和网络。源码版需要 Node，发布包已包含页面。不要关闭证书校验 |
| 空间一直增长 | 配额只算原片。独立检查代理、证据帧、旧快照与导出。删除项目前先确认客户保留要求，项目删除不可在界面撤销 |

如需反馈问题，只提交版本号、去身份化的复现步骤和请求编号，不要把客户文件、初始化码、完整日志或数据目录放入 Issue。
