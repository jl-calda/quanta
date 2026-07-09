import { describe, expect, it } from "vitest";
import { evaluate } from "../evaluate";
import { evaluateSheet } from "../recalc";

const val = (src: string): number => {
  const r = evaluate(src);
  expect(r.ok, r.ok ? "" : r.error.message).toBe(true);
  if (!r.ok) throw new Error(r.error.message);
  return Number(r.value);
};

describe("normal family", () => {
  it("hits the classic table values", () => {
    expect(val("pnorm(1.96, 0, 1)")).toBeCloseTo(0.9750021048517795, 10);
    expect(val("qnorm(0.975, 0, 1)")).toBeCloseTo(1.959963984540054, 9);
    expect(val("dnorm(0, 0, 1)")).toBeCloseTo(1 / Math.sqrt(2 * Math.PI), 12);
    expect(val("cnorm(1.6449)")).toBeCloseTo(0.95, 4);
    expect(val("pnorm(115, 100, 15)")).toBeCloseTo(0.8413447460685429, 10);
  });

  it("lognormal is the exp of the normal", () => {
    expect(val("plnorm(exp(0.5), 0.5, 1)")).toBeCloseTo(0.5, 10);
    expect(val("qlnorm(0.5, 2, 0.7)")).toBeCloseTo(Math.exp(2), 8);
  });
});

describe("continuous quantiles round-trip their CDFs", () => {
  const CASES: Array<[string, string]> = [
    ["pnorm", "qnorm"],
    ["pt", "qt"],
    ["pchisq", "qchisq"],
    ["pF", "qF"],
    ["pgamma", "qgamma"],
    ["pbeta", "qbeta"],
    ["pexp", "qexp"],
    ["pweibull", "qweibull"],
    ["plogis", "qlogis"],
    ["pcauchy", "qcauchy"],
    ["punif", "qunif"],
    ["plnorm", "qlnorm"],
  ];
  const PARAMS: Record<string, string> = {
    pnorm: "2, 3",
    pt: "7",
    pchisq: "10",
    pF: "5, 10",
    pgamma: "2.5",
    pbeta: "2, 5",
    pexp: "1.5",
    pweibull: "1.8, 2",
    plogis: "1, 2",
    pcauchy: "0, 1",
    punif: "-1, 4",
    plnorm: "0.5, 0.8",
  };

  it("p(q(p)) ≈ p across a probability grid", () => {
    for (const [p, q] of CASES) {
      for (const prob of [0.05, 0.25, 0.5, 0.75, 0.95]) {
        const round = val(`${p}(${q}(${prob}, ${PARAMS[p]}), ${PARAMS[p]})`);
        expect(round, `${p}/${q} @ ${prob}`).toBeCloseTo(prob, 8);
      }
    }
  });

  it("classic quantile table values", () => {
    expect(val("qt(0.975, 10)")).toBeCloseTo(2.2281388519649385, 6);
    expect(val("qchisq(0.95, 10)")).toBeCloseTo(18.307038053275146, 5);
    expect(val("qF(0.95, 5, 10)")).toBeCloseTo(3.3258345231244334, 5);
  });
});

describe("cross-family identities (independent code paths agree)", () => {
  it("χ² with 2 dof is exponential(1/2)", () => {
    for (const x of [0.5, 2, 7]) {
      expect(val(`pchisq(${x}, 2)`)).toBeCloseTo(1 - Math.exp(-x / 2), 11);
    }
  });

  it("t with 1 dof is Cauchy", () => {
    for (const x of [-2, 0.3, 5]) {
      expect(val(`pt(${x}, 1)`)).toBeCloseTo(val(`pcauchy(${x}, 0, 1)`), 9);
    }
  });

  it("F(1, d) is t(d) squared", () => {
    // P(F ≤ x²) = P(|t| ≤ x) = 2·pt(x) − 1.
    expect(val("pF(4, 1, 10)")).toBeCloseTo(2 * val("pt(2, 10)") - 1, 9);
  });

  it("gamma(1) is exponential(1); beta(1,1) is uniform", () => {
    expect(val("pgamma(1.3, 1)")).toBeCloseTo(1 - Math.exp(-1.3), 11);
    expect(val("pbeta(0.42, 1, 1)")).toBeCloseTo(0.42, 11);
  });
});

describe("discrete families", () => {
  it("binomial pmf/cdf on an exact case", () => {
    // X ~ B(10, 0.5): P(X = 5) = 252/1024.
    expect(val("dbinom(5, 10, 0.5)")).toBeCloseTo(252 / 1024, 11);
    expect(val("pbinom(5, 10, 0.5)")).toBeCloseTo(0.623046875, 10);
    expect(val("qbinom(0.62, 10, 0.5)")).toBe(5);
  });

  it("poisson pmf sums to its incomplete-gamma CDF", () => {
    const direct = [0, 1, 2, 3].reduce((s, k) => s + val(`dpois(${k}, 2.5)`), 0);
    expect(val("ppois(3, 2.5)")).toBeCloseTo(direct, 11);
    expect(val("qpois(0.99, 2.5)")).toBe(7);
  });

  it("geometric counts failures before the first success", () => {
    expect(val("dgeom(0, 0.25)")).toBeCloseTo(0.25, 12);
    expect(val("pgeom(3, 0.25)")).toBeCloseTo(1 - 0.75 ** 4, 12);
  });

  it("negative binomial and hypergeometric hit hand-computed points", () => {
    // NB(3, 0.5): P(X = 2) = C(4,2)·0.5³·0.5² = 6/32.
    expect(val("dnbinom(2, 3, 0.5)")).toBeCloseTo(6 / 32, 11);
    // Hypergeom: 5 success, 5 failure, draw 4: P(X = 2) = C(5,2)C(5,2)/C(10,4).
    expect(val("dhypergeom(2, 5, 5, 4)")).toBeCloseTo(100 / 210, 11);
    expect(val("phypergeom(4, 5, 5, 4)")).toBeCloseTo(1, 11);
  });
});

describe("deterministic randomness", () => {
  it("the same sheet renders the same random values on every pass", () => {
    const src = [{ id: "a", source: "v := rnorm(3, 0, 1)" }, { id: "b", source: "u := rnd(10)" }];
    const one = evaluateSheet(src);
    const two = evaluateSheet(src);
    expect(one.regions[0].formatted).toBe(two.regions[0].formatted);
    expect(one.regions[1].formatted).toBe(two.regions[1].formatted);
  });

  it("seed(n) re-seeds mid-sheet and rnd stays in range", () => {
    const sheet = evaluateSheet([
      { id: "s1", source: "s := seed(42)" },
      { id: "a", source: "x := rnd(1)" },
      { id: "s2", source: "s2 := seed(42)" },
      { id: "b", source: "y := rnd(1)" },
    ]);
    expect(sheet.regions[1].formatted).toBe(sheet.regions[3].formatted);
    const x = Number(sheet.regions[1].value);
    expect(x).toBeGreaterThanOrEqual(0);
    expect(x).toBeLessThan(1);
  });

  it("r-functions return the asked-for number of draws", () => {
    const r = evaluate("rnorm(5, 100, 15)");
    expect(r.ok).toBe(true);
    if (r.ok) expect((r.value as { toArray?: () => unknown[] }).toArray?.() ?? (r.value as unknown[])).toHaveLength(5);
  });
});

describe("app-voice errors", () => {
  it("rejects out-of-range probabilities and bad parameters", () => {
    for (const bad of ["qnorm(1.5, 0, 1)", "pnorm(1, 0, -1)", "dbinom(2, 5, 1.5)", "qgamma(0.5, -1)"]) {
      const r = evaluate(bad);
      expect(r.ok, bad).toBe(false);
      if (!r.ok) expect(r.error.kind).toBe("domain");
    }
  });
});
