# Membership pricing — how $7.99 / $79 was set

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
