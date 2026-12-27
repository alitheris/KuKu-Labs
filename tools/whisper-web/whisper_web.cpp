// The worker's way into whisper.cpp: samples in, one JSON object out.
#include "whisper.h"

#include <emscripten.h>

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <string>
#include <vector>

namespace {

whisper_context * g_ctx = nullptr;
std::string g_out;

std::string quoted(const char * s) {
    std::string o = "\"";
    for (const unsigned char c : std::string(s ? s : "")) {
        if (c == '"' || c == '\\') { o += '\\'; o += (char) c; }
        else if (c < 0x20) { char b[8]; std::snprintf(b, sizeof b, "\\u%04x", c); o += b; }
        else o += (char) c;
    }
    return o + "\"";
}

// The encoder normally looks at 30 s whatever the clip's length. Two frames per 40 ms, some room, a multiple of 64.
int context_for(int n_samples) {
    const int frames = (int) std::ceil(n_samples / 320.0) + 64;
    return std::min(1500, (frames + 63) / 64 * 64);
}

}  // namespace

extern "C" {

EMSCRIPTEN_KEEPALIVE int kw_open(const char * path) {
    whisper_log_set([](ggml_log_level, const char *, void *) {}, nullptr);
    whisper_context_params p = whisper_context_default_params();
    p.use_gpu = false;
    p.flash_attn = true;
    g_ctx = whisper_init_from_file_with_params(path, p);
    return g_ctx ? 1 : 0;
}

EMSCRIPTEN_KEEPALIVE void kw_close() {
    if (g_ctx) whisper_free(g_ctx);
    g_ctx = nullptr;
}

// Samples: mono, 16 kHz. language: "" to have it recognised. Tokens come with their own times (seconds) and probability.
EMSCRIPTEN_KEEPALIVE const char * kw_run(const float * pcm, int n, const char * language, int beam, const char * prompt) {
    whisper_full_params p = whisper_full_default_params(beam > 1 ? WHISPER_SAMPLING_BEAM_SEARCH : WHISPER_SAMPLING_GREEDY);
    p.n_threads = 1;
    p.print_progress = p.print_realtime = p.print_timestamps = p.print_special = false;
    p.no_context = true;
    p.token_timestamps = true;
    p.suppress_nst = true;
    p.audio_ctx = context_for(n);
    p.language = language && *language ? language : "auto";
    p.initial_prompt = prompt && *prompt ? prompt : nullptr;
    if (beam > 1) p.beam_search.beam_size = beam;
    else p.greedy.best_of = 1;
    if (!g_ctx || whisper_full(g_ctx, p, pcm, n) != 0) return g_out = "{\"error\":\"transcription failed\"}", g_out.c_str();
    const whisper_token eot = whisper_token_eot(g_ctx);
    g_out = "{\"language\":" + quoted(whisper_lang_str(whisper_full_lang_id(g_ctx))) + ",\"tokens\":[";
    bool first = true;
    for (int s = 0; s < whisper_full_n_segments(g_ctx); ++s) {
        for (int t = 0; t < whisper_full_n_tokens(g_ctx, s); ++t) {
            const whisper_token_data d = whisper_full_get_token_data(g_ctx, s, t);
            if (d.id >= eot) continue;
            char num[96];
            std::snprintf(num, sizeof num, "%s[%.2f,%.2f,%.3f,", first ? "" : ",", d.t0 / 100.0, d.t1 / 100.0, d.p);
            g_out += num;
            // a token may hold half a character: sent as hex, put together again in JavaScript
            for (const unsigned char c : std::string(whisper_full_get_token_text(g_ctx, s, t))) {
                std::snprintf(num, sizeof num, "%s%02x", g_out.back() == ',' ? "\"" : "", c);
                g_out += num;
            }
            if (g_out.back() == ',') g_out += '"';
            g_out += "\"]";
            first = false;
        }
    }
    g_out += "]}";
    return g_out.c_str();
}

}  // extern "C"

int main() { return 0; }
