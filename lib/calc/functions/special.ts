/**
 * Special functions — Mathcad Prime's Bessel and gamma/beta families, pure TS
 * (no deps; classical Numerical Recipes / Abramowitz–Stegun algorithms; see the
 * Phase 0 decision in DECISIONS.md). PURE, SYNCHRONOUS, DETERMINISTIC.
 *
 * Precision notes: the gamma/beta/erf family converges to near machine
 * precision (series / continued fractions); the Bessel routines are the
 * classical rational approximations, good to ~1e-8 relative — plenty for
 * engineering, stated in the catalog. All are dimensionless (units rejected
 * via plain-number coercion). Airy Ai/Bi are deliberately NOT included
 * (fractional-order Bessel machinery for a function structural engineers
 * essentially never call — revisit on demand).
 *
 * Exported plain (not only via the factory): distributions.ts builds its CDFs
 * on gammp/gammq/ibetaReg/qnormCore without re-registering them.
 */
import { fail, toNumber } from "./shared";

type Fn = (...args: unknown[]) => unknown;

/* ------------------------------------------------------------------ *
 * ln Γ — Lanczos (g = 5, ~1e-14 relative), the base everything shares
 * ------------------------------------------------------------------ */

const LANCZOS = [
  76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155,
  0.1208650973866179e-2, -0.5395239384953e-5,
];

export function lnGammaCore(x: number): number {
  if (x <= 0) {
    fail("domain", `lnGamma is undefined at ${x}.`, "Use a positive argument.");
  }
  let ser = 1.000000000190015;
  const tmp = x + 5.5 - (x + 0.5) * Math.log(x + 5.5);
  for (let j = 0; j < 6; j += 1) ser += LANCZOS[j] / (x + 1 + j);
  return -tmp + Math.log((2.5066282746310005 * ser) / x);
}

/* ------------------------------------------------------------------ *
 * Regularized incomplete gamma P(a, x) / Q(a, x) — series + continued fraction
 * ------------------------------------------------------------------ */

const ITMAX = 300;
const EPS = 3e-15;
const FPMIN = Number.MIN_VALUE / EPS;

/** P(a, x) = γ(a, x) / Γ(a), the regularized lower incomplete gamma. */
export function gammp(a: number, x: number): number {
  if (a <= 0 || x < 0) {
    fail("domain", "The incomplete gamma needs a > 0 and x ≥ 0.", "Check the arguments.");
  }
  if (x === 0) return 0;
  return x < a + 1 ? gser(a, x) : 1 - gcf(a, x);
}

/** Q(a, x) = 1 − P(a, x), the regularized upper incomplete gamma. */
export function gammq(a: number, x: number): number {
  if (a <= 0 || x < 0) {
    fail("domain", "The incomplete gamma needs a > 0 and x ≥ 0.", "Check the arguments.");
  }
  if (x === 0) return 1;
  return x < a + 1 ? 1 - gser(a, x) : gcf(a, x);
}

/** Series representation of P(a, x), best for x < a+1. */
function gser(a: number, x: number): number {
  const gln = lnGammaCore(a);
  let ap = a;
  let sum = 1 / a;
  let del = sum;
  for (let n = 1; n <= ITMAX; n += 1) {
    ap += 1;
    del *= x / ap;
    sum += del;
    if (Math.abs(del) < Math.abs(sum) * EPS) {
      return sum * Math.exp(-x + a * Math.log(x) - gln);
    }
  }
  fail("domain", "The incomplete gamma didn't converge.", "The parameter a is too large for this form.");
}

/** Continued-fraction representation of Q(a, x), best for x ≥ a+1. */
function gcf(a: number, x: number): number {
  const gln = lnGammaCore(a);
  let b = x + 1 - a;
  let c = 1 / FPMIN;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i <= ITMAX; i += 1) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = b + an / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return Math.exp(-x + a * Math.log(x) - gln) * h;
}

/* ------------------------------------------------------------------ *
 * erfc / erfinv (erf itself stays mathjs's machine-precision builtin)
 * ------------------------------------------------------------------ */

/** Complementary error function via Q(1/2, x²) — precise deep into the tail. */
export function erfcCore(x: number): number {
  if (x < 0) return 2 - erfcCore(-x);
  if (x === 0) return 1;
  return gammq(0.5, x * x);
}

/**
 * Standard-normal quantile (Acklam's rational approximation + one Halley
 * refinement against the erfc-based CDF → ~1e-15).
 */
export function qnormCore(p: number): number {
  if (!(p > 0 && p < 1)) {
    fail("domain", "A probability must lie strictly between 0 and 1.", "Check the value of p.");
  }
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2, -3.066479806614716e1, 2.506628277459239];
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
  const pl = 0.02425;
  let x: number;
  if (p < pl) {
    const q = Math.sqrt(-2 * Math.log(p));
    x = (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  } else if (p <= 1 - pl) {
    const q = p - 0.5;
    const r = q * q;
    x = ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  } else {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    x = -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  // One Halley step against Φ(x) computed from erfc.
  const e = 0.5 * erfcCore(-x / Math.SQRT2) - p;
  const u = e * Math.sqrt(2 * Math.PI) * Math.exp((x * x) / 2);
  return x - u / (1 + (x * u) / 2);
}

/** Inverse error function, from the normal quantile. */
export function erfinvCore(p: number): number {
  if (!(p > -1 && p < 1)) {
    fail("domain", "erfinv needs −1 < p < 1.", "Check the argument.");
  }
  if (p === 0) return 0;
  return qnormCore((1 + p) / 2) / Math.SQRT2;
}

/* ------------------------------------------------------------------ *
 * Regularized incomplete beta I_x(a, b) — continued fraction
 * ------------------------------------------------------------------ */

export function ibetaReg(a: number, b: number, x: number): number {
  if (a <= 0 || b <= 0) {
    fail("domain", "The incomplete beta needs a > 0 and b > 0.", "Check the shape parameters.");
  }
  if (x < 0 || x > 1) {
    fail("domain", "The incomplete beta needs 0 ≤ x ≤ 1.", "Check the x argument.");
  }
  if (x === 0) return 0;
  if (x === 1) return 1;
  const bt = Math.exp(
    lnGammaCore(a + b) - lnGammaCore(a) - lnGammaCore(b) + a * Math.log(x) + b * Math.log(1 - x),
  );
  if (x < (a + 1) / (a + b + 2)) return (bt * betacf(a, b, x)) / a;
  return 1 - (bt * betacf(b, a, 1 - x)) / b;
}

function betacf(a: number, b: number, x: number): number {
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= ITMAX; m += 1) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return h;
}

/* ------------------------------------------------------------------ *
 * Bessel functions (classical NR rational approximations, ~1e-8 relative)
 * ------------------------------------------------------------------ */

function bessj0(x: number): number {
  const ax = Math.abs(x);
  if (ax < 8) {
    const y = x * x;
    const p1 = 57568490574 + y * (-13362590354 + y * (651619640.7 + y * (-11214424.18 + y * (77392.33017 + y * -184.9052456))));
    const p2 = 57568490411 + y * (1029532985 + y * (9494680.718 + y * (59272.64853 + y * (267.8532712 + y))));
    return p1 / p2;
  }
  const z = 8 / ax;
  const y = z * z;
  const xx = ax - 0.785398164;
  const p1 = 1 + y * (-0.1098628627e-2 + y * (0.2734510407e-4 + y * (-0.2073370639e-5 + y * 0.2093887211e-6)));
  const p2 = -0.1562499995e-1 + y * (0.1430488765e-3 + y * (-0.6911147651e-5 + y * (0.7621095161e-6 + y * -0.934935152e-7)));
  return Math.sqrt(0.636619772 / ax) * (Math.cos(xx) * p1 - z * Math.sin(xx) * p2);
}

function bessj1(x: number): number {
  const ax = Math.abs(x);
  let ans: number;
  if (ax < 8) {
    const y = x * x;
    const p1 = x * (72362614232 + y * (-7895059235 + y * (242396853.1 + y * (-2972611.439 + y * (15704.4826 + y * -30.16036606)))));
    const p2 = 144725228442 + y * (2300535178 + y * (18583304.74 + y * (99447.43394 + y * (376.9991397 + y))));
    ans = p1 / p2;
  } else {
    const z = 8 / ax;
    const y = z * z;
    const xx = ax - 2.356194491;
    const p1 = 1 + y * (0.183105e-2 + y * (-0.3516396496e-4 + y * (0.2457520174e-5 + y * -0.240337019e-6)));
    const p2 = 0.04687499995 + y * (-0.2002690873e-3 + y * (0.8449199096e-5 + y * (-0.88228987e-6 + y * 0.105787412e-6)));
    ans = Math.sqrt(0.636619772 / ax) * (Math.cos(xx) * p1 - z * Math.sin(xx) * p2);
    if (x < 0) ans = -ans;
  }
  return ans;
}

function bessy0(x: number): number {
  if (x <= 0) fail("domain", "Y0 needs x > 0.", "Bessel Y is undefined at or below zero.");
  if (x < 8) {
    const y = x * x;
    const p1 = -2957821389 + y * (7062834065 + y * (-512359803.6 + y * (10879881.29 + y * (-86327.92757 + y * 228.4622733))));
    const p2 = 40076544269 + y * (745249964.8 + y * (7189466.438 + y * (47447.2647 + y * (226.1030244 + y))));
    return p1 / p2 + 0.636619772 * bessj0(x) * Math.log(x);
  }
  const z = 8 / x;
  const y = z * z;
  const xx = x - 0.785398164;
  const p1 = 1 + y * (-0.1098628627e-2 + y * (0.2734510407e-4 + y * (-0.2073370639e-5 + y * 0.2093887211e-6)));
  const p2 = -0.1562499995e-1 + y * (0.1430488765e-3 + y * (-0.6911147651e-5 + y * (0.7621095161e-6 + y * -0.934935152e-7)));
  return Math.sqrt(0.636619772 / x) * (Math.sin(xx) * p1 + z * Math.cos(xx) * p2);
}

function bessy1(x: number): number {
  if (x <= 0) fail("domain", "Y1 needs x > 0.", "Bessel Y is undefined at or below zero.");
  if (x < 8) {
    const y = x * x;
    const p1 = x * (-4.900604943e12 + y * (1.27527439e12 + y * (-5.153438139e10 + y * (7.349264551e8 + y * (-4.237922726e6 + y * 8.511937935e3)))));
    const p2 = 2.499580570e13 + y * (4.244419664e11 + y * (3.733650367e9 + y * (2.245904002e7 + y * (1.02042605e5 + y * (3.549632885e2 + y)))));
    return p1 / p2 + 0.636619772 * (bessj1(x) * Math.log(x) - 1 / x);
  }
  const z = 8 / x;
  const y = z * z;
  const xx = x - 2.356194491;
  const p1 = 1 + y * (0.183105e-2 + y * (-0.3516396496e-4 + y * (0.2457520174e-5 + y * -0.240337019e-6)));
  const p2 = 0.04687499995 + y * (-0.2002690873e-3 + y * (0.8449199096e-5 + y * (-0.88228987e-6 + y * 0.105787412e-6)));
  return Math.sqrt(0.636619772 / x) * (Math.sin(xx) * p1 + z * Math.cos(xx) * p2);
}

/** J_n by stable recurrence (upward for n < x, downward Miller otherwise). */
function bessjn(n: number, x: number): number {
  if (n === 0) return bessj0(x);
  if (n === 1) return bessj1(x);
  const ax = Math.abs(x);
  if (ax === 0) return 0;
  const ACC = 40;
  const BIGNO = 1e10;
  const BIGNI = 1e-10;
  let ans: number;
  if (ax > n) {
    const tox = 2 / ax;
    let bjm = bessj0(ax);
    let bj = bessj1(ax);
    for (let j = 1; j < n; j += 1) {
      const bjp = j * tox * bj - bjm;
      bjm = bj;
      bj = bjp;
    }
    ans = bj;
  } else {
    const tox = 2 / ax;
    const m = 2 * Math.floor((n + Math.floor(Math.sqrt(ACC * n))) / 2);
    let jsum = 0;
    let sum = 0;
    let bjp = 0;
    let bj = 1;
    ans = 0;
    for (let j = m; j > 0; j -= 1) {
      const bjm = j * tox * bj - bjp;
      bjp = bj;
      bj = bjm;
      if (Math.abs(bj) > BIGNO) {
        bj *= BIGNI;
        bjp *= BIGNI;
        ans *= BIGNI;
        sum *= BIGNI;
      }
      if (jsum) sum += bj;
      jsum = 1 - jsum;
      if (j === n) ans = bjp;
    }
    sum = 2 * sum - bj;
    ans /= sum;
  }
  return x < 0 && n % 2 === 1 ? -ans : ans;
}

/** Y_n by upward recurrence (stable for Y). */
function bessyn(n: number, x: number): number {
  if (n === 0) return bessy0(x);
  if (n === 1) return bessy1(x);
  let bym = bessy0(x);
  let by = bessy1(x);
  const tox = 2 / x;
  for (let j = 1; j < n; j += 1) {
    const byp = j * tox * by - bym;
    bym = by;
    by = byp;
  }
  return by;
}

function bessi0(x: number): number {
  const ax = Math.abs(x);
  if (ax < 3.75) {
    const y = (x / 3.75) ** 2;
    return 1 + y * (3.5156229 + y * (3.0899424 + y * (1.2067492 + y * (0.2659732 + y * (0.360768e-1 + y * 0.45813e-2)))));
  }
  const y = 3.75 / ax;
  return (Math.exp(ax) / Math.sqrt(ax)) * (0.39894228 + y * (0.1328592e-1 + y * (0.225319e-2 + y * (-0.157565e-2 + y * (0.916281e-2 + y * (-0.2057706e-1 + y * (0.2635537e-1 + y * (-0.1647633e-1 + y * 0.392377e-2))))))));
}

function bessi1(x: number): number {
  const ax = Math.abs(x);
  let ans: number;
  if (ax < 3.75) {
    const y = (x / 3.75) ** 2;
    ans = ax * (0.5 + y * (0.87890594 + y * (0.51498869 + y * (0.15084934 + y * (0.2658733e-1 + y * (0.301532e-2 + y * 0.32411e-3))))));
  } else {
    const y = 3.75 / ax;
    let a = 0.2282967e-1 + y * (-0.2895312e-1 + y * (0.1787654e-1 + y * -0.420059e-2));
    a = 0.39894228 + y * (-0.3988024e-1 + y * (-0.362018e-2 + y * (0.163801e-2 + y * (-0.1031555e-1 + y * a))));
    ans = (a * Math.exp(ax)) / Math.sqrt(ax);
  }
  return x < 0 ? -ans : ans;
}

/** I_n by downward Miller recurrence. */
function bessin(n: number, x: number): number {
  if (n === 0) return bessi0(x);
  if (n === 1) return bessi1(x);
  if (x === 0) return 0;
  const ACC = 40;
  const BIGNO = 1e10;
  const BIGNI = 1e-10;
  const tox = 2 / Math.abs(x);
  let bip = 0;
  let bi = 1;
  let ans = 0;
  const m = 2 * (n + Math.floor(Math.sqrt(ACC * n)));
  for (let j = m; j > 0; j -= 1) {
    const bim = bip + j * tox * bi;
    bip = bi;
    bi = bim;
    if (Math.abs(bi) > BIGNO) {
      ans *= BIGNI;
      bi *= BIGNI;
      bip *= BIGNI;
    }
    if (j === n) ans = bip;
  }
  ans *= bessi0(x) / bi;
  return x < 0 && n % 2 === 1 ? -ans : ans;
}

function bessk0(x: number): number {
  if (x <= 0) fail("domain", "K0 needs x > 0.", "Bessel K is undefined at or below zero.");
  if (x <= 2) {
    const y = (x * x) / 4;
    return -Math.log(x / 2) * bessi0(x) + (-0.57721566 + y * (0.4227842 + y * (0.23069756 + y * (0.348859e-1 + y * (0.262698e-2 + y * (0.1075e-3 + y * 0.74e-5))))));
  }
  const y = 2 / x;
  return (Math.exp(-x) / Math.sqrt(x)) * (1.25331414 + y * (-0.7832358e-1 + y * (0.2189568e-1 + y * (-0.1062446e-1 + y * (0.587872e-2 + y * (-0.25154e-2 + y * 0.53208e-3))))));
}

function bessk1(x: number): number {
  if (x <= 0) fail("domain", "K1 needs x > 0.", "Bessel K is undefined at or below zero.");
  if (x <= 2) {
    const y = (x * x) / 4;
    return Math.log(x / 2) * bessi1(x) + (1 / x) * (1 + y * (0.15443144 + y * (-0.67278579 + y * (-0.18156897 + y * (-0.1919402e-1 + y * (-0.110404e-2 + y * -0.4686e-4))))));
  }
  const y = 2 / x;
  return (Math.exp(-x) / Math.sqrt(x)) * (1.25331414 + y * (0.23498619 + y * (-0.365562e-1 + y * (0.1504268e-1 + y * (-0.780353e-2 + y * (0.325614e-2 + y * -0.68245e-3))))));
}

/** K_n by upward recurrence (stable for K). */
function besskn(n: number, x: number): number {
  if (n === 0) return bessk0(x);
  if (n === 1) return bessk1(x);
  const tox = 2 / x;
  let bkm = bessk0(x);
  let bk = bessk1(x);
  for (let j = 1; j < n; j += 1) {
    const bkp = bkm + j * tox * bk;
    bkm = bk;
    bk = bkp;
  }
  return bk;
}

/* ------------------------------------------------------------------ *
 * Spherical Bessel j_n / y_n — closed forms + upward recurrence
 * ------------------------------------------------------------------ */

function sphj(n: number, x: number): number {
  if (x === 0) return n === 0 ? 1 : 0;
  const j0 = Math.sin(x) / x;
  if (n === 0) return j0;
  const j1 = Math.sin(x) / (x * x) - Math.cos(x) / x;
  if (n === 1) return j1;
  // Downward recurrence for stability at small x.
  if (n > Math.abs(x)) {
    const m = n + Math.floor(Math.sqrt(40 * n)) + 10;
    let jp = 0;
    let j = 1e-30;
    let target = 0;
    for (let k = m; k > 0; k -= 1) {
      const jm = ((2 * k + 1) / x) * j - jp;
      jp = j;
      j = jm;
      if (k - 1 === n) target = j;
      if (Math.abs(j) > 1e10) {
        j *= 1e-10;
        jp *= 1e-10;
        target *= 1e-10;
      }
    }
    return (target * j0) / j;
  }
  let jm = j0;
  let j = j1;
  for (let k = 1; k < n; k += 1) {
    const jp = ((2 * k + 1) / x) * j - jm;
    jm = j;
    j = jp;
  }
  return j;
}

function sphy(n: number, x: number): number {
  if (x <= 0) fail("domain", "ys needs x > 0.", "Spherical Bessel y is undefined at or below zero.");
  let ym = -Math.cos(x) / x;
  if (n === 0) return ym;
  let y = -Math.cos(x) / (x * x) - Math.sin(x) / x;
  for (let k = 1; k < n; k += 1) {
    const yp = ((2 * k + 1) / x) * y - ym;
    ym = y;
    y = yp;
  }
  return y;
}

/* ------------------------------------------------------------------ *
 * Registration
 * ------------------------------------------------------------------ */

export function makeSpecialFunctions(): Record<string, Fn> {
  const num = (v: unknown, fn: string): number => toNumber(v, fn, "argument");
  const order = (v: unknown, fn: string): number => {
    const n = Math.trunc(toNumber(v, fn, "order"));
    if (n < 0) fail("domain", `${fn}: the order must be 0 or more.`, "Use a non-negative integer order.");
    return n;
  };

  return {
    lnGamma: (x) => lnGammaCore(num(x, "lnGamma")),
    erfc: (x) => erfcCore(num(x, "erfc")),
    erfinv: (p) => erfinvCore(num(p, "erfinv")),
    /** Regularized incomplete beta I_x(a, b). */
    ibeta: (a, b, x) => ibetaReg(num(a, "ibeta"), num(b, "ibeta"), num(x, "ibeta")),
    // gammp/gammq stay internal (distributions build on them) — the names
    // pgamma/qgamma belong to the gamma DISTRIBUTION in the d/p/q/r scheme.
    J0: (x) => bessj0(num(x, "J0")),
    J1: (x) => bessj1(num(x, "J1")),
    Jn: (n, x) => bessjn(order(n, "Jn"), num(x, "Jn")),
    Y0: (x) => bessy0(num(x, "Y0")),
    Y1: (x) => bessy1(num(x, "Y1")),
    Yn: (n, x) => bessyn(order(n, "Yn"), num(x, "Yn")),
    I0: (x) => bessi0(num(x, "I0")),
    I1: (x) => bessi1(num(x, "I1")),
    In: (n, x) => bessin(order(n, "In"), num(x, "In")),
    K0: (x) => bessk0(num(x, "K0")),
    K1: (x) => bessk1(num(x, "K1")),
    Kn: (n, x) => besskn(order(n, "Kn"), num(x, "Kn")),
    js: (n, x) => sphj(order(n, "js"), num(x, "js")),
    ys: (n, x) => sphy(order(n, "ys"), num(x, "ys")),
  };
}
