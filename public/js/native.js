/*
 * Native iPhone/Android features when TrackMyPet runs inside the Capacitor app.
 * In a browser every helper falls back to the web behaviour, so app.js can call them unconditionally.
 */
(function () {
  const C = window.Capacitor;
  const is = !!(C && typeof C.isNativePlatform === "function" && C.isNativePlatform());
  const P = (is && C.Plugins) || {};

  async function takePhoto(source) {
    // Returns a data URL, or null if the user cancelled. source: "CAMERA", "PHOTOS" or (default) ask.
    if (!P.Camera) return null;
    try {
      const r = await P.Camera.getPhoto({ resultType: "dataUrl", source: source || "PROMPT", quality: 80, width: 1400, correctOrientation: true, promptLabelHeader: "Pet photo", promptLabelPhoto: "Choose from library", promptLabelPicture: "Take photo" });
      return r && r.dataUrl ? r.dataUrl : null;
    } catch (e) { return null; } // cancelled or permission denied
  }

  async function initPush(onToken, onOpen) {
    if (!P.PushNotifications) return;
    try {
      let perm = await P.PushNotifications.checkPermissions();
      if (perm.receive === "prompt" || perm.receive === "prompt-with-rationale") perm = await P.PushNotifications.requestPermissions();
      if (perm.receive !== "granted") return;
      await P.PushNotifications.addListener("registration", (t) => onToken && onToken(t.value));
      await P.PushNotifications.addListener("registrationError", (e) => console.warn("push registration", e));
      await P.PushNotifications.addListener("pushNotificationActionPerformed", (a) => {
        const h = a && a.notification && a.notification.data && a.notification.data.hash;
        if (h && onOpen) onOpen(String(h));
      });
      await P.PushNotifications.register();
    } catch (e) { console.warn("push init", e); }
  }

  async function share(title, text, url) {
    if (P.Share) { try { await P.Share.share({ title, text, url, dialogTitle: title }); return true; } catch (e) { return false; } }
    if (navigator.share) { try { await navigator.share({ title, text, url }); return true; } catch (e) { return false; } }
    return false;
  }

  function blobToBase64(blob) {
    return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1]); r.onerror = rej; r.readAsDataURL(blob); });
  }

  // Save a generated PDF: writes it to the app cache and opens the share sheet (Print, Save to Files, AirDrop…).
  async function saveFile(filename, blob) {
    if (!P.Filesystem || !P.Share) return false;
    const w = await P.Filesystem.writeFile({ path: filename, data: await blobToBase64(blob), directory: "CACHE" });
    await P.Share.share({ title: filename, files: [w.uri], dialogTitle: "Print or save " + filename });
    return true;
  }

  function locate() {
    return new Promise((res) => {
      try { navigator.geolocation.getCurrentPosition((p) => res({ lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6) }), () => res(null), { enableHighAccuracy: true, timeout: 12000 }); }
      catch (e) { res(null); }
    });
  }

  if (is && P.StatusBar) { P.StatusBar.setStyle({ style: "LIGHT" }).catch(() => {}); }
  if (is) document.documentElement.classList.add("native");

  window.Native = { is, takePhoto, initPush, share, saveFile, locate };
})();
