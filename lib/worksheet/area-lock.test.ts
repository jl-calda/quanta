import { describe, expect, it } from "vitest";
import {
  hashAreaPassword,
  isLockedArea,
  lockedAncestorId,
  lockedAreas,
  verifyAreaPassword,
} from "./area-lock";
import type { AreaRegion, Region, WorksheetContent } from "./content";

function doc(regions: Region[]): WorksheetContent {
  return { version: 1, rows: [{ id: "r1", columns: 1, cells: [{ regions }] }] };
}

function area(id: string, regions: Region[], props: Partial<AreaRegion> = {}): AreaRegion {
  return { id, type: "area", indent: 0, title: "Area", collapsed: false, regions, ...props };
}

const m = (id: string): Region => ({ id, type: "math", indent: 0, source: "" });

describe("hashAreaPassword / verifyAreaPassword", () => {
  it("round-trips a password", async () => {
    const hash = await hashAreaPassword("s3cret");
    expect(await verifyAreaPassword("s3cret", hash)).toBe(true);
  });

  it("rejects a wrong password", async () => {
    const hash = await hashAreaPassword("s3cret");
    expect(await verifyAreaPassword("guess", hash)).toBe(false);
  });

  it("is deterministic and hex-shaped", async () => {
    const a = await hashAreaPassword("pw");
    const b = await hashAreaPassword("pw");
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });

  it("is domain-prefixed, not a bare SHA-256 of the password", async () => {
    // sha256("pw") — would match if the domain prefix were dropped.
    const bare = "30c952fab122c3f9759f02a6d95c3758b246b4fee239957b2d4fee46e26170c4";
    expect(await hashAreaPassword("pw")).not.toBe(bare);
  });
});

describe("lockedAreas / isLockedArea", () => {
  it("finds locked areas at any depth, skipping unlocked ones", () => {
    const inner = area("inner", [m("m2")], { locked: true });
    const outer = area("outer", [m("m1"), inner]);
    const content = doc([outer, area("plain", [])]);
    expect(lockedAreas(content).map((a) => a.id)).toEqual(["inner"]);
    expect(isLockedArea(inner)).toBe(true);
    expect(isLockedArea(outer)).toBe(false);
    expect(isLockedArea(m("x"))).toBe(false);
  });
});

describe("lockedAncestorId", () => {
  const locked = area("lockedA", [m("child"), area("nested", [m("deep")])], { locked: true });
  const content = doc([m("top"), locked, area("open", [m("openChild")])]);

  it("returns null for regions outside any locked area", () => {
    expect(lockedAncestorId(content, "top")).toBeNull();
    expect(lockedAncestorId(content, "openChild")).toBeNull();
    expect(lockedAncestorId(content, "open")).toBeNull();
    expect(lockedAncestorId(content, "missing")).toBeNull();
  });

  it("the locked area itself counts as inside its own lock", () => {
    expect(lockedAncestorId(content, "lockedA")).toBe("lockedA");
  });

  it("covers direct and deeply nested children", () => {
    expect(lockedAncestorId(content, "child")).toBe("lockedA");
    expect(lockedAncestorId(content, "nested")).toBe("lockedA");
    expect(lockedAncestorId(content, "deep")).toBe("lockedA");
  });

  it("reports the OUTERMOST locked enclosure when locks nest", () => {
    const innerLocked = area("innerL", [m("mm")], { locked: true });
    const outerLocked = area("outerL", [innerLocked], { locked: true });
    const c = doc([outerLocked]);
    expect(lockedAncestorId(c, "mm")).toBe("outerL");
    expect(lockedAncestorId(c, "innerL")).toBe("outerL");
  });
});
