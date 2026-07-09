import { describe, expect, it } from "vitest";
import { evaluate } from "../evaluate";
import { gammp, gammq, ibetaReg, erfcCore, qnormCore, lnGammaCore } from "./special";

const val = (src: string): number => {
  const r = evaluate(src);
  expect(r.ok, r.ok ? "" : r.error.message).toBe(true);
  if (!r.ok) throw new Error(r.error.message);
  return Number(r.value);
};

describe("gamma / beta core (machine precision)", () => {
  it("lnGamma matches known values", () => {
    expect(lnGammaCore(10)).toBeCloseTo(Math.log(362880), 11); // Γ(10) = 9!
    expect(lnGammaCore(0.5)).toBeCloseTo(Math.log(Math.sqrt(Math.PI)), 12);
    expect(val("lnGamma(5)")).toBeCloseTo(Math.log(24), 12);
  });

  it("gammp/gammq are complementary and hit known points", () => {
    // P(1, x) = 1 − e^−x exactly.
    for (const x of [0.1, 1, 3, 10]) {
      expect(gammp(1, x)).toBeCloseTo(1 - Math.exp(-x), 13);
      expect(gammp(2.5, x) + gammq(2.5, x)).toBeCloseTo(1, 13);
    }
  });

  it("erfc agrees with mathjs erf and stays precise in the tail", () => {
    expect(erfcCore(1)).toBeCloseTo(1 - 0.8427007929497149, 12);
    expect(erfcCore(-0.5)).toBeCloseTo(1 + 0.5204998778130465, 12);
    // Deep tail: erfc(5) = 1.5374597944280349e-12 — must not round to 0.
    expect(erfcCore(5)).toBeCloseTo(1.5374597944280349e-12, 20);
    expect(val("erfc(1)")).toBeCloseTo(0.1572992070502851, 12);
  });

  it("erfinv inverts erf; qnorm hits the classic quantiles", () => {
    expect(val("erf(erfinv(0.6))")).toBeCloseTo(0.6, 10);
    expect(qnormCore(0.975)).toBeCloseTo(1.959963984540054, 10);
    expect(qnormCore(0.5)).toBeCloseTo(0, 12);
    expect(qnormCore(0.995)).toBeCloseTo(2.5758293035489004, 10);
  });

  it("ibeta hits closed-form cases", () => {
    // I_x(1, 1) = x; I_x(1, b) = 1 − (1−x)^b.
    expect(ibetaReg(1, 1, 0.37)).toBeCloseTo(0.37, 13);
    expect(ibetaReg(1, 4, 0.2)).toBeCloseTo(1 - 0.8 ** 4, 13);
    expect(ibetaReg(2.5, 3.5, 0.4) + ibetaReg(3.5, 2.5, 0.6)).toBeCloseTo(1, 12);
    expect(val("ibeta(2, 3, 0.5)")).toBeCloseTo(0.6875, 12); // exact: 11/16
  });
});

describe("Bessel functions (classical approximations, ~1e-7)", () => {
  it("J and Y at x = 1 (known values)", () => {
    expect(val("J0(1)")).toBeCloseTo(0.7651976865579666, 7);
    expect(val("J1(1)")).toBeCloseTo(0.4400505857449335, 7);
    expect(val("Y0(1)")).toBeCloseTo(0.08825696421567696, 7);
    expect(val("Y1(1)")).toBeCloseTo(-0.7812128213002887, 7);
    expect(val("Jn(2, 1)")).toBeCloseTo(0.11490348493190048, 7);
    expect(val("Yn(2, 1)")).toBeCloseTo(-1.6506826068162543, 6);
  });

  it("I and K at x = 1 (known values)", () => {
    expect(val("I0(1)")).toBeCloseTo(1.2660658777520084, 7);
    expect(val("I1(1)")).toBeCloseTo(0.565159103992485, 7);
    expect(val("K0(1)")).toBeCloseTo(0.42102443824070834, 7);
    expect(val("K1(1)")).toBeCloseTo(0.6019072301972346, 7);
    expect(val("In(2, 1)")).toBeCloseTo(0.13574766976703828, 7);
    expect(val("Kn(2, 1)")).toBeCloseTo(1.6248388986351774, 6);
  });

  it("holds the Wronskian identity J_{n+1} Y_n − J_n Y_{n+1} = 2/(πx)", () => {
    for (const x of [0.7, 2.3, 9.1]) {
      const w = val(`J1(${x}) * Y0(${x}) - J0(${x}) * Y1(${x})`);
      expect(w).toBeCloseTo(2 / (Math.PI * x), 7);
    }
  });

  it("spherical j0(x) = sin(x)/x; js/ys recurrences at known points", () => {
    expect(val("js(0, 2)")).toBeCloseTo(Math.sin(2) / 2, 10);
    expect(val("js(1, 2)")).toBeCloseTo(Math.sin(2) / 4 - Math.cos(2) / 2, 10);
    expect(val("ys(0, 2)")).toBeCloseTo(-Math.cos(2) / 2, 10);
    // js(5, 2) small but nonzero (downward recurrence path).
    expect(val("js(5, 2)")).toBeCloseTo(0.002635169770957036, 9);
  });

  it("speaks the app's voice outside the domain", () => {
    const r = evaluate("Y0(-1)");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.kind).toBe("domain");
  });
});
