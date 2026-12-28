/* Usage (from repo root): node research/voice_browser.cjs INPUT_DIRECTORY OUTPUT.json
 * INPUT_DIRECTORY contains hf-model.onnx, speech-q8.bin, hf-tokens.txt and eval/index.json.
 * All processing stays on loopback. Results contain only the predeclared test sentences.
 */
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const crypto = require("node:crypto");
const { chromium } = require("../web/node_modules/playwright");
const esbuild = require("../web/node_modules/esbuild");
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const web = path.resolve(__dirname, "../web");
const root = path.resolve(process.argv[2]);
const target = path.resolve(process.argv[3]);
const samples = JSON.parse(
  fs.readFileSync(path.join(root, "eval/index.json"), "utf8"),
);
const files = new Map();
function add(url, src) {
  const data = fs.readFileSync(src);
  files.set(url, data);
  return sha(data);
}
const assets = {
  fp: add("/fp", path.join(root, "hf-model.onnx")),
  q8: add("/q8", path.join(root, "speech-q8.bin")),
  tokens: add("/tokens", path.join(root, "hf-tokens.txt")),
  wasm: add(
    "/wasm",
    path.join(
      web,
      "node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm",
    ),
  ),
};
for (const test of samples) {
  if (
    !/^\d+-\d{2}$/.test(test.id) ||
    add("/input/" + test.id, path.join(root, "eval", test.id + ".f32")) !==
      test.sha256
  )
    throw Error("Invalid sample " + test.id);
}
async function main() {
  const js = await esbuild.build({
    stdin: {
      contents:
        "import * as ort from 'onnxruntime-web/wasm';import {transcribe} from './src/quick/speech'; export {ort, transcribe}",
      resolveDir: web,
      loader: "ts",
    },
    bundle: true,
    write: false,
    platform: "browser",
    format: "esm",
  });
  files.set("/speech.js", js.outputFiles[0].contents);
  files.set(
    "/",
    Buffer.from("<!doctype html><title>Browser ASR evaluation</title>"),
  );
  const app = http.createServer((req, res) => {
    if (!files.has(req.url) || req.method !== "GET") {
      res.writeHead(404);
      res.end();
      return;
    }
    res.writeHead(200, {
      "Content-Type":
        req.url === "/"
          ? "text/html"
          : req.url === "/speech.js"
            ? "text/javascript"
            : "application/octet-stream",
    });
    res.end(files.get(req.url));
  });
  await new Promise((cb) => app.listen(0, "127.0.0.1", cb));
  let browser;
  try {
    browser = await chromium.launch({
      channel: process.env.CUTPACT_TEST_CHANNEL || "chrome",
      headless: true,
    });
    const page = await browser.newPage();
    page.on("pageerror", (x) => console.error(x.message));
    for (const variant of ["fp", "q8"]) {
      await page.goto("http://127.0.0.1:" + app.address().port + "/");
      await page.evaluate(async (variant) => {
        const { ort, transcribe } = await import("/speech.js");
        ort.env.wasm.numThreads = 1;
        ort.env.wasm.wasmBinary = await (await fetch("/wasm")).arrayBuffer();
        const model = await ort.InferenceSession.create(
          new Uint8Array(await (await fetch("/" + variant)).arrayBuffer()),
          { executionProviders: ["wasm"] },
        );
        const alphabet = await (await fetch("/tokens")).text();
        window.run = async (id) => {
          const pcm = new Float32Array(
            await (await fetch("/input/" + id)).arrayBuffer(),
          );
          const start = performance.now(),
            cues = await transcribe(model, alphabet, pcm, () => {});
          return {
            ms: Math.round(performance.now() - start),
            text: cues.map((c) => c.text).join(""),
            spans: cues.map((c) => [c.start, c.end]),
          };
        };
      }, variant);
      for (const row of samples)
        row[variant] = await page.evaluate((id) => window.run(id), row.id);
      console.log("Finished", variant, samples.length);
    }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(
      target,
      JSON.stringify(
        {
          runtime: "Chromium " + browser.version() + " / WASM SIMD / 1 thread",
          assets,
          samples,
        },
        null,
        2,
      ) + "\n",
    );
  } finally {
    await browser?.close();
    app.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
