import {timestamps,measureArena} from './reference/arena-profile.mjs'
import {browser} from './reference/browser.mjs'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,rmSync,mkdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {resolve} from 'node:path'

const cwd=mkdtempSync(tmpdir()+'/arena-')
const {CAPTURE,FRAMES}=process.env
for(const path of [CAPTURE,FRAMES]) if(path) mkdirSync(path,{recursive:true})
try {
  execFileSync(resolve('tools/web/build'),[resolve('examples/arena')],{cwd,stdio:'inherit'})
  await browser(cwd+'/dist',async page=>{
    await page.waitForFunction(()=>window.tick || document.querySelector('#notice').textContent,null,{timeout:30000})
    if(process.env.PROFILE==='1'){
      console.log(JSON.stringify(await page.evaluate(measureArena)))
      return
    }
    const shot=async name=>{
      if(CAPTURE) await page.screenshot({path:CAPTURE+'/'+name+'.png'})
    }
    const advance=async (steps,input)=>page.evaluate(([steps,input])=>{
      if(!window.tick) throw Error(document.querySelector('#notice').textContent)
      for(let i=0;i<steps;i++){
        const keys=input??window.player()
        ;['KeyW','KeyS','KeyA','KeyD','Space','KeyR'].forEach((code,j)=>{
          if((keys^window.held)&(1<<j))
            dispatchEvent(new KeyboardEvent(keys&(1<<j)?'keydown':'keyup',{code}))
        })
        window.held=keys
        window.tick(window.framesRun*1000/60)
        if(document.querySelector('h1').textContent==='Arena unavailable')
          throw Error(document.querySelector('#notice').textContent)
        if(window.state[24]) break
      }
      return [...window.state.slice(24,28)]
    },[steps,input])
    assert.deepEqual(await advance(1,0),[0,0,100,0])
    await shot('spawn')
    let state
    for(let i=0;i<1200;i+=2){
      state=await advance(2)
      if(i===158) await shot('combat')
      if(FRAMES) await page.screenshot({path:FRAMES+'/'+String(i/2).padStart(4,'0')+'.jpg',quality:92})
      if(state[0]) break
    }
    console.log('End of fight',state)
    assert.deepEqual(state.slice(0,2),[1,8])
    await shot('victory')
    assert.deepEqual(await advance(1,32),[0,0,100,1])
    await shot('restart')
    await advance(1,0)
    for(let i=0;i<100;i++){
      state=await advance(15,0)
      if(state[0]) break
    }
    assert.equal(state[0],2)
    await shot('defeat')
    assert.deepEqual(await advance(1,32),[0,0,100,1])
    await page.keyboard.down("w")
    await page.keyboard.down("ArrowUp")
    await advance(1,0)
    await page.keyboard.up("ArrowUp")
    await advance(1,0)
    assert.equal(await page.evaluate(()=>window.mask),1)
    await page.keyboard.up("w")
    await page.evaluate(()=>{window.failFrame=true})
    await assert.rejects(advance(1,0),/Invalid frame/)
    await page.evaluate(()=>dispatchEvent(new PageTransitionEvent("pagehide")))
    assert.equal(await page.evaluate(()=>window.disposals),1)
    console.log('Victory, defeat and both restarts passed at 1920x1080',await page.evaluate(()=>window.framesRun))
  },async page=>{
    if(process.env.PROFILE==='1') await page.addInitScript(timestamps)
    await page.setViewportSize({width:1920,height:1080})
    await page.addInitScript(()=>{
      const raf=requestAnimationFrame
      window.requestAnimationFrame=cb=>{
        if(cb.name!=='tick') return raf(cb)
        window.tick=cb
        return 1
      }
      window.framesRun=0
      const instantiate=WebAssembly.instantiate
      WebAssembly.instantiate=async(...args)=>{
        const instance=await instantiate(...args)
        const e=instance.exports
        if(!e?.frame) return instance
        window.disposals=0
        return {exports:{...e,dispose(ptr){window.disposals++; e.dispose(ptr)},frame(...a){
          window.mask=a[2]
          if(window.failFrame) return 0
          const size=e.frame(...a)
          window.state=new Float32Array(e.memory.buffer,a[4],size)
          window.framesRun++
          return size
        }}}
      }
      // Use only the visible fighters to choose keys. The game receives ordinary keyboard events.
      window.player=()=>{
        const f=window.state
        let near=Infinity,x,z,ax=0,az=0,danger=false
        for(let p=192;p<1504;p+=164){
          if(f[p+16]<=0) continue
          const dx=f[p+12]-f[40],dz=f[p+14]-f[42],d=Math.hypot(dx,dz)
          if(d<near){near=d;x=dx/d;z=dz/d}
          if(f[p+18]===2 && f[p+19]<.25 && d<2.6){
            danger=true
            ax-=dx/d
            az-=dz/d
          }
        }
        if(danger && (f[46]!==2 || f[47]>.25)){
          ax-=f[40]*.06
          az-=f[42]*.06
          const n=Math.max(.001,Math.hypot(ax,az))
          x=ax/n
          z=az/n
        } else if(near<3) return 16
        return (z<-.38?1:z>.38?2:0)|(x<-.38?4:x>.38?8:0)
      }
    })
  })
} finally {rmSync(cwd,{recursive:true,force:true})}
