"""A second, frame-rate scouting mode for transient text. No neural inference in this pass."""

from __future__ import annotations

import cv2
import numpy as np

from .media import FPS, MediaError, Tick, capture


def text_density(gray: np.ndarray) -> np.ndarray:
    """Pool pairs of nearby opposed horizontal edges, common in both light and dark glyphs.

    Returns a small spatial descriptor. Isolated silhouettes usually contribute one edge,
    while glyphs often contribute two. The signal reserves OCR slots but cannot read a word.
    """
    gx = cv2.Sobel(gray, cv2.CV_16S, 1, 0, ksize=3)
    # Opposite edges must be in a common neighbourhood. Threshold clips large single edges.
    kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (7, 3))
    pos = cv2.dilate(cv2.convertScaleAbs(cv2.max(gx, 0), alpha=0.85), kernel)
    neg = cv2.dilate(cv2.convertScaleAbs(cv2.max(-gx, 0), alpha=0.85), kernel)
    support = cv2.min(pos, neg)
    support = cv2.subtract(support, 42)
    # Pool spatially before temporal contrast, so compression jitter needn't align perfectly.
    pooled = cv2.blur(support, (23, 11))
    return cv2.resize(pooled, (24, 28), interpolation=cv2.INTER_AREA)


def transients(features: list[np.ndarray]) -> np.ndarray:
    """Bidirectional contrast over 1..16 frames, penalizing scene-wide changes."""
    x = np.stack(features).reshape(len(features), -1).astype(np.float32)
    score = np.zeros(len(features), np.float32)
    # Compare both sides. A persistent new background will differ on one side only.
    for gap in (1, 2, 4, 8, 16):
        if len(x) <= 2 * gap:
            continue
        current = x[gap:-gap]
        reference = np.maximum(x[: -2 * gap], x[2 * gap :])
        excess = np.maximum(current - reference, 0)
        peak = np.partition(excess, -4, axis=1)[:, -4:].mean(axis=1)
        contrast = np.maximum(peak - 2.5 * excess.mean(axis=1) - 8, 0)
        score[gap:-gap] = np.maximum(score[gap:-gap], contrast * (1 - 0.009 * gap))
    return score


def precise_scout(path, guard=None) -> list[Tick]:
    """Inspect each 24 fps proxy frame in bounded memory, retaining only low-resolution maps."""
    rows = []
    features = []
    previous = None
    with capture(path) as cap:
        i = 0
        while True:
            ok, frame = cap.read()
            if not ok:
                break
            h, w = frame.shape[:2]
            scale = min(1, 384 / max(h, w))
            small = cv2.resize(
                frame, (max(64, round(w * scale)), max(64, round(h * scale))), interpolation=cv2.INTER_AREA
            )
            gray = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)
            features.append(text_density(gray))
            flat = cv2.resize(gray, (144, 144), interpolation=cv2.INTER_AREA)
            change = 0.0
            if previous is not None:
                delta = cv2.absdiff(flat, previous)
                tiles = delta.reshape(12, 12, 12, 12).mean(axis=(1, 3)).ravel()
                change = float(0.45 * delta.mean() + 0.55 * np.partition(tiles, -4)[-4:].mean())
            rows.append((i / FPS, round(change, 3), bool((flat < 18).mean() > 0.985)))
            previous = flat
            if guard and i % 24 == 0:
                guard()
            i += 1
            if i > FPS * 181:
                raise MediaError("代理视频超过逐帧扫描上限。")
    if len(rows) < 2:
        raise MediaError("素材没有足够的有效画面。")
    return [Tick(*row, round(float(cue), 3)) for row, cue in zip(rows, transients(features), strict=True)]
