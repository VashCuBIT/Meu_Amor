/* ==========================================================================
   Meu Amor · Private Couple App Controller
   Tabs: Nós | Encontros | Medidas | A a Z + Real-Time Saudade Pings
   ========================================================================== */
(() => {
  const api = window.CoupleAPI;
  if (!api) return;

  const state = {
    session: null,
    member: null,
    claimedKey: "ela",
    activeTab: "nos",
    measurements: [],
    activeMeasureTab: "ela",
    activePin: "topo",
    meetups: [],
    meetupItems: [],
    selectedMeetupId: null,
    azGifts: [],
    activeAzOwner: "ele",
    activeAzOwnerSet: false,
    azFilter: "all",
    editingOwner: null,
    editingLetter: null,
    pendingAzBlob: null,
    removeAzPhotoFlag: false,
    pings: [],
    unsubRealtime: null,
    deferredInstallPrompt: null,
    countdownTimer: null
  };

  // DOM helpers
  const $ = (id) => document.getElementById(id);

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatDateBR(isoDate) {
    if (!isoDate) return "";
    const parts = String(isoDate).slice(0, 10).split("-");
    if (parts.length !== 3) return isoDate;
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }

  function formatRelativeTime(iso) {
    if (!iso) return "";
    const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
    if (diffSec < 60) return "agora mesmo";
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `há ${diffMin} min`;
    const diffH = Math.floor(diffMin / 60);
    if (diffH < 24) return `há ${diffH}h`;
    const diffD = Math.floor(diffH / 24);
    return `há ${diffD}d`;
  }

  function showLiveBanner(text, withHearts = true) {
    const banner = $("saudade-live-banner");
    if (!banner) return;
    banner.textContent = text;
    banner.classList.add("visible");
    if (withHearts) {
      window.__MEU_AMOR_CORE__?.launchHeartConfetti?.();
    }
    clearTimeout(banner._hideTimer);
    banner._hideTimer = setTimeout(() => {
      banner.classList.remove("visible");
    }, 4500);
  }

  // Client-side image compression before storage upload
  function compressImageFile(file, maxDim = 1080, quality = 0.82) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Falha ao ler imagem."));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error("Arquivo de imagem inválido."));
        img.onload = () => {
          let w = img.naturalWidth || img.width;
          let h = img.naturalHeight || img.height;
          if (w > maxDim || h > maxDim) {
            if (w >= h) {
              h = Math.round((h * maxDim) / w);
              w = maxDim;
            } else {
              w = Math.round((w * maxDim) / h);
              h = maxDim;
            }
          }
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, w, h);
          canvas.toBlob(
            (blob) => {
              if (!blob) reject(new Error("Falha ao comprimir foto."));
              else resolve(blob);
            },
            "image/jpeg",
            quality
          );
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function cropSquareAvatar(file, size = 320, quality = 0.84) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Falha ao ler foto."));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error("Imagem inválida."));
        img.onload = () => {
          const w = img.naturalWidth || img.width;
          const h = img.naturalHeight || img.height;
          const side = Math.min(w, h);
          const sx = (w - side) / 2;
          const sy = (h - side) / 2;
          const canvas = document.createElement("canvas");
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
          canvas.toBlob(
            (blob) => {
              if (!blob) reject(new Error("Falha ao processar foto."));
              else resolve(blob);
            },
            "image/jpeg",
            quality
          );
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function shakeAuthCard() {
    const card = $("auth-card");
    if (!card) return;
    card.classList.remove("shake");
    void card.offsetWidth;
    card.classList.add("shake");
  }

  function wirePwdToggle(btnId, inputId) {
    const btn = $(btnId);
    const input = $(inputId);
    if (!btn || !input) return;
    btn.addEventListener("click", () => {
      const showing = input.type === "text";
      input.type = showing ? "password" : "text";
      btn.setAttribute("aria-pressed", String(!showing));
      btn.setAttribute("aria-label", showing ? "Mostrar senha" : "Ocultar senha");
    });
  }

  // =========================================================================
  // Auth Gate & Partner Claim
  // =========================================================================
  function setLockedUI(locked) {
    document.body.classList.toggle("auth-locked", locked);
    const gate = $("auth-gate");
    if (gate) gate.classList.toggle("hidden", !locked);
  }

  function showAuthStep(step) {
    const steps = {
      loading: $("auth-loading-step"),
      login: $("auth-login-step"),
      reset: $("auth-reset-step"),
      recovery: $("auth-recovery-step"),
      claim: $("auth-claim-step")
    };
    Object.entries(steps).forEach(([k, el]) => {
      if (el) el.style.display = k === step ? "block" : "none";
    });
  }

  async function refreshSessionAndEnter() {
    try {
      const session = await api.getSession();
      state.session = session;
      if (!session) {
        setLockedUI(true);
        showAuthStep("login");
        cleanupRealtime();
        return;
      }

      const member = await api.getMyMember();
      if (!member) {
        state.member = null;
        setLockedUI(true);
        showAuthStep("claim");
        return;
      }

      state.member = member;
      if (!state.activeAzOwnerSet && member?.partner_key) {
        state.activeAzOwner = member.partner_key;
        state.activeAzOwnerSet = true;
      }
      setLockedUI(false);
      await loadAllHubData();
      await updateAccountBadge();
      startRealtimeSync();
    } catch (err) {
      const errBox = $("auth-error");
      if (errBox) errBox.textContent = err?.message || "Erro ao verificar acesso.";
      setLockedUI(true);
      showAuthStep("login");
    }
  }

  function cleanupRealtime() {
    if (state.unsubRealtime) {
      state.unsubRealtime();
      state.unsubRealtime = null;
    }
  }

  function startRealtimeSync() {
    cleanupRealtime();
    state.unsubRealtime = api.subscribeRealtime({
      onPing: (ping) => {
        if (!ping || !ping.id) return;
        const already = state.pings.some((p) => p.id === ping.id);
        if (!already) {
          state.pings.unshift(ping);
          state.pings = state.pings.slice(0, 40);
          renderPingHistory();
        }
        const who = ping.sender_key === "ela" ? "Ela" : "Ele";
        const isMine = state.member && ping.sender_key === state.member.partner_key;
        if (!isMine) {
          showLiveBanner(`💌 ${who}: ${ping.message || "Tô com saudade ♥"}`, true);
        }
      },
      onMeetupsChange: () => loadMeetupsOnly(),
      onMeasurementsChange: () => loadMeasurementsOnly(),
      onAzChange: () => loadAzOnly()
    });
  }

  async function loadAllHubData() {
    await Promise.all([
      loadMeasurementsOnly(),
      loadMeetupsOnly(),
      loadAzOnly(),
      loadPingsOnly()
    ]);
  }

  async function loadMeasurementsOnly() {
    state.measurements = await api.getMeasurements();
    renderMedidasTab();
    if (state.member) updateAccountBadge();
  }

  async function loadMeetupsOnly() {
    const res = await api.getMeetups();
    state.meetups = res.meetups || [];
    state.meetupItems = res.items || [];
    renderEncontrosTab();
  }

  async function loadAzOnly() {
    state.azGifts = await api.getAzGifts();
    renderAzTab();
  }

  async function loadPingsOnly() {
    state.pings = await api.getAffectionPings(30);
    renderPingHistory();
  }

  async function updateAccountBadge() {
    if (!state.member) return;
    const key = state.member.partner_key;
    const mRow = state.measurements.find((m) => m.id === key);
    const displayName =
      (state.member.display_name || mRow?.display_name || (key === "ela" ? "Ela" : "Ele")).trim();
    const initial = displayName.charAt(0).toUpperCase() || (key === "ela" ? "E" : "V");
    const side = key === "ela" ? "Ela ♥" : "Ele ♥";

    const badge = $("profile-partner-badge");
    const emailEl = $("profile-email-label");
    const nameInput = $("profile-name-input");
    const removeAvatarBtn = $("btn-avatar-remove");
    const avatarCircle = $("profile-avatar-circle");
    const navBtn = $("btn-account-menu");

    if (badge) badge.textContent = side;
    if (emailEl) emailEl.textContent = state.session?.user?.email || "";
    if (nameInput && document.activeElement !== nameInput) {
      nameInput.value = displayName;
    }

    const avatarPath = mRow?.avatar_path || null;
    if (removeAvatarBtn) {
      removeAvatarBtn.style.display = avatarPath ? "inline-flex" : "none";
    }

    const renderInitial = () => {
      if (avatarCircle) avatarCircle.textContent = initial;
      if (navBtn) navBtn.textContent = initial;
    };
    renderInitial();

    if (avatarPath) {
      const url = await api.getSignedPhotoUrl(avatarPath);
      if (url) {
        if (avatarCircle) {
          avatarCircle.innerHTML = `<img src="${escapeHtml(url)}" alt="${escapeHtml(displayName)}" />`;
        }
        if (navBtn) {
          navBtn.innerHTML = `<img src="${escapeHtml(url)}" alt="${escapeHtml(displayName)}" />`;
        }
      }
    }
  }

  // =========================================================================
  // Tab Navigation
  // =========================================================================
  function switchTab(tabName) {
    state.activeTab = tabName;
    document.querySelectorAll(".app-tab-panel").forEach((el) => {
      el.classList.toggle("active", el.id === `tab-${tabName}`);
    });
    document.querySelectorAll(".nav-tab-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tab === tabName);
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
    if (tabName === "nos") {
      setTimeout(() => {
        window.__MEU_AMOR_CORE__?.rebuildGrid?.();
      }, 60);
    }
    if (window.Mannequin3D?.isReady?.()) {
      window.Mannequin3D.setVisible(tabName === "medidas");
    }
  }

  // =========================================================================
  // Saudade Pings
  // =========================================================================
  const PRESET_MESSAGES = {
    saudade: "Tô com saudade de você ♥",
    pensei: "Pensei em você agora ✨",
    abraco: "Queria um abraço seu bem apertado 🫂",
    te_amo: "Te amo muito! 💗"
  };

  async function triggerSendPing(kind, customMsg = "") {
    if (!state.member) return;
    const msg = (customMsg || PRESET_MESSAGES[kind] || "Tô com saudade ♥").trim();
    try {
      const ping = await api.sendAffectionPing(state.member.partner_key, kind, msg);
      if (ping && !state.pings.some((p) => p.id === ping.id)) {
        state.pings.unshift(ping);
      }
      renderPingHistory();
      showLiveBanner(`♥ Sinal enviado: ${msg}`, true);
    } catch (err) {
      showLiveBanner(err?.message || "Não foi possível enviar agora.", false);
    }
  }

  function renderPingHistory() {
    const list = $("ping-history-list");
    const countEl = $("ping-today-count");
    if (!list) return;

    const todayStr = new Date().toISOString().slice(0, 10);
    const todayCount = state.pings.filter((p) => String(p.created_at || "").slice(0, 10) === todayStr).length;
    if (countEl) {
      countEl.textContent = `${todayCount} ${todayCount === 1 ? "sinal hoje" : "sinais hoje"}`;
    }

    if (!state.pings.length) {
      list.innerHTML = `<div class="ping-history-item" style="opacity:0.7;">Ainda não tem nenhum sinal registrado. Manda o primeiro ♥</div>`;
      return;
    }

    list.innerHTML = state.pings
      .slice(0, 20)
      .map((p) => {
        const who = p.sender_key === "ela" ? "Ela ♥" : "Ele ♥";
        return `
          <div class="ping-history-item">
            <div>${escapeHtml(p.message)}</div>
            <div class="ping-history-meta">
              <span>${who}</span>
              <span>${escapeHtml(formatRelativeTime(p.created_at))}</span>
            </div>
          </div>
        `;
      })
      .join("");
  }

  // =========================================================================
  // Tab: Encontros
  // =========================================================================
  function pickActiveMeetup() {
    const upcoming = state.meetups.filter((m) => !m.is_completed);
    if (!upcoming.length) return null;
    if (state.selectedMeetupId && upcoming.some((m) => m.id === state.selectedMeetupId)) {
      return upcoming.find((m) => m.id === state.selectedMeetupId);
    }
    return upcoming[0];
  }

  function renderEncontrosTab() {
    const heroBox = $("encontros-hero-card");
    const checklistsCard = $("encontros-checklists-card");
    const historyList = $("meetups-history-list");
    const historyStats = $("meetups-history-stats");
    if (!heroBox) return;

    const upcoming = state.meetups.filter((m) => !m.is_completed);
    const completed = state.meetups.filter((m) => m.is_completed).reverse();
    const active = pickActiveMeetup();
    if (active) state.selectedMeetupId = active.id;

    if (!active) {
      heroBox.innerHTML = `
        <div class="hub-header-row">
          <h2 class="section-title" style="margin-bottom:0;">Próximo encontro</h2>
        </div>
        <button id="btn-add-meetup-empty" class="hub-btn-primary" type="button">+ Planejar encontro</button>
      `;
      $("btn-add-meetup-empty")?.addEventListener("click", () => openMeetupModal(null));
      if (checklistsCard) checklistsCard.style.display = "none";
    } else {
      const travelerLabel =
        active.traveler === "ele"
          ? "Ele viaja ✈️"
          : active.traveler === "ela"
          ? "Ela viaja ✈️"
          : "Nós dois ♥";
      const dateStr = active.end_date
        ? `${formatDateBR(active.start_date)} – ${formatDateBR(active.end_date)}`
        : formatDateBR(active.start_date);

      const switcherHtml =
        upcoming.length > 1
          ? `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px;">
              ${upcoming
                .map(
                  (m) =>
                    `<button class="tab-pill ${m.id === active.id ? "active" : ""}" data-select-meetup="${escapeHtml(m.id)}" type="button">${escapeHtml(m.title)} (${formatDateBR(m.start_date)})</button>`
                )
                .join("")}
            </div>`
          : "";

      heroBox.innerHTML = `
        <div class="hub-header-row">
          <h2 class="section-title" style="margin-bottom:0;">${escapeHtml(active.title)}</h2>
          <button id="btn-new-meetup-top" class="hub-btn-ghost" type="button">+ Novo</button>
        </div>
        ${switcherHtml}
        <div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:6px;">
          <span class="hub-pill-badge">📅 ${escapeHtml(dateStr)}</span>
          ${active.city ? `<span class="hub-pill-badge">📍 ${escapeHtml(active.city)}</span>` : ""}
          <span class="hub-pill-badge gold">${escapeHtml(travelerLabel)}</span>
        </div>
        <div id="active-meetup-countdown" class="meetup-countdown-grid">
          <div class="meetup-cd-tile"><div id="mcd-days" class="meetup-cd-num">0</div><div class="meetup-cd-label">Dias</div></div>
          <div class="meetup-cd-tile"><div id="mcd-hours" class="meetup-cd-num">00</div><div class="meetup-cd-label">Horas</div></div>
          <div class="meetup-cd-tile"><div id="mcd-mins" class="meetup-cd-num">00</div><div class="meetup-cd-label">Minutos</div></div>
        </div>
        ${active.notes ? `<p class="section-sub" style="margin:6px 0 14px;">${escapeHtml(active.notes)}</p>` : ""}
        <div style="display:flex;flex-wrap:wrap;gap:8px;">
          <button id="btn-edit-active-meetup" class="hub-btn-ghost" type="button">Editar</button>
          <button id="btn-complete-active-meetup" class="hub-btn-primary" type="button">✓ Já nos vimos</button>
        </div>
      `;

      heroBox.querySelectorAll("[data-select-meetup]").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.selectedMeetupId = btn.dataset.selectMeetup;
          renderEncontrosTab();
        });
      });
      $("btn-new-meetup-top")?.addEventListener("click", () => openMeetupModal(null));
      $("btn-edit-active-meetup")?.addEventListener("click", () => openMeetupModal(active));
      $("btn-complete-active-meetup")?.addEventListener("click", async () => {
        await api.upsertMeetup({ id: active.id, is_completed: true });
        await loadMeetupsOnly();
        showLiveBanner("♥ Encontro salvo nas memórias!", true);
      });

      updateMeetupCountdown(active);
      clearInterval(state.countdownTimer);
      state.countdownTimer = setInterval(() => updateMeetupCountdown(active), 15000);

      if (checklistsCard) {
        checklistsCard.style.display = "block";
        renderChecklistColumn("plano", active.id, $("list-planos"));
        renderChecklistColumn("mala", active.id, $("list-mala"));
      }
    }

    // History section (without "dias juntos" counter)
    if (historyStats) {
      historyStats.textContent = `${completed.length} ${completed.length === 1 ? "encontro" : "encontros"} ♥`;
    }
    if (historyList) {
      if (!completed.length) {
        historyList.innerHTML = `<p class="section-sub" style="margin:0;">Nenhum encontro concluído ainda ♥</p>`;
      } else {
        historyList.innerHTML = completed
          .map((m) => {
            const dRange = m.end_date
              ? `${formatDateBR(m.start_date)} – ${formatDateBR(m.end_date)}`
              : formatDateBR(m.start_date);
            return `
              <div class="meetup-history-card">
                <div>
                  <div style="font-weight:700;font-size:15px;">${escapeHtml(m.title)}</div>
                  <div style="font-size:12.5px;color:rgba(241,207,150,0.75);margin-top:2px;">
                    ${escapeHtml(dRange)}${m.city ? ` · ${escapeHtml(m.city)}` : ""}
                  </div>
                </div>
                <div style="display:flex;gap:8px;">
                  <button class="hub-btn-ghost" data-reopen-meetup="${escapeHtml(m.id)}" type="button">Reabrir</button>
                  <button class="hub-btn-danger" data-del-meetup="${escapeHtml(m.id)}" type="button">Excluir</button>
                </div>
              </div>
            `;
          })
          .join("");

        historyList.querySelectorAll("[data-reopen-meetup]").forEach((btn) => {
          btn.addEventListener("click", async () => {
            await api.upsertMeetup({ id: btn.dataset.reopenMeetup, is_completed: false });
            await loadMeetupsOnly();
          });
        });
        historyList.querySelectorAll("[data-del-meetup]").forEach((btn) => {
          btn.addEventListener("click", async () => {
            await api.deleteMeetup(btn.dataset.delMeetup);
            await loadMeetupsOnly();
          });
        });
      }
    }
  }

  function updateMeetupCountdown(meetup) {
    const dEl = $("mcd-days");
    const hEl = $("mcd-hours");
    const mEl = $("mcd-mins");
    if (!dEl || !hEl || !mEl || !meetup) return;
    const target = new Date(`${meetup.start_date}T09:00:00-03:00`).getTime();
    const diff = Math.max(0, target - Date.now());
    const mins = Math.floor(diff / 60000);
    const days = Math.floor(mins / 1440);
    const hours = Math.floor((mins % 1440) / 60);
    const remMins = mins % 60;
    dEl.textContent = String(days);
    hEl.textContent = String(hours).padStart(2, "0");
    mEl.textContent = String(remMins).padStart(2, "0");
  }

  function renderChecklistColumn(category, meetupId, container) {
    if (!container) return;
    const items = state.meetupItems.filter(
      (i) => i.meetup_id === meetupId && i.category === category
    );
    if (!items.length) {
      container.innerHTML = `<div style="font-size:12.5px;color:rgba(241,207,150,0.62);">Lista vazia</div>`;
      return;
    }
    container.innerHTML = items
      .map(
        (item) => `
          <div class="checklist-item ${item.done ? "done" : ""}">
            <input type="checkbox" ${item.done ? "checked" : ""} data-toggle-item="${escapeHtml(item.id)}" aria-label="${escapeHtml(item.text)}" />
            <span class="checklist-text">${escapeHtml(item.text)}</span>
            <button class="icon-trash-btn" data-del-item="${escapeHtml(item.id)}" type="button" title="Remover">✕</button>
          </div>
        `
      )
      .join("");

    container.querySelectorAll("[data-toggle-item]").forEach((chk) => {
      chk.addEventListener("change", async () => {
        await api.toggleMeetupItem(chk.dataset.toggleItem, chk.checked);
        await loadMeetupsOnly();
      });
    });
    container.querySelectorAll("[data-del-item]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        await api.deleteMeetupItem(btn.dataset.delItem);
        await loadMeetupsOnly();
      });
    });
  }

  function openMeetupModal(meetup) {
    const modal = $("meetup-modal");
    if (!modal) return;
    $("meetup-modal-title").textContent = meetup ? "Editar encontro ♥" : "Novo encontro ♥";
    $("meetup-id").value = meetup?.id || "";
    $("meetup-title-in").value = meetup?.title || "";
    $("meetup-start-in").value = meetup?.start_date || "";
    $("meetup-end-in").value = meetup?.end_date || "";
    $("meetup-city-in").value = meetup?.city || "";
    $("meetup-traveler-in").value = meetup?.traveler || "nos";
    $("meetup-notes-in").value = meetup?.notes || "";
    const delBtn = $("meetup-delete-btn");
    if (delBtn) delBtn.style.display = meetup ? "inline-flex" : "none";
    modal.classList.add("open");
  }

  // =========================================================================
  // Tab: Medidas (Interactive Mannequin + Quick Guide Only)
  // =========================================================================
  function getActiveMeasurement() {
    const found = state.measurements.find((m) => m.id === state.activeMeasureTab);
    return (
      found || {
        id: state.activeMeasureTab,
        display_name: state.activeMeasureTab === "ela" ? "Ela" : "Ele"
      }
    );
  }

  function buildMannequinSvg(partnerKey, activePin = "topo") {
    const band = (name) => {
      const active = activePin === name;
      return `class="mannequin-band" stroke="${active ? "#f1cf96" : "rgba(241,207,150,0.6)"}" stroke-width="${active ? "1.9" : "1.1"}" opacity="${active ? "0.95" : "0.24"}"`;
    };

    const defs = `
      <defs>
        <linearGradient id="coutureStroke" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="#f1cf96" stop-opacity="0.96"/>
          <stop offset="48%" stop-color="#e86a92" stop-opacity="0.9"/>
          <stop offset="100%" stop-color="#8da2fb" stop-opacity="0.68"/>
        </linearGradient>
        <linearGradient id="coutureFill" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="#f1cf96" stop-opacity="0.1"/>
          <stop offset="55%" stop-color="#e86a92" stop-opacity="0.06"/>
          <stop offset="100%" stop-color="#8da2fb" stop-opacity="0.03"/>
        </linearGradient>
        <radialGradient id="pedestalGlow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="#f1cf96" stop-opacity="0.34"/>
          <stop offset="100%" stop-color="#f1cf96" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <ellipse cx="140" cy="404" rx="54" ry="8" fill="url(#pedestalGlow)"/>
      <line x1="86" y1="404" x2="194" y2="404" stroke="rgba(241,207,150,0.28)" stroke-width="1"/>
    `;

    if (partnerKey === "ela") {
      return `
        <svg class="mannequin-svg" viewBox="0 0 280 430" xmlns="http://www.w3.org/2000/svg">
          ${defs}
          <!-- Feminine Haute-Couture Croquis -->
          <ellipse cx="140" cy="43" rx="14.5" ry="18.5" fill="url(#coutureFill)" stroke="url(#coutureStroke)" stroke-width="1.75"/>
          <path d="M133 61 C133 69 131 74 126 78 C111 81 96 86 90 98 C83 114 78 148 76 184 C75 198 74 211 77 216 C80 218 84 212 85 198 C87 170 93 136 99 116 C103 128 104 142 108 152 C114 166 116 175 114 186 C109 204 97 220 99 242 C102 270 112 296 114 316 C115 340 114 366 122 388 C124 394 131 394 132 388 C134 364 135 338 136 314 C138 290 139 266 140 250 C141 266 142 290 144 314 C145 338 146 364 148 388 C149 394 156 394 158 388 C166 366 165 340 166 316 C168 296 178 270 181 242 C183 220 171 204 166 186 C164 175 166 166 172 152 C176 142 177 128 181 116 C187 136 193 170 195 198 C196 212 200 218 203 216 C206 211 205 198 204 184 C202 148 197 114 190 98 C184 86 169 81 154 78 C149 74 147 69 147 61"
            fill="url(#coutureFill)" stroke="url(#coutureStroke)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
          <!-- Clavicle & Center Atelier Seam -->
          <path d="M121 82 Q140 90 159 82" fill="none" stroke="rgba(241,207,150,0.34)" stroke-width="1.1"/>
          <line x1="140" y1="86" x2="140" y2="246" stroke="rgba(241,207,150,0.22)" stroke-width="1" stroke-dasharray="3 4"/>
          <!-- Illuminated Measurement Bands -->
          <path ${band("ombros")} fill="none" stroke-dasharray="4 3" d="M92 94 Q140 100 188 94"/>
          <path ${band("topo")} fill="none" d="M104 130 Q122 140 140 132 Q158 140 176 130"/>
          <path ${band("cintura")} fill="none" stroke-dasharray="4 3" d="M114 179 Q140 186 166 179"/>
          <circle ${band("pulso")} cx="81" cy="197" r="9" fill="none" stroke-dasharray="3 2"/>
          <path ${band("quadril")} fill="none" stroke-dasharray="4 3" d="M100 236 Q140 245 180 236"/>
          <path ${band("calcado")} fill="none" d="M119 376 Q128 380 136 376 M144 376 Q152 380 161 376"/>
        </svg>
      `;
    }

    return `
      <svg class="mannequin-svg" viewBox="0 0 280 430" xmlns="http://www.w3.org/2000/svg">
        ${defs}
        <!-- Masculine Tailored Croquis -->
        <path d="M140 23 C149 23 155 30 155 41 C155 51 149 60 140 61 C131 60 125 51 125 41 C125 30 131 23 140 23 Z"
          fill="url(#coutureFill)" stroke="url(#coutureStroke)" stroke-width="1.75"/>
        <path d="M132 60 C131 68 128 74 121 77 C103 80 86 85 80 99 C72 119 69 156 69 194 C69 208 70 220 74 223 C78 225 81 217 82 201 C83 172 88 134 94 114 C97 132 99 156 105 174 C108 184 109 192 108 205 C106 218 106 232 107 246 C109 278 113 310 116 334 C118 356 118 374 122 390 C124 396 134 396 135 389 C136 364 137 336 138 308 C139 282 139 260 140 246 C141 260 141 282 142 308 C143 336 144 364 145 389 C146 396 156 396 158 390 C162 374 162 356 164 334 C167 310 171 278 173 246 C174 232 174 218 172 205 C171 192 172 184 175 174 C181 156 183 132 186 114 C192 134 197 172 198 201 C199 217 202 225 206 223 C210 220 211 208 211 194 C211 156 208 119 200 99 C194 85 177 80 159 77 C152 74 149 68 148 60"
          fill="url(#coutureFill)" stroke="url(#coutureStroke)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
        <!-- Tailored Collar & Center Seam -->
        <path d="M123 78 L140 94 L157 78" fill="none" stroke="rgba(241,207,150,0.34)" stroke-width="1.1"/>
        <line x1="140" y1="94" x2="140" y2="244" stroke="rgba(241,207,150,0.22)" stroke-width="1" stroke-dasharray="3 4"/>
        <!-- Illuminated Measurement Bands -->
        <path ${band("ombros")} fill="none" stroke-dasharray="4 3" d="M84 93 Q140 99 196 93"/>
        <path ${band("topo")} fill="none" d="M96 128 Q140 137 184 128"/>
        <path ${band("cintura")} fill="none" stroke-dasharray="4 3" d="M108 182 Q140 188 172 182"/>
        <circle ${band("pulso")} cx="76" cy="200" r="9.5" fill="none" stroke-dasharray="3 2"/>
        <path ${band("quadril")} fill="none" stroke-dasharray="4 3" d="M107 232 Q140 239 173 232"/>
        <path ${band("calcado")} fill="none" d="M119 376 Q128 380 137 376 M143 376 Q152 380 161 376"/>
      </svg>
    `;
  }

  function getPinSummary(pinKey, m) {
    const val = (v, suffix = "") => (v !== null && v !== undefined && String(v).trim() !== "" ? `${v}${suffix}` : "—");
    const isEla = m.id === "ela";
    const map = {
      ombros: {
        title: isEla ? "Ombros & Busto" : "Ombros & Tórax",
        lines: [
          `Ombros: ${val(m.shoulder_cm, " cm")}`,
          `${isEla ? "Busto" : "Tórax / Peito"}: ${val(m.bust_chest_cm, " cm")}`
        ]
      },
      topo: {
        title: isEla ? "Blusas & Vestido" : "Camiseta & Camisa",
        lines: isEla
          ? [
              `Blusas: ${val(m.top_size)}`,
              `Vestido: ${val(m.dress_or_shirt_size)}`,
              `Casaco: ${val(m.jacket_size)}`
            ]
          : [
              `Camiseta: ${val(m.top_size)}`,
              `Camisa: ${val(m.dress_or_shirt_size)}`,
              `Casaco: ${val(m.jacket_size)}`
            ]
      },
      cintura: {
        title: "Cintura",
        lines: [`Cintura: ${val(m.waist_cm, " cm")}`]
      },
      quadril: {
        title: isEla ? "Short & Calças" : "Calça / Bermuda & Quadril",
        lines: isEla
          ? [
              `Short: ${val(m.shorts_size)}`,
              `Calças: ${val(m.bottom_size)}`,
              `Quadril: ${val(m.hip_cm, " cm")}`
            ]
          : [
              `Calça / Bermuda: ${val(m.bottom_size)}`,
              `Quadril: ${val(m.hip_cm, " cm")}`
            ]
      },
      pulso: {
        title: "Anel & Pulso",
        lines: [
          `Anel / Aliança: ${val(m.ring_size)}`,
          `Pulso: ${val(m.wrist_cm, " cm")}`
        ]
      },
      calcado: {
        title: "Sapato & Chinelo",
        lines: [
          `Sapato: ${val(m.shoe_size)}`,
          `Chinelo: ${val(m.flipflop_size)}`,
          m.foot_cm ? `Pé: ${m.foot_cm} cm` : null,
          m.height_cm ? `Altura: ${m.height_cm} cm` : null,
          m.shoe_notes ? `Obs.: ${m.shoe_notes}` : null
        ].filter(Boolean)
      }
    };
    return map[pinKey] || map.topo;
  }

  let mannequin3dMounted = false;

  function applyProjectedPins(projectedMap) {
    document.querySelectorAll(".mannequin-pin").forEach((pin) => {
      const p = projectedMap[pin.dataset.pin];
      if (!p) return;
      pin.style.left = `${p.xPct.toFixed(2)}%`;
      pin.style.top = `${p.yPct.toFixed(2)}%`;
      pin.classList.toggle("back-facing", !p.front);
      const useLeftLabel = p.xPct > 64 || (p.xPct >= 34 && p.xPct < 50);
      pin.classList.toggle("left-label", useLeftLabel);
    });
  }

  function tryMount3DMannequin() {
    if (mannequin3dMounted || !window.Mannequin3D) return;
    const stage3d = $("mannequin-3d-wrap");
    if (!stage3d) return;
    const ok = window.Mannequin3D.mount(stage3d, { onProjectPins: applyProjectedPins });
    if (ok) {
      mannequin3dMounted = true;
      const svgWrap = $("mannequin-svg-wrap");
      if (svgWrap) svgWrap.style.display = "none";
      const hint = $("mannequin-3d-hint");
      const resetBtn = $("btn-mannequin-reset");
      if (hint) hint.style.display = "block";
      if (resetBtn) resetBtn.style.display = "inline-flex";
      window.Mannequin3D.setPartner(state.activeMeasureTab);
      window.Mannequin3D.setActivePin(state.activePin, false);
      window.Mannequin3D.setVisible(state.activeTab === "medidas");
    }
  }

  function renderMedidasTab() {
    const m = getActiveMeasurement();
    const isEla = m.id === "ela";
    const whoBtnEla = $("switch-med-ela");
    const whoBtnEle = $("switch-med-ele");
    if (whoBtnEla) whoBtnEla.classList.toggle("active", state.activeMeasureTab === "ela");
    if (whoBtnEle) whoBtnEle.classList.toggle("active", state.activeMeasureTab === "ele");

    const updatedEl = $("medidas-updated-at");
    if (updatedEl) {
      updatedEl.textContent = m.updated_at ? `Atualizado ${formatRelativeTime(m.updated_at)}` : "";
    }

    if (mannequin3dMounted && window.Mannequin3D?.isReady?.()) {
      window.Mannequin3D.setPartner(state.activeMeasureTab);
      window.Mannequin3D.setActivePin(state.activePin, false);
    } else {
      const svgWrap = $("mannequin-svg-wrap");
      if (svgWrap) svgWrap.innerHTML = buildMannequinSvg(state.activeMeasureTab, state.activePin);
    }

    const dynamicLabels = {
      ombros: m.shoulder_cm ? `Ombros · ${m.shoulder_cm}cm` : "Ombros",
      topo: m.top_size ? `${isEla ? "Blusa" : "Camiseta"} · ${m.top_size}` : isEla ? "Blusas" : "Camiseta",
      cintura: m.waist_cm ? `Cintura · ${m.waist_cm}cm` : "Cintura",
      pulso: m.ring_size ? `Anel · ${m.ring_size}` : "Pulso / Anel",
      quadril: m.bottom_size ? `${isEla ? "Calças" : "Calça"} · ${m.bottom_size}` : isEla ? "Short / Calça" : "Calça",
      calcado: m.shoe_size ? `Sapato · ${m.shoe_size}` : "Calçado"
    };

    document.querySelectorAll(".mannequin-pin").forEach((pin) => {
      const k = pin.dataset.pin;
      pin.classList.toggle("active", k === state.activePin);
      if (dynamicLabels[k]) pin.dataset.label = dynamicLabels[k];
    });

    const callout = $("mannequin-callout");
    if (callout) {
      const info = getPinSummary(state.activePin, m);
      callout.innerHTML = `
        <div class="hub-header-row" style="margin-bottom:8px;">
          <strong style="font-size:15.5px;color:#f1cf96;">${escapeHtml(info.title)}</strong>
          <button id="btn-edit-pin-area" class="hub-btn-ghost" type="button">Editar</button>
        </div>
        <div style="display:flex;flex-direction:column;gap:4px;font-size:13.5px;color:#faf6f0;">
          ${info.lines.map((l) => `<div>${escapeHtml(l)}</div>`).join("")}
        </div>
      `;
      $("btn-edit-pin-area")?.addEventListener("click", openMeasureModal);
    }

    const valOrDash = (v, suffix = "") =>
      v !== null && v !== undefined && String(v).trim() !== "" ? `${v}${suffix}` : "—";

    const quickGrid = $("sizes-quick-grid");
    if (quickGrid) {
      const primary = isEla
        ? [
            ["Blusas", valOrDash(m.top_size)],
            ["Short", valOrDash(m.shorts_size)],
            ["Calças", valOrDash(m.bottom_size)],
            ["Sapato", valOrDash(m.shoe_size)],
            ["Chinelo", valOrDash(m.flipflop_size)]
          ]
        : [
            ["Camiseta", valOrDash(m.top_size)],
            ["Camisa", valOrDash(m.dress_or_shirt_size)],
            ["Calça / Bermuda", valOrDash(m.bottom_size)],
            ["Sapato", valOrDash(m.shoe_size)],
            ["Chinelo", valOrDash(m.flipflop_size)]
          ];

      const extras = [
        [isEla ? "Vestido" : "Camisa social", isEla && m.dress_or_shirt_size ? valOrDash(m.dress_or_shirt_size) : null],
        ["Casaco", m.jacket_size ? valOrDash(m.jacket_size) : null],
        ["Anel / Aliança", m.ring_size ? valOrDash(m.ring_size) : null],
        ["Altura", m.height_cm ? valOrDash(m.height_cm, " cm") : null],
        ["Ombros", m.shoulder_cm ? valOrDash(m.shoulder_cm, " cm") : null],
        [isEla ? "Busto" : "Tórax / Peito", m.bust_chest_cm ? valOrDash(m.bust_chest_cm, " cm") : null],
        ["Cintura", m.waist_cm ? valOrDash(m.waist_cm, " cm") : null],
        ["Quadril", m.hip_cm ? valOrDash(m.hip_cm, " cm") : null],
        ["Pulso", m.wrist_cm ? valOrDash(m.wrist_cm, " cm") : null],
        ["Pé", m.foot_cm ? valOrDash(m.foot_cm, " cm") : null]
      ].filter(([, v]) => v !== null);

      const chips = [...primary, ...extras];
      quickGrid.innerHTML = chips
        .map(
          ([lbl, v]) => `
            <div class="size-chip">
              <div class="size-chip-label">${escapeHtml(lbl)}</div>
              <div class="size-chip-val">${escapeHtml(v)}</div>
            </div>
          `
        )
        .join("");
    }
  }

  function openMeasureModal() {
    const m = getActiveMeasurement();
    const isEla = m.id === "ela";
    $("measure-modal-title").textContent = `Medidas · ${isEla ? "Dela" : "Dele"}`;
    $("lbl-med-top").textContent = isEla ? "Blusas" : "Camiseta";
    $("lbl-med-dress").textContent = isEla ? "Vestido" : "Camisa";
    $("lbl-med-bottom").textContent = isEla ? "Calças" : "Calça / Bermuda";
    const shortsWrap = $("lbl-med-shorts-wrap");
    if (shortsWrap) shortsWrap.style.display = isEla ? "flex" : "none";

    $("med-display-name").value = m.display_name || (isEla ? "Ela" : "Ele");
    $("med-top-size").value = m.top_size || "";
    $("med-jacket-size").value = m.jacket_size || "";
    $("med-shorts-size").value = m.shorts_size || "";
    $("med-bottom-size").value = m.bottom_size || "";
    $("med-dress-size").value = m.dress_or_shirt_size || "";
    $("med-shoe-size").value = m.shoe_size || "";
    $("med-flipflop-size").value = m.flipflop_size || "";
    $("med-shoe-notes").value = m.shoe_notes || "";
    $("med-ring-size").value = m.ring_size || "";
    $("med-height-cm").value = m.height_cm ?? "";
    $("med-shoulder-cm").value = m.shoulder_cm ?? "";
    $("med-bust-cm").value = m.bust_chest_cm ?? "";
    $("med-waist-cm").value = m.waist_cm ?? "";
    $("med-hip-cm").value = m.hip_cm ?? "";
    $("med-wrist-cm").value = m.wrist_cm ?? "";
    $("med-foot-cm").value = m.foot_cm ?? "";
    $("measure-modal").classList.add("open");
  }

  // =========================================================================
  // Tab: A a Z Showcase (Separate Alphabets for Ele & Ela)
  // =========================================================================
  function getEmptyAlphabet(ownerKey) {
    return Array.from({ length: 26 }, (_, i) => ({
      owner_key: ownerKey,
      letter: String.fromCharCode(65 + i),
      gift_name: "",
      given_by: ownerKey,
      is_completed: false
    }));
  }

  function renderAzTab() {
    const grid = $("az-grid");
    const countLabel = $("az-progress-label");
    const fill = $("az-progress-fill");
    const btnEle = $("switch-az-ele");
    const btnEla = $("switch-az-ela");
    if (!grid) return;

    const allGifts = state.azGifts || [];
    const eleDone = allGifts.filter((g) => g.owner_key === "ele" && g.is_completed).length;
    const elaDone = allGifts.filter((g) => g.owner_key === "ela" && g.is_completed).length;

    if (btnEle) {
      btnEle.classList.toggle("active", state.activeAzOwner === "ele");
      btnEle.textContent = `Dele · ${eleDone}/26`;
    }
    if (btnEla) {
      btnEla.classList.toggle("active", state.activeAzOwner === "ela");
      btnEla.textContent = `Dela · ${elaDone}/26`;
    }

    const ownerGiftsRaw = allGifts.filter((g) => g.owner_key === state.activeAzOwner);
    const gifts = ownerGiftsRaw.length === 26 ? ownerGiftsRaw : getEmptyAlphabet(state.activeAzOwner);
    const completed = gifts.filter((g) => g.is_completed).length;
    const pct = Math.round((completed / 26) * 100);

    const ownerTitle = state.activeAzOwner === "ele" ? "Alfabeto Dele" : "Alfabeto Dela";
    if (countLabel) countLabel.textContent = `${ownerTitle} · ${completed} / 26`;
    if (fill) fill.style.width = `${pct}%`;

    document.querySelectorAll("[data-az-filter]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.azFilter === state.azFilter);
    });

    const filtered = gifts.filter((g) => {
      if (state.azFilter === "done") return g.is_completed;
      if (state.azFilter === "pending") return !g.is_completed;
      return true;
    });

    if (!filtered.length) {
      grid.innerHTML = `<div class="section-sub" style="grid-column:1/-1;margin:8px 0;">Nenhum presente nesse filtro ainda ♥</div>`;
      return;
    }

    grid.innerHTML = filtered
      .map((g) => {
        if (!g.is_completed) {
          return `
            <button class="az-card pending" data-az-letter="${escapeHtml(g.letter)}" data-az-owner="${escapeHtml(state.activeAzOwner)}" type="button">
              <div class="az-big-letter">${escapeHtml(g.letter)}</div>
              <div style="font-size:12px;opacity:0.8;">+ Adicionar</div>
            </button>
          `;
        }
        return `
          <button class="az-card filled" data-az-letter="${escapeHtml(g.letter)}" data-az-owner="${escapeHtml(state.activeAzOwner)}" type="button">
            <div class="az-photo-box" data-az-photo-box="${escapeHtml(state.activeAzOwner)}-${escapeHtml(g.letter)}">
              <span style="font-size:30px;opacity:0.65;">🎁</span>
              <span class="az-letter-badge">${escapeHtml(g.letter)}</span>
            </div>
            <div>
              <div class="az-gift-title">${escapeHtml(g.gift_name || "Presente")}</div>
              <div class="az-gift-meta">
                <span>${state.activeAzOwner === "ele" ? "Dele" : "Dela"}</span>
                <span>${escapeHtml(formatDateBR(g.given_date) || "")}</span>
              </div>
            </div>
          </button>
        `;
      })
      .join("");

    grid.querySelectorAll("[data-az-letter]").forEach((card) => {
      card.addEventListener("click", () => {
        const letter = card.dataset.azLetter;
        const ownerKey = card.dataset.azOwner || state.activeAzOwner;
        const g = gifts.find((item) => item.letter === letter);
        openAzModal(g || { owner_key: ownerKey, letter });
      });
    });

    // Hydrate signed image URLs asynchronously
    filtered.forEach(async (g) => {
      if (!g.is_completed || !g.photo_path) return;
      const url = await api.getSignedPhotoUrl(g.photo_path);
      if (!url) return;
      const box = grid.querySelector(`[data-az-photo-box="${state.activeAzOwner}-${g.letter}"]`);
      if (!box) return;
      const img = document.createElement("img");
      img.src = url;
      img.alt = `Presente letra ${g.letter}`;
      img.loading = "lazy";
      box.innerHTML = "";
      box.appendChild(img);
      const badge = document.createElement("span");
      badge.className = "az-letter-badge";
      badge.textContent = g.letter;
      box.appendChild(badge);
    });
  }

  async function openAzModal(gift) {
    const ownerKey = gift.owner_key || state.activeAzOwner;
    state.editingOwner = ownerKey;
    state.editingLetter = gift.letter;
    state.pendingAzBlob = null;
    state.removeAzPhotoFlag = false;

    const whoTitle = ownerKey === "ele" ? "Dele" : "Dela";
    $("az-modal-title").textContent = `Letra ${gift.letter} · ${whoTitle}`;
    $("az-gift-name").value = gift.gift_name || "";
    $("az-given-date").value = gift.given_date || new Date().toISOString().slice(0, 10);
    $("az-memory-note").value = gift.memory_note || "";
    $("az-photo-input").value = "";

    const preview = $("az-photo-preview");
    const clearPhotoBtn = $("az-remove-photo-btn");
    const resetLetterBtn = $("az-reset-letter-btn");

    preview.style.display = "none";
    preview.src = "";
    if (clearPhotoBtn) clearPhotoBtn.style.display = gift.photo_path ? "inline-flex" : "none";
    if (resetLetterBtn) resetLetterBtn.style.display = gift.is_completed ? "inline-flex" : "none";

    $("az-modal").classList.add("open");

    if (gift.photo_path) {
      const url = await api.getSignedPhotoUrl(gift.photo_path);
      if (url && state.editingLetter === gift.letter && state.editingOwner === ownerKey) {
        preview.src = url;
        preview.style.display = "block";
      }
    }
  }

  // =========================================================================
  // Wire All Event Listeners Once DOM Is Ready
  // =========================================================================
  function initHub() {
    // 1. Login Form & Password Management
    wirePwdToggle("auth-pwd-toggle", "auth-password");
    wirePwdToggle("profile-new-pwd-toggle", "profile-new-pwd");

    $("auth-login-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const email = $("auth-email").value.trim();
      const password = $("auth-password").value;
      const btn = $("auth-submit-btn");
      const errBox = $("auth-error");
      errBox.textContent = "";
      btn.disabled = true;
      btn.textContent = "Entrando...";
      try {
        await api.signIn(email, password);
        await refreshSessionAndEnter();
      } catch (err) {
        shakeAuthCard();
        errBox.textContent =
          err?.message === "Invalid login credentials"
            ? "E-mail ou senha incorretos ♥"
            : err?.message || "Erro ao entrar.";
      } finally {
        btn.disabled = false;
        btn.textContent = "Entrar ♥";
      }
    });

    $("btn-forgot-pwd")?.addEventListener("click", () => {
      $("reset-msg").textContent = "";
      $("reset-email").value = $("auth-email")?.value || "";
      showAuthStep("reset");
    });

    $("btn-back-login")?.addEventListener("click", () => {
      $("auth-error").textContent = "";
      showAuthStep("login");
    });

    $("auth-reset-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const email = $("reset-email").value.trim();
      const btn = $("auth-reset-btn");
      const msgBox = $("reset-msg");
      msgBox.textContent = "";
      msgBox.style.color = "#f1cf96";
      btn.disabled = true;
      try {
        await api.resetPassword(email);
        msgBox.textContent = "Link enviado! Confira seu e-mail ♥";
      } catch (err) {
        msgBox.style.color = "#f5b3c9";
        msgBox.textContent = err?.message || "Não foi possível enviar o link.";
      } finally {
        btn.disabled = false;
      }
    });

    $("auth-recovery-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const p1 = $("rec-pwd-1").value;
      const p2 = $("rec-pwd-2").value;
      const msgBox = $("rec-msg");
      const btn = $("auth-recovery-btn");
      msgBox.textContent = "";
      if (p1.length < 6 || p1 !== p2) {
        msgBox.textContent = p1 !== p2 ? "As senhas não conferem." : "Mínimo 6 caracteres.";
        return;
      }
      btn.disabled = true;
      try {
        await api.updatePassword(p1);
        await refreshSessionAndEnter();
        showLiveBanner("✓ Nova senha salva!", false);
      } catch (err) {
        msgBox.textContent = err?.message || "Erro ao salvar nova senha.";
      } finally {
        btn.disabled = false;
      }
    });

    // 2. Partner Claim Step
    document.querySelectorAll("[data-claim-partner]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.claimedKey = btn.dataset.claimPartner;
        document.querySelectorAll("[data-claim-partner]").forEach((b) => {
          b.classList.toggle("selected", b === btn);
        });
        const nameInput = $("claim-display-name");
        if (nameInput && !nameInput.value.trim()) {
          nameInput.placeholder = state.claimedKey === "ela" ? "Ex: Meu Amor" : "Ex: Vitor";
        }
      });
    });

    $("auth-claim-btn")?.addEventListener("click", async () => {
      const errBox = $("claim-error");
      const btn = $("auth-claim-btn");
      const nameVal = $("claim-display-name").value.trim();
      errBox.textContent = "";
      btn.disabled = true;
      try {
        await api.claimPartner(state.claimedKey, nameVal);
        await refreshSessionAndEnter();
      } catch (err) {
        errBox.textContent = String(err?.message || "").includes("couple_members_partner_key")
          ? "Esse perfil já está conectado ao outro celular ♥ Escolha o outro."
          : err?.message || "Erro ao confirmar perfil.";
      } finally {
        btn.disabled = false;
      }
    });

    $("btn-claim-signout")?.addEventListener("click", async () => {
      await api.signOut();
      await refreshSessionAndEnter();
    });

    // 3. Nav Tabs & Profile Modal
    document.querySelectorAll(".nav-tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    $("btn-account-menu")?.addEventListener("click", () => {
      $("profile-msg").textContent = "";
      $("profile-pwd-msg").textContent = "";
      const installBtn = $("btn-pwa-install");
      if (installBtn) {
        installBtn.style.display = state.deferredInstallPrompt ? "inline-flex" : "none";
      }
      updateAccountBadge();
      $("account-modal").classList.add("open");
    });

    const triggerAvatarPick = () => $("profile-avatar-input")?.click();
    $("profile-avatar-circle")?.addEventListener("click", triggerAvatarPick);
    $("btn-avatar-pick")?.addEventListener("click", triggerAvatarPick);

    $("profile-avatar-input")?.addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (!file || !state.member) return;
      const msg = $("profile-msg");
      msg.textContent = "Enviando foto...";
      try {
        const key = state.member.partner_key;
        const oldPath = state.measurements.find((m) => m.id === key)?.avatar_path;
        const blob = await cropSquareAvatar(file, 320, 0.84);
        const path = await api.uploadAvatarPhoto(key, blob);
        await api.updateMyProfile(key, {
          displayName: $("profile-name-input").value.trim() || state.member.display_name,
          avatarPath: path
        });
        if (oldPath && oldPath !== path) await api.removePhoto(oldPath);
        await loadMeasurementsOnly();
        msg.textContent = "Foto atualizada ♥";
      } catch (err) {
        msg.textContent = err?.message || "Erro ao enviar foto.";
      } finally {
        e.target.value = "";
      }
    });

    $("btn-avatar-remove")?.addEventListener("click", async () => {
      if (!state.member) return;
      const key = state.member.partner_key;
      const oldPath = state.measurements.find((m) => m.id === key)?.avatar_path;
      if (oldPath) await api.removePhoto(oldPath);
      await api.updateMyProfile(key, {
        displayName: $("profile-name-input").value.trim() || state.member.display_name,
        avatarPath: null
      });
      await loadMeasurementsOnly();
      $("profile-msg").textContent = "Foto removida.";
    });

    $("profile-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!state.member) return;
      const nameVal = $("profile-name-input").value.trim();
      if (!nameVal) return;
      const btn = $("profile-save-btn");
      const msg = $("profile-msg");
      btn.disabled = true;
      msg.textContent = "";
      try {
        const updated = await api.updateMyProfile(state.member.partner_key, { displayName: nameVal });
        if (updated) state.member = updated;
        await loadMeasurementsOnly();
        msg.textContent = "Nome salvo ♥";
      } catch (err) {
        msg.textContent = err?.message || "Erro ao salvar nome.";
      } finally {
        btn.disabled = false;
      }
    });

    $("profile-pwd-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const p1 = $("profile-new-pwd").value;
      const p2 = $("profile-confirm-pwd").value;
      const msg = $("profile-pwd-msg");
      const btn = $("profile-pwd-btn");
      msg.textContent = "";
      if (p1.length < 6 || p1 !== p2) {
        msg.style.color = "#f5b3c9";
        msg.textContent = p1 !== p2 ? "As senhas não conferem." : "Mínimo 6 caracteres.";
        return;
      }
      btn.disabled = true;
      try {
        await api.updatePassword(p1);
        $("profile-new-pwd").value = "";
        $("profile-confirm-pwd").value = "";
        msg.style.color = "#f1cf96";
        msg.textContent = "Senha atualizada ♥";
      } catch (err) {
        msg.style.color = "#f5b3c9";
        msg.textContent = err?.message || "Erro ao alterar senha.";
      } finally {
        btn.disabled = false;
      }
    });

    $("btn-account-close")?.addEventListener("click", () => $("account-modal").classList.remove("open"));
    $("btn-signout")?.addEventListener("click", async () => {
      $("account-modal").classList.remove("open");
      await api.signOut();
      await refreshSessionAndEnter();
    });

    // PWA Install Prompt
    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      state.deferredInstallPrompt = e;
    });

    $("btn-pwa-install")?.addEventListener("click", async () => {
      if (!state.deferredInstallPrompt) return;
      state.deferredInstallPrompt.prompt();
      await state.deferredInstallPrompt.userChoice;
      state.deferredInstallPrompt = null;
      $("btn-pwa-install").style.display = "none";
    });

    // 4. Saudade Sheet
    $("saudade-fab")?.addEventListener("click", () => {
      $("saudade-sheet").classList.add("open");
      renderPingHistory();
    });
    $("saudade-close-btn")?.addEventListener("click", () => $("saudade-sheet").classList.remove("open"));

    document.querySelectorAll("[data-ping-kind]").forEach((btn) => {
      btn.addEventListener("click", () => triggerSendPing(btn.dataset.pingKind));
    });

    $("saudade-custom-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const input = $("saudade-custom-input");
      const val = input.value.trim();
      if (!val) return;
      input.value = "";
      await triggerSendPing("custom", val);
    });

    // 5. Encontros Events
    $("form-add-plano")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const input = $("input-add-plano");
      const text = input.value.trim();
      const active = pickActiveMeetup();
      if (!text || !active) return;
      input.value = "";
      await api.addMeetupItem(active.id, "plano", text);
      await loadMeetupsOnly();
    });

    $("form-add-mala")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const input = $("input-add-mala");
      const text = input.value.trim();
      const active = pickActiveMeetup();
      if (!text || !active) return;
      input.value = "";
      await api.addMeetupItem(active.id, "mala", text);
      await loadMeetupsOnly();
    });

    $("meetup-close-btn")?.addEventListener("click", () => $("meetup-modal").classList.remove("open"));
    $("meetup-delete-btn")?.addEventListener("click", async () => {
      const id = $("meetup-id").value;
      if (!id) return;
      await api.deleteMeetup(id);
      $("meetup-modal").classList.remove("open");
      await loadMeetupsOnly();
    });

    $("meetup-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const payload = {
        id: $("meetup-id").value || undefined,
        title: $("meetup-title-in").value.trim(),
        start_date: $("meetup-start-in").value,
        end_date: $("meetup-end-in").value || null,
        city: $("meetup-city-in").value.trim(),
        traveler: $("meetup-traveler-in").value,
        notes: $("meetup-notes-in").value.trim()
      };
      if (!payload.title || !payload.start_date) return;
      const saved = await api.upsertMeetup(payload);
      if (saved?.id) state.selectedMeetupId = saved.id;
      $("meetup-modal").classList.remove("open");
      await loadMeetupsOnly();
    });

    // 6. Medidas Events & 3D Mannequin Lifecycle
    tryMount3DMannequin();
    window.addEventListener("mannequin3d-ready", tryMount3DMannequin);
    $("btn-mannequin-reset")?.addEventListener("click", () => {
      window.Mannequin3D?.resetView?.();
    });

    $("switch-med-ela")?.addEventListener("click", () => {
      state.activeMeasureTab = "ela";
      renderMedidasTab();
    });
    $("switch-med-ele")?.addEventListener("click", () => {
      state.activeMeasureTab = "ele";
      renderMedidasTab();
    });
    $("btn-edit-all-medidas")?.addEventListener("click", openMeasureModal);

    document.querySelectorAll(".mannequin-pin").forEach((pin) => {
      pin.addEventListener("click", () => {
        state.activePin = pin.dataset.pin;
        if (mannequin3dMounted && window.Mannequin3D?.isReady?.()) {
          window.Mannequin3D.setActivePin(state.activePin, true);
        }
        renderMedidasTab();
      });
    });

    $("measure-close-btn")?.addEventListener("click", () => $("measure-modal").classList.remove("open"));
    $("measure-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const intOrNull = (v) => (v === "" ? null : parseInt(v, 10));
      const numOrNull = (v) => (v === "" ? null : parseFloat(String(v).replace(",", ".")));
      const payload = {
        display_name: $("med-display-name").value.trim(),
        top_size: $("med-top-size").value.trim(),
        jacket_size: $("med-jacket-size").value.trim(),
        shorts_size: $("med-shorts-size").value.trim(),
        bottom_size: $("med-bottom-size").value.trim(),
        dress_or_shirt_size: $("med-dress-size").value.trim(),
        shoe_size: $("med-shoe-size").value.trim(),
        flipflop_size: $("med-flipflop-size").value.trim(),
        shoe_notes: $("med-shoe-notes").value.trim(),
        ring_size: $("med-ring-size").value.trim(),
        height_cm: intOrNull($("med-height-cm").value),
        shoulder_cm: intOrNull($("med-shoulder-cm").value),
        bust_chest_cm: intOrNull($("med-bust-cm").value),
        waist_cm: intOrNull($("med-waist-cm").value),
        hip_cm: intOrNull($("med-hip-cm").value),
        wrist_cm: numOrNull($("med-wrist-cm").value),
        foot_cm: numOrNull($("med-foot-cm").value)
      };
      await api.saveMeasurement(state.activeMeasureTab, payload);
      $("measure-modal").classList.remove("open");
      await loadMeasurementsOnly();
      showLiveBanner("✓ Medidas atualizadas!", false);
    });

    // 7. A-Z Events
    $("switch-az-ele")?.addEventListener("click", () => {
      state.activeAzOwner = "ele";
      renderAzTab();
    });
    $("switch-az-ela")?.addEventListener("click", () => {
      state.activeAzOwner = "ela";
      renderAzTab();
    });

    document.querySelectorAll("[data-az-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.azFilter = btn.dataset.azFilter;
        renderAzTab();
      });
    });

    $("az-photo-input")?.addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const compressed = await compressImageFile(file, 1080, 0.82);
        state.pendingAzBlob = compressed;
        state.removeAzPhotoFlag = false;
        const preview = $("az-photo-preview");
        preview.src = URL.createObjectURL(compressed);
        preview.style.display = "block";
        $("az-remove-photo-btn").style.display = "inline-flex";
      } catch (err) {
        showLiveBanner(err?.message || "Erro ao processar foto.", false);
      }
    });

    $("az-remove-photo-btn")?.addEventListener("click", () => {
      state.pendingAzBlob = null;
      state.removeAzPhotoFlag = true;
      $("az-photo-input").value = "";
      $("az-photo-preview").style.display = "none";
      $("az-photo-preview").src = "";
      $("az-remove-photo-btn").style.display = "none";
    });

    $("az-close-btn")?.addEventListener("click", () => $("az-modal").classList.remove("open"));

    $("az-reset-letter-btn")?.addEventListener("click", async () => {
      const ownerKey = state.editingOwner;
      const letter = state.editingLetter;
      if (!ownerKey || !letter) return;
      const existing = state.azGifts.find((g) => g.owner_key === ownerKey && g.letter === letter);
      if (existing?.photo_path) await api.removePhoto(existing.photo_path);
      await api.saveAzGift(ownerKey, letter, {
        gift_name: "",
        given_date: null,
        memory_note: "",
        photo_path: null,
        is_completed: false
      });
      $("az-modal").classList.remove("open");
      await loadAzOnly();
    });

    $("az-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const ownerKey = state.editingOwner || state.activeAzOwner;
      const letter = state.editingLetter;
      if (!ownerKey || !letter) return;
      const saveBtn = $("az-save-btn");
      saveBtn.disabled = true;
      saveBtn.textContent = "Salvando...";
      try {
        const existing = state.azGifts.find((g) => g.owner_key === ownerKey && g.letter === letter);
        let photoPath = existing?.photo_path || null;

        if (state.removeAzPhotoFlag && photoPath) {
          await api.removePhoto(photoPath);
          photoPath = null;
        }
        if (state.pendingAzBlob) {
          const oldPath = photoPath;
          photoPath = await api.uploadAzPhoto(ownerKey, letter, state.pendingAzBlob);
          if (oldPath && oldPath !== photoPath) {
            await api.removePhoto(oldPath);
          }
        }

        const giftName = $("az-gift-name").value.trim();
        await api.saveAzGift(ownerKey, letter, {
          gift_name: giftName,
          given_date: $("az-given-date").value || null,
          memory_note: $("az-memory-note").value.trim(),
          photo_path: photoPath,
          is_completed: Boolean(giftName || photoPath)
        });
        $("az-modal").classList.remove("open");
        await loadAzOnly();
        showLiveBanner(`🎁 Letra ${letter} salva!`, true);
      } catch (err) {
        showLiveBanner(err?.message || "Erro ao salvar presente.", false);
      } finally {
        saveBtn.disabled = false;
        saveBtn.textContent = "Salvar";
      }
    });

    // Backdrop click closes hub modals
    ["saudade-sheet", "meetup-modal", "measure-modal", "az-modal", "account-modal"].forEach((id) => {
      const m = $(id);
      m?.addEventListener("click", (e) => {
        if (e.target === m) m.classList.remove("open");
      });
    });

    api.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") {
        setLockedUI(true);
        showAuthStep("recovery");
      } else if (event === "SIGNED_OUT") {
        refreshSessionAndEnter();
      }
    });

    refreshSessionAndEnter();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initHub);
  } else {
    initHub();
  }
})();
