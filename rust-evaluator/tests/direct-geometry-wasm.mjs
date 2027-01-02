import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const binary = await readFile(process.env.NUI_GEOMETRY_WASM);
const module = await WebAssembly.compile(binary);
const cases = JSON.parse(await readFile(new URL('./direct-geometry-cases.json', import.meta.url), 'utf8')).cases;
const encoder = new TextEncoder();
const decoder = new TextDecoder();
async function host() {
  const instance = await WebAssembly.instantiate(module, {});
  const e = instance.exports;
  function raw(text) {
    const bytes = encoder.encode(text);
    const ptr = e.nui_geometry_prepare(bytes.length);
    assert.notEqual(ptr, 0);
    new Uint8Array(e.memory.buffer, ptr, bytes.length).set(bytes);
    const reply = e.nui_geometry_run();
    const len = e.nui_geometry_result_len();
    const value = JSON.parse(decoder.decode(new Uint8Array(e.memory.buffer,reply,len)));
    e.nui_geometry_reset();
    assert.equal(e.nui_geometry_result_len(),0);
    return value;
  }
  return {e,raw,call:geometry=>raw(JSON.stringify({version:1,geometry}))};
}
function close(a,b) {
  if (Array.isArray(b)) {
    assert.equal(a.length,b.length);
    b.forEach((v,i)=>close(a[i],v));
  } else if (typeof b==='number') {
    assert.ok(Number.isFinite(a)&&Math.abs(a-b)<1e-9, `${a} != ${b}`);
  } else assert.equal(a,b);
}
const xy=p=>[p.x,p.y];

test('real wasm: independent geometry controls and no imports',async()=>{
  assert.deepEqual(WebAssembly.Module.imports(module),[]);
  const h=await host();
  for (const {op,input,expect} of cases) {
    const result=h.call({op,...input});
    assert.equal(result.ok,true,JSON.stringify(result));
    const g=result.geometry;
    if (expect.point) close(g.point,expect.point);
    if (expect.length!==undefined) close(g.length,expect.length);
    if (expect.start) close(g.start,expect.start);
    if (expect.end) close(g.end,expect.end);
    if (expect.directionAvailable===false) { assert.equal(g.startAngle,null);assert.equal(g.endAngle,null); }
    if (expect.controls) {
      close(g.start,input.start);close(g.end,input.end);close(g.joins,input.intermediates.map(k=>k.point));
      assert.equal(g.segments.length,expect.controls.length);
      g.segments.forEach((s,i)=>{
        close(xy(s.control1),expect.controls[i][0]);close(xy(s.control2),expect.controls[i][1]);
        if(expect.anchors){close(xy(s.start),expect.anchors[i]);close(xy(s.end),expect.anchors[i+1]);}
      });
    }
  }
});
test('real wasm: directed arcs, three circle points, public measurement and invalid recovery',async()=>{
  const h=await host()
  for(const [startAngle,endAngle,radius,direction,sweep,length,start,end] of [
    [0,90,10,'counterclockwise',90,5*Math.PI,90,0],
    [0,90,10,'clockwise',-270,15*Math.PI,270,180],
    [0,0,10,'clockwise',0,0,null,null],
    [0,360,10,'counterclockwise',360,20*Math.PI,90,270],
    [0,360,10,'clockwise',-360,20*Math.PI,270,90],
    [0,90,1e-10,'counterclockwise',90,Math.PI/2*1e-10,null,null]
  ]){
    const r=h.call({op:'arc',center:[0,0],radius,startAngle,endAngle,direction})
    assert.equal(r.ok,true,JSON.stringify(r));const g=r.geometry
    assert.equal(g.path.kind,'arcLine');close(g.path.sweepAngleDeg,sweep);close(g.path.length,length)
    if(start===null)assert.equal(g.startAngleDeg,null);else close(g.startAngleDeg,start)
    if(end===null)assert.equal(g.endAngleDeg,null);else close(g.endAngleDeg,end)
    assert.equal(g.direction,direction)
  }
  const huge=h.call({op:'arc',center:[0,0],radius:10,startAngle:1e308,endAngle:1e308,direction:'counterclockwise'})
  assert.equal(huge.ok,true);assert.equal(huge.geometry.path.startAngleDeg,1e308)
  assert.equal(huge.geometry.presentationStartAngleDeg,huge.geometry.startRadiusAngleDeg)
  const radians=huge.geometry.presentationStartAngleDeg*(Math.PI/180)
  close(xy(huge.geometry.path.start),[10*Math.cos(radians),10*Math.sin(radians)])
  const through=h.call({op:'through',point1:[10,0],point2:[0,-10],point3:[-10,0],startAngle:0,endAngle:90})
  assert.equal(through.ok,true);close(through.geometry.path.length,5*Math.PI);close(xy(through.geometry.path.end),[0,10])
  for(const input of [{op:'arc',center:[0,0],radius:0,startAngle:0,endAngle:90,direction:'clockwise'},
    {op:'arc',center:[1e308,0],radius:1e308,startAngle:0,endAngle:90,direction:'counterclockwise'},
    {op:'arc',center:[0,0],radius:100,startAngle:1e16,endAngle:1e16+90,direction:'counterclockwise'},
    {op:'arc',center:[0,0],radius:100,startAngle:1e20,endAngle:1e20+16384,direction:'counterclockwise'},
    {op:'arc',center:[1e16,1e16],radius:1,startAngle:0,endAngle:90,direction:'counterclockwise'},
    {op:'arc',center:[0,0],radius:10,startAngle:0,endAngle:90,direction:'invalid'},
    {op:'through',point1:[0,0],point2:[1,0],point3:[2,0],startAngle:0,endAngle:90}]){
    assert.equal(h.call(input).ok,false)
    assert.equal(h.call({op:'arc',center:[0,0],radius:10,startAngle:0,endAngle:90,direction:'counterclockwise'}).ok,true)
  }
});
test('invalid input, ownership, independent instances, memory reuse',async()=>{
  const a=await host(),b=await host();
  const valid={op:'point',x:1,y:2};
  close(a.call(valid).geometry.point,[1,2]);
  close(b.call({op:'point',x:9,y:8}).geometry.point,[9,8]);
  for (const malformed of [
    '[1,{"op":"point","x":1,"y":2}]',
    '{"version":1,"geometry":["point",1,2]}',
    '{"version":1,"geometry":{"op":"bezier","start":[0,0],"startAngle":0,"startLength":1,"intermediates":[[[1,2],0,1,1]],"end":[3,4],"endAngle":0,"endLength":1}}',
    '{"version":1,"version":1,"geometry":{"op":"point","x":1,"y":2}}',
    '{"version":1,"geometry":{"op":"point","x":1,"x":2,"y":2}}',
    '{"version":1,"geometry":{"op":"point","x":1}}',
    '{"version":1,"geometry":{"op":"point","x":1e999,"y":2}}',
    '{"version":1,"geometry":{"op":"offset","from":[1e308,0],"dx":1e308,"dy":0}}',
    '{"version":1,"geometry":{"op":"bezier","start":[0,0],"startAngle":0,"startLength":1,"intermediates":[{}],"end":[1,1],"endAngle":0,"endLength":1}}',
    JSON.stringify({version:1,geometry:{...valid,x:Infinity}}),
    JSON.stringify({version:9,geometry:valid}),
  ]) {
    const failed=a.raw(malformed);
    assert.equal(failed.ok,false);assert.equal(failed.geometry,undefined);assert.ok(failed.error.length>0);
    close(a.call({op:'point',x:3,y:4}).geometry.point,[3,4]);
    close(b.call(valid).geometry.point,[1,2]);
  }
  assert.equal(a.e.nui_geometry_prepare(2**21),0);
  let ptr=a.e.nui_geometry_run();
  assert.equal(JSON.parse(decoder.decode(new Uint8Array(a.e.memory.buffer,ptr,a.e.nui_geometry_result_len()))).ok,false);
  a.e.nui_geometry_reset();
  const large={op:'bezier',start:[0,0],startAngle:0,startLength:1,
    intermediates:Array.from({length:1000},(_,i)=>({point:[i+1,0],angle:0,incoming:1,outgoing:1})),
    end:[1001,0],endAngle:0,endLength:1};
  // Force real memory growth after prepare and before writing to exercise
  // view invalidation at the ABI, independently of allocator page reuse.
  const bytes=encoder.encode(JSON.stringify({version:1,geometry:valid}));
  const request=a.e.nui_geometry_prepare(bytes.length);
  const oldView=a.e.memory.buffer;
  a.e.memory.grow(1);
  assert.notEqual(a.e.memory.buffer,oldView);
  new Uint8Array(a.e.memory.buffer,request,bytes.length).set(bytes);
  const grownReply=a.e.nui_geometry_run();
  close(JSON.parse(decoder.decode(new Uint8Array(a.e.memory.buffer,grownReply,a.e.nui_geometry_result_len()))).geometry.point,[1,2]);
  a.e.nui_geometry_reset();
  const first=a.call(large);assert.equal(first.ok,true);
  assert.equal(first.geometry.segments.length,1001);close(first.geometry.length,1001);
  const high=a.e.memory.buffer.byteLength;
  for (let i=0;i<12;i++){assert.deepEqual(a.call(large),first);close(a.call(valid).geometry.point,[1,2]);}
  assert.equal(a.e.memory.buffer.byteLength,high,'allocation must be reused after reset');
  assert.equal(a.e.nui_geometry_result_len(),0);
  close(b.call(valid).geometry.point,[1,2]);
});

test('real wasm: polyline uses exact ordered segments, closure and failure recovery',async()=>{
  const h=await host();
  const points=[[0,0],[3,0],[3,4]];
  for(const [closed,length,count,angle] of [[false,7,2,270],[true,12,3,Math.atan2(4,3)*180/Math.PI]]){
    const r=h.call({op:'polyline',points,closed});assert.equal(r.ok,true,JSON.stringify(r));
    const p=r.geometry.path;assert.equal(p.kind,'polyline');assert.equal(p.closed,closed);assert.equal(p.length,length);assert.equal(p.segments.length,count);
    close(xy(p.start),points[0]);close(xy(p.end),closed?points[0]:points[2]);close(p.startTangentAngleDeg,0);close(p.endTangentAngleDeg,angle);
  }
  const repeated=h.call({op:'polyline',points:[[0,0],[0,0],[0,0]],closed:true});assert.equal(repeated.ok,true);assert.equal(repeated.geometry.path.length,0);assert.equal(repeated.geometry.path.startTangentAngleDeg,null);
  const nearClosed=h.call({op:'polyline',points:[[0,0],[3,0],[5e-10,0]],closed:true});assert.equal(nearClosed.ok,true);assert.equal(nearClosed.geometry.path.segments.length,2);close(xy(nearClosed.geometry.path.end),[0,0]);
  const boundary=h.call({op:'polyline',points:[[0,0],[3,4],[9.998955814026944e-10,1.4450823207274258e-11]],closed:true});assert.equal(boundary.ok,true);assert.equal(boundary.geometry.path.segments.length,2);
  for(const invalid of [{points:[[0,0]],closed:false},{points:[[0,0],[3,4]],closed:true},{points:[[-1e308,0],[1e308,0]],closed:false},{points:[[0,0],null],closed:false}])assert.equal(h.call({op:'polyline',...invalid}).ok,false);
  assert.equal(h.call({op:'polyline',points,closed:true}).ok,true);
});

test('real wasm exact decimal wire preserves JS binary64',async()=>{
  const h=await host()
  for(const x of [-958924274.6631385,989358246623.3817,-999990206550703.5,-961397491879556800000,Number.MIN_VALUE,-Number.MIN_VALUE,Number.MAX_VALUE,-Number.MAX_VALUE,-0]){
    const r=h.call({op:'point',x:Object.is(x,-0)?'-0':x.toString(),y:'0'})
    assert.equal(r.ok,true,JSON.stringify(r));assert.equal(r.geometry.point[0],x)
  }
  for(const x of ['NaN','inf','1e999','', ' 1'])assert.equal(h.call({op:'point',x,y:'0'}).ok,false)
  assert.equal(h.call({op:'point',x:'2',y:'3'}).ok,true)
})

test('real wasm: reverse exact canonical paths and reject invalid carriers',async()=>{
  const h=await host()
  const exact=(geometry)=>h.raw(JSON.stringify({version:1,geometry},(_key,v)=>typeof v==='number'?(Object.is(v,-0)?'-0':String(v)):v).replace('"version":"1"','"version":1'))
  const result=(geometry)=>{const r=exact(geometry);assert.equal(r.ok,true,JSON.stringify(r));return r.geometry}
  for(const direction of ['clockwise','counterclockwise']){
    for(const [startAngle,endAngle] of [[0,90],[0,360],[0,0],[1e308,1e308]]){
      const a=result({op:'arc',center:[0,0],radius:10,startAngle,endAngle,direction})
      const b=result({op:'reverse',path:a.path,direction})
      assert.deepEqual(b.path.start,a.path.end)
      assert.deepEqual(b.path.end,a.path.start)
      assert.equal(b.path.length,a.path.length)
      assert.ok(b.path.sweepAngleDeg===-a.path.sweepAngleDeg)
      assert.notEqual(b.direction,a.direction)
      const c=result({op:'reverse',path:b.path,direction:b.direction})
      assert.deepEqual(c.path.start,a.path.start)
      assert.deepEqual(c.path.end,a.path.end)
      assert.equal(c.path.length,a.path.length)
      assert.equal(c.direction,a.direction)
    }
  }
  for(const [points,closed] of [[[[0,0],[1e16,0],[1e16,1],[1e16,2]],false],[[[0,0],[3,4],[1e-10,0]],true]]){
    const a=result({op:'polyline',points,closed}).path
    const b=result({op:'reverse',path:a}).path
    assert.equal(b.length,a.length)
    assert.deepEqual(b.segments,a.segments.slice().reverse().map(s=>({...s,start:s.end,end:s.start})))
    assert.equal(b.closed,closed)
    const c=result({op:'reverse',path:b}).path
    assert.deepEqual(c.segments,a.segments)
    assert.equal(c.length,a.length)
    assert.equal(exact({op:'reverse',path:{...a,length:a.length+10}}).ok,false)
  }
  const quarter=result({op:'arc',center:[0,0],radius:10,startAngle:0,endAngle:90,direction:'counterclockwise'}).path
  assert.equal(exact({op:'reverse',path:{...quarter,end:{x:100,y:0}},direction:'counterclockwise'}).ok,false)
  assert.equal(exact({op:'reverse',path:{...quarter,end:{x:-10,y:0}},direction:'counterclockwise'}).ok,false)
  const curve=result({op:'bezier',start:[0,0],startAngle:0,startLength:0,intermediates:[],end:[10,10],endAngle:0,endLength:0})
  assert.equal(exact({op:'reverse',path:{kind:'bezierCurve',segments:curve.segments,length:0}}).ok,false)
  const reversedCurve=result({op:'reverse',path:{kind:'bezierCurve',segments:curve.segments,length:curve.length}})
  assert.equal(reversedCurve.length,curve.length)
  const line={kind:'line',start:{x:0,y:0},end:{x:3,y:4},length:5,startAngleDeg:Math.atan2(4,3)*180/Math.PI,endAngleDeg:Math.atan2(-4,-3)*180/Math.PI}
  const reversed=result({op:'reverse',path:line})
  assert.deepEqual(reversed.start,[3,4]);assert.deepEqual(reversed.end,[0,0])
  assert.equal(reversed.length,5)
  assert.equal(exact({op:'reverse',path:{...line,length:4}}).ok,false)
  assert.equal(exact({op:'reverse',path:{...line,start:{x:'NaN',y:0}}}).ok,false)
  assert.equal(exact({op:'reverse',path:{kind:'polyline',start:{x:0,y:0},end:{x:8,y:0},length:2,closed:false,segments:[{start:{x:0,y:0},end:{x:1,y:0},length:1},{start:{x:7,y:0},end:{x:8,y:0},length:1}]}}).ok,false)
  assert.deepEqual(result({op:'point',x:3,y:4}).point,[3,4])
})

test('real wasm: ordered mixed join, exact endpoint continuity, closure and reverse',async()=>{
  const h=await host()
  const exact=(geometry)=>h.raw('{"version":1,"geometry":'+JSON.stringify(geometry,(_key,v)=>typeof v==='number'?(Object.is(v,-0)?'-0':String(v)):v)+'}')
  const result=(geometry)=>{const r=exact(geometry);assert.equal(r.ok,true,JSON.stringify(r));return r.geometry}
  const line=(start,end)=>{const g=result({op:'segment',start,end});return {kind:'line',start:{x:g.start[0],y:g.start[1]},end:{x:g.end[0],y:g.end[1]},length:g.length,startAngleDeg:g.startAngle,endAngleDeg:g.endAngle}}
  const first=line([-12,0],[0,0])
  const arc=result({op:'arc',center:[0,10],radius:10,startAngle:0,endAngle:270,direction:'clockwise'}).path
  const j=result({op:'join',paths:[first,arc],closed:false}).path
  assert.deepEqual(j.start,first.start);assert.deepEqual(j.end,arc.start)
  close(j.length,12+5*Math.PI)
  assert.deepEqual(j.segments[1].start,arc.end);assert.deepEqual(j.segments[1].end,arc.start)
  assert.equal(j.segments[1].sweepAngleDeg,90)
  const flippedFirst=line([0,0],[-12,0])
  assert.deepEqual(result({op:'join',paths:[flippedFirst,arc],closed:false}).path,j)
  const back=result({op:'reverse',path:j}).path
  assert.deepEqual(back.start,j.end);assert.deepEqual(back.end,j.start);assert.equal(back.length,j.length)
  assert.equal(back.segments[0].sweepAngleDeg,-90)
  assert.deepEqual(result({op:'reverse',path:back}).path,j)
  const nested=result({op:'join',paths:[j,line([10,10],[15,10])],closed:false}).path
  close(nested.length,j.length+5)
  assert.equal(nested.segments.length,3)
  const closed=result({op:'join',paths:[line([0,0],[3,0]),line([3,0],[3,4]),line([3,4],[0,0])],closed:true}).path
  assert.equal(closed.closed,true);assert.equal(closed.length,12)
  assert.equal(exact({op:'join',paths:[],closed:false}).ok,false)
  assert.equal(exact({op:'join',paths:[first,line([1,0],[2,0])],closed:false}).ok,false)
  assert.equal(exact({op:'join',paths:[first],closed:true}).ok,false)
  assert.equal(exact({op:'reverse',path:{...j,startTangentAngleDeg:333}}).ok,false)
  const forgedAngle={...j,segments:[j.segments[0],{...j.segments[1],startAngleDeg:0}]}
  assert.equal(exact({op:'join',paths:[forgedAngle],closed:false}).ok,false)
  assert.equal(exact({op:'reverse',path:{...j,length:0}}).ok,false)
  assert.equal(exact({op:'join',paths:[{...arc,end:{x:100,y:0}}],closed:false}).ok,false)
  // Native admitted actual endpoint, not angle-reconstructed 360-degree point.
  const unit=result({op:'arc',center:[0,0],radius:1,startAngle:270,endAngle:0,direction:'counterclockwise'}).path
  assert.equal(unit.end.y,0)
  for(const gap of [0.9999999999999999e-9,1e-9]){
    const joined=result({op:'join',paths:[unit,line([1,gap],[2,gap])],closed:false}).path
    assert.deepEqual(joined.segments[0].end,unit.end)
  }
  assert.equal(exact({op:'join',paths:[unit,line([1,1.0000000000000003e-9],[2,1.0000000000000003e-9])],closed:false}).ok,false)
  const near=result({op:'join',paths:[line([0,0],[3,0]),line([3,0],[0,5e-10])],closed:true}).path
  assert.equal(near.end.y,5e-10)
  assert.equal(near.segments.length,2)
  assert.equal(result({op:'reverse',path:near}).path.start.y,5e-10)
  assert.deepEqual(result({op:'point',x:3,y:4}).point,[3,4])
})

test('real wasm: onLine station, endpoint extension, path kinds and invalid recovery',async()=>{
  const h=await host()
  const exact=(geometry)=>h.raw('{"version":1,"geometry":'+JSON.stringify(geometry,(_key,v)=>typeof v==='number'?(Object.is(v,-0)?'-0':String(v)):v)+'}')
  const result=(geometry)=>{const r=exact(geometry);assert.equal(r.ok,true,JSON.stringify(r));return r.geometry}
  const line=(start,end)=>{const g=result({op:'segment',start,end});return {kind:'line',start:{x:g.start[0],y:g.start[1]},end:{x:g.end[0],y:g.end[1]},length:g.length,startAngleDeg:g.startAngle,endAngleDeg:g.endAngle}}
  const at=(path,value,kind='distance',from='start')=>result({op:'onLine',path,from,placement:{kind,value}}).point
  const edge=line([0,0],[10,0])
  for(const [d,first,last] of [[-2,-2,12],[0,0,10],[5,5,5],[10,10,0],[12,12,-2]]){
    close(at(edge,d),[first,0]);close(at(edge,d,'distance','end'),[last,0])
  }
  close(at(edge,1.2,'ratio'),[12,0])
  const arc=result({op:'arc',center:[0,0],radius:10,startAngle:270,endAngle:0,direction:'counterclockwise'}).path
  close(at(arc,.5,'ratio'),[5*Math.SQRT2,-5*Math.SQRT2])
  close(at(arc,1,'ratio'),xy(arc.end))
  const big=result({op:'arc',center:[0,0],radius:10,startAngle:1000000,endAngle:1000090,direction:'counterclockwise'}).path
  const mid=at(big,.5,'ratio')
  const expectedAngle=(1000000+45)%360*Math.PI/180
  close(mid,[10*Math.cos(expectedAngle),10*Math.sin(expectedAngle)])
  const second=result({op:'arc',center:[0,10],radius:10,startAngle:0,endAngle:270,direction:'clockwise'}).path
  const joined=result({op:'join',paths:[line([-12,0],[0,0]),second],closed:false}).path
  const expected=[5*Math.SQRT2,10-5*Math.SQRT2]
  close(at(joined,12+2.5*Math.PI),expected)
  close(at(joined,2.5*Math.PI,'distance','end'),expected)
  close(at(result({op:'reverse',path:joined}).path,2.5*Math.PI),expected)
  const curve=result({op:'bezier',start:[0,0],startAngle:0,startLength:3,intermediates:[],end:[10,0],endAngle:0,endLength:3})
  close(at({kind:'bezierCurve',segments:curve.segments,length:curve.length},.5,'ratio'),[5,0])
  const poly=result({op:'polyline',points:[[0,0],[3,0],[3,4]],closed:false}).path
  close(at(poly,.5,'ratio'),[3,.5])
  const nearClosed=result({op:'polyline',points:[[0,0],[3,0],[5e-10,0]],closed:true}).path
  assert.equal(at(nearClosed,1,'ratio')[0],5e-10)
  for(const invalid of [
    {op:'onLine',path:line([0,0],[0,0]),from:'start',placement:{kind:'distance',value:0}},
    {op:'onLine',path:edge,from:'wrong',placement:{kind:'distance',value:5}},
    {op:'onLine',path:edge,from:'start',placement:{kind:'ratio',value:1e308}},
    {op:'onLine',path:edge,from:'start',placement:{kind:'distance',value:5,ratio:1}},
    {op:'onLine',path:{...edge,length:1},from:'start',placement:{kind:'distance',value:5}}
  ])assert.equal(exact(invalid).ok,false,JSON.stringify(invalid))
  close(at(edge,3),[3,0])
})

test('real wasm: native distances, forward tangents, path stations and refusal',async()=>{
  const h=await host()
  const exact=(geometry)=>h.raw('{"version":1,"geometry":'+JSON.stringify(geometry,(_key,v)=>typeof v==='number'?(Object.is(v,-0)?'-0':String(v)):v)+'}')
  const result=geometry=>{const r=exact(geometry);assert.equal(r.ok,true,JSON.stringify(r));return r.geometry}
  const value=g=>result(g).value
  const line=(start,end)=>{const g=result({op:'segment',start,end});return {kind:'line',start:{x:g.start[0],y:g.start[1]},end:{x:g.end[0],y:g.end[1]},length:g.length,startAngleDeg:g.startAngle,endAngleDeg:g.endAngle}}
  close(value({op:'distance',point1:[0,0],point2:[3,4]}),5)
  for(const [p,a] of [[[1,0],0],[[0,1],90],[[-1,0],180],[[0,-1],270],[[0,0],0]])close(value({op:'angle',point1:[0,0],point2:p}),a)
  const edge=line([0,0],[10,0])
  close(value({op:'pathDistance',path:edge,point1:[8,0],point2:[2,0]}),6)
  close(value({op:'tangentAngle',path:edge,point:[4,0]}),0)
  const arc=result({op:'arc',center:[0,0],radius:10,startAngle:270,endAngle:0,direction:'counterclockwise'}).path
  const mid=[5*Math.SQRT2,-5*Math.SQRT2]
  close(value({op:'pathDistance',path:arc,point1:xy(arc.start),point2:mid}),2.5*Math.PI)
  close(value({op:'tangentAngle',path:arc,point:mid}),45)
  close(value({op:'tangentAngle',path:result({op:'reverse',path:arc,direction:'counterclockwise'}).path,point:mid}),225)
  const circle=result({op:'arc',center:[0,0],radius:10,startAngle:0,endAngle:360,direction:'counterclockwise'}).path
  close(value({op:'pathDistance',path:circle,point1:[10,0],point2:[0,-10]}),5*Math.PI)
  const cross=result({op:'polyline',points:[[-1,-1],[1,1],[-1,1],[1,-1]],closed:false}).path
  assert.match(exact({op:'pathDistance',path:cross,point1:[0,0],point2:[1,-1]}).error,/ambiguous-station-point1/)
  assert.match(exact({op:'pathDistance',path:edge,point1:[0,0],point2:[4,1]}).error,/off-source-point2/)
  assert.match(exact({op:'tangentAngle',path:edge,point:[4,1]}).error,/off-source/)
  for(const bad of [
    {op:'distance',point1:[-1e308,0],point2:[1e308,0]},
    {op:'distance',point1:[0,0],point2:[1,0],extra:0},
    {op:'angle',point1:[0,0],point2:['NaN',0]},
    {op:'tangentAngle',path:{...edge,length:9},point:[4,0]},
    {op:'tangentAngle',path:line([0,0],[0,0]),point:[0,0]}
  ])assert.equal(exact(bad).ok,false,JSON.stringify(bad))
  close(value({op:'distance',point1:[0,0],point2:[3,4]}),5)
})

test('real wasm: selected native intersection, ordered circular roots, extensions and failures',async()=>{
  const h=await host()
  const exact=geometry=>h.raw('{"version":1,"geometry":'+JSON.stringify(geometry,(_k,v)=>typeof v==='number'?String(v):v)+'}')
  const result=g=>{const r=exact(g);assert.equal(r.ok,true,JSON.stringify(r));return r.geometry}
  const line=(start,end)=>{const g=result({op:'segment',start,end});return {kind:'line',start:{x:g.start[0],y:g.start[1]},end:{x:g.end[0],y:g.end[1]},length:g.length,startAngleDeg:g.startAngle,endAngleDeg:g.endAngle}}
  const solve=(line1,line2,index=0,extensions=false)=>result({op:'intersection',line1,line2,index,extensions}).point
  const a=line([0,0],[10,0]), b=line([5,-5],[5,5]), far=line([15,-5],[15,5])
  close(solve(a,b),[5,0]);close(solve(a,far,0,true),[15,0])
  const circle=result({op:'arc',center:[0,0],radius:5,startAngle:0,endAngle:360,direction:'counterclockwise'}).path
  const reversed=result({op:'reverse',path:circle,direction:'counterclockwise'}).path
  const cut=line([-10,3],[10,3])
  close(solve(circle,cut,0),[4,3]);close(solve(circle,cut,1),[-4,3])
  close(solve(reversed,cut,0),[-4,3]);close(solve(reversed,cut,1),[4,3])
  close(solve(circle,line([-10,5],[10,5])),[0,5])
  const poly=result({op:'polyline',points:[[0,0],[5,5],[10,0]],closed:false}).path
  close(solve(poly,line([-2,2],[12,2]),0),[2,2]);close(solve(poly,line([-2,2],[12,2]),1),[8,2])
  for(const bad of [
    {line1:a,line2:far,index:0,extensions:false},
    {line1:a,line2:line([5,0],[15,0]),index:0,extensions:false},
    {line1:a,line2:b,index:-1,extensions:false},
    {line1:a,line2:b,index:.5,extensions:false},
    {line1:a,line2:b,index:1,extensions:false},
    {line1:a,line2:b,index:0,extensions:'false'},
    {line1:{...a,length:8},line2:b,index:0,extensions:false}
  ])assert.equal(exact({op:'intersection',...bad}).ok,false,JSON.stringify(bad))
  close(solve(a,b),[5,0])
})

test('real wasm: common tangent uses existing circle geometry and rejects invalid inputs',async()=>{
  const h=await host()
  const exact=geometry=>h.raw('{"version":1,"geometry":'+JSON.stringify(geometry,(_k,v)=>typeof v==='number'?String(v):v)+'}')
  const result=g=>{const r=exact(g);assert.equal(r.ok,true,JSON.stringify(r));return r.geometry}
  const arc=(center,radius)=>result({op:'arc',center,radius,startAngle:180,endAngle:270,direction:'clockwise'}).path
  const first=arc([0,0],5),second=arc([20,0],5)
  const solve=(kind,side)=>result({op:'commonTangent',first,second,kind,side})
  for(const [side,sign] of [['left',1],['right',-1]]){
    const outer=solve('external',side);close(outer.start,[0,5*sign]);close(outer.end,[20,5*sign]);close(outer.length,20)
    const inner=solve('internal',side);close(inner.start,[2.5,sign*2.5*Math.sqrt(3)]);close(inner.end,[17.5,-sign*2.5*Math.sqrt(3)]);close(inner.length,Math.sqrt(300))
  }
  for(const bad of [{second:first},{second:arc([0,0],4)},{second:arc([10,0],5),kind:'internal'},{second:arc([2,0],5),kind:'internal'},{first:{...first,radius:9}},{kind:'anything'},{side:'up'},{side:undefined}]){
    assert.equal(exact({op:'commonTangent',first,second,kind:'external',side:'left',...bad}).ok,false,JSON.stringify(bad))
  }
  close(solve('external','left').start,[0,5])
})

test('real wasm: tangent offset angle and cubic curvature side, failure and recovery',async()=>{
  const h=await host()
  const exact=geometry=>h.raw('{"version":1,"geometry":'+JSON.stringify(geometry,(_k,v)=>typeof v==='number'?String(v):v)+'}')
  const result=g=>{const r=exact(g);assert.equal(r.ok,true,JSON.stringify(r));return r.geometry}
  const line={kind:'line',start:{x:0,y:0},end:{x:10,y:0},length:10,startAngleDeg:0,endAngleDeg:0}
  const solve=(line,base,distance,mode)=>result({op:'tangentOffset',line,base,distance,mode}).point
  close(solve(line,[5,0],3,{kind:'angle',angle:90}),[5,3])
  close(solve(line,[5,0],-3,{kind:'angle',angle:90}),[5,-3])
  const shape=result({op:'bezier',start:[0,0],startAngle:90,startLength:10,intermediates:[],end:[10,0],endAngle:270,endLength:10})
  const curve={kind:'bezierCurve',length:shape.length,segments:shape.segments}
  const reversedGeometry=result({op:'reverse',path:curve})
  const reversed={kind:'bezierCurve',length:reversedGeometry.length,segments:reversedGeometry.segments}
  for(const path of [curve,reversed]){
    close(solve(path,[5,7.5],1,{kind:'curveSide',side:'convex'}),[5,8.5])
    close(solve(path,[5,7.5],1,{kind:'curveSide',side:'concave'}),[5,6.5])
    close(solve(path,[5,7.5],-1,{kind:'curveSide',side:'convex'}),[5,6.5])
  }
  for(const bad of [
    {line,base:[5,0],distance:0,mode:{kind:'curveSide',side:'convex'}},
    {line:curve,base:[5,9],distance:0,mode:{kind:'curveSide',side:'convex'}},
    {line,base:[5,1],distance:0,mode:{kind:'angle',angle:0}},
    {line,base:[5,0],distance:1,mode:{kind:'angle',angle:0,side:'convex'}},
    {line,base:[5,0],distance:1,mode:{kind:'curveSide',side:'outside'}},
    {line:{...line,length:9},base:[5,0],distance:1,mode:{kind:'angle',angle:0}}
  ])assert.equal(exact({op:'tangentOffset',...bad}).ok,false,JSON.stringify(bad))
  close(solve(line,[5,0],1,{kind:'angle',angle:0}),[6,0])
})

test('real wasm Bezier feature points: native cubic extrema, bulge, invalid indices and overflow',async()=>{
  const h=await host()
  const exact=geometry=>h.raw('{"version":1,"geometry":'+JSON.stringify(geometry,(_k,v)=>typeof v==='number'?String(v):v)+'}')
  const result=g=>{const r=exact(g);assert.equal(r.ok,true,JSON.stringify(r));return r.geometry}
  const curve=(size,a,b)=>{const c=result({op:'bezier',start:[0,0],startAngle:90,startLength:a,intermediates:[],end:[size,0],endAngle:270,endLength:b});return {kind:'bezierCurve',segments:c.segments,length:c.length}}
  const source=curve(10,10,10)
  const extreme=(direction,segmentIndex=0)=>result({op:'bezierExtremePoint',source,direction,segmentIndex}).point
  close(extreme(90),[5,7.5]);close(extreme(-270),[5,7.5]);close(extreme(0),[10,0]);close(extreme(270),[0,0])
  close(result({op:'bezierBulgePoint',source,segmentIndex:0}).point,[5,7.5])
  for(const bad of [{segmentIndex:-1},{segmentIndex:.5},{segmentIndex:1},{direction:'NaN'},{source:{...source,length:0}},{source:curve(1e155,1e155,2e155)}]){
    assert.equal(exact({op:'bezierExtremePoint',source,direction:90,segmentIndex:0,...bad}).ok,false,JSON.stringify(bad))
  }
  assert.equal(exact({op:'bezierBulgePoint',source:curve(1e155,1e155,2e155),segmentIndex:0}).ok,false)
  close(extreme(90),[5,7.5])
})

test('real WASM extract preserves exact cubic suffix, boundaries and directed traversal',async()=>{
  const h=await host()
  const exact=geometry=>h.raw('{"version":1,"geometry":'+JSON.stringify(geometry,(_k,v)=>typeof v==='number'?String(v):v)+'}')
  const result=g=>{const r=exact(g);assert.equal(r.ok,true,JSON.stringify(r));return r.geometry}
  const c=result({op:'bezier',start:[0,0],startAngle:45,startLength:Math.sqrt(32),intermediates:[],end:[12,0],endAngle:315,endLength:Math.sqrt(32)})
  const curve={kind:'bezierCurve',segments:c.segments,length:c.length}
  const line={kind:'line',start:{x:-8,y:0},end:{x:0,y:0},length:8,startAngleDeg:0,endAngleDeg:0}
  const source=result({op:'join',paths:[line,curve],closed:false}).path
  const left={kind:'point',value:[6,3]},right={kind:'end'}
  const suffix=result({op:'extract',source,left,right})
  assert.equal(suffix.path.segments.length,1);assert.equal(suffix.path.segments[0].kind,'bezier')
  close(xy(suffix.path.segments[0].control1),[8,3]);close(xy(suffix.path.segments[0].control2),[10,2])
  close(xy(suffix.path.start),[6,3]);close(xy(suffix.path.end),[12,0])
  close(suffix.extractionStations.left.t,.5);assert.equal(suffix.extractionStations.left.segmentIndex,1)
  const reversed=result({op:'extract',source,left:right,right:left});close(reversed.path.length,suffix.path.length)
  close(xy(reversed.path.segments[0].control1),[10,2])
  const circle=result({op:'arc',center:[0,0],radius:5,startAngle:0,endAngle:360,direction:'counterclockwise'}).path
  const part=result({op:'extract',source:circle,left:{kind:'start'},right:{kind:'point',value:[0,5]}})
  close(part.path.length,2.5*Math.PI)
  for(const bad of [{source,left,right:left},{source,left:{kind:'point',value:[6,9]},right},{source,left:{kind:'start',value:[0,0]},right},{source:circle,left:{kind:'start'},right:{kind:'end'}}]){
    assert.equal(exact({op:'extract',...bad}).ok,false,JSON.stringify(bad))
  }
  close(result({op:'extract',source,left,right}).path.length,suffix.path.length)
})

test('real WASM concrete split pair: native threshold, preserved line/arc/cubic kinds',async()=>{
  const h=await host()
  const exact=geometry=>h.raw('{"version":1,"geometry":'+JSON.stringify(geometry,(_k,v)=>typeof v==='number'?String(v):v)+'}')
  const result=g=>{const r=exact(g);assert.equal(r.ok,true,JSON.stringify(r));return r.geometry}
  const source={kind:'line',start:{x:0,y:0},end:{x:10,y:0},length:10,startAngleDeg:0,endAngleDeg:0}
  const line=result({op:'split',source,at:[4,0]})
  close(line.near.end,[4,0]);close(line.far.start,[4,0]);close(line.near.length,4);close(line.far.length,6)
  for(const at of [[0,0],[.0005,0],[10,0],[5,1]])assert.equal(exact({op:'split',source,at}).ok,false)
  const circle=result({op:'arc',center:[0,0],radius:5,startAngle:0,endAngle:90,direction:'clockwise'}).path
  const arcs=result({op:'split',source:circle,at:[0,-5]})
  close(arcs.near.path.sweepAngleDeg,-90);close(arcs.far.path.sweepAngleDeg,-180)
  const curve=result({op:'bezier',start:[0,0],startAngle:45,startLength:Math.sqrt(32),intermediates:[],end:[12,0],endAngle:315,endLength:Math.sqrt(32)})
  const cubic=result({op:'split',source:{kind:'bezierCurve',segments:curve.segments,length:curve.length},at:[6,3]})
  close(xy(cubic.far.segments[0].control1),[8,3]);close(xy(cubic.far.segments[0].control2),[10,2])
  close(result({op:'split',source,at:[4,0]}).near.end,[4,0])
})

test('real WASM whole-path offset directed side, exact native warning and strict carrier',async()=>{
  const h=await host()
  const exact=geometry=>h.raw('{"version":1,"geometry":'+JSON.stringify(geometry,(_k,v)=>typeof v==='number'?String(v):v)+'}')
  const result=g=>{const r=exact(g);assert.equal(r.ok,true,JSON.stringify(r));return r.geometry}
  const line={kind:'line',start:{x:0,y:0},end:{x:50,y:0},length:50,startAngleDeg:0,endAngleDeg:0}
  const construct=(sources,distance,side='right',suppressTrimWarnings=false,closed=false)=>({op:'offsetLine',sources,distance,side,closed,suppressTrimWarnings})
  const offset=result(construct([line],3))
  assert.equal(offset.path.kind,'offsetLine');close(xy(offset.path.start),[0,-3]);close(xy(offset.path.end),[50,-3]);close(offset.path.length,50)
  assert.deepEqual(offset.warnings,[])
  close(result({op:'pathDistance',path:offset.path,point1:[0,-3],point2:[50,-3]}).value,50)
  const arc=result({op:'arc',center:[0,0],radius:10,startAngle:0,endAngle:90,direction:'counterclockwise'}).path
  const arcOffset=result(construct([arc],3)).path
  close(arcOffset.segments[0].radius,13);close(arcOffset.length,13*Math.PI/2)
  assert.equal(exact(construct([arc],10,'left')).ok,false)
  const mixedCurve=result({op:'bezier',start:xy(arc.end),startAngle:30,startLength:20,intermediates:[],end:[50,60],endAngle:60,endLength:20})
  const mixedSource={kind:'bezierCurve',segments:mixedCurve.segments,length:mixedCurve.length}
  for(const d of [.01,1,3,5,8,-3]){
    const mixed=result(construct([arc,mixedSource],d)).path
    assert.equal(mixed.kind,'offsetLine')
    if(d===3){
      const end=mixed.segments[0].end
      close(Math.hypot(end.x,end.y),13-0.004784357092608715)
      close(xy(end),xy(mixed.segments[1].start))
      close(mixed.length,79.26070908420937)
      const forged=structuredClone(mixed);forged.segments[0].end.x*=.9;forged.segments[0].end.y*=.9
      assert.equal(exact({op:'onLine',path:forged,from:'start',placement:{kind:'ratio',value:.5}}).ok,false)
    }
  }
  const curve=result({op:'bezier',start:[0,0],startAngle:0,startLength:65,intermediates:[],end:[100,0],endAngle:45,endLength:65})
  const source={kind:'bezierCurve',segments:curve.segments,length:curve.length}
  const trimmed=result(construct([source],30,'left'))
  assert.equal(trimmed.warnings.length,1);assert.match(trimmed.warnings[0],/トリム/)
  const suppressed=result(construct([source],30,'left',true))
  assert.deepEqual(suppressed.warnings,[]);assert.deepEqual(suppressed.path,trimmed.path)
  assert.ok(trimmed.path.segments.slice(1).some((s,i)=>Math.hypot(s.start.x-trimmed.path.segments[i].end.x,s.start.y-trimmed.path.segments[i].end.y)>7))
  const flipped=result({op:'reverse',path:trimmed.path})
  assert.equal(flipped.path.kind,'offsetLine')
  assert.deepEqual(flipped.warnings,[])
  assert.equal(flipped.path.length,trimmed.path.length)
  assert.deepEqual(flipped.path.start,trimmed.path.end)
  assert.deepEqual(flipped.path.end,trimmed.path.start)
  for(const [i,original] of trimmed.path.segments.entries()){
    const actual=flipped.path.segments[trimmed.path.segments.length-i-1]
    assert.equal(actual.kind,original.kind);assert.equal(actual.length,original.length)
    assert.deepEqual(actual.start,original.end);assert.deepEqual(actual.end,original.start)
    if(original.kind==='bezier'){
      assert.deepEqual(actual.control1,original.control2);assert.deepEqual(actual.control2,original.control1)
    }
  }
  assert.deepEqual(result({op:'reverse',path:flipped.path}).path,trimmed.path)
  const forgedReverse=structuredClone(flipped.path);forgedReverse.segments[0].length+=1;forgedReverse.length+=1
  assert.equal(exact({op:'reverse',path:forgedReverse}).ok,false)
  assert.equal(exact({op:'reverse',path:trimmed.path,direction:'clockwise'}).ok,false)
  const malformed=structuredClone(trimmed.path);malformed.segments[0].length+=1;malformed.length+=1
  assert.equal(exact({op:'onLine',path:malformed,from:'start',placement:{kind:'ratio',value:.5}}).ok,false)
  assert.equal(exact(construct([],3)).ok,false)
  assert.equal(exact(construct([line],3,'outside')).ok,false)
  close(result(construct([line],0)).path.length,50)
})

test('real WASM between ratio extrapolation, signed distance and exact degeneracy',async()=>{
  const h=await host(),result=(start,end,kind,value)=>h.call({op:'between',start,end,placement:{kind,value}})
  for(const [kind,value,expected] of [['ratio',.5,[5,7]],['ratio',-1,[-4,-5]],['distance',15,[11,15]],['distance',-5,[-1,-1]]]){
    const r=result([2,3],[8,11],kind,value);assert.equal(r.ok,true,JSON.stringify(r));close(r.geometry.point,expected)
  }
  close(result([2,3],[2,3],'ratio',2).geometry.point,[2,3])
  assert.equal(result([2,3],[2,3],'distance',0).ok,false)
  assert.equal(result([0,0],[1e-9,0],'distance',1).ok,false)
  assert.equal(h.call({op:'between',start:[0,0],end:[1,0],placement:{kind:'ratio',value:.5,distance:1}}).ok,false)
  assert.equal(result([0,0],[1,0],'ratio',.5).ok,true)
})

test('real WASM polarLine uses native directed point and segment with strict input',async()=>{
  const h=await host()
  const exact=geometry=>h.raw('{"version":1,"geometry":'+JSON.stringify(geometry,(_key,v)=>typeof v==='number'?String(v):v)+'}')
  for(const [angle,length] of [[0,12],[90,-4],[450,5],[25,0],[-25,1e-10]]){
    const line=exact({op:'polarLine',start:[2,3],angle,length})
    const end=exact({op:'polar',from:[2,3],angle,distance:length})
    const segment=exact({op:'segment',start:[2,3],end:end.geometry.point})
    assert.equal(line.ok,true,JSON.stringify(line));assert.deepEqual(line,segment)
  }
  assert.equal(exact({op:'polarLine',start:[0,0],angle:90,length:3,extra:1}).ok,false)
})

test('real WASM lineDistance measures strict line extension and refuses cutoff/non-line',async()=>{
  const h=await host(),exact=geometry=>h.raw('{"version":1,"geometry":'+JSON.stringify(geometry,(_k,v)=>typeof v==='number'?String(v):v)+'}')
  const line={kind:'line',start:{x:0,y:0},end:{x:1,y:0},length:1,startAngleDeg:0,endAngleDeg:0}
  const r=exact({op:'lineDistance',point:[10,3],line});assert.equal(r.ok,true,JSON.stringify(r));close(r.geometry.value,3)
  const degenerate={kind:'line',start:{x:0,y:0},end:{x:1e-9,y:0},length:1e-9,startAngleDeg:null,endAngleDeg:null}
  assert.equal(exact({op:'lineDistance',point:[10,3],line:degenerate}).ok,false)
  const arc=exact({op:'arc',center:[0,0],radius:10,startAngle:0,endAngle:90,direction:'counterclockwise'}).geometry.path
  assert.equal(exact({op:'lineDistance',point:[10,3],line:arc}).ok,false)
  assert.equal(exact({op:'lineDistance',point:[10,3],line}).ok,true)
})

test('real WASM lineAngle uses selected native inward tangents and directionless angle',async()=>{
  const h=await host(),exact=geometry=>h.raw('{"version":1,"geometry":'+JSON.stringify(geometry,(_k,v)=>typeof v==='number'?String(v):v)+'}')
  const wireLine=geometry=>{
    const r=exact(geometry);assert.equal(r.ok,true,JSON.stringify(r))
    const g=r.geometry
    return {kind:'line',start:{x:g.start[0],y:g.start[1]},end:{x:g.end[0],y:g.end[1]},length:g.length,startAngleDeg:g.startTangentAngle,endAngleDeg:g.endTangentAngle}
  }
  const first=wireLine({op:'segment',start:[0,0],end:[10,0]})
  const second=exact({op:'arc',center:[0,0],radius:10,startAngle:0,endAngle:90,direction:'counterclockwise'}).geometry.path
  function measure(line1,endpoint1,line2,endpoint2,expected){
    const r=exact({op:'lineAngle',line1,endpoint1,line2,endpoint2});assert.equal(r.ok,true,JSON.stringify(r));close(r.geometry.value,expected)
  }
  measure(first,'start',second,'start',90);measure(first,'end',second,'end',0)
  measure(second,'start',first,'end',90)
  measure(first,'start',wireLine({op:'polarLine',start:[100,3],angle:150,length:10}),'end',30)
  const zero=wireLine({op:'segment',start:[0,0],end:[0,0]})
  assert.equal(exact({op:'lineAngle',line1:zero,endpoint1:'start',line2:second,endpoint2:'end'}).ok,false)
  assert.equal(exact({op:'lineAngle',line1:first,endpoint1:'center',line2:second,endpoint2:'end'}).ok,false)
  measure(first,'start',second,'start',90)
})

test('native reference lane retains actual immutable offset across buffer reset, rejects mixed and retired tokens',async()=>{
  const a=await host(),b=await host()
  const nonceA='0123456789abcdef0123456789abcdef',nonceB='fedcba9876543210fedcba9876543210'
  assert.deepEqual(WebAssembly.Module.imports(module),[])
  const wire=(h,g)=>h.raw('{"version":1,"geometry":'+JSON.stringify(g,(_k,v)=>typeof v==='number'?String(v):v)+'}')
  const source={kind:'line',start:{x:0,y:0},end:{x:10,y:0},length:10,startAngleDeg:0,endAngleDeg:0}
  const offset={op:'offsetLine',sources:[source],distance:2,side:'right',closed:false,suppressTrimWarnings:false}
  const retain=h=>wire(h,{...offset,retention:'required'})
  assert.equal(retain(a).ok,false)
  assert.equal(wire(a,{op:'nativePathInit',instance:nonceA}).ok,true)
  assert.equal(wire(b,{op:'nativePathInit',instance:nonceB}).ok,true)
  assert.equal(wire(a,{op:'nativePathInit',instance:nonceB}).ok,false)
  const ordinary=wire(a,offset),retained=retain(a),other=retain(b)
  assert.equal(ordinary.ok,true,JSON.stringify(ordinary));assert.equal(retained.ok,true,JSON.stringify(retained))
  assert.equal(other.ok,true,JSON.stringify(other))
  const {reference,...actual}=retained.geometry
  assert.deepEqual(actual,ordinary.geometry)
  assert.deepEqual(Object.keys(reference).sort(),['generation','instance','kind','slot'])
  assert.equal(reference.kind,'nativeRef')
  const operations=[
    {op:'onLine',from:'start',placement:{kind:'ratio',value:.4}},
    {op:'pathDistance',point1:[2,-2],point2:[8,-2]},
    {op:'tangentAngle',point:[2,-2]},
    {op:'reverse'},
  ]
  for(const g of operations){
    const raw=wire(a,{...g,path:ordinary.geometry.path})
    assert.equal(raw.ok,true,JSON.stringify(raw))
    assert.deepEqual(wire(a,{...g,path:reference}),raw)
  }
  const station={...operations[0],path:reference}
  assert.equal(wire(b,station).ok,false)
  for(const bad of [
    {...reference,slot:'00'},
    {...reference,slot:'4096'},
    {...reference,generation:'0'},
    {...reference,instance:nonceB},
    {...reference,segments:ordinary.geometry.path.segments},
    {...ordinary.geometry.path,reference},
  ])assert.equal(wire(a,{...station,path:bad}).ok,false)
  // Stage #3688 does not silently enable any existing held mutation.
  for(const input of [
    {op:'join',paths:[reference],closed:false},
    {op:'split',source:reference,at:[4,-2]},
    {op:'extract',source:reference,left:{kind:'start'},right:{kind:'end'}},
  ])assert.equal(wire(a,input).ok,false)
  // Preserve the first unsupported offset diagnostic even if a later raw
  // input is invalid; resolving all carriers before the old ordered check
  // would change the legacy failure precedence.
  const invalidLater={...source,length:99}
  const firstError=wire(a,{op:'join',paths:[ordinary.geometry.path,invalidLater],closed:false})
  assert.equal(firstError.error,'Joining offset paths is not yet supported')
  assert.deepEqual(wire(a,{op:'join',paths:[reference,invalidLater],closed:false}),firstError)
  const stats=()=>wire(a,{op:'nativePathStats',instance:nonceA}).geometry
  const count=stats()
  assert.equal(count.entries,1);assert.ok(count.bytes>0);assert.equal(count.primitives,1)
  assert.equal(wire(a,{op:'nativePathRelease',reference}).ok,true)
  assert.deepEqual(stats(),{entries:0,bytes:0,primitives:0})
  assert.equal(wire(a,station).ok,false)
  assert.equal(wire(a,{op:'nativePathRelease',reference}).ok,false)
  const successor=retain(a).geometry.reference
  assert.equal(successor.slot,reference.slot);assert.notEqual(successor.generation,reference.generation)
  assert.equal(wire(a,station).ok,false)
  assert.equal(wire(a,{...station,path:successor}).ok,true)
  for(let i=0;i<256;i++){
    const r=retain(a).geometry.reference
    assert.equal(wire(a,{...station,path:r}).ok,true)
    assert.equal(wire(a,{op:'nativePathRelease',reference:r}).ok,true)
  }
  assert.deepEqual(stats(),count)
  // An ordinary admitted offset can keep its strict raw carrier if optional
  // retention is full. Required retention cannot publish an unowned value.
  for(let i=1;i<4096;i++)assert.equal(retain(a).ok,true)
  assert.equal(stats().entries,4096)
  assert.equal(retain(a).ok,false)
  assert.deepEqual(wire(a,{...offset,retention:'ifCapacity'}),ordinary)
  assert.equal(wire(a,{...station,path:successor}).ok,true)
  assert.equal(wire(a,{op:'nativePathDispose',instance:nonceA}).ok,true)
  assert.equal(wire(a,{...station,path:successor}).ok,false)
  assert.equal(wire(a,{op:'nativePathInit',instance:nonceA}).ok,false)
  assert.equal(retain(a).ok,false)
  assert.deepEqual(wire(a,offset),ordinary)
  assert.equal(wire(b,{...station,path:other.geometry.reference}).ok,true)
})

test('retained native mixed offset preserves sampled junction and primitive measurements',async()=>{
  const h=await host(),exact=g=>h.raw('{"version":1,"geometry":'+JSON.stringify(g,(_k,v)=>typeof v==='number'?String(v):v)+'}')
  const result=g=>{const r=exact(g);assert.equal(r.ok,true,JSON.stringify(r));return r.geometry}
  const instance='31415926535897932384626433832795'
  result({op:'nativePathInit',instance})
  const arc=result({op:'arc',center:[0,0],radius:10,startAngle:0,endAngle:90,direction:'counterclockwise'}).path
  const cubic=result({op:'bezier',start:xy(arc.end),startAngle:30,startLength:20,intermediates:[],end:[50,60],endAngle:60,endLength:20})
  const request={op:'offsetLine',sources:[arc,{kind:'bezierCurve',segments:cubic.segments,length:cubic.length}],distance:3,side:'right',closed:false,suppressTrimWarnings:false}
  const raw=result(request),{reference,...retained}=result({...request,retention:'required'})
  assert.deepEqual(retained,raw)
  const endpoint=raw.path.segments[0].end
  close(Math.hypot(endpoint.x,endpoint.y),13-0.004784357092608715)
  close(xy(endpoint),xy(raw.path.segments[1].start))
  close(raw.path.length,79.26070908420937)
  for(const from of ['start','end'])for(const ratio of [0,.05,.25,.5,.95,1]){
    const op={op:'onLine',from,placement:{kind:'ratio',value:ratio}}
    assert.deepEqual(result({...op,path:reference}),result({...op,path:raw.path}))
  }
  const measure={op:'pathDistance',point1:xy(raw.path.start),point2:xy(raw.path.end)}
  assert.deepEqual(result({...measure,path:reference}),result({...measure,path:raw.path}))
  const reversed=result({op:'reverse',path:reference})
  assert.deepEqual(reversed,result({op:'reverse',path:raw.path}))
  assert.equal(reversed.path.length,raw.path.length)
  assert.deepEqual(reversed.path.start,raw.path.end)
  assert.deepEqual(reversed.path.end,raw.path.start)
  const forged=structuredClone(raw.path);forged.segments[0].end.x*=.9;forged.segments[0].end.y*=.9
  const station={op:'onLine',from:'start',placement:{kind:'ratio',value:.5}}
  assert.equal(exact({...station,path:forged}).ok,false)
  assert.equal(exact({...station,path:{...reference,segments:raw.path.segments}}).ok,false)
  assert.equal(result({op:'nativePathStats',instance}).primitives,raw.path.segments.length)
  result({op:'nativePathRelease',reference})
  assert.equal(exact({...station,path:reference}).ok,false)
  result({op:'nativePathDispose',instance})
})

test('native retained offset split preserves actual public measurement separately from stored primitives',async()=>{
  const h=await host(),exact=g=>h.raw('{"version":1,"geometry":'+JSON.stringify(g,(_k,v)=>typeof v==='number'?String(v):v)+'}')
  const result=g=>{const r=exact(g);assert.equal(r.ok,true,JSON.stringify(r));return r.geometry}
  const instance='27182818284590452353602874713526'
  result({op:'nativePathInit',instance})
  const curve=result({op:'bezier',start:[0,0],startAngle:0,startLength:65,intermediates:[],end:[100,0],endAngle:45,endLength:65})
  const root=result({op:'offsetLine',sources:[{kind:'bezierCurve',segments:curve.segments,length:curve.length}],distance:3,side:'right',closed:false,suppressTrimWarnings:false,retention:'required'})
  const [s]=root.path.segments
  const cut=['x','y'].map(axis=>(s.start[axis]+3*s.control1[axis]+3*s.control2[axis]+s.end[axis])/8)
  const request={op:'split',source:root.reference,at:cut,retention:'required'}
  assert.equal(exact({...request,retention:undefined}).ok,false)
  const pair=result(request),{near,far}=pair
  for(const output of [near,far]){
    assert.equal(output.path.kind,'offsetLine');assert.equal(output.path.closed,false)
    assert.equal(output.measurement.reverseSum,false)
    assert.equal(output.measurement.contributions.reduce((a,b)=>a+b,0),output.path.length)
    assert.equal(output.reference.kind,'nativeRef')
  }
  assert.notDeepEqual(near.reference,far.reference)
  assert.equal(near.measurement.contributions.at(-1),near.path.segments.at(-1).length)
  assert.equal(far.measurement.contributions[0],far.path.segments[0].length)
  assert.ok(far.measurement.contributions.slice(1).some((n,i)=>n!==far.path.segments[i+1].length))
  close(near.path.length,36.22995542087885)
  close(far.path.length,76.99503420414575)
  close(far.path.segments.reduce((n,p)=>n+p.length,0),76.99246455062493)
  assert.deepEqual(far.path.segments.slice(1),root.path.segments.slice(1),'retained source cubic lengths and controls must not be remeasured')
  assert.deepEqual(near.path.end,far.path.start)
  assert.deepEqual(near.path.start,root.path.start);assert.deepEqual(far.path.end,root.path.end)
  assert.equal(exact({op:'onLine',path:far.path,from:'start',placement:{kind:'ratio',value:.5}}).ok,false,'derived measurement shape is not an ordinary strict raw offset')
  assert.equal(exact({op:'onLine',path:{...far.path,measurement:far.measurement},from:'start',placement:{kind:'ratio',value:.5}}).ok,false)
  const stations=[0,.25,.5,.75,1].map(value=>result({op:'onLine',path:far.reference,from:'start',placement:{kind:'ratio',value}}).point)
  close(stations[0],xy(far.path.start));close(stations.at(-1),xy(far.path.end))
  close(result({op:'pathDistance',path:far.reference,point1:xy(far.path.start),point2:xy(far.path.end)}).value,far.path.length)
  const reversed=result({op:'reverse',path:far.reference})
  assert.equal(reversed.path.length,far.path.length)
  assert.deepEqual(reversed.path.start,far.path.end);assert.deepEqual(reversed.path.end,far.path.start)
  assert.deepEqual(reversed.measurement.contributions,[...far.measurement.contributions].reverse())
  assert.equal(reversed.measurement.reverseSum,true)
  const restored=result({op:'reverse',path:reversed.reference})
  assert.deepEqual(restored.path,far.path);assert.deepEqual(restored.measurement,far.measurement)
  for(const at of [xy(root.path.start),xy(root.path.end),[1000,1000]])assert.equal(exact({...request,at}).ok,false)
  // A further native construction can consume either actual retained half.
  const again=result({op:'split',source:far.reference,at:stations[2],retention:'required'})
  assert.equal(again.far.path.kind,'offsetLine');assert.equal(again.near.path.kind,'offsetLine')

  const joined=result({op:'join',paths:[root.reference],closed:false,retention:'required'})
  const divide={...request,source:joined.reference}
  const stats=()=>result({op:'nativePathStats',instance})
  const before=stats()
  for(const retention of [undefined,'ifCapacity'])assert.equal(exact({...divide,retention}).ok,false)
  for(const at of [xy(joined.path.start),xy(joined.path.end),[1000,1000]])assert.equal(exact({...divide,at}).ok,false)
  for(const source of [joined.path,{...joined.path,offsetDerived:true},{...joined.reference,offsetDerived:true}]){
    assert.equal(exact({...divide,source}).ok,false)
  }
  assert.deepEqual(stats(),before)
  const halves=result(divide)
  assert.equal(stats().entries,before.entries+2)
  assert.notDeepEqual(halves.near.reference,halves.far.reference)
  for(const key of ['near','far']){
    const half=halves[key]
    assert.equal(half.offsetDerived,true)
    assert.equal(half.reference.kind,'nativeRef')
    assert.deepEqual(half.path,{...pair[key].path,kind:'joinedPath'})
    assert.deepEqual(half.measurement,pair[key].measurement)
  }
  const tail=halves.far
  const read={op:'onLine',from:'start',placement:{kind:'ratio',value:.5}}
  for(const path of [tail.path,{...tail.path,measurement:tail.measurement,offsetDerived:true}]){
    assert.equal(exact({...read,path}).ok,false)
  }
  result({op:'nativePathRelease',reference:joined.reference})
  result({op:'nativePathRelease',reference:halves.near.reference})
  assert.deepEqual(result({...read,path:tail.reference}).point,stations[2])
  const back=result({op:'reverse',path:tail.reference})
  assert.equal(back.reference.slot,halves.near.reference.slot)
  assert.notEqual(back.reference.generation,halves.near.reference.generation)
  assert.equal(exact({...divide,source:halves.near.reference}).ok,false)
  assert.equal(exact({op:'reverse',path:halves.near.reference}).ok,false)
  assert.equal(back.offsetDerived,true)
  assert.deepEqual(back.path,{...reversed.path,kind:'joinedPath'})
  assert.deepEqual(back.measurement,reversed.measurement)
  const forward=result({op:'reverse',path:back.reference})
  assert.deepEqual(forward.path,tail.path)
  assert.deepEqual(forward.measurement,tail.measurement)
  const second=result({...divide,source:back.reference,at:stations[2]})
  for(const part of [second.near,second.far]){
    assert.equal(part.path.kind,'joinedPath')
    assert.equal(part.offsetDerived,true)
    assert.equal(part.measurement.reverseSum,false)
    assert.equal(part.measurement.contributions.reduce((a,b)=>a+b,0),part.path.length)
  }
  assert.deepEqual(second.near.path.end,second.far.path.start)
  result({op:'nativePathDispose',instance})
})

test('native retained offset split preserves closed/gapped/mixed source geometry and pair allocation is atomic',async()=>{
  const h=await host(),exact=g=>h.raw('{"version":1,"geometry":'+JSON.stringify(g,(_k,v)=>typeof v==='number'?String(v):v)+'}')
  const result=g=>{const r=exact(g);assert.equal(r.ok,true,JSON.stringify(r));return r.geometry}
  const instance='16180339887498948482045868343656'
  result({op:'nativePathInit',instance})
  const offset=(sources,distance,side='right',closed=false)=>result({op:'offsetLine',sources,distance,side,closed,suppressTrimWarnings:false,retention:'required'})
  const splitAt=(source,at)=>result({op:'split',source,at,retention:'required'})
  const midpoint=s=>['x','y'].map(axis=>s.kind==='bezier'?(s.start[axis]+3*s.control1[axis]+3*s.control2[axis]+s.end[axis])/8:(s.start[axis]+s.end[axis])/2)
  const rect=result({op:'polyline',points:[[0,0],[50,0],[50,30],[0,30]],closed:true}).path
  const closed=offset([rect],3,'right',true)
  assert.equal(closed.path.closed,true)
  const opened=splitAt(closed.reference,midpoint(closed.path.segments[0]))
  assert.equal(opened.near.path.closed,false);assert.equal(opened.far.path.closed,false)
  assert.deepEqual(opened.near.path.start,closed.path.start)
  assert.deepEqual(opened.far.path.end,closed.path.end)
  assert.deepEqual(opened.near.path.end,opened.far.path.start)
  const curve=result({op:'bezier',start:[0,0],startAngle:0,startLength:65,intermediates:[],end:[100,0],endAngle:45,endLength:65})
  const trimmed=offset([{kind:'bezierCurve',segments:curve.segments,length:curve.length}],30,'left')
  const gapAt=trimmed.path.segments.findIndex((s,i,a)=>i>0&&Math.hypot(s.start.x-a[i-1].end.x,s.start.y-a[i-1].end.y)>7)
  assert.ok(gapAt>=1)
  const trimmedPair=splitAt(trimmed.reference,midpoint(trimmed.path.segments[0]))
  assert.deepEqual(trimmedPair.far.path.segments.slice(1),trimmed.path.segments.slice(1))
  assert.ok(trimmedPair.far.path.segments.slice(1).some((s,i)=>Math.hypot(s.start.x-trimmedPair.far.path.segments[i].end.x,s.start.y-trimmedPair.far.path.segments[i].end.y)>7))
  const arc=result({op:'arc',center:[0,0],radius:10,startAngle:0,endAngle:90,direction:'counterclockwise'}).path
  const cubic=result({op:'bezier',start:xy(arc.end),startAngle:30,startLength:20,intermediates:[],end:[50,60],endAngle:60,endLength:20})
  const mixed=offset([arc,{kind:'bezierCurve',segments:cubic.segments,length:cubic.length}],3)
  const mixedPair=splitAt(mixed.reference,midpoint(mixed.path.segments[1]))
  assert.deepEqual(mixedPair.near.path.segments[0],mixed.path.segments[0])
  close(Math.hypot(mixedPair.near.path.segments[0].end.x,mixedPair.near.path.segments[0].end.y),13-0.004784357092608715)
  const mixedReverse=result({op:'reverse',path:mixedPair.near.reference})
  assert.deepEqual(result({op:'reverse',path:mixedReverse.reference}).path,mixedPair.near.path)
  for(const [source,at,expected] of [
    [closed,midpoint(closed.path.segments[0]),opened],
    [trimmed,midpoint(trimmed.path.segments[0]),trimmedPair],
    [mixed,midpoint(mixed.path.segments[1]),mixedPair]
  ]){
    const joined=result({op:'join',paths:[source.reference],closed:source.path.closed,retention:'required'})
    const halves=splitAt(joined.reference,at)
    for(const key of ['near','far']){
      const half=halves[key]
      assert.equal(half.offsetDerived,true)
      assert.deepEqual(half.path,{...expected[key].path,kind:'joinedPath',closed:false})
      assert.deepEqual(half.measurement,expected[key].measurement)
      const receipt={op:'nativePathVerifyOffsetJoined',reference:half.reference,path:half.path,measurement:half.measurement}
      assert.equal(exact(receipt).ok,true)
      assert.equal(exact({...receipt,measurement:undefined}).ok,false)
      assert.equal(exact({...receipt,measurement:{...half.measurement,reverseSum:!half.measurement.reverseSum}}).ok,false)
      assert.equal(exact({...receipt,measurement:{...half.measurement,contributions:half.measurement.contributions.map((n,i)=>i===0?n+1:n)}}).ok,false)
    }
    if(source===trimmed){
      const a=source.path.segments[gapAt-1].end,b=source.path.segments[gapAt].start
      assert.equal(exact({op:'split',source:joined.reference,at:midpoint({start:a,end:b}),retention:'required'}).ok,false)
      const boundary=splitAt(joined.reference,xy(a))
      const direct=splitAt(source.reference,xy(a))
      for(const key of ['near','far']){
        assert.deepEqual(boundary[key].path,{...direct[key].path,kind:'joinedPath'})
        assert.deepEqual(boundary[key].measurement,direct[key].measurement)
      }
    }
  }
  result({op:'nativePathDispose',instance})
  const a=await host(),wire=g=>a.raw('{"version":1,"geometry":'+JSON.stringify(g,(_k,v)=>typeof v==='number'?String(v):v)+'}')
  const ok=g=>{const r=wire(g);assert.equal(r.ok,true,JSON.stringify(r));return r.geometry}
  ok({op:'nativePathInit',instance})
  const line={kind:'line',start:{x:0,y:0},end:{x:10,y:0},length:10,startAngleDeg:0,endAngleDeg:0}
  const make={op:'offsetLine',sources:[line],distance:2,side:'right',closed:false,suppressTrimWarnings:false,retention:'required'}
  const owner=ok(make)
  let released
  for(let i=1;i<4095;i++)released=ok(make).reference
  const before=ok({op:'nativePathStats',instance})
  assert.equal(before.entries,4095)
  const split={op:'split',source:owner.reference,at:[4,-2],retention:'required'}
  assert.match(wire(split).error,/capacity/)
  assert.deepEqual(ok({op:'nativePathStats',instance}),before,'failed pair cannot publish one value or change resource accounting')
  close(ok({op:'onLine',path:owner.reference,from:'start',placement:{kind:'ratio',value:.5}}).point,[5,-2])
  ok({op:'nativePathRelease',reference:released})
  const pair=ok(split)
  assert.equal(ok({op:'nativePathStats',instance}).entries,4096)
  close(ok({op:'onLine',path:pair.near.reference,from:'start',placement:{kind:'ratio',value:.5}}).point,[2,-2])
  close(ok({op:'onLine',path:pair.far.reference,from:'start',placement:{kind:'ratio',value:.5}}).point,[7,-2])
})

test('native offset-origin join preserves gaps, chain lineage, exact stored primitives and distinct auto reversal',async()=>{
  const h=await host(),exact=g=>h.raw('{"version":1,"geometry":'+JSON.stringify(g,(_k,v)=>typeof v==='number'?String(v):v)+'}')
  const result=g=>{const r=exact(g);assert.equal(r.ok,true,JSON.stringify(r));return r.geometry}
  const instance='73182818284590452353602874713526'
  result({op:'nativePathInit',instance})
  const curve=result({op:'bezier',start:[0,0],startAngle:0,startLength:65,intermediates:[],end:[100,0],endAngle:45,endLength:65})
  const curvePath={kind:'bezierCurve',segments:curve.segments,length:curve.length}
  const join=(paths,closed=false)=>result({op:'join',paths,closed,retention:'required'})
  for(const [side,offset,length,autoLength,gap] of [
    ['left',30,94.91516722399469,104.91553724086606,7.474246833676323],
    ['right',3,113.21845370992855,123.22419557661998,0]
  ]){
    const root=result({op:'offsetLine',sources:[curvePath],distance:offset,side,closed:false,suppressTrimWarnings:false,retention:'required'})
    const single=join([root.reference]),chain=join([single.reference])
    assert.equal(single.offsetDerived,true);assert.equal(chain.offsetDerived,true)
    for(const output of [single,chain]){
      assert.equal(output.path.kind,'joinedPath');assert.equal(output.path.closed,false)
      close(output.path.length,length)
      assert.deepEqual(output.path.segments,root.path.segments)
    }
    close(Math.max(0,...single.path.segments.slice(1).map((s,i)=>Math.hypot(s.start.x-single.path.segments[i].end.x,s.start.y-single.path.segments[i].end.y))),gap)
    const verify=(reference,path)=>exact({op:'nativePathVerifyOffsetJoined',reference,path})
    const retainedBefore=result({op:'nativePathStats',instance})
    assert.equal(verify(single.reference,single.path).ok,true)
    if(gap>0){
      const reordered=structuredClone(single.path)
      assert.ok(reordered.segments.length>=4)
      ;[reordered.segments[1],reordered.segments[2]]=[reordered.segments[2],reordered.segments[1]]
      reordered.length=reordered.segments.reduce((sum,s)=>sum+s.length,0)
      assert.equal(verify(single.reference,reordered).ok,false)
    }
    assert.equal(verify(root.reference,single.path).ok,false)
    assert.equal(verify(single.path,single.path).ok,false)
    assert.equal(verify(single.reference,{...single.path,startTangentAngleDeg:single.path.startTangentAngleDeg===0?1:0}).ok,false)
    assert.deepEqual(result({op:'nativePathStats',instance}),retainedBefore)
    const end=root.path.end,lead={kind:'line',start:{x:end.x+10,y:end.y},end,length:10,startAngleDeg:180,endAngleDeg:180}
    const automatic=join([lead,root.reference]),automaticChain=join([lead,chain.reference])
    close(automatic.path.length,autoLength)
    assert.deepEqual(automatic.path,automaticChain.path)
    assert.deepEqual(automatic.path.end,root.path.start)
    const reversed=result({op:'reverse',path:chain.reference})
    assert.equal(reversed.offsetDerived,true);assert.equal(reversed.path.length,chain.path.length)
    assert.deepEqual(result({op:'reverse',path:reversed.reference}).path,chain.path)
    const explicit=join([lead,reversed.reference])
    close(explicit.path.length,10+length)
    assert.notEqual(explicit.path.length,automatic.path.length)
    const station={op:'onLine',from:'start',placement:{kind:'ratio',value:.25}}
    assert.deepEqual(result({...station,path:root.reference}),result({...station,path:single.reference}))
    assert.equal(exact({op:'join',paths:[root.reference],closed:false}).ok,false)
    assert.equal(exact({op:'join',paths:[single.reference],closed:false}).ok,false)
    assert.equal(exact({op:'join',paths:[single.path],closed:false,retention:'required'}).ok,false)
    assert.equal(exact({op:'onLine',path:{...single.path,offsetDerived:true},from:'start',placement:{kind:'ratio',value:.25}}).ok,false)
    assert.equal(exact({op:'join',paths:[single.reference],closed:true,retention:'required'}).ok,false)
    assert.equal(exact({op:'join',paths:[single.reference,{kind:'line',start:{x:900,y:900},end:{x:910,y:900},length:10,startAngleDeg:0,endAngleDeg:0}],closed:false,retention:'required'}).ok,false)
    assert.equal(exact({op:'split',source:single.reference,at:xy(single.path.start),retention:'required'}).ok,false)
    assert.equal(exact({op:'extract',source:single.reference,left:{kind:'start'},right:{kind:'end'}}).ok,false)
    result({op:'nativePathRelease',reference:single.reference})
    assert.equal(verify(single.reference,single.path).ok,false)
    assert.equal(exact({op:'reverse',path:single.reference}).ok,false)
    assert.equal(result({...station,path:chain.reference}).point.length,2)
  }
  const arc=result({op:'arc',center:[0,0],radius:10,startAngle:0,endAngle:90,direction:'counterclockwise'}).path
  const next=result({op:'bezier',start:xy(arc.end),startAngle:30,startLength:20,intermediates:[],end:[50,60],endAngle:60,endLength:20})
  const mixed=result({op:'offsetLine',sources:[arc,{kind:'bezierCurve',segments:next.segments,length:next.length}],distance:3,side:'right',closed:false,suppressTrimWarnings:false,retention:'required'})
  const mixedJoined=join([mixed.reference]);assert.deepEqual(mixedJoined.path.segments,mixed.path.segments)
  close(Math.hypot(mixedJoined.path.segments[0].end.x,mixedJoined.path.segments[0].end.y),13-0.004784357092608715)
  assert.deepEqual(result({op:'reverse',path:result({op:'reverse',path:mixedJoined.reference}).reference}).path,mixedJoined.path)
  const rect=result({op:'polyline',points:[[0,0],[50,0],[50,30],[0,30]],closed:true}).path
  const closed=result({op:'offsetLine',sources:[rect],distance:3,side:'right',closed:true,suppressTrimWarnings:false,retention:'required'})
  const joinedClosed=join([closed.reference],true);assert.equal(joinedClosed.path.closed,true);assert.deepEqual(joinedClosed.path.segments,closed.path.segments)
  const ordinary={kind:'line',start:{x:0,y:0},end:{x:10,y:0},length:10,startAngleDeg:0,endAngleDeg:0}
  assert.equal(exact({op:'join',paths:[ordinary],closed:false,retention:'required'}).ok,false)
  const normal=result({op:'join',paths:[ordinary],closed:false});assert.equal(normal.offsetDerived,undefined);assert.equal(normal.reference,undefined)
  const rawSplit={op:'split',source:normal.path,at:[4,0]}
  assert.equal(result(rawSplit).near.path.length,4)
  assert.equal(exact({...rawSplit,retention:'required'}).ok,false)
  assert.equal(exact({...rawSplit,source:{...normal.path,offsetDerived:true}}).ok,false)
  const first=joinedClosed.path.segments[0]
  const at=['x','y'].map(axis=>(first.start[axis]+first.end[axis])/2)
  const closedSplit={op:'split',source:joinedClosed.reference,at,retention:'required'}
  const measured=result(closedSplit).far.reference
  const count=result({op:'nativePathStats',instance}).entries
  let last
  for(let i=count;i<4096;i++)last=result({op:'offsetLine',sources:[ordinary],distance:2,side:'right',closed:false,suppressTrimWarnings:false,retention:'required'}).reference
  const full=result({op:'nativePathStats',instance});assert.equal(full.entries,4096)
  assert.match(exact({op:'join',paths:[closed.reference],closed:true,retention:'required'}).error,/capacity/)
  assert.match(exact({op:'reverse',path:measured}).error,/capacity/)
  const nested={op:'offsetLine',sources:[closed.reference],distance:1,side:'right',closed:true,suppressTrimWarnings:false,exact:true}
  assert.equal(exact({...nested,retention:'ifCapacity'}).ok,false)
  assert.match(exact({...nested,retention:'required'}).error,/capacity/)
  assert.deepEqual(result({op:'nativePathStats',instance}),full)
  result({op:'nativePathRelease',reference:last})
  const oneFree=result({op:'nativePathStats',instance})
  assert.match(exact(closedSplit).error,/capacity/)
  assert.match(exact({...closedSplit,exact:true}).error,/capacity/)
  assert.deepEqual(result({op:'nativePathStats',instance}),oneFree)
  const retained=join([closed.reference],true)
  assert.equal(result({op:'nativePathStats',instance}).entries,4096)
  assert.equal(retained.offsetDerived,true)
  assert.equal(exact({op:'reverse',path:last}).ok,false)
  result({op:'nativePathDispose',instance})
})

test('retained extract keeps materialized measurements, sampled endpoints and exact source stations',async()=>{
  const h=await host(),exact=g=>h.raw('{"version":1,"geometry":'+JSON.stringify(g,(_k,v)=>typeof v==='number'?String(v):v)+'}')
  const result=g=>{const r=exact(g);assert.equal(r.ok,true,JSON.stringify(r));return r.geometry}
  const instance='36910000000000000000000000000000'
  result({op:'nativePathInit',instance})
  const offset=(sources,distance=3,side='right',closed=false)=>result({op:'offsetLine',sources,distance,side,closed,suppressTrimWarnings:false,retention:'required'})
  const join=(paths,closed=false)=>result({op:'join',paths,closed,retention:'required'})
  const curvePath=({segments,length})=>({kind:'bezierCurve',segments,length})
  const start={kind:'start'},end={kind:'end'},point=value=>({kind:'point',value})
  const request=(source,left=start,right=end)=>({op:'extract',source,left,right,retention:'required'})
  const extract=(...args)=>result(request(...args))
  const arc=result({op:'arc',center:[0,0],radius:10,startAngle:0,endAngle:90,direction:'counterclockwise'}).path
  const curve=curvePath(result({op:'bezier',start:xy(arc.end),startAngle:30,startLength:20,intermediates:[],end:[50,60],endAngle:60,endLength:20}))
  const root=offset([arc,curve]),joined=join([root.reference])
  const [sampled]=root.path.segments,junction=point(xy(sampled.end))
  close(Math.hypot(...junction.value),13-0.004784357092608715)
  for(const source of [root.reference,joined.reference]){
    for(const retention of [undefined,'ifCapacity'])assert.equal(exact({...request(source),retention}).ok,false)
    const whole=extract(source),back=extract(source,end,start)
    assert.equal(whole.offsetDerived,true)
    assert.equal(whole.path.kind,'joinedPath')
    assert.equal(whole.path.closed,false)
    assert.ok(whole.path.length>root.path.length)
    assert.deepEqual(whole.measurement,{contributions:whole.path.segments.map(s=>s.length),reverseSum:false})
    assert.equal(back.path.length,whole.path.length)
    assert.deepEqual(back.measurement,{contributions:[...whole.measurement.contributions].reverse(),reverseSum:true})
    assert.deepEqual(back.extractionStations,{left:{segmentIndex:1,t:1},right:{segmentIndex:0,t:0}})
    assert.deepEqual(back.path.segments[0].control1,whole.path.segments[1].control2)
    const explicit=result({op:'reverse',path:back.reference})
    assert.equal(explicit.offsetDerived,true)
    assert.deepEqual(explicit.measurement,whole.measurement)
    assert.equal(explicit.path.length,whole.path.length)
    assert.equal(explicit.path.segments[1].length,back.path.segments[0].length)
    result({op:'nativePathVerifyOffsetJoined',reference:explicit.reference,path:explicit.path,measurement:explicit.measurement})
    const {reference,path,measurement,extractionStations}=back
    const receipt={op:'nativePathVerifyOffsetJoined',source,reference,path,measurement,extractionStations}
    result(receipt)
    for(const change of [
      {source:source===root.reference?joined.reference:root.reference},
      {source:undefined,extractionStations:undefined},{measurement:undefined},
      {measurement:{...measurement,reverseSum:false}},
      {measurement:{...measurement,contributions:measurement.contributions.map(n=>n+1)}},
      {extractionStations:{...extractionStations,left:{segmentIndex:0,t:1}}},
      {extractionStations:{...extractionStations,right:{segmentIndex:0,t:Number.EPSILON}}},
      {path:{...path,length:path.length+1}},
    ])assert.equal(exact({...receipt,...change}).ok,false)
    const only=extract(source,start,junction)
    assert.deepEqual(only.path.segments,[sampled])
    assert.deepEqual(only.extractionStations.right,{segmentIndex:1,t:0})
    assert.deepEqual(extract(only.reference).path,only.path)
    assert.deepEqual(result({op:'reverse',path:only.reference}).path.start,sampled.end)
    assert.match(exact(request(only.reference,start,junction)).error,/off-source/)
    assert.equal(exact({op:'tangentAngle',path:only.reference,point:junction.value}).ok,false)
    assert.equal(exact({...request(only.path),retention:undefined}).ok,false)
    const angle=(sampled.startAngleDeg+sampled.sweepAngleDeg/2)*Math.PI/180
    const mid=point([13*Math.cos(angle),13*Math.sin(angle)])
    const fresh=extract(source,start,mid)
    close(xy(fresh.path.end),mid.value)
    close(fresh.extractionStations.right.t,.5)
    assert.deepEqual(extract(source,mid,junction).path.end,sampled.end)
    assert.match(exact(request(source,mid,mid)).error,/zero-interval/)
    assert.match(exact(request(source,start,point([999,999]))).error,/off-source.*right/)
  }
  for(const source of [arc,root.path,joined.path,{...joined.path,offsetDerived:true},{...root.reference,offsetDerived:true}]){
    assert.equal(exact(request(source)).ok,false)
  }
  const rect=result({op:'polyline',points:[[0,0],[50,0],[50,30],[0,30]],closed:true}).path
  const closed=offset([rect],3,'right',true)
  const midpoint=s=>point(['x','y'].map(k=>(s.start[k]+s.end[k])/2))
  const edges=closed.path.segments
  for(const source of [closed.reference,join([closed.reference],true).reference]){
    assert.match(exact(request(source)).error,/zero-interval/)
    const wrap=extract(source,midpoint(edges.at(-1)),midpoint(edges[0]))
    assert.equal(wrap.path.closed,false)
    assert.equal(wrap.path.segments.length,2)
    assert.equal(wrap.measurement.reverseSum,false)
    assert.deepEqual(wrap.extractionStations,{left:{segmentIndex:edges.length-1,t:.5},right:{segmentIndex:0,t:.5}})
    assert.deepEqual(wrap.path.segments[0].end,closed.path.end)
    assert.deepEqual(wrap.path.segments[1].start,closed.path.start)
  }
  const trimmed=offset([curvePath(result({op:'bezier',start:[0,0],startAngle:0,startLength:65,intermediates:[],end:[100,0],endAngle:45,endLength:65}))],30,'left')
  for(const source of [trimmed.reference,join([trimmed.reference]).reference]){
    assert.match(exact(request(source)).error,/invalid-source/)
  }
  const line={kind:'line',start:{x:0,y:0},end:{x:10,y:0},length:10,startAngleDeg:0,endAngleDeg:0}
  const base=offset([line],2)
  const cross=result({op:'polyline',points:[[10,-2],[5,3],[5,-7]],closed:false}).path
  const crossing=join([base.reference,cross])
  assert.match(exact(request(crossing.reference,point([5,-2]),end)).error,/ambiguous-station.*left/)
  // Legacy reverse interval retains the unwrapped arc angle. Presentation
  // may normalize the angle, but must not reproject either physical endpoint.
  for(const [startAngle,endAngle,direction,expected] of [[350,400,'counterclockwise',400],[10,-40,'clockwise',-40]]){
    const seamArc=result({op:'arc',center:[0,0],radius:10,startAngle,endAngle,direction}).path
    const retained=offset([seamArc],3)
    const reversed=extract(retained.reference,end,start)
    assert.equal(reversed.path.segments[0].startAngleDeg,expected)
    assert.deepEqual(reversed.path.start,retained.path.end)
    assert.deepEqual(reversed.path.end,retained.path.start)
    assert.equal(exact({op:'nativePathVerifyOffsetJoined',source:retained.reference,reference:reversed.reference,path:reversed.path,measurement:reversed.measurement,extractionStations:reversed.extractionStations}).ok,true)
  }
  const saved=extract(root.reference)
  result({op:'nativePathRelease',reference:root.reference})
  assert.equal(exact(request(root.reference)).ok,false)
  assert.equal(exact({op:'nativePathVerifyOffsetJoined',source:root.reference,reference:saved.reference,path:saved.path,measurement:saved.measurement,extractionStations:saved.extractionStations}).ok,false)
  assert.deepEqual(extract(saved.reference).path,saved.path)
  assert.equal(extract(joined.reference).offsetDerived,true)
  result({op:'nativePathDispose',instance})
})

test('real wasm: simple endpoint extension retains legacy coordinates and signed arc traversal',async()=>{
  const h=await host();
  const line={kind:'line',start:{x:0,y:0},end:{x:10,y:0},length:10,
    startAngleDeg:0,endAngleDeg:180,startTangentAngleDeg:0,endTangentAngleDeg:180};
  const original=JSON.stringify(line);
  const move=(source,endpoint,target)=>h.call({op:'extendTrim',source,endpoint,target});
  let r=move(line,'start',[-2,0]);assert.equal(r.ok,true,JSON.stringify(r));
  close(r.geometry.start,[-2,0]);close(r.geometry.end,[10,0]);close(r.geometry.length,12);
  r=move(line,'end',[5,0.0005]);assert.equal(r.ok,true,JSON.stringify(r));
  close(r.geometry.end,[5,0.0005]);close(r.geometry.length,Math.hypot(5,0.0005));
  assert.equal(JSON.stringify(line),original);
  for(const [endpoint,target] of [['start',[10,0]],['end',[5,0.002]],['invalid',[5,0]]]){
    assert.equal(move(line,endpoint,target).ok,false);
  }
  for(const direction of ['counterclockwise','clockwise']){
    const source=h.call({op:'arc',center:[0,0],radius:10,startAngle:0,endAngle:90,direction});
    assert.equal(source.ok,true);
    const arc=source.geometry.path;
    r=move(arc,'end',[-10,0]);assert.equal(r.ok,true,JSON.stringify(r));
    close(xy(r.geometry.path.end),[-10,0]);close(r.geometry.path.sweepAngleDeg,direction==='clockwise'?-180:180);
    close(r.geometry.path.length,10*Math.PI);
    assert.equal(move(arc,'end',[10,0]).ok,false);
    assert.equal(move(arc,'end',[0,10.002]).ok,false);
  }
  assert.equal(move(line,'start',[-4,0]).ok,true);
})

test('retained endpoints preserve native sums, primitive order and immutable source generations',async()=>{
  const h=await host(),exact=g=>h.raw('{"version":1,"geometry":'+JSON.stringify(g,(_k,v)=>typeof v==='number'?(Object.is(v,-0)?'-0':String(v)):v)+'}')
  const result=g=>{const r=exact(g);assert.equal(r.ok,true,JSON.stringify(r));return r.geometry}
  const instance='36920000000000000000000000000000'
  result({op:'nativePathInit',instance})
  const offset=(source,distance,side='right')=>result({op:'offsetLine',sources:[source],distance,side,closed:false,suppressTrimWarnings:false,retention:'required'})
  const join=paths=>result({op:'join',paths,closed:false,retention:'required'})
  const request=(source,endpoint,target)=>({op:'extendTrim',source,endpoint,target})
  const move=(...args)=>result(request(...args))
  const line={kind:'line',start:{x:0,y:0},end:{x:10,y:0},length:10,startAngleDeg:0,endAngleDeg:0}
  const root=offset(line,2),joined=join([root.reference])
  const extracted=result({op:'extract',source:root.reference,left:{kind:'start'},right:{kind:'end'},retention:'required'})
  const zero=move(root.reference,'start',[0,-2])
  const checkZero={op:'nativePathVerifyEndpoint',reference:zero.reference,path:zero.path,
    measurement:zero.measurement,source:root.reference,endpoint:'start',target:[0,-2]}
  result(checkZero)
  assert.equal(zero.path.start.x,0)
  assert.equal(exact({...checkZero,target:[-0,-2]}).ok,false)
  const changed=structuredClone(checkZero)
  changed.path.start.x=-0
  assert.equal(exact(changed).ok,false)
  result({op:'nativePathRelease',reference:zero.reference})
  for(const original of [root,joined,extracted]){
    const first=move(original.reference,'start',[2,-2])
    const second=move(first.reference,'end',[7.999999999999999,-2])
    assert.equal(first.path.length,8)
    assert.equal(second.path.length,5.999999999999999)
    assert.deepEqual(xy(second.path.start),[2,-2])
    assert.deepEqual(xy(second.path.end),[7.999999999999999,-2])
    assert.equal(second.path.kind,original.path.kind)
    if(original!==root)assert.equal(second.offsetDerived,true)
    assert.notDeepEqual(first.reference,original.reference)
    assert.notDeepEqual(second.reference,first.reference)
    const verification={op:'nativePathVerifyEndpoint',reference:first.reference,path:first.path,measurement:first.measurement,
      source:original.reference,endpoint:'start',target:[2,-2]}
    const beforeVerify=result({op:'nativePathStats',instance})
    assert.equal(exact(verification).ok,true)
    assert.equal(exact({...verification,target:[2.0001,-2]}).ok,false)
    assert.equal(exact({...verification,endpoint:'end'}).ok,false)
    assert.equal(exact({...verification,measurement:{...first.measurement,reverseSum:true}}).ok,false)
    assert.equal(exact({...verification,path:{...first.path,length:9}}).ok,false)
    assert.deepEqual(result({op:'nativePathStats',instance}),beforeVerify)
    const duplicate=original===root?offset(line,2):join([root.reference])
    assert.equal(exact({...verification,source:duplicate.reference}).ok,false)
    result({op:'nativePathRelease',reference:duplicate.reference})
    for(const [value,x] of [[original,5],[first,6]]){
      assert.deepEqual(result({op:'onLine',path:value.reference,from:'start',placement:{kind:'ratio',value:.5}}).point,[x,-2])
    }
    for(const source of [original.path,first.path,{...original.reference,generation:first.reference.generation},{...original.reference,instance:'0'.repeat(32)}]){
      assert.equal(exact(request(source,'start',[3,-2])).ok,false)
    }
    assert.match(exact(request(first.reference,'start',[10,-2])).error,/zero-length/)
    assert.equal(exact(request(first.reference,'end',[12,-2.002])).ok,false)
    result({op:'nativePathRelease',reference:first.reference})
    assert.equal(exact(verification).ok,false)
    const replacement=move(second.reference,'end',[12,-2])
    assert.equal(replacement.reference.slot,first.reference.slot)
    assert.equal(exact(request(first.reference,'start',[3,-2])).ok,false)
    assert.equal(replacement.path.length,10)
  }
  const tail=result({op:'polyline',points:[[10,-2],[5,3],[5,-7]],closed:false}).path
  const crossing=join([root.reference,tail])
  assert.match(exact(request(crossing.reference,'start',[5,-2])).error,/ambiguous-station/)
  const curve=result({op:'bezier',start:[0,0],startAngle:0,startLength:65,intermediates:[],end:[100,0],endAngle:45,endLength:65})
  const path={kind:'bezierCurve',segments:curve.segments,length:curve.length}
  const rect=result({op:'polyline',points:[[0,0],[50,0],[50,30],[0,30]],closed:true}).path
  const closed=result({op:'offsetLine',sources:[rect],distance:3,side:'right',closed:true,suppressTrimWarnings:false,retention:'required'})
  assert.match(exact(request(closed.reference,'start',[5,-3])).error,/closed/)
  const gap=offset(path,30,'left')
  assert.match(exact(request(gap.reference,'start',xy(gap.path.start))).error,/invalid-source/)
  const cubic=offset(path,3),[s]=cubic.path.segments
  const cut=['x','y'].map(k=>(s.start[k]+3*s.control1[k]+3*s.control2[k]+s.end[k])/8)
  const trim=move(cubic.reference,'start',cut)
  const split=result({op:'split',source:cubic.reference,at:cut,retention:'required'})
  assert.deepEqual(trim.path.segments[0],{...split.far.path.segments[0],start:trim.path.start})
  assert.equal(trim.path.start.y,-9.242452644397858)
  assert.deepEqual(trim.path.segments.slice(1),cubic.path.segments.slice(1))
  assert.deepEqual(trim.measurement,{contributions:trim.path.segments.map(s=>s.length),reverseSum:false})
  assert.equal(trim.path.length,trim.measurement.contributions.reduce((a,b)=>a+b,0))
  close(trim.path.length,76.99246455062493)
  assert.ok(split.far.path.length-trim.path.length>.001)
  const recut=move(split.far.reference,'start',xy(split.far.path.start))
  assert.equal(recut.path.length,recut.path.segments.reduce((sum,s)=>sum+s.length,0))
  assert.ok(split.far.path.length-recut.path.length>.001)
  const arc=result({op:'arc',center:[0,0],radius:10,startAngle:270,endAngle:90,direction:'counterclockwise'}).path
  const round=offset(arc,3)
  const extended=move(round.reference,'start',[-5,-13])
  assert.deepEqual(extended.path.segments.slice(1),round.path.segments)
  assert.equal(extended.path.segments[0].kind,'line')
  const clipped=move(round.reference,'start',[13*Math.SQRT1_2,13*Math.SQRT1_2])
  close(clipped.path.segments[0].startAngleDeg,405)
  result({op:'nativePathDispose',instance})
})

test('ordinary join certificates bind immutable native endpoint receipts and independent quotas',async()=>{
  const h=await host(), other=await host()
  const exact=g=>h.raw('{"version":1,"geometry":'+JSON.stringify(g,(_k,v)=>typeof v==='number'?(Object.is(v,-0)?'-0':String(v)):v)+'}')
  const result=g=>{const r=exact(g);assert.equal(r.ok,true,JSON.stringify(r));return r.geometry}
  const instance='a'.repeat(32)
  result({op:'nativePathInit',instance})
  const line={kind:'line',start:{x:0,y:0},end:{x:10,y:0},length:10,startAngleDeg:0,endAngleDeg:0}
  const raw={op:'join',paths:[line],closed:false}
  const join={...raw,certificate:'ordinary'}
  const a=result(join), b=result(join)
  assert.deepEqual(result(raw),{path:a.path})
  assert.equal(exact({...raw,retention:'required'}).ok,false)
  assert.equal(exact({...join,retention:'required'}).ok,false)
  assert.notDeepEqual(a.certificate,b.certificate)
  const check={op:'ordinaryVerifyJoin',...a,paths:raw.paths,closed:raw.closed}
  result(check)
  assert.equal(exact({...check,closed:true}).ok,false)
  assert.equal(exact({...check,paths:[{...line,startAngleDeg:90}]}).ok,false)
  assert.equal(other.call({op:'nativePathInit',instance:'b'.repeat(32)}).ok,true)
  assert.equal(other.call(join).ok,true)
  assert.equal(other.call(check).ok,false)
  const move={op:'ordinaryExtendTrim',...a,endpoint:'start',target:[2,0]}
  const first=result(move), second=result({...move,...first,endpoint:'end',target:[8,0]})
  assert.deepEqual([a,first,second].map(({path:p})=>[p.start.x,p.end.x,p.length]),[[0,10,10],[2,10,8],[2,8,6]])
  const verify={...move,...first,op:'ordinaryVerifyEndpoint',source:a.certificate}
  result(verify)
  for(const patch of [{source:b.certificate},{endpoint:'end'},{target:[2.0000000000000004,0]},{path:a.path}]){
    assert.equal(exact({...verify,...patch}).ok,false)
  }
  assert.equal(exact({...check,...first}).ok,false)
  for(const mutate of [p=>p.length+=2e-15,p=>p.segments[0].length+=2e-15,p=>p.start.x=-0,p=>p.closed=true]){
    const path=structuredClone(a.path)
    mutate(path)
    assert.equal(exact({...move,path}).ok,false)
  }
  const offset={op:'offsetLine',sources:[line],distance:2,side:'right',closed:false,suppressTrimWarnings:false,retention:'required'}
  const off=result(offset)
  const stripped=result({...raw,paths:[off.reference],retention:'required'}).path
  const equal=result({...raw,paths:[{...line,start:{x:0,y:-2},end:{x:10,y:-2}}]})
  assert.deepEqual(equal.path,stripped)
  assert.equal(exact({...join,paths:[off.reference]}).ok,false)
  assert.equal(exact({...move,path:stripped,certificate:off.reference}).ok,false)
  assert.equal(exact({...move,certificate:{...a.certificate,generation:b.certificate.generation}}).ok,false)
  const split=result({op:'split',source:stripped,at:[4,-2]})
  const extract=result({op:'extract',source:stripped,left:{kind:'start'},right:{kind:'end'}})
  for(const path of [a.path,stripped,split.near.path,split.far.path,extract.path,result({op:'reverse',path:stripped}).path]){
    assert.equal(exact({...join,paths:[path]}).ok,false)
    assert.equal(exact({op:'extendTrim',source:path,endpoint:'start',target:[2,0]}).ok,false)
  }
  assert.equal(exact({...move,path:stripped}).ok,false)
  const release={op:'ordinaryRelease',certificate:a.certificate}
  result(release)
  const fresh=result(join)
  assert.equal(fresh.certificate.ordinarySlot,a.certificate.ordinarySlot)
  assert.notEqual(fresh.certificate.generation,a.certificate.generation)
  for(const stale of [release,check,verify,move])assert.equal(exact(stale).ok,false)
  result({...move,...first})
  const stats=()=>result({op:'nativePathStats',instance})
  const before=stats()
  const ordinaryStats=()=>result({op:'ordinaryStats',instance})
  assert.equal(ordinaryStats().entries,5)
  // b, first, second, fresh and the last successful move remain live.
  const simple=result({op:'certifiedPrimitive',construction:{op:'segment',start:[0,0],end:[10,0]}})
  for(let i=6;i<4095;i++)assert.ok(result(join).certificate)
  assert.match(exact({op:'ordinaryDerive',operation:{kind:'split',source:simple,at:[4,0]}}).error,/capacity/)
  assert.match(exact({op:'ordinaryDerive',operation:{kind:'split',source:b,at:[4,0]}}).error,/capacity/)
  assert.equal(ordinaryStats().entries,4095)
  assert.ok(result(join).certificate)
  assert.match(exact({op:'ordinaryDerive',operation:{kind:'reverse',source:b}}).error,/capacity/)
  const unproven=result(join)
  assert.deepEqual(unproven,result(raw))
  assert.equal(exact({op:'ordinaryExtendTrim',...unproven,endpoint:'start',target:[2,0]}).ok,false)
  assert.match(exact({...move,...b}).error,/capacity/)
  assert.equal(ordinaryStats().entries,4096)
  assert.deepEqual(stats(),before)
  assert.ok(result(offset).reference)
  result({op:'ordinaryRelease',certificate:fresh.certificate})
  assert.ok(result(join).certificate)
  result({op:'nativePathDispose',instance})
  for(const retired of [{...check,...b},join,{op:'nativePathInit',instance}])assert.equal(exact(retired).ok,false)
})

test('ordinary mixed join binds primitive order, controls and exact arc sweep',async()=>{
  const h=await host()
  const exact=g=>h.raw('{"version":1,"geometry":'+JSON.stringify(g,(_k,v)=>typeof v==='number'?(Object.is(v,-0)?'-0':String(v)):v)+'}')
  const result=g=>{const r=exact(g);assert.equal(r.ok,true,JSON.stringify(r));return r.geometry}
  result({op:'nativePathInit',instance:'c'.repeat(32)})
  const curve=result({op:'bezier',start:[-10,0],startAngle:0,startLength:2,intermediates:[],end:[0,0],endAngle:0,endLength:2})
  const arc=result({op:'arc',center:[0,10],radius:10,startAngle:0,endAngle:270,direction:'clockwise'}).path
  const paths=[{kind:'bezierCurve',segments:curve.segments,length:curve.length},arc]
  const joined=result({op:'join',paths,closed:false,certificate:'ordinary'})
  const check={op:'ordinaryVerifyJoin',...joined,paths,closed:false}
  result(check)
  for(const mutate of [s=>s.reverse(),s=>s[0].control1.x+=1e-15,s=>s[0].control2.y+=1e-15,s=>s[1].sweepAngleDeg+=1e-12]){
    const path=structuredClone(joined.path)
    mutate(path.segments)
    assert.equal(exact({...check,path}).ok,false)
  }
})

test('ordinary descendants bind live operands, split side and extraction stations',async()=>{
  const h=await host()
  const exact=g=>h.raw('{"version":1,"geometry":'+JSON.stringify(g,(_k,v)=>typeof v==='number'?(Object.is(v,-0)?'-0':String(v)):v)+'}')
  const result=g=>{const r=exact(g);assert.equal(r.ok,true,JSON.stringify(r));return r.geometry}
  result({op:'nativePathInit',instance:'d'.repeat(32)})
  const line={kind:'line',start:{x:0,y:0},end:{x:10,y:0},length:10,startAngleDeg:0,endAngleDeg:0}
  const root={op:'join',paths:[line],closed:false,certificate:'ordinary'}
  const a=result(root), b=result(root)
  const derive=operation=>result({op:'ordinaryDerive',operation})
  const verify=(operation,output)=>({op:'ordinaryVerifyDerived',operation,...output})
  const reject=request=>assert.equal(exact(request).ok,false,JSON.stringify(request))
  const next={path:{...line,start:line.end,end:{x:20,y:0}}}
  const join={kind:'join',paths:[a,next],closed:false}
  const nested=derive(join)
  assert.equal(nested.path.length,20)
  result(verify(join,nested))
  reject(verify({...join,paths:[b,next]},nested))
  reject(verify({...join,paths:[next,a]},nested))
  reject(verify({...join,closed:true},nested))
  const reverse={kind:'reverse',source:nested}
  const reversed=derive(reverse)
  result(verify(reverse,reversed))
  assert.equal(reversed.path.start.x,20)
  const split={kind:'split',source:reversed,at:[12,0]}
  const {near,far}=derive(split)
  for(const [side,out] of Object.entries({near,far})){
    result(verify(split,{...out,side}))
    reject(verify(split,{...out,side:side==='near'?'far':'near'}))
    reject(verify({...split,at:[13,0]},{...out,side}))
  }
  const extract={kind:'extract',source:far,left:{kind:'point',value:[9,0]},right:{kind:'end'}}
  const interval=derive(extract)
  result(verify(extract,interval))
  reject(verify({...extract,left:{kind:'start'}},interval))
  reject(verify(extract,{...interval,extractionStations:undefined}))
  const move=(source,endpoint,x)=>result({op:'ordinaryExtendTrim',path:source.path,certificate:source.certificate,endpoint,target:[x,0]})
  const first=move(interval,'start',8), second=move(first,'end',2)
  assert.equal(second.path.length,6)
  assert.equal(first.path.length,8)
  assert.equal(move(near,'start',18).path.length,6)
  for(const path of [a.path,result({op:'reverse',path:a.path}).path,
    result({op:'split',source:a.path,at:[4,0]}).near.path,
    result({op:'extract',source:a.path,left:{kind:'start'},right:{kind:'end'}}).path]){
    for(const operation of [{...join,paths:[a,{path}]},...[reverse,split,extract].map(op=>({...op,source:{path}}))])
      reject({op:'ordinaryDerive',operation})
  }
  const changed=structuredClone(nested)
  changed.path.segments[0].length+=1e-14
  reject({op:'ordinaryDerive',operation:{kind:'reverse',source:changed}})
  reject(verify(join,changed))
  const foreign={...a,certificate:{...a.certificate,instance:'f'.repeat(32)}}
  reject({op:'ordinaryDerive',operation:{...join,paths:[foreign,next]}})
  const offset=result({op:'offsetLine',sources:[line],distance:2,side:'right',closed:false,suppressTrimWarnings:false,retention:'required'})
  for(const path of [offset.path,offset.reference]){
    reject({op:'ordinaryDerive',operation:{...join,paths:[a,{path}]}})
  }
  const forged={...a,certificate:{...a.certificate,generation:b.certificate.generation}}
  reject({op:'ordinaryDerive',operation:{...reverse,source:forged}})
  result({op:'ordinaryRelease',certificate:a.certificate})
  const fresh=result(root)
  assert.equal(fresh.certificate.ordinarySlot,a.certificate.ordinarySlot)
  reject(verify(join,nested))
  reject(verify({...join,paths:[fresh,next]},nested))
  reject({op:'ordinaryDerive',operation:join})
  result(verify(reverse,reversed))
})

test('ordinary descendants keep unwrapped arc angles and the native reversal total',async()=>{
  const h=await host()
  const exact=g=>h.raw('{"version":1,"geometry":'+JSON.stringify(g,(_k,v)=>typeof v==='number'?(Object.is(v,-0)?'-0':String(v)):v)+'}')
  const result=g=>{const r=exact(g);assert.equal(r.ok,true,JSON.stringify(r));return r.geometry}
  result({op:'nativePathInit',instance:'e'.repeat(32)})
  const join=path=>result({op:'join',paths:[path],closed:false,certificate:'ordinary'})
  const derive=operation=>{
    const out=result({op:'ordinaryDerive',operation})
    result({op:'ordinaryVerifyDerived',operation,...out})
    return out
  }
  const arc=join(result({op:'arc',center:[0,0],radius:10,startAngle:350,endAngle:400,direction:'counterclockwise'}).path)
  for(const operation of [{kind:'reverse',source:arc},{kind:'extract',source:arc,left:{kind:'end'},right:{kind:'start'}}]){
    const reversed=derive(operation)
    assert.equal(reversed.path.segments[0].startAngleDeg,400)
    assert.deepEqual(reversed.path.start,arc.path.end)
    const nested=derive({kind:'join',paths:[{path:reversed.path,certificate:reversed.certificate}],closed:false})
    assert.deepEqual(nested.path.segments,reversed.path.segments)
    const moved=result({op:'ordinaryExtendTrim',...nested,endpoint:'end',target:[10,0]})
    assert.deepEqual(moved.path.start,reversed.path.start)
    assert.deepEqual(derive({kind:'reverse',source:moved}).path.end,moved.path.start)
  }
  const curve=result({op:'bezier',start:[0,0],startAngle:0,startLength:65,intermediates:[],end:[100,0],endAngle:45,endLength:65})
  const cubic=join({kind:'bezierCurve',segments:curve.segments,length:curve.length})
  const [s]=cubic.path.segments
  const target=['x','y'].map(k=>(s.start[k]+3*s.control1[k]+3*s.control2[k]+s.end[k])/8)
  const trim=result({op:'ordinaryExtendTrim',...cubic,endpoint:'start',target})
  const back=derive({kind:'reverse',source:trim})
  assert.deepEqual(back.path.end,trim.path.start)
  assert.equal(back.path.segments[0].length,trim.path.segments[0].length)
  assert.deepEqual(derive({kind:'join',paths:[back],closed:false}).path.segments,back.path.segments)
  const source=join(result({op:'polyline',points:[[0,0],[1,1],[3,2],[33,2]],closed:false}).path)
  const operation={kind:'reverse',source}
  const reversed=derive(operation)
  const resummed=reversed.path.segments.reduce((n,s)=>n+s.length,0)
  assert.equal(reversed.path.length,source.path.length)
  assert.notEqual(resummed,source.path.length)
  assert.equal(exact({op:'ordinaryVerifyDerived',operation,...reversed,path:{...reversed.path,length:resummed}}).ok,false)
})

test('ordinary certificate can originate at real primitive extraction, not a raw joined descendant',async()=>{
  const h=await host(),exact=g=>h.raw('{"version":1,"geometry":'+JSON.stringify(g,(_k,v)=>typeof v==='number'?String(v):v)+'}');
  const result=g=>{const r=exact(g);assert.equal(r.ok,true,JSON.stringify(r));return r.geometry};
  result({op:'nativePathInit',instance:'d'.repeat(32)});
  const line={kind:'line',start:{x:0,y:0},end:{x:10,y:0},length:10,startAngleDeg:0,endAngleDeg:180};
  const operation={kind:'extract',source:{path:line},left:{kind:'point',value:[2,0]},right:{kind:'point',value:[8,0]}};
  const extracted=result({op:'ordinaryDerive',operation});
  assert.equal(extracted.path.length,6);
  assert.deepEqual(extracted.path.start,{x:2,y:0});
  const receipt={op:'ordinaryVerifyDerived',operation,...extracted};
  assert.equal(exact(receipt).ok,true);
  assert.equal(exact({...receipt,operation:{...operation,left:{kind:'point',value:[3,0]}}}).ok,false);
  const moved=result({op:'ordinaryExtendTrim',certificate:extracted.certificate,path:extracted.path,endpoint:'start',target:[4,0]});
  assert.equal(moved.path.length,4);
  const raw=result({op:'join',paths:[line],closed:false}).path;
  assert.equal(exact({op:'ordinaryDerive',operation:{...operation,source:{path:raw}}}).ok,false);
});

function bezierTransport(h){
  const exact=g=>h.raw('{"version":1,"geometry":'+JSON.stringify(g,(_k,v)=>typeof v==='number'?(Object.is(v,-0)?'-0':String(v)):v)+'}')
  const result=g=>{const r=exact(g);assert.equal(r.ok,true,JSON.stringify(r));return r.geometry}
  return {exact,result}
}

test('certified Bezier handles survive reverse, split, body trims and signed extensions',async()=>{
  const h=await host()
  const {exact,result}=bezierTransport(h)
  const instance='f'.repeat(32)
  result({op:'nativePathInit',instance})
  const input={start:[0,0],startAngle:0,startLength:3,intermediates:[],end:[10,0],endAngle:0,endLength:3}
  const root={kind:'construct',...input}
  const request=operation=>({op:'bezierProcess',operation})
  const verify=(operation,out)=>({op:'bezierVerify',operation,...out})
  const processCurve=operation=>{
    const out=result(request(operation))
    if(operation.kind==='split'){
      for(const side of ['near','far']) result({...verify(operation,out[side]),side})
    }else result(verify(operation,out))
    return out
  }
  const edit=(source,endpoint,target)=>({kind:'extendTrim',source,endpoint,target})
  const reject=g=>assert.equal(exact(g).ok,false,JSON.stringify(g))
  const raw=result({op:'bezier',...input})
  assert.equal(raw.certificate,undefined)
  const original=processCurve(root)
  assert.deepEqual(original.path,{kind:'bezierCurve',segments:raw.segments,length:raw.length})
  const reversed=processCurve({kind:'reverse',source:original})
  assert.equal(reversed.path.segments[0].control1.x,7)
  const op=edit(reversed,'start',[12,0])
  const moved=processCurve(op)
  assert.equal(moved.path.segments[0].control1.x,15)
  assert.equal(moved.path.length,12.9375)
  for(const change of [{target:[13,0]},{endpoint:'end'},{source:original},{source:processCurve({kind:'reverse',source:original})}]){
    reject(verify({...op,...change},moved))
  }
  reject(verify(op,{...moved,path:{...moved.path,length:13}}))
  const altered=structuredClone(moved)
  altered.path.segments[0].control1.x=15.000000000000002
  reject(verify(op,altered))
  reject(request(edit(altered,'end',[-2,0])))
  reject({op:'extendTrim',source:original.path,endpoint:'start',target:[-2,0]})
  const split={kind:'split',source:original,at:[5,0]}
  const {near,far}=processCurve(split)
  reject({...verify(split,near),side:'far'})
  reject({...verify({...split,at:[6,0]},near),side:'near'})
  close(processCurve(edit(near,'start',[-2,0])).path.segments[0].control1.x,-0.5)
  close(processCurve(edit(far,'end',[12,0])).path.segments[0].control2.x,10.5)
  const trimmed=processCurve(edit(original,'end',[5,0]))
  close(trimmed.path.segments[0].control1.x,1.5)
  const again=processCurve(edit(trimmed,'start',[2,0]))
  close(again.path.length,3)
  close(processCurve(edit(again,'end',[12,0])).path.length,10)
  result(verify(root,original))
  result(verify(edit(original,'end',[5,0]),trimmed))
  const zero={...root,startLength:0}
  const a=processCurve(zero)
  const b=processCurve({...zero,startAngle:90})
  assert.deepEqual(a.path,b.path)
  reject(verify(zero,b))
  reject(request(edit(a,'start',[0,2])))
  const up=processCurve(edit(b,'start',[0,2]))
  close(xy(up.path.segments[0].control1),[0,2])
  const vertical=processCurve({...split,source:b}).near
  close(xy(processCurve(edit(vertical,'start',[0,2])).path.segments[0].control1),[0,2])
  const same=processCurve(edit(a,'end',[12,0]))
  reject(verify(edit(b,'end',[12,0]),same))
  const negativeEnd=processCurve({...root,endLength:-3})
  close(processCurve(edit(negativeEnd,'end',[15,0])).path.segments[0].control2.x,18)
  const negative=processCurve({...root,startLength:-3})
  close(processCurve(edit(negative,'start',[-5,0])).path.segments[0].control1.x,-8)
  for(const source of [{path:a.path},{...a,startHandleAngleDeg:0},{...a,path:original.path},
    {...a,certificate:{...a.certificate,instance:'a'.repeat(32)}},{...a,path:{...a.path,length:11}}]){
    reject(request(edit(source,'start',[-2,0])))
  }
  reject(request({...root,startLength:undefined}))
  reject(request(edit(original,'start',[10,0])))
  reject(request(edit(original,'start',[-2,0.002])))
  result({op:'ordinaryRelease',certificate:a.certificate})
  const fresh=processCurve(zero)
  assert.equal(fresh.certificate.ordinarySlot,a.certificate.ordinarySlot)
  reject(request(edit(a,'end',[12,0])))
  reject(verify(edit(a,'end',[12,0]),same))
  result(verify(zero,fresh))
})

test('Bezier split reserves both slots and a full pool refuses unproven edits',async()=>{
  const h=await host()
  const instance='b'.repeat(32)
  const {exact,result}=bezierTransport(h)
  result({op:'nativePathInit',instance})
  const input={start:[0,0],startAngle:0,startLength:3,intermediates:[],end:[10,0],endAngle:0,endLength:3}
  const raw={op:'bezier',...input}
  const request=operation=>({op:'bezierProcess',operation})
  const root=request({kind:'construct',...input})
  const source=result(root)
  const edit=request({kind:'extendTrim',source,endpoint:'start',target:[-2,0]})
  for(let i=1;i<4095;i++) result(root)
  assert.equal(exact(request({kind:'split',source,at:[5,0]})).error.includes("capacity"),true)
  assert.equal(result({op:'ordinaryStats',instance}).entries,4095)
  const last=result(edit)
  assert.equal(last.certificate.generation,'4096')
  assert.equal(exact(edit).error.includes("capacity"),true)
  assert.equal(exact(root).error.includes("capacity"),true)
  assert.equal(result(raw).certificate,undefined)
  result({op:'ordinaryRelease',certificate:last.certificate})
  assert.equal(result(edit).path.length,12)
})

test('retained edge binds ordered sources and publishes both mixed results or neither',async()=>{
  const h=await host()
  const exact=g=>h.raw('{"version":1,"geometry":'+JSON.stringify(g,(_k,v)=>typeof v==='number'?String(v):v)+'}')
  const result=g=>{const r=exact(g);assert.equal(r.ok,true,JSON.stringify(r));return r.geometry}
  const instance='3692eeeeeeeeeeeeeeeeeeeeeeeeeeee'
  result({op:'nativePathInit',instance})
  const stats=()=>result({op:'nativePathStats',instance})
  const offset=(start,end,distance=2)=>{
    const g=result({op:'segment',start,end})
    const line={kind:'line',start:{x:start[0],y:start[1]},end:{x:end[0],y:end[1]},
      length:g.length,startAngleDeg:g.startAngle,endAngleDeg:g.endAngle}
    return result({op:'offsetLine',sources:[line],distance,side:'right',closed:false,
      suppressTrimWarnings:false,retention:'required'})
  }
  const horizontal=()=>offset([0,0],[10,0])
  const root=horizontal(), guide=offset([0,1],[0,8])
  const joined=result({op:'join',paths:[guide.reference],closed:false,retention:'required'})
  const operation={sources:[root.reference,joined.reference],endpoints:['start','start'],intersectionIndex:0}
  const request={op:'retainedEdge',operation}
  const pair=result(request)
  const [a,b]=pair.outputs
  assert.deepEqual(pair.target,[2,-2])
  assert.deepEqual(pair.outputs.map(o=>[o.path.kind,o.path.length,xy(o.path.start)]),
    [['offsetLine',8,[2,-2]],['joinedPath',10,[2,-2]]])
  assert.equal(b.offsetDerived,true)
  assert.equal(new Set([...operation.sources,a.reference,b.reference].map(r=>r.generation)).size,4)
  const receipts=p=>p.outputs.map(({reference,path,measurement})=>({reference,path,measurement}))
  const verify={op:'verifyRetainedEdge',operation,target:pair.target,outputs:receipts(pair)}
  result(verify)
  const again=result(request)
  const secondGuide=offset([5,-7],[3,1],Math.sqrt(17))
  const second=result({...request,operation:{...operation,sources:[a.reference,secondGuide.reference],endpoints:['end','end']}})
  assert.deepEqual([xy(second.outputs[0].path.start),xy(second.outputs[0].path.end),second.outputs[0].path.length],
    [[2,-2],[7.999999999999999,-2],5.999999999999999])
  const u=result({op:'polyline',points:[[0,-6],[0,4],[10,4],[10,-6]],closed:false}).path
  const crossing=result({op:'offsetLine',sources:[u],distance:2,side:'right',closed:false,
    suppressTrimWarnings:false,retention:'required'})
  for(const intersectionIndex of [0,1]){
    const ordered={...operation,sources:[root.reference,crossing.reference],intersectionIndex}
    const hit=result({...request,operation:ordered})
    close(hit.target,[intersectionIndex===0?2:8,-2])
    result({...verify,operation:ordered,target:hit.target,outputs:receipts(hit)})
  }
  result(verify)
  const parallel=offset([0,4],[10,4]), duplicate=horizontal(), collapse=offset([0,-2],[0,8])
  const before=stats()
  const reject=changes=>assert.equal(exact({...request,operation:{...operation,...changes}}).ok,false)
  for(const intersectionIndex of [-1,0.5,1])reject({intersectionIndex})
  for(const other of [root.reference,parallel.reference,duplicate.reference,joined.path,
    {...joined.reference,generation:root.reference.generation}])reject({sources:[root.reference,other]})
  reject({sources:[root.reference,collapse.reference],endpoints:['start','end']})
  const [first,last]=verify.outputs
  for(const change of [
    {target:[3,-2]}, {operation:{...operation,intersectionIndex:1}},
    {operation:{...operation,endpoints:['start','end']}},
    {operation:{...operation,sources:[duplicate.reference,joined.reference]}},
    {outputs:[first,receipts(again)[1]]}, {outputs:[last,first]},
    {outputs:[first,{...last,path:{...last.path,length:11}}]},
    {outputs:[first,{...last,measurement:{...last.measurement,contributions:[11]}}]}
  ])assert.equal(exact({...verify,...change}).ok,false)
  assert.deepEqual(stats(),before)
  let spare
  for(let i=before.entries;i<4095;i++)spare=horizontal().reference
  const oneFree=stats()
  assert.match(exact(request).error,/capacity/)
  assert.deepEqual(stats(),oneFree)
  result(verify)
  result({op:'nativePathRelease',reference:spare})
  const retry=result(request)
  assert.equal(BigInt(retry.outputs[0].reference.generation),BigInt(spare.generation)+1n)
  assert.equal(stats().entries,4096)
  result({op:'nativePathRelease',reference:joined.reference})
  assert.equal(exact(verify).ok,false)
  result({op:'nativePathDispose',instance})
})

test('edge accepts certified primitives, joins and signed curves across both native pools',async()=>{
  const h=await host()
  const exact=g=>h.raw('{"version":1,"geometry":'+JSON.stringify(g,(_k,v)=>typeof v==='number'?(Object.is(v,-0)?'-0':String(v)):v)+'}')
  const run=g=>{const r=exact(g);assert.equal(r.ok,true,JSON.stringify(r));return r.geometry}
  const reject=g=>assert.equal(exact(g).ok,false,JSON.stringify(g))
  const instance='3692'.repeat(8)
  run({op:'nativePathInit',instance})
  const stats=()=>['ordinaryStats','nativePathStats'].map(op=>run({op,instance}).entries)
  const primitive=construction=>{
    const issued=run({op:'certifiedPrimitive',construction})
    run({op:'verifyCertifiedPrimitive',construction,...issued})
    return issued
  }
  const line=(start,end)=>primitive({op:'segment',start,end})
  const guide=x=>line([x,-4],[x,12])
  const root=line([0,0],[10,0]), vertical=guide(6), other=guide(6)
  const arc=primitive({op:'arc',center:[0,0],radius:10,startAngle:0,endAngle:90,direction:'counterclockwise'})
  const join=run({op:'join',paths:[root.path],closed:false,certificate:'ordinary'})
  const joined={path:join.path,certificate:join.certificate}
  const curve=run({op:'bezierProcess',operation:{kind:'construct',start:[0,0],startAngle:0,startLength:-3,
    intermediates:[],end:[10,0],endAngle:0,endLength:3}})
  const offset=()=>run({op:'offsetLine',sources:[root.path],distance:2,side:'right',closed:false,
    suppressTrimWarnings:false,retention:'required'}).reference
  const off=offset()
  const request=(a,b,endpoints=['end','start'],intersectionIndex=0)=>({op:'retainedEdge',
    operation:{sources:[a,b],endpoints,intersectionIndex}})
  const pair=req=>{
    const {target,outputs}=run(req)
    const verify={op:'verifyRetainedEdge',operation:req.operation,target,
      outputs:outputs.map(o=>o.reference?{reference:o.reference,path:o.path,measurement:o.measurement}:o)}
    run(verify)
    return verify
  }
  reject({op:'verifyCertifiedPrimitive',construction:{op:'polarLine',start:[0,0],angle:0,length:10},...root})
  primitive({op:'polarLine',start:[0,0],angle:0,length:10})
  primitive({op:'through',point1:[10,0],point2:[0,10],point3:[-10,0],startAngle:0,endAngle:90})
  const tangentConstruction={op:'commonTangent',first:arc,second:primitive({op:'arc',center:[20,0],radius:10,
    startAngle:0,endAngle:90,direction:'counterclockwise'}),kind:'external',side:'left'}
  const tangent=primitive(tangentConstruction)
  assert.deepEqual(pair(request(tangent,vertical)).target,[6,10])
  reject({op:'verifyCertifiedPrimitive',construction:{op:'segment',start:[0,10],end:[20,10]},...tangent})
  reject({op:'verifyCertifiedPrimitive',construction:{...tangentConstruction,side:'right'},...tangent})
  const ordinary=pair(request(root,vertical))
  assert.deepEqual(ordinary.target,[6,0])
  assert.deepEqual(ordinary.outputs.map(o=>o.path.length),[6,12])
  assert.deepEqual(pair(request(ordinary.outputs[0],guide(2),['start','start'])).outputs[0].path.length,4)
  assert.deepEqual(pair(request(arc,vertical)).target,[6,8])
  const j=pair(request(joined,vertical)).outputs[0]
  assert.equal(run({op:'ordinaryExtendTrim',...j,endpoint:'start',target:[2,0]}).path.length,4)
  const c=pair(request(curve,guide(12),['end','start'])).outputs[0]
  assert.equal(c.path.segments[0].control1.x,-3)
  assert.equal(run({op:'bezierProcess',operation:{kind:'extendTrim',source:c,endpoint:'start',target:[-6,0]}}).path.segments[0].control1.x,-9)
  const retainedGuide=run({op:'offsetLine',sources:[guide(10).path],distance:2,side:'right',closed:false,
    suppressTrimWarnings:false,retention:'required'}).reference
  const retainedJoin=run({op:'join',paths:[retainedGuide],closed:false,retention:'required'}).reference
  assert.deepEqual(pair(request(curve,retainedJoin)).outputs[0].path,c.path)
  assert.deepEqual(pair(request(joined,retainedGuide)).target,[12,0])
  const mixed=request(vertical,off,['start','end'])
  const first=pair(mixed), again=pair(mixed)
  const flipped=structuredClone(first)
  assert.equal(flipped.outputs[1].path.start.x,0)
  flipped.outputs[1].path.start.x=-0
  reject(flipped)
  assert.deepEqual(first.target,[6,-2])
  assert.deepEqual(first.outputs.map(o=>o.path.length),[14,6])
  const midpoint=path=>run({op:'onLine',path,from:'start',placement:{kind:'ratio',value:.5}}).point
  assert.deepEqual(midpoint(first.outputs[1].reference),[3,-2])
  assert.deepEqual(midpoint(first.outputs[0].path),[6,5])
  assert.deepEqual(midpoint(off),[5,-2])
  assert.deepEqual(pair(request(off,vertical)).target,first.target)
  const parallel=guide(1),collapse=line([6,0],[6,5]),collapseMixed=line([6,-2],[6,5])
  const before=stats()
  for(const bad of [request(root,root),request(vertical,parallel),request(root,collapse,['end','end']),
    request(off,collapseMixed,['end','end']),request(root.path,vertical),request({...curve,path:root.path},vertical),request({...joined,path:curve.path},vertical),
    request({...vertical,path:{...vertical.path,length:17}},off),request(vertical,off,undefined,1),
    {op:'certifiedPrimitive',construction:{op:'reverse',path:root.path}}])reject(bad)
  for(const change of [{target:[5,-2]},{operation:request(other,off,['start','end']).operation},
    {operation:request(off,vertical).operation},{outputs:[first.outputs[0],again.outputs[1]]},
    {outputs:[{...first.outputs[0],path:{...first.outputs[0].path,length:13}},first.outputs[1]]}])reject({...first,...change})
  assert.deepEqual(stats(),before)
  run({op:'ordinaryRelease',certificate:vertical.certificate})
  reject(first)
  reject(mixed)
  const retry=request(other,off,['start','end'])
  let last
  for(let i=stats()[0];i<4096;i++)last=guide(3)
  const full=stats()
  assert.match(exact(retry).error,/capacity/)
  assert.deepEqual(stats(),full)
  run({op:'ordinaryRelease',certificate:last.certificate})
  assert.match(exact(request(root,other)).error,/capacity/)
  const success=pair(retry)
  assert.equal(BigInt(success.outputs[1].reference.generation),BigInt(last.certificate.generation)+1n)
  run({op:'ordinaryRelease',certificate:success.outputs[0].certificate})
  let spare
  for(let i=stats()[1];i<4096;i++)spare=offset()
  const retainedFull=stats()
  assert.match(exact(retry).error,/capacity/)
  assert.deepEqual(stats(),retainedFull)
  run({op:'nativePathRelease',reference:spare})
  assert.equal(BigInt(pair(retry).outputs[1].reference.generation),BigInt(spare.generation)+1n)
  run({op:'nativePathDispose',instance})
})

async function certifiedHost(){
  const h=await host()
  const exact=g=>h.raw('{"version":1,"geometry":'+JSON.stringify(g,(_k,v)=>typeof v==='number'?(Object.is(v,-0)?'-0':String(v)):v)+'}')
  const run=g=>{const r=exact(g);assert.equal(r.ok,true,JSON.stringify(r));return r.geometry}
  const reject=g=>assert.equal(exact(g).ok,false,JSON.stringify(g))
  run({op:'nativePathInit',instance:'3692'.repeat(8)})
  const derive=operation=>{
    const out=run({op:'ordinaryDerive',operation})
    if(operation.kind==='split'){
      for(const side of ['near','far']){
        const verify={op:'ordinaryVerifyDerived',operation,side,...out[side]}
        run(verify)
        reject({...verify,side:side==='near'?'far':'near'})
      }
    }else run({op:'ordinaryVerifyDerived',operation,...out})
    return out
  }
  return {run,reject,derive}
}

test('simple certificates chain through native edits, split sides and edge outputs',async()=>{
  const {run,reject,derive}=await certifiedHost()
  const issue=construction=>run({op:'certifiedPrimitive',construction})
  const guide=issue({op:'segment',start:[6,-4],end:[6,12]})
  const edge=source=>({op:'retainedEdge',operation:{sources:[source,guide],endpoints:['end','start'],intersectionIndex:0}})
  for(const arc of [false,true]){
    const construction=arc?{op:'arc',center:[0,0],radius:10,startAngle:0,endAngle:90,direction:'counterclockwise'}
      :{op:'segment',start:[0,0],end:[10,0]}
    const source=issue(construction)
    const operation={kind:'extendTrim',source,endpoint:'end',target:arc?[-10,0]:[8,0]}
    const moved=derive(operation)
    close(moved.path.length,arc?10*Math.PI:8)
    const verify={op:'ordinaryVerifyDerived',operation,...moved}
    for(const change of [{source:issue(construction)},{target:[operation.target[0],-0]},{endpoint:'start'}]){
      reject({...verify,operation:{...operation,...change}})
    }
    reject({...verify,path:source.path})
    reject(edge({...source,path:moved.path}))
    reject({op:'ordinaryDerive',operation:{...operation,source:{path:source.path}}})
    reject({op:'onLine',path:moved.path,certificate:null,from:'start',placement:{kind:'ratio',value:.5}})
    const reverse=derive({kind:'reverse',source:moved})
    const split=derive({kind:'split',source:reverse,at:arc?[0,10]:[4,0]})
    close(split.near.path.length,arc?5*Math.PI:4)
    close(split.far.path.length,arc?5*Math.PI:4)
    const target=arc?[6,8]:[6,0]
    for(const input of [moved,reverse,split.far]){
      const pair=run(edge(input))
      close(pair.target,target)
      const child=pair.outputs[0]
      const at=run({op:'onLine',...child,from:'start',placement:{kind:'ratio',value:.5}}).point
      const halves=derive({kind:'split',source:child,at})
      close(halves.near.path.length,child.path.length/2)
      close(halves.far.path.length,child.path.length/2)
      const back=derive({kind:'reverse',source:child})
      close(xy(back.path.start),target)
      const next=derive({kind:'extendTrim',source:child,endpoint:'end',target:arc?[8,6]:[7,0]})
      close(xy(next.path.end),arc?[8,6]:[7,0])
    }
    run({op:'ordinaryRelease',certificate:moved.certificate})
    issue(construction)
    reject(verify)
    reject(edge(moved))
    reject({op:'ordinaryDerive',operation:{kind:'reverse',source:moved}})
  }
})

test('verified ordinary traversal preserves unwrapped arcs across reversal, nesting, edits and splits',async()=>{
  const {run,reject,derive}=await certifiedHost()
  const mid={op:'onLine',from:'start',placement:{kind:'ratio',value:.5}}
  for(const sign of [1,-1]){
    const path=run({op:'arc',center:[0,0],radius:10,startAngle:sign===1?350:10,
      endAngle:sign===1?400:-40,direction:sign===1?'counterclockwise':'clockwise'}).path
    const source=run({op:'join',paths:[path],closed:false,certificate:'ordinary'})
    const back=derive({kind:'reverse',source})
    const nested=derive({kind:'join',paths:[back],closed:false})
    assert.equal(back.path.segments[0].startAngleDeg,sign===1?400:-40)
    const point=[10*Math.cos(Math.PI/12),sign*10*Math.sin(Math.PI/12)]
    const distance={op:'pathDistance',point1:xy(back.path.start),point2:xy(back.path.end)}
    for(const query of [mid,distance]){
      reject({...query,path:back.path})
      reject({...query,...back,certificate:source.certificate})
    }
    const tampered=structuredClone(nested)
    tampered.path.segments[0].startAngleDeg+=360
    reject({...mid,...tampered})
    reject({op:'ordinaryLength',...tampered})
    reject({op:'tangentAngle',...tampered,point})
    for(const receipt of [back,nested]){
      close(run({...mid,...receipt}).point,point)
      close(run({...distance,...receipt}).value,50*Math.PI/18)
      assert.equal(run({op:'ordinaryLength',...receipt}).value,source.path.length)
      close(run({op:'tangentAngle',...receipt,point}).value,sign===1?285:75)
    }
    const moved=run({op:'ordinaryExtendTrim',...nested,endpoint:'end',target:[10,0]})
    close(run({op:'ordinaryLength',...moved}).value,40*Math.PI/18)
    const split=derive({kind:'split',source:moved,at:run({...mid,...moved}).point})
    for(const half of [split.near,split.far]){
      close(run({op:'pathDistance',...half,point1:xy(half.path.start),point2:xy(half.path.end)}).value,20*Math.PI/18)
    }
    run({op:'ordinaryRelease',certificate:back.certificate})
    reject({...mid,...back})
  }
})

test('certified consumers use stored arc angles and reject swapped, stale and raw operands',async()=>{
  const {run,reject,derive}=await certifiedHost()
  const issue=construction=>run({op:'certifiedPrimitive',construction})
  const axis=issue({op:'segment',start:[0,0],end:[20,0]})
  const line=derive({kind:'reverse',source:axis})
  const distance={op:'lineDistance',line,point:[3,4]}
  assert.equal(run(distance).value,4)
  assert.deepEqual(run({...distance,line:line.path}),run(distance))
  const offset=source=>({op:'offsetLine',sources:[source],distance:1,side:'right',closed:false,suppressTrimWarnings:false,retention:'required'})
  const other=issue({op:'arc',center:[30,0],radius:10,startAngle:0,endAngle:90,direction:'counterclockwise'})
  for(const sign of [1,-1]){
    const source=issue({op:'arc',center:[0,0],radius:10,startAngle:sign===1?350:10,
      endAngle:sign===1?400:-40,direction:sign===1?'counterclockwise':'clockwise'})
    const arc=derive({kind:'reverse',source})
    const joined=derive({kind:'join',paths:[arc],closed:false})
    const angle={op:'lineAngle',line1:joined,endpoint1:'start',line2:axis,endpoint2:'end'}
    const hit={op:'intersection',line1:line,line2:joined,index:0,extensions:false}
    const tangent={op:'commonTangent',first:arc,second:other,kind:'external',side:'left'}
    const normal={op:'tangentOffset',base:[10,0],line:joined,distance:1,mode:{kind:'angle',angle:90}}
    close(run(angle).value,50)
    close(run(hit).point,[10,0])
    close(run(normal).point,[10+sign,0])
    close(run(tangent).length,30)
    reject({...tangent,first:joined})
    reject({...distance,line:arc})
    reject({...normal,mode:{kind:'curveSide',side:'convex'}})
    for(const retention of [undefined,'ifCapacity'])reject({...offset(joined),retention})
    const retained=run(offset(joined))
    close(retained.path.length,(10-sign)*50*Math.PI/180)
    close(run({...angle,line1:retained.reference}).value,50)
    const halves=derive({kind:'split',source:arc,at:[10,0]})
    assert.equal(halves.near.path.startAngleDeg,arc.path.startAngleDeg)
    assert.equal(halves.far.path.startAngleDeg,sign===1?360:0)
    for(const [query,key] of [[angle,'line1'],[hit,'line2'],[normal,'line'],[offset(joined),'sources']]){
      for(const invalid of [joined.path,{...joined,certificate:axis.certificate},{...joined,certificate:null}]){
        reject({...query,[key]:key==='sources'?[invalid]:invalid})
      }
    }
    run({op:'ordinaryRelease',certificate:joined.certificate})
    for(const query of [angle,hit,normal,offset(joined)])reject(query)
    run({op:'ordinaryRelease',certificate:arc.certificate})
    reject(tangent)
  }
  const retained=run(offset(axis))
  const tail=issue({op:'segment',start:[20,-1],end:[25,-1]})
  const join={op:'join',paths:[retained.reference,tail],closed:false,retention:'required'}
  const mixed=run(join)
  assert.equal(mixed.path.length,25)
  assert.equal(mixed.offsetDerived,true)
  reject({...join,paths:[tail]})
  reject({...join,paths:[retained.reference,{...tail,certificate:axis.certificate}]})
  run({op:'ordinaryRelease',certificate:line.certificate})
  reject(distance)
})

test('signed Bezier receipts feed feature, traversal, join and extraction owners without raw admission',async()=>{
  const {run,reject,derive}=await certifiedHost()
  const process=operation=>run({op:'bezierProcess',operation})
  const original=process({kind:'construct',start:[0,0],startAngle:-90,startLength:-10,
    end:[10,0],endAngle:270,endLength:10,intermediates:[]})
  const source=process({kind:'reverse',source:original})
  const mid={op:'onLine',...source,from:'start',placement:{kind:'ratio',value:.5}}
  const length={op:'ordinaryLength',...source}
  const bulge={op:'bezierBulgePoint',source,segmentIndex:0}
  const extreme={op:'bezierExtremePoint',source,segmentIndex:0,direction:90}
  const point=[5,7.5]
  const normal={op:'tangentOffset',line:source,base:point,mode:{kind:'curveSide',side:'convex'},distance:1}
  close(run(bulge).point,point)
  close(run(extreme).point,point)
  close(run(normal).point,[5,8.5])
  close(run(mid).point,point)
  assert.equal(run(length).value,original.path.length)
  close(run({op:'tangentAngle',...source,point}).value,180)
  close(run({op:'pathDistance',...source,point1:[10,0],point2:[0,0]}).value,source.path.length)
  const joined=derive({kind:'join',paths:[source],closed:false})
  const extracted=derive({kind:'extract',source,left:{kind:'start'},right:{kind:'end'}})
  assert.deepEqual(joined.path.segments,extracted.path.segments)
  close(run({...normal,line:joined}).point,[5,8.5])
  reject({...bulge,source:joined})
  reject({op:'ordinaryDerive',operation:{kind:'reverse',source}})
  const invalid=structuredClone(source)
  invalid.path.segments[0].control1.x+=1e-12
  for(const bad of [invalid,{...source,certificate:original.certificate},{...source,certificate:null}]){
    reject({...mid,...bad})
    reject({...bulge,source:bad})
    reject({op:'ordinaryDerive',operation:{kind:'join',paths:[bad],closed:false}})
  }
  run({op:'ordinaryRelease',certificate:source.certificate})
  for(const query of [mid,length,bulge,extreme,normal])reject(query)
})

test('exact retained follow-ups preserve legacy signed arc angles, split contributions and live origin',async()=>{
  const {run,reject,derive}=await certifiedHost()
  for(const sign of [1,-1]){
    const root=run({op:'certifiedPrimitive',construction:{op:'arc',center:[0,0],radius:10,
      startAngle:sign===1?350:10,endAngle:sign===1?400:-40,direction:sign===1?'counterclockwise':'clockwise'}})
    const arc=derive({kind:'reverse',source:root})
    const offset={op:'offsetLine',sources:[arc],distance:1,side:'right',closed:false,suppressTrimWarnings:false,retention:'required'}
    const stats=()=>run({op:'nativePathStats',instance:'3692'.repeat(8)})
    const before=stats()
    for(const retention of [undefined,'ifCapacity'])reject({...offset,retention})
    assert.deepEqual(stats(),before)
    const original=run(offset)
    for(const retention of [undefined,'ifCapacity'])reject({...offset,sources:[original.reference],exact:true,retention})
    const reverse={op:'reverse',path:original.reference,exact:true}
    const back=run(reverse)
    const angle=sign===1?-10:370
    assert.equal(back.path.segments[0].startAngleDeg,angle)
    assert.equal(back.path.length,original.path.length)
    const bounded=run({op:'reverse',path:original.reference})
    close(bounded.path.segments[0].startAngleDeg,sign===1?350:10)
    assert.equal(bounded.reference,undefined)
    reject({...reverse,path:original.path})
    reject({...offset,sources:[original.path],exact:true})
    const join={op:'join',paths:[back.reference],closed:false,retention:'required',exact:true}
    const joined=run(join)
    assert.deepEqual(joined.path.segments,back.path.segments)
    const x=10-sign
    for(const receipt of [back,joined]){
      const source=receipt.reference
      const split={op:'split',source,at:[x,0],retention:'required',exact:true}
      const halves=run(split)
      reject({...split,source:receipt.path})
      assert.equal(halves.near.path.segments[0].startAngleDeg,angle)
      for(const half of [halves.near,halves.far]){
        assert.deepEqual(half.measurement,{contributions:[half.path.length],reverseSum:false})
        const reversed=run({...reverse,path:half.reference})
        assert.equal(reversed.measurement.reverseSum,true)
        assert.equal(reversed.path.length,half.path.length)
      }
      const interval=run({op:'extract',source,left:{kind:'start'},right:{kind:'end'},retention:'required'})
      assert.equal(interval.path.segments[0].startAngleDeg,angle)
      const again=run({...offset,sources:[source],exact:true})
      close(again.path.length,10*50*Math.PI/180)
    }
    run({op:'nativePathRelease',reference:back.reference})
    reject(join)
  }
})

test('signed edge results remain typed through edits and subsequent native consumers',async()=>{
  const {run,reject,derive}=await certifiedHost()
  const process=operation=>run({op:'bezierProcess',operation})
  const guide=x=>run({op:'certifiedPrimitive',construction:{op:'segment',start:[x,-4],end:[x,12]}})
  const curve=process({kind:'construct',start:[0,0],startAngle:0,startLength:-3,
    intermediates:[],end:[10,0],endAngle:0,endLength:3})
  const edge=run({op:'retainedEdge',operation:{sources:[curve,guide(12)],endpoints:['end','start'],intersectionIndex:0}})
  const source=process({kind:'extendTrim',source:edge.outputs[0],endpoint:'start',target:[-6,0]})
  assert.equal(source.path.segments[0].control1.x,-9)
  const vertical=guide(5)
  const hit={op:'intersection',line1:source,line2:vertical,index:0,extensions:false}
  close(run(hit).point,[5,0])
  const angle={op:'lineAngle',line1:source,endpoint1:'start',line2:vertical,endpoint2:'end'}
  assert.equal(run(angle).value,90)
  const joined=derive({kind:'join',paths:[source],closed:false})
  assert.equal(joined.path.segments[0].control1.x,-9)
  const moved=run({op:'ordinaryExtendTrim',...joined,endpoint:'end',target:[14,0]})
  close(run({...hit,line1:moved}).point,[5,0])
  assert.equal(run({op:'ordinaryLength',...moved}).value,moved.path.length)
  const tampered=structuredClone(source)
  tampered.path.segments[0].start.y=-0
  assert.equal(source.path.segments[0].start.y,0)
  for(const line1 of [tampered,{...source,certificate:vertical.certificate},
    {...source,certificate:{...source.certificate,ordinarySlot:'00'}},{...source,extra:0}]){
    reject({...angle,line1})
    reject({...hit,line1})
  }
  reject({op:'bezierProcess',operation:{kind:'reverse',source:joined}})
  reject({op:'ordinaryDerive',operation:{kind:'extract',source:{path:source.path,certificate:null},left:{kind:'start'},right:{kind:'end'}}})
})

test('exact native receipts bind live origins, ordered operands, station and one publication',async()=>{
  const {run,reject}=await certifiedHost()
  const receipt=({reference,path,measurement})=>({reference,path,measurement})
  const verify=(operation,...results)=>({op:'nativePathVerifyExact',operation,outputs:results.map(receipt)})
  const issue=(x,y)=>run({op:'certifiedPrimitive',construction:{op:'segment',start:[x,0],end:[y,0]}})
  const a=issue(0,10),duplicate=issue(0,10),b=issue(10,20)
  const operation={kind:'offsetLine',sources:[a,b],distance:2,side:'right',closed:false,suppressTrimWarnings:false}
  const execute=({kind,...fields})=>run({op:kind,...fields,retention:'required'})
  const offset=execute(operation),other=execute(operation)
  const check=verify(operation,offset)
  run(check)
  const raw=execute({...operation,sources:[a.path,b.path]})
  assert.deepEqual(raw.path,offset.path)
  reject(verify(operation,raw))
  reject(verify(operation,{...offset,reference:{...offset.reference,generation:other.reference.generation}}))
  for(const change of [{sources:[duplicate,b]},{sources:[b,a]},{distance:2.0000000000000004},
    {closed:true},{side:'left'},{suppressTrimWarnings:true}])reject(verify({...operation,...change},offset))
  const changed=structuredClone(a)
  changed.path.start.x=-0
  reject(verify({...operation,sources:[changed,b]},offset))
  const reverse={kind:'reverse',path:offset.reference}
  const back=run({op:'reverse',exact:true,path:offset.reference})
  run(verify(reverse,back))
  reject(verify({...reverse,path:other.reference},back))
  reject(verify({...reverse,direction:'clockwise'},back))
  reject(verify(reverse,offset))
  const join={kind:'join',paths:[offset.reference,back.reference],closed:false}
  const joined=run({op:'join',paths:join.paths,closed:false,exact:true,retention:'required'})
  run(verify(join,joined))
  reject(verify({...join,paths:[...join.paths].reverse()},joined))
  reject(verify({...join,closed:true},joined))
  const split={op:'split',source:offset.reference,at:[5,-2],exact:true,retention:'required'}
  const {near,far,station}=run(split),again=run(split)
  assert.deepEqual(station,{segmentIndex:0,t:0.5})
  const cut={kind:'split',source:split.source,at:split.at,station}
  const pair=verify(cut,near,far)
  run(pair)
  for(const change of [{source:other.reference},{at:[6,-2]},{station:{...station,t:0.5000000000000001}},
    {station:{...station,segmentIndex:-0}}])reject(verify({...cut,...change},near,far))
  reject(verify(cut,near))
  reject(verify(cut,far,near))
  reject(verify(cut,near,again.far))
  reject(verify(cut,{...near,path:{...near.path,length:4}},far))
  reject(verify(cut,{...near,measurement:undefined},far))
  reject(verify(cut,near,{...far,measurement:{...far.measurement,reverseSum:true}}))
  const measured=run({op:'reverse',path:far.reference,exact:true})
  run(verify({kind:'reverse',path:far.reference},measured))
  reject(verify({kind:'reverse',path:far.reference},{...measured,measurement:far.measurement}))
  run({op:'ordinaryRelease',certificate:a.certificate})
  issue(0,10)
  reject(check)
  run({op:'nativePathRelease',reference:offset.reference})
  execute({...operation,sources:[duplicate,b]})
  reject(pair)
  reject(verify(reverse,back))
  reject(verify(join,joined))
  run({op:'nativePathRelease',reference:measured.reference})
  run({op:'reverse',path:far.reference,exact:true})
  reject(verify({kind:'reverse',path:far.reference},measured))
})

test('certified presentation preserves exact native geometry and public directions without raw revalidation',async()=>{
  const h=await host(),instance='3692abcdef0123456789abcdef012345'
  const exact=g=>h.raw('{"version":1,"geometry":'+JSON.stringify(g,(_k,v)=>typeof v==='number'?(Object.is(v,-0)?'-0':String(v)):v)+'}')
  const run=geometry=>{const r=exact(geometry);assert.equal(r.ok,true,JSON.stringify(r));return r.geometry}
  run({op:'nativePathInit',instance})
  const issued=run({op:'certifiedPrimitive',construction:{op:'arc',center:[0,0],radius:10,startAngle:350,endAngle:40,direction:'counterclockwise'}})
  const reversed=run({op:'ordinaryDerive',operation:{kind:'reverse',source:issued}})
  const view=run({op:'ordinaryPresentation',...reversed})
  assert.deepEqual(view.path,reversed.path)
  assert.equal(view.direction,'clockwise')
  assert.ok(view.presentationStartAngleDeg>=0&&view.presentationStartAngleDeg<=360)
  const c=run({op:'bezierProcess',operation:{kind:'construct',start:[0,0],startAngle:0,startLength:-3,intermediates:[],end:[10,0],endAngle:0,endLength:3}})
  const moved=run({op:'bezierProcess',operation:{kind:'extendTrim',source:c,endpoint:'start',target:[-6,0]}})
  const curve=run({op:'ordinaryPresentation',...moved})
  assert.deepEqual(curve.segments,moved.path.segments)
  assert.equal(curve.length,moved.path.length)
  assert.ok(Number.isFinite(curve.publicStartAngle))
  const altered=structuredClone(moved);assert.ok(moved.path.segments[0].start.y===0);altered.path.segments[0].start.y=Object.is(moved.path.segments[0].start.y,-0)?0:-0
  assert.equal(exact({op:'ordinaryPresentation',...altered}).ok,false)
  assert.equal(h.call({op:'ordinaryPresentation',path:moved.path,certificate:reversed.certificate}).ok,false)
})

test('lazy joined arc replay binds both contours to the exact operation and live source',async()=>{
  const h=await host(),instance='3692abcdef0123456789abcdef012345'
  const exact=g=>h.raw('{"version":1,"geometry":'+JSON.stringify(g,(_k,v)=>typeof v==='number'?(Object.is(v,-0)?'-0':String(v)):v)+'}')
  const run=g=>{const r=exact(g);assert.equal(r.ok,true,JSON.stringify(r));return r.geometry}
  const reject=g=>assert.equal(exact(g).ok,false)
  run({op:'nativePathInit',instance})
  for(const [startAngle,endAngle,direction] of [[350,400,'counterclockwise'],[10,-40,'clockwise']]){
    const arc=run({op:'arc',center:[0,0],radius:10,startAngle,endAngle,direction})
    const make=()=>run({op:'join',paths:[arc.path],closed:false,certificate:'ordinary'})
    const source=make(),other=make()
    const operation={kind:'reverse',source}
    const raw=run({op:'reverse',path:source.path})
    const derived=run({op:'ordinaryDerive',operation,legacy:[source.path]})
    assert.equal(derived.path.segments[0].startAngleDeg,endAngle)
    assert.notEqual(raw.path.segments[0].startAngleDeg,endAngle)
    const proof={op:'ordinaryVerifyDerived',operation,...derived,legacy:raw}
    run(proof)
    reject({...proof,operation:{kind:'reverse',source:other}})
    reject({...proof,legacy:undefined})
    reject({...proof,path:raw.path})
    reject({...proof,legacy:{path:derived.path}})
    const nested={op:'ordinaryDerive',operation:{kind:'join',paths:[derived],closed:false},legacy:[raw.path]}
    run(nested)
    reject({...nested,legacy:[derived.path]})
    for(const path of [raw.path,derived.path]){
      const changed=structuredClone(path)
      changed.segments[0].center.y=-0
      assert.equal(path.segments[0].center.y,0)
      reject(path===raw.path?{...proof,legacy:{path:changed}}:{...proof,path:changed})
    }
    const view=run({op:'ordinaryPresentation',...derived})
    assert.deepEqual(view.path,derived.path)
    reject({op:'ordinaryPresentation',path:raw.path,certificate:derived.certificate})
  }
})

test('corner prerequisite polyline custody originates in the native constructor and exact derived operations',async()=>{
  const h=await host(),instance='3693abcdef0123456789abcdef012345'
  const exact=g=>h.raw('{"version":1,"geometry":'+JSON.stringify(g,(_k,v)=>typeof v==='number'?(Object.is(v,-0)?'-0':String(v)):v)+'}')
  const run=g=>{const r=exact(g);assert.equal(r.ok,true,JSON.stringify(r));return r.geometry}
  const reject=g=>assert.equal(exact(g).ok,false,JSON.stringify(g))
  run({op:'nativePathInit',instance})
  const stats=()=>run({op:'ordinaryStats',instance}).entries
  const construction={op:'polyline',points:[[0,0],[10,0],[10,8]],closed:false}
  const raw=run(construction),source=run({op:'certifiedPrimitive',construction})
  assert.deepEqual(source.path,raw.path)
  assert.deepEqual(run({op:'ordinaryPresentation',...source}),raw)
  run({op:'verifyCertifiedPrimitive',construction,...source})
  reject({op:'verifyCertifiedPrimitive',construction:{...construction,points:[[0,0],[10,0],[10,9]]},...source})
  const changed=structuredClone(source);changed.path.segments[0].end.x=9
  reject({op:'ordinaryPresentation',...changed})
  reject({op:'certifiedPrimitive',construction:{...construction,path:raw.path}})
  reject({op:'ordinaryDerive',operation:{kind:'reverse',source:{path:raw.path}}})
  const closedConstruction={...construction,closed:true}
  const closed=run({op:'certifiedPrimitive',construction:closedConstruction})
  assert.deepEqual(closed.path,run(closedConstruction).path)
  const reverseOperation={kind:'reverse',source}
  const reversedRaw=run({op:'reverse',path:raw.path})
  const reversed=run({op:'ordinaryDerive',operation:reverseOperation,legacy:[raw.path]})
  assert.deepEqual(reversed.path,reversedRaw.path)
  run({op:'ordinaryVerifyDerived',operation:reverseOperation,...reversed,legacy:reversedRaw})
  reject({op:'ordinaryVerifyDerived',operation:{...reverseOperation,source:closed},...reversed,legacy:reversedRaw})
  const splitOperation={kind:'split',source,at:[5,0]}
  const splitRaw=run({op:'split',source:raw.path,at:[5,0]})
  const split=run({op:'ordinaryDerive',operation:splitOperation,legacy:[raw.path]})
  for(const side of ['near','far']){
    assert.deepEqual(split[side].path,splitRaw[side].path)
    run({op:'ordinaryVerifyDerived',operation:splitOperation,side,...split[side],legacy:splitRaw[side]})
  }
  reject({op:'ordinaryVerifyDerived',operation:splitOperation,side:'far',...split.near,legacy:splitRaw.near})
  const extractOperation={kind:'extract',source,left:{kind:'start'},right:{kind:'point',value:[10,4]}}
  const extractRaw=run({op:'extract',source:raw.path,left:extractOperation.left,right:extractOperation.right})
  const extracted=run({op:'ordinaryDerive',operation:extractOperation,legacy:[raw.path]})
  assert.deepEqual(extracted.path,extractRaw.path)
  run({op:'ordinaryVerifyDerived',operation:extractOperation,...extracted,legacy:extractRaw})
  const guide=run({op:'certifiedPrimitive',construction:{op:'segment',start:[5,-5],end:[5,5]}})
  const count=stats()
  const edgeOperation={sources:[source,guide],endpoints:['end','start'],intersectionIndex:0}
  const edge=run({op:'retainedEdge',operation:edgeOperation})
  assert.deepEqual(edge.target,[5,0])
  assert.deepEqual(edge.outputs.map(o=>[o.path.kind,o.path.start,o.path.end,o.path.length]),[
    ['polyline',{x:0,y:0},{x:5,y:0},5],['line',{x:5,y:0},{x:5,y:5},5]
  ])
  assert.deepEqual(edge.outputs[0].path.segments.map(s=>[s.start,s.end]),[[{x:0,y:0},{x:5,y:0}]])
  assert.equal(edge.outputs[0].path.closed,false)
  const edgeProof={op:'verifyRetainedEdge',operation:edgeOperation,target:edge.target,outputs:edge.outputs}
  run(edgeProof)
  reject({...edgeProof,target:[5,1]})
  reject({...edgeProof,outputs:[{...edge.outputs[0],path:{...edge.outputs[0].path,length:6}},edge.outputs[1]]})
  const extendOperation={kind:'extendTrim',source,endpoint:'end',target:[10,9]}
  const extend=run({op:'ordinaryDerive',operation:extendOperation})
  assert.deepEqual([extend.path.kind,extend.path.start,extend.path.end,extend.path.length,extend.path.closed],
    ['polyline',{x:0,y:0},{x:10,y:9},19,false])
  assert.deepEqual(extend.path.segments.map(s=>[s.start,s.end]),[
    [{x:0,y:0},{x:10,y:0}],[{x:10,y:0},{x:10,y:9}]
  ])
  const extendProof={op:'ordinaryVerifyDerived',operation:extendOperation,...extend}
  run(extendProof)
  reject({...extendProof,operation:{...extendOperation,target:[10,9.5]}})
  reject({...extendProof,operation:{...extendOperation,source:closed}})
  assert.deepEqual(run({op:'ordinaryPresentation',...source}),raw)
  assert.equal(stats(),count+3)
  for(const output of [...edge.outputs,extend])run({op:'ordinaryRelease',certificate:output.certificate})
  reject({op:'retainedEdge',operation:{...edgeOperation,sources:[closed,guide]}})
  // Existing joined-receipt-only op still rejects standalone Polyline.
  reject({op:'ordinaryExtendTrim',...source,endpoint:'end',target:[10,9]})
  reject({op:'ordinaryDerive',operation:{...extendOperation,source:closed}})
  reject({op:'ordinaryDerive',operation:{...extendOperation,target:[11,9]}})
  assert.equal(stats(),count)
  run({op:'ordinaryRelease',certificate:source.certificate})
  reject({op:'ordinaryVerifyDerived',operation:reverseOperation,...reversed,legacy:reversedRaw})
  assert.deepEqual(run({op:'ordinaryPresentation',...reversed}),reversedRaw)
  for(const output of [closed,reversed,split.near,split.far,extracted,guide])run({op:'ordinaryRelease',certificate:output.certificate})
  assert.equal(stats(),0)
})

async function cornerHost(instance='3693'.repeat(8)){
  const h=await host()
  const exact=g=>h.raw('{"version":1,"geometry":'+JSON.stringify(g,(_k,v)=>typeof v==='number'?(Object.is(v,-0)?'-0':String(v)):v)+'}')
  const run=g=>{const r=exact(g);assert.equal(r.ok,true,r.error);return r.geometry}
  run({op:'nativePathInit',instance})
  const stats=()=>['ordinaryStats','nativePathStats'].map(op=>run({op,instance}))
  const reject=g=>{
    const before=stats()
    const r=exact(g)
    assert.equal(r.ok,false,g.op)
    assert.deepEqual(stats(),before)
    return r.error
  }
  const issue=construction=>run({op:'certifiedPrimitive',construction})
  const line=(start,end)=>issue({op:'segment',start,end})
  const poly=points=>issue({op:'polyline',points,closed:false})
  const release=o=>run(o.certificate?{op:'ordinaryRelease',certificate:o.certificate}:
    {op:'nativePathRelease',reference:o.reference??o})
  const request=(a,b,radius=10,endpoints=['end','start'],intersectionIndex=0)=>({
    op:'retainedCorner',operation:{sources:[a,b],endpoints,radius,intersectionIndex}})
  const packet=req=>{
    const {outputs}=run(req)
    const verify={op:'verifyRetainedCorner',operation:req.operation,outputs}
    run(verify)
    return verify
  }
  const dispose=()=>run({op:'nativePathDispose',instance})
  return {run,reject,stats,issue,line,poly,release,request,packet,dispose}
}

test('atomic corner preserves ordered tangencies, signed sweep and exact source angles',async()=>{
  const {run,reject,stats,line,release,request,packet,dispose}=await cornerHost()
  const initial=stats()
  for(const e1 of ['start','end'])for(const e2 of ['start','end']){
    const a=e1==='end'?line([0,0],[100,0]):line([100,0],[0,0])
    const b=e2==='start'?line([100,0],[100,100]):line([100,100],[100,0])
    for(const swap of [false,true]){
      const {outputs}=packet(swap?request(b,a,10,[e2,e1]):request(a,b,10,[e1,e2]))
      const [first,second,arc]=outputs.map(o=>o.path)
      assert.deepEqual(outputs.map(o=>o.path.kind),['line','line','arcLine'])
      close(xy(first[swap?e2:e1]),swap?[100,10]:[90,0])
      close(xy(second[swap?e1:e2]),swap?[90,0]:[100,10])
      assert.deepEqual(arc.start,first[swap?e2:e1])
      assert.deepEqual(arc.end,second[swap?e1:e2])
      close(xy(arc.center),[90,10])
      close([first.length,second.length,arc.length,arc.sweepAngleDeg],[90,90,5*Math.PI,swap?-90:90])
      outputs.forEach(release)
    }
    release(a);release(b)
  }
  assert.deepEqual(stats(),initial)
  const a=line([0,0],[100,1]),b=line([100,1],[100,100])
  const oblique=packet(request(a,b))
  const trim=oblique.outputs[0]
  const view=run({op:'ordinaryPresentation',...trim})
  assert.equal(view.startAngle,trim.path.startAngleDeg)
  assert.equal(view.startTangentAngle,a.path.startTangentAngleDeg)
  assert.notEqual(view.startAngle,view.startTangentAngle)
  const changed=structuredClone(oblique)
  changed.outputs[0].path.startAngleDeg=view.startTangentAngle
  reject(changed)
  const alias=line([0,0],[100,1])
  reject({...oblique,operation:request(alias,b).operation})
  oblique.outputs.forEach(release)
  run({op:'ordinaryPresentation',...a})
  const x=line([0,0],[100,0]),y=line([100,0],[100,100])
  for(const r of [0,-1,101,NaN,Infinity])reject(request(x,y,r))
  for(const i of [-1,0.5,1,Infinity])reject(request(x,y,10,['end','start'],i))
  reject(request(x,structuredClone(x)))
  reject(request(x.path,y))
  reject(request(x,line([0,1],[100,1])))
  reject(request(x,line([50,0],[120,0])))
  for(const [l,h,r] of [[10,100,10],[100,10,10],[100,60,5e-8]]){
    const first=line([100-l,0],[100,0]),second=line([100,0],[100,h])
    assert.match(reject(request(first,second,r)),r===10?/トリム/:/同じ位置/)
    for(const source of [first,second])run({op:'ordinaryPresentation',...source})
  }
  dispose()
})

test('atomic corner samples all non-line origins and rejects forged or stale packets',async()=>{
  const {run,reject,stats,issue,line,poly,release,request,packet,dispose}=await cornerHost()
  const a=line([-100,0],[0,0]),b=line([0,0],[0,80])
  const p=poly([[-100,5],[-40,0],[0,0]]),q=poly([[0,0],[0,40],[3,80]])
  const curve=run({op:'bezierProcess',operation:{kind:'construct',start:[-100,0],startAngle:0,startLength:30,
    intermediates:[],end:[0,0],endAngle:180,endLength:30}})
  const arc=issue({op:'arc',center:[0,100],radius:100,startAngle:180,endAngle:270,direction:'counterclockwise'})
  const {path,certificate}=run({op:'join',paths:[a.path],closed:false,certificate:'ordinary'})
  const off=run({op:'offsetLine',sources:[a.path],distance:2,side:'right',closed:false,
    suppressTrimWarnings:false,retention:'required'}).reference
  const join=run({op:'join',paths:[off],closed:false,retention:'required'}).reference
  const guide=line([0,-2],[0,80])
  for(const source of [p,curve,arc,{path,certificate},off,join]){
    const before=stats()
    const {outputs}=packet(request(source,source.kind?guide:b,1))
    const [trim,other,generated]=outputs
    assert.deepEqual([trim.path.kind,other.path.kind,generated.path.kind],['offsetLine','line','arcLine'])
    assert.equal(trim.path.closed,false)
    assert.deepEqual(trim.path.end,generated.path.start)
    assert.deepEqual(trim.measurement,{contributions:trim.path.segments.map(s=>s.length),reverseSum:false})
    assert.equal(trim.path.length,trim.measurement.contributions.reduce((x,y)=>x+y,0))
    assert.deepEqual(trim.warnings,[])
    outputs.forEach(release)
    assert.deepEqual(stats(),before)
  }
  const u=poly([[0,0],[100,0],[100,40],[0,40]]),cross=line([50,-10],[50,50])
  reject(request(u,cross,1))
  const indexed=packet(request(u,cross,1,['end','start'],1))
  close(xy(indexed.outputs[2].path.center),[49,39])
  indexed.outputs.forEach(release)
  reject(request(off,structuredClone(off)))
  reject(request(p.path,b))
  const req=request(p,q),one=packet(req),two=packet(req)
  const foreign=await cornerHost('3694'.repeat(8))
  foreign.reject(req)
  foreign.reject(one)
  foreign.dispose()
  const [first,second,generated]=one.outputs
  assert.ok(first.reference&&second.reference&&generated.certificate)
  for(const mutate of [
    g=>g.outputs.reverse(),g=>g.outputs.splice(0,2,second,first),
    g=>g.outputs[2]=two.outputs[2],g=>g.outputs[0].reference=two.outputs[0].reference,
    g=>g.outputs[0].measurement.reverseSum=true,g=>g.outputs[1].measurement.contributions[0]+=1,
    g=>g.outputs[1].path.segments[0].length+=1,g=>g.outputs[0].warnings.push('bad'),
    g=>g.outputs[2].path.sweepAngleDeg*=-1,g=>g.outputs[2].path.radius=10.000000000000002,
    g=>g.operation.radius=10.000000000000002,g=>g.operation.intersectionIndex=1,
    g=>g.operation.sources.reverse(),g=>g.operation.endpoints.reverse(),
    g=>g.operation.sources[0].path.length++,g=>g.operation.sources[0].certificate.instance='a'.repeat(32),
  ]){
    const forged=structuredClone(one)
    mutate(forged)
    reject(forged)
  }
  run(one)
  two.outputs.forEach(release)
  const replacement=packet(req)
  assert.notEqual(replacement.outputs[0].reference.generation,two.outputs[0].reference.generation)
  reject(two)
  replacement.outputs.forEach(release)
  run(one)
  release(p)
  reject(one);reject(req)
  const derived=run({op:'reverse',path:first.reference})
  assert.deepEqual(derived.path.start,first.path.end)
  run({op:'ordinaryPresentation',...generated})
  one.outputs.forEach(release)
  reject({op:'reverse',path:first.reference})
  dispose()
})

test('atomic corner reserves both pools and all generations before publishing',async()=>{
  const {run,reject,stats,line,poly,release,request,packet,dispose}=await cornerHost()
  const a=line([0,0],[100,0]),b=poly([[100,0],[100,100]]),req=request(a,b)
  let last
  for(let i=stats()[0].entries;i<4095;i++)last=line([0,0],[1,0])
  assert.match(reject(req),/capacity/)
  release(last)
  const mixed=packet(req)
  assert.equal(BigInt(mixed.outputs[1].reference.generation),BigInt(last.certificate.generation)+1n)
  mixed.outputs.forEach(release)
  const both=request(poly([[0,0],[100,0]]),b)
  let spare
  for(let i=stats()[1].entries;i<4095;i++)spare=run({op:'offsetLine',sources:[a.path],distance:2,
    side:'right',closed:false,suppressTrimWarnings:false,retention:'required'}).reference
  assert.match(reject(both),/capacity/)
  release(spare)
  const success=packet(both)
  assert.equal(BigInt(success.outputs[0].reference.generation),BigInt(spare.generation)+1n)
  success.outputs.forEach(release)
  dispose()
})

test('real wasm: existing native spreadAngle degree/domain and failure recovery',async()=>{
  const h=await host()
  for(const [length,spread,expected] of [[50,50,60],[100,20,11.4783409545],[100,0,0],[100,200,180],[Number.MAX_VALUE,Number.MAX_VALUE,60],[Number.MIN_VALUE,Number.MIN_VALUE,60]]){
    const actual=h.call({op:'spreadAngle',length,spread})
    assert.equal(actual.ok,true,JSON.stringify(actual));close(actual.geometry.value,expected)
  }
  for(const bad of [{length:0,spread:0},{length:-100,spread:20},{length:100,spread:-1},{length:100,spread:201},{length:100},{length:100,spread:20,extra:0},{length:100,spread:null},{length:null,spread:20}]){
    assert.equal(h.call({op:'spreadAngle',...bad}).ok,false,JSON.stringify(bad))
  }
  assert.equal(h.raw('{"version":1,"geometry":{"op":"spreadAngle","length":1e999,"spread":20}}').ok,false)
  close(h.call({op:'spreadAngle',length:50,spread:50}).geometry.value,60)
})

test('real wasm: tangent offset reports the same native direction for signed and zero distance',async()=>{
  const h=await host()
  const result=g=>{const r=h.call(g);assert.equal(r.ok,true,JSON.stringify(r));return r.geometry}
  const line={kind:'line',start:{x:0,y:0},end:{x:10,y:0},length:10,startAngleDeg:0,endAngleDeg:0}
  const directionOf=(path,base,tangent)=>{
    for(const distance of [0,3,-3]){
      const request={op:'tangentOffset',line:path,base,distance,mode:{kind:'angle',angle:90}}
      const original=result(request)
      assert.equal(original.tangentAngleDeg,undefined)
      const receipt=result({...request,mode:{...request.mode,includeTangent:true}})
      close(receipt.point,original.point)
      close(Math.cos(receipt.tangentAngleDeg*Math.PI/180),Math.cos(tangent*Math.PI/180))
      close(Math.sin(receipt.tangentAngleDeg*Math.PI/180),Math.sin(tangent*Math.PI/180))
    }
  }
  directionOf(line,[5,0],0)
  const reversed=result({op:'reverse',path:line})
  assert.deepEqual(reversed.start,[10,0]);assert.deepEqual(reversed.end,[0,0])
  directionOf({kind:'line',start:{x:reversed.start[0],y:reversed.start[1]},end:{x:reversed.end[0],y:reversed.end[1]},length:reversed.length,startAngleDeg:reversed.startAngle??180,endAngleDeg:reversed.endAngle??0},[5,0],180)
  const arc=result({op:'arc',center:[0,0],radius:10,startAngle:0,endAngle:90,direction:'counterclockwise'}).path
  directionOf(arc,[10,0],90)
  directionOf(arc,[0,10],180)
  const curve=result({op:'bezier',start:[0,0],startAngle:90,startLength:10,intermediates:[],end:[10,0],endAngle:270,endLength:10})
  const path={kind:'bezierCurve',length:curve.length,segments:curve.segments}
  directionOf(path,[5,7.5],0)
  assert.equal(h.call({op:'tangentOffset',line:path,base:[5,7.5],distance:1,mode:{kind:'curveSide',side:'convex',includeTangent:true}}).ok,false)
})

test('stateless native polyline contour witness agrees exactly with the canonical derived path',async()=>{
  const drawing=await cornerHost('3790'.repeat(8)),isolated=await host()
  const exact=g=>isolated.raw('{"version":1,"geometry":'+JSON.stringify(g,(_k,v)=>typeof v==='number'?(Object.is(v,-0)?'-0':String(v)):v)+'}')
  const points=[[-0,-0],[-0,-0],[10,0],[15,5],[20,0],[30,0],[30,0]]
  const source=drawing.poly(points)
  for(const transform of [
    {kind:'move',from:[-0,-0],to:[3,-4],angle:37,scale:1.25,mirrorX:true},
    {kind:'reflect',axisPoint1:[2,3],axisPoint2:[7,11]},
    {kind:'move',from:[-0,-0],to:[-0,-0],angle:-0,scale:1,mirrorX:false},
  ]){
    const operation={kind:'transform',source,transform}
    const actual=drawing.run({op:'ordinaryDerive',operation})
    drawing.run({op:'ordinaryVerifyDerived',operation,...actual})
    const expected=[xy(actual.path.segments[0].start),...actual.path.segments.map(seg=>xy(seg.end))]
    const before=drawing.stats()
    const request={op:'transformPolylineContour',points,transform}
    const separate=exact(request)
    assert.equal(separate.ok,true,separate.error)
    assert.deepEqual(separate.geometry.points,expected)
    assert.deepEqual(drawing.run(request).points,expected)
    assert.deepEqual(drawing.stats(),before)
    drawing.release(actual)
  }
  for(const invalid of [
    {points:[[0,0]],transform:{kind:'move',from:[0,0],to:[0,0],angle:0,scale:1,mirrorX:false}},
    {points,transform:{kind:'move',from:[0,0],to:[0,0],angle:0,scale:0,mirrorX:false}},
    {points,transform:{kind:'reflect',axisPoint1:[0,0],axisPoint2:[0,0]}},
    {points,transform:{kind:'move',from:[0,0],to:[0,0],angle:'NaN',scale:1,mirrorX:false}},
  ])assert.equal(exact({op:'transformPolylineContour',...invalid}).ok,false)
  drawing.release(source)
  drawing.dispose()
})
