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
    azFilter: "all",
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

  function safeExternalUrl(raw) {
    const val = (raw || "").trim();
    if (!val) return "";
    try {
      const u = new URL(val);
      if (u.protocol === "https:" || u.protocol === "http:") return u.href;
    } catch (_) {}
    return "";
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

  function daysInclusive(startIso, endIso) {
    if (!startIso) return 1;
    const s = new Date(`${startIso.slice(0, 10)}T12:00:00`);
    const e = endIso ? new Date(`${endIso.slice(0, 10)}T12:00:00`) : s;
    const diff = Math.round((e.getTime() - s.getTime()) / 86400000) + 1;
    return Math.max(1, diff);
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

  // =========================================================================
  // Auth Gate & Partner Claim
  // =========================================================================
  function setLockedUI(locked) {
    document.body.classList.toggle("auth-locked", locked);
    const gate = $("auth-gate");
    if (gate) gate.classList.toggle("hidden", !locked);
  }

  function showAuthStep(step) {
    const loginStep = $("auth-login-step");
    const claimStep = $("auth-claim-step");
    if (loginStep) loginStep.style.display = step === "login" ? "block" : "none";
    if (claimStep) claimStep.style.display = step === "claim" ? "block" : "none";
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
      setLockedUI(false);
      updateAccountBadge();
      await loadAllHubData();
      startRealtimeSync();
    } catch (err) {
      const errBox = $("auth-error");
      if (errBox) errBox.textContent = err?.message || "Erro ao verificar acesso.";
      setLockedUI(true);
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

  function updateAccountBadge() {
    const label = $("account-who-label");
    if (label && state.member) {
      const side = state.member.partner_key === "ela" ? "Ela ♥" : "Ele ♥";
      label.textContent = `${state.member.display_name} (${side})`;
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
          <div>
            <div class="section-eyebrow">✈️ Próximo encontro</div>
            <h2 class="section-title" style="margin-bottom:6px;">Quando vamos nos ver?</h2>
            <p class="section-sub" style="margin:0;">Cadastra a próxima data pra gente começar a contagem regressiva e montar os planos juntos ♥</p>
          </div>
        </div>
        <button id="btn-add-meetup-empty" class="hub-btn-primary" type="button">+ Planejar próximo encontro</button>
      `;
      $("btn-add-meetup-empty")?.addEventListener("click", () => openMeetupModal(null));
      if (checklistsCard) checklistsCard.style.display = "none";
    } else {
      const travelerLabel =
        active.traveler === "ele"
          ? "Ele vai até ela ✈️"
          : active.traveler === "ela"
          ? "Ela vai até ele ✈️"
          : "Encontro dos dois ♥";
      const dateStr = active.end_date
        ? `${formatDateBR(active.start_date)} até ${formatDateBR(active.end_date)}`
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
          <div>
            <div class="section-eyebrow">✈️ Próximo reencontro</div>
            <h2 class="section-title" style="margin-bottom:4px;">${escapeHtml(active.title)}</h2>
          </div>
          <button id="btn-new-meetup-top" class="hub-btn-ghost" type="button">+ Novo encontro</button>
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
          <button id="btn-edit-active-meetup" class="hub-btn-ghost" type="button">✏️ Editar</button>
          <button id="btn-complete-active-meetup" class="hub-btn-primary" type="button">✓ Já nos vimos!</button>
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

    // History section
    const totalDays = completed.reduce((acc, m) => acc + daysInclusive(m.start_date, m.end_date), 0);
    if (historyStats) {
      historyStats.textContent = `${completed.length} ${completed.length === 1 ? "encontro vivido" : "encontros vividos"} · ${totalDays} ${totalDays === 1 ? "dia juntinhos" : "dias juntinhos"} ♥`;
    }
    if (historyList) {
      if (!completed.length) {
        historyList.innerHTML = `<p class="section-sub" style="margin:0;">Quando um encontro terminar e vocês marcarem como vivido, ele fica guardado aqui ♥</p>`;
      } else {
        historyList.innerHTML = completed
          .map((m) => {
            const dRange = m.end_date
              ? `${formatDateBR(m.start_date)} – ${formatDateBR(m.end_date)}`
              : formatDateBR(m.start_date);
            const days = daysInclusive(m.start_date, m.end_date);
            return `
              <div class="meetup-history-card">
                <div>
                  <div style="font-weight:700;font-size:15px;">${escapeHtml(m.title)}</div>
                  <div style="font-size:12.5px;color:rgba(255,212,232,0.75);margin-top:2px;">
                    ${escapeHtml(dRange)} ${m.city ? `· ${escapeHtml(m.city)}` : ""} · ${days} ${days === 1 ? "dia" : "dias"}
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
      container.innerHTML = `<div style="font-size:12.5px;color:rgba(255,212,232,0.6);">Nada adicionado ainda ♥</div>`;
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
  // Tab: Medidas (Interactive Mannequin + Guide + Wishlist)
  // =========================================================================
  function getActiveMeasurement() {
    const found = state.measurements.find((m) => m.id === state.activeMeasureTab);
    return (
      found || {
        id: state.activeMeasureTab,
        display_name: state.activeMeasureTab === "ela" ? "Ela" : "Ele",
        wishlist: []
      }
    );
  }

  function buildMannequinSvg(partnerKey) {
    if (partnerKey === "ela") {
      return `
        <svg class="mannequin-svg" viewBox="0 0 260 410" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="mGlow" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stop-color="#ffd494" stop-opacity="0.9"/>
              <stop offset="45%" stop-color="#ff2e88" stop-opacity="0.95"/>
              <stop offset="100%" stop-color="#ff8ec2" stop-opacity="0.7"/>
            </linearGradient>
          </defs>
          <circle cx="130" cy="46" r="21" fill="rgba(255,46,136,0.12)" stroke="url(#mGlow)" stroke-width="2.2"/>
          <path d="M120 67 L120 82 C104 85 84 93 77 109 L62 184 C60 192 68 197 73 189 L88 128 L93 158 C95 170 98 181 95 196 C90 212 80 227 83 250 L98 362 C99 370 112 370 113 362 L126 254 L130 250 L134 254 L147 362 C148 370 161 370 162 362 L177 250 C180 227 170 212 165 196 C162 181 165 170 167 158 L172 128 L187 189 C192 197 200 192 198 184 L183 109 C176 93 156 85 140 82 L140 67"
            fill="rgba(255,46,136,0.09)" stroke="url(#mGlow)" stroke-width="2.2" stroke-linejoin="round"/>
          <line x1="88" y1="138" x2="172" y2="138" stroke="rgba(255,212,148,0.28)" stroke-dasharray="4 4"/>
          <line x1="96" y1="186" x2="164" y2="186" stroke="rgba(255,212,148,0.28)" stroke-dasharray="4 4"/>
          <line x1="85" y1="226" x2="175" y2="226" stroke="rgba(255,212,148,0.28)" stroke-dasharray="4 4"/>
        </svg>
      `;
    }
    return `
      <svg class="mannequin-svg" viewBox="0 0 260 410" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="mGlow" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stop-color="#ffd494" stop-opacity="0.9"/>
            <stop offset="45%" stop-color="#ff2e88" stop-opacity="0.95"/>
            <stop offset="100%" stop-color="#ff8ec2" stop-opacity="0.7"/>
          </linearGradient>
        </defs>
        <circle cx="130" cy="44" r="21" fill="rgba(255,46,136,0.12)" stroke="url(#mGlow)" stroke-width="2.2"/>
        <path d="M119 65 L119 80 C97 84 74 91 67 110 L56 190 C55 198 65 201 69 192 L83 125 L89 192 L90 232 L98 364 C99 372 113 372 115 364 L128 248 L132 248 L145 364 C147 372 161 372 162 364 L170 232 L171 192 L177 125 L191 192 C195 201 205 198 204 190 L193 110 C186 91 163 84 141 80 L141 65"
          fill="rgba(255,46,136,0.09)" stroke="url(#mGlow)" stroke-width="2.2" stroke-linejoin="round"/>
        <line x1="81" y1="134" x2="179" y2="134" stroke="rgba(255,212,148,0.28)" stroke-dasharray="4 4"/>
        <line x1="90" y1="186" x2="170" y2="186" stroke="rgba(255,212,148,0.28)" stroke-dasharray="4 4"/>
        <line x1="89" y1="224" x2="171" y2="224" stroke="rgba(255,212,148,0.28)" stroke-dasharray="4 4"/>
      </svg>
    `;
  }

  function getPinSummary(pinKey, m) {
    const val = (v, suffix = "") => (v !== null && v !== undefined && String(v).trim() !== "" ? `${v}${suffix}` : "—");
    const map = {
      ombros: {
        title: "Ombros & Busto / Peito",
        lines: [
          `Ombros: ${val(m.shoulder_cm, " cm")}`,
          `${m.id === "ela" ? "Busto" : "Tórax/Peito"}: ${val(m.bust_chest_cm, " cm")}`
        ]
      },
      topo: {
        title: "Blusa, Camisa & Casaco",
        lines: [
          `Blusa / Camiseta: ${val(m.top_size)}`,
          `Casaco / Jaqueta: ${val(m.jacket_size)}`,
          `${m.id === "ela" ? "Vestido" : "Camisa social"}: ${val(m.dress_or_shirt_size)}`
        ]
      },
      cintura: {
        title: "Cintura",
        lines: [`Cintura: ${val(m.waist_cm, " cm")}`]
      },
      quadril: {
        title: "Quadril & Calça",
        lines: [
          `Calça / Short: ${val(m.bottom_size)}`,
          `Quadril: ${val(m.hip_cm, " cm")}`
        ]
      },
      pulso: {
        title: "Anel, Pulso & Joias",
        lines: [
          `Tamanho do anel / aliança: ${val(m.ring_size)}`,
          `Pulso: ${val(m.wrist_cm, " cm")}`,
          `Metal preferido: ${val(m.jewelry_metal)}`
        ]
      },
      calcado: {
        title: "Calçado & Altura",
        lines: [
          `Número do calçado: ${val(m.shoe_size)}`,
          `Pé: ${val(m.foot_cm, " cm")}`,
          `Altura: ${val(m.height_cm, " cm")}`,
          m.shoe_notes ? `Obs.: ${m.shoe_notes}` : null
        ].filter(Boolean)
      }
    };
    return map[pinKey] || map.topo;
  }

  function renderMedidasTab() {
    const m = getActiveMeasurement();
    const whoBtnEla = $("switch-med-ela");
    const whoBtnEle = $("switch-med-ele");
    if (whoBtnEla) whoBtnEla.classList.toggle("active", state.activeMeasureTab === "ela");
    if (whoBtnEle) whoBtnEle.classList.toggle("active", state.activeMeasureTab === "ele");

    const updatedEl = $("medidas-updated-at");
    if (updatedEl) {
      updatedEl.textContent = m.updated_at ? `Atualizado ${formatRelativeTime(m.updated_at)}` : "";
    }

    const svgWrap = $("mannequin-svg-wrap");
    if (svgWrap) svgWrap.innerHTML = buildMannequinSvg(state.activeMeasureTab);

    document.querySelectorAll(".mannequin-pin").forEach((pin) => {
      pin.classList.toggle("active", pin.dataset.pin === state.activePin);
    });

    const callout = $("mannequin-callout");
    if (callout) {
      const info = getPinSummary(state.activePin, m);
      callout.innerHTML = `
        <div class="hub-header-row" style="margin-bottom:8px;">
          <strong style="font-size:15.5px;color:#ffd494;">${escapeHtml(info.title)}</strong>
          <button id="btn-edit-pin-area" class="hub-btn-ghost" type="button">✏️ Editar</button>
        </div>
        <div style="display:flex;flex-direction:column;gap:4px;font-size:13.5px;color:#fff4f9;">
          ${info.lines.map((l) => `<div>${escapeHtml(l)}</div>`).join("")}
        </div>
      `;
      $("btn-edit-pin-area")?.addEventListener("click", openMeasureModal);
    }

    const valOrDash = (v, suffix = "") =>
      v !== null && v !== undefined && String(v).trim() !== "" ? `${v}${suffix}` : "—";

    const quickGrid = $("sizes-quick-grid");
    if (quickGrid) {
      const chips = [
        ["Blusa / Camiseta", valOrDash(m.top_size)],
        ["Casaco / Jaqueta", valOrDash(m.jacket_size)],
        ["Calça / Short", valOrDash(m.bottom_size)],
        [m.id === "ela" ? "Vestido" : "Camisa social", valOrDash(m.dress_or_shirt_size)],
        ["Calçado", valOrDash(m.shoe_size)],
        ["Anel / Aliança", valOrDash(m.ring_size)],
        ["Altura", valOrDash(m.height_cm, " cm")],
        ["Cintura / Quadril", `${valOrDash(m.waist_cm, "cm")} / ${valOrDash(m.hip_cm, "cm")}`]
      ];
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

    const styleGrid = $("style-notes-grid");
    if (styleGrid) {
      const notes = [
        ["Metal favorito", valOrDash(m.jewelry_metal)],
        ["Cores que ama", valOrDash(m.fav_colors)],
        ["Cores que evita", valOrDash(m.avoid_colors)],
        ["Perfumes favoritos", valOrDash(m.fav_perfumes)],
        ["Marcas / Lojas", valOrDash(m.fav_brands)],
        ["Observações", valOrDash(m.extra_notes)]
      ];
      styleGrid.innerHTML = notes
        .map(
          ([lbl, v]) => `
            <div class="size-chip">
              <div class="size-chip-label">${escapeHtml(lbl)}</div>
              <div style="font-size:13.5px;line-height:1.4;color:#fff4f9;">${escapeHtml(v)}</div>
            </div>
          `
        )
        .join("");
    }

    renderWishlist(m);
  }

  function renderWishlist(m) {
    const listEl = $("wishlist-list");
    if (!listEl) return;
    const items = Array.isArray(m.wishlist) ? m.wishlist : [];
    if (!items.length) {
      listEl.innerHTML = `<div style="font-size:13px;color:rgba(255,212,232,0.65);">Nenhum desejo anotado ainda. Adiciona uma ideia de presente aqui ♥</div>`;
      return;
    }
    listEl.innerHTML = items
      .map((w) => {
        const href = safeExternalUrl(w.link);
        return `
          <div class="wishlist-row ${w.done ? "done" : ""}">
            <input type="checkbox" ${w.done ? "checked" : ""} data-wish-toggle="${escapeHtml(w.id)}" aria-label="${escapeHtml(w.title)}" />
            <div style="flex:1;min-width:0;">
              <div class="wishlist-title" style="font-weight:600;font-size:14px;">${escapeHtml(w.title)}</div>
              ${w.note ? `<div style="font-size:12px;color:rgba(255,212,232,0.72);">${escapeHtml(w.note)}</div>` : ""}
              ${href ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer" style="font-size:12px;color:#ffd494;">Abrir link ↗</a>` : ""}
            </div>
            <button class="icon-trash-btn" data-wish-del="${escapeHtml(w.id)}" type="button" title="Remover">✕</button>
          </div>
        `;
      })
      .join("");

    listEl.querySelectorAll("[data-wish-toggle]").forEach((chk) => {
      chk.addEventListener("change", async () => {
        const cur = getActiveMeasurement();
        const nextList = (cur.wishlist || []).map((w) =>
          w.id === chk.dataset.wishToggle ? { ...w, done: chk.checked } : w
        );
        await api.saveMeasurement(cur.id, { wishlist: nextList });
        await loadMeasurementsOnly();
      });
    });

    listEl.querySelectorAll("[data-wish-del]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const cur = getActiveMeasurement();
        const nextList = (cur.wishlist || []).filter((w) => w.id !== btn.dataset.wishDel);
        await api.saveMeasurement(cur.id, { wishlist: nextList });
        await loadMeasurementsOnly();
      });
    });
  }

  function openMeasureModal() {
    const m = getActiveMeasurement();
    $("measure-modal-title").textContent = `Medidas · ${m.id === "ela" ? "Dela" : "Dele"} ♥`;
    $("med-display-name").value = m.display_name || (m.id === "ela" ? "Ela" : "Ele");
    $("med-top-size").value = m.top_size || "";
    $("med-jacket-size").value = m.jacket_size || "";
    $("med-bottom-size").value = m.bottom_size || "";
    $("med-dress-size").value = m.dress_or_shirt_size || "";
    $("med-shoe-size").value = m.shoe_size || "";
    $("med-shoe-notes").value = m.shoe_notes || "";
    $("med-ring-size").value = m.ring_size || "";
    $("med-height-cm").value = m.height_cm ?? "";
    $("med-shoulder-cm").value = m.shoulder_cm ?? "";
    $("med-bust-cm").value = m.bust_chest_cm ?? "";
    $("med-waist-cm").value = m.waist_cm ?? "";
    $("med-hip-cm").value = m.hip_cm ?? "";
    $("med-wrist-cm").value = m.wrist_cm ?? "";
    $("med-foot-cm").value = m.foot_cm ?? "";
    $("med-metal").value = m.jewelry_metal || "";
    $("med-fav-colors").value = m.fav_colors || "";
    $("med-avoid-colors").value = m.avoid_colors || "";
    $("med-perfumes").value = m.fav_perfumes || "";
    $("med-brands").value = m.fav_brands || "";
    $("med-extra").value = m.extra_notes || "";
    $("measure-modal").classList.add("open");
  }

  // =========================================================================
  // Tab: A a Z Showcase
  // =========================================================================
  function renderAzTab() {
    const grid = $("az-grid");
    const countLabel = $("az-progress-label");
    const fill = $("az-progress-fill");
    const statsLabel = $("az-stats-by-partner");
    if (!grid) return;

    const gifts = state.azGifts.length
      ? state.azGifts
      : Array.from({ length: 26 }, (_, i) => ({
          letter: String.fromCharCode(65 + i),
          gift_name: "",
          is_completed: false
        }));

    const completed = gifts.filter((g) => g.is_completed);
    const eleCount = completed.filter((g) => g.given_by === "ele").length;
    const elaCount = completed.filter((g) => g.given_by === "ela").length;
    const pct = Math.round((completed.length / 26) * 100);

    if (countLabel) countLabel.textContent = `${completed.length} / 26 letras completas`;
    if (fill) fill.style.width = `${pct}%`;
    if (statsLabel) statsLabel.textContent = `Ele deu: ${eleCount} · Ela deu: ${elaCount}`;

    document.querySelectorAll("[data-az-filter]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.azFilter === state.azFilter);
    });

    const filtered = gifts.filter((g) => {
      if (state.azFilter === "done") return g.is_completed;
      if (state.azFilter === "pending") return !g.is_completed;
      if (state.azFilter === "ele") return g.is_completed && g.given_by === "ele";
      if (state.azFilter === "ela") return g.is_completed && g.given_by === "ela";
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
            <button class="az-card pending" data-az-letter="${escapeHtml(g.letter)}" type="button">
              <div class="az-big-letter">${escapeHtml(g.letter)}</div>
              <div style="font-size:12px;opacity:0.85;">+ Registrar</div>
            </button>
          `;
        }
        const whoBadge = g.given_by === "ela" ? "Ela deu" : g.given_by === "ele" ? "Ele deu" : "Nós";
        return `
          <button class="az-card filled" data-az-letter="${escapeHtml(g.letter)}" type="button">
            <div class="az-photo-box" data-az-photo-box="${escapeHtml(g.letter)}">
              <span style="font-size:32px;opacity:0.65;">🎁</span>
              <span class="az-letter-badge">${escapeHtml(g.letter)}</span>
            </div>
            <div>
              <div class="az-gift-title">${escapeHtml(g.gift_name || "Presente")}</div>
              <div class="az-gift-meta">
                <span>${escapeHtml(whoBadge)}</span>
                <span>${escapeHtml(formatDateBR(g.given_date) || "")}</span>
              </div>
            </div>
          </button>
        `;
      })
      .join("");

    grid.querySelectorAll("[data-az-letter]").forEach((card) => {
      card.addEventListener("click", () => {
        const g = gifts.find((item) => item.letter === card.dataset.azLetter);
        openAzModal(g || { letter: card.dataset.azLetter });
      });
    });

    // Hydrate signed image URLs asynchronously
    filtered.forEach(async (g) => {
      if (!g.is_completed || !g.photo_path) return;
      const url = await api.getSignedPhotoUrl(g.photo_path);
      if (!url) return;
      const box = grid.querySelector(`[data-az-photo-box="${g.letter}"]`);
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
    state.editingLetter = gift.letter;
    state.pendingAzBlob = null;
    state.removeAzPhotoFlag = false;

    $("az-modal-title").textContent = `Letra ${gift.letter} ♥`;
    $("az-gift-name").value = gift.gift_name || "";
    $("az-given-by").value = gift.given_by || state.member?.partner_key || "ele";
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
      if (url && state.editingLetter === gift.letter) {
        preview.src = url;
        preview.style.display = "block";
      }
    }
  }

  // =========================================================================
  // Wire All Event Listeners Once DOM Is Ready
  // =========================================================================
  function initHub() {
    // 1. Login Form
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
        errBox.textContent =
          err?.message === "Invalid login credentials"
            ? "E-mail ou senha incorretos ♥"
            : err?.message || "Erro ao entrar.";
      } finally {
        btn.disabled = false;
        btn.textContent = "Entrar no nosso cantinho ♥";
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

    // 3. Nav Tabs & Account Modal
    document.querySelectorAll(".nav-tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    $("btn-account-menu")?.addEventListener("click", () => {
      const installBtn = $("btn-pwa-install");
      if (installBtn) {
        installBtn.style.display = state.deferredInstallPrompt ? "inline-flex" : "none";
      }
      $("account-modal").classList.add("open");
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

    // 6. Medidas Events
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
        bottom_size: $("med-bottom-size").value.trim(),
        dress_or_shirt_size: $("med-dress-size").value.trim(),
        shoe_size: $("med-shoe-size").value.trim(),
        shoe_notes: $("med-shoe-notes").value.trim(),
        ring_size: $("med-ring-size").value.trim(),
        height_cm: intOrNull($("med-height-cm").value),
        shoulder_cm: intOrNull($("med-shoulder-cm").value),
        bust_chest_cm: intOrNull($("med-bust-cm").value),
        waist_cm: intOrNull($("med-waist-cm").value),
        hip_cm: intOrNull($("med-hip-cm").value),
        wrist_cm: numOrNull($("med-wrist-cm").value),
        foot_cm: numOrNull($("med-foot-cm").value),
        jewelry_metal: $("med-metal").value.trim(),
        fav_colors: $("med-fav-colors").value.trim(),
        avoid_colors: $("med-avoid-colors").value.trim(),
        fav_perfumes: $("med-perfumes").value.trim(),
        fav_brands: $("med-brands").value.trim(),
        extra_notes: $("med-extra").value.trim()
      };
      await api.saveMeasurement(state.activeMeasureTab, payload);
      $("measure-modal").classList.remove("open");
      await loadMeasurementsOnly();
      showLiveBanner("✓ Medidas atualizadas!", false);
    });

    $("wishlist-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const title = $("wish-title-in").value.trim();
      const link = $("wish-link-in").value.trim();
      const note = $("wish-note-in").value.trim();
      if (!title) return;
      const cur = getActiveMeasurement();
      const nextList = [
        ...(Array.isArray(cur.wishlist) ? cur.wishlist : []),
        { id: `w_${Date.now()}`, title, link, note, done: false }
      ];
      $("wish-title-in").value = "";
      $("wish-link-in").value = "";
      $("wish-note-in").value = "";
      await api.saveMeasurement(cur.id, { wishlist: nextList });
      await loadMeasurementsOnly();
    });

    // 7. A-Z Events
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
      const letter = state.editingLetter;
      if (!letter) return;
      const existing = state.azGifts.find((g) => g.letter === letter);
      if (existing?.photo_path) await api.removePhoto(existing.photo_path);
      await api.saveAzGift(letter, {
        gift_name: "",
        given_by: null,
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
      const letter = state.editingLetter;
      if (!letter) return;
      const saveBtn = $("az-save-btn");
      saveBtn.disabled = true;
      saveBtn.textContent = "Salvando...";
      try {
        const existing = state.azGifts.find((g) => g.letter === letter);
        let photoPath = existing?.photo_path || null;

        if (state.removeAzPhotoFlag && photoPath) {
          await api.removePhoto(photoPath);
          photoPath = null;
        }
        if (state.pendingAzBlob) {
          const oldPath = photoPath;
          photoPath = await api.uploadAzPhoto(letter, state.pendingAzBlob);
          if (oldPath && oldPath !== photoPath) {
            await api.removePhoto(oldPath);
          }
        }

        const giftName = $("az-gift-name").value.trim();
        await api.saveAzGift(letter, {
          gift_name: giftName,
          given_by: $("az-given-by").value,
          given_date: $("az-given-date").value || null,
          memory_note: $("az-memory-note").value.trim(),
          photo_path: photoPath,
          is_completed: Boolean(giftName || photoPath)
        });
        $("az-modal").classList.remove("open");
        await loadAzOnly();
        showLiveBanner(`🎁 Letra ${letter} salva no álbum!`, true);
      } catch (err) {
        showLiveBanner(err?.message || "Erro ao salvar presente.", false);
      } finally {
        saveBtn.disabled = false;
        saveBtn.textContent = "Salvar presente ♥";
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
      if (event === "SIGNED_OUT") refreshSessionAndEnter();
    });

    refreshSessionAndEnter();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initHub);
  } else {
    initHub();
  }
})();
