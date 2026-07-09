import { describe, expect, it } from "vitest";
import {
  toDisplayUnit,
  SI_SYSTEM,
  USCS_SYSTEM,
  CGS_SYSTEM,
  unitSystemFor,
  isUnit,
} from "./units";
import { registerUserUnits } from "./user-units";
import { math } from "./math";

const label = (v: unknown) => (isUnit(v) ? v.formatUnits() : "");

describe("toDisplayUnit", () => {
  it("converts a force to the SI default (kN)", () => {
    const force = math.evaluate("700 MPa * 16 mm^2"); // 11.2 kN
    const display = toDisplayUnit(force, undefined, SI_SYSTEM);
    expect(isUnit(display) && display.formatUnits()).toBe("kN");
  });

  it("honors an explicit target unit", () => {
    const display = toDisplayUnit(math.evaluate("1 m"), "mm", SI_SYSTEM);
    expect(isUnit(display) && display.toNumber("mm")).toBe(1000);
  });

  it("throws on a dimensional mismatch with the target unit", () => {
    expect(() => toDisplayUnit(math.evaluate("12 kN"), "mm", SI_SYSTEM)).toThrow();
  });

  it("passes plain numbers through unchanged", () => {
    expect(toDisplayUnit(0.15, undefined, SI_SYSTEM)).toBe(0.15);
  });

  it("collapses a compound product to the preferred volume (mm²·mm → mm³)", () => {
    const v = math.evaluate("A*d", { A: math.evaluate("50 mm^2"), d: math.evaluate("20 mm") });
    const display = toDisplayUnit(v, undefined, SI_SYSTEM);
    expect(label(display)).toBe("mm^3");
    expect(isUnit(display) && display.toNumber("mm^3")).toBeCloseTo(1000);
  });

  it("shows a second moment of area in mm^4", () => {
    const inertia = math.evaluate("(10 mm)^4 / 12");
    expect(label(toDisplayUnit(inertia, undefined, SI_SYSTEM))).toBe("mm^4");
  });

  it("keeps a moment as kN·m, never collapsing it to joules", () => {
    const moment = math.evaluate("M", { M: math.evaluate("10 kN * 2 m") });
    expect(label(toDisplayUnit(moment, undefined, SI_SYSTEM))).toBe("kN m");
  });

  it("simplifies an unmapped compound instead of echoing its factors", () => {
    // A line load (kN/m) has no preferred entry — the simplify fallback keeps it clean.
    const q = math.evaluate("F/L", { F: math.evaluate("10 kN"), L: math.evaluate("2 m") });
    expect(label(toDisplayUnit(q, undefined, SI_SYSTEM))).toBe("kN / m");
  });
});

describe("unit systems — display-only re-convert", () => {
  it("USCS shows force in kip, length in inches", () => {
    expect(label(toDisplayUnit(math.evaluate("100 kN"), undefined, USCS_SYSTEM))).toBe("kip");
    expect(label(toDisplayUnit(math.evaluate("50 mm"), undefined, USCS_SYSTEM))).toBe("in");
  });

  it("USCS shows stress in ksi (the engine-registered structural unit)", () => {
    const stress = toDisplayUnit(math.evaluate("200 MPa"), undefined, USCS_SYSTEM);
    expect(label(stress)).toBe("ksi");
    expect(isUnit(stress) && stress.toNumber("ksi")).toBeCloseTo(29.0, 1);
  });

  it("registers Mathcad's structural units (ksi, plf, klf, psf, pcf)", () => {
    expect(math.evaluate("2 ksi").to("psi").toNumber("psi")).toBeCloseTo(2000);
    expect(math.evaluate("1.2 klf * 10 ft").to("kip").toNumber("kip")).toBeCloseTo(12);
    expect(math.evaluate("40 psf * 25 ft^2").to("lbf").toNumber("lbf")).toBeCloseTo(1000);
    expect(math.evaluate("150 pcf * 2 ft^3").to("lbf").toNumber("lbf")).toBeCloseTo(300);
    expect(math.evaluate("100 plf * 8 ft").to("lbf").toNumber("lbf")).toBeCloseTo(800);
  });

  it("CGS shows force in dyn, length in cm", () => {
    expect(label(toDisplayUnit(math.evaluate("1 N"), undefined, CGS_SYSTEM))).toBe("dyn");
    expect(label(toDisplayUnit(math.evaluate("1 m"), undefined, CGS_SYSTEM))).toBe("cm");
  });

  it("falls back to SI for a dimension the system doesn't map", () => {
    // CGS has no stress unit here, so a stress falls back to SI's MPa.
    expect(label(toDisplayUnit(math.evaluate("200 MPa"), undefined, CGS_SYSTEM))).toBe("MPa");
  });

  it("never mutates the stored value on a display switch (no round-trip drift)", () => {
    const force = math.evaluate("100 kN");
    const inKip = toDisplayUnit(force, undefined, USCS_SYSTEM);
    const backToSi = toDisplayUnit(force, undefined, SI_SYSTEM);
    expect(isUnit(inKip) && inKip.toNumber("kN")).toBeCloseTo(100, 6);
    expect(isUnit(backToSi) && backToSi.toNumber("kN")).toBeCloseTo(100, 6);
  });

  it("unitSystemFor maps the worksheet selection, custom using its preferred list", () => {
    expect(unitSystemFor("si").id).toBe("SI");
    expect(unitSystemFor("uscs").id).toBe("USCS");
    expect(unitSystemFor("cgs").id).toBe("CGS");

    registerUserUnits([{ name: "wforce", definition: "2 kN" }]);
    const custom = unitSystemFor("custom", ["wforce"]);
    expect(custom.id).toBe("custom");
    expect(label(toDisplayUnit(math.evaluate("10 kN"), undefined, custom))).toBe("wforce");
  });
});
