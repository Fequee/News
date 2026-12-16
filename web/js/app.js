(function () {
  "use strict";

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const AVATARS = ["🙂", "😎", "🤓", "🦊", "🐸", "🐱", "🦉", "🐢", "👽", "🤖", "🧙", "🥸", "🐙", "🦄", "🍉", "🧿"];
  const STICKERS = ["😂", "💀", "🤯", "😡", "🤡", "🍿", "🔥", "🫠", "👏", "🙏"];
  const NICK_A = ["Sleepy", "Spicy", "Caffeinated", "Suspicious", "Chaotic", "Polite", "Anonymous", "Dramatic", "Retired", "Undercover"];
  const NICK_B = ["Diplomat", "Simit", "Pundit", "Seagull", "Senator", "Çaycı", "Analyst", "Ferry", "Cat", "Kebab"];
  const SECTION_ORDER = ["world", "turkey", "interesting"];

  const state = {
    lang: localStorage.getItem("gundem.lang") || ((navigator.language || "en").toLowerCase().startsWith("tr") ? "tr" : "en"),
    section: "all",
    data: null,
    counts: {},
    story: null,
    comments: [],
    sort: "hot",
    replyTo: null,
    gif: null,
    lastPost: 0,
    poll: null,
  };

  const t = (key) => (window.I18N[state.lang] || window.I18N.en)[key] || window.I18N.en[key] || key;
  const field = (story, name) => story[`${name}_${state.lang}`] || story[`${name}_en`] || "";

  // ------------------------------------------------------------------ //
  // Language
  // ------------------------------------------------------------------ //
  function applyLang() {
    document.documentElement.lang = state.lang;
    $("#lang-toggle").textContent = state.lang === "en" ? "TR" : "EN";
    $$("[data-i18n]").forEach((el) => (el.textContent = t(el.dataset.i18n)));
    $$("[data-i18n-placeholder]").forEach((el) => (el.placeholder = t(el.dataset.i18nPlaceholder)));
    const flair = $("#flair");
    flair.length = 1;
    flair.options[0].textContent = t("noFlair");
    for (const f of window.FLAIRS[state.lang]) flair.add(new Option(f, f));
    renderDay();
    if (state.story) renderThread();
  }

  // ------------------------------------------------------------------ //
  // Data loading
  // ------------------------------------------------------------------ //
  async function loadDay(date) {
    const url = date ? `data/archive/${date}.json` : "data/news.json";
    try {
      const res = await fetch(url, { cache: "no-cache" });
      if (!res.ok) throw new Error(res.status);
      state.data = await res.json();
    } catch (e) {
      $("#feed").innerHTML = `<p class="empty">${esc(t("loadError"))}</p>`;
      return;
    }
    renderDay();
    refreshCounts();
    openFromHash();
  }

  async function loadArchiveIndex() {
    const select = $("#day-select");
    let days = [];
    try {
      const res = await fetch("data/archive/index.json", { cache: "no-cache" });
      if (res.ok) days = await res.json();
    } catch (_) {}
    select.innerHTML = `<option value="">${esc(t("today"))}</option>` +
      days.slice(1).map((d) => `<option value="${esc(d)}">${esc(d)}</option>`).join("");
    select.hidden = days.length < 2;
  }

  async function refreshCounts() {
    if (!state.data) return;
    try {
      state.counts = await Comments.counts(state.data.stories.map((s) => s.id));
    } catch (_) {
      state.counts = {};
    }
    $$(".discuss-btn").forEach((btn) => {
      btn.querySelector(".count").textContent = state.counts[btn.dataset.id] || 0;
    });
  }

  // ------------------------------------------------------------------ //
  // Feed rendering
  // ------------------------------------------------------------------ //
  function renderDay() {
    const d = state.data;
    if (!d) return;
    const score = d.chaos?.score ?? 0;
    $("#chaos-score").textContent = `${score}/10`;
    $("#chaos-bar").style.width = `${score * 10}%`;
    $("#chaos-quip").textContent = d.chaos?.[`quip_${state.lang}`] || d.chaos?.quip_en || "";
    const updated = new Date(d.generated_at);
    $("#updated-at").textContent = `${t("updated")}: ${updated.toLocaleString(state.lang === "tr" ? "tr-TR" : "en-GB", { dateStyle: "medium", timeStyle: "short" })}`;

    const notices = [];
    if (d.sample) notices.push(t("sample"));
    else if (d.ai_summaries === false) notices.push(t("noAi"));
    if (!Comments.remote) notices.push(t("localMode"));
    $("#notice").hidden = !notices.length;
    $("#notice").innerHTML = notices.map(esc).join("<br>");

    const stories = d.stories.filter((s) => state.section === "all" || s.section === state.section);
    if (!stories.length) {
      $("#feed").innerHTML = `<p class="empty">${esc(t("empty"))}</p>`;
      return;
    }
    let html = "";
    for (const section of SECTION_ORDER) {
      const group = stories.filter((s) => s.section === section);
      if (!group.length) continue;
      if (state.section === "all") html += `<h2 class="section-title">${esc(t(section))}</h2>`;
      html += group.map(storyCard).join("");
    }
    $("#feed").innerHTML = html;
  }

  function spice(n) {
    return "🌶️".repeat(Math.max(1, Math.min(5, n || 1)));
  }

  function storyBody(s) {
    const sources = (s.sources || [])
      .map((src) => `<a href="${esc(src.url)}" target="_blank" rel="noopener noreferrer" title="${esc(src.title)}">${esc(src.name)}</a>`)
      .join("");
    return `
      <div class="story-meta">
        <span class="story-emoji">${esc(s.emoji || "📰")}</span>
        <span>${esc(t(s.section))}</span>
        <span class="spice" title="Spice level ${s.spice}/5">${spice(s.spice)}</span>
      </div>
      <h3>${esc(field(s, "title"))}</h3>
      <p class="summary">${esc(field(s, "summary"))}</p>
      <div class="hot-take">${esc(field(s, "hot_take"))}</div>
      ${s.tags?.length ? `<div class="tags">${s.tags.map((tag) => `<span class="tag">#${esc(tag)}</span>`).join("")}</div>` : ""}
      <div class="story-foot">
        <div class="sources">${sources}</div>
      </div>`;
  }

  function storyCard(s) {
    return `
      <article class="story ${s.spice >= 5 ? "on-fire" : ""}" id="story-${esc(s.id)}">
        ${storyBody(s)}
        <div class="story-foot">
          <span></span>
          <button class="discuss-btn" data-id="${esc(s.id)}">💬 ${esc(t("discuss"))} · <span class="count">${state.counts[s.id] || 0}</span></button>
        </div>
      </article>`;
  }

  // ------------------------------------------------------------------ //
  // Discussion thread
  // ------------------------------------------------------------------ //
  function openThread(id, push = true) {
    const story = state.data?.stories.find((s) => s.id === id);
    if (!story) return;
    state.story = story;
    state.replyTo = null;
    state.gif = null;
    if (push) history.pushState({ story: id }, "", `#/story/${id}`);
    $("#thread").hidden = false;
    document.body.style.overflow = "hidden";
    renderThread();
    loadComments();
    clearInterval(state.poll);
    state.poll = setInterval(loadComments, 20000);
    showMoodGif(story);
  }

  function closeThread(pop = false) {
    $("#thread").hidden = true;
    document.body.style.overflow = "";
    clearInterval(state.poll);
    state.story = null;
    if (!pop && location.hash.startsWith("#/story/")) history.pushState({}, "", location.pathname + location.search);
    refreshCounts();
  }

  function openFromHash() {
    const m = location.hash.match(/^#\/story\/(.+)$/);
    if (m) openThread(decodeURIComponent(m[1]), false);
    else if (state.story) closeThread(true);
  }

  function renderThread() {
    const s = state.story;
    $("#thread-title").textContent = field(s, "title");
    $("#thread-story").innerHTML = storyBody(s) + `<img class="mood-gif" id="mood-gif" alt="" hidden>`;
    renderComments();
    updateComposer();
  }

  async function showMoodGif(story) {
    if (!Gifs.enabled || !story.gif_query) return;
    try {
      const gif = await Gifs.first(story.gif_query);
      const img = $("#mood-gif");
      if (gif && img && state.story === story) {
        img.src = gif.url;
        img.alt = gif.title || story.gif_query;
        img.hidden = false;
      }
    } catch (_) {}
  }

  async function loadComments() {
    if (!state.story) return;
    const id = state.story.id;
    try {
      const rows = await Comments.list(id);
      if (state.story?.id === id) {
        state.comments = rows;
        renderComments();
      }
    } catch (e) {
      console.warn(e);
    }
  }

  function timeAgo(iso) {
    const sec = Math.max(1, Math.round((Date.now() - new Date(iso)) / 1000));
    const rtf = new Intl.RelativeTimeFormat(state.lang, { numeric: "auto" });
    for (const [unit, size] of [["day", 86400], ["hour", 3600], ["minute", 60]]) {
      if (sec >= size) return rtf.format(-Math.floor(sec / size), unit);
    }
    return rtf.format(-sec, "second");
  }

  function hotness(c) {
    const ageHours = (Date.now() - new Date(c.created_at)) / 3.6e6;
    return (c.score + 1) / Math.pow(ageHours + 2, 1.5);
  }

  function renderComments() {
    const all = state.comments;
    $("#thread-count").textContent = `${all.length} ${t("comments")}`;
    const list = $("#comments");
    if (!all.length) {
      list.innerHTML = `<li class="empty">${esc(t("noComments"))}</li>`;
      return;
    }
    const sorter = state.sort === "new"
      ? (a, b) => new Date(b.created_at) - new Date(a.created_at)
      : (a, b) => hotness(b) - hotness(a);
    const votes = Comments.myVotes();
    const top = all.filter((c) => !c.parent_id).sort(sorter);
    const replies = (id) => all.filter((c) => c.parent_id === id).sort((a, b) => new Date(a.created_at) - new Date(b.created_at));

    const item = (c, depth) => {
      const kids = depth === 0 ? replies(c.id) : [];
      const my = votes[c.id] || 0;
      return `
        <li>
          <div class="comment" data-id="${esc(c.id)}">
            <span class="avatar">${esc(c.avatar || "🙂")}</span>
            <div class="comment-main">
              <div class="comment-head">
                <span class="nick">${esc(c.nickname)}</span>
                ${c.flair ? `<span class="flair">${esc(c.flair)}</span>` : ""}
                <time datetime="${esc(c.created_at)}">${esc(timeAgo(c.created_at))}</time>
              </div>
              ${c.body ? `<div class="comment-body">${esc(c.body)}</div>` : ""}
              ${c.gif_url ? `<img class="comment-gif" src="${esc(c.gif_url)}" alt="GIF" loading="lazy">` : ""}
              <div class="comment-actions">
                <button class="vote ${my === 1 ? "voted" : ""}" data-vote="1" aria-label="Upvote">▲</button>
                <span class="score">${c.score}</span>
                <button class="vote ${my === -1 ? "voted" : ""}" data-vote="-1" aria-label="Downvote">▼</button>
                ${depth === 0 ? `<button class="reply-btn" data-nick="${esc(c.nickname)}">↩ ${esc(t("reply"))}</button>` : ""}
              </div>
            </div>
          </div>
          ${kids.length ? `<ul class="replies">${kids.map((k) => item(k, 1)).join("")}</ul>` : ""}
        </li>`;
    };
    list.innerHTML = top.map((c) => item(c, 0)).join("");
  }

  // ------------------------------------------------------------------ //
  // Composer
  // ------------------------------------------------------------------ //
  function profile() {
    let p = JSON.parse(localStorage.getItem("gundem.profile") || "null");
    if (!p) {
      const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
      p = { nickname: `${pick(NICK_A)} ${pick(NICK_B)} #${Math.floor(Math.random() * 900 + 100)}`, avatar: pick(AVATARS) };
      localStorage.setItem("gundem.profile", JSON.stringify(p));
    }
    return p;
  }
  const saveProfile = (p) => localStorage.setItem("gundem.profile", JSON.stringify(p));

  function updateComposer() {
    const p = profile();
    $("#nickname").value = p.nickname;
    $("#avatar-btn").textContent = p.avatar;
    const replying = $("#replying");
    replying.hidden = !state.replyTo;
    if (state.replyTo) replying.querySelector("span").textContent = `${t("replyingTo")} ${state.replyTo.nick}`;
    const preview = $("#gif-preview");
    preview.hidden = !state.gif;
    if (state.gif) preview.querySelector("img").src = state.gif.preview;
  }

  async function submitComment(e) {
    e.preventDefault();
    const body = $("#comment-body").value.trim();
    if (!body && !state.gif) return toast(t("emptyPost"));
    if (Date.now() - state.lastPost < 8000) return toast(t("tooFast"));
    const p = profile();
    p.nickname = $("#nickname").value.trim().slice(0, 32) || p.nickname;
    saveProfile(p);
    const btn = $("#composer [type=submit]");
    btn.disabled = true;
    try {
      const saved = await Comments.add({
        story_id: state.story.id,
        parent_id: state.replyTo?.id,
        nickname: p.nickname,
        avatar: p.avatar,
        body,
        gif_url: state.gif?.url,
        flair: $("#flair").value,
      });
      state.lastPost = Date.now();
      state.comments.push(saved);
      $("#comment-body").value = "";
      $("#flair").value = "";
      state.replyTo = null;
      state.gif = null;
      updateComposer();
      renderComments();
      burst(btn, body.match(/\p{Extended_Pictographic}/u)?.[0] || "🎉");
      toast(t("posted"));
    } catch (err) {
      console.warn(err);
      toast(t("postError"));
    } finally {
      btn.disabled = false;
    }
  }

  // ------------------------------------------------------------------ //
  // GIF picker
  // ------------------------------------------------------------------ //
  let gifTimer = null;
  function openGifPicker() {
    if (!Gifs.enabled) return toast(t("gifOff"));
    $("#gif-picker").hidden = false;
    const input = $("#gif-search");
    input.value = state.story?.gif_query || "";
    searchGifs(input.value);
    input.focus();
  }

  async function searchGifs(q) {
    const grid = $("#gif-results");
    try {
      const gifs = await Gifs.search(q);
      grid.innerHTML = gifs.length
        ? gifs.map((g, i) => `<img src="${esc(g.preview)}" alt="${esc(g.title)}" data-i="${i}" loading="lazy">`).join("")
        : `<p>${esc(t("noGifs"))}</p>`;
      grid.onclick = (e) => {
        const i = e.target.dataset?.i;
        if (i === undefined) return;
        state.gif = gifs[Number(i)];
        $("#gif-picker").hidden = true;
        updateComposer();
      };
    } catch (_) {
      grid.innerHTML = `<p>${esc(t("noGifs"))}</p>`;
    }
  }

  // ------------------------------------------------------------------ //
  // Fun bits
  // ------------------------------------------------------------------ //
  function burst(el, emoji) {
    const r = el.getBoundingClientRect();
    for (let i = 0; i < 12; i++) {
      const s = document.createElement("span");
      s.className = "burst";
      s.textContent = emoji;
      s.style.left = `${r.left + r.width / 2}px`;
      s.style.top = `${r.top}px`;
      s.style.setProperty("--dx", `${(Math.random() - 0.5) * 240}px`);
      s.style.setProperty("--dy", `${-80 - Math.random() * 200}px`);
      s.style.setProperty("--rot", `${(Math.random() - 0.5) * 720}deg`);
      document.body.appendChild(s);
      setTimeout(() => s.remove(), 1200);
    }
  }

  let toastTimer;
  function toast(msg) {
    const el = $("#toast");
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (el.hidden = true), 2600);
  }

  // ------------------------------------------------------------------ //
  // Countdown to the 03:00 UTC refresh
  // ------------------------------------------------------------------ //
  function nextRefresh() {
    const now = new Date();
    const target = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 3, 0, 0));
    if (target <= now) target.setUTCDate(target.getUTCDate() + 1);
    return target;
  }

  let target = nextRefresh();
  function tick() {
    let ms = target - Date.now();
    if (ms <= 0) {
      target = nextRefresh();
      // The build takes a few minutes; check for fresh data shortly after 03:00.
      setTimeout(() => { if (!$("#day-select").value) loadDay(); loadArchiveIndex(); }, 10 * 60 * 1000);
      ms = target - Date.now();
    }
    const h = Math.floor(ms / 3.6e6), m = Math.floor((ms % 3.6e6) / 6e4), s = Math.floor((ms % 6e4) / 1000);
    $("#countdown").textContent = [h, m, s].map((n) => String(n).padStart(2, "0")).join(":");
  }

  // ------------------------------------------------------------------ //
  // Wire up
  // ------------------------------------------------------------------ //
  function init() {
    $("#stickers").innerHTML = STICKERS.map((s) => `<button type="button" aria-label="${s}">${s}</button>`).join("");

    $("#lang-toggle").onclick = () => {
      state.lang = state.lang === "en" ? "tr" : "en";
      localStorage.setItem("gundem.lang", state.lang);
      applyLang();
    };
    $$(".tab").forEach((tab) =>
      (tab.onclick = () => {
        $$(".tab").forEach((x) => x.classList.toggle("active", x === tab));
        state.section = tab.dataset.section;
        renderDay();
        refreshCounts();
      })
    );
    $("#day-select").onchange = (e) => loadDay(e.target.value);
    $("#feed").onclick = (e) => {
      const btn = e.target.closest(".discuss-btn");
      if (btn) openThread(btn.dataset.id);
    };
    $("#thread-close").onclick = () => closeThread();
    window.addEventListener("popstate", openFromHash);

    $$(".sort .pill").forEach((b) =>
      (b.onclick = () => {
        $$(".sort .pill").forEach((x) => x.classList.toggle("active", x === b));
        state.sort = b.dataset.sort;
        renderComments();
      })
    );
    $("#comments").onclick = async (e) => {
      const row = e.target.closest(".comment");
      if (!row) return;
      const id = row.dataset.id;
      if (e.target.matches(".vote")) {
        const delta = Number(e.target.dataset.vote);
        try {
          const { score } = await Comments.vote(id, delta);
          const c = state.comments.find((x) => x.id === id);
          if (c && score !== null) c.score = score;
          renderComments();
          if (delta > 0) burst(e.target, "⬆️");
        } catch (err) { console.warn(err); }
      } else if (e.target.matches(".reply-btn")) {
        state.replyTo = { id, nick: e.target.dataset.nick };
        updateComposer();
        $("#comment-body").focus();
      }
    };
    $("#composer").onsubmit = submitComment;
    $("#cancel-reply").onclick = () => { state.replyTo = null; updateComposer(); };
    $("#stickers").onclick = (e) => {
      if (e.target.tagName !== "BUTTON") return;
      const ta = $("#comment-body");
      ta.value += e.target.textContent;
      burst(e.target, e.target.textContent);
    };
    $("#avatar-btn").onclick = () => {
      const p = profile();
      p.avatar = AVATARS[(AVATARS.indexOf(p.avatar) + 1) % AVATARS.length];
      saveProfile(p);
      $("#avatar-btn").textContent = p.avatar;
    };
    $("#gif-btn").onclick = openGifPicker;
    $("#gif-remove").onclick = () => { state.gif = null; updateComposer(); };
    $("#gif-close").onclick = () => ($("#gif-picker").hidden = true);
    $("#gif-search").oninput = (e) => {
      clearTimeout(gifTimer);
      gifTimer = setTimeout(() => searchGifs(e.target.value), 350);
    };
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      if (!$("#gif-picker").hidden) $("#gif-picker").hidden = true;
      else if (state.story) closeThread();
    });

    applyLang();
    tick();
    setInterval(tick, 1000);
    loadArchiveIndex();
    loadDay();

    if ("serviceWorker" in navigator && location.protocol !== "file:") {
      navigator.serviceWorker.register("sw.js").catch(() => {});
    }
  }

  init();
})();
