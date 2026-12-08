(() => {
  const STORAGE_KEY = "vienna_calendar_hotornot_votes_v1";
  const PALETTE_SIZE = 8;
  const TOP_LIMIT = 10;
  const CRITERIA = [
    { key: "satisfaction", label: "Satisfaction" },
    { key: "relevance", label: "Relevance" },
    { key: "instagramable", label: "Instagramable" },
    { key: "sellable", label: "Sellable" },
    { key: "cool", label: "Cool" },
  ];

  const titleEl = document.getElementById("cal-title");
  const rangeEl = document.getElementById("cal-range");
  const versionLineEl = document.getElementById("version-line");
  const countdownEl = document.getElementById("countdown");
  const scheduleEl = document.getElementById("view-schedule");
  const leaderboardSection = document.getElementById("view-leaderboard");
  const leaderboardBody = document.getElementById("leaderboard-body");

  let calendarData = null;
  let currentView = "schedule";
  let currentSource = new URLSearchParams(location.search).get("source") === "live" ? "live" : "draft";
  let activeCategory = "overall";
  let openDrawerId = null;
  let draftCriteria = {};
  let countdownTimer = null;

  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  function eventKey(ev) {
    const raw = `${ev.date || ""}|${ev.venue || ""}|${ev.title || ""}`.toLowerCase();
    return raw.replace(/[^a-z0-9|]+/g, "_");
  }

  function loadVotes() {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch (_e) {
      return {};
    }
  }

  function saveVotes(votes) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(votes));
  }

  function addVote(id, scores) {
    const votes = loadVotes();
    if (!Array.isArray(votes[id])) {
      votes[id] = [];
    }
    votes[id].push({ ...scores, at: Date.now() });
    saveVotes(votes);
  }

  function getStats(id) {
    const all = loadVotes();
    const list = Array.isArray(all[id]) ? all[id] : [];
    const count = list.length;
    if (count === 0) {
      return { count: 0, overall: 0, averages: null };
    }

    const sums = { satisfaction: 0, relevance: 0, instagramable: 0, sellable: 0, cool: 0 };
    const counts = { satisfaction: 0, relevance: 0, instagramable: 0, sellable: 0, cool: 0 };
    let overallSum = 0;

    for (const v of list) {
      if (typeof v.overall === "number" && v.overall > 0) {
        overallSum += v.overall;
      } else {
        const vals = CRITERIA.map((c) => Number(v[c.key]) || 0).filter((n) => n > 0);
        overallSum += vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
      }
      for (const c of CRITERIA) {
        const n = Number(v[c.key]);
        if (n >= 1 && n <= 5) {
          sums[c.key] += n;
          counts[c.key] += 1;
        }
      }
    }

    const averages = {};
    for (const c of CRITERIA) {
      averages[c.key] = counts[c.key] > 0 ? +(sums[c.key] / counts[c.key]).toFixed(1) : 0;
    }

    return {
      count,
      overall: +(overallSum / count).toFixed(1),
      averages,
    };
  }

  function startCountdown(targetIso) {
    if (countdownTimer) {
      clearInterval(countdownTimer);
      countdownTimer = null;
    }
    const targetMs = Date.parse(targetIso || "");
    if (Number.isNaN(targetMs)) {
      countdownEl.textContent = "00:00:00";
      return;
    }
    function tick() {
      const diffSec = Math.max(0, Math.floor((targetMs - Date.now()) / 1000));
      const h = Math.floor(diffSec / 3600);
      const m = Math.floor((diffSec % 3600) / 60);
      const s = diffSec % 60;
      countdownEl.textContent = `${h >= 100 ? h : pad2(h)}:${pad2(m)}:${pad2(s)}`;
    }
    tick();
    countdownTimer = setInterval(tick, 1000);
  }

  function normalizeTokens(text) {
    return new Set(
      (text || "")
        .toLowerCase()
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .split(/[^a-z0-9]+/)
        .filter((t) => t.length > 1)
    );
  }

  function artistsRedundant(artists, title) {
    const a = normalizeTokens(artists);
    if (a.size === 0) return true;
    const t = normalizeTokens(title);
    for (const tok of a) {
      if (!t.has(tok)) return false;
    }
    return true;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function escapeAttr(str) {
    return escapeHtml(str).replace(/'/g, "&#39;");
  }

  function renderCompactStarsHtml(rating) {
    const val = parseFloat(rating) || 0;
    let html = "";
    for (let i = 1; i <= 5; i++) {
      if (val >= i) {
        html += '<span style="color:#FFD700;-webkit-text-stroke:0.5px #c8a400;">★</span>';
      } else if (val >= i - 0.5) {
        html += '<span style="position:relative;display:inline-block;color:transparent;-webkit-text-stroke:0.7px #555;">★<span style="position:absolute;left:0;top:0;overflow:hidden;width:50%;color:#FFD700;-webkit-text-stroke:0.5px #c8a400;">★</span></span>';
      } else {
        html += '<span style="color:transparent;-webkit-text-stroke:0.7px #777;">★</span>';
      }
    }
    return html;
  }

  function buildQuickStars(id, avg) {
    const wrap = document.createElement("div");
    wrap.className = "quick-stars";
    wrap.setAttribute("role", "group");
    wrap.setAttribute("aria-label", "Rate 1 to 5 stars");

    for (let value = 5; value >= 1; value--) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "star-btn";
      btn.title = `Rate ${value}/5`;
      btn.setAttribute("aria-label", `Rate ${value} out of 5`);
      if (avg >= value) {
        btn.classList.add("is-filled");
      } else if (avg >= value - 0.5) {
        btn.classList.add("is-half");
      }
      btn.addEventListener("click", () => {
        addVote(id, {
          overall: value,
          satisfaction: value,
          relevance: value,
          instagramable: value,
          sellable: value,
          cool: value,
        });
        renderAll();
      });
      wrap.appendChild(btn);
    }
    return wrap;
  }

  function buildCriteriaDrawer(id) {
    const drawer = document.createElement("div");
    drawer.className = "criteria-drawer";

    if (!draftCriteria[id]) {
      draftCriteria[id] = { satisfaction: 0, relevance: 0, instagramable: 0, sellable: 0, cool: 0 };
    }
    const state = draftCriteria[id];

    const list = document.createElement("div");
    list.className = "criteria-list";

    for (const c of CRITERIA) {
      const row = document.createElement("div");
      row.className = "crit-row";

      const label = document.createElement("span");
      label.className = "crit-label";
      label.textContent = c.label;
      row.appendChild(label);

      const stars = document.createElement("div");
      stars.className = "crit-stars";

      for (let val = 5; val >= 1; val--) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "star-btn";
        if (state[c.key] >= val) {
          btn.classList.add("is-filled");
        }
        btn.setAttribute("aria-label", `${c.label}: ${val} out of 5`);
        btn.addEventListener("click", () => {
          state[c.key] = val;
          renderAll();
        });
        stars.appendChild(btn);
      }

      row.appendChild(stars);
      list.appendChild(row);
    }

    drawer.appendChild(list);

    const actions = document.createElement("div");
    actions.className = "criteria-actions";

    const submit = document.createElement("button");
    submit.type = "button";
    submit.className = "oldschool-btn";
    submit.textContent = "submit";
    submit.addEventListener("click", () => {
      const filled = CRITERIA.map((c) => state[c.key]).filter((n) => n > 0);
      if (filled.length === 0) return;
      const avg = filled.reduce((a, b) => a + b, 0) / filled.length;
      addVote(id, { ...state, overall: avg });
      delete draftCriteria[id];
      openDrawerId = null;
      renderAll();
    });
    actions.appendChild(submit);

    const chosen = CRITERIA.map((c) => state[c.key]).filter((n) => n > 0);
    const hint = document.createElement("span");
    hint.textContent = chosen.length
      ? `avg ${(chosen.reduce((a, b) => a + b, 0) / chosen.length).toFixed(1)}/5`
      : "select stars above";
    actions.appendChild(hint);

    drawer.appendChild(actions);
    return drawer;
  }

  function renderSchedule(events) {
    scheduleEl.innerHTML = "";
    if (!events.length) {
      scheduleEl.innerHTML = '<p class="empty-state">No openings found.</p>';
      return;
    }

    const groups = new Map();
    for (const ev of events) {
      const key = ev.date || "";
      if (!groups.has(key)) {
        groups.set(key, { label: ev.day_label || key, items: [] });
      }
      groups.get(key).items.push(ev);
    }

    let colorIndex = 0;

    for (const group of groups.values()) {
      const section = document.createElement("section");
      section.className = "day-block";

      const heading = document.createElement("h2");
      heading.className = "day-label";
      heading.textContent = group.label;
      section.appendChild(heading);

      for (const ev of group.items) {
        const id = eventKey(ev);
        const stats = getStats(id);

        const row = document.createElement("article");
        row.className = "show-row";
        row.style.setProperty("--event-color", `var(--title-${colorIndex % PALETTE_SIZE})`);
        colorIndex += 1;

        const main = document.createElement("div");
        main.className = "show-row-main";

        const info = document.createElement("div");
        info.className = "show-info";

        const titleLine = document.createElement("div");
        titleLine.className = "show-title-line";
        const url = (ev.url || "").trim();
        if (url && /^https?:\/\//i.test(url)) {
          const a = document.createElement("a");
          a.className = "show-title-link";
          a.href = url;
          a.target = "_blank";
          a.rel = "noopener noreferrer";
          a.textContent = ev.title || "Untitled";
          titleLine.appendChild(a);
        } else {
          const span = document.createElement("span");
          span.className = "show-title-link";
          span.textContent = ev.title || "Untitled";
          titleLine.appendChild(span);
        }
        info.appendChild(titleLine);

        const artists = (ev.artists || "").trim();
        if (artists && !artistsRedundant(artists, ev.title || "")) {
          const artDiv = document.createElement("div");
          artDiv.className = "show-artists";
          artDiv.textContent = artists;
          info.appendChild(artDiv);
        }

        const metaDiv = document.createElement("div");
        metaDiv.className = "show-meta";
        const timeStr = (ev.time || "").trim() + (ev.time_guessed && currentSource === "draft" ? "?" : "");
        metaDiv.innerHTML = `${escapeHtml(ev.venue || "")}${ev.venue && timeStr ? " · " : ""}<span class="show-time">${escapeHtml(timeStr)}</span>`;
        info.appendChild(metaDiv);

        main.appendChild(info);

        const ratingBox = document.createElement("div");
        ratingBox.className = "show-rating-box";
        ratingBox.appendChild(buildQuickStars(id, stats.overall));

        const caption = document.createElement("div");
        caption.className = "rating-caption";

        const scoreText = stats.count > 0
          ? `<strong>${stats.overall.toFixed(1)}</strong> (${stats.count})`
          : "unrated";
        const scoreSpan = document.createElement("span");
        scoreSpan.innerHTML = scoreText;
        caption.appendChild(scoreSpan);

        const detailLink = document.createElement("a");
        detailLink.href = "#rate";
        detailLink.className = "detail-toggle";
        detailLink.textContent = openDrawerId === id ? "close" : "details";
        detailLink.addEventListener("click", (e) => {
          e.preventDefault();
          openDrawerId = openDrawerId === id ? null : id;
          renderAll();
        });
        caption.appendChild(detailLink);

        ratingBox.appendChild(caption);
        main.appendChild(ratingBox);
        row.appendChild(main);

        if (openDrawerId === id) {
          row.appendChild(buildCriteriaDrawer(id));
        }

        section.appendChild(row);
      }

      scheduleEl.appendChild(section);
    }
  }

  function scoreForCategory(stats, cat) {
    if (stats.count === 0) return -1;
    if (cat === "overall") return stats.overall;
    return stats.averages ? (stats.averages[cat] || 0) : 0;
  }

  function renderLeaderboard(events) {
    leaderboardBody.innerHTML = "";
    if (!events.length) {
      leaderboardBody.innerHTML = '<tr><td colspan="8" class="empty-state">No exhibitions available.</td></tr>';
      return;
    }

    const enriched = events.map((ev, index) => {
      const id = eventKey(ev);
      return {
        ev,
        id,
        colorVar: `var(--title-${index % PALETTE_SIZE})`,
        stats: getStats(id),
      };
    });

    enriched.sort((a, b) => {
      const sa = scoreForCategory(a.stats, activeCategory);
      const sb = scoreForCategory(b.stats, activeCategory);
      if (sb !== sa) return sb - sa;
      if (b.stats.count !== a.stats.count) return b.stats.count - a.stats.count;
      return (a.ev.title || "").localeCompare(b.ev.title || "");
    });

    const top10 = enriched.slice(0, TOP_LIMIT);

    document.querySelectorAll("[data-cat]").forEach((a) => {
      a.classList.toggle("is-active", a.dataset.cat === activeCategory);
    });
    document.querySelectorAll("[data-cat-head]").forEach((th) => {
      th.classList.toggle("is-active-col", th.dataset.catHead === activeCategory);
    });

    top10.forEach((item, idx) => {
      const { ev, stats, colorVar } = item;
      const tr = document.createElement("tr");
      const url = (ev.url || "").trim();
      const titleHtml = url && /^https?:\/\//i.test(url)
        ? `<a class="show-title-link" style="color:${colorVar}" href="${escapeAttr(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(ev.title || "Untitled")}</a>`
        : `<span style="color:${colorVar}">${escapeHtml(ev.title || "Untitled")}</span>`;

      const fmt = (val) => (stats.count > 0 && val > 0 ? val.toFixed(1) : "—");
      const avg = stats.averages || {};
      const colCls = (c) => (activeCategory === c ? "col-num is-active-col" : "col-num");

      tr.innerHTML = `
        <td class="col-rank">${idx + 1}</td>
        <td>
          <div class="tbl-title">${titleHtml}</div>
          <div class="tbl-sub">${escapeHtml(ev.venue || "")}${ev.day_label ? ` · ${escapeHtml(ev.day_label)}` : ""}</div>
          <div class="tbl-votes">${stats.count} vote${stats.count === 1 ? "" : "s"}</div>
        </td>
        <td class="${colCls("overall")}">
          <span class="tbl-stars">${renderCompactStarsHtml(stats.overall)}</span>
          ${fmt(stats.overall)}
        </td>
        <td class="${colCls("satisfaction")}">${fmt(avg.satisfaction)}</td>
        <td class="${colCls("relevance")}">${fmt(avg.relevance)}</td>
        <td class="${colCls("instagramable")}">${fmt(avg.instagramable)}</td>
        <td class="${colCls("sellable")}">${fmt(avg.sellable)}</td>
        <td class="${colCls("cool")}">${fmt(avg.cool)}</td>
      `;
      leaderboardBody.appendChild(tr);
    });
  }

  function renderAll() {
    if (!calendarData) return;
    const events = Array.isArray(calendarData.events) ? calendarData.events : [];
    renderSchedule(events);
    renderLeaderboard(events);
  }

  function syncNav() {
    document.querySelectorAll("[data-view]").forEach((a) => {
      a.classList.toggle("is-active", a.dataset.view === currentView);
    });
    document.querySelectorAll("[data-source]").forEach((a) => {
      a.classList.toggle("is-active", a.dataset.source === currentSource);
    });
    scheduleEl.classList.toggle("is-hidden", currentView !== "schedule");
    leaderboardSection.classList.toggle("is-hidden", currentView !== "leaderboard");
  }

  async function loadCalendar() {
    syncNav();
    const src = currentSource === "live" ? "../data/live.json" : "../data/draft.json";
    try {
      const resp = await fetch(`${src}?t=${Date.now()}`, { cache: "no-store" });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      calendarData = await resp.json();

      const weekLabel = calendarData.iso_week != null ? `CALENDAR · WEEK ${pad2(calendarData.iso_week)}` : "CALENDAR";
      titleEl.textContent = weekLabel;
      rangeEl.textContent = calendarData.date_range || "";
      document.title = `${weekLabel} — HotOrNot`;

      const vParts = [];
      if (currentSource === "draft") {
        vParts.push(calendarData.draft_version != null ? `draft #${calendarData.draft_version}` : "draft");
      } else {
        vParts.push("live");
      }
      if (calendarData.generated_at) {
        const d = new Date(calendarData.generated_at);
        if (!Number.isNaN(d.getTime())) {
          vParts.push(`${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}. ${pad2(d.getHours())}:${pad2(d.getMinutes())}`);
        }
      }
      versionLineEl.textContent = vParts.join(" · ");

      startCountdown(calendarData.countdown_target_iso);
      renderAll();
    } catch (err) {
      titleEl.textContent = "CALENDAR";
      rangeEl.textContent = "";
      versionLineEl.textContent = "";
      scheduleEl.innerHTML = `<p class="empty-state">Could not load ${currentSource} data (${escapeHtml(err.message)}).</p>`;
    }
  }

  document.querySelectorAll("[data-view]").forEach((a) => {
    a.addEventListener("click", (e) => {
      e.preventDefault();
      currentView = a.dataset.view;
      syncNav();
    });
  });

  document.querySelectorAll("[data-source]").forEach((a) => {
    a.addEventListener("click", (e) => {
      e.preventDefault();
      if (currentSource === a.dataset.source) return;
      currentSource = a.dataset.source;
      openDrawerId = null;
      loadCalendar();
    });
  });

  document.querySelectorAll("[data-cat]").forEach((a) => {
    a.addEventListener("click", (e) => {
      e.preventDefault();
      activeCategory = a.dataset.cat;
      renderAll();
    });
  });

  document.querySelectorAll("[data-cat-head]").forEach((th) => {
    th.addEventListener("click", () => {
      activeCategory = th.dataset.catHead;
      renderAll();
    });
  });

  document.getElementById("reset-votes").addEventListener("click", (e) => {
    e.preventDefault();
    localStorage.removeItem(STORAGE_KEY);
    draftCriteria = {};
    renderAll();
  });

  loadCalendar();
})();
