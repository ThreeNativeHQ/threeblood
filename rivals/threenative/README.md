# ThreeNative arm of the stress gate

The gate scene on ThreeNative, desktop (Vulkan) and browser (multithreaded Wasm, WebGPU).
The 2027-01-01 round used ThreeNative from `origin/develop` at `958058b68b4767e16a5097ce6a307a8db2e44b35`.

1. Build and pack the ThreeNative packages at that commit into a new folder. Keep the 2026-12-27 packages separate.
2. In a copy of this project, point each local package in `package.json` at the new archive for that package. Include the pnpm overrides. Run `pnpm install`.
3. Browser: `npx threenative build --target web`.
4. Desktop: `THREENATIVE_ENGINE_PLAYER=<built tn-native-engine-player-v8> npx threenative build --target desktop`.

ThreeNative refuses `CSMShadowNode`. The scene uses its own `VirtualShadowNode` with the same four extents and 2048 maps.
