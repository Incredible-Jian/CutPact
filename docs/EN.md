# CutPact

Check a Chinese short video in your browser or run a self-hosted workspace for editors and brand reviewers. Compare a campaign brief with spoken claims, visible text and technical delivery requirements. Each finding links to a frame or an audio interval. A reviewer's decision stays separate from the machine result.

[Browser checker](https://incredible-jian.github.io/CutPact/) · [Offline checker](https://github.com/Incredible-Jian/CutPact/releases/download/v0.4.1/CutPact-0.4.1-portable.zip) · [Studio demo](https://incredible-jian.github.io/CutPact/#demo=v1) · [Sampling lab](https://incredible-jian.github.io/CutPact/#demo=v1&lab=1) · [Releases](https://github.com/Incredible-Jian/CutPact/releases/latest)

**Price parsing notice.** In v0.4.0 and earlier, the studio could misread grouped amounts or treat membership prices and fees as an unconditional offer. Re-check existing briefs with the original source before relying on past reports. Version 0.4.1 fixes the grouped amount cases, shares qualifier rules between browser and studio and keeps contextual evidence. Historical projects are unchanged. See the [six test images and regression cases](../research/PRICE_CHECK.md).

## Collect feedback without uploading the cut

Open [Client review](https://incredible-jian.github.io/CutPact/#feedback) and try the two sample replies. One reviewer wants the price changed and the other has a different brief. Both opinions remain visible. The [offline reader](https://github.com/Incredible-Jian/CutPact/releases/download/v0.4.1/CutPact-0.4.1-feedback.zip) needs no models or account. The interface is in Chinese.

Save one request in the checker and send copies of that same JSON to reviewers. Thumbnails, internal notes and a per-request file check are opt-in. Reviewers can match a local copy of the original, reply by item and return a small JSON. Open the retained request to combine up to 12 responses and export text or an SRT reference track. Names are self-declared. Only imported replies count, and a checksum cannot prove approval. See the [workflow and file format](FEEDBACK.md).

## Try a local file

Open the checker in desktop Chrome or Edge. Choose a clip up to 90 seconds and 200 MB, a JPG or PNG cover up to 20 MB, or the built-in sample. Confirm the price, required text and exclusions. PP-OCRv4 and optional quantized Mandarin Zipformer CTC run in a WebAssembly worker. The browser requests application assets and model files (about 30.5 MB for vision and another 26.4 MB for speech). Selected media, imported captions, briefs and notes are processed locally. Pin a note to a specific position on a frame. Export an HTML report or SRT reference track. Save a private working copy to continue with the same file, or a separate recheck ticket for a different edit. Restoring a draft verifies the source bytes, repeats inference and reopens decisions if their evidence changed. Extract the offline checker and open `CutPact.html` to run without network access.

The browser engine samples candidate frames. It can miss short or stylized text and mishear prices. Listen to the original audio and inspect the video. See the [guide](BROWSER.md), the [paired visual experiment](../research/WEBFLASH_2.md) and the [speech comparison](../research/BROWSER_SPEECH.md). [Explore all 72 evaluated clips](https://incredible-jian.github.io/CutPact/webflash/#027). Each method read ten frames per clip. Sparse scanning localized 27 of 48 positive events and sequential scouting located 34. [Case 002](https://incredible-jian.github.io/CutPact/webflash/#002) shows a regression. These experiments are separate from the studio benchmark below.

## Replay a studio review

The three synthetic edits demonstrate a spoken price of CNY 39 against a visible price of 59, a half-second forbidden phrase, and a missing end card introduced during revision. The studio demo replays recorded reports for these synthetic clips. Persistent projects and approvals require a self-hosted workspace.

## Check a missed frame

In the [lab](https://incredible-jian.github.io/CutPact/#demo=v1&lab=1), select 四组都漏检 and click 补读当前帧 at F101. All four methods missed a single-frame phrase. Once a reviewer supplies the location, an extra OCR read recovers it. This observation stays outside the 8-read evaluation. The public and offline demos replay independently recorded reads for all 1,632 frames in the seven synthetic clips.

On the self-hosted system a reviewer can attach a frame, a reason and an OCR result to a specific requirement. Its earlier confirmation or waiver is preserved in the history and the requirement reopens. The original machine report remains intact. The exported ZIP carries the added images, timecodes and verification hashes.

## Run

Use Python 3.12, Node 22.12+ for source builds, FFmpeg with libx264 and AAC, and ffprobe. The release archive includes the compiled UI. From the project root run `python launch.py --speech`. It creates a private environment and downloads the optional verified SenseVoiceSmall weights. Omit `--speech` to run without speech recognition. Open http://127.0.0.1:8793 and create an administrator. No external chat model is required.

## Reproduce

The held-out synthetic split measures event localization under eight OCR calls per clip. Among 72 positive events, text-density guided selection located 61, uniform sampling 31 and frame-rate scanning with the text signal disabled 28. The 36 negative controls triggered no conflict in these runs. Text-guided review took 4.14 seconds per clip at the median, compared with 3.30 for uniform sampling. These results cannot establish real-world accuracy or business savings.

Run `python -m scripts.verify_research` to recompute the summaries or `python -m research.holdout --output .data/replica` to regenerate and process the final split. A local Chinese font is required for rendering. See the [protocol](../research/HOLDOUT.md), [raw cases](../research/holdout-results/raw.jsonl), and [security limitations](../SECURITY.md).

This is an evaluation release for a trusted team on one host. It does not provide regulatory clearance. See [rights and third-party terms](../RIGHTS.md) before deploying or distributing.
