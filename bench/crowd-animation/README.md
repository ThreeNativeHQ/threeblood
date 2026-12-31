# Crowd animation benchmark

`bench/crowd-animation/run` times the pose pass of the engine for [PRD-027](../../docs/PRDs/done/PRD-027-crowd-animation.md), with the tracks and with the packed clips in turns. It prints the fastest 10%. It needs no GPU and no window.

`results-2026-12-30.txt` is the raw output of the first test, before the engine had packed clips. Ignore "worst difference" in its browser rows with 100 clips: that check read old joints. The correct value is 0.0017.
