/* Small, dependency-free SHA-256 / HMAC-SHA256 (FIPS 180-4, RFC 2104). */
#pragma once
#include <stddef.h>
#include <stdint.h>

void sha256(const uint8_t *data, size_t len, uint8_t out[32]);
void hmac_sha256(const uint8_t *key, size_t key_len, const uint8_t *msg, size_t msg_len, uint8_t out[32]);
/* HMAC over two concatenated parts (avoids building one big buffer). */
void hmac_sha256_2(const uint8_t *key, size_t key_len, const uint8_t *a, size_t a_len,
		   const uint8_t *b, size_t b_len, uint8_t out[32]);
void to_hex(const uint8_t *in, size_t len, char *out); /* out needs 2*len+1 */
