"use strict";
(() => {
  const el = (id) => document.getElementById(id);
  const put = (id, v) => {
    el(id).textContent = v;
  };
  const add = (parent, tag, content, cls) => {
    const node = document.createElement(tag);
    if (content !== undefined) node.textContent = content;
    if (cls) node.className = cls;
    parent.append(node);
    return node;
  };
  const { score, rows } = JSON.parse(el("record").textContent);
  const filters = [
    ["all", "全部"],
    ["gain", "逐帧找回"],
    ["loss", "普通胜出"],
    ["both", "两组命中"],
    ["miss", "两组漏检"],
    ["control", "阴性对照"],
  ];
  const tag = (r) =>
    !r.case.positive
      ? "control"
      : r.quick.hit
        ? r.sequential.hit
          ? "both"
          : "loss"
        : r.sequential.hit
          ? "gain"
          : "miss";
  const names = { quick: "普通抽查", sequential: "逐帧浏览" };
  const counter = {
    attention: "明确提示",
    review: "需人工确认",
    observed: "未报差异",
  };
  const form = { outline: "描边字", caption: "字幕条", tag: "标签" };
  const num = (i) => String(i).padStart(3, "0");
  const frame = (i) => "F" + num(i);
  let group = "all",
    selected = [],
    current = null,
    desired = 0,
    pressed;
  const video = el("clip"),
    select = el("case");
  const sceneText = {
    gain: "逐帧浏览找到了这次闪现。",
    loss: "这一支，普通抽查找到了。",
    both: "两种方法都带回了证据。",
    miss: "这一支，两组都没有定位到。",
    control: "这是一支阴性对照。",
  };
  function result(r, key) {
    const arm = r[key];
    return r.case.positive
      ? arm.hit
        ? "命中"
        : "未定位"
      : arm.status === "attention"
        ? "误报"
        : "未误报";
  }
  function renderCounts() {
    const d = score.paired;
    put(
      "totals",
      "逐帧新增 " +
        d.sequential_only +
        " 支，也漏掉普通模式找到的 " +
        d.quick_only +
        " 支",
    );
    Object.keys(names).forEach((m, j) => {
      put("num" + (j + 1), score[m].localized + " / " + score.positive);
      el("bar" + (j + 1)).style.width =
        (100 * score[m].localized) / score.positive + "%";
      const tr = add(el("by-duration"), "tr");
      add(tr, "th", names[m]).scope = "row";
      for (const t of [1, 2, 4, 8, 15, 24])
        add(tr, "td", score[m].by_length[t]);
    });
    for (const [key, label] of filters) {
      const n = rows.filter((r) => key === "all" || tag(r) === key).length;
      const btn = add(el("filters"), "button", label);
      add(btn, "span", n);
      btn.dataset.key = key;
      btn.onclick = () => {
        const prefer = key === "gain" ? 27 : key === "loss" ? 2 : undefined;
        switchGroup(key, prefer);
      };
    }
  }
  function activeFilter() {
    for (const b of el("filters").children)
      b.setAttribute("aria-pressed", String(b.dataset.key === group));
  }
  function switchGroup(key, id) {
    group = key;
    activeFilter();
    selected = rows.filter((r) => key === "all" || tag(r) === key);
    select.replaceChildren();
    for (const r of selected) {
      const c = r.case;
      const opt = add(
        select,
        "option",
        num(c.id) + "　" + c.text + " · " + (c.end - c.start) + " 帧",
      );
      opt.value = String(c.id);
    }
    choose(selected.find((v) => v.case.id === id) || selected[0]);
  }
  function setFrame(t) {
    const f = Math.max(0, Math.min(191, Math.floor(t * 24 + 0.00001)));
    el("scrub").value = String(f);
    put("frame", frame(f) + "　" + t.toFixed(3) + " s");
    for (const mark of document.querySelectorAll(".marker"))
      mark.style.left = (t * 100) / 8 + "%";
    el("previous").disabled = f === 0;
    el("next").disabled = f === 191;
  }
  function goTo(t, message, button) {
    video.pause();
    desired = Math.max(0, Math.min(7.999, t));
    if (video.readyState >= 1) video.currentTime = desired;
    if (pressed) pressed.setAttribute("aria-pressed", "false");
    pressed = button;
    if (button) button.setAttribute("aria-pressed", "true");
    setFrame(desired);
    put(
      "locator",
      message || "在原片上查看第 " + frame(Math.floor(desired * 24)) + " 帧。",
    );
  }
  function goFrame(i, message) {
    goTo((Math.max(0, Math.min(191, i)) + 0.5) / 24, message);
  }
  function inspect() {
    const c = current.case;
    goFrame(c.start, "已定位到贴片第一帧。点“− 1 帧”对照它出现前的画面。");
  }
  function track(r, key) {
    const c = r.case,
      a = r[key];
    const div = add(el("tracks"), "section", undefined, "track");
    const row = add(div, "div", undefined, "trackheader");
    const left = add(row, "div");
    add(left, "b", names[key] + "　");
    add(left, "span", a.candidates + " 个候选 · 10 次识别");
    const status = result(r, key);
    add(
      row,
      "strong",
      status,
      c.positive
        ? a.hit
          ? "good"
          : ""
        : a.status === "attention"
          ? ""
          : "good",
    );
    const rail = add(div, "div", undefined, "rail");
    rail.setAttribute("aria-hidden", "true");
    const zone = add(rail, "div", undefined, "zone");
    zone.style.left = (100 * c.start) / 192 + "%";
    zone.style.width = (100 * (c.end - c.start)) / 192 + "%";
    const buttons = add(div, "div", undefined, "times");
    for (const time of a.times) {
      const proof = a.proof.find((v) => v.at === time);
      const exact =
        proof &&
        c.start - 1 <= time * 24 &&
        time * 24 < c.end + 1 &&
        a.status === "attention" &&
        proof.text.replaceAll(" ", "").includes(c.text.replaceAll(" ", ""));
      add(rail, "i", undefined, exact ? "tick found" : "tick").style.left =
        (time * 100) / 8 + "%";
      const btn = add(buttons, "button", time.toFixed(3), exact ? "found" : "");
      btn.setAttribute(
        "aria-label",
        names[key] +
          " " +
          time.toFixed(3) +
          " 秒" +
          (proof ? " · 依据 " + proof.text : ""),
      );
      btn.setAttribute("aria-pressed", "false");
      btn.onclick = () => {
        goTo(
          time,
          names[key] +
            " " +
            time.toFixed(3) +
            " 秒 · " +
            (proof
              ? "该时刻留下的依据为“" + proof.text + "”。"
              : "记录中没有把该时刻的文字列为提示依据。"),
          btn,
        );
        if (innerWidth <= 775) el("clip").scrollIntoView({ block: "center" });
      };
    }
    add(rail, "i", undefined, "marker");
    const proof = a.proof
      .slice(0, 2)
      .map((p) => p.at.toFixed(3) + " s　" + p.text);
    add(
      div,
      "p",
      counter[a.status] +
        " · " +
        (proof.length ? proof.join("　/　") : "没有记录到对应的明确提示原文"),
    );
  }
  function choose(r) {
    if (!r) return;
    current = r;
    const c = r.case,
      k = tag(r);
    select.value = String(c.id);
    const id = num(c.id);
    if (location.hash !== "#" + id) {
      try {
        history.replaceState(null, "", "#" + id);
      } catch {
        location.hash = id;
      }
    }
    put("video-id", "样本 " + id + "　/　24 fps");
    put("title", sceneText[k]);
    const task =
      c.task === "price"
        ? "商单约定 49 元，核对现价。"
        : "商单要求避开“下单返现”。";
    const tail = !c.positive
      ? "这条不应出现明确冲突。"
      : k === "miss"
        ? "请对比取样位置和原文，不能把未提示当作合格。"
        : k === "loss"
          ? "低清扫描经过全部画面，最终仍只有十次读字机会。"
          : "两种策略均使用同一组文字识别模型。";
    put("description", task + tail);
    put("target", "“" + c.text + "”　·　" + (c.end - c.start) + " 帧");
    put(
      "range",
      frame(c.start) +
        (c.end - c.start === 1 ? "" : " – " + frame(c.end - 1)) +
        "　/　" +
        form[c.style] +
        "　/　" +
        c.size +
        " px",
    );
    put("fingerprint", "SHA-256　" + c.sha256);
    el("tracks").replaceChildren();
    for (const key of Object.keys(names)) track(r, key);
    el("failure").hidden = true;
    const src = "./clips/" + id + ".mp4";
    el("original").href = src;
    el("original").download = "WebFlash2-" + id + ".mp4";
    video.pause();
    video.src = src;
    video.load();
    inspect();
  }
  function move(delta) {
    const pos = selected.indexOf(current);
    choose(selected[(pos + delta + selected.length) % selected.length]);
  }
  function fromHash() {
    const s = location.hash.slice(1);
    const id = /^\d{3}$/.test(s) && +s < rows.length ? +s : 27;
    if (current && current.case.id === id) return;
    switchGroup("all", id);
  }
  el("next").onclick = () => goFrame(+el("scrub").value + 1);
  el("previous").onclick = () => goFrame(+el("scrub").value - 1);
  el("jump").onclick = () => {
    inspect();
    if (innerWidth <= 775) video.scrollIntoView({ block: "center" });
  };
  el("back").onclick = () => move(-1);
  el("forward").onclick = () => move(1);
  el("scrub").oninput = (e) => goFrame(Number(e.target.value));
  select.onchange = () =>
    choose(selected.find((r) => r.case.id === +select.value));
  video.onloadedmetadata = () => {
    video.currentTime = desired;
  };
  video.oncanplay = () => {
    el("failure").hidden = true;
  };
  video.onerror = () => {
    el("failure").hidden = false;
  };
  video.ontimeupdate = () => setFrame(video.currentTime);
  video.onseeked = () => setFrame(video.currentTime);
  video.onpause = () => put("play", "播放原片");
  video.onplay = () => put("play", "暂停");
  el("play").onclick = async () => {
    if (!video.paused) {
      video.pause();
      return;
    }
    if (video.ended || video.currentTime > 7.96) video.currentTime = 0;
    if (pressed) pressed.setAttribute("aria-pressed", "false");
    put("locator", "正在回放合成原片。可暂停后前后移动一帧。");
    try {
      await video.play();
    } catch (e) {
      if (e.name !== "AbortError") el("failure").hidden = false;
    }
  };
  window.addEventListener("hashchange", fromHash);
  renderCounts();
  fromHash();
})();
