# ThreeBlood

**The Three.js API as fast native code.** Write the Three.js that you know in [Blood](https://github.com/anomalyco/blood). One source runs in the browser and on Linux, Windows, macOS, Android and the iOS simulator.

[![A tall ship on a dark mirror sea, between glowing paper lanterns that rise into the Milky Way](docs/images/lanterns.webp)](examples/lanterns/)

*[examples/lanterns](examples/lanterns/): 1,200 drifting lanterns, a mirror sea and bloom, in 134 lines of Blood. About 1,690 FPS as a native Linux program at 1280×720 on an RTX 2080, with the whole scene drawn two times per frame.*

| | |
| --- | --- |
| **You know it already** | [100% of the v1 list](ROADMAP-v1.md) of the Three.js r188 API is ported and checked against r188, TSL shaders and WebGPU included |
| **Fast** | 949 FPS in the native stress scene, where Godot has 436 and redraws all shadows. In the browser 873 FPS, where Three.js has 38. [Benchmarks](#benchmarks) |
| **One source, six places** | WebAssembly and WebGPU in the browser, and one native program for each [system](#build-a-native-app) |

## If you know Three.js, you can read this

```rust
let scene = three.Scene.new()
let camera = three.PerspectiveCamera.new(75, width / height, 0.1, 1000)
camera.position.z = 2

let geometry = three.BoxGeometry.new(1, 1, 1)
let material = three.MeshStandardMaterial.new(.{ color: 0x44aa88 })
let cube = three.Mesh.new(geometry, material)
scene.add(cube)
```

The [cube](examples/cube/main.blood) is the smallest complete app. [74 official Three.js examples](examples/official/) are ported too, for example the [galaxy](examples/official/tsl_galaxy/main.blood) and the [raging sea](examples/official/tsl_raging_sea/main.blood).

## Benchmarks

![CPU speed of ThreeBlood compared with Three.js r188, and native Linux FPS compared with threerust and Godot](docs/performance/benchmarks.png)

The CPU bars compare CPU work only, not FPS. The `Render call` bar is from 2026-12-28. A later run, with rising machine load, measured 17.95× for the same test.

The FPS results are from the official round of 2026-12-29: the scene in the picture, 1280×720, 4× MSAA, median of 3 runs. The table adds the browser:

| Engine | Host | FPS |
| --- | --- | ---: |
| **ThreeBlood**, one thread | Native Linux, Vulkan | **949.5** |
| Godot 4.7.1, separate render thread | Native Linux, Vulkan | 435.8 |
| threerust, one thread | Native Linux, Vulkan | 374.5 |
| Godot 4.7.1, default | Native Linux, Vulkan | 342.8 |
| **ThreeBlood**, one thread | Chromium 159, WebGPU | **873.5** |
| Three.js r188 | Chromium 159, WebGPU | 38.5 |

ThreeBlood keeps the shadows of static objects between frames. In this scene, threerust and Godot redraw all shadows in each frame. Godot draws the same objects and poses with different lighting. [All engines, settings and limits](docs/performance/README.md).

## Quick start

You need Linux x86-64 with Clang and wasm-ld 23.1.7. From the repository root, install the pinned Blood compiler locally.

```sh
mkdir -p .tools
curl -fL https://github.com/anomalyco/blood/releases/download/v0.0.23/blood-0.0.23-linux-x86_64.tar.gz -o .tools/blood.tar.gz
echo '22bc7b4896607dfc0d69dab91db54416b94367b81646e77d12054f682866ec9a  .tools/blood.tar.gz' | sha256sum -c - && tar xf .tools/blood.tar.gz -C .tools
tools/web/setup
tools/web/build examples/lanterns
python3 -m http.server 8000 --bind 127.0.0.1 --directory dist
```

Open http://127.0.0.1:8000/ in a WebGPU browser.

## Build a native app

`tools/native/build examples/cube <folder> [target]` builds the same app as one program:

| Target | Build on | Result in `<folder>` | Checked on |
|---|---|---|---|
| `linux-x64` (default) | Linux | `threeblood-host` | A desktop with an NVIDIA GPU |
| `windows-x64` | Linux, with `cargo-xwin` and `lld` | `threeblood-host.exe` and its DLLs | CI |
| `macos-arm64` | macOS | `threeblood-host` | CI |
| `android-arm64` | Linux, with the Android SDK 36, NDK 28.2 and a JDK | `threeblood.apk`; a debug package, or a release package with `ANDROID_KEY` | CI, in the emulator |
| `ios-sim-arm64` | macOS | `threeblood-host.app` for the simulator | CI |
| `ios-arm64` | macOS | `threeblood-host.app` for a real iPhone, without a signature | CI links it; it is not run |

An engine on top of ThreeBlood builds its games with the same script: `ENGINE=<engine folder> tools/native/build <game> <folder> [target]`. The engine has its own `tools/workspace`, with the arguments and the result of [the one here](tools/workspace), and its own `tools/lower/build`.

For a signed release package of an Android build, set `ANDROID_KEY` to the keystore and `ANDROID_KEY_PASSWORD` to its password. The build then leaves out `--debug-mode` and signs with that key. Without `ANDROID_KEY`, the package is a debug package.

Create a release key with `keytool -genkeypair -keystore game-release.p12 -alias game -keyalg RSA -validity 10000`. Back up the keystore and its password. You need the same key to install an update over your release package. Keep the key and password out of the repository.

Each native build needs CMake and a Rust toolchain for the sound library. Linux also needs the development packages of X11, Wayland and ALSA. [The CI job](.github/workflows/platforms.yml) lists them. Without the folder `host/native/sound`, as in an engine download, the build takes the ready sound library that sits beside the other libraries instead. The Apple targets build with the clang of Xcode; only the targets that build on Linux check for Clang 23.1.7.

## Port status

<!-- api-status:start (generated by `node tools/api-status.mjs`, do not edit) -->
**100.0% of the v1 API is checked against r188** (4386 of 4386 members). 0 more exist in Blood without a check. 242 of 254 official WebGPU examples use only ported names of three, and 161 of them also use only ported add-ons.

[![Status of the three.js r188 API port to Blood](docs/api/status.svg)](ROADMAP-v1.md)

One box is one class, one cell is one public member. Green cells have an r188 comparison test. The [roadmap](ROADMAP-v1.md) gives the order, and [docs/api](docs/api/) lists the work for each PRD. [Differences](docs/api/differences.md) lists each exception with its reason.
<!-- api-status:end -->

## Project settings

An app can have a `threeblood.json` beside its `package.blood`. The `app` section sets the Android and iPhone package details.

```json
{ "app": { "name": "My Game", "id": "com.example.mygame", "version": "1.0", "build": 1, "company": "Example Studio", "icon": "art/icon.png" } }
```

Each field is optional. The defaults are `ThreeBlood`, `org.threeblood.app`, version `1.0`, build `1`, an empty company and no icon. Use at least two parts in the id. Separate them with dots and start each part with an ASCII letter, followed by letters or digits. Use one to three numbers separated by dots for the version, and a whole number from 1 to 2100000000 for the build. The icon path names a PNG inside the app folder.

Blood code can read `three.AppSettings.name()`, `id()`, `version()`, `build()` and `company()` on the web and on native platforms. An engine that uses `ENGINE=<folder>` with `tools/native/build` or `tools/web/build` uses the same settings. Its workspace includes a copy of the ThreeBlood package and the app in `game/`.

Without an `animation` section, the app gets these defaults.

```json
{ "animation": { "compression": true, "crowd": 100, "maxError": 0.0005 } }
```

The build packs the animation clips of the `.glb` files in `assets/` with [ACL](https://github.com/nfrechette/acl). An app needs no code for this. When `crowd` or more skeletons play clips, the packed clips draw them. Bone values that the app reads stay exact. A clip that cannot stay within `maxError` meters is not packed.

Set `"compression": false` to turn it off. `three.AnimationCompression.setEnabled(false)` and `three.AnimationCompression.setCrowd(200)` do the same while the app runs.

## Engineering checks

Use Node 20.19.6 for the reference tests.

```sh
npm ci
npx playwright install chromium --only-shell
node tools/api-status.mjs --check
node test/consumer.mjs
node test/boundary.mjs
node test/math.mjs
node test/handles.mjs
node test/lower.mjs
node test/scene.mjs
node test/cube.mjs
node test/gpu.mjs
node test/graphs.mjs
node test/render.mjs
node test/render-speed.mjs
node test/instances.mjs
BENCH=1 node test/instances.mjs  # optional paired WebGPU timings against r188
node test/assets.mjs
node test/playback.mjs
node test/crowd-animation.mjs
node test/stress.mjs
node test/native.mjs
```

## License

[MIT](LICENSE). Code ported from Three.js keeps its [MIT notice](src/core/LICENSE-three). The KTX2 and Draco decoders are [blood-3d-formats](vendor/blood-3d-formats/README.md) by Needle, with their [MIT](vendor/blood-3d-formats/LICENSE) and [Apache 2.0](vendor/blood-3d-formats/draco/LICENSE) licenses. Example assets have their own license files.

## ThreeNative repositories

| Repository | What it does |
| --- | --- |
| [threenative-engine](https://github.com/ThreeNativeHQ/threenative-engine) | Three.js-first game framework for WebGPU, with the same source on web and native |
| [threenative-gamedev-skills](https://github.com/ThreeNativeHQ/threenative-gamedev-skills) | Agent skills for animation, texturing, level art and performance |
| [threenative-asset-mcp](https://github.com/ThreeNativeHQ/threenative-asset-mcp) | MCP server that finds, inspects, converts and downloads game assets |
| [threenative-sculpt-mcp](https://github.com/ThreeNativeHQ/threenative-sculpt-mcp) | MCP server that guides and checks procedural Three.js models built from a reference image |
| [threenative-reverse-engineer-mcp](https://github.com/ThreeNativeHQ/threenative-reverse-engineer-mcp) | Mechanic cards and repository maps from classic 3D games |
| [threenative-sandbox](https://github.com/ThreeNativeHQ/threenative-sandbox) | Sample games built on ThreeNative |
| [threeblood](https://github.com/ThreeNativeHQ/threeblood) | The Three.js API in Blood, for browser Wasm and native |
