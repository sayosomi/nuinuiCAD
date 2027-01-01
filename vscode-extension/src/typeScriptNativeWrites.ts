// A document change can invalidate the proposal before its native write settles.
// Keep outstanding submissions local to the panel that made them.
export function nativeWrites(refresh:()=>void) {
  let outstanding=0
  return {
    pending:()=>outstanding>0,
    async submit(write:()=>PromiseLike<boolean>,observe?:(result:boolean)=>Promise<void>){
      outstanding++
      try {
        refresh()
        const result=await write()
        if(observe)await observe(result)
        return result
      } finally {
        outstanding--
        refresh()
      }
    }
  }
}
