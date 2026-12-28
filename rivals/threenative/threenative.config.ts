import type { IThreeNativeConfig } from "@threenative/core";

const config: IThreeNativeConfig = {
  app: {
    id: "com.threenative.stress",
    name: "threenative-stress",
    version: "1.0.0",
    build: 1,
  },
  display: {
    orientation: "landscape",
    fullscreen: false,
    keepScreenOn: false,
    maxFps: 0,
  },
  window: {
    title: "threenative stress",
    width: 1280,
    height: 720,
    maximized: false,
    resizable: false,
  },
  nativeEntry: "src/game.ts",
  ui: { renderer: "native" },
  // One asset tree, one compiler, one representation per artifact. Uncomment, then cook:
  //   threenative build --target android   # cooks defaults.android; --profile <name> beats it
  // buildProfiles: {
  //   defaults: { android: "compact" },
  //   profiles: {
  //     compact: {
  //       assets: { textures: { maxSize: 1024 }, models: { textures: { maxSize: 1024 } } },
  //     } },
  // },
  // Contract, byte definitions, the build report:
  //   node_modules/create-threenative/agent-docs/references/build-profiles.md
  assets: {
    models: "none",
  },
  renderer: {
    preferWebGPU: true,
    webglFallback: false,
    resolutionScale: 1,
    antialias: true,
    alphaAntialiasing: false,
  },
};

export default config;
