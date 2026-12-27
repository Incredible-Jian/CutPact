# CutPact

A self-hosted Chinese short-video review workspace for editors and brand reviewers. Compare a campaign brief with spoken claims, visible text and technical delivery requirements. Each finding links to a frame or an audio interval. A reviewer's decision stays separate from the machine result.

[Interactive demo](https://incredible-jian.github.io/CutPact/) · [Sampling lab](https://incredible-jian.github.io/CutPact/#demo=v1&lab=1) · [Releases](https://github.com/Incredible-Jian/CutPact/releases/latest)

The three synthetic edits demonstrate a spoken price of CNY 39 against a visible price of 59, a half-second forbidden phrase, and a missing end card introduced during revision. The public demo uses real precomputed reports. It never accepts uploads or stores review decisions.

## Check a missed frame

In the [lab](https://incredible-jian.github.io/CutPact/#demo=v1&lab=1), select 四组都漏检 and click 补读当前帧 at F101. All four methods missed a single-frame phrase. Once a reviewer supplies the location, an extra OCR read recovers it. This observation stays outside the 8-read evaluation. The public and offline demos replay independently recorded reads for all 1,632 frames in the seven synthetic clips.

On the self-hosted system a reviewer can attach a frame, a reason and an OCR result to a specific requirement. Its earlier confirmation or waiver is preserved in the history and the requirement reopens. The original machine report remains intact. The exported ZIP carries the added images, timecodes and verification hashes.

## Run

Use Python 3.12, Node 22.12+ for source builds, FFmpeg with libx264 and AAC, and ffprobe. The release archive includes the compiled UI. From the project root run `python launch.py --speech`. It creates a private environment and downloads the optional verified SenseVoiceSmall weights. Omit `--speech` to run without speech recognition. Open http://127.0.0.1:8793 and create an administrator. No external chat model is required.

## Reproduce

The held-out synthetic split measures event localization under eight OCR calls per clip. Among 72 positive events, text-density guided selection located 61, uniform sampling 31 and frame-rate scanning with the text signal disabled 28. The 36 negative controls triggered no conflict in these runs. Text-guided review took 4.14 seconds per clip at the median, compared with 3.30 for uniform sampling. These results cannot establish real-world accuracy or business savings.

Run `python -m scripts.verify_research` to recompute the summaries or `python -m research.holdout --output .data/replica` to regenerate and process the final split. A local Chinese font is required for rendering. See the [protocol](../research/HOLDOUT.md), [raw cases](../research/holdout-results/raw.jsonl), and [security limitations](../SECURITY.md).

This is an evaluation release for a trusted team on one host. It does not provide regulatory clearance. See [rights and third-party terms](../RIGHTS.md) before deploying or distributing.
