(() => {
  const WORKER_URL = "https://pastebin-admin.pastebin-admin.workers.dev";
  const SESSION_KEY = "pastebin_admin_pw";

  const loginView = document.getElementById("login-view");
  const editorView = document.getElementById("editor-view");
  const loginForm = document.getElementById("login-form");
  const passwordInput = document.getElementById("password-input");
  const loginStatus = document.getElementById("login-status");
  const weekLabelEl = document.getElementById("week-label");
  const editorStatus = document.getElementById("editor-status");
  const eventsContainer = document.getElementById("events-container");

  const addBtn = document.getElementById("add-btn");
  const saveBtn = document.getElementById("save-btn");
  const logoutBtn = document.getElementById("logout-btn");

  const eventDialog = document.getElementById("event-dialog");
  const eventForm = document.getElementById("event-form");
  const dialogTitle = document.getElementById("dialog-title");
  const dialogClose = document.getElementById("dialog-close");
  const dialogCancel = document.getElementById("dialog-cancel");
  const dialogDelete = document.getElementById("dialog-delete");
  const evDate = document.getElementById("ev-date");
  const evTitle = document.getElementById("ev-title");
  const evArtists = document.getElementById("ev-artists");
  const evVenue = document.getElementById("ev-venue");
  const evTime = document.getElementById("ev-time");
  const evGuessed = document.getElementById("ev-guessed");
  const evUrl = document.getElementById("ev-url");

  let password = "";
  let currentSha = "";
  let currentData = null;
  let dirty = false;
  let editingIndex = -1;

  function setStatus(el, msg, kind = "") {
    el.textContent = msg;
    el.classList.remove("status-error", "status-ok");
    if (kind === "error") el.classList.add("status-error");
    if (kind === "ok") el.classList.add("status-ok");
  }

  function formatEditedStamp(isoStr) {
    if (!isoStr) return "manually edited";
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return "manually edited";
    const dd = String(d.getDate()).padStart(2, "0");
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const hh = String(d.getHours()).padStart(2, "0");
    const min = String(d.getMinutes()).padStart(2, "0");
    return `manually edited ${dd}.${mm}. ${hh}:${min}`;
  }

  function formatDayLabel(dateIso) {
    const parts = (dateIso || "").split("-").map(Number);
    if (parts.length !== 3 || parts.some(Number.isNaN)) return dateIso || "";
    const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
    const weekday = d.toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" }).toUpperCase();
    const month = d.toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" }).toUpperCase();
    return `${weekday} · ${String(parts[2]).padStart(2, "0")} ${month}`;
  }

  function sortEvents(events) {
    events.sort((a, b) => {
      const da = a.date || "";
      const db = b.date || "";
      if (da !== db) return da.localeCompare(db);
      const ta = a.time || "";
      const tb = b.time || "";
      if (ta !== tb) return ta.localeCompare(tb);
      return (a.venue || "").localeCompare(b.venue || "");
    });
  }

  function markDirty(isDirty) {
    dirty = isDirty;
    saveBtn.disabled = !isDirty;
  }

  async function apiFetch(path, options = {}) {
    const resp = await fetch(`${WORKER_URL}${path}`, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${password}`,
        ...(options.headers || {}),
      },
    });
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      const err = new Error(body.error || `HTTP ${resp.status}`);
      err.status = resp.status;
      throw err;
    }
    return body;
  }

  function renderEvents() {
    eventsContainer.innerHTML = "";
    if (!currentData) return;

    const weekText = currentData.iso_week
      ? `Week ${String(currentData.iso_week).padStart(2, "0")} · ${currentData.date_range || ""}`
      : currentData.date_range || "";
    weekLabelEl.textContent = weekText;

    const events = Array.isArray(currentData.events) ? currentData.events : [];
    if (events.length === 0) {
      const empty = document.createElement("p");
      empty.className = "status-text";
      empty.textContent = "No events.";
      eventsContainer.appendChild(empty);
      return;
    }

    events.forEach((ev, idx) => {
      const card = document.createElement("article");
      card.className = "event-card";
      card.tabIndex = 0;
      card.setAttribute("role", "button");
      card.addEventListener("click", () => openDialog(idx));
      card.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          openDialog(idx);
        }
      });

      const day = document.createElement("div");
      day.className = "event-card-day";
      day.textContent = ev.day_label || formatDayLabel(ev.date);
      if (ev.locked || ev.edited_at) {
        const editTag = document.createElement("span");
        editTag.className = "lock-tag";
        editTag.textContent = formatEditedStamp(ev.edited_at);
        day.appendChild(editTag);
      }
      card.appendChild(day);

      const title = document.createElement("div");
      title.className = "event-card-title";
      title.textContent = ev.title || "Untitled";
      card.appendChild(title);

      if (ev.artists) {
        const artists = document.createElement("div");
        artists.className = "event-card-artists";
        artists.textContent = ev.artists;
        card.appendChild(artists);
      }

      const meta = document.createElement("div");
      meta.className = "event-card-meta";
      const timeDisplay = (ev.time || "") + (ev.time_guessed ? "?" : "");
      meta.textContent = [ev.venue, timeDisplay].filter(Boolean).join(" · ");
      card.appendChild(meta);

      const urlLine = document.createElement("div");
      urlLine.className = "event-card-url";
      urlLine.textContent = ev.url || "No URL";
      card.appendChild(urlLine);

      eventsContainer.appendChild(card);
    });
  }

  function openDialog(idx) {
    editingIndex = idx;
    const isNew = idx < 0;
    dialogTitle.textContent = isNew ? "Add Event" : "Edit Event";
    dialogDelete.hidden = isNew;

    if (isNew) {
      evDate.value = (currentData && currentData.monday) || new Date().toISOString().slice(0, 10);
      evTitle.value = "";
      evArtists.value = "";
      evVenue.value = "";
      evTime.value = "18:00";
      evGuessed.checked = false;
      evUrl.value = "";
    } else {
      const ev = currentData.events[idx];
      evDate.value = ev.date || "";
      evTitle.value = ev.title || "";
      evArtists.value = ev.artists || "";
      evVenue.value = ev.venue || "";
      evTime.value = ev.time || "18:00";
      evGuessed.checked = Boolean(ev.time_guessed);
      evUrl.value = ev.url || "";
    }
    eventDialog.showModal();
  }

  eventForm.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!currentData) return;
    const dateVal = evDate.value.trim();
    const updated = {
      date: dateVal,
      day_label: formatDayLabel(dateVal),
      title: evTitle.value.trim(),
      artists: evArtists.value.trim(),
      venue: evVenue.value.trim(),
      time: evTime.value.trim() || "18:00",
      time_guessed: evGuessed.checked,
      url: evUrl.value.trim(),
      locked: true,
      edited_at: new Date().toISOString(),
    };

    if (!Array.isArray(currentData.events)) {
      currentData.events = [];
    }
    if (editingIndex < 0) {
      currentData.events.push(updated);
    } else {
      currentData.events[editingIndex] = updated;
    }
    sortEvents(currentData.events);
    markDirty(true);
    renderEvents();
    eventDialog.close();
    setStatus(editorStatus, "Unsaved changes — tap Save.");
  });

  dialogDelete.addEventListener("click", () => {
    if (!currentData || editingIndex < 0) return;
    if (!confirm("Delete this event?")) return;
    const [removed] = currentData.events.splice(editingIndex, 1);
    if (removed) {
      if (!Array.isArray(currentData.manual_deleted)) {
        currentData.manual_deleted = [];
      }
      currentData.manual_deleted.push({
        date: removed.date || "",
        venue: removed.venue || "",
        title: removed.title || "",
      });
    }
    markDirty(true);
    renderEvents();
    eventDialog.close();
    setStatus(editorStatus, "Deleted (unsaved) — tap Save.");
  });

  dialogClose.addEventListener("click", () => eventDialog.close());
  dialogCancel.addEventListener("click", () => eventDialog.close());

  saveBtn.addEventListener("click", async () => {
    if (!currentData || !dirty) return;
    saveBtn.disabled = true;
    setStatus(editorStatus, "Saving…");
    try {
      const res = await apiFetch("/data?file=live", {
        method: "PUT",
        body: JSON.stringify({ data: currentData, sha: currentSha }),
      });
      currentSha = res.sha;
      currentData = res.data;
      markDirty(false);
      renderEvents();
      setStatus(editorStatus, "Saved! Live updates in ~30–60s.", "ok");
    } catch (err) {
      saveBtn.disabled = false;
      if (err.status === 409) {
        setStatus(editorStatus, "Conflict: live.json changed on GitHub. Logout and re-open.", "error");
      } else {
        setStatus(editorStatus, err.message, "error");
      }
    }
  });

  addBtn.addEventListener("click", () => openDialog(-1));

  function lockOut(msg = "") {
    password = "";
    sessionStorage.removeItem(SESSION_KEY);
    currentData = null;
    currentSha = "";
    editorView.hidden = true;
    loginView.hidden = false;
    passwordInput.value = "";
    setStatus(loginStatus, msg, msg ? "error" : "");
  }

  logoutBtn.addEventListener("click", () => lockOut(""));

  async function tryUnlock(pw) {
    password = pw;
    setStatus(loginStatus, "Checking…");
    try {
      const res = await apiFetch("/data?file=live");
      sessionStorage.setItem(SESSION_KEY, pw);
      currentData = res.data;
      currentSha = res.sha;
      markDirty(false);
      loginView.hidden = true;
      editorView.hidden = false;
      renderEvents();
      setStatus(editorStatus, `${(currentData.events || []).length} events.`);
    } catch (err) {
      password = "";
      sessionStorage.removeItem(SESSION_KEY);
      setStatus(loginStatus, err.status === 401 ? "Wrong password." : err.message, "error");
    }
  }

  loginForm.addEventListener("submit", (e) => {
    e.preventDefault();
    tryUnlock(passwordInput.value);
  });

  const savedSessionPw = sessionStorage.getItem(SESSION_KEY);
  if (savedSessionPw) {
    tryUnlock(savedSessionPw);
  }
})();
