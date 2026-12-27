"""Bounded evidence acquisition. The second look depends on the first tool observations."""

from __future__ import annotations

import hashlib
import json
import math
import time
from pathlib import Path
from typing import Callable, TypedDict

import numpy as np
from langgraph.graph import END, START, StateGraph

from . import __version__, media
from .config import Settings
from .schema import Contract, Evidence
from .verdict import bounds, decide, label, prices
from .vision import precise_scout

PROFILE = "ocr4-sv202509-v2"


def atomic_json(path: Path, value):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(value, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    tmp.replace(path)


def summarize(contract, meta, evidence, coverage):
    return [decide(rule, meta, evidence, coverage) for rule in contract.rules]


def uniform(ticks, budget):
    n = len(ticks)
    return [ticks[min(n - 1, int((i + 0.5) * n / budget))].time for i in range(budget)]


def propose(ticks, contract, meta, used, findings, evidence, limit):
    """Rank visual opportunities using localized change, time windows, speech and remaining coverage."""
    duration = meta["duration"]
    selected = []
    n = len(ticks)
    fine = n > duration * 16
    nearest = np.full(n, float(duration))
    times = np.array([t.time for t in ticks])
    for t in used:
        nearest = np.minimum(nearest, abs(times - t))
    change = np.array([t.change for t in ticks])
    scaled = np.minimum(1, change / max(float(np.quantile(change, 0.985)), 10.0))
    value = scaled * 2.3
    why = np.full(n, "画面局部变化", dtype=object)
    for i, t in enumerate(ticks):
        if t.dark:
            value[i] -= 2
    # Seek to the middle of paired transitions as well as isolated onsets.
    peaks = np.flatnonzero((scaled >= 0.52) & (change > 4))
    for a, b in zip(peaks, peaks[1:]):
        if 1 <= b - a <= (media.FPS if fine else media.TICKS) * 1.4:
            mid = (a + b) // 2
            value[mid] = max(value[mid], 2.9 + 0.4 * float(scaled[a] + scaled[b]))
            why[mid] = "瞬时贴片候选"
    if fine:
        # Reserve slots for short-lived stroke clusters, while retaining ordinary motion cues.
        cues = np.array([t.cue for t in ticks])
        boost = 5.4 * np.minimum(1, cues / 100.0)
        value = np.where(cues >= 18, value * 0.38 + boost + 1.3, value)
        why[cues >= 18] = "短时文字笔画变化"
    unresolved = {f.rule_id for f in findings if f.status == "uncertain"}
    for rule in contract.rules:
        if rule.channel not in ("screen", "both", "either"):
            continue
        if rule.window != "all":
            a, b = bounds(rule, duration)
            mask = (times >= a) & (times < b)
            if not any(a <= t < b for t in used) or rule.identity in unresolved:
                value[mask] += 2.2
                why[mask] = "指定露出时段"
    if any(r.kind == "price" and r.channel != "speech" for r in contract.rules):
        for e in evidence:
            if e.source == "speech" and list(prices(e.text)):
                mask = (times >= e.start - 0.3) & (times < e.end + 0.3)
                value[mask] += 1.75 if not used else 1.05
                why[mask] = "口播金额附近"
    for f in findings:
        if f.status in ("conflict", "uncertain"):
            for e in evidence:
                if e.key in f.evidence and e.source == "screen":
                    mask = (abs(times - e.start) <= 0.38) & (abs(times - e.start) >= 0.12)
                    value[mask] += 1.0
                    why[mask] = "复查可疑帧相邻区域"
    for i in range(limit):
        spread = np.minimum(1, nearest / max(0.2, duration / max(limit + len(used), 2)))
        score = value + spread * 1.4
        if fine and not used and i == 0 and float(cues.max()) >= 18:
            # One slot is protected from large cuts and other priors.
            score = cues
        # Reserve every third query for uncovered time even when one scene is very busy.
        if i % 3 == 2:
            score = nearest / max(duration, 0.01) * 20 + scaled * 0.3
        space = min(0.4, duration / (len(used) + limit) * 0.46)
        legal = nearest >= max(space, 0.12)
        if not legal.any():
            legal = nearest >= 0.1
        if not legal.any():
            break
        idx = int(np.argmax(np.where(legal, score, -np.inf)))
        chosen = ticks[idx].time
        reason = "补足时间覆盖" if i % 3 == 2 or (value[idx] < 0.5) else str(why[idx])
        selected.append((chosen, reason))
        nearest = np.minimum(nearest, abs(times - chosen))
    return selected


class State(TypedDict, total=False):
    meta: dict
    coverage: dict
    ticks: list
    evidence: list
    used: list
    requests: list
    wave: list
    findings: list
    trace: list
    budget: int
    rounds: int
    warnings: list
    cached: int


class ReviewAgent:
    def __init__(
        self,
        cfg: Settings,
        contract: Contract,
        proxy: Path,
        folder: Path,
        meta: dict,
        progress: Callable | None = None,
        strategy=None,
        budget=None,
        cache=True,
    ):
        self.cfg, self.contract, self.proxy, self.folder = cfg, contract, proxy, folder
        self.progress = progress or (lambda *_: None)
        self.strategy = strategy or cfg.scan_strategy
        self.cache = cache
        self.meta = meta
        self.folder.mkdir(exist_ok=True, parents=True)
        duration = meta["duration"]
        self.budget = budget if budget is not None else min(60, max(9, math.ceil(duration * 0.95) + 3))
        self.budget = max(1, min(self.budget, 96))
        self.start = 0
        self.last = (5, "准备")
        self.trace = []
        self.reused = 0
        self.timers = {}

    def emit(self, n, text):
        self.last = (n, text)
        self.progress(n, text)

    def guard(self):
        self.progress(*self.last)

    def step(self, tool, description, **observed):
        self.trace.append(
            {
                "tool": tool,
                "note": description,
                "ms": round((time.monotonic() - self.start) * 1000),
                "observed": observed,
            }
        )

    def checkpoint(self, key, compute):
        path = self.folder / f"{PROFILE}-{key}.json"
        if self.cache and path.exists():
            self.reused += 1
            return json.loads(path.read_text("utf-8"))
        value = compute()
        if self.cache:
            atomic_json(path, value)
        return value

    def sense(self, state):
        self.emit(10, "扫描镜头变化与黑场")
        fine = self.strategy in {"precise", "dense"}
        rate = media.FPS if fine else media.TICKS
        scan = precise_scout if fine else media.scout
        ticks = [
            media.Tick(*row)
            for row in self.checkpoint(
                "scout-" + self.strategy,
                lambda: [[t.time, t.change, t.dark, t.cue] for t in scan(self.proxy, self.guard)],
            )
        ]
        if self.strategy == "dense":
            ticks = [media.Tick(t.time, t.change, t.dark) for t in ticks]
        dark = media.runs([t.dark for t in ticks], rate, 0.125)
        evidence = [
            Evidence(source="file", start=a, end=b, text=f"黑场 {b - a:.2f} 秒", method="black")
            for a, b in dark
        ]
        self.step("scout", "低分辨率变化扫描", ticks=len(ticks), hz=rate, black=len(dark))
        need_audio = any(r.channel in {"speech", "both", "either"} for r in self.contract.rules)
        need_screen = any(r.channel in {"screen", "both", "either"} for r in self.contract.rules)
        warnings = []
        wave = []
        coverage = {"screen": False, "speech": False}
        if self.meta["audio"]:
            self.emit(16, "计算音量、定位语音片段")
            pcm = media.read_audio(self.proxy, self.cfg)
            quiet, spans, wave = media.audio_map(pcm)
            evidence.extend(
                Evidence(source="file", start=a, end=b, text=f"静音 {b - a:.2f} 秒", method="silence")
                for a, b in quiet
            )
            if need_audio:
                if self.cfg.asr_ready:
                    self.emit(21, "本地识别口播")
                    spoken = self.checkpoint(
                        "speech",
                        lambda: [
                            e.model_dump() for e in media.transcribe(pcm, spans, self.cfg.models, self.guard)
                        ],
                    )
                    evidence.extend(Evidence.model_validate(e) for e in spoken)
                    coverage["speech"] = bool(spoken)
                    self.step("speech", "离线识别口播", segments=len(spoken), model="SenseVoiceSmall")
                    if not spoken:
                        warnings.append("有音轨，但未识别到明确口播。")
                else:
                    warnings.append("未安装 SenseVoiceSmall；口播相关项保留为证据不足。")
        elif need_audio:
            warnings.append("没有音轨，无法检查口播。")
        budget = min(self.budget, len(ticks)) if need_screen else 0
        return {
            "meta": self.meta,
            "coverage": coverage,
            "ticks": ticks,
            "wave": wave,
            "evidence": evidence,
            "warnings": warnings,
            "budget": budget,
            "rounds": 0,
            "used": [],
            "findings": [],
        }

    def plan(self, s):
        remain = s["budget"] - len(s["used"])
        if not remain:
            return {"requests": []}
        count = (
            remain
            if s["rounds"] or self.strategy in {"uniform", "changes"}
            else max(1, math.ceil(0.62 * remain))
        )
        if self.strategy == "uniform":
            req = [(t, "等间隔抽帧") for t in uniform(s["ticks"], count)]
        elif self.strategy == "changes":
            req = [
                (t.time, "局部变化 Top-K")
                for t in sorted(s["ticks"], key=lambda x: (-x.change, x.time))[:count]
            ]
        else:
            req = propose(s["ticks"], self.contract, s["meta"], s["used"], s["findings"], s["evidence"], count)
        self.step(
            "replan" if s["rounds"] else "plan",
            "根据未决条款和剩余预算复查" if s["rounds"] else "分配画面识别预算",
            requests=[{"t": t, "why": reason} for t, reason in req],
            remaining=remain,
        )
        return {"requests": req}

    def read_screen(self, s):
        evidence = list(s["evidence"])
        used = list(s["used"])
        with media.capture(self.proxy) as cap:
            for t, _ in sorted(s["requests"]):
                self.emit(
                    28 + int(60 * len(used) / s["budget"]),
                    f"取证 {len(used) + 1} / {s['budget']}　·　{t:.2f} 秒",
                )
                name = f"f{round(t * media.FPS):05}.jpg"

                def perform():
                    frame, at = media.grab(cap, t)
                    snippets = media.ocr_frame(frame, at, name)
                    media.save_jpeg(frame, self.folder / name)
                    return [e.model_dump() for e in snippets]

                rows = self.checkpoint(name, perform)
                evidence.extend(Evidence.model_validate(e) for e in rows)
                used.append(t)
        coverage = {**s["coverage"], "screen": any(e.source == "screen" for e in evidence)}
        self.step(
            "screen",
            "帧级文字识别",
            read=len(s["requests"]),
            total=len(used),
            snippets=sum(e.source == "screen" for e in evidence),
        )
        return {"evidence": evidence, "used": used, "coverage": coverage, "rounds": s["rounds"] + 1}

    def verify(self, s):
        findings = summarize(self.contract, self.meta, s["evidence"], s["coverage"])
        self.step(
            "verify",
            "逐条核对来源、金额与时间范围",
            conflicts=sum(f.status == "conflict" for f in findings),
            uncertain=sum(f.status == "uncertain" for f in findings),
        )
        return {"findings": findings}

    def route(self, s):
        if not s["requests"] or len(s["used"]) >= s["budget"] or s["rounds"] >= 2:
            return END
        return "plan"

    def run(self):
        self.start = time.monotonic()
        g = StateGraph(State)
        for name, func in (
            ("sense", self.sense),
            ("plan", self.plan),
            ("screen", self.read_screen),
            ("verify", self.verify),
        ):
            g.add_node(name, func)
        g.add_edge(START, "sense")
        g.add_edge("sense", "plan")
        g.add_conditional_edges("plan", lambda s: "screen" if s["requests"] else "verify", ["screen", "verify"])
        g.add_edge("screen", "verify")
        g.add_conditional_edges("verify", self.route, ["plan", END])
        s = g.compile().invoke({"meta": self.meta})
        self.emit(92, "整理证据与执行记录")
        used = sorted(s["used"])
        gaps = np.diff([0, *used, self.meta["duration"]])
        report = {
            "schema": 1,
            "version": __version__,
            "profile": PROFILE,
            "strategy": self.strategy,
            "meta": self.meta,
            "wave": s["wave"],
            "contract": self.contract.model_dump(),
            "rules": {r.identity: {**r.model_dump(), "label": label(r)} for r in self.contract.rules},
            "findings": [f.model_dump() for f in s["findings"]],
            "evidence": {e.key: e.model_dump() for e in s["evidence"]},
            "coverage": {
                **s["coverage"],
                "scan_hz": media.FPS if self.strategy in {"precise", "dense"} else media.TICKS,
                "used": used,
                "budget": s["budget"],
                "largest_gap": round(float(max(gaps)), 3),
                "reused": self.reused,
            },
            "warnings": s["warnings"],
            "trace": self.trace,
            "elapsed_ms": round((time.monotonic() - self.start) * 1000),
        }
        proof = json.dumps(
            {k: report[k] for k in ("rules", "findings", "evidence")},
            ensure_ascii=False,
            sort_keys=True,
            separators=(",", ":"),
        ).encode()
        report["evidence_digest"] = hashlib.sha256(proof).hexdigest()
        return report
