// Independent closed fixture: canonical coordinates and analytic placements,
// not the shared physical owner. Both actual WASM Worker and legacy native
// document must satisfy this same oracle.
import assert from 'node:assert/strict'

export const layoutSource=`import {definePart,point,offset,segment,bezier,arc,polyline,join} from '@nuinuicad/sdk'
export const Selected=definePart({draw:()=>{
  const originTwin=point(2,3),a=offset(originTwin,5,3),b=point(17,6),c=point(17,16)
  const origin=point(2,3),line=segment(a,b),same=segment(a,b)
  const curve=bezier(a,b,{startAngle:90,startLength:2,endAngle:180,endLength:3})
  const sweep=arc(point(12,10),4,15,105,'counterclockwise')
  const open=polyline([a,b,c],false),tail=segment(b,c),joined=join([line,tail],false)
  const cutting={line,same,alias:line,curve,sweep,open,joined}
  const cold=segment(point(1/0,0),b),notDrawn=segment(a,c)
  return {drawing:{cutting,cold},refs:{cutting,origin,notDrawn}}
}})`

export const legacyLayoutSource=[
  'nui 1',
  'point Origin = coordinate(x: 2, y: 3)',
  'namespace Pattern {',
  '  line Main = segment(start: (7, 6), end: (17, 6))',
  '  line Same = segment(start: (7, 6), end: (17, 6))',
  '  curve Curve = bezier(start: (7, 6), end: (17, 6), startAngle: 90, startLength: 2, endAngle: 180, endLength: 3)',
  '  arc Sweep = arc(center: (12, 10), radius: 4, start: 15, end: 105, direction: @counterclockwise)',
  '  line Open = polyline(points: [(7, 6), (17, 6), (17, 16)], closed: false)',
  '  line Tail = segment(start: (17, 6), end: (17, 16))',
  '  line Joined = join(paths: [Main, Tail], closed: false)',
  '}',
  'group SelectedSet = [Pattern::Main, Pattern::Same, Pattern::Curve, Pattern::Sweep, Pattern::Open, Pattern::Joined]',
  'layout L {',
  '  place SelectedSet(origin: Origin, at: (40, 226), scale: 2, angle: 90, mirror: both)',
  '  place SelectedSet(origin: Origin, at: (400, 30), scale: 1, angle: 0, mirror: true)',
  '}',
  'svg S(layout: L, layers: [default], margin: 4)'
].join('\n')

const stroke={widthMm:25.4/96,style:'solid',colorHex:'#31322f'}
type XY=readonly [number,number]
const a=[7,6] as const,b=[17,6] as const,c=[17,16] as const
function side(which:0|1|2){
  // 90° Y-up scale-two rotation around (2,3) for the first two
  // sides; the last side uses a distinct translation, reflected at scale 1.
  const at=([x,y]:XY)=>which===2?{x:400-(x-2),y:30+(y-3)}:{x:40-2*(y-3),y:226+(which===0?2:-2)*(x-2)}
  const line=(p:XY,q:XY)=>({kind:'line',start:at(p),end:at(q)})
  return [
    {...line(a,b),name:'line',stroke},{...line(a,b),name:'same',stroke},
    {kind:'bezier',start:at(a),control1:at([7,8]),control2:at([20,6]),end:at(b),name:'curve',stroke},
    {kind:'arc',center:at([12,10]),radius:which===2?4:8,startAngleDeg:[105,255,165][which],sweepAngleDeg:which===0?90:-90,name:'sweep',stroke},
    {kind:'polyline',segments:[line(a,b),line(b,c)],closed:false,name:'open',stroke},
    {kind:'joinedPath',segments:[line(a,b),line(b,c)],name:'joined',stroke}
  ]
}
const legacyNames:Readonly<Record<string,string>>={Main:'line',Same:'same',Curve:'curve',Sweep:'sweep',Open:'open',Joined:'joined'}
const publicNames:Readonly<Record<string,string>>={
  'cutting.line':'line','cutting.same':'same','cutting.curve':'curve','cutting.sweep':'sweep','cutting.open':'open','cutting.joined':'joined',
  'cutting.outline.line':'line','cutting.outline.same':'same','cutting.curves.curve':'curve','cutting.curves.sweep':'sweep',
  'cutting.paths.open':'open','cutting.paths.joined':'joined'
}
function near(actual:unknown,expected:unknown,path:string){
  if(typeof expected==='number'){
    assert.ok(typeof actual==='number'&&Math.abs(actual-expected)<1e-9,`${path}: ${actual} != ${expected}`)
  }else if(Array.isArray(expected)){
    assert.ok(Array.isArray(actual),path);assert.equal(actual.length,expected.length,path)
    expected.forEach((v,i)=>near(actual[i],v,path+'['+i+']'))
  }else if(expected&&typeof expected==='object'){
    assert.ok(actual&&typeof actual==='object',path)
    const a=actual as Record<string,unknown>,e=expected as Record<string,unknown>
    assert.deepEqual(Object.keys(a).filter(k=>k!=='elementId').sort(),Object.keys(e).sort(),path)
    for(const key of Object.keys(e))near(key==='name'&&typeof a[key]==='string'?(legacyNames[a[key]]??publicNames[a[key]]??a[key]):a[key],e[key],path+'.'+key)
  }else assert.equal(actual,expected,path)
}
export function assertLayoutPhysicalOracle(placements:readonly {drawables:readonly unknown[]}[],physical:{svg?:unknown;renderedBounds:unknown;bounds:unknown}){
  assert.equal(placements.length,2)
  near(placements[0]?.drawables,[...side(0),...side(1)],'first placement')
  near(placements[1]?.drawables,side(2),'second placement')
  // Extreme x from polyline end (14) and reflected line start (395).
  // Extreme y from reflected line start (33) and the Bezier x extremum:
  // x(t)=7+39t²-29t³, derivative zero at t=26/29.
  const t=26/29,curveX=7+39*t*t-29*t*t*t,maxY=226+2*(curveX-2),half=stroke.widthMm/2
  const bounds=(margin:number)=>({minX:14-half-margin,minY:33-half-margin,maxX:395+half+margin,maxY:maxY+half+margin,
    width:381+stroke.widthMm+2*margin,height:maxY-33+stroke.widthMm+2*margin})
  near(physical.renderedBounds,bounds(0),'stroke bounds')
  near(physical.bounds,bounds(4),'SVG bounds')
  const {width,height}=bounds(4)
  near(physical.svg,{widthMm:width,heightMm:height,viewBox:{x:0,y:0,width,height}},'physical SVG')
}

// Independent fixed four-format roster. Geometry bounds, not stroke bounds,
// determine rows/columns; warning uses rendered bounds. No shared page solver.
export const printCases=[
  {paper:'a4',orientation:'portrait',width:210,height:297,columns:3,rows:1},
  {paper:'a4',orientation:'landscape',width:297,height:210,columns:2,rows:2},
  {paper:'a3',orientation:'portrait',width:297,height:420,columns:2,rows:1},
  {paper:'a3',orientation:'landscape',width:420,height:297,columns:1,rows:1}
] as const
export function assertPrintPhysicalOracle(placements:readonly {drawables:readonly unknown[]}[],physical:{renderedBounds:unknown;bounds:unknown;print:unknown},settings:typeof printCases[number],
  pages:readonly {index:number;column:number;row:number;origin:unknown;guides:readonly {positionMm:number;label?:{text:string}}[]}[]){
  assert.equal(placements.length,2)
  near(placements[0]?.drawables,[...side(0),...side(1)],'first print placement')
  near(placements[1]?.drawables,side(2),'second print placement')
  const t=26/29,maxY=226+2*(7+39*t*t-29*t*t*t-2),half=stroke.widthMm/2
  const bounds={minX:14-half,minY:33-half,maxX:395+half,maxY:maxY+half,width:381+stroke.widthMm,height:maxY-33+stroke.widthMm}
  near(physical.renderedBounds,bounds,'print stroke bounds')
  near(physical.bounds,bounds,'print bounds')
  const strideXmm=settings.width-20,strideYmm=settings.height-20
  const plan=physical.print as {paper:string;orientation:string;paperWidthMm:number;paperHeightMm:number;overlapMm:number;warning:unknown;grid?:{columns:number;rows:number;strideXmm:number;strideYmm:number;pageCount:number};columns?:number;rows?:number;strideXmm?:number;strideYmm?:number}
  assert.equal(plan.paper,settings.paper);assert.equal(plan.orientation,settings.orientation)
  assert.equal(plan.paperWidthMm,settings.width);assert.equal(plan.paperHeightMm,settings.height);assert.equal(plan.overlapMm,10)
  assert.equal(plan.warning,null)
  const grid=plan.grid??plan
  assert.deepEqual([grid.columns,grid.rows,grid.strideXmm,grid.strideYmm],[settings.columns,settings.rows,strideXmm,strideYmm])
  assert.equal(pages.length,settings.columns*settings.rows)
  for(const [i,page] of pages.entries()){
    const row=Math.floor(i/settings.columns),column=i%settings.columns
    assert.deepEqual([page.index,page.column,page.row,page.origin],[i,column,row,{x:column*strideXmm-10,y:row*strideYmm-10}])
    assert.deepEqual(page.guides.map(g=>g.positionMm),[10,settings.width-10,10,settings.height-10])
    const vertical=row*(settings.columns-1)+column
    // The closed oracle never needs more than the first three letters.
    assert.deepEqual(page.guides.map(g=>g.label?.text),[
      column>0?String(vertical):undefined,column<settings.columns-1?String(vertical+1):undefined,
      row>0?'ABC'[(row-1)*settings.columns+column]:undefined,row<settings.rows-1?'ABC'[row*settings.columns+column]:undefined
    ])
  }
}
