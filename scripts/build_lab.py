"""Build the illustrated four-arm experiment from reviewed artefacts and the frozen renderer."""

import json

from PIL import ImageFont

from cutpact.agent import atomic_json
from cutpact.config import ROOT
from research import holdout

ILLUSTRATIONS = (70, 73, 14, 6)


def build():
    source = ROOT / "research" / "holdout-results"
    public = ROOT / "web" / "public" / "lab"
    public.mkdir(parents=True, exist_ok=True)
    raw = [json.loads(row) for row in (source / "raw.jsonl").read_text("utf8").splitlines()]
    result = json.loads((source / "summary.json").read_text("utf8"))
    if [x["case"] for x in raw] != list(holdout.cases()):
        raise ValueError("The holdout generator no longer matches these labels.")
    if holdout.summary(raw) != {k: v for k, v in result.items() if k != "runtime"}:
        raise ValueError("Published summary differs from the observed rows.")
    font = holdout.font_path()
    fonts = {size: ImageFont.truetype(str(font), size) for size in holdout.SIZES}
    if font.name != result["runtime"]["font"]:
        raise ValueError("Rebuild these example clips only with the same font used for the published run.")
    for i in ILLUSTRATIONS:
        holdout.render(raw[i]["case"], public / f"{i}.mp4", fonts)
    atomic_json(public / "results.json", {"summary": result, "examples": [raw[i] for i in ILLUSTRATIONS]})
    print(f"{len(raw)} rows verified; {len(ILLUSTRATIONS)} public clips rendered.")


if __name__ == "__main__":
    build()
