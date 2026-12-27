# 安全边界与问题报告

适用版本为 0.2 系列。首选场景是单机与可信工作室的小范围试点。请勿直接开放公网注册或接收匿名用户视频。GitHub Pages 只展示虚构样片。

## 已实施的保护

- 登录使用 Argon2id 密码哈希、服务端会话、12 小时有效期和 HttpOnly、SameSite=Strict Cookie。已认证写请求还检查 CSRF 令牌。写请求核对存在的 Origin 和跨站标志。反向代理必须显式指定外部来源、主机白名单及安全 Cookie。参照 [OWASP 密码存储](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) 与[会话管理](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)。
- 逐请求检查工作区成员和角色。媒体路径由服务端控制，仅允许读取已完成版的代理和指定格式的帧。没有公共原片地址。项目取证、审批、导出和成员变动会留下记录。参照 [OWASP 授权指南](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html)。
- 补查图片与记录存入本机数据库。补查仅对拥有审阅权限的成员开放，推理前后核对工作区权限及版本。每版上限 12 条。导出及备份会包含截图、旧决定和自由文本，分享前请检查是否含有敏感信息。
- 请求体、容器、媒体流、尺寸、片长、帧数、待处理数与原片配额受限。FFmpeg 只使用程序指定的解复用器和本地文件协议，参数以数组传递。代理去除外来元数据和多余轨道。参照 [OWASP 文件上传](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html) 与 [FFmpeg 协议文档](https://ffmpeg.org/ffmpeg-protocols.html)。
- 页面采用同源策略及 CSP。HTML 导出转义可变内容，CSV 对公式前缀作防护。语言模型默认未启用，模型响应需要结构和原句校验。运行时不需要把视频上传给大模型。

## 已知风险与试点要求

1. **依赖告警**。2026-12-27 的运行依赖核查报告 Pillow 13.0.0 存在 [CVE-2026-137940 / GHSA-rr9w-vmjp-9cg9](https://github.com/advisories/GHSA-rr9w-vmjp-9cg9)。当次扫描无已发布修复版本。程序和已检查的 OCR 包未使用该公告涉及的 ImageMath 运算。此处仍保留告警，在接入新的图片处理逻辑或更新依赖前应重新核对并回归。一次依赖扫描不能证明整体安全。
2. **媒体隔离**。FFmpeg、OpenCV 与本机推理库是复杂的原生组件。单机启动器与 Web 服务共享系统权限，Compose 有非 root 用户和资源限制，仍未提供独立转码沙箱。只处理可信来源的素材，生产前隔离媒体处理、控制出站网络、定期更新系统库，并独立审计。
3. **数据保留**。数据库、原片、代理、快照与导出在本机以可读文件保存。使用加密磁盘、限定目录 ACL 和受控备份。删除项目会隐藏记录、清除主要内容并尝试移除媒体，仍可能存在审计标识、摘要、日志、SQLite 空闲页与历史备份。没有介质安全擦除保证。
4. **信任与身份**。首个本机用户可创建管理员。有其他本机用户或反代时，启动前务必设置随机初始化码。没有 SSO、MFA、托管密钥或恢复邮件。工作区摘要链与 ZIP 文件校验不具备第三方签名的不可抵赖性。
5. **结果风险**。抽样可能漏掉错误，语音可能识别错误，代理可能丢帧。模型返回包含原文也可能误解意图。主动核实金额、价格条件、声明和关键画面。系统不能颁发法律、广告或平台合规结论。

## 报告

优先使用 [GitHub 私密报告入口](https://github.com/Incredible-Jian/CutPact/security/advisories/new)。若不可用，只在公开 Issue 中请求建立私密联系，不附敏感细节。提供受影响版本、部署方式、影响范围和最小化的虚构样例。请勿上传真实客户素材、账号、日志原件、Cookie、API 密钥或工作区快照。
