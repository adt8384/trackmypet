/*
 * TrackMyPet Live Tag firmware: Nordic Thingy:91 X (nRF9151, LTE-M + GNSS).
 *
 * Loop:
 *   1. Pause LTE and get a GNSS fix (GNSS and LTE share the radio).
 *   2. Reconnect LTE-M and POST {lat,lng,battery} over HTTPS to
 *        https://<CONFIG_TMP_SERVER_HOST>/api/tags/<CONFIG_TMP_TAG_ID>/ping
 *      signed with  X-Tag-Signature: hex(HMAC-SHA256(device_key, TAG_ID "." body))
 *   3. Sleep for the interval the server replies with (120 s normally, 10 s in Lost Mode).
 *
 * LED: blue = getting a fix, yellow = sending, green flash = delivered, red flash = failed,
 *      purple blink = not set up yet (enter the tag ID and device key over USB, see README).
 * Button: press to send a report right now.
 *
 * Settings are typed over the USB serial port and kept in flash:
 *   tag id TMP-XXXX-XXXX     tag key <64 hex chars>     tag host trackmypet.onrender.com
 *   tag show                 tag send
 */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <zephyr/kernel.h>
#include <zephyr/logging/log.h>
#include <zephyr/net/socket.h>
#include <zephyr/net/tls_credentials.h>
#include <modem/nrf_modem_lib.h>
#include <modem/lte_lc.h>
#include <modem/modem_key_mgmt.h>
#include <nrf_modem_gnss.h>
#include <dk_buttons_and_leds.h>
#include <zephyr/settings/settings.h>
#include <zephyr/shell/shell.h>

#include "hmac_sha256.h"
#include "root_certs.h"

LOG_MODULE_REGISTER(trackmypet, LOG_LEVEL_INF);

#define SEC_TAG_BASE 4210 /* one modem security tag per root CA: 4210..4213 */
#define NUM_CAS ARRAY_SIZE(root_cas)
#define LED_RED DK_LED1
#define LED_GREEN DK_LED2
#define LED_BLUE DK_LED3

static K_SEM_DEFINE(fix_sem, 0, 1);
static K_SEM_DEFINE(wake_sem, 0, 1);
static struct nrf_modem_gnss_pvt_data_frame last_pvt;
static bool have_fix;
static int working_ca = -1; /* index of the root CA that last worked */
static char resp[1024];

/* ------------------------------------------------------------------ settings (kept in flash) */
static char cfg_host[64] = CONFIG_TMP_SERVER_HOST;
static char cfg_id[32] = CONFIG_TMP_TAG_ID;
static char cfg_key[80] = CONFIG_TMP_DEVICE_KEY;

static int cfg_set(const char *name, size_t len, settings_read_cb read_cb, void *cb_arg)
{
	char *dst = NULL;
	size_t cap = 0;

	if (!strcmp(name, "host")) { dst = cfg_host; cap = sizeof(cfg_host); }
	else if (!strcmp(name, "id")) { dst = cfg_id; cap = sizeof(cfg_id); }
	else if (!strcmp(name, "key")) { dst = cfg_key; cap = sizeof(cfg_key); }
	else { return -ENOENT; }
	if (len >= cap) { return -EINVAL; }
	int n = read_cb(cb_arg, dst, len);

	if (n < 0) { return n; }
	dst[n] = 0;
	return 0;
}
SETTINGS_STATIC_HANDLER_DEFINE(tmp, "tmp", NULL, cfg_set, NULL, NULL);

static bool configured(void)
{
	return strlen(cfg_id) >= 6 && strcmp(cfg_id, "TMP-XXXX-XXXX") != 0;
}

static int save(const struct shell *sh, const char *name, char *dst, size_t cap, const char *val)
{
	if (strlen(val) >= cap) { shell_error(sh, "Too long"); return -EINVAL; }
	strcpy(dst, val);
	char path[16];

	snprintf(path, sizeof(path), "tmp/%s", name);
	int err = settings_save_one(path, dst, strlen(dst));

	if (err) { shell_error(sh, "Saving failed: %d", err); return err; }
	shell_print(sh, "Saved %s. It will be used for the next report.", name);
	return 0;
}

static int cmd_id(const struct shell *sh, size_t argc, char **argv)
{
	return save(sh, "id", cfg_id, sizeof(cfg_id), argv[1]);
}

static int cmd_key(const struct shell *sh, size_t argc, char **argv)
{
	if (strlen(argv[1]) != 64) { shell_error(sh, "The device key is 64 characters long (0-9, a-f)"); return -EINVAL; }
	return save(sh, "key", cfg_key, sizeof(cfg_key), argv[1]);
}

static int cmd_host(const struct shell *sh, size_t argc, char **argv)
{
	const char *h = argv[1];

	if (!strncmp(h, "https://", 8)) { h += 8; }
	return save(sh, "host", cfg_host, sizeof(cfg_host), h);
}

static int cmd_show(const struct shell *sh, size_t argc, char **argv)
{
	shell_print(sh, "host: %s", cfg_host);
	shell_print(sh, "id:   %s", cfg_id);
	shell_print(sh, "key:  %s", strlen(cfg_key) ? "set (hidden)" : "not set");
	return 0;
}

static int cmd_send(const struct shell *sh, size_t argc, char **argv)
{
	shell_print(sh, "Sending a report now...");
	k_sem_give(&wake_sem);
	return 0;
}

SHELL_STATIC_SUBCMD_SET_CREATE(tag_cmds,
	SHELL_CMD_ARG(id, NULL, "Set the tag ID shown in the app: tag id TMP-XXXX-XXXX", cmd_id, 2, 0),
	SHELL_CMD_ARG(key, NULL, "Set the device key from the app: tag key <64 hex chars>", cmd_key, 2, 0),
	SHELL_CMD_ARG(host, NULL, "Set the server: tag host trackmypet.onrender.com", cmd_host, 2, 0),
	SHELL_CMD(show, NULL, "Show the current settings", cmd_show),
	SHELL_CMD(send, NULL, "Send a location report now", cmd_send),
	SHELL_SUBCMD_SET_END);
SHELL_CMD_REGISTER(tag, &tag_cmds, "TrackMyPet tag settings", NULL);

/* ------------------------------------------------------------------ LEDs & button */
static void led(bool r, bool g, bool b)
{
	dk_set_led(LED_RED, r);
	dk_set_led(LED_GREEN, g);
	dk_set_led(LED_BLUE, b);
}

static void flash(bool ok)
{
	for (int i = 0; i < 3; i++) {
		led(!ok, ok, false);
		k_sleep(K_MSEC(150));
		led(false, false, false);
		k_sleep(K_MSEC(150));
	}
}

static void button_handler(uint32_t state, uint32_t changed)
{
	if (changed & state & DK_BTN1_MSK) {
		LOG_INF("Button: sending a report now");
		k_sem_give(&wake_sem);
	}
}

/* ------------------------------------------------------------------ certificates */
static int provision_certs(void)
{
	for (int i = 0; i < NUM_CAS; i++) {
		int tag = SEC_TAG_BASE + i;
		const char *pem = root_cas[i].pem;
		/* modem_key_mgmt_cmp returns 0 when the stored credential matches */
		if (modem_key_mgmt_cmp(tag, MODEM_KEY_MGMT_CRED_TYPE_CA_CHAIN, pem, strlen(pem)) == 0) {
			continue;
		}
		int err = modem_key_mgmt_write(tag, MODEM_KEY_MGMT_CRED_TYPE_CA_CHAIN, pem, strlen(pem));
		if (err) {
			LOG_ERR("Writing %s to sec tag %d failed: %d", root_cas[i].name, tag, err);
			return err;
		}
		LOG_INF("Stored root CA %s in sec tag %d", root_cas[i].name, tag);
	}
	return 0;
}

/* ------------------------------------------------------------------ GNSS */
static void gnss_event_handler(int event)
{
	if (event != NRF_MODEM_GNSS_EVT_PVT) {
		return;
	}
	struct nrf_modem_gnss_pvt_data_frame pvt;

	if (nrf_modem_gnss_read(&pvt, sizeof(pvt), NRF_MODEM_GNSS_DATA_PVT) != 0) {
		return;
	}
	if (pvt.flags & NRF_MODEM_GNSS_PVT_FLAG_FIX_VALID) {
		last_pvt = pvt;
		have_fix = true;
		k_sem_give(&fix_sem);
	}
}

static int get_fix(int timeout_s)
{
	int err;

	have_fix = false;
	k_sem_reset(&fix_sem);

	/* GNSS can't run while LTE is active: pause LTE, keep GNSS on. */
	err = lte_lc_func_mode_set(LTE_LC_FUNC_MODE_DEACTIVATE_LTE);
	if (!err) {
		err = lte_lc_func_mode_set(LTE_LC_FUNC_MODE_ACTIVATE_GNSS);
	}
	if (err) {
		LOG_ERR("Could not switch to GNSS mode: %d", err);
		return err;
	}

	nrf_modem_gnss_fix_interval_set(0);          /* single fix */
	nrf_modem_gnss_fix_retry_set(timeout_s);     /* give up after timeout_s */
	nrf_modem_gnss_use_case_set(NRF_MODEM_GNSS_USE_CASE_MULTIPLE_HOT_START);

	err = nrf_modem_gnss_start();
	if (err) {
		LOG_ERR("GNSS start failed: %d", err);
		return err;
	}
	LOG_INF("Looking for satellites (up to %d s)...", timeout_s);
	k_sem_take(&fix_sem, K_SECONDS(timeout_s + 5));
	nrf_modem_gnss_stop();

	if (!have_fix) {
		LOG_WRN("No GNSS fix this time (indoors? try near a window)");
		return -ETIMEDOUT;
	}
	LOG_INF("Fix: %d.%06d, %d.%06d (accuracy %d m)",
		(int)last_pvt.latitude, abs((int)((last_pvt.latitude - (int)last_pvt.latitude) * 1e6)),
		(int)last_pvt.longitude, abs((int)((last_pvt.longitude - (int)last_pvt.longitude) * 1e6)),
		(int)last_pvt.accuracy);
	return 0;
}

/* ------------------------------------------------------------------ HTTPS */
/* Format a coordinate with 6 decimals without needing float printf support. */
static void fmt_coord(char *out, size_t n, double v)
{
	long micro = (long)(v * 1000000.0 + (v >= 0 ? 0.5 : -0.5));
	long whole = labs(micro) / 1000000, frac = labs(micro) % 1000000;

	snprintf(out, n, "%s%ld.%06ld", micro < 0 ? "-" : "", whole, frac);
}

static int connect_tls(const char *host, int ca)
{
	struct zsock_addrinfo hints = {.ai_family = AF_INET, .ai_socktype = SOCK_STREAM};
	struct zsock_addrinfo *res = NULL;
	int err = zsock_getaddrinfo(host, "443", &hints, &res);

	if (err || !res) {
		LOG_ERR("DNS lookup for %s failed: %d", host, err);
		return -EHOSTUNREACH;
	}

	int fd = zsock_socket(AF_INET, SOCK_STREAM, IPPROTO_TLS_1_2);

	if (fd < 0) {
		zsock_freeaddrinfo(res);
		return -errno;
	}

	sec_tag_t tag = SEC_TAG_BASE + ca;
	int verify = ZSOCK_TLS_PEER_VERIFY_REQUIRED;
	struct zsock_timeval tmo = {.tv_sec = 30};

	zsock_setsockopt(fd, ZSOCK_SOL_TLS, ZSOCK_TLS_SEC_TAG_LIST, &tag, sizeof(tag));
	zsock_setsockopt(fd, ZSOCK_SOL_TLS, ZSOCK_TLS_PEER_VERIFY, &verify, sizeof(verify));
	zsock_setsockopt(fd, ZSOCK_SOL_TLS, ZSOCK_TLS_HOSTNAME, host, strlen(host));
	zsock_setsockopt(fd, ZSOCK_SOL_SOCKET, ZSOCK_SO_RCVTIMEO, &tmo, sizeof(tmo));
	zsock_setsockopt(fd, ZSOCK_SOL_SOCKET, ZSOCK_SO_SNDTIMEO, &tmo, sizeof(tmo));

	err = zsock_connect(fd, res->ai_addr, res->ai_addrlen);
	zsock_freeaddrinfo(res);
	if (err) {
		err = -errno;
		zsock_close(fd);
		return err;
	}
	return fd;
}

/* Returns the HTTP status (200 = delivered); *interval_s gets the server's next interval. */
static int send_ping(int *interval_s)
{
	const char *host = cfg_host;
	const char *tag_id = cfg_id;
	char lat[24], lng[24], body[128], sig[65], req[640];
	uint8_t mac[32];

	fmt_coord(lat, sizeof(lat), last_pvt.latitude);
	fmt_coord(lng, sizeof(lng), last_pvt.longitude);
	snprintf(body, sizeof(body), "{\"lat\":%s,\"lng\":%s,\"accuracy\":%d}", lat, lng, (int)last_pvt.accuracy);

	/* signature = HMAC-SHA256(device key, "<TAG_ID>.<body>") */
	char prefix[48];

	snprintf(prefix, sizeof(prefix), "%s.", tag_id);
	hmac_sha256_2((const uint8_t *)cfg_key, strlen(cfg_key),
		      (const uint8_t *)prefix, strlen(prefix), (const uint8_t *)body, strlen(body), mac);
	to_hex(mac, sizeof(mac), sig);

	int len = snprintf(req, sizeof(req),
			   "POST /api/tags/%s/ping HTTP/1.1\r\n"
			   "Host: %s\r\n"
			   "User-Agent: TrackMyPet-Tag/1.0\r\n"
			   "Content-Type: application/json\r\n"
			   "X-Tag-Signature: %s\r\n"
			   "Content-Length: %d\r\n"
			   "Connection: close\r\n\r\n%s",
			   tag_id, host, sig, (int)strlen(body), body);

	/* Try the root CA that worked last time first, then the others. */
	int fd = -1;

	for (int n = 0; n < NUM_CAS && fd < 0; n++) {
		int ca = (working_ca >= 0) ? (working_ca + n) % NUM_CAS : n;

		fd = connect_tls(host, ca);
		if (fd >= 0) {
			if (working_ca != ca) {
				LOG_INF("TLS OK with %s", root_cas[ca].name);
			}
			working_ca = ca;
		} else if (fd == -EHOSTUNREACH) {
			return fd;
		} else {
			LOG_DBG("TLS with %s failed: %d", root_cas[ca].name, fd);
		}
	}
	if (fd < 0) {
		LOG_ERR("Could not open a trusted HTTPS connection to %s (%d)", host, fd);
		return fd;
	}

	for (int off = 0; off < len;) {
		int n = zsock_send(fd, req + off, len - off, 0);

		if (n < 0) {
			zsock_close(fd);
			return -errno;
		}
		off += n;
	}

	int got = 0;

	while (got < (int)sizeof(resp) - 1) {
		int n = zsock_recv(fd, resp + got, sizeof(resp) - 1 - got, 0);

		if (n <= 0) {
			break;
		}
		got += n;
	}
	resp[got] = 0;
	zsock_close(fd);

	int status = 0;

	sscanf(resp, "HTTP/1.%*d %d", &status);
	char *iv = strstr(resp, "\"intervalSec\":");

	if (iv) {
		*interval_s = atoi(iv + strlen("\"intervalSec\":"));
	}
	if (status != 200) {
		char *b = strstr(resp, "\r\n\r\n");

		LOG_WRN("Server answered %d %s", status, b ? b + 4 : "");
	}
	return status;
}

/* ------------------------------------------------------------------ main */
int main(void)
{
	int err, interval_s = CONFIG_TMP_DEFAULT_INTERVAL_SEC;
	bool first = true;

	dk_leds_init();
	dk_buttons_init(button_handler);
	led(false, false, true);

	settings_subsys_init();
	settings_load();

	/* Wait until the tag ID has been entered over USB (tag id ..., tag key ...). */
	while (!configured()) {
		LOG_WRN("Not set up yet. Over USB serial type:  tag id TMP-XXXX-XXXX   then   tag key <device key>");
		for (int i = 0; i < 10 && !configured(); i++) {
			led(true, false, true);
			k_sleep(K_MSEC(300));
			led(false, false, false);
			k_sleep(K_MSEC(700));
		}
	}
	LOG_INF("TrackMyPet tag %s -> https://%s", cfg_id, cfg_host);
	if (strlen(cfg_key) == 0) {
		LOG_WRN("No device key set: reports only work if the server has no TAG_SECRET");
	}

	err = nrf_modem_lib_init();
	if (err) {
		LOG_ERR("Modem library init failed: %d", err);
		led(true, false, false);
		return err;
	}
	if (provision_certs()) {
		led(true, false, false);
		return -EIO;
	}
	err = nrf_modem_gnss_event_handler_set(gnss_event_handler);
	if (err) {
		LOG_ERR("GNSS handler failed: %d", err);
		return err;
	}

	LOG_INF("Connecting to LTE-M (first time can take a minute or two)...");
	err = lte_lc_connect();
	if (err) {
		LOG_ERR("LTE connect failed: %d (check the SIM and antenna)", err);
	}

	while (1) {
		led(false, false, true);
		/* First fix is a cold start without assistance data: allow longer. */
		err = get_fix(first ? CONFIG_TMP_FIRST_FIX_TIMEOUT_SEC : CONFIG_TMP_FIX_TIMEOUT_SEC);

		led(true, true, false);
		int lerr = lte_lc_connect(); /* re-enables LTE and waits for registration */

		if (lerr) {
			LOG_ERR("LTE reconnect failed: %d", lerr);
		}

		if (!err && !lerr) {
			first = false;
			int status = send_ping(&interval_s);

			if (status == 200) {
				LOG_INF("Location delivered; next report in %d s", interval_s);
				flash(true);
			} else {
				if (status == 401) {
					LOG_ERR("Signature rejected: check the tag ID and device key (tag show)");
				} else if (status == 404) {
					LOG_ERR("Tag %s isn't activated: activate it in the app (Live tags)", cfg_id);
				}
				flash(false);
			}
		} else {
			flash(false);
		}
		led(false, false, false);

		interval_s = CLAMP(interval_s, 10, 3600);
		/* Sleep until the next report is due, or until the button is pressed. */
		k_sem_take(&wake_sem, K_SECONDS(interval_s));
	}
	return 0;
}
