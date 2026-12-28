CutPact browser checks / Client-side inference

PP-OCRv4 detection and recognition models, upstream weights © Baidu and/or
the applicable PaddleOCR rights holders. Licensed under Apache-2.0.
Converted to ONNX by the RapidOCR project. The two original ONNX files in
rapidocr-onnxruntime 1.4.4 are served byte for byte under shorter filenames.
The runtime also uses the embedded recognition alphabet extracted from the
unmodified recognition model. CutPact implements its own browser-side region
selection, decoding and review logic. No endorsement by the upstream projects.
Provenance and redistribution notice:
https://rapidai.github.io/RapidOCRDocs/main/en/model_licenses/
https://github.com/RapidAI/RapidOCR/blob/main/python/MODEL_LICENSES.md
https://github.com/PaddlePaddle/PaddleOCR
See Apache-2.0.txt in this folder.

ONNX Runtime Web 1.31.1, Copyright (c) Microsoft Corporation. MIT license.
https://github.com/microsoft/onnxruntime/tree/v1.31.1
See ORT-LICENSE.txt and ORT-ThirdPartyNotices.txt in this folder.
Mandarin streaming Zipformer small CTC, published by csukuangfj
(sherpa-onnx-streaming-zipformer-small-ctc-zh-2025-04-01), Apache-2.0.
https://huggingface.co/csukuangfj/sherpa-onnx-streaming-zipformer-small-ctc-zh-2025-04-01/tree/ce6c0e7342259a17015a318dee3bf4b525b4ef48
The original model.onnx was modified by CutPact on 2026-12-28 to quantize
constant MatMul weights to signed int8 using ONNX Runtime. Supplied as
voice-zh-q8.bin with the original tokens.txt renamed to voice-zh.txt.
See Apache-2.0.txt in this folder. No upstream endorsement is implied.
Local build inputs and SHA-256 values are listed in scripts/web_models.py.
Reproduction instructions are in research/BROWSER_SPEECH.md.
Mediabunny 1.66.8 / Copyright (c) 2026-present, Vanilagy and contributors.
CutPact uses the unmodified npm package under Mozilla Public License 2.0
for optional browser-native sequential decoding. The corresponding human-
readable source (package/src/) is available at no charge from the same
version-pinned package used by our locked build:
https://registry.npmjs.org/mediabunny/-/mediabunny-1.66.8.tgz
https://github.com/Vanilagy/mediabunny
See MPL-2.0.txt in this folder. The CutPact code that calls this library
is kept in separate files. No contributor endorsement is implied.
