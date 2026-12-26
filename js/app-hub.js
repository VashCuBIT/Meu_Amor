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
    agendaFilter: "all",
    agendaExpanded: false,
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
      await refreshPushUI();
      maybeOpenSaudadeFromUrl();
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
          if (
            "Notification" in window &&
            Notification.permission === "granted" &&
            (document.hidden || isLocalNotifyEnabled())
          ) {
            showLocalOsNotification(
              `${getPartnerDisplayName(ping.sender_key)} mandou carinho ♥`,
              ping.message || "Tô com saudade de você ♥"
            ).catch(() => {});
          }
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
  }

  // =========================================================================
  // Web Push Notifications Studio (Saudade & Profile Controls)
  // =========================================================================
  const LOCAL_NOTIFY_KEY = "meu_amor_local_notify_v1";
  let pushLastHint = "";

  function isLocalNotifyEnabled() {
    try {
      return localStorage.getItem(LOCAL_NOTIFY_KEY) === "1";
    } catch (_) {
      return false;
    }
  }

  function setLocalNotifyEnabled(enabled) {
    try {
      if (enabled) localStorage.setItem(LOCAL_NOTIFY_KEY, "1");
      else localStorage.removeItem(LOCAL_NOTIFY_KEY);
    } catch (_) {}
  }

  function withTimeout(promise, ms, label = "Tempo esgotado") {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(label)), ms);
      Promise.resolve(promise).then(
        (val) => {
          clearTimeout(timer);
          resolve(val);
        },
        (err) => {
          clearTimeout(timer);
          reject(err);
        }
      );
    });
  }

  function urlBase64ToUint8Array(base64String) {
    const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
    const rawData = window.atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; i += 1) {
      outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
  }

  function isIosNotStandalone() {
    const ua = navigator.userAgent || "";
    const isIos = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const standalone =
      window.matchMedia?.("(display-mode: standalone)").matches || window.navigator.standalone === true;
    return isIos && !standalone;
  }

  async function showLocalOsNotification(title, body) {
    if (!("Notification" in window) || Notification.permission !== "granted") {
      return false;
    }
    if ("serviceWorker" in navigator) {
      try {
        let reg = await navigator.serviceWorker.getRegistration();
        if (!reg) reg = await navigator.serviceWorker.register("./sw.js");
        reg = await withTimeout(navigator.serviceWorker.ready, 2500, "SW timeout");
        if (reg?.showNotification) {
          await reg.showNotification(title, {
            body,
            icon: "./assets/icons/icon-192.png",
            badge: "./assets/icons/icon-192.png",
            tag: "meu-amor-saudade",
            renotify: true,
            data: { url: "./?open=saudade" }
          });
          return true;
        }
      } catch (_) {}
    }
    try {
      new Notification(title, {
        body,
        icon: "./assets/icons/icon-192.png",
        tag: "meu-amor-saudade"
      });
      return true;
    } catch (_) {
      return false;
    }
  }

  async function getPushSupportState() {
    if (api.isDemoMode()) {
      const enabled = api.getDemoPushEnabled();
      return {
        demo: true,
        supported: true,
        pushSupported: true,
        iosNeedsInstall: false,
        permission: enabled ? "granted" : "default",
        subscribed: enabled,
        localActive: enabled,
        active: enabled
      };
    }

    const iosNeedsInstall = isIosNotStandalone();
    const supported = "Notification" in window;
    const pushSupported =
      supported && "serviceWorker" in navigator && "PushManager" in window && Boolean(api.getVapidPublicKey());
    if (!supported) {
      return {
        demo: false,
        supported: false,
        pushSupported: false,
        iosNeedsInstall,
        permission: "unsupported",
        subscribed: false,
        localActive: false,
        active: false
      };
    }

    const permission = Notification.permission;
    let subscribed = false;
    if (pushSupported) {
      try {
        const reg = await withTimeout(navigator.serviceWorker.getRegistration(), 2500, "SW lookup timeout");
        if (reg?.pushManager) {
          const sub = await withTimeout(reg.pushManager.getSubscription(), 2500, "Push sub lookup timeout");
          subscribed = Boolean(sub);
        }
      } catch (_) {}
    }

    const localActive = permission === "granted" && isLocalNotifyEnabled();
    const active = Boolean((subscribed && permission === "granted") || localActive);

    return {
      demo: false,
      supported: true,
      pushSupported,
      iosNeedsInstall,
      permission,
      subscribed,
      localActive,
      active
    };
  }

  async function refreshPushUI() {
    const bar = $("saudade-push-bar");
    const sheetStatus = $("saudade-push-status");
    const sheetEnableBtn = $("btn-push-enable");
    const sheetTestBtn = $("btn-push-test");

    const profStatus = $("profile-push-status");
    const profToggleBtn = $("btn-profile-push-toggle");
    const profTestBtn = $("btn-profile-push-test");

    const info = await getPushSupportState();
    let statusText = "";
    const isActive = Boolean(info.active);

    if (pushLastHint) {
      statusText = pushLastHint;
    } else if (info.iosNeedsInstall) {
      statusText = "No iPhone: instale na Tela de Início para ativar avisos";
    } else if (!info.supported) {
      statusText = "Avisos indisponíveis neste navegador";
    } else if (info.permission === "denied") {
      statusText = "Avisos bloqueados — libere no ícone de cadeado do navegador";
    } else if (isActive) {
      if (info.demo) {
        statusText = "Avisos ativos neste aparelho (demo) ♥";
      } else if (info.subscribed) {
        statusText = "Avisos ativos neste aparelho ♥";
      } else {
        statusText = "Avisos ativos com o site aberto · Push em 2º plano bloqueado neste navegador";
      }
    } else {
      statusText = "Ative para receber saudade com o site fechado";
    }

    if (bar) bar.classList.toggle("is-active", isActive);
    if (sheetStatus) sheetStatus.textContent = statusText;
    if (profStatus) profStatus.textContent = statusText;

    const canToggle = !info.iosNeedsInstall && info.supported && info.permission !== "denied";
    if (sheetEnableBtn) {
      sheetEnableBtn.style.display = canToggle && !isActive ? "inline-flex" : "none";
      sheetEnableBtn.textContent = "Ativar avisos";
      sheetEnableBtn.disabled = false;
    }
    if (sheetTestBtn) {
      sheetTestBtn.style.display = isActive ? "inline-flex" : "none";
    }

    if (profToggleBtn) {
      profToggleBtn.style.display = canToggle ? "inline-flex" : "none";
      profToggleBtn.textContent = isActive ? "Desativar" : "Ativar notificações";
      profToggleBtn.disabled = false;
    }
    if (profTestBtn) {
      profTestBtn.style.display = isActive ? "inline-flex" : "none";
    }
  }

  async function enablePushNotifications() {
    if (!state.member) return;
    const sheetBtn = $("btn-push-enable");
    const profBtn = $("btn-profile-push-toggle");
    if (sheetBtn) {
      sheetBtn.disabled = true;
      sheetBtn.textContent = "Ativando...";
    }
    if (profBtn) {
      profBtn.disabled = true;
      profBtn.textContent = "Ativando...";
    }
    pushLastHint = "";

    try {
      if (api.isDemoMode()) {
        await api.savePushSubscription(state.member.partner_key, {});
        showLiveBanner("🔔 Notificações ativadas (modo demo) ♥", false);
        return;
      }

      if (isIosNotStandalone()) {
        pushLastHint = "No iPhone: instale na Tela de Início para ativar avisos";
        showLiveBanner("No iPhone, adicione o site à Tela de Início primeiro.", false);
        return;
      }

      if (!("Notification" in window)) {
        pushLastHint = "Este navegador não suporta notificações";
        showLiveBanner("Este navegador não suporta notificações.", false);
        return;
      }

      let perm = Notification.permission;
      if (perm === "default") {
        perm = await Promise.resolve(Notification.requestPermission());
      }

      if (perm === "denied") {
        pushLastHint = "Avisos bloqueados — libere no ícone de cadeado do navegador";
        showLiveBanner("Avisos bloqueados nas permissões do navegador.", false);
        return;
      }

      if (perm !== "granted") {
        pushLastHint = "Permissão não confirmada — clique em Permitir no navegador";
        showLiveBanner("Permissão de notificação não concedida.", false);
        return;
      }

      // Permission granted — local OS notifications are now guaranteed available
      setLocalNotifyEnabled(true);

      const vapidKey = api.getVapidPublicKey();
      if (!vapidKey || !("serviceWorker" in navigator) || !("PushManager" in window)) {
        pushLastHint = "Avisos ativos com o site aberto · Push em 2º plano indisponível";
        showLiveBanner("🔔 Avisos locais ativados neste navegador ♥", false);
        return;
      }

      let reg = await navigator.serviceWorker.getRegistration();
      if (!reg) {
        reg = await navigator.serviceWorker.register("./sw.js");
      }
      reg = await withTimeout(navigator.serviceWorker.ready, 5000, "SW timeout");

      let sub = await withTimeout(reg.pushManager.getSubscription(), 3000, "Sub timeout");
      if (!sub) {
        try {
          sub = await withTimeout(
            reg.pushManager.subscribe({
              userVisibleOnly: true,
              applicationServerKey: urlBase64ToUint8Array(vapidKey)
            }),
            7000,
            "Push service timeout"
          );
        } catch (subErr) {
          if (subErr?.name === "InvalidStateError") {
            const old = await reg.pushManager.getSubscription().catch(() => null);
            if (old) await old.unsubscribe().catch(() => {});
            sub = await withTimeout(
              reg.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey: urlBase64ToUint8Array(vapidKey)
              }),
              7000,
              "Push service timeout"
            );
          } else {
            throw subErr;
          }
        }
      }

      await api.savePushSubscription(state.member.partner_key, sub.toJSON());
      pushLastHint = "";
      showLiveBanner("🔔 Avisos push ativados neste aparelho ♥", false);
    } catch (err) {
      if ("Notification" in window && Notification.permission === "granted" && isLocalNotifyEnabled()) {
        pushLastHint = "Avisos ativos com o site aberto · Push em 2º plano bloqueado neste navegador";
        showLiveBanner("🔔 Avisos locais ativados neste navegador ♥", false);
      } else {
        pushLastHint = err?.message || "Não foi possível ativar as notificações agora";
        showLiveBanner(pushLastHint, false);
      }
    } finally {
      await refreshPushUI();
    }
  }

  async function disablePushNotifications() {
    const profBtn = $("btn-profile-push-toggle");
    if (profBtn) profBtn.disabled = true;
    pushLastHint = "";
    setLocalNotifyEnabled(false);

    try {
      if (api.isDemoMode()) {
        await api.deletePushSubscription("");
        showLiveBanner("🔕 Notificações desativadas (modo demo)", false);
        return;
      }

      const reg = await navigator.serviceWorker?.getRegistration();
      const sub = await reg?.pushManager?.getSubscription();
      if (sub) {
        const endpoint = sub.endpoint;
        await sub.unsubscribe().catch(() => {});
        await api.deletePushSubscription(endpoint);
      }
      showLiveBanner("🔕 Notificações desativadas neste aparelho", false);
    } catch (err) {
      showLiveBanner(err?.message || "Erro ao desativar notificações.", false);
    } finally {
      await refreshPushUI();
    }
  }

  async function handleTestPush() {
    try {
      const res = await api.sendTestPush();
      if (res.demo) {
        showLiveBanner("🔔 Notificação de teste enviada (modo demo) ♥", false);
        return;
      }
      if (res.ok && res.data?.sent > 0) {
        showLiveBanner("🔔 Notificação push enviada para este aparelho ♥", false);
        return;
      }
      const shown = await showLocalOsNotification("Meu Amor ♥", "Notificações ativas neste aparelho ♥");
      if (shown) {
        showLiveBanner("🔔 Notificação de teste exibida ♥", false);
        return;
      }
      showLiveBanner("Não foi possível exibir a notificação de teste agora.", false);
    } catch (err) {
      showLiveBanner(err?.message || "Erro ao testar notificação.", false);
    }
  }

  function openSaudadeSheet() {
    $("saudade-sheet")?.classList.add("open");
    markPartnerPingsSeen();
    renderPingHistory();
    refreshPushUI();
  }

  function maybeOpenSaudadeFromUrl() {
    const url = new URL(window.location.href);
    if (url.searchParams.get("open") === "saudade") {
      url.searchParams.delete("open");
      const cleanQuery = url.searchParams.toString();
      const cleanUrl = url.pathname + (cleanQuery ? `?${cleanQuery}` : "") + url.hash;
      window.history.replaceState({}, "", cleanUrl);
      openSaudadeSheet();
    }
  }

  // =========================================================================
  // Saudade Pings Studio (Unread Dot, Partner Reply Card & Hold Meter)
  // =========================================================================
  const LAST_SEEN_PING_KEY = "meu_amor_last_seen_ping_v1";

  function getPartnerDisplayName(partnerKey) {
    const row = state.measurements.find((m) => m.id === partnerKey);
    const custom = (row?.display_name || "").trim();
    if (custom) return custom;
    return partnerKey === "ela" ? "Ela" : "Ele";
  }

  function getPresetMessage(kind) {
    const key = state.member?.partner_key || "ele";
    const map = {
      saudade: "Tô com saudade de você ♥",
      pensei: "Pensei em você agora ✨",
      abraco: "Queria um abraço seu bem apertado 🫂",
      boa_noite: "Dorme bem, meu amor 🌙",
      ligar: key === "ela" ? "Vem ligar pra mim? 📞" : "Posso te ligar agora? 📞",
      te_amo: "Te amo muito! 💗"
    };
    return map[kind] || "Tô com saudade de você ♥";
  }

  function updateSaudadeFabDot() {
    const dot = $("saudade-unread-dot");
    if (!dot || !state.member) return;
    const latestFromPartner = state.pings.find((p) => p.sender_key !== state.member.partner_key);
    let lastSeen = "";
    try {
      lastSeen = localStorage.getItem(LAST_SEEN_PING_KEY) || "";
    } catch (_) {}
    const hasUnread = Boolean(latestFromPartner && latestFromPartner.id !== lastSeen);
    dot.style.display = hasUnread ? "block" : "none";
  }

  function markPartnerPingsSeen() {
    if (!state.member) return;
    const latestFromPartner = state.pings.find((p) => p.sender_key !== state.member.partner_key);
    if (latestFromPartner?.id) {
      try {
        localStorage.setItem(LAST_SEEN_PING_KEY, latestFromPartner.id);
      } catch (_) {}
    }
    updateSaudadeFabDot();
  }

  async function triggerSendPing(kind, customMsg = "") {
    if (!state.member) return;
    const msg = (customMsg || getPresetMessage(kind)).trim();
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
    const partnerCard = $("partner-last-ping-card");
    if (!list) return;

    const todayStr = new Date().toISOString().slice(0, 10);
    const todayCount = state.pings.filter((p) => String(p.created_at || "").slice(0, 10) === todayStr).length;
    if (countEl) {
      countEl.textContent = `${todayCount} ${todayCount === 1 ? "sinal hoje" : "sinais hoje"}`;
    }

    const myKey = state.member?.partner_key;
    const latestPartnerPing = myKey ? state.pings.find((p) => p.sender_key !== myKey) : null;
    if (partnerCard) {
      if (latestPartnerPing) {
        const senderName = getPartnerDisplayName(latestPartnerPing.sender_key);
        partnerCard.style.display = "flex";
        $("partner-last-ping-avatar").textContent = senderName.charAt(0).toUpperCase() || "♥";
        $("partner-last-ping-meta").textContent = `${senderName} · ${formatRelativeTime(latestPartnerPing.created_at)}`;
        $("partner-last-ping-text").textContent = latestPartnerPing.message;
      } else {
        partnerCard.style.display = "none";
      }
    }

    updateSaudadeFabDot();

    if (!state.pings.length) {
      list.innerHTML = `<div class="ping-history-item theirs" style="opacity:0.75;">Ainda não tem nenhum sinal. Manda o primeiro ♥</div>`;
      return;
    }

    list.innerHTML = state.pings
      .slice(0, 25)
      .map((p) => {
        const isMine = myKey && p.sender_key === myKey;
        const who = getPartnerDisplayName(p.sender_key);
        return `
          <div class="ping-history-item ${isMine ? "mine" : "theirs"}">
            <div>${escapeHtml(p.message)}</div>
            <div class="ping-history-meta">
              <span>${escapeHtml(who)}</span>
              <span>${escapeHtml(formatRelativeTime(p.created_at))}</span>
            </div>
          </div>
        `;
      })
      .join("");
  }

  // =========================================================================
  // Tab: Encontros (Spotlight + Scalable Agenda + Scoped Checklists)
  // =========================================================================
  const MONTHS_PT = ["JAN", "FEV", "MAR", "ABR", "MAI", "JUN", "JUL", "AGO", "SET", "OUT", "NOV", "DEZ"];

  function parseMeetupTile(isoDate) {
    const parts = String(isoDate || "").slice(0, 10).split("-");
    if (parts.length !== 3) return { day: "--", mon: "---" };
    const monIdx = Math.max(0, Math.min(11, parseInt(parts[1], 10) - 1));
    return { day: parts[2], mon: MONTHS_PT[monIdx] };
  }

  function daysAwayLabel(isoDate) {
    const nowDay = new Date();
    nowDay.setHours(0, 0, 0, 0);
    const targetDay = new Date(`${String(isoDate).slice(0, 10)}T00:00:00`);
    const diffDays = Math.round((targetDay.getTime() - nowDay.getTime()) / 86400000);
    if (diffDays <= 0) return "É hoje ♥";
    if (diffDays === 1) return "Amanhã";
    return `em ${diffDays}d`;
  }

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
    const agendaCard = $("encontros-agenda-card");
    const agendaList = $("agenda-list");
    const agendaFilterBar = $("agenda-filter-bar");
    const agendaCountBadge = $("agenda-count-badge");
    const agendaExpandWrap = $("agenda-expand-wrap");
    const agendaExpandBtn = $("btn-agenda-expand");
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
      if (agendaCard) agendaCard.style.display = "none";
      if (checklistsCard) checklistsCard.style.display = "none";
    } else {
      const isClosest = upcoming[0]?.id === active.id;
      const travelerLabel =
        active.traveler === "ele"
          ? "Ele viaja ✈️"
          : active.traveler === "ela"
          ? "Ela viaja ✈️"
          : "Nós dois ♥";
      const dateStr = active.end_date
        ? `${formatDateBR(active.start_date)} – ${formatDateBR(active.end_date)}`
        : formatDateBR(active.start_date);

      heroBox.innerHTML = `
        <div class="hub-header-row">
          <div>
            ${isClosest ? `<div class="section-eyebrow" style="margin-bottom:4px;">✦ Mais próximo</div>` : ""}
            <h2 class="section-title" style="margin-bottom:0;">${escapeHtml(active.title)}</h2>
          </div>
          <button id="btn-new-meetup-top" class="hub-btn-ghost" type="button">+ Novo encontro</button>
        </div>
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

      // Scalable Agenda List (handles few or many planned meetups cleanly)
      if (agendaCard && agendaList) {
        agendaCard.style.display = "block";
        if (agendaCountBadge) {
          agendaCountBadge.textContent = `${upcoming.length} ${upcoming.length === 1 ? "planejado" : "planejados"}`;
        }
        if (agendaFilterBar) {
          agendaFilterBar.style.display = upcoming.length > 2 ? "flex" : "none";
          agendaFilterBar.querySelectorAll("[data-agenda-filter]").forEach((btn) => {
            btn.classList.toggle("active", btn.dataset.agendaFilter === state.agendaFilter);
          });
        }

        const filtered = upcoming.filter((m) =>
          state.agendaFilter === "all" ? true : m.traveler === state.agendaFilter
        );
        const visibleList =
          filtered.length > 4 && !state.agendaExpanded ? filtered.slice(0, 4) : filtered;

        if (!visibleList.length) {
          agendaList.innerHTML = `<div style="font-size:13px;color:rgba(241,207,150,0.7);">Nenhum encontro nesse filtro.</div>`;
        } else {
          agendaList.innerHTML = visibleList
            .map((m) => {
              const tile = parseMeetupTile(m.start_date);
              const away = daysAwayLabel(m.start_date);
              const mItems = state.meetupItems.filter((i) => i.meetup_id === m.id);
              const planos = mItems.filter((i) => i.category === "plano");
              const malas = mItems.filter((i) => i.category === "mala");
              const pDone = planos.filter((i) => i.done).length;
              const mDone = malas.filter((i) => i.done).length;
              const tShort = m.traveler === "ele" ? "Ele viaja" : m.traveler === "ela" ? "Ela viaja" : "Nós dois";
              const isSelected = m.id === active.id;

              return `
                <button class="agenda-row ${isSelected ? "selected" : ""}" data-select-meetup="${escapeHtml(m.id)}" type="button">
                  <div class="agenda-date-tile">
                    <span class="agenda-date-day">${escapeHtml(tile.day)}</span>
                    <span class="agenda-date-mon">${escapeHtml(tile.mon)}</span>
                  </div>
                  <div class="agenda-row-body">
                    <div class="agenda-row-title">${escapeHtml(m.title)}</div>
                    <div class="agenda-meta-pills">
                      <span class="agenda-pill soon">${escapeHtml(away)}</span>
                      ${m.city ? `<span class="agenda-pill">📍 ${escapeHtml(m.city)}</span>` : ""}
                      <span class="agenda-pill">${escapeHtml(tShort)}</span>
                      ${planos.length ? `<span class="agenda-pill">${pDone}/${planos.length} planos</span>` : ""}
                      ${malas.length ? `<span class="agenda-pill">${mDone}/${malas.length} mala</span>` : ""}
                    </div>
                  </div>
                </button>
              `;
            })
            .join("");

          agendaList.querySelectorAll("[data-select-meetup]").forEach((row) => {
            row.addEventListener("click", () => {
              state.selectedMeetupId = row.dataset.selectMeetup;
              renderEncontrosTab();
            });
          });
        }

        if (agendaExpandWrap && agendaExpandBtn) {
          if (filtered.length > 4) {
            agendaExpandWrap.style.display = "block";
            agendaExpandBtn.textContent = state.agendaExpanded
              ? "Mostrar menos"
              : `Ver todos (${filtered.length})`;
          } else {
            agendaExpandWrap.style.display = "none";
          }
        }
      }

      if (checklistsCard) {
        checklistsCard.style.display = "block";
        const heading = $("checklists-heading");
        if (heading) heading.textContent = `Planos & Mala · ${active.title}`;
        const mItems = state.meetupItems.filter((i) => i.meetup_id === active.id);
        const planos = mItems.filter((i) => i.category === "plano");
        const malas = mItems.filter((i) => i.category === "mala");
        if ($("planos-progress")) {
          $("planos-progress").textContent = `${planos.filter((i) => i.done).length}/${planos.length}`;
        }
        if ($("mala-progress")) {
          $("mala-progress").textContent = `${malas.filter((i) => i.done).length}/${malas.length}`;
        }
        renderChecklistColumn("plano", active.id, $("list-planos"));
        renderChecklistColumn("mala", active.id, $("list-mala"));
      }
    }

    // History section (collapsible, no "dias juntos" counter)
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
      return {
        stroke: active ? "#f1cf96" : "rgba(241,207,150,0.5)",
        width: active ? "2.1" : "1.1",
        opacity: active ? "1" : "0.24",
        filter: active ? 'filter="url(#bandGlow)"' : ""
      };
    };

    const bOmbros = band("ombros");
    const bTopo = band("topo");
    const bCintura = band("cintura");
    const bPulso = band("pulso");
    const bQuadril = band("quadril");
    const bCalcado = band("calcado");

    const defsAndBackdrop = `
      <defs>
        <linearGradient id="coutureStroke" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="#f1cf96" stop-opacity="0.98"/>
          <stop offset="46%" stop-color="#e86a92" stop-opacity="0.92"/>
          <stop offset="100%" stop-color="#96a8ff" stop-opacity="0.72"/>
        </linearGradient>
        <linearGradient id="coutureFill" x1="15%" y1="0%" x2="85%" y2="100%">
          <stop offset="0%" stop-color="#f1cf96" stop-opacity="0.16"/>
          <stop offset="48%" stop-color="#e86a92" stop-opacity="0.09"/>
          <stop offset="100%" stop-color="#6073c8" stop-opacity="0.04"/>
        </linearGradient>
        <linearGradient id="silkHighlight" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stop-color="#ffffff" stop-opacity="0"/>
          <stop offset="48%" stop-color="#f6dfc0" stop-opacity="0.11"/>
          <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
        </linearGradient>
        <radialGradient id="auraGlow" cx="50%" cy="42%" r="46%">
          <stop offset="0%" stop-color="#f1cf96" stop-opacity="0.16"/>
          <stop offset="55%" stop-color="#e86a92" stop-opacity="0.06"/>
          <stop offset="100%" stop-color="#050814" stop-opacity="0"/>
        </radialGradient>
        <radialGradient id="pedestalGlow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="#f1cf96" stop-opacity="0.38"/>
          <stop offset="100%" stop-color="#f1cf96" stop-opacity="0"/>
        </radialGradient>
        <filter id="bandGlow" x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="2.8" result="blur"/>
          <feMerge>
            <feMergeNode in="blur"/>
            <feMergeNode in="SourceGraphic"/>
          </feMerge>
        </filter>
      </defs>
      <!-- Couture Atelier Backdrop -->
      <ellipse cx="150" cy="204" rx="112" ry="174" fill="url(#auraGlow)"/>
      <line x1="150" y1="20" x2="150" y2="412" stroke="rgba(241,207,150,0.12)" stroke-width="0.9" stroke-dasharray="2 5"/>
      <g stroke="rgba(241,207,150,0.22)" stroke-width="0.9">
        <line x1="36" y1="98" x2="46" y2="98"/><line x1="254" y1="98" x2="264" y2="98"/>
        <line x1="36" y1="124" x2="46" y2="124"/><line x1="254" y1="124" x2="264" y2="124"/>
        <line x1="36" y1="164" x2="46" y2="164"/><line x1="254" y1="164" x2="264" y2="164"/>
        <line x1="36" y1="208" x2="46" y2="208"/><line x1="254" y1="208" x2="264" y2="208"/>
        <line x1="36" y1="304" x2="46" y2="304"/><line x1="254" y1="304" x2="264" y2="304"/>
        <line x1="36" y1="389" x2="46" y2="389"/><line x1="254" y1="389" x2="264" y2="389"/>
      </g>
      <ellipse cx="150" cy="411" rx="64" ry="9.5" fill="url(#pedestalGlow)"/>
      <ellipse cx="150" cy="411" rx="58" ry="7.5" fill="none" stroke="rgba(241,207,150,0.34)" stroke-width="1"/>
    `;

    if (partnerKey === "ela") {
      return `
        <svg class="mannequin-svg" viewBox="0 0 300 440" xmlns="http://www.w3.org/2000/svg">
          ${defsAndBackdrop}
          <!-- Feminine Proportional Fashion-Atelier Silhouette (~8-head canon) -->
          <ellipse cx="150" cy="45.5" rx="15" ry="21.5" fill="url(#coutureFill)" stroke="url(#coutureStroke)" stroke-width="1.65"/>
          <path d="M134 45 C133 27 141 20 150 20 C159 20 167 27 166 45 C166 33 159 25 150 25 C141 25 134 33 134 45 Z" fill="rgba(241,207,150,0.16)" stroke="rgba(241,207,150,0.45)" stroke-width="0.9"/>
          <path d="M143 66 C143 75 140 82 132 86 C121 90 109 93 103 102 C96 116 90 142 86 164 C83 182 80 198 79 214 C78 225 79 239 83 244 C86 246 89 239 90 227 C91 221 92 216 93 212 C96 196 99 178 102 162 C106 144 111 128 115 118 C114 128 114 136 117 146 C120 154 123 159 123 164 C123 172 118 181 112 191 C107 200 106 210 107 222 C109 246 116 276 121 304 C122 316 119 329 121 344 C123 361 128 377 129 389 C128 398 125 404 129 407 C134 409 139 406 140 398 C141 384 141 364 142 344 C143 328 141 315 142 304 C144 276 147 244 150 218 C153 244 156 276 158 304 C159 315 157 328 158 344 C159 364 159 384 160 398 C161 406 166 409 171 407 C175 404 172 398 171 389 C172 377 177 361 179 344 C181 329 178 316 179 304 C184 276 191 246 193 222 C194 210 193 200 188 191 C182 181 177 172 177 164 C177 159 180 154 183 146 C186 136 186 128 185 118 C189 128 194 144 198 162 C201 178 204 196 207 212 C208 216 209 221 210 227 C211 239 214 246 217 244 C221 239 222 225 221 214 C220 198 217 182 214 164 C210 142 204 116 197 102 C191 93 179 90 168 86 C160 82 157 75 157 66"
            fill="url(#coutureFill)" stroke="url(#coutureStroke)" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/>
          <!-- Silk Highlight & Princess Bodice Seams -->
          <path d="M126 89 C117 112 119 144 126 164 C118 184 111 200 113 214 L150 218 L187 214 C189 200 182 184 174 164 C181 144 183 112 174 89 Z"
            fill="url(#silkHighlight)"/>
          <path d="M132 88 Q150 96 168 88" fill="none" stroke="rgba(241,207,150,0.42)" stroke-width="1.05"/>
          <path d="M128 99 Q123 134 131 164 Q122 190 124 212" fill="none" stroke="rgba(241,207,150,0.22)" stroke-width="0.95"/>
          <path d="M172 99 Q177 134 169 164 Q178 190 176 212" fill="none" stroke="rgba(241,207,150,0.22)" stroke-width="0.95"/>
          <!-- Illuminated Couture Measurement Ribbons -->
          <g ${bOmbros.filter}><path stroke="${bOmbros.stroke}" stroke-width="${bOmbros.width}" opacity="${bOmbros.opacity}" fill="none" stroke-dasharray="4 3" d="M104 98 Q150 105 196 98"/><circle cx="104" cy="98" r="2.2" fill="${bOmbros.stroke}" opacity="${bOmbros.opacity}"/><circle cx="196" cy="98" r="2.2" fill="${bOmbros.stroke}" opacity="${bOmbros.opacity}"/></g>
          <g ${bTopo.filter}><path stroke="${bTopo.stroke}" stroke-width="${bTopo.width}" opacity="${bTopo.opacity}" fill="none" d="M115 124 Q132 134 150 127 Q168 134 185 124"/><circle cx="115" cy="124" r="2.2" fill="${bTopo.stroke}" opacity="${bTopo.opacity}"/><circle cx="185" cy="124" r="2.2" fill="${bTopo.stroke}" opacity="${bTopo.opacity}"/></g>
          <g ${bCintura.filter}><path stroke="${bCintura.stroke}" stroke-width="${bCintura.width}" opacity="${bCintura.opacity}" fill="none" stroke-dasharray="4 3" d="M123 164 Q150 172 177 164"/><circle cx="123" cy="164" r="2.2" fill="${bCintura.stroke}" opacity="${bCintura.opacity}"/><circle cx="177" cy="164" r="2.2" fill="${bCintura.stroke}" opacity="${bCintura.opacity}"/></g>
          <g ${bPulso.filter}><ellipse cx="86" cy="214" rx="7.5" ry="4.5" stroke="${bPulso.stroke}" stroke-width="${bPulso.width}" opacity="${bPulso.opacity}" fill="none"/></g>
          <g ${bQuadril.filter}><path stroke="${bQuadril.stroke}" stroke-width="${bQuadril.width}" opacity="${bQuadril.opacity}" fill="none" stroke-dasharray="4 3" d="M107 208 Q150 218 193 208"/><circle cx="107" cy="208" r="2.2" fill="${bQuadril.stroke}" opacity="${bQuadril.opacity}"/><circle cx="193" cy="208" r="2.2" fill="${bQuadril.stroke}" opacity="${bQuadril.opacity}"/></g>
          <g ${bCalcado.filter}><path stroke="${bCalcado.stroke}" stroke-width="${bCalcado.width}" opacity="${bCalcado.opacity}" fill="none" d="M128 389 Q135 394 141 389 M159 389 Q165 394 172 389"/></g>
        </svg>
      `;
    }

    return `
      <svg class="mannequin-svg" viewBox="0 0 300 440" xmlns="http://www.w3.org/2000/svg">
        ${defsAndBackdrop}
        <!-- Masculine Proportional Tailored Silhouette (~8-head canon) -->
        <path d="M150 23 C160 23 166 31 165 44 C164 56 158 66 150 67 C142 66 136 56 135 44 C134 31 140 23 150 23 Z"
          fill="url(#coutureFill)" stroke="url(#coutureStroke)" stroke-width="1.65"/>
        <path d="M141 66 C140 75 137 81 127 85 C112 89 97 92 91 103 C83 118 78 146 75 168 C72 186 71 200 71 215 C71 227 72 241 77 246 C80 248 83 241 84 228 C85 221 86 216 87 211 C90 195 93 178 96 162 C100 144 104 130 108 120 C107 132 109 144 113 153 C116 159 117 163 117 168 C117 180 114 194 114 210 C115 240 119 274 123 304 C124 316 122 330 124 346 C126 363 129 378 130 390 C129 399 127 404 132 407 C138 409 143 405 144 397 C145 382 145 362 146 342 C147 326 146 314 147 304 C148 276 149 245 150 218 C151 245 152 276 153 304 C154 314 153 326 154 342 C155 362 155 382 156 397 C157 405 162 409 168 407 C173 404 171 399 170 390 C171 378 174 363 176 346 C178 330 176 316 177 304 C181 274 185 240 186 210 C186 194 183 180 183 168 C183 163 184 159 187 153 C191 144 193 132 192 120 C196 130 200 144 204 162 C207 178 210 195 213 211 C214 216 215 221 216 228 C217 241 220 248 223 246 C228 241 229 227 229 215 C229 200 228 186 225 168 C222 146 217 118 209 103 C203 92 188 89 173 85 C163 81 160 75 159 66"
          fill="url(#coutureFill)" stroke="url(#coutureStroke)" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/>
        <!-- Silk Highlight & Tailored Seam Lines -->
        <path d="M114 88 L186 88 L178 164 L183 214 L150 218 L117 214 L122 164 Z" fill="url(#silkHighlight)"/>
        <path d="M130 85 L150 100 L170 85" fill="none" stroke="rgba(241,207,150,0.42)" stroke-width="1.05"/>
        <path d="M114 125 Q131 131 147 125 M153 125 Q169 131 186 125" fill="none" stroke="rgba(241,207,150,0.22)" stroke-width="0.95"/>
        <!-- Illuminated Couture Measurement Ribbons -->
        <g ${bOmbros.filter}><path stroke="${bOmbros.stroke}" stroke-width="${bOmbros.width}" opacity="${bOmbros.opacity}" fill="none" stroke-dasharray="4 3" d="M93 98 Q150 105 207 98"/><circle cx="93" cy="98" r="2.2" fill="${bOmbros.stroke}" opacity="${bOmbros.opacity}"/><circle cx="207" cy="98" r="2.2" fill="${bOmbros.stroke}" opacity="${bOmbros.opacity}"/></g>
        <g ${bTopo.filter}><path stroke="${bTopo.stroke}" stroke-width="${bTopo.width}" opacity="${bTopo.opacity}" fill="none" d="M108 124 Q150 133 192 124"/><circle cx="108" cy="124" r="2.2" fill="${bTopo.stroke}" opacity="${bTopo.opacity}"/><circle cx="192" cy="124" r="2.2" fill="${bTopo.stroke}" opacity="${bTopo.opacity}"/></g>
        <g ${bCintura.filter}><path stroke="${bCintura.stroke}" stroke-width="${bCintura.width}" opacity="${bCintura.opacity}" fill="none" stroke-dasharray="4 3" d="M117 164 Q150 171 183 164"/><circle cx="117" cy="164" r="2.2" fill="${bCintura.stroke}" opacity="${bCintura.opacity}"/><circle cx="183" cy="164" r="2.2" fill="${bCintura.stroke}" opacity="${bCintura.opacity}"/></g>
        <g ${bPulso.filter}><ellipse cx="78" cy="215" rx="8" ry="5" stroke="${bPulso.stroke}" stroke-width="${bPulso.width}" opacity="${bPulso.opacity}" fill="none"/></g>
        <g ${bQuadril.filter}><path stroke="${bQuadril.stroke}" stroke-width="${bQuadril.width}" opacity="${bQuadril.opacity}" fill="none" stroke-dasharray="4 3" d="M114 208 Q150 216 186 208"/><circle cx="114" cy="208" r="2.2" fill="${bQuadril.stroke}" opacity="${bQuadril.opacity}"/><circle cx="186" cy="208" r="2.2" fill="${bQuadril.stroke}" opacity="${bQuadril.opacity}"/></g>
        <g ${bCalcado.filter}><path stroke="${bCalcado.stroke}" stroke-width="${bCalcado.width}" opacity="${bCalcado.opacity}" fill="none" d="M129 390 Q137 395 144 390 M156 390 Q163 395 171 390"/></g>
      </svg>
    `;
  }

  function getPinSummary(pinKey, m) {
    const val = (v, suffix = "") => (v !== null && v !== undefined && String(v).trim() !== "" ? `${v}${suffix}` : "—");
    const isEla = m.id === "ela";
    const map = {
      ombros: {
        title: "Ombros",
        focusId: "med-shoulder-cm",
        lines: [
          `Ombros: ${val(m.shoulder_cm, " cm")}`,
          `Altura: ${val(m.height_cm, " cm")}`
        ]
      },
      topo: {
        title: isEla ? "Busto" : "Tórax / Peito",
        focusId: "med-bust-cm",
        lines: [`${isEla ? "Busto" : "Tórax / Peito"}: ${val(m.bust_chest_cm, " cm")}`]
      },
      cintura: {
        title: "Cintura",
        focusId: "med-waist-cm",
        lines: [`Cintura: ${val(m.waist_cm, " cm")}`]
      },
      pulso: {
        title: "Pulso",
        focusId: "med-wrist-cm",
        lines: [`Pulso: ${val(m.wrist_cm, " cm")}`]
      },
      quadril: {
        title: "Quadril",
        focusId: "med-hip-cm",
        lines: [`Quadril: ${val(m.hip_cm, " cm")}`]
      },
      calcado: {
        title: "Pé & Altura",
        focusId: "med-foot-cm",
        lines: [
          `Pé: ${val(m.foot_cm, " cm")}`,
          `Altura: ${val(m.height_cm, " cm")}`
        ]
      }
    };
    return map[pinKey] || map.topo;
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

    const svgWrap = $("mannequin-svg-wrap");
    if (svgWrap) svgWrap.innerHTML = buildMannequinSvg(state.activeMeasureTab, state.activePin);

    const dynamicLabels = {
      ombros: m.shoulder_cm ? `Ombros · ${m.shoulder_cm}cm` : "Ombros · —",
      topo: m.bust_chest_cm
        ? `${isEla ? "Busto" : "Tórax"} · ${m.bust_chest_cm}cm`
        : `${isEla ? "Busto" : "Tórax"} · —`,
      cintura: m.waist_cm ? `Cintura · ${m.waist_cm}cm` : "Cintura · —",
      pulso: m.wrist_cm ? `Pulso · ${m.wrist_cm}cm` : "Pulso · —",
      quadril: m.hip_cm ? `Quadril · ${m.hip_cm}cm` : "Quadril · —",
      calcado: m.foot_cm ? `Pé · ${m.foot_cm}cm` : "Pé · —"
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
      $("btn-edit-pin-area")?.addEventListener("click", () => openMeasureModal(info.focusId));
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

  function openMeasureModal(focusId = "") {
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

    if (typeof focusId === "string" && focusId) {
      const target = $(focusId);
      if (target) {
        setTimeout(() => {
          target.scrollIntoView({ block: "center", behavior: "smooth" });
          target.focus();
        }, 60);
      }
    }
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

  let azCameraStream = null;
  let azCameraFacing = "environment";

  function isMobileDevice() {
    return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || "");
  }

  function stopAzCamera() {
    if (azCameraStream) {
      azCameraStream.getTracks().forEach((t) => {
        try { t.stop(); } catch (_) {}
      });
      azCameraStream = null;
    }
    const video = $("az-camera-video");
    if (video) video.srcObject = null;
    const box = $("az-camera-box");
    if (box) box.style.display = "none";
  }

  async function handleAzSelectedFile(file) {
    if (!file) return;
    stopAzCamera();
    try {
      const compressed = await compressImageFile(file, 1080, 0.82);
      state.pendingAzBlob = compressed;
      state.removeAzPhotoFlag = false;
      const preview = $("az-photo-preview");
      if (preview) {
        preview.src = URL.createObjectURL(compressed);
        preview.style.display = "block";
      }
      const removeBtn = $("az-remove-photo-btn");
      if (removeBtn) removeBtn.style.display = "inline-flex";
    } catch (err) {
      showLiveBanner(err?.message || "Erro ao processar foto.", false);
    }
  }

  async function startAzCamera(facingMode = azCameraFacing) {
    if (isMobileDevice()) {
      $("az-camera-input")?.click();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      showLiveBanner("Câmera indisponível — selecionando arquivo...", false);
      $("az-camera-input")?.click();
      return;
    }
    stopAzCamera();
    try {
      let stream = null;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: facingMode }, width: { ideal: 1280 } },
          audio: false
        });
      } catch (_) {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }
      azCameraStream = stream;
      const video = $("az-camera-video");
      const box = $("az-camera-box");
      if (video) {
        video.srcObject = stream;
        await video.play().catch(() => {});
      }
      if (box) box.style.display = "block";
    } catch (_) {
      showLiveBanner("Câmera indisponível — selecionando arquivo...", false);
      $("az-camera-input")?.click();
    }
  }

  function captureAzCameraFrame() {
    const video = $("az-camera-video");
    if (!video || !video.videoWidth || !video.videoHeight) {
      showLiveBanner("Aguarde a câmera carregar para capturar.", false);
      return;
    }
    let w = video.videoWidth;
    let h = video.videoHeight;
    const maxDim = 1080;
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
    ctx.drawImage(video, 0, 0, w, h);
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          showLiveBanner("Não foi possível capturar a foto.", false);
          return;
        }
        state.pendingAzBlob = blob;
        state.removeAzPhotoFlag = false;
        const preview = $("az-photo-preview");
        if (preview) {
          preview.src = URL.createObjectURL(blob);
          preview.style.display = "block";
        }
        const removeBtn = $("az-remove-photo-btn");
        if (removeBtn) removeBtn.style.display = "inline-flex";
        stopAzCamera();
        showLiveBanner("📸 Foto capturada!", false);
      },
      "image/jpeg",
      0.82
    );
  }

  async function openAzModal(gift) {
    stopAzCamera();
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
    const camIn = $("az-camera-input");
    if (camIn) camIn.value = "";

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
      refreshPushUI();
      $("account-modal").classList.add("open");
    });

    $("btn-push-enable")?.addEventListener("click", enablePushNotifications);
    $("btn-push-test")?.addEventListener("click", handleTestPush);
    $("btn-profile-push-test")?.addEventListener("click", handleTestPush);
    $("btn-profile-push-toggle")?.addEventListener("click", async () => {
      const info = await getPushSupportState();
      if (info.subscribed) {
        await disablePushNotifications();
      } else {
        await enablePushNotifications();
      }
    });

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.addEventListener("message", (event) => {
        if (event.data?.type === "OPEN_SAUDADE") {
          openSaudadeSheet();
          loadPingsOnly();
        }
      });
    }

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

    // 4. Saudade Studio (Hold-to-Send Heartbeat Meter, Reply, Presets & Custom)
    $("saudade-fab")?.addEventListener("click", openSaudadeSheet);
    $("saudade-close-btn")?.addEventListener("click", () => $("saudade-sheet").classList.remove("open"));

    $("btn-reply-ping")?.addEventListener("click", async () => {
      await triggerSendPing("saudade", "Também tô com saudade de você ♥");
    });

    // Hold-to-send heart intensity meter
    const holdBtn = $("btn-saudade-hold");
    const holdRing = $("hold-ring-progress");
    const holdLabel = $("hold-meter-label");
    if (holdBtn && holdRing && holdLabel) {
      const CIRC = 276.46;
      const MAX_HOLD_MS = 1800;
      let holdStart = 0;
      let holdRaf = 0;
      let holdActive = false;

      const finishHold = async () => {
        if (!holdActive) return;
        holdActive = false;
        cancelAnimationFrame(holdRaf);
        const heldMs = performance.now() - holdStart;
        holdBtn.classList.remove("charging");
        holdRing.style.strokeDashoffset = String(CIRC);
        holdLabel.textContent = "Toque ou segure ♥";

        const ratio = Math.min(1, heldMs / MAX_HOLD_MS);
        let msg = "Tô com saudade de você ♥";
        let kind = "saudade";
        if (ratio >= 0.72) {
          msg = "Saudade absurda de você ♥♥♥";
          kind = "forte";
        } else if (ratio >= 0.32) {
          msg = "Saudade bem apertada ♥♥";
          kind = "forte";
        } else if (heldMs > 160) {
          msg = "Saudade leve passando por aqui ♥";
        }
        await triggerSendPing(kind, msg);
      };

      const stepHold = () => {
        if (!holdActive) return;
        const elapsed = performance.now() - holdStart;
        const pct = Math.min(1, elapsed / MAX_HOLD_MS);
        holdRing.style.strokeDashoffset = String(CIRC * (1 - pct));
        if (pct >= 0.72) {
          holdLabel.textContent = "Saudade absurda ♥♥♥";
        } else if (pct >= 0.32) {
          holdLabel.textContent = "Saudade apertada ♥♥";
        } else {
          holdLabel.textContent = "Saudade leve ♥";
        }
        if (pct < 1) {
          holdRaf = requestAnimationFrame(stepHold);
        }
      };

      holdBtn.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        holdActive = true;
        holdStart = performance.now();
        holdBtn.classList.add("charging");
        navigator.vibrate?.(15);
        holdRaf = requestAnimationFrame(stepHold);
      });
      holdBtn.addEventListener("pointerup", finishHold);
      holdBtn.addEventListener("pointercancel", finishHold);
      holdBtn.addEventListener("pointerleave", () => {
        if (holdActive) finishHold();
      });
    }

    document.querySelectorAll("[data-ping-kind]").forEach((btn) => {
      btn.addEventListener("click", () => triggerSendPing(btn.dataset.pingKind));
    });

    const customInput = $("saudade-custom-input");
    const charCounter = $("saudade-char-count");
    customInput?.addEventListener("input", () => {
      if (charCounter) charCounter.textContent = `${customInput.value.length}/140`;
    });

    $("saudade-custom-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const val = customInput.value.trim();
      if (!val) return;
      customInput.value = "";
      if (charCounter) charCounter.textContent = "0/140";
      await triggerSendPing("custom", val);
    });

    // 5. Encontros Events
    document.querySelectorAll("[data-agenda-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.agendaFilter = btn.dataset.agendaFilter;
        renderEncontrosTab();
      });
    });

    $("btn-agenda-expand")?.addEventListener("click", () => {
      state.agendaExpanded = !state.agendaExpanded;
      renderEncontrosTab();
    });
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

    $("btn-az-camera")?.addEventListener("click", () => startAzCamera(azCameraFacing));
    $("btn-az-gallery")?.addEventListener("click", () => {
      stopAzCamera();
      $("az-photo-input")?.click();
    });
    $("btn-az-snap")?.addEventListener("click", captureAzCameraFrame);
    $("btn-az-cam-flip")?.addEventListener("click", () => {
      azCameraFacing = azCameraFacing === "environment" ? "user" : "environment";
      startAzCamera(azCameraFacing);
    });
    $("btn-az-cam-cancel")?.addEventListener("click", stopAzCamera);

    $("az-photo-input")?.addEventListener("change", (e) => handleAzSelectedFile(e.target.files?.[0]));
    $("az-camera-input")?.addEventListener("change", (e) => handleAzSelectedFile(e.target.files?.[0]));

    $("az-remove-photo-btn")?.addEventListener("click", () => {
      stopAzCamera();
      state.pendingAzBlob = null;
      state.removeAzPhotoFlag = true;
      $("az-photo-input").value = "";
      const camIn = $("az-camera-input");
      if (camIn) camIn.value = "";
      $("az-photo-preview").style.display = "none";
      $("az-photo-preview").src = "";
      $("az-remove-photo-btn").style.display = "none";
    });

    $("az-close-btn")?.addEventListener("click", () => {
      stopAzCamera();
      $("az-modal").classList.remove("open");
    });

    $("az-reset-letter-btn")?.addEventListener("click", async () => {
      stopAzCamera();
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
        stopAzCamera();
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
        if (e.target === m) {
          if (id === "az-modal") stopAzCamera();
          m.classList.remove("open");
        }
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
