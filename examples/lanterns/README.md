# Lanterns

A tall ship on a night sea, with 10,000 paper lanterns that rise into the Milky Way. Drag to turn the camera, and scroll to come closer.

[![The scene](../../docs/images/lanterns.webp)](main.blood)

```sh
tools/web/build examples/lanterns                  # the page, in dist/
tools/native/build examples/lanterns out && out/threeblood-host
```

[main.blood](main.blood) is the whole app:

- **Lanterns:** one `InstancedMesh`. A TSL shader moves each lantern, so the app does no work for them.
- **Sea:** `tsl.reflector()` draws the scene again from below, and two layers of noise bend it into waves.
- **Glow:** `tsl.bloom()` in a `RenderPipeline`, with ACES tone mapping.
- **Fires:** three `PointLight` objects on the deck light the sails.

## Assets

Both are from [Poly Haven](https://polyhaven.com) with the [CC0](https://creativecommons.org/publicdomain/zero/1.0/) license.

- `ship.glb` is [Ship Pinnace](https://polyhaven.com/a/ship_pinnace) by James Ray Cock, Rico Cilliers, Nicolò Zubbini and Yann Kervran, with smaller textures.
- `sky.jpg` comes from [Rogland Clear Night](https://polyhaven.com/a/rogland_clear_night) by Greg Zaal. The ground is removed, the Milky Way is moved behind the ship, and the colors are colder.
