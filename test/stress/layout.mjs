// The stress scene as data: seeded random, counts, placement and motion.
// Same call order as ThreeNative's Stress.ts and stress.gd. Every engine arm must produce these values.
export const WORLD = 180, TOWN = 45
export const COUNTS = { trees: 4000, rocks: 6000, houses: 120, props: 600, crowd: 120 }
/** Generator state after each layer. A port that differs here has a wrong call order. */
export const STATES = { trees: 2551314124, rocks: 2193691068, houses: 4280405364, props: 3428539988, crowd: 1380539740 }
export const LOOK = {
  ground: [0x5d6b3a, 0.95], trunk: [0x5a4030, 0.9], canopy: [0x2f5a2a, 0.8], rock: [0x7c7a74, 0.85],
  wall: [0xc9b99a, 0.9], roof: [0x8a3b2c, 0.7],
}
export const LIGHT = {
  background: 0x8fb4d9, sunColor: 0xfff2e0, sunIntensity: 3, ambientColor: 0xffffff, ambientIntensity: 0.6,
  sunDirection: [0.555, 0.742, 0.38], // from the ground toward the sun
  cascades: [16, 48, 96, 160], mapSize: 2048, bias: -0.0005, normalBias: 0.05, lightMargin: 200,
}

export function layout() {
  let state = 4242
  const random = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296
  const spot = avoidTown => {
    for (;;) {
      const x = (random() * 2 - 1) * WORLD, z = (random() * 2 - 1) * WORLD
      if (!avoidTown || Math.abs(x) > TOWN || Math.abs(z) > TOWN) return [x, z]
    }
  }
  const check = name => { if (state !== STATES[name]) throw Error(`random state after ${name}: ${state}`) }
  const list = (count, make) => Array.from({ length: count }, (_, i) => make(i))
  const trees = list(COUNTS.trees, () => {
    const [x, z] = spot(true), height = 5 + random() * 7, spin = random() * Math.PI * 2
    return { x, z, height, spin }
  })
  check('trees')
  const rocks = list(COUNTS.rocks, () => {
    const [x, z] = spot(false), size = 0.3 + random() * 1.6, rx = random() * 3, ry = random() * 3
    return { x, z, size, rx, ry }
  })
  check('rocks')
  const columns = Math.ceil(Math.sqrt(COUNTS.houses))
  const houses = list(COUNTS.houses, i => {
    const width = 4 + random() * 4, height = 3 + random() * 4
    const cx = ((i % columns) / (columns - 1) - 0.5) * TOWN * 1.8
    const cz = (Math.floor(i / columns) / (columns - 1) - 0.5) * TOWN * 1.8
    const x = cx + (random() - 0.5) * 3, z = cz + (random() - 0.5) * 3
    return { x, z, width, height, ry: Math.floor(random() * 4) * (Math.PI / 2) }
  })
  check('houses')
  const props = list(COUNTS.props, i => {
    const size = 0.5 + random() * 0.6
    const x = (random() * 2 - 1) * TOWN, z = (random() * 2 - 1) * TOWN, ry = random() * Math.PI
    return { x, z, size, ry, barrel: i % 2 === 1, hsl: [(i * 0.137) % 1, 0.45, 0.45], roughness: 0.6 + (i % 5) * 0.06 }
  })
  check('props')
  const walkers = list(COUNTS.crowd, i => {
    const radius = 6 + random() * (TOWN - 8), speed = 1.2 + random() * 0.4, phase = random() * Math.PI * 2
    // Each walker starts at its own clip position, so no engine can share one pose for the crowd.
    return { radius, speed, phase, clipOffset: (i * 0.137) % 1 }
  })
  check('crowd')
  return { trees, rocks, houses, props, walkers }
}

/** Camera position at `time` seconds. It looks at (0, 2, 0). */
export function orbit(time) {
  const a = (time / 40) * Math.PI * 2
  return [Math.cos(a) * 70, 24 + Math.sin(a * 2) * 4, Math.sin(a) * 70]
}
/** Walker position and Y rotation at `time` seconds. */
export function walk(walker, time) {
  const a = walker.phase + (time * walker.speed) / walker.radius
  return { x: Math.cos(a) * walker.radius, z: Math.sin(a) * walker.radius, ry: -a }
}
