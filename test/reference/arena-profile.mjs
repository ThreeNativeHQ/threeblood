// Installed by Playwright before the SDK starts. No profiler code in the build.
export function timestamps(){
  const request=GPUAdapter.prototype.requestDevice
  GPUAdapter.prototype.requestDevice=async function(options){
    if(this.info.isFallbackAdapter || !this.features.has('timestamp-query'))
      throw Error('Hardware timestamp queries required')
    const device=await request.call(this,{...options,requiredFeatures:[...(options?.requiredFeatures??[]),'timestamp-query']})
    const stats=window.profile={vendor:this.info.vendor,arch:this.info.architecture,
      buffers:0,uploads:0,draws:0,submits:0,dispatches:0}
    const queue=device.queue
    const queries=Array.from({length:3},()=>device.createQuerySet({type:'timestamp',count:800}))
    let frame=-120,slot=0
    const wrap=(obj,key,run)=>{
      const original=obj[key]
      obj[key]=function(...args){run(...args);return original.apply(this,args)}
    }
    wrap(device,'createBuffer',desc=>stats.buffers+=desc.size)
    wrap(queue,'writeBuffer',(_,offset,data,start,size)=>stats.uploads+=(size??data.length)* (data.BYTES_PER_ELEMENT??1))
    for(const name of ['draw','drawIndexed'])wrap(GPURenderPassEncoder.prototype,name,()=>stats.draws++)
    wrap(GPUComputePassEncoder.prototype,'dispatchWorkgroups',()=>stats.dispatches++)
    wrap(GPUCommandEncoder.prototype,'beginRenderPass',desc=>{
      if(frame<0)return
      const index=frame%200*4+slot
      desc.timestampWrites={querySet:queries[Math.floor(frame/200)],beginningOfPassWriteIndex:index,endOfPassWriteIndex:index+1}
      slot+=2
    })
    wrap(queue,'submit',()=>{stats.submits++;frame++;slot=0})
    window.drain=()=>queue.onSubmittedWorkDone()
    window.readTimes=async()=>{
      // Four timestamps per frame, 200 frames per query set.
      const size=600*4*8
      const dst=device.createBuffer({size,usage:GPUBufferUsage.QUERY_RESOLVE|GPUBufferUsage.COPY_SRC})
      const read=device.createBuffer({size,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ})
      const enc=device.createCommandEncoder()
      queries.forEach((set,i)=>enc.resolveQuerySet(set,0,800,dst,i*800*8))
      enc.copyBufferToBuffer(dst,0,read,0,size)
      queue.submit([enc.finish()])
      await read.mapAsync(GPUMapMode.READ)
      const data=new BigUint64Array(read.getMappedRange())
      const times=Array.from({length:600},(_,i)=>{
        const t=data.subarray(i*4,i*4+4)
        if(!t[0] || t.at(-1)<=t[0])throw Error('Invalid GPU timestamps')
        return [Number(t.at(-1)-t[0])/1e6,Number(t[1]-t[0])/1e6,Number(t[3]-t[2])/1e6]
      })
      read.unmap()
      for(const item of [...queries,dst,read])item.destroy()
      return times
    }
    return device
  }
}

export async function measureArena(){
  if(!window.tick)throw Error(document.querySelector("#notice").textContent)
  const cpu=[],done=[]
  let warm
  for(let i=-120;i<600;i++){
    const keys=window.state?window.player():0
    ;['KeyW','KeyS','KeyA','KeyD','Space'].forEach((code,j)=>{
      if((keys^window.held)&(1<<j))
        dispatchEvent(new KeyboardEvent(keys&(1<<j)?'keydown':'keyup',{code}))
    })
    window.held=keys
    if(!i)warm={...window.profile}
    const a=performance.now()
    window.tick((i+120)*1000/60)
    const b=performance.now()
    if(window.framesRun!==i+121 || document.querySelector('h1').textContent==='Arena unavailable')
      throw Error(document.querySelector('#notice').textContent)
    await window.drain()
    if(i>=0){cpu.push(b-a);done.push(performance.now()-a)}
  }
  const stats={...window.profile}
  for(const key of ['uploads','draws','submits','dispatches'])stats[key]=(stats[key]-warm[key])/600
  if(stats.buffers!==warm.buffers || stats.uploads!==6016 || stats.draws!==5 || stats.submits!==1 ||
    stats.dispatches!==0)throw Error(JSON.stringify(stats))
  const times=await window.readTimes()
  const result={stats,state:[...window.state.slice(24,28)]}
  if(result.state.join()!=='0,5,100,1')throw Error('Replay diverged: '+result.state)
  const names=['cpu','completion','total','shadow','color']
  for(const [i,name] of names.entries()){
    const values=(i===0?cpu:i===1?done:times.map(row=>row[i-2])).sort((a,b)=>a-b)
    result[name]=[values[299],values[569]]
  }
  return result
}
