# NeuTTS Mini 1 (github.com/neuphonic/neutts) compiled to WebAssembly for KUKU Labs.
#
# One thread and SIMD, on purpose: WebAssembly threads need the page to be cross-origin isolated, and the
# isolation headers break the other engine and Google sign-in (see tests/engine-safety.test.js).
# Built by build.sh; nothing in Neuphonic's source is changed.
cmake_minimum_required(VERSION 3.20)
project(kuku_neutts LANGUAGES C CXX)

set(NEUTTS_SRC "" CACHE PATH "clone of github.com/neuphonic/neutts with its submodules")
if(NOT EXISTS "${NEUTTS_SRC}/runtime/CMakeLists.txt")
    message(FATAL_ERROR "NEUTTS_SRC must be a clone of https://github.com/neuphonic/neutts")
endif()

add_compile_options(-msimd128 -fwasm-exceptions)
add_link_options(-fwasm-exceptions)

set(NEUTTS_CLI OFF CACHE BOOL "" FORCE)
set(NEUTTS_JAPANESE OFF CACHE BOOL "" FORCE)   # 107 MB dictionary
set(NEUTTS_CHINESE OFF CACHE BOOL "" FORCE)    # several MB of tables
set(NEUTTS_TELEMETRY_DEFAULT "-1" CACHE STRING "" FORCE)
set(NEUTTS_TELEMETRY_URL "" CACHE STRING "" FORCE)
set(GGML_NATIVE OFF CACHE BOOL "" FORCE)

add_subdirectory("${NEUTTS_SRC}/runtime" neutts EXCLUDE_FROM_ALL)

# ICU's packing tool runs during the build, in Node, on the real file system.
if(TARGET neutts_icupkg)
    target_link_options(neutts_icupkg PRIVATE -sNODERAWFS=1 -sEXIT_RUNTIME=1 -sALLOW_MEMORY_GROWTH=1
        -sINITIAL_MEMORY=134217728 -sENVIRONMENT=node)
endif()

# The runtime pulls ICU's data in with an assembler directive WebAssembly has no version of; #embed does the same job.
file(WRITE "${CMAKE_BINARY_DIR}/neutts/icu/data.c"
    "_Alignas(16) const unsigned char icudt78_dat[] = {\n#embed \"${CMAKE_BINARY_DIR}/neutts/icu/icudt78l.dat\"\n};\n")

# Emscripten's C++ library does not include <vector> through other headers, which the text front-end relies on.
foreach(target neutts neutts_norm_base neutts_norm_num2words neutts_norm_frontend neutts_norm_light
        neutts_norm_english neutts_norm_french neutts_norm_german neutts_norm_spanish neutts_norm_portuguese
        neutts_norm_korean)
    if(TARGET ${target})
        target_compile_options(${target} PRIVATE "SHELL:-include vector")
    endif()
endforeach()

# The engine's inner loops exist for ARM and AVX2. Emscripten maps AVX2 to WebAssembly SIMD; the scalar
# fallback would be many times slower than real time.
target_compile_options(neutts_engine PRIVATE -mavx2 -mfma -D__F16C__=1
    "SHELL:$<$<COMPILE_LANGUAGE:CXX>:-include \"${CMAKE_CURRENT_SOURCE_DIR}/wasm_compat.h\">")

add_executable(neutts-web neutts_web.cpp)
set_target_properties(neutts-web PROPERTIES CXX_STANDARD 20 SUFFIX ".mjs")
target_link_libraries(neutts-web PRIVATE neutts)
target_link_options(neutts-web PRIVATE
    -O3 -Wl,--gc-sections
    -sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=createNeuTTS
    -sENVIRONMENT=worker,node
    -sINITIAL_MEMORY=201326592 -sALLOW_MEMORY_GROWTH=1 -sMAXIMUM_MEMORY=1073741824 -sSTACK_SIZE=2097152
    -sFORCE_FILESYSTEM=1 -sINVOKE_RUN=0 -sEXIT_RUNTIME=0
    -sEXPORTED_FUNCTIONS=_malloc,_free
    -sEXPORTED_RUNTIME_METHODS=FS,HEAPF32,HEAPU32,HEAPU8,UTF8ToString,stringToNewUTF8
    "SHELL:--embed-file \"${CMAKE_BINARY_DIR}/neutts-data@/data\"")
