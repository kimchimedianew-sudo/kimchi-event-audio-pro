#!/usr/bin/env bash
# Builds an LGPL-only, statically linked FFmpeg + ffprobe for macOS (current runner arch)
# with the LAME MP3 encoder, into resources/ffmpeg/mac-<arch>/. Used by GitHub Actions.
set -euo pipefail
FFMPEG_VER="${FFMPEG_VER:-7.1.1}"
LAME_VER="3.100"
ARCH="$(uname -m)"; [ "$ARCH" = "x86_64" ] && ARCH=x64
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/resources/ffmpeg/mac-$ARCH"
WORK="$(mktemp -d)"; DEPS="$WORK/deps"; mkdir -p "$DEPS"
export MACOSX_DEPLOYMENT_TARGET=11.0
cd "$WORK"
curl -fsSL -o lame.tar.gz "https://downloads.sourceforge.net/project/lame/lame/$LAME_VER/lame-$LAME_VER.tar.gz"
tar xf lame.tar.gz && cd "lame-$LAME_VER"
sed -i.bak '/lame_init_old/d' include/libmp3lame.sym || true
./configure --prefix="$DEPS" --disable-shared --enable-static --disable-frontend --disable-dependency-tracking
make -j"$(sysctl -n hw.ncpu)" && make install
cd "$WORK"
# Intel Macs need nasm for FFmpeg's x86 assembly (build tool only, not shipped).
if [ "$(uname -m)" = "x86_64" ] && ! command -v nasm >/dev/null; then brew install nasm; fi
curl -fsSL -o ffmpeg.tar.xz "https://ffmpeg.org/releases/ffmpeg-$FFMPEG_VER.tar.xz"
tar xf ffmpeg.tar.xz && cd "ffmpeg-$FFMPEG_VER"
CONF=(--prefix="$WORK/inst" --disable-gpl --disable-nonfree --disable-version3 --enable-static --disable-shared
  --disable-doc --disable-network --disable-ffplay --disable-autodetect --enable-zlib --enable-libmp3lame
  --extra-cflags="-I$DEPS/include -mmacosx-version-min=11.0" --extra-ldflags="-L$DEPS/lib -mmacosx-version-min=11.0")
./configure "${CONF[@]}"
make -j"$(sysctl -n hw.ncpu)" && make install
rm -rf "$OUT"; mkdir -p "$OUT"
cp "$WORK/inst/bin/ffmpeg" "$WORK/inst/bin/ffprobe" "$OUT/"
cp COPYING.LGPLv2.1 "$OUT/LICENSE-FFmpeg-LGPL-2.1.txt"
cp "$WORK/lame-$LAME_VER/COPYING" "$OUT/LICENSE-LAME-LGPL.txt"
"$OUT/ffmpeg" -hide_banner -version | head -1
if "$OUT/ffmpeg" -hide_banner -version | grep -q -- '--enable-gpl'; then echo "not LGPL!"; exit 1; fi
"$OUT/ffmpeg" -hide_banner -encoders | grep -q libmp3lame
otool -L "$OUT/ffmpeg" | tee /dev/stderr | grep -v -E '/usr/lib/|/System/Library/|:$' && { echo "unexpected dynamic dependency"; exit 1; } || true
cat > "$OUT/SOURCE.txt" <<TXT
FFmpeg $FFMPEG_VER (LGPL v2.1+) and LAME $LAME_VER (LGPL), compiled from unmodified sources:
  https://ffmpeg.org/releases/ffmpeg-$FFMPEG_VER.tar.xz
  https://downloads.sourceforge.net/project/lame/lame/$LAME_VER/lame-$LAME_VER.tar.gz
configure: ${CONF[*]}
Build script: scripts/build-ffmpeg-mac.sh in the Kimchi Event Audio Pro source code.
FFmpeg runs as a separate program; you may replace these files with your own build.
TXT
echo "FFmpeg ready in $OUT"
