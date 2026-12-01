# TrackMyPet Live Tag firmware: Nordic Thingy:91 X

This turns a **Nordic Thingy:91 X** (nRF9151: LTE-M/NB-IoT + GPS, $99 from DigiKey) into a working TrackMyPet Live Tag. It:

- gets a GPS fix,
- reports it over LTE-M to your TrackMyPet server (`/api/tags/<ID>/ping`, HTTPS),
- signs every report with the tag's own **device key** (HMAC-SHA256), so nobody else can fake its location,
- follows the server's schedule: every **2 minutes** normally, every **10 seconds** when you switch on **Lost Mode** in the app.

Your pet then shows on the live map in the app, with safe-zone alerts when it leaves home.

| LED | Meaning |
|---|---|
| purple blink | not set up yet: enter the tag ID and key (step 4) |
| blue | looking for GPS satellites |
| yellow | connecting and sending |
| 3 × green flash | location delivered |
| 3 × red flash | failed (no GPS fix, no network, or key/ID wrong); see the USB log |

Press the button to send a report right away.

## What you need
- Nordic **Thingy:91 X** and a USB-C cable
- A **nano-SIM with LTE-M data** in the Thingy's SIM slot, e.g. a 1NCE IoT SIM (about $14 for 10 years). Use the SIM that came with the kit if it has one.
- **nRF Util** from Nordic (free): <https://www.nordicsemi.com/Products/Development-tools/nRF-Util>. Then run `nrfutil install device`.
- TrackMyPet **Premium** on your account (Membership; the demo upgrade is fine for testing)

## Set up (about 15 minutes)

**1. Activate the tag in the app.** Live tags → **+ Activate a tag** → type any ID you like in the TMP format, e.g. `TMP-THGY-0001`, and pick your pet.

**2. Get its device key.** On the tag's card, tap **Device setup** and copy the **tag ID** and **device key**.
(If it says the server has no `TAG_SECRET`, add one in Render → Environment first.)

**3. Flash the firmware over USB.**
1. Plug the Thingy:91 X into your computer and switch it **ON** (SW1). Close any serial terminal that's using it.
2. Run `nrfutil device list` and note the serial number that starts with `THINGY91X_`.
3. Flash:
   ```
   nrfutil device program --firmware prebuilt/trackmypet-tag-thingy91x-v1.0.0-dfu.zip --serial-number THINGY91X_XXXXXXXXXXX
   ```

**4. Enter the tag ID and key.** Open the Thingy's serial port at 115200 baud. You can use nRF Connect for Desktop → **Serial Terminal**, or `screen /dev/ttyACM0 115200` on Mac/Linux. The Thingy shows two ports; use the first one. Then type:
```
tag id TMP-THGY-0001
tag key <paste the 64-character device key>
tag show
```
The settings are kept in flash, so you only do this once. `tag host <server>` changes the server, which defaults to `trackmypet.onrender.com`.

**5. Take it outside.** The first GPS fix needs open sky and can take a few minutes. After the green flashes, your pet's position appears under **Live tags** in the app. Try **Turn on Lost Mode**: within one report the tag switches to 10-second updates.

## Building it yourself
Needs the nRF Connect SDK **v3.4.2** (VS Code + nRF Connect extension, or `west`):
```
west build -b thingy91x/nrf9151/ns hardware/firmware/trackmypet_tag
```
- Output: `build/dfu_application.zip` (USB) and `build/trackmypet_tag/zephyr/zephyr.signed.hex`.
- You can also bake the ID and key into `prj.conf` (`CONFIG_TMP_TAG_ID`, `CONFIG_TMP_DEVICE_KEY`) instead of typing them.
- `make_certs.py` refreshes the trusted root certificates (ISRG/Let's Encrypt and Google Trust Services).

## How a report works
```
POST /api/tags/TMP-THGY-0001/ping            (HTTPS)
X-Tag-Signature: hex( HMAC-SHA256(device_key, "TMP-THGY-0001." + body) )
{"lat":37.502394,"lng":-122.244134,"accuracy":7}
→ 200 {"ok":true,"intervalSec":120}          (10 in Lost Mode)
```
The device key is `HMAC-SHA256(TAG_SECRET, "tag:" + TAG_ID)` on the server, so each tag has its own key and the server's master secret never leaves the server.

## Known limits of v1.0 (prototype)
- **Battery % isn't reported yet.** It needs the nPM1300 fuel-gauge driver (next step).
- **It turns LTE off while getting each GPS fix**, which is simple and reliable, but each report takes 10–30 s and uses more power than the production design (A-GNSS + PSM). Expect hours to a day or two on the Thingy's 1,350 mAh battery, not the 7–14 days planned for the real tag.
- **No cell-tower fallback indoors:** without a GPS fix it skips that report.
- **It's built with Nordic's default MCUboot signing key.** That's fine for a development kit; a production tag needs its own keys.
