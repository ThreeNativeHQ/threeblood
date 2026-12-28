# ThreeNative arm of the stress gate

The gate scene on ThreeNative, desktop (Vulkan) and browser (multithreaded Wasm, WebGPU).
Measured with ThreeNative built from `origin/develop` commit `8ad75395f6` (2026-12-27).

1. Build and pack the ThreeNative packages at that commit into `~/.cache/tmp-tn/threeblood-packs`, then run `pnpm install`.
2. Browser: `npx threenative build --target web`.
3. Desktop: `THREENATIVE_ENGINE_PLAYER=<built tn-native-engine-player-v8> npx threenative build --target desktop`.

ThreeNative refuses `CSMShadowNode`. The scene uses its own `VirtualShadowNode` with the same four extents and 2048 maps.
