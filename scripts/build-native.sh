#!/bin/sh
set -eu
lab_root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
cmake_bin=${CMAKE_BIN:-"$lab_root/.research/cmake/cmake/data/bin/cmake"}
openssl_root=${OPENSSL_ROOT_DIR:-/opt/homebrew/opt/openssl@3}
if [ ! -x "$cmake_bin" ]; then
  echo "Set CMAKE_BIN to an installed CMake >=3.25 executable." >&2
  exit 1
fi
"$cmake_bin" -S "$lab_root/.research/emp-tool-main" -B "$lab_root/build/emp-tool" \
  -DOPENSSL_ROOT_DIR="$openssl_root" -DCMAKE_BUILD_TYPE=Release \
  -DEMP_TOOL_BUILD_TESTS=OFF -DEMP_TOOL_BUILD_TOOLS=OFF -DEMP_TEST_MODE=OFF \
  -DEMP_HASH_BACKEND=sha256 -DEMP_FS_HASH=sha256
"$cmake_bin" --build "$lab_root/build/emp-tool" -j 2
"$cmake_bin" -S "$lab_root/.research/emp-ot-main" -B "$lab_root/build/emp-ot" \
  -DOPENSSL_ROOT_DIR="$openssl_root" -Demp-tool_DIR="$lab_root/build/emp-tool" \
  -DCMAKE_BUILD_TYPE=Release -DEMP_OT_BUILD_TESTS=OFF -DEMP_OT_AUTO_TUNE=OFF
"$cmake_bin" --build "$lab_root/build/emp-ot" -j 2
"$cmake_bin" -S "$lab_root/native" -B "$lab_root/build/native" \
  -DOPENSSL_ROOT_DIR="$openssl_root" -Demp-tool_DIR="$lab_root/build/emp-tool" \
  -Demp-ot_DIR="$lab_root/build/emp-ot" \
  -DEMP_AG2PC_SOURCE="$lab_root/.research/emp-ag2pc-main" -DCMAKE_BUILD_TYPE=Release
"$cmake_bin" --build "$lab_root/build/native" -j 2
