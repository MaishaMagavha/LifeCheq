/* Console-based assertions against calc.js. Run with: node tests/calc.test.js
   All expected values below were hand-calculated and independently verified
   before being encoded. */

const Calc = require("../js/calc.js");

let passed = 0;
let failed = 0;

function check(name, actual, expected, tolerance = 0) {
  let ok;
  if (typeof expected === "number" && typeof actual === "number") {
    ok = Math.abs(actual - expected) <= tolerance;
  } else {
    ok = actual === expected;
  }
  if (ok) {
    passed++;
    console.log(`  ok  ${name}`);
  } else {
    failed++;
    console.log(`FAIL  ${name} — expected ${expected}, got ${actual}`);
  }
}

function checkString(name, actual, fragment) {
  if (typeof actual === "string" && actual.includes(fragment)) {
    passed++;
    console.log(`  ok  ${name}`);
  } else {
    failed++;
    console.log(`FAIL  ${name} — expected "${actual}" to contain "${fragment}"`);
  }
}

console.log("transferDuty — SARS 2026/27 brackets");
check("at R1,210,000 threshold", Calc.transferDuty(1_210_000), 0);
check("just below first bracket", Calc.transferDuty(1_200_000), 0);
check("R1,500,000 (3% band)", Calc.transferDuty(1_500_000), 8_700, 1);
check("R1,663,800 (6% band threshold)", Calc.transferDuty(1_663_800), 13_614, 1);
check("R2,000,000 (6% band)", Calc.transferDuty(2_000_000), 33_786, 1);
check("R2,329,300 (8% band threshold)", Calc.transferDuty(2_329_300), 53_544, 1);
check("R2,994,800 (11% band threshold)", Calc.transferDuty(2_994_800), 106_784, 1);
check("R3,000,000 (11% band)", Calc.transferDuty(3_000_000), 107_356, 1);
check("R13,310,000 (13% band threshold)", Calc.transferDuty(13_310_000), 1_241_456, 1);
check("R14,000,000 (13% band)", Calc.transferDuty(14_000_000), 1_331_156, 1);

console.log("\ncreditMargin");
check("Excellent", Calc.creditMargin("Excellent"), 0);
check("Good", Calc.creditMargin("Good"), 0.0025);
check("Fair", Calc.creditMargin("Fair"), 0.01);
check("Poor", Calc.creditMargin("Poor"), 0.02);
check("unknown tier defaults to Poor", Calc.creditMargin("Nope"), 0.02);

console.log("\nmonthlyBondRepayment");
check("R1.6m at 12.5% over 20 years", Calc.monthlyBondRepayment(1_600_000, 0.125, 240), 18_178.25, 1);
check("R1.2m at 12.5% over 20 years", Calc.monthlyBondRepayment(1_200_000, 0.125, 240), 13_633.69, 1);
check("R1.26m at 12.75% over 20 years", Calc.monthlyBondRepayment(1_260_000, 0.1275, 240), 14_538.03, 1);
check("zero loan returns zero", Calc.monthlyBondRepayment(0, 0.125, 240), 0);

/* Scenario A — clear Buy: low DTI, 20% deposit, long stay, stable, no flags */
const scenarioA = {
  income: 60_000, savings: 15_000, existingDebt: 3_000, deposit: 300_000,
  credit: "Excellent", price: 1_500_000, rent: 14_000, monthlyCosts: 1_800,
  stayYears: 10, jobStability: "Very stable", preference: "Stability", maintenanceOk: "Yes",
};

/* Scenario B — hard-fail Rent: debt-to-income way over 43% */
const scenarioB = {
  income: 25_000, savings: 0, existingDebt: 8_000, deposit: 30_000,
  credit: "Poor", price: 1_800_000, rent: 9_000, monthlyCosts: 1_500,
  stayYears: 2, jobStability: "Likely to relocate", preference: "Flexibility", maintenanceOk: "No",
};

/* Scenario C — hard-fail Rent: deposit below 5% */
const scenarioC = {
  income: 80_000, savings: 10_000, existingDebt: 0, deposit: 30_000,
  credit: "Excellent", price: 1_500_000, rent: 15_000, monthlyCosts: 1_800,
  stayYears: 10, jobStability: "Very stable", preference: "Stability", maintenanceOk: "Yes",
};

/* Scenario D — Borderline: DTI in the 36–43% caution zone and deposit at 6.7% */
const scenarioD = {
  income: 45_000, savings: 5_000, existingDebt: 4_500, deposit: 80_000,
  credit: "Excellent", price: 1_200_000, rent: 7_000, monthlyCosts: 1_200,
  stayYears: 10, jobStability: "Very stable", preference: "Stability", maintenanceOk: "Yes",
};

/* Scenario E — Borderline: stay shorter than the break-even horizon */
const scenarioE = {
  income: 50_000, savings: 8_000, existingDebt: 0, deposit: 140_000,
  credit: "Good", price: 1_400_000, rent: 9_000, monthlyCosts: 1_400,
  stayYears: 1, jobStability: "Somewhat stable", preference: "Stability", maintenanceOk: "Yes",
};

/* Scenario F — Rent via stage 2: cheap rent, break-even miss, weak stability and lifestyle flags */
const scenarioF = {
  income: 70_000, savings: 12_000, existingDebt: 0, deposit: 300_000,
  credit: "Good", price: 2_000_000, rent: 7_500, monthlyCosts: 1_800,
  stayYears: 1, jobStability: "Likely to relocate", preference: "Flexibility", maintenanceOk: "Not sure",
};

console.log("\nScenario A — clear Buy");
const a = Calc.decide(scenarioA);
check("recommendation", a.recommendation, "BUY");
check("breakEvenYears", a.breakEven, 2);
check("bond repayment", a.bondRepayment, 13_633.69, 1);
check("DTI", a.dti, 0.2772, 0.001);
check("affordability", a.affordability, 0.2272, 0.001);
checkString("primary reason is the confident default", a.primaryReason, "comfortably supports buying");
check("score is zero", a.score, 0);

console.log("\nScenario B — hard-fail Rent on DTI");
const b = Calc.decide(scenarioB);
check("recommendation", b.recommendation, "RENT");
checkString("primary reason names the 43% DTI limit", b.primaryReason, "43%");
check("DTI", b.dti, 1.2262, 0.001);

console.log("\nScenario C — hard-fail Rent on deposit");
const c = Calc.decide(scenarioC);
check("recommendation", c.recommendation, "RENT");
checkString("primary reason names the 5% deposit minimum", c.primaryReason, "5% of the property price");

console.log("\nScenario D — Borderline on DTI caution zone and deposit");
const d = Calc.decide(scenarioD);
check("recommendation", d.recommendation, "BORDERLINE");
check("DTI in caution zone", d.dti, 0.3828, 0.001);
check("breakEvenYears", d.breakEven, 2);
check("score", d.score, 2);

console.log("\nScenario E — Borderline on break-even miss");
const e = Calc.decide(scenarioE);
check("recommendation", e.recommendation, "BORDERLINE");
checkString("reason names the break-even horizon", e.primaryReason, "recover buying costs");
check("breakEvenYears", e.breakEven, 2);
check("score", e.score, 2);

console.log("\nScenario F — Rent via stage 2 weighting");
const f = Calc.decide(scenarioF);
check("recommendation", f.recommendation, "RENT");
check("score", f.score, 6);
checkString("reason names the 5% rule", f.primaryReason, "5% rule");

console.log("\nbackSolveMaxPrice");
check("Scenario A affordability cap", a.maxAffordablePrice, 1_884_302, 50);
check("deposit needed for 10%", a.depositNeededFor10Pct, 150_000);

console.log("\nStage 1 hard gates short-circuit scoring");
const g = Calc.decide({ ...scenarioA, deposit: 40_000 }); // 2.7% deposit
check("deposit gate alone forces RENT", g.recommendation, "RENT");
check("score is null on hard fail", g.score, null);
check("hard fail still carries maxAffordablePrice", g.maxAffordablePrice > 0, true);
check("hard fail still carries 10% deposit figure", g.depositNeededFor10Pct, 150_000);

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
