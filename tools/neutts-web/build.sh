#!/usr/bin/env bash
# Builds public/assets/vendor/neutts-2.0.1/neutts-web.{mjs,wasm}.
#
#   git clone --recurse-submodules https://github.com/neuphonic/neutts      (built from 508ae30, NeuTTS 2.0.1)
#   git clone https://github.com/emscripten-core/emsdk && emsdk install 7.0.5 && emsdk activate 7.0.5
#   EMSDK=/path/to/emsdk NEUTTS_SRC=/path/to/neutts tools/neutts-web/build.sh /path/to/build-folder
#
# cmake and ninja must be on the PATH.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
: "${EMSDK:?set EMSDK}" "${NEUTTS_SRC:?set NEUTTS_SRC}"
build="${1:?give a build folder outside the project}"
node="$(ls "$EMSDK"/node/*/node.exe "$EMSDK"/node/*/bin/node 2>/dev/null | head -1 || true)"
export EM_CONFIG="$EMSDK/.emscripten"
cmake -G Ninja -S "$here" -B "$build" -DCMAKE_BUILD_TYPE=Release -DNEUTTS_SRC="$NEUTTS_SRC" \
    -DCMAKE_CROSSCOMPILING_EMULATOR="$node" -DEMSCRIPTEN_SYSTEM_PROCESSOR=wasm32 \
    -DCMAKE_TOOLCHAIN_FILE="$EMSDK/upstream/emscripten/cmake/Modules/Platform/Emscripten.cmake"
cmake --build "$build" --target neutts-web
out="$here/../../public/assets/vendor/neutts-2.0.1"
mkdir -p "$out"
cp "$build/neutts-web.mjs" "$build/neutts-web.wasm" "$out/"
ls -la "$out"
