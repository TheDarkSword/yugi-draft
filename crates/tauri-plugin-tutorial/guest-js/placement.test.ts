import { describe, expect, it } from "vitest";
import {
  bridge,
  chooseSide,
  guideArea,
  inflate,
  outlinePath,
  outlines,
  overlap,
  shadePath,
} from "./placement";

const viewport = { width: 1600, height: 900 };
const stage = { width: 580, height: 300 };

describe("placement", () => {
  it("grows the highlight but keeps it on screen", () => {
    expect(inflate({ x: 4, y: 100, width: 50, height: 20 }, 8, viewport)).toEqual({
      x: 0,
      y: 92,
      width: 62,
      height: 36,
    });
    expect(inflate({ x: 1580, y: 880, width: 20, height: 20 }, 8, viewport)).toEqual({
      x: 1572,
      y: 872,
      width: 28,
      height: 28,
    });
  });

  it("measures how much two boxes cover each other", () => {
    expect(
      overlap({ x: 0, y: 0, width: 10, height: 10 }, { x: 5, y: 5, width: 10, height: 10 }),
    ).toBe(25);
    expect(
      overlap({ x: 0, y: 0, width: 10, height: 10 }, { x: 10, y: 0, width: 5, height: 5 }),
    ).toBe(0);
  });

  it("joins touching highlights into one figure", () => {
    const pool = { x: 20, y: 0, width: 10, height: 40 };
    const extra = { x: 0, y: 20, width: 21, height: 10 };
    expect(outlines([pool, extra])).toEqual([
      [
        { x: 20, y: 0 },
        { x: 30, y: 0 },
        { x: 30, y: 40 },
        { x: 20, y: 40 },
        { x: 20, y: 30 },
        { x: 0, y: 30 },
        { x: 0, y: 20 },
        { x: 20, y: 20 },
      ],
    ]);
  });

  it("bridges narrow gaps between neighbouring panels into one T", () => {
    const pool = { x: 110, y: 0, width: 40, height: 100 };
    const extra = { x: 0, y: 60, width: 100, height: 20 };
    const bridged = bridge([pool, extra], 16);
    expect(bridged).toContainEqual({ x: 100, y: 60, width: 10, height: 20 });
    expect(outlines(bridged)).toHaveLength(1);
    expect(bridge([pool, { x: 0, y: 60, width: 60, height: 20 }], 16)).toHaveLength(2);
    expect(bridge([pool, { x: 0, y: 120, width: 100, height: 20 }], 16)).toHaveLength(2);
  });

  it("keeps separate highlights apart and swallows the ones inside others", () => {
    const big = { x: 0, y: 0, width: 50, height: 50 };
    const inner = { x: 10, y: 10, width: 5, height: 5 };
    const far = { x: 100, y: 100, width: 5, height: 5 };
    expect(outlines([big, inner, far])).toHaveLength(2);
    expect(outlines([big, inner])[0]).toHaveLength(4);
    expect(outlines([])).toEqual([]);
  });

  it("rounds outer corners one way and inner corners the other", () => {
    const loop = outlines([
      { x: 20, y: 0, width: 10, height: 40 },
      { x: 0, y: 20, width: 21, height: 10 },
    ]);
    const path = outlinePath(loop, 4);
    expect(path.startsWith("M20 4A4 4 0 0 1 24 0")).toBe(true);
    expect(path).toContain("L20 34A4 4 0 0 0 16 30");
    expect(path.endsWith("Z")).toBe(true);
  });

  it("puts the guide in a corner", () => {
    expect(guideArea("start", viewport, stage, 20)).toEqual({
      x: 20,
      y: 580,
      width: 580,
      height: 300,
    });
    expect(guideArea("end", viewport, stage, 20)).toEqual({
      x: 1000,
      y: 580,
      width: 580,
      height: 300,
    });
    expect(guideArea("start", viewport, stage, 20, "top")).toEqual({
      x: 20,
      y: 20,
      width: 580,
      height: 300,
    });
  });

  it("moves to the other corner only when it would cover more of the highlights", () => {
    const top = { x: 100, y: 100, width: 200, height: 40 };
    const bottomLeft = { x: 100, y: 700, width: 200, height: 100 };
    const bottomRight = { x: 1200, y: 750, width: 300, height: 100 };
    const everywhere = { x: 0, y: 600, width: 1600, height: 300 };
    expect(chooseSide([], viewport, stage, "start", 20)).toBe("start");
    expect(chooseSide([top], viewport, stage, "start", 20)).toBe("start");
    expect(chooseSide([bottomLeft], viewport, stage, "start", 20)).toBe("end");
    expect(chooseSide([bottomLeft, bottomRight], viewport, stage, "start", 20)).toBe("start");
    expect(chooseSide([everywhere], viewport, stage, "start", 20)).toBe("start");
    expect(chooseSide([top], viewport, stage, "start", 20, "top")).toBe("end");
  });

  it("cuts the figures out of the dimmed screen", () => {
    const loops = outlines([{ x: 10, y: 20, width: 100, height: 40 }]);
    const path = shadePath(loops, { width: 200, height: 100 });
    expect(path.startsWith("M0 0H200V100H0ZM10 30A10 10 0 0 1 20 20")).toBe(true);
    expect(shadePath([], { width: 200, height: 100 })).toBe("M0 0H200V100H0Z");
  });
});
