"""Decode once into a fixed-rate playback proxy. Never accept arbitrary demuxers or URLs."""

from __future__ import annotations

import contextlib
import json
import math
import subprocess
import threading
import time
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

import cv2
import numpy as np

from .config import Settings
from .schema import Evidence

FPS = 24
TICKS = 8
RATE = 16000


class MediaError(ValueError):
    pass


def execute(args, timeout=90, guard=None):
    """Return a bounded command's stdout. Callers use only constant flags and private paths."""
    with subprocess.Popen(
        args,
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        stdin=subprocess.DEVNULL,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    ) as proc:
        start = time.monotonic()
        try:
            while True:
                try:
                    data, _ = proc.communicate(timeout=0.6)
                    break
                except subprocess.TimeoutExpired:
                    if guard:
                        guard()
                    if time.monotonic() - start > timeout:
                        raise MediaError("媒体处理超时，请缩短素材或重新导出。")
        finally:
            if proc.poll() is None:
                proc.kill()
                proc.communicate()
        if proc.returncode:
            raise MediaError("视频无法正常解码，请导出为 H.264 / AAC 的 MP4 后再试。")
        return data


def probe(path: Path, cfg: Settings) -> dict:
    fmt = {".mp4": "mov", ".mov": "mov", ".m4v": "mov", ".webm": "matroska"}.get(path.suffix.lower())
    if not fmt or not path.is_file() or not 0 < path.stat().st_size <= cfg.max_bytes:
        raise MediaError("只支持 250 MiB 以内的 MP4、MOV、M4V 或 WebM。")
    raw = execute(
        [
            cfg.ffprobe,
            "-v",
            "error",
            "-protocol_whitelist",
            "file",
            "-f",
            fmt,
            "-show_entries",
            "format=duration:stream=index,codec_type,width,height,codec_name,avg_frame_rate,nb_frames,duration:stream_disposition=attached_pic:stream_side_data=rotation",
            "-of",
            "json",
            str(path),
        ],
        timeout=18,
    )
    try:
        info = json.loads(raw)
        streams = info["streams"]
        video = next(
            s
            for s in streams
            if s["codec_type"] == "video" and not s.get("disposition", {}).get("attached_pic")
        )
        duration = float(info["format"].get("duration") or video["duration"])
        width, height = int(video["width"]), int(video["height"])
        if any(abs(i.get("rotation", 0)) % 180 == 90 for i in video.get("side_data_list", [])):
            width, height = height, width
        rate = video.get("avg_frame_rate", "0/1").split("/")
        frames = int(video.get("nb_frames") or duration * float(rate[0]) / max(float(rate[1]), 1))
    except (StopIteration, KeyError, ValueError, TypeError, IndexError, OverflowError) as exc:
        raise MediaError("未读到完整视频轨或有效时长。") from exc
    if not math.isfinite(duration) or not 0.5 <= duration <= cfg.max_seconds:
        raise MediaError(f"请上传 0.5–{cfg.max_seconds} 秒的短视频。")
    if (
        min(width, height) < 64
        or max(width, height) > 4096
        or width * height > cfg.max_pixels
        or frames > cfg.max_frames
    ):
        raise MediaError("画面尺寸或帧数超出本机安全预算，请转为 1080p、30 fps 后重试。")
    if not 0.2 <= width / height <= 5 or len(streams) > 16:
        raise MediaError("不支持该宽高比或超过 16 条媒体流的容器。")
    return {
        "width": width,
        "height": height,
        "format": fmt,
        "duration": round(duration, 3),
        "frames": frames,
        "audio": any(s["codec_type"] == "audio" for s in streams),
        "codec": video["codec_name"],
        "video_index": video["index"],
        "bytes": path.stat().st_size,
    }


def normalize(path: Path, out: Path, meta: dict, cfg: Settings, guard=None):
    """Eliminate metadata, external tracks and variable-rate access before vision tools run."""
    tmp = out.with_name("proxy-writing.mp4")
    args = [
        cfg.ffmpeg,
        "-hide_banner",
        "-nostdin",
        "-loglevel",
        "error",
        "-y",
        "-protocol_whitelist",
        "file",
        "-threads",
        "3",
        "-f",
        meta["format"],
        "-i",
        str(path),
        "-t",
        str(meta["duration"]),
        "-map",
        f"0:{meta['video_index']}",
        "-map",
        "0:a:0?",
        "-map_metadata",
        "-1",
        "-map_chapters",
        "-1",
        "-sn",
        "-dn",
        "-vf",
        f"fps={FPS},scale='min(960,iw)':'min(960,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1",
        "-threads",
        "3",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "17",
        "-maxrate",
        "5M",
        "-bufsize",
        "10M",
        "-pix_fmt",
        "yuv420p",
        "-g",
        str(FPS),
        "-af",
        "aresample=async=1:first_pts=0",
        "-c:a",
        "aac",
        "-b:a",
        "128k",
        "-movflags",
        "+faststart",
        str(tmp),
    ]
    try:
        execute(args, timeout=240, guard=guard)
        normalized = probe(tmp, cfg)
        if abs(normalized["duration"] - meta["duration"]) > 0.35:
            raise MediaError("转码后时长不一致，需要人工检查源文件。")
        tmp.replace(out)
        return normalized["frames"]
    finally:
        tmp.unlink(missing_ok=True)


@contextlib.contextmanager
def capture(path):
    cap = cv2.VideoCapture(str(path), cv2.CAP_FFMPEG, [cv2.CAP_PROP_N_THREADS, 2])
    try:
        if not cap.isOpened():
            raise MediaError("不能打开审阅代理视频。")
        yield cap
    finally:
        cap.release()


@dataclass(frozen=True)
class Tick:
    time: float
    change: float
    dark: bool
    cue: float = 0.0


def scout(path: Path, guard=None) -> list[Tick]:
    """A low-cost 8 Hz pass, sensitive to small local changes such as a one-word sticker."""
    ticks = []
    previous = None
    with capture(path) as cap:
        i = 0
        while cap.grab():
            if i % (FPS // TICKS) == 0:
                ok, frame = cap.retrieve()
                if not ok:
                    raise MediaError("代理视频中有无法解码的帧。")
                gray = cv2.cvtColor(
                    cv2.resize(frame, (144, 144), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY
                )
                change = 0.0
                if previous is not None:
                    delta = cv2.absdiff(gray, previous)
                    tiles = delta.reshape(12, 12, 12, 12).mean(axis=(1, 3)).ravel()
                    local = np.partition(tiles, -4)[-4:].mean()
                    change = float(0.45 * delta.mean() + 0.55 * local)
                ticks.append(Tick(i / FPS, round(change, 3), bool((gray < 18).mean() > 0.985)))
                previous = gray
            if guard and i % 120 == 0:
                guard()
            i += 1
    if len(ticks) < 2:
        raise MediaError("素材没有足够的有效画面。")
    return ticks


def runs(flags, rate, minimum=0.0):
    array = np.asarray(flags, dtype=np.int8)
    switches = np.diff(np.r_[0, array, 0])
    return [
        (round(int(i) / rate, 3), round(int(j) / rate, 3))
        for i, j in zip(np.flatnonzero(switches == 1), np.flatnonzero(switches == -1))
        if (j - i) / rate >= minimum
    ]


def read_audio(path: Path, cfg: Settings) -> np.ndarray:
    pcm = execute(
        [
            cfg.ffmpeg,
            "-nostdin",
            "-loglevel",
            "error",
            "-protocol_whitelist",
            "file",
            "-i",
            str(path),
            "-t",
            str(cfg.max_seconds),
            "-map",
            "0:a:0",
            "-ac",
            "1",
            "-ar",
            str(RATE),
            "-f",
            "s16le",
            "pipe:1",
        ],
        45,
    )
    return np.frombuffer(pcm, "<i2").astype(np.float32) / 32768


def audio_map(pcm):
    step = RATE // 50
    if len(pcm) < step:
        return [], [], []
    energy = np.sqrt((pcm[: len(pcm) // step * step].reshape(-1, step) ** 2).mean(axis=1))
    # Preserve a fixed threshold for the auditable silence test. The speech segmentation is adaptive.
    silent = runs(energy < 0.0031623, 50, 0.06)
    floor = max(0.004, min(0.035, float(np.quantile(energy, 0.18)) * 1.8))
    voiced = runs(energy > floor, 50, 0.04)
    spans = []
    for a, b in voiced:
        if spans and a - spans[-1][1] < 0.38 and b - spans[-1][0] < 11.5:
            spans[-1][1] = b
        else:
            spans.append([a, b])
    final = []
    for a, b in spans:
        if b - a < 0.16:
            continue
        for z in range(math.ceil((b - a) / 11.5)):
            start = a + z * 11.5
            final.append((max(0, start - 0.16), min(len(pcm) / RATE, b + 0.18, start + 11.68)))
    wave = [round(min(1, float(x.max()) * 3), 3) for x in np.array_split(energy, min(168, len(energy)))]
    return silent, final, wave


@lru_cache(1)
def recognizer(models: Path):
    import sherpa_onnx

    d = models / "sensevoice"
    return sherpa_onnx.OfflineRecognizer.from_sense_voice(
        model=str(d / "model.int8.onnx"),
        tokens=str(d / "tokens.txt"),
        num_threads=4,
        language="auto",
        use_itn=True,
    )


def speech_events(result, start, end):
    """Expose token-local time only when tokens faithfully reconstruct the transcript."""
    text = result.text.strip()[:1000]
    if not text:
        return []
    tokens = list(getattr(result, "tokens", []) or [])
    offsets = list(getattr(result, "timestamps", []) or [])
    if (
        len(tokens) != len(offsets)
        or not tokens
        or "".join(tokens) != text
        or any(b < a for a, b in zip(offsets, offsets[1:]))
        or offsets[-1] > end - start + 0.1
    ):
        return [
            Evidence(
                source="speech",
                start=round(start, 3),
                end=round(end, 3),
                text=text,
                method="SenseVoiceSmall · 分段时间",
            )
        ]
    # Avoid splitting through a numeral or its currency unit.
    boundaries = [0]
    for i, t in enumerate(offsets[1:], 1):
        if t - offsets[i - 1] < 0.42:
            continue
        if (
            tokens[i] in "零一二三四五六七八九十百千万元块角分"
            and tokens[i - 1] in "零一二三四五六七八九十百千万点"
        ):
            continue
        boundaries.append(i)
    boundaries.append(len(tokens))
    out = []
    for a, b in zip(boundaries, boundaries[1:]):
        left = max(start, start + offsets[a] - 0.16)
        right = min(end, start + offsets[b - 1] + 0.24)
        out.append(
            Evidence(
                source="speech",
                start=round(left, 3),
                end=round(right, 3),
                text="".join(tokens[a:b]),
                method="SenseVoiceSmall · 近似词时标",
            )
        )
    return out


def transcribe(pcm, spans, models, guard=None):
    decoder = recognizer(models)
    evidence = []
    for start, end in spans:
        if guard:
            guard()
        stream = decoder.create_stream()
        stream.accept_waveform(RATE, pcm[int(start * RATE) : int(end * RATE)])
        decoder.decode_stream(stream)
        evidence.extend(speech_events(stream.result, start, end))
    return evidence


@lru_cache(1)
def ocr_engine():
    from rapidocr_onnxruntime import RapidOCR

    return RapidOCR(
        intra_op_num_threads=3,
        inter_op_num_threads=1,
        det_limit_type="max",
        det_limit_side_len=768,
        use_cls=False,
        text_score=0.4,
    )


_ocr_lock = threading.Lock()


def ocr_frame(frame, at: float, frame_name: str):
    h, w = frame.shape[:2]
    # Worker and an on-demand reviewer can share one RapidOCR instance.
    with _ocr_lock:
        result, _ = ocr_engine()(frame, use_cls=False)
    snippets = []
    for box, text, score in (result or [])[:80]:
        points = np.asarray(box, dtype=float) / np.array([w, h])
        xy = np.clip(np.r_[points.min(axis=0), points.max(axis=0)], 0, 1)
        snippets.append(
            Evidence(
                source="screen",
                start=round(at, 3),
                end=round(at + 1 / FPS, 3),
                text=text.strip()[:300],
                score=round(float(score), 4),
                frame=frame_name,
                box=xy.round(5).tolist(),
                method="PP-OCRv4",
            )
        )
    return snippets


def grab(cap, at: float):
    number = max(0, round(at * FPS))
    cap.set(cv2.CAP_PROP_POS_FRAMES, number)
    ok, frame = cap.read()
    if not ok:
        raise MediaError("无法定位候选帧。")
    return frame, number / FPS


def jpeg_bytes(frame):
    ok, data = cv2.imencode(".jpg", frame, [cv2.IMWRITE_JPEG_QUALITY, 88])
    if not ok:
        raise MediaError("证据帧编码失败。")
    return data.tobytes()


def save_jpeg(frame, path):
    path.write_bytes(jpeg_bytes(frame))
