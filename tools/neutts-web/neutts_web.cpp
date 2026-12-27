// The worker's way into libneutts. Every call runs to its end on the worker's thread; audio and word times come
// back through Module.onAudio(ptr, count) and Module.onWord(index, text, start, end) while it runs.
#include "neutts.h"

#include <emscripten.h>

#include <vector>

namespace {

neutts_model * g_model = nullptr;
std::vector<neutts_voice *> g_voices;

int on_audio(const float * pcm, size_t n, void *) {
    return EM_ASM_INT({ return Module.onAudio($0, $1) ? 1 : 0; }, pcm, n);
}

void on_word(int index, const char * text, double start_s, double end_s, void *) {
    EM_ASM({ if (Module.onWord) Module.onWord($0, UTF8ToString($1), $2, $3); }, index, text, start_s, end_s);
}

}  // namespace

extern "C" {

EMSCRIPTEN_KEEPALIVE int kn_open(const char * backbone, const char * decoder, const char * data) {
    neutts_options o = neutts_options_default();
    o.n_threads = 1;
    o.data_dir = data;
    o.neural_engine = NEUTTS_NEURAL_ENGINE_OFF;
    o.telemetry = 0;
    return neutts_model_open(backbone, decoder, &o, &g_model);
}

EMSCRIPTEN_KEEPALIVE const char * kn_error() { return neutts_last_error(); }
EMSCRIPTEN_KEEPALIVE const char * kn_version() { return neutts_version(); }
EMSCRIPTEN_KEEPALIVE int kn_speaks(const char * language) { return neutts_supports_language(g_model, language); }

// Opens a voice and returns its handle, or -1 - status.
EMSCRIPTEN_KEEPALIVE int kn_voice(const char * path, const char * transcript, const char * language) {
    neutts_voice * v = nullptr;
    const neutts_status s = neutts_voice_open(g_model, path, transcript, language, &v);
    if (s != NEUTTS_OK) return -1 - (int) s;
    for (size_t i = 0; i < g_voices.size(); ++i)
        if (!g_voices[i]) return g_voices[i] = v, (int) i;
    g_voices.push_back(v);
    return (int) g_voices.size() - 1;
}

EMSCRIPTEN_KEEPALIVE void kn_voice_close(int handle) {
    if (handle < 0 || handle >= (int) g_voices.size()) return;
    neutts_voice_close(g_voices[handle]);
    g_voices[handle] = nullptr;
}

EMSCRIPTEN_KEEPALIVE int kn_clone(const char * encoder, const float * samples, int n, int rate, const char * transcript,
                                  const char * language, const char * out, uint32_t * warnings) {
    return neutts_voice_create_ex(g_model, encoder, samples, (size_t) n, rate, transcript, language, out, warnings);
}

// Speaks at most 30 s. *cut gets 1 when the text was longer than that.
EMSCRIPTEN_KEEPALIVE int kn_speak(int handle, const char * text, const char * language, uint32_t seed, int * cut) {
    if (handle < 0 || handle >= (int) g_voices.size() || !g_voices[handle]) return NEUTTS_ERR_INVALID_VOICE;
    neutts_audio * audio = nullptr;
    const neutts_status s = neutts_synthesize_stream_words(g_model, g_voices[handle], text, language, seed, on_audio,
                                                           on_word, nullptr, &audio);
    if (cut) *cut = audio ? neutts_audio_cut_short(audio) : 0;
    neutts_audio_free(audio);
    return s;
}

}  // extern "C"

int main() { return 0; }
