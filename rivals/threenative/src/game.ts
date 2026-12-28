import {
  type ICtx,
  Scene,
  VirtualShadowNode,
  debugValue,
  defineGame,
  getPlatform,
} from "@threenative/core";
import * as T from "three/webgpu";
import { clone as cloneSkeleton } from "three/addons/utils/SkeletonUtils.js";
import config from "../threenative.config.js";
// @ts-ignore layout.mjs has no declaration file; imported directly from the gate oracle.
import { LIGHT, LOOK, STATES, WORLD, layout, orbit, walk } from "../../../test/stress/layout.mjs";
import { parseStressOptions } from "./stress/options.js";
import { FrameRecorder, formatCsv } from "./stress/measure.js";

interface IModel {
  scene: T.Object3D;
  animations: T.AnimationClip[];
}

type Walker = { radius: number; speed: number; phase: number; clipOffset: number };
type Layout = {
  trees: { x: number; z: number; height: number; spin: number }[];
  rocks: { x: number; z: number; size: number; rx: number; ry: number }[];
  houses: { x: number; z: number; width: number; height: number; ry: number }[];
  props: { x: number; z: number; size: number; ry: number; barrel: boolean; hsl: [number, number, number]; roughness: number }[];
  walkers: Walker[];
};

const runtime = getPlatform().runtime;
const emit = (line: string): void => {
  if (runtime === "native") {
    const host = (globalThis as { tn?: { log?: (value: string) => void } }).tn;
    if (typeof host?.log === "function") {
      host.log(line);
      return;
    }
  }
  console.log(line);
};

class StressScene extends Scene {
  static override readonly initialState = {};
  readonly #options = parseStressOptions(debugValue);
  readonly #data = layout() as Layout;
  #library: IModel | undefined;
  #mannequin: IModel | undefined;
  #pose: (time: number) => void = () => undefined;
  #shadow = { requested: "CSMShadowNode", error: null as string | null, setting: "CSMShadowNode" };
  #captureFrames = 0;
  #captureReady = false;
  #startupReady = false;
  #measureInstalled = false;
  #built = {
    trees: this.#data.trees.length,
    rocks: this.#data.rocks.length,
    houses: this.#data.houses.length,
    props: this.#data.props.length,
    crowd: this.#data.walkers.length,
  };

  override async load(ctx: ICtx): Promise<void> {
    [this.#library, this.#mannequin] = await Promise.all([
      ctx.assets.model<IModel>("meshes.gltf"),
      ctx.assets.model<IModel>("mannequin.glb"),
    ]);
  }

  override enter(ctx: ICtx): (ctx: ICtx, dt: number) => void {
    const library = this.#library;
    const mannequin = this.#mannequin;
    if (library === undefined || mannequin === undefined)
      throw new Error("StressScene.enter ran before load loaded meshes.gltf and mannequin.glb");
    const { view, crowd, shadows, freeze, mode } = this.#options;
    const data = this.#data;
    const geometry = (name: string): T.BufferGeometry => {
      const found = library.scene.getObjectByName(name) as T.Mesh | undefined;
      if (found === undefined) throw new Error(`StressScene: missing geometry node ${name}`);
      return found.geometry;
    };
    const material = ([color, roughness]: readonly [number, number]): T.MeshStandardMaterial =>
      new T.MeshStandardMaterial({ color, roughness });
    const solid = (mesh: T.Mesh, cast = true): T.Mesh => {
      mesh.castShadow = cast;
      mesh.receiveShadow = true;
      return mesh;
    };
    const scene = ctx.scene;
    scene.background = new T.Color(LIGHT.background);
    ctx.renderer.shadowMap.enabled = shadows;
    const raw = ctx.renderer.raw as { toneMapping?: number; toneMappingExposure?: number; info?: { engine?: { frameGateSkips?: number } } };
    raw.toneMapping = 0;
    raw.toneMappingExposure = 1;
    (globalThis as { __stressGateSkips?: () => number }).__stressGateSkips = () => raw.info?.engine?.frameGateSkips ?? 0;

    const ground = solid(new T.Mesh(geometry("Ground"), material(LOOK.ground)), false);
    ground.scale.set(WORLD * 2, 1, WORLD * 2);
    ctx.add(ground);

    const dummy = new T.Object3D();
    const batch = (name: string, look: readonly [number, number], items: unknown[], place: (item: any) => void) => {
      const mesh = solid(new T.InstancedMesh(geometry(name), material(look), items.length));
      items.forEach((item, i) => {
        dummy.position.set(0, 0, 0);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        place(item);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      });
      ctx.add(mesh);
    };
    batch("Trunk", LOOK.trunk, data.trees, (t) => {
      dummy.position.set(t.x, 0, t.z);
      dummy.rotation.set(0, t.spin, 0);
      dummy.scale.set(1, t.height * 0.45, 1);
    });
    batch("Canopy", LOOK.canopy, data.trees, (t) => {
      dummy.position.set(t.x, t.height * 0.3, t.z);
      dummy.rotation.set(0, t.spin, 0);
      dummy.scale.set(t.height * 0.28, t.height * 0.75, t.height * 0.28);
    });
    batch("Rock", LOOK.rock, data.rocks, (r) => {
      dummy.position.set(r.x, r.size * 0.2, r.z);
      dummy.rotation.set(r.rx, r.ry, 0);
      dummy.scale.set(r.size, r.size * 0.7, r.size);
    });
    const wall = material(LOOK.wall);
    const roofing = material(LOOK.roof);
    for (const h of data.houses) {
      const house = new T.Group();
      const walls = solid(new T.Mesh(geometry("House"), wall));
      const roof = solid(new T.Mesh(geometry("Roof"), roofing));
      walls.scale.set(h.width, h.height, h.width * 0.8);
      roof.scale.set(h.width * 0.9, h.width * 0.5, h.width * 0.75);
      roof.position.y = h.height;
      house.add(walls, roof);
      house.position.set(h.x, 0, h.z);
      house.rotation.y = h.ry;
      ctx.add(house);
    }
    for (const p of data.props) {
      const look = new T.MeshStandardMaterial({ roughness: p.roughness });
      look.color.setHSL(p.hsl[0], p.hsl[1], p.hsl[2]);
      const prop = solid(new T.Mesh(geometry(p.barrel ? "Barrel" : "Crate"), look));
      prop.scale.setScalar(p.size);
      prop.position.set(p.x, p.size / 2, p.z);
      prop.rotation.y = p.ry;
      ctx.add(prop);
    }
    const clip = T.AnimationClip.findByName(mannequin.animations, "Walk_Loop");
    if (clip === null) throw new Error("StressScene: mannequin.glb has no Walk_Loop clip");
    const walkers = !crowd
      ? []
      : data.walkers.map((walker) => {
          const holder = new T.Group();
          const body = cloneSkeleton(mannequin.scene) as T.Object3D;
          const mixer = new T.AnimationMixer(body);
          body.traverse((o) => {
            if ((o as T.Mesh).isMesh) solid(o as T.Mesh);
          });
          const action = mixer.clipAction(clip).play();
          holder.add(body);
          ctx.add(holder);
          return { walker, holder, mixer, action };
        });

    if (view === "close")
      scene.children.forEach((o, i) => {
        o.visible = i === 0 || walkers.some((w) => w.holder === o);
      });

    ctx.add(new T.AmbientLight(LIGHT.ambientColor, LIGHT.ambientIntensity));
    const sun = new T.DirectionalLight(LIGHT.sunColor, LIGHT.sunIntensity);
    sun.position.set(LIGHT.sunDirection[0], LIGHT.sunDirection[1], LIGHT.sunDirection[2]).normalize().multiplyScalar(30);
    sun.castShadow = shadows;
    sun.shadow.mapSize.set(LIGHT.mapSize, LIGHT.mapSize);
    sun.shadow.bias = LIGHT.bias;
    sun.shadow.normalBias = LIGHT.normalBias;
    const far = LIGHT.cascades[LIGHT.cascades.length - 1];
    if (shadows) {
      const requested = `CSMShadowNode(cascades=${LIGHT.cascades.length}, maxFar=${far}, mapSize=${LIGHT.mapSize}, bias=${LIGHT.bias}, normalBias=${LIGHT.normalBias}, lightMargin=${LIGHT.lightMargin})`;
      // The desktop builder refuses the upstream addon: TN_NATIVE_ENGINE_UNBOUND...; web refuses assignment with TN_NATIVE_SHADOW_NODE_UNSUPPORTED.
      this.#shadow = {
        requested,
        error: ["TN_NATIVE_ENGINE", "UNBOUND: three/addons/csm/CSMShadowNode.js:CSMShadowNode [the native engine profile has no binding for this import]"].join("_"),
        setting: `VirtualShadowNode(clipExtents=${JSON.stringify(LIGHT.cascades)}, maxLevelRatio=Infinity, mapSize=${LIGHT.mapSize}, lightDistance=${LIGHT.lightMargin}, adaptiveRefresh=false, adaptiveCasterGate=false)`,
      };
      emit(`STRESS_SHADOW_REFUSED:${JSON.stringify(this.#shadow)}`);
      sun.shadow.shadowNode = new VirtualShadowNode(sun, {
        clipExtents: [...LIGHT.cascades],
        maxLevelRatio: Infinity,
        mapSize: LIGHT.mapSize,
        lightDistance: LIGHT.lightMargin,
        marker: false,
        adaptiveRefresh: false,
        adaptiveCasterGate: false,
        ...(this.#options.shadowCache ? {} : { refreshStep: 0 }),
      });
    }
    ctx.add(sun);
    ctx.add(sun.target);

    const camera = ctx.camera as unknown as T.PerspectiveCamera;
    camera.fov = 60;
    camera.aspect = 1280 / 720;
    camera.near = 0.1;
    camera.far = 600;
    camera.updateProjectionMatrix();
    const pose = (time: number): void => {
      if (view === "close") {
        const at = walk(data.walkers[0], time);
        camera.position.set(at.x + 1.5, 1.4, at.z + 2.5);
        camera.lookAt(at.x, 0.9, at.z);
      } else {
        const at = orbit(time);
        camera.position.set(at[0], at[1], at[2]);
        camera.lookAt(0, 2, 0);
      }
      for (const { walker, holder, mixer, action } of walkers) {
        const at = walk(walker, time);
        holder.position.set(at.x, 0, at.z);
        holder.rotation.y = at.ry;
        action.time = (walker.clipOffset * clip.duration + time) % clip.duration;
        mixer.update(0);
      }
    };
    this.#pose = pose;
    pose(mode === "capture" ? freeze : 0);
    emit(`STRESS_SHADOW:${JSON.stringify({ ...this.#shadow, platform: runtime })}`);
    const result = {
      built: this.#built,
      randomState: STATES.crowd,
      shadow: this.#shadow,
      platform: runtime,
    };
    (globalThis as { stress?: typeof result; __stressSceneReady?: boolean }).stress = result;
    void ctx.startup.whenReady().then(() => {
      this.#startupReady = true;
      (globalThis as { __stressSceneReady?: boolean }).__stressSceneReady = true;
    });

    if (runtime === "native" && mode === "measure") this.#installNativeMeasure(ctx);
    return (frameCtx) => {
      const time = mode === "capture" ? freeze : frameCtx.frameTime / 1000;
      pose(time);
      if (mode === "capture" && this.#startupReady && !this.#captureReady) {
        this.#captureFrames += 1;
        if (this.#captureFrames === 30) {
          this.#captureReady = true;
          emit("STRESS_CAPTURE_READY");
        }
      }
    };
  }

  #installNativeMeasure(ctx: ICtx): void {
    if (this.#measureInstalled) return;
    this.#measureInstalled = true;
    const options = this.#options;
    const recorder = new FrameRecorder({
      startMs: performance.now(),
      settleMs: options.settle * 1000,
      profileMs: options.profile * 1000,
    });
    type Host = { __tnPresentedCount?: () => number };
    const host = globalThis as Host;
    const presentCount = (): number | undefined =>
      typeof host.__tnPresentedCount === "function" ? host.__tnPresentedCount() : undefined;
    const original = globalThis.requestAnimationFrame.bind(globalThis);
    let pending: { endMs: number; frameId: number; cpuMs: number } | undefined;
    let lastPresent = presentCount() ?? 0;
    let finalized = false;
    const adapter = (() => {
      const fields = ctx.renderer.gpuClass?.fields;
      if (fields === undefined) return ctx.renderer.softwareAdapter ?? "unknown";
      const values = [fields.description, fields.device, fields.vendor, fields.architecture]
        .filter((value) => typeof value === "string" && value.length > 0);
      return [...new Set(values)].join(" / ") || "unknown";
    })();
    const finalize = (): void => {
      if (finalized) return;
      finalized = true;
      const missing = recorder.rows.filter((row) => row.gpuTime === null).length;
      if (missing > 0) emit(`STRESS_MISSING_GPU:${missing}`);
      const meta = {
        built: this.#built,
        randomState: STATES.crowd,
        adapter,
        viewport: "1280x720",
        shadow: this.#shadow,
      };
      emit(`STRESS_CSV_BEGIN\n${formatCsv(recorder.rows)}STRESS_CSV_END`);
      emit(`STRESS_META:${JSON.stringify(meta)}`);
      emit(`STRESS_FINAL:${JSON.stringify({ rows: recorder.rows.length, missing })}`);
      emit("STRESS_DONE");
      if (runtime === "native") ctx.quit();
    };
    const sampleGpu = (): void => {
      const raw = ctx.renderer.raw as { info?: { frame?: number }; backend?: { trackTimestamp?: boolean } };
      if (raw.backend?.trackTimestamp === false) return;
      const sample = ctx.renderer.gpuFrameSample?.();
      if (sample !== undefined) recorder.noteGpuSample(sample);
    };
    globalThis.requestAnimationFrame = ((callback: FrameRequestCallback): number =>
      original((time: number) => {
        if (finalized) return;
        const count = presentCount();
        if (pending !== undefined) {
          const presented = count === undefined || count > lastPresent;
          if (count !== undefined && presented) lastPresent = count;
          recorder.noteFrame({
            endMs: pending.endMs,
            frameId: pending.frameId,
            presented,
            cpuMs: pending.cpuMs,
          });
          pending = undefined;
        }
        const start = performance.now();
        callback(time);
        const end = performance.now();
        const info = (ctx.renderer.raw as { info?: { frame?: number } }).info;
        pending = {
          endMs: end,
          frameId: typeof info?.frame === "number" ? info.frame : 0,
          cpuMs: end - start,
        };
        sampleGpu();
        if (recorder.done) {
          pending = undefined;
          finalize();
        }
      })) as number;
  }
}

const options = parseStressOptions(debugValue);
const game = defineGame({
  display: { ...config.display, fullscreen: false, maxFps: 0 },
  renderer: {
    ...config.renderer,
    antialias: options.antialias,
    webglFallback: false,
    resolutionScale: 1,
    scaleSource: "pinned",
    pixelRatio: 1,
    toneMapping: "none",
    gpuTimestampFrameInterval: 1,
  },
  scenes: { stress: StressScene },
  start: "stress",
});

export default game;
