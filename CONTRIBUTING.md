# Contributing to ThreeBlood

Thank you for your help. Small, tested changes are the fastest to review.

This project has a [code of conduct](CODE_OF_CONDUCT.md). Send reports to admin@coldstartlabs.ca.

## Good first contributions

- **Report a difference from Three.js r188.** Include the smallest scene that shows it, and the result of Three.js.
- **Port an official Three.js example.** [examples/official](examples/official/) has the finished ones.
- **Measure your own scene.** Tell us where ThreeBlood is slower. A result that we lose is useful.

For a large change, open an issue first, so that we can agree on the approach.

## Set up

1. Follow the [quick start](README.md#quick-start) to install the pinned Blood compiler and the web tools.
2. Install Node 20.19.6.
3. Install the reference tests:

```sh
npm ci
npx playwright install chromium --only-shell
```

## Rules for the code

- Keep the names, argument order and defaults of the [Three.js API](https://threejs.org/docs/). A user must be able to guess each call.
- Write game and renderer code in Blood.
- If the behavior must differ from r188, add the reason to [docs/api/differences.md](docs/api/differences.md).
- The [charter](CHARTER.md) has the principles that decide between two designs.

## Test your change

1. Add a test that fails without your change.
2. Run the tests of the part that you changed. The [list](README.md#engineering-checks) has all of them.
3. If you change the API, run `node tools/api-status.mjs --check`.
4. If you change the renderer, compare the speed with `main` in alternating runs. Write both results in the pull request.

Most picture tests need a WebGPU browser and a graphics card. If you cannot run one, name it in the pull request.

## Send a pull request

Tell us what changes for a user, how you tested it, and what you did not test. Keep one topic in each pull request.

Your contribution is under the [MIT license](LICENSE) of this project.
