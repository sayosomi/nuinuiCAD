import { describe, expect, it } from "vitest";
import {
  authorizeReferencePickOccurrences, moveReferencePickOccurrence,
  referencePickOccurrenceReferences, referencePickOccurrenceSelections,
  removeReferencePickOccurrence, seedReferencePickOccurrenceDraft,
  toggleReferencePickOccurrence
} from "./referencePickOrderedOccurrences";

const P={base:"P"},Q={base:"Q"},R={base:"R"};
const selection=(reference:typeof P,sourceOrdinal:number|null)=>({reference,sourceOrdinal});
describe("#3005 ordered geometry occurrences",()=>{
  it("seeds distinct original rows without changing the canonical geometry identity",()=>{
    const original=seedReferencePickOccurrenceDraft([P,Q,P],true);
    expect(original.rows).toEqual([
      {rowKey:"seed:0",reference:P,sourceOrdinal:0},
      {rowKey:"seed:1",reference:Q,sourceOrdinal:1},
      {rowKey:"seed:2",reference:P,sourceOrdinal:2}
    ]);
    expect(toggleReferencePickOccurrence(original,P)).toBe(original);
    expect(referencePickOccurrenceSelections(removeReferencePickOccurrence(original,"seed:2"))).toEqual([selection(P,0),selection(Q,1)]);
    expect(referencePickOccurrenceSelections(removeReferencePickOccurrence(original,"seed:0"))).toEqual([selection(Q,1),selection(P,2)]);
    expect(referencePickOccurrenceSelections(moveReferencePickOccurrence(original,"seed:2",0))).toEqual([selection(P,2),selection(P,0),selection(Q,1)]);
    expect(referencePickOccurrenceReferences(original)).toEqual([P,Q,P]);
  });
  it("retains ordinary unique toggling and assigns a fresh row id on re-add",()=>{
    const original=seedReferencePickOccurrenceDraft([P,Q,P],false);
    expect(referencePickOccurrenceReferences(original)).toEqual([P,Q]);
    expect(referencePickOccurrenceReferences(toggleReferencePickOccurrence(original,P))).toEqual([Q]);
    const first=toggleReferencePickOccurrence(original,R);
    const removed=toggleReferencePickOccurrence(first,R);
    const second=toggleReferencePickOccurrence(removed,R);
    expect(first.rows.at(-1)?.rowKey).not.toBe(second.rows.at(-1)?.rowKey);
    expect(referencePickOccurrenceReferences(second)).toEqual([P,Q,R]);
    expect(removeReferencePickOccurrence(second,"nonexistent")).toBe(second);
    expect(moveReferencePickOccurrence(second,"seed:0",NaN)).toBe(second);
  });
  it("retains original ordinals, permits only distinct new candidates, and rejects forged row claims",()=>{
    const originalReferences=[P,Q,P],candidates=[P,Q,R];
    const authorize=(selections:Parameters<typeof authorizeReferencePickOccurrences>[0]["selections"])=>
      authorizeReferencePickOccurrences({selections,originalReferences,candidates});
    expect(authorize([selection(P,2),selection(P,0),selection(R,null)])).toEqual([
      selection(P,2),selection(P,0),selection(R,null)
    ]);
    expect(authorize([selection(P,1)])).toBeNull();
    expect(authorize([selection(P,9)])).toBeNull();
    expect(authorize([selection(P,0),selection(P,0)])).toBeNull();
    expect(authorize([selection(P,2),selection(P,null)])).toBeNull();
    expect(authorize([selection(P,null),selection(P,2)])).toBeNull();
    expect(authorize([selection(R,null),selection(R,null)])).toBeNull();
    expect(authorize([selection({base:"unknown"},null)])).toBeNull();
    expect(authorize([selection({base:"P",authoredMember:{receiver:"wrong",name:"x"}} as typeof P,2)])).toEqual([selection(P,2)]);
    expect(authorize([selection(P,null)])).toEqual([selection(P,null)]);
    expect(authorize([])).toEqual([]);
  });
});
