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
  const addDrawer = document.getElementById("add-drawer");
  const eventsContainer = document.getElementById("events-container");

  const addBtn = document.getElementById("add-btn");
  const saveBtn = document.getElementById("save-btn");
  const logoutBtn = document.getElementById("logout-btn");

  let password = "";
  let currentSha = "";
  let currentData = null;
  let dirty = false;
  let expandedIndex = null; // null = none, -1 = adding new, >=0 = editing row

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

  function buildInlineForm(idx) {
    const isNew = idx < 0;
    const ev = isNew
      ? {
          date: (currentData && currentData.monday) || new Date().toISOString().slice(0, 10),
          title: "",
          artists: "",
          venue: "",
          time: "18:00",
          time_guessed: false,
          url: "",
        }
      : currentData.events[idx];

    const form = document.createElement("form");
    form.className = "inline-form";

    const addField = (labelText, type, value, opts = {}) => {
      const label = document.createElement("label");
      label.className = "field-label";
      label.textContent = labelText;
      const input = document.createElement("input");
      input.className = "text-input";
      input.type = type;
      input.value = value || "";
      if (opts.required) input.required = true;
      if (opts.placeholder) input.placeholder = opts.placeholder;
      form.appendChild(label);
      form.appendChild(input);
      return input;
    };

    const dateInput = addField("Date", "date", ev.date, { required: true });
    const titleInput = addField("Title", "text", ev.title, { required: true, placeholder: "Exhibition title" });
    const artistsInput = addField("Artists (optional)", "text", ev.artists, { placeholder: "Artist Name or Group Exhibition" });
    const venueInput = addField("Venue", "text", ev.venue, { required: true, placeholder: "Gallery or Institution" });

    const row2 = document.createElement("div");
    row2.className = "row-2";
    const timeWrap = document.createElement("div");
    const timeLabel = document.createElement("label");
    timeLabel.className = "field-label";
    timeLabel.textContent = "Time";
    const timeInput = document.createElement("input");
    timeInput.className = "text-input";
    timeInput.type = "text";
    timeInput.value = ev.time || "18:00";
    timeInput.placeholder = "18:00";
    timeWrap.appendChild(timeLabel);
    timeWrap.appendChild(timeInput);

    const guessLabel = document.createElement("label");
    guessLabel.className = "checkbox-row time-guess-row";
    const guessInput = document.createElement("input");
    guessInput.type = "checkbox";
    guessInput.checked = Boolean(ev.time_guessed);
    const guessSpan = document.createElement("span");
    guessSpan.textContent = "Guessed (?)";
    guessLabel.appendChild(guessInput);
    guessLabel.appendChild(guessSpan);

    row2.appendChild(timeWrap);
    row2.appendChild(guessLabel);
    form.appendChild(row2);

    const urlInput = addField("URL", "url", ev.url, { placeholder: "https://..." });

    const actions = document.createElement("div");
    actions.className = "inline-actions";

    if (!isNew) {
      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn btn-danger btn-sm";
      delBtn.textContent = "Delete";
      delBtn.addEventListener("click", () => {
        if (!confirm("Delete this event?")) return;
        const [removed] = currentData.events.splice(idx, 1);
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
        expandedIndex = null;
        markDirty(true);
        renderEvents();
        setStatus(editorStatus, "Deleted (unsaved) — tap Save.");
      });
      actions.appendChild(delBtn);
    } else {
      actions.appendChild(document.createElement("span"));
    }

    const right = document.createElement("div");
    right.className = "inline-actions-right";

    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-ghost btn-sm";
    cancelBtn.textContent = "Cancel";
    cancelBtn.addEventListener("click", () => {
      expandedIndex = null;
      renderEvents();
    });

    const applyBtn = document.createElement("button");
    applyBtn.type = "submit";
    applyBtn.className = "btn btn-primary btn-sm";
    applyBtn.textContent = isNew ? "Add" : "Apply";

    right.appendChild(cancelBtn);
    right.appendChild(applyBtn);
    actions.appendChild(right);
    form.appendChild(actions);

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const dateVal = dateInput.value.trim();
      const updated = {
        date: dateVal,
        day_label: formatDayLabel(dateVal),
        title: titleInput.value.trim(),
        artists: artistsInput.value.trim(),
        venue: venueInput.value.trim(),
        time: timeInput.value.trim() || "18:00",
        time_guessed: guessInput.checked,
        url: urlInput.value.trim(),
        locked: true,
        edited_at: new Date().toISOString(),
      };
      if (!Array.isArray(currentData.events)) {
        currentData.events = [];
      }
      if (isNew) {
        currentData.events.push(updated);
      } else {
        currentData.events[idx] = updated;
      }
      sortEvents(currentData.events);
      expandedIndex = null;
      markDirty(true);
      renderEvents();
      setStatus(editorStatus, "Unsaved changes — tap Save.");
    });

    return form;
  }

  function renderEvents() {
    addDrawer.innerHTML = "";
    addDrawer.hidden = expandedIndex !== -1;
    if (expandedIndex === -1 && currentData) {
      addDrawer.appendChild(buildInlineForm(-1));
    }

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

      const header = document.createElement("div");
      header.className = "event-card-header";
      header.tabIndex = 0;
      header.setAttribute("role", "button");
      const toggle = () => {
        expandedIndex = expandedIndex === idx ? null : idx;
        renderEvents();
      };
      header.addEventListener("click", toggle);
      header.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          toggle();
        }
      });

      const day = document.createElement("div");
      day.className = "event-card-day";
      day.textContent = ev.day_label || formatDayLabel(ev.date);
      if (ev.locked || ev.edited_at) {
        const editTag = document.createElement("span");
        editTag.className = "edited-tag";
        editTag.textContent = formatEditedStamp(ev.edited_at);
        day.appendChild(editTag);
      }
      header.appendChild(day);

      const title = document.createElement("div");
      title.className = "event-card-title";
      title.textContent = ev.title || "Untitled";
      header.appendChild(title);

      if (ev.artists) {
        const artists = document.createElement("div");
        artists.className = "event-card-artists";
        artists.textContent = ev.artists;
        header.appendChild(artists);
      }

      const meta = document.createElement("div");
      meta.className = "event-card-meta";
      const timeDisplay = (ev.time || "") + (ev.time_guessed ? "?" : "");
      meta.textContent = [ev.venue, timeDisplay].filter(Boolean).join(" · ");
      header.appendChild(meta);

      const urlLine = document.createElement("div");
      urlLine.className = "event-card-url";
      urlLine.textContent = ev.url || "No URL";
      header.appendChild(urlLine);

      card.appendChild(header);

      if (expandedIndex === idx) {
        card.appendChild(buildInlineForm(idx));
      }

      eventsContainer.appendChild(card);
    });
  }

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

  addBtn.addEventListener("click", () => {
    expandedIndex = expandedIndex === -1 ? null : -1;
    renderEvents();
  });

  function lockOut(msg = "") {
    password = "";
    sessionStorage.removeItem(SESSION_KEY);
    currentData = null;
    currentSha = "";
    expandedIndex = null;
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
      expandedIndex = null;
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
