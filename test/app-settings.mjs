// Build games with app settings, and read the values from the program and the packages.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { encodePng } from './png.mjs'

const root = resolve(import.meta.dirname, '..')
const app = {
  name: 'Jãm "Sky" & <Sea> \\ North Ca$h', id: 'org.threeblood.first', version: '2.3.4',
  build: 42, company: 'Studio "A" & <B>', icon: 'art/game icon.png',
}
const defaults = { name: 'ThreeBlood', id: 'org.threeblood.app', version: '1.0', build: 1, company: '' }

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { cwd: root, encoding: 'utf8', ...options })
  if (result.error) throw result.error
  return result
}

function call(command, args, options) {
  const result = run(command, args, options)
  assert.equal(result.status, 0, result.stdout + result.stderr)
  return result.stdout.trim()
}

function fixture(source, folder, variant) {
  const settings = variant === 'default' ? defaults : { ...app, ...(variant === 'two' ? { id: 'org.threeblood.second' } : {}) }
  cpSync(join(root, 'examples', source), folder, { recursive: true })
  if (variant !== 'default') {
    mkdirSync(join(folder, 'art'))
    const size = 180
    encodePng(join(folder, settings.icon), { width: size, height: size, rgba: Buffer.alloc(size * size * 4, 170) })
    // Use JSON Unicode escapes as well as UTF-8 from the source file.
    writeFileSync(join(folder, 'threeblood.json'), JSON.stringify({ app: settings }).replace('ã', '\\u00e3'))
  }
  if (source === 'cube') {
    const path = join(folder, 'main.blood')
    const checks = Object.keys(defaults).map(key => `    assert three.AppSettings.${key}() == ${JSON.stringify(settings[key]).replaceAll('$', () => '$$')}\n`).join('')
    const entry = 'pub fn start(width: f64, height: f64) -> App {\n'
    const original = readFileSync(path, 'utf8')
    assert(original.includes(entry))
    writeFileSync(path, original.replace(entry, () => entry + checks))
  }
  return settings
}

function plist(folder, variant) {
  const path = join(folder, 'threeblood-host.app', 'Info.plist')
  const settings = variant === 'default' ? defaults : app
  const read = key => call('plutil', ['-extract', key, 'raw', '-o', '-', path])
  for (const [key, value] of Object.entries({
    CFBundleName: settings.name, CFBundleIdentifier: settings.id,
    CFBundleShortVersionString: settings.version, CFBundleVersion: String(settings.build),
  })) {
    assert.equal(read(key), value)
    console.log(`${key}=${value}`)
  }
  if (variant !== 'default') {
    const icon = read('CFBundleIconFiles.0')
    assert(existsSync(join(folder, 'threeblood-host.app', icon)))
    console.log(`CFBundleIconFiles.0=${icon}`)
  }
}

function badging(folder, settings, debug) {
  const sdk = process.env.ANDROID_HOME ?? join(process.env.HOME, 'Android/Sdk')
  const result = call(join(sdk, 'build-tools/36.0.0/aapt2'), ['dump', 'badging', join(folder, 'threeblood.apk')])
  const lines = result.split('\n')
  const field = prefix => lines.find(line => line.startsWith(prefix))
  const pkg = field('package:')
  for (const [key, value] of Object.entries({ name: settings.id, versionName: settings.version, versionCode: settings.build })) {
    assert(pkg.includes(`${key}='${value}'`), pkg)
  }
  // aapt2 prints this line for both a literal label and a string resource.
  const [, label, icon] = field('application:').match(/^application: label='(.*)' icon='(.*)'$/)
  assert.equal(label, JSON.stringify(settings.name).slice(1, -1))
  assert.match(field('launchable-activity:'), /name='org\.threeblood\.app\.GameActivity'/)
  if (settings.icon) assert.match(icon, /^res\/drawable[^/]*\/app_icon\.png$/)
  else assert.equal(icon, '')
  assert.equal(Boolean(field('application-debuggable')), debug)
  console.log(lines.filter(line => /^(package:|application:|application-debuggable)/.test(line)).join('\n'))
}

async function verify(mode) {
  const folder = mkdtempSync(join(tmpdir(), 'threeblood-app-settings-'))
  try {
    if (mode !== 'android') {
      const invalid = join(folder, 'invalid')
      mkdirSync(invalid)
      writeFileSync(join(invalid, 'bad.png'), 'This is not a PNG.')
      const pack = join(call('tools/acl/build', ['pack']), 'pack')
      for (const [key, value] of [
        ['id', 'one'], ['id', 'org.bad-id'], ['version', '1.beta'], ['build', 0], ['build', 1.5],
        ['icon', '../icon.png'], ['icon', 'bad.png'], ['icon', 'missing.png'], ['unknown', 'x'],
      ]) {
        writeFileSync(join(invalid, 'threeblood.json'), JSON.stringify({ app: { [key]: value } }))
        const result = run(pack, [invalid])
        assert.equal(result.status, 1, result.stderr)
        assert(result.stderr.includes('app.' + key), result.stderr)
        console.log(result.stderr.trim())
      }
    }
    if (mode === 'validation') return
    const game = join(folder, 'game'), plain = join(folder, 'default')
    fixture('cube', game, 'one')
    fixture('cube', plain, 'default')
    const engine = join(folder, 'engine')
    mkdirSync(join(engine, 'tools/lower'), { recursive: true })
    writeFileSync(join(engine, 'tools/workspace'), `#!/bin/sh
set -eu
"${root}/tools/workspace" "$@"
echo "$3" > "$1/engine-target"
`, { mode: 0o755 })
    // An engine can also call the clip packer from its own build script.
    writeFileSync(join(engine, 'tools/lower/build'), `#!/bin/sh
set -eu
target=$(cat "$1/engine-target")
"${root}/tools/acl/link" "$1" "$1/tools/entry" "$target"
touch "${engine}/built-$target"
exec "${root}/tools/lower/build" "$@"
`, { mode: 0o755 })
    if (mode !== 'runtime') {
      const key = join(folder, 'release.key'), password = 'test-only'
      call('keytool', ['-genkeypair', '-keystore', key, '-storepass', password, '-alias', 'release', '-dname', 'CN=app settings test', '-keyalg', 'RSA', '-validity', '1'])
      for (const [name, source, settings] of [['debug', game, app], ['release', game, app], ['plain', plain, defaults]]) {
        const out = join(folder, name), env = { ...process.env }
        delete env.ANDROID_KEY
        delete env.ANDROID_KEY_PASSWORD
        if (name === 'release') Object.assign(env, { ANDROID_KEY: key, ANDROID_KEY_PASSWORD: password, ENGINE: engine })
        call('tools/native/build', [source, out, 'android-arm64'], { env })
        badging(out, settings, name !== 'release')
      }
      assert(existsSync(join(engine, 'built-android-arm64')))
    }
    if (mode !== 'android') {
      for (const [name, source, extra] of [['plain', plain, {}], ['direct', game, {}], ['engine', game, { ENGINE: engine }]]) {
        const out = join(folder, 'native-' + name), web = join(folder, 'web-' + name)
        const env = { ...process.env, ...extra }
        call('tools/native/build', [source, out], { env })
        const image = join(out, 'frame.png')
        call(join(out, 'threeblood-host'), [], { env: { ...env, STRESS_CPU_ADAPTER: '1', STRESS_MODE: 'capture', STRESS_FRAMES: '1', STRESS_OUT: image } })
        assert(existsSync(image))
        console.log(`Linux ${name}: settings checks passed and a frame was saved`)
        mkdirSync(web)
        call(join(root, 'tools/web/build'), [source], { cwd: web, env })
        const { instance } = await WebAssembly.instantiate(readFileSync(join(web, 'dist/app.wasm')))
        const exports = instance.exports
        const handle = exports.start(640, 360, 0, 1)
        assert(handle)
        exports.dispose(handle)
        console.log(`Web ${name}: settings checks passed at startup`)
      }
      assert(existsSync(join(engine, 'built-linux-x64')))
      assert(existsSync(join(engine, 'built-wasm')))
    }
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

const [mode, source, out, variant] = process.argv.slice(2)
if (mode === 'prepare') fixture(source, resolve(out), variant)
else if (mode === 'plist') plist(source, out)
else {
  assert([undefined, 'android', 'runtime', 'validation'].includes(mode), 'use android, runtime, validation or no argument')
  await verify(mode)
}
