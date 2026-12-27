"""The evidence contract. Only a reviewer can make a release decision."""

import hashlib
import json
import re
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, allow_inf_nan=False)


class Rule(Strict):
    kind: Literal["require", "avoid", "price", "ratio", "duration", "black", "silence", "manual"]
    target: str = Field(min_length=1, max_length=150)
    channel: Literal["screen", "speech", "both", "either", "file", "human"] = "screen"
    window: Literal["all", "first", "last"] = "all"
    seconds: float = Field(default=0, ge=0, le=180)
    quote: str = Field(default="", max_length=400)
    severity: Literal["blocking", "note"] = "blocking"

    @model_validator(mode="after")
    def valid(self):
        k, t = self.kind, self.target
        if k in {"ratio", "duration", "black", "silence"}:
            if self.channel != "file" or self.window != "all":
                raise ValueError("文件检查需选择整片和文件通道")
        elif k == "manual":
            if self.channel != "human":
                raise ValueError("人工项需选择人工通道")
        elif self.channel not in {"screen", "speech", "both", "either"}:
            raise ValueError("需要画面或口播证据")
        if self.window != "all" and self.seconds <= 0:
            raise ValueError("开头或结尾的秒数须大于零")
        if self.window == "all":
            self.seconds = 0
        if k == "ratio" and not re.fullmatch(r"[1-9]\d{0,3}:[1-9]\d{0,3}", t):
            raise ValueError("比例示例 9:16")
        if k in {"price", "black", "silence", "duration"}:
            if not re.fullmatch(r"\d{1,7}(?:\.\d{1,2})?", t):
                raise ValueError("目标值必须是非负数字，最多两位小数")
            if k != "price" and not 0 < float(t) <= 180:
                raise ValueError("时间阈值应在 0 到 180 秒之间")
            self.target = t.rstrip("0").rstrip(".") if "." in t else str(int(t))
        if k in {"require", "avoid"} and not re.search(r"\w", t):
            raise ValueError("关键词不能全是标点")
        return self

    @property
    def identity(self):
        signature = self.model_dump(exclude={"quote", "severity"})
        return hashlib.sha256(json.dumps(signature, sort_keys=True, ensure_ascii=False).encode()).hexdigest()[
            :16
        ]


class Contract(Strict):
    name: str = Field(min_length=1, max_length=90)
    brief: str = Field(default="", max_length=4000)
    rules: list[Rule] = Field(min_length=1, max_length=24)

    @model_validator(mode="after")
    def check_rules(self):
        if len({r.identity for r in self.rules}) != len(self.rules):
            raise ValueError("存在重复要求，请合并后再提交")
        return self


class Brief(Strict):
    text: str = Field(min_length=2, max_length=4000)
    use_model: bool = False


class Evidence(Strict):
    source: Literal["screen", "speech", "file", "subtitle"]
    start: float = Field(ge=0)
    end: float = Field(ge=0)
    text: str
    score: float | None = None
    box: list[float] | None = None
    method: str = ""
    frame: str | None = None

    @property
    def key(self):
        return hashlib.sha256(self.model_dump_json().encode()).hexdigest()[:16]


class Finding(Strict):
    rule_id: str
    status: Literal["matched", "conflict", "uncertain", "clear", "manual"]
    reason: str
    action: str
    evidence: list[str] = Field(default_factory=list)
    detail: dict = Field(default_factory=dict)


class UserInput(Strict):
    username: str = Field(min_length=3, max_length=48, pattern=r"^[a-zA-Z0-9_@.\-]+$")
    password: str = Field(min_length=12, max_length=128)


class Setup(UserInput):
    workspace: str = Field(min_length=1, max_length=60)
    setup_code: str = Field(default="", max_length=128)


class AddMember(UserInput):
    role: Literal["editor", "reviewer", "viewer"]


class FrameRequest(Strict):
    rule_id: str = Field(pattern=r"^[a-f0-9]{16}$")
    frame: int = Field(strict=True, ge=0, lt=4320)
    revision: int = Field(strict=True, ge=0)
    note: str = Field(min_length=2, max_length=250)


class Decision(Strict):
    resolution: Literal["confirmed", "waived", "fix", "reset"]
    note: str = Field(default="", max_length=500)
    revision: int = Field(ge=0)


class Close(Strict):
    result: Literal["approved", "returned"]
    note: str = Field(min_length=2, max_length=500)
    revision: int = Field(ge=0)
