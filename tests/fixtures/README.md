# Test fixtures

- `noisy_snr0.wav`, `clean.wav` — a 10.6 s speech clip, noisy and clean, from the official DeepFilterNet repository
  (https://github.com/Rikorose/DeepFilterNet, `assets/`; MIT / Apache-2.0).
- `official_output.wav` — what the **official `deep-filter` v0.5.6 command-line program** produces from `noisy_snr0.wav`
  (`deep-filter -D noisy_snr0.wav`, delay-compensated). `tests/enhancer.test.js` checks our implementation against it.
