#!/usr/bin/env bash
# Builds public/assets/vendor/whisper-1.9.6/whisper-web.{mjs,wasm}.
#
#   git clone --branch v1.9.6 https://github.com/ggml-org/whisper.cpp
#   EMSDK=/path/to/emsdk WHISPER_SRC=/path/to/whisper.cpp tools/whisper-web/build.sh /path/to/build-folder
#
# cmake and ninja must be on the PATH; Emscripten 7.0.5, as for tools/neutts-web.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
: "${EMSDK:?set EMSDK}" "${WHISPER_SRC:?set WHISPER_SRC}"
build="${1:?give a build folder outside the project}"
export EM_CONFIG="$EMSDK/.emscripten"
cmake -G Ninja -S "$here" -B "$build" -DCMAKE_BUILD_TYPE=Release -DWHISPER_SRC="$WHISPER_SRC" -DWHISPER_VERSION=1.9.6 \
    -DEMSCRIPTEN_SYSTEM_PROCESSOR=wasm32 \
    -DCMAKE_TOOLCHAIN_FILE="$EMSDK/upstream/emscripten/cmake/Modules/Platform/Emscripten.cmake"
cmake --build "$build" --target whisper-web
out="$here/../../public/assets/vendor/whisper-1.9.6"
mkdir -p "$out"
cp "$build/whisper-web.mjs" "$build/whisper-web.wasm" "$out/"
ls -la "$out"
