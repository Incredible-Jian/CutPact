/* Paired online-free inference in a browser. One known sample URL, same bytes for both arms.
 * Use the pinned frontend dependencies, no synthetic labels in client requests.
 */
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const crypto = require("node:crypto");
const { chromium } = require("../web/node_modules/playwright");
const esbuild = require("../web/node_modules/esbuild");
const web = path.resolve(__dirname, "../web");
const root = path.resolve(process.argv[2]);
const dest = path.resolve(process.argv[3]);
const methods = process.argv.includes("--sequential")
  ? ["quick", "sequential"]
  : ["uniform", "quick"];
const rows = JSON.parse(fs.readFileSync(path.join(root, "index.json"), "utf8"));
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
async function main() {
  const settings = {
    bundle: true,
    write: false,
    format: "esm",
    platform: "browser",
    define: {
      "import.meta.env.MODE": '"showcase"',
      "import.meta.env.DEV": "false",
    },
  };
  const [js, worker] = await Promise.all(
    ["browser_run.ts", "../web/src/quick/engine.worker.ts"].map((filename) =>
      esbuild.build({
        ...settings,
        entryPoints: [path.resolve(__dirname, filename)],
      }),
    ),
  );
  const files = new Map([
    ["/", Buffer.from("<!doctype html><title>WebFlash</title>")],
    ["/run.js", js.outputFiles[0].contents],
    ["/engine.worker.ts", worker.outputFiles[0].contents],
  ]);
  for (const key of [
    "alphabet-v4.txt",
    "ort-wasm-simd-threaded.wasm",
    "det-v4.bin",
    "rec-v4.bin",
  ])
    files.set(
      "/engine/" + key,
      fs.readFileSync(path.join(web, "showcase-dist/engine", key)),
    );
  const app = http.createServer((req, res) => {
    if (req.method !== "GET" || !files.has(req.url)) {
      res.writeHead(404);
      res.end();
      return;
    }
    res.writeHead(200, {
      "Content-Type":
        req.url === "/"
          ? "text/html"
          : /\.(js|ts)$/.test(req.url)
            ? "text/javascript"
            : "application/octet-stream",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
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
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    page.on("pageerror", (e) => console.error(e.message));
    await page.goto("http://127.0.0.1:" + app.address().port + "/");
    await page.evaluate(async () => {
      await import("/run.js");
    });
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const completed = fs.existsSync(dest)
      ? fs
          .readFileSync(dest, "utf8")
          .split("\n")
          .filter(Boolean)
          .map(JSON.parse)
      : [];
    if (
      completed.some(
        (x, i) =>
          JSON.stringify(x.case) !== JSON.stringify(rows[i]) ||
          x.chromium !== browser.version() ||
          methods.some((key) => !x[key]),
      )
    )
      throw Error("Cannot resume a different run");
    console.log("Chromium", browser.version(), "from", completed.length);
    for (let i = completed.length; i < rows.length; i++) {
      const test = rows[i];
      if (test.id !== i || !["word", "price"].includes(test.task))
        throw Error("Unexpected case");
      const data = fs.readFileSync(
        path.join(root, String(i).padStart(3, "0") + ".mp4"),
      );
      if (sha(data) !== test.sha256) throw Error("Source digest mismatch");
      files.set("/sample", data);
      const pair = { case: test, chromium: browser.version() };
      for (const method of i % 2 ? [...methods].reverse() : methods) {
        pair[method] = await page.evaluate(
          ([arm, task]) => window.run(task, arm),
          [method, test.task],
        );
        if (pair[method].times.length !== 10) throw Error("Budget exceeded");
        if (
          method === "sequential" &&
          (pair[method].mode !== method || pair[method].candidates !== 192)
        )
          throw Error("Unexpected fallback on case " + i);
      }
      fs.appendFileSync(dest, JSON.stringify(pair) + "\n");
      if ((i + 1) % 6 === 0 || !i) console.log("completed", i + 1);
    }
  } finally {
    await browser?.close();
    app.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
