export function waitForPairedHost<T>(check:()=>T|Promise<T>,label:string,timeoutMs:number,clock?:{now:()=>number;sleep:(ms:number)=>Promise<void>}):Promise<NonNullable<T>>;
