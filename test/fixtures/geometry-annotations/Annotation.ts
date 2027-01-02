import {arc,canvas,definePart,distance,group,inLayer,layer,lineAngle,onLine,pathDistance,point,polarLine,segment,style,tangentAngle} from '@nuinuicad/sdk'

const Marks=definePart({draw:()=>{
  const Markers=layer('Markers')
  const Guides=layer('Guides')
  const Base=segment(point(0,0),point(100,0))
  const StartMark=onLine(Base,30,'start')
  const EndMark=onLine(Base,30,'end')
  const RatioMark=onLine(Base,{ratio:.3})
  const Curve=arc(point(20,30),10,{startAngle:0,endAngle:90})
  const ArcMark=onLine(Curve,{ratio:.5})
  const ArcFromStart=onLine(Curve,5*Math.PI/2,'start')
  const ArcFromEnd=onLine(Curve,5*Math.PI/2,'end')
  const StartTick=polarLine(StartMark,tangentAngle(Base,StartMark)+90,2)
  const EndTick=polarLine(EndMark,tangentAngle(Base,EndMark)+90,2)
  const ArcTick=polarLine(ArcMark,tangentAngle(Curve,ArcMark)+90,2)
  const Width=distance(Base.start,Base.end)
  const BetweenMarks=pathDistance(Base,StartMark,EndMark)
  const ReverseBetween=pathDistance(Base,EndMark,StartMark)
  const ArcInterval=pathDistance(Curve,Curve.start,ArcMark)
  const Angle=lineAngle(Base,'start',StartTick,'start')
  const Dimension=segment(point(0,12),point(Width,12))
  const DimensionStart=polarLine(Dimension.start,90,2)
  const DimensionEnd=polarLine(Dimension.end,90,2)
  const Measurement=point(BetweenMarks,ReverseBetween)
  const AngleMeasure=point(ArcInterval,Angle)
  const MarksDrawing={StartMark,EndMark,RatioMark,ArcMark,ArcFromStart,ArcFromEnd,StartTick,EndTick,ArcTick}
  const Dimensions={Dimension,DimensionStart,DimensionEnd,Measurement,AngleMeasure}
  const Selection=group(MarksDrawing)
  return {drawing:{Base,Curve,MarksDrawing:inLayer(style(MarksDrawing,{color:'#b02030',widthPx:2}),Markers),Dimensions:inLayer(style(Dimensions,{color:'#2060b0',lineType:'dashed'}),Guides),Selection},refs:{StartMark,EndMark,layers:{Markers,Guides}}}
}})
const Drawing=definePart({draw:()=>{
  const left=Marks({}),right=Marks({})
  const Moving=point(76,30),Fixed=point(65,40)
  const Indicator=segment(Moving,Fixed)
  return {drawing:{left,right,Moving,Fixed,Indicator}}
}})
export const view=canvas({draw:()=>Drawing({})})
