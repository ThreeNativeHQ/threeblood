<div align="center">

<h1><img src="docs/images/logo.webp" alt="ThreeBlood" width="480"></h1>

[![Join the Discord](https://img.shields.io/badge/Discord-join-5865F2?logo=discord&logoColor=white)](https://discord.gg/WbZjUc32D3)
[![Release](https://img.shields.io/github/v/release/ThreeNativeHQ/threeblood?color=2ea44f)](https://github.com/ThreeNativeHQ/threeblood/releases/latest)
[![CI](https://img.shields.io/github/actions/workflow/status/ThreeNativeHQ/threeblood/platforms.yml?branch=main&label=CI)](https://github.com/ThreeNativeHQ/threeblood/actions/workflows/platforms.yml)
[![Three.js r188](https://img.shields.io/badge/Three.js-r188-black?logo=threedotjs)](docs/api/)
[![Platforms: web, Linux, Windows, macOS, Android](https://img.shields.io/badge/platforms-web%20%7C%20Linux%20%7C%20Windows%20%7C%20macOS%20%7C%20Android-blue)](#build-a-native-app)
[![License: MIT](https://img.shields.io/github/license/ThreeNativeHQ/threeblood)](LICENSE)

</div>

**The Three.js API as fast native code.** Write the Three.js that you know in [Blood](https://github.com/anomalyco/blood). One source runs in the browser and on Linux, Windows, macOS and Android.

**Do you want to make a full game?** Use [BloodVolt](https://github.com/ThreeNativeHQ/bloodvolt), our game engine on top of ThreeBlood, with the Unity API.

[Live examples](https://threenativehq.github.io/threeblood/) · [Quick start](#quick-start) · [Examples](examples/official/) · [Benchmarks](#benchmarks) · [Port status](#port-status) · [Releases](https://github.com/ThreeNativeHQ/threeblood/releases) · [Contributing](CONTRIBUTING.md) · [Discord](https://discord.gg/WbZjUc32D3)

[![A tall ship on a dark mirror sea, between glowing paper lanterns that rise into the Milky Way](docs/images/lanterns.webp)](examples/lanterns/)

*[examples/lanterns](examples/lanterns/): 1,200 drifting lanterns, a mirror sea and bloom, in 134 lines of Blood. The renderer draws the whole scene twice per frame.*

## Why ThreeBlood?

- **You know it already.** [100% of the v1.0.0 list](docs/releases/v1.0.0.md) of the Three.js r188 API is ported and checked against r188, TSL shaders and WebGPU included.
- **It is fast.** In our stress scene in the browser, ThreeBlood has 4× the FPS of Three.js with [automatic batching](bench/threert/), 787 against 197, and draws the same number of triangles. As a native program it has 1,309 FPS, and Godot has 441. Scenes that you already instance gain little or lose. See the [benchmarks](#benchmarks).
- **One source, six places.** WebAssembly and WebGPU in the browser, and one native program for each [system](#build-a-native-app).

## Live examples

**[Open the catalog](https://threenativehq.github.io/threeblood/)**: each example runs in your browser with WebGPU. Search by name or by Three.js class, for example [`InstancedMesh`](https://threenativehq.github.io/threeblood/?q=InstancedMesh).

| <a href="https://threenativehq.github.io/threeblood/lanterns/"><img src="docs/images/examples/lanterns.webp" alt="Lanterns" width="200"></a><br>Lanterns | <a href="https://threenativehq.github.io/threeblood/lights_clustered_city/"><img src="docs/images/examples/lights_clustered_city.webp" alt="City of lights" width="200"></a><br>City of lights | <a href="https://threenativehq.github.io/threeblood/tsl_raging_sea/"><img src="docs/images/examples/tsl_raging_sea.webp" alt="Raging sea" width="200"></a><br>Raging sea | <a href="https://threenativehq.github.io/threeblood/tsl_vfx_tornado/"><img src="docs/images/examples/tsl_vfx_tornado.webp" alt="Tornado" width="200"></a><br>Tornado |
|:---:|:---:|:---:|:---:|
| <a href="https://threenativehq.github.io/threeblood/compute_birds/"><img src="docs/images/examples/compute_birds.webp" alt="Birds" width="200"></a><br>Birds | <a href="https://threenativehq.github.io/threeblood/loader_gltf_transmission/"><img src="docs/images/examples/loader_gltf_transmission.webp" alt="Transmission" width="200"></a><br>Transmission | <a href="https://threenativehq.github.io/threeblood/shadowmap_vsm/"><img src="docs/images/examples/shadowmap_vsm.webp" alt="Soft shadows" width="200"></a><br>Soft shadows | <a href="https://threenativehq.github.io/threeblood/postprocessing_bloom/"><img src="docs/images/examples/postprocessing_bloom.webp" alt="Bloom" width="200"></a><br>Bloom |

[Effects and TSL shaders](https://threenativehq.github.io/threeblood/#effects) · [Lights and shadows](https://threenativehq.github.io/threeblood/#lights) · [Materials](https://threenativehq.github.io/threeblood/#materials) · [Models and animation](https://threenativehq.github.io/threeblood/#models) · [Compute](https://threenativehq.github.io/threeblood/#compute) · [Post-processing](https://threenativehq.github.io/threeblood/#post) · [Textures and environments](https://threenativehq.github.io/threeblood/#textures) · [Instances, points and lines](https://threenativehq.github.io/threeblood/#instances) · [Cameras and render targets](https://threenativehq.github.io/threeblood/#rendering)

## ThreeBlood and BloodVolt

ThreeBlood is the foundation, and BloodVolt is the full game engine on top of it.

| | **ThreeBlood** | [BloodVolt](https://github.com/ThreeNativeHQ/bloodvolt) |
| --- | --- | --- |
| **What it is** | The 3D renderer | The full game engine |
| **API** | Three.js | Unity |
| **Take it for** | A 3D picture, a viewer, or your own engine | A game |

A BloodVolt game can call ThreeBlood directly, in the same file.

## Port status

<!-- api-status:start (generated by `node tools/api-status.mjs`, do not edit) -->
**100.0% of the v1.0.0 API is ported and checked against r188** (4387 of 4387 members). It covers the three.js names of 242 of the 254 official WebGPU examples.

[![Status of the three.js r188 API port to Blood](docs/api/status.svg)](docs/releases/v1.0.0.md)

One box is one class, one cell is one public member. Green cells have an r188 comparison test. The [roadmap](docs/releases/v1.0.0.md) gives the order, [v1.9.0](docs/releases/v1.9.0.md) is the next version, and [docs/api](docs/api/) lists the work for each PRD. [Differences](docs/api/differences.md) explains where Blood needs another form.
<!-- api-status:end -->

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

The [cube](examples/cube/main.blood) is the smallest complete app. [143 official Three.js examples](examples/official/) are ported too, for example the [galaxy](examples/official/tsl_galaxy/main.blood) and the [raging sea](examples/official/tsl_raging_sea/main.blood).

## Benchmarks

[![FPS in the stress scene: ThreeBlood with equal work 787, Three.js with ThreeRT batching 197, Three.js r188 37, ThreeBlood as it ships 957](bench/threert/result.png)](bench/threert/)

**Equal work** means that ThreeBlood draws the full shadow meshes and the same number of triangles as Three.js with batching. You can [run this comparison](bench/threert/README.md#run-it) with one command, or [open the scene in your browser](https://threenativehq.github.io/threeblood/stress/) with a frame counter.

The stress scene ran on 2027-01-01 at 1280×720 with 4× MSAA. The native rows and the browser rows are two separate rounds. Each line shows the median of three runs and the FPS range. CPU and GPU are the median times per frame.

| Engine | Host | FPS (lowest to highest) | CPU ms | GPU ms |
|---|---|---:|---:|---:|
| ThreeBlood, one thread | Native Linux, Vulkan | 1309.07 (1308.46 to 1309.18) | 0.543 | 0.720 |
| ThreeBlood, two threads (default) | Native Linux, Vulkan | 1301.79 (1300.16 to 1307.95) | 0.399 | 0.724 |
| Godot 4.7.1, default | Native Linux, Vulkan | 329.16 (320.32 to 343.35) | 2.461 | 1.686 |
| Godot 4.7.1, separate render thread | Native Linux, Vulkan | 441.04 (437.53 to 475.84) | 0.855 | 1.691 |
| threerust, one thread | Native Linux, Vulkan | 354.23 (338.59 to 362.46) | 2.680 | 2.519 |
| ThreeBlood, equal work | Chromium 161, WebGPU | 787.07 (777.35 to 800.13) | 0.835 | 1.198 |
| Three.js r188 with [ThreeRT](https://github.com/meshy-dev/ThreeRT) batching | Chromium 161, WebGPU | 196.86 (194.93 to 214.13) | 4.825 | 1.536 |
| ThreeBlood, one thread | Chromium 161, WebGPU | 957.01 (926.78 to 957.78) | 0.760 | 0.705 |
| Three.js r188, no batching | Chromium 161, WebGPU | 36.94 (33.65 to 38.07) | 26.130 | 2.994 |

ThreeBlood and ThreeRT keep static shadows between frames, and the other engines redraw them in each frame. ThreeBlood has no output pass, and Three.js has one. Godot draws the same objects and poses with its own lighting. ThreeBlood gains the most in scenes with many separate or animated meshes. [All rows, settings and results by scene type](docs/performance/README.md#when-to-expect-a-gain).

## AVIF and EXR pictures

Native apps decode AVIF pictures, also the ones of `EXT_texture_avif` in a glTF file. In a browser, the browser decodes them. The colors of a wide gamut or HDR AVIF file are not converted to sRGB.

`EXRLoader` reads OpenEXR files and gives the same pixels as Three.js r188. It does not read deep data, subsampled channels or the tiled parts of a multi-part file. An app that does not make an `EXRLoader` does not have its code.

## Draco and KTX2 decoding

[blood-3d-formats](https://github.com/needle-tools/blood-3d-formats) by [Needle](https://needle.tools) decodes the Draco meshes and the KTX2 textures. ThreeBlood has a [pinned copy](vendor/blood-3d-formats/README.md) of version 0.3.1.

| Decoder | Measured by | Compared with | Speed |
|---|---|---|---:|
| Draco | [Needle](https://github.com/needle-tools/blood-3d-formats#performance), browser, M2 Max | Google's decoder | about 3× |
| Draco, [four meshes](docs/PRDs/done/PRD-030-draco-speed.md) | ThreeBlood, Node, Ryzen 9 5900X | Google's decoder, which Three.js r188 uses | 3.0× (2.2 ms against 6.7 ms) |
| KTX2, [five textures](docs/PRDs/done/PRD-029-compressed-textures.md) | ThreeBlood, Chromium, laptop | Our decoder before it | 4.2× (114 ms against 477 ms) |

Our two rows are from version 0.1.0. Version 0.3.1 takes up to 15% less time again.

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
| `ios-arm64` | macOS | `threeblood-host.app` for an iPhone, ready for your signature | CI build |

An engine on top of ThreeBlood builds its games with the same script: `ENGINE=<engine folder> tools/native/build <game> <folder> [target]`. The engine has its own `tools/workspace`, with the arguments and the result of [the one here](tools/workspace), and its own `tools/lower/build`.

For a signed release package of an Android build, set `ANDROID_KEY` to the keystore and `ANDROID_KEY_PASSWORD` to its password. The build then leaves out `--debug-mode` and signs with that key. Without `ANDROID_KEY`, the package is a debug package.

Create a release key with `keytool -genkeypair -keystore game-release.p12 -alias game -keyalg RSA -validity 10000`. Back up the keystore and its password. You need the same key to install an update over your release package. Keep the key and password out of the repository.

Each native build needs CMake and a Rust toolchain for the sound library. Linux also needs the development packages of X11, Wayland and ALSA. [The CI job](.github/workflows/platforms.yml) lists them. Without the folder `host/native/sound`, as in an engine download, the build takes the ready sound library that sits beside the other libraries instead. The Apple targets build with the clang of Xcode; only the targets that build on Linux check for Clang 23.1.7.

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

## Contributing

Bug reports, ports of Three.js examples and speed measurements are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) tells you how to build, test and send a change. Ask questions on [Discord](https://discord.gg/WbZjUc32D3).

## License

[MIT](LICENSE). Code ported from Three.js keeps its [MIT notice](src/core/LICENSE-three). The KTX2, Draco, AVIF and EXR decoders are [blood-3d-formats](vendor/blood-3d-formats/README.md) by Needle, with their [MIT](vendor/blood-3d-formats/LICENSE) and [Apache 2.0](vendor/blood-3d-formats/draco/LICENSE) licenses. The EXR decoder also has the [OpenEXR license](vendor/blood-3d-formats/exr/LICENSE), and the AVIF decoder the [AV1 patent license](vendor/blood-3d-formats/avif/PATENTS.md). Example assets have their own license files.

## ThreeNative repositories

| Repository | What it does |
| --- | --- |
| **threeblood** | The Three.js API in Blood: the 3D renderer, for browser Wasm and native. You are here |
| [bloodvolt](https://github.com/ThreeNativeHQ/bloodvolt) | The full game engine with the Unity API, on top of ThreeBlood |
| [threenative-engine](https://github.com/ThreeNativeHQ/threenative-engine) | Three.js-first game framework for WebGPU, with the same source on web and native |
| [threenative-gamedev-skills](https://github.com/ThreeNativeHQ/threenative-gamedev-skills) | Agent skills for animation, texturing, level art and performance |
| [threenative-asset-mcp](https://github.com/ThreeNativeHQ/threenative-asset-mcp) | MCP server that finds, inspects, converts and downloads game assets |
| [threenative-sculpt-mcp](https://github.com/ThreeNativeHQ/threenative-sculpt-mcp) | MCP server that guides and checks procedural Three.js models built from a reference image |
| [threenative-reverse-engineer-mcp](https://github.com/ThreeNativeHQ/threenative-reverse-engineer-mcp) | Mechanic cards and repository maps from classic 3D games |
| [threenative-sandbox](https://github.com/ThreeNativeHQ/threenative-sandbox) | Sample games built on ThreeNative |

## Disclaimer

ThreeBlood is an independent project. It is not affiliated with, endorsed by or sponsored by Three.js or its authors, Unity Technologies, the Godot Foundation, or the makers of the Blood language. All product names and trademarks belong to their owners, and we use them only to describe compatibility and comparisons.
