/* Cristal Légende — pont navigateur : SameBoy compilé en WebAssembly, piloté par app.js */
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include "gb.h"
#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#define API EMSCRIPTEN_KEEPALIVE
#else
#define API
#endif

#include "boot_rom.h"   /* généré par le workflow à partir de boot.bin */

static GB_gameboy_t gb;
static uint32_t pixels[160 * 144];
static volatile int vblank;
static int16_t abuf[16384]; static int ahead, atail;
static uint8_t *rom; static int rom_len;

static uint32_t rgb_cb(GB_gameboy_t *g, uint8_t r, uint8_t gg, uint8_t b) { (void)g; return 0xff000000u | (uint32_t)b << 16 | (uint32_t)gg << 8 | r; }
static void vblank_cb(GB_gameboy_t *g, GB_vblank_type_t t) { (void)g; (void)t; vblank = 1; }
static void sample_cb(GB_gameboy_t *g, GB_sample_t *s) {
    (void)g; int n = (ahead + 2) & 16383; if (n == atail) return;   /* tampon plein : on jette */
    abuf[ahead] = s->left; abuf[(ahead + 1) & 16383] = s->right; ahead = n;
}

API int wb_init(const uint8_t *r, int len, const uint8_t *sav, int savlen, int rate) {
    free(rom); rom = malloc(len); memcpy(rom, r, len); rom_len = len;
    GB_init(&gb, GB_MODEL_CGB_E);
    GB_load_boot_rom_from_buffer(&gb, boot_rom, sizeof boot_rom);
    GB_load_rom_from_buffer(&gb, rom, rom_len);
    if (sav && savlen > 0) GB_load_battery_from_buffer(&gb, sav, savlen);
    GB_set_pixels_output(&gb, pixels);
    GB_set_rgb_encode_callback(&gb, rgb_cb);
    GB_set_vblank_callback(&gb, vblank_cb);
    GB_set_color_correction_mode(&gb, GB_COLOR_CORRECTION_MODERN_BALANCED);
    GB_set_sample_rate(&gb, rate);
    GB_apu_set_sample_callback(&gb, sample_cb);
    return 1;
}
API void wb_frame(void) { vblank = 0; for (int i = 0; i < 200000 && !vblank; i++) GB_run(&gb); }
API uint32_t *wb_pixels(void) { return pixels; }
API void wb_keys(int mask) { for (int k = 0; k < 8; k++) GB_set_key_state(&gb, (GB_key_t)k, (mask >> k) & 1); }
/* audio : copie les échantillons stéréo disponibles dans out, renvoie le nombre de paires */
API int wb_audio(int16_t *out, int max) { int n = 0; while (atail != ahead && n < max) { out[n * 2] = abuf[atail]; out[n * 2 + 1] = abuf[(atail + 1) & 16383]; atail = (atail + 2) & 16383; n++; } return n; }
API int wb_save_size(void) { return GB_save_battery_size(&gb); }
API int wb_save(uint8_t *out, int max) { int n = GB_save_battery_size(&gb); if (n > max) return 0; GB_save_battery_to_buffer(&gb, out, n); return n; }
API int wb_state_size(void) { return (int)GB_get_save_state_size(&gb); }
API int wb_state_save(uint8_t *out) { GB_save_state_to_buffer(&gb, out); return 1; }
API int wb_state_load(const uint8_t *in, int n) { return GB_load_state_from_buffer(&gb, in, n) == 0; }
API int wb_rd8(int a) { return GB_safe_read_memory(&gb, (uint16_t)a); }
API void wb_wr8(int a, int v) { GB_write_memory(&gb, (uint16_t)a, (uint8_t)v); }
API void wb_colors(int mode) { static const GB_color_correction_mode_t m[4] = {GB_COLOR_CORRECTION_DISABLED, GB_COLOR_CORRECTION_MODERN_BALANCED, GB_COLOR_CORRECTION_CORRECT_CURVES, GB_COLOR_CORRECTION_LOW_CONTRAST}; GB_set_color_correction_mode(&gb, m[mode & 3]); }
API void *wb_malloc(int n) { return malloc(n); }
API void wb_free(void *p) { free(p); }
