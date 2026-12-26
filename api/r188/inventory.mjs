import ts from 'typescript'
import { readdirSync, mkdirSync, writeFileSync } from 'node:fs'

const arena = [
  /^(Vector[234]|Matrix[34]|Quaternion|Euler|Box3|Sphere|Color|Object3D|Group|Layers|Scene|Camera|PerspectiveCamera|OrthographicCamera|EventDispatcher|Frustum)$/,
  /^(WebGPURenderer|Mesh|InstancedMesh|BoxGeometry|BufferGeometry|BufferAttribute|MeshStandardMaterial|MeshBasicMaterial|Material|Texture|DirectionalLight|AmbientLight|Light|RenderTarget)$/,
  /^(GLTFLoader|LoadingManager|FileLoader|SkinnedMesh|Skeleton|Bone|AnimationMixer|AnimationAction|AnimationClip|Raycaster|Ray)$/
]

function classify(specifier, name) {
  if (/^WebGL|^GLSL|^Shader(Chunk|Lib|Material)$/.test(name) || specifier.includes('/webgl/'))
    return ['WebGL-only', 'host constraint', '006']
  const stage = arena.findIndex(pattern => pattern.test(name))
  const nodes = specifier === 'three/tsl' || specifier.includes('/nodes/') || name.endsWith('Node')
  return [stage >= 0 ? 'arena' : 'later', 'missing', stage >= 0 ? '00' + (stage + 2) : nodes ? '005' : '006']
}

// Executed independently against Node and Chromium builds.
export function surface(modules = window.modules) {
  const paths = []
  for (const [index, module] of modules.entries()) {
    for (const [name, value] of Object.entries(module)) {
      const prefix = ['three','three/webgpu','three/tsl'][index] + ':' + name
      paths.push(prefix)
      if (typeof value !== 'function') continue
      for (let proto = value.prototype; proto && proto !== Object.prototype; proto = Object.getPrototypeOf(proto)) {
        for (const key of Object.getOwnPropertyNames(proto)) {
          const d = Object.getOwnPropertyDescriptor(proto,key)
          const kind = d.get || d.set ? 'accessor' : typeof d.value
          paths.push(prefix + '.' + key + ':' + kind + ':' + proto.constructor?.name)
        }
      }
      for (const key of Object.getOwnPropertyNames(value).filter(k => !["length","name","prototype","caller","arguments"].includes(k))) paths.push(prefix + '.' + key + ':static')
    }
    for (const name of ['Scene','Mesh','Vector3','PerspectiveCamera','BoxGeometry','MeshStandardMaterial']) {
      if (!module[name]) continue
      for (const key of Object.getOwnPropertyNames(new module[name]()))
        paths.push(['three','three/webgpu'][index] + ':' + name + '.' + key + ':instance')
    }
  }
  return paths.sort()
}

export function inventory(paths) {
  const rows = new Set()
  function record(specifier, name, member, behavior) {
    const [scope, status, owner] = classify(specifier,name)
    const fixture = [specifier,name,member,behavior].join(':')
    rows.add(JSON.stringify({specifier,name,member,behavior,scope,status,owner,fixture}))
  }
  for (const path of paths) {
    const [specifier,symbol,...kind] = path.split(':')
    const [name,...member] = symbol.split('.')
    record(specifier,name,member.join('.'),kind.join(':') || 'export')
  }
  const root = 'node_modules/three/'
  const files = ['src','examples/jsm'].flatMap(dir =>
    readdirSync(root + dir,{recursive:true,withFileTypes:true}).filter(f => f.isFile())
      .map(f => (f.parentPath + '/' + f.name).slice(root.length)))
  const program = ts.createProgram(files.filter(f => f.endsWith('.js')).map(f => root + f),
    {allowJs:true, noEmit:true, skipLibCheck:true, target:ts.ScriptTarget.ESNext})
  const checker = program.getTypeChecker()
  for (const file of files) {
    const aliases = ['three/' + file]
    if (file.startsWith('examples/jsm/')) aliases.push('three/addons/' + file.slice(13))
    if (file === 'examples/jsm/Addons.js') aliases.push('three/addons')
    const source = program.getSourceFile(root + file)
    for (const alias of aliases) {
      record(alias,'','',source ? 'module' : 'asset')
      if (!source?.symbol) continue
      for (const entry of checker.getExportsOfModule(source.symbol)) {
        const symbol = entry.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(entry) : entry
        record(alias,entry.name,'','export')
        for (const decl of symbol.declarations ?? []) {
          for (const item of [decl,...(decl.members ?? [])]) {
            const tags = ts.getJSDocTags(item).map(t => t.tagName.text)
            if (tags.includes('private') || ts.isPrivateIdentifier(item.name ?? item)) continue
            const key = item === decl ? '' : item.name?.getText() ?? 'constructor'
            record(alias,entry.name,key,[ts.SyntaxKind[item.kind],...tags].join('/'))
          }
        }
      }
    }
    const types = 'node_modules/@types/three/' + file.replace(/\.js$/,'.d.ts')
    if (!file.endsWith('.js') || !ts.sys.fileExists(types)) continue
    const declarations = ts.createSourceFile(types,ts.sys.readFile(types),ts.ScriptTarget.Latest,true)
    for (const item of declarations.statements) {
      if (!item.name) continue
      for (const member of item.members ?? [item]) {
        if (!member.parameters) continue
        const signature = member.getText().replace(/\s+/g,' ')
        for (const alias of aliases) record(alias,item.name.text,member.name?.getText() ?? 'constructor','type-only ' + signature)
      }
    }
  }
  mkdirSync('dist',{recursive:true})
  writeFileSync('dist/r188.jsonl',[...rows].sort().join('\n')+'\n')
  return rows.size
}
