"""Build the self-contained browser checker, with no server or runtime installation."""

from __future__ import annotations

import argparse
import hashlib
import html
import re
import tempfile
import zipfile
from pathlib import Path

from cutpact import __version__
from scripts.offline_demo import MIME, b64
from scripts.web_models import VOICE, WASM, WEB, stage

SAMPLES = (
    "mark.svg",
    "showcase/v1/f00126.jpg",
    "showcase/v1/f00181.jpg",
    "showcase/v2/f00246.jpg",
    "showcase/v1/proxy.mp4",
    "showcase/v2/proxy.mp4",
    "showcase/v3/proxy.mp4",
)
LICENSE_FILES = ("Apache-2.0.txt", "ORT-LICENSE.txt", "ORT-ThirdPartyNotices.txt", "MPL-2.0.txt", "README.txt")
INTRO = """帧契 CutPact · 离线快检

将压缩包解压到本机，用桌面版 Chrome 或 Edge 打开 CutPact.html。
不需要安装 Python、Node、驱动或扩展。可以先断开网络再打开。
若系统把 .html 关联到编辑器，可在浏览器中按 Ctrl+O 选择该文件。

先点“用样片试试”，再点“开始本机检查”。回听金额、核对画面。
选择自己的素材时请确认有权处理这份文件。原片、转写、复核意见
留在本机页面中。浏览器关闭或刷新后，未导出的内容将丢失。
分享清单前可取消附图，并检查文字里是否有商业秘密或个人信息。
未审完可“保存本版草稿”，下次选同一原片，打开草稿重新识别。
草稿含批注、意见和原片指纹，自己保留。收到改稿时用“复查单”。
需要别人逐项回复时，在“导出清单”中选“生成客户核对单”。
保留同一份原件，把核对单发给复核人。首页“客户核对”可回复和汇总。
回复只用于沟通，不验证身份。请勿向不相关的人发送含未发布内容的文件。
字幕需另行提供。导出的 SRT 请放进单独的参考轨，发片前关闭。
可在结果页暂停画面、加批注，点选位置并写下意见。

视频建议使用 MP4（H.264 视频、AAC 音轨），最长 90 秒、最大 200 MB。
支持 JPG、PNG 单张封面，最大 20 MB、2400 万像素。
静音或浏览器不支持的音轨可改用 UTF-8 编码 SRT/VTT 字幕。
自动转写和文字识别可能出错，快检不能替代逐项人工验收。

此版本用于独立检查。需要长期存档和角色权限时，请使用团队工作台。
许可和模型来源见 notices 目录。项目说明 https://github.com/Incredible-Jian/CutPact
"""


def safe_read(root: Path, relative: str) -> bytes:
    path = root / relative
    if not path.is_file() or path.is_symlink() or not path.resolve().is_relative_to(root.resolve()):
        raise ValueError("Missing or unexpected linked input: " + relative)
    return path.read_bytes()


def skeleton(dist: Path):
    index = safe_read(dist, "portable.html").decode()
    script = re.search(
        r'<script type="module" crossorigin src="\./(assets/portable-[\w-]+\.js)"></script>', index
    )
    style = re.search(r'<link rel="stylesheet" crossorigin href="\./(assets/portable-[\w-]+\.css)">', index)
    workers = list((dist / "assets").glob("engine.worker-*.js"))
    if not script or not style or len(workers) != 1:
        raise ValueError("Build the dedicated portable frontend first.")
    js = safe_read(dist, script[1]).decode()
    css = safe_read(dist, style[1]).decode()
    worker = safe_read(dist, "assets/" + workers[0].name)
    if "engine:" not in js or "worker.js" not in js or "便携版模型校验失败".encode() not in worker:
        raise ValueError("Portable engine or embedded asset loader missing.")
    if "</script" in js.lower() or "</style" in css.lower() or "</body>" not in index:
        raise ValueError("Unsafe embedded code terminator")
    token = b64(hashlib.sha256(js.encode()).digest())
    policy = (
        "default-src 'none'; base-uri 'none'; form-action 'none'; "
        f"script-src 'sha256-{token}' 'wasm-unsafe-eval'; style-src 'unsafe-inline'; "
        "img-src blob: data:; media-src blob:; worker-src blob:; connect-src blob:;"
    )
    index = index.replace(script[0], "").replace(style[0], f"<style>{css}</style>")
    index = index.replace(
        '<meta charset="UTF-8" />',
        f'<meta charset="UTF-8" /><meta http-equiv="Content-Security-Policy" content="{policy}">',
    )
    icon = b64(safe_read(dist, "mark.svg"))
    index = index.replace('href="./mark.svg"', f'href="data:image/svg+xml;base64,{icon}"')
    before, after = index.split("</body>")
    if policy not in before or 'src="./' in before or 'href="./' in before:
        raise ValueError("Portable shell is not self-contained")
    return before, f'<script type="module">{js}</script></body>' + after, worker


def write(out: Path):
    dist = WEB / "portable-dist"
    start, end, worker = skeleton(dist)
    out.mkdir(exist_ok=True, parents=True)
    single = out / "CutPact.html"
    archive = out / f"CutPact-{__version__}-portable.zip"
    with tempfile.TemporaryDirectory() as folder:
        scratch = Path(folder)
        (scratch / "index.html").touch()
        stage(scratch)
        notices = {"THIRD-PARTY-NOTICES.txt": safe_read(WEB / "public", "THIRD-PARTY-NOTICES.txt")}
        notices.update({name: safe_read(scratch, "engine/notices/" + name) for name in LICENSE_FILES})
        with (scratch / "CutPact.html").open("w", encoding="utf8", newline="\n") as fp:
            fp.write(start)

            def embed(key, content, mime="application/octet-stream"):
                fp.write(f'<script type="application/octet-stream" id="{key}" data-mime="{mime}">')
                fp.write(b64(content))
                fp.write("</script>")

            for name in SAMPLES:
                data = safe_read(dist, name)
                if data != safe_read(WEB / "public", name):
                    raise ValueError("Stale public sample: " + name)
                embed("sample:./" + name, data, MIME[Path(name).suffix])
            embed("engine:worker.js", worker)
            for name in [WASM, "alphabet-v4.txt", "det-v4.bin", "rec-v4.bin", *VOICE]:
                embed("engine:" + name, safe_read(scratch, "engine/" + name))
            fp.write('<template id="third-party-notices">')
            for name, content in notices.items():
                fp.write(html.escape(name + "\n" + content.decode() + "\n"))
            fp.write("</template>")
            fp.write(end)
        with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as z:
            z.write(scratch / "CutPact.html", "CutPact.html")
            z.writestr("打开前请读.txt", INTRO.encode("utf-8-sig"))
            for name, content in notices.items():
                z.writestr("notices/" + name, content)
        with zipfile.ZipFile(archive) as z:
            if z.testzip():
                raise ValueError("Portable archive integrity failure")
            with z.open("CutPact.html") as source, single.open("wb") as dest:
                while block := source.read(1024 * 1024):
                    dest.write(block)
    with archive.open("rb") as fp:
        print(f"{hashlib.file_digest(fp, 'sha256').hexdigest()}  {archive.name}")
    return archive


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=WEB.parent / "delivery/portable")
    write(parser.parse_args().output)
