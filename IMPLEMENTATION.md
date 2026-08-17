# Implementation ReadMe — Buy vs. Rent Decision Tool

This document describes how the tool was actually built: what each file does,
how the maths work, why the model is structured the way it is, what was
audited, and the known gaps and limitations a maintainer should be aware of.
The companion `README.md` is the original build specification; this document
records the implementation against it.

---

## 1. What was built

A static, no-install web tool at the project root. A visitor answers 12
questions across 5 screens, and the tool returns a **Buy**, **Rent**, or
**Borderline** recommendation with a plain-language reason and a ledger of the
key numbers. All calculation runs in the browser; no data is stored, logged,
or transmitted.

## 2. Architecture and why

```
├── index.html        # 5 screens + results screen, no templating
├── css/styles.css    # Design tokens, editorial layout, [hidden] overrides
├── js/
│   ├── calc.js       # Pure financial model. Zero DOM access.
│   ├── validate.js   # Input validation rules, returns messages only
│   ├── render.js     # Results screen DOM, formatters, ledger, axis chart
│   └── wizard.js     # Step navigation, state object, gating, events
├── tests/
│   ├── calc.test.js    # Hand-verified scenarios against calc.js
│   ├── wizard.test.js  # End-to-end flow through jsdom
│   ├── audit.test.js   # 30k+ property/boundary/fuzz checks
│   └── fixtures/scenarios.json  # Emitted by an independent Python model
└── assets/fonts/     # Self-hosted Fraunces + Public Sans (woff2)
```

The single most important structural decision is the split between `calc.js`
(the model) and everything else. `calc.js` never touches the DOM, so the
financial logic is testable in Node before any UI exists, and the same file is
used verbatim in the browser. `render.js` and `wizard.js` only present
`Calc.decide(...)` output; they can't silently change the maths because they
never recompute it (the one exception, the applied-rate string in
`render.js:112`, rebuilds the rate from the same public constants, and is
covered by tests).

A two-stage model (Section 4) was chosen over a single weighted score because
a pure score can average out a genuine deal-breaker — a bank-declining
debt-to-income ratio — against minor positives. Stage 1 gates short-circuit
before any scoring happens.

## 3. The maths, in detail

### 3.1 Constants (calc.js:7–20)

| Constant | Value | Source / rationale |
|---|---|---|
| `REFERENCE_RATE` | 10.5% | SA policy lending rate, July 2026. The name deliberately avoids "prime" because SARB has proposed retiring the prime convention; only the value needs updating, not the code. |
| `STRESS_MARGIN` | +2% | Banks stress-test bonds at prime + 2% — the repayment used for approval decisions is the stress-tested one, not the current one. |
| `BOND_TERM_MONTHS` | 240 | Standard 20-year SA bond term. |
| `APPRECIATION_RATE` | 5% | Conservative long-run SA property growth assumption. |
| `BOND_REG_PCT` | 1% of loan | Bond registration + attorney fees, the standard estimate. |
| `SELLING_COST_PCT` | 7.5% | Typical agent commission on eventual sale. |

All rates live here, never inline, so a SARB rate decision or SARS budget is a
one-line edit (Section 8).

### 3.2 Transfer duty (calc.js:23–30)

SARS 2026/27 progressive brackets, implemented as a cumulative-bracket table.
Every seam was verified to be continuous (no jump or drop at a boundary):

- `R1,210,000 → R0` (exemption threshold)
- `R1,663,800 → R13,614` (= 3% × 453,800 carried forward)
- `R2,329,300 → R53,544` (= 13,614 + 6% × 665,500)
- `R2,994,800 → R106,784` (= 53,544 + 8% × 665,500)
- `R13,310,000 → R1,241,456` (= 106,784 + 11% × 10,315,200)
- Above that: +13% of the excess

The 2026/27 figures match the published 2025/26 structure as announced; the
brackets should be re-verified against the SARS schedule at each annual budget
(see Section 9).

### 3.3 Bond repayment (calc.js:37–43)

Standard amortisation closed form, `r = annualRate/12`:

```
payment = loan · r·(1+r)^n / ((1+r)^n − 1)
```

Guarded for `loan ≤ 0` (returns 0) and `rate ≤ 0` (returns `loan/n`, a
defensive path that can only matter if a constant is misconfigured). Verified
by hand: R1,000,000 at 12.5% over 240 months → R11,361.41 (matches both the
JS and the independent Python implementation).

### 3.4 The 5% rule (calc.js:80–82)

Monthly benchmark = `price × 5% ÷ 12`. A property yielding less than 5% of its
value per year in rent is, by the classic rule, cheaper to rent than buy. This
is the tool's central rent-vs-buy signal, per the brief.

### 3.5 Break-even horizon (calc.js:65–77)

The number of years until the buyer has clawed back all upfront costs:

```
upfrontCosts  = transferDuty(price) + 1% × loan
equity(y)     = principal paid in first y years
              + price·(1.05^y − price)        ← nominal appreciation
costs(y)      = upfrontCosts + 7.5% · price·1.05^y   ← selling costs
```

Return the first year where `equity ≥ costs`, or `null` beyond 15 years.

This is exactly the buyer's net position at sale:

```
sale proceeds − remaining loan − deposit − upfront costs
= [price·1.05^y − 7.5%·price·1.05^y − (loan − principalPaid)] − deposit − upfront
= principalPaid + (price·1.05^y − price) − 7.5%·price·1.05^y − upfront
```

so the break-even test is algebraically identical to "when does the buyer
break even on the whole transaction." The amortisation schedule is built
month-by-month with a `Math.min(payment − interest, balance)` clamp so the
principal stream never overshoots the loan (the audit verifies principal sums
to the loan exactly for loans up to R50m and rates up to 50%).

### 3.6 Debt-to-income and affordability

```
dti           = (existingDebt + stressTestedBondRepayment) / grossIncome
affordability = stressTestedBondRepayment / grossIncome
```

Using the stress-tested rate (12.5%–14.5% depending on credit) for both is
intentionally conservative and matches how banks actually assess applications.

### 3.7 Back-solved max price (calc.js:85–93)

The exact inverse of the bond formula: the loan that produces a repayment of
exactly 30% of income, plus the deposit:

```
maxLoan = 0.30·income · (1 − (1+r)^−n) / r
```

Verified round-trip: R60,000 income at 12.5% → R1,884,311, and a bond on
R1,584,311 produces a repayment of exactly R18,000.

## 4. The decision model (calc.js:98–205)

### Stage 1 — hard gates (any one fails → RENT)

1. `dti > 43%` — bank approval ceiling.
2. `affordability > 30%` — repayment cap, also evaluated at the stress rate.
3. `deposit < 5%` of price — below this most lenders decline (mortgage
   insurance becomes uneconomic).

All three are weighted 3. A hard fail short-circuits scoring and returns
`score: null`, `reasons: []`, so the UI can't display a misleading score. The
boundary tests pin the exact semantics: 43.00% passes, 43.00% + a rand fails;
30.00% passes, + a rand fails; 5.00% deposit passes, R1 under fails.

### Stage 2 — weighted signals (0–8 points)

| Signal | Points | Why |
|---|---|---|
| Rent below the 5% rule benchmark | 2 | The brief's central financial comparison |
| Stay shorter than break-even (or break-even beyond 15y) | 2 | The second named framework |
| DTI in the 36–43% caution band | 1 | Approvable, but tight |
| Deposit in the 5–10% band | 1 | Mortgage insurance / worse rate |
| Job or location stability uncertain | 1 | Relocation risk |
| Preference for flexibility, or maintenance reluctance | 1 | Lifestyle fit |

Thresholds: `score ≤ 1 → BUY`, `≤ 4 → BORDERLINE`, else `RENT`. The two
financial signals outweigh the four caution flags, and the thresholds are
deliberately conservative — overstating confidence in a Buy is the worse
failure mode for a tool giving non-experts financial guidance.

## 5. Input handling and validation (validate.js, wizard.js)

- Every number field rejects empty, non-numeric, `NaN`, `Infinity`, and
  negative input, inline on blur (validate.js:19–43), and Continue stays
  disabled until the current screen is valid (wizard.js:42–66).
- Ranges: income R3,000–R1,000,000; price ≥ R100,000; everything else ≥ R0.
- The state object (wizard.js:25) is one plain in-memory object; closing the
  tab discards it. No storage, no network, no logs.
- Full back-navigation pre-fills every field, and the result is recomputed
  from scratch on every final advance — changing an early answer and returning
  to the results can never serve a stale calculation.
- Enter key advances (when valid) for keyboard-only users; every flow step is
  exercised in tests/wizard.test.js.

## 6. Rendering (render.js)

- A ledger (label / tabular figure) rather than icon cards; en-ZA currency
  formatting with `Intl.NumberFormat` (R-prefix, non-breaking-space grouping,
  rounded to the nearest rand).
- The applied rate shown on screen is rebuilt from the same constants used by
  `decide`, so the displayed "12.75%" always matches the rate the maths used.
- Rent vs. 5%-rule axis chart; ticks collapse to a single "≈" mark when the
  two figures are within 15 points of each other.
- The "What would change this" section (max affordable price + 10% deposit
  figure) appears for Rent and Borderline only.
- The disclaimer is a fixed footer of the results screen, always present.

## 7. Audit results

`npm test` runs three suites, all green (0 failures). The heavyweight audit
suite alone reports **30,072 passed checks**:

- **calc.test.js** — hand-verified scenarios (clear Buy, DTI hard-fail,
  deposit hard-fail, DTI-caution Borderline, break-even-miss Borderline,
  weighted Rent), every transfer-duty seam, bond repayments, score boundaries.
- **wizard.test.js** — full UI flows through jsdom: validation gating, back
  navigation, prefill, Enter-key and keyboard-only flows, result rendering,
  hard-fail rendering.
- **audit.test.js** — the heavyweight suite:
  - **609 scenarios** cross-checked against `tests/fixtures/scenarios.json`,
    which was emitted by an independent Python implementation
    (`verify_math.py`) written from the spec text only, not from the JS.
  - Exact boundary constructions: DTI 43%, affordability 30%, DTI 36%,
    deposit 5%/10%, rent-at-benchmark, stay-at-break-even — each verified
    on both sides of the line.
  - All 0–8 score levels, reason ordering, and sorting.
  - 2,000 seeded fuzz scenarios (deterministic LCG): finite outputs, no `-0`,
    score/recommendation recomputed independently, no NaN, determinism.
  - Amortisation invariants (principal sums to loan, ≤240 terms), break-even
    structural consistency (`equity(be−1) < costs(be−1) ≤ equity(be)`), duty
    monotonicity with slope ≤ 13%, a validation battery, and formatter output.

Beyond the suite, the following were checked by hand during this review:

| Case | Result |
|---|---|
| Minimum price (R100,000), zero deposit, R3,000 income | RENT, all figures finite |
| R100,000,000 price (no max cap on price) | RENT, no NaN/Infinity |
| Deposit greater than price | BUY, loan clamped to 0 |
| Rent of R0 (living rent-free) | BORDERLINE — see Section 9 |
| Break-even vs. fully-paid loan | equity saturates at loan amount, correct |

## 8. Keeping the model accurate

Single places to change when the world moves:

- **SARB rate decision** → `REFERENCE_RATE` (calc.js:7)
- **SARS annual budget** → `transferDuty` brackets (calc.js:23–30)
- **Appreciation / cost assumptions** → `APPRECIATION_RATE`,
  `BOND_REG_PCT`, `SELLING_COST_PCT` (calc.js:10–12)
- **Bank thresholds** → `DTI_HARD_LIMIT`, `AFFORDABILITY_LIMIT`,
  `MIN_DEPOSIT_PCT` (calc.js:15–18)

After any change, re-run `npm test`; the boundary and cross-implementation
suites will flag any seam or threshold drift.

## 9. Known gaps and limitations

These are deliberate or residual and documented so they don't surprise a
deploy:

1. **`savings` and `monthlyCosts` are collected but not used in the model.**
   Both questions were in the spec (savings as a buffer signal; monthly
   costs to complete the true cost of ownership), but `decide()` never reads
   them — the 5% rule and the stress-tested repayment stand in for both.
   Nothing is skewed by this: unused inputs cannot shift a result. It is a
   spec-vs-implementation gap, and the fix (weighting or displaying
   `monthlyCosts` in the breakdown) is a model decision, not a bug fix.
2. **Rent of R0 triggers the "rent below the 5% rule" signal.** The rule is
   interpreted literally — if you pay nothing in rent, renting is cheaper —
   which leans the score toward Borderline/Rent for someone living rent-free.
   Arguably undesirable for a homeowner-to-be living with family; the fix
   would be excluding `rent ≤ 0` from the signal.
3. **Break-even ignores capital gains tax, repairs, and the rent-vs-own cost
   difference over time.** It answers one narrow question ("when do buying
   costs get recovered?") exactly, as specified, but it is not a full
   net-worth simulation.
4. **`creditMargin` treats any unknown tier as Poor (14.5% applied rate).**
   Safe default; only reachable through direct API misuse since the UI's
   dropdown constrains the value.
5. **Deposit < 5% is a hard fail.** SA lenders do sometimes offer 100% bonds
   with insurance; this is a documented conservative model choice, not an
   error.
6. **Rate drift.** `REFERENCE_RATE`, appreciation, and cost percentages are
   July-2026 values. The README's disclaimer on the results screen covers
   this; the constants must be reviewed periodically (Section 8).
7. **The 2026/27 transfer-duty brackets match the announced 2025/26
   structure.** Verify against the gazetted SARS schedule at each budget
   before relying on them in production.

## 10. Running and deploying

- **Test:** `npm test` (node ≥ 18, jsdom dev dependency installed).
- **Local:** serve the project root (`python3 -m http.server` or `npx
  serve`); no build step exists.
- **Deploy:** drag the folder onto Netlify, or connect the GitHub repo —
  publish directory is the project root, no build command. Netlify issues
  HTTPS immediately. There is nothing else to configure: no env vars, no
  backend, no analytics.
