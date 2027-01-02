// Actual renderer bitmap witness only; no evaluation, source messages or
// focus changes. Sampling is correctness evidence, not latency measurement.
import assert from 'node:assert/strict'
export async function beginNativeSourceVisual(canvas,render,shapePath,statuses=['Updating Canvas…']){
  const shape=render.geometry.find(g=>g.path.join('.')===shapePath)
  assert(shape&&(shape.kind==='point'||shape.kind==='segment'),'exact independent probe shape')
  await canvas.waitFor({state:'visible',timeout:5000})
  return canvas.evaluate((el,{viewport,size,shape,statuses,viewName})=>{
    if(!(el instanceof HTMLCanvasElement))throw Error('Missing actual Canvas')
    const view=el.ownerDocument.defaultView,ctx=el.getContext('2d')
    if(!view||!ctx||el.clientWidth!==size.width||el.clientHeight!==size.height)throw Error('Wrong actual Canvas dimensions')
    const scale=el.width/el.clientWidth
    const point=shape.kind==='point'?shape.point:{x:(shape.start.x+shape.end.x)/2,y:(shape.start.y+shape.end.y)/2}
    const x=Math.round((size.width/2+viewport.panX+point.x*viewport.zoom)*scale),y=Math.round((size.height/2+viewport.panY-point.y*viewport.zoom)*scale)
    const radius=Math.max(2,Math.round((shape.kind==='point'?6:2)*scale)),gap=Math.max(radius+2,Math.round((shape.kind==='point'?18:8)*scale))
    const dx=shape.kind==='segment'?shape.end.x-shape.start.x:0,dy=shape.kind==='segment'?shape.end.y-shape.start.y:0,n=Math.hypot(dx,dy)
    const gx=shape.kind==='point'?gap:Math.round(dy*gap/n),gy=shape.kind==='point'?0:Math.round(dx*gap/n)
    if(!Number.isFinite(gx)||!Number.isFinite(gy)||x-radius-Math.abs(gx)<0||x+radius+Math.abs(gx)>=el.width||y-radius-Math.abs(gy)<0||y+radius+Math.abs(gy)>=el.height)throw Error('Independent probe outside actual bitmap')
    const brightness=(x,y)=>Math.max(...Array.from(ctx.getImageData(x-radius,y-radius,2*radius+1,2*radius+1).data).filter((_,i)=>i%4!==3))
    const sample=()=>({status:el.ownerDocument.querySelector('header [role=status]')?.textContent,line:brightness(x,y),background:Math.max(brightness(x-gx,y-gy),brightness(x+gx,y+gy))})
    const baseline=sample()
    if(baseline.status!==viewName||baseline.line<=baseline.background)throw Error('Current accepted Canvas baseline not established: '+JSON.stringify({baseline,viewName}))
    const rows=[];let tick
    const record=()=>{const frame=sample();if(statuses.includes(frame.status))rows.push(frame);tick=view.requestAnimationFrame(record)}
    tick=view.requestAnimationFrame(record)
    view.__nuiStepVisualCount=()=>rows.length
    view.__nuiStepVisualStop=()=>{view.cancelAnimationFrame(tick);delete view.__nuiStepVisualStop;delete view.__nuiStepVisualCount;return {baseline,rows}}
    return baseline
  },{viewport:render.viewport,size:render.size,shape,statuses,viewName:render.viewName})
}
export async function finishNativeSourceVisual(canvas){
  return canvas.evaluate(async el=>{
    const view=el.ownerDocument.defaultView,end=performance.now()+5000
    while(view.__nuiStepVisualCount()===0&&performance.now()<end)await new Promise(resolve=>view.requestAnimationFrame(resolve))
    return view.__nuiStepVisualStop()
  })
}
export function assertNativeSourceVisual(evidence){
  assert(evidence.rows.length>0,'actual pending Canvas frames must be observed')
  // Grid/antialias pixels may remain above the adjacent background even
  // with no shape. Require the measured peak at the unchanged geometric
  // probe to stay on the shape side of the midpoint between the accepted
  // peak and adjacent background, in that same fixed viewport. Small
  // theme/focus raster changes are not disappearance.
  assert(evidence.baseline.status&&!evidence.baseline.status.endsWith('…')&&evidence.baseline.status!=='Canvas unavailable','current accepted baseline required, not an earlier pending/terminal frame')
  const acceptedContrast=evidence.baseline.line-evidence.baseline.background
  assert(acceptedContrast>0&&evidence.rows.every(row=>2*(row.line-row.background)>acceptedContrast),'independent shape vanished during native Source update')
}
