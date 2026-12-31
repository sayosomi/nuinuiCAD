/** Candidate and option cursor movement shared by the old and TS Pick surfaces. */
export const pickCandidateIndex=(count:number,current:number,offset:number):number =>
  count===0?-1:current<0?(offset>0?0:count-1):(current+offset+count)%count;
export const pickOptionIndex=(count:number,current:number,offset:number):number =>
  count===0?-1:(Math.min(Math.max(current,0),count-1)+offset+count)%count;
