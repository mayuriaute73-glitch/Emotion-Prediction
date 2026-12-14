(() => {
  "use strict";

  /* ---------- Config ---------- */

  const ORDER = ["sadness", "joy", "love", "anger", "fear", "surprise"];

  const EMOTIONS = {
    sadness:  { emoji: "😢", color: "#4f7cac" },
    joy:      { emoji: "😄", color: "#f2b632" },
    love:     { emoji: "😍", color: "#e4577a" },
    anger:    { emoji: "😠", color: "#d6402b" },
    fear:     { emoji: "😨", color: "#7a5cb8" },
    surprise: { emoji: "😲", color: "#1fa79a" },
  };

  const NEUTRAL_COLOR = "#9aa3b8";
  const MAX_HISTORY = 6;
  const REQUEST_TIMEOUT_MS = 45000; // generous: free hosts can cold-start slowly

  const SAMPLES = [
    "I keep replaying our last conversation and it just hurts.",
    "We finally got the keys to our new place today!",
    "I'd cross the whole city just to sit next to you.",
    "They cancelled on me again and didn't even say sorry.",
    "I heard footsteps behind me and my hands won't stop shaking.",
    "I opened the door and the whole office was standing there.",
  ];

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ---------- Elements ---------- */

  const $ = (id) => document.getElementById(id);

  const form = $("form");
  const textarea = $("text");
  const counter = $("counter");
  const submitBtn = $("submit");
  const submitLabel = submitBtn.querySelector(".btn-label");
  const clearBtn = $("clear");
  const errorBox = $("error");
  const chips = $("chips");

  const reading = $("reading");
  const rEmoji = $("r-emoji");
  const rWord = $("r-word");
  const rMeta = $("r-meta");
  const rQuote = $("r-quote");
  const barsList = $("bars");

  const historySection = $("history");
  const historyList = $("history-list");
  const historyClear = $("history-clear");

  const statusEl = $("status");
  const statusText = $("status-text");

  /* ---------- State ---------- */

  let history = [];
  let busy = false;

  /* ---------- Build static bits ---------- */

  const barRefs = {};
  ORDER.forEach((key) => {
    const li = document.createElement("li");
    li.className = "bar";
    li.style.setProperty("--c", EMOTIONS[key].color);
    li.innerHTML = `
      <span class="bar-emoji" aria-hidden="true">${EMOTIONS[key].emoji}</span>
      <span class="bar-name">${key}</span>
      <span class="bar-track"><span class="bar-fill"></span></span>
      <span class="bar-pct">0%</span>`;
    barsList.appendChild(li);
    barRefs[key] = {
      li,
      fill: li.querySelector(".bar-fill"),
      pct: li.querySelector(".bar-pct"),
    };
  });

  SAMPLES.forEach((sentence) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "chip";
    b.textContent = sentence;
    b.addEventListener("click", () => {
      textarea.value = sentence;
      updateCounter();
      analyze();
    });
    chips.appendChild(b);
  });

  /* ---------- Helpers ---------- */

  const fmtPct = (p) => `${(p * 100).toFixed(1)}%`;

  function setAccent(color) {
    document.documentElement.style.setProperty("--accent", color);
  }

  function showError(message) {
    errorBox.textContent = message;
    errorBox.hidden = false;
  }

  function hideError() {
    errorBox.hidden = true;
    errorBox.textContent = "";
  }

  function updateCounter() {
    const n = textarea.value.length;
    counter.textContent = `${n} / 2000`;
    counter.classList.toggle("is-near", n > 1850);
  }

  function setBusy(state) {
    busy = state;
    submitBtn.disabled = state;
    submitBtn.classList.toggle("is-loading", state);
    submitLabel.textContent = state ? "Reading…" : "Read emotion";
    reading.dataset.state = state ? "loading" : reading.dataset.state === "loading" ? "done" : reading.dataset.state;
  }

  function countUp(el, target, label) {
    if (reduceMotion) {
      el.textContent = label(target);
      return;
    }
    const start = performance.now();
    const duration = 700;
    const tick = (now) => {
      const t = Math.min((now - start) / duration, 1);
      const eased = 1 - Math.pow(1 - t, 3);
      el.textContent = label(target * eased);
      if (t < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  /* ---------- Rendering ---------- */

  function renderResult(result, { animate = true } = {}) {
    const { text, emotion, confidence, probs } = result;
    const meta = EMOTIONS[emotion] || { emoji: "💭", color: NEUTRAL_COLOR };

    setAccent(meta.color);

    rEmoji.textContent = meta.emoji;
    rWord.textContent = emotion;

    reading.dataset.state = "done";
    reading.classList.remove("is-pop");
    if (animate && !reduceMotion) {
      void reading.offsetWidth; // restart the animation
      reading.classList.add("is-pop");
    }

    countUp(rMeta, confidence, (v) => `${fmtPct(v)} confident`);

    rQuote.textContent = `“${text}”`;
    rQuote.hidden = false;

    ORDER.forEach((key) => {
      const p = probs[key] ?? 0;
      const ref = barRefs[key];
      ref.li.classList.toggle("is-top", key === emotion);
      ref.fill.style.width = `${Math.max(p * 100, p > 0 ? 1 : 0)}%`;
      countUp(ref.pct, p, fmtPct);
    });
  }

  function renderHistory() {
    historyList.textContent = "";
    historySection.hidden = history.length === 0;

    history.forEach((item, i) => {
      const li = document.createElement("li");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "history-item";
      btn.setAttribute("aria-label", `Show reading: ${item.emotion}, ${item.text}`);

      const emoji = document.createElement("span");
      emoji.className = "history-emoji";
      emoji.textContent = (EMOTIONS[item.emotion] || {}).emoji || "💭";

      const text = document.createElement("span");
      text.className = "history-text";
      text.textContent = item.text;

      const meta = document.createElement("span");
      meta.className = "history-meta";
      meta.innerHTML = `<b></b> ${fmtPct(item.confidence)}`;
      meta.querySelector("b").textContent = item.emotion;

      btn.append(emoji, text, meta);
      btn.addEventListener("click", () => {
        textarea.value = item.text;
        updateCounter();
        hideError();
        renderResult(history[i]);
        reading.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "center" });
      });

      li.appendChild(btn);
      historyList.appendChild(li);
    });
  }

  /* ---------- API ---------- */

  async function predict(text) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const res = await fetch("/predict", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
        signal: controller.signal,
      });

      if (!res.ok) {
        let detail = "";
        try {
          const body = await res.json();
          detail = typeof body.detail === "string" ? body.detail : "";
        } catch (_) { /* ignore */ }

        if (res.status === 503) {
          throw new Error(detail || "The model is still loading. Wait a few seconds and try again.");
        }
        if (res.status === 422) {
          throw new Error("Enter between 1 and 2000 characters.");
        }
        throw new Error(detail || `The server returned an error (${res.status}). Try again.`);
      }

      return await res.json();
    } catch (err) {
      if (err.name === "AbortError") {
        throw new Error("The request took too long. The server may be waking up, so try again.");
      }
      if (err instanceof TypeError) {
        throw new Error("Can't reach the server. Check your connection and try again.");
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  async function analyze() {
    if (busy) return;

    const text = textarea.value.trim();
    if (!text) {
      showError("Type a sentence first, then press Read emotion.");
      textarea.focus();
      return;
    }

    hideError();
    setBusy(true);
    rWord.textContent = "Reading…";
    rMeta.textContent = "Scoring six emotions";

    try {
      const data = await predict(text);
      const probs = data.all_probablities || data.all_probabilities || {};

      const result = {
        text: data.text || text,
        emotion: data.predicted_emotion,
        confidence: data.confidence,
        probs,
      };

      setBusy(false);
      renderResult(result);

      history = [result, ...history.filter((h) => h.text !== result.text)].slice(0, MAX_HISTORY);
      renderHistory();
    } catch (err) {
      setBusy(false);
      resetReading();
      showError(err.message);
    }
  }

  function resetReading() {
    reading.dataset.state = "idle";
    reading.classList.remove("is-pop");
    setAccent(NEUTRAL_COLOR);
    rEmoji.textContent = "💭";
    rWord.textContent = "Waiting for words";
    rMeta.textContent = "Your result will appear here.";
    rQuote.hidden = true;
    ORDER.forEach((key) => {
      barRefs[key].li.classList.remove("is-top");
      barRefs[key].fill.style.width = "0";
      barRefs[key].pct.textContent = "0%";
    });
  }

  async function checkHealth() {
    try {
      const res = await fetch("/health");
      const data = await res.json();
      if (data.model_loaded) {
        statusEl.dataset.state = "ready";
        statusText.textContent = "Model ready";
      } else {
        statusEl.dataset.state = "loading";
        statusText.textContent = "Model loading…";
        setTimeout(checkHealth, 3000);
      }
    } catch (_) {
      statusEl.dataset.state = "offline";
      statusText.textContent = "Server offline";
      setTimeout(checkHealth, 8000);
    }
  }

  /* ---------- Events ---------- */

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    analyze();
  });

  textarea.addEventListener("input", () => {
    updateCounter();
    if (!errorBox.hidden) hideError();
  });

  textarea.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      analyze();
    }
  });

  clearBtn.addEventListener("click", () => {
    textarea.value = "";
    updateCounter();
    hideError();
    resetReading();
    textarea.focus();
  });

  historyClear.addEventListener("click", () => {
    history = [];
    renderHistory();
  });

  /* ---------- Init ---------- */

  updateCounter();
  resetReading();
  checkHealth();
})();
