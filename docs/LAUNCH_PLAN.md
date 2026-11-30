# TrackMyPet — launch plan (tag, pricing, hosting)

Hosted app: https://claude.ai/artifact/UTwLneoXwNTk42kgt3ATz3 · Code: trackmypet repo (git, main)

## Membership pricing — how $7.99 / $79 was set

## Plans

| | Free | Premium |
|---|---|---|
| Price | $0 | **$7.99 / month** (+ $29 Live Tag) or **$79 / year** (Live Tag included) |
| Pet profiles with photos | up to 3 | unlimited |
| Lost & found alerts to the neighbourhood | ✓ | ✓ + boosted to neighbouring areas |
| AI photo matching (top 3 ≥ 90 % alerted) | ✓ | ✓ |
| Printable LOST flyer with QR + tear-offs | ✓ | ✓ |
| QR collar tags (print-your-own, or $9.99 engraved ID Tag) | ✓ | ✓ |
| Sightings, comments, e-mail & text contact | ✓ | ✓ |
| Live Tag: live GPS map, 30-day history | — | ✓ |
| Safe-zone alerts, Lost Mode (10-s updates) | — | ✓ |
| SMS + e-mail alerts to up to 3 family members | — | ✓ |
| Free tag replacement once a year | — | ✓ |

The free tier deliberately includes everything that makes the **neighbourhood network** work (alerts, matching, flyers, QR). The more pets and neighbours in the network, the more valuable it is — including for Premium members.

## Unit economics (per Premium member)

**Live Tag landed cost: ≈ $48** (BOM, assembly, enclosure, 10-year SIM, amortised certification/tooling, freight — see `hardware/TAG_PLAN.md`).

**Running cost: ≈ $1.10 / month**

| Item | $/month |
|---|---:|
| Cloud hosting, database, storage | 0.20 |
| SMS + e-mail alerts (≈ 20 SMS/month avg.) | 0.25 |
| Payment processing (annual plan, amortised) | 0.22 |
| Customer support | 0.40 |
| Map/geocoding & AI matching calls | 0.03 |
| **Total** | **≈ 1.10** |

Tag replacement reserve: ≈ 8 % of members claim a replacement per year × $48 ≈ **$3.84 / member / year**.

### Annual plan — $79
| | Year 1 | Each renewal year |
|---|---:|---:|
| Revenue | 79.00 | 79.00 |
| Live Tag | −48.00 | — |
| Running cost (12 × 1.10) | −13.20 | −13.20 |
| Replacement reserve | −3.84 | −3.84 |
| **Contribution** | **≈ +14** | **≈ +62** |

### Monthly plan — $7.99 + $29 tag
- Monthly running cost is a bit higher (card fees on every charge): ≈ $1.40 → contribution ≈ **$6.27/month** after the replacement reserve.
- Tag shortfall $48 − $29 = $19 → **paid back in ≈ 3 months**.

### Market check
- Cellular GPS pet trackers (e.g. Tractive) sell the device for ~$49–69 and charge about $5–10/month on top — TrackMyPet's yearly plan includes the device.
- Bluetooth "AirTag-style" tags (~$29, no subscription) only update when a stranger's phone passes nearby, so they are not live tracking.

### Free-tier revenue
- Engraved QR + NFC ID Tag: $9.99 (costs ≈ $1.40).
- Roadmap: one-off **Lost Pet Boost** ($4.99 — pin the alert for 7 days and extend it to 3 neighbouring ZIP codes), sponsored listings for local vets/groomers/pet insurers (clearly labelled), free shelter & vet partner portal to bulk-scan found animals.

All figures are planning estimates at a 10,000-unit tag run; confirm with supplier quotes before launch.

## TrackMyPet collar tags — design & manufacturing plan

Two tags, one QR system:

| | **ID Tag** (Free add-on) | **Live Tag** (Premium) |
|---|---|---|
| What it does | QR code + NFC. Anyone who scans/taps it lands on the pet's page and the owner is alerted instantly. | Everything the ID Tag does **plus** live GPS location over LTE-M, safe-zone alerts and Lost Mode (10-second updates). |
| Power | None — works forever | 350 mAh Li-Po, magnetic USB-C charger |
| Size / weight | 30 mm disc, 4 g | 38 × 32 × 12 mm, ≈ 20 g (dogs ≥ 4 kg / 9 lb, large cats) |
| Landed cost | ≈ $1.40 | ≈ $48 (10k-unit run, incl. 10-year SIM) |
| Price to member | $9.99 | Included with $79/yr Premium, or $29 with $7.99/mo |

Every tag's QR code encodes `https://<your-domain>/t/<TAG-ID>`. The server (`/t/:tagId` in `server/server.js`) logs the scan, alerts the owner by push/SMS/e-mail, and redirects the finder to the pet's "Hi, I'm Biscuit!" page where they can message the owner — no app install needed. The NFC chip holds the same URL, so a phone tap does the same thing.

---

## 1. Live Tag — architecture

```
            ┌───────────────────────────── 38 mm ─────────────────────────────┐
            │  GNSS chip antenna     LTE flex antenna (wraps inside lid)       │
            │        │                         │                               │
            │   ┌────┴─────────────────────────┴───┐    LIS2DW12 accelerometer │
            │   │  Nordic nRF9151 SiP               │◄── (motion wake-up)       │
            │   │  LTE-M / NB-IoT modem + GNSS      │                           │
            │   │  Cortex-M33 app CPU (runs FW)     │──► LED + piezo (find-me)  │
            │   └────┬──────────────────┬───────────┘                           │
            │   1NCE SIM chip (MFF2)    │ PMIC / charger ◄── pogo pins (USB-C)  │
            │                           └── 350 mAh Li-Po                       │
            │   Back face: laser-etched QR + TAG-ID, NTAG213 NFC inlay           │
            └────────────────────────────────────────────────────────────────────┘
```

**Why the nRF9151:** one pre-certified System-in-Package gives the cellular modem (LTE-M + NB-IoT), GNSS and the application processor, so there is no separate MCU, no RF front-end design and the FCC/CE modular certification can be reused. Distributor pricing is about US$22 at 250 pcs (Farnell); we budget **$14 at 10k** pending a Nordic/distributor volume quote.

**Why LTE-M (not Bluetooth-only like AirTag):** Bluetooth trackers only update when a stranger's phone happens to pass by. A cellular tag reports by itself, anywhere with coverage, which is what "live location" means. Optionally, a later revision can add a BLE radio (nRF54L05, ≈ $1) to join the Apple Find My / Google Find Hub networks as a free fallback where there's no cell coverage.

### Bill of materials (target, 10k units)

| Part | Example | Unit cost |
|---|---|---:|
| Cellular + GNSS SiP | Nordic nRF9151-LACA | $14.00 |
| GNSS antenna | 1575 MHz ceramic chip | $0.70 |
| LTE antenna | flex-PCB antenna, 700–2200 MHz | $0.80 |
| Battery | 350 mAh Li-Po (502535), with PCM | $1.40 |
| Charger / PMIC | TI BQ25120A or nPM1300 | $0.75 |
| Accelerometer | ST LIS2DW12 | $0.40 |
| NFC | NTAG213 inlay | $0.15 |
| LED, piezo, pogo pads, passives | — | $0.40 |
| **Electronics subtotal** | | **$18.60** |
| 4-layer PCB 30 × 26 mm | | $0.70 |
| SMT assembly, programming, RF + current test | | $2.50 |
| Enclosure: PC shell + TPU overmold, ultrasonic weld (IP67) | | $1.60 |
| Collar slide-clip strap, magnetic USB-C charge cable | | $1.20 |
| Retail box + insert | | $0.60 |
| **Factory cost** | | **$25.20** |
| 1NCE IoT Lifetime Flat SIM — 10 years, 500 MB, 250 SMS (US price) | | $14.00 |
| Certification & tooling, amortised over first 10k units (see below) | | $6.00 |
| Freight, duty, 3 % returns reserve | | $2.80 |
| **Landed cost per Live Tag** | | **≈ $48.00** |

One-off costs amortised above (≈ $60k): FCC Part 15/22/24/27 with modular grant reuse, PTCRB/carrier approval (AT&T, T-Mobile, Verizon LTE-M), CE RED, battery UN38.3 + IEC 62133, steel injection-mould tooling (2-shot) ≈ $25k, test fixtures ≈ $5k.

### Data budget (why one 500 MB SIM lasts)
- A position report is ≈ 200 bytes on the wire (CoAP/DTLS or compact HTTPS with session reuse).
- Normal mode: report every 2 min **only while moving** (accelerometer-gated), ≈ 180 reports/day → ≈ 13 MB/year.
- Lost Mode: every 10 s for 48 h → ≈ 3.5 MB per incident.
- 500 MB covers 10+ years of normal use; a top-up is $10 / 500 MB if ever needed.

### Battery life (350 mAh)
| Mode | Behaviour | Estimate |
|---|---|---|
| At home, resting | PSM sleep, heartbeat every 30 min | 3–4 weeks |
| Normal day | 2-min reports while moving, ~6 h/day moving | 7–14 days |
| Lost Mode | GNSS + report every 10 s | 24–36 h |

The server reply to every ping tells the tag its next interval (`intervalSec`: 120 normal, 10 in Lost Mode), so the owner flips Lost Mode in the app and the tag picks it up on its next check-in.

### Firmware outline (Zephyr / nRF Connect SDK)
1. Boot → attach LTE-M (fallback NB-IoT), PSM + eDRX enabled.
2. Accelerometer interrupt wakes the CPU when the pet moves.
3. Get a fix: GNSS with A-GNSS assistance; if no fix in 60 s, use cell-tower location.
4. `POST /api/tags/<TAG-ID>/ping` with `{lat, lng, battery}` and header `X-Tag-Signature: HMAC-SHA256(device_key, TAG-ID + "." + body)`. Per-device keys are derived from a master secret and the serial and injected at the factory programming station (`TAG_SECRET` on the server).
5. Read `intervalSec` from the reply, sleep.
6. Long-press button → piezo chirp + LED (find-me); double-press → send an immediate ping.
7. Signed FOTA updates over LTE-M (MCUboot).

---

## 2. ID Tag — the $1.40 tag

| Part | Unit cost (1k–5k) |
|---|---:|
| 30 mm anodised aluminium blank, 1.5 mm, hole punched | $0.35 |
| Fiber-laser engraving: QR + TAG-ID + "Scan if found" (≈ 12 s/tag) | $0.20 |
| NTAG213 epoxy NFC sticker on the back, URL pre-encoded | $0.15 |
| Split ring + S-hook | $0.05 |
| Card backing + poly bag | $0.20 |
| Freight, duty, 5 % scrap | $0.45 |
| **Landed** | **≈ $1.40** |

Two equally cheap ways to make them:
- **Start (0–2k tags):** buy blanks in bulk and engrave in-house on a 30 W fiber laser (≈ $2.5k machine) — tags ship same day, QR codes generated by `scripts/` from the tag registry.
- **Scale (2k+):** send a CSV of TAG-IDs to a tag/badge supplier with variable-data laser engraving (common on Alibaba/1688, MOQ 500, 10–15 day lead time) and have them encode the NFC inlays from the same CSV.

Free members can also **print their own** QR tags from the app (pet page → *Print QR collar tags*) on waterproof sticker paper or shrink film.

---

## 3. Manufacturing roadmap

| Phase | Weeks | Units | What happens | Budget |
|---|---|---:|---|---:|
| **Proto** | 0–6 | 20 | nRF9151 DK + Thingy:91 X, 3D-printed housings, firmware MVP, field test with 20 dogs | $6k |
| **EVT** | 6–14 | 100 | Custom PCB via turnkey PCBA (JLCPCB/PCBWay), antenna tuning in an RF lab, FCC pre-scan | $15k |
| **DVT** | 14–24 | 500 | Aluminium soft tooling, IP67 + 1.5 m drop + chew tests, battery safety, certification submissions, beta with paying members | $45k |
| **PVT / MP** | 24–36 | 5k → 10k | Steel tooling at an EMS (Shenzhen, Penang or Vietnam), end-of-line test rig (current draw, GNSS C/N0, LTE attach, NFC read, QR verify), 100 % flashed + key-provisioned | ≈ $250k inventory |

Quality gates: 100 % functional test, AQL 1.0 cosmetic sampling, 48 h burn-in on 2 % of each lot, serial ↔ device key ↔ SIM ICCID ↔ TAG-ID recorded at the station and uploaded to the tag registry so activation in the app is a lookup.

## 4. Risks & mitigations
- **Module price/supply** → second-source design with Quectel BG77 + external MCU kept on file.
- **Coverage gaps (rural)** → BLE Find My/Find Hub fallback in rev B; cell-tower location when GNSS is blocked.
- **Collar loss** → slide-clip strap rated for 25 kg pull, plus the always-on QR/NFC back face.
- **Battery anxiety** → low-battery alert at 15 % (implemented in `server.js`), 1-hour fast charge.
