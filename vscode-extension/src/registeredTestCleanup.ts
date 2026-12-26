import { onTestFinished } from "vitest";

/** Vitest retains a test's registered finish callbacks for the file lifetime.
 * Keep only an empty holder after normal settlement or timeout, never the
 * document, graph, native frame, or listener captured by the cleanup itself. */
export const registerReleasingTestCleanup=(action:()=>void)=>{
  const holder:{pending?:()=>void}={pending:action};
  onTestFinished(()=>{
    const pending=holder.pending;
    holder.pending=undefined;
    pending?.();
  });
  return ()=>{holder.pending=undefined;};
};
