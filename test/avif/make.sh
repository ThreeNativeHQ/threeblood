#!/bin/sh
# Makes the AVIF files of test/avif/assets from pictures that magick draws: 61x45, so that each side is odd.
# The files are ours, and test/avif.mjs needs no tool to use them. avifenc 1.4 made the committed ones.
set -eu
cd "$(dirname "$0")/assets"
work=$(mktemp -d)
trap 'rm -rf -- "${work:?}"' EXIT
draw() { magick -size 61x45 gradient:'#d03010-#1060e0' -fill '#20c040' -draw 'circle 20,22 20,36' -fill '#f0e020' -draw 'rectangle 34,6 55,19' -fill black -draw 'line 0,44 60,0' "$@"; }
draw -depth 8 "PNG24:$work/color.png"
draw -alpha set -channel A -fx 'i<20?0:(i>40?1:(i-20)/20.0)' +channel "PNG32:$work/alpha.png"
draw -depth 16 "PNG48:$work/deep.png"
encode() { avifenc --jobs 1 --speed 6 "$@" >/dev/null; }
encode -d 8 -y 420 -q 80 "$work/color.png" 8bit-420.avif
encode -d 8 -y 444 -q 80 "$work/color.png" 8bit-444.avif
encode -d 10 -y 420 -q 80 "$work/deep.png" 10bit-420.avif
encode -d 10 -y 444 -q 80 "$work/deep.png" 10bit-444.avif
encode -d 8 -y 420 -q 80 --qalpha 90 "$work/alpha.png" alpha-420.avif
encode -d 10 -y 444 -q 80 --qalpha 90 "$work/alpha.png" alpha-10bit-444.avif
# A turned and mirrored picture (irot and imir), and one of four tiles (a grid).
encode -d 8 -y 420 -q 80 --irot 1 --imir 1 "$work/color.png" turned.avif
magick "$work/color.png" -resize 128x128! "PNG24:$work/square.png"
encode -d 8 -y 420 -q 80 --grid 2x2 "$work/square.png" grid.avif
