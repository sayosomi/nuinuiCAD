import type { SourceRecordShape } from '@nuinuicad/sdk/development'

export function literalRecordMemberKind(shape:SourceRecordShape,members:readonly string[]):'point'|'path'|undefined{
  let fields=shape
  for(let i=0;i<members.length;i++){
    const field=fields.find(row=>row.key===members[i])
    if(!field)return undefined
    if(field.kind==='record'){
      if(!field.members)return undefined
      fields=field.members
    }else if(i===members.length-1)return field.kind
    else if(field.kind==='path'&&i===members.length-2&&['start','end','center'].includes(members[i+1]!))return 'point'
    else return undefined
  }
  return undefined
}

