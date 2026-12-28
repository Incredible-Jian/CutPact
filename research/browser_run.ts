import { analyze, withEngine } from "../web/src/quick/analyze";
import { inspect, pixels, seek } from "../web/src/quick/media";
import { checkSession, emptyBrief } from "../web/src/quick/verdict";
import type { Session, Frame } from "../web/src/quick/types";

async function run(
  task: "price" | "word",
  arm: "quick" | "uniform" | "sequential",
) {
  const data = await (await fetch("/sample")).blob();
  const controller = new AbortController();
  const signal = controller.signal;
  const spec = {
    ...emptyBrief,
    voice: false,
    thorough: arm === "sequential",
    forbidden: task === "word" ? "下单返现" : "",
    price: task === "price" ? "49" : "",
  };
  const start = performance.now();
  const clip = await inspect(
    new File([data], "sample.mp4", { type: "video/mp4" }),
    signal,
  );
  try {
    let result: Session;
    if (arm !== "uniform")
      result = await analyze(clip, spec, [], signal, () => {});
    else
      result = await withEngine(
        clip,
        signal,
        () => {},
        async (engine, media) => {
          const full = pixels(clip, 1440),
            frames: Frame[] = [];
          for (let i = 0; i < 10; i++) {
            const time = +(((i + 0.5) * clip.duration) / 10).toFixed(3);
            await seek(media, time, signal);
            const reading = await engine.read(full.draw(media));
            frames.push({
              ...reading,
              time,
              reason: "均匀中点",
              thumb: full.thumb(),
            });
          }
          return {
            frames,
            duration: clip.duration,
            spec,
            poster: false,
            sampleCount: 10,
            cues: [],
            warnings: [],
            took: 0,
          };
        },
      );
    const row = checkSession(result).find(
      (r) => r.group === (task === "word" ? "avoid" : "price"),
    );
    if (!row) throw Error("Target rule not evaluated");
    return {
      mode: result.scanMode || "uniform",
      candidates: result.sampleCount,
      times: result.frames.map((f) => f.time),
      proof: row.proof.map((c) => ({ at: c.at, text: c.text, score: c.score })),
      status: row.state,
      elapsed_ms: Math.round(performance.now() - start),
    };
  } finally {
    URL.revokeObjectURL(clip.url);
  }
}
Object.assign(globalThis, { run });
