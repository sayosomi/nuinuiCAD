import { expect } from "vitest";

/** Receipts are earned only by executing a real registered test body and its
 * assertions to completion. The independent inventory also verifies that the
 * actual registration contains this guard; a no-op replacement cannot pass. */
export const withRegisteredHostProof = <Args extends unknown[], Result>(
  witness: (...args: Args) => Result | Promise<Result>
) => async (...args: Args): Promise<Result> => {
  const before=expect.getState().assertionCalls;
  const result=await witness(...args);
  if(expect.getState().assertionCalls<=before)throw Error("Registered Host witness executed no assertions");
  return result;
};
