import {
  __export,
  auditLog,
  errorLog,
  events,
  evidence,
  ipBlocks,
  missions,
  reports,
  sessions,
  uploads,
  users
} from "./chunk-X7QUGUQB.js";

// ../../packages/shared/src/plans.ts
var PLAN_MONTHLY_MISSIONS = { free: 5, pro: 50, team: 200 };
var isPlan = (p) => Object.hasOwn(PLAN_MONTHLY_MISSIONS, p);
var planLimit = (p) => isPlan(p) ? PLAN_MONTHLY_MISSIONS[p] : 0;
var missionsRemaining = (plan, used) => Math.max(0, planLimit(plan) - used);

// ../../packages/shared/src/errors.ts
import { z } from "zod";
var apiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.record(z.string(), z.unknown()).default({})
  })
});

// ../../packages/shared/src/features.ts
function hasFeatureAccess(goal, feature, onboarded = true) {
  if (feature !== "smart_purchase" && feature !== "business_starter") return false;
  if (goal === "both") return true;
  if (goal === "smart") return feature === "smart_purchase";
  if (goal === "business") return feature === "business_starter";
  return !onboarded || feature === "business_starter";
}

// ../../packages/shared/src/health.ts
import { z as z2 } from "zod";
var databaseStatus = z2.enum(["not_configured", "connecting", "ready", "error"]);
var healthSchema = z2.object({
  /** "degraded": the server runs but the database is not usable yet (see `database`). */
  status: z2.enum(["ok", "degraded"]),
  version: z2.string(),
  database: databaseStatus,
  providers_missing: z2.array(z2.string()).nullable()
});

// src/lib/i18n.ts
import { AsyncLocalStorage } from "node:async_hooks";

// ../../node_modules/decimal.js/decimal.mjs
var EXP_LIMIT = 9e15;
var MAX_DIGITS = 1e9;
var NUMERALS = "0123456789abcdef";
var LN10 = "2.3025850929940456840179914546843642076011014886287729760333279009675726096773524802359972050895982983419677840422862486334095254650828067566662873690987816894829072083255546808437998948262331985283935053089653777326288461633662222876982198867465436674744042432743651550489343149393914796194044002221051017141748003688084012647080685567743216228355220114804663715659121373450747856947683463616792101806445070648000277502684916746550586856935673420670581136429224554405758925724208241314695689016758940256776311356919292033376587141660230105703089634572075440370847469940168269282808481184289314848524948644871927809676271275775397027668605952496716674183485704422507197965004714951050492214776567636938662976979522110718264549734772662425709429322582798502585509785265383207606726317164309505995087807523710333101197857547331541421808427543863591778117054309827482385045648019095610299291824318237525357709750539565187697510374970888692180205189339507238539205144634197265287286965110862571492198849978748873771345686209167058";
var PI = "3.1415926535897932384626433832795028841971693993751058209749445923078164062862089986280348253421170679821480865132823066470938446095505822317253594081284811174502841027019385211055596446229489549303819644288109756659334461284756482337867831652712019091456485669234603486104543266482133936072602491412737245870066063155881748815209209628292540917153643678925903600113305305488204665213841469519415116094330572703657595919530921861173819326117931051185480744623799627495673518857527248912279381830119491298336733624406566430860213949463952247371907021798609437027705392171762931767523846748184676694051320005681271452635608277857713427577896091736371787214684409012249534301465495853710507922796892589235420199561121290219608640344181598136297747713099605187072113499999983729780499510597317328160963185950244594553469083026425223082533446850352619311881710100031378387528865875332083814206171776691473035982534904287554687311595628638823537875937519577818577805321712268066130019278766111959092164201989380952572010654858632789";
var DEFAULTS = {
  // These values must be integers within the stated ranges (inclusive).
  // Most of these values can be changed at run-time using the `Decimal.config` method.
  // The maximum number of significant digits of the result of a calculation or base conversion.
  // E.g. `Decimal.config({ precision: 20 });`
  precision: 20,
  // 1 to MAX_DIGITS
  // The rounding mode used when rounding to `precision`.
  //
  // ROUND_UP         0 Away from zero.
  // ROUND_DOWN       1 Towards zero.
  // ROUND_CEIL       2 Towards +Infinity.
  // ROUND_FLOOR      3 Towards -Infinity.
  // ROUND_HALF_UP    4 Towards nearest neighbour. If equidistant, up.
  // ROUND_HALF_DOWN  5 Towards nearest neighbour. If equidistant, down.
  // ROUND_HALF_EVEN  6 Towards nearest neighbour. If equidistant, towards even neighbour.
  // ROUND_HALF_CEIL  7 Towards nearest neighbour. If equidistant, towards +Infinity.
  // ROUND_HALF_FLOOR 8 Towards nearest neighbour. If equidistant, towards -Infinity.
  //
  // E.g.
  // `Decimal.rounding = 4;`
  // `Decimal.rounding = Decimal.ROUND_HALF_UP;`
  rounding: 4,
  // 0 to 8
  // The modulo mode used when calculating the modulus: a mod n.
  // The quotient (q = a / n) is calculated according to the corresponding rounding mode.
  // The remainder (r) is calculated as: r = a - n * q.
  //
  // UP         0 The remainder is positive if the dividend is negative, else is negative.
  // DOWN       1 The remainder has the same sign as the dividend (JavaScript %).
  // FLOOR      3 The remainder has the same sign as the divisor (Python %).
  // HALF_EVEN  6 The IEEE 754 remainder function.
  // EUCLID     9 Euclidian division. q = sign(n) * floor(a / abs(n)). Always positive.
  //
  // Truncated division (1), floored division (3), the IEEE 754 remainder (6), and Euclidian
  // division (9) are commonly used for the modulus operation. The other rounding modes can also
  // be used, but they may not give useful results.
  modulo: 1,
  // 0 to 9
  // The exponent value at and beneath which `toString` returns exponential notation.
  // JavaScript numbers: -7
  toExpNeg: -7,
  // 0 to -EXP_LIMIT
  // The exponent value at and above which `toString` returns exponential notation.
  // JavaScript numbers: 21
  toExpPos: 21,
  // 0 to EXP_LIMIT
  // The minimum exponent value, beneath which underflow to zero occurs.
  // JavaScript numbers: -324  (5e-324)
  minE: -EXP_LIMIT,
  // -1 to -EXP_LIMIT
  // The maximum exponent value, above which overflow to Infinity occurs.
  // JavaScript numbers: 308  (1.7976931348623157e+308)
  maxE: EXP_LIMIT,
  // 1 to EXP_LIMIT
  // Whether to use cryptographically-secure random number generation, if available.
  crypto: false
  // true/false
};
var inexact;
var quadrant;
var external = true;
var decimalError = "[DecimalError] ";
var invalidArgument = decimalError + "Invalid argument: ";
var precisionLimitExceeded = decimalError + "Precision limit exceeded";
var cryptoUnavailable = decimalError + "crypto unavailable";
var tag = "[object Decimal]";
var mathfloor = Math.floor;
var mathpow = Math.pow;
var isBinary = /^0b([01]+(\.[01]*)?|\.[01]+)(p[+-]?\d+)?$/i;
var isHex = /^0x([0-9a-f]+(\.[0-9a-f]*)?|\.[0-9a-f]+)(p[+-]?\d+)?$/i;
var isOctal = /^0o([0-7]+(\.[0-7]*)?|\.[0-7]+)(p[+-]?\d+)?$/i;
var isDecimal = /^(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?$/i;
var BASE = 1e7;
var LOG_BASE = 7;
var MAX_SAFE_INTEGER = 9007199254740991;
var LN10_PRECISION = LN10.length - 1;
var PI_PRECISION = PI.length - 1;
var P = { toStringTag: tag };
P.absoluteValue = P.abs = function() {
  var x = new this.constructor(this);
  if (x.s < 0) x.s = 1;
  return finalise(x);
};
P.ceil = function() {
  return finalise(new this.constructor(this), this.e + 1, 2);
};
P.clampedTo = P.clamp = function(min2, max2) {
  var k, x = this, Ctor = x.constructor;
  min2 = new Ctor(min2);
  max2 = new Ctor(max2);
  if (!min2.s || !max2.s) return new Ctor(NaN);
  if (min2.gt(max2)) throw Error(invalidArgument + max2);
  k = x.cmp(min2);
  return k < 0 ? min2 : x.cmp(max2) > 0 ? max2 : new Ctor(x);
};
P.comparedTo = P.cmp = function(y) {
  var i, j, xdL, ydL, x = this, xd = x.d, yd = (y = new x.constructor(y)).d, xs = x.s, ys = y.s;
  if (!xd || !yd) {
    return !xs || !ys ? NaN : xs !== ys ? xs : xd === yd ? 0 : !xd ^ xs < 0 ? 1 : -1;
  }
  if (!xd[0] || !yd[0]) return xd[0] ? xs : yd[0] ? -ys : 0;
  if (xs !== ys) return xs;
  if (x.e !== y.e) return x.e > y.e ^ xs < 0 ? 1 : -1;
  xdL = xd.length;
  ydL = yd.length;
  for (i = 0, j = xdL < ydL ? xdL : ydL; i < j; ++i) {
    if (xd[i] !== yd[i]) return xd[i] > yd[i] ^ xs < 0 ? 1 : -1;
  }
  return xdL === ydL ? 0 : xdL > ydL ^ xs < 0 ? 1 : -1;
};
P.cosine = P.cos = function() {
  var pr, rm, x = this, Ctor = x.constructor;
  if (!x.d) return new Ctor(NaN);
  if (!x.d[0]) return new Ctor(1);
  pr = Ctor.precision;
  rm = Ctor.rounding;
  Ctor.precision = pr + Math.max(x.e, x.sd()) + LOG_BASE;
  Ctor.rounding = 1;
  x = cosine(Ctor, toLessThanHalfPi(Ctor, x));
  Ctor.precision = pr;
  Ctor.rounding = rm;
  return finalise(quadrant == 2 || quadrant == 3 ? x.neg() : x, pr, rm, true);
};
P.cubeRoot = P.cbrt = function() {
  var e, m, n, r, rep, s, sd, t, t3, t3plusx, x = this, Ctor = x.constructor;
  if (!x.isFinite() || x.isZero()) return new Ctor(x);
  external = false;
  s = x.s * mathpow(x.s * x, 1 / 3);
  if (!s || Math.abs(s) == 1 / 0) {
    n = digitsToString(x.d);
    e = x.e;
    if (s = (e - n.length + 1) % 3) n += s == 1 || s == -2 ? "0" : "00";
    s = mathpow(n, 1 / 3);
    e = mathfloor((e + 1) / 3) - (e % 3 == (e < 0 ? -1 : 2));
    if (s == 1 / 0) {
      n = "5e" + e;
    } else {
      n = s.toExponential();
      n = n.slice(0, n.indexOf("e") + 1) + e;
    }
    r = new Ctor(n);
    r.s = x.s;
  } else {
    r = new Ctor(s.toString());
  }
  sd = (e = Ctor.precision) + 3;
  for (; ; ) {
    t = r;
    t3 = t.times(t).times(t);
    t3plusx = t3.plus(x);
    r = divide(t3plusx.plus(x).times(t), t3plusx.plus(t3), sd + 2, 1);
    if (digitsToString(t.d).slice(0, sd) === (n = digitsToString(r.d)).slice(0, sd)) {
      n = n.slice(sd - 3, sd + 1);
      if (n == "9999" || !rep && n == "4999") {
        if (!rep) {
          finalise(t, e + 1, 0);
          if (t.times(t).times(t).eq(x)) {
            r = t;
            break;
          }
        }
        sd += 4;
        rep = 1;
      } else {
        if (!+n || !+n.slice(1) && n.charAt(0) == "5") {
          finalise(r, e + 1, 1);
          m = !r.times(r).times(r).eq(x);
        }
        break;
      }
    }
  }
  external = true;
  return finalise(r, e, Ctor.rounding, m);
};
P.decimalPlaces = P.dp = function() {
  var w, d = this.d, n = NaN;
  if (d) {
    w = d.length - 1;
    n = (w - mathfloor(this.e / LOG_BASE)) * LOG_BASE;
    w = d[w];
    if (w) for (; w % 10 == 0; w /= 10) n--;
    if (n < 0) n = 0;
  }
  return n;
};
P.dividedBy = P.div = function(y) {
  return divide(this, new this.constructor(y));
};
P.dividedToIntegerBy = P.divToInt = function(y) {
  var x = this, Ctor = x.constructor;
  return finalise(divide(x, new Ctor(y), 0, 1, 1), Ctor.precision, Ctor.rounding);
};
P.equals = P.eq = function(y) {
  return this.cmp(y) === 0;
};
P.floor = function() {
  return finalise(new this.constructor(this), this.e + 1, 3);
};
P.greaterThan = P.gt = function(y) {
  return this.cmp(y) > 0;
};
P.greaterThanOrEqualTo = P.gte = function(y) {
  var k = this.cmp(y);
  return k == 1 || k === 0;
};
P.hyperbolicCosine = P.cosh = function() {
  var k, n, pr, rm, len, x = this, Ctor = x.constructor, one = new Ctor(1);
  if (!x.isFinite()) return new Ctor(x.s ? 1 / 0 : NaN);
  if (x.isZero()) return one;
  pr = Ctor.precision;
  rm = Ctor.rounding;
  Ctor.precision = pr + Math.max(x.e, x.sd()) + 4;
  Ctor.rounding = 1;
  len = x.d.length;
  if (len < 32) {
    k = Math.ceil(len / 3);
    n = (1 / tinyPow(4, k)).toString();
  } else {
    k = 16;
    n = "2.3283064365386962890625e-10";
  }
  x = taylorSeries(Ctor, 1, x.times(n), new Ctor(1), true);
  var cosh2_x, i = k, d8 = new Ctor(8);
  for (; i--; ) {
    cosh2_x = x.times(x);
    x = one.minus(cosh2_x.times(d8.minus(cosh2_x.times(d8))));
  }
  return finalise(x, Ctor.precision = pr, Ctor.rounding = rm, true);
};
P.hyperbolicSine = P.sinh = function() {
  var k, pr, rm, len, x = this, Ctor = x.constructor;
  if (!x.isFinite() || x.isZero()) return new Ctor(x);
  pr = Ctor.precision;
  rm = Ctor.rounding;
  Ctor.precision = pr + Math.max(x.e, x.sd()) + 4;
  Ctor.rounding = 1;
  len = x.d.length;
  if (len < 3) {
    x = taylorSeries(Ctor, 2, x, x, true);
  } else {
    k = 1.4 * Math.sqrt(len);
    k = k > 16 ? 16 : k | 0;
    x = x.times(1 / tinyPow(5, k));
    x = taylorSeries(Ctor, 2, x, x, true);
    var sinh2_x, d5 = new Ctor(5), d16 = new Ctor(16), d20 = new Ctor(20);
    for (; k--; ) {
      sinh2_x = x.times(x);
      x = x.times(d5.plus(sinh2_x.times(d16.times(sinh2_x).plus(d20))));
    }
  }
  Ctor.precision = pr;
  Ctor.rounding = rm;
  return finalise(x, pr, rm, true);
};
P.hyperbolicTangent = P.tanh = function() {
  var pr, rm, x = this, Ctor = x.constructor;
  if (!x.isFinite()) return new Ctor(x.s);
  if (x.isZero()) return new Ctor(x);
  pr = Ctor.precision;
  rm = Ctor.rounding;
  Ctor.precision = pr + 7;
  Ctor.rounding = 1;
  return divide(x.sinh(), x.cosh(), Ctor.precision = pr, Ctor.rounding = rm);
};
P.inverseCosine = P.acos = function() {
  var x = this, Ctor = x.constructor, k = x.abs().cmp(1), pr = Ctor.precision, rm = Ctor.rounding;
  if (k !== -1) {
    return k === 0 ? x.isNeg() ? getPi(Ctor, pr, rm) : new Ctor(0) : new Ctor(NaN);
  }
  if (x.isZero()) return getPi(Ctor, pr + 4, rm).times(0.5);
  Ctor.precision = pr + 6;
  Ctor.rounding = 1;
  x = new Ctor(1).minus(x).div(x.plus(1)).sqrt().atan();
  Ctor.precision = pr;
  Ctor.rounding = rm;
  return x.times(2);
};
P.inverseHyperbolicCosine = P.acosh = function() {
  var pr, rm, x = this, Ctor = x.constructor;
  if (x.lte(1)) return new Ctor(x.eq(1) ? 0 : NaN);
  if (!x.isFinite()) return new Ctor(x);
  pr = Ctor.precision;
  rm = Ctor.rounding;
  Ctor.precision = pr + Math.max(Math.abs(x.e), x.sd()) + 4;
  Ctor.rounding = 1;
  external = false;
  x = x.times(x).minus(1).sqrt().plus(x);
  external = true;
  Ctor.precision = pr;
  Ctor.rounding = rm;
  return x.ln();
};
P.inverseHyperbolicSine = P.asinh = function() {
  var pr, rm, x = this, Ctor = x.constructor;
  if (!x.isFinite() || x.isZero()) return new Ctor(x);
  pr = Ctor.precision;
  rm = Ctor.rounding;
  Ctor.precision = pr + 2 * Math.max(Math.abs(x.e), x.sd()) + 6;
  Ctor.rounding = 1;
  external = false;
  x = x.times(x).plus(1).sqrt().plus(x);
  external = true;
  Ctor.precision = pr;
  Ctor.rounding = rm;
  return x.ln();
};
P.inverseHyperbolicTangent = P.atanh = function() {
  var pr, rm, wpr, xsd, x = this, Ctor = x.constructor;
  if (!x.isFinite()) return new Ctor(NaN);
  if (x.e >= 0) return new Ctor(x.abs().eq(1) ? x.s / 0 : x.isZero() ? x : NaN);
  pr = Ctor.precision;
  rm = Ctor.rounding;
  xsd = x.sd();
  if (Math.max(xsd, pr) < 2 * -x.e - 1) return finalise(new Ctor(x), pr, rm, true);
  Ctor.precision = wpr = xsd - x.e;
  x = divide(x.plus(1), new Ctor(1).minus(x), wpr + pr, 1);
  Ctor.precision = pr + 4;
  Ctor.rounding = 1;
  x = x.ln();
  Ctor.precision = pr;
  Ctor.rounding = rm;
  return x.times(0.5);
};
P.inverseSine = P.asin = function() {
  var halfPi, k, pr, rm, x = this, Ctor = x.constructor;
  if (x.isZero()) return new Ctor(x);
  k = x.abs().cmp(1);
  pr = Ctor.precision;
  rm = Ctor.rounding;
  if (k !== -1) {
    if (k === 0) {
      halfPi = getPi(Ctor, pr + 4, rm).times(0.5);
      halfPi.s = x.s;
      return halfPi;
    }
    return new Ctor(NaN);
  }
  Ctor.precision = pr + 6;
  Ctor.rounding = 1;
  x = x.div(new Ctor(1).minus(x.times(x)).sqrt().plus(1)).atan();
  Ctor.precision = pr;
  Ctor.rounding = rm;
  return x.times(2);
};
P.inverseTangent = P.atan = function() {
  var i, j, k, n, px, t, r, wpr, x2, x = this, Ctor = x.constructor, pr = Ctor.precision, rm = Ctor.rounding;
  if (!x.isFinite()) {
    if (!x.s) return new Ctor(NaN);
    if (pr + 4 <= PI_PRECISION) {
      r = getPi(Ctor, pr + 4, rm).times(0.5);
      r.s = x.s;
      return r;
    }
  } else if (x.isZero()) {
    return new Ctor(x);
  } else if (x.abs().eq(1) && pr + 4 <= PI_PRECISION) {
    r = getPi(Ctor, pr + 4, rm).times(0.25);
    r.s = x.s;
    return r;
  }
  Ctor.precision = wpr = pr + 10;
  Ctor.rounding = 1;
  k = Math.min(28, wpr / LOG_BASE + 2 | 0);
  for (i = k; i; --i) x = x.div(x.times(x).plus(1).sqrt().plus(1));
  external = false;
  j = Math.ceil(wpr / LOG_BASE);
  n = 1;
  x2 = x.times(x);
  r = new Ctor(x);
  px = x;
  for (; i !== -1; ) {
    px = px.times(x2);
    t = r.minus(px.div(n += 2));
    px = px.times(x2);
    r = t.plus(px.div(n += 2));
    if (r.d[j] !== void 0) for (i = j; r.d[i] === t.d[i] && i--; ) ;
  }
  if (k) r = r.times(2 << k - 1);
  external = true;
  return finalise(r, Ctor.precision = pr, Ctor.rounding = rm, true);
};
P.isFinite = function() {
  return !!this.d;
};
P.isInteger = P.isInt = function() {
  return !!this.d && mathfloor(this.e / LOG_BASE) > this.d.length - 2;
};
P.isNaN = function() {
  return !this.s;
};
P.isNegative = P.isNeg = function() {
  return this.s < 0;
};
P.isPositive = P.isPos = function() {
  return this.s > 0;
};
P.isZero = function() {
  return !!this.d && this.d[0] === 0;
};
P.lessThan = P.lt = function(y) {
  return this.cmp(y) < 0;
};
P.lessThanOrEqualTo = P.lte = function(y) {
  return this.cmp(y) < 1;
};
P.logarithm = P.log = function(base) {
  var isBase10, d, denominator, k, inf, num2, sd, r, arg = this, Ctor = arg.constructor, pr = Ctor.precision, rm = Ctor.rounding, guard = 5;
  if (base == null) {
    base = new Ctor(10);
    isBase10 = true;
  } else {
    base = new Ctor(base);
    d = base.d;
    if (base.s < 0 || !d || !d[0] || base.eq(1)) return new Ctor(NaN);
    isBase10 = base.eq(10);
  }
  d = arg.d;
  if (arg.s < 0 || !d || !d[0] || arg.eq(1)) {
    return new Ctor(d && !d[0] ? -1 / 0 : arg.s != 1 ? NaN : d ? 0 : 1 / 0);
  }
  if (isBase10) {
    if (d.length > 1) {
      inf = true;
    } else {
      for (k = d[0]; k % 10 === 0; ) k /= 10;
      inf = k !== 1;
    }
  }
  external = false;
  sd = pr + guard;
  num2 = naturalLogarithm(arg, sd);
  denominator = isBase10 ? getLn10(Ctor, sd + 10) : naturalLogarithm(base, sd);
  r = divide(num2, denominator, sd, 1);
  if (checkRoundingDigits(r.d, k = pr, rm)) {
    do {
      sd += 10;
      num2 = naturalLogarithm(arg, sd);
      denominator = isBase10 ? getLn10(Ctor, sd + 10) : naturalLogarithm(base, sd);
      r = divide(num2, denominator, sd, 1);
      if (!inf) {
        if (+digitsToString(r.d).slice(k + 1, k + 15) + 1 == 1e14) {
          r = finalise(r, pr + 1, 0);
        }
        break;
      }
    } while (checkRoundingDigits(r.d, k += 10, rm));
  }
  external = true;
  return finalise(r, pr, rm);
};
P.minus = P.sub = function(y) {
  var d, e, i, j, k, len, pr, rm, xd, xe, xLTy, yd, x = this, Ctor = x.constructor;
  y = new Ctor(y);
  if (!x.d || !y.d) {
    if (!x.s || !y.s) y = new Ctor(NaN);
    else if (x.d) y.s = -y.s;
    else y = new Ctor(y.d || x.s !== y.s ? x : NaN);
    return y;
  }
  if (x.s != y.s) {
    y.s = -y.s;
    return x.plus(y);
  }
  xd = x.d;
  yd = y.d;
  pr = Ctor.precision;
  rm = Ctor.rounding;
  if (!xd[0] || !yd[0]) {
    if (yd[0]) y.s = -y.s;
    else if (xd[0]) y = new Ctor(x);
    else return new Ctor(rm === 3 ? -0 : 0);
    return external ? finalise(y, pr, rm) : y;
  }
  e = mathfloor(y.e / LOG_BASE);
  xe = mathfloor(x.e / LOG_BASE);
  xd = xd.slice();
  k = xe - e;
  if (k) {
    xLTy = k < 0;
    if (xLTy) {
      d = xd;
      k = -k;
      len = yd.length;
    } else {
      d = yd;
      e = xe;
      len = xd.length;
    }
    i = Math.max(Math.ceil(pr / LOG_BASE), len) + 2;
    if (k > i) {
      k = i;
      d.length = 1;
    }
    d.reverse();
    for (i = k; i--; ) d.push(0);
    d.reverse();
  } else {
    i = xd.length;
    len = yd.length;
    xLTy = i < len;
    if (xLTy) len = i;
    for (i = 0; i < len; i++) {
      if (xd[i] != yd[i]) {
        xLTy = xd[i] < yd[i];
        break;
      }
    }
    k = 0;
  }
  if (xLTy) {
    d = xd;
    xd = yd;
    yd = d;
    y.s = -y.s;
  }
  len = xd.length;
  for (i = yd.length - len; i > 0; --i) xd[len++] = 0;
  for (i = yd.length; i > k; ) {
    if (xd[--i] < yd[i]) {
      for (j = i; j && xd[--j] === 0; ) xd[j] = BASE - 1;
      --xd[j];
      xd[i] += BASE;
    }
    xd[i] -= yd[i];
  }
  for (; xd[--len] === 0; ) xd.pop();
  for (; xd[0] === 0; xd.shift()) --e;
  if (!xd[0]) return new Ctor(rm === 3 ? -0 : 0);
  y.d = xd;
  y.e = getBase10Exponent(xd, e);
  return external ? finalise(y, pr, rm) : y;
};
P.modulo = P.mod = function(y) {
  var q, x = this, Ctor = x.constructor;
  y = new Ctor(y);
  if (!x.d || !y.s || y.d && !y.d[0]) return new Ctor(NaN);
  if (!y.d || x.d && !x.d[0]) {
    return finalise(new Ctor(x), Ctor.precision, Ctor.rounding);
  }
  external = false;
  if (Ctor.modulo == 9) {
    q = divide(x, y.abs(), 0, 3, 1);
    q.s *= y.s;
  } else {
    q = divide(x, y, 0, Ctor.modulo, 1);
  }
  q = q.times(y);
  external = true;
  return x.minus(q);
};
P.naturalExponential = P.exp = function() {
  return naturalExponential(this);
};
P.naturalLogarithm = P.ln = function() {
  return naturalLogarithm(this);
};
P.negated = P.neg = function() {
  var x = new this.constructor(this);
  x.s = -x.s;
  return finalise(x);
};
P.plus = P.add = function(y) {
  var carry, d, e, i, k, len, pr, rm, xd, yd, x = this, Ctor = x.constructor;
  y = new Ctor(y);
  if (!x.d || !y.d) {
    if (!x.s || !y.s) y = new Ctor(NaN);
    else if (!x.d) y = new Ctor(y.d || x.s === y.s ? x : NaN);
    return y;
  }
  if (x.s != y.s) {
    y.s = -y.s;
    return x.minus(y);
  }
  xd = x.d;
  yd = y.d;
  pr = Ctor.precision;
  rm = Ctor.rounding;
  if (!xd[0] || !yd[0]) {
    if (!yd[0]) y = new Ctor(x);
    return external ? finalise(y, pr, rm) : y;
  }
  k = mathfloor(x.e / LOG_BASE);
  e = mathfloor(y.e / LOG_BASE);
  xd = xd.slice();
  i = k - e;
  if (i) {
    if (i < 0) {
      d = xd;
      i = -i;
      len = yd.length;
    } else {
      d = yd;
      e = k;
      len = xd.length;
    }
    k = Math.ceil(pr / LOG_BASE);
    len = k > len ? k + 1 : len + 1;
    if (i > len) {
      i = len;
      d.length = 1;
    }
    d.reverse();
    for (; i--; ) d.push(0);
    d.reverse();
  }
  len = xd.length;
  i = yd.length;
  if (len - i < 0) {
    i = len;
    d = yd;
    yd = xd;
    xd = d;
  }
  for (carry = 0; i; ) {
    carry = (xd[--i] = xd[i] + yd[i] + carry) / BASE | 0;
    xd[i] %= BASE;
  }
  if (carry) {
    xd.unshift(carry);
    ++e;
  }
  for (len = xd.length; xd[--len] == 0; ) xd.pop();
  y.d = xd;
  y.e = getBase10Exponent(xd, e);
  return external ? finalise(y, pr, rm) : y;
};
P.precision = P.sd = function(z3) {
  var k, x = this;
  if (z3 !== void 0 && z3 !== !!z3 && z3 !== 1 && z3 !== 0) throw Error(invalidArgument + z3);
  if (x.d) {
    k = getPrecision(x.d);
    if (z3 && x.e + 1 > k) k = x.e + 1;
  } else {
    k = NaN;
  }
  return k;
};
P.round = function() {
  var x = this, Ctor = x.constructor;
  return finalise(new Ctor(x), x.e + 1, Ctor.rounding);
};
P.sine = P.sin = function() {
  var pr, rm, x = this, Ctor = x.constructor;
  if (!x.isFinite()) return new Ctor(NaN);
  if (x.isZero()) return new Ctor(x);
  pr = Ctor.precision;
  rm = Ctor.rounding;
  Ctor.precision = pr + Math.max(x.e, x.sd()) + LOG_BASE;
  Ctor.rounding = 1;
  x = sine(Ctor, toLessThanHalfPi(Ctor, x));
  Ctor.precision = pr;
  Ctor.rounding = rm;
  return finalise(quadrant > 2 ? x.neg() : x, pr, rm, true);
};
P.squareRoot = P.sqrt = function() {
  var m, n, sd, r, rep, t, x = this, d = x.d, e = x.e, s = x.s, Ctor = x.constructor;
  if (s !== 1 || !d || !d[0]) {
    return new Ctor(!s || s < 0 && (!d || d[0]) ? NaN : d ? x : 1 / 0);
  }
  external = false;
  s = Math.sqrt(+x);
  if (s == 0 || s == 1 / 0) {
    n = digitsToString(d);
    if ((n.length + e) % 2 == 0) n += "0";
    s = Math.sqrt(n);
    e = mathfloor((e + 1) / 2) - (e < 0 || e % 2);
    if (s == 1 / 0) {
      n = "5e" + e;
    } else {
      n = s.toExponential();
      n = n.slice(0, n.indexOf("e") + 1) + e;
    }
    r = new Ctor(n);
  } else {
    r = new Ctor(s.toString());
  }
  sd = (e = Ctor.precision) + 3;
  for (; ; ) {
    t = r;
    r = t.plus(divide(x, t, sd + 2, 1)).times(0.5);
    if (digitsToString(t.d).slice(0, sd) === (n = digitsToString(r.d)).slice(0, sd)) {
      n = n.slice(sd - 3, sd + 1);
      if (n == "9999" || !rep && n == "4999") {
        if (!rep) {
          finalise(t, e + 1, 0);
          if (t.times(t).eq(x)) {
            r = t;
            break;
          }
        }
        sd += 4;
        rep = 1;
      } else {
        if (!+n || !+n.slice(1) && n.charAt(0) == "5") {
          finalise(r, e + 1, 1);
          m = !r.times(r).eq(x);
        }
        break;
      }
    }
  }
  external = true;
  return finalise(r, e, Ctor.rounding, m);
};
P.tangent = P.tan = function() {
  var pr, rm, x = this, Ctor = x.constructor;
  if (!x.isFinite()) return new Ctor(NaN);
  if (x.isZero()) return new Ctor(x);
  pr = Ctor.precision;
  rm = Ctor.rounding;
  Ctor.precision = pr + 10;
  Ctor.rounding = 1;
  x = x.sin();
  x.s = 1;
  x = divide(x, new Ctor(1).minus(x.times(x)).sqrt(), pr + 10, 0);
  Ctor.precision = pr;
  Ctor.rounding = rm;
  return finalise(quadrant == 2 || quadrant == 4 ? x.neg() : x, pr, rm, true);
};
P.times = P.mul = function(y) {
  var carry, e, i, k, r, rL, t, xdL, ydL, x = this, Ctor = x.constructor, xd = x.d, yd = (y = new Ctor(y)).d;
  y.s *= x.s;
  if (!xd || !xd[0] || !yd || !yd[0]) {
    return new Ctor(!y.s || xd && !xd[0] && !yd || yd && !yd[0] && !xd ? NaN : !xd || !yd ? y.s / 0 : y.s * 0);
  }
  e = mathfloor(x.e / LOG_BASE) + mathfloor(y.e / LOG_BASE);
  xdL = xd.length;
  ydL = yd.length;
  if (xdL < ydL) {
    r = xd;
    xd = yd;
    yd = r;
    rL = xdL;
    xdL = ydL;
    ydL = rL;
  }
  r = [];
  rL = xdL + ydL;
  for (i = rL; i--; ) r.push(0);
  for (i = ydL; --i >= 0; ) {
    carry = 0;
    for (k = xdL + i; k > i; ) {
      t = r[k] + yd[i] * xd[k - i - 1] + carry;
      r[k--] = t % BASE | 0;
      carry = t / BASE | 0;
    }
    r[k] = (r[k] + carry) % BASE | 0;
  }
  for (; !r[--rL]; ) r.pop();
  if (carry) ++e;
  else r.shift();
  y.d = r;
  y.e = getBase10Exponent(r, e);
  return external ? finalise(y, Ctor.precision, Ctor.rounding) : y;
};
P.toBinary = function(sd, rm) {
  return toStringBinary(this, 2, sd, rm);
};
P.toDecimalPlaces = P.toDP = function(dp, rm) {
  var x = this, Ctor = x.constructor;
  x = new Ctor(x);
  if (dp === void 0) return x;
  checkInt32(dp, 0, MAX_DIGITS);
  if (rm === void 0) rm = Ctor.rounding;
  else checkInt32(rm, 0, 8);
  return finalise(x, dp + x.e + 1, rm);
};
P.toExponential = function(dp, rm) {
  var str, x = this, Ctor = x.constructor;
  if (dp === void 0) {
    str = finiteToString(x, true);
  } else {
    checkInt32(dp, 0, MAX_DIGITS);
    if (rm === void 0) rm = Ctor.rounding;
    else checkInt32(rm, 0, 8);
    x = finalise(new Ctor(x), dp + 1, rm);
    str = finiteToString(x, true, dp + 1);
  }
  return x.isNeg() && !x.isZero() ? "-" + str : str;
};
P.toFixed = function(dp, rm) {
  var str, y, x = this, Ctor = x.constructor;
  if (dp === void 0) {
    str = finiteToString(x);
  } else {
    checkInt32(dp, 0, MAX_DIGITS);
    if (rm === void 0) rm = Ctor.rounding;
    else checkInt32(rm, 0, 8);
    y = finalise(new Ctor(x), dp + x.e + 1, rm);
    str = finiteToString(y, false, dp + y.e + 1);
  }
  return x.isNeg() && !x.isZero() ? "-" + str : str;
};
P.toFraction = function(maxD) {
  var d, d0, d1, d2, e, k, n, n0, n1, pr, q, r, x = this, xd = x.d, Ctor = x.constructor;
  if (!xd) return new Ctor(x);
  n1 = d0 = new Ctor(1);
  d1 = n0 = new Ctor(0);
  d = new Ctor(d1);
  e = d.e = getPrecision(xd) - x.e - 1;
  k = e % LOG_BASE;
  d.d[0] = mathpow(10, k < 0 ? LOG_BASE + k : k);
  if (maxD == null) {
    maxD = e > 0 ? d : n1;
  } else {
    n = new Ctor(maxD);
    if (!n.isInt() || n.lt(n1)) throw Error(invalidArgument + n);
    maxD = n.gt(d) ? e > 0 ? d : n1 : n;
  }
  external = false;
  n = new Ctor(digitsToString(xd));
  pr = Ctor.precision;
  Ctor.precision = e = xd.length * LOG_BASE * 2;
  for (; ; ) {
    q = divide(n, d, 0, 1, 1);
    d2 = d0.plus(q.times(d1));
    if (d2.cmp(maxD) == 1) break;
    d0 = d1;
    d1 = d2;
    d2 = n1;
    n1 = n0.plus(q.times(d2));
    n0 = d2;
    d2 = d;
    d = n.minus(q.times(d2));
    n = d2;
  }
  d2 = divide(maxD.minus(d0), d1, 0, 1, 1);
  n0 = n0.plus(d2.times(n1));
  d0 = d0.plus(d2.times(d1));
  n0.s = n1.s = x.s;
  r = divide(n1, d1, e, 1).minus(x).abs().cmp(divide(n0, d0, e, 1).minus(x).abs()) < 1 ? [n1, d1] : [n0, d0];
  Ctor.precision = pr;
  external = true;
  return r;
};
P.toHexadecimal = P.toHex = function(sd, rm) {
  return toStringBinary(this, 16, sd, rm);
};
P.toNearest = function(y, rm) {
  var x = this, Ctor = x.constructor;
  x = new Ctor(x);
  if (y == null) {
    if (!x.d) return x;
    y = new Ctor(1);
    rm = Ctor.rounding;
  } else {
    y = new Ctor(y);
    if (rm === void 0) {
      rm = Ctor.rounding;
    } else {
      checkInt32(rm, 0, 8);
    }
    if (!x.d) return y.s ? x : y;
    if (!y.d) {
      if (y.s) y.s = x.s;
      return y;
    }
  }
  if (y.d[0]) {
    external = false;
    x = divide(x, y, 0, rm, 1).times(y);
    external = true;
    finalise(x);
  } else {
    y.s = x.s;
    x = y;
  }
  return x;
};
P.toNumber = function() {
  return +this;
};
P.toOctal = function(sd, rm) {
  return toStringBinary(this, 8, sd, rm);
};
P.toPower = P.pow = function(y) {
  var e, k, pr, r, rm, s, x = this, Ctor = x.constructor, yn = +(y = new Ctor(y));
  if (!x.d || !y.d || !x.d[0] || !y.d[0]) return new Ctor(mathpow(+x, yn));
  x = new Ctor(x);
  if (x.eq(1)) return x;
  pr = Ctor.precision;
  rm = Ctor.rounding;
  if (y.eq(1)) return finalise(x, pr, rm);
  e = mathfloor(y.e / LOG_BASE);
  if (e >= y.d.length - 1 && (k = yn < 0 ? -yn : yn) <= MAX_SAFE_INTEGER) {
    r = intPow(Ctor, x, k, pr);
    return y.s < 0 ? new Ctor(1).div(r) : finalise(r, pr, rm);
  }
  s = x.s;
  if (s < 0) {
    if (e < y.d.length - 1) return new Ctor(NaN);
    if ((y.d[e] & 1) == 0) s = 1;
    if (x.e == 0 && x.d[0] == 1 && x.d.length == 1) {
      x.s = s;
      return x;
    }
  }
  k = mathpow(+x, yn);
  e = k == 0 || !isFinite(k) ? mathfloor(yn * (Math.log("0." + digitsToString(x.d)) / Math.LN10 + x.e + 1)) : new Ctor(k + "").e;
  if (e > Ctor.maxE + 1 || e < Ctor.minE - 1) return new Ctor(e > 0 ? s / 0 : 0);
  external = false;
  Ctor.rounding = x.s = 1;
  k = Math.min(12, (e + "").length);
  r = naturalExponential(y.times(naturalLogarithm(x, pr + k)), pr);
  if (r.d) {
    r = finalise(r, pr + 5, 1);
    if (checkRoundingDigits(r.d, pr, rm)) {
      e = pr + 10;
      r = finalise(naturalExponential(y.times(naturalLogarithm(x, e + k)), e), e + 5, 1);
      if (+digitsToString(r.d).slice(pr + 1, pr + 15) + 1 == 1e14) {
        r = finalise(r, pr + 1, 0);
      }
    }
  }
  r.s = s;
  external = true;
  Ctor.rounding = rm;
  return finalise(r, pr, rm);
};
P.toPrecision = function(sd, rm) {
  var str, x = this, Ctor = x.constructor;
  if (sd === void 0) {
    str = finiteToString(x, x.e <= Ctor.toExpNeg || x.e >= Ctor.toExpPos);
  } else {
    checkInt32(sd, 1, MAX_DIGITS);
    if (rm === void 0) rm = Ctor.rounding;
    else checkInt32(rm, 0, 8);
    x = finalise(new Ctor(x), sd, rm);
    str = finiteToString(x, sd <= x.e || x.e <= Ctor.toExpNeg, sd);
  }
  return x.isNeg() && !x.isZero() ? "-" + str : str;
};
P.toSignificantDigits = P.toSD = function(sd, rm) {
  var x = this, Ctor = x.constructor;
  if (sd === void 0) {
    sd = Ctor.precision;
    rm = Ctor.rounding;
  } else {
    checkInt32(sd, 1, MAX_DIGITS);
    if (rm === void 0) rm = Ctor.rounding;
    else checkInt32(rm, 0, 8);
  }
  return finalise(new Ctor(x), sd, rm);
};
P.toString = function() {
  var x = this, Ctor = x.constructor, str = finiteToString(x, x.e <= Ctor.toExpNeg || x.e >= Ctor.toExpPos);
  return x.isNeg() && !x.isZero() ? "-" + str : str;
};
P.truncated = P.trunc = function() {
  return finalise(new this.constructor(this), this.e + 1, 1);
};
P.valueOf = P.toJSON = function() {
  var x = this, Ctor = x.constructor, str = finiteToString(x, x.e <= Ctor.toExpNeg || x.e >= Ctor.toExpPos);
  return x.isNeg() ? "-" + str : str;
};
function digitsToString(d) {
  var i, k, ws, indexOfLastWord = d.length - 1, str = "", w = d[0];
  if (indexOfLastWord > 0) {
    str += w;
    for (i = 1; i < indexOfLastWord; i++) {
      ws = d[i] + "";
      k = LOG_BASE - ws.length;
      if (k) str += getZeroString(k);
      str += ws;
    }
    w = d[i];
    ws = w + "";
    k = LOG_BASE - ws.length;
    if (k) str += getZeroString(k);
  } else if (w === 0) {
    return "0";
  }
  for (; w % 10 === 0; ) w /= 10;
  return str + w;
}
function checkInt32(i, min2, max2) {
  if (i !== ~~i || i < min2 || i > max2) {
    throw Error(invalidArgument + i);
  }
}
function checkRoundingDigits(d, i, rm, repeating) {
  var di, k, r, rd;
  for (k = d[0]; k >= 10; k /= 10) --i;
  if (--i < 0) {
    i += LOG_BASE;
    di = 0;
  } else {
    di = Math.ceil((i + 1) / LOG_BASE);
    i %= LOG_BASE;
  }
  k = mathpow(10, LOG_BASE - i);
  rd = d[di] % k | 0;
  if (repeating == null) {
    if (i < 3) {
      if (i == 0) rd = rd / 100 | 0;
      else if (i == 1) rd = rd / 10 | 0;
      r = rm < 4 && rd == 99999 || rm > 3 && rd == 49999 || rd == 5e4 || rd == 0;
    } else {
      r = (rm < 4 && rd + 1 == k || rm > 3 && rd + 1 == k / 2) && (d[di + 1] / k / 100 | 0) == mathpow(10, i - 2) - 1 || (rd == k / 2 || rd == 0) && (d[di + 1] / k / 100 | 0) == 0;
    }
  } else {
    if (i < 4) {
      if (i == 0) rd = rd / 1e3 | 0;
      else if (i == 1) rd = rd / 100 | 0;
      else if (i == 2) rd = rd / 10 | 0;
      r = (repeating || rm < 4) && rd == 9999 || !repeating && rm > 3 && rd == 4999;
    } else {
      r = ((repeating || rm < 4) && rd + 1 == k || !repeating && rm > 3 && rd + 1 == k / 2) && (d[di + 1] / k / 1e3 | 0) == mathpow(10, i - 3) - 1;
    }
  }
  return r;
}
function convertBase(str, baseIn, baseOut) {
  var j, arr = [0], arrL, i = 0, strL = str.length;
  for (; i < strL; ) {
    for (arrL = arr.length; arrL--; ) arr[arrL] *= baseIn;
    arr[0] += NUMERALS.indexOf(str.charAt(i++));
    for (j = 0; j < arr.length; j++) {
      if (arr[j] > baseOut - 1) {
        if (arr[j + 1] === void 0) arr[j + 1] = 0;
        arr[j + 1] += arr[j] / baseOut | 0;
        arr[j] %= baseOut;
      }
    }
  }
  return arr.reverse();
}
function cosine(Ctor, x) {
  var k, len, y;
  if (x.isZero()) return x;
  len = x.d.length;
  if (len < 32) {
    k = Math.ceil(len / 3);
    y = (1 / tinyPow(4, k)).toString();
  } else {
    k = 16;
    y = "2.3283064365386962890625e-10";
  }
  Ctor.precision += k;
  x = taylorSeries(Ctor, 1, x.times(y), new Ctor(1));
  for (var i = k; i--; ) {
    var cos2x = x.times(x);
    x = cos2x.times(cos2x).minus(cos2x).times(8).plus(1);
  }
  Ctor.precision -= k;
  return x;
}
var divide = /* @__PURE__ */ (function() {
  function multiplyInteger(x, k, base) {
    var temp, carry = 0, i = x.length;
    for (x = x.slice(); i--; ) {
      temp = x[i] * k + carry;
      x[i] = temp % base | 0;
      carry = temp / base | 0;
    }
    if (carry) x.unshift(carry);
    return x;
  }
  function compare(a, b, aL, bL) {
    var i, r;
    if (aL != bL) {
      r = aL > bL ? 1 : -1;
    } else {
      for (i = r = 0; i < aL; i++) {
        if (a[i] != b[i]) {
          r = a[i] > b[i] ? 1 : -1;
          break;
        }
      }
    }
    return r;
  }
  function subtract(a, b, aL, base) {
    var i = 0;
    for (; aL--; ) {
      a[aL] -= i;
      i = a[aL] < b[aL] ? 1 : 0;
      a[aL] = i * base + a[aL] - b[aL];
    }
    for (; !a[0] && a.length > 1; ) a.shift();
  }
  return function(x, y, pr, rm, dp, base) {
    var cmp, e, i, k, logBase, more, prod, prodL, q, qd, rem, remL, rem0, sd, t, xi, xL, yd0, yL, yz, Ctor = x.constructor, sign2 = x.s == y.s ? 1 : -1, xd = x.d, yd = y.d;
    if (!xd || !xd[0] || !yd || !yd[0]) {
      return new Ctor(
        // Return NaN if either NaN, or both Infinity or 0.
        !x.s || !y.s || (xd ? yd && xd[0] == yd[0] : !yd) ? NaN : (
          // Return ±0 if x is 0 or y is ±Infinity, or return ±Infinity as y is 0.
          xd && xd[0] == 0 || !yd ? sign2 * 0 : sign2 / 0
        )
      );
    }
    if (base) {
      logBase = 1;
      e = x.e - y.e;
    } else {
      base = BASE;
      logBase = LOG_BASE;
      e = mathfloor(x.e / logBase) - mathfloor(y.e / logBase);
    }
    yL = yd.length;
    xL = xd.length;
    q = new Ctor(sign2);
    qd = q.d = [];
    for (i = 0; yd[i] == (xd[i] || 0); i++) ;
    if (yd[i] > (xd[i] || 0)) e--;
    if (pr == null) {
      sd = pr = Ctor.precision;
      rm = Ctor.rounding;
    } else if (dp) {
      sd = pr + (x.e - y.e) + 1;
    } else {
      sd = pr;
    }
    if (sd < 0) {
      qd.push(1);
      more = true;
    } else {
      sd = sd / logBase + 2 | 0;
      i = 0;
      if (yL == 1) {
        k = 0;
        yd = yd[0];
        sd++;
        for (; (i < xL || k) && sd--; i++) {
          t = k * base + (xd[i] || 0);
          qd[i] = t / yd | 0;
          k = t % yd | 0;
        }
        more = k || i < xL;
      } else {
        k = base / (yd[0] + 1) | 0;
        if (k > 1) {
          yd = multiplyInteger(yd, k, base);
          xd = multiplyInteger(xd, k, base);
          yL = yd.length;
          xL = xd.length;
        }
        xi = yL;
        rem = xd.slice(0, yL);
        remL = rem.length;
        for (; remL < yL; ) rem[remL++] = 0;
        yz = yd.slice();
        yz.unshift(0);
        yd0 = yd[0];
        if (yd[1] >= base / 2) ++yd0;
        do {
          k = 0;
          cmp = compare(yd, rem, yL, remL);
          if (cmp < 0) {
            rem0 = rem[0];
            if (yL != remL) rem0 = rem0 * base + (rem[1] || 0);
            k = rem0 / yd0 | 0;
            if (k > 1) {
              if (k >= base) k = base - 1;
              prod = multiplyInteger(yd, k, base);
              prodL = prod.length;
              remL = rem.length;
              cmp = compare(prod, rem, prodL, remL);
              if (cmp == 1) {
                k--;
                subtract(prod, yL < prodL ? yz : yd, prodL, base);
              }
            } else {
              if (k == 0) cmp = k = 1;
              prod = yd.slice();
            }
            prodL = prod.length;
            if (prodL < remL) prod.unshift(0);
            subtract(rem, prod, remL, base);
            if (cmp == -1) {
              remL = rem.length;
              cmp = compare(yd, rem, yL, remL);
              if (cmp < 1) {
                k++;
                subtract(rem, yL < remL ? yz : yd, remL, base);
              }
            }
            remL = rem.length;
          } else if (cmp === 0) {
            k++;
            rem = [0];
          }
          qd[i++] = k;
          if (cmp && rem[0]) {
            rem[remL++] = xd[xi] || 0;
          } else {
            rem = [xd[xi]];
            remL = 1;
          }
        } while ((xi++ < xL || rem[0] !== void 0) && sd--);
        more = rem[0] !== void 0;
      }
      if (!qd[0]) qd.shift();
    }
    if (logBase == 1) {
      q.e = e;
      inexact = more;
    } else {
      for (i = 1, k = qd[0]; k >= 10; k /= 10) i++;
      q.e = i + e * logBase - 1;
      finalise(q, dp ? pr + q.e + 1 : pr, rm, more);
    }
    return q;
  };
})();
function finalise(x, sd, rm, isTruncated) {
  var digits, i, j, k, rd, roundUp, w, xd, xdi, Ctor = x.constructor;
  out: if (sd != null) {
    xd = x.d;
    if (!xd) return x;
    for (digits = 1, k = xd[0]; k >= 10; k /= 10) digits++;
    i = sd - digits;
    if (i < 0) {
      i += LOG_BASE;
      j = sd;
      w = xd[xdi = 0];
      rd = w / mathpow(10, digits - j - 1) % 10 | 0;
    } else {
      xdi = Math.ceil((i + 1) / LOG_BASE);
      k = xd.length;
      if (xdi >= k) {
        if (isTruncated) {
          for (; k++ <= xdi; ) xd.push(0);
          w = rd = 0;
          digits = 1;
          i %= LOG_BASE;
          j = i - LOG_BASE + 1;
        } else {
          break out;
        }
      } else {
        w = k = xd[xdi];
        for (digits = 1; k >= 10; k /= 10) digits++;
        i %= LOG_BASE;
        j = i - LOG_BASE + digits;
        rd = j < 0 ? 0 : w / mathpow(10, digits - j - 1) % 10 | 0;
      }
    }
    isTruncated = isTruncated || sd < 0 || xd[xdi + 1] !== void 0 || (j < 0 ? w : w % mathpow(10, digits - j - 1));
    roundUp = rm < 4 ? (rd || isTruncated) && (rm == 0 || rm == (x.s < 0 ? 3 : 2)) : rd > 5 || rd == 5 && (rm == 4 || isTruncated || rm == 6 && // Check whether the digit to the left of the rounding digit is odd.
    (i > 0 ? j > 0 ? w / mathpow(10, digits - j) : 0 : xd[xdi - 1]) % 10 & 1 || rm == (x.s < 0 ? 8 : 7));
    if (sd < 1 || !xd[0]) {
      xd.length = 0;
      if (roundUp) {
        sd -= x.e + 1;
        xd[0] = mathpow(10, (LOG_BASE - sd % LOG_BASE) % LOG_BASE);
        x.e = -sd || 0;
      } else {
        xd[0] = x.e = 0;
      }
      return x;
    }
    if (i == 0) {
      xd.length = xdi;
      k = 1;
      xdi--;
    } else {
      xd.length = xdi + 1;
      k = mathpow(10, LOG_BASE - i);
      xd[xdi] = j > 0 ? (w / mathpow(10, digits - j) % mathpow(10, j) | 0) * k : 0;
    }
    if (roundUp) {
      for (; ; ) {
        if (xdi == 0) {
          for (i = 1, j = xd[0]; j >= 10; j /= 10) i++;
          j = xd[0] += k;
          for (k = 1; j >= 10; j /= 10) k++;
          if (i != k) {
            x.e++;
            if (xd[0] == BASE) xd[0] = 1;
          }
          break;
        } else {
          xd[xdi] += k;
          if (xd[xdi] != BASE) break;
          xd[xdi--] = 0;
          k = 1;
        }
      }
    }
    for (i = xd.length; xd[--i] === 0; ) xd.pop();
  }
  if (external) {
    if (x.e > Ctor.maxE) {
      x.d = null;
      x.e = NaN;
    } else if (x.e < Ctor.minE) {
      x.e = 0;
      x.d = [0];
    }
  }
  return x;
}
function finiteToString(x, isExp, sd) {
  if (!x.isFinite()) return nonFiniteToString(x);
  var k, e = x.e, str = digitsToString(x.d), len = str.length;
  if (isExp) {
    if (sd && (k = sd - len) > 0) {
      str = str.charAt(0) + "." + str.slice(1) + getZeroString(k);
    } else if (len > 1) {
      str = str.charAt(0) + "." + str.slice(1);
    }
    str = str + (x.e < 0 ? "e" : "e+") + x.e;
  } else if (e < 0) {
    str = "0." + getZeroString(-e - 1) + str;
    if (sd && (k = sd - len) > 0) str += getZeroString(k);
  } else if (e >= len) {
    str += getZeroString(e + 1 - len);
    if (sd && (k = sd - e - 1) > 0) str = str + "." + getZeroString(k);
  } else {
    if ((k = e + 1) < len) str = str.slice(0, k) + "." + str.slice(k);
    if (sd && (k = sd - len) > 0) {
      if (e + 1 === len) str += ".";
      str += getZeroString(k);
    }
  }
  return str;
}
function getBase10Exponent(digits, e) {
  var w = digits[0];
  for (e *= LOG_BASE; w >= 10; w /= 10) e++;
  return e;
}
function getLn10(Ctor, sd, pr) {
  if (sd > LN10_PRECISION) {
    external = true;
    if (pr) Ctor.precision = pr;
    throw Error(precisionLimitExceeded);
  }
  return finalise(new Ctor(LN10), sd, 1, true);
}
function getPi(Ctor, sd, rm) {
  if (sd > PI_PRECISION) throw Error(precisionLimitExceeded);
  return finalise(new Ctor(PI), sd, rm, true);
}
function getPrecision(digits) {
  var w = digits.length - 1, len = w * LOG_BASE + 1;
  w = digits[w];
  if (w) {
    for (; w % 10 == 0; w /= 10) len--;
    for (w = digits[0]; w >= 10; w /= 10) len++;
  }
  return len;
}
function getZeroString(k) {
  var zs = "";
  for (; k--; ) zs += "0";
  return zs;
}
function intPow(Ctor, x, n, pr) {
  var isTruncated, r = new Ctor(1), k = Math.ceil(pr / LOG_BASE + 4);
  external = false;
  for (; ; ) {
    if (n % 2) {
      r = r.times(x);
      if (truncate(r.d, k)) isTruncated = true;
    }
    n = mathfloor(n / 2);
    if (n === 0) {
      n = r.d.length - 1;
      if (isTruncated && r.d[n] === 0) ++r.d[n];
      break;
    }
    x = x.times(x);
    truncate(x.d, k);
  }
  external = true;
  return r;
}
function isOdd(n) {
  return n.d[n.d.length - 1] & 1;
}
function maxOrMin(Ctor, args, n) {
  var k, y, x = new Ctor(args[0]), i = 0;
  for (; ++i < args.length; ) {
    y = new Ctor(args[i]);
    if (!y.s) {
      x = y;
      break;
    }
    k = x.cmp(y);
    if (k === n || k === 0 && x.s === n) {
      x = y;
    }
  }
  return x;
}
function naturalExponential(x, sd) {
  var denominator, guard, j, pow2, sum3, t, wpr, rep = 0, i = 0, k = 0, Ctor = x.constructor, rm = Ctor.rounding, pr = Ctor.precision;
  if (!x.d || !x.d[0] || x.e > 17) {
    return new Ctor(x.d ? !x.d[0] ? 1 : x.s < 0 ? 0 : 1 / 0 : x.s ? x.s < 0 ? 0 : x : 0 / 0);
  }
  if (sd == null) {
    external = false;
    wpr = pr;
  } else {
    wpr = sd;
  }
  t = new Ctor(0.03125);
  while (x.e > -2) {
    x = x.times(t);
    k += 5;
  }
  guard = Math.log(mathpow(2, k)) / Math.LN10 * 2 + 5 | 0;
  wpr += guard;
  denominator = pow2 = sum3 = new Ctor(1);
  Ctor.precision = wpr;
  for (; ; ) {
    pow2 = finalise(pow2.times(x), wpr, 1);
    denominator = denominator.times(++i);
    t = sum3.plus(divide(pow2, denominator, wpr, 1));
    if (digitsToString(t.d).slice(0, wpr) === digitsToString(sum3.d).slice(0, wpr)) {
      j = k;
      while (j--) sum3 = finalise(sum3.times(sum3), wpr, 1);
      if (sd == null) {
        if (rep < 3 && checkRoundingDigits(sum3.d, wpr - guard, rm, rep)) {
          Ctor.precision = wpr += 10;
          denominator = pow2 = t = new Ctor(1);
          i = 0;
          rep++;
        } else {
          return finalise(sum3, Ctor.precision = pr, rm, external = true);
        }
      } else {
        Ctor.precision = pr;
        return sum3;
      }
    }
    sum3 = t;
  }
}
function naturalLogarithm(y, sd) {
  var c, c0, denominator, e, numerator, rep, sum3, t, wpr, x1, x2, n = 1, guard = 10, x = y, xd = x.d, Ctor = x.constructor, rm = Ctor.rounding, pr = Ctor.precision;
  if (x.s < 0 || !xd || !xd[0] || !x.e && xd[0] == 1 && xd.length == 1) {
    return new Ctor(xd && !xd[0] ? -1 / 0 : x.s != 1 ? NaN : xd ? 0 : x);
  }
  if (sd == null) {
    external = false;
    wpr = pr;
  } else {
    wpr = sd;
  }
  Ctor.precision = wpr += guard;
  c = digitsToString(xd);
  c0 = c.charAt(0);
  if (Math.abs(e = x.e) < 15e14) {
    while (c0 < 7 && c0 != 1 || c0 == 1 && c.charAt(1) > 3) {
      x = x.times(y);
      c = digitsToString(x.d);
      c0 = c.charAt(0);
      n++;
    }
    e = x.e;
    if (c0 > 1) {
      x = new Ctor("0." + c);
      e++;
    } else {
      x = new Ctor(c0 + "." + c.slice(1));
    }
  } else {
    t = getLn10(Ctor, wpr + 2, pr).times(e + "");
    x = naturalLogarithm(new Ctor(c0 + "." + c.slice(1)), wpr - guard).plus(t);
    Ctor.precision = pr;
    return sd == null ? finalise(x, pr, rm, external = true) : x;
  }
  x1 = x;
  sum3 = numerator = x = divide(x.minus(1), x.plus(1), wpr, 1);
  x2 = finalise(x.times(x), wpr, 1);
  denominator = 3;
  for (; ; ) {
    numerator = finalise(numerator.times(x2), wpr, 1);
    t = sum3.plus(divide(numerator, new Ctor(denominator), wpr, 1));
    if (digitsToString(t.d).slice(0, wpr) === digitsToString(sum3.d).slice(0, wpr)) {
      sum3 = sum3.times(2);
      if (e !== 0) sum3 = sum3.plus(getLn10(Ctor, wpr + 2, pr).times(e + ""));
      sum3 = divide(sum3, new Ctor(n), wpr, 1);
      if (sd == null) {
        if (checkRoundingDigits(sum3.d, wpr - guard, rm, rep)) {
          Ctor.precision = wpr += guard;
          t = numerator = x = divide(x1.minus(1), x1.plus(1), wpr, 1);
          x2 = finalise(x.times(x), wpr, 1);
          denominator = rep = 1;
        } else {
          return finalise(sum3, Ctor.precision = pr, rm, external = true);
        }
      } else {
        Ctor.precision = pr;
        return sum3;
      }
    }
    sum3 = t;
    denominator += 2;
  }
}
function nonFiniteToString(x) {
  return String(x.s * x.s / 0);
}
function parseDecimal(x, str) {
  var e, i, len;
  if ((e = str.indexOf(".")) > -1) str = str.replace(".", "");
  if ((i = str.search(/e/i)) > 0) {
    if (e < 0) e = i;
    e += +str.slice(i + 1);
    str = str.substring(0, i);
  } else if (e < 0) {
    e = str.length;
  }
  for (i = 0; str.charCodeAt(i) === 48; i++) ;
  for (len = str.length; str.charCodeAt(len - 1) === 48; --len) ;
  str = str.slice(i, len);
  if (str) {
    len -= i;
    x.e = e = e - i - 1;
    x.d = [];
    i = (e + 1) % LOG_BASE;
    if (e < 0) i += LOG_BASE;
    if (i < len) {
      if (i) x.d.push(+str.slice(0, i));
      for (len -= LOG_BASE; i < len; ) x.d.push(+str.slice(i, i += LOG_BASE));
      str = str.slice(i);
      i = LOG_BASE - str.length;
    } else {
      i -= len;
    }
    for (; i--; ) str += "0";
    x.d.push(+str);
    if (external) {
      if (x.e > x.constructor.maxE) {
        x.d = null;
        x.e = NaN;
      } else if (x.e < x.constructor.minE) {
        x.e = 0;
        x.d = [0];
      }
    }
  } else {
    x.e = 0;
    x.d = [0];
  }
  return x;
}
function parseOther(x, str) {
  var base, Ctor, divisor, i, isFloat, len, p, xd, xe;
  if (str.indexOf("_") > -1) {
    str = str.replace(/(\d)_(?=\d)/g, "$1");
    if (isDecimal.test(str)) return parseDecimal(x, str);
  } else if (str === "Infinity" || str === "NaN") {
    if (!+str) x.s = NaN;
    x.e = NaN;
    x.d = null;
    return x;
  }
  if (isHex.test(str)) {
    base = 16;
    str = str.toLowerCase();
  } else if (isBinary.test(str)) {
    base = 2;
  } else if (isOctal.test(str)) {
    base = 8;
  } else {
    throw Error(invalidArgument + str);
  }
  i = str.search(/p/i);
  if (i > 0) {
    p = +str.slice(i + 1);
    str = str.substring(2, i);
  } else {
    str = str.slice(2);
  }
  i = str.indexOf(".");
  isFloat = i >= 0;
  Ctor = x.constructor;
  if (isFloat) {
    str = str.replace(".", "");
    len = str.length;
    i = len - i;
    divisor = intPow(Ctor, new Ctor(base), i, i * 2);
  }
  xd = convertBase(str, base, BASE);
  xe = xd.length - 1;
  for (i = xe; xd[i] === 0; --i) xd.pop();
  if (i < 0) return new Ctor(x.s * 0);
  x.e = getBase10Exponent(xd, xe);
  x.d = xd;
  external = false;
  if (isFloat) x = divide(x, divisor, len * 4);
  if (p) x = x.times(Math.abs(p) < 54 ? mathpow(2, p) : Decimal.pow(2, p));
  external = true;
  return x;
}
function sine(Ctor, x) {
  var k, len = x.d.length;
  if (len < 3) {
    return x.isZero() ? x : taylorSeries(Ctor, 2, x, x);
  }
  k = 1.4 * Math.sqrt(len);
  k = k > 16 ? 16 : k | 0;
  x = x.times(1 / tinyPow(5, k));
  x = taylorSeries(Ctor, 2, x, x);
  var sin2_x, d5 = new Ctor(5), d16 = new Ctor(16), d20 = new Ctor(20);
  for (; k--; ) {
    sin2_x = x.times(x);
    x = x.times(d5.plus(sin2_x.times(d16.times(sin2_x).minus(d20))));
  }
  return x;
}
function taylorSeries(Ctor, n, x, y, isHyperbolic) {
  var j, t, u, x2, i = 1, pr = Ctor.precision, k = Math.ceil(pr / LOG_BASE);
  external = false;
  x2 = x.times(x);
  u = new Ctor(y);
  for (; ; ) {
    t = divide(u.times(x2), new Ctor(n++ * n++), pr, 1);
    u = isHyperbolic ? y.plus(t) : y.minus(t);
    y = divide(t.times(x2), new Ctor(n++ * n++), pr, 1);
    t = u.plus(y);
    if (t.d[k] !== void 0) {
      for (j = k; t.d[j] === u.d[j] && j--; ) ;
      if (j == -1) break;
    }
    j = u;
    u = y;
    y = t;
    t = j;
    i++;
  }
  external = true;
  t.d.length = k + 1;
  return t;
}
function tinyPow(b, e) {
  var n = b;
  while (--e) n *= b;
  return n;
}
function toLessThanHalfPi(Ctor, x) {
  var t, isNeg = x.s < 0, pi = getPi(Ctor, Ctor.precision, 1), halfPi = pi.times(0.5);
  x = x.abs();
  if (x.lte(halfPi)) {
    quadrant = isNeg ? 4 : 1;
    return x;
  }
  t = x.divToInt(pi);
  if (t.isZero()) {
    quadrant = isNeg ? 3 : 2;
  } else {
    x = x.minus(t.times(pi));
    if (x.lte(halfPi)) {
      quadrant = isOdd(t) ? isNeg ? 2 : 3 : isNeg ? 4 : 1;
      return x;
    }
    quadrant = isOdd(t) ? isNeg ? 1 : 4 : isNeg ? 3 : 2;
  }
  return x.minus(pi).abs();
}
function toStringBinary(x, baseOut, sd, rm) {
  var base, e, i, k, len, roundUp, str, xd, y, Ctor = x.constructor, isExp = sd !== void 0;
  if (isExp) {
    checkInt32(sd, 1, MAX_DIGITS);
    if (rm === void 0) rm = Ctor.rounding;
    else checkInt32(rm, 0, 8);
  } else {
    sd = Ctor.precision;
    rm = Ctor.rounding;
  }
  if (!x.isFinite()) {
    str = nonFiniteToString(x);
  } else {
    str = finiteToString(x);
    i = str.indexOf(".");
    if (isExp) {
      base = 2;
      if (baseOut == 16) {
        sd = sd * 4 - 3;
      } else if (baseOut == 8) {
        sd = sd * 3 - 2;
      }
    } else {
      base = baseOut;
    }
    if (i >= 0) {
      str = str.replace(".", "");
      y = new Ctor(1);
      y.e = str.length - i;
      y.d = convertBase(finiteToString(y), 10, base);
      y.e = y.d.length;
    }
    xd = convertBase(str, 10, base);
    e = len = xd.length;
    for (; xd[--len] == 0; ) xd.pop();
    if (!xd[0]) {
      str = isExp ? "0p+0" : "0";
    } else {
      if (i < 0) {
        e--;
      } else {
        x = new Ctor(x);
        x.d = xd;
        x.e = e;
        x = divide(x, y, sd, rm, 0, base);
        xd = x.d;
        e = x.e;
        roundUp = inexact;
      }
      i = xd[sd];
      k = base / 2;
      roundUp = roundUp || xd[sd + 1] !== void 0;
      roundUp = rm < 4 ? (i !== void 0 || roundUp) && (rm === 0 || rm === (x.s < 0 ? 3 : 2)) : i > k || i === k && (rm === 4 || roundUp || rm === 6 && xd[sd - 1] & 1 || rm === (x.s < 0 ? 8 : 7));
      xd.length = sd;
      if (roundUp) {
        for (; ++xd[--sd] > base - 1; ) {
          xd[sd] = 0;
          if (!sd) {
            ++e;
            xd.unshift(1);
          }
        }
      }
      for (len = xd.length; !xd[len - 1]; --len) ;
      for (i = 0, str = ""; i < len; i++) str += NUMERALS.charAt(xd[i]);
      if (isExp) {
        if (len > 1) {
          if (baseOut == 16 || baseOut == 8) {
            i = baseOut == 16 ? 4 : 3;
            for (--len; len % i; len++) str += "0";
            xd = convertBase(str, base, baseOut);
            for (len = xd.length; !xd[len - 1]; --len) ;
            for (i = 1, str = "1."; i < len; i++) str += NUMERALS.charAt(xd[i]);
          } else {
            str = str.charAt(0) + "." + str.slice(1);
          }
        }
        str = str + (e < 0 ? "p" : "p+") + e;
      } else if (e < 0) {
        for (; ++e; ) str = "0" + str;
        str = "0." + str;
      } else {
        if (++e > len) for (e -= len; e--; ) str += "0";
        else if (e < len) str = str.slice(0, e) + "." + str.slice(e);
      }
    }
    str = (baseOut == 16 ? "0x" : baseOut == 2 ? "0b" : baseOut == 8 ? "0o" : "") + str;
  }
  return x.s < 0 ? "-" + str : str;
}
function truncate(arr, len) {
  if (arr.length > len) {
    arr.length = len;
    return true;
  }
}
function abs(x) {
  return new this(x).abs();
}
function acos(x) {
  return new this(x).acos();
}
function acosh(x) {
  return new this(x).acosh();
}
function add(x, y) {
  return new this(x).plus(y);
}
function asin(x) {
  return new this(x).asin();
}
function asinh(x) {
  return new this(x).asinh();
}
function atan(x) {
  return new this(x).atan();
}
function atanh(x) {
  return new this(x).atanh();
}
function atan2(y, x) {
  y = new this(y);
  x = new this(x);
  var r, pr = this.precision, rm = this.rounding, wpr = pr + 4;
  if (!y.s || !x.s) {
    r = new this(NaN);
  } else if (!y.d && !x.d) {
    r = getPi(this, wpr, 1).times(x.s > 0 ? 0.25 : 0.75);
    r.s = y.s;
  } else if (!x.d || y.isZero()) {
    r = x.s < 0 ? getPi(this, pr, rm) : new this(0);
    r.s = y.s;
  } else if (!y.d || x.isZero()) {
    r = getPi(this, wpr, 1).times(0.5);
    r.s = y.s;
  } else if (x.s < 0) {
    this.precision = wpr;
    this.rounding = 1;
    r = this.atan(divide(y, x, wpr, 1));
    x = getPi(this, wpr, 1);
    this.precision = pr;
    this.rounding = rm;
    r = y.s < 0 ? r.minus(x) : r.plus(x);
  } else {
    r = this.atan(divide(y, x, wpr, 1));
  }
  return r;
}
function cbrt(x) {
  return new this(x).cbrt();
}
function ceil(x) {
  return finalise(x = new this(x), x.e + 1, 2);
}
function clamp(x, min2, max2) {
  return new this(x).clamp(min2, max2);
}
function config(obj) {
  if (!obj || typeof obj !== "object") throw Error(decimalError + "Object expected");
  var i, p, v, useDefaults = obj.defaults === true, ps = [
    "precision",
    1,
    MAX_DIGITS,
    "rounding",
    0,
    8,
    "toExpNeg",
    -EXP_LIMIT,
    0,
    "toExpPos",
    0,
    EXP_LIMIT,
    "maxE",
    0,
    EXP_LIMIT,
    "minE",
    -EXP_LIMIT,
    0,
    "modulo",
    0,
    9
  ];
  for (i = 0; i < ps.length; i += 3) {
    if (p = ps[i], useDefaults) this[p] = DEFAULTS[p];
    if ((v = obj[p]) !== void 0) {
      if (mathfloor(v) === v && v >= ps[i + 1] && v <= ps[i + 2]) this[p] = v;
      else throw Error(invalidArgument + p + ": " + v);
    }
  }
  if (p = "crypto", useDefaults) this[p] = DEFAULTS[p];
  if ((v = obj[p]) !== void 0) {
    if (v === true || v === false || v === 0 || v === 1) {
      if (v) {
        if (typeof crypto != "undefined" && crypto && (crypto.getRandomValues || crypto.randomBytes)) {
          this[p] = true;
        } else {
          throw Error(cryptoUnavailable);
        }
      } else {
        this[p] = false;
      }
    } else {
      throw Error(invalidArgument + p + ": " + v);
    }
  }
  return this;
}
function cos(x) {
  return new this(x).cos();
}
function cosh(x) {
  return new this(x).cosh();
}
function clone(obj) {
  var i, p, ps;
  function Decimal2(v) {
    var e, i2, t, x = this;
    if (!(x instanceof Decimal2)) return new Decimal2(v);
    x.constructor = Decimal2;
    if (isDecimalInstance(v)) {
      x.s = v.s;
      if (external) {
        if (!v.d || v.e > Decimal2.maxE) {
          x.e = NaN;
          x.d = null;
        } else if (v.e < Decimal2.minE) {
          x.e = 0;
          x.d = [0];
        } else {
          x.e = v.e;
          x.d = v.d.slice();
        }
      } else {
        x.e = v.e;
        x.d = v.d ? v.d.slice() : v.d;
      }
      return;
    }
    t = typeof v;
    if (t === "number") {
      if (v === 0) {
        x.s = 1 / v < 0 ? -1 : 1;
        x.e = 0;
        x.d = [0];
        return;
      }
      if (v < 0) {
        v = -v;
        x.s = -1;
      } else {
        x.s = 1;
      }
      if (v === ~~v && v < 1e7) {
        for (e = 0, i2 = v; i2 >= 10; i2 /= 10) e++;
        if (external) {
          if (e > Decimal2.maxE) {
            x.e = NaN;
            x.d = null;
          } else if (e < Decimal2.minE) {
            x.e = 0;
            x.d = [0];
          } else {
            x.e = e;
            x.d = [v];
          }
        } else {
          x.e = e;
          x.d = [v];
        }
        return;
      }
      if (v * 0 !== 0) {
        if (!v) x.s = NaN;
        x.e = NaN;
        x.d = null;
        return;
      }
      return parseDecimal(x, v.toString());
    }
    if (t === "string") {
      if ((i2 = v.charCodeAt(0)) === 45) {
        v = v.slice(1);
        x.s = -1;
      } else {
        if (i2 === 43) v = v.slice(1);
        x.s = 1;
      }
      return isDecimal.test(v) ? parseDecimal(x, v) : parseOther(x, v);
    }
    if (t === "bigint") {
      if (v < 0) {
        v = -v;
        x.s = -1;
      } else {
        x.s = 1;
      }
      return parseDecimal(x, v.toString());
    }
    throw Error(invalidArgument + v);
  }
  Decimal2.prototype = P;
  Decimal2.ROUND_UP = 0;
  Decimal2.ROUND_DOWN = 1;
  Decimal2.ROUND_CEIL = 2;
  Decimal2.ROUND_FLOOR = 3;
  Decimal2.ROUND_HALF_UP = 4;
  Decimal2.ROUND_HALF_DOWN = 5;
  Decimal2.ROUND_HALF_EVEN = 6;
  Decimal2.ROUND_HALF_CEIL = 7;
  Decimal2.ROUND_HALF_FLOOR = 8;
  Decimal2.EUCLID = 9;
  Decimal2.config = Decimal2.set = config;
  Decimal2.clone = clone;
  Decimal2.isDecimal = isDecimalInstance;
  Decimal2.abs = abs;
  Decimal2.acos = acos;
  Decimal2.acosh = acosh;
  Decimal2.add = add;
  Decimal2.asin = asin;
  Decimal2.asinh = asinh;
  Decimal2.atan = atan;
  Decimal2.atanh = atanh;
  Decimal2.atan2 = atan2;
  Decimal2.cbrt = cbrt;
  Decimal2.ceil = ceil;
  Decimal2.clamp = clamp;
  Decimal2.cos = cos;
  Decimal2.cosh = cosh;
  Decimal2.div = div;
  Decimal2.exp = exp;
  Decimal2.floor = floor;
  Decimal2.hypot = hypot;
  Decimal2.ln = ln;
  Decimal2.log = log;
  Decimal2.log10 = log10;
  Decimal2.log2 = log2;
  Decimal2.max = max;
  Decimal2.min = min;
  Decimal2.mod = mod;
  Decimal2.mul = mul;
  Decimal2.pow = pow;
  Decimal2.random = random;
  Decimal2.round = round;
  Decimal2.sign = sign;
  Decimal2.sin = sin;
  Decimal2.sinh = sinh;
  Decimal2.sqrt = sqrt;
  Decimal2.sub = sub;
  Decimal2.sum = sum;
  Decimal2.tan = tan;
  Decimal2.tanh = tanh;
  Decimal2.trunc = trunc;
  if (obj === void 0) obj = {};
  if (obj) {
    if (obj.defaults !== true) {
      ps = ["precision", "rounding", "toExpNeg", "toExpPos", "maxE", "minE", "modulo", "crypto"];
      for (i = 0; i < ps.length; ) if (!obj.hasOwnProperty(p = ps[i++])) obj[p] = this[p];
    }
  }
  Decimal2.config(obj);
  return Decimal2;
}
function div(x, y) {
  return new this(x).div(y);
}
function exp(x) {
  return new this(x).exp();
}
function floor(x) {
  return finalise(x = new this(x), x.e + 1, 3);
}
function hypot() {
  var i, n, t = new this(0);
  external = false;
  for (i = 0; i < arguments.length; ) {
    n = new this(arguments[i++]);
    if (!n.d) {
      if (n.s) {
        external = true;
        return new this(1 / 0);
      }
      t = n;
    } else if (t.d) {
      t = t.plus(n.times(n));
    }
  }
  external = true;
  return t.sqrt();
}
function isDecimalInstance(obj) {
  return obj instanceof Decimal || obj && obj.toStringTag === tag || false;
}
function ln(x) {
  return new this(x).ln();
}
function log(x, y) {
  return new this(x).log(y);
}
function log2(x) {
  return new this(x).log(2);
}
function log10(x) {
  return new this(x).log(10);
}
function max() {
  return maxOrMin(this, arguments, -1);
}
function min() {
  return maxOrMin(this, arguments, 1);
}
function mod(x, y) {
  return new this(x).mod(y);
}
function mul(x, y) {
  return new this(x).mul(y);
}
function pow(x, y) {
  return new this(x).pow(y);
}
function random(sd) {
  var d, e, k, n, i = 0, r = new this(1), rd = [];
  if (sd === void 0) sd = this.precision;
  else checkInt32(sd, 1, MAX_DIGITS);
  k = Math.ceil(sd / LOG_BASE);
  if (!this.crypto) {
    for (; i < k; ) rd[i++] = Math.random() * 1e7 | 0;
  } else if (crypto.getRandomValues) {
    d = crypto.getRandomValues(new Uint32Array(k));
    for (; i < k; ) {
      n = d[i];
      if (n >= 429e7) {
        d[i] = crypto.getRandomValues(new Uint32Array(1))[0];
      } else {
        rd[i++] = n % 1e7;
      }
    }
  } else if (crypto.randomBytes) {
    d = crypto.randomBytes(k *= 4);
    for (; i < k; ) {
      n = d[i] + (d[i + 1] << 8) + (d[i + 2] << 16) + ((d[i + 3] & 127) << 24);
      if (n >= 214e7) {
        crypto.randomBytes(4).copy(d, i);
      } else {
        rd.push(n % 1e7);
        i += 4;
      }
    }
    i = k / 4;
  } else {
    throw Error(cryptoUnavailable);
  }
  k = rd[--i];
  sd %= LOG_BASE;
  if (k && sd) {
    n = mathpow(10, LOG_BASE - sd);
    rd[i] = (k / n | 0) * n;
  }
  for (; rd[i] === 0; i--) rd.pop();
  if (i < 0) {
    e = 0;
    rd = [0];
  } else {
    e = -1;
    for (; rd[0] === 0; e -= LOG_BASE) rd.shift();
    for (k = 1, n = rd[0]; n >= 10; n /= 10) k++;
    if (k < LOG_BASE) e -= LOG_BASE - k;
  }
  r.e = e;
  r.d = rd;
  return r;
}
function round(x) {
  return finalise(x = new this(x), x.e + 1, this.rounding);
}
function sign(x) {
  x = new this(x);
  return x.d ? x.d[0] ? x.s : 0 * x.s : x.s || NaN;
}
function sin(x) {
  return new this(x).sin();
}
function sinh(x) {
  return new this(x).sinh();
}
function sqrt(x) {
  return new this(x).sqrt();
}
function sub(x, y) {
  return new this(x).sub(y);
}
function sum() {
  var i = 0, args = arguments, x = new this(args[i]);
  external = false;
  for (; x.s && ++i < args.length; ) x = x.plus(args[i]);
  external = true;
  return finalise(x, this.precision, this.rounding);
}
function tan(x) {
  return new this(x).tan();
}
function tanh(x) {
  return new this(x).tanh();
}
function trunc(x) {
  return finalise(x = new this(x), x.e + 1, 1);
}
P[/* @__PURE__ */ Symbol.for("nodejs.util.inspect.custom")] = P.toString;
P[Symbol.toStringTag] = "Decimal";
var Decimal = P.constructor = clone(DEFAULTS);
LN10 = new Decimal(LN10);
PI = new Decimal(PI);
var decimal_default = Decimal;

// ../../packages/core/src/decimal.ts
var D = (x) => x instanceof decimal_default ? x : new decimal_default(x);
function medianDec(values) {
  if (!values.length) throw new Error("median of empty list");
  const s = values.map(D).sort((a, b) => a.comparedTo(b));
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : s[mid - 1].plus(s[mid]).div(2);
}

// ../../packages/core/src/calc.ts
var calc_exports = {};
__export(calc_exports, {
  breakEvenUnits: () => breakEvenUnits,
  grossMarginPct: () => grossMarginPct,
  grossProfitPerUnit: () => grossProfitPerUnit,
  landedCost: () => landedCost,
  operatingProfit: () => operatingProfit,
  procurementTotal: () => procurementTotal,
  revenue: () => revenue,
  scenario: () => scenario,
  startupCapital: () => startupCapital,
  totalEstimatedCost: () => totalEstimatedCost,
  unitContribution: () => unitContribution
});
function nonneg(name, x) {
  const v = D(x);
  if (v.isNegative()) throw new RangeError(`${name} must be >= 0`);
  return v;
}
var sum2 = (pairs) => pairs.reduce((t, [n, v]) => t.plus(nonneg(n, v)), new decimal_default(0));
var procurementTotal = (unitCost, quantity) => nonneg("unit_cost", unitCost).times(nonneg("quantity", quantity));
function landedCost(procurement, o = {}) {
  return sum2([["procurement", procurement], ["shipping", o.shipping ?? 0], ["duties_taxes", o.dutiesTaxes ?? 0], ["other", o.other ?? 0]]);
}
function startupCapital(initialInventory, o = {}) {
  return sum2([
    ["initial_inventory", initialInventory],
    ["setup", o.setup ?? 0],
    ["packaging", o.packaging ?? 0],
    ["operating_reserve", o.operatingReserve ?? 0],
    ["other", o.other ?? 0]
  ]);
}
var unitContribution = (sellingPrice, variableCostPerUnit) => nonneg("selling_price", sellingPrice).minus(nonneg("variable_cost_per_unit", variableCostPerUnit));
var grossProfitPerUnit = (sellingPrice, cogsPerUnit) => nonneg("selling_price", sellingPrice).minus(nonneg("cogs_per_unit", cogsPerUnit));
function grossMarginPct(sellingPrice, cogsPerUnit) {
  const price = nonneg("selling_price", sellingPrice);
  if (price.isZero()) throw new RangeError("selling_price must be > 0");
  return grossProfitPerUnit(price, cogsPerUnit).div(price).times(100);
}
function breakEvenUnits(fixedCosts, contributionPerUnit) {
  const fixed = nonneg("fixed_costs", fixedCosts);
  const contrib = D(contributionPerUnit);
  if (contrib.lte(0)) throw new RangeError("contribution per unit must be > 0 to break even");
  return fixed.div(contrib).ceil().toNumber();
}
var revenue = (sellingPrice, unitsSold) => nonneg("selling_price", sellingPrice).times(nonneg("units_sold", unitsSold));
var operatingProfit = (revenueAmount, variableCosts, fixedCosts) => D(revenueAmount).minus(nonneg("variable_costs", variableCosts)).minus(nonneg("fixed_costs", fixedCosts));
function totalEstimatedCost(price, shipping = null, fees = null) {
  let total = nonneg("price", price);
  const unknown = [];
  for (const [name, v] of [["shipping", shipping], ["fees", fees]]) {
    if (v === null || v === void 0) unknown.push(name);
    else total = total.plus(nonneg(name, v));
  }
  return { total, is_minimum_estimate: unknown.length > 0, unknown_components: unknown };
}
function scenario(sellingPrice, cogsPerUnit, variableCostPerUnit, fixedCosts, unitsSold) {
  const contrib = unitContribution(sellingPrice, variableCostPerUnit);
  const rev = revenue(sellingPrice, unitsSold);
  const varTotal = nonneg("variable_cost_per_unit", variableCostPerUnit).times(nonneg("units_sold", unitsSold));
  return {
    inputs: {
      selling_price: D(sellingPrice),
      cogs_per_unit: D(cogsPerUnit),
      variable_cost_per_unit: D(variableCostPerUnit),
      fixed_costs: D(fixedCosts),
      units_sold: D(unitsSold)
    },
    gross_margin_pct: grossMarginPct(sellingPrice, cogsPerUnit),
    revenue: rev,
    estimated_operating_profit: operatingProfit(rev, varTotal, fixedCosts),
    break_even_units: contrib.gt(0) ? breakEvenUnits(fixedCosts, contrib) : null
  };
}

// ../../packages/core/src/risk.ts
var LOWER_RISK = "lower_risk";
var CAUTION = "caution";
var HIGH_RISK = "high_risk";
var INSUFFICIENT = "insufficient_information";
var indicator = (code, polarity, severity, evidenceIds = [], independentSources = 0, contradicted = false) => ({ code, polarity, severity, evidenceIds, independentSources, contradicted });
function priceVsMarket(originalPrice, comparablePrices, fraction = "0.7", minComparables = 3) {
  if (comparablePrices.length < minComparables) return "unknown";
  return D(originalPrice).lt(medianDec(comparablePrices).times(D(fraction))) ? "negative" : "ok";
}
function classify(indicators, o) {
  const neg = indicators.filter((i) => i.polarity === "negative" && !i.contradicted);
  const high = neg.filter((i) => i.severity === "high");
  const med = neg.filter((i) => i.severity === "medium");
  const trace = [];
  const corroboratedHigh = high.filter((i) => i.independentSources >= 2 && i.evidenceIds.length > 0);
  if (corroboratedHigh.length) {
    trace.push("rule2: corroborated high-severity negative indicator");
    return { status: HIGH_RISK, reasons: corroboratedHigh.map((i) => i.code), ruleTrace: trace };
  }
  const medEvidence = new Set(med.flatMap((i) => i.evidenceIds));
  if (med.length >= 3 && medEvidence.size >= 2) {
    trace.push("rule2: >=3 medium negative indicators with corroboration");
    return { status: HIGH_RISK, reasons: med.map((i) => i.code), ruleTrace: trace };
  }
  if (!o.identityResolved || o.independentSources < 2) {
    trace.push("rule1: identity unresolved or fewer than 2 independent sources");
    return { status: INSUFFICIENT, reasons: ["not enough independent evidence to assess"], ruleTrace: trace };
  }
  if (high.length || med.length) {
    trace.push("rule3: medium/high negative indicator present");
    return { status: CAUTION, reasons: [...high, ...med].map((i) => i.code), ruleTrace: trace };
  }
  const lowCodes = [...new Set(neg.filter((i) => i.severity === "low").map((i) => i.code))].sort();
  if (lowCodes.length >= 2) {
    trace.push("rule3: >=2 different low-severity negative indicators");
    return { status: CAUTION, reasons: lowCodes, ruleTrace: trace };
  }
  if (o.paymentProtectionDocumented !== true) {
    trace.push("rule3: payment protection not documented");
    return { status: CAUTION, reasons: ["payment protection not documented"], ruleTrace: trace };
  }
  if (o.pricePlausible !== true) {
    trace.push("rule3: price plausibility unknown or implausible");
    return { status: CAUTION, reasons: ["price plausibility not established"], ruleTrace: trace };
  }
  trace.push("rule4: identity resolved, >=2 consistent sources, no medium/high negatives, protected payment, plausible price");
  return { status: LOWER_RISK, reasons: ["no serious indicators found in the sources checked"], ruleTrace: trace };
}

// ../../packages/core/src/matching.ts
var IDENTICAL = "identical";
var EQUIVALENT = "equivalent";
var POSSIBLE = "possible";
var REJECTED = "rejected";
var REQUIRED_ATTRS = {
  // extend per category
  phone: ["brand", "model", "storage", "condition"],
  laptop: ["brand", "model", "ram", "storage", "condition"],
  generic: ["brand", "model", "condition"]
};
var EQUIVALENT_ALLOWED_DIFFS = {
  // attributes that may differ for an *equivalent* product
  phone: /* @__PURE__ */ new Set(["brand", "model", "storage"]),
  laptop: /* @__PURE__ */ new Set(["brand", "model", "ram", "storage"]),
  generic: /* @__PURE__ */ new Set(["brand", "model"])
};
var norm = (v) => v === null || v === void 0 || v === "" || v === "unknown" ? null : String(v).trim().toLowerCase();
var TYPE_STOP = /* @__PURE__ */ new Set(["dan", "untuk", "the", "and", "for", "with", "dengan", "baru", "new", "original", "ori", "murah", "pria", "wanita", "anak"]);
function typeWords(v) {
  return new Set((String(v ?? "").toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((w) => w.length >= 2 && !TYPE_STOP.has(w)));
}
var isCategory = (c) => c === "phone" || c === "laptop" || c === "generic";
function matchProduct(reference, candidate, category = "generic") {
  const cat = isCategory(category) ? category : "generic";
  const required = REQUIRED_ATTRS[cat], allowed = EQUIVALENT_ALLOWED_DIFFS[cat];
  const res = { matchClass: POSSIBLE, matched: [], differing: [], unknown: [] };
  const rt = typeWords(reference.type), ct = typeWords(candidate.type);
  if (rt.size && ct.size && ![...rt].some((w) => ct.has(w))) return { ...res, matchClass: REJECTED, differing: ["type"] };
  for (const a of required) {
    const r = norm(reference[a]), c = norm(candidate[a]);
    if (r === null || c === null) res.unknown.push(a);
    else if (r === c) res.matched.push(a);
    else res.differing.push(a);
  }
  if (res.differing.length) {
    const sameKind = rt.size > 0 && ct.size > 0;
    res.matchClass = res.differing.every((d) => allowed.has(d)) && (res.matched.length > 0 || sameKind) ? EQUIVALENT : REJECTED;
  } else {
    res.matchClass = res.unknown.length ? POSSIBLE : IDENTICAL;
  }
  return res;
}

// ../../packages/core/src/i18n.ts
var source = () => "id";
function setLangSource(f) {
  source = f;
}
var tx = (id, en) => source() === "en" ? en : id;

// ../../packages/core/src/reviews.ts
var PRIOR_RATING = 4;
var PRIOR_WEIGHT = 25;
var LABEL_TIERS = [
  [/\b(mall|lazmall|official\s*store|toko\s*resmi|brand\s*resmi|official)\b/, 1, "official"],
  [/(star\s*\+|star\s*plus|power\s*merchant\s*pro|preferred\s*\+)/, 0.8, "high"],
  [/\b(star|power\s*merchant|preferred|super\s*seller)\b/, 0.6, "mid"]
];
var num = (x) => x === null || x === void 0 ? null : Number(x);
function storeLabelTier(label) {
  const t = String(label ?? "").trim().toLowerCase();
  if (!t) return [null, null];
  for (const [pat, score, name] of LABEL_TIERS) if (pat.test(t)) return [score, name];
  return [0.3, "other"];
}
function bayesRating(rating, count) {
  const r = num(rating);
  if (r === null) return null;
  const n = Math.max(Math.trunc(num(count) ?? 0), 0) || 1;
  return (n * r + PRIOR_WEIGHT * PRIOR_RATING) / (n + PRIOR_WEIGHT);
}
function reputationScore(o = {}) {
  const parts = [];
  const br = bayesRating(o.rating, o.ratingCount);
  if (br !== null) parts.push([0.6, Math.min(1, Math.max(0, (br - 3) / 2))]);
  if (o.sold !== null && o.sold !== void 0 && o.sold >= 0) parts.push([0.25, Math.min(1, Math.log10(o.sold + 1) / 4)]);
  const [ls] = storeLabelTier(o.label);
  if (ls !== null) parts.push([0.15, ls]);
  if (!parts.length) return null;
  return parts.reduce((t, [w, s]) => t + w * s, 0) / parts.reduce((t, [w]) => t + w, 0);
}
var normText = (t) => String(t ?? "").toLowerCase().replace(/\s+/g, " ").replace(/[^a-z0-9 ]/g, "").trim();
var AGE_UNITS = [["(tahun|thn|th|years?|yrs?)", 12], ["(bulan|bln|months?|mos?)", 1], ["(minggu|mgg|weeks?|hari|days?)", 0]];
function storeAgeMonths(text, nowYear) {
  const t = String(text ?? "").toLowerCase();
  if (!t.trim()) return null;
  const y = t.match(/\b(199\d|20\d\d)\b/);
  if (y && /(sejak|since|bergabung|joined|tahun\s+\d{4})/.test(t)) {
    return Math.max(0, ((nowYear ?? (/* @__PURE__ */ new Date()).getFullYear()) - Number(y[1])) * 12);
  }
  for (const [pat, mult] of AGE_UNITS) {
    const m = t.match(new RegExp("(\\d+)\\s*\\+?\\s*" + pat));
    if (m) return Number(m[1]) * mult;
  }
  return null;
}
var g = (x) => String(Number(x.toPrecision(6)));
function analyzeReviews(o = {}) {
  const out = [];
  const add2 = (code, polarity, detail) => out.push({ code, polarity, severity: "low", detail });
  const r = num(o.rating), nRaw = num(o.reviewCount), n = nRaw === null ? null : Math.trunc(nRaw);
  if (r !== null && n !== null) {
    if (r >= 4.8 && n < 10) add2("few_reviews_high_rating", "negative", tx(`Rating ${g(r)} hanya berasal dari ${n} ulasan, sehingga belum kuat sebagai bukti.`, `The ${g(r)} rating comes from only ${n} reviews, so it is not strong evidence yet.`));
    if (r < 4 && n >= 20) add2("low_rating", "negative", tx(`Rating ${g(r)} dari ${n} ulasan tergolong rendah untuk marketplace.`, `A ${g(r)} rating from ${n} reviews is low for a marketplace.`));
    if (r >= 4.5 && n >= 100) add2("strong_review_volume", "positive", tx(`Rating ${g(r)} didukung oleh ${n} ulasan.`, `The ${g(r)} rating is backed by ${n} reviews.`));
  }
  if (n !== null && o.sold && o.sold > 0 && n > o.sold * 1.2 + 5) {
    add2(
      "reviews_exceed_sales",
      "negative",
      tx(`Jumlah ulasan (${n}) lebih banyak daripada jumlah terjual yang tampil (${o.sold}); angka ini tidak konsisten.`, `There are more reviews (${n}) than the units shown as sold (${o.sold}); these numbers are inconsistent.`)
    );
  }
  const sample = (o.reviews ?? []).filter((x) => normText(x.text));
  if (sample.length >= 5) {
    const texts = sample.map((x) => normText(x.text));
    const counts = /* @__PURE__ */ new Map();
    for (const t of texts) counts.set(t, (counts.get(t) ?? 0) + 1);
    const top = Math.max(...counts.values());
    if (top / texts.length >= 0.4) add2("duplicate_reviews", "negative", tx(`${top} dari ${texts.length} ulasan yang terbaca isinya sama persis.`, `${top} of the ${texts.length} reviews read are word-for-word identical.`));
    const short = texts.filter((t) => t.split(/\s+/).filter(Boolean).length <= 3);
    const fives = sample.filter((x) => String(x.stars ?? "").startsWith("5"));
    if (short.length / sample.length >= 0.7 && fives.length === sample.length) {
      add2("generic_short_reviews", "negative", tx("Sebagian besar ulasan yang terbaca sangat singkat dan seragam bintang 5.", "Most reviews read are very short and uniformly 5 stars."));
    }
  }
  const sr = num(o.storeRating), snRaw = num(o.storeRatingCount), sn = snRaw === null ? null : Math.trunc(snRaw);
  if (sr !== null && sr < 4.5 && (sn ?? 0) >= 30) {
    add2(
      "store_rating_low",
      "negative",
      tx(`Rating toko ${g(sr)} dari ${sn} penilaian lebih rendah dari umumnya toko marketplace (biasanya 4,7 ke atas).`, `A store rating of ${g(sr)} from ${sn} reviews is lower than most marketplace stores (usually 4.7 or higher).`)
    );
  }
  if (sr !== null && sr >= 4.8 && sn !== null && sn >= 500) add2("strong_store_rating", "positive", tx(`Rating toko ${g(sr)} dari ${sn} penilaian.`, `Store rating ${g(sr)} from ${sn} reviews.`));
  const volume = Math.max(o.sold ?? 0, o.storeSold ?? 0);
  if (o.storeAge !== null && o.storeAge !== void 0) {
    if (o.storeAge < 3 && volume >= 1e3) {
      add2(
        "new_store_high_volume",
        "negative",
        tx(`Toko baru bergabung sekitar ${o.storeAge} bulan tetapi menampilkan ${volume} terjual; angka ini perlu diwaspadai.`, `The store joined only about ${o.storeAge} months ago but shows ${volume} sold; treat this number with care.`)
      );
    } else if (o.storeAge < 3) add2("new_store", "negative", tx("Toko baru bergabung kurang dari 3 bulan; riwayatnya belum banyak.", "The store joined less than 3 months ago; it has little history yet."));
    else if (o.storeAge >= 24) add2("long_store_history", "positive", tx(`Toko sudah aktif di platform sekitar ${Math.floor(o.storeAge / 12)} tahun.`, `The store has been active on the platform for about ${Math.floor(o.storeAge / 12)} years.`));
  }
  if (storeLabelTier(o.label)[1] === "official") {
    add2("official_store_label", "positive", tx(`Toko berlabel "${o.label}" di platform (status resmi/terkurasi platform).`, `The store is labelled "${o.label}" on the platform (official/curated status).`));
  }
  return out;
}

// ../../packages/core/src/ranking.ts
var DEFAULT_WEIGHTS = { match: 0.25, credibility: 0.2, safety: 0.2, price: 0.15, after_sales: 0.1, reputation: 0.1 };
var MATCH_SCORE = { identical: 1, equivalent: 0.6, possible: 0, rejected: 0 };
var round3 = (v) => Math.round(v * 1e3) / 1e3;
function maxBy(xs, key) {
  return xs.reduce((best, x) => key(x) > key(best) ? x : best);
}
function rankOffers(offers, allowEquivalent = false, weights = DEFAULT_WEIGHTS) {
  const w = weights;
  const hasIdentical = offers.some((o) => o.matchClass === "identical" && o.riskStatus !== "high_risk");
  const allowed = /* @__PURE__ */ new Set(["identical", ...allowEquivalent || !hasIdentical ? ["equivalent"] : []]);
  const rows = [], ok = [];
  for (const o of offers) {
    const r = { offer: o, eligible: true, reasons: [], score: 0, unknowns: [], components: {} };
    if (!allowed.has(o.matchClass)) {
      r.eligible = false;
      r.reasons = [`match class '${o.matchClass}' not eligible`];
    }
    if (o.riskStatus === "high_risk") {
      r.eligible = false;
      r.reasons.push("high risk");
    }
    if (o.availability === "known_unavailable") {
      r.eligible = false;
      r.reasons.push("known unavailable");
    }
    rows.push(r);
    if (r.eligible) ok.push(r);
  }
  if (!ok.length) {
    return { ranked: rows, bestOverall: null, lowestPrice: null, safest: null, note: "No eligible offer found; do not present any offer as safe." };
  }
  const priced = ok.map((r) => r.offer.totalCost).filter((c) => c !== null);
  const minCost = priced.length ? priced.reduce((a, b) => b.lt(a) ? b : a) : null;
  for (const r of ok) {
    const o = r.offer;
    const subs = { credibility: o.credibility ?? null, safety: o.safety ?? null, after_sales: o.afterSales ?? null, reputation: o.reputation ?? null };
    r.unknowns = Object.keys(subs).filter((k) => subs[k] === null);
    const priceS = minCost !== null && o.totalCost !== null && !o.totalCost.isZero() ? minCost.div(o.totalCost).toNumber() : 0;
    if (o.totalCost === null) r.unknowns.push("price");
    r.score = w.match * MATCH_SCORE[o.matchClass] + w.credibility * (subs.credibility ?? 0) + w.safety * (subs.safety ?? 0) + w.price * priceS + w.after_sales * (subs.after_sales ?? 0) + (w.reputation ?? 0) * (subs.reputation ?? 0);
    r.components = {
      match: MATCH_SCORE[o.matchClass],
      price: round3(priceS),
      ...Object.fromEntries(Object.entries(subs).map(([k, v]) => [k, v === null ? null : round3(v)]))
    };
  }
  const best = maxBy(ok, (r) => r.score);
  const pricedOk = ok.filter((r) => r.offer.totalCost !== null);
  const cheapest = pricedOk.length ? pricedOk.reduce((a, b) => b.offer.totalCost.lt(a.offer.totalCost) ? b : a) : null;
  const safest = maxBy(ok, (r) => (r.offer.credibility ?? 0) + (r.offer.safety ?? 0));
  const premium = cheapest && best.offer.totalCost !== null ? best.offer.totalCost.minus(cheapest.offer.totalCost) : null;
  const ranked = [...rows].sort((a, b) => Number(b.eligible) - Number(a.eligible) || b.score - a.score);
  return { ranked, bestOverall: best, lowestPrice: cheapest, safest, priceOfBestVsCheapest: premium };
}

// ../../packages/core/src/compare.ts
var RISK_RANK = { high_risk: 0, insufficient_information: 1, caution: 1, lower_risk: 2 };
var rank = (s) => RISK_RANK[String(s)] ?? 1;
var MARKET_FLOOR = new decimal_default("0.7");
var REPUTATION_SLACK = 0.1;
var MAX_PER_GROUP = 3;
var idNumber = (x) => D(x).trunc().toFixed(0).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
var pct = (diff, base) => base.isZero() ? null : diff.div(base).times(100).toDecimalPlaces(1, decimal_default.ROUND_HALF_EVEN).toNumber();
var warningSigns = (c) => c.warning_signs === void 0 ? true : !!c.warning_signs;
function advantages(c, o) {
  const adv = [];
  if (!c.verified) return adv;
  if (rank(c.risk_status) > rank(o.risk_status)) adv.push(["risk", tx("Status penilaian penjual lebih baik", "Better seller assessment status")]);
  const ltC = c.label_tier ?? null, ltO = o.verified ? o.label_tier ?? null : null;
  if (ltC !== null && ltC > (ltO || 0)) adv.push(["label", tx(`Label toko lebih tinggi (${c.label_text || "label resmi"})`, `Higher store label (${c.label_text || "official label"})`)]);
  const brC = c.rating != null ? bayesRating(c.rating, c.rating_count) : null;
  const brO = o.verified && o.rating != null ? bayesRating(o.rating, o.rating_count) : null;
  const nC = c.rating_count || 0, nO = o.verified ? o.rating_count || 0 : 0;
  if (brC !== null && (brO === null || brC >= brO + 0.2) && nC >= Math.max(2 * nO, 100)) {
    adv.push(["rating", tx(`Rating lebih kuat (${String(c.rating).replace(".", ",")} dari ${idNumber(nC)} penilaian)`, `Stronger rating (${c.rating} from ${idNumber(nC).replace(/\./g, ",")} reviews)`)]);
  }
  const sC = c.sold || 0, sO = o.verified ? o.sold || 0 : 0;
  if (sC && sC >= Math.max(2 * sO, 50)) adv.push(["sold", tx(`Lebih banyak terjual (${idNumber(sC)}+)`, `More sold (${idNumber(sC).replace(/\./g, ",")}+)`)]);
  if (c.warranty_return && !(o.warranty_return && o.verified)) adv.push(["warranty", tx("Garansi/retur resmi tertulis jelas", "Official warranty/returns clearly stated")]);
  return adv;
}
function drawbacks(c, diff) {
  const d = [];
  if (diff.gt(0)) d.push(tx("Harga lebih mahal", "Higher price"));
  if (c.match_class === "equivalent") d.push(tx("Setara, bukan identik", "Equivalent, not identical") + (c.differing?.length ? tx(` (beda: ${c.differing.join(", ")})`, ` (differs: ${c.differing.join(", ")})`) : ""));
  if (c.shipping_unknown) d.push(tx("Ongkos kirim belum diketahui", "Shipping cost not known yet"));
  if (c.risk_status === "insufficient_information" || c.risk_status === "caution") {
    d.push(
      c.risk_status === "caution" && warningSigns(c) ? tx("Ada hal yang perlu diwaspadai pada penjual ini", "There are things to watch out for with this seller") : tx("Penjual belum dapat dinilai sepenuhnya dari sumber publik", "The seller cannot be fully assessed from public sources yet")
    );
  }
  return d;
}
function compareOffers(original, candidates, o = {}) {
  const maxPremiumPct = o.maxPremiumPct ?? 30;
  const out = { cheaper: [], premium: [], excluded: [], notes: [] };
  const base = original.total_cost ?? null;
  if (base === null || base.lte(0)) {
    out.notes.push(tx("Harga penawaran awal belum diketahui, jadi alternatif tidak dapat dibandingkan.", "The original offer's price is not known, so alternatives cannot be compared."));
    return out;
  }
  const classes = /* @__PURE__ */ new Set(["identical", ...o.allowEquivalent ? ["equivalent"] : []]);
  const comparable = candidates.filter((c) => c.match_class === "identical" && c.total_cost && !c.total_cost.isZero()).map((c) => c.total_cost);
  const med = comparable.length >= 3 ? medianDec(comparable) : null;
  const exclude = (c, reason) => out.excluded.push({ merchant: c.merchant ?? null, url: c.url ?? null, reason });
  for (const c of candidates) {
    let why = null;
    if (!classes.has(String(c.match_class))) why = tx("produknya tidak sama persis", "not exactly the same product");
    else if (c.risk_status === "high_risk") why = tx("penjualnya berisiko tinggi", "high-risk seller");
    else if (c.risk_status === "caution" && warningSigns(c) && original.risk_status !== "caution") why = tx("penjualnya berstatus Waspada", "seller is rated Caution");
    else if (c.availability === "known_unavailable") why = tx("stok diketahui habis", "known to be out of stock");
    else if (!c.price_in_source || c.total_cost == null) why = tx("harganya tidak tertulis jelas di sumber", "price not clearly stated in the source");
    else if (med !== null && c.total_cost.lt(med.times(MARKET_FLOOR))) why = tx("harga jauh di bawah pasar, perlu diwaspadai", "price far below market, be careful");
    if (why) {
      exclude(c, why);
      continue;
    }
    const total = c.total_cost;
    const diff = total.minus(base);
    const adv = advantages(c, original);
    const row = {
      merchant: c.merchant ?? null,
      url: c.url ?? null,
      total_cost: total,
      diff_rp: diff,
      diff_pct: pct(diff, base),
      match_class: String(c.match_class),
      evidence_ids: [...c.evidence_ids ?? []],
      notes: [],
      platform: c.platform ?? null,
      label_text: c.label_text ?? null,
      verified: !!c.verified,
      advantages: adv.map(([, t]) => t),
      drawbacks: drawbacks(c, diff)
    };
    if (diff.lt(0) && rank(c.risk_status) >= rank(original.risk_status)) {
      const rc = c.reputation ?? null, ro = original.reputation ?? null;
      if (rc !== null && ro !== null && rc < ro - REPUTATION_SLACK) {
        exclude(c, tx("lebih murah, tetapi reputasi tokonya jelas lebih lemah", "cheaper, but the store's reputation is clearly weaker"));
        continue;
      }
      if (rc === null || ro === null) row.notes.push(tx("reputasi belum dapat dibandingkan", "reputation cannot be compared yet"));
      row.advantages = [tx(`Lebih hemat Rp ${idNumber(diff.neg())}`, `Save Rp ${idNumber(diff.neg())}`), ...row.advantages];
      row.reason = tx("Produk sama dengan harga total lebih rendah, dan penilaian penjualnya tidak lebih buruk.", "Same product at a lower total price, and the seller is rated no worse.");
      out.cheaper.push(row);
    } else if (diff.lt(0)) {
      exclude(c, tx("lebih murah, tetapi penilaian penjualnya lebih lemah", "cheaper, but the seller is rated weaker"));
    } else if (diff.gt(0) && row.diff_pct !== null && row.diff_pct <= maxPremiumPct && adv.length >= 2) {
      row.reason = tx(
        `Lebih mahal ${row.diff_pct}%, tetapi unggul pada ${adv.length} indikator kualitas yang terverifikasi.`,
        `${row.diff_pct}% more expensive, but ahead on ${adv.length} verified quality indicators.`
      );
      row.you_get = [...row.advantages];
      out.premium.push(row);
    }
  }
  out.cheaper.sort((a, b) => a.diff_rp.comparedTo(b.diff_rp));
  out.premium.sort((a, b) => b.advantages.length - a.advantages.length || a.diff_rp.comparedTo(b.diff_rp));
  out.cheaper = out.cheaper.slice(0, MAX_PER_GROUP);
  out.premium = out.premium.slice(0, MAX_PER_GROUP);
  if (!candidates.length) out.notes.push(tx("Belum ditemukan penawaran lain untuk produk yang sama.", "No other offers for the same product found yet."));
  else {
    if (!out.cheaper.length) out.notes.push(tx("Belum ditemukan toko lain yang lebih murah dengan kualitas penjual sebanding.", "No cheaper store with a comparable seller found yet."));
    if (!out.premium.length) out.notes.push(tx("Belum ditemukan toko lain yang sedikit lebih mahal tetapi jelas lebih meyakinkan.", "No slightly pricier but clearly more convincing store found yet."));
  }
  return out;
}

// ../../packages/core/src/text.ts
var esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function parseMoney(v) {
  if (v === null || v === void 0 || typeof v === "boolean") return null;
  if (typeof v === "number") return Number.isFinite(v) && v >= 0 ? new decimal_default(String(v)) : null;
  if (v instanceof decimal_default) return v.isNegative() ? null : v;
  const s = String(v).replace(/[^\d.,]/g, "");
  if (!s) return null;
  if (/^\d{1,3}([.,]\d{3})+$/.test(s)) return new decimal_default(s.replace(/[.,]/g, ""));
  if (/^\d+[.,]\d{1,2}$/.test(s)) return new decimal_default(s.replace(",", "."));
  if (/^\d+$/.test(s)) return new decimal_default(s);
  return null;
}
var MULT = { rb: 1e3, ribu: 1e3, k: 1e3, jt: 1e6, juta: 1e6, m: 1e6 };
function parseCount(v) {
  if (v === null || v === void 0 || typeof v === "boolean") return null;
  if (typeof v === "number") return v >= 0 ? Math.trunc(v) : null;
  const s = String(v).toLowerCase().replace(/\u00a0/g, " ");
  const m = s.match(/(\d+(?:[.,]\d+)*)\s*(rb|ribu|k|jt|juta|m)?\b/);
  if (!m) return null;
  const numText = m[1], unit = m[2];
  if (unit) {
    if ((numText.match(/[.,]/g) ?? []).length > 1) return null;
    return new decimal_default(numText.replace(",", ".")).times(MULT[unit]).trunc().toNumber();
  }
  if (/^\d{1,3}([.,]\d{3})+$/.test(numText)) return Number(numText.replace(/[.,]/g, ""));
  return /^\d+$/.test(numText) ? Number(numText) : null;
}
function parseRating(v) {
  if (v === null || v === void 0 || typeof v === "boolean") return null;
  const m = String(v).match(/\d+(?:[.,]\d+)?/);
  if (!m) return null;
  const d = new decimal_default(m[0].replace(",", "."));
  return d.gte(0) && d.lte(5) ? d : null;
}
var squash = (s) => String(s ?? "").replace(/\s+/g, " ").trim().toLowerCase();
function textPresent(seen, text) {
  const a = squash(seen);
  if (!a || a.length > 120) return false;
  return new RegExp("(?<![a-z0-9])" + esc(a) + "(?![a-z0-9]|[.,]\\d)").test(squash(text));
}
function textNear(seen, anchor, text, window = 300) {
  const t = squash(text), a = squash(anchor);
  if (!a || !textPresent(seen, text)) return false;
  for (const m of t.matchAll(new RegExp(esc(a), "g"))) {
    const start = m.index ?? 0;
    if (textPresent(seen, t.slice(Math.max(0, start - window), start + m[0].length + window))) return true;
  }
  return false;
}
function focusText(text, limit = 2600) {
  const t = text ?? "";
  if (t.length <= limit) return t;
  const parts = [];
  const m = t.match(/(rp|idr)\s?\.?\s?\d/i);
  if (m?.index !== void 0) parts.push(t.slice(Math.max(0, m.index - 500), m.index + 900));
  for (const pat of [/\bfollow\b|kunjungi toko|pengikut|penilaian toko|\bpenilaian\b/i, /ulasan pembeli|rating\s*[•·]|\bulasan\b/i]) {
    const m2 = t.match(pat);
    if (m2?.index !== void 0) parts.push(t.slice(Math.max(0, m2.index - 250), m2.index + 350));
  }
  return parts.length ? parts.join(" \u2026 ").slice(0, limit) : t.slice(0, limit);
}
var IDR_BEFORE = /(rp|idr)\s*\.?\s*$/i;
var IDR_AFTER = /^\s*(rupiah|idr)\b/i;
var NUMBERS = /\d[\d.,]*\d|\d/g;
var excerpt = (t, start, end) => t.slice(Math.max(0, start - 180), end + 180).replace(/\s+/g, " ").trim();
function priceWindow(price, text) {
  const t = text ?? "";
  for (const m of t.matchAll(NUMBERS)) {
    const p = parseMoney(m[0]);
    if (p && p.equals(price)) return excerpt(t, m.index, m.index + m[0].length);
  }
  return null;
}
function idrPriceWindow(price, text) {
  const t = text ?? "";
  for (const m of t.matchAll(NUMBERS)) {
    const start = m.index, end = start + m[0].length, p = parseMoney(m[0]);
    if (p && p.equals(price) && (IDR_BEFORE.test(t.slice(Math.max(0, start - 6), start)) || IDR_AFTER.test(t.slice(end, end + 10)))) {
      return excerpt(t, start, end);
    }
  }
  return null;
}

// src/lib/i18n.ts
var store = new AsyncLocalStorage();
var asLang = (v) => v === "en" ? "en" : "id";
var curLang = () => store.getStore() ?? "id";
var tx2 = (id, en) => curLang() === "en" ? en : id;
function bi(id, en) {
  return new Proxy(id, { get: (target, k) => curLang() === "en" ? en[k] : target[k] });
}
setLangSource(curLang);
var withLang = (l, f) => store.run(l, f);
function requestLang(headers, cookies) {
  const h = headers["x-ventra-lang"];
  if (h === "en" || h === "id") return h;
  const c = cookies?.ventra_lang;
  if (c === "en" || c === "id") return c;
  const al = String(headers["accept-language"] ?? "").split(",").map((p) => p.trim().split(";")[0].toLowerCase().split("-")[0]).filter(Boolean);
  for (const b of al) {
    if (b === "id" || b === "ms") return "id";
    return "en";
  }
  return "id";
}

// src/db/repo.ts
import { and, asc, desc, eq, gt, gte, inArray, isNotNull, isNull, lt, ne, or, sql } from "drizzle-orm";

// src/lib/crypto.ts
import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
var N = 16384;
var R = 8;
var P2 = 1;
var KEYLEN = 32;
function scryptAsync(pw, salt) {
  return new Promise(
    (resolve, reject) => scrypt(pw, salt, KEYLEN, { N, r: R, p: P2, maxmem: 64 * 1024 * 1024 }, (err, key) => err ? reject(err) : resolve(key))
  );
}
async function hashPassword(pw) {
  const salt = randomBytes(16);
  const h = await scryptAsync(pw, salt);
  return `scrypt$${salt.toString("hex")}$${h.toString("hex")}`;
}
async function verifyPassword(pw, stored) {
  try {
    const [kind, salt, h] = stored.split("$");
    if (kind !== "scrypt" || !salt || !h) return false;
    const calc = await scryptAsync(pw, Buffer.from(salt, "hex"));
    const want = Buffer.from(h, "hex");
    return want.length === calc.length && timingSafeEqual(calc, want);
  } catch {
    return false;
  }
}
var newToken = () => randomBytes(32).toString("base64url");
var hashToken = (t) => createHash("sha256").update(t).digest("hex");
var sha256Hex = (data) => createHash("sha256").update(data).digest("hex");
var newId = (prefix) => `${prefix}_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
function safeEqual(a, b) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

// src/db/repo.ts
var now = () => /* @__PURE__ */ new Date();
var addMs = (d, ms) => new Date(d.getTime() + ms);
var HOUR = 36e5;
var DAY = 24 * HOUR;
function monthStartUtc(d = now()) {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
}
var Repo = class {
  constructor(db) {
    this.db = db;
  }
  db;
  /** Runs fn while holding a MySQL named lock: one at a time across every app process (e.g. deciding an action). */
  async withLock(name, fn, timeoutS = 10) {
    const pool = this.db.$client;
    const conn = await pool.getConnection();
    try {
      const [rows] = await conn.query("SELECT GET_LOCK(?, ?) AS ok", [name, timeoutS]);
      if (rows[0]?.ok !== 1) throw new Error(`lock ${name} busy`);
      try {
        return await fn();
      } finally {
        await conn.query("SELECT RELEASE_LOCK(?)", [name]);
      }
    } finally {
      conn.release();
    }
  }
  // ---------------- users ----------------
  async createUser(o) {
    const id = newId("usr");
    await this.db.insert(users).values({
      id,
      email: o.email,
      pwHash: o.pwHash,
      isGuest: o.isGuest ?? false,
      name: o.name ?? null,
      emailVerified: o.verified ?? true,
      createdAt: now(),
      createdIp: o.ip ?? null,
      lastIp: o.ip ?? null,
      lang: curLang()
    });
    return id;
  }
  async getUser(id) {
    return (await this.db.select().from(users).where(eq(users.id, id)).limit(1))[0];
  }
  async getUserByEmail(email) {
    return (await this.db.select().from(users).where(eq(users.email, email)).limit(1))[0];
  }
  async getUserByVerifyHash(h) {
    return (await this.db.select().from(users).where(eq(users.verifyHash, h)).limit(1))[0];
  }
  async getUserByResetHash(h) {
    return (await this.db.select().from(users).where(eq(users.resetHash, h)).limit(1))[0];
  }
  async setVerifyToken(id, hash, hours) {
    const t = now();
    await this.db.update(users).set({ verifyHash: hash, verifyExpires: addMs(t, hours * HOUR), verifySentAt: t }).where(eq(users.id, id));
  }
  async markVerified(id) {
    await this.db.update(users).set({ emailVerified: true, verifyHash: null, verifyExpires: null }).where(eq(users.id, id));
  }
  async setResetToken(id, hash, minutes) {
    const t = now();
    await this.db.update(users).set({ resetHash: hash, resetExpires: addMs(t, minutes * 6e4), resetSentAt: t }).where(eq(users.id, id));
  }
  /** New password: clears the reset token (single use), proves the email, and signs the account out everywhere. */
  async setPassword(id, pwHash) {
    await this.db.transaction(async (tx3) => {
      await tx3.update(users).set({ pwHash, resetHash: null, resetExpires: null, emailVerified: true, verifyHash: null }).where(eq(users.id, id));
      await tx3.delete(sessions).where(eq(sessions.userId, id));
    });
  }
  async touchLogin(id, ip) {
    await this.db.update(users).set({ lastLoginAt: now(), lastIp: ip }).where(eq(users.id, id));
  }
  async setLang(id, lang) {
    await this.db.update(users).set({ lang }).where(eq(users.id, id));
  }
  async setName(id, name) {
    await this.db.update(users).set({ name }).where(eq(users.id, id));
  }
  async saveOnboardingGoal(id, goal) {
    await this.db.update(users).set({ goal }).where(and(eq(users.id, id), isNull(users.onboardedAt)));
  }
  async completeOnboarding(id, goal) {
    const [result] = await this.db.update(users).set({ onboardedAt: now(), goal }).where(and(eq(users.id, id), isNull(users.onboardedAt)));
    return result.affectedRows > 0;
  }
  async setRole(email, role) {
    const [r] = await this.db.update(users).set({ role }).where(and(eq(users.email, email), eq(users.isGuest, false)));
    return r.affectedRows;
  }
  async setPlan(email, plan) {
    const [r] = await this.db.update(users).set({ plan }).where(and(eq(users.email, email), eq(users.isGuest, false)));
    return r.affectedRows;
  }
  /** With ADMIN_EMAILS set, it is the list of admins: listed accounts become admin, the others lose the role. */
  async syncAdmins(emails) {
    if (!emails.length) return { granted: [], revoked: [] };
    const current = await this.db.select().from(users).where(eq(users.role, "admin"));
    const listed = await this.db.select().from(users).where(and(inArray(users.email, emails), eq(users.isGuest, false)));
    const granted = listed.filter((u) => u.role !== "admin");
    const revoked = current.filter((u) => !emails.includes(u.email));
    if (granted.length) await this.db.update(users).set({ role: "admin" }).where(inArray(users.id, granted.map((u) => u.id)));
    if (revoked.length) await this.db.update(users).set({ role: "user" }).where(inArray(users.id, revoked.map((u) => u.id)));
    return { granted, revoked };
  }
  /** Removes the account and everything it owns (foreign keys cascade). Returns upload files to delete from disk. */
  async deleteUser(id) {
    const paths = (await this.db.select({ path: uploads.path }).from(uploads).where(eq(uploads.owner, id))).map((r) => r.path);
    await this.db.delete(users).where(eq(users.id, id));
    return paths;
  }
  /** Missions (with their events, evidence, reports) and uploads; the account stays. */
  async deleteUserData(id) {
    const paths = (await this.db.select({ path: uploads.path }).from(uploads).where(eq(uploads.owner, id))).map((r) => r.path);
    await this.db.transaction(async (tx3) => {
      await tx3.delete(missions).where(eq(missions.owner, id));
      await tx3.delete(uploads).where(eq(uploads.owner, id));
    });
    return paths;
  }
  // ---------------- sessions ----------------
  async createSession(userId, tokenHash, days) {
    const t = now();
    await this.db.insert(sessions).values({ tokenHash, userId, createdAt: t, expiresAt: addMs(t, days * DAY) });
  }
  async getUserByToken(tokenHash) {
    const rows = await this.db.select({ user: users, expiresAt: sessions.expiresAt }).from(sessions).innerJoin(users, eq(users.id, sessions.userId)).where(eq(sessions.tokenHash, tokenHash)).limit(1);
    const r = rows[0];
    if (!r || r.expiresAt < now()) return void 0;
    return r.user;
  }
  async deleteSession(tokenHash) {
    await this.db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
  }
  async revokeSessions(userId) {
    const [r] = await this.db.delete(sessions).where(eq(sessions.userId, userId));
    return r.affectedRows;
  }
  async deleteExpiredSessions() {
    const [r] = await this.db.delete(sessions).where(lt(sessions.expiresAt, now()));
    return r.affectedRows;
  }
  // ---------------- guests / IPs ----------------
  async guestCountByIp(ip, days) {
    const [r] = await this.db.select({ n: sql`count(*)` }).from(users).where(and(eq(users.isGuest, true), eq(users.createdIp, ip), gte(users.createdAt, addMs(now(), -days * DAY))));
    return Number(r?.n ?? 0);
  }
  async ipBlocked(ip) {
    if (!ip) return false;
    return (await this.db.select({ ip: ipBlocks.ip }).from(ipBlocks).where(eq(ipBlocks.ip, ip)).limit(1)).length > 0;
  }
  async addIpBlock(ip, reason, by) {
    await this.db.insert(ipBlocks).values({ ip, reason, createdAt: now(), createdBy: by }).onDuplicateKeyUpdate({ set: { reason, createdAt: now(), createdBy: by } });
  }
  async removeIpBlock(ip) {
    const [r] = await this.db.delete(ipBlocks).where(eq(ipBlocks.ip, ip));
    return r.affectedRows;
  }
  // ---------------- quota ----------------
  async countStartedThisMonth(owner) {
    const [r] = await this.db.select({ n: sql`count(*)` }).from(missions).where(and(eq(missions.owner, owner), gte(missions.startedAt, monthStartUtc())));
    return Number(r?.n ?? 0);
  }
  /** Missions a guest has really used: started and not failed (a failure caused by us does not cost the free try). */
  async countGuestMissions(owner) {
    const [r] = await this.db.select({ n: sql`count(*)` }).from(missions).where(and(eq(missions.owner, owner), isNotNull(missions.startedAt), ne(missions.status, "failed")));
    return Number(r?.n ?? 0);
  }
  // ---------------- missions ----------------
  async createMission(owner, type, input) {
    const id = newId("mis");
    const t = now();
    await this.db.insert(missions).values({ id, owner, type, status: "draft", input, createdAt: t, updatedAt: t });
    await this.addEvent(id, "mission_created", { type });
    return await this.getMissionAny(id);
  }
  async getMission(owner, id) {
    return (await this.db.select().from(missions).where(and(eq(missions.id, id), eq(missions.owner, owner))).limit(1))[0];
  }
  async getMissionAny(id) {
    return (await this.db.select().from(missions).where(eq(missions.id, id)).limit(1))[0];
  }
  async listMissions(owner, limit = 50) {
    return this.db.select().from(missions).where(eq(missions.owner, owner)).orderBy(desc(missions.createdAt)).limit(limit);
  }
  async updateInput(id, input) {
    await this.db.update(missions).set({ input, updatedAt: now() }).where(eq(missions.id, id));
  }
  /** Atomic compare-and-set; true if the transition was applied (and a status_<to> event written). */
  async trySetStatus(id, from, to, o = {}) {
    const set = { status: to, failureReason: o.reason ?? null, question: o.question ?? null, updatedAt: now() };
    if (!["planning", "running", "validating"].includes(to)) Object.assign(set, { leaseOwner: null, leaseUntil: null });
    const [r] = await this.db.update(missions).set(set).where(and(eq(missions.id, id), inArray(missions.status, [...from])));
    if (r.affectedRows) await this.addEvent(id, `status_${to}`, { reason: o.reason ?? null });
    return r.affectedRows > 0;
  }
  async markStarted(id) {
    await this.db.update(missions).set({ startedAt: sql`coalesce(${missions.startedAt}, ${now()})` }).where(eq(missions.id, id));
  }
  /** failed -> planning: keeps input and started_at (no extra quota), clears the failure and the restart counter. */
  async resetForRetry(id) {
    const [r] = await this.db.update(missions).set({ status: "planning", failureReason: null, question: null, runAttempts: 0, leaseOwner: null, leaseUntil: null, updatedAt: now() }).where(and(eq(missions.id, id), eq(missions.status, "failed")));
    if (r.affectedRows) await this.addEvent(id, "mission_retry", {});
    return r.affectedRows > 0;
  }
  // ---------------- mission queue (leases) ----------------
  /** Missions waiting for a worker: planning without a live lease, oldest first. */
  async queuedMissionIds(limit) {
    const rows = await this.db.select({ id: missions.id }).from(missions).where(and(eq(missions.status, "planning"), or(isNull(missions.leaseUntil), lt(missions.leaseUntil, now())))).orderBy(asc(missions.updatedAt)).limit(limit);
    return rows.map((r) => r.id);
  }
  /** Takes the lease if nobody holds a live one. Counts the attempt. */
  async claimMission(id, owner, leaseMs) {
    const t = now();
    const [r] = await this.db.update(missions).set({ leaseOwner: owner, leaseUntil: addMs(t, leaseMs), runAttempts: sql`${missions.runAttempts} + 1` }).where(and(eq(missions.id, id), eq(missions.status, "planning"), or(isNull(missions.leaseUntil), lt(missions.leaseUntil, t))));
    return r.affectedRows > 0;
  }
  /** Extends the leases this process holds; returns the ids it still holds (a lost lease means: stop working). */
  async renewLeases(owner, ids, leaseMs) {
    if (!ids.length) return /* @__PURE__ */ new Set();
    await this.db.update(missions).set({ leaseUntil: addMs(now(), leaseMs) }).where(and(inArray(missions.id, ids), eq(missions.leaseOwner, owner), inArray(missions.status, ["planning", "running", "validating"])));
    const rows = await this.db.select({ id: missions.id }).from(missions).where(and(inArray(missions.id, ids), eq(missions.leaseOwner, owner), inArray(missions.status, ["planning", "running", "validating"])));
    return new Set(rows.map((r) => r.id));
  }
  /** Running/validating missions whose worker disappeared (lease expired). */
  async orphanedMissions() {
    return this.db.select().from(missions).where(and(inArray(missions.status, ["running", "validating"]), or(isNull(missions.leaseUntil), lt(missions.leaseUntil, now()))));
  }
  /** An orphaned mission goes back to the queue and runs again from the start (evidence is rebuilt). */
  async requeueOrphan(id, fromStatus) {
    const [r] = await this.db.update(missions).set({ status: "planning", leaseOwner: null, leaseUntil: null, updatedAt: now() }).where(and(eq(missions.id, id), eq(missions.status, fromStatus), or(isNull(missions.leaseUntil), lt(missions.leaseUntil, now()))));
    if (r.affectedRows) await this.addEvent(id, "mission_restarted", { reason: "server restarted while the mission was running" });
    return r.affectedRows > 0;
  }
  async releaseLease(id, owner) {
    await this.db.update(missions).set({ leaseOwner: null, leaseUntil: null }).where(and(eq(missions.id, id), eq(missions.leaseOwner, owner)));
  }
  // ---------------- events / evidence / reports ----------------
  async addEvent(missionId, type, payload = {}) {
    await this.db.insert(events).values({ missionId, type, at: now(), payload });
  }
  async listEvents(missionId, after = 0, limit = 500) {
    const rows = await this.db.select().from(events).where(and(eq(events.missionId, missionId), gt(events.id, after))).orderBy(asc(events.id)).limit(limit);
    return rows.map((r) => ({ id: r.id, type: r.type, at: r.at.toISOString(), payload: r.payload }));
  }
  async addEvidence(missionId, id, data) {
    await this.db.insert(evidence).values({ missionId, id, data }).onDuplicateKeyUpdate({ set: { data } });
  }
  async clearEvidence(missionId) {
    await this.db.delete(evidence).where(eq(evidence.missionId, missionId));
  }
  async listEvidence(missionId) {
    const rows = await this.db.select({ data: evidence.data }).from(evidence).where(eq(evidence.missionId, missionId)).orderBy(asc(evidence.seq));
    return rows.map((r) => r.data);
  }
  async saveReport(missionId, content, validation) {
    await this.db.insert(reports).values({ missionId, content, validation, createdAt: now() }).onDuplicateKeyUpdate({ set: { content, validation, createdAt: now() } });
  }
  async getReport(missionId) {
    const r = (await this.db.select().from(reports).where(eq(reports.missionId, missionId)).limit(1))[0];
    return r ? { report: r.content, validation: r.validation } : null;
  }
  // ---------------- uploads ----------------
  async addUpload(o) {
    const id = newId("upl");
    const t = now();
    await this.db.insert(uploads).values({
      id,
      owner: o.owner,
      path: o.path,
      mime: o.mime,
      bytes: o.bytes,
      sha256: o.sha256,
      createdAt: t,
      expiresAt: addMs(t, o.retentionDays * DAY)
    });
    return id;
  }
  async getUpload(owner, id) {
    return (await this.db.select().from(uploads).where(and(eq(uploads.id, id), eq(uploads.owner, owner))).limit(1))[0];
  }
  async expiredUploads() {
    return this.db.select().from(uploads).where(lt(uploads.expiresAt, now()));
  }
  async deleteUploadRow(id) {
    await this.db.delete(uploads).where(eq(uploads.id, id));
  }
  // ---------------- logs (append-only; nothing in the app deletes them) ----------------
  async audit(action, actor, target, detail, ip) {
    await this.db.insert(auditLog).values({
      at: now(),
      actorId: actor?.id ?? null,
      actorEmail: actor?.email?.slice(0, 254) ?? null,
      action,
      targetId: target?.id ?? null,
      targetEmail: target?.email?.slice(0, 254) ?? null,
      detail: detail && Object.keys(detail).length ? detail : null,
      ip
    });
  }
  async listAudit(o = {}) {
    const w = [];
    if (o.action) w.push(sql`${auditLog.action} LIKE ${likeStart(o.action)}`);
    if (o.q) {
      const q = likeAny(o.q);
      w.push(sql`(${auditLog.actorEmail} LIKE ${q} OR ${auditLog.targetEmail} LIKE ${q} OR ${auditLog.ip} LIKE ${q})`);
    }
    if (o.userId) w.push(sql`(${auditLog.actorId} = ${o.userId} OR ${auditLog.targetId} = ${o.userId})`);
    if (o.before) w.push(lt(auditLog.id, o.before));
    return this.db.select().from(auditLog).where(w.length ? and(...w) : void 0).orderBy(desc(auditLog.id)).limit(o.limit ?? 50);
  }
  async logError(source2, message, missionId = null, userId = null) {
    await this.db.insert(errorLog).values({ at: now(), source: source2, missionId, userId, message: String(message).slice(0, 500) });
  }
  async listErrors(o = {}) {
    return this.db.select({
      id: errorLog.id,
      at: errorLog.at,
      source: errorLog.source,
      mission_id: errorLog.missionId,
      user_id: errorLog.userId,
      message: errorLog.message,
      user_email: users.email
    }).from(errorLog).leftJoin(users, eq(users.id, errorLog.userId)).where(o.before ? lt(errorLog.id, o.before) : void 0).orderBy(desc(errorLog.id)).limit(o.limit ?? 50);
  }
  // ---------------- admin ----------------
  async setPlanById(id, plan) {
    await this.db.update(users).set({ plan }).where(eq(users.id, id));
  }
  async countMissions(owner) {
    const [r] = await this.db.select({ n: sql`count(*)` }).from(missions).where(eq(missions.owner, owner));
    return Number(r?.n ?? 0);
  }
  async adminUsers(o) {
    const w = [];
    if (o.q) {
      const q = likeAny(o.q);
      w.push(sql`(${users.email} LIKE ${q} OR ${users.name} LIKE ${q} OR ${users.createdIp} LIKE ${q} OR ${users.lastIp} LIKE ${q})`);
    }
    const kinds = {
      verified: and(eq(users.isGuest, false), eq(users.emailVerified, true)),
      unverified: eq(users.emailVerified, false),
      guest: eq(users.isGuest, true),
      admin: eq(users.role, "admin"),
      pro: and(eq(users.plan, "pro"), eq(users.isGuest, false)),
      team: and(eq(users.plan, "team"), eq(users.isGuest, false))
    };
    if (o.kind && kinds[o.kind]) w.push(kinds[o.kind]);
    const where = w.length ? and(...w) : void 0;
    const [t] = await this.db.select({ n: sql`count(*)` }).from(users).where(where);
    const rows = await this.db.select({ user: users, missions: sql`(select count(*) from missions m where m.owner = ${users.id})` }).from(users).where(where).orderBy(desc(users.createdAt)).limit(o.limit ?? 25).offset(o.offset ?? 0);
    return { total: Number(t?.n ?? 0), rows: rows.map((r) => ({ ...r.user, missions: Number(r.missions) })) };
  }
  async adminMissions(o) {
    const w = [];
    if (o.status) w.push(eq(missions.status, o.status));
    if (o.q) {
      const q = likeAny(o.q);
      w.push(sql`(${users.email} LIKE ${q} OR ${missions.input} LIKE ${q} OR ${missions.id} LIKE ${q})`);
    }
    const where = w.length ? and(...w) : void 0;
    const [t] = await this.db.select({ n: sql`count(*)` }).from(missions).leftJoin(users, eq(users.id, missions.owner)).where(where);
    const rows = await this.db.select({ mission: missions, ownerEmail: users.email }).from(missions).leftJoin(users, eq(users.id, missions.owner)).where(where).orderBy(desc(missions.createdAt)).limit(o.limit ?? 25).offset(o.offset ?? 0);
    return { total: Number(t?.n ?? 0), rows };
  }
  async adminStats() {
    const t = now();
    const day = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate()));
    const month = monthStartUtc(t);
    const one = async (q) => {
      const [rows] = await this.db.execute(q);
      return Number(Object.values(rows[0] ?? {})[0] ?? 0);
    };
    const group = async (q) => {
      const [rows] = await this.db.execute(q);
      return Object.fromEntries(rows.map((r) => [r.k, Number(r.n)]));
    };
    return {
      users: await one(sql`select count(*) from users where is_guest = 0`),
      guests: await one(sql`select count(*) from users where is_guest = 1`),
      unverified: await one(sql`select count(*) from users where email_verified = 0`),
      admins: await one(sql`select count(*) from users where role = 'admin'`),
      new_users_today: await one(sql`select count(*) from users where created_at >= ${day} and is_guest = 0`),
      missions: await one(sql`select count(*) from missions`),
      missions_today: await one(sql`select count(*) from missions where created_at >= ${day}`),
      missions_month: await one(sql`select count(*) from missions where started_at >= ${month}`),
      by_status: await group(sql`select status as k, count(*) as n from missions group by status`),
      plans: await group(sql`select plan as k, count(*) as n from users where is_guest = 0 group by plan`),
      errors_today: await one(sql`select count(*) from error_log where at >= ${day}`),
      guests_today: await one(sql`select count(*) from users where is_guest = 1 and created_at >= ${day}`),
      blocked_ips: await one(sql`select count(*) from ip_blocks`),
      logins_today: await one(sql`select count(*) from audit_log where action = 'auth.login' and at >= ${day}`),
      failed_logins_today: await one(sql`select count(*) from audit_log where action = 'auth.login_failed' and at >= ${day}`)
    };
  }
  async listIpBlocks() {
    return this.db.select().from(ipBlocks).orderBy(desc(ipBlocks.createdAt));
  }
  /** Guest accounts grouped by the IP that created them (spot abuse, block or clean up). */
  async guestIps(limit = 50) {
    const [rows] = await this.db.execute(sql`
      select u.created_ip as ip, count(*) as guests, max(u.created_at) as last_at,
        (select count(*) from missions m join users g on g.id = m.owner where g.is_guest = 1 and g.created_ip = u.created_ip) as missions,
        exists(select 1 from ip_blocks b where b.ip = u.created_ip) as blocked
      from users u where u.is_guest = 1 and u.created_ip is not null
      group by u.created_ip order by last_at desc limit ${limit}`);
    return rows.map((r) => ({
      ip: r.ip,
      guests: Number(r.guests),
      last_at: r.last_at instanceof Date ? r.last_at.toISOString() : (/* @__PURE__ */ new Date(String(r.last_at).replace(" ", "T") + "Z")).toISOString(),
      missions: Number(r.missions),
      blocked: !!Number(r.blocked)
    }));
  }
  async guestIds(o) {
    const w = [eq(users.isGuest, true)];
    if (o.olderDays !== void 0 && o.olderDays !== null) w.push(lt(users.createdAt, addMs(now(), -o.olderDays * DAY)));
    if (o.ip) w.push(eq(users.createdIp, o.ip));
    if (o.withoutMissions) w.push(sql`not exists(select 1 from missions m where m.owner = ${users.id})`);
    return (await this.db.select({ id: users.id }).from(users).where(and(...w))).map((r) => r.id);
  }
};
var esc2 = (v) => v.replace(/[\\%_]/g, (c) => "\\" + c);
var likeAny = (v) => `%${esc2(v)}%`;
var likeStart = (v) => `${esc2(v)}%`;

export {
  hasFeatureAccess,
  PLAN_MONTHLY_MISSIONS,
  isPlan,
  planLimit,
  missionsRemaining,
  decimal_default,
  medianDec,
  calc_exports,
  LOWER_RISK,
  CAUTION,
  HIGH_RISK,
  INSUFFICIENT,
  indicator,
  priceVsMarket,
  classify,
  matchProduct,
  storeLabelTier,
  reputationScore,
  storeAgeMonths,
  analyzeReviews,
  DEFAULT_WEIGHTS,
  rankOffers,
  compareOffers,
  parseMoney,
  parseCount,
  parseRating,
  textPresent,
  textNear,
  focusText,
  priceWindow,
  idrPriceWindow,
  asLang,
  curLang,
  tx2 as tx,
  bi,
  withLang,
  requestLang,
  hashPassword,
  verifyPassword,
  newToken,
  hashToken,
  sha256Hex,
  newId,
  safeEqual,
  Repo
};
/*! Bundled license information:

decimal.js/decimal.mjs:
  (*!
   *  decimal.js v10.6.0
   *  An arbitrary-precision Decimal type for JavaScript.
   *  https://github.com/MikeMcl/decimal.js
   *  Copyright (c) 2025 Michael Mclaughlin <M8ch88l@gmail.com>
   *  MIT Licence
   *)
*/
//# sourceMappingURL=chunk-QTN2E4B2.js.map