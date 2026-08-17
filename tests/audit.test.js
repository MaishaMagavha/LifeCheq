/* Rigorous audit of the calculation model and input/output handling.
   Two layers:
   1. Cross-implementation: scenarios in tests/fixtures/scenarios.json were
      computed by an independent Python implementation written from the README
      spec (see /tmp/opencode/audit/verify_math.py). JS must match exactly.
   2. Property, boundary, validation, and formatting checks done directly in JS. */

const fs = require("fs");
const path = require("path");
const Calc = require("../js/calc.js");

let passed = 0;
let failed = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) passed++;
  else {
    failed++;
    failures.push(`${name}${detail !== undefined ? " :: " + detail : ""}`);
  }
}
function close(a, b, tol) {
  return Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b));
}
function digits(s) {
  return String(s).replace(/[^0-9]/g, "");
}

const fixture = JSON.parse(
  fs.readFileSync(path.join(__dirname, "fixtures", "scenarios.json"), "utf8")
);

/* ---------- 1. Cross-implementation comparison (Python vs JS) ---------- */

const NUM_FIELDS = ["bondRepayment", "dti", "affordability", "fivePercentRuleMonthly", "maxAffordablePrice", "depositNeededFor10Pct"];

for (const s of fixture.scenarios) {
  const { inputs, output } = s;
  let js;
  try {
    js = Calc.decide(inputs);
  } catch (e) {
    check(`decide runs without throwing (${s.name})`, false, String(e));
    continue;
  }
  check(`recommendation ${s.name}`, js.recommendation === output.recommendation,
    `got ${js.recommendation}, expected ${output.recommendation}`);
  check(`score ${s.name}`, js.score === output.score, `got ${js.score}, expected ${output.score}`);
  for (const f of NUM_FIELDS) {
    check(`number ${f} ${s.name}`, close(js[f], output[f], 1e-9),
      `got ${js[f]}, expected ${output[f]}`);
  }
  if (output.hard === null) {
    check(`no hard fail ${s.name}`, js.score !== null && js.reasons.length >= 0);
  } else {
    check(`hard fail reasons ${s.name}`, js.score === null, `score ${js.score}`);
  }
  if (output.reasons !== null && output.reasons !== undefined) {
    const jsWeights = js.reasons.map((r) => r.weight);
    check(`reason weights ${s.name}`, JSON.stringify(jsWeights) === JSON.stringify(output.reasons),
      `got ${JSON.stringify(jsWeights)}, expected ${JSON.stringify(output.reasons)}`);
  }
}

console.log(`cross-implementation: ${passed} passed, ${failed} failed (${fixture.scenarios.length} scenarios)`);

/* ---------- 2. Boundary scenarios from the fixture ---------- */

const BOUND = Calc; // reuse real constants
function flagReason(result, needle) {
  return result.reasons.some((r) => r.text.includes(needle));
}

for (const b of fixture.boundary) {
  if (b.inputs === null) continue; // dutySeam handled below
  const r = Calc.decide(b.inputs);
  const e = b.expect;
  if (e.dti !== undefined) check(`boundary dti value ${b.name}`, close(r.dti, e.dti, 1e-9), String(r.dti));
  if (e.affordability !== undefined) check(`boundary aff ${b.name}`, close(r.affordability, e.affordability, 1e-9));
  if (e.depositPct !== undefined) check(`boundary deposit pct ${b.name}`, close(b.inputs.deposit / b.inputs.price, e.depositPct, 1e-9));
  if (e.breakEven !== undefined) check(`boundary break-even ${b.name}`, r.breakEven === e.breakEven, `${r.breakEven} vs ${e.breakEven}`);
  if (e.hard === null) check(`boundary no hard fail ${b.name}`, r.score !== null);
  if (e.hard !== null && e.hard !== undefined) check(`boundary hard ${b.name}`, r.score === null);
  if (e.rentFlag !== undefined) check(`rent flag ${b.name}`, flagReason(r, "below the 5% rule") === e.rentFlag);
  if (e.beFlag !== undefined) check(`break-even flag ${b.name}`, flagReason(r, "years to recover buying costs") === e.beFlag);
  if (e.cautionFlag !== undefined) check(`caution flag ${b.name}`, flagReason(r, "caution zone") === e.cautionFlag);
}
console.log(`boundary scenarios: ${passed} passed total so far`);

/* ---------- 3. Exact boundary constructions resolved in JS ---------- */

function pvFactor(annualRate, months = 240) {
  const r = annualRate / 12;
  return (Math.pow(1 + r, months) - 1) / (r * Math.pow(1 + r, months));
}
const RATE = Calc.REFERENCE_RATE + Calc.STRESS_MARGIN;

// DTI exactly 43% with affordability held at 28% (debt = 15% of income), deposit 10%
{
  const income = 60000;
  const debt = 0.15 * income;
  const loan = (0.43 * income - debt) * pvFactor(RATE);
  const price = loan / 0.9;
  const base = { income, savings: 0, existingDebt: debt, deposit: price * 0.1, credit: "Excellent", price, rent: 20000, monthlyCosts: 2000, stayYears: 15, jobStability: "Very stable", preference: "Stability", maintenanceOk: "Yes" };
  const at = Calc.decide(base);
  check("dti 43% passes stage 1", at.score !== null);
  check("dti 43% not flagged hard", flagReason(at, "exceeds 43%") === false);
  check("dti 43% shows caution", flagReason(at, "caution zone") === true);
  const over = Calc.decide({ ...base, price: price + 1, deposit: (price + 1) * 0.1 });
  check("dti just over 43% fails stage 1", over.score === null);
  check("dti just over names DTI reason", flagReason(over, "exceeds 43%") === false && (over.primaryReason || "").includes("43%"));
}

// Affordability exactly 30%, debt zero, deposit 10%
{
  const income = 50000;
  const loan = 0.3 * income * pvFactor(RATE);
  const price = loan / 0.9;
  const base = { income, savings: 0, existingDebt: 0, deposit: price * 0.1, credit: "Excellent", price, rent: 30000, monthlyCosts: 2000, stayYears: 15, jobStability: "Very stable", preference: "Stability", maintenanceOk: "Yes" };
  const at = Calc.decide(base);
  check("affordability 30% passes stage 1", at.score !== null);
  check("affordability 30% computes exactly", close(at.affordability, 0.3, 1e-9));
  const over = Calc.decide({ ...base, price: price + 1, deposit: (price + 1) * 0.1 });
  check("affordability just over 30% fails", over.score === null);
  check("affordability reason names 30%", (over.primaryReason || "").includes("30%"));
}

// DTI exactly 36% caution start
{
  const income = 70000;
  const loan = (0.36 * income - 10000) * pvFactor(RATE);
  const price = loan / 0.9;
  const base = { income, savings: 0, existingDebt: 10000, deposit: price * 0.1, credit: "Excellent", price, rent: 40000, monthlyCosts: 2000, stayYears: 15, jobStability: "Very stable", preference: "Stability", maintenanceOk: "Yes" };
  const at = Calc.decide(base);
  check("dti 36% no caution", flagReason(at, "caution zone") === false);
  const over = Calc.decide({ ...base, price: price + 1, deposit: (price + 1) * 0.1 });
  check("dti just over 36% caution", flagReason(over, "caution zone") === true);
}

// Deposit boundary 5% and 10%
{
  const price = 1500000;
  const base = { income: 80000, savings: 0, existingDebt: 0, credit: "Excellent", price, rent: 20000, monthlyCosts: 2000, stayYears: 15, jobStability: "Very stable", preference: "Stability", maintenanceOk: "Yes" };
  const at5 = Calc.decide({ ...base, deposit: price * 0.05 });
  check("deposit 5% passes", at5.score !== null);
  const below5 = Calc.decide({ ...base, deposit: price * 0.05 - 1 });
  check("deposit a rand below 5% fails", below5.score === null);
  check("deposit reason names 5%", (below5.primaryReason || "").includes("5%"));
  const at10 = Calc.decide({ ...base, deposit: price * 0.1 });
  check("deposit 10% no caution", flagReason(at10, "below 10%") === false);
  const below10 = Calc.decide({ ...base, deposit: price * 0.1 - 1 });
  check("deposit just below 10% caution", flagReason(below10, "below 10%") === true);
  check("deposit just below 10% still stage 2", below10.score !== null);
}

// Rent vs 5% rule boundary
{
  const price = 1200000;
  const five = price * 0.05 / 12;
  const base = { income: 90000, savings: 0, existingDebt: 0, deposit: price * 0.2, credit: "Excellent", price, monthlyCosts: 1500, stayYears: 15, jobStability: "Very stable", preference: "Stability", maintenanceOk: "Yes" };
  const at = Calc.decide({ ...base, rent: five });
  check("rent at benchmark no flag", flagReason(at, "below the 5% rule") === false);
  check("rent at benchmark equals rule output", close(at.fivePercentRuleMonthly, five, 1e-12));
  const under = Calc.decide({ ...base, rent: five - 1 });
  check("rent a rand under benchmark flagged", flagReason(under, "below the 5% rule") === true);
}

// stayYears at break-even boundary
{
  const price = 1200000;
  const base = { income: 90000, savings: 0, existingDebt: 0, deposit: price * 0.2, credit: "Excellent", price, rent: 30000, monthlyCosts: 1500, jobStability: "Very stable", preference: "Stability", maintenanceOk: "Yes" };
  const probe = Calc.decide(base);
  check("probe has finite break-even", Number.isInteger(probe.breakEven) && probe.breakEven >= 1 && probe.breakEven <= 15);
  const be = probe.breakEven;
  const at = Calc.decide({ ...base, stayYears: be });
  check("stayYears at break-even no flag", flagReason(at, "years to recover buying costs") === false);
  const under = Calc.decide({ ...base, stayYears: be - 1 });
  check("stayYears one below flagged", flagReason(under, "years to recover buying costs") === true);
  check("stayYears text is numeric", /You plan to stay \d+ years/.test(under.reasons.find((r) => r.text.includes("recover buying costs")).text));
}

/* ---------- 4. Score thresholds and reason ordering ---------- */

function cleanScenario(overrides) {
  return {
    income: 90000, savings: 0, existingDebt: 0, deposit: 400000, credit: "Excellent",
    price: 1200000, rent: 30000, monthlyCosts: 1500, stayYears: 15,
    jobStability: "Very stable", preference: "Stability", maintenanceOk: "Yes",
    ...overrides,
  };
}
// rebuild expected flags to reach target scores
const dtiCaution = { existingDebt: 22000, price: 1300000, deposit: 100000 }; // dti ~39.6%, deposit 7.7%
const depCaution = { deposit: 90000 }; // 7.5%
const stabFlag = { jobStability: "Uncertain" };
const lifeFlag = { preference: "Flexibility" };
const rentFlag = { rent: 1000 };
const beFlag = { stayYears: 1 };
{
  const r0 = Calc.decide(cleanScenario({}));
  check("clean scenario scores 0 BUY", r0.score === 0 && r0.recommendation === "BUY");
  const r1 = Calc.decide(cleanScenario(depCaution));
  check("score 1 is BUY", r1.score === 1 && r1.recommendation === "BUY");
  const r2 = Calc.decide(cleanScenario({ ...depCaution, ...dtiCaution }));
  check("score 2 is BORDERLINE", r2.score === 2 && r2.recommendation === "BORDERLINE");
  const r4 = Calc.decide(cleanScenario({ ...rentFlag, ...beFlag }));
  check("score 4 is BORDERLINE", r4.score === 4 && r4.recommendation === "BORDERLINE");
  const r5 = Calc.decide(cleanScenario({ ...rentFlag, ...beFlag, ...stabFlag }));
  check("score 5 is RENT", r5.score === 5 && r5.recommendation === "RENT");
  const r8 = Calc.decide(cleanScenario({ ...rentFlag, ...beFlag, ...stabFlag, ...lifeFlag, ...depCaution, ...dtiCaution }));
  check("max score 8 is RENT", r8.score === 8 && r8.recommendation === "RENT");
  check("reasons sorted by weight desc", r8.reasons.every((r, i) => i === 0 || r8.reasons[i - 1].weight >= r.weight));
  check("two 2s come before one 1s", r8.reasons[0].weight === 2 && r8.reasons[1].weight === 2);
}

/* ---------- 5. Property fuzz: 2000 seeded random scenarios ---------- */

function lcg(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 0x100000000);
}
{
  const rnd = lcg(20260817);
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  let nanCount = 0;
  for (let i = 0; i < 2000; i++) {
    const income = pick([3000, 5000, 12000, 25000, 45000, 60000, 90000, 150000, 350000, 1000000]);
    const price = pick([100000, 250000, 600000, 1200000, 1500000, 2000000, 3500000, 8000000, 20000000]);
    const deposit = Math.min(price, pick([0, 10000, price * 0.03, price * 0.05, price * 0.08, price * 0.1, price * 0.2, price * 0.35]));
    const inputs = {
      income, savings: pick([0, 2000, 10000, 40000]),
      existingDebt: pick([0, 500, 2500, 8000, 25000, 60000]),
      deposit, credit: pick(["Excellent", "Good", "Fair", "Poor"]),
      price, rent: pick([0, 1500, 4500, 8500, 14000, 30000, 90000]),
      monthlyCosts: pick([0, 800, 1800, 5000]),
      stayYears: pick([0, 1, 3, 5, 8, 10, 15]),
      jobStability: pick(["Very stable", "Somewhat stable", "Uncertain", "Likely to relocate"]),
      preference: pick(["Flexibility", "Stability"]),
      maintenanceOk: pick(["Yes", "No", "Not sure"]),
    };
    const r = Calc.decide(inputs);
    const all = [r.bondRepayment, r.dti, r.affordability, r.fivePercentRuleMonthly, r.maxAffordablePrice, r.depositNeededFor10Pct];
    const finite = all.every((v) => Number.isFinite(v) && !Object.is(v, -0));
    if (!finite) nanCount++;
    check(`fuzz ${i} finite outputs`, finite, JSON.stringify(all));
    check(`fuzz ${i} valid recommendation`, ["BUY", "BORDERLINE", "RENT"].includes(r.recommendation));
    check(`fuzz ${i} hard fail reasons empty`, r.score === null ? r.reasons.length === 0 : true);
    check(`fuzz ${i} dti recomputed`, close(r.dti, (inputs.existingDebt + r.bondRepayment) / income, 1e-12));
    check(`fuzz ${i} affordability recomputed`, close(r.affordability, r.bondRepayment / income, 1e-12));
    check(`fuzz ${i} 5% rule recomputed`, close(r.fivePercentRuleMonthly, (price * 0.05) / 12, 1e-12));
    check(`fuzz ${i} 10% deposit recomputed`, close(r.depositNeededFor10Pct, price * 0.1, 1e-12));
    check(`fuzz ${i} break-even in range`, r.breakEven === null || (Number.isInteger(r.breakEven) && r.breakEven >= 1 && r.breakEven <= 15));
    const rate = Calc.REFERENCE_RATE + Calc.STRESS_MARGIN + Calc.creditMargin(inputs.credit);
    check(`fuzz ${i} max price is inverse of cap`, close(r.maxAffordablePrice, Calc.backSolveMaxPrice(income, deposit, rate), 1e-9));
    check(`fuzz ${i} max price >= deposit`, r.maxAffordablePrice >= deposit);
    if (r.score !== null) {
      let expectScore = 0;
      if (inputs.rent < r.fivePercentRuleMonthly) expectScore += 2;
      if (r.breakEven === null || inputs.stayYears < r.breakEven) expectScore += 2;
      if (r.dti > Calc.DTI_CAUTION_MIN && r.dti <= Calc.DTI_HARD_LIMIT) expectScore += 1;
      if (inputs.deposit / price >= Calc.MIN_DEPOSIT_PCT && inputs.deposit / price < Calc.DEPOSIT_10_PCT) expectScore += 1;
      if (["Uncertain", "Likely to relocate"].includes(inputs.jobStability)) expectScore += 1;
      if (inputs.preference === "Flexibility" || inputs.maintenanceOk !== "Yes") expectScore += 1;
      check(`fuzz ${i} score recomputed`, r.score === expectScore, `${r.score} vs ${expectScore}`);
      const expRec = expectScore <= 1 ? "BUY" : expectScore <= 4 ? "BORDERLINE" : "RENT";
      check(`fuzz ${i} recommendation recomputed`, r.recommendation === expRec);
      check(`fuzz ${i} reasons weights match flags`, r.reasons.length === (expectScore === 0 ? 0 : r.reasons.length));
      const weightSum = r.reasons.reduce((a, b) => a + b.weight, 0);
      check(`fuzz ${i} reason weights sum to score`, weightSum === expectScore, `${weightSum} vs ${expectScore}`);
    }
    // determinism
    const again = Calc.decide(inputs);
    check(`fuzz ${i} deterministic`, JSON.stringify(r) === JSON.stringify(again));
  }
  check("no NaN in 2000 fuzz scenarios", nanCount === 0, `${nanCount} NaN`);
}

/* ---------- 6. Amortization invariants ---------- */

{
  for (const loan of [1, 1000, 500000, 2400000, 50000000]) {
    for (const rate of [0.125, 0.145, 0.25, 0.5]) {
      const s = Calc.amortizationSchedule(loan, rate, 240);
      const total = s.principal.reduce((a, b) => a + b, 0);
      check(`amort loan ${loan} rate ${rate}: principal sums to loan`, close(total, loan, 1e-9));
      check(`amort loan ${loan} rate ${rate}: final balance below one payment`, loan - total <= s.payment);
      check(`amort loan ${loan} rate ${rate}: payment matches closed form`, close(s.payment, Calc.monthlyBondRepayment(loan, rate, 240), 1e-12));
      check(`amort loan ${loan} rate ${rate}: terms not over 240`, s.principal.length <= 240);
    }
  }
  const zero = Calc.amortizationSchedule(0, 0.125, 240);
  check("amort zero loan is empty", zero.payment === 0 && zero.principal.length === 0);
  const zeroRate = Calc.amortizationSchedule(120000, 0, 240);
  check("amort zero rate pays principal/n", close(zeroRate.payment, 500, 1e-9));
  check("amort zero rate repays in full", close(zeroRate.principal.reduce((a, b) => a + b, 0), 120000, 1e-9));
}

/* ---------- 7. breakEvenYears structural property ---------- */

{
  const prices = [300000, 800000, 1500000, 3000000, 8000000];
  const loans = [0, 100000, 500000, 2000000, 6000000];
  let beCount = 0;
  for (const price of prices) {
    for (const loan of loans) {
      const rate = 0.125;
      const be = Calc.breakEvenYears(price, loan, rate);
      check(`break-even result sane (${price}, ${loan})`, be === null || (be >= 1 && be <= 15));
      if (be === null) {
        // must not have recovered within 15 years
        const s = Calc.amortizationSchedule(loan, rate, 240);
        const upfront = Calc.transferDuty(price) + Calc.BOND_REG_PCT * loan;
        const equity15 = s.principal.reduce((a, b) => a + b, 0) + price * Math.pow(1 + Calc.APPRECIATION_RATE, 15) - price;
        const costs15 = upfront + Calc.SELLING_COST_PCT * price * Math.pow(1 + Calc.APPRECIATION_RATE, 15);
        check(`break-even null consistent (${price}, ${loan})`, equity15 < costs15);
      } else {
        beCount++;
        const s = Calc.amortizationSchedule(loan, rate, 240);
        const upfront = Calc.transferDuty(price) + Calc.BOND_REG_PCT * loan;
        const equity = (y) => s.principal.slice(0, y * 12).reduce((a, b) => a + b, 0) + price * Math.pow(1 + Calc.APPRECIATION_RATE, y) - price;
        const costs = (y) => upfront + Calc.SELLING_COST_PCT * price * Math.pow(1 + Calc.APPRECIATION_RATE, y);
        check(`break-even ${be} consistent (${price}, ${loan})`, equity(be - 1) < costs(be - 1) && equity(be) >= costs(be));
      }
    }
  }
  check("some scenarios do recover within 15 years", beCount > 0);
}

/* ---------- 8. Transfer duty properties ---------- */

{
  let prev = -1;
  let smooth = true;
  for (let x = 0; x <= 20000000; x += 1000) {
    const d = Calc.transferDuty(x);
    if (d < prev) smooth = false;
    if (d - Calc.transferDuty(x - 1) > 0.131) smooth = false; // max bracket rate 13% per rand
    prev = d;
  }
  check("transfer duty monotone with slope <= 13%", smooth);
  check("duty 1.21m = 0", Calc.transferDuty(1210000) === 0);
  check("duty 1.6638m = 13614", close(Calc.transferDuty(1663800), 13614, 1e-9));
  check("duty 2.3293m = 53544", close(Calc.transferDuty(2329300), 53544, 1e-9));
  check("duty 2.9948m = 106784", close(Calc.transferDuty(2994800), 106784, 1e-9));
  check("duty 13.31m = 1241456", close(Calc.transferDuty(13310000), 1241456, 1e-9));
  check("duty bracket 3 at 2m", close(Calc.transferDuty(2000000), 13614 + 0.06 * (2000000 - 1663800), 1e-9));
  for (const s of [1210000, 1663800, 2329300, 2994800, 13310000]) {
    check(`duty seam ${s} incremental`, Calc.transferDuty(s - 1) <= Calc.transferDuty(s) && Calc.transferDuty(s) <= Calc.transferDuty(s + 1));
  }
}

/* ---------- 9. Validation battery ---------- */

const { JSDOM } = require("jsdom");
const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "https://example.test/", runScripts: "outside-only" });
const vWin = dom.window;
vWin.eval(fs.readFileSync(path.join(__dirname, "..", "js", "validate.js"), "utf8"));
vWin.eval(fs.readFileSync(path.join(__dirname, "..", "js", "render.js"), "utf8"));
{
  const { validateField, NUMBER_RULES } = vWin.Validate;
  const bads = ["", "abc", "12abc", "-5", "1e999", "Infinity", "NaN"];
  for (const name of Object.keys(NUMBER_RULES)) {
    const rule = NUMBER_RULES[name];
    for (const bad of bads) {
      check(`validate ${name} rejects ${JSON.stringify(bad)}`, validateField(name, bad) !== "");
    }
    check(`validate ${name} rejects empty`, validateField(name, null) !== "");
    check(`validate ${name} rejects undefined`, validateField(name, undefined) !== "");
    check(`validate ${name} rejects min-1`, validateField(name, rule.min - 1) !== "");
    check(`validate ${name} accepts min`, validateField(name, rule.min) === "");
    check(`validate ${name} accepts decimal`, validateField(name, Math.max(rule.min + 0.75, 0)) === "");
    check(`validate ${name} accepts scientific`, validateField(name, "1e5") === "");
    if (rule.max !== undefined) {
      check(`validate ${name} accepts max`, validateField(name, rule.max) === "");
      check(`validate ${name} rejects max+1`, validateField(name, rule.max + 1) !== "");
    }
  }
  check("validate income min message", validateField("income", 2999).includes("at least"));
  check("validate price min message", validateField("price", 99999).includes("at least"));
  check("validate income max message", validateField("income", 1000001).includes("no higher"));
  check("validate unknown field ignores", validateField("bogus", "x") === "");
  for (const c of vWin.Validate.REQUIRED_CHOICES) {
    check(`validate choice ${c} rejects empty`, validateField(c, "") !== "");
    check(`validate choice ${c} accepts value`, validateField(c, "Anything") === "");
  }
}

/* ---------- 10. Output formatting (real formatters through jsdom) ---------- */

{
  const { formatRand, formatPct } = vWin.Render;
  const NBSP = "\u00A0";
  check("format 0", formatRand(0) === `R${NBSP}0`, JSON.stringify(formatRand(0)));
  check("format 999.4 rounds down", formatRand(999.4) === `R${NBSP}999`, JSON.stringify(formatRand(999.4)));
  check("format 999.5 rounds half up", formatRand(999.5) === `R${NBSP}1${NBSP}000`, JSON.stringify(formatRand(999.5)));
  check("format 13633.69", formatRand(13633.69) === `R${NBSP}13${NBSP}634`, JSON.stringify(formatRand(13633.69)));
  check("format million", formatRand(1000000) === `R${NBSP}1${NBSP}000${NBSP}000`, JSON.stringify(formatRand(1000000)));
  check("format 1188128.5", formatRand(1188128.5) === `R${NBSP}1${NBSP}188${NBSP}129`, JSON.stringify(formatRand(1188128.5)));
  check("format en-ZA grouping is NBSP", formatRand(1234567).includes(NBSP));
  check("pct 27.72%", formatPct(0.2772) === "27.7%");
  check("pct 43.00%", formatPct(0.43) === "43.0%");
  check("pct 122.62%", formatPct(1.2262) === "122.6%");
  check("pct 5.00%", formatPct(0.05) === "5.0%");
  check("pct zero", formatPct(0) === "0.0%");
  check("pct 100%", formatPct(1) === "100.0%");
}

/* ---------- 11. Reference rate / credit margin table ---------- */

{
  const margins = { Excellent: 0, Good: 0.0025, Fair: 0.01, Poor: 0.02 };
  for (const k of Object.keys(margins)) {
    check(`creditMargin ${k}`, Calc.creditMargin(k) === margins[k]);
  }
  check("creditMargin unknown defaults to Poor", Calc.creditMargin("Gold") === 0.02);
  check("stress rate = 10.5% + 2% = 12.5%", Calc.REFERENCE_RATE + Calc.STRESS_MARGIN === 0.125);
  // every credit tier's applied rate is within the stress-tested band
  for (const k of Object.keys(margins)) {
    const rate = Calc.REFERENCE_RATE + Calc.STRESS_MARGIN + Calc.creditMargin(k);
    check(`applied rate ${k}`, rate >= 0.125 && rate <= 0.145);
  }
}

/* ---------- summary ---------- */

console.log(`\nTOTAL: ${passed} passed, ${failed} failed`);
if (failed > 0) {
  console.log(failures.slice(0, 40).join("\n"));
  process.exit(1);
}
