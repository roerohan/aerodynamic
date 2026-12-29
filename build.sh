#!/bin/sh
# Builds the Blood engine to public/tunnel.wasm.
set -eu
cd "$(dirname "$0")"
export PATH="$HOME/.blood/bin:/opt/homebrew/opt/lld/bin:$PATH" BLOOD_CC="${BLOOD_CC:-/opt/homebrew/opt/llvm/bin/clang}"
(cd engine && blood check . && blood build tunnel.root --target wasm32-unknown-unknown --emit cdylib --opt 3 -o ../public/tunnel.wasm)
ls -l public/tunnel.wasm | awk '{print $5 " bytes"}'
gzip -9 -c public/tunnel.wasm | wc -c | awk '{print $1 " gzipped"}'
