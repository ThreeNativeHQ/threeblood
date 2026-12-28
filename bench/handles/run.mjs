// Handles over packed columns against r188 Object3D. Run: node bench/handles/run.mjs
import {execFileSync} from 'node:child_process'
import {readFileSync,mkdirSync} from 'node:fs'
import {Object3D} from 'three'
mkdirSync('dist',{recursive:true})
execFileSync('tools/runtime/build',['bench/handles','probe.root','dist/handle-store.wasm'],{stdio:'inherit'})
const mod=new WebAssembly.Module(readFileSync('dist/handle-store.wasm'))
console.log('imports',WebAssembly.Module.imports(mod).length)
const e=new WebAssembly.Instance(mod).exports; e.__wasm_call_ctors()
const N=10000
const med=a=>a.sort((x,y)=>x-y)[a.length>>1]
for(const depth of [2,64]) for(const stride of [1,100,0]){
  const nodes=Array.from({length:N},(_,i)=>{const n=new Object3D();n.position.set(0,i,1);return n})
  for(let i=1;i<N;i++) if(i%depth) nodes[i-1].add(nodes[i])
  const g=e.init(BigInt(N),BigInt(depth))
  const js=f=>{if(stride)for(let i=0;i<N;i+=stride)nodes[i].position.x=f;for(let i=0;i<N;i+=depth)nodes[i].updateMatrixWorld(false)}
  const bl=f=>e.step(g,BigInt(N),BigInt(stride),f)
  js(3);bl(3)
  const w=new Float64Array(e.memory.buffer,Number(g)+2129920,N*16)
  let worst=0;for(let i=0;i<N;i++)for(let k=0;k<16;k++)worst=Math.max(worst,Math.abs(w[i*16+k]-nodes[i].matrixWorld.elements[k]))
  const time=f=>{const t=[];for(let i=-120;i<600;i++){const s=performance.now();f(i+200);if(i>=0)t.push(performance.now()-s)}return med(t)}
  const r=[],a=[],b=[]
  for(let k=0;k<7;k++){let x,y;if(k%2){x=time(js);y=time(bl)}else{y=time(bl);x=time(js)}a.push(x);b.push(y);r.push(x/y)}
  console.log(`depth ${depth} stride ${stride}: r188 ${(med(a)*1000).toFixed(1)}us blood ${(med(b)*1000).toFixed(1)}us ratio ${med(r).toFixed(2)} max err ${worst}`)
}
