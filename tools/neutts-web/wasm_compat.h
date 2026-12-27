// What the engine's AVX2 code needs and Emscripten does not provide.
#pragma once
#include <cmath>
#include <immintrin.h>
#include <wasm_simd128.h>

// F16C's _mm_cvtps_ph: four floats to four halves, rounding to nearest even. The same arithmetic as ggml's
// scalar ggml_compute_fp32_to_fp16 (MIT), four lanes at a time.
static inline __m128i kuku_cvtps_ph(__m128 x) {
    const v128_t f = (v128_t) x;
    const v128_t twice = wasm_i32x4_shl(f, 1);
    v128_t base = wasm_f32x4_mul(wasm_f32x4_mul(wasm_f32x4_abs(f), wasm_f32x4_splat(0x1.0p+112f)),
                                 wasm_f32x4_splat(0x1.0p-110f));
    const v128_t bias = wasm_u32x4_max(wasm_v128_and(twice, wasm_u32x4_splat(0xFF000000u)), wasm_u32x4_splat(0x71000000u));
    base = wasm_f32x4_add(wasm_i32x4_add(wasm_u32x4_shr(bias, 1), wasm_u32x4_splat(0x07800000u)), base);
    const v128_t value = wasm_i32x4_add(wasm_v128_and(wasm_u32x4_shr(base, 13), wasm_u32x4_splat(0x7C00u)),
                                        wasm_v128_and(base, wasm_u32x4_splat(0x0FFFu)));
    const v128_t nan = wasm_u32x4_gt(twice, wasm_u32x4_splat(0xFF000000u));
    const v128_t sign = wasm_v128_and(wasm_u32x4_shr(f, 16), wasm_u32x4_splat(0x8000u));
    const v128_t half = wasm_v128_or(sign, wasm_v128_bitselect(wasm_u32x4_splat(0x7E00u), value, nan));
    return (__m128i) wasm_i8x16_shuffle(half, wasm_i32x4_splat(0), 0, 1, 4, 5, 8, 9, 12, 13, 16, 17, 18, 19, 20, 21, 22, 23);
}
#define _mm_cvtps_ph(f, rounding) kuku_cvtps_ph(f)

// WebAssembly SIMD has no fused multiply-add, so Emscripten's _mm256_fmadd_ps rounds twice, while std::fma is
// emulated with a single rounding. The engine compares its fast loops with plain std::fma loops and drops the
// fast ones when a bit differs, so both have to round the same way.
namespace std {
inline float kuku_fma(float a, float b, float c) { return a * b + c; }
}
#define fma kuku_fma
