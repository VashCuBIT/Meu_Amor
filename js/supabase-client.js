/* ==========================================================================
   Meu Amor · Supabase Client & CoupleAPI (with local ?demo=1 preview mode)
   ========================================================================== */
(() => {
  const cfg = window.MEU_AMOR_CONFIG || {};
  const params = new URLSearchParams(window.location.search);
  const isLocalhost =
    window.location.hostname === "localhost" ||
    window.location.hostname === "127.0.0.1";
  const isLocalDemo = isLocalhost && params.get("demo") === "1";

  let sb = null;
  if (!isLocalDemo && window.supabase && cfg.supabaseUrl && cfg.supabaseKey) {
    sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true
      }
    });
  }

  const DEMO_STORAGE_KEY = "meu_amor_demo_db_v3";
  const demoListeners = new Set();

  function buildInitialDemoDb() {
    const letters = [];
    for (const ownerKey of ["ele", "ela"]) {
      for (let c = 65; c <= 90; c++) {
        letters.push({
          owner_key: ownerKey,
          letter: String.fromCharCode(c),
          gift_name: "",
          given_by: ownerKey,
          given_date: null,
          memory_note: "",
          photo_path: null,
          is_completed: false,
          updated_at: new Date().toISOString()
        });
      }
    }
    const nextMonth = new Date(Date.now() + 18 * 86400000);
    const endNext = new Date(Date.now() + 21 * 86400000);
    const isoDate = (d) => d.toISOString().slice(0, 10);
    const meetupId = "demo-meetup-1";
    return {
      member: {
        user_id: "demo-user-ele",
        partner_key: "ele",
        display_name: "Ele"
      },
      measurements: [
        {
          id: "ela",
          display_name: "Ela",
          top_size: "P / 38",
          jacket_size: "P",
          shorts_size: "36",
          bottom_size: "36",
          dress_or_shirt_size: "P",
          shoe_size: "36",
          flipflop_size: "37/38",
          shoe_notes: "Tênis 36, salto 35/36",
          ring_size: "14",
          height_cm: 162,
          shoulder_cm: 38,
          bust_chest_cm: 86,
          waist_cm: 66,
          hip_cm: 94,
          wrist_cm: 15.0,
          foot_cm: 23.5,
          avatar_path: null,
          updated_at: new Date().toISOString()
        },
        {
          id: "ele",
          display_name: "Ele",
          top_size: "M",
          jacket_size: "M",
          bottom_size: "40",
          dress_or_shirt_size: "M",
          shoe_size: "41",
          shoe_notes: "Tênis 41 confortável",
          ring_size: "19",
          height_cm: 176,
          shoulder_cm: 45,
          bust_chest_cm: 96,
          waist_cm: 80,
          hip_cm: 96,
          wrist_cm: 17.5,
          foot_cm: 26.5,
          avatar_path: null,
          updated_at: new Date().toISOString()
        }
      ],
      meetups: [
        {
          id: meetupId,
          title: "Nosso próximo reencontro ♥",
          start_date: isoDate(nextMonth),
          end_date: isoDate(endNext),
          city: "Nossa cidade",
          traveler: "ele",
          notes: "Contando os segundos pra esse abraço!",
          is_completed: false,
          created_at: new Date().toISOString()
        },
        {
          id: "demo-meetup-2",
          title: "Fim de semana na serra",
          start_date: isoDate(new Date(Date.now() + 38 * 86400000)),
          end_date: isoDate(new Date(Date.now() + 40 * 86400000)),
          city: "Campos",
          traveler: "nos",
          notes: "",
          is_completed: false,
          created_at: new Date().toISOString()
        },
        {
          id: "demo-meetup-3",
          title: "Feriado juntos",
          start_date: isoDate(new Date(Date.now() + 62 * 86400000)),
          end_date: null,
          city: "Casa",
          traveler: "ela",
          notes: "",
          is_completed: false,
          created_at: new Date().toISOString()
        },
        {
          id: "demo-meetup-4",
          title: "Show ao vivo",
          start_date: isoDate(new Date(Date.now() + 88 * 86400000)),
          end_date: null,
          city: "São Paulo",
          traveler: "ele",
          notes: "",
          is_completed: false,
          created_at: new Date().toISOString()
        },
        {
          id: "demo-meetup-5",
          title: "Aniversário de namoro",
          start_date: isoDate(new Date(Date.now() + 120 * 86400000)),
          end_date: null,
          city: "Praia",
          traveler: "nos",
          notes: "",
          is_completed: false,
          created_at: new Date().toISOString()
        }
      ],
      meetup_items: [
        { id: "i1", meetup_id: meetupId, category: "plano", text: "Jantar romântico ouvindo Pupila", done: false, created_at: new Date().toISOString() },
        { id: "i2", meetup_id: meetupId, category: "plano", text: "Tirar fotos novas pro nosso mural", done: false, created_at: new Date().toISOString() },
        { id: "i3", meetup_id: meetupId, category: "mala", text: "Carregador + perfume favorito", done: true, created_at: new Date().toISOString() },
        { id: "i4", meetup_id: meetupId, category: "mala", text: "Presente surpresa escondido na mala", done: false, created_at: new Date().toISOString() }
      ],
      az_gifts: letters,
      demo_photos: {},
      affection_pings: [
        {
          id: "p2",
          sender_key: "ela",
          kind: "saudade",
          message: "Tô com saudade de você hoje ♥",
          created_at: new Date(Date.now() - 900 * 1000).toISOString()
        },
        {
          id: "p1",
          sender_key: "ele",
          kind: "te_amo",
          message: "Te amo muito! 💗",
          created_at: new Date(Date.now() - 3600 * 1000).toISOString()
        }
      ]
    };
  }

  function loadDemoDb() {
    try {
      const raw = localStorage.getItem(DEMO_STORAGE_KEY);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    const fresh = buildInitialDemoDb();
    saveDemoDb(fresh);
    return fresh;
  }

  function saveDemoDb(db) {
    try {
      localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(db));
    } catch (_) {}
  }

  function emitDemo(table, payload) {
    for (const cb of demoListeners) {
      try {
        cb(table, payload);
      } catch (_) {}
    }
  }

  // Signed URL memory cache (45 minutes)
  const signedUrlCache = new Map();
  const SIGNED_TTL_MS = 45 * 60 * 1000;

  async function currentUid() {
    if (isLocalDemo) return "demo-user-ele";
    if (!sb) return null;
    const { data } = await sb.auth.getUser();
    return data?.user?.id || null;
  }

  const CoupleAPI = {
    isDemoMode: () => isLocalDemo,
    isConfigured: () => isLocalDemo || Boolean(sb),
    getVapidPublicKey: () => cfg.vapidPublicKey || "",
    getDemoPushEnabled: () => Boolean(isLocalDemo && loadDemoDb().demo_push_enabled),

    async getSession() {
      if (isLocalDemo) {
        return {
          user: { id: "demo-user-ele", email: "demo@meuamor.local" }
        };
      }
      if (!sb) return null;
      const { data, error } = await sb.auth.getSession();
      if (error) throw error;
      return data.session;
    },

    async signIn(email, password) {
      if (isLocalDemo) {
        return { user: { id: "demo-user-ele", email } };
      }
      if (!sb) throw new Error("Supabase não configurado.");
      const { data, error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw error;
      return data.session;
    },

    async signOut() {
      if (isLocalDemo) return;
      if (!sb) return;
      await sb.auth.signOut();
    },

    onAuthStateChange(callback) {
      if (isLocalDemo || !sb) return () => {};
      const { data } = sb.auth.onAuthStateChange((event, session) => {
        callback(event, session);
      });
      return () => data.subscription.unsubscribe();
    },

    async getMyMember() {
      if (isLocalDemo) return loadDemoDb().member;
      const uid = await currentUid();
      if (!uid) return null;
      const { data, error } = await sb
        .from("couple_members")
        .select("user_id, partner_key, display_name, created_at")
        .eq("user_id", uid)
        .maybeSingle();
      if (error) throw error;
      return data;
    },

    async claimPartner(partnerKey, displayName) {
      const cleanName = (displayName || "").trim() || (partnerKey === "ela" ? "Ela" : "Ele");
      if (isLocalDemo) {
        const db = loadDemoDb();
        db.member = {
          user_id: "demo-user-" + partnerKey,
          partner_key: partnerKey,
          display_name: cleanName
        };
        const m = db.measurements.find((row) => row.id === partnerKey);
        if (m) m.display_name = cleanName;
        saveDemoDb(db);
        return db.member;
      }
      const uid = await currentUid();
      if (!uid) throw new Error("Sessão expirada.");
      const { data, error } = await sb
        .from("couple_members")
        .upsert(
          {
            user_id: uid,
            partner_key: partnerKey,
            display_name: cleanName
          },
          { onConflict: "user_id" }
        )
        .select()
        .single();
      if (error) throw error;
      await sb
        .from("couple_measurements")
        .upsert(
          { id: partnerKey, display_name: cleanName, updated_by: uid, updated_at: new Date().toISOString() },
          { onConflict: "id" }
        )
        .catch(() => {});
      return data;
    },

    async updateMyProfile(partnerKey, { displayName, avatarPath } = {}) {
      const cleanName = (displayName || "").trim() || (partnerKey === "ela" ? "Ela" : "Ele");
      if (isLocalDemo) {
        const db = loadDemoDb();
        db.member = { ...db.member, display_name: cleanName };
        const m = db.measurements.find((row) => row.id === partnerKey);
        if (m) {
          m.display_name = cleanName;
          if (avatarPath !== undefined) m.avatar_path = avatarPath;
          m.updated_at = new Date().toISOString();
        }
        saveDemoDb(db);
        emitDemo("couple_measurements", m);
        return db.member;
      }
      const uid = await currentUid();
      if (!uid) throw new Error("Sessão expirada.");
      const { data, error } = await sb
        .from("couple_members")
        .update({ display_name: cleanName })
        .eq("user_id", uid)
        .select()
        .single();
      if (error) throw error;

      const patch = {
        id: partnerKey,
        display_name: cleanName,
        updated_by: uid,
        updated_at: new Date().toISOString()
      };
      if (avatarPath !== undefined) patch.avatar_path = avatarPath;
      const { error: mErr } = await sb
        .from("couple_measurements")
        .upsert(patch, { onConflict: "id" });
      if (mErr) throw mErr;
      return data;
    },

    async uploadAvatarPhoto(partnerKey, blob) {
      if (isLocalDemo) {
        const dataUrl = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });
        const db = loadDemoDb();
        const path = `demo/avatars/${partnerKey}-${Date.now()}.jpg`;
        db.demo_photos[path] = dataUrl;
        saveDemoDb(db);
        return path;
      }
      const path = `avatars/${partnerKey}-${Date.now()}.jpg`;
      const { error } = await sb.storage
        .from("couple-media")
        .upload(path, blob, {
          contentType: "image/jpeg",
          upsert: true
        });
      if (error) throw error;
      return path;
    },

    async updatePassword(newPassword) {
      if (isLocalDemo) return;
      if (!sb) throw new Error("Supabase não configurado.");
      const { error } = await sb.auth.updateUser({ password: newPassword });
      if (error) throw error;
    },

    async resetPassword(email) {
      if (isLocalDemo) return;
      if (!sb) throw new Error("Supabase não configurado.");
      const redirectTo = `${window.location.origin}${window.location.pathname}`;
      const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo });
      if (error) throw error;
    },

    async getMeasurements() {
      if (isLocalDemo) return loadDemoDb().measurements;
      const { data, error } = await sb
        .from("couple_measurements")
        .select("*")
        .order("id", { ascending: true });
      if (error) throw error;
      return data || [];
    },

    async saveMeasurement(id, payload) {
      if (isLocalDemo) {
        const db = loadDemoDb();
        const idx = db.measurements.findIndex((m) => m.id === id);
        const updated = {
          ...(idx >= 0 ? db.measurements[idx] : { id }),
          ...payload,
          id,
          updated_at: new Date().toISOString()
        };
        if (idx >= 0) db.measurements[idx] = updated;
        else db.measurements.push(updated);
        saveDemoDb(db);
        emitDemo("couple_measurements", updated);
        return updated;
      }
      const uid = await currentUid();
      const row = {
        ...payload,
        id,
        updated_by: uid,
        updated_at: new Date().toISOString()
      };
      const { data, error } = await sb
        .from("couple_measurements")
        .upsert(row, { onConflict: "id" })
        .select()
        .single();
      if (error) throw error;
      return data;
    },

    async getMeetups() {
      if (isLocalDemo) {
        const db = loadDemoDb();
        return {
          meetups: [...db.meetups].sort((a, b) => a.start_date.localeCompare(b.start_date)),
          items: db.meetup_items
        };
      }
      const [mRes, iRes] = await Promise.all([
        sb.from("meetups").select("*").order("start_date", { ascending: true }),
        sb.from("meetup_items").select("*").order("created_at", { ascending: true })
      ]);
      if (mRes.error) throw mRes.error;
      if (iRes.error) throw iRes.error;
      return { meetups: mRes.data || [], items: iRes.data || [] };
    },

    async upsertMeetup(payload) {
      if (isLocalDemo) {
        const db = loadDemoDb();
        let saved;
        if (payload.id) {
          const idx = db.meetups.findIndex((m) => m.id === payload.id);
          if (idx >= 0) {
            db.meetups[idx] = { ...db.meetups[idx], ...payload, updated_at: new Date().toISOString() };
            saved = db.meetups[idx];
          }
        }
        if (!saved) {
          saved = {
            ...payload,
            id: "demo-meetup-" + Date.now(),
            is_completed: Boolean(payload.is_completed),
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
          };
          db.meetups.push(saved);
        }
        saveDemoDb(db);
        emitDemo("meetups", saved);
        return saved;
      }
      const uid = await currentUid();
      if (payload.id) {
        const { id, ...rest } = payload;
        const { data, error } = await sb
          .from("meetups")
          .update({ ...rest, updated_at: new Date().toISOString() })
          .eq("id", id)
          .select()
          .single();
        if (error) throw error;
        return data;
      }
      const { data, error } = await sb
        .from("meetups")
        .insert({ ...payload, created_by: uid })
        .select()
        .single();
      if (error) throw error;
      return data;
    },

    async deleteMeetup(id) {
      if (isLocalDemo) {
        const db = loadDemoDb();
        db.meetups = db.meetups.filter((m) => m.id !== id);
        db.meetup_items = db.meetup_items.filter((i) => i.meetup_id !== id);
        saveDemoDb(db);
        emitDemo("meetups", { deleted: id });
        return;
      }
      const { error } = await sb.from("meetups").delete().eq("id", id);
      if (error) throw error;
    },

    async addMeetupItem(meetupId, category, text) {
      if (isLocalDemo) {
        const db = loadDemoDb();
        const item = {
          id: "demo-item-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6),
          meetup_id: meetupId,
          category,
          text,
          done: false,
          created_at: new Date().toISOString()
        };
        db.meetup_items.push(item);
        saveDemoDb(db);
        emitDemo("meetup_items", item);
        return item;
      }
      const uid = await currentUid();
      const { data, error } = await sb
        .from("meetup_items")
        .insert({ meetup_id: meetupId, category, text, created_by: uid })
        .select()
        .single();
      if (error) throw error;
      return data;
    },

    async toggleMeetupItem(itemId, done) {
      if (isLocalDemo) {
        const db = loadDemoDb();
        const item = db.meetup_items.find((i) => i.id === itemId);
        if (item) item.done = done;
        saveDemoDb(db);
        emitDemo("meetup_items", item);
        return item;
      }
      const { data, error } = await sb
        .from("meetup_items")
        .update({ done })
        .eq("id", itemId)
        .select()
        .single();
      if (error) throw error;
      return data;
    },

    async deleteMeetupItem(itemId) {
      if (isLocalDemo) {
        const db = loadDemoDb();
        db.meetup_items = db.meetup_items.filter((i) => i.id !== itemId);
        saveDemoDb(db);
        emitDemo("meetup_items", { deleted: itemId });
        return;
      }
      const { error } = await sb.from("meetup_items").delete().eq("id", itemId);
      if (error) throw error;
    },

    async getAzGifts() {
      if (isLocalDemo) return loadDemoDb().az_gifts;
      const { data, error } = await sb
        .from("az_gifts")
        .select("*")
        .order("owner_key", { ascending: true })
        .order("letter", { ascending: true });
      if (error) throw error;
      return data || [];
    },

    async saveAzGift(ownerKey, letter, payload) {
      if (isLocalDemo) {
        const db = loadDemoDb();
        const idx = db.az_gifts.findIndex((g) => g.owner_key === ownerKey && g.letter === letter);
        const updated = {
          ...(idx >= 0 ? db.az_gifts[idx] : { owner_key: ownerKey, letter }),
          ...payload,
          owner_key: ownerKey,
          given_by: ownerKey,
          letter,
          updated_at: new Date().toISOString()
        };
        if (idx >= 0) db.az_gifts[idx] = updated;
        else db.az_gifts.push(updated);
        saveDemoDb(db);
        emitDemo("az_gifts", updated);
        return updated;
      }
      const uid = await currentUid();
      const { data, error } = await sb
        .from("az_gifts")
        .upsert(
          {
            ...payload,
            owner_key: ownerKey,
            given_by: ownerKey,
            letter,
            updated_by: uid,
            updated_at: new Date().toISOString()
          },
          { onConflict: "owner_key,letter" }
        )
        .select()
        .single();
      if (error) throw error;
      return data;
    },

    async uploadAzPhoto(ownerKey, letter, blob) {
      if (isLocalDemo) {
        const dataUrl = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });
        const db = loadDemoDb();
        const path = `demo/az/${ownerKey}-${letter}-${Date.now()}.jpg`;
        db.demo_photos[path] = dataUrl;
        saveDemoDb(db);
        return path;
      }
      const path = `az/${ownerKey}-${letter}-${Date.now()}.jpg`;
      const { error } = await sb.storage
        .from("couple-media")
        .upload(path, blob, {
          contentType: "image/jpeg",
          upsert: true
        });
      if (error) throw error;
      return path;
    },

    async removePhoto(path) {
      if (!path) return;
      signedUrlCache.delete(path);
      if (isLocalDemo) {
        const db = loadDemoDb();
        delete db.demo_photos[path];
        saveDemoDb(db);
        return;
      }
      await sb.storage.from("couple-media").remove([path]).catch(() => {});
    },

    async getSignedPhotoUrl(path) {
      if (!path) return "";
      if (isLocalDemo) {
        const db = loadDemoDb();
        return db.demo_photos[path] || "";
      }
      const cached = signedUrlCache.get(path);
      if (cached && cached.expiresAt > Date.now()) {
        return cached.url;
      }
      const { data, error } = await sb.storage
        .from("couple-media")
        .createSignedUrl(path, 3600);
      if (error || !data?.signedUrl) return "";
      signedUrlCache.set(path, {
        url: data.signedUrl,
        expiresAt: Date.now() + SIGNED_TTL_MS
      });
      return data.signedUrl;
    },

    async getAffectionPings(limit = 25) {
      if (isLocalDemo) {
        return loadDemoDb().affection_pings.slice(0, limit);
      }
      const { data, error } = await sb
        .from("affection_pings")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(limit);
      if (error) throw error;
      return data || [];
    },

    async sendAffectionPing(senderKey, kind, message) {
      if (isLocalDemo) {
        const db = loadDemoDb();
        const ping = {
          id: "demo-ping-" + Date.now(),
          sender_key: senderKey,
          sender_user_id: "demo-user-" + senderKey,
          kind,
          message,
          created_at: new Date().toISOString()
        };
        db.affection_pings.unshift(ping);
        db.affection_pings = db.affection_pings.slice(0, 50);
        saveDemoDb(db);
        emitDemo("affection_pings", ping);
        return ping;
      }
      const uid = await currentUid();
      const { data, error } = await sb
        .from("affection_pings")
        .insert({
          sender_key: senderKey,
          sender_user_id: uid,
          kind,
          message
        })
        .select()
        .single();
      if (error) throw error;
      CoupleAPI.notifySaudadePush(data.id).catch(() => {});
      return data;
    },

    async savePushSubscription(partnerKey, subJson) {
      if (isLocalDemo) {
        const db = loadDemoDb();
        db.demo_push_enabled = true;
        saveDemoDb(db);
        return { ok: true, demo: true };
      }
      if (!sb) throw new Error("Supabase não configurado.");
      const endpoint = subJson?.endpoint;
      const p256dh = subJson?.keys?.p256dh;
      const auth = subJson?.keys?.auth;
      if (!endpoint || !p256dh || !auth) {
        throw new Error("Assinatura push incompleta.");
      }
      const uid = await currentUid();
      if (!uid) throw new Error("Sessão expirada.");
      const { error } = await sb
        .from("push_subscriptions")
        .upsert(
          {
            user_id: uid,
            partner_key: partnerKey,
            endpoint,
            p256dh,
            auth,
            user_agent: (navigator.userAgent || "").slice(0, 220),
            updated_at: new Date().toISOString()
          },
          { onConflict: "endpoint" }
        );
      if (error) throw error;
      return { ok: true };
    },

    async deletePushSubscription(endpoint) {
      if (isLocalDemo) {
        const db = loadDemoDb();
        db.demo_push_enabled = false;
        saveDemoDb(db);
        return;
      }
      if (!sb || !endpoint) return;
      await sb.from("push_subscriptions").delete().eq("endpoint", endpoint);
    },

    async notifySaudadePush(pingId) {
      if (isLocalDemo) return { ok: true, demo: true };
      if (!sb || !pingId) return { ok: false };
      try {
        const { data, error } = await sb.functions.invoke("send-saudade-push", {
          body: { ping_id: pingId }
        });
        return { ok: !error && Boolean(data?.ok), data, error };
      } catch (err) {
        return { ok: false, error: err };
      }
    },

    async sendTestPush() {
      if (isLocalDemo) return { ok: true, demo: true, sent: 1 };
      if (!sb) return { ok: false };
      try {
        const { data, error } = await sb.functions.invoke("send-saudade-push", {
          body: { test: true }
        });
        return { ok: !error && Boolean(data?.ok), data, error };
      } catch (err) {
        return { ok: false, error: err };
      }
    },

    subscribeRealtime(handlers) {
      if (isLocalDemo) {
        const listener = (table, payload) => {
          if (table === "affection_pings" && handlers.onPing) handlers.onPing(payload);
          if ((table === "meetups" || table === "meetup_items") && handlers.onMeetupsChange) handlers.onMeetupsChange();
          if (table === "couple_measurements" && handlers.onMeasurementsChange) handlers.onMeasurementsChange();
          if (table === "az_gifts" && handlers.onAzChange) handlers.onAzChange();
        };
        demoListeners.add(listener);
        return () => demoListeners.delete(listener);
      }
      if (!sb) return () => {};
      const channel = sb
        .channel("couple-hub-realtime")
        .on(
          "postgres_changes",
          { event: "INSERT", schema: "public", table: "affection_pings" },
          (payload) => handlers.onPing && handlers.onPing(payload.new)
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "meetups" },
          () => handlers.onMeetupsChange && handlers.onMeetupsChange()
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "meetup_items" },
          () => handlers.onMeetupsChange && handlers.onMeetupsChange()
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "couple_measurements" },
          () => handlers.onMeasurementsChange && handlers.onMeasurementsChange()
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "az_gifts" },
          () => handlers.onAzChange && handlers.onAzChange()
        )
        .subscribe();

      return () => {
        sb.removeChannel(channel);
      };
    }
  };

  window.CoupleAPI = CoupleAPI;
})();
