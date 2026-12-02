/* TrackMyPet – application views. Talks to window.Platform only. */
{
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const now = () => Date.now();
const CFG = window.TMP_CONFIG || {};
const PREMIUM_LIVE = CFG.premiumLive === true; // PREMIUM_LIVE=1 on the server turns on sign-ups; until then Premium shows as "coming soon"
const FREE_PET_LIMIT = 3;
const MATCH_THRESHOLD = 90;
const PRICE = { monthly: 7.99, yearly: 79, tagMonthly: 29, idTag: 9.99 };

const S = {
  P: null, me: null, canWrite: false, platformName: "",
  pets: [], posts: [], notes: [], profiles: {}, tags: [],
  loaded: {}, filter: "all", scope: "near", q: "", aiImages: null,
};

/* ------------------------------------------------------------------ utils */
function timeAgo(t) {
  if (!t) return "";
  const s = Math.max(1, Math.round((now() - t) / 1000));
  if (s < 60) return "just now";
  const m = Math.round(s / 60); if (m < 60) return m + " min ago";
  const h = Math.round(m / 60); if (h < 24) return h + " h ago";
  const d = Math.round(h / 24); if (d < 8) return d + " d ago";
  return new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
const COLORS = ["#ff6b4a", "#00a3b4", "#7c5cff", "#ef476f", "#0096c7", "#f4a100", "#2563eb", "#22a06b"];
function colorFor(id) { let h = 0; for (const c of String(id || "")) h = (h * 31 + c.charCodeAt(0)) >>> 0; return COLORS[h % COLORS.length]; }
function initials(n) { return (String(n || "?").trim().split(/\s+/).map((w) => w[0]).join("").slice(0, 2) || "?").toUpperCase(); }
function avatar(id, name, size) { return `<span class="avatar" style="background:${colorFor(id)}${size ? `;width:${size}px;height:${size}px` : ""}">${esc(initials(name))}</span>`; }
function nameOf(id) { const p = S.profiles[id]; return (p && p.displayName) || "Neighbour"; }
function myProfile() { return S.profiles[S.me] || null; }
const PREMIUM_PERKS = [
  ["pin", "Live GPS location", "See where your pet is right now, on a map, from anywhere."],
  ["eye", "Safe-zone alerts", "Know the moment your pet leaves home or the yard."],
  ["flag", "Lost Mode", "Updates every 10 seconds and a live link to share with helpers."],
  ["chat", "Text & e-mail alerts for family", "Up to 3 family members get every alert too."],
  ["share", "Wider lost-pet alerts", "Your alert also reaches neighbouring areas."],
  ["heart", "Unlimited pets + Live Tag included", "The GPS Live Tag comes free with the yearly plan."],
];
function onWaitlist() { const p = myProfile(); return !!(p && p.premiumWaitlist); }
function waitlistButton(cls) {
  return onWaitlist() ? `<span class="btn ${cls || ""}" aria-disabled="true">${ico("heart")} You're on the list</span>` : `<button type="button" class="btn primary ${cls || ""}" data-waitlist>Tell me when it's ready</button>`;
}
function comingSoonTile() {
  return `<div class="card pad stack-sm soon ${PREMIUM_LIVE ? "" : "greyed"}">
    <div class="row between"><h3>Premium</h3><span class="tag soon-tag">Coming soon</span></div>
    <p class="small" style="margin:0">Everything that helps find a lost pet stays free. Premium adds:</p>
    <ul class="perks">${PREMIUM_PERKS.map(([i, t, d]) => `<li>${ico(i)}<span><b>${esc(t)}</b><small>${esc(d)}</small></span></li>`).join("")}</ul>
    ${waitlistButton("sm")}
  </div>`;
}
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-waitlist]"); if (!b) return;
  if (needAccount("Create a free account so we can tell you when Premium launches.")) return;
  b.disabled = true;
  const ok = await guard(() => S.P.update("profiles", S.me, { premiumWaitlist: now() }), "You're on the list. We'll e-mail you when Premium launches.");
  if (!ok) { b.disabled = false; return; }
  const me = myProfile(); if (me) me.premiumWaitlist = now();
  $$("[data-waitlist]").forEach((x) => (x.outerHTML = waitlistButton(x.classList.contains("sm") ? "sm" : "")));
});
function isPremium() { const p = myProfile(); return !!p && p.plan === "premium"; }
function petById(id) { return S.pets.find((p) => p.id === id); }
function myPets() { return S.pets.filter((p) => p.ownerId === S.me); }
function norm(s) { return String(s || "").trim().toLowerCase(); }
function sameArea(a, b) {
  if (!a || !b) return false;
  return (a.zip && b.zip && String(a.zip).trim() === String(b.zip).trim()) || (a.neighborhood && b.neighborhood && norm(a.neighborhood) === norm(b.neighborhood));
}
function petUrl(pet) {
  const base = CFG.publicUrl || location.href.split("#")[0];
  if (pet.tagId) return S.P.mode === "server" ? (CFG.publicUrl || location.origin).replace(/\/$/, "") + "/t/" + encodeURIComponent(pet.tagId) : base + "#scan-" + pet.tagId;
  return (S.P.mode === "server" && CFG.publicUrl ? CFG.publicUrl.replace(/\/$/, "") + "/" : base) + "#qr-" + pet.id;
}
const ICONS = {
  flag: '<path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  chat: '<path d="M21 12a8 8 0 01-11.6 7.1L4 20l1-4.6A8 8 0 1121 12z"/>',
  share: '<path d="M12 3v13M7 8l5-5 5 5"/><path d="M5 13v6a2 2 0 002 2h10a2 2 0 002-2v-6"/>',
  phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 005 5L15 13l5 2v4a2 2 0 01-2 2A16 16 0 013 6a2 2 0 012-2z"/>',
  text: '<path d="M4 5h16v11H8l-4 4z"/><path d="M8 10h8"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
  print: '<path d="M7 9V3h10v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M7 14h10v7H7z"/>',
  heart: '<path d="M12 20s-7-4.4-9-9a5 5 0 019-3 5 5 0 019 3c-2 4.6-9 9-9 9z"/>',
  pin: '<path d="M12 21s-7-6.2-7-11.5a7 7 0 0114 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a2 2 0 002 2h12a2 2 0 002-2v-3"/>',
  hand: '<path d="M7 11V6a1.5 1.5 0 013 0v4M10 10V4.5a1.5 1.5 0 013 0V10M13 10V5.5a1.5 1.5 0 013 0V12M16 9.5a1.5 1.5 0 013 0V14a7 7 0 01-7 7h-1a6 6 0 01-5-2.7L3.5 14a1.5 1.5 0 012.5-1.7L7 14"/>',
};
function ico(name, cls) { return `<svg class="ico ${cls || ""}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ""}</svg>`; }
function speciesIcon() { return `<svg viewBox="0 0 24 24" fill="currentColor"><ellipse cx="7" cy="9" rx="2" ry="2.6"/><ellipse cx="12" cy="6.8" rx="2" ry="2.6"/><ellipse cx="17" cy="9" rx="2" ry="2.6"/><path d="M12 11.5c-3.2 0-5.6 3-5.6 5.2 0 1.8 1.6 2.6 3 2.6 1.1 0 1.6-.6 2.6-.6s1.5.6 2.6.6c1.4 0 3-.8 3-2.6 0-2.2-2.4-5.2-5.6-5.2z"/></svg>`; }
function photoOrPh(src, cls = "", alt = "") {
  return src && /^(data:image\/|(?:https?:\/\/[^/]+)?\/api\/photo\/)/.test(src) ? `<img class="${cls}" src="${esc(src)}" alt="${esc(alt)}" loading="lazy">` : `<div class="ph ${cls}">${speciesIcon()}</div>`;
}
function telHref(p) { return "tel:" + String(p || "").replace(/[^\d+]/g, ""); }
function smsHref(p, body) { return "sms:" + String(p || "").replace(/[^\d+]/g, "") + (body ? "?&body=" + encodeURIComponent(body) : ""); }
function mailHref(e, subj, body) { return "mailto:" + encodeURIComponent(e || "") + "?subject=" + encodeURIComponent(subj || "") + "&body=" + encodeURIComponent(body || ""); }

let toastT;
function toast(msg) { const t = $("#toast"); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => (t.hidden = true), 3400); }

function openModal(title, html, onMount) {
  $("#modalTitle").textContent = title;
  $("#modalBody").innerHTML = html;
  $("#modal").hidden = false;
  if (onMount) onMount($("#modalBody"));
  const f = $("#modalBody input, #modalBody textarea, #modalBody select"); if (f) setTimeout(() => f.focus(), 30);
}
function closeModal() { $("#modal").hidden = true; $("#modalBody").innerHTML = ""; }
$("#modalClose").addEventListener("click", closeModal);
$("#modal").addEventListener("click", (e) => { if (e.target.id === "modal") closeModal(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("#modal").hidden) closeModal(); });

// Signed out (on our server): you can browse and report a found pet; everything else needs an account.
const isGuest = () => !!(S.P && S.P.auth && !S.me);
function needAccount(msg) {
  if (S.P && S.P.auth && !S.me) { openAuth("signup", msg || "Create a free account (or log in) to do that."); return true; }
  return false;
}
async function guard(fn, okMsg, opts) {
  if (!S.canWrite && !(opts && opts.guest && S.P.guestNotify)) {
    if (S.P.auth) { openAuth("signup", "Create a free account (or log in) to do that."); return false; }
    toast("You can view this page but not post. Ask the owner for Contributor access."); return false;
  }
  try { const r = await fn(); if (okMsg) toast(okMsg); return r === undefined ? true : r; }
  catch (e) {
    console.error(e);
    const c = e && e.code;
    if (c === "auth" && S.P.auth) { openAuth("login", "Please log in again."); return false; }
    toast(c === "quota_exceeded" ? "Storage is full — delete old posts or photos." : c === "invalid_argument" ? "That couldn't be saved (too large or not allowed)." : c === "rate_limited" ? "Too many requests — try again in a little while." : (e && e.message && e.status ? e.message : "Something went wrong — please try again."));
    return false;
  }
}

/* image compression → small JPEG data URL so a doc stays well under 256 KB */
function compressImage(file, max = 720, q = 0.72) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onerror = rej;
    r.onload = () => {
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
        res(c.toDataURL("image/jpeg", q));
      };
      img.onerror = rej; img.src = r.result;
    };
    r.readAsDataURL(file);
  });
}
function photoPicker(root, max, initial) {
  const list = (initial || []).slice();
  const box = $(".thumbs", root), drop = $(".drop", root);
  const input = $("input[data-in=lib]", root), cam = $("input[data-in=cam]", root);
  const draw = () => { box.innerHTML = list.map((u, i) => `<div class="t"><img src="${esc(u)}" alt="Photo ${i + 1}"><button type="button" data-i="${i}" aria-label="Remove photo">×</button></div>`).join(""); };
  box.addEventListener("click", (e) => { const b = e.target.closest("button[data-i]"); if (b) { list.splice(+b.dataset.i, 1); draw(); } });
  const addFiles = async (files) => {
    for (const f of Array.from(files || [])) {
      if (list.length >= max) { toast(`Up to ${max} photos`); break; }
      if (!/^image\//.test(f.type)) continue;
      try { list.push(await compressImage(f)); } catch (e) { toast("Couldn't read that image"); }
    }
    draw();
  };
  [input, cam].forEach((el) => el.addEventListener("change", () => { addFiles(el.files); el.value = ""; }));
  // "Take photo" opens the camera on phones; "Upload" opens the photo library / files.
  const pick = async (source) => {
    if (list.length >= max) { toast(`Up to ${max} photos`); return; }
    if (window.Native && Native.is) {
      const url = await Native.takePhoto(source);
      if (url) { try { const blob = await (await fetch(url)).blob(); await addFiles([new File([blob], "photo.jpg", { type: blob.type || "image/jpeg" })]); } catch (e) { toast("Couldn't read that photo"); } }
      return;
    }
    (source === "CAMERA" ? cam : input).click();
  };
  $("[data-cam]", root).addEventListener("click", (e) => { e.stopPropagation(); pick("CAMERA"); });
  $("[data-lib]", root).addEventListener("click", (e) => { e.stopPropagation(); pick("PHOTOS"); });
  drop.addEventListener("click", () => pick("PHOTOS"));
  drop.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); input.click(); } });
  drop.addEventListener("dragover", (e) => { e.preventDefault(); });
  drop.addEventListener("drop", (e) => { e.preventDefault(); addFiles(e.dataTransfer.files); });
  draw();
  return () => list.slice();
}
const pickerHtml = (label, hint) => `<div class="field photo-field"><span class="lbl">${esc(label)}</span><div class="drop">
  <div class="pickbtns"><button type="button" class="btn primary sm" data-cam>${ico("camera")} Take photo</button><button type="button" class="btn sm" data-lib>${ico("upload")} Upload photo</button></div>
  <div class="small muted">${esc(hint || "Clear, well-lit photos match best.")} <span class="desk-only">You can also drop images here.</span></div></div>
  <input type="file" accept="image/*" capture="environment" hidden data-in="cam"><input type="file" accept="image/*" multiple hidden data-in="lib"><div class="thumbs"></div></div>`;

function formData(form) { const o = {}; new FormData(form).forEach((v, k) => (o[k] = typeof v === "string" ? v.trim() : v)); $$("input[type=checkbox]", form).forEach((c) => (o[c.name] = c.checked)); return o; }

/* ------------------------------------------------------------------ AI matching */
async function aiImageSlots() {
  if (S.aiImages == null) { try { S.aiImages = await S.P.ai.imageSupport(); } catch (e) { S.aiImages = 0; } }
  return S.aiImages;
}
const DESCRIBE_PROMPT = `You are helping a lost-and-found pet service. Look at the photo of one animal.
Reply with ONLY a JSON object: {"species":"dog|cat|bird|rabbit|other","breed_guess":string,"colors":[string],"pattern":string,"size":"small|medium|large|unknown","coat":string,"distinctive":[string],"summary":string}.
"distinctive" lists individual identifying marks (patches, eye colour, ear shape, scars, collar). Keep "summary" under 25 words.`;

async function describePhoto(dataUrl) { return await S.P.ai.json(DESCRIBE_PROMPT, [dataUrl]); }

function textOverlapScore(desc, pet) {
  const words = (s) => norm(s).split(/[^a-z]+/).filter((w) => w.length > 2);
  const a = new Set(words([desc.breed_guess, (desc.colors || []).join(" "), desc.pattern, desc.coat, (desc.distinctive || []).join(" ")].join(" ")));
  const t = pet.traits || {};
  const b = words([pet.breed, pet.color, pet.markings, t.breed_guess, (t.colors || []).join(" "), t.pattern, (t.distinctive || []).join(" ")].join(" "));
  let hit = 0; b.forEach((w) => a.has(w) && hit++);
  return hit + (pet.status === "lost" ? 3 : 0);
}

/**
 * Compare one "query" photo against candidate photos with Claude vision.
 * candidates: [{key, photo, label}] → [{key, score, reason}]
 */
async function comparePhotos(queryPhoto, queryLabel, candidates) {
  const lines = candidates.map((c, i) => `Image ${i + 2}: candidate "${c.key}" — ${c.label}`).join("\n");
  const prompt = `You compare animal photos for a lost-and-found pet service. Image 1 is ${queryLabel}.
${lines}
For EACH candidate, estimate the probability (0-100) that it is the SAME individual animal as Image 1 — not merely the same breed.
Be strict: give 90 or more only when species, coat colours, pattern placement, markings and build all agree and nothing contradicts. Different pattern placement or a clearly different face means under 40. Ignore background, lighting and pose.
Reply with ONLY JSON: {"results":[{"key":string,"score":number,"reason":string (max 18 words)}]}`;
  const out = await S.P.ai.json(prompt, [queryPhoto, ...candidates.map((c) => c.photo)]);
  const rows = (out && out.results) || (Array.isArray(out) ? out : []);
  return rows.map((r) => ({ key: String(r.key), score: Math.max(0, Math.min(100, Math.round(Number(r.score) || 0))), reason: String(r.reason || "").slice(0, 160) }))
    .filter((r) => candidates.some((c) => c.key === r.key));
}

function attributeScore(found, pet) {
  let s = 0;
  if (norm(found.species) && norm(found.species) === norm(pet.species)) s += 40; else return 0;
  const fw = new Set(norm(found.description + " " + found.color).split(/[^a-z]+/).filter((w) => w.length > 2));
  const pw = norm([pet.color, pet.breed, pet.markings].join(" ")).split(/[^a-z]+/).filter((w) => w.length > 2);
  let hit = 0; pw.forEach((w) => fw.has(w) && hit++);
  s += Math.min(35, hit * 12);
  if (pet.status === "lost") s += 10;
  if (sameArea(found, pet)) s += 10;
  return Math.min(89, s); // never auto-alert without a photo comparison
}

/* ------------------------------------------------------------------ notifications */
async function notify(to, data) {
  if (!to) return;
  const doc = Object.assign({ to, from: S.me || "guest", read: false, createdAt: now() }, data);
  if (S.me && to === S.me) { delete doc.fromPhone; delete doc.fromEmail; } // testing with your own pet: nothing to show yourself
  if (!S.me && S.P.guestNotify) return S.P.guestNotify(doc);
  await S.P.add("notifications", doc);
}

function neighbourhoodAlerts() {
  const me = myProfile(); if (!me) return [];
  const since = me.alertsSeenAt || me.createdAt || 0;
  return S.posts.filter((p) => (p.type === "lost" || p.type === "found") && p.authorId !== S.me && p.status !== "reunited" && sameArea(p, me) && (p.createdAt || 0) > since);
}
function updateMenu() {
  const auth = !!S.P && !!S.P.auth, signedIn = !!S.me;
  $("#navLogin").hidden = !auth || signedIn;
  $("#navLogout").hidden = !auth || !signedIn;
  $("#loginTop").hidden = !auth || signedIn;
  $("#meAvatar").hidden = auth && !signedIn;
}
function updateBell() {
  updateMenu();
  const n = S.notes.filter((x) => !x.read).length + neighbourhoodAlerts().length;
  const b = $("#bell"); b.hidden = !n; b.textContent = n > 99 ? "99+" : String(n);
  const me = myProfile(), a = $("#meAvatar");
  a.textContent = initials(me ? me.displayName : S.platformName || "?");
  a.style.background = colorFor(S.me);
}

/* ------------------------------------------------------------------ routing */
const routes = {};
function route() {
  const h = (location.hash || "#feed").slice(1);
  const [name, ...rest] = h.split("-");
  const arg = rest.join("-");
  const r = routes[name] ? name : "feed";
  if (r !== "map") S.mapRefresh = null;
  $$("#nav a, #tabs a").forEach((a) => a.classList.toggle("on", a.dataset.r === r));
  try { routes[r](arg); } catch (e) { console.error(e); $("#view").innerHTML = `<div class="card pad">Something went wrong showing this page.</div>`; }
  renderRail();
  updateBell();
}
const STATIC_ROUTES = new Set(["found", "profile", "stats"]);
function currentRoute() { return (location.hash || "#feed").slice(1).split("-")[0]; }
function rerender() {
  const r = currentRoute();
  const modalOpen = !$("#modal").hidden && $("#modalBody").children.length;
  const scanReady = (r === "scan" || r === "qr") && $("#sm");
  if (r === "map" && S.mapRefresh && $("#bigmap")) { S.mapRefresh(); renderRail(); updateBell(); return; }
  if (modalOpen || STATIC_ROUTES.has(r) || scanReady) { renderRail(); updateBell(); return; }
  const draft = $("#compose") ? $("#compose").value : null, y = window.scrollY;
  const open = $$("details[open][id]").map((d) => d.id);
  route();
  if (draft && $("#compose")) $("#compose").value = draft;
  open.forEach((id) => { const d = document.getElementById(id); if (d) d.open = true; });
  window.scrollTo(0, y);
}
window.addEventListener("hashchange", () => { closeModal(); S.alertsCache = null; route(); if (currentRoute() !== "post") window.scrollTo(0, 0); });

/* one poster per pet: the newest open lost post wins */
function openLost() {
  const seen = new Set();
  const bl = blockedSet();
  return S.posts.filter((p) => p.type === "lost" && p.status !== "reunited" && !bl.has(p.authorId)).filter((p) => { const k = p.petId || p.id; if (seen.has(k)) return false; seen.add(k); return true; });
}
/* ------------------------------------------------------------------ rail */
function renderRail() {
  const me = myProfile();
  const near = openLost().filter((p) => (!me || sameArea(p, me) || S.scope === "all")).slice(0, 4);
  const reunited = S.posts.filter((p) => p.status === "reunited" || p.type === "reunited").length;
  $("#rail").innerHTML = `
  <div class="card pad stack-sm">
    <h3>Lost near ${esc((me && me.neighborhood) || "you")}</h3>
    ${near.length ? near.map((p) => { const pet = petById(p.petId) || {}; return `<a href="#post-${esc(p.id)}" class="row" style="text-decoration:none;color:inherit;flex-wrap:nowrap">${photoOrPh((pet.photos || [])[0] || p.photo, "", "").replace('class="', 'style="width:52px;height:52px;border-radius:10px;object-fit:cover;flex:none" class="')}<span><b>${esc(p.petName || pet.name || "Pet")}</b><br><span class="small muted">${esc(p.where || p.neighborhood || "")} · ${timeAgo(p.createdAt)}</span></span></a>`; }).join("") : `<p class="small muted">No open lost-pet alerts in your area.</p>`}
  </div>
  ${!PREMIUM_LIVE ? (["pet", "tags"].includes(currentRoute()) ? "" : comingSoonTile()) : `<div class="card pad stack-sm">
    <div class="row between"><h3>Your plan</h3>${isPremium() ? `<span class="tag premium">Premium</span>` : `<span class="tag general">Free</span>`}</div>
    <p class="small muted">${isPremium() ? "Live GPS tag, safe-zone alerts and lost mode are on." : "Add a live GPS collar tag and safe-zone alerts with Premium."}</p>
    ${isPremium() ? `<a class="btn sm" href="#tags">Open live tags</a>` : `<a class="btn primary sm" href="#plans">See Premium — $${PRICE.monthly}/mo</a>`}
  </div>`}
  <div class="card pad stack-sm">
    <h3>Community</h3>
    <div class="grid2"><div class="stat"><b>${S.pets.length}</b><span>pets registered</span></div><div class="stat"><b>${reunited}</b><span>reunited</span></div></div>
  </div>`;
}

/* ------------------------------------------------------------------ feed */
function visiblePosts() {
  const me = myProfile();
  const bl = blockedSet();
  let list = S.posts.filter((p) => !bl.has(p.authorId));
  if (S.scope === "near" && me && (me.zip || me.neighborhood)) list = list.filter((p) => sameArea(p, me) || p.authorId === S.me);
  if (S.filter !== "all") list = list.filter((p) => (S.filter === "reunited" ? p.status === "reunited" || p.type === "reunited" : p.type === S.filter));
  if (S.q) {
    const q = norm(S.q);
    list = list.filter((p) => { const pet = petById(p.petId) || {}; return norm([p.text, p.petName, p.where, p.neighborhood, p.zip, pet.breed, pet.color, pet.species, p.species].join(" ")).includes(q); });
  }
  return list;
}

function postCard(p) {
  const pet = petById(p.petId) || {};
  const photo = p.photo || (pet.photos || [])[0];
  const mine = p.authorId === S.me;
  const reunited = p.status === "reunited";
  const name = p.petName || pet.name || "";
  const species = norm(p.species || pet.species || "pet");
  const kind = reunited ? "reunited" : p.type;
  const flag = reunited ? `<span class="flag reunited">Home safe</span>`
    : p.type === "lost" ? `<span class="flag lost">Lost ${esc(species)}</span>`
    : p.type === "found" ? `<span class="flag found">Found ${esc(species)}</span>`
    : p.type === "sighting" ? `<span class="flag sighting">Sighting</span>` : "";
  const facts = [];
  if (p.type === "lost") {
    if (pet.breed || pet.color) facts.push(["Looks like", [pet.breed, pet.color].filter(Boolean).join(", ")]);
    if (pet.markings) facts.push(["Markings", pet.markings]);
    if (p.where) facts.push(["Last seen", p.where + (p.when ? ", " + p.when : "")]);
  } else if (p.type === "found" || p.type === "sighting") {
    if (p.where) facts.push([p.type === "found" ? "Found at" : "Seen at", p.where + (p.when ? ", " + p.when : "")]);
    if (p.description) facts.push(["Description", p.description]);
  }
  const blk = blockedSet(); const comments = (p.comments || []).filter((c) => !blk.has(c.by));
  const btn = (act, icon, label, extra) => `<button class="act ${extra || ""}" data-act="${act}" data-id="${esc(p.id)}">${ico(icon)}<span>${label}</span></button>`;
  const caption = name ? name : p.type === "found" ? `Do you know this ${esc(species)}?` : "";
  return `<article class="post kind-${esc(kind)}" id="post-${esc(p.id)}">
    ${p.hidden ? `<div class="banner warn small" style="margin:12px 12px 0">${mine ? "This post is hidden from neighbours while it's reviewed, because people reported it." : "Hidden from neighbours (reported). Only you and the author can see it."}</div>` : ""}
    <header class="head">${avatar(p.authorId, p.authorName || nameOf(p.authorId))}<div class="who"><b>${esc(p.authorName || nameOf(p.authorId))}</b><span class="small muted">${esc(p.neighborhood || "")} · ${timeAgo(p.createdAt)}${p.sample ? " · sample" : ""}</span></div>${!photo ? flag : ""}</header>
    ${photo ? `<div class="media">${photoOrPh(photo, "photo", name || "Pet photo")}${flag}${p.type === "lost" && p.reward && !reunited ? `<span class="reward">Reward ${esc(p.reward)}</span>` : ""}${caption ? `<div class="media-cap"><span class="disp">${esc(caption)}</span>${p.type === "lost" && p.where && !reunited ? `<span>${ico("pin")} ${esc(p.where)}</span>` : ""}</div>` : ""}</div>` : ""}
    <div class="body">
      ${!photo && name ? `<h3 class="disp">${esc(name)}</h3>` : ""}
      ${facts.length ? `<dl class="facts">${facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>` : ""}
      ${p.text ? `<p class="text">${esc(p.text)}</p>` : ""}
      ${p.matchSummary ? `<p class="small muted">${esc(p.matchSummary)}</p>` : ""}
    </div>
    ${isGuest() ? `<div class="bar"><a class="act strong" href="#login">${ico("hand")}<span>Log in to help, contact or share</span></a></div>` : `<div class="bar">
      ${p.type === "lost" && !reunited && !mine ? btn("saw", "eye", "I saw this pet", "strong") : ""}
      ${p.type === "found" && !reunited && !mine ? btn("mine", "hand", "This is my pet", "strong") : ""}
      ${(p.type === "lost" || p.type === "found") && !mine && !reunited ? btn("contact", "phone", "Contact") : ""}
      ${p.type === "lost" && mine && !reunited ? btn("flyer", "print", "Print flyer") + btn("reunite", "heart", "Mark reunited") : ""}
      ${p.type === "found" && mine && !reunited ? btn("reunite", "heart", "Owner found") : ""}
      ${btn("comment", "chat", "Comment" + (comments.length ? ` (${comments.length})` : ""))}
      ${btn("share", "share", "Share")}
      ${mine ? btn("delpost", "trash", "Delete", "end") : S.P && S.P.report && S.me && S.email ? btn("report", "flag", "Report", "end") : ""}
    </div>`}
    ${comments.length ? `<div class="comments">${comments.slice(-6).map((c) => `<div class="comment">${avatar(c.by, c.name)}<div class="bubble ${c.kind === "sighting" ? "sighting" : ""}"><b>${esc(c.name || "Neighbour")}</b> <span class="small muted">${timeAgo(c.at)}${c.kind === "sighting" ? " · sighting" : ""}</span><div>${esc(c.text)}</div>${c.where ? `<div class="small muted">${ico("pin")} ${esc(c.where)}</div>` : ""}${c.photo ? photoOrPh(c.photo, "", "Sighting photo").replace("<img ", '<img style="margin-top:6px;border-radius:10px;max-height:220px" ') : ""}</div></div>`).join("")}</div>` : ""}
  </article>`;
}

/* The lamppost board: missing pets as pinned posters. */
let boardPlayed = false;
function missingBoard() {
  const me = myProfile();
  let lost = openLost();
  const near = me ? lost.filter((p) => sameArea(p, me)) : [];
  const local = near.length ? near : lost;
  if (!local.length) return "";
  const tilt = [-1.6, 1.2, -0.6, 1.8, -1.2, 0.8];
  const play = !boardPlayed; boardPlayed = true;
  return `<section class="board ${play ? "play" : ""}" aria-label="Missing pets">
    <div class="board-head"><h2 class="disp">Missing ${near.length ? "near you" : "in the neighbourhood"}</h2><span class="small muted">${local.length} ${local.length === 1 ? "pet" : "pets"} · tap a poster to help</span></div>
    <div class="board-scroll">${local.slice(0, 12).map((p, i) => { const pet = petById(p.petId) || {}; const ph = (pet.photos || [])[0] || p.photo; return `<a class="poster" href="#post-${esc(p.id)}" style="--r:${tilt[i % tilt.length]}deg;--i:${i}">
      <span class="poster-band">LOST ${esc(norm(p.species || pet.species || "pet").toUpperCase())}</span>
      ${photoOrPh(ph, "poster-photo", p.petName || "Pet")}
      <span class="poster-name disp">${esc(p.petName || pet.name || "Unknown")}</span>
      <span class="poster-where">${esc(p.where || p.neighborhood || "")}</span>
      <span class="poster-when">${timeAgo(p.createdAt)}${p.reward ? ` · <b>Reward ${esc(p.reward)}</b>` : ""}</span>
    </a>`; }).join("")}</div>
  </section>`;
}

function guestHero() {
  const pics = S.pets.filter((p) => (p.photos || []).length).slice(0, 3);
  const reunited = S.posts.filter((p) => p.status === "reunited").length;
  return `<section class="welcome">
    <div class="welcome-copy">
      <h1 class="disp">Lost a pet? Your neighbours can help bring them home.</h1>
      <p>Alert everyone nearby in seconds, identify a found pet from a photo, and print a flyer with a QR code that reaches you straight away.</p>
      <div class="row"><a class="btn red lg" href="#lost">Report a lost pet</a><a class="btn primary lg" href="#found">I found a pet</a></div>
      <p class="small muted">Free for everyone. <a href="#signup">Create an account</a> to register your own pets${reunited ? `. ${reunited} reunited so far` : ""}.</p>
    </div>
    <div class="welcome-art" aria-hidden="true">${pics.map((p, i) => `<figure class="snap s${i}">${photoOrPh(p.photos[0], "", "")}<figcaption class="disp">${esc(p.name)}</figcaption></figure>`).join("")}</div>
  </section>`;
}

routes.feed = function () {
  const me = myProfile();
  const list = visiblePosts();
  const types = [["all", "All"], ["lost", "Lost"], ["found", "Found"], ["sighting", "Sightings"], ["reunited", "Reunited"], ["general", "Posts"]];
  $("#view").innerHTML = `<div class="stack">
    ${verifyBanner()}
    ${pushBanner()}
    ${S.P.auth && !S.me ? guestHero() : ""}
    ${S.filter === "all" && !S.q ? missingBoard() : ""}
    ${walkCard()}
    <div class="row ctarow"><a class="btn mapcta" href="#map">${ico("pin")} See lost &amp; found pets on the map</a>${isGuest() ? "" : `<button class="btn" id="inviteBtn">${ico("share")} Invite neighbours</button>`}</div>
    <div class="card pad stack-sm composer-card">
      <div class="composer">${avatar(S.me, me ? me.displayName : "?")}<textarea id="compose" rows="1" placeholder="Share a sighting or ask your neighbours…"></textarea></div>
      <div class="row between">
        <div class="row"><a class="btn sm red" href="#lost">Lost pet</a><a class="btn sm" href="#found">Found pet</a><button class="btn sm" id="sightBtn">${ico("eye")} Sighting</button></div>
        <button class="btn sm primary" id="postBtn">Post</button>
      </div>
    </div>
    <div class="row between">
      <div class="chips" role="tablist">${types.map(([k, l]) => `<button class="chip ${S.filter === k ? "on" : ""}" data-f="${k}">${l}</button>`).join("")}</div>
      <select class="in" id="scope" style="width:auto;min-height:36px;padding:4px 10px;font-size:14px" aria-label="Area"><option value="near" ${S.scope === "near" ? "selected" : ""}>${esc((me && me.neighborhood) || "My area")}</option><option value="all" ${S.scope === "all" ? "selected" : ""}>Everywhere</option></select>
    </div>
    ${S.P.auth && S.persistent === false ? `<div class="banner warn small"><b>Test server:</b> no database is connected yet, so accounts and posts are erased whenever the server restarts.</div>` : ""}
    ${S.P.auth && !S.me ? "" : !me ? `<div class="banner info">Set your neighbourhood and contact details so you get local alerts and owners can reach you. <a href="#profile">Set up profile</a></div>` : ""}
    ${S.loaded.posts && !S.posts.length && S.canWrite ? `<div class="card pad stack-sm"><h3>Empty neighbourhood</h3><p class="small muted" style="margin:0">Load a sample San Carlos neighbourhood (9 illustrated pets, lost and found posts, sightings) to try matching, flyers and alerts. You can delete the posts later.</p><button class="btn primary sm" id="seedBtn">Load sample neighbourhood</button></div>` : ""}
    ${list.length ? list.map(postCard).join("") : `<div class="card empty">${speciesIcon()}<p><b>${S.loaded.posts ? "All quiet nearby." : "Loading posts…"}</b><br>${S.loaded.posts ? "No lost or found pets match. Try Everywhere, or post a sighting." : ""}</p></div>`}
  </div>`;
  $$("[data-f]").forEach((b) => b.addEventListener("click", () => { S.filter = b.dataset.f; route(); }));
  $("#scope").addEventListener("change", (e) => { S.scope = e.target.value; route(); });
  $("#postBtn").addEventListener("click", () => composePost("general"));
  $("#sightBtn").addEventListener("click", () => composePost("sighting"));
  if ($("#seedBtn")) $("#seedBtn").onclick = loadSample;
  if ($("#inviteBtn")) $("#inviteBtn").onclick = inviteNeighbours;
  bindWalkCard();
};
async function loadSample() {
  const b = $("#seedBtn"); b.disabled = true; b.textContent = "Loading…";
  try {
    const seed = await (await fetch("seed.json")).json();
    for (const coll of ["profiles", "pets", "posts"]) for (const [id, doc] of Object.entries(seed[coll] || {})) await S.P.set(coll, id, doc);
    toast("Sample neighbourhood loaded — set your neighbourhood to Maple Heights to see local alerts");
  } catch (e) { console.error(e); toast("Couldn't load the sample data"); b.disabled = false; b.textContent = "Try again"; }
}
routes.post = function (id) { if (!visiblePosts().some((p) => p.id === id)) { S.filter = "all"; S.scope = "all"; S.q = ""; } routes.feed(); const el = document.getElementById("post-" + id); if (el) { el.scrollIntoView({ block: "start" }); el.style.outline = "3px solid var(--yellow)"; } };

function composePost(type) {
  if (needAccount("Create a free account (or log in) to post to your neighbourhood.")) return;
  const me = myProfile() || {};
  const text = ($("#compose") && $("#compose").value) || "";
  openModal(type === "sighting" ? "Report a sighting" : "New post", `<form id="pf" class="stack">
    ${type === "sighting" ? `<div class="banner info small">Saw an animal that looked lost? Post where and when — owners nearby are alerted.</div>
    <div class="grid2"><div class="field"><label class="lbl" for="sp">Species</label><select class="in" id="sp" name="species"><option>dog</option><option>cat</option><option>bird</option><option>rabbit</option><option>other</option></select></div>
    <div class="field"><label class="lbl" for="wh">Seen at</label><input class="in" id="wh" name="where" required placeholder="e.g. Oak St & 4th Ave"></div></div>
    <div class="field"><label class="lbl" for="wn">When</label><input class="in" id="wn" name="when" placeholder="e.g. Today, 7:40 am"></div>` : ""}
    ${type === "sighting" ? pinField("pf") : ""}
    <div class="field"><label class="lbl" for="tx">Message</label><textarea class="in" id="tx" name="text" required>${esc(text)}</textarea></div>
    ${pickerHtml("Photo (optional)")}
    <div class="grid2"><div class="field"><label class="lbl" for="nb">Neighbourhood</label><input class="in" id="nb" name="neighborhood" value="${esc(me.neighborhood || "")}"></div>
    <div class="field"><label class="lbl" for="zp">ZIP / postcode</label><input class="in" id="zp" name="zip" value="${esc(me.zip || "")}"></div></div>
    <button class="btn primary">Post to neighbourhood</button></form>`, (root) => {
    const photos = photoPicker($(".photo-field", root), 1);
    bindPin("pf");
    $("#pf").addEventListener("submit", async (e) => {
      e.preventDefault();
      const d = formData(e.target);
      const ok = await guard(() => S.P.add("posts", { ...coords(d), type, authorId: S.me, authorName: me.displayName || S.platformName || "Neighbour", text: d.text, species: d.species || "", where: d.where || "", when: d.when || "", neighborhood: d.neighborhood, zip: d.zip, photo: photos()[0] || "", comments: [], status: "open", createdAt: now() }), "Posted to your neighbourhood");
      if (ok) { closeModal(); if ($("#compose")) $("#compose").value = ""; }
    });
  });
}

function bindPostActions(root) {
  root.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-act]"); if (!b) return;
    const p = S.posts.find((x) => x.id === b.dataset.id); if (!p) return;
    const act = b.dataset.act;
    if (act === "saw") return sightingForm(p);
    if (act === "mine") return claimFound(p);
    if (act === "contact") return contactSheet(p);
    if (act === "comment") return commentForm(p);
    if (act === "flyer") { const pet = petById(p.petId); if (pet) return flyerFor(pet, p); }
    if (act === "share") return sharePost(p);
    if (act === "reunite") return reunite(p);
    if (act === "report") return reportForm(p);
    if (act === "delpost") return confirmBox("Delete this post?", "It will be removed from the Paw Feed.", "Delete", async () => { await guard(() => S.P.remove("posts", p.id), "Post deleted"); });
  });
}

function confirmBox(title, text, label, fn) {
  openModal(title, `<p>${esc(text)}</p><div class="row" style="justify-content:flex-end"><button class="btn" id="cNo">Cancel</button><button class="btn red" id="cYes">${esc(label)}</button></div>`, () => {
    $("#cNo").onclick = closeModal;
    $("#cYes").onclick = async () => { $("#cYes").disabled = true; await fn(); closeModal(); };
  });
}

/* ---------- Sharing: social networks, messages, and the big lost-pet sites ---------- */
function siteBase() {
  if (S.P.mode === "server") return (CFG.publicUrl || location.origin).replace(/\/$/, "") + "/";
  return CFG.publicUrl ? CFG.publicUrl.replace(/\/$/, "") + "/" : location.href.split("#")[0];
}
// On our own server, /p/<id> gives Facebook, Nextdoor, WhatsApp etc. a preview card with the pet's photo.
function postShareUrl(p) { return S.P.mode === "server" ? siteBase() + "p/" + encodeURIComponent(p.id) : siteBase() + "#post-" + p.id; }
function postShareText(p) {
  const sp = p.species || "pet", where = p.where || p.neighborhood || "";
  if (p.status === "reunited") return `${p.petName || "This pet"} is home! Thank you, neighbours.`;
  if (p.type === "lost") return `LOST ${sp.toUpperCase()}: ${p.petName || ""}${where ? ` — last seen ${where}` : ""}${p.when ? ` (${p.when})` : ""}.${p.reward ? ` Reward: ${p.reward}.` : ""} Please share and keep an eye out!`;
  if (p.type === "found") return `FOUND ${sp.toUpperCase()}${where ? ` near ${where}` : ""}. Is this your pet, or do you know the owner? Please share.`;
  if (p.type === "sighting") return `Pet sighting${where ? ` near ${where}` : ""}: ${p.text || ""}`.trim();
  return p.text || "Lost & found pets in our neighbourhood";
}
const SHARE_NETS = [
  ["facebook", "Facebook", "f", "#1877f2"],
  ["nextdoor", "Nextdoor", "n", "#1b8a35"],
  ["whatsapp", "WhatsApp", "W", "#25d366"],
  ["x", "X", "X", "#111"],
  ["sms", "Text", "", ""],
  ["mail", "E-mail", "", ""],
];
function shareHref(net, title, text, url) {
  const enc = encodeURIComponent, both = text + " " + url;
  return {
    facebook: `https://www.facebook.com/sharer/sharer.php?u=${enc(url)}`,
    nextdoor: `https://nextdoor.com/sharekit/?source=trackmypet&body=${enc(both)}`,
    whatsapp: `https://wa.me/?text=${enc(both)}`,
    x: `https://twitter.com/intent/tweet?text=${enc(text)}&url=${enc(url)}`,
    sms: smsHref("", both),
    mail: mailHref("", title, text + "\n\n" + url),
  }[net];
}
// opts: { title, text, url, crossPost (lost/found alerts), onFlyer }
function shareSheet(opts) {
  const { title, text, url } = opts;
  const canNative = (window.Native && Native.is) || !!navigator.share;
  openModal(opts.heading || "Share", `<div class="stack">
    <p class="small muted" style="margin:0">${esc(text)}</p>
    ${canNative ? `<button class="btn primary" id="shNative">${ico("share")} Share with an app on this phone</button>` : ""}
    <div class="sharegrid">${SHARE_NETS.map(([id, name, letter, color]) => `<a class="sharebtn" data-net="${id}" href="${esc(shareHref(id, title, text, url))}" target="_blank" rel="noopener"><span class="sharebadge" style="${color ? `background:${color}` : ""}">${letter ? esc(letter) : ico(id === "sms" ? "chat" : "mail")}</span>${esc(name)}</a>`).join("")}</div>
    <div class="row"><input class="in" id="shUrl" readonly value="${esc(url)}" aria-label="Link to share"><button class="btn" id="shCopy">Copy link</button></div>
    ${opts.onFlyer ? `<p class="small muted" style="margin:0"><b>Instagram &amp; noticeboards:</b> Instagram doesn't accept links, so <a href="#" id="shFlyer">download the flyer</a> and post it as a photo or story.</p>` : ""}
    ${opts.crossPost ? `<div class="card pad stack-sm crosspost"><b>Reach even more people (free)</b>
      <p class="small muted" style="margin:0">Your alert text is copied when you tap one, so you can paste it straight in.</p>
      <a class="btn sm" data-cross href="https://lost.petcolove.org/" target="_blank" rel="noopener">Also search &amp; list on Petco Love Lost</a>
      <a class="btn sm" data-cross href="https://www.pawboost.com/report" target="_blank" rel="noopener">Also post a PawBoost alert</a></div>` : ""}
  </div>`, (root) => {
    const copy = async (s, msg) => { try { await navigator.clipboard.writeText(s); if (msg) toast(msg); return true; } catch (e) { return false; } };
    $("#shCopy", root).onclick = async () => { if (!(await copy(url, "Link copied"))) { $("#shUrl", root).select(); toast("Select the link and copy it"); } };
    if ($("#shNative", root)) $("#shNative", root).onclick = async () => {
      if (window.Native && Native.is && (await Native.share(title, text, url))) return;
      try { await navigator.share({ title, text, url }); } catch (e) { /* cancelled */ }
    };
    if ($("#shFlyer", root)) $("#shFlyer", root).onclick = (e) => { e.preventDefault(); closeModal(); opts.onFlyer(); };
    $$("[data-cross]", root).forEach((a) => a.addEventListener("click", () => copy(text + " " + url, "Alert text copied — paste it on the next page")));
    $$("[data-net]", root).forEach((a) => a.addEventListener("click", () => track("share", a.dataset.net)));
  });
}
function track(kind, what) { try { console.info("[share]", kind, what); } catch (e) {} }

function sharePost(p) {
  const pet = petById(p.petId);
  const open = (p.type === "lost" || p.type === "found") && p.status !== "reunited";
  shareSheet({
    heading: p.type === "lost" ? `Share ${p.petName || "this pet"}'s alert` : "Share this post",
    title: p.type === "lost" ? `Lost ${p.species || "pet"}: ${p.petName || ""}` : "TrackMyPet",
    text: postShareText(p), url: postShareUrl(p), crossPost: open,
    onFlyer: p.type === "lost" && pet ? () => flyerFor(pet, p) : null,
  });
}
function sharePet(pet) {
  const lost = pet.status === "lost" && pet.lostInfo && pet.lostInfo.postId && S.posts.find((x) => x.id === pet.lostInfo.postId);
  if (lost) return sharePost(lost);
  shareSheet({ heading: `Share ${pet.name}'s profile`, title: `${pet.name} on TrackMyPet`,
    text: `Meet ${pet.name}! If you ever see ${pet.name} out alone, this page reaches my phone straight away.`, url: siteBase() + "#pet-" + pet.id });
}
function inviteNeighbours() {
  shareSheet({ heading: "Invite your neighbours", title: "TrackMyPet",
    text: "I'm using TrackMyPet so lost pets in our neighbourhood get found fast. It's free: register your pet, get a QR tag, and get alerts when a pet goes missing nearby.",
    url: siteBase() });
}

async function appendComment(p, c) {
  const fresh = S.posts.find((x) => x.id === p.id) || p;
  const comments = (fresh.comments || []).concat([c]).slice(-60);
  await S.P.update("posts", p.id, { comments });
}

function commentForm(p) {
  if (needAccount("Create a free account (or log in) to comment.")) return;
  const me = myProfile() || {};
  openModal("Comment", `<form id="cf" class="stack"><textarea class="in" name="text" required placeholder="Write a helpful comment…"></textarea><button class="btn primary">Comment</button></form>`, () => {
    $("#cf").addEventListener("submit", async (e) => {
      e.preventDefault(); const d = formData(e.target);
      const ok = await guard(async () => {
        await appendComment(p, { by: S.me, name: me.displayName || "Neighbour", text: d.text, at: now(), kind: "comment" });
        if (p.authorId !== S.me) await notify(p.authorId, { kind: "comment", title: `${me.displayName || "A neighbour"} commented on your post`, body: d.text, postId: p.id, petId: p.petId || "" });
      }, "Comment added");
      if (ok) closeModal();
    });
  });
}

function sightingForm(p) {
  if (needAccount("Create a free account (or log in) so the owner can thank you and reach you.")) return;
  const me = myProfile() || {};
  const pet = petById(p.petId) || {};
  openModal(`Saw ${p.petName || "this pet"}?`, `<form id="sf" class="stack">
    <div class="banner info small">The owner is alerted right away with your sighting${S.P.sendsRealMessages ? " by text and e-mail" : ""}.</div>
    <div class="field"><label class="lbl" for="w1">Where did you see ${esc(p.petName || "the pet")}?</label><input class="in" id="w1" name="where" required placeholder="Street, park or landmark"></div>
    <div class="field"><label class="lbl" for="w2">When?</label><input class="in" id="w2" name="when" value="Just now"></div>
    <div class="field"><label class="lbl" for="w3">Details</label><textarea class="in" id="w3" name="text" placeholder="Direction heading, behaviour, is someone holding them?"></textarea></div>
    ${pickerHtml("Photo (optional)")}
    ${pinField("sf")}
    <div class="grid2"><div class="field"><label class="lbl" for="w4">Your phone</label><input class="in" id="w4" name="phone" type="tel" placeholder="optional"></div><div class="field"><label class="lbl" for="w5">Your e-mail</label><input class="in" id="w5" name="email" type="email" placeholder="optional"></div></div>
    ${contactNote()}
    <button class="btn primary">Send sighting to owner</button></form>`, (root) => {
    const photos = photoPicker($(".photo-field", root), 1);
    bindPin("sf");
    $("#sf").addEventListener("submit", async (e) => {
      e.preventDefault(); const d = formData(e.target);
      const ok = await guard(async () => {
        await appendComment(p, { ...coords(d), by: S.me, name: me.displayName || "Neighbour", text: [d.when, d.text].filter(Boolean).join(" — "), where: d.where, photo: photos()[0] || "", at: now(), kind: "sighting" });
        await notify(p.authorId, { kind: "sighting", title: `Sighting: ${p.petName || pet.name || "your pet"} seen at ${d.where}`, body: [d.when, d.text].filter(Boolean).join(" — "), postId: p.id, petId: p.petId || "", fromName: me.displayName || "Neighbour", fromPhone: d.phone, fromEmail: d.email });
      }, "Sighting sent — thank you!");
      if (ok) closeModal();
    });
  });
}

function claimFound(p) {
  if (needAccount("Create a free account (or log in) to contact the finder.")) return;
  const me = myProfile() || {};
  openModal("Is this your pet?", `<form id="cl" class="stack"><p>We'll alert the finder and share your contact details with them.</p>
    <div class="field"><label class="lbl" for="c1">Message to the finder</label><textarea class="in" id="c1" name="text" required placeholder="Describe a detail only the owner would know (collar colour, a scar, a nickname they respond to)."></textarea></div>
    <div class="grid2"><div class="field"><label class="lbl" for="c2">Your phone</label><input class="in" id="c2" name="phone" type="tel" placeholder="optional"></div><div class="field"><label class="lbl" for="c3">Your e-mail</label><input class="in" id="c3" name="email" type="email" placeholder="optional"></div></div>
    ${contactNote()}
    <button class="btn primary">Alert the finder</button></form>`, () => {
    $("#cl").addEventListener("submit", async (e) => {
      e.preventDefault(); const d = formData(e.target);
      const ok = await guard(() => notify(p.authorId, { kind: "claim", title: `${me.displayName || "Someone"} thinks the pet you found is theirs`, body: d.text, postId: p.id, fromName: me.displayName || "Owner", fromPhone: d.phone, fromEmail: d.email }), "Finder alerted");
      if (ok) { closeModal(); contactSheet(p); }
    });
  });
}

/* The person writing chooses whether to share their own number/e-mail: never pre-filled. */
function contactNote() {
  const me = myProfile() || {};
  const has = me.phone || me.email || S.email;
  return `<p class="small muted contactnote" style="margin:-4px 0 0">Only shared with the person you're writing to, if you fill them in.${has ? ` <button type="button" class="btn sm ghost" data-fillmine>Use my profile's</button>` : ""}</p>`;
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-fillmine]"); if (!b) return;
  const f = b.closest("form"), me = myProfile() || {};
  const ph = f && f.querySelector('[name="phone"]'), em = f && f.querySelector('[name="email"]');
  if (ph && !ph.value) ph.value = me.phone || "";
  if (em && !em.value) em.value = me.email || S.email || "";
});
function contactBlock(c, subject, name) {
  if (!c || (!c.phone && !c.email)) return `<p class="muted small">This owner chose not to share a phone number or e-mail. Send them a message here and they'll get it straight away.</p>`;
  return `<div class="reach">
    ${c.phone ? `<a class="reach-btn call" href="${esc(telHref(c.phone))}">${ico("phone")}<span><b>Call</b><small>${esc(c.phone)}</small></span></a>
    <a class="reach-btn text" href="${esc(smsHref(c.phone, subject))}">${ico("text")}<span><b>Text</b><small>${esc(c.phone)}</small></span></a>` : ""}
    ${c.email ? `<a class="reach-btn mail" href="${esc(mailHref(c.email, subject, "Hi " + (name || "") + ",\n\n"))}">${ico("mail")}<span><b>E-mail</b><small>${esc(c.email)}</small></span></a>` : ""}
  </div>`;
}

const SCAM_TIP = `<div class="banner warn small scamtip">${ico("flag")} <span><b>Stay safe:</b> never send money, gift cards or a code from a text before you have the pet back. Real finders don't ask for payment first. TrackMyPet never asks for money.</span></div>`;
function contactSheet(p) {
  const pet = petById(p.petId) || {};
  const c = p.contact || {};
  const who = p.type === "found" ? "the finder" : (p.authorName || "the owner");
  const pub = c.phone || c.email;
  openModal(p.type === "found" ? "Contact the finder" : `Contact ${p.authorName || "the owner"}`, `<div class="stack">
    ${pub ? contactBlock(c, `About ${p.petName || pet.name || "the pet"} on TrackMyPet`, p.authorName) + `<p class="small muted" style="margin:0">Or send a private message:</p>` : `<p class="small" style="margin:0">Your message goes straight to ${esc(who)} as an alert${S.P.sendsRealMessages ? " (and by e-mail or text if they've turned that on)" : ""}. Add your number if you'd like a call back.</p>`}
    ${messageFormHtml("cm")}
    ${SCAM_TIP}
  </div>`, () => bindMessageForm("cm", p.authorId, { postId: p.id, petId: p.petId || "", title: `Message about ${p.petName || (p.type === "found" ? "the " + (p.species || "pet") + " you found" : "your pet")}` }, closeModal));
}
function messageFormHtml(k) {
  const me = myProfile() || {};
  return `<form id="${k}f" class="stack-sm">
    <div class="field"><label class="lbl" for="${k}1">Message</label><textarea class="in" id="${k}1" name="text" rows="3" required maxlength="1000" placeholder="e.g. I think I saw her near the library about 20 minutes ago."></textarea></div>
    <div class="grid2"><div class="field"><label class="lbl" for="${k}2">Your phone</label><input class="in" id="${k}2" name="phone" type="tel" placeholder="optional"></div><div class="field"><label class="lbl" for="${k}3">Your e-mail</label><input class="in" id="${k}3" name="email" type="email" placeholder="optional"></div></div>
    ${contactNote()}
    <button class="btn primary" style="align-self:flex-start">Send message</button>
  </form>`;
}
function bindMessageForm(k, to, meta, done) {
  const f = $("#" + k + "f"); if (!f) return;
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (needAccount("Create a free account (or log in) to send a message.")) return;
    const d = formData(f), me = myProfile() || {};
    f.querySelector("button").disabled = true;
    const ok = await guard(() => notify(to, Object.assign({ kind: "message", body: d.text, fromName: me.displayName || "Neighbour", fromPhone: d.phone, fromEmail: d.email, from: S.me }, meta)), "Message sent");
    if (ok) { if (done) done(); } else f.querySelector("button").disabled = false;
  });
}

async function reunite(p) {
  confirmBox("Mark as reunited?", "The alert will show as reunited and neighbours stop getting notified.", "Yes, reunited!", async () => {
    await guard(async () => {
      await S.P.update("posts", p.id, { status: "reunited", resolvedAt: now() });
      const pet = petById(p.petId);
      if (pet && pet.ownerId === S.me) await S.P.update("pets", pet.id, { status: "home", lostInfo: null, updatedAt: now() });
    }, "So glad they're home!");
  });
}


/* ------------------------------------------------------------------ a pet's QR code: print, download */
function qrCard(p) {
  const tag = p.tagId ? ` It also works with ${esc(p.name)}'s tag ${esc(p.tagId)}.` : "";
  return `<div class="card pad qrcard" id="qr">
    <div class="qrimg">${PrintKit.qrSvg(petUrl(p), 168, "#111", 4)}</div>
    <div class="stack-sm" style="min-width:0">
      <h2 style="margin:0">${esc(p.name)}'s QR code</h2>
      <p class="small muted" style="margin:0">Anyone who scans it with a phone camera sees ${esc(p.name)}'s photo and how to reach you, and you get an alert. No app needed.${tag}</p>
      <div class="row" style="gap:8px;flex-wrap:wrap">
        <button class="btn primary" data-qrsheet>${ico("print")} Print collar tags (PDF)</button>
        <button class="btn" data-qrpng>Download image (PNG)</button>
        <button class="btn" data-linktag>Link a pre-made tag</button>
        <button class="btn greyed" disabled title="Coming soon">Engraving file (SVG) · coming soon</button>
      </div>
      <p class="small muted" style="margin:0">Print the PDF on waterproof sticker paper, or laminate a tag and attach it to the collar. Scan one with your phone before using it.</p>
    </div>
  </div>`;
}
function bindQrCard(p) {
  const url = petUrl(p), c = p.contact || {}, name = (p.name || "pet").replace(/[^A-Za-z0-9-]+/g, "-");
  const go = async (fn) => { try { await fn(); } catch (e) { console.error(e); toast(e && e.code === "cancelled" ? "Download cancelled" : "Couldn't save the file here"); } };
  const sheet = $("[data-qrsheet]"), png = $("[data-qrpng]"), svg = $("[data-qrsvg]");
  if (sheet) sheet.onclick = () => go(async () => { await S.P.download(`${name}-qr-tags.pdf`, await PrintKit.tagSheetPdf(p, url, c.showPhone ? c.phone : "")); toast("Saved: print it, cut the circles out, then laminate"); });
  if (png) png.onclick = () => go(async () => { const blob = await (await fetch(PrintKit.qrPng(url, 1200, 4))).blob(); await S.P.download(`${name}-qr.png`, blob); });
  if (svg) svg.onclick = () => go(() => S.P.download(`${name}-qr.svg`, new Blob([PrintKit.qrSvg(url, 1000, "#000", 4)], { type: "image/svg+xml" })));
  const lt = $("[data-linktag]"); if (lt) lt.onclick = () => linkTagsForm(p.id);
}

/* ------------------------------------------------------------------ pets */
routes.pets = function () {
  if (S.P.auth && !S.me) { $("#view").innerHTML = `<div class="card empty">${speciesIcon()}<p><b>Register your pets</b><br>Create a free account to add pet profiles, print flyers and QR tags, and get alerts.</p><div class="row" style="justify-content:center"><a class="btn primary" href="#signup">Sign up</a><a class="btn" href="#login">Log in</a></div></div>`; return; }
  const mine = myPets();
  $("#view").innerHTML = `<div class="stack">
    <div class="row between"><h1>My pets</h1><div class="row" style="gap:8px">${mine.length ? `<button class="btn" id="printQr">${ico("print")} Print QR tags</button><button class="btn" id="linkTags">Link pre-made tags</button>` : ""}<button class="btn primary" id="addPet">+ Add a pet</button></div></div>
    ${freeTagCard()}
    ${PREMIUM_LIVE && !isPremium() ? `<p class="small muted">Free plan: up to ${FREE_PET_LIMIT} pet profiles. <a href="#plans">Premium</a> is unlimited.</p>` : ""}
    ${mine.length ? `<div class="petgrid">${mine.map((p) => `<a class="card petcard" href="#pet-${esc(p.id)}">${photoOrPh((p.photos || [])[0], "", p.name)}<div class="meta"><div class="row between"><b>${esc(p.name)}</b><span class="tag ${p.status === "lost" ? "lost" : "home"}">${p.status === "lost" ? "Lost" : "Home"}</span></div><div class="small muted">${esc([p.breed, p.species].filter(Boolean).join(" · "))}</div>${p.tagId ? `<div class="small" style="color:var(--teal);font-weight:700">${(S.tags.find((t) => t.id === p.tagId) || {}).kind === "id" ? "QR tag " + esc(p.tagId) : "Live tag linked"}</div>` : ""}</div></a>`).join("")}</div>`
      : `<div class="card empty">${speciesIcon()}<p><b>Create your pet's profile</b><br>Photos and details let neighbours and our photo matcher recognise them if they ever go missing.</p><button class="btn primary" id="addPet2">Add your first pet</button></div>`}
    ${!PREMIUM_LIVE && !isPremium() ? `<div class="phone-only">${comingSoonTile()}</div>` : ""}
  </div>`;
  const add = () => { if (PREMIUM_LIVE && !isPremium() && mine.length >= FREE_PET_LIMIT) { toast(`Free plan holds ${FREE_PET_LIMIT} pets — upgrade for more`); location.hash = "#plans"; return; } petForm(); };
  $("#addPet").onclick = add; if ($("#addPet2")) $("#addPet2").onclick = add;
  if ($("#linkTags")) $("#linkTags").onclick = () => linkTagsForm();
  bindFreeTag();
  if ($("#printQr")) $("#printQr").onclick = () => {
    if (mine.length === 1) { location.hash = "#pet-" + mine[0].id; setTimeout(() => { const q = $("#qr"); if (q) q.scrollIntoView({ behavior: "smooth", block: "center" }); }, 250); return; }
    openModal("Print QR tags for…", `<div class="stack-sm">${mine.map((p) => `<a class="btn" href="#pet-${esc(p.id)}" data-goqr>${esc(p.name)}</a>`).join("")}</div>`, () => $$("[data-goqr]").forEach((a) => (a.onclick = () => { closeModal(); setTimeout(() => { const q = $("#qr"); if (q) q.scrollIntoView({ behavior: "smooth", block: "center" }); }, 300); })));
  };
};

function petForm(pet) {
  if (needAccount("Create a free account (or log in) to register your pets.")) return;
  const me = myProfile() || {};
  const p = pet || { species: "dog", contact: { phone: me.phone, email: me.email, showPhone: false, showEmail: false }, neighborhood: me.neighborhood, zip: me.zip };
  const c = p.contact || {};
  openModal(pet ? `Edit ${pet.name}` : "Add a pet", `<form id="petf" class="stack">
    ${pickerHtml("Photos (up to 3)", "Face, full side view and any unique markings. These power photo matching.")}
    <div class="grid2">
      <div class="field"><label class="lbl" for="pn">Name</label><input class="in" id="pn" name="name" required value="${esc(p.name || "")}"></div>
      <div class="field"><label class="lbl" for="ps">Species</label><select class="in" id="ps" name="species">${["dog", "cat", "bird", "rabbit", "other"].map((s) => `<option ${p.species === s ? "selected" : ""}>${s}</option>`).join("")}</select></div>
      <div class="field"><label class="lbl" for="pb">Breed</label><input class="in" id="pb" name="breed" value="${esc(p.breed || "")}" placeholder="e.g. Golden retriever, mixed"></div>
      <div class="field"><label class="lbl" for="pc">Colour</label><input class="in" id="pc" name="color" value="${esc(p.color || "")}" placeholder="e.g. golden, white chest"></div>
      <div class="field"><label class="lbl" for="px">Sex</label><select class="in" id="px" name="sex">${["", "male", "female", "male (neutered)", "female (spayed)"].map((s) => `<option ${p.sex === s ? "selected" : ""} value="${s}">${s || "—"}</option>`).join("")}</select></div>
      <div class="field"><label class="lbl" for="pa">Age</label><input class="in" id="pa" name="age" value="${esc(p.age || "")}" placeholder="e.g. 4 years"></div>
      <div class="field"><label class="lbl" for="pz">Size</label><select class="in" id="pz" name="size">${["", "small", "medium", "large"].map((s) => `<option ${p.size === s ? "selected" : ""} value="${s}">${s || "—"}</option>`).join("")}</select></div>
      <div class="field"><label class="lbl" for="pm">Microchip # (private)</label><input class="in" id="pm" name="microchip" value="${esc(p.microchip || "")}"></div>
    </div>
    <div class="field"><label class="lbl" for="pk">Distinctive markings &amp; temperament</label><textarea class="in" id="pk" name="markings" placeholder="White blaze on chest, notch in left ear, shy with strangers — don't chase">${esc(p.markings || "")}</textarea></div>
    <div class="grid2"><div class="field"><label class="lbl" for="pnb">Neighbourhood</label><input class="in" id="pnb" name="neighborhood" value="${esc(p.neighborhood || "")}"></div><div class="field"><label class="lbl" for="pzp">ZIP / postcode</label><input class="in" id="pzp" name="zip" value="${esc(p.zip || "")}"></div></div>
    <h3>How finders reach you</h3>
    <div class="grid2"><div class="field"><label class="lbl" for="cph">Phone (for calls &amp; texts)</label><input class="in" id="cph" name="phone" type="tel" value="${esc(c.phone || "")}"></div><div class="field"><label class="lbl" for="cem">E-mail</label><input class="in" id="cem" name="email" type="email" value="${esc(c.email || "")}"></div></div>
    <p class="small muted" style="margin:0">Private by default: finders message you through TrackMyPet and you get it by text, e-mail and push. Only signed-in members ever see details you choose to show.</p>
    <label class="check"><input type="checkbox" name="showPhone" ${c.showPhone === true ? "checked" : ""}> Show my phone on this pet's page and flyer</label>
    <label class="check"><input type="checkbox" name="showEmail" ${c.showEmail === true ? "checked" : ""}> Show my e-mail on this pet's page and flyer</label>
    <p class="small muted" id="aiNote"></p>
    <button class="btn primary" id="petSave">${pet ? "Save changes" : "Create profile"}</button></form>`, async (root) => {
    const photos = photoPicker($(".photo-field", root), 3, p.photos);
    if ((await aiImageSlots()) > 0) $("#aiNote").textContent = "We'll read the photo to build a visual fingerprint (colours, markings) that helps matching.";
    $("#petf").addEventListener("submit", async (e) => {
      e.preventDefault();
      const d = formData(e.target), ph = photos();
      if (!ph.length && !confirm_noPhoto()) return;
      $("#petSave").disabled = true; $("#petSave").textContent = "Saving…";
      const doc = {
        ownerId: S.me, name: d.name, species: d.species, breed: d.breed, color: d.color, sex: d.sex, age: d.age, size: d.size, microchip: d.microchip,
        markings: d.markings, neighborhood: d.neighborhood, zip: d.zip, photos: ph,
        contact: { name: me.displayName || "", phone: d.phone, email: d.email, showPhone: d.showPhone, showEmail: d.showEmail },
        status: (pet && pet.status) || "home", lostInfo: (pet && pet.lostInfo) || null, tagId: (pet && pet.tagId) || "", traits: (pet && pet.traits) || null,
        createdAt: (pet && pet.createdAt) || now(), updatedAt: now(),
      };
      const photoChanged = !pet || JSON.stringify(ph) !== JSON.stringify(pet.photos || []);
      if (ph.length && photoChanged && (await aiImageSlots()) > 0) {
        $("#petSave").textContent = "Reading photo…";
        try { doc.traits = await describePhoto(ph[0]); } catch (err) { console.warn("describe failed", err); }
      }
      const id = await guard(async () => { if (pet) { await S.P.set("pets", pet.id, doc); return pet.id; } return await S.P.add("pets", doc); }, pet ? "Saved" : `${d.name}'s profile is ready`);
      if (id) { closeModal(); location.hash = "#pet-" + id; } else { $("#petSave").disabled = false; $("#petSave").textContent = "Try again"; }
    });
  });
  function confirm_noPhoto() { toast("Add at least one photo — it's what neighbours and the matcher use."); return false; }
}

/* Engraved QR tags by mail: coming soon. Owners join a waitlist so we know the demand before stocking tags. */
function orderTagCard(pet) {
  const me = myProfile() || {}, on = !!me.tagWaitlist;
  return `<div class="card pad stack-sm soon greyed" id="orderTag" aria-disabled="true">
    <div class="row between"><h3 style="margin:0">Order an engraved tag for ${esc(pet.name)}</h3><span class="tag soon-tag">Coming soon</span></div>
    <p class="small" style="margin:0">A laser-engraved metal tag with ${esc(pet.name)}'s QR code, already linked to this profile, so it works the moment it arrives.</p>
    <ul class="perks">
      <li>${ico("heart")}<span><b>Ready to clip on</b><small>Pre-linked to ${esc(pet.name)}: no set-up when it arrives.</small></span></li>
      <li>${ico("eye")}<span><b>Alerts you when scanned</b><small>Finders scan it with any phone camera; your number stays private.</small></span></li>
      <li>${ico("mail")}<span><b>Mailed to your door</b><small>About $${PRICE.idTag} plus shipping, one time.</small></span></li>
    </ul>
    <button type="button" class="btn sm" disabled>${on ? "You're on the list" : "Coming soon"}</button>
    <p class="small muted" style="margin:0">Until then, print free QR tags above.</p>
  </div>`;
}
document.addEventListener("click", async (e) => {
  if (!e.target.closest("#tagWait")) return;
  const b = e.target.closest("#tagWait"); b.disabled = true;
  const ok = await guard(() => S.P.update("profiles", S.me, { tagWaitlist: now() }), "You're on the list. We'll e-mail you when engraved tags are ready.");
  if (!ok) { b.disabled = false; return; }
  const me = myProfile(); if (me) me.tagWaitlist = now();
  b.outerHTML = `<span class="btn sm" aria-disabled="true">${ico("heart")} You're on the list</span>`;
});
routes.pet = function (id) {
  const p = petById(id);
  if (!p) { $("#view").innerHTML = `<div class="card pad">${S.loaded.pets ? "This pet profile isn't available." : "Loading…"}</div>`; return; }
  const mine = p.ownerId === S.me;
  const c = p.contact || {};
  const pub = { phone: c.showPhone === true ? c.phone : "", email: c.showEmail === true ? c.email : "" };
  const lostPost = S.posts.find((x) => x.petId === p.id && x.type === "lost" && x.status !== "reunited");
  const t = p.traits;
  $("#view").innerHTML = `<div class="stack">
    <a href="#${mine ? "pets" : "feed"}" class="small">← ${mine ? "My pets" : "Back"}</a>
    <div class="card hero">
      <div class="gallery">${(p.photos || []).length ? p.photos.map((u, i) => `<img src="${esc(u)}" alt="${esc(p.name)} photo ${i + 1}">`).join("") : `<div class="ph" style="aspect-ratio:1;width:100%">${speciesIcon()}</div>`}</div>
      <div class="pad stack-sm">
        <div class="row between"><h1>${esc(p.name)}</h1><span class="tag ${p.status === "lost" ? "lost" : "home"}">${p.status === "lost" ? "LOST" : "Safe at home"}</span></div>
        <dl class="facts">${[["Species", p.species], ["Breed", p.breed], ["Colour", p.color], ["Sex", p.sex], ["Age", p.age], ["Size", p.size], ["Area", [p.neighborhood, p.zip].filter(Boolean).join(" ")]].filter((r) => r[1]).map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join("")}</dl>
        ${p.markings ? `<p style="margin:0">${esc(p.markings)}</p>` : ""}
        ${t && t.summary ? `<p class="small muted" style="margin:0"><b>Visual fingerprint:</b> ${esc(t.summary)}</p>` : ""}
        ${p.status === "lost" && p.lostInfo ? `<div class="banner warn small"><b>Missing since ${esc(new Date(p.lostInfo.since || p.updatedAt).toLocaleDateString())}</b> — last seen ${esc(p.lostInfo.lastSeen || "")}</div>` : ""}
      </div>
    </div>
    ${mine ? qrCard(p) : ""}
    ${mine ? `<div class="card pad stack">
      <div class="row">
        ${p.status === "lost" ? `<button class="btn" id="homeBtn">Mark safe at home</button>` : `<button class="btn red" id="lostBtn">Report ${esc(p.name)} lost</button>`}
        <button class="btn" id="flyerBtn">Printable flyer (PDF)</button>
        <button class="btn" id="sharePetBtn">${ico("share")} Share</button>
        <button class="btn" id="editBtn">Edit</button>
        <button class="btn ghost" id="delBtn">Delete</button>
      </div>

      <div class="row between"><span class="small muted">${p.tagId && (S.tags.find((t) => t.id === p.tagId) || {}).kind === "id" ? `QR tag: <a href="#tags">${esc(p.tagId)}</a> (no live location)` : `Live location: ${p.tagId ? `<a href="#tags">tag ${esc(p.tagId)}</a>` : "no tag linked"}`}</span>${!p.tagId && (PREMIUM_LIVE || isPremium()) ? `<a class="btn sm" href="#tags">${isPremium() ? "Link a live tag" : "Get a live GPS tag"}</a>` : ""}</div>
    </div>` : isGuest() ? `<div class="card pad stack">
      <h2>Found ${esc(p.name)}?</h2>
      <div class="row"><button class="btn primary" id="sawPet">I found ${esc(p.name)}</button></div>
      <p class="small muted" style="margin:0">Your message goes straight to the owner. <a href="#login">Log in</a> to share this pet or see more ways to help.</p>
    </div>` : `<div class="card pad stack">
      <h2>Found or spotted ${esc(p.name)}?</h2>
      <div class="row"><button class="btn primary" id="sawPet">Alert the owner</button><button class="btn" id="sharePetBtn">${ico("share")} Share</button>${lostPost ? `<a class="btn" href="#post-${esc(lostPost.id)}">See the lost alert</a>` : ""}</div>
      ${contactBlock(pub, `I found ${p.name} (TrackMyPet)`, c.name)}
    </div>`}
    ${mine && !PREMIUM_LIVE && !isPremium() ? comingSoonTile() : ""}
    ${mine ? orderTagCard(p) : ""}
  </div>`;
  if ($("#sharePetBtn")) $("#sharePetBtn").onclick = () => sharePet(p);
  if (mine) {
    if ($("#lostBtn")) $("#lostBtn").onclick = () => lostForm(p);
    if ($("#homeBtn")) $("#homeBtn").onclick = () => lostPost ? reunite(lostPost) : guard(() => S.P.update("pets", p.id, { status: "home", lostInfo: null }), "Marked safe");
    $("#flyerBtn").onclick = () => flyerFor(p, lostPost);
    bindQrCard(p);
    $("#editBtn").onclick = () => petForm(p);
    $("#delBtn").onclick = () => confirmBox(`Delete ${p.name}?`, "This removes the profile and its photos.", "Delete", async () => { await guard(() => S.P.remove("pets", p.id), "Profile deleted"); location.hash = "#pets"; });
  } else {
    $("#sawPet").onclick = () => finderMessage(p, null);
  }
};

async function flyerFor(pet, post) {
  const c = pet.contact || {};
  const li = pet.lostInfo || {};
  try {
    toast("Building your flyer…");
    const blob = await PrintKit.flyerPdf(pet, {
      lastSeen: li.lastSeen || (post && post.where) || "", lastSeenAt: li.lastSeenAt || (post && post.when) || "",
      reward: li.reward || (post && post.reward) || "", notes: li.notes || "",
      phone: c.showPhone === true ? c.phone : "", email: c.showEmail === true ? c.email : "",
    }, petUrl(pet));
    await S.P.download(`LOST-${pet.name}-flyer.pdf`, blob);
    toast("Flyer saved — print it on Letter or A4 paper");
  } catch (e) { console.error(e); toast(e && e.code === "cancelled" ? "Download cancelled" : "Couldn't save the flyer here"); }
}

/* ------------------------------------------------------------------ lost */
routes.lost = function () {
  const mine = myPets().filter((p) => p.status !== "lost");
  const lost = myPets().filter((p) => p.status === "lost");
  $("#view").innerHTML = `<div class="stack">
    <h1>Report a lost pet</h1>
    <p class="muted" style="margin:0">We post an alert to everyone in your neighbourhood, check recent found-pet reports with photo matching, and build a printable flyer.</p>
    <p class="small muted" style="margin:0">Also check your <a href="#shelters">local animal shelter</a> in person: found strays are often taken there.</p>
    ${lost.length ? `<div class="banner warn">${lost.map((p) => `<b>${esc(p.name)}</b> is marked lost. <a href="#pet-${esc(p.id)}">Open</a>`).join("<br>")}</div>` : ""}
    ${mine.length ? `<div class="card pad stack"><h3>Which pet is missing?</h3><div class="petgrid">${mine.map((p) => `<button class="card petcard" style="padding:0;text-align:left;cursor:pointer" data-lost="${esc(p.id)}">${photoOrPh((p.photos || [])[0], "", p.name)}<div class="meta"><b>${esc(p.name)}</b><div class="small muted">${esc(p.breed || p.species)}</div></div></button>`).join("")}</div></div>` : ""}
    <div class="card pad row between"><span>${mine.length ? "Not listed?" : "No pet profile yet?"} Create one in a minute — photos make matching work.</span><button class="btn primary" id="newPetLost">Add pet &amp; report</button></div>
  </div>`;
  $$("[data-lost]").forEach((b) => (b.onclick = () => lostForm(petById(b.dataset.lost))));
  $("#newPetLost").onclick = () => petForm();
};

function lostForm(pet) {
  if (needAccount("Create a free account (or log in) to report a lost pet.")) return;
  const me = myProfile() || {};
  openModal(`Report ${pet.name} lost`, `<form id="lf" class="stack">
    <div class="field"><label class="lbl" for="l1">Last seen where?</label><input class="in" id="l1" name="where" required placeholder="Cross streets, park or landmark"></div>
    <div class="grid2"><div class="field"><label class="lbl" for="l2">When?</label><input class="in" id="l2" name="when" required value="${esc(new Date().toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" }))}"></div>
    <div class="field"><label class="lbl" for="l3">Reward (optional)</label><input class="in" id="l3" name="reward" placeholder="$200"></div></div>
    <div class="grid2"><div class="field"><label class="lbl" for="l4">Neighbourhood</label><input class="in" id="l4" name="neighborhood" required value="${esc(pet.neighborhood || me.neighborhood || "")}"></div><div class="field"><label class="lbl" for="l5">ZIP / postcode</label><input class="in" id="l5" name="zip" value="${esc(pet.zip || me.zip || "")}"></div></div>
    ${pinField("lf")}
    <div class="field"><label class="lbl" for="l6">Message to neighbours</label><textarea class="in" id="l6" name="text" placeholder="Please check garages and sheds. Don't chase — call me instead.">${esc(pet.markings ? "Please don't chase — " + pet.markings : "")}</textarea></div>
    ${myTagFor(pet) ? `<label class="check"><input type="checkbox" name="lostMode" checked> Turn on Lost Mode for tag ${esc(pet.tagId)} (location every 10 seconds)</label>` : ""}
    <label class="check"><input type="checkbox" name="contactPublic"> Show my phone and e-mail on this post. <span class="muted">Leave off and neighbours message you privately in the app, which keeps your number away from scammers.</span></label>
    <label class="check"><input type="checkbox" name="flyer" checked> Make a printable flyer now</label>
    <button class="btn red" id="lfGo">Send lost alert</button></form>`, () => {
    bindPin("lf");
    $("#lf").addEventListener("submit", async (e) => {
      e.preventDefault(); const d = formData(e.target);
      $("#lfGo").disabled = true; $("#lfGo").textContent = "Alerting neighbours…";
      const c = pet.contact || {};
      const postId = await guard(async () => {
        const id = await S.P.add("posts", { ...coords(d), type: "lost", authorId: S.me, authorName: me.displayName || "Owner", petId: pet.id, petName: pet.name, species: pet.species, text: d.text, where: d.where, when: d.when, reward: d.reward, neighborhood: d.neighborhood, zip: d.zip, contact: { phone: c.showPhone ? c.phone : "", email: c.showEmail ? c.email : "", public: !!d.contactPublic }, comments: [], status: "open", createdAt: now() });
        await S.P.update("pets", pet.id, { status: "lost", lostInfo: { lastSeen: d.where, lastSeenAt: d.when, reward: d.reward, notes: d.text, since: now(), postId: id }, updatedAt: now() });
        if (d.lostMode && pet.tagId) await S.P.update("tags", pet.tagId, { lostMode: true });
        return id;
      }, `Alert sent to ${d.neighborhood}`);
      if (!postId) { $("#lfGo").disabled = false; $("#lfGo").textContent = "Try again"; return; }
      const fresh = Object.assign({}, pet, { lostInfo: { lastSeen: d.where, lastSeenAt: d.when, reward: d.reward, notes: d.text } });
      closeModal();
      if (d.flyer) await flyerFor(fresh, null);
      reverseMatch(fresh, postId);
      location.hash = "#post-" + postId;
      setTimeout(() => { const lp = S.posts.find((x) => x.id === postId); if (lp) sharePost(lp); }, 600);
    });
  });
}
function myTagFor(pet) { return pet.tagId && S.tags.find((t) => t.id === pet.tagId && t.ownerId === S.me); }

/* When a pet is reported lost, check open "found" reports for the same species. */
async function reverseMatch(pet, postId) {
  if (!(pet.photos || []).length || (await aiImageSlots()) < 2) return;
  const recent = S.posts.filter((p) => p.type === "found" && p.status !== "reunited" && p.photo && norm(p.species) === norm(pet.species) && now() - (p.createdAt || 0) < 30 * 864e5).slice(0, Math.min(8, S.aiImages - 1));
  if (!recent.length) return;
  try {
    const res = await comparePhotos(pet.photos[0], `a registered ${pet.species} named ${pet.name} that was just reported lost (${[pet.breed, pet.color, pet.markings].filter(Boolean).join("; ")})`, recent.map((p) => ({ key: p.id, photo: p.photo, label: `found ${p.species} at ${p.where || p.neighborhood}: ${p.description || p.text || ""}`.slice(0, 200) })));
    const hits = res.filter((r) => r.score >= MATCH_THRESHOLD).sort((a, b) => b.score - a.score).slice(0, 3);
    for (const h of hits) {
      const fp = recent.find((p) => p.id === h.key);
      await notify(S.me, { kind: "match", title: `Possible match (${h.score}%): a ${fp.species} was found at ${fp.where || fp.neighborhood}`, body: h.reason, postId: fp.id, petId: pet.id, score: h.score });
      await notify(fp.authorId, { kind: "match", title: `The ${fp.species} you found may be ${pet.name} (${h.score}% match)`, body: h.reason, postId, petId: pet.id, score: h.score });
    }
    if (hits.length) toast(`Photo match found in ${hits.length} recent found report${hits.length > 1 ? "s" : ""} — check Alerts`);
  } catch (e) { console.warn("reverse match failed", e); }
}

/* ------------------------------------------------------------------ found */
routes.found = function () {
  const me = myProfile() || {};
  const guest = isGuest();
  $("#view").innerHTML = `<div class="stack">
    <h1>I found a pet</h1>
    ${guest ? `<p class="muted" style="margin:0">No account needed. Your report goes on the Paw Feed and to neighbours nearby, and owners who recognise the pet reach you privately. <a href="#signup">Create a free account</a> to also run photo matching and alert likely owners straight away.</p>` : `<p class="muted" style="margin:0">Add a photo if you can: we compare it with every registered pet and instantly alert the owners of the top 3 matches scoring ${MATCH_THRESHOLD}% or higher. No photo? Describe the pet and we'll match on the details and post it for neighbours.</p>`}
    <a class="btn sm" href="#shelters" style="align-self:flex-start">${ico("pin")} Where to take a found pet &amp; who to call</a>
    <form id="ff" class="card pad stack">
      ${pickerHtml("Photo of the animal (optional)", "A clear face-and-body photo works best. Up to 2 photos.")}
      <div class="grid2"><div class="field"><label class="lbl" for="f1">Species</label><select class="in" id="f1" name="species"><option>dog</option><option>cat</option><option>bird</option><option>rabbit</option><option>other</option></select></div>
      <div class="field"><label class="lbl" for="f2">Colour / description</label><input class="in" id="f2" name="description" placeholder="e.g. black cat, white chest, red collar"></div></div>
      <div class="field"><label class="lbl" for="f3">Where did you find them?</label><div class="row" style="flex-wrap:nowrap"><input class="in" id="f3" name="where" required placeholder="Street, park or landmark"><button type="button" class="btn sm" id="f3loc" style="flex:none">Use my location</button></div></div>
      ${pinField("ff")}
      <div class="grid2"><div class="field"><label class="lbl" for="f4">Neighbourhood</label><input class="in" id="f4" name="neighborhood" value="${esc(me.neighborhood || "")}"></div><div class="field"><label class="lbl" for="f5">ZIP / postcode</label><input class="in" id="f5" name="zip" value="${esc(me.zip || "")}"></div></div>
      <div class="field"><label class="lbl" for="f6">Is the pet with you now?</label><select class="in" id="f6" name="custody"><option value="with me">Yes, safe with me</option><option value="seen only">No, just seen</option><option value="at shelter/vet">Taken to a shelter or vet</option></select></div>
      <div class="grid2"><div class="field"><label class="lbl" for="f7">Your phone${guest ? "" : " (optional)"}</label><input class="in" id="f7" name="phone" type="tel" autocomplete="tel"></div><div class="field"><label class="lbl" for="f8">Your e-mail${guest ? "" : " (optional)"}</label><input class="in" id="f8" name="email" type="email" autocomplete="email"></div></div>
    ${guest ? `<p class="small muted" style="margin:0">Leave a phone number or e-mail so the owner can reach you. It's never shown publicly: owners' messages are forwarded to you.</p>` : contactNote()}
      ${guest ? "" : `<label class="check"><input type="checkbox" name="post" checked> Also post a "found" alert to the Paw Feed</label>
      <label class="check"><input type="checkbox" name="contactPublic"> Show my phone and e-mail on this post. <span class="muted">Leave off and neighbours message you privately in the app, which keeps your number away from scammers.</span></label>`}
      <button class="btn primary" id="ffGo">${guest ? "Post found pet" : "Search the pet database"}</button>
    </form>
    <div id="matchOut"></div>
  </div>`;
  const photos = photoPicker($(".photo-field"), 2);
  $("#f3loc").onclick = () => { $("#pin-ff").open = true; $("#pin-ff [data-pin-here]").click(); };
  bindPin("ff");
    $("#ff").addEventListener("submit", async (e) => {
    e.preventDefault();
    const d = formData(e.target), ph = photos();
    if (!ph.length && !String(d.description || "").trim()) { toast("Add a photo, or describe the pet (colour, size, collar…)"); $("#f2").focus(); return; }
    if (guest && S.P.guestFound) {
      if (!d.phone && !d.email) { toast("Leave a phone number or e-mail so the owner can reach you"); $("#f7").focus(); return; }
      $("#ffGo").disabled = true;
      try {
        const id = await S.P.guestFound(Object.assign({}, d, coords(d), { photo: ph[0] || "" }));
        $("#ff").outerHTML = `<div class="card pad stack-sm"><h2>Thank you, your report is posted</h2><p style="margin:0">Neighbours nearby are being alerted. If an owner recognises the pet, their message comes to you by ${d.email ? "e-mail" : ""}${d.email && d.phone ? " or " : ""}${d.phone ? "text" : ""}. Your contact details stay private.</p><div class="row"><a class="btn" href="#post-${esc(id)}">See your report</a><a class="btn primary" href="#signup">Create a free account</a></div></div>`;
      } catch (ex) { toast((ex && ex.message) || "Couldn't post that — try again."); $("#ffGo").disabled = false; }
      return;
    }
    if (!S.canWrite) { if (S.P.auth) openAuth("signup", "Create a free account (or log in) so the owner can reach you."); else toast("You can view but not post here. Ask the owner for Contributor access."); return; }
    $("#ffGo").disabled = true;
    await runFoundMatch(d, ph);
    $("#ffGo").disabled = false;
  });
};

async function runFoundMatch(d, ph) {
  const me = myProfile() || {};
  const out = $("#matchOut");
  const hasPhoto = ph.length > 0;
  S.lastFoundHadPhoto = hasPhoto;
  const steps = hasPhoto ? ["Reading the photo", "Searching registered pets", "Comparing photos", "Alerting owners"] : ["Reading the details", "Searching registered pets", "Matching on species, colour and area", "Alerting owners"];
  const setStep = (i, extra) => {
    out.innerHTML = `<div class="card pad stack-sm"><h3>Matching…</h3><ul class="steps">${steps.map((s, k) => `<li class="${k < i ? "done" : k === i ? "run" : ""}"><span class="dot">${k < i ? "✓" : ""}</span>${esc(s)}${k === i && extra ? ` <span class="small muted">${esc(extra)}</span>` : ""}</li>`).join("")}</ul></div>`;
  };
  const slots = hasPhoto ? await aiImageSlots() : 0;
  let desc = null, results = [], usedAI = hasPhoto && slots >= 2;
  const species = norm(d.species);
  try {
    setStep(0);
    if (usedAI) { try { desc = await describePhoto(ph[0]); } catch (e) { console.warn(e); } }
    const sp = (desc && norm(desc.species)) || species;
    setStep(1);
    let pool = S.pets.filter((p) => (p.photos || []).length && norm(p.species) === (sp || species));
    if (!pool.length && sp !== species) pool = S.pets.filter((p) => (p.photos || []).length && norm(p.species) === species);
    if (usedAI) {
      const k = Math.max(1, Math.min(8, slots - 1));
      const ranked = pool.map((p) => ({ p, s: desc ? textOverlapScore(desc, p) + (sameArea(d, p) ? 2 : 0) : (p.status === "lost" ? 3 : 0) })).sort((a, b) => b.s - a.s);
      // compare in batches so a bigger database still gets checked
      const batches = [];
      for (let i = 0; i < Math.min(ranked.length, k * 3); i += k) batches.push(ranked.slice(i, i + k).map((r) => r.p));
      for (let b = 0; b < batches.length; b++) {
        setStep(2, `${b + 1} of ${batches.length}`);
        const label = `a ${sp || species} someone just found at ${d.where}${d.description ? " (" + d.description + ")" : ""}`;
        const r = await comparePhotos(ph[0], label, batches[b].map((p) => ({ key: p.id, photo: p.photos[0], label: `${p.name}: ${[p.breed, p.color, p.markings, p.traits && p.traits.summary].filter(Boolean).join("; ")}`.slice(0, 240) })));
        results.push(...r.map((x) => ({ pet: petById(x.key), score: x.score, reason: x.reason })));
        if (results.filter((x) => x.score >= MATCH_THRESHOLD).length >= 3) break;
      }
    } else {
      setStep(2, hasPhoto ? "photo AI unavailable — matching on details" : "");
      if (!hasPhoto) pool = S.pets.filter((p) => norm(p.species) === species); // pets without photos can match on details too
      results = pool.map((p) => ({ pet: p, score: attributeScore(d, p), reason: "Matched on species, colour and area (no photo comparison)" }));
    }
    results = results.filter((r) => r.pet).sort((a, b) => b.score - a.score);
    const alerts = usedAI ? results.filter((r) => r.score >= MATCH_THRESHOLD).slice(0, 3) : []; // only a photo match is strong enough to alert owners automatically

    setStep(3);
    let postId = "";
    if (d.post) {
      postId = await S.P.add("posts", { ...coords(d), type: "found", authorId: S.me, authorName: me.displayName || "Finder", species: (desc && desc.species) || d.species, description: d.description || (desc && desc.summary) || "", text: `Pet is ${d.custody}.`, where: d.where, when: new Date().toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" }), neighborhood: d.neighborhood, zip: d.zip, photo: ph[0] || "", contact: { phone: d.phone, email: d.email, public: !!d.contactPublic }, comments: [], status: "open", matchSummary: alerts.length ? `Photo matcher alerted ${alerts.length} owner${alerts.length > 1 ? "s" : ""}.` : "", createdAt: now() });
    }
    const alerted = new Set();
    for (const r of alerts) {
      if (alerted.has(r.pet.ownerId)) continue;
      alerted.add(r.pet.ownerId);
      await notify(r.pet.ownerId, { kind: "match", title: `${r.score}% photo match: someone found a ${d.species} that looks like ${r.pet.name}`, body: `Found at ${d.where} — pet is ${d.custody}. ${r.reason}`, petId: r.pet.id, postId, score: r.score, photo: ph[0] || "", fromName: me.displayName || "Finder", fromPhone: d.phone, fromEmail: d.email });
    }
    renderMatches(out, results.slice(0, 6), alerts, usedAI, desc, postId);
    out.scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (e) {
    console.error(e);
    const code = e && e.code;
    out.innerHTML = `<div class="card pad stack-sm"><h3>Matching couldn't finish</h3><p class="muted">${code === "not_granted" ? "Photo matching needs permission to use Claude. Allow it when asked, or post a found alert so owners can recognise the pet." : code === "rate_limited" ? "Too many requests right now — try again in a minute." : "Photo matching failed: " + esc((e && e.message) || "unknown error") + ". Your photo is still here — try again."}</p></div>`;
    if (code === "not_granted") S.aiImages = 0;
  }
}

function renderMatches(out, rows, alerts, usedAI, desc, postId) {
  const alertedIds = new Set(alerts.map((a) => a.pet.id));
  out.innerHTML = `<div class="card pad stack">
    <div class="row between"><h2>${alerts.length ? `${alerts.length} owner${alerts.length > 1 ? "s" : ""} alerted` : "No strong match yet"}</h2>${postId ? `<a class="btn sm" href="#post-${esc(postId)}">View your found post</a>` : ""}</div>
    ${desc && desc.summary ? `<p class="small muted" style="margin:0">What the matcher saw: ${esc(desc.summary)}</p>` : ""}
    ${usedAI && !alerts.length ? `<div class="banner info small">${rows.length ? `Closest: <b>${esc(rows[0].pet.name)}</b> at <b>${rows[0].score}%</b>. Owners are alerted automatically at ${MATCH_THRESHOLD}% or more; tap “Alert owner” if you think it's them.` : "No registered pets of that species have photos to compare yet."} Tip: a clear, well-lit photo of the face and body side-on scores best.</div>` : ""}
    ${!usedAI ? `<div class="banner info small">${S.lastFoundHadPhoto === false ? "No photo, so these are suggestions based on species, colour and area." : "Photo AI isn't available in this view, so these are detail-based suggestions."} No owners were auto-alerted — tap “Alert owner” if one looks right.</div>` : ""}
    ${alerts.length && alerts.every((a) => a.pet.ownerId === S.me) ? `<div class="banner ok small">This looks like your own pet (${MATCH_THRESHOLD}%+ match). We sent the alert to you, so check your bell to see what an owner receives.</div>` : alerts.length ? `<div class="banner ok small">Owners of matches scoring ${MATCH_THRESHOLD}%+ were notified with your photo and contact details. They'll reach out — keep the pet safe and give them water.</div>` : `<div class="banner info small">We didn't find a ${MATCH_THRESHOLD}%+ match. Your found alert is live for the neighbourhood, and new lost reports are checked against it automatically.</div>`}
    ${rows.length ? rows.map((r) => `<div class="match">${photoOrPh((r.pet.photos || [])[0], "", r.pet.name)}<div><b>${esc(r.pet.name)}</b> <span class="tag ${r.pet.status === "lost" ? "lost" : "home"}">${r.pet.status === "lost" ? "reported lost" : "registered"}</span><div class="small muted">${esc([r.pet.breed, r.pet.color].filter(Boolean).join(" · "))}</div><div class="small">${esc(r.reason)}</div><div class="meter" style="margin-top:6px"><i style="width:${r.score}%"></i></div></div><div style="text-align:right"><div class="score ${r.score >= MATCH_THRESHOLD ? "hi" : "mid"}">${r.score}%</div>${r.pet.ownerId === S.me && alertedIds.has(r.pet.id) ? `<span class="small" style="color:var(--green);font-weight:700">Your pet · alert sent to you</span>` : r.pet.ownerId === S.me ? `<span class="small" style="color:var(--teal-ink);font-weight:700">Your pet</span>` : alertedIds.has(r.pet.id) ? `<span class="small" style="color:var(--green);font-weight:700">Alerted</span>` : `<button class="btn sm" data-alert="${esc(r.pet.id)}">Alert owner</button>`}</div></div>`).join("") : `<p class="muted">No registered ${esc("pets")} of that species to compare yet.</p>`}
  </div>`;
  out.insertAdjacentHTML("beforeend", `<div class="card pad stack-sm"><h3>Next steps</h3><p class="small muted" style="margin:0">Keep the pet safe if you can, and report it to your local animal shelter so its owner can find it there too.</p><a class="btn sm" href="#shelters" style="align-self:flex-start">${ico("pin")} Where to take a found pet</a></div>`);
  $$("[data-alert]", out).forEach((b) => (b.onclick = () => finderMessage(petById(b.dataset.alert), postId)));
}

function finderMessage(pet, postId) {
  const me = myProfile() || {};
  openModal(`Alert ${pet.name}'s owner`, `<form id="fm" class="stack"><div class="field"><label class="lbl" for="m1">Message</label><textarea class="in" id="m1" name="text" required>I think I found ${esc(pet.name)}. </textarea></div>
  <div class="field"><label class="lbl" for="m2">Where?</label><input class="in" id="m2" name="where" required></div>
  <div class="grid2"><div class="field"><label class="lbl" for="m3">Your phone</label><input class="in" id="m3" name="phone" type="tel" placeholder="optional"></div><div class="field"><label class="lbl" for="m4">Your e-mail</label><input class="in" id="m4" name="email" type="email" placeholder="optional"></div></div>
    ${contactNote()}
  <button class="btn primary">Send alert</button></form>`, () => {
    $("#fm").addEventListener("submit", async (e) => {
      e.preventDefault(); const d = formData(e.target);
      if (isGuest() && !d.phone && !d.email) { toast("Add your phone or e-mail so the owner can reply"); return; }
      const ok = await guard(() => notify(pet.ownerId, { kind: "found", title: `${me.displayName || "Someone"} may have found ${pet.name}`, body: `${d.text} — at ${d.where}`, petId: pet.id, postId: postId || "", fromName: me.displayName || "Finder", fromPhone: d.phone, fromEmail: d.email }), "Owner alerted", { guest: true });
      if (ok) closeModal();
    });
  });
}

/* ------------------------------------------------------------------ QR scan landing */
/* What a finder sees after scanning a tag or a pet's QR code: who the pet is, then one tap to reach the owner. */
function finderView(pet, scanned) {
  const c = pet.contact || {};
  const reach = isGuest() ? {} : { phone: c.showPhone === true ? c.phone : "", email: c.showEmail === true ? c.email : "" };
  const photo = (pet.photos || [])[0];
  $("#view").innerHTML = `<div class="finder">
    <div class="finder-top">
      <div class="finder-photo">${photoOrPh(photo, "", pet.name)}</div>
      <h1 class="disp">You found ${esc(pet.name)}!</h1>
      <p>${pet.status === "lost" ? `<b>${esc(pet.name)}'s family is searching for them.</b> ` : ""}${scanned ? "We've just let the owner know this tag was scanned." : "Thank you for helping."} Reach them now:</p>
      ${isGuest() ? `<p class="small">Send the owner a message below: they get it straight away by text, e-mail and push.</p>` : contactBlock(reach, `I found ${pet.name} (TrackMyPet)`, c.name)}
      ${pet.markings ? `<p class="small muted">${esc(pet.markings)}</p>` : ""}
    </div>
    <div class="card pad stack">
      <h2 class="disp">Tell the owner where you are</h2>
      <form id="sm" class="stack">
        <div class="field"><label class="lbl" for="s1">Where are you?</label><div class="row" style="flex-wrap:nowrap"><input class="in" id="s1" name="where" required placeholder="Address, cross streets or landmark"><button type="button" class="btn sm" id="s1loc" style="flex:none">${ico("pin")} Use my location</button></div></div>
        <div class="field"><label class="lbl" for="s2">Message</label><textarea class="in" id="s2" name="text">I have ${esc(pet.name)} with me and they're safe.</textarea></div>
        <div class="grid2"><div class="field"><label class="lbl" for="s3">Your phone</label><input class="in" id="s3" name="phone" type="tel" autocomplete="tel"></div><div class="field"><label class="lbl" for="s4">Your e-mail</label><input class="in" id="s4" name="email" type="email" autocomplete="email"></div></div>
        <button class="btn primary lg">Send to ${esc(pet.name)}'s owner</button>
      </form>
    </div>
    <p class="small muted" style="text-align:center">No app or account needed. TrackMyPet tags help lost pets get home.</p>
  </div>`;
  if (pet.ownerId === S.me && S.me) $("#view").insertAdjacentHTML("afterbegin", `<div class="banner ok small" style="max-width:620px;margin:0 auto 12px">This is <b>${esc(pet.name)}</b>'s tag, and it works. Below is exactly what a finder sees when they scan it. You also just got a "tag scanned" alert: that is what you will get when someone finds them.</div>`);
  $("#s1loc").onclick = async () => {
    const p = window.Native ? await Native.locate() : null;
    if (!p) { toast("Location isn't available here. Type the street or a landmark instead."); return; }
    $("#s1").value = `${p.lat}, ${p.lng} (GPS) https://maps.google.com/?q=${p.lat},${p.lng}`;
  };
  $("#sm").addEventListener("submit", async (e) => {
    e.preventDefault(); const d = formData(e.target);
    if (isGuest() && !d.phone && !d.email) { toast("Add your phone or e-mail so the owner can reply"); return; }
    const ok = await guard(() => notify(pet.ownerId, { kind: scanned ? "qr" : "found", title: `Message about ${pet.name} from the person who found them`, body: `${d.text} At: ${d.where}`, petId: pet.id, fromName: "Finder", fromPhone: d.phone, fromEmail: d.email }), "Sent. Thank you!", { guest: true });
    if (ok) e.target.innerHTML = `<div class="banner ok"><b>Sent.</b> ${esc(pet.name)}'s owner has your message${d.phone || d.email ? " and how to reach you" : ""}.</div>`;
  });
}

// A pet's printed QR code (flyer, print-your-own tags) opens the finder page and tells the owner.
routes.qr = function (petId) {
  const pet = petById(petId);
  if (!pet) { $("#view").innerHTML = `<div class="card pad">${S.loaded.pets ? "This QR code isn't linked to a pet any more." : "Looking up this pet…"}</div>`; return; }
  let first = true; try { first = !sessionStorage.getItem("qr_" + petId); sessionStorage.setItem("qr_" + petId, "1"); } catch (e) { /* ignore */ }
  if (first && pet.ownerId !== S.me) notify(pet.ownerId, { kind: "qr", title: `Someone just scanned ${pet.name}'s QR code`, body: "If they send a message or their location, you'll see it here.", petId: pet.id }).catch(() => {});
  finderView(pet, true);
};

routes.scan = function (tagId) {
  const tag = S.tags.find((t) => t.id === tagId);
  const pet = tag ? petById(tag.petId) : null;
  if (!pet) {
    if (!(S.loaded.tags && S.loaded.pets)) { $("#view").innerHTML = `<div class="card pad">Looking up this tag…</div>`; return; }
    return claimView(tagId, tag);
  }
  const key = "scan_" + tagId;
  let first = true; try { first = !sessionStorage.getItem(key); sessionStorage.setItem(key, "1"); } catch (e) { /* ignore */ }
  if (first && S.canWrite && pet.ownerId !== S.me && S.P.mode !== "server") {
    const scans = (tag.scans || []).concat([{ at: now(), by: S.me }]).slice(-30);
    S.P.update("tags", tag.id, { scans }).catch(() => {});
    notify(pet.ownerId, { kind: "qr", title: `${pet.name}'s tag was just scanned`, body: "Someone scanned the QR code on the collar. If they send a message you'll see it here.", petId: pet.id }).catch(() => {});
  }
  finderView(pet, true);
};

/* ------------------------------------------------------------------ alerts */
/* ------------------------------------------------------------------ invite links (#join-CODE, made on the Admin page) */
function joinCode() { try { return sessionStorage.getItem("tmp_invite") || ""; } catch (e) { return ""; } }
routes.join = async function (code) {
  code = String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const st = S.P.inviteStatus ? await S.P.inviteStatus(code).catch(() => ({ status: "unknown" })) : { status: "unknown" };
  const open = st.status === "open";
  if (S.me) {
    $("#view").innerHTML = `<div class="card pad stack"><h1>You're already signed in</h1><p class="muted" style="margin:0">Invite links are for new accounts. Report a lost pet straight away:</p><div class="row"><a class="btn red" href="#lost">Report a lost pet</a><a class="btn" href="#shelters">Shelters &amp; help</a></div></div>`;
    return;
  }
  $("#view").innerHTML = `<div class="stack">
    <section class="card pad stack joinhero">
      <h1 class="disp">Sorry your pet is missing. Let's get your neighbours looking.</h1>
      <p style="margin:0">TrackMyPet sends a free lost-pet alert to everyone nearby, checks found-pet photos for a match, and makes a printable flyer with a QR code that reaches your phone.</p>
      ${open ? `<div class="banner ok small">${ico("heart")} This link includes a <b>free engraved QR collar tag</b> for your pet: one per link, for when they're home.</div>`
        : `<div class="banner info small">${st.status === "used" ? "This link's free tag has already been claimed" : st.status === "expired" ? "This link's free-tag offer has expired" : "This link isn't valid any more"}, but everything else is free.</div>`}
      <ol class="small" style="margin:0;padding-left:20px;display:grid;gap:6px">
        <li>Create a free account (1 minute)</li><li>Report your pet lost: neighbours nearby are alerted</li><li>Print the flyer and share the alert on Nextdoor and Facebook</li></ol>
      <button class="btn red lg" id="joinGo">Sign up &amp; report my lost pet</button>
      <p class="small muted" style="margin:0">Already have an account? <a href="#login">Log in</a>. Found a pet instead? <a href="#found">I found a pet</a>.</p>
    </section>
    <div class="card pad stack-sm"><h3>While you're here</h3><p class="small muted" style="margin:0">Visit or call your local animal shelter too: found pets are often taken there.</p><a class="btn sm" href="#shelters" style="align-self:flex-start">${ico("pin")} Shelters near you</a></div>
  </div>`;
  $("#joinGo").onclick = () => {
    try { sessionStorage.setItem("tmp_after", "#lost"); if (open) sessionStorage.setItem("tmp_invite", code); else sessionStorage.removeItem("tmp_invite"); } catch (e) { /* ignore */ }
    openAuth("signup", open ? "Your free QR collar tag is added to your account when you sign up." : "");
  };
};
function freeTagCard() {
  const ft = (myProfile() || {}).freeTag; if (!ft || !ft.tagId) return "";
  const tag = S.tags.find((t) => t.id === ft.tagId), pet = tag && petById(tag.petId);
  return `<div class="card pad stack-sm freetag"><div class="row between"><h3 style="margin:0">${ico("heart")} Your free QR collar tag</h3><span class="tag home">${esc(ft.tagId)}</span></div>
    ${pet ? `<p class="small muted" style="margin:0">Linked to <b>${esc(pet.name)}</b>. Print it now and put it on the collar today: anyone who scans it alerts you straight away. Your engraved tag will follow; we'll e-mail you about it.</p>
      <div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn sm primary" id="freeTagPrint">${ico("print")} Print my QR tag (PDF)</button><a class="btn sm" href="#pet-${esc(pet.id)}">${esc(pet.name)}'s page</a></div>`
    : `<p class="small muted" style="margin:0">Link it to your pet and print it straight away: put it on the collar today, and anyone who scans it alerts you. Your engraved tag will follow; we'll e-mail you about it.</p>
      <button class="btn sm primary" id="freeTagGo" style="align-self:flex-start">${ico("print")} Link to my pet &amp; print</button>`}
  </div>`;
}
async function printFreeTag(pet, tagId) {
  if (!pet) return;
  const c = pet.contact || {};
  const url = petUrl(Object.assign({}, pet, { tagId: tagId || pet.tagId }));
  try { toast("Making your QR tags…"); await S.P.download(`${pet.name}-qr-tag-${tagId || pet.tagId}.pdf`, await PrintKit.tagSheetPdf(pet, url, c.showPhone ? c.phone : "")); }
  catch (e) { toast("Couldn't save the PDF here"); }
}
function bindFreeTag() {
  const ft = (myProfile() || {}).freeTag; if (!ft) return;
  if ($("#freeTagPrint")) $("#freeTagPrint").onclick = () => { const t = S.tags.find((x) => x.id === ft.tagId); printFreeTag(t && petById(t.petId), ft.tagId); };
  if ($("#freeTagGo")) $("#freeTagGo").onclick = () => (myPets().length
    ? activateForm(myPets(), true, ft.tagId, (pet, id) => printFreeTag(pet, id))
    : (toast("Add your pet first, then link and print the tag"), petForm()));
}
async function adminInvites() {
  const box = $("#admInv"); if (!box) return;
  const list = await S.P.admin.invites().catch(() => []);
  const lab = { open: ["home", "Not used yet"], used: ["found", "Claimed"], expired: ["general", "Expired"] };
  $("#invList").innerHTML = list.length ? list.map((x) => `<div class="row between" style="gap:8px;flex-wrap:wrap;border-top:1px solid var(--line);padding-top:8px">
      <span><b>${esc(x.note || x.code)}</b> <span class="tag ${(lab[x.status] || lab.expired)[0]}">${(lab[x.status] || lab.expired)[1]}</span><br>
      <span class="small muted">${x.status === "used" ? `${esc(x.name)} · ${esc(x.email)} · ${esc(x.neighborhood)} · tag ${esc(x.tagId)}${x.tagActivated ? " (linked to a pet)" : ""} · ${timeAgo(x.usedAt)}` : `made ${timeAgo(x.at)} · ${esc(x.url)}`}</span></span>
      ${x.status === "open" ? `<button class="btn sm" data-invcopy="${esc(x.url)}">Copy link</button>` : ""}</div>`).join("") : `<p class="small muted" style="margin:0">No links yet.</p>`;
  $$("[data-invcopy]").forEach((b) => (b.onclick = () => navigator.clipboard.writeText(b.dataset.invcopy).then(() => toast("Link copied"), () => toast(b.dataset.invcopy))));
}
function adminInviteResult(r, note) {
  const reply = `So sorry about your pet. TrackMyPet can send a free lost-pet alert to neighbours nearby and make a printable flyer. Sign up with this link and you'll also get a free QR collar tag for when they're home: ${r.url}`;
  $("#invOut").innerHTML = `<div class="card pad stack-sm invout">
    <div class="row" style="gap:16px;align-items:flex-start;flex-wrap:wrap"><div class="qrbox" style="margin:0">${PrintKit.qrSvg(r.url, 132)}</div>
    <div class="stack-sm" style="flex:1;min-width:220px"><b>One-time link${note ? " · " + esc(note) : ""}</b>
      <input class="in" readonly value="${esc(r.url)}" onclick="this.select()" aria-label="Invite link">
      <div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn sm primary" id="invCopy">Copy link</button><button class="btn sm" id="invQr">Download QR (PNG)</button><a class="btn sm" target="_blank" rel="noopener" href="https://nextdoor.com/sharekit/?source=trackmypet&body=${encodeURIComponent(reply)}">Open Nextdoor</a></div>
      <span class="small muted">Works for one sign-up (that person gets one free tag), then becomes a normal sign-up link. Free-tag offer ends ${new Date(r.expiresAt).toLocaleDateString()}.</span></div></div>
    <label class="lbl" for="invReply">Reply to paste under the Nextdoor post</label><textarea class="in" id="invReply" rows="3">${esc(reply)}</textarea>
    <button class="btn sm" id="invCopyReply" style="align-self:flex-start">Copy reply</button></div>`;
  const copy = (t, m) => navigator.clipboard.writeText(t).then(() => toast(m), () => toast("Select it and copy"));
  $("#invCopy").onclick = () => copy(r.url, "Link copied");
  $("#invCopyReply").onclick = () => copy($("#invReply").value, "Reply copied: paste it on Nextdoor");
  $("#invQr").onclick = async () => { const blob = await (await fetch(PrintKit.qrPng(r.url, 800))).blob(); await S.P.download(`trackmypet-invite-${r.code}.png`, blob); };
}

/* ------------------------------------------------------------------ found-pet help: shelters, rescues, fosters */
function regionFor(zip, town) {
  const R = (window.TMP_RESOURCES || {}).regions || [];
  const z = String(zip || "").trim().slice(0, 5), t = norm(town);
  return R.find((r) => r.zips.includes(z)) || R.find((r) => t && r.towns.some((x) => t.includes(x))) || null;
}
function placeCard(pl) {
  const maps = pl.address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(pl.address)}` : "";
  return `<div class="card pad stack-sm place">
    <div class="row between" style="align-items:flex-start"><b>${esc(pl.name)}</b>${pl.nokill ? `<span class="tag home">No-kill</span>` : ""}</div>
    <div class="small">${esc(pl.what)}</div>
    ${pl.address ? `<div class="small muted">${ico("pin")} ${esc(pl.address)}</div>` : ""}
    <div class="row" style="gap:8px;flex-wrap:wrap">${pl.phone ? `<a class="btn sm primary" href="${esc(telHref(pl.phone))}">${ico("phone")} ${esc(pl.phone)}</a>` : ""}${maps ? `<a class="btn sm" href="${esc(maps)}" target="_blank" rel="noopener">Directions</a>` : ""}${pl.url ? `<a class="btn sm" href="${esc(pl.url)}" target="_blank" rel="noopener">Website</a>` : ""}</div>
  </div>`;
}
routes.shelters = function (zipArg) {
  const me = myProfile() || {};
  const zip = zipArg || S.shelterZip || me.zip || "";
  const reg = regionFor(zip, me.neighborhood);
  const res = window.TMP_RESOURCES || { regions: [], everywhere: [] };
  const group = (kind) => reg ? reg.places.filter((p) => p.kind === kind) : [];
  $("#view").innerHTML = `<div class="stack">
    <h1>Where to take a found pet</h1>
    <form id="shz" class="row" style="gap:8px;flex-wrap:nowrap"><input class="in" id="shzIn" name="zip" inputmode="numeric" placeholder="Your ZIP code" value="${esc(zip)}" aria-label="ZIP code"><button class="btn primary">Show</button></form>
    <div class="card pad stack-sm"><h3>Found a pet? Do this first</h3>
      <ol class="small" style="margin:0;padding-left:20px;display:grid;gap:6px">
        <li>Keep them safe, with water, away from traffic. Don't chase a scared pet.</li>
        <li>Check the collar. Scan any QR tag with your phone camera: the owner is alerted straight away.</li>
        <li>Report it with a photo in <a href="#found">I found a pet</a>. We check it against every registered pet.</li>
        <li>Report it to your local animal shelter too: owners search there first. Any vet or shelter can scan for a microchip.</li>
      </ol>
      ${reg && reg.holdNote ? `<p class="small muted" style="margin:0">${esc(reg.holdNote)}</p>` : ""}</div>
    ${reg ? `<h2>${esc(reg.name)}</h2>
      <h3 style="margin:0">Report it here</h3>${group("report").map(placeCard).join("")}
      ${group("rescue").length ? `<h3 style="margin:0">No-kill shelters &amp; rescues</h3>${group("rescue").map(placeCard).join("")}` : ""}
      ${group("foster").length ? `<h3 style="margin:0">Foster volunteering</h3>${group("foster").map(placeCard).join("")}` : ""}`
    : `<div class="card pad stack-sm"><h3>${zip ? "We don't have local listings for " + esc(zip) + " yet" : "Enter your ZIP code"}</h3><p class="small muted" style="margin:0">Search the web for your city or county "animal control" or "animal services": that's where found strays are reported and owners look first. We're adding areas as TrackMyPet grows.</p></div>`}
    <h3 style="margin:0">Also list it online (free)</h3>${(res.everywhere || []).map(placeCard).join("")}
    <p class="small muted">Hours and services change; check the website or call before you go. Shelter or rescue missing? <a href="#feedback">Tell us</a>.</p>
  </div>`;
  $("#shz").addEventListener("submit", (e) => { e.preventDefault(); S.shelterZip = $("#shzIn").value.trim(); routes.shelters(S.shelterZip); });
};

/* ------------------------------------------------------------------ "On my walk": walkers, sitters and trainers */
const WALK_MINUTES = 120, WALK_RADIUS_M = 1600;
function onWalk() { const w = (myProfile() || {}).onWalk; return w && w.until > Date.now() ? w : null; }
function walkCard() {
  const me = myProfile(); if (!me || !me.proRole) return "";
  const w = onWalk();
  if (!w) return `<div class="card pad stack-sm walkcard"><div class="row between"><h3 style="margin:0">${ico("pin")} On a walk?</h3><span class="tag general">${esc({ walker: "Dog walker", sitter: "Pet sitter", trainer: "Trainer" }[me.proRole] || "Pro")}</span></div>
    <p class="small muted" style="margin:0">Get alerts for lost pets within about a mile of where you're walking, for the next 2 hours.</p>
    <button class="btn primary" id="walkGo">Start my walk</button></div>`;
  const near = S.posts.filter((p) => p.type === "lost" && p.status !== "reunited" && hasXY(p)).map((p) => ({ p, m: metersBetween(w, p) })).filter((x) => x.m <= WALK_RADIUS_M).sort((a, b) => a.m - b.m);
  const end = new Date(w.until).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  return `<div class="card pad stack-sm walkcard on"><div class="row between"><h3 style="margin:0">${ico("pin")} You're on a walk</h3><button class="btn sm" id="walkStop">End walk</button></div>
    <p class="small muted" style="margin:0">Lost-pet alerts within about a mile until ${esc(end)}.</p>
    ${near.length ? `<b class="small">Keep an eye out for:</b>${near.slice(0, 4).map(({ p, m }) => `<a class="row walkpet" href="#post-${esc(p.id)}">${photoOrPh(p.photo || ((petById(p.petId) || {}).photos || [])[0], "", p.petName)}<span><b>${esc(p.petName || "Lost " + (p.species || "pet"))}</b><br><span class="small muted">${(m / 1609.34).toFixed(1)} mi · ${esc(p.where || "")}</span></span></a>`).join("")}`
      : `<p class="small" style="margin:0">No lost pets reported near you right now.</p>`}</div>`;
}
function hereNow() {
  return new Promise((ok, no) => {
    if (!navigator.geolocation) return no(new Error("no geolocation"));
    navigator.geolocation.getCurrentPosition((p) => ok({ lat: p.coords.latitude, lng: p.coords.longitude }), no, { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
  });
}
async function startWalk() {
  let at;
  try { at = await hereNow(); } catch (e) { toast("Allow location so we can alert you about pets near your walk"); return; }
  const ok = await guard(() => S.P.update("profiles", S.me, { onWalk: { lat: at.lat, lng: at.lng, until: Date.now() + WALK_MINUTES * 60e3, startedAt: Date.now() } }), "Walk started: you'll get alerts for lost pets nearby");
  if (ok) watchWalk();
}
async function stopWalk() { stopWatch(); await guard(() => S.P.update("profiles", S.me, { onWalk: null }), "Walk ended"); }
function stopWatch() { if (S.walkWatch != null && navigator.geolocation) navigator.geolocation.clearWatch(S.walkWatch); S.walkWatch = null; }
function watchWalk() {
  if (!navigator.geolocation || S.walkWatch != null) return;
  S.walkWatch = navigator.geolocation.watchPosition((p) => {
    const w = onWalk(); if (!w) return stopWatch();
    const at = { lat: p.coords.latitude, lng: p.coords.longitude };
    if (metersBetween(w, at) < 150 || Date.now() - (S.walkSentAt || 0) < 120e3) return; // update every 2 min / 150 m at most
    S.walkSentAt = Date.now();
    S.P.update("profiles", S.me, { onWalk: Object.assign({}, w, at) }).catch(() => {});
  }, () => {}, { enableHighAccuracy: true, maximumAge: 60000 });
}
function bindWalkCard() {
  if ($("#walkGo")) $("#walkGo").onclick = startWalk;
  if ($("#walkStop")) $("#walkStop").onclick = stopWalk;
  if (onWalk()) watchWalk();
}

routes.alerts = function () {
  const near = S.alertsCache || (S.alertsCache = neighbourhoodAlerts());
  const notes = S.notes.slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  const kindTag = { walk: ["lost", "Near your walk"], message: ["general", "Message"], match: ["found", "Photo match"], sighting: ["sighting", "Sighting"], qr: ["lost", "Tag scan"], found: ["found", "Found"], claim: ["found", "Owner claim"], comment: ["general", "Comment"], zone: ["lost", "Safe zone"], system: ["general", "Update"] };
  $("#view").innerHTML = `<div class="stack">
    <div class="row between"><h1>Alerts</h1>${notes.some((n) => !n.read) ? `<button class="btn sm" id="readAll">Mark all read</button>` : ""}</div>
    ${near.length ? `<div class="card pad stack-sm"><h3>New in ${esc((myProfile() || {}).neighborhood || "your area")}</h3>${near.map((p) => `<a href="#post-${esc(p.id)}" class="row" style="text-decoration:none;color:inherit;flex-wrap:nowrap"><span class="tag ${esc(p.type)}">${esc(p.type)}</span><span><b>${esc(p.petName || p.species || "Pet")}</b> · ${esc(p.where || "")} <span class="small muted">${timeAgo(p.createdAt)}</span></span></a>`).join("")}</div>` : ""}
    ${notes.length ? notes.map((n) => { const [cls, lab] = kindTag[n.kind] || ["general", n.kind]; return `<div class="card pad stack-sm" style="${n.read ? "" : "border-left:4px solid var(--teal)"}">
      <div class="row between"><span class="tag ${cls}">${esc(lab)}</span><span class="small muted">${timeAgo(n.createdAt)}</span></div>
      <b>${esc(n.title)}</b>${n.body ? `<div style="white-space:pre-wrap">${esc(n.body)}</div>` : ""}
      ${n.scamRisk ? `<div class="banner bad small">${ico("flag")} <b>Careful:</b> this message mentions payment or codes. Never pay or share a code before you have your pet back, and meet in a public place.</div>` : ["message", "found", "qr", "claim"].includes(n.kind) ? `<p class="small muted" style="margin:0">${ico("flag")} Never send money before you have your pet back.</p>` : ""}
      ${n.photo ? photoOrPh(n.photo, "", "Photo").replace("<img ", '<img style="max-height:240px;border-radius:12px;object-fit:cover" ') : ""}
      ${n.fromPhone || n.fromEmail ? `<div class="row small"><b>${esc(n.fromName || "Contact")}:</b>${n.fromPhone ? `<span class="nowrap">${esc(n.fromPhone)}</span> <a class="btn sm primary" href="${esc(smsHref(n.fromPhone))}">Text</a> <a class="btn sm" href="${esc(telHref(n.fromPhone))}">Call</a>` : ""}${n.fromEmail ? `<span style="overflow-wrap:anywhere">${esc(n.fromEmail)}</span> <a class="btn sm" href="${esc(mailHref(n.fromEmail, "TrackMyPet"))}">E-mail</a>` : ""}</div>` : ""}
      <div class="row">${n.from && n.from !== "guest" && n.from !== S.me && ["message", "found", "sighting", "qr", "claim", "match"].includes(n.kind) ? `<button class="btn sm primary" data-reply="${esc(n.id)}">Reply</button><button class="btn sm ghost" data-block="${esc(n.from)}" data-name="${esc(n.fromName || "")}">Block</button>` : ""}${n.postId ? `<a class="btn sm" href="#post-${esc(n.postId)}">Open post</a>` : ""}${n.petId ? `<a class="btn sm" href="#pet-${esc(n.petId)}">Pet profile</a>` : ""}${!n.read ? `<button class="btn sm ghost" data-read="${esc(n.id)}">Mark read</button>` : ""}</div></div>`; }).join("")
      : `<div class="card empty">${speciesIcon()}<p><b>No alerts yet.</b><br>Sightings, photo matches and tag scans for your pets show up here.</p></div>`}
    ${!S.P.sendsRealMessages ? `<p class="small muted">In this hosted preview, alerts arrive in the app. The deployable server in the repo also sends them by SMS (Twilio) and e-mail (SendGrid).</p>` : ""}
  </div>`;
  $$("[data-read]").forEach((b) => (b.onclick = () => guard(() => S.P.update("notifications", b.dataset.read, { read: true }))));
  $$("[data-reply]").forEach((b) => (b.onclick = () => {
    const n = notes.find((x) => x.id === b.dataset.reply); if (!n) return;
    openModal(`Reply to ${n.fromName || "them"}`, `<div class="stack">${messageFormHtml("rp")}${SCAM_TIP}</div>`, () => bindMessageForm("rp", n.from, { postId: n.postId || "", petId: n.petId || "", title: `Reply from ${(myProfile() || {}).displayName || "a neighbour"}` }, closeModal));
  }));
  $$("[data-block]").forEach((b) => (b.onclick = () => blockUser(b.dataset.block, b.dataset.name)));
  if ($("#readAll")) $("#readAll").onclick = async () => { for (const n of notes.filter((x) => !x.read)) await S.P.update("notifications", n.id, { read: true }).catch(() => {}); };
  const me = myProfile();
  if (me && near.length && S.canWrite) S.P.update("profiles", S.me, { alertsSeenAt: now() }).catch(() => {});
};

/* ------------------------------------------------------------------ tags / live location */
const DEFAULT_HOME = { lat: 37.5072, lng: -122.2605 }; // San Carlos, CA
function metersBetween(a, b) {
  const R = 6371000, toR = Math.PI / 180;
  const dLat = (b.lat - a.lat) * toR, dLng = (b.lng - a.lng) * toR;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * toR) * Math.cos(b.lat * toR) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function fmtDist(m) { return m < 1000 ? Math.round(m) + " m" : (m / 1000).toFixed(m < 10000 ? 1 : 0) + " km"; }
function tagMap(tag) {
  const home = (tag.safeZone && tag.safeZone.lat != null) ? tag.safeZone : DEFAULT_HOME;
  const r = (tag.safeZone && tag.safeZone.radius) || 150;
  const pts = (tag.history || []).slice(-40);
  const proj = (p) => ({ x: (p.lng - home.lng) * Math.cos(home.lat * Math.PI / 180) * 111320, y: -(p.lat - home.lat) * 110540 });
  const P = pts.map(proj);
  const span = Math.max(r * 1.6, ...P.map((p) => Math.hypot(p.x, p.y) * 1.25), 120);
  const W = 400, H = 300, k = (H / 2) / span;
  const X = (x) => W / 2 + x * k, Y = (y) => H / 2 + y * k;
  const last = P[P.length - 1];
  let streets = "";
  for (let i = -6; i <= 6; i++) { streets += `<line x1="${W / 2 + i * 46}" y1="0" x2="${W / 2 + i * 46 + 18}" y2="${H}" /><line x1="0" y1="${H / 2 + i * 40}" x2="${W}" y2="${H / 2 + i * 40 - 10}" />`; }
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Map of ${esc(tag.petName || "pet")}'s recent locations">
    <g class="streets" stroke-width="9" opacity=".9">${streets}</g>
    <rect class="park" x="${W * 0.62}" y="${H * 0.08}" width="${W * 0.22}" height="${H * 0.2}" rx="10"/>
    <circle cx="${X(0)}" cy="${Y(0)}" r="${r * k}" fill="rgb(0 163 180 / .12)" stroke="#00a3b4" stroke-width="2" stroke-dasharray="6 5"/>
    <g transform="translate(${X(0) - 11},${Y(0) - 11})"><rect width="22" height="22" rx="6" fill="#073b4c"/><path d="M5 12l6-5 6 5v6H5z" fill="#fff"/></g>
    ${P.length > 1 ? `<polyline points="${P.map((p) => `${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`).join(" ")}" fill="none" stroke="#ef2b2d" stroke-width="3" stroke-linejoin="round" stroke-linecap="round" opacity=".8"/>` : ""}
    ${last ? `<circle class="pulse" cx="${X(last.x)}" cy="${Y(last.y)}" r="14" fill="#ef2b2d"/><circle cx="${X(last.x)}" cy="${Y(last.y)}" r="8" fill="#ef2b2d" stroke="#fff" stroke-width="3"/>` : ""}
    <text x="10" y="${H - 10}" font-size="12" fill="currentColor" opacity=".7">Safe zone ${fmtDist(r)} · scale ${fmtDist(span)} to edge</text>
  </svg>`;
}

routes.tags = function () {
  const mine = S.tags.filter((t) => t.ownerId === S.me);
  const pets = myPets();
  if (!isPremium()) {
    $("#view").innerHTML = `<div class="stack">
      <h1>Live tags</h1>
      <div class="card pad stack ${PREMIUM_LIVE ? "" : "greyed"}">
        ${tagIllustration()}
        <h2>See where your pet is, live</h2>
        <p style="margin:0">The TrackMyPet Live Tag clips onto any collar. It reports GPS location over LTE-M, alerts you the moment your pet leaves its safe zone, and switches to 10-second updates in Lost Mode. Anyone who finds your pet can scan its QR code to alert you.</p>
        <div class="row">${PREMIUM_LIVE ? `<a class="btn primary" href="#plans">Get Premium — tag included with annual plan</a>` : `<span class="tag soon-tag">Coming soon with Premium</span>${waitlistButton()}`}</div>
      </div>
      <div class="card pad stack-sm"><div class="row between"><h3>Engraved ID tag</h3><button class="btn sm primary" id="actId">Activate an ID tag</button></div>
        <p class="small muted" style="margin:0">Got a TrackMyPet ID tag? Enter the ID engraved on the back (TMP-XXXX-XXXX) and choose your pet. Every scan alerts you.</p>
        ${mine.map((t) => { const p = petById(t.petId) || {}; return `<div class="row between" style="border-top:1px solid var(--line);padding-top:8px"><span><b>${esc(t.id)}</b> · ${esc(p.name || "no pet")} <span class="small muted">· ${(t.scans || []).length} scans</span></span><button class="btn sm ghost" data-unid="${esc(t.id)}">Unlink</button></div>`; }).join("")}
      </div>
      <div class="card pad stack-sm"><h3>Free: print your own QR collar tag</h3><p class="small muted" style="margin:0">Every pet gets a QR code. Print a sheet of tags, laminate one and attach it to the collar — scans alert you instantly.</p>
        <div class="row">${pets.length ? pets.map((p) => `<button class="btn sm" data-qr="${esc(p.id)}">${esc(p.name)} QR tags (PDF)</button>`).join("") : `<a class="btn sm" href="#pets">Add a pet first</a>`}</div></div>
    </div>`;
    $("#actId").onclick = () => (pets.length ? activateForm(pets, true) : toast("Add a pet first"));
    $$("[data-unid]").forEach((b) => (b.onclick = () => { const t = S.tags.find((x) => x.id === b.dataset.unid); if (t) confirmBox("Unlink this tag?", "Scans will stop alerting you until you activate it again.", "Unlink", () => guard(async () => { if (t.petId && petById(t.petId)) await S.P.update("pets", t.petId, { tagId: "" }); await S.P.remove("tags", t.id); }, "Tag unlinked")); }));
    $$("[data-qr]").forEach((b) => (b.onclick = async () => { const p = petById(b.dataset.qr); const c = p.contact || {}; try { await S.P.download(`${p.name}-qr-tags.pdf`, await PrintKit.tagSheetPdf(p, petUrl(p), c.showPhone ? c.phone : "")); } catch (e) { toast("Couldn't save the PDF here"); } }));
    return;
  }
  $("#view").innerHTML = `<div class="stack">
    <div class="row between"><h1>Live tags</h1><button class="btn primary" id="actBtn">+ Activate a tag</button></div>
    ${mine.filter((t) => t.kind === "id").length ? `<div class="card pad small">ID tags: ${mine.filter((t) => t.kind === "id").map((t) => `<b>${esc(t.id)}</b> (${esc((petById(t.petId) || {}).name || "—")}, ${(t.scans || []).length} scans)`).join(" · ")}</div>` : ""}
    ${mine.filter((t) => t.kind !== "id").length ? mine.filter((t) => t.kind !== "id").map((t) => tagCard(t)).join("") : `<div class="card pad stack">${tagIllustration()}<p>Activate the tag that came with your membership: enter the ID printed on the back (TMP-XXXX-XXXX) and choose the pet wearing it.</p></div>`}
  </div>`;
  $("#actBtn").onclick = () => activateForm(pets);
  mine.filter((t) => t.kind !== "id").forEach((t) => bindTag(t));
};

function tagCard(t) {
  const pet = petById(t.petId) || {};
  const lp = t.lastPing;
  const home = t.safeZone && t.safeZone.lat != null ? t.safeZone : null;
  const dist = lp && home ? metersBetween(home, lp) : null;
  const outside = dist != null && dist > (t.safeZone.radius || 150);
  return `<div class="card pad stack" id="tag-${esc(t.id)}">
    <div class="row between"><div class="row">${photoOrPh((pet.photos || [])[0], "", pet.name).replace('class="', 'style="width:48px;height:48px;border-radius:99px;object-fit:cover" class="')}<div><b>${esc(pet.name || "Unassigned")}</b><div class="small muted">Tag ${esc(t.id)}</div></div></div>
    ${t.lostMode ? `<span class="tag lost">LOST MODE · 10 s updates</span>` : outside ? `<span class="tag lost">Outside safe zone</span>` : `<span class="tag home">In safe zone</span>`}</div>
    <div class="map">${tagMap(Object.assign({ petName: pet.name }, t))}</div>
    <div class="stats4">
      <div class="stat"><b>${lp ? timeAgo(lp.at) : "—"}</b><span>last update</span></div>
      <div class="stat"><b>${dist != null ? fmtDist(dist) : "—"}</b><span>from home</span></div>
      <div class="stat"><b>${lp && lp.battery != null ? Math.round(lp.battery) + "%" : "—"}</b><span>battery</span></div>
      <div class="stat"><b>${(t.scans || []).length}</b><span>QR scans</span></div>
    </div>
    <div class="row">
      ${lp ? `<a class="btn sm" href="https://www.google.com/maps/search/?api=1&query=${lp.lat.toFixed(6)},${lp.lng.toFixed(6)}" target="_blank" rel="noopener">Open in Maps</a>` : ""}
      <button class="btn sm ${t.lostMode ? "" : "red"}" data-lm="${esc(t.id)}">${t.lostMode ? "Turn off Lost Mode" : "Turn on Lost Mode"}</button>
      <button class="btn sm" data-zone="${esc(t.id)}">Safe zone</button>
      ${S.P.mode === "server" ? `<button class="btn sm" data-devkey="${esc(t.id)}">Device setup</button>` : ""}
      <button class="btn sm ghost" data-unlink="${esc(t.id)}">Unlink</button>
    </div>
    <details id="sim-${esc(t.id)}"><summary class="small" style="cursor:pointer;font-weight:700">Tag simulator (demo — no hardware needed)</summary>
      <p class="small muted">Real tags POST their position to <code>/api/tags/${esc(t.id)}/ping</code> on the TrackMyPet server. Here you can simulate it.</p>
      <div class="row"><button class="btn sm" data-sim="home" data-t="${esc(t.id)}">Ping at home</button><button class="btn sm" data-sim="walk" data-t="${esc(t.id)}">Simulate a walk</button><button class="btn sm red" data-sim="escape" data-t="${esc(t.id)}">Simulate an escape</button></div>
    </details>
  </div>`;
}

function bindTag(t) {
  const root = document.getElementById("tag-" + t.id); if (!root) return;
  root.addEventListener("click", async (e) => {
    const b = e.target.closest("button"); if (!b) return;
    const tag = S.tags.find((x) => x.id === t.id) || t;
    if (b.dataset.lm) await guard(() => S.P.update("tags", tag.id, { lostMode: !tag.lostMode }), tag.lostMode ? "Lost Mode off" : "Lost Mode on — updates every 10 seconds");
    if (b.dataset.zone) zoneForm(tag);
    if (b.dataset.devkey) deviceSetup(tag);
    if (b.dataset.unlink) confirmBox("Unlink this tag?", "Live location stops showing for this pet until you activate the tag again.", "Unlink", async () => { await guard(async () => { if (tag.petId && petById(tag.petId)) await S.P.update("pets", tag.petId, { tagId: "" }); await S.P.remove("tags", tag.id); }, "Tag unlinked"); });
    if (b.dataset.sim) simulate(tag, b.dataset.sim);
  });
}

async function simulate(tag, kind) {
  const home = tag.safeZone && tag.safeZone.lat != null ? tag.safeZone : DEFAULT_HOME;
  const r = (tag.safeZone && tag.safeZone.radius) || 150;
  const start = tag.lastPing || { lat: home.lat, lng: home.lng };
  const pts = [];
  const mLat = 1 / 110540, mLng = 1 / (111320 * Math.cos(home.lat * Math.PI / 180));
  let p = { lat: start.lat, lng: start.lng };
  if (kind === "home") pts.push({ lat: home.lat + (Math.random() - 0.5) * 20 * mLat, lng: home.lng + (Math.random() - 0.5) * 20 * mLng });
  else {
    const steps = kind === "walk" ? 8 : 7, stride = kind === "walk" ? r * 0.18 : r * 0.45;
    let ang = Math.random() * Math.PI * 2;
    for (let i = 0; i < steps; i++) {
      ang += (Math.random() - 0.5) * 0.9;
      p = { lat: p.lat + Math.sin(ang) * stride * mLat, lng: p.lng + Math.cos(ang) * stride * mLng };
      if (kind === "walk" && metersBetween(home, p) > r * 0.85) { ang += Math.PI; }
      pts.push(p);
    }
  }
  const t0 = now(), interval = tag.lostMode ? 10e3 : 120e3;
  const stamped = pts.map((q, i) => ({ lat: +q.lat.toFixed(6), lng: +q.lng.toFixed(6), at: t0 - (pts.length - 1 - i) * interval }));
  const battery = Math.max(5, ((tag.lastPing && tag.lastPing.battery) || 96) - Math.random() * 1.5);
  const last = Object.assign({ battery: +battery.toFixed(1) }, stamped[stamped.length - 1]);
  const history = (tag.history || []).concat(stamped).slice(-120);
  const ok = await guard(() => S.P.update("tags", tag.id, { lastPing: last, history }));
  if (!ok) return;
  const wasOut = tag.lastPing && metersBetween(home, tag.lastPing) > r;
  const isOut = metersBetween(home, last) > r;
  if (isOut && !wasOut) {
    const pet = petById(tag.petId) || {};
    await notify(S.me, { kind: "zone", title: `${pet.name || "Your pet"} left the safe zone`, body: `Now ${fmtDist(metersBetween(home, last))} from home. Turn on Lost Mode for 10-second updates.`, petId: tag.petId });
    toast(`${pet.name || "Pet"} left the safe zone — alert sent`);
  }
}

async function deviceSetup(tag) {
  let k;
  try { k = await S.P.tagKey(tag.id); } catch (e) { toast("Couldn't load the device key"); return; }
  const row = (label, val) => `<div class="field"><span class="lbl">${esc(label)}</span><div class="row" style="flex-wrap:nowrap"><input class="in" readonly value="${esc(val)}" onclick="this.select()" style="font-family:ui-monospace,monospace;font-size:14px"><button type="button" class="btn sm" data-copy="${esc(val)}">Copy</button></div></div>`;
  openModal("Set up your tag hardware", `<div class="stack">
    <p class="small muted" style="margin:0">Put these three values in the tag firmware's <code>prj.conf</code> (see <b>hardware/firmware/README.md</b> in the repo), then build and flash it. The tag signs every location report with its device key.</p>
    ${row("CONFIG_TMP_SERVER_HOST", k.host)}
    ${row("CONFIG_TMP_TAG_ID", k.tagId)}
    ${k.signed ? row("CONFIG_TMP_DEVICE_KEY", k.deviceKey) : `<div class="banner warn small">The server has no <code>TAG_SECRET</code> set, so pings aren't signature-checked. Add TAG_SECRET on the server for real use.</div>`}
    <p class="small muted" style="margin:0">Keep the device key private: anyone who has it can report this tag's location.</p></div>`, (root) => {
    $$("[data-copy]", root).forEach((b) => (b.onclick = async () => { try { await navigator.clipboard.writeText(b.dataset.copy); toast("Copied"); } catch (e) { b.previousElementSibling.select(); } }));
  });
}
function zoneForm(tag) {
  const z = tag.safeZone || {};
  openModal("Safe zone", `<form id="zf" class="stack">
    <p class="small muted" style="margin:0">You're alerted when the tag reports a position outside this circle.</p>
    <div class="grid2"><div class="field"><label class="lbl" for="z1">Home latitude</label><input class="in" id="z1" name="lat" inputmode="decimal" value="${esc(z.lat != null ? z.lat : DEFAULT_HOME.lat)}"></div><div class="field"><label class="lbl" for="z2">Home longitude</label><input class="in" id="z2" name="lng" inputmode="decimal" value="${esc(z.lng != null ? z.lng : DEFAULT_HOME.lng)}"></div></div>
    <div class="field"><label class="lbl" for="z3">Radius: <span id="zr">${esc(z.radius || 150)}</span> m</label><input id="z3" name="radius" type="range" min="50" max="1000" step="25" value="${esc(z.radius || 150)}" oninput="document.getElementById('zr').textContent=this.value"></div>
    <div class="row"><button type="button" class="btn sm" id="zHere">Use tag's last position</button><button type="button" class="btn sm" id="zGeo">Use my location</button></div>
    <button class="btn primary">Save safe zone</button></form>`, () => {
    $("#zHere").onclick = () => { if (tag.lastPing) { $("#z1").value = tag.lastPing.lat; $("#z2").value = tag.lastPing.lng; } else toast("No position yet"); };
    $("#zGeo").onclick = () => { try { navigator.geolocation.getCurrentPosition((p) => { $("#z1").value = p.coords.latitude.toFixed(6); $("#z2").value = p.coords.longitude.toFixed(6); }, () => toast("Location isn't available here — type coordinates instead")); } catch (e) { toast("Location isn't available here"); } };
    $("#zf").addEventListener("submit", async (e) => {
      e.preventDefault(); const d = formData(e.target);
      const lat = parseFloat(d.lat), lng = parseFloat(d.lng);
      if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) { toast("Check the coordinates"); return; }
      if (await guard(() => S.P.update("tags", tag.id, { safeZone: { lat, lng, radius: +d.radius } }), "Safe zone saved")) closeModal();
    });
  });
}

function activateForm(pets, idTag, presetId, onDone) {
  if (needAccount("Create a free account (or log in) to activate a tag.")) return;
  const demoId = "TMP-" + Platform.uid().slice(0, 4).toUpperCase() + "-" + Platform.uid().slice(0, 4).toUpperCase();
  openModal("Activate a tag", `<form id="af" class="stack">
    <div class="field"><label class="lbl" for="a1">Tag ID (on the back of the tag)</label><input class="in" id="a1" name="id" required pattern="[A-Za-z0-9\\-]{6,20}" placeholder="TMP-XXXX-XXXX" style="text-transform:uppercase" value="${esc(presetId || "")}"></div>
    ${idTag ? "" : `<button type="button" class="btn sm" id="demoId">No tag yet? Create a demo tag</button>`}
    <div class="field"><label class="lbl" for="a2">Pet wearing it</label><select class="in" id="a2" name="pet" required>${pets.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join("")}</select></div>
    ${pets.length ? "" : `<p class="small">Add a pet first.</p>`}
    <button class="btn primary" ${pets.length ? "" : "disabled"}>Activate</button></form>`, () => {
    if ($("#demoId")) $("#demoId").onclick = () => ($("#a1").value = demoId);
    $("#af").addEventListener("submit", async (e) => {
      e.preventDefault(); const d = formData(e.target);
      const id = d.id.toUpperCase().replace(/[^A-Z0-9-]/g, "");
      if (S.tags.some((t) => t.id === id && t.ownerId !== S.me)) { toast("That tag is registered to someone else"); return; }
      const ok = await guard(async () => {
        await S.P.set("tags", id, { ownerId: S.me, petId: d.pet, kind: idTag ? "id" : "live", activatedAt: now(), lostMode: false, safeZone: { lat: DEFAULT_HOME.lat, lng: DEFAULT_HOME.lng, radius: 150 }, history: [], scans: [], lastPing: null });
        await S.P.update("pets", d.pet, { tagId: id });
      }, "Tag activated");
      if (ok) { closeModal(); if (onDone) onDone(petById(d.pet), id); }
    });
  });
}

function tagIllustration() {
  return `<svg viewBox="0 0 520 200" style="width:100%;height:auto;max-height:220px" role="img" aria-label="Illustration of the TrackMyPet Live Tag on a collar">
    <defs><linearGradient id="tg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#14707d"/><stop offset="1" stop-color="#0a3f48"/></linearGradient></defs>
    <path d="M0 70 Q260 40 520 70 L520 98 Q260 68 0 98Z" fill="#ef2b2d"/>
    <path d="M0 70 Q260 40 520 70" stroke="#fff" stroke-opacity=".35" stroke-width="2" fill="none" stroke-dasharray="6 6"/>
    <rect x="196" y="44" width="128" height="34" rx="8" fill="#9aa3a6"/>
    <ellipse cx="262" cy="136" rx="52" ry="6" fill="#000" opacity=".12"/>
    <g transform="translate(216 60) scale(2)"><rect x="1" y="2" width="44" height="32" rx="7" fill="#000" opacity=".18"/><rect x="0" y="0" width="44" height="32" rx="7" fill="#1f6feb"/><g transform="translate(10.5 -2.4) scale(0.115)"><g fill="none" stroke="#fff" stroke-width="9" stroke-linejoin="round"><path d="M100 84c-21 0-37 15.5-37 35.5C63 146 100 178 100 178s37-32 37-58.5C137 99.5 121 84 100 84z"/><ellipse cx="57" cy="92" rx="11" ry="14.5" transform="rotate(-28 57 92)"/><ellipse cx="81" cy="64" rx="12" ry="16" transform="rotate(-10 81 64)"/><ellipse cx="119" cy="64" rx="12" ry="16" transform="rotate(10 119 64)"/><ellipse cx="143" cy="92" rx="11" ry="14.5" transform="rotate(28 143 92)"/></g><circle cx="100" cy="119.5" r="11" fill="#fff"/></g><path d="M30.8 4.6a4.6 4.6 0 0 1 3.1 3.1M31.4 1.6a7.8 7.8 0 0 1 5.3 5.3" fill="none" stroke="#fff" stroke-width="1" stroke-linecap="round"/><path transform="translate(9.706 23.6)" d="M2.4156 -3.0448000000000004Q2.4992 -3.0448000000000004 2.574 -3.0316Q2.6488 -3.0184 2.6994 -2.9480000000000004Q2.75 -2.8776 2.75 -2.706Q2.75 -2.5388 2.6994 -2.4662Q2.6488 -2.3936 2.5718 -2.3804Q2.4948 -2.3672 2.4112 -2.3672H1.804V-0.35200000000000004Q1.804 -0.25520000000000004 1.7864 -0.16500000000000004Q1.7688000000000001 -0.0748 1.6874000000000002 -0.0176Q1.606 0.0396 1.4036000000000002 0.0396Q1.21 0.0396 1.1264 -0.0198Q1.0428000000000002 -0.0792 1.0274 -0.1694Q1.012 -0.2596 1.012 -0.3564V-2.3672H0.40040000000000003Q0.32120000000000004 -2.3672 0.24420000000000003 -2.3826Q0.16720000000000002 -2.398 0.11660000000000001 -2.4684Q0.066 -2.5388 0.066 -2.7104000000000004Q0.066 -2.8776 0.11660000000000001 -2.9480000000000004Q0.16720000000000002 -3.0184 0.2464 -3.0316Q0.3256 -3.0448000000000004 0.40480000000000005 -3.0448000000000004ZM3.3440000000000003 0.0396Q3.1460000000000004 0.0396 3.0624000000000002 -0.0198Q2.9788 -0.0792 2.9634 -0.1738Q2.9480000000000004 -0.2684 2.9480000000000004 -0.3652V-1.7996Q2.9480000000000004 -1.9008 2.9656000000000002 -1.991Q2.9832 -2.0812 3.0668 -2.1384Q3.1504000000000003 -2.1956 3.3484000000000003 -2.1956Q3.5420000000000003 -2.1956 3.6234 -2.1428000000000003Q3.7048000000000005 -2.0900000000000003 3.7224000000000004 -2.0284Q3.7224000000000004 -2.0196 3.7268000000000003 -2.0152Q3.7576000000000005 -2.0460000000000003 3.8104000000000005 -2.0856000000000003Q3.8764000000000003 -2.1384000000000003 3.971 -2.178Q4.0656 -2.2176 4.1844 -2.2176Q4.224 -2.2176 4.2834 -2.2110000000000003Q4.3428 -2.2044 4.4110000000000005 -2.1868Q4.4792000000000005 -2.1692 4.538600000000001 -2.1340000000000003Q4.598000000000001 -2.0988 4.635400000000001 -2.0416000000000003Q4.6728000000000005 -1.9844000000000002 4.6728000000000005 -1.9008Q4.6728000000000005 -1.6808 4.578200000000001 -1.5268000000000002Q4.483600000000001 -1.3728 4.3296 -1.3728Q4.246 -1.3728 4.210800000000001 -1.3838Q4.1756 -1.3948 4.1602 -1.4058000000000002Q4.1448 -1.4168 4.125 -1.4278Q4.1052 -1.4388 4.0524000000000004 -1.4388Q3.9864000000000006 -1.4388 3.9314000000000004 -1.4234Q3.8764000000000003 -1.4080000000000001 3.8346000000000005 -1.3772000000000002Q3.7928000000000006 -1.3464 3.7708000000000004 -1.3046000000000002Q3.7488 -1.2628000000000001 3.7488 -1.2144000000000001V-0.3564Q3.7488 -0.2596 3.7312000000000003 -0.16720000000000002Q3.7136000000000005 -0.0748 3.6300000000000003 -0.0176Q3.5464 0.0396 3.3440000000000003 0.0396ZM6.6352 0.0308Q6.437200000000001 0.0308 6.3448 -0.0352Q6.2788 -0.0792 6.2612000000000005 -0.132Q6.248 -0.1188 6.2304 -0.1056Q6.1644000000000005 -0.0528 6.058800000000001 -0.011Q5.953200000000001 0.0308 5.7992 0.0308Q5.6012 0.0308 5.4186 -0.05940000000000001Q5.236 -0.1496 5.093 -0.30800000000000005Q4.95 -0.46640000000000004 4.8664000000000005 -0.6666000000000001Q4.7828 -0.8668 4.7828 -1.0868Q4.7828 -1.3024 4.8664000000000005 -1.5004Q4.95 -1.6984000000000001 5.0952 -1.8546Q5.2404 -2.0108 5.4208 -2.101Q5.6012 -2.1912000000000003 5.7992 -2.1912000000000003Q5.9488 -2.1912000000000003 6.0522 -2.1472Q6.1556 -2.1032 6.2216000000000005 -2.0504000000000002Q6.243600000000001 -2.0328 6.2612000000000005 -2.0152Q6.2744 -2.0856000000000003 6.3492 -2.1340000000000003Q6.4416 -2.1956 6.6396 -2.1956Q6.8376 -2.1956 6.9190000000000005 -2.1362Q7.000400000000001 -2.0768 7.018000000000001 -1.9844Q7.0356000000000005 -1.8920000000000001 7.0356000000000005 -1.7952000000000001V-0.3652Q7.0356000000000005 -0.2684 7.018000000000001 -0.17600000000000002Q7.000400000000001 -0.08360000000000001 6.9190000000000005 -0.026400000000000003Q6.8376 0.0308 6.6352 0.0308ZM5.9092 -0.7656000000000001Q5.9928 -0.7656000000000001 6.061 -0.8096000000000001Q6.1292 -0.8536 6.170999999999999 -0.9262Q6.2128 -0.9988 6.2128 -1.0824Q6.2128 -1.1704 6.170999999999999 -1.2408000000000001Q6.1292 -1.3112000000000001 6.0588 -1.3552Q5.9884 -1.3992 5.9004 -1.3992Q5.8124 -1.3992 5.739800000000001 -1.3552Q5.6672 -1.3112000000000001 5.623200000000001 -1.2386000000000001Q5.5792 -1.1660000000000001 5.5792 -1.078Q5.5792 -0.9944000000000001 5.6254 -0.924Q5.6716 -0.8536 5.7463999999999995 -0.8096000000000001Q5.8212 -0.7656000000000001 5.9092 -0.7656000000000001ZM8.4304 0.0616Q8.25 0.0616 8.049800000000001 -0.011000000000000003Q7.849600000000001 -0.08360000000000001 7.6736 -0.22660000000000002Q7.4976 -0.36960000000000004 7.387600000000001 -0.5852Q7.2776000000000005 -0.8008000000000001 7.2776000000000005 -1.0868Q7.2776000000000005 -1.3684 7.387600000000001 -1.5818Q7.4976 -1.7952000000000001 7.6714 -1.936Q7.8452 -2.0768 8.0454 -2.1494Q8.2456 -2.222 8.4216 -2.222Q8.5888 -2.222 8.712 -2.1868Q8.8352 -2.1516 8.9144 -2.1098Q8.9936 -2.068 9.0288 -2.0460000000000003Q9.1168 -1.9932 9.1938 -1.925Q9.270800000000001 -1.8568 9.270800000000001 -1.7424000000000002Q9.270800000000001 -1.6852 9.248800000000001 -1.6258Q9.2268 -1.5664 9.1784 -1.4916Q9.02 -1.2496 8.861600000000001 -1.2496Q8.7912 -1.2496 8.7384 -1.2738Q8.6856 -1.298 8.6416 -1.3288000000000002Q8.5976 -1.3596000000000001 8.547 -1.3838000000000001Q8.4964 -1.4080000000000001 8.4216 -1.4080000000000001Q8.3336 -1.4080000000000001 8.2588 -1.364Q8.184000000000001 -1.32 8.14 -1.2474Q8.096 -1.1748 8.096 -1.0824Q8.096 -0.9900000000000001 8.14 -0.9152Q8.184000000000001 -0.8404 8.2566 -0.7964Q8.3292 -0.7524000000000001 8.4128 -0.7524000000000001Q8.474400000000001 -0.7524000000000001 8.516200000000001 -0.7656000000000001Q8.558 -0.7788 8.58 -0.7942Q8.602 -0.8096000000000001 8.6064 -0.8096000000000001Q8.668000000000001 -0.8448 8.723 -0.8756Q8.778 -0.9064000000000001 8.8352 -0.9064000000000001Q8.91 -0.9064000000000001 8.9892 -0.8514Q9.0684 -0.7964 9.1652 -0.6732Q9.2576 -0.5588000000000001 9.2686 -0.45980000000000004Q9.2796 -0.3608 9.218 -0.275Q9.1564 -0.1892 9.0288 -0.11Q9.015600000000001 -0.10120000000000001 8.938600000000001 -0.05940000000000001Q8.861600000000001 -0.0176 8.734000000000002 0.022Q8.6064 0.0616 8.4304 0.0616ZM11.418000000000001 -0.6864Q11.5808 -0.5412 11.5918 -0.4114Q11.6028 -0.2816 11.444400000000002 -0.1144Q11.325600000000001 0.0088 11.2398 0.046200000000000005Q11.154 0.08360000000000001 11.0704 0.046200000000000005Q10.9868 0.0088 10.8724 -0.09240000000000001L10.3312 -0.5984V-0.3564Q10.3312 -0.2596 10.313600000000001 -0.16720000000000002Q10.296000000000001 -0.0748 10.2146 -0.0176Q10.1332 0.0396 9.930800000000001 0.0396Q9.732800000000001 0.0396 9.6492 -0.0198Q9.5656 -0.0792 9.5502 -0.1716Q9.5348 -0.264 9.5348 -0.3608V-2.8116000000000003Q9.5348 -2.9128000000000003 9.5524 -3.003Q9.57 -3.0932000000000004 9.6536 -3.1526000000000005Q9.737200000000001 -3.212 9.9352 -3.212Q10.1332 -3.212 10.2146 -3.1526000000000005Q10.296000000000001 -3.0932000000000004 10.313600000000001 -3.0008000000000004Q10.3312 -2.9084000000000003 10.3312 -2.8072000000000004V-1.5928L10.705200000000001 -1.9580000000000002Q10.8108 -2.0592 10.903200000000002 -2.0966000000000005Q10.995600000000001 -2.1340000000000003 11.0858 -2.101Q11.176 -2.068 11.2772 -1.9580000000000002Q11.4488 -1.7732 11.4422 -1.6588Q11.4356 -1.5444 11.2772 -1.3860000000000001L10.9208 -1.0736ZM12.152800000000001 0.0352Q11.959200000000001 0.0352 11.875600000000002 -0.022000000000000002Q11.792000000000002 -0.0792 11.774400000000002 -0.1716Q11.756800000000002 -0.264 11.756800000000002 -0.36960000000000004V-2.64Q11.756800000000002 -2.7368 11.774400000000002 -2.827Q11.792000000000002 -2.9172000000000002 11.875600000000002 -2.9766000000000004Q11.959200000000001 -3.036 12.161600000000002 -3.036Q12.298000000000002 -3.036 12.361800000000002 -3.0184Q12.425600000000001 -3.0008000000000004 12.4542 -2.9744Q12.482800000000001 -2.9480000000000004 12.513600000000002 -2.9128000000000003L13.411200000000001 -1.76L14.304400000000001 -2.9084000000000003Q14.348400000000002 -2.9568000000000003 14.385800000000001 -2.9832Q14.423200000000001 -3.0096000000000003 14.487000000000002 -3.0228Q14.550800000000002 -3.036 14.6696 -3.036Q14.867600000000001 -3.036 14.9512 -2.9766000000000004Q15.0348 -2.9172000000000002 15.052400000000002 -2.8248Q15.070000000000002 -2.7324 15.070000000000002 -2.6312V-0.3608Q15.070000000000002 -0.264 15.052400000000002 -0.1716Q15.0348 -0.0792 14.9512 -0.022000000000000002Q14.867600000000001 0.0352 14.665200000000002 0.0352Q14.467200000000002 0.0352 14.383600000000001 -0.024200000000000003Q14.3 -0.08360000000000001 14.2824 -0.17820000000000003Q14.264800000000001 -0.27280000000000004 14.264800000000001 -0.36960000000000004V-1.6192000000000002L13.750000000000002 -0.9196000000000001L13.697200000000002 -0.8536Q13.662 -0.8096000000000001 13.596 -0.7744000000000001Q13.530000000000001 -0.7392000000000001 13.411200000000001 -0.7392000000000001Q13.2924 -0.7392000000000001 13.224200000000002 -0.7744000000000001Q13.156000000000002 -0.8096000000000001 13.120800000000003 -0.8514000000000002Q13.085600000000001 -0.8932000000000001 13.068000000000001 -0.9196000000000001L12.5576 -1.6148V-0.3608Q12.5576 -0.264 12.540000000000001 -0.1716Q12.522400000000001 -0.0792 12.4388 -0.022000000000000002Q12.355200000000002 0.0352 12.152800000000001 0.0352ZM16.024800000000003 0.9416000000000001Q15.8092 0.8448 15.774000000000001 0.7282Q15.738800000000001 0.6116 15.8312 0.4224L16.174400000000002 -0.3432L15.334000000000001 -1.6104Q15.219600000000002 -1.7864000000000002 15.241600000000002 -1.903Q15.2636 -2.0196 15.452800000000002 -2.1384000000000003Q15.659600000000001 -2.266 15.7718 -2.2374Q15.884 -2.2088 16.0028 -2.0284L16.5528 -1.1968L16.9004 -1.9712Q16.992800000000003 -2.178 17.0984 -2.2176Q17.204 -2.2572 17.424 -2.1692Q17.6352 -2.0724 17.672600000000003 -1.9624000000000001Q17.71 -1.8524 17.6264 -1.6676000000000002L16.5484 0.748Q16.4604 0.9548000000000001 16.352600000000002 0.9966Q16.2448 1.0384 16.024800000000003 0.9416000000000001ZM18.282000000000004 0.0352Q18.084000000000003 0.0352 18.000400000000003 -0.024200000000000003Q17.916800000000002 -0.08360000000000001 17.8992 -0.17820000000000003Q17.881600000000002 -0.27280000000000004 17.881600000000002 -0.36960000000000004V-2.64Q17.881600000000002 -2.7368 17.8992 -2.8292Q17.916800000000002 -2.9216 18.000400000000003 -2.981Q18.084000000000003 -3.0404 18.286400000000004 -3.0404H19.162000000000003Q19.329200000000004 -3.0404 19.522800000000004 -2.9722Q19.716400000000004 -2.9040000000000004 19.890200000000004 -2.7632000000000003Q20.064000000000004 -2.6224000000000003 20.174000000000003 -2.4112Q20.284000000000002 -2.2 20.284000000000002 -1.9096000000000002Q20.284000000000002 -1.6236000000000002 20.174000000000003 -1.4124Q20.064000000000004 -1.2012 19.890200000000004 -1.0626Q19.716400000000004 -0.924 19.522800000000004 -0.8558000000000001Q19.329200000000004 -0.7876000000000001 19.157600000000002 -0.7876000000000001H18.6868V-0.3652Q18.6868 -0.2684 18.669200000000004 -0.17600000000000002Q18.651600000000002 -0.08360000000000001 18.568 -0.024200000000000003Q18.4844 0.0352 18.282000000000004 0.0352ZM18.6868 -1.5928H19.162000000000003Q19.2192 -1.5928 19.294000000000004 -1.6214Q19.368800000000004 -1.6500000000000001 19.426000000000002 -1.7204000000000002Q19.483200000000004 -1.7908000000000002 19.483200000000004 -1.9140000000000001Q19.483200000000004 -2.0064 19.439200000000003 -2.079Q19.395200000000003 -2.1516 19.3226 -2.1934000000000005Q19.250000000000004 -2.2352000000000003 19.157600000000002 -2.2352000000000003H18.6868ZM21.612800000000004 0.08800000000000001Q21.282800000000005 0.08800000000000001 21.054000000000006 -0.019800000000000005Q20.825200000000006 -0.12760000000000002 20.684400000000004 -0.3014Q20.543600000000005 -0.4752 20.477600000000002 -0.6776Q20.411600000000004 -0.88 20.411600000000004 -1.0692000000000002Q20.411600000000004 -1.4168 20.565600000000003 -1.6808Q20.719600000000003 -1.9448 20.992400000000004 -2.0944000000000003Q21.265200000000004 -2.244 21.617200000000004 -2.244Q21.890000000000004 -2.244 22.083600000000004 -2.156Q22.277200000000004 -2.068 22.398200000000003 -1.9316Q22.519200000000005 -1.7952000000000001 22.576400000000007 -1.6412Q22.633600000000005 -1.4872 22.633600000000005 -1.3552000000000002Q22.633600000000005 -1.1044 22.510400000000004 -0.9724Q22.387200000000004 -0.8404 22.193600000000004 -0.8404H21.256400000000006Q21.274000000000004 -0.77 21.329000000000004 -0.7194Q21.384000000000004 -0.6688000000000001 21.467600000000004 -0.6402000000000001Q21.551200000000005 -0.6116 21.648000000000003 -0.6116Q21.744800000000005 -0.6116 21.819600000000005 -0.6226Q21.894400000000005 -0.6336 21.949400000000004 -0.6512Q22.004400000000004 -0.6688000000000001 22.050600000000003 -0.6864000000000001Q22.096800000000005 -0.7040000000000001 22.134200000000007 -0.7150000000000001Q22.171600000000005 -0.7260000000000001 22.206800000000005 -0.7260000000000001Q22.286000000000005 -0.7260000000000001 22.352000000000004 -0.6732Q22.418000000000006 -0.6204000000000001 22.470800000000004 -0.5148Q22.501600000000003 -0.4576 22.514800000000005 -0.40700000000000003Q22.528000000000006 -0.3564 22.528000000000006 -0.3124Q22.528000000000006 -0.1804 22.420200000000005 -0.0924Q22.312400000000004 -0.0044 22.110000000000007 0.041800000000000004Q21.907600000000006 0.08800000000000001 21.612800000000004 0.08800000000000001ZM21.256400000000006 -1.254H21.749200000000005Q21.810800000000004 -1.254 21.839400000000005 -1.2804000000000002Q21.868000000000006 -1.3068000000000002 21.868000000000006 -1.3596000000000001Q21.868000000000006 -1.4168 21.835000000000004 -1.4564Q21.802000000000003 -1.496 21.744800000000005 -1.5158Q21.687600000000003 -1.5356 21.608400000000003 -1.5356Q21.502800000000004 -1.5356 21.423600000000004 -1.4938000000000002Q21.344400000000004 -1.4520000000000002 21.302600000000005 -1.3882Q21.260800000000003 -1.3244 21.256400000000006 -1.254ZM24.028400000000005 0.0396Q23.795200000000005 0.0396 23.623600000000003 -0.0132Q23.452000000000005 -0.066 23.339800000000004 -0.17600000000000002Q23.227600000000002 -0.28600000000000003 23.172600000000003 -0.45320000000000005Q23.117600000000003 -0.6204000000000001 23.117600000000003 -0.8448V-1.4036000000000002H23.007600000000004Q22.858000000000004 -1.4124 22.800800000000002 -1.5004Q22.743600000000004 -1.5884 22.743600000000004 -1.7908000000000002Q22.743600000000004 -1.9800000000000002 22.814000000000004 -2.0746Q22.884400000000003 -2.1692 23.025200000000005 -2.1692H23.117600000000003V-2.552Q23.117600000000003 -2.6532 23.135200000000005 -2.739Q23.152800000000003 -2.8248 23.236400000000003 -2.8798000000000004Q23.320000000000004 -2.9348 23.518000000000004 -2.9348Q23.711600000000004 -2.9348 23.795200000000005 -2.8754Q23.878800000000005 -2.8160000000000003 23.896400000000007 -2.7236000000000002Q23.914000000000005 -2.6312 23.914000000000005 -2.5344V-2.1824000000000003L24.147200000000005 -2.1912000000000003Q24.244000000000003 -2.1912000000000003 24.334200000000003 -2.1736000000000004Q24.424400000000006 -2.156 24.483800000000002 -2.0724Q24.543200000000002 -1.9888000000000001 24.543200000000002 -1.7864000000000002Q24.543200000000002 -1.6016000000000001 24.483800000000002 -1.5180000000000002Q24.424400000000006 -1.4344000000000001 24.334200000000003 -1.4124Q24.244000000000003 -1.3904 24.142800000000005 -1.3904L23.914000000000005 -1.3948V-0.8844000000000001Q23.914000000000005 -0.8360000000000001 23.920600000000004 -0.803Q23.927200000000003 -0.77 23.940400000000004 -0.7524Q23.953600000000005 -0.7348 23.975600000000007 -0.726Q23.997600000000006 -0.7172000000000001 24.032800000000005 -0.7172000000000001Q24.147200000000005 -0.7172000000000001 24.237400000000004 -0.6996Q24.327600000000004 -0.682 24.378200000000003 -0.6072Q24.428800000000003 -0.5324 24.428800000000003 -0.3564Q24.428800000000003 -0.1584 24.367200000000004 -0.0748Q24.305600000000005 0.0088 24.213200000000004 0.024200000000000003Q24.120800000000003 0.0396 24.028400000000005 0.0396Z" fill="#fff"/><rect x="16.64" y="25.3" width="10.72" height="4.2" rx="2.1" fill="#fff"/><path transform="translate(18.041 28.6)" d="M0.423 0.027Q0.28800000000000003 0.027 0.23100000000000004 -0.0135Q0.17400000000000002 -0.054 0.162 -0.1185Q0.15 -0.183 0.15 -0.249V-1.8Q0.15 -1.866 0.162 -1.929Q0.17400000000000002 -1.992 0.23100000000000004 -2.0324999999999998Q0.28800000000000003 -2.073 0.426 -2.073Q0.5640000000000001 -2.073 0.6195 -2.0324999999999998Q0.675 -1.992 0.687 -1.929Q0.6990000000000001 -1.866 0.6990000000000001 -1.797V-0.441H1.431Q1.488 -0.441 1.5405 -0.432Q1.593 -0.423 1.6275 -0.3735Q1.6620000000000001 -0.324 1.6620000000000001 -0.20700000000000002Q1.6620000000000001 -0.093 1.6260000000000001 -0.0435Q1.59 0.006 1.5375 0.0165Q1.485 0.027 1.428 0.027ZM2.564 0.027Q2.429 0.027 2.372 -0.0135Q2.315 -0.054 2.303 -0.1185Q2.291 -0.183 2.291 -0.249V-1.8Q2.291 -1.866 2.303 -1.929Q2.315 -1.992 2.372 -2.0324999999999998Q2.429 -2.073 2.5669999999999997 -2.073Q2.705 -2.073 2.7605 -2.0324999999999998Q2.816 -1.992 2.828 -1.929Q2.84 -1.866 2.84 -1.797V-0.246Q2.84 -0.18 2.828 -0.11699999999999999Q2.816 -0.054 2.759 -0.0135Q2.702 0.027 2.564 0.027ZM4.522 0.024Q4.423 0.024 4.354 -0.013500000000000002Q4.285 -0.051000000000000004 4.252 -0.126L3.541 -1.689Q3.484 -1.821 3.5125 -1.8975Q3.541 -1.974 3.679 -2.04Q3.775 -2.094 3.8425000000000002 -2.0955Q3.91 -2.097 3.958 -2.052Q4.006 -2.007 4.042 -1.9140000000000001L4.516 -0.747L4.99 -1.9140000000000001Q5.029 -2.007 5.077 -2.052Q5.125 -2.097 5.194 -2.0940000000000003Q5.263 -2.091 5.353 -2.04Q5.503 -1.968 5.527 -1.8944999999999999Q5.551 -1.821 5.491 -1.689L4.78 -0.126Q4.75 -0.06 4.6795 -0.018Q4.609 0.024 4.522 0.024ZM6.495000000000001 0.027Q6.36 0.027 6.303000000000001 -0.0135Q6.246 -0.054 6.234 -0.1185Q6.222 -0.183 6.222 -0.249V-1.8Q6.222 -1.956 6.2835 -2.0145Q6.345000000000001 -2.073 6.5040000000000004 -2.073H7.602Q7.671 -2.073 7.7325 -2.061Q7.7940000000000005 -2.049 7.8345 -1.992Q7.875000000000001 -1.935 7.875000000000001 -1.797Q7.875000000000001 -1.6620000000000001 7.8345 -1.605Q7.7940000000000005 -1.548 7.731000000000001 -1.536Q7.668000000000001 -1.524 7.599 -1.524H6.771000000000001V-1.2570000000000001H7.3260000000000005Q7.3950000000000005 -1.2570000000000001 7.449 -1.2465000000000002Q7.503 -1.236 7.5360000000000005 -1.1880000000000002Q7.569000000000001 -1.1400000000000001 7.569000000000001 -1.02Q7.569000000000001 -0.906 7.5360000000000005 -0.8565Q7.503 -0.807 7.446 -0.798Q7.389 -0.789 7.32 -0.789H6.771000000000001V-0.522H7.602Q7.671 -0.522 7.7325 -0.51Q7.7940000000000005 -0.498 7.8345 -0.441Q7.875000000000001 -0.384 7.875000000000001 -0.246Q7.875000000000001 -0.111 7.8345 -0.054Q7.7940000000000005 0.003 7.731000000000001 0.015Q7.668000000000001 0.027 7.599 0.027Z" fill="#1f6feb"/></g>
        <text x="350" y="118" font-size="15" font-weight="800" fill="currentColor">GPS + LTE-M</text><text x="350" y="138" font-size="13" fill="currentColor" opacity=".7">live location, 7–14 day battery</text>
    <text x="20" y="128" font-size="15" font-weight="800" fill="currentColor">QR + NFC</text><text x="20" y="148" font-size="13" fill="currentColor" opacity=".7">finder scans → you're alerted</text>
  </svg>`;
}

/* ------------------------------------------------------------------ plans */
routes.plans = function () {
  const prem = isPremium();
  $("#view").innerHTML = `<div class="stack-lg">
    <div class="stack-sm"><h1>Membership</h1><p class="muted" style="margin:0">Everything that helps a neighbourhood find a lost pet is free. ${PREMIUM_LIVE ? "Premium adds the live GPS tag." : "Premium, with the live GPS tag, is coming soon."}</p></div>
    <div class="plans">
      <div class="card plan"><div><h2>Free</h2><div class="price">$0</div></div>
        <ul class="ticks"><li>${PREMIUM_LIVE ? `Up to ${FREE_PET_LIMIT} pet profiles` : "Pet profiles"} with photos</li><li>Lost &amp; found alerts to your neighbourhood</li><li>AI photo matching — top 3 owners alerted at ${MATCH_THRESHOLD}%+</li><li>Printable LOST flyer with QR code</li><li>Print-your-own QR collar tags</li><li>Sightings, comments, e-mail &amp; text contact</li><li class="no">Live GPS location</li><li class="no">Safe-zone &amp; Lost Mode alerts</li></ul>
        ${prem && PREMIUM_LIVE ? `<button class="btn" id="toFree">Switch to Free</button>` : `<span class="btn" aria-disabled="true">Current plan</span>`}
      </div>
      <div class="card plan best"><div class="row between"><h2>Premium</h2>${PREMIUM_LIVE ? `<span class="tag premium">Tag included yearly</span>` : `<span class="tag soon-tag">Coming soon</span>`}</div>
        <div class="price">${PREMIUM_LIVE ? "" : `<small>planned </small>`}$${PRICE.monthly}<small> / month</small></div>
        <div class="small muted">or <b>$${PRICE.yearly}/year</b> with the Live Tag free · monthly plan: tag $${PRICE.tagMonthly}</div>
        <ul class="ticks"><li>Everything in Free, unlimited pets</li><li>TrackMyPet Live Tag (GPS + LTE-M, QR + NFC)</li><li>Live map &amp; 30-day location history</li><li>Safe-zone alerts when your pet leaves home</li><li>Lost Mode: 10-second updates, shareable live link</li><li>Alerts by SMS &amp; e-mail to up to 3 family members</li><li>Lost alerts boosted to neighbouring areas</li><li>Free tag replacement once a year</li></ul>
        ${!PREMIUM_LIVE ? waitlistButton() : prem ? `<span class="btn primary" aria-disabled="true">You're Premium</span>` : `<button class="btn primary" id="upY">Go Premium — $${PRICE.yearly}/year</button><button class="btn" id="upM">$${PRICE.monthly}/month + $${PRICE.tagMonthly} tag</button>`}
      </div>
    </div>
    <div class="card pad stack">
      <h2>Why $${PRICE.monthly}? What the Live Tag costs us</h2>
      <p class="small muted" style="margin:0">Estimated landed cost per tag at a 10,000-unit run (contract manufacturer in Shenzhen or Penang). Full bill of materials and manufacturing plan are in the repo's <code>hardware/</code> folder.</p>
      <table class="t"><tbody>
        <tr><td>nRF9151 LTE-M/NB-IoT + GNSS module (pre-certified)</td><td class="num">$14.00</td></tr>
        <tr><td>Antennas (GNSS chip + LTE flex), 350 mAh Li-Po, charger IC, accelerometer, NFC</td><td class="num">$4.60</td></tr>
        <tr><td>4-layer PCB, passives, SMT assembly &amp; test</td><td class="num">$3.20</td></tr>
        <tr><td>IP67 enclosure (PC + TPU overmold), collar clip, magnetic USB-C cable, box</td><td class="num">$3.40</td></tr>
        <tr><td>Global IoT SIM, 10 years / 500 MB (1NCE)</td><td class="num">$14.00</td></tr>
        <tr><td>Certification &amp; tooling amortised (FCC/CE, carrier, molds)</td><td class="num">$6.00</td></tr>
        <tr><td>Freight, duty, returns reserve</td><td class="num">$2.80</td></tr>
        <tr class="total"><td>Landed cost per tag</td><td class="num">≈ $48.00</td></tr>
      </tbody></table>
      <p class="small" style="margin:0">Running cost per member is about $1.10/month (cloud, SMS/e-mail alerts, payment fees, support). At $${PRICE.yearly}/year the tag is paid back in year one (≈ $14 margin after a replacement reserve), and each renewal year contributes ≈ $62. The monthly plan's $${PRICE.tagMonthly} tag fee covers most of the hardware up front. That undercuts GPS trackers that charge $49–69 for the device plus $5–10/month, while the free tier keeps the whole neighbourhood network useful.</p>
    </div>
    <div class="card pad stack-sm greyed"><div class="row between"><h3 style="margin:0">Engraved QR tag by mail</h3><span class="tag soon-tag">Coming soon</span></div><p style="margin:0">Laser-engraved aluminium QR ID tag, pre-linked to your pet and mailed to you — <b>$${PRICE.idTag}</b> one time. No battery, works forever, alerts you on every scan. </p></div>
  </div>`;
  const up = (plan) => {
    if (S.P.mode === "server" && CFG.stripePaymentLink && /^https:\/\//.test(CFG.stripePaymentLink)) { location.href = CFG.stripePaymentLink + "?client_reference_id=" + encodeURIComponent(S.me) + "&plan=" + plan; return; }
    openModal("Demo checkout", `<div class="stack"><div class="banner info small">This hosted preview has no payment processor connected, so no card is charged. In production this button opens Stripe Checkout and a webhook turns Premium on.</div><p>Activate Premium (${plan === "yearly" ? "$" + PRICE.yearly + "/year, tag included" : "$" + PRICE.monthly + "/month"}) for this demo account?</p><button class="btn primary" id="doUp">Activate Premium (demo)</button></div>`, () => {
      $("#doUp").onclick = async () => { const ok = await guard(() => saveProfile({ plan: "premium", planBilling: plan, planSince: now() }), "Welcome to Premium!"); if (ok) { closeModal(); location.hash = "#tags"; } };
    });
  };
  if ($("#upY")) $("#upY").onclick = () => up("yearly");
  if ($("#upM")) $("#upM").onclick = () => up("monthly");
  if ($("#toFree")) $("#toFree").onclick = () => confirmBox("Switch to Free?", "Live tags stop updating; your QR codes and profiles keep working.", "Switch to Free", () => guard(() => saveProfile({ plan: "free" }), "You're on the Free plan"));
};

/* ------------------------------------------------------------------ profile */
async function saveProfile(patch) {
  const cur = myProfile();
  if (cur) await S.P.update("profiles", S.me, patch);
  else await S.P.set("profiles", S.me, Object.assign({ displayName: S.platformName || "Neighbour", neighborhood: "", zip: "", email: "", phone: "", plan: "free", createdAt: now(), alertsSeenAt: now(), pushTokens: S.pendingPushToken ? [S.pendingPushToken] : [] }, patch));
}
function profileFormHtml(p) {
  return `<form id="prf" class="stack">
    <div class="field"><label class="lbl" for="p1">Display name</label><input class="in" id="p1" name="displayName" required value="${esc(p.displayName || S.platformName || "")}"></div>
    <div class="grid2"><div class="field"><label class="lbl" for="p2">Neighbourhood</label><input class="in" id="p2" name="neighborhood" required value="${esc(p.neighborhood || "")}" placeholder="e.g. Maple Heights"></div><div class="field"><label class="lbl" for="p3">ZIP / postcode</label><input class="in" id="p3" name="zip" value="${esc(p.zip || "")}"></div></div>
    <div class="grid2"><div class="field"><label class="lbl" for="p4">Mobile (texts)</label><input class="in" id="p4" name="phone" type="tel" value="${esc(p.phone || "")}"></div><div class="field"><label class="lbl" for="p5">E-mail</label><input class="in" id="p5" name="email" type="email" value="${esc(p.email || "")}"></div></div>
    <div class="field"><label class="lbl" for="p6">Do you work with pets?</label><select class="in" id="p6" name="proRole">${[["", "No"], ["walker", "Dog walker"], ["sitter", "Pet sitter"], ["trainer", "Dog trainer"]].map(([v, l]) => `<option value="${v}" ${(p.proRole || "") === v ? "selected" : ""}>${l}</option>`).join("")}</select><span class="small muted">Walkers, sitters and trainers can turn on "On my walk" to get alerts for lost pets wherever they're walking.</span></div>
    <p class="small muted" style="margin:0">Alerts for lost and found pets in your neighbourhood and ZIP appear in Alerts${S.P.sendsRealMessages ? " and are texted / e-mailed to you" : ""}.</p>
    <button class="btn primary">Save</button></form>`;
}
routes.profile = function () {
  profileBase();
  const bc = $("#blockCard"), pc = $("#pushCard");
  if (pc) pushCardHtml().then((h) => { if ($("#pushCard")) $("#pushCard").innerHTML = h; });
  const bl = Array.from(blockedSet());
  if (bc && bl.length) {
    const names = {}; S.posts.forEach((p) => (names[p.authorId] = names[p.authorId] || p.authorName)); Object.values(S.profiles).forEach((p) => (names[p.id] = names[p.id] || p.displayName));
    bc.innerHTML = `<div class="card pad stack-sm"><h3>Blocked people</h3>${bl.map((u) => `<div class="row between"><span>${esc(names[u] || "Someone")}</span><button class="btn sm" data-unblock="${esc(u)}">Unblock</button></div>`).join("")}</div>`;
    $$("[data-unblock]", bc).forEach((b) => (b.onclick = () => unblockUser(b.dataset.unblock)));
  }
};
function profileBase() {
  if (S.P.auth && !S.me) { routes.feed(); openAuth("login"); return; }
  const p = myProfile() || {};
  $("#view").innerHTML = `<div class="stack"><div class="row between"><h1>Profile &amp; settings</h1>${S.P.auth ? `<a class="btn sm" href="#logout">Log out</a>` : ""}</div>${S.email ? `<p class="small muted" style="margin:0">Signed in as ${esc(S.email)}</p>` : ""}
    ${S.P.mode === "server" ? `<div class="row" style="gap:8px;flex-wrap:wrap"><a class="btn sm" href="#testing">${ico("hand")} Help test</a><a class="btn sm" href="#feedback">${ico("chat")} Send feedback</a></div>${S.isAdmin ? `<div class="card pad stack-sm" style="border:2px solid var(--blue,#1f6feb)"><h3 style="margin:0">Team tools</h3><p class="small muted" style="margin:0">Only you and other admins see this.</p><div class="row" style="gap:8px;flex-wrap:wrap"><a class="btn primary sm" href="#stats">Stats</a><a class="btn sm" href="#admin">${ico("flag")} Admin</a></div></div>` : ""}<div id="pushCard"></div><div id="blockCard"></div>` : ""}
    <div class="card pad">${profileFormHtml(p)}</div>
    <div class="card pad stack-sm"><div class="row between"><h3>Membership</h3>${isPremium() ? `<span class="tag premium">Premium</span>` : `<span class="tag general">Free</span>`}</div><a class="btn sm" href="#plans">Manage plan</a></div>
    <div class="card pad stack-sm"><h3>Install on your phone</h3><p class="small muted" style="margin:0"><b>iPhone:</b> open TrackMyPet in Safari → Share → Add to Home Screen. <b>Android:</b> open in Chrome → ⋮ menu → Install app. It opens full-screen like a native app.</p></div>
    <div class="card pad stack-sm"><h3>Privacy &amp; account</h3>
      <div class="row"><a class="btn sm" href="privacy.html" target="_blank" rel="noopener">Privacy policy</a><a class="btn sm" href="support.html" target="_blank" rel="noopener">Help &amp; support</a></div>
      <p class="small muted" style="margin:0">Deleting your account permanently removes your profile, pets, photos, posts, tags and alerts.</p>
      <div><button class="btn sm red" id="delAcct">Delete my account</button></div></div>
    <p class="small muted">${S.P.mode === "claude" ? "Hosted preview · data is shared with everyone this page is shared with." : "TrackMyPet"}</p></div>`;
  $("#delAcct").onclick = () => confirmBox("Delete your account?", "This permanently deletes your profile, pets, photos, posts, tags and alerts. It can't be undone.", "Delete everything", deleteAccount);
  $("#prf").addEventListener("submit", async (e) => { e.preventDefault(); await guard(() => saveProfile(formData(e.target)), "Profile saved"); });
};
async function deleteAccount() {
  const ok = await guard(async () => {
    if (S.P.deleteAccount) { await S.P.deleteAccount(); }
    else {
      for (const t of S.tags.filter((x) => x.ownerId === S.me)) await S.P.remove("tags", t.id);
      for (const p of S.pets.filter((x) => x.ownerId === S.me)) await S.P.remove("pets", p.id);
      for (const p of S.posts.filter((x) => x.authorId === S.me)) await S.P.remove("posts", p.id);
      for (const n of S.notes) await S.P.remove("notifications", n.id);
      await S.P.remove("profiles", S.me);
    }
  }, "Your account and data were deleted");
  if (ok) { try { localStorage.removeItem("tmp_uid"); localStorage.removeItem("tmp_token"); sessionStorage.clear(); } catch (e) { /* ignore */ } setTimeout(() => location.replace(location.href.split("#")[0] + "#feed"), 600); if (S.P.mode === "server") setTimeout(() => location.reload(), 900); }
}
function onboarding() {
  if (S.P.auth) return finishProfile(); // server mode: sign-up collects the profile (Google/Apple sign-ups add it here)
  if (myProfile() || !S.canWrite || !S.loaded.profiles) return;
  let skip = false; try { skip = sessionStorage.getItem("tmp_onb") === "1"; } catch (e) { /* ignore */ }
  if (skip || !$("#modal").hidden) return;
  try { sessionStorage.setItem("tmp_onb", "1"); } catch (e) { /* ignore */ }
  openModal("Welcome to TrackMyPet", `<p style="margin-top:0">Tell us your neighbourhood so you see local lost &amp; found alerts, and how people can reach you about your pets.</p>${profileFormHtml({})}`, () => {
    $("#prf").addEventListener("submit", async (e) => { e.preventDefault(); if (await guard(() => saveProfile(formData(e.target)), "You're all set")) closeModal(); });
  });
}

/* ------------------------------------------------------------------ accounts (server mode) */
// Google / Apple sign-in buttons appear only when their client IDs are set on the server.
const socialOn = () => !!(S.P.auth && S.P.auth.oauth && !CFG.native && (CFG.googleClientId || CFG.appleClientId));
const scriptP = {};
function loadScript(src) {
  return scriptP[src] || (scriptP[src] = new Promise((res, rej) => {
    const s = document.createElement("script"); s.src = src; s.async = true; s.onload = res;
    s.onerror = () => { delete scriptP[src]; rej(new Error("Couldn't reach the sign-in service — check your connection.")); };
    document.head.appendChild(s);
  }));
}
const APPLE_SVG = `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M16.37 12.73c-.02-2.2 1.8-3.26 1.88-3.31-1.03-1.5-2.62-1.71-3.18-1.73-1.35-.14-2.64.8-3.33.8-.69 0-1.74-.78-2.87-.76-1.47.02-2.83.86-3.59 2.18-1.53 2.66-.39 6.6 1.1 8.76.73 1.06 1.6 2.24 2.73 2.2 1.1-.04 1.51-.71 2.84-.71 1.32 0 1.7.71 2.86.69 1.18-.02 1.93-1.07 2.65-2.13.84-1.22 1.18-2.41 1.2-2.47-.03-.01-2.3-.88-2.32-3.5zM14.2 6.27c.6-.73 1.01-1.75.9-2.77-.87.04-1.92.58-2.54 1.31-.56.64-1.05 1.68-.92 2.67.97.08 1.96-.49 2.56-1.21z"/></svg>`;
function socialHtml(mode) {
  if (!socialOn()) return "";
  return `<div class="stack-sm social">
    ${CFG.googleClientId ? `<div id="gBtn" class="gbtn"><button type="button" class="btn social-btn" disabled>Loading Google…</button></div>` : ""}
    ${CFG.appleClientId ? `<button type="button" class="btn social-btn apple" id="aBtn">${APPLE_SVG}<span>${mode === "login" ? "Sign in" : "Continue"} with Apple</span></button>` : ""}
    <p class="err" id="socErr" hidden></p>
  </div><div class="ordiv"><span>or with e-mail</span></div>`;
}
async function socialDone(provider, idToken, extra) {
  const r = await S.P.auth.oauth(provider, idToken, Object.assign({ invite: joinCode() || undefined }, extra || {}));
  let after = ""; try { after = sessionStorage.getItem("tmp_after") || ""; sessionStorage.removeItem("tmp_after"); sessionStorage.removeItem("tmp_invite"); } catch (e) { /* ignore */ }
  location.hash = after || (r.isNew ? "#pets" : "#feed");
  location.reload();
}
function bindSocial(root, mode) {
  if (!socialOn()) return;
  const fail = (e) => { const el = $("#socErr", root); if (el) { el.textContent = (e && e.message) || "That sign-in didn't work — try again."; el.hidden = false; } };
  if (CFG.googleClientId) {
    loadScript("https://accounts.google.com/gsi/client").then(() => {
      const box = $("#gBtn", root); if (!box || !window.google || !google.accounts) return;
      google.accounts.id.initialize({ client_id: CFG.googleClientId, ux_mode: "popup", callback: (resp) => socialDone("google", resp.credential).catch(fail) });
      box.innerHTML = "";
      google.accounts.id.renderButton(box, { theme: "outline", size: "large", shape: "pill", text: mode === "login" ? "signin_with" : "continue_with", width: Math.min(360, (box.clientWidth || 320)) });
    }).catch(fail);
  }
  const ab = $("#aBtn", root);
  if (ab) ab.onclick = async () => {
    ab.disabled = true;
    try {
      await loadScript("https://appleid.cdn-apple.com/appleauth/static/jsapi/appleid/1/en_US/appleid.auth.js");
      AppleID.auth.init({ clientId: CFG.appleClientId, scope: "name email", redirectURI: (CFG.publicUrl || location.origin).replace(/\/$/, "") + "/", usePopup: true });
      const r = await AppleID.auth.signIn();
      const n = (r.user && r.user.name) || {}; // Apple sends the name only the first time
      await socialDone("apple", r.authorization.id_token, { name: [n.firstName, n.lastName].filter(Boolean).join(" ") });
    } catch (e) {
      if (!(e && /popup_closed|user_cancelled/i.test(e.error || e.message || ""))) fail(e && e.error ? new Error("Apple sign-in didn't finish — try again.") : e);
    }
    ab.disabled = false;
  };
}
// New Google/Apple accounts have no neighbourhood yet: ask once, right after signing in.
function finishProfile() {
  if (!S.me || !S.loaded.profiles || !$("#modal").hidden) return;
  const p = myProfile();
  if (!p || p.neighborhood) return;
  let skip = false; try { skip = sessionStorage.getItem("tmp_finish") === "1"; } catch (e) { /* ignore */ }
  if (skip) return;
  try { sessionStorage.setItem("tmp_finish", "1"); } catch (e) { /* ignore */ }
  openModal("One last step", `<p style="margin-top:0">Tell us your neighbourhood so you see lost &amp; found alerts near you, and how people can reach you about your pets.</p>${profileFormHtml(p)}`, () => {
    $("#prf").addEventListener("submit", async (e) => { e.preventDefault(); if (await guard(() => saveProfile(formData(e.target)), "You're all set")) closeModal(); });
  });
}
function openAuth(mode, note) {
  if (!S.P.auth) return;
  const demo = S.demoLogin;
  openModal(mode === "login" ? "Log in" : "Create your account", `<div class="stack">
    <div class="authtabs" role="tablist"><button type="button" class="${mode === "login" ? "on" : ""}" data-m="login">Log in</button><button type="button" class="${mode !== "login" ? "on" : ""}" data-m="signup">Sign up</button></div>
    ${note ? `<div class="banner info small">${esc(note)}</div>` : ""}
    ${socialHtml(mode)}
    <form id="authf" class="stack" autocomplete="on">
      ${mode === "login" ? `
      <div class="field"><label class="lbl" for="au1">E-mail</label><input class="in" id="au1" name="email" type="email" autocomplete="email" required></div>
      <div class="field"><label class="lbl" for="au2">Password</label><input class="in" id="au2" name="password" type="password" autocomplete="current-password" required></div>
      ` : `
      <div class="field"><label class="lbl" for="au3">Your name</label><input class="in" id="au3" name="displayName" autocomplete="name" required></div>
      <div class="field"><label class="lbl" for="au1">E-mail</label><input class="in" id="au1" name="email" type="email" autocomplete="email" required></div>
      <div class="field"><label class="lbl" for="au2">Password (8+ characters)</label><input class="in" id="au2" name="password" type="password" autocomplete="new-password" minlength="8" required></div>
      <div class="grid2"><div class="field"><label class="lbl" for="au4">Neighbourhood</label><input class="in" id="au4" name="neighborhood" placeholder="e.g. San Carlos" required></div><div class="field"><label class="lbl" for="au5">ZIP code</label><input class="in" id="au5" name="zip" inputmode="numeric" placeholder="94070"></div></div>
      <div class="field"><label class="lbl" for="au6">Mobile (optional, for text alerts)</label><input class="in" id="au6" name="phone" type="tel" autocomplete="tel"></div>
      ${joinCode() ? `<input type="hidden" name="invite" value="${esc(joinCode())}">` : ""}
      `}
      <p class="err" id="authErr" hidden></p>
      <button class="btn primary" id="authGo">${mode === "login" ? "Log in" : "Create account"}</button>
      ${mode === "login" && S.P.auth.forgot ? `<button type="button" class="btn ghost sm" id="authForgot" style="align-self:flex-start">Forgot your password?</button>` : ""}
    </form>
    ${demo ? `<div class="banner info small">Just looking? Log in to the sample account <b>${esc(demo)}</b> with password <b>trackmypet-demo</b>.</div>` : ""}
    <p class="small muted" style="margin:0">By continuing you agree to how we handle data in our <a href="privacy.html" target="_blank" rel="noopener">privacy policy</a>.</p>
  </div>`, (root) => {
    $$("[data-m]", root).forEach((b) => (b.onclick = () => openAuth(b.dataset.m, note)));
    bindSocial(root, mode);
    if ($("#authForgot")) $("#authForgot").onclick = () => openForgot($("#au1").value);
    $("#authf").addEventListener("submit", async (e) => {
      e.preventDefault();
      const d = formData(e.target), err = $("#authErr"), go = $("#authGo");
      err.hidden = true; go.disabled = true; go.textContent = mode === "login" ? "Logging in…" : "Creating account…";
      try {
        if (mode === "login") await S.P.auth.login(d.email, d.password); else await S.P.auth.signup(d);
        let after = ""; try { after = sessionStorage.getItem("tmp_after") || ""; sessionStorage.removeItem("tmp_after"); sessionStorage.removeItem("tmp_invite"); } catch (e2) { /* ignore */ }
        location.hash = after || (mode === "login" ? "#feed" : "#pets");
        location.reload();
      } catch (ex) {
        err.textContent = (ex && ex.message) || "Something went wrong — try again."; err.hidden = false;
        go.disabled = false; go.textContent = mode === "login" ? "Log in" : "Create account";
      }
    });
  });
}
routes.login = function () { routes.feed(); if (S.P.auth && !S.me) openAuth("login"); else if (S.me) location.hash = "#feed"; };
routes.signup = function () { routes.feed(); if (S.P.auth && !S.me) openAuth("signup"); else if (S.me) location.hash = "#feed"; };
routes.logout = function () {
  routes.feed();
  if (!S.P.auth || !S.me) return;
  confirmBox("Log out?", "You can log back in any time with your e-mail and password.", "Log out", async () => { await S.P.auth.logout(); location.hash = "#feed"; location.reload(); });
};



/* ------------------------------------------------------------------ map (Leaflet + OpenStreetMap) */
let leafletP = null;
function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  if (leafletP) return leafletP;
  leafletP = new Promise((res, rej) => {
    const css = document.createElement("link"); css.rel = "stylesheet"; css.href = "vendor/leaflet/leaflet.css"; document.head.appendChild(css);
    const js = document.createElement("script"); js.src = "vendor/leaflet/leaflet.js"; js.onload = () => res(window.L); js.onerror = () => { leafletP = null; rej(new Error("map library didn't load")); };
    document.head.appendChild(js);
  });
  return leafletP;
}
function baseLayer(L) {
  return L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors' });
}
const hasXY = (o) => o && typeof o.lat === "number" && typeof o.lng === "number";
function coords(d) {
  const lat = parseFloat(d.lat), lng = parseFloat(d.lng);
  return Number.isFinite(lat) && Number.isFinite(lng) ? { lat: +lat.toFixed(5), lng: +lng.toFixed(5) } : {};
}
function mapCenter() {
  const me = myProfile() || {};
  const near = S.posts.filter((p) => hasXY(p) && (!me.zip || sameArea(p, me)));
  if (near.length) return { lat: near.reduce((t, p) => t + p.lat, 0) / near.length, lng: near.reduce((t, p) => t + p.lng, 0) / near.length };
  return DEFAULT_HOME;
}

/* "Drop a pin" box for a form: hidden lat/lng inputs, opened on demand so the map only loads when used */
function pinField(k) {
  return `<details class="pinbox" id="pin-${k}"><summary>${ico("pin")} <span>Drop a pin on the map</span> <small class="muted">helps neighbours search the right spot</small></summary>
    <div class="pinbar row"><button type="button" class="btn sm" data-pin-here>${ico("pin")} Use my location</button>${S.P && S.P.geocode ? `<button type="button" class="btn sm" data-pin-find>Find the address I typed</button>` : ""}</div>
    <div class="pinmap" role="application" aria-label="Map: tap to place the pin, drag it to adjust"></div>
    <p class="small muted pinnote" style="margin:6px 0 0">Tap the map to place the pin, then drag it to the exact spot.</p>
    <input type="hidden" name="lat"><input type="hidden" name="lng"></details>`;
}
function bindPin(k) {
  const box = document.getElementById("pin-" + k); if (!box) return;
  const form = box.closest("form"), whereIn = form && form.querySelector('[name="where"]');
  let map = null, marker = null;
  const note = box.querySelector(".pinnote");
  const set = (lat, lng, zoom) => {
    box.querySelector('[name="lat"]').value = lat; box.querySelector('[name="lng"]').value = lng;
    if (!map) return;
    if (!marker) { marker = window.L.marker([lat, lng], { draggable: true, autoPan: true }).addTo(map); marker.on("dragend", () => { const p = marker.getLatLng(); set(p.lat, p.lng); }); }
    else marker.setLatLng([lat, lng]);
    if (zoom) map.setView([lat, lng], zoom);
    box.querySelector("summary span").textContent = "Pin dropped";
    note.textContent = "Pin set. Drag it to adjust.";
  };
  const open = async () => {
    if (map) { setTimeout(() => map.invalidateSize(), 50); return; }
    try {
      const L = await loadLeaflet();
      const c = mapCenter();
      map = L.map(box.querySelector(".pinmap"), { zoomControl: true, attributionControl: true }).setView([c.lat, c.lng], 14);
      baseLayer(L).addTo(map);
      map.on("click", (e) => set(e.latlng.lat, e.latlng.lng));
      setTimeout(() => map.invalidateSize(), 60);
    } catch (e) { note.textContent = "The map couldn't load here. Typing the street or landmark is enough."; }
  };
  box.addEventListener("toggle", () => { if (box.open) open(); });
  box.querySelector("[data-pin-here]").onclick = async () => {
    const p = window.Native ? await Native.locate() : null;
    if (!p) { toast("Location isn't available — tap the map instead"); return; }
    box.open = true; await open(); set(p.lat, p.lng, 17);
  };
  const findBtn = box.querySelector("[data-pin-find]");
  if (findBtn) findBtn.onclick = async () => {
    const q = whereIn && whereIn.value.trim();
    if (!q) { toast("Type the street or landmark first"); return; }
    const me = myProfile() || {};
    try {
      const j = await S.P.geocode([q, me.neighborhood, me.zip].filter(Boolean).join(", "));
      box.open = true; await open(); set(j.lat, j.lng, 17);
    } catch (e) { toast(e.message || "Couldn't find that place — tap the map instead"); }
  };
}

/* the Map page */
const MAP_KINDS = [["lost", "Lost"], ["found", "Found"], ["sighting", "Sightings"], ["tags", "My live tags"]];
routes.map = async function () {
  S.mapOn = S.mapOn || { lost: true, found: true, sighting: true, tags: true };
  $("#view").innerHTML = `<div class="stack mapwrap">
    <div class="row between" style="flex-wrap:wrap;gap:10px"><h1 style="margin:0">Map</h1><a class="btn sm" href="#feed">${ico("chat")} Paw Feed list</a></div>
    <div class="chips" role="group" aria-label="Show on map">${MAP_KINDS.map(([k, t]) => `<button type="button" class="mchip legend-${k} ${S.mapOn[k] ? "on" : ""}" aria-pressed="${S.mapOn[k]}" data-mk="${k}"><i aria-hidden="true"></i>${t}</button>`).join("")}</div>
    <div id="bigmap" class="bigmap" role="region" aria-label="Map of lost pets, found pets and sightings"></div>
    <p class="small muted" id="mapNote" style="margin:0"></p>
  </div>`;
  $$("[data-mk]").forEach((b) => (b.onclick = () => { S.mapOn[b.dataset.mk] = !S.mapOn[b.dataset.mk]; b.classList.toggle("on"); b.setAttribute("aria-pressed", S.mapOn[b.dataset.mk]); drawMarkers(); }));
  let L;
  try { L = await loadLeaflet(); } catch (e) { $("#bigmap").innerHTML = `<div class="pad muted">The map couldn't load here. Try the live site, or use the Paw Feed list.</div>`; return; }
  if (!$("#bigmap")) return;
  const c = mapCenter();
  const map = L.map("bigmap").setView([c.lat, c.lng], 14);
  baseLayer(L).addTo(map);
  const layer = L.layerGroup().addTo(map);
  let fitted = false;
  const dot = (kind, label) => L.divIcon({ className: "mk mk-" + kind, html: `<span>${esc(label)}</span>`, iconSize: [34, 34], iconAnchor: [17, 17], popupAnchor: [0, -16] });
  const pop = (p, extra) => `<div class="mpop">${p.photo || (petById(p.petId) || {}).photos ? `<img src="${esc(p.photo || ((petById(p.petId) || {}).photos || [])[0] || "")}" alt="">` : ""}<b>${esc(p.type === "lost" ? "Lost: " + (p.petName || p.species || "pet") : p.type === "found" ? "Found " + (p.species || "pet") : "Sighting: " + (p.species || "animal"))}</b>${extra || ""}<div class="small">${ico("pin")} ${esc(p.where || "")}</div><div class="small muted">${timeAgo(p.createdAt)}</div><a href="#post-${esc(p.id)}">Open post</a></div>`;
  function drawMarkers() {
    layer.clearLayers();
    const pts = []; let missing = 0;
    for (const p of S.posts) {
      if (p.status === "reunited" || p.hidden) continue;
      const kind = p.type === "lost" ? "lost" : p.type === "found" ? "found" : p.type === "sighting" ? "sighting" : null;
      if (kind && S.mapOn[kind]) {
        if (hasXY(p)) { L.marker([p.lat, p.lng], { icon: dot(kind, kind === "lost" ? "!" : kind === "found" ? "✓" : "•"), title: p.petName || p.species || kind, keyboard: true }).bindPopup(pop(p)).addTo(layer); pts.push([p.lat, p.lng]); }
        else if (p.where) missing++;
      }
      if (S.mapOn.sighting && p.type === "lost") for (const cm of p.comments || []) {
        if (cm.kind === "sighting" && hasXY(cm)) { L.marker([cm.lat, cm.lng], { icon: dot("sighting", "•"), title: "Sighting of " + (p.petName || "a lost pet") }).bindPopup(`<div class="mpop"><b>Sighting of ${esc(p.petName || "a lost pet")}</b><div class="small">${esc(cm.text || "")}</div><div class="small muted">${esc(cm.name || "")} · ${timeAgo(cm.at)}</div><a href="#post-${esc(p.id)}">Open post</a></div>`).addTo(layer); pts.push([cm.lat, cm.lng]); }
      }
    }
    if (S.mapOn.tags) for (const t of S.tags.filter((t) => t.ownerId === S.me && hasXY(t.lastPing))) {
      const pet = petById(t.petId);
      L.marker([t.lastPing.lat, t.lastPing.lng], { icon: dot("tags", (pet && pet.name || "T").slice(0, 1).toUpperCase()), title: (pet ? pet.name : "Tag") + " (live)" }).bindPopup(`<div class="mpop"><b>${esc(pet ? pet.name : t.id)}: live location</b><div class="small muted">${timeAgo(t.lastPing.at)}</div><a href="#tags">Open live tags</a></div>`).addTo(layer);
      pts.push([t.lastPing.lat, t.lastPing.lng]);
    }
    if (!fitted && pts.length) { map.fitBounds(pts, { padding: [36, 36], maxZoom: 15 }); fitted = true; }
    $("#mapNote").textContent = missing ? `${missing} post${missing > 1 ? "s" : ""} without a pin yet: we place typed addresses automatically within a few minutes.` : pts.length ? "" : "Nothing to show with these filters yet.";
  }
  drawMarkers();
  S.mapRefresh = drawMarkers;
  setTimeout(() => map.invalidateSize(), 80);
};


/* ------------------------------------------------------------------ browser push notifications */
const isIOS = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isStandalone = () => window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
function pushSupport() {
  if (!S.P || S.P.mode !== "server" || !S.P.pushSubscribe || !CFG.vapidKey || (window.Native && Native.is)) return "none";
  if (isIOS() && !isStandalone()) return "ios-home-screen"; // iPhone: web push only works from the Home Screen app
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "none";
  return Notification.permission; // "default" | "granted" | "denied"
}
function b64urlToBytes(s) { const p = "=".repeat((4 - (s.length % 4)) % 4); const raw = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(raw, (c) => c.charCodeAt(0)); }
async function currentPushSub() { try { const reg = await navigator.serviceWorker.ready; return await reg.pushManager.getSubscription(); } catch (e) { return null; } }
async function enablePush() {
  const st = pushSupport();
  if (st === "ios-home-screen") { openModal("Alerts on iPhone", `<ol class="stack-sm" style="margin:0;padding-left:20px"><li>Tap the <b>Share</b> button in Safari.</li><li>Choose <b>Add to Home Screen</b>.</li><li>Open TrackMyPet from your Home Screen and tap <b>Turn on alerts</b> again.</li></ol><p class="small muted">Apple only allows website alerts from the Home Screen app (iOS 16.4 or later).</p>`); return false; }
  if (st === "none") { toast("This browser can't show alerts. Try Chrome, Edge, Firefox or Safari."); return false; }
  if (st === "denied") { toast("Alerts are blocked for this site. Allow notifications in your browser settings, then try again."); return false; }
  try {
    if ((await Notification.requestPermission()) !== "granted") { toast("No problem. You can turn alerts on later in Profile & settings."); return false; }
    const reg = await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64urlToBytes(CFG.vapidKey) }));
    await S.P.pushSubscribe(sub.toJSON());
    toast("Alerts are on for this device.");
    return true;
  } catch (e) { console.error(e); toast("Couldn't turn on alerts: " + (e.message || "try again")); return false; }
}
async function disablePush() {
  const sub = await currentPushSub();
  if (sub) { try { await S.P.pushUnsubscribe(sub.toJSON()); } catch (e) { /* ignore */ } await sub.unsubscribe().catch(() => {}); }
  toast("Alerts are off for this device.");
}
async function syncPush() { // after logging in on a device that already allowed alerts
  if (pushSupport() !== "granted" || !S.email) return;
  const sub = await currentPushSub();
  if (sub) S.P.pushSubscribe(sub.toJSON()).catch(() => {});
}
function pushBanner() {
  if (!S.email) return "";
  const st = pushSupport();
  if (st !== "default" && st !== "ios-home-screen") return "";
  try { if (localStorage.getItem("tmp_push_nudge") === "no") return ""; } catch (e) { /* ignore */ }
  return `<div class="banner info small row pushnudge" style="justify-content:space-between;align-items:center;gap:10px"><span>${ico("flag")} <b>Get an alert on this ${isIOS() ? "iPhone" : "device"}</b> the moment a pet goes missing near you, or someone messages you.</span><span class="row" style="gap:6px"><button class="btn sm primary" data-push-on>Turn on alerts</button><button class="btn sm ghost" data-push-later>Not now</button></span></div>`;
}
async function pushCardHtml() {
  const st = pushSupport();
  if (st === "none") return "";
  const on = st === "granted" && !!(await currentPushSub());
  return `<div class="card pad stack-sm"><div class="row between"><h3>Alerts on this device</h3><span class="tag ${on ? "home" : "general"}">${on ? "On" : "Off"}</span></div>
    <p class="small muted" style="margin:0">${st === "ios-home-screen" ? "On iPhone, add TrackMyPet to your Home Screen first (Share, then Add to Home Screen), then turn alerts on from there." : st === "denied" ? "Notifications are blocked for this site in your browser settings." : "Lost pets near you, sightings, photo matches and messages pop up even when the app is closed."}</p>
    ${on ? `<button class="btn sm" data-push-off>Turn off on this device</button>` : `<button class="btn sm primary" data-push-on>Turn on alerts</button>`}</div>`;
}
document.addEventListener("click", async (e) => {
  if (e.target.closest("[data-push-on]")) { if (await enablePush()) route(); }
  else if (e.target.closest("[data-push-off]")) { await disablePush(); route(); }
  else if (e.target.closest("[data-push-later]")) { try { localStorage.setItem("tmp_push_nudge", "no"); } catch (x) { /* ignore */ } const b = e.target.closest(".pushnudge"); if (b) b.remove(); }
});


/* ------------------------------------------------------------------ first scan of a new tag: link it to a pet */
const TAG_RE = /^TMP-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/;
claimView.checked = {};
function claimView(tagId, tag) {
  const id = String(tagId || "").toUpperCase();
  try { localStorage.removeItem("tmp_claim"); } catch (e) { /* ignore */ }
  if (tag && tag.ownerId && tag.ownerId !== S.me) { $("#view").innerHTML = `<div class="card pad stack-sm"><h1>This tag is registered</h1><p class="muted" style="margin:0">Its owner hasn't linked a pet to it yet. If you found a pet wearing it, <a href="#found">post a found pet</a> so neighbours and the owner can see it.</p></div>`; return; }
  if (!TAG_RE.test(id) && !(tag && tag.ownerId === S.me)) { $("#view").innerHTML = `<div class="card pad stack-sm"><h1>Tag not recognised</h1><p class="muted" style="margin:0">This doesn't look like a TrackMyPet tag ID. Check the code on the back of the tag (TMP-XXXX-XXXX).</p></div>`; return; }
  if (!tag && S.P.tagStatus && !claimView.checked[id]) {
    claimView.checked[id] = "pending";
    S.P.tagStatus(id).then((st) => { claimView.checked[id] = st || {}; if (currentRoute() === "scan") route(); }).catch(() => { claimView.checked[id] = {}; });
  }
  if (claimView.checked[id] && claimView.checked[id].retired) { $("#view").innerHTML = `<div class="card pad stack-sm"><h1>This tag was cancelled</h1><p class="muted" style="margin:0">Tag ${esc(id)} was withdrawn before it was used, so it can't be linked to a pet. Ask whoever gave it to you for a new one. Found a pet wearing it? <a href="#found">Post a found pet</a>.</p></div>`; return; }
  const pets = myPets();
  $("#view").innerHTML = `<div class="finder">
    <div class="finder-top">
      <div class="claim-mark" aria-hidden="true">${$(".brand svg") ? $(".brand svg").outerHTML : ""}</div>
      <h1 class="disp">New TrackMyPet tag</h1>
      <p>Tag <b class="nowrap">${esc(id)}</b> isn't linked to a pet yet. Link it now and anyone who scans it can reach you in one tap.</p>
    </div>
    <div class="card pad stack">
      ${!S.email && S.P.auth ? `
        <h2 style="margin:0">Is this your pet's tag?</h2>
        <p class="small muted" style="margin:0">Create a free account (1 minute), add your pet, and the tag is linked automatically.</p>
        <div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn primary lg" id="clSignup">Link it to my pet</button><button class="btn" id="clLogin">I already have an account</button></div>`
      : pets.length ? `
        <h2 style="margin:0">Which pet wears it?</h2>
        <form id="clf" class="stack-sm">
          <div class="petpick">${pets.map((p) => `<label class="pickpet"><input type="radio" name="pet" value="${esc(p.id)}" ${p.id === (pets.find((x) => !x.tagId) || pets[0]).id ? "checked" : ""}>${photoOrPh((p.photos || [])[0], "", p.name)}<span><b>${esc(p.name)}</b>${p.tagId ? `<small>has tag ${esc(p.tagId)} — picking ${esc(p.name)} moves this new tag onto them too</small>` : `<small>no tag yet</small>`}</span></label>`).join("")}</div>
          <p class="small muted" style="margin:0">Each pet can have its own tag: scan the next tag after this one to link it to another pet.</p>
          <div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn primary lg">Link tag</button><button type="button" class="btn" id="clNew">It's a different pet</button></div>
        </form>`
      : `
        <h2 style="margin:0">Add your pet first</h2>
        <p class="small muted" style="margin:0">A clear photo and your contact details are what a finder sees when they scan the tag.</p>
        <button class="btn primary lg" id="clNew">Add my pet</button>`}
    </div>
    <div class="card pad stack-sm">
      <h3 style="margin:0">Found a pet wearing this tag?</h3>
      <p class="small muted" style="margin:0">The owner hasn't registered it yet, so we can't reach them from the tag. Post a found pet: we'll alert neighbours and check it against every registered pet's photos.</p>
      <a class="btn sm" href="#found" style="align-self:flex-start">I found a pet</a>
    </div>
  </div>`;
  const remember = () => { try { localStorage.setItem("tmp_claim", id); } catch (e) { /* ignore */ } };
  if ($("#clSignup")) $("#clSignup").onclick = () => { remember(); openAuth("signup", "After you sign up, add your pet and we'll link tag " + id + "."); };
  if ($("#clLogin")) $("#clLogin").onclick = () => { remember(); openAuth("login", "Log in to link tag " + id + "."); };
  if ($("#clNew")) $("#clNew").onclick = () => { remember(); petForm(); };
  if ($("#clf")) $("#clf").addEventListener("submit", async (e) => { e.preventDefault(); await linkTag(id, formData(e.target).pet); });
}
/* Pre-made tags (printed batches, giveaways): type or paste each tag's code to link several tags to
   different pets in one go. A pasted scan link (…/t/TMP-XXXX-XXXX) works too. */
function normTagId(v) {
  let s = String(v || "").trim();
  const m = /\/t\/([A-Za-z0-9-]+)/.exec(s) || /#scan-([A-Za-z0-9-]+)/.exec(s); if (m) s = m[1];
  s = s.toUpperCase().replace(/[\s_.]/g, "").replace(/^TMP-?/, "").replace(/-/g, "");
  return s.length === 8 ? `TMP-${s.slice(0, 4)}-${s.slice(4)}` : s ? "TMP-" + s : "";
}
function linkTagsForm(onlyPetId) {
  if (needAccount("Create a free account (or log in) to link your tags.")) return;
  const pets = myPets().filter((p) => !onlyPetId || p.id === onlyPetId);
  if (!pets.length) { toast("Add your pet first"); petForm(); return; }
  openModal(onlyPetId ? `Link a tag to ${pets[0].name}` : "Link pre-made tags", `<form id="ltf" class="stack">
    <p class="small muted" style="margin:0">Type the code printed on the back of each tag (TMP-XXXX-XXXX), or paste the link you get when you scan it. Each pet gets its own tag.</p>
    ${pets.map((p) => `<div class="pickpet" style="align-items:center">${photoOrPh((p.photos || [])[0], "", p.name)}<span style="flex:1;min-width:0"><b>${esc(p.name)}</b>${p.tagId ? `<small>current tag ${esc(p.tagId)}</small>` : `<small>no tag yet</small>`}
      <input class="in" name="${esc(p.id)}" placeholder="TMP-XXXX-XXXX" autocapitalize="characters" autocomplete="off" spellcheck="false" style="margin-top:6px"></span></div>`).join("")}
    <p class="err" id="ltErr" hidden></p>
    <button class="btn primary">Link tags</button></form>`, () => {
    $("#ltf").addEventListener("submit", async (e) => {
      e.preventDefault();
      const err = (m) => { $("#ltErr").textContent = m; $("#ltErr").hidden = !m; };
      const want = Object.entries(formData(e.target)).map(([petId, v]) => [petId, normTagId(v)]).filter(([, t]) => t);
      if (!want.length) return err("Enter at least one tag code.");
      const ids = want.map(([, t]) => t);
      const bad = want.find(([, t]) => !TAG_RE.test(t)); if (bad) return err(`${bad[1]} isn't a TrackMyPet tag code. Check the back of the tag.`);
      if (new Set(ids).size !== ids.length) return err("Each tag can only go on one pet.");
      for (const [, t] of want) {
        const st = S.P.tagStatus ? await S.P.tagStatus(t).catch(() => ({})) : {};
        if (st.retired) return err(`Tag ${t} was cancelled and can't be used.`);
        if (st.claimed && !st.mine) return err(`Tag ${t} is already registered to another account.`);
      }
      $("#ltf button.btn.primary").disabled = true;
      const ok = await guard(async () => {
        for (const [petId, t] of want) {
          const mine = S.tags.find((x) => x.id === t && x.ownerId === S.me);
          if (mine && mine.petId && mine.petId !== petId && petById(mine.petId)) await S.P.update("pets", mine.petId, { tagId: "" }); // moving a tag from one pet to another
          await S.P.set("tags", t, Object.assign({ ownerId: S.me, petId, kind: "id", activatedAt: now(), lostMode: false, safeZone: { lat: DEFAULT_HOME.lat, lng: DEFAULT_HOME.lng, radius: 150 }, history: [], scans: [], lastPing: null }, mine ? { scans: mine.scans || [], history: mine.history || [] } : {}));
          await S.P.update("pets", petId, { tagId: t });
        }
      }, want.length === 1 ? `Tag ${want[0][1]} linked to ${petById(want[0][0]).name}` : `${want.length} tags linked`);
      if (ok) { closeModal(); route(); } else $("#ltf button.btn.primary").disabled = false;
    });
  });
}
async function linkTag(id, petId) {
  const pet = petById(petId); if (!pet) return;
  const old = pet.tagId && pet.tagId !== id ? pet.tagId : null;
  const ok = await guard(async () => {
    await S.P.set("tags", id, { ownerId: S.me, petId, kind: "id", activatedAt: now(), lostMode: false, safeZone: { lat: DEFAULT_HOME.lat, lng: DEFAULT_HOME.lng, radius: 150 }, history: [], scans: [], lastPing: null });
    await S.P.update("pets", petId, { tagId: id });
  }, `Tag linked to ${pet.name}`);
  if (!ok) return;
  try { localStorage.removeItem("tmp_claim"); } catch (e) { /* ignore */ }
  if (old) toast(`${pet.name}'s old tag ${old} still works too`);
  location.hash = "#tagready-" + id;
};
routes.tagready = function (id) {
  const tag = S.tags.find((t) => t.id === id && t.ownerId === S.me), pet = tag && petById(tag.petId);
  if (!pet) { location.hash = "#pets"; return; }
  $("#view").innerHTML = `<div class="finder"><div class="finder-top"><div class="finder-photo">${photoOrPh((pet.photos || [])[0], "", pet.name)}</div>
    <h1 class="disp">${esc(pet.name)}'s tag is ready</h1>
    <p>Tag <b>${esc(id)}</b> is linked. If anyone scans it, you get an alert and they see ${esc(pet.name)}'s photo and how to reach you.</p>
    <div class="row" style="justify-content:center;gap:8px;flex-wrap:wrap"><a class="btn primary" href="#scan-${esc(id)}">See what finders see</a><a class="btn" href="#pet-${esc(pet.id)}">${esc(pet.name)}'s profile</a>${myPets().length > 1 ? `<button class="btn" id="linkMore">Link another tag to a different pet</button>` : ""}</div></div></div>`;
  if ($("#linkMore")) $("#linkMore").onclick = () => linkTagsForm();
};
// a tag scanned before signing up / adding a pet: finish linking it as soon as there's a pet to link
function resumeClaim() {
  let id = ""; try { id = localStorage.getItem("tmp_claim") || ""; } catch (e) { /* ignore */ }
  if (!id || !S.email || currentRoute() === "scan") return;
  if (!S.loaded.pets || !S.loaded.tags) return;
  if (S.tags.some((t) => t.id === id)) { try { localStorage.removeItem("tmp_claim"); } catch (e) { /* ignore */ } return; }
  if (myPets().length) location.hash = "#scan-" + id;
}

/* ------------------------------------------------------------------ password reset + e-mail check */
function openForgot(prefill) {
  openModal("Reset your password", `<form id="fgf" class="stack">
    <p class="muted" style="margin:0">Enter the e-mail you signed up with. We'll send a link to choose a new password.</p>
    <div class="field"><label class="lbl" for="fg1">E-mail</label><input class="in" id="fg1" name="email" type="email" autocomplete="email" required value="${esc(prefill || "")}"></div>
    <p class="err" id="fgErr" hidden></p>
    <button class="btn primary">Send reset link</button>
  </form>`, () => {
    $("#fgf").addEventListener("submit", async (e) => {
      e.preventDefault();
      const email = $("#fg1").value.trim(), btn = $("#fgf button");
      btn.disabled = true;
      try {
        const r = await S.P.auth.forgot(email);
        $("#fgf").innerHTML = r && r.mail === false
          ? `<div class="banner warn">E-mail isn't switched on for this site yet, so we can't send reset links. Use <a href="#feedback">Send feedback</a> to reach the TrackMyPet team and we'll help.</div>`
          : `<div class="banner ok"><b>Check your inbox.</b> If there's an account for ${esc(email)}, a reset link is on its way. It works for one hour. Check spam if it doesn't arrive in a few minutes.</div>`;
      } catch (ex) { $("#fgErr").textContent = ex.message || "Something went wrong — try again."; $("#fgErr").hidden = false; btn.disabled = false; }
    });
  });
}
routes.reset = function (token) {
  routes.feed();
  if (!S.P.auth || !S.P.auth.reset) return;
  openModal("Choose a new password", `<form id="rsf" class="stack">
    <div class="field"><label class="lbl" for="rs1">New password (8+ characters)</label><input class="in" id="rs1" type="password" autocomplete="new-password" minlength="8" required></div>
    <div class="field"><label class="lbl" for="rs2">Type it again</label><input class="in" id="rs2" type="password" autocomplete="new-password" minlength="8" required></div>
    <p class="err" id="rsErr" hidden></p>
    <button class="btn primary">Save password and log in</button>
  </form>`, () => {
    $("#rsf").addEventListener("submit", async (e) => {
      e.preventDefault();
      const a = $("#rs1").value, b = $("#rs2").value, err = $("#rsErr");
      if (a !== b) { err.textContent = "The two passwords don't match."; err.hidden = false; return; }
      $("#rsf button").disabled = true;
      try { await S.P.auth.reset(token, a); location.hash = "#feed"; location.reload(); }
      catch (ex) { err.textContent = ex.message || "Something went wrong — try again."; err.hidden = false; $("#rsf button").disabled = false; }
    });
  });
};
routes.verify = async function (token) {
  routes.feed();
  if (!S.P.auth || !S.P.auth.verify) return;
  try { await S.P.auth.verify(token); S.verified = true; toast("E-mail confirmed. Lost-pet alerts will reach you."); }
  catch (ex) { toast(ex.message || "That confirmation link didn't work."); }
  history.replaceState(null, "", "#feed"); route();
};
function verifyBanner() {
  if (S.P.mode !== "server" || !S.email || S.verified !== false || !S.mailOn) return "";
  return `<div class="banner info small row" style="justify-content:space-between;align-items:center;gap:10px"><span><b>Confirm your e-mail.</b> We sent a link to ${esc(S.email)} so alerts can reach you.</span><button class="btn sm" id="resendVerify">Send it again</button></div>`;
}
document.addEventListener("click", async (e) => {
  if (e.target.id !== "resendVerify") return;
  e.target.disabled = true;
  try { await S.P.auth.resendVerify(); toast("Sent. Check your inbox (and spam)."); } catch (ex) { toast(ex.message || "Couldn't send — try again later."); e.target.disabled = false; }
});

/* ------------------------------------------------------------------ blocking */
function blockedSet() { const me = myProfile(); return new Set((me && me.blocked) || []); }
function blockUser(uid, name) {
  if (!uid || uid === S.me) return;
  confirmBox(`Block ${name || "this person"}?`, "You won't see their posts or comments, and their messages won't reach you. They aren't told. You can unblock them in Profile & settings.", "Block", async () => {
    const me = myProfile() || {};
    const list = Array.from(new Set((me.blocked || []).concat([uid])));
    const ok = await guard(() => S.P.update("profiles", S.me, { blocked: list }), `Blocked ${name || ""}`.trim());
    if (ok) { me.blocked = list; route(); }
  });
}
async function unblockUser(uid) {
  const me = myProfile() || {};
  const list = (me.blocked || []).filter((x) => x !== uid);
  // PATCH merges objects but replaces arrays, so this writes the shorter list
  const ok = await guard(() => S.P.update("profiles", S.me, { blocked: list }), "Unblocked");
  if (ok) { me.blocked = list; route(); }
}

/* ------------------------------------------------------------------ reporting */
function reportForm(p) {
  if (needAccount("Log in to report a post.")) return;
  const reasons = [["fake", "Fake or scam (e.g. asks for money upfront)"], ["offensive", "Offensive or abusive"], ["spam", "Spam or advertising"], ["privacy", "Shares someone's private information"], ["resolved", "Pet is already home / out of date"], ["other", "Something else"]];
  openModal("Report this post", `<form id="rpf" class="stack">
    <p class="muted" style="margin:0">Reports are private. A post is hidden once several neighbours report it, and the TrackMyPet team reviews it.</p>
    <fieldset class="stack-sm" style="border:0;padding:0;margin:0"><legend class="lbl">What's wrong?</legend>
      ${reasons.map(([v, t], i) => `<label class="check"><input type="radio" name="reason" value="${v}" ${i === 0 ? "required" : ""}> ${esc(t)}</label>`).join("")}
    </fieldset>
    <div class="field"><label class="lbl" for="rp2">Anything else we should know? (optional)</label><textarea class="in" id="rp2" name="note" rows="3" maxlength="500"></textarea></div>
    <label class="check"><input type="checkbox" name="block"> Also block ${esc(p.authorName || "this person")}, so I don't see their posts or messages</label>
    <button class="btn red">Send report</button>
  </form>`, () => {
    $("#rpf").addEventListener("submit", async (e) => {
      e.preventDefault();
      const d = formData(e.target);
      $("#rpf button").disabled = true;
      const r = await guard(() => S.P.report(p.id, d.reason, d.note));
      if (r) {
        closeModal(); toast("Thanks — we'll take a look.");
        if (d.block && p.authorId) { const me = myProfile() || {}; const list = Array.from(new Set((me.blocked || []).concat([p.authorId]))); await S.P.update("profiles", S.me, { blocked: list }).catch(() => {}); me.blocked = list; route(); }
      }
      else $("#rpf button").disabled = false;
    });
  });
}

/* ------------------------------------------------------------------ admin review */
/* Admin Stats: sign-ups, accounts and their pets, and how lost/found/sighting reports are going. */
routes.stats = async function () {
  if (!S.isAdmin || !S.P.admin || !S.P.admin.stats) { $("#view").innerHTML = `<div class="card pad"><h1>Not available</h1><p class="muted">This page is for the TrackMyPet team.</p></div>`; return; }
  $("#view").innerHTML = `<div class="card pad muted">Loading stats…</div>`;
  let d; try { d = await S.P.admin.stats(); } catch (e) { $("#view").innerHTML = `<div class="card pad">Couldn't load stats: ${esc(e.message || "")}</div>`; return; }
  if (currentRoute() !== "stats") return;
  const tile = (n, label, sub) => `<div class="stat"><b>${n}</b><span>${esc(label)}</span>${sub ? `<small class="muted">${esc(sub)}</small>` : ""}</div>`;
  const max = Math.max(1, ...d.signupsByDay.map((x) => x.n));
  const bars = d.signupsByDay.map((x) => `<div class="sbar" title="${esc(x.day)}: ${x.n}"><i style="height:${Math.round((x.n / max) * 100)}%"></i></div>`).join("");
  const sp = Object.entries(d.pets.species).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${n} ${k}${n === 1 ? "" : "s"}`).join(" · ");
  S.statsQ = S.statsQ || "";
  const rows = (q) => d.accounts.filter((a) => !q || norm([a.name, a.email, a.neighborhood, a.zip, a.pets.map((p) => p.name).join(" ")].join(" ")).includes(norm(q))).map((a) => `<tr>
      <td><b>${esc(a.name || "—")}</b>${a.admin ? ` <span class="tag general">admin</span>` : ""}<div class="small muted">${esc(a.email)}</div></td>
      <td class="small">${esc([a.neighborhood, a.zip].filter(Boolean).join(" "))}</td>
      <td class="small">${a.pets.length ? a.pets.map((p) => `<a href="#pet-${esc(p.id)}">${esc(p.name || "Unnamed")}</a> <span class="muted">${esc([p.species, p.breed].filter(Boolean).join(", "))}</span>${p.status === "lost" ? ` <span class="tag lost">lost</span>` : ""}${p.tag ? ` <span class="muted">· ${esc(p.tag)}</span>` : ""}`).join("<br>") : `<span class="muted">no pets</span>`}</td>
      <td class="small">${a.posts}</td>
      <td class="small">${new Date(a.joined).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}<div class="muted">${esc(a.via)}${a.confirmed ? "" : " · e-mail not confirmed"}</div></td></tr>`).join("") || `<tr><td colspan="5" class="muted">No matching accounts.</td></tr>`;
  $("#view").innerHTML = `<div class="stack-lg">
    <div class="row between" style="flex-wrap:wrap;gap:10px"><div class="stack-sm"><h1>Stats</h1><p class="muted" style="margin:0">Updated ${new Date(d.at).toLocaleString()}</p></div><div class="row" style="gap:8px"><a class="btn" href="#admin">Admin tools</a><button class="btn" id="stRefresh">Refresh</button></div></div>
    <h2>People</h2>
    <div class="statgrid">${tile(d.users.total, "accounts", `${d.users.confirmed} confirmed e-mail`)}${tile(d.users.last7, "new this week")}${tile(d.users.last30, "new in 30 days")}${tile(d.users.premiumWaitlist, "want Premium")}${tile(d.users.tagWaitlist, "want an engraved tag")}</div>
    <div class="card pad stack-sm"><div class="row between"><b>Sign-ups, last 30 days</b><span class="small muted">${d.signupsByDay[0].day} → ${d.signupsByDay[d.signupsByDay.length - 1].day}</span></div><div class="sbars">${bars}</div></div>
    <h2>Pets</h2>
    <div class="statgrid">${tile(d.pets.total, "pets registered", sp)}${tile(d.pets.lostNow, "lost right now")}${tile(d.pets.withPhoto, "with a photo")}${tile(d.pets.withTag, "with a QR or Live tag")}</div>
    <h2>Lost &amp; found</h2>
    <div class="statgrid">${tile(d.reports.reunited, "reunions", "posts marked home safe")}${tile(d.reports.lost, "lost reports", `${d.reports.openLost} still open`)}${tile(d.reports.found, "found reports", `${d.reports.openFound} still open · ${d.reports.foundNoAccount} without an account`)}${tile(d.reports.sightings, "sightings")}${tile(d.tags.scans, "tag scans")}${tile(d.reports.hidden, "hidden after reports")}</div>
    <h2>QR tags</h2>
    <div class="statgrid">${tile(d.tags.linked, "tags linked to pets")}${tile(d.tags.printedClaimed, "pre-printed tags claimed")}${tile(d.tags.printedUnused, "pre-printed tags unused")}</div>
    <div class="row between" style="flex-wrap:wrap;gap:10px"><h2 style="margin:0">Accounts (${d.accounts.length})</h2><input class="in" id="stQ" placeholder="Search name, e-mail, area or pet" value="${esc(S.statsQ)}" style="max-width:320px"></div>
    <div class="card" style="overflow-x:auto"><table class="stattable"><thead><tr><th>Name</th><th>Area</th><th>Pets</th><th>Posts</th><th>Joined</th></tr></thead><tbody id="stRows">${rows(S.statsQ)}</tbody></table></div>
    <p class="small muted">${d.reports.sample ? `${d.reports.sample} sample posts are included in the counts. ` : ""}E-mail addresses are only shown to admins.</p>
  </div>`;
  $("#stRefresh").onclick = () => routes.stats();
  $("#stQ").addEventListener("input", (e) => { S.statsQ = e.target.value; $("#stRows").innerHTML = rows(S.statsQ); });
};
routes.admin = async function () {
  if (!S.isAdmin || !S.P.admin) { $("#view").innerHTML = `<div class="card pad"><h1>Not available</h1><p class="muted">This page is for the TrackMyPet team.</p></div>`; return; }
  $("#view").innerHTML = `<div class="stack-lg"><div class="row between" style="flex-wrap:wrap;gap:10px"><div class="stack-sm"><h1>Admin</h1><p class="muted" style="margin:0">Pre-printed QR tags, reported posts, the Premium waitlist and tester feedback.</p></div><div class="row" style="gap:8px"><button class="btn sm" id="admMail">Send test e-mail</button><button class="btn sm" id="admBackup">Download backup</button></div></div><div id="admMailOut"></div><h2>Pre-printed QR tags</h2><div class="card pad stack-sm"><p class="small muted" style="margin:0">Make a batch of new tag IDs, then download it as a <b>print sheet (PDF)</b> to print yourself (actual size: 2-inch circles for punching and laminating, or 30 mm circles for stickers), as <b>QR images (SVG)</b> for a print shop or engraver, or as a <b>spreadsheet</b> for printers who make the QR codes themselves. Whoever scans a new tag first is asked to link it to their pet.</p>
    <form id="tbf" class="row" style="gap:8px;flex-wrap:wrap;align-items:flex-end"><div class="field" style="min-width:110px"><label class="lbl" for="tb1">How many</label><input class="in" id="tb1" name="count" type="number" min="1" max="2000" value="100" required></div><div class="field" style="flex:1;min-width:180px"><label class="lbl" for="tb2">Label (for you)</label><input class="in" id="tb2" name="label" placeholder="e.g. Farmers market, Dec"></div><button class="btn primary">Make batch</button></form>
    <div id="tbList" class="stack-sm"></div>
    <div class="row" style="justify-content:flex-end"><button class="btn sm ghost danger" id="tbDelAll">${ico("trash")} Delete all unused QR codes</button></div></div>
    <h2>Invite links</h2><div class="card pad stack-sm" id="admInv"><p class="small muted" style="margin:0">Make a one-time sign-up link to reply to a lost-pet post on Nextdoor or Facebook. The first person to sign up with it gets one free QR tag (a new tag ID, never one from a printed batch); after that it works as a normal sign-up link. Make a new link for each post.</p>
    <form id="invf" class="row" style="gap:8px;flex-wrap:wrap;align-items:flex-end"><div class="field" style="flex:1;min-width:200px"><label class="lbl" for="inv1">Note (for you)</label><input class="in" id="inv1" name="note" maxlength="120" placeholder="e.g. Nextdoor: lost beagle, San Carlos"></div><button class="btn primary">Create link</button></form>
    <div id="invOut"></div><div id="invList" class="stack-sm"></div></div>
    <h2>Reported posts</h2><p class="small muted" style="margin:-6px 0 0">A post is hidden automatically after 3 reports.</p><div id="admR" class="stack"><div class="card pad muted">Loading…</div></div>
    <h2>Premium waitlist</h2><div id="admW" class="card pad"></div><h2>Feedback</h2><div id="admF" class="stack"></div></div>`;
  $("#admMail").onclick = async (ev) => {
    ev.target.disabled = true; $("#admMailOut").innerHTML = `<div class="banner small">Sending…</div>`;
    try {
      const r = await S.P.admin.mailTest();
      $("#admMailOut").innerHTML = r.ok ? `<div class="banner ok small">Sent to <b>${esc(r.to)}</b> from <b>${esc(r.from)}</b> via ${esc(r.provider)}. Check your inbox (and spam).</div>`
        : `<div class="banner bad small"><b>Not sent.</b> From: ${esc(r.from)} · ${esc(r.provider)}<br>${esc(r.error || "")}${/not verified|domain/i.test(r.error || "") ? "<br>Fix: in Resend → Domains, verify the domain used in MAIL_FROM (or change MAIL_FROM to match a verified domain)." : ""}</div>`;
    } catch (e) { $("#admMailOut").innerHTML = `<div class="banner bad small">${esc(e.message)}</div>`; }
    ev.target.disabled = false;
  };
  $("#admBackup").onclick = async () => {
    try { const data = await S.P.admin.backup(); await S.P.download("trackmypet-backup-" + new Date().toISOString().slice(0, 10) + ".json", new Blob([JSON.stringify(data)], { type: "application/json" })); }
    catch (e) { toast(e.message || "Couldn't make the backup"); }
  };
  const [reps, fb] = await Promise.all([S.P.admin.reports().catch(() => []), S.P.admin.feedback().catch(() => [])]);
  $("#admR").innerHTML = reps.length ? reps.map((r) => `<div class="card pad stack-sm">
      <div class="row" style="justify-content:space-between;gap:8px;flex-wrap:wrap"><b>${r.post ? esc((r.post.type || "") + ": " + (r.post.petName || r.post.species || "post")) : "Post already deleted"}</b>${r.post && r.post.hidden ? `<span class="tag lost">hidden</span>` : `<span class="tag home">visible</span>`}</div>
      ${r.post ? `<p class="small" style="margin:0">${esc((r.post.text || r.post.description || "").slice(0, 240))}</p><p class="small muted" style="margin:0">by ${esc(r.post.authorName || "")} · ${esc(r.post.where || r.post.neighborhood || "")}</p>` : ""}
      ${r.reports.map((x) => `<div class="small"><b>${esc(x.reason)}</b> ${esc(x.note || "")} <span class="muted">${timeAgo(x.at)}</span></div>`).join("") || `<div class="small muted">Hidden by the team.</div>`}
      ${r.post ? `<div class="row" style="gap:8px;flex-wrap:wrap"><a class="btn sm" href="#post-${esc(r.postId)}">Open</a>${r.post.hidden ? `<button class="btn sm" data-adm="restore" data-id="${esc(r.postId)}">Restore</button>` : `<button class="btn sm" data-adm="hide" data-id="${esc(r.postId)}">Hide</button>`}<button class="btn sm red" data-adm="delete" data-id="${esc(r.postId)}">Delete</button></div>` : ""}
    </div>`).join("") : `<div class="card pad muted">Nothing reported. 🎉</div>`.replace(" 🎉", "");
  const saveCsv = (name, csv) => S.P.download(name, new Blob([csv], { type: "text/csv" }));
  const drawBatches = async () => {
    const bs = await S.P.admin.tagBatches().catch(() => []);
    $("#tbList").innerHTML = bs.length ? bs.map((b) => `<div class="batchrow"><span><b>${esc(b.label)}</b> <span class="small muted">· ${b.count} tags · ${b.claimed} linked · ${timeAgo(b.at)}</span></span>
      <span class="row" style="gap:6px;flex-wrap:wrap"><button class="btn sm primary" data-b2in="${esc(b.batch)}" data-label="${esc(b.label)}">${ico("print")} Print sheet, 2 in. for laminating (PDF)</button><button class="btn sm" data-bpdf="${esc(b.batch)}" data-label="${esc(b.label)}">${ico("print")} Print sheet, 30 mm (PDF)</button><button class="btn sm" data-bsvg="${esc(b.batch)}" data-label="${esc(b.label)}">QR images for print shop (SVG)</button><button class="btn sm" data-csv="${esc(b.batch)}" data-label="${esc(b.label)}">Spreadsheet (CSV)</button><button class="btn sm ghost danger" data-bdel="${esc(b.batch)}" data-label="${esc(b.label)}" data-count="${b.count}" data-claimed="${b.claimed}">${ico("trash")} ${b.claimed ? `Delete ${b.count - b.claimed} unused` : "Delete"}</button></span></div>`).join("") : `<span class="small muted">No batches yet.</span>`;
    const fname = (x, ext) => `trackmypet-tags-${x.dataset.label.replace(/[^A-Za-z0-9-]+/g, "-")}.${ext}`;
    const rowsOf = async (batch) => String(await S.P.admin.tagBatchCsv(batch)).trim().split("\n").slice(1).map((l) => { const [id, url] = l.split(","); return { id, url }; });
    $$("[data-csv]").forEach((x) => (x.onclick = async () => { try { await saveCsv(fname(x, "csv"), await S.P.admin.tagBatchCsv(x.dataset.csv)); } catch (e) { toast(e.message || "Couldn't download"); } }));
    $$("[data-b2in]").forEach((x) => (x.onclick = async () => { try { toast("Making the print sheet…"); await S.P.download(fname(x, "2in.pdf"), await PrintKit.batchSheet2inPdf(await rowsOf(x.dataset.b2in), x.dataset.label)); } catch (e) { console.error(e); toast(e.message || "Couldn't make the PDF"); } }));
    $$("[data-bpdf]").forEach((x) => (x.onclick = async () => { try { toast("Making the print sheet…"); await S.P.download(fname(x, "pdf"), await PrintKit.batchSheetPdf(await rowsOf(x.dataset.bpdf), x.dataset.label)); } catch (e) { console.error(e); toast(e.message || "Couldn't make the PDF"); } }));
    $$("[data-bdel]").forEach((x) => (x.onclick = () => {
      const unused = +x.dataset.count - +x.dataset.claimed, used = +x.dataset.claimed;
      if (!unused) { toast("Every tag in this batch is in use, so there's nothing to delete."); return; }
      confirmBox(used ? `Delete ${unused} unused tags from “${x.dataset.label}”?` : `Delete batch “${x.dataset.label}”?`,
        `${used ? `The ${used} tag${used > 1 ? "s" : ""} already linked to pets keep working. ` : ""}The ${unused} unused tag ID${unused > 1 ? "s" : ""} will be cancelled: if any were already printed, scanning them will say the tag was cancelled instead of letting someone link it. This can't be undone.`,
        "Delete", async () => { const ok = await guard(() => S.P.admin.deleteTagBatch(x.dataset.bdel)); if (ok) { toast(used ? `Deleted ${unused} unused tags` : "Batch deleted"); drawBatches(); } });
    }));
    $$("[data-bsvg]").forEach((x) => (x.onclick = async () => { try { await S.P.download(fname(x, "svg"), new Blob([PrintKit.batchSheetSvg(await rowsOf(x.dataset.bsvg))], { type: "image/svg+xml" })); } catch (e) { toast(e.message || "Couldn't make the file"); } }));
  };
  $("#tbDelAll").onclick = () => confirmBox("Delete every unused QR code?", "Tag IDs that aren't linked to a pet are cancelled in every batch: if any were printed, scanning them will say the tag was cancelled. Tags already linked to pets keep working. This can't be undone.", "Delete unused", async () => {
    const r = await guard(() => S.P.admin.deleteTagBatch("*"));
    if (r) { toast(r.removed ? `Deleted ${r.removed} unused QR code${r.removed > 1 ? "s" : ""}` : "There were no unused QR codes"); drawBatches(); }
  });
  $("#tbf").addEventListener("submit", async (e) => {
    e.preventDefault(); const d = formData(e.target), btn = e.target.querySelector("button"); btn.disabled = true;
    try { await S.P.admin.tagBatch(+d.count, d.label); toast(`Made ${d.count} tag IDs. Download them below.`); e.target.reset(); await drawBatches(); }
    catch (ex) { toast(ex.message || "Couldn't make the batch"); }
    btn.disabled = false;
  });
  drawBatches();
  $("#invf").addEventListener("submit", async (e) => {
    e.preventDefault(); const d = formData(e.target), btn = e.target.querySelector("button"); btn.disabled = true;
    try { const r = await S.P.admin.invite(d.note); adminInviteResult(r, d.note); e.target.reset(); adminInvites(); }
    catch (ex) { toast(ex.message || "Couldn't make the link"); }
    btn.disabled = false;
  });
  adminInvites();
  const wl = await S.P.admin.waitlist().catch(() => []);
  const nPrem = wl.filter((w) => w.premium !== false).length, nTag = wl.filter((w) => w.tag).length;
  $("#admW").innerHTML = wl.length ? `<p style="margin:0 0 8px"><b>${nPrem}</b> ${nPrem === 1 ? "person wants" : "people want"} Premium · <b>${nTag}</b> want an engraved tag by mail.</p><div class="small" style="white-space:pre-line">${wl.map((w) => esc([w.name, w.email, w.neighborhood, [w.premium !== false ? "Premium" : "", w.tag ? "engraved tag" : ""].filter(Boolean).join(" + ")].filter(Boolean).join(" · "))).join("\n")}</div>` : `<span class="muted">Nobody yet. People join from the "Premium: coming soon" tile and the "Order an engraved tag" card on a pet's page.</span>`;
  $("#admF").innerHTML = fb.length ? fb.map((f) => `<div class="card pad stack-sm"><div class="small muted">${esc(f.kind)} · ${esc(f.email || "anonymous")} · ${timeAgo(f.at)} · ${esc(f.page)}</div><div style="white-space:pre-wrap">${esc(f.text)}</div></div>`).join("") : `<div class="card pad muted">No feedback yet.</div>`;
  $$("[data-adm]").forEach((b) => (b.onclick = async () => {
    const act = b.dataset.adm;
    const go = async () => { await guard(() => S.P.admin.act(b.dataset.id, act), act === "delete" ? "Post deleted" : act === "hide" ? "Post hidden" : "Post restored"); routes.admin(); };
    if (act === "delete") confirmBox("Delete this post for good?", "This can't be undone.", "Delete", go); else go();
  }));
};

/* ------------------------------------------------------------------ testers */
const TEST_STEPS = [
  { id: "signup", t: "Create your account", d: "Use your real e-mail so alerts reach you.", href: "#signup", done: () => !!S.email },
  { id: "verify", t: "Confirm your e-mail", d: "Tap the link we e-mailed you.", done: () => S.verified === true || S.mailOn === false },
  { id: "pet", t: "Add your pet", d: "Name, a clear photo of their face, and any markings.", href: "#pets", done: () => S.pets.some((p) => p.ownerId === S.me) },
  { id: "tag", t: "Print a QR tag and scan it", d: "On your pet's page, print the QR tag, then scan it with your phone camera. You should get an alert.", href: "#pets", done: () => S.notes.some((n) => n.kind === "qr") },
  { id: "lost", t: "Report a pretend lost pet", d: "Start the title with TEST so neighbours know. Then print its flyer and mark it reunited.", href: "#lost", done: () => S.posts.some((p) => p.authorId === S.me && p.type === "lost") },
  { id: "sight", t: "Post a sighting on someone else's post", d: "Use \"I saw this pet\" on any lost-pet post.", href: "#feed", done: () => S.posts.some((p) => (p.comments || []).some((c) => c.by === S.me && c.kind === "sighting")) },
  { id: "found", t: "Try \"I found a pet\" with a photo", d: "Use a photo of your own pet. You should get a match alert.", href: "#found", done: () => S.notes.some((n) => n.kind === "match") },
  { id: "phone", t: "Add TrackMyPet to your phone's home screen", d: "iPhone: Share, then Add to Home Screen. Android: menu, then Install app.", done: null },
  { id: "logout", t: "Log out, then use \"Forgot your password?\"", d: "Make sure the reset e-mail arrives and works.", done: null },
];
function testerDone() { try { return JSON.parse(localStorage.getItem("tmp_test") || "{}"); } catch (e) { return {}; } }
routes.testing = function () {
  const ticked = testerDone();
  const rows = TEST_STEPS.map((s) => ({ ...s, ok: (s.done && s.done()) || !!ticked[s.id] }));
  const n = rows.filter((r) => r.ok).length;
  $("#view").innerHTML = `<div class="stack-lg">
    <div class="stack-sm"><h1>Help test TrackMyPet</h1><p class="muted" style="margin:0">Thanks for trying it out! Work through these at your own pace (about 20 minutes in all), and tell us anything that's confusing, broken or missing.</p></div>
    <div class="card pad stack-sm"><div class="row" style="justify-content:space-between"><b>${n} of ${rows.length} done</b></div><div class="meter"><i style="width:${Math.round((n / rows.length) * 100)}%"></i></div></div>
    <ol class="card pad stack" style="list-style:none;margin:0">
      ${rows.map((r) => `<li class="row" style="align-items:flex-start;gap:12px">
        <label class="check" style="margin-top:2px"><input type="checkbox" data-step="${r.id}" ${r.ok ? "checked" : ""} ${r.done && r.done() ? "disabled" : ""} aria-label="${esc(r.t)} done"></label>
        <div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:2px"><b${r.ok ? ' style="text-decoration:line-through;text-decoration-thickness:1px;opacity:.7"' : ""}>${esc(r.t)}</b><span class="small muted">${esc(r.d)}</span></div>
        ${r.href && !r.ok ? `<a class="btn sm" href="${r.href}">Go</a>` : ""}
      </li>`).join("")}
    </ol>
    <div class="card pad stack"><h2 style="margin:0">Tell us what you think</h2>${feedbackFormHtml("t")}</div>
  </div>`;
  $$("[data-step]").forEach((c) => (c.onchange = () => { const t = testerDone(); t[c.dataset.step] = c.checked; try { localStorage.setItem("tmp_test", JSON.stringify(t)); } catch (e) { /* ignore */ } routes.testing(); }));
  bindFeedback("t");
};
function feedbackFormHtml(k) {
  return `<form id="fb${k}" class="stack">
    <div class="field"><label class="lbl" for="fb${k}1">What kind of feedback?</label><select class="in" id="fb${k}1" name="kind"><option value="bug">Something's broken</option><option value="confusing">Something's confusing</option><option value="idea" selected>An idea or request</option><option value="love">Something I liked</option><option value="privacy">A question or request about my data</option></select></div>
    <div class="field"><label class="lbl" for="fb${k}2">Tell us more</label><textarea class="in" id="fb${k}2" name="text" rows="4" maxlength="4000" required placeholder="What were you trying to do, and what happened?"></textarea></div>
    ${S.email ? "" : `<div class="field"><label class="lbl" for="fb${k}3">Your e-mail (optional, if you'd like a reply)</label><input class="in" id="fb${k}3" name="email" type="email"></div>`}
    <button class="btn primary" style="align-self:flex-start">Send feedback</button>
  </form>`;
}
function bindFeedback(k, after) {
  const f = $("#fb" + k); if (!f) return;
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const d = formData(f);
    f.querySelector("button").disabled = true;
    let r = false;
    try { await S.P.feedback(Object.assign(d, { page: currentRoute() })); r = true; } catch (ex) { toast(ex.message || "Couldn't send — try again."); }
    if (r) { f.innerHTML = `<div class="banner ok"><b>Thank you!</b> Your feedback went straight to the TrackMyPet team.</div>`; if (after) setTimeout(after, 1600); }
    else f.querySelector("button").disabled = false;
  });
}
routes.feedback = function () {
  routes.feed();
  if (!S.P.feedback) return;
  openModal("Send feedback", feedbackFormHtml("m"), () => bindFeedback("m", closeModal));
};

/* ------------------------------------------------------------------ boot */
let qT;
$("#q").addEventListener("input", (e) => { clearTimeout(qT); qT = setTimeout(() => { S.q = e.target.value.trim(); if (!/^#?(feed|post)/.test(location.hash) && location.hash) location.hash = "#feed"; else route(); }, 220); });

async function boot() {
  S.P = await Platform.detect();
  if (!S.P) { $("#view").innerHTML = `<div class="card pad stack-sm"><h2>Sign in to use TrackMyPet</h2><p class="muted">This page needs you to be signed in to see and post neighbourhood alerts.</p></div>`; return; }
  const info = await S.P.init();
  S.me = info.userId; S.canWrite = info.canWrite; S.platformName = info.platformName || ""; S.demoLogin = info.demoLogin || ""; S.email = info.email || ""; S.persistent = info.persistent !== false;
  if (S.P.auth && S.P.auth.me && S.email) { try { const m = await S.P.auth.me(); S.verified = !!m.verified; S.isAdmin = !!m.admin; S.mailOn = !!m.mail; } catch (e) { /* offline */ } }
  const navAdmin = $("#navAdmin"); if (navAdmin) navAdmin.hidden = !S.isAdmin;
  const navStats = $("#navStats"); if (navStats) navStats.hidden = !S.isAdmin;
  syncPush();
  const navTest = $("#navTest"), navFb = $("#navFb"); if (S.P.mode !== "server") { if (navTest) navTest.hidden = true; if (navFb) navFb.hidden = true; }
  if (S.P.mode === "server" && !(window.Native && Native.is) && "serviceWorker" in navigator) { navigator.serviceWorker.register("sw.js").catch(() => {}); }
  const timer = setTimeout(() => { if (!S.loaded.posts) $("#view").insertAdjacentHTML("afterbegin", `<div class="banner warn small">Can't reach the data yet — showing what we have.</div>`); }, 10000);
  let pending;
  const schedule = () => { clearTimeout(pending); pending = setTimeout(() => { rerender(); onboarding(); resumeClaim(); }, 60); };
  for (const coll of Platform.COLLECTIONS) {
    S.P.subscribe(coll, (rows) => {
      if (coll === "profiles") { S.profiles = {}; rows.forEach((r) => (S.profiles[r.id] = r)); }
      else if (coll === "notifications") S.notes = rows;
      else if (coll === "posts") S.posts = rows.slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      else S[coll] = rows;
      S.loaded[coll] = true;
      if (coll === "posts") clearTimeout(timer);
      schedule();
    }, (err) => { console.warn(coll, err); S.loaded[coll] = true; schedule(); });
  }
  bindPostActions($("#view"));
  route();
  if (window.Native && Native.is && S.P.mode === "server") {
    Native.initPush(async (token) => {
      const cur = myProfile();
      const tokens = Array.from(new Set(((cur && cur.pushTokens) || []).concat([token]))).slice(-5);
      if (cur) S.P.update("profiles", S.me, { pushTokens: tokens }).catch(() => {});
      else S.pendingPushToken = token;
    }, (hash) => { location.hash = hash; });
  }
}
boot();
}
