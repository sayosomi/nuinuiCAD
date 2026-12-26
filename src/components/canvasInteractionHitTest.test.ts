import { describe, expect, it } from "vitest";
import {
  hitTestBezierHandle,
  hitTestBezierHandles,
  hitTestBezierHandleReceipts,
  hitTestPointPickReceipts,
  hitTestPointPickCandidates,
  squaredScreenDistance
} from "./canvasInteractionHitTest";

describe("canvasInteractionHitTest", () => {
  it("calculates squared screen distance", () => {
    expect(squaredScreenDistance({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(25);
  });

  it("returns the backmost matching Bezier handle by iterating from the end", () => {
    const handles = [
      { id: "first", control: { x: 10, y: 10 } },
      { id: "last", control: { x: 12, y: 10 } }
    ];

    expect(hitTestBezierHandle({ x: 11, y: 10 }, handles, 3)?.id).toBe("last");
  });

  it("returns null when no Bezier handle is inside the hit radius", () => {
    expect(
      hitTestBezierHandle({ x: 0, y: 0 }, [{ id: "handle", control: { x: 10, y: 0 } }], 9)
    ).toBeNull();
  });

  it("includes Bezier handle hits exactly on the radius boundary", () => {
    expect(
      hitTestBezierHandle({ x: 0, y: 0 }, [{ id: "handle", control: { x: 3, y: 4 } }], 5)?.id
    ).toBe("handle");
  });

  it("returns point pick candidates from back to front", () => {
    const candidates = [
      { id: "front", screen: { x: 10, y: 10 } },
      { id: "middle", screen: { x: 12, y: 10 } },
      { id: "back", screen: { x: 30, y: 30 } }
    ];

    expect(hitTestPointPickCandidates({ x: 11, y: 10 }, candidates, 3).map((item) => item.id)).toEqual([
      "middle",
      "front"
    ]);
  });

  it("includes point pick hits exactly on the radius boundary", () => {
    expect(
      hitTestPointPickCandidates({ x: 0, y: 0 }, [{ id: "point", screen: { x: 6, y: 8 } }], 10)
        .map((item) => item.id)
    ).toEqual(["point"]);
  });
});

it("#2401 retains the distinct identities of coincident handles on the same curve", () => {
  const start = { id: "curve:start", control: { x: 20, y: 15 } };
  const incoming = { id: "curve:knot-2:incoming", control: { x: 20, y: 15 } };
  const far = { id: "curve:end", control: { x: 72, y: 90 } };
  expect(hitTestBezierHandles({ x: 20, y: 15 }, [start, incoming, far], 6)).toEqual([incoming, start]);
  expect(hitTestBezierHandle({ x: 20, y: 15 }, [start, incoming, far], 6)).toBe(incoming);
});

it("#2951 retains precise point/handle roles, squared distance and reverse presentation order in one visit", () => {
  const nearer = { id:"curve:start", control:{x:0,y:0} };
  const farther = { id:"curve:knot:incoming", control:{x:3,y:4} };
  const outside = { id:"curve:end", control:{x:0,y:5.01} };
  expect(hitTestBezierHandleReceipts({x:0,y:0},[nearer,farther,outside],5)).toEqual([
    {target:farther,distanceSquaredPx:25,order:0},{target:nearer,distanceSquaredPx:0,order:1}
  ]);
  expect(hitTestBezierHandle({x:0,y:0},[nearer,farther,outside],5)).toBe(farther);
  const a={id:"arc:center",screen:{x:3,y:4}}, b={id:"curve:intermediate",screen:{x:3,y:4}};
  expect(hitTestPointPickReceipts({x:0,y:0},[a,b],5)).toEqual([
    {target:b,distanceSquaredPx:25,order:0},{target:a,distanceSquaredPx:25,order:1}
  ]);
  expect(hitTestPointPickCandidates({x:0,y:0},[a,b],5)).toEqual([b,a]);
});
