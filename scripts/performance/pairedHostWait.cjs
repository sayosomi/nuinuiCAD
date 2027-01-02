const assert=require('node:assert/strict')

// Monotonic, bounded observation only. Per-frame waits and whole-Host
// receipts use their respective predeclared budgets; never retry an input.
async function waitForPairedHost(check,label,timeoutMs,{now=()=>performance.now(),sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}){
  assert(Number.isSafeInteger(timeoutMs)&&timeoutMs>0,'invalid paired Host wait budget')
  const deadline=now()+timeoutMs
  while(now()<deadline){
    const result=await check()
    if(result&&now()<=deadline)return result
    const remaining=deadline-now()
    if(remaining>0)await sleep(Math.min(30,remaining))
  }
  throw Error(label)
}
module.exports={waitForPairedHost}
