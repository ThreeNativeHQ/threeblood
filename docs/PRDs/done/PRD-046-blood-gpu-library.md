# PRD-046 — The native host draws with a WebGPU library in Blood

**Status:** REJECTED · 2027-01-01

Keep wgpu-native 29.0.1.1 on every target. [bgpu](https://github.com/Joseluk/bgpu/tree/234cbb8) v0.1.5 needed at least 5% less CPU time on both row 1 measures, beyond baseline noise. Both medians rose slightly. The small FPS increase also fell within noise. This rejects the switch without establishing a slowdown.

## Row 1 · Native Linux stress scene, two threads

The coordinator ran seven valid wgpu-native, bgpu, wgpu-native rounds on `64106f5` with an exclusive RTX 2080 (Vulkan), 1280 × 720, Blood 0.0.23 and identical profile markers. Each uncapped run settled for three seconds and measured three seconds. One-minute load ranged from 1.47 to 1.85. Other CPU use ranged from 0.30 to 2.12 cores, below the cutoff of four.

Each column gives the median of its runs. The summary compares all 14 baseline runs with seven bgpu runs. Times are milliseconds per frame.

| Metric | Base first | Base again | Base pooled | bgpu | Change vs pooled | Verdict |
|---|---:|---:|---:|---:|---:|---|
| CPU p50 | 0.40967 | 0.41880 | 0.41371 | 0.42165 | +1.92% | Failed |
| Process CPU | 0.83265 | 0.84031 | 0.83436 | 0.83765 | +0.39% | Failed |
| FPS | 1216.0 | 1225.7 | 1221.2 | 1227.9 | +0.55% | Within noise |
| Frame p50 | 0.81843 | 0.81419 | 0.81591 | 0.81149 | −0.54% | Within noise |
| Frame p95 | 0.88967 | 0.88733 | 0.88850 | 0.87513 | −1.50% | Within noise |
| CPU p95 | 0.53903 | 0.54449 | 0.53942 | 0.53940 | <0.01% lower | Within noise |
| GPU p50 | 0.78438 | 0.77216 | 0.77418 | 0.77278 | −0.18% | Within noise |

The predefined gate uses the midpoint of the two baseline medians. Against that reference, CPU p50 rose 1.79% from 0.41423 ms and process CPU rose 0.14% from 0.83648 ms. Noise is the median absolute difference within baseline pairs divided by that reference, 2.78% and 2.08% respectively. bgpu had lower CPU p50 than the pair midpoint in three of seven rounds. Process CPU counts user and system ticks across all threads at the profile boundaries, divided by 100 ticks per second and the recorded frame count. This excludes startup and settle.

## Other criteria

- **AC-1 · Linux pictures passed.** On `d3e5011`, all 12 stress PNG pairs matched byte for byte without validation errors. Ten fixed captures across one and two threads matched the reference on 99.9976–99.9989% of pixels. Both stepped captures matched. The cube and GPU test app captures also matched.
- **AC-2 · Android build only.** The ARM64 patches pass the native window, request VK_KHR_android_surface, load libvulkan.so and select ARM64 syscalls under emulation. API 28 required disabling direct DRM lookup and named semaphore counting for EGL. The signed debug APK contained the exact library. All 84 required WebGPU symbols and 75 Bionic imports checked out. The app never ran on an emulator or phone. Pictures, backgrounding, return and rotation remain unverified. Android speed is unverified.
- **AC-3 · Stopped at row 1.** No timing runs for one thread (row 2), 10,000 separate moving objects (row 3), or instances, lights and animated crowd (row 4). A one-thread picture check does not measure performance.
- **AC-4, AC-5 and AC-7 · Unmeasured.** No cold start or 20-material latency test, ten-minute memory soak, framebuffer or BAR1 comparison, or Windows, macOS and iOS simulator picture gate. The earlier device loss coincided with shared NVIDIA allocation failures. Its cause remains unknown.
- **AC-6 · Sizes only.** Builds used caches, so clean build time remains unverified. The static library collided with Blood standard library symbols. Linux totals include the required shared library. The size and clean build limits were each +5%.

| Artifact in bytes | wgpu-native | bgpu | Change |
|---|---:|---:|---:|
| Linux stress host and GPU library, d3e5011 | 20,172,592 | 21,005,504 | +4.13% |
| Linux profiled host and GPU library, 64106f5 | 20,112,112 | 20,944,960 | +4.14% |
| Signed Android debug GPU test APK, ee9dd5c | 27,697,854 | 23,954,110 | −13.52% |
| Signed Android debug GPU test APK, d3e5011 | 27,730,622 | 23,986,878 | −13.50% |

## Decision

The row 1 stopping rule applies before any later performance or Android runtime work. The trial scripts and patches are archived with the lane evidence. No target changes its library.
