(() => {
  // Replace with your deployed Cloudflare Worker URL from `wrangler deploy`
  const WORKER_URL = "https://pastebin-admin.YOUR-SUBDOMAIN.workers.dev";
  const STORAGE_KEY = "pastebin_admin_pw";

  const loginView = document.getElementById("login-view");
  const editorView = document.getElementById("editor-view");
  const loginForm = document.getElementById("login-form");
  const passwordInput = document.getElementById("password-input");
  const rememberCheckbox = document.getElementById("remember-checkbox");
  const loginStatus = document.getElementById("login-status");
  const weekLabelEl = document.getElementById("week-label");
  const editorStatus = document.getElementById("editor-status");
  const eventsContainer = document.getElementById("events-container");

  const tabLive = document.getElementById("tab-live");
  const tabDraft = document.getElementById("tab-draft");
  const reloadBtn = document.getElementById("reload-btn");
  const publishBtn = document.getElementById("publish-btn");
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
  let activeFile = "live";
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
    if (WORKER_URL.includes("YOUR-SUBDOMAIN")) {
      throw new Error("Set WORKER_URL in admin0/admin.js first.");
    }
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
      empty.textContent = "No events in this file.";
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

      const main = document.createElement("div");
      main.className = "event-card-main";

      const day = document.createElement("div");
      day.className = "event-card-day";
      day.textContent = ev.day_label || formatDayLabel(ev.date);
      if (ev.locked) {
        const lockTag = document.createElement("span");
        lockTag.className = "lock-tag";
        lockTag.textContent = "locked";
        day.appendChild(lockTag);
      }
      main.appendChild(day);

      const title = document.createElement("div");
      title.className = "event-card-title";
      title.textContent = ev.title || "Untitled";
      main.appendChild(title);

      if (ev.artists) {
        const artists = document.createElement("div");
        artists.className = "event-card-artists";
        artists.textContent = ev.artists;
        main.appendChild(artists);
      }

      const meta = document.createElement("div");
      meta.className = "event-card-meta";
      const timeDisplay = (ev.time || "") + (ev.time_guessed ? "?" : "");
      meta.textContent = [ev.venue, timeDisplay].filter(Boolean).join(" · ");
      main.appendChild(meta);

      const urlLine = document.createElement("div");
      urlLine.className = "event-card-url";
      urlLine.textContent = ev.url || "No URL";
      main.appendChild(urlLine);

      card.appendChild(main);
      eventsContainer.appendChild(card);
    });
  }

  async function loadFile(fileKey) {
    activeFile = fileKey;
    tabLive.classList.toggle("active", fileKey === "live");
    tabDraft.classList.toggle("active", fileKey === "draft");
    publishBtn.hidden = fileKey !== "draft";

    setStatus(editorStatus, `Loading ${fileKey}.json…`);
    try {
      const res = await apiFetch(`/data?file=${fileKey}`);
      currentData = res.data;
      currentSha = res.sha;
      markDirty(false);
      renderEvents();
      setStatus(editorStatus, `Loaded ${fileKey}.json (${(currentData.events || []).length} events).`);
    } catch (err) {
      if (err.status === 401) {
        lockOut("Session expired or wrong password.");
        return;
      }
      setStatus(editorStatus, err.message, "error");
    }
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
      ...(activeFile === "live" ? { locked: true } : {}),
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
    setStatus(editorStatus, "Unsaved changes — tap Save to publish to GitHub.");
  });

  dialogDelete.addEventListener("click", () => {
    if (!currentData || editingIndex < 0) return;
    const [removed] = currentData.events.splice(editingIndex, 1);
    if (activeFile === "live" && removed) {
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
    setStatus(editorStatus, "Event deleted (unsaved) — tap Save to commit.");
  });

  dialogClose.addEventListener("click", () => eventDialog.close());
  dialogCancel.addEventListener("click", () => eventDialog.close());

  saveBtn.addEventListener("click", async () => {
    if (!currentData || !dirty) return;
    saveBtn.disabled = true;
    setStatus(editorStatus, `Saving ${activeFile}.json…`);
    try {
      const res = await apiFetch(`/data?file=${activeFile}`, {
        method: "PUT",
        body: JSON.stringify({ data: currentData, sha: currentSha }),
      });
      currentSha = res.sha;
      currentData = res.data;
      markDirty(false);
      renderEvents();
      setStatus(editorStatus, `Saved ${activeFile}.json! GitHub Pages updates in ~30–60s.`, "ok");
    } catch (err) {
      saveBtn.disabled = false;
      if (err.status === 409) {
        setStatus(editorStatus, "Conflict: file changed on GitHub. Tap Reload and re-apply.", "error");
      } else {
        setStatus(editorStatus, err.message, "error");
      }
    }
  });

  publishBtn.addEventListener("click", async () => {
    if (dirty && !confirm("You have unsaved edits in draft.json. Publish the last saved draft to live?")) {
      return;
    }
    if (!dirty && !confirm("Publish draft.json to live.json?")) {
      return;
    }
    publishBtn.disabled = true;
    setStatus(editorStatus, "Publishing draft → live…");
    try {
      await apiFetch("/publish", { method: "POST", body: "{}" });
      setStatus(editorStatus, "Published draft to live.json! Switching to Live…", "ok");
      await loadFile("live");
    } catch (err) {
      setStatus(editorStatus, err.message, "error");
    } finally {
      publishBtn.disabled = false;
    }
  });

  tabLive.addEventListener("click", () => {
    if (activeFile === "live") return;
    if (dirty && !confirm("Discard unsaved changes?")) return;
    loadFile("live");
  });

  tabDraft.addEventListener("click", () => {
    if (activeFile === "draft") return;
    if (dirty && !confirm("Discard unsaved changes?")) return;
    loadFile("draft");
  });

  reloadBtn.addEventListener("click", () => {
    if (dirty && !confirm("Discard unsaved changes and reload?")) return;
    loadFile(activeFile);
  });

  addBtn.addEventListener("click", () => openDialog(-1));

  function lockOut(msg = "") {
    password = "";
    localStorage.removeItem(STORAGE_KEY);
    sessionStorage.removeItem(STORAGE_KEY);
    editorView.hidden = true;
    loginView.hidden = false;
    passwordInput.value = "";
    setStatus(loginStatus, msg, msg ? "error" : "");
  }

  logoutBtn.addEventListener("click", () => lockOut(""));

  async function tryUnlock(pw, remember) {
    password = pw;
    setStatus(loginStatus, "Checking password…");
    try {
      const res = await apiFetch("/data?file=live");
      if (remember) {
        localStorage.setItem(STORAGE_KEY, pw);
      } else {
        sessionStorage.setItem(STORAGE_KEY, pw);
      }
      currentData = res.data;
      currentSha = res.sha;
      activeFile = "live";
      tabLive.classList.add("active");
      tabDraft.classList.remove("active");
      publishBtn.hidden = true;
      markDirty(false);
      loginView.hidden = true;
      editorView.hidden = false;
      renderEvents();
      setStatus(editorStatus, `Loaded live.json (${(currentData.events || []).length} events).`);
    } catch (err) {
      password = "";
      localStorage.removeItem(STORAGE_KEY);
      sessionStorage.removeItem(STORAGE_KEY);
      setStatus(loginStatus, err.status === 401 ? "Wrong password." : err.message, "error");
    }
  }

  loginForm.addEventListener("submit", (e) => {
    e.preventDefault();
    tryUnlock(passwordInput.value, rememberCheckbox.checked);
  });

  const savedPw = localStorage.getItem(STORAGE_KEY) || sessionStorage.getItem(STORAGE_KEY);
  if (savedPw) {
    tryUnlock(savedPw, Boolean(localStorage.getItem(STORAGE_KEY)));
  }
})();
