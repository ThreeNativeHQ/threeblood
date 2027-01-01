# ThreeBlood

**The Three.js API as fast native code.** Write the Three.js that you know in [Blood](https://github.com/anomalyco/blood). One source runs in the browser and on Linux, Windows, macOS, Android and the iOS simulator.

[![A tall ship on a dark mirror sea, between glowing paper lanterns that rise into the Milky Way](docs/images/lanterns.webp)](examples/lanterns/)

*[examples/lanterns](examples/lanterns/): 1,200 drifting lanterns, a mirror sea and bloom, in 134 lines of Blood. The renderer draws the whole scene twice per frame.*

| | |
| --- | --- |
| **You know it already** | [100% of the v1 list](ROADMAP-v1.md) of the Three.js r188 API is ported and checked against r188, TSL shaders and WebGPU included |
| **Fast** | 1,309 FPS in the native stress scene, where Godot has 441 and redraws all shadows. In the browser 944 FPS, where Three.js has 35. [Benchmarks](#benchmarks) |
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

![ThreeBlood stress scene and speed measurements](docs/performance/benchmarks.png)

The stress round ran on 2027-01-01 at 1280×720 with 4× MSAA. Each line shows median FPS and the range of three runs.

| Engine | Host | FPS (lowest to highest) |
|---|---|---:|
| ThreeBlood, one thread | Native Linux, Vulkan | 1309.07 (1308.46 to 1309.18) |
| ThreeBlood, two threads (default) | Native Linux, Vulkan | 1301.79 (1300.16 to 1307.95) |
| Godot 4.7.1, default | Native Linux, Vulkan | 329.16 (320.32 to 343.35) |
| Godot 4.7.1, separate render thread | Native Linux, Vulkan | 441.04 (437.53 to 475.84) |
| threerust, one thread | Native Linux, Vulkan | 354.23 (338.59 to 362.46) |
| ThreeBlood, one thread | Chromium 159, WebGPU | 944.03 (890.93 to 964.86) |
| ThreeBlood, two threads | Chromium 159, WebGPU | 933.16 (900.12 to 945.85) |
| Three.js r188 | Chromium 159, WebGPU | 35.11 (35.03 to 38.10) |

All four ThreeBlood configurations had higher median FPS than on 2026-12-29. The earlier round used visible windows. This round used a hidden display.

ThreeBlood on native Linux uses two threads by default. The native build includes one shutdown fix from `44981d9`. ThreeBlood keeps static shadows between frames. In this scene, threerust and Godot redraw all shadows in each frame. Godot draws the same objects and poses with different lighting. [Rows, settings and limits](docs/performance/README.md).

## Quick start

Build for the browser on Linux x86-64 or Apple silicon. Run the commands for your host from the repository root. The build checks the Blood release ID and both LLVM tools before it creates output.

### Linux x86-64

Use Clang and wasm-ld 23.1.7.

```sh
mkdir -p .tools
curl -fL https://github.com/anomalyco/blood/releases/download/v0.0.23/blood-0.0.23-linux-x86_64.tar.gz -o .tools/blood.tar.gz
echo '22bc7b4896607dfc0d69dab91db54416b94367b81646e77d12054f682866ec9a  .tools/blood.tar.gz' | sha256sum -c - && tar xf .tools/blood.tar.gz -C .tools
```

### macOS arm64

Use Clang and wasm-ld 23.1.8. With Homebrew's `llvm` and `lld` at this version, put them ahead of Apple's system compiler for this shell. Use the macOS archive of Blood 0.0.23 even if a newer version is on your PATH.

```sh
export PATH="$(brew --prefix llvm)/bin:$(brew --prefix lld)/bin:$PATH"
mkdir -p .tools
curl -fL https://github.com/anomalyco/blood/releases/download/v0.0.23/blood-0.0.23-macos-arm64.tar.gz -o .tools/blood.tar.gz
echo 'f211878a859e2c230a952092a10b07979783afc18d68ab321f4ea927c3e34355  .tools/blood.tar.gz' | shasum -a 256 -c - && tar xf .tools/blood.tar.gz -C .tools
```

### Build and run on either host

```sh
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
**100.0% of the v1 API is checked against r188** (4387 of 4387 members). 0 more exist in Blood without a check. 242 of 254 official WebGPU examples use only ported names of three, and 161 of them also use only ported add-ons.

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
