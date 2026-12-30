"""Bundle the model-free, network-disabled customer feedback reader."""

from __future__ import annotations

import argparse
import hashlib
import html
import re
import zipfile
from pathlib import Path

from cutpact import __version__
from scripts.offline_demo import MIME, b64
from scripts.portable_check import WEB, safe_read

ASSETS = ("mark.svg", "showcase/v1/f00126.jpg", "showcase/v1/f00181.jpg")
INTRO = """帧契 CutPact · 客户核对

用 Chrome 或 Edge 打开 CutPact-Feedback.html。可先断网，不需要下载识别模型。
这份工具用于回复、汇总和回看，不会运行画面或语音识别。请从项目正式发布页取得阅读器。
请仅处理可信来源的 JSON，不要运行陌生人发送的程序或网页附件。

收件人
选“打开核对单”，导入文件名以 request.json 结尾的文件。
逐项选择意见并填入代号，下载回复，把文件名以 reply.json 结尾的文件发回。
原核对单可能含缩略图、客户文案与时间码。回复里只带单号校验信息、代号及本人意见。
未选择的条目会留空。关闭页面前请自行保存需要保留的内容。
若发起人允许校验，可选本机同一份原片回看。转码、重导出或文件内容不同均无法匹配。

发起人
在帧契快检中选择“导出清单 → 生成客户核对单”。只发一份原件并保留副本。
用此阅读器打开同一份原件，点“汇总回复”。可以一次添加多份回复并导出汇总。
每次重新生成都会产生新单号。核对单不验证复核人身份，不能代替人工签核。
如需先试用，可点击“试用示例单 → 汇总回复 → 载入两份示例回复”。

https://github.com/Incredible-Jian/CutPact
"""


def render(dist: Path) -> str:
    shell = safe_read(dist, "feedback.html").decode()
    script = re.search(
        r'<script type="module" crossorigin src="\./(assets/feedback-[\w-]+\.js)"></script>', shell
    )
    style = re.search(r'<link rel="stylesheet" crossorigin href="\./(assets/feedback-[\w-]+\.css)">', shell)
    if not script or not style or len(list((dist / "assets").iterdir())) != 2:
        raise ValueError("Expected a model-free feedback entry point with one script and one stylesheet")
    js = safe_read(dist, script[1]).decode()
    css = safe_read(dist, style[1]).decode()
    if (
        any(
            bad in js.lower()
            for bad in ("</script", "onnxruntime", "voice-zh-q8", "engine.worker", "new worker(")
        )
        or "</style" in css.lower()
    ):
        raise ValueError("Unexpected code or model in feedback bundle")
    if "cutpact.request/1" not in js or "cutpact.reply/1" not in js:
        raise ValueError("Request or reply reader missing")
    token = b64(hashlib.sha256(js.encode()).digest())
    csp = (
        "default-src 'none'; base-uri 'none'; form-action 'none'; "
        f"script-src 'sha256-{token}'; style-src 'unsafe-inline'; "
        "img-src blob: data:; media-src blob:; connect-src 'none'; worker-src 'none'; object-src 'none';"
    )
    shell = shell.replace(
        '<meta charset="UTF-8" />',
        f'<meta charset="UTF-8" /><meta http-equiv="Content-Security-Policy" content="{csp}">',
    )
    icon = b64(safe_read(dist, "mark.svg"))
    shell = shell.replace('href="./mark.svg"', f'href="data:image/svg+xml;base64,{icon}"')
    shell = shell.replace(style[0], f"<style>{css}</style>").replace(script[0], "")
    if csp not in shell or 'src="./' in shell or 'href="./' in shell or "</body>" not in shell:
        raise ValueError("Unexpected feedback shell")
    blocks = []
    for name in ASSETS:
        data = safe_read(dist, name)
        if data != safe_read(WEB / "public", name):
            raise ValueError("Stale public sample: " + name)
        blocks.append(
            f'<script type="application/octet-stream" id="sample:./{name}" data-mime="{MIME[Path(name).suffix]}">{b64(data)}</script>'
        )
    notices = html.escape(safe_read(WEB / "public", "THIRD-PARTY-NOTICES.txt").decode())
    blocks.append(f'<template id="third-party-notices">{notices}</template>')
    blocks.append(f'<script type="module">{js}</script></body>')
    result = shell.replace("</body>", "".join(blocks))
    if len(result.encode()) > 1_500_000:
        raise ValueError("Unexpected feedback payload size")
    return result


def write(out: Path) -> Path:
    out.mkdir(exist_ok=True, parents=True)
    name = "CutPact-Feedback.html"
    reader = render(WEB / "feedback-dist")
    (out / name).write_text(reader, encoding="utf8", newline="\n")
    archive = out / f"CutPact-{__version__}-feedback.zip"
    with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as z:
        z.writestr(name, reader.encode())
        z.writestr("打开前请读.txt", INTRO.encode("utf-8-sig"))
        z.writestr("THIRD-PARTY-NOTICES.txt", safe_read(WEB / "public", "THIRD-PARTY-NOTICES.txt"))
    print(f"Offline review reader: {len(reader.encode()):,} bytes, no models, no network.")
    return archive


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=WEB.parent / "delivery/feedback")
    write(parser.parse_args().output)
