// Test-only exact accepted frame; selection/hover events share the latest
// observation slot and must not be mistaken for an invalid Canvas frame.
function currentNativeHistoryFrame({history,latest,prior,version,session}){
  const state=history.filter(row=>row.type==='numericActivationHostState').at(-1)?.state
  const scope=state?.scope
  if(!state?.active||!state.enabled||!scope||scope.session!==session||scope.revision!==version||scope.generation<prior.generation)return
  const observed=latest?.type==='rendered'&&latest.generation===scope.generation?latest:
    history.filter(row=>row.type==='rendered'&&row.generation===scope.generation).at(-1)
  if(!observed||observed.diagnostic||JSON.stringify(observed.geometry)!==JSON.stringify(prior.geometry))return
  return {render:observed,scope}
}
module.exports={currentNativeHistoryFrame}

// Small fixture oracles are independent of renderer/Worker snapshots.
// Include generated segment endpoint rows and complete drawing order.
const point=(name,x,y)=>({kind:'point',path:name.split('.'),point:{x,y}})
const segment=(name,x1,y1,x2,y2)=>[
  {kind:'segment',path:name.split('.'),start:{x:x1,y:y1},end:{x:x2,y:y2}},
  point(name+'.start',x1,y1),point(name+'.end',x2,y2)
]
const createHistoryGeometry=created=>[
  point('anchor',-40,-30),point('edge',80,80),point('P1',0,0),
  ...created.map(({name,x,y})=>point(name,x,y))
]
const dragHistoryGeometry=(x,y)=>[
  point('hand.tip',x,y),...segment('hand.line',0,0,x,y),point('a.marker',10,10),point('b.marker',10,10)
]
const importedHistoryGeometry=()=>[
  point('a',13,20),point('b',10,24),point('c',13,20),point('d',13,20),
  point('e',13,20),point('f',13,20),point('other',11,22),point('twin',10,20)
]
const conversionHistoryGeometry=()=>[
  point('a',13,25),point('b',13,18),point('c',13,20),point('d',10,24),
  point('e',6,20),point('f',14,20),point('visibleOrigin',20,26),point('twinOrigin',20,26),
  point('absolute',20,30),point('second',30,30),point('computed',36,12),
  ...segment('probeEdge',10,20,36,20)
]
const foreignHistoryGeometry=(x,y)=>[point('tip',x,y),...segment('guide',-30,-20,30,-20)]
Object.assign(module.exports,{createHistoryGeometry,dragHistoryGeometry,importedHistoryGeometry,conversionHistoryGeometry,foreignHistoryGeometry})

// Fixed prospective regions for the rapid-create fixture. The Layer panel
// is legitimately movable; choose only from actual inner+outer physical
// hits before dispatching any input. Never retry a dispatched pointer.
function nativeHistoryCreateCandidates(width,height){
  const regions=[[[.34,.66],[.25,.60],[.27,.72]],[[.48,.48],[.48,.62],[.42,.78]],[[.64,.58],[.74,.64],[.70,.76]]]
  return regions.map(region=>region.map(([x,y])=>({x:Math.round(width*x),y:Math.round(height*y)})))
}
function chooseNativeHistoryCreateSamples(regions,inner,outer){
  const selected=[]
  let index=0
  for(const region of regions){
    const eligible=[]
    for(const p of region){
      const hit=inner[index],outerHit=outer[index++]
      if(hit?.canvas&&outerHit?.webview&&JSON.stringify(hit.p)===JSON.stringify(p))eligible.push(p)
    }
    const point=eligible.find(p=>selected.every(other=>Math.hypot(p.x-other.x,p.y-other.y)>=60))
    if(!point)return undefined
    selected.push(point)
  }
  return selected
}
Object.assign(module.exports,{nativeHistoryCreateCandidates,chooseNativeHistoryCreateSamples})
