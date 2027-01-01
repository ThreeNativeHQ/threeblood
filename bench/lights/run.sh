#!/bin/bash
# From the repo root: run.sh build DIR, then run.sh measure DIR with GPU_LOCK_TOOL set to the card lock wrapper.
set -euo pipefail
dir=$(realpath -m "$2")
mkdir -p "$dir"
case "$1" in
build)
  for s in 1 2 4 8 16; do
    for mode in loop grid; do
      app=$dir/$mode$s
      mkdir -p "$app"
      cp bench/lights/package.blood "$app"
      sed "s/SIDEu32/${s}u32/" bench/lights/tmpl.blood >"$app/main.blood"
      if [[ $mode == grid ]]; then
        sed -i '/let renderer =/a\    renderer.lighting = three.ClusteredLighting.new()' "$app/main.blood"
      fi
      nice -n 19 tools/native/build "$app" "$app-host"
    done
  done ;;
measure)
  for r in {1..7}; do
    "${GPU_LOCK_TOOL:?}" hidden-display "$0" round "$dir" "$r"
  done
  python3 bench/lights/sum.py "$dir" ;;
round)
  r=$3
  modes="loop grid"
  if (( r % 2 == 0 )); then modes="grid loop"; fi
  for s in 1 2 4 8 16; do
    for mode in $modes; do
      prefix=$dir/$mode$s-$r
      cat /proc/loadavg >"$prefix.load"
      STRESS_MODE=measure STRESS_SETTLE=2 STRESS_PROFILE=3 STRESS_UNCAPPED=1 STRESS_OUT="$prefix.csv" "$dir/$mode$s-host/threeblood-host"
    done
  done ;;
*) exit 2 ;;
esac
