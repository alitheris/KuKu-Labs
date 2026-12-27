# whisper.cpp (github.com/ggml-org/whisper.cpp, MIT) compiled to WebAssembly for KUKU Labs: it writes down what is
# said in a voice sample before the voice is cloned. One thread and SIMD, for the reason given in tools/neutts-web.
# Built by build.sh; nothing in whisper.cpp is changed.
cmake_minimum_required(VERSION 3.20)
project(kuku_whisper LANGUAGES C CXX)

set(WHISPER_SRC "" CACHE PATH "clone of github.com/ggml-org/whisper.cpp")
if(NOT EXISTS "${WHISPER_SRC}/include/whisper.h")
    message(FATAL_ERROR "WHISPER_SRC must be a clone of https://github.com/ggml-org/whisper.cpp")
endif()

set(CMAKE_CXX_STANDARD 17)
add_compile_options(-msimd128 -fwasm-exceptions)
add_link_options(-fwasm-exceptions)
set(BUILD_SHARED_LIBS OFF CACHE BOOL "" FORCE)
set(GGML_OPENMP OFF CACHE BOOL "" FORCE)
set(GGML_NATIVE OFF CACHE BOOL "" FORCE)

# ggml and the one whisper source file, without the project's own CMake: that one always turns threads on.
add_subdirectory("${WHISPER_SRC}/ggml" ggml EXCLUDE_FROM_ALL)
add_executable(whisper-web whisper_web.cpp "${WHISPER_SRC}/src/whisper.cpp" "${WHISPER_SRC}/src/aneforge/whisper-aneforge.cpp")
target_include_directories(whisper-web PRIVATE "${WHISPER_SRC}/include" "${WHISPER_SRC}/src")
target_compile_definitions(whisper-web PRIVATE WHISPER_VERSION="${WHISPER_VERSION}")
set_target_properties(whisper-web PROPERTIES SUFFIX ".mjs")
target_link_libraries(whisper-web PRIVATE ggml)
target_link_options(whisper-web PRIVATE
    -O3 -Wl,--gc-sections
    -sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=createWhisper
    -sENVIRONMENT=worker,node
    -sINITIAL_MEMORY=134217728 -sALLOW_MEMORY_GROWTH=1 -sMAXIMUM_MEMORY=1073741824 -sSTACK_SIZE=5242880
    -sFORCE_FILESYSTEM=1 -sINVOKE_RUN=0 -sEXIT_RUNTIME=0
    -sEXPORTED_FUNCTIONS=_malloc,_free
    -sEXPORTED_RUNTIME_METHODS=FS,HEAPF32,HEAPU8,UTF8ToString,stringToNewUTF8)
