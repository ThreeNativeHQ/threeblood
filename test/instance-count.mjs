// InstancedMesh uploads only the drawn instances: a count that grows back must still show the last matrices.
import {browser} from './reference/browser.mjs'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,rmSync,cpSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'

const cwd=mkdtempSync(join(tmpdir(),'threeblood-count-'))
try {
  cpSync('test/instance-count',join(cwd,'app'),{recursive:true})
  execFileSync(resolve('tools/web/build'),['app'],{cwd,stdio:'inherit'})
  await browser(cwd,async root=>{
    const shot=async steps=>{
      const page=await root.context().browser().newPage({viewport:{width:640,height:360}})
      await page.addInitScript(()=>{
        const raf=window.requestAnimationFrame.bind(window)
        window.requestAnimationFrame=cb=>{if(cb.name==='tick'){window.draw=cb;return 1}return raf(cb)}
      })
      await page.goto(root.url()+'dist/index.html')
      await page.waitForFunction(()=>window.draw||document.querySelector('p')?.textContent)
      for(const step of steps){
        await page.evaluate(t=>window.draw(t),step)
        await page.waitForTimeout(200)
      }
      const image=await page.locator('canvas').screenshot()
      await page.close()
      return image
    }
    // Step 3 alone never uploads new matrices, so compare with the four boxes drawn at the place of step 2.
    assert((await shot([1,2,3])).equals(await shot([2.5])), 'the grown count shows old matrices')
    assert((await shot([2.5,4])).equals(await shot([1])), 'DynamicDrawUsage without needsUpdate shows old matrices')
    assert(!(await shot([1])).equals(await shot([2.5])), 'the pictures do not differ by place')
  })
} finally {rmSync(cwd,{recursive:true,force:true})}
