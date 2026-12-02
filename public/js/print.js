/*
 * QR codes, the printable LOST flyer and the print-your-own QR collar tags.
 * Uses vendor/qrcode.js (MIT, Kazuhiko Arase) and vendor/jspdf.umd.min.js (MIT).
 */
(function () {
  function qrMatrix(text) {
    const qr = qrcode(0, "M");
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    const m = [];
    for (let r = 0; r < n; r++) { const row = []; for (let c = 0; c < n; c++) row.push(qr.isDark(r, c)); m.push(row); }
    return m;
  }

  // q = quiet zone (white border) in modules; 4 is the QR standard, safest for printing and engraving
  function qrSvg(text, px = 160, fg = "#111", q = 2) {
    const m = qrMatrix(text), n = m.length, s = n + q * 2;
    let d = "";
    m.forEach((row, r) => row.forEach((on, c) => { if (on) d += `M${c + q} ${r + q}h1v1h-1z`; }));
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${s} ${s}" width="${px}" height="${px}" shape-rendering="crispEdges" role="img" aria-label="QR code"><rect width="${s}" height="${s}" fill="#fff"/><path d="${d}" fill="${fg}"/></svg>`;
  }

  function qrPng(text, px = 600, q = 2) {
    const m = qrMatrix(text), n = m.length, s = n + q * 2, k = Math.max(1, Math.floor(px / s));
    const c = document.createElement("canvas");
    c.width = c.height = s * k;
    const g = c.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = "#000";
    m.forEach((row, r) => row.forEach((on, col) => { if (on) g.fillRect((col + q) * k, (r + q) * k, k, k); }));
    return c.toDataURL("image/png");
  }

  async function toJpegDataUrl(dataUrl) {
    if (!dataUrl) return null;
    try {
      const blob = await Platform.dataUrlToJpegBlob(dataUrl, 1400);
      return await new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(blob); });
    } catch (e) { return null; }
  }

  const logoCache = {};
  async function asset(path) {
    if (logoCache[path] !== undefined) return logoCache[path];
    try {
      const blob = await (await fetch(path)).blob();
      logoCache[path] = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(blob); });
    } catch (e) { logoCache[path] = null; }
    return logoCache[path];
  }

  function imgSize(dataUrl) {
    return new Promise((res) => { const i = new Image(); i.onload = () => res([i.naturalWidth, i.naturalHeight]); i.onerror = () => res([1, 1]); i.src = dataUrl; });
  }

  /**
   * Letter-size LOST flyer with photo, details, QR code and tear-off contact strips.
   * pet: {name, species, breed, color, sex, age, size, markings, photos[]}
   * info: {lastSeen, lastSeenAt, neighborhood, reward, notes, phone, email, ownerName}
   */
  async function flyerPdf(pet, info, url) {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: "pt", format: "letter" });
    const W = 612, H = 792, M = 36;
    const red = [239, 43, 45];
    // header band
    doc.setFillColor(...red); doc.rect(0, 0, W, 112, "F");
    doc.setTextColor(255, 255, 255); doc.setFont("helvetica", "bold"); doc.setFontSize(74);
    const species = (pet.species || "pet").toUpperCase();
    doc.text(`LOST ${species}`, W / 2, 82, { align: "center" });
    // photo
    const photo = await toJpegDataUrl((pet.photos || [])[0]);
    let y = 130;
    const boxW = W - 2 * M, boxH = 300;
    if (photo) {
      const [iw, ih] = await imgSize(photo);
      const k = Math.min(boxW / iw, boxH / ih), dw = iw * k, dh = ih * k;
      doc.addImage(photo, "JPEG", (W - dw) / 2, y + (boxH - dh) / 2, dw, dh);
    } else {
      doc.setDrawColor(180); doc.rect(M, y, boxW, boxH);
      doc.setTextColor(120); doc.setFontSize(18); doc.text("No photo on file", W / 2, y + boxH / 2, { align: "center" });
    }
    y += boxH + 34;
    doc.setTextColor(20, 20, 20); doc.setFont("helvetica", "bold"); doc.setFontSize(40);
    doc.text(pet.name || "Unnamed", M, y);
    if (info.reward) {
      doc.setFillColor(255, 210, 31); doc.roundedRect(W - M - 190, y - 32, 190, 42, 8, 8, "F");
      doc.setFontSize(22); doc.text(`REWARD ${info.reward}`.slice(0, 18), W - M - 95, y - 4, { align: "center" });
    }
    y += 24;
    doc.setFont("helvetica", "normal"); doc.setFontSize(14);
    const facts = [pet.breed, pet.color, pet.sex, pet.age && `${pet.age}`, pet.size].filter(Boolean).join(" · ");
    const factLines = doc.splitTextToSize(facts, W - 2 * M - 150);
    doc.text(factLines, M, y);
    y += 18 * factLines.length + 4; // long breed/colour lines wrap: start the next block below them
    const lines = [];
    if (pet.markings) lines.push(`Markings: ${pet.markings}`);
    if (info.lastSeen) lines.push(`Last seen: ${info.lastSeen}${info.lastSeenAt ? " — " + info.lastSeenAt : ""}`);
    if (info.notes) lines.push(info.notes);
    doc.setFontSize(13);
    const body = doc.splitTextToSize(lines.join("\n"), W - 2 * M - 150);
    doc.text(body.slice(0, 7), M, y);
    // QR
    const qr = qrPng(url, 600);
    doc.addImage(qr, "PNG", W - M - 130, 478, 130, 130);
    doc.setFontSize(9); doc.setTextColor(90);
    doc.text("Scan to report a sighting", W - M - 65, 618, { align: "center" });
    const logo = await asset("logo-horizontal.png");
    if (logo) { doc.addImage(logo, "PNG", M, 596, 150, 37.5); doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.setTextColor(110); doc.text("Report sightings on TrackMyPet", M + 160, 620); }
    // contact band
    const cy = 640;
    doc.setFillColor(7, 59, 76); doc.rect(0, cy, W, 58, "F");
    doc.setTextColor(255); doc.setFont("helvetica", "bold"); doc.setFontSize(24);
    const contact = [info.phone, info.email].filter(Boolean).join("   ");
    doc.text(contact || "Report on TrackMyPet", W / 2, cy + 37, { align: "center" });
    // tear-off strips
    const n = 8, sw = W / n, top = cy + 64;
    doc.setTextColor(20); doc.setFont("helvetica", "bold"); doc.setFontSize(9);
    doc.setLineDashPattern([3, 3], 0); doc.setDrawColor(120);
    for (let i = 0; i < n; i++) {
      if (i) doc.line(i * sw, top, i * sw, H);
      const t1 = `${pet.name || "Pet"}`, t2 = info.phone || info.email || "TrackMyPet";
      doc.text(t1, i * sw + sw / 2 - 4, H - 8, { angle: 90 });
      doc.setFont("helvetica", "normal");
      doc.text(t2.slice(0, 22), i * sw + sw / 2 + 9, H - 8, { angle: 90 });
      doc.setFont("helvetica", "bold");
    }
    doc.setLineDashPattern([], 0);
    return doc.output("blob");
  }

  /** A sheet of 12 round QR collar tags (print on sticker paper, laminate or use shrink film). */
  async function tagSheetPdf(pet, url, phone) {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: "pt", format: "letter" });
    const qr = qrPng(url, 500);
    const logo = await asset("logo-horizontal.png"), markImg = await asset("logo-mark.png");
    if (logo) doc.addImage(logo, "PNG", 36, 18, 104, 26);
    doc.setFont("helvetica", "bold"); doc.setFontSize(16);
    doc.text(`QR collar tags — ${pet.name || "pet"}`, logo ? 150 : 36, 38);
    doc.setFont("helvetica", "normal"); doc.setFontSize(10);
    doc.text("Cut out, laminate or print on waterproof sticker stock, and attach to the collar. Anyone who scans it alerts you instantly.", 36, 56);
    const cols = 3, rows = 4, d = 150, gx = (612 - cols * d) / (cols + 1), top = 80, gy = 22;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const x = gx + c * (d + gx), y = top + r * (d + gy);
      doc.setDrawColor(200); doc.circle(x + d / 2, y + d / 2, d / 2);
      if (markImg) doc.addImage(markImg, "PNG", x + d / 2 - 9, y + 6, 18, 18, "tmp-mark", "FAST");
      doc.addImage(qr, "PNG", x + 36, y + 26, d - 72, d - 72, "tmp-petqr", "FAST");
      doc.setFontSize(11); doc.setFont("helvetica", "bold");
      doc.text(`I'm ${pet.name || "lost"}! Scan me`, x + d / 2, y + d - 26, { align: "center" });
      doc.setFont("helvetica", "normal"); doc.setFontSize(9);
      if (phone) doc.text(phone, x + d / 2, y + d - 14, { align: "center" });
    }
    return doc.output("blob");
  }


  /* Batch of pre-printed tags, actual size: 30 mm discs, QR (with a standard 4-module white border) + tag ID.
     rows = [{ id, url }]. PDF for printing at home / sticker sheets; SVG (mm units, vector) for print shops and engravers. */
  const MM = 72 / 25.4; // points per mm
  async function batchSheetPdf(rows, title) {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: "pt", format: "letter" });
    const D = 30 * MM, cols = 5, rowsPer = 6, gapX = (612 - cols * D) / (cols + 1), top = 58, gapY = 12 * MM / 2 + 6;
    rows.forEach((r, i) => {
      const k = i % (cols * rowsPer);
      if (i && k === 0) doc.addPage();
      if (k === 0) {
        doc.setFont("helvetica", "bold"); doc.setFontSize(11);
        doc.text(`${title || "TrackMyPet tags"}: ${rows.length} tags, page ${Math.floor(i / (cols * rowsPer)) + 1}. Print at 100% (actual size): each circle is 30 mm.`, 36, 34);
        doc.setFont("helvetica", "normal"); doc.setFontSize(8.5);
        doc.text("Scan a few with a phone before printing them all. Grey circle = cut line.", 36, 46);
      }
      const c = k % cols, rr = Math.floor(k / cols);
      const x = gapX + c * (D + gapX), y = top + rr * (D + gapY), cx = x + D / 2;
      doc.setDrawColor(190); doc.setLineWidth(0.5); doc.circle(cx, y + D / 2, D / 2);
      doc.setFillColor(150); doc.circle(cx, y + 2.6 * MM, 1.1 * MM, "S");
      const q = 17 * MM;
      doc.addImage(qrPng(r.url, 300, 4), "PNG", cx - q / 2, y + 4.6 * MM, q, q, undefined, "FAST");
      doc.setFont("helvetica", "bold"); doc.setFontSize(6.2); doc.setTextColor(20);
      doc.text(r.id, cx, y + 24.2 * MM, { align: "center" });
      doc.setFont("helvetica", "normal"); doc.setFontSize(5.2);
      doc.text("SCAN IF FOUND", cx, y + 26.6 * MM, { align: "center" });
    });
    return doc.output("blob");
  }
  /* Same batch, 2-inch discs (12 per letter page) for the laminate-and-slide-on method:
     cut with a 2" circle punch, seal in an ID-tag laminating pouch, trim leaving clear wings, slot-punch the wings.
     Bigger QR (about 29 mm) so it scans from further away through laminate. */
  async function batchSheet2inPdf(rows, title) {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: "pt", format: "letter" });
    const D = 144, cols = 3, rowsPer = 4, gapX = (612 - cols * D) / (cols + 1), top = 74, gapY = (792 - top - 24 - rowsPer * D) / (rowsPer - 1);
    const mark = await asset("logo-mark.png");
    rows.forEach((r, i) => {
      const k = i % (cols * rowsPer);
      if (i && k === 0) doc.addPage();
      if (k === 0) {
        doc.setFont("helvetica", "bold"); doc.setFontSize(11); doc.setTextColor(20);
        doc.text(`${title || "TrackMyPet tags"}: ${rows.length} tags, page ${Math.floor(i / (cols * rowsPer)) + 1}. Print at 100% (actual size): each circle is 2 inches.`, 36, 32);
        doc.setFont("helvetica", "normal"); doc.setFontSize(8.5);
        doc.text("Scan a few before printing them all. Punch each circle with a 2\" circle punch, seal it in an ID-tag laminating pouch,", 36, 46);
        doc.text("trim the plastic leaving a clear wing left and right, and slot-punch each wing for the collar strap.", 36, 57);
      }
      const c = k % cols, rr = Math.floor(k / cols);
      const x = gapX + c * (D + gapX), y = top + rr * (D + gapY), cx = x + D / 2;
      doc.setDrawColor(190); doc.setLineWidth(0.5); doc.circle(cx, y + D / 2, D / 2);
      doc.setFont("helvetica", "bold"); doc.setFontSize(9); doc.setTextColor(20);
      const head = "SCAN IF FOUND", tw = doc.getTextWidth(head), lw = mark ? 14 : 0, x0 = cx - (tw + lw) / 2;
      if (mark) doc.addImage(mark, "PNG", x0, y + 16.5, 11, 11, "tmp-mark", "FAST"); // one copy of the logo, reused
      doc.text(head, x0 + lw, y + 25);
      const q = 80;
      doc.addImage(qrPng(r.url, 300, 4), "PNG", cx - q / 2, y + 31, q, q, undefined, "FAST");
      doc.setFont("helvetica", "bold"); doc.setFontSize(8.5);
      doc.text(r.id, cx, y + 120.5, { align: "center" });
      doc.setFont("helvetica", "normal"); doc.setFontSize(6.3);
      doc.text("alerts my owner instantly", cx, y + 129, { align: "center" });
    });
    return doc.output("blob");
  }
  function qrPath(text, x0, y0, size, q = 4) {
    const m = qrMatrix(text), n = m.length, s = n + q * 2, u = size / s;
    let d = "";
    m.forEach((row, r) => row.forEach((on, c) => { if (on) d += `M${(x0 + (c + q) * u).toFixed(3)} ${(y0 + (r + q) * u).toFixed(3)}h${u.toFixed(3)}v${u.toFixed(3)}h${(-u).toFixed(3)}z`; }));
    return d;
  }
  function batchSheetSvg(rows) {
    const D = 30, gap = 6, cols = 10, n = rows.length, rowsN = Math.ceil(n / cols);
    const W = cols * (D + gap) + gap, H = rowsN * (D + gap) + gap;
    const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
    const parts = rows.map((r, i) => {
      const x = gap + (i % cols) * (D + gap), y = gap + Math.floor(i / cols) * (D + gap), cx = x + D / 2;
      return `<g id="${esc(r.id)}"><circle cx="${cx}" cy="${y + D / 2}" r="${D / 2 - 0.05}" fill="none" stroke="#ff0000" stroke-width="0.1"/>`
        + `<circle cx="${cx}" cy="${y + 2.6}" r="1.1" fill="none" stroke="#ff0000" stroke-width="0.1"/>`
        + `<rect x="${cx - 8.5}" y="${y + 4.6}" width="17" height="17" fill="#fff"/><path d="${qrPath(r.url, cx - 8.5, y + 4.6, 17)}" fill="#000"/>`
        + `<text x="${cx}" y="${y + 24.4}" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="2.2" text-anchor="middle">${esc(r.id)}</text>`
        + `<text x="${cx}" y="${y + 26.9}" font-family="Arial, Helvetica, sans-serif" font-size="1.8" text-anchor="middle">SCAN IF FOUND</text></g>`;
    }).join("");
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}mm" height="${H}mm" viewBox="0 0 ${W} ${H}"><desc>TrackMyPet tags, 1:1 in mm. Black = print/engrave, red hairline = cut line (do not print). Each group id is the tag ID.</desc>${parts}</svg>`;
  }

  window.PrintKit = { qrSvg, qrPng, flyerPdf, tagSheetPdf, batchSheetPdf, batchSheet2inPdf, batchSheetSvg };
})();
