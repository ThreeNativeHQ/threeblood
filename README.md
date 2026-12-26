# ThreeBlood

A Blood and WebGPU experiment targeting the [Three.js r188 API](docs/PRDs/README.md).
Play [Sunspire](examples/arena/main.blood), a third-person arena with eight opponents. The game uses a specialized WebGPU host. The [cube](examples/cube/main.blood) exercises the public renderer subset.

## Build the arena on Linux x86-64

Install Clang and wasm-ld 23.1.7. From the repository root, install the pinned Blood compiler locally.

```sh
mkdir -p .tools
curl -fL https://github.com/anomalyco/blood/releases/download/v0.0.23/blood-0.0.23-linux-x86_64.tar.gz -o .tools/blood.tar.gz
echo '22bc7b4896607dfc0d69dab91db54416b94367b81646e77d12054f682866ec9a  .tools/blood.tar.gz' | sha256sum -c - && tar xf .tools/blood.tar.gz -C .tools
tools/web/setup
tools/web/build examples/arena
python3 -m http.server 8000 --bind 127.0.0.1 --directory dist
```

Open http://127.0.0.1:8000/ in a WebGPU browser. Move with WASD, turn with the left and right arrow keys, hold Space to strike and press R to restart.

To run the cube or the mutation probe, substitute `examples/cube` or `examples/probe` in the build command and refresh the page. The SDK supplies the Wasm entry point, HTML and host.

## Engineering checks

Use Node 20.19.6 for the reference tests.

```sh
npm ci
npx playwright install chromium --only-shell
node test/contract.mjs
node test/consumer.mjs
node test/boundary.mjs
node test/math.mjs
node test/rotation.mjs
node test/scene.mjs
node test/cube.mjs
node test/render.mjs
node test/render-speed.mjs
node test/instances.mjs
BENCH=1 node test/instances.mjs  # optional paired WebGPU timings against r188
node test/assets.mjs
node test/playback.mjs
node test/game.mjs
node test/arena.mjs
```

The contract test generates `dist/r188.jsonl` from the pinned reference. Each record has a specifier, symbol, member, behavior, fixture key, scope and owning PRD. A fixture key identifies a case to verify. It does not grant parity. Runtime paths are compared between Node and Chromium. Source JSDoc and type-only signatures supplement those paths. The initial classification conservatively leaves public APIs missing until behavior tests prove them. Check arena coverage again when the game ships.
