(() => {
  const PALETTE_SIZE = 8;
  const body = document.body;
  const mode = body.dataset.mode || "live";
  const dataSrc = body.dataset.src || "./data/live.json";

  const headerEl = document.getElementById("calendar-header");
  const daysEl = document.getElementById("calendar-days");
  const countdownEl = document.getElementById("countdown");
  const draftBadgeEl = document.getElementById("draft-badge");

  const UPDATE_POLL_MS = 15000;
  const UPDATE_WINDOW_MINUTES = 30;
  // Scheduled mid-week updater windows in Europe/Vienna time (startMinute inclusive, endMinute exclusive)
  // Sunday's publish window is driven dynamically by countdown_target_iso (with Sun 17:00 fallback if missing).
  const UPDATE_WINDOWS = [
    { weekday: "Tue", startMinute: 14 * 60 + 30, endMinute: 14 * 60 + 30 + UPDATE_WINDOW_MINUTES },
    { weekday: "Thu", startMinute: 14 * 60 + 30, endMinute: 14 * 60 + 30 + UPDATE_WINDOW_MINUTES },
  ];
  const SUNDAY_FALLBACK_WINDOW = {
    weekday: "Sun",
    startMinute: 17 * 60,
    endMinute: 17 * 60 + UPDATE_WINDOW_MINUTES,
  };

  let countdownTimerId = null;
  let updatePollInFlight = false;
  let currentVersionKey = null;
  let currentCountdownTargetMs = null;
  let lastRenderedData = null;
  let renderedTodayIso = null;
  let emptyWaveRafId = null;
  const completedWindowKeys = new Set();

  function stopEmptyWave() {
    if (emptyWaveRafId) {
      cancelAnimationFrame(emptyWaveRafId);
      emptyWaveRafId = null;
    }
  }

  function renderEmptyWave(container, message) {
    stopEmptyWave();
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const empty = document.createElement("p");
      empty.className = "empty-state";
      empty.textContent = message;
      container.appendChild(empty);
      return;
    }

    const track = document.createElement("div");
    track.className = "empty-wave";
    track.setAttribute("role", "status");
    track.setAttribute("aria-label", message);
    container.appendChild(track);

    const charNodes = [];
    let textWidth = 0;

    function measureChars() {
      const measurer = document.createElement("span");
      measurer.className = "empty-wave-char";
      measurer.style.visibility = "hidden";
      measurer.setAttribute("aria-hidden", "true");
      track.appendChild(measurer);
      let cursor = 0;
      for (const item of charNodes) {
        measurer.textContent = item.ch;
        const w = measurer.getBoundingClientRect().width || 6;
        item.offset = cursor;
        cursor += w;
      }
      measurer.remove();
      textWidth = cursor;
    }

    for (let i = 0; i < message.length; i++) {
      const ch = message[i];
      const span = document.createElement("span");
      span.className = "empty-wave-char";
      span.setAttribute("aria-hidden", "true");
      span.textContent = ch;
      track.appendChild(span);
      charNodes.push({ el: span, ch, offset: 0, i });
    }

    measureChars();
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        if (track.isConnected) {
          measureChars();
        }
      });
    }

    const start = performance.now();
    const SPEED_PX_PER_SEC = 22.4;

    function tick(now) {
      if (!track.isConnected) {
        emptyWaveRafId = null;
        return;
      }
      const t = (now - start) / 1000;
      const trackW = track.clientWidth || window.innerWidth || 540;
      const loopW = trackW + textWidth;
      const baseX = ((t * SPEED_PX_PER_SEC) % loopW) - textWidth;

      for (const item of charNodes) {
        const x = baseX + item.offset;
        const phase = item.i * 0.24 - t * 1.16;
        const y = Math.sin(phase) * 18;
        const rot = Math.cos(phase) * 9;
        item.el.style.transform = `translate3d(${x.toFixed(2)}px, calc(-50% + ${y.toFixed(2)}px), 0) rotate(${rot.toFixed(2)}deg)`;
      }
      emptyWaveRafId = requestAnimationFrame(tick);
    }

    emptyWaveRafId = requestAnimationFrame(tick);
  }

  function getVersionKey(data) {
    if (!data) {
      return "";
    }
    return `${data.generated_at || ""}|${data.countdown_target_iso || ""}`;
  }

  function getActiveUpdateWindowKey() {
    if (
      currentCountdownTargetMs !== null &&
      Date.now() >= currentCountdownTargetMs &&
      Date.now() < currentCountdownTargetMs + UPDATE_WINDOW_MINUTES * 60 * 1000
    ) {
      return `countdown-${currentCountdownTargetMs}`;
    }
    try {
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: "Europe/Vienna",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        weekday: "short",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }).formatToParts(new Date());
      const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
      const hour = Number(map.hour) === 24 ? 0 : Number(map.hour);
      const minute = Number(map.minute);
      const totalMinutes = hour * 60 + minute;
      const windows = currentCountdownTargetMs === null
        ? [...UPDATE_WINDOWS, SUNDAY_FALLBACK_WINDOW]
        : UPDATE_WINDOWS;
      for (const win of windows) {
        if (
          map.weekday === win.weekday &&
          totalMinutes >= win.startMinute &&
          totalMinutes < win.endMinute
        ) {
          return `${map.year}-${map.month}-${map.day}-${win.weekday}-${win.startMinute}`;
        }
      }
      return null;
    } catch (_e) {
      return null;
    }
  }

  async function checkForUpdates(activeWindowKey = null) {
    if (mode !== "live" || updatePollInFlight || !currentVersionKey) {
      return;
    }
    updatePollInFlight = true;
    try {
      const separator = dataSrc.includes("?") ? "&" : "?";
      const response = await fetch(`${dataSrc}${separator}t=${Date.now()}`, {
        cache: "no-store",
      });
      if (!response.ok) {
        return;
      }
      const nextData = await response.json();
      const nextVersionKey = getVersionKey(nextData);
      if (nextVersionKey && nextVersionKey !== currentVersionKey) {
        if (activeWindowKey) {
          completedWindowKeys.add(activeWindowKey);
        }
        renderCalendar(nextData);
      }
    } catch (_err) {
      // Keep the current calendar visible and retry on the next check.
    } finally {
      updatePollInFlight = false;
    }
  }

  function refreshTodayMarkerIfDateChanged() {
    if (!lastRenderedData || !renderedTodayIso) {
      return;
    }
    if (getViennaTodayIso() !== renderedTodayIso) {
      renderCalendar(lastRenderedData);
    }
  }

  function startUpdateWatcher() {
    setInterval(() => {
      if (document.hidden) {
        return;
      }
      refreshTodayMarkerIfDateChanged();
    }, 60000);

    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) {
        refreshTodayMarkerIfDateChanged();
        if (mode === "live") {
          checkForUpdates(getActiveUpdateWindowKey());
        }
      }
    });

    if (mode !== "live") {
      return;
    }
    setInterval(() => {
      if (document.hidden) {
        return;
      }
      const activeWindowKey = getActiveUpdateWindowKey();
      if (!activeWindowKey || completedWindowKeys.has(activeWindowKey)) {
        return;
      }
      checkForUpdates(activeWindowKey);
    }, UPDATE_POLL_MS);
  }

  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  function getViennaTodayIso() {
    try {
      const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Europe/Vienna",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).formatToParts(new Date());
      const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
      return `${map.year}-${map.month}-${map.day}`;
    } catch (_e) {
      const d = new Date();
      return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
    }
  }

  function startCountdown(targetIso) {
    if (countdownTimerId) {
      clearInterval(countdownTimerId);
      countdownTimerId = null;
    }
    if (!targetIso || !countdownEl) {
      return;
    }

    const targetMs = Date.parse(targetIso);
    if (Number.isNaN(targetMs)) {
      currentCountdownTargetMs = null;
      countdownEl.textContent = "00:00:00";
      return;
    }
    currentCountdownTargetMs = targetMs;

    function update() {
      const diffSec = Math.max(0, Math.floor((targetMs - Date.now()) / 1000));
      const hours = Math.floor(diffSec / 3600);
      const minutes = Math.floor((diffSec % 3600) / 60);
      const seconds = diffSec % 60;
      const hoursStr = hours >= 100 ? String(hours) : pad2(hours);
      countdownEl.textContent = `${hoursStr}:${pad2(minutes)}:${pad2(seconds)}`;
    }

    update();
    countdownTimerId = setInterval(update, 1000);
  }

  function formatDayLabel(dateIso, fallbackLabel) {
    if (fallbackLabel) {
      return fallbackLabel;
    }
    const parts = (dateIso || "").split("-").map(Number);
    if (parts.length !== 3 || parts.some(Number.isNaN)) {
      return dateIso || "";
    }
    const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
    const weekday = d.toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" }).toUpperCase();
    const month = d.toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" }).toUpperCase();
    return `${weekday} · ${pad2(parts[2])} ${month}`;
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

  function artistsRedundantWithTitle(artists, title) {
    const artistTokens = normalizeTokens(artists);
    if (artistTokens.size === 0) return true;
    const titleTokens = normalizeTokens(title);
    for (const token of artistTokens) {
      if (!titleTokens.has(token)) return false;
    }
    return true;
  }

  function renderCalendar(data) {
    lastRenderedData = data;
    currentVersionKey = getVersionKey(data);
    const isoWeek = data.iso_week != null ? pad2(data.iso_week) : "";
    const titleText = isoWeek ? `CALENDAR · WEEK ${isoWeek}` : "CALENDAR";
    const rangeText = data.date_range || "";

    document.title = mode === "draft"
      ? `${titleText} — Draft Preview`
      : "pastebin.plus";

    headerEl.innerHTML = "";
    const titleDiv = document.createElement("div");
    titleDiv.className = "calendar-title";
    titleDiv.textContent = titleText;
    headerEl.appendChild(titleDiv);

    if (rangeText) {
      const rangeDiv = document.createElement("div");
      rangeDiv.className = "calendar-range";
      rangeDiv.textContent = rangeText;
      headerEl.appendChild(rangeDiv);
    }

    if (mode === "draft" && draftBadgeEl) {
      const parts = ["draft"];
      if (data.draft_version != null) {
        parts.push(`#${data.draft_version}`);
      }
      if (data.generated_at) {
        const d = new Date(data.generated_at);
        if (!Number.isNaN(d.getTime())) {
          const stamp = `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}. ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
          parts.push(`· ${stamp}`);
          draftBadgeEl.title = `Generated ${data.generated_at}`;
        }
      }
      draftBadgeEl.textContent = parts.join(" ");
    }

    startCountdown(data.countdown_target_iso);

    const events = Array.isArray(data.events) ? data.events : [];
    stopEmptyWave();
    daysEl.innerHTML = "";

    if (events.length === 0) {
      const message = mode === "draft"
        ? "No draft openings available yet."
        : "No openings scheduled for this week.";
      renderEmptyWave(daysEl, message);
      return;
    }

    // Group events by date preserving order
    const groups = new Map();
    for (const ev of events) {
      const key = ev.date || "";
      if (!groups.has(key)) {
        groups.set(key, {
          date: key,
          label: formatDayLabel(key, ev.day_label),
          items: [],
        });
      }
      groups.get(key).items.push(ev);
    }

    const todayIso = getViennaTodayIso();
    renderedTodayIso = todayIso;
    let colorIndex = 0;

    for (const group of groups.values()) {
      const section = document.createElement("section");
      section.className = "day-section";

      const heading = document.createElement("h2");
      heading.className = "day-heading";
      if (group.date === todayIso) {
        const arrow = document.createElement("span");
        arrow.className = "today-arrow";
        arrow.setAttribute("aria-hidden", "true");
        arrow.textContent = "→";
        heading.appendChild(arrow);
        heading.setAttribute("aria-label", `${group.label} (Today)`);
      }
      heading.appendChild(document.createTextNode(group.label));
      section.appendChild(heading);

      const list = document.createElement("ul");
      list.className = "event-list";

      for (const ev of group.items) {
        const li = document.createElement("li");
        li.className = "event-item";
        li.style.setProperty("--event-color", `var(--title-${colorIndex % PALETTE_SIZE})`);
        colorIndex += 1;

        const url = (ev.url || "").trim();
        let titleEl;
        if (url && /^https?:\/\//i.test(url)) {
          titleEl = document.createElement("a");
          titleEl.href = url;
          titleEl.target = "_blank";
          titleEl.rel = "noopener noreferrer";
          titleEl.className = "event-title";
          titleEl.textContent = ev.title || "Untitled";
        } else {
          titleEl = document.createElement("span");
          titleEl.className = "event-title event-title-unlinked";
          titleEl.textContent = ev.title || "Untitled";
          if (mode === "draft") {
            const badge = document.createElement("span");
            badge.className = "event-missing-link";
            badge.textContent = "LINK TO VERIFY";
            titleEl.appendChild(badge);
          }
        }
        li.appendChild(titleEl);

        const artists = (ev.artists || "").trim();
        if (artists && !artistsRedundantWithTitle(artists, ev.title || "")) {
          const artistsEl = document.createElement("div");
          artistsEl.className = "event-artists";
          artistsEl.textContent = artists;
          li.appendChild(artistsEl);
        }

        const venue = (ev.venue || "").trim();
        const timeBase = (ev.time || "").trim();
        const timeDisplay = timeBase + (ev.time_guessed ? "?" : "");
        if (venue || timeDisplay) {
          const metaEl = document.createElement("div");
          metaEl.className = "event-meta";
          if (venue) {
            const venueSpan = document.createElement("span");
            venueSpan.className = "event-venue";
            venueSpan.textContent = venue;
            metaEl.appendChild(venueSpan);
          }
          if (venue && timeDisplay) {
            metaEl.appendChild(document.createTextNode(" · "));
          }
          if (timeDisplay) {
            const timeSpan = document.createElement("span");
            timeSpan.className = "event-time";
            timeSpan.textContent = timeDisplay;
            metaEl.appendChild(timeSpan);
          }
          li.appendChild(metaEl);
        }

        list.appendChild(li);
      }

      section.appendChild(list);
      daysEl.appendChild(section);
    }
  }

  async function load() {
    try {
      const separator = dataSrc.includes("?") ? "&" : "?";
      const response = await fetch(`${dataSrc}${separator}t=${Date.now()}`, {
        cache: "no-store",
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const data = await response.json();
      renderCalendar(data);
    } catch (err) {
      headerEl.innerHTML = '<div class="calendar-title">CALENDAR</div>';
      daysEl.innerHTML = `<p class="empty-state">Could not load calendar data (${err.message}).</p>`;
    }
  }

  load();
  startUpdateWatcher();
})();
