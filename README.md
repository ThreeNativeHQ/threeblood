# ThreeBlood

A Blood and WebGPU experiment targeting the [Three.js r188 API](docs/PRDs/README.md).
The first probe draws a marker. It does not implement a general renderer.

## Build the probe on Linux x86-64

Install Clang and wasm-ld 23.1.7. From the repository root, install the pinned Blood compiler locally.

```sh
mkdir -p .tools
curl -fL https://github.com/anomalyco/blood/releases/download/v0.0.23/blood-0.0.23-linux-x86_64.tar.gz -o .tools/blood.tar.gz
echo '22bc7b4896607dfc0d69dab91db54416b94367b81646e77d12054f682866ec9a  .tools/blood.tar.gz' | sha256sum -c - && tar xf .tools/blood.tar.gz -C .tools
tools/web/build examples/probe
python3 -m http.server 8000 --bind 127.0.0.1 --directory dist
```

Open http://127.0.0.1:8000/ in a WebGPU browser. The consumer in [examples/probe](examples/probe/main.blood) contains Blood and package metadata only. The SDK supplies the Wasm entry point, HTML and host.

## Engineering checks

Use Node 20.19.6 for the reference tests.

```sh
npm ci
npx playwright install chromium --only-shell
node test/contract.mjs
node test/consumer.mjs
node test/boundary.mjs
```
