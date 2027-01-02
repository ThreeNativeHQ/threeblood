# ThreeBlood against Godot and threerust, as native programs

The stress scene on Linux with Vulkan, in ThreeBlood, Godot 4.7.1 and threerust, on the same computer.

## Result

NVIDIA GeForce RTX 2080, AMD Ryzen 9 5900X, 1280×720, 4× MSAA, no limit on the frame rate, 2027-01-02. ThreeBlood `4156603`, threerust and the Godot project `ea951bc`. Three runs of 40 s each, in alternating order, with a load of other programs up to 5.5. One run of Godot started again, because other programs loaded the computer during it. [All runs](rows/).

| Engine | Setup | FPS, median | FPS, lowest to highest | CPU ms | GPU ms | Million triangles | Draw calls |
|---|---|---:|---:|---:|---:|---:|---:|
| ThreeBlood | equal work, one thread | 699.81 | 695.32 to 719.43 | 0.763 | 1.319 | 6.96 | 36 |
| Godot 4.7.1 | separate render thread | 442.86 | 383.71 to 451.62 | 0.845 | 1.694 | 5.80 | 2,007 |
| threerust | one thread | 340.10 | 335.13 to 359.19 | 2.748 | 2.485 | 10.35 | 46 |
| ThreeBlood | as it ships, one thread | 1410.38 | 1357.05 to 1413.26 | 0.559 | 0.648 | 2.27 | 19 |

- **With equal work, ThreeBlood has 1.6 times the FPS of Godot and 2.1 times the FPS of threerust.**
- As it ships, ThreeBlood has 1,410 FPS. It simplifies the shadow meshes and keeps the shadows of still objects between frames.

## What is equal, and what is not

All engines draw 4,000 trees, 6,000 rocks, 120 houses, 600 crates and barrels, 120 walking people, and one sun with four shadow maps of 2048². They have the same positions, poses and camera path, and release builds.

**Equal work** turns off three things that ThreeBlood does by default. The change is [equal.patch](equal.patch), and the clip file:

| Default of ThreeBlood | Equal work |
|---|---|
| Simplified meshes in the shadow maps | Full meshes |
| Keeps the shadows of objects that stand still | Draws all shadows again in each frame |
| Packs the animation clips during the build | Plays the clip file that the other engines read |

These differences stay:

- **Culling.** Each engine keeps its own. Godot and ThreeBlood leave out people whose shadow cannot reach a shadow map, and threerust draws all of them. So the numbers of triangles differ.
- **No level of detail in Godot.** Its meshes have none here, and its main view draws all 2.07 million triangles of the scene.
- **Lighting.** Godot has its own lighting and shadow filter. ThreeBlood and threerust draw the picture of Three.js r188.
- **Threads.** Godot runs with its separate render thread, which is faster here than its default. ThreeBlood and threerust use one thread.
- We made this scene. It has many separate and animated meshes, which is where ThreeBlood gains the most.

## Run it

You need `jq`, the Linux steps of the [quick start](../../README.md#quick-start) and the threerust repository in `~/projects/threerust` (or `THREERUST`) with its `stress` example and its Godot project built.

```sh
bench/native/run
```

It builds ThreeBlood two times from the last commit of the engine, waits for a quiet computer before each run, and writes one JSON file for each run to `rows/`. It skips the runs that exist.

The triangles and the draw calls are medians over one orbit of the camera. Godot reports its own. For threerust we counted them in a copy with a counter, and for ThreeBlood in the browser build of the same code.
