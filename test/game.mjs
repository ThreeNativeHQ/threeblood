// Runs the arena simulation natively through `blood test`, then replays a fight in Wasm.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const blood = [process.env.BLOOD, join(root,'.tools/blood')]
  .filter(Boolean).map(p => resolve(p)).find(existsSync)
if (!blood) throw new Error('Set BLOOD to the pinned compiler')

const driver = String.raw`
namespace arena_test

const FRAME: f64 = 1.0 / 60.0

struct Threat { x: f64, z: f64, near: f64, danger: bool, awayX: f64, awayZ: f64 }

fn scan(g: arena.Game) -> Threat {
    let t = Threat { x: 0.0, z: 0.0, near: 99.0, danger: false, awayX: 0.0, awayZ: 0.0 }
    for e in g.enemies {
        if e.hp <= 0.0 { continue }
        let x = e.position.x - g.hero.position.x
        let z = e.position.z - g.hero.position.z
        let d = std.f64.hypot(x, z)
        if e.clip == 2 && e.time < 0.25 && d < 2.6 {
            t.danger = true
            t.awayX -= x / d
            t.awayZ -= z / d
        }
        if d < t.near {
            t.near = d
            t.x = x / d
            t.z = z / d
        }
    }
    t
}

fn steer(x: f64, z: f64) -> u32 {
    let keys: u32 = 0
    if z < -0.38 { keys |= 1 }
    if z > 0.38 { keys |= 2 }
    if x < -0.38 { keys |= 4 }
    if x > 0.38 { keys |= 8 }
    keys
}

// A keyboard player: approach, swing in range, retreat toward the center from a raised sword.
fn player(g: arena.Game) -> u32 {
    let t = scan(g)
    if t.danger && (g.hero.clip != 2 || g.hero.time > 0.25) {
        let x = t.awayX - g.hero.position.x * 0.06
        let z = t.awayZ - g.hero.position.z * 0.06
        let n = std.f64.max(std.f64.hypot(x, z), 0.001)
        return steer(x / n, z / n)
    }
    if t.near < 3.0 { return 16 }
    steer(t.x, t.z)
}

fn inspect(g: arena.Game) {
    let h = g.hero.position
    assert std.f64.hypot(h.x, h.z) < 14.0 && h.y == 0.0
    assert g.hero.hp >= 0.0 && g.hero.hp <= 100.0 && g.hero.clip < 3
    let dead: u32 = 0
    for i: u64 in 0..8 {
        let p = g.enemies[i].position
        assert std.f64.hypot(p.x, p.z) < 14.0 && p.y == 0.0
        assert g.enemies[i].hp >= 0.0 && g.enemies[i].clip < 3
        if g.enemies[i].hp <= 0.0 {
            dead += 1
            continue
        }
        if g.hero.hp > 0.0 { assert std.f64.hypot(p.x - h.x, p.z - h.z) > 1.05 }
        for j: u64 in i+1..8 {
            let q = g.enemies[j].position
            if g.enemies[j].hp > 0.0 { assert std.f64.hypot(p.x - q.x, p.z - q.z) > 1.05 }
        }
    }
    assert dead == g.kills
}

fn same(a: arena.Game, b: arena.Game) {
    assert a.status == b.status && a.kills == b.kills && a.hero.hp == b.hero.hp && a.yaw == b.yaw
    assert a.hero.position.x == b.hero.position.x && a.hero.position.z == b.hero.position.z
    for i: u64 in 0..8 {
        assert a.enemies[i].position.x == b.enemies[i].position.x
        assert a.enemies[i].position.z == b.enemies[i].position.z
        assert a.enemies[i].hp == b.enemies[i].hp && a.enemies[i].time == b.enemies[i].time
    }
}

fn close(a: f64, b: f64) -> bool { std.f64.abs(a - b) < 0.000001 }

test "movement follows the camera and faces its direction" {
    for quarter: u64 in 0..4 {
        for k: u64 in 0..4 {
            let g = arena.Game.new()
            assert g.yaw == 0.0 && g.status == 0 && g.kills == 0 && g.hero.hp == 100.0
            g.yaw = quarter.to_f64() * std.f64.HALF_PI
            let x = g.hero.position.x
            let z = g.hero.position.z
            let keys: [u32; 4] = [1, 2, 4, 8]
            let fx: [f64; 4] = [0.0, 0.0, -1.0, 1.0]
            let fz: [f64; 4] = [-1.0, 1.0, 0.0, 0.0]
            for _ in 0..15 { g.step(FRAME, keys[k]) }
            let s = std.f64.sin(g.yaw)
            let c = std.f64.cos(g.yaw)
            let ex = fx[k] * c - fz[k] * s
            let ez = fx[k] * s + fz[k] * c
            assert close(g.hero.position.x - x, ex * 1.3) && close(g.hero.position.z - z, ez * 1.3)
            assert g.hero.clip == 1
            assert close(std.f64.sin(g.hero.yaw), ex) && close(std.f64.cos(g.hero.yaw), ez)
        }
    }
    let g = arena.Game.new()
    g.step(0.1, 128)
    assert g.yaw > 0.2
    g.step(0.1, 64)
    assert close(g.yaw, 0.0)
}

test "a keyboard player wins and can restart" {
    let g = arena.Game.new()
    let frames: u64 = 0
    while g.status == 0 && frames < 7200 {
        let keys = player(g)
        g.step(FRAME, keys)
        inspect(g)
        frames += 1
    }
    assert g.status == 1 && g.kills == 8 && g.hero.hp > 0.0
    for _ in 0..60 { g.step(FRAME, 16) }
    assert g.status == 1 && g.hero.clip == 0
    g.step(FRAME, 32)
    same(g, arena.Game.new())
    for _ in 0..30 { g.step(FRAME, 33) }
    assert g.hero.position.z < 6.0
    g.step(FRAME, 1)
    g.step(FRAME, 32)
    same(g, arena.Game.new())
}

test "the blind chase wins the seeded fight at any frame rate" {
    let rates: [f64; 6] = [1.0 / 30.0, 1.0 / 60.0, 1.0 / 90.0, 1.0 / 144.0, 0.0275, 0.0105]
    for i: u64 in 0..6 {
        let g = arena.Game.new()
        let frames: u64 = 0
        while g.status == 0 && frames < 7200 {
            g.step(rates[i], 1 | 16)
            frames += 1
        }
        assert g.status == 1 && g.kills == 8 && g.hero.hp == 100.0
    }
}

test "an idle player loses after fair warning and can restart" {
    let g = arena.Game.new()
    let frames: u64 = 0
    let hp: f64 = 100.0
    let raised: [u64; 8] = [0, 0, 0, 0, 0, 0, 0, 0]
    while g.status == 0 && frames < 7200 {
        g.step(FRAME, 0)
        inspect(g)
        let warned = false
        let swinging: u64 = 0
        for i: u64 in 0..8 {
            if g.enemies[i].clip == 2 {
                swinging += 1
                raised[i] += 1
                if raised[i] >= 40 { warned = true }
            } else { raised[i] = 0 }
        }
        assert swinging <= 2
        if g.hero.hp < hp {
            assert warned && g.hero.hurt > 0.3
            hp = g.hero.hp
        }
        frames += 1
    }
    assert g.status == 2 && g.hero.hp == 0.0 && g.kills == 0
    assert frames > 600
    for _ in 0..120 { g.step(FRAME, 24) }
    let x = g.hero.position.x
    for _ in 0..60 { g.step(FRAME, 24) }
    assert g.status == 2 && close(g.hero.position.x, x) && g.hero.clip == 0
    g.step(FRAME, 32)
    same(g, arena.Game.new())
}

test "standing still and mashing attack costs health" {
    let g = arena.Game.new()
    let frames: u64 = 0
    while g.status == 0 && frames < 7200 {
        g.step(FRAME, 16)
        inspect(g)
        frames += 1
    }
    assert g.status != 0 && g.hero.hp < 80.0
}

test "a hit lands at the strike pose, staggers and knocks back" {
    let g = arena.Game.new()
    g.hero.position.set(0.0, 0.0, -2.8)
    g.step(FRAME, 16)
    assert g.hero.clip == 2
    while g.enemies[0].hp == 100.0 && g.hero.time < 0.6 { g.step(FRAME, 0) }
    assert g.enemies[0].hp == 66.0 && g.enemies[0].hurt > 0.2
    assert g.hero.time >= 0.25 && g.hero.time < 0.29
    let z = g.enemies[0].position.z
    for _ in 0..20 { g.step(FRAME, 0) }
    assert g.enemies[0].position.z < z - 0.5 && g.enemies[0].hp == 66.0
}

test "the swing hits the enemy the Raycaster returned, and a miss hits nobody" {
    let g = arena.Game.new()
    g.hero.position.set(0.0, 0.0, -2.8)
    g.advance(FRAME, 16, -1)
    assert g.hero.clip == 2
    let due = false
    while g.enemies[0].hp == 100.0 && g.hero.time < 0.6 {
        due = g.strikeDue(FRAME)
        let landed = g.advance(FRAME, 0, if due { 0 } else { -1 })
        assert due == landed
    }
    assert due && g.enemies[0].hp == 66.0 && g.hero.time >= 0.25 && g.hero.time < 0.29
    // A ray that misses leaves the enemy standing.
    let m = arena.Game.new()
    m.hero.position.set(0.0, 0.0, -2.8)
    m.advance(FRAME, 16, -1)
    let landed: u64 = 0
    let missed = false
    for _ in 0..40 {
        if m.advance(FRAME, 0, -1) { landed += 1 }
        missed = missed || m.strikeDue(FRAME)
    }
    assert missed && landed == 1 && m.enemies[0].hp == 100.0 && m.hero.time < 0.6
    // A target outside the reach is refused, as the range of the old rules is kept.
    let far = arena.Game.new()
    far.advance(FRAME, 16, 7)
    for _ in 0..40 { far.advance(FRAME, 0, 7) }
    assert far.enemies[7].hp == 100.0 && far.kills == 0
}

test "the ray mode keeps the rules of the keyboard fight" {
    let a = arena.Game.new()
    let b = arena.Game.new()
    for _ in 0..1800 {
        let keys = player(a)
        let due = a.strikeDue(FRAME)
        let target: i32 = -1
        if due {
            let best = 99.0
            for i: u64 in 0..8 {
                let e = a.enemies[i]
                if e.hp <= 0.0 { continue }
                let dx = e.position.x - a.hero.position.x
                let dz = e.position.z - a.hero.position.z
                let d = std.f64.hypot(dx, dz)
                let s = std.f64.sin(a.hero.yaw)
                let c = std.f64.cos(a.hero.yaw)
                if d < best && d <= 2.5 && dx * s + dz * c >= 0.3 * d {
                    best = d
                    target = i.to_i32()
                }
            }
        }
        a.advance(FRAME, keys, target)
        b.step(FRAME, keys)
    }
    same(a, b)
}

test "a short tap during a swing queues one more swing" {
    let g = arena.Game.new()
    let swings: u64 = 0
    let last: f64 = 1.0
    for i: u64 in 0..90 {
        let keys: u32 = 0
        if i == 0 || i == 22 { keys = 16 }
        g.step(FRAME, keys)
        if g.hero.clip == 2 && g.hero.time < last { swings += 1 }
        last = if g.hero.clip == 2 { g.hero.time } else { 1.0 }
    }
    assert swings == 2
}

test "replay is exact, and frame splitting does not change it" {
    let a = arena.Game.new()
    let b = arena.Game.new()
    let c = arena.Game.new()
    for _ in 0..1800 {
        let keys = player(a)
        a.step(FRAME, keys)
        b.step(FRAME, keys)
        c.step(FRAME / 2.0, keys)
        c.step(FRAME / 2.0, keys)
    }
    same(a, b)
    same(a, c)
}

test "bad and long frame times stay safe" {
    let g = arena.Game.new()
    g.step(0.0, 1)
    g.step(-1.0, 1)
    g.step(std.f64.NAN, 1)
    same(g, arena.Game.new())
    g.step(std.f64.INFINITY, 1)
    inspect(g)
    assert g.hero.position.z > 5.0
}

test "random keys keep every body apart and inside" {
    let seed: u32 = 188
    let g = arena.Game.new()
    let keys: u32 = 0
    for i: u64 in 0..36000 {
        if i % 12 == 0 {
            seed = seed.wrapping_mul(1664525).wrapping_add(1013904223)
            keys = (seed >> 20) & 223
        }
        if g.status != 0 { keys = 32 }
        g.step(FRAME, keys)
        inspect(g)
    }
}
`

mkdirSync(join(root,'.tools'), {recursive:true})
const work = mkdtempSync(join(root,'.tools/game-'))
try {
  cpSync(join(root,'src'), join(work,'src'), {recursive:true})
  cpSync(join(root,'vendor'), join(work,'vendor'), {recursive:true})
  cpSync(join(root,'.tools/blood-c28f09053cb2fdabfd3bd6ee6aa8222ad3614309/std'), join(work,'std'), {recursive:true})
  cpSync(join(root,'tools/runtime/state.blood'), join(work,'std/threeblood.blood'))
  mkdirSync(join(work,'arena'))
  mkdirSync(join(work,'check'))
  cpSync(join(root,'examples/arena/game.blood'), join(work,'arena/game.blood'))
  writeFileSync(join(work,'workspace.blood'), 'Workspace { members: ["std", "src", "arena", "check", "vendor/**"] }\n')
  writeFileSync(join(work,'arena/package.blood'),
    'Package { name: "arena", src: ".", deps: [Dep { name: "threeblood", caps: [] }], caps: [] }\n')
  writeFileSync(join(work,'check/package.blood'),
    'Package { name: "arena-test", src: ".", entry: "arena_test.root", deps: [Dep { name: "arena", caps: [] }, Dep { name: "threeblood", caps: [] }], caps: [], ffi: Ffi { symbols: ["play"] } }\n')
  writeFileSync(join(work,'check/main.blood'), driver + `
pub fn root() {}

@export("play")
pub fn play(frames: u32) -> f64 {
    let g = arena.Game.new()
    for _ in 0..frames { g.step(FRAME, player(g)) }
    g.kills.to_f64() * 1000.0 + g.hero.hp
}
`)
  const run = (...args) => execFileSync(blood, args, {cwd:work, stdio:'inherit'})
  run('test', 'check', '--show-output')
  run('build','arena_test.root','--release','--emit','cdylib','--target','wasm32-unknown-unknown','-o','game.wasm')
  const {instance:{exports:e}} = await WebAssembly.instantiate(readFileSync(join(work,'game.wasm')))
  e.__wasm_call_ctors()
  const score = e.play(3000)
  assert(score > 8000 && score <= 8100, 'Wasm fight: ' + score)
  const start = performance.now()
  e.play(36000)
  console.log('Wasm fight won, ' + (score - 8000) + ' hp left, ' +
    ((performance.now() - start) / 36).toFixed(2) + ' µs per frame')
} finally {
  if (process.env.KEEP) console.log(work)
  else rmSync(work, {recursive:true, force:true})
}
