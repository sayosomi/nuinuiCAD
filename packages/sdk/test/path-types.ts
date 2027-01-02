import { arc,bezier,edge,extendTrim,join,mirrorMove,offsetLine,point,polyline,segment,split,transform,reverse,corner,
  type Arc,type Bezier,type EndpointPath,type JoinedPath,type Named,type OffsetPath,type Path,type Point,type Polyline,type Segment } from '@nuinuicad/sdk'
import {PublishedPathBox} from './path-types-fixture.ts'

type Equal<A,B>=(<T>()=>T extends A?1:2) extends (<T>()=>T extends B?1:2)?true:false
type Assert<T extends true>=T

function typeOnlyPathConsumer(path:Path,mixed:Segment|Polyline,roundedInput:Segment|Arc){
  const a=point(0,0),b=point(10,0)
  const side=segment(a,b),circle=arc(a,5),cubic=bezier(a,b,{startAngle:0,startLength:2,endAngle:0,endLength:2})
  const poly=polyline([a,b,point(10,10)]),joined=join([side]),offset=offsetLine([side],1)
  const concrete:Assert<Equal<typeof side,Segment>>=true
  const concreteArc:Assert<Equal<typeof circle,Arc>>=true
  const concreteBezier:Assert<Equal<typeof cubic,Bezier>>=true
  const concretePoly:Assert<Equal<typeof poly,Polyline>>=true
  const concreteJoined:Assert<Equal<typeof joined,JoinedPath>>=true
  const concreteOffset:Assert<Equal<typeof offset,OffsetPath>>=true
  const explicitRoster:Assert<Equal<Path,Segment|Bezier|Arc|Polyline|JoinedPath|OffsetPath>>=true
  const endpointRoster:Assert<Equal<Path,EndpointPath>>=true
  const endpoint:EndpointPath=path
  const general:Path=endpoint

  const cutting:Named<Path>={}
  cutting.side=side
  const lengthMm:number=path.length
  const memberCount:number=Object.keys(cutting).length
  const quantities:Named<number>={lengthMm,memberCount}
  // @ts-expect-error A named record's "length" is an ordinary key, not a numeric count
  const wrongCount:number=cutting.length
  void [quantities,wrongCount]
  const sequential=extendTrim(cutting.side,'end',a)
  const exactSequential:Assert<Equal<typeof sequential,Segment>>=true
  cutting.curve=circle
  const cuttingArc=extendTrim(cutting.curve,'start',b)
  const exactArc:Assert<Equal<typeof cuttingArc,Arc>>=true
  const literal={side,circle} satisfies Named<Path>
  const literalTrim=extendTrim(literal.side,'start',b)
  const exactLiteral:Assert<Equal<typeof literalTrim,Segment>>=true

  const generalTrim=extendTrim(path,'end',a)
  const generalEdge=edge(path,'end',mixed,'start')
  const generalSplit=split(path,a)
  const generalTransform=transform(path,{from:a})
  const generalCorner=corner(path,'end',poly,'start',1)
  const mixedTrim=extendTrim(mixed,'start',b)
  const mixedSplit=split(mixed,a)
  const mixedTransform=transform(mixed,{from:a})
  const mixedMirror=mirrorMove(mixed,a,b)
  const mixedCorner=corner(roundedInput,'end',poly,'start',1)
  const exactGeneral:Assert<Equal<typeof generalTrim,Path>>=true
  const exactEdgeFirst:Assert<Equal<typeof generalEdge.first,Path>>=true
  const exactEdgeSecond:Assert<Equal<typeof generalEdge.second,Segment|Polyline>>=true
  const exactSplit:Assert<Equal<typeof generalSplit.near,Path>>=true
  const exactGeneralTransform:Assert<Equal<typeof generalTransform,Path>>=true
  const exactGeneralCorner:Assert<Equal<typeof generalCorner.first,Segment|OffsetPath>>=true
  const exactMixed:Assert<Equal<typeof mixedTrim,Segment|Polyline>>=true
  const exactMixedSplit:Assert<Equal<typeof mixedSplit.far,Segment|Polyline>>=true
  const exactMixedTransform:Assert<Equal<typeof mixedTransform,Segment|Polyline>>=true
  const exactMixedMirror:Assert<Equal<typeof mixedMirror,Segment|Polyline>>=true
  const exactMixedCorner:Assert<Equal<typeof mixedCorner.first,Segment|OffsetPath>>=true
  const concreteReverse:Segment=reverse(side)
  const concreteTrim:Polyline=extendTrim(poly,'end',a)
  const concreteEdge:Arc=edge(side,'end',circle,'start').second
  const concreteSplit:Bezier=split(cubic,a).near
  const concreteTransform:JoinedPath=transform(joined,{from:a})
  const cornerArc:Arc=corner(circle,'end',side,'start',1).arc
  const cornerSide:Segment=corner(side,'end',poly,'start',1).first
  const cornerSample:OffsetPath=corner(circle,'end',side,'start',1).first

  if(path.kind==='arc'){
    const narrowed:Arc=path
    const narrowedResult:Arc=extendTrim(path,'start',b)
    const radius:number=path.radius
    void [narrowed,narrowedResult,radius]
    // @ts-expect-error Arc does not have Polyline closure
    void path.closed
  }
  if(path.kind==='polyline'){
    const narrowed:Polyline=path
    const narrowedResult:Polyline=extendTrim(path,'end',b)
    const closed:boolean=path.closed
    void [narrowed,narrowedResult,closed]
    // @ts-expect-error A polyline has no circle radius
    void path.radius
  }
  if(path.kind==='offsetLine'){
    const warnings:readonly string[]=path.warnings
    void warnings
  }
  // @ts-expect-error Shared Path cannot expose Arc-only fields without narrowing
  void path.radius
  // @ts-expect-error The Path union rejects missing concrete Arc geometry
  const incompleteArc:Path={kind:'arc',start:a,end:b,length:10,startAngleDeg:0,endAngleDeg:180}
  // @ts-expect-error Polyline requires closed
  const incompletePolyline:Path={kind:'polyline',start:a,end:b,length:10,startAngleDeg:0,endAngleDeg:180}
  // @ts-expect-error OffsetPath requires warnings
  const incompleteOffset:Path={kind:'offsetLine',start:a,end:b,length:10,startAngleDeg:0,endAngleDeg:180,closed:false}
  // @ts-expect-error JoinedPath requires closed
  const incompleteJoined:Path={kind:'joinedPath',start:a,end:b,length:10,startAngleDeg:0,endAngleDeg:180}
  // @ts-expect-error Unknown kind is not a Path
  const unsupported:Path={...side,kind:'other'}
  // @ts-expect-error Point is not in explicit EndpointPath roster
  extendTrim(a,'end',b)
  // @ts-expect-error A general Path result need not be an Arc
  const wrongConcrete:Arc=generalTrim
  // @ts-expect-error The source geometry is immutable
  generalTrim.start=a

  const published=PublishedPathBox({})
  const fromOtherPart:Path|undefined=published.cutting.side
  // @ts-expect-error A Record member read from another Part can be undefined
  extendTrim(fromOtherPart,'end',a)
  if(fromOtherPart){
    const afterGuard:Path=extendTrim(fromOtherPart,'end',a)
    if(fromOtherPart.kind==='segment'){
      const narrowed:Segment=extendTrim(fromOtherPart,'end',a)
      void narrowed
    }
    void afterGuard
  }
  // @ts-expect-error Published refs container remains immutable
  published.cutting.side=side
  const boundary:Point=published.shortened.start
  void [offset,sequential,cuttingArc,literalTrim,generalEdge,generalSplit,generalTransform,generalCorner,mixedTrim,mixedSplit,mixedTransform,mixedMirror,mixedCorner,concrete,concreteArc,concreteBezier,concretePoly,concreteJoined,concreteOffset,explicitRoster,endpointRoster,general,exactSequential,exactArc,exactLiteral,exactGeneral,exactEdgeFirst,exactEdgeSecond,exactSplit,exactGeneralTransform,exactGeneralCorner,exactMixed,exactMixedSplit,exactMixedTransform,exactMixedMirror,exactMixedCorner,concreteReverse,concreteTrim,concreteEdge,concreteSplit,concreteTransform,cornerArc,cornerSide,cornerSample,incompleteArc,incompletePolyline,incompleteOffset,incompleteJoined,unsupported,wrongConcrete,boundary]
}
void typeOnlyPathConsumer

function exhaustivePath(path:Path):number{
  switch(path.kind){
    case 'segment':case 'bezier':return path.length
    case 'arc':return path.radius
    case 'polyline':case 'joinedPath':return Number(path.closed)
    case 'offsetLine':return path.warnings.length
    default: {const unreachable:never=path;return unreachable}
  }
}
void exhaustivePath
