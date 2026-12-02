/*
 * TrackMyPet platform adapter.
 *
 * The same front end runs in two places:
 *  1. "claude" mode  – hosted as a Claude artifact. Data lives in the artifact
 *     database (claude.use("db")), photo matching uses Claude vision
 *     (claude.use("sample")), files are saved with claude.use("downloads").
 *  2. "server" mode  – deployed anywhere with server/server.js (Node). Data is
 *     served from a REST API, AI calls go to /api/ai (Anthropic API key on the
 *     server), and the server sends real e-mail / SMS through SendGrid / Twilio.
 *
 * Every view in app.js talks only to the `Platform` object below.
 */
(function () {
  const COLLECTIONS = ["pets", "posts", "notifications", "profiles", "tags"];

  function uid(prefix) {
    const a = new Uint8Array(9);
    (crypto.getRandomValues ? crypto.getRandomValues(a) : a.forEach((_, i) => (a[i] = Math.random() * 256)));
    return (prefix || "") + Array.from(a, (b) => "abcdefghijkmnpqrstuvwxyz23456789"[b % 32]).join("");
  }

  // Tolerant JSON reader for model replies.
  function parseJsonLoose(text) {
    if (text == null) throw new Error("empty");
    try { return JSON.parse(text); } catch (e) { /* continue */ }
    const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (fence) { try { return JSON.parse(fence[1]); } catch (e) { /* continue */ } }
    const s = Math.min(...["{", "["].map((c) => { const i = text.indexOf(c); return i < 0 ? Infinity : i; }));
    const e = Math.max(text.lastIndexOf("}"), text.lastIndexOf("]"));
    if (s !== Infinity && e > s) return JSON.parse(text.slice(s, e + 1));
    throw new Error("No JSON in reply");
  }

  async function dataUrlToJpegBlob(dataUrl, max = 900) {
    const img = new Image();
    img.decoding = "async";
    if (!/^data:/.test(dataUrl)) img.crossOrigin = "anonymous"; // photo links (/api/photo/…) — keeps the canvas readable
    img.src = dataUrl;
    await img.decode();
    const w = img.naturalWidth || 600, h = img.naturalHeight || 600;
    const k = Math.min(1, max / Math.max(w, h));
    const c = document.createElement("canvas");
    c.width = Math.round(w * k); c.height = Math.round(h * k);
    const g = c.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    return await new Promise((res) => c.toBlob(res, "image/jpeg", 0.85));
  }

  function blobToDataUrl(blob) {
    return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); });
  }

  // ---------------------------------------------------------------- claude mode
  function claudeAdapter(api) {
    const { db, user, sample, downloads } = api;
    let me = null;
    return {
      mode: "claude",
      async init() {
        const id = user ? await user.id() : null;
        let name = "";
        try { const p = user && (await user.me()); name = (p && p.name) || ""; } catch (e) { /* ignore */ }
        let canWrite = true;
        try { const c = user && (await user.can("data.write")); if (c === false) canWrite = false; } catch (e) { /* ignore */ }
        me = id;
        return { userId: id, platformName: name, canWrite: !!id && canWrite };
      },
      subscribe(coll, cb, onError) {
        let q = db.collection(coll);
        if (coll === "posts") q = q.orderBy("createdAt", "desc").limit(300);
        if (coll === "notifications") q = q.where("to", "==", me || "-");
        return q.onSnapshot(
          (snap) => cb(snap.docs.map((d) => Object.assign({ id: d.id }, d.data()))),
          (e) => onError && onError(e)
        );
      },
      async add(coll, data) { const ref = db.collection(coll).doc(uid()); await ref.set(data); return ref.id; },
      async set(coll, id, data) { await db.collection(coll).doc(id).set(data); },
      async update(coll, id, data) { await db.collection(coll).doc(id).update(data); },
      async remove(coll, id) { await db.collection(coll).doc(id).delete(); },
      ai: {
        available: !!sample,
        async imageSupport() {
          if (!sample) return 0;
          try { const l = await sample.limits(); return (l.images && l.images.maxCount) || 0; } catch (e) { return 0; }
        },
        async json(prompt, imageDataUrls) {
          const images = [];
          for (const u of imageDataUrls || []) images.push(await dataUrlToJpegBlob(u));
          const opts = { modelTier: "default" };
          if (images.length) opts.images = images;
          return await sample.json(prompt, opts);
        },
      },
      async download(filename, blob) {
        if (!downloads) throw new Error("Downloads are not available here");
        await downloads.save({ filename, data: blob });
      },
      sendsRealMessages: false,
    };
  }

  // ---------------------------------------------------------------- server mode
  function serverAdapter() {
    const API = ((window.TMP_CONFIG || {}).apiBase || "").replace(/\/$/, "");
    const listeners = {};
    const cache = {};
    let me = null;
    let token = "";
    try { token = localStorage.getItem("tmp_token") || ""; } catch (e) { /* ignore */ }
    async function req(method, url, body) {
      const r = await fetch(API + url, {
        method,
        headers: Object.assign({ "Content-Type": "application/json" }, token ? { Authorization: "Bearer " + token } : {}),
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!r.ok) {
        let msg = r.statusText; try { const j = await r.json(); msg = j.error || msg; } catch (e) { /* text */ }
        const err = new Error(msg); err.status = r.status; err.code = r.status === 401 ? "auth" : r.status === 429 ? "rate_limited" : "server";
        throw err;
      }
      return r.status === 204 ? null : (r.headers.get("content-type") || "").includes("json") ? r.json() : r.text();
    }
    function setToken(t) { token = t || ""; try { t ? localStorage.setItem("tmp_token", t) : localStorage.removeItem("tmp_token"); } catch (e) { /* ignore */ } }
    // Photo links come back as /api/photo/<id>; the phone app talks to a remote server, so prefix it.
    const absPhotos = (v) => !API ? v : typeof v === "string" ? (v.startsWith("/api/photo/") ? API + v : v)
      : Array.isArray(v) ? v.map(absPhotos) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, absPhotos(x)])) : v;
    /* Polling: the server answers "nothing new" (304, no body) when data hasn't changed, so checks are cheap.
       Every 15 s while the app is on screen; paused in the background (push notifications cover alerts);
       an immediate check when the app comes back. */
    const etags = {};
    async function poll(coll) {
      try {
        if (coll === "notifications" && !me) { const empty = "[]"; if (cache[coll] !== empty) { cache[coll] = empty; (listeners[coll] || []).forEach((cb) => cb([])); } return; }
        const headers = Object.assign({}, token ? { Authorization: "Bearer " + token } : {}, etags[coll] && cache[coll] ? { "If-None-Match": etags[coll] } : {});
        const r = await fetch(API + "/api/" + coll, { headers, cache: "no-store" });
        if (r.status === 304 || !r.ok) return;
        etags[coll] = r.headers.get("ETag") || "";
        const rows = absPhotos(await r.json());
        const sig = JSON.stringify(rows);
        if (sig !== cache[coll]) { cache[coll] = sig; (listeners[coll] || []).forEach((cb) => cb(rows)); }
      } catch (e) { /* offline – keep last data */ }
    }
    function refresh(coll) { cache[coll] = null; delete etags[coll]; return poll(coll); }
    const POLL_MS = 15000;
    setInterval(() => { if (!document.hidden) Object.keys(listeners).forEach(poll); }, POLL_MS);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) Object.keys(listeners).forEach(poll); });
    window.addEventListener("online", () => Object.keys(listeners).forEach(poll));
    return {
      mode: "server",
      async init() {
        let email = "", health = {};
        try { health = await req("GET", "/api/health"); } catch (e) { /* offline */ }
        if (token) {
          try { const m = await req("GET", "/api/auth/me"); me = m.uid; email = m.email; }
          catch (e) { if (e.status === 401) setToken(""); }
        }
        return { userId: me, email, platformName: "", canWrite: !!me, demoLogin: health.demoLogin || "", persistent: health.persistent !== false };
      },
      auth: {
        async login(email, password) { const r = await req("POST", "/api/auth/login", { email, password }); setToken(r.token); return r; },
        async signup(data) {
          let claimId = ""; try { claimId = localStorage.getItem("tmp_uid") || ""; } catch (e) { /* ignore */ }
          const r = await req("POST", "/api/auth/signup", Object.assign({ claimId }, data)); setToken(r.token);
          try { localStorage.removeItem("tmp_uid"); } catch (e) { /* ignore */ }
          return r;
        },
        async oauth(provider, idToken, extra) {
          let claimId = ""; try { claimId = localStorage.getItem("tmp_uid") || ""; } catch (e) { /* ignore */ }
          const r = await req("POST", "/api/auth/oauth", Object.assign({ provider, idToken, claimId }, extra || {})); setToken(r.token);
          try { localStorage.removeItem("tmp_uid"); } catch (e) { /* ignore */ }
          return r;
        },
        async logout() { try { await req("POST", "/api/auth/logout"); } catch (e) { /* ignore */ } setToken(""); },
        me: () => req("GET", "/api/auth/me"),
        forgot: (email) => req("POST", "/api/auth/forgot", { email }),
        async reset(token, password) { const r = await req("POST", "/api/auth/reset", { token, password }); setToken(r.token); return r; },
        verify: (token) => req("POST", "/api/auth/verify", { token }),
        resendVerify: () => req("POST", "/api/auth/resend-verify"),
      },
      pushSubscribe: (subscription) => req("POST", "/api/push", { subscription }),
      pushUnsubscribe: (subscription) => req("DELETE", "/api/push", { subscription }),
      tagStatus: (id) => req("GET", "/api/tags/" + encodeURIComponent(id) + "/status"),
      geocode: (q) => req("GET", "/api/geocode?q=" + encodeURIComponent(q)),
      report: (postId, reason, note) => req("POST", "/api/reports", { postId, reason, note }),
      feedback: (data) => req("POST", "/api/feedback", data),
      admin: {
        reports: () => req("GET", "/api/reports"),
        act: (postId, action) => req("POST", "/api/reports/" + encodeURIComponent(postId), { action }),
        feedback: () => req("GET", "/api/feedback"),
        backup: () => req("GET", "/api/admin/backup"),
        mailTest: () => req("POST", "/api/admin/mail-test"),
        stats: () => req("GET", "/api/admin/stats"),
        waitlist: () => req("GET", "/api/admin/waitlist"),
        tagBatch: (count, label) => req("POST", "/api/admin/tag-batch", { count, label }),
        tagBatches: () => req("GET", "/api/admin/tag-batches"),
        deleteTagBatch: (batch) => req("DELETE", "/api/admin/tag-batch?batch=" + encodeURIComponent(batch)),
        tagBatchCsv: (batch) => req("GET", "/api/admin/tag-batch?batch=" + encodeURIComponent(batch)),
        invite: (note) => req("POST", "/api/admin/invite", { note }),
        invites: () => req("GET", "/api/admin/invites"),
      },
      inviteStatus: (code) => req("GET", "/api/invites/" + encodeURIComponent(code)),
      guestNotify: async (data) => { await req("POST", "/api/notifications", data); },
      guestFound: async (data) => (await req("POST", "/api/guest-found", data)).id,
      tagKey: (id) => req("GET", "/api/tags/" + encodeURIComponent(id) + "/key"),
      subscribe(coll, cb) {
        (listeners[coll] = listeners[coll] || []).push(cb);
        poll(coll);
        return () => { listeners[coll] = listeners[coll].filter((f) => f !== cb); };
      },
      async add(coll, data) { const r = await req("POST", "/api/" + coll, data); refresh(coll); return r.id; },
      async set(coll, id, data) { await req("PUT", "/api/" + coll + "/" + encodeURIComponent(id), data); refresh(coll); },
      async update(coll, id, data) { await req("PATCH", "/api/" + coll + "/" + encodeURIComponent(id), data); refresh(coll); },
      async remove(coll, id) { await req("DELETE", "/api/" + coll + "/" + encodeURIComponent(id)); refresh(coll); },
      ai: {
        available: true,
        async imageSupport() { try { const r = await req("GET", "/api/ai/status"); return r.enabled ? 10 : 0; } catch (e) { return 0; } },
        async json(prompt, imageDataUrls) {
          const images = [];
          for (const u of imageDataUrls || []) images.push(await blobToDataUrl(await dataUrlToJpegBlob(u)));
          const r = await req("POST", "/api/ai", { prompt, images });
          return parseJsonLoose(r.text);
        },
      },
      async deleteAccount() { await req("DELETE", "/api/account"); },
      async download(filename, blob) {
        if (window.Native && Native.is && (await Native.saveFile(filename, blob))) return;
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob); a.download = filename;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      },
      sendsRealMessages: true,
    };
  }

  async function detect() {
    const inClaude = typeof window.claude === "object" && window.claude && typeof window.claude.use === "function";
    if (inClaude) {
      const [db, user, sample, downloads] = await Promise.all(
        ["db", "user", "sample", "downloads"].map((n) => window.claude.use(n).catch(() => null))
      );
      if (db) return claudeAdapter({ db, user, sample, downloads });
      return null; // signed out or not granted
    }
    return serverAdapter();
  }

  window.Platform = { detect, uid, COLLECTIONS, parseJsonLoose, dataUrlToJpegBlob };
})();
