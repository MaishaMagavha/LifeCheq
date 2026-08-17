/* Buy vs. Rent decision tool — pure calculation layer.
   No DOM access, no side effects. Runs in a browser, in Node, or in a worker.
   Every financial assumption lives in the named constants below, never inline. */

/* Core financial assumptions — review periodically. REFERENCE_RATE tracks
   the SA policy lending rate (SARB), which in July 2026 is 10.5%. */
const REFERENCE_RATE = 0.105; // SA prime lending rate, July 2026. Update periodically from SARB.
const STRESS_MARGIN = 0.02; // +2% stress-test buffer over the reference rate
const BOND_TERM_MONTHS = 240; // 20-year term, standard SA default
const APPRECIATION_RATE = 0.05; // Conservative annual property growth assumption
const BOND_REG_PCT = 0.01; // Bond registration + attorney fees, estimated on loan amount
const SELLING_COST_PCT = 0.075; // Estimated agent commission on eventual sale

/* Decision thresholds */
const DTI_HARD_LIMIT = 0.43;
const DTI_CAUTION_MIN = 0.36;
const AFFORDABILITY_LIMIT = 0.3;
const MIN_DEPOSIT_PCT = 0.05;
const DEPOSIT_10_PCT = 0.1;
const BREAK_EVEN_HORIZON_YEARS = 15;

/* SARS 2026/27 transfer duty bracket table */
function transferDuty(price) {
  if (price <= 1_210_000) return 0;
  if (price <= 1_663_800) return 0.03 * (price - 1_210_000);
  if (price <= 2_329_300) return 13_614 + 0.06 * (price - 1_663_800);
  if (price <= 2_994_800) return 53_544 + 0.08 * (price - 2_329_300);
  if (price <= 13_310_000) return 106_784 + 0.11 * (price - 2_994_800);
  return 1_241_456 + 0.13 * (price - 13_310_000);
}

/* Rate margin a bank would realistically offer, per credit tier */
function creditMargin(tier) {
  return { Excellent: 0, Good: 0.0025, Fair: 0.01, Poor: 0.02 }[tier] ?? 0.02;
}

function monthlyBondRepayment(loan, annualRate, termMonths) {
  if (loan <= 0) return 0;
  if (annualRate <= 0) return loan / termMonths;
  const r = annualRate / 12;
  const n = termMonths;
  return (loan * (r * Math.pow(1 + r, n))) / (Math.pow(1 + r, n) - 1);
}

/* Principal-only amortization schedule, for break-even and breakdown use */
function amortizationSchedule(loan, annualRate, termMonths) {
  const r = annualRate / 12;
  const payment = monthlyBondRepayment(loan, annualRate, termMonths);
  const principal = [];
  let balance = loan;
  for (let i = 0; i < termMonths && balance > 0; i++) {
    const interest = balance * r;
    const principalPart = Math.min(payment - interest, balance);
    principal.push(principalPart);
    balance -= principalPart;
  }
  return { payment, principal };
}

function sum(values) {
  return values.reduce((total, value) => total + value, 0);
}

/* Years until buying costs are recovered through equity, or null if beyond 15 */
function breakEvenYears(price, loan, annualRate) {
  const upfrontCosts = transferDuty(price) + BOND_REG_PCT * loan;
  const schedule = amortizationSchedule(loan, annualRate, BOND_TERM_MONTHS);

  for (let year = 1; year <= BREAK_EVEN_HORIZON_YEARS; year++) {
    const principalPaid = sum(schedule.principal.slice(0, year * 12));
    const futurePrice = price * Math.pow(1 + APPRECIATION_RATE, year);
    const equity = principalPaid + (futurePrice - price);
    const sellingCosts = SELLING_COST_PCT * futurePrice;
    if (equity >= upfrontCosts + sellingCosts) return year;
  }
  return null; // beyond a 15-year horizon
}

/* The 5% rule benchmark, monthly */
function fivePercentRuleMonthly(price) {
  return (price * 0.05) / 12;
}

/* The property price a given income and deposit could support */
function backSolveMaxPrice(income, deposit, annualRate) {
  const maxBondRepayment = AFFORDABILITY_LIMIT * income;
  if (annualRate <= 0) return maxBondRepayment * BOND_TERM_MONTHS + deposit;
  const r = annualRate / 12;
  const n = BOND_TERM_MONTHS;
  const maxLoan =
    (maxBondRepayment * (Math.pow(1 + r, n) - 1)) / (r * Math.pow(1 + r, n));
  return maxLoan + deposit;
}

/* The full decision model. inputs: income, savings, existingDebt, deposit,
   credit (Excellent|Good|Fair|Poor), price, rent, monthlyCosts, stayYears,
   jobStability, preference (Flexibility|Stability), maintenanceOk (Yes|No|Not sure). */
function decide(inputs) {
  const loan = Math.max(0, inputs.price - inputs.deposit);
  const depositPct = inputs.deposit / inputs.price;
  const rate = REFERENCE_RATE + STRESS_MARGIN + creditMargin(inputs.credit);
  const bondRepayment = monthlyBondRepayment(loan, rate, BOND_TERM_MONTHS);

  const dti = (inputs.existingDebt + bondRepayment) / inputs.income;
  const affordability = bondRepayment / inputs.income;
  const fivePercentRuleMonthly = (inputs.price * 0.05) / 12;
  const breakEven = breakEvenYears(inputs.price, loan, rate);

  // Stage 1: hard gates. Any one of these makes buying unrealistic regardless
  // of everything else, so they short-circuit the rest of the scoring.
  const hardFails = [];
  if (dti > DTI_HARD_LIMIT)
    hardFails.push({
      reason: "Debt-to-income exceeds 43%, a bank is unlikely to approve this bond.",
      weight: 3,
    });
  if (affordability > AFFORDABILITY_LIMIT)
    hardFails.push({
      reason: "Projected bond repayment exceeds 30% of income at the stress-test rate.",
      weight: 3,
    });
  if (depositPct < MIN_DEPOSIT_PCT)
    hardFails.push({
      reason: "Deposit is below 5% of the property price, most lenders will decline.",
      weight: 3,
    });

  if (hardFails.length > 0) {
    hardFails.sort((a, b) => b.weight - a.weight);
    return {
      recommendation: "RENT",
      primaryReason: hardFails[0].reason,
      bondRepayment,
      dti,
      affordability,
      fivePercentRuleMonthly,
      breakEven,
      score: null,
      reasons: [],
      maxAffordablePrice: backSolveMaxPrice(inputs.income, inputs.deposit, rate),
      depositNeededFor10Pct: inputs.price * DEPOSIT_10_PCT,
    };
  }

  // Stage 2: weighted signal. Reached only when a bond is realistically approvable.
  const reasons = [];
  let score = 0;

  if (inputs.rent < fivePercentRuleMonthly) {
    score += 2;
    reasons.push({
      text: "Your rent is below the 5% rule benchmark, renting is currently cheaper.",
      weight: 2,
    });
  }
  if (breakEven === null || inputs.stayYears < breakEven) {
    score += 2;
    reasons.push({
      text: `You plan to stay ${inputs.stayYears} years, but it takes ${
        breakEven ?? "15+"
      } years to recover buying costs.`,
      weight: 2,
    });
  }
  if (dti > DTI_CAUTION_MIN && dti <= DTI_HARD_LIMIT) {
    score += 1;
    reasons.push({ text: "Debt-to-income is in the caution zone, 36% to 43%.", weight: 1 });
  }
  if (depositPct >= MIN_DEPOSIT_PCT && depositPct < DEPOSIT_10_PCT) {
    score += 1;
    reasons.push({ text: "Deposit is below 10%, expect mortgage insurance and a higher rate.", weight: 1 });
  }
  if (["Uncertain", "Likely to relocate"].includes(inputs.jobStability)) {
    score += 1;
    reasons.push({ text: "Job or location stability is uncertain.", weight: 1 });
  }
  if (inputs.preference === "Flexibility" || inputs.maintenanceOk !== "Yes") {
    score += 1;
    reasons.push({
      text: "You indicated a preference for flexibility, or reluctance to handle maintenance.",
      weight: 1,
    });
  }

  reasons.sort((a, b) => b.weight - a.weight);

  let recommendation;
  if (score <= 1) recommendation = "BUY";
  else if (score <= 4) recommendation = "BORDERLINE";
  else recommendation = "RENT";

  return {
    recommendation,
    primaryReason: reasons[0]?.text ?? "Your financial position comfortably supports buying.",
    bondRepayment,
    dti,
    affordability,
    fivePercentRuleMonthly,
    breakEven,
    maxAffordablePrice: backSolveMaxPrice(inputs.income, inputs.deposit, rate),
    depositNeededFor10Pct: inputs.price * DEPOSIT_10_PCT,
    score,
    reasons,
  };
}

const Calc = {
  REFERENCE_RATE,
  STRESS_MARGIN,
  BOND_TERM_MONTHS,
  APPRECIATION_RATE,
  BOND_REG_PCT,
  SELLING_COST_PCT,
  DTI_HARD_LIMIT,
  DTI_CAUTION_MIN,
  AFFORDABILITY_LIMIT,
  MIN_DEPOSIT_PCT,
  DEPOSIT_10_PCT,
  BREAK_EVEN_HORIZON_YEARS,
  transferDuty,
  creditMargin,
  monthlyBondRepayment,
  amortizationSchedule,
  breakEvenYears,
  fivePercentRuleMonthly,
  backSolveMaxPrice,
  decide,
};

if (typeof module !== "undefined" && module.exports) module.exports = Calc;
if (typeof window !== "undefined") window.Calc = Calc;
