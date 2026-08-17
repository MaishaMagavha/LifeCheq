# Buy vs. Rent Decision Tool

A shareable, no-install web tool that takes a customer through a short question flow and gives them a financially grounded Buy, Rent, or Borderline recommendation. This document is the full build specification. It covers what gets built, in what order, and why each decision was made.

## Table of Contents

1. [Overview](#1-overview)
2. [Why This Architecture](#2-why-this-architecture)
3. [Tech Stack](#3-tech-stack)
4. [Project Structure](#4-project-structure)
5. [Core Financial Assumptions](#5-core-financial-assumptions)
6. [Question Flow](#6-question-flow)
7. [Decision Logic](#7-decision-logic)
8. [Output and Visual Design](#8-output-and-visual-design)
9. [Security and Data Handling](#9-security-and-data-handling)
10. [UX and Interaction Details](#10-ux-and-interaction-details)
11. [Build Sequence](#11-build-sequence)
12. [Testing Checklist](#12-testing-checklist)
13. [Deployment](#13-deployment)
14. [Disclaimer and Limitations](#14-disclaimer-and-limitations)

---

## 1. Overview

A customer answers 12 questions about their income, savings, debt, deposit, target property, and lifestyle. The tool runs that input through a rule-based financial model and returns one of three outcomes: **Buy**, **Rent**, or **Borderline**, with a plain-language reason and the key numbers behind it.

The tool has to work for someone who has never seen it before, on their own, with zero instructions. That constraint drives most of the decisions below.

## 2. Why This Architecture

**Choice: a static HTML, CSS, and JavaScript site, deployed to Netlify. No backend, no database, no framework.**

Reasoning:

- The entire tool is a linear questionnaire feeding a pure math calculation. Nothing here needs a server. Once the questions are answered, the recommendation is just arithmetic run in the browser.
- No framework is needed because there's no complex or changing state graph to manage. One JavaScript object holding the current answers is enough. A framework like React would add a build step for no functional benefit.
- No backend means no data storage, no session management, and no authentication to build or secure. That single decision resolves most of the security requirements before they're even a question, because there's nothing sensitive sitting on a server to protect.
- A static site is free to host, has no cold start delay, and produces a permanent link the moment it's deployed. That satisfies "shareable with zero install" directly.
- SQL isn't used anywhere in this build. There's no data to persist or query.

## 3. Tech Stack

| Layer | Choice | Why |
|---|---|---|
| Structure | Plain HTML5 | No templating engine needed for a 5-screen wizard |
| Styling | Plain CSS with custom properties | Full control over the visual identity, no utility framework fighting the design direction in Section 8 |
| Logic | Vanilla JavaScript (ES6+) | No reactive framework needed, calculation logic is pure functions |
| Fonts | Self-hosted or Fontsource, Fraunces and Public Sans | See Section 8 |
| Hosting | Netlify | Drag-and-drop or Git-connected deploy, free tier, automatic HTTPS |

## 4. Project Structure

```
buy-vs-rent-tool/
├── index.html
├── css/
│   └── styles.css
├── js/
│   ├── calc.js         # Pure calculation functions. No DOM code. Independently testable.
│   ├── wizard.js        # Step navigation and the answers state object
│   ├── validate.js      # Input validation rules
│   └── render.js         # Renders the results screen from calc.js output
├── tests/
│   └── calc.test.js     # Console-based assertions against calc.js
├── assets/
│   └── fonts/            # Self-hosted Fraunces and Public Sans, if not using a CDN
└── README.md
```

Reasoning for the split: `calc.js` never touches the DOM. That means the financial logic can be tested on its own, before any UI exists, which is exactly what the build sequence in Section 11 relies on. Mixing calculation and rendering in one file makes that impossible to verify cleanly.

## 5. Core Financial Assumptions

These live as named constants at the top of `calc.js`, never hardcoded inline. Rates and thresholds shift over time, and burying them inside formulas makes the tool hard to keep accurate.

```js
const REFERENCE_RATE = 0.105;    // SA prime lending rate, July 2026. Update periodically from SARB.
const STRESS_MARGIN = 0.02;      // +2% stress-test buffer over the reference rate
const BOND_TERM_MONTHS = 240;    // 20-year term, standard SA default
const APPRECIATION_RATE = 0.05;  // Conservative annual property growth assumption
const BOND_REG_PCT = 0.01;       // Bond registration + attorney fees, estimated on loan amount
const SELLING_COST_PCT = 0.075;  // Estimated agent commission on eventual sale
```

Why `REFERENCE_RATE` and not `PRIME_RATE` as the name: the SARB has an open proposal to retire the prime rate convention in favour of pricing loans directly off the policy rate. Naming the constant generically means the code doesn't need restructuring if that convention changes, only the value and its source need updating.

Transfer duty is calculated on the current SARS 2026/27 bracket structure, not a flat percentage:

| Property value | Duty |
|---|---|
| Up to R1,210,000 | 0% |
| R1,210,001 to R1,663,800 | 3% of the amount above R1,210,000 |
| R1,663,801 to R2,329,300 | R13,614 + 6% of the amount above R1,663,800 |
| R2,329,301 to R2,994,800 | R53,544 + 8% of the amount above R2,329,300 |
| R2,994,801 to R13,310,000 | R106,784 + 11% of the amount above R2,994,800 |
| Above R13,310,000 | R1,241,456 + 13% of the amount above R13,310,000 |

## 6. Question Flow

12 questions, grouped into 5 screens. One question per screen was considered and rejected, because it turns a 3-minute task into 12 separate clicks with no natural grouping, which adds friction without adding clarity.

| # | Screen | Question shown to user | Type | Valid range / options | Why it's asked |
|---|---|---|---|---|---|
| 1 | 1 | What is your gross monthly income, before tax, in Rand? | Number | R3,000 to R1,000,000 | Denominator for the debt-to-income and affordability ratios |
| 2 | 1 | After your monthly expenses (excluding rent), how much are you typically able to save? Enter 0 if none. | Number | R0+ | Signals buffer capacity for repayment increases and maintenance costs |
| 3 | 1 | What is the total of your monthly debt repayments (car finance, credit cards, personal loans, store accounts)? Enter 0 if none. | Number | R0+ | Numerator for debt-to-income ratio, combined with the projected bond repayment |
| 4 | 2 | How much do you currently have available as a deposit, in Rand? | Number | R0+ | Sets the loan amount and triggers the deposit adequacy check |
| 5 | 2 | How would you describe your credit health? | Dropdown | Excellent (750+) / Good (660 to 749) / Fair (610 to 659) / Poor or not sure (below 610) | Proxies the rate margin a bank would realistically offer, and approval odds |
| 6 | 3 | What is the approximate price of the property you're considering, or the typical price in your target area? | Number | R100,000+ | Anchors the 5% rule, the break-even calculation, and the bond repayment estimate |
| 7 | 3 | What do you currently pay in rent, or what would you expect to pay for a comparable property, per month? | Number | R0+ | Direct comparison against the 5% rule benchmark, the central rent-vs-buy signal |
| 8 | 3 | Roughly how much would you expect to pay monthly for rates, levies (if applicable), and homeowner's insurance? Not sure? A common estimate is 0.8% to 1.2% of the property value per year, divided by 12. | Number | R0+ | Completes the true monthly cost of ownership alongside the bond repayment |
| 9 | 4 | How many years do you realistically expect to stay in this location? | Slider | 0 to 15, labeled "15+" at the top | Compared directly against the break-even horizon |
| 10 | 4 | How would you rate your job and location stability over the next 3 to 5 years? | Multiple choice | Very stable / Somewhat stable / Uncertain / Likely to relocate | High relocation risk pushes toward renting even when the numbers look fine |
| 11 | 5 | Which matters more to you right now? | Multiple choice (2 options) | "I value the flexibility to move easily" / "I value the stability of owning my own place" | Captures a subjective preference that resolves borderline cases |
| 12 | 5 | Are you comfortable handling property maintenance and unexpected repair costs yourself? | Multiple choice | Yes, comfortable / Prefer not to / Not sure | Ownership carries an unpredictable maintenance burden renting doesn't have |

Validation rule for every number field: reject empty, negative, and non-numeric input inline, before the user can move to the next screen. Full detail in Section 10.

## 7. Decision Logic

The model runs in two stages. Stage 1 checks whether buying is even viable at a bank-approval level. Stage 2, only reached if Stage 1 passes, weighs the financial and lifestyle signals to separate Buy from Borderline from Rent. A two-stage structure was chosen over a single weighted score because a pure score can average out a genuine deal-breaker, like a bank-declining debt-to-income ratio, against a handful of minor positives. That would produce a Buy recommendation the person could never actually get approved for, which defeats the purpose of the tool.

```js
function transferDuty(price) {
  if (price <= 1_210_000) return 0;
  if (price <= 1_663_800) return 0.03 * (price - 1_210_000);
  if (price <= 2_329_300) return 13_614 + 0.06 * (price - 1_663_800);
  if (price <= 2_994_800) return 53_544 + 0.08 * (price - 2_329_300);
  if (price <= 13_310_000) return 106_784 + 0.11 * (price - 2_994_800);
  return 1_241_456 + 0.13 * (price - 13_310_000);
}

function creditMargin(tier) {
  return { Excellent: 0, Good: 0.0025, Fair: 0.01, Poor: 0.02 }[tier];
}

function monthlyBondRepayment(loan, annualRate, termMonths) {
  const r = annualRate / 12;
  const n = termMonths;
  return loan * (r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1);
}

function breakEvenYears(price, loan, annualRate) {
  const upfrontCosts = transferDuty(price) + BOND_REG_PCT * loan;
  const schedule = amortizationSchedule(loan, annualRate, BOND_TERM_MONTHS);

  for (let year = 1; year <= 15; year++) {
    const principalPaid = sum(schedule.principal.slice(0, year * 12));
    const futurePrice = price * Math.pow(1 + APPRECIATION_RATE, year);
    const equity = principalPaid + (futurePrice - price);
    const sellingCosts = SELLING_COST_PCT * futurePrice;
    if (equity >= upfrontCosts + sellingCosts) return year;
  }
  return null; // beyond a 15-year horizon
}

function decide(inputs) {
  const loan = inputs.price - inputs.deposit;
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
  if (dti > 0.43) hardFails.push({ reason: "Debt-to-income exceeds 43%, a bank is unlikely to approve this bond.", weight: 3 });
  if (affordability > 0.30) hardFails.push({ reason: "Projected bond repayment exceeds 30% of income at the stress-test rate.", weight: 3 });
  if (depositPct < 0.05) hardFails.push({ reason: "Deposit is below 5% of the property price, most lenders will decline.", weight: 3 });

  if (hardFails.length > 0) {
    hardFails.sort((a, b) => b.weight - a.weight);
    return { recommendation: "RENT", primaryReason: hardFails[0].reason, bondRepayment, dti, affordability, fivePercentRuleMonthly, breakEven };
  }

  // Stage 2: weighted signal. Reached only when a bond is realistically approvable.
  const reasons = [];
  let score = 0;

  if (inputs.rent < fivePercentRuleMonthly) {
    score += 2;
    reasons.push({ text: "Your rent is below the 5% rule benchmark, renting is currently cheaper.", weight: 2 });
  }
  if (breakEven === null || inputs.stayYears < breakEven) {
    score += 2;
    reasons.push({ text: `You plan to stay ${inputs.stayYears} years, but it takes ${breakEven ?? "15+"} years to recover buying costs.`, weight: 2 });
  }
  if (dti > 0.36 && dti <= 0.43) {
    score += 1;
    reasons.push({ text: "Debt-to-income is in the caution zone, 36% to 43%.", weight: 1 });
  }
  if (depositPct >= 0.05 && depositPct < 0.10) {
    score += 1;
    reasons.push({ text: "Deposit is below 10%, expect mortgage insurance and a higher rate.", weight: 1 });
  }
  if (["Uncertain", "Likely to relocate"].includes(inputs.jobStability)) {
    score += 1;
    reasons.push({ text: "Job or location stability is uncertain.", weight: 1 });
  }
  if (inputs.preference === "Flexibility" || inputs.maintenanceOk !== "Yes") {
    score += 1;
    reasons.push({ text: "You indicated a preference for flexibility, or reluctance to handle maintenance.", weight: 1 });
  }

  reasons.sort((a, b) => b.weight - a.weight);

  let recommendation;
  if (score <= 1) recommendation = "BUY";
  else if (score <= 4) recommendation = "BORDERLINE";
  else recommendation = "RENT";

  return {
    recommendation,
    primaryReason: reasons[0]?.text ?? "Your financial position comfortably supports buying.",
    bondRepayment, dti, affordability, fivePercentRuleMonthly, breakEven,
    maxAffordablePrice: backSolveMaxPrice(inputs.income, inputs.deposit, rate),
    depositNeededFor10Pct: inputs.price * 0.10,
  };
}

function backSolveMaxPrice(income, deposit, annualRate) {
  const maxBondRepayment = 0.30 * income;
  const r = annualRate / 12;
  const n = BOND_TERM_MONTHS;
  const maxLoan = maxBondRepayment * (Math.pow(1 + r, n) - 1) / (r * Math.pow(1 + r, n));
  return maxLoan + deposit;
}
```

Why the score thresholds sit at `<= 1` for Buy and `<= 4` for Borderline, out of a possible 0 to 8: the two primary financial signals (the 5% rule and the break-even horizon) are weighted at 2 points each because they're the frameworks the brief names as central. Everything else is a caution flag worth 1 point. The thresholds are deliberately conservative, meaning the tool leans toward Borderline or Rent rather than a confident Buy when the picture is mixed. That's the right default for a tool giving financial guidance to a non-expert. Overstating confidence in a Buy recommendation is a worse failure mode than being cautious.

## 8. Output and Visual Design

This is the section that determines whether the tool feels like a considered product or a generic demo. The brief's requirement that the output must not look AI-generated is treated as a real constraint here, not a throwaway line, because certain patterns have become so common in AI-assisted builds that they read as an instant tell.

### What to avoid, and why

| Pattern | Why it reads as AI-generated |
|---|---|
| Purple-to-blue or purple-to-pink gradient text and buttons | The single most overused shortcut for "looks modern," seen on nearly every generated landing page |
| Glassmorphism, frosted blur cards | Applied decoratively with no functional reason, a visual trend from generated templates rather than a deliberate choice |
| Centered hero, huge bold headline, subtext, single button, all symmetric | The default output of "make it look nice" with no layout decision actually made |
| Soft drop-shadow white cards, same border radius, repeated everywhere | Signals a component library used untouched, not a designed hierarchy |
| Inter as the only typeface, no pairing | The most common default sans-serif in generated UI, functional but anonymous |
| Icon-in-a-circle above a title above a description, repeated in a 3-column grid | A stock "features section" pattern that has no relevance to a financial questionnaire anyway |
| Exclamation-heavy, emoji-heavy copy ("Let's go! 🎉", "You're all set! ✨") | Reads as generic enthusiasm rather than the tone appropriate for a financial decision |
| Celebratory animation on the result screen (confetti, bounce) | Tonally wrong for a tool telling someone whether to take on a mortgage, and a common generated-app flourish |

### What this tool does instead

**Color.** A warm, paper-toned base rather than stark white, with one restrained accent per outcome, no gradients anywhere.

```css
:root {
  --color-paper: #FAF7F2;
  --color-ink: #1C1B19;
  --color-muted: #6B6560;
  --color-border: #E4DFD6;

  --color-buy: #2F5233;
  --color-buy-bg: #E9F0E7;

  --color-borderline: #C97A3D;
  --color-borderline-bg: #FBEDE1;

  --color-rent: #3A5F73;
  --color-rent-bg: #E8EEF1;
}
```

Rent is deliberately given a neutral slate blue, not red. Renting isn't a failure state, and colour-coding it as a warning would misrepresent the tool's own logic.

**Typography.** A serif with real character for headings, paired with a clean, legible sans for body text and numbers.

```css
:root {
  --font-display: "Fraunces", Georgia, serif;
  --font-body: "Public Sans", -apple-system, BlinkMacSystemFont, sans-serif;
}
```

Fraunces was chosen over the more common Playfair Display because it has an optical sizing axis with genuine personality at large sizes, rather than a generic "elegant serif" look. Public Sans was chosen over Inter specifically because Inter has become the default typeface of generated interfaces. All monetary figures use `font-variant-numeric: tabular-nums` so numbers align in a column, which matters when the results screen shows a comparison of figures.

**Layout.** Left-aligned content, not centered. On desktop, a persistent left rail shows the step counter and a plain-text label of the current screen, main content sits to the right. This asymmetry alone moves the tool away from the generic centered-hero look.

**Cards and structure.** No floating drop-shadow cards. Sections are separated with a 1px hairline border in `--color-border`, flat fill, no shadow. This gives an editorial, almost ledger-like structure, appropriate for a financial tool, rather than a soft SaaS-app feel.

**Numbers on the results screen.** Presented as a simple two-column ledger, label on the left, tabular figure right-aligned, not icon-topped cards in a grid.

**Progress indicator.** A slim horizontal rule that fills as the user advances, with a plain text label ("Step 2 of 5"), not a decorative circular stepper with icons.

**Motion.** A single, restrained transition between steps.

```css
:root {
  --transition-step: 180ms ease-out;
}
```

No bounce, no spring easing, no celebratory animation on the result. The result screen appears with the same 180ms fade used between question steps, nothing more.

**Copy tone.** Sentence case, no exclamation marks, no emoji. Buttons state exactly what they do: "Continue," "Back," "See my result." This matches the same plain, direct language used throughout this document.

### Design tokens, full reference

```css
:root {
  /* Color */
  --color-paper: #FAF7F2;
  --color-ink: #1C1B19;
  --color-muted: #6B6560;
  --color-border: #E4DFD6;
  --color-buy: #2F5233;
  --color-buy-bg: #E9F0E7;
  --color-borderline: #C97A3D;
  --color-borderline-bg: #FBEDE1;
  --color-rent: #3A5F73;
  --color-rent-bg: #E8EEF1;

  /* Type */
  --font-display: "Fraunces", Georgia, serif;
  --font-body: "Public Sans", -apple-system, BlinkMacSystemFont, sans-serif;

  /* Spacing */
  --space-1: 0.5rem;
  --space-2: 1rem;
  --space-3: 1.5rem;
  --space-4: 2.5rem;
  --space-5: 4rem;

  /* Motion */
  --transition-step: 180ms ease-out;
}
```

### Results screen content

1. Recommendation, shown large, in `--font-display`, colour coded per the outcome
2. A 2 to 3 sentence explanation, built directly from `primaryReason`
3. The ledger of key numbers: monthly bond repayment, rent versus the 5% rule benchmark, debt-to-income ratio against the 36% line, break-even horizon against planned years of stay
4. For Rent and Borderline only, a "what would change this" line built from `maxAffordablePrice` and `depositNeededFor10Pct`
5. A fixed disclaimer footer: *"This tool gives a decision-support estimate based on the figures you entered and general financial rules of thumb. It is not financial, tax, or legal advice. Speak to a bond originator or financial advisor before making a purchase decision."*

## 9. Security and Data Handling

**Storage.** None. Every answer lives in a JavaScript object in the browser tab's memory only, in `wizard.js`. Nothing is written to a database, a file, or a log. Closing the tab discards everything. State this on the page itself.

**Sensitivity.** Income, debt, and savings figures never leave the device, because the calculation runs entirely client-side. There's no network request carrying this data, so there's no transmission to intercept. HTTPS on Netlify covers the page load itself, but the real protection is that user data is never sent anywhere in the first place.

**Sharing model.** One public URL. Every visitor loads a fresh, blank instance. There's no shared file or shared session for anyone to see into.

**Session isolation.** Automatic. Each browser tab runs its own independent JavaScript context. Two people using the tool at the same time never touch each other's data, because there's no server-side state connecting them.

**Access control.** No login. Adding one would require a backend to manage accounts, which reintroduces exactly the complexity this architecture was chosen to avoid, for no benefit, since there's no stored data behind that login to protect.

If usage analytics are ever wanted later, use a page-view tool that doesn't capture form values, and disclose it on the page. Don't add anything that logs answers without the user's knowledge.

## 10. UX and Interaction Details

**Flow.** 5 screens as grouped in Section 6. A thin progress bar sits at the top throughout. Next and Back buttons at the bottom. Enter key advances on desktop.

**Validation.** Inline, on blur, not on submit. An empty or non-numeric entry in a number field gets a red border in `--color-borderline` and a one-line message ("Enter an amount in Rand"). No blocking modal. Continue stays disabled until the current screen's fields are valid.

**Session length.** 3 to 4 minutes for a first-time user with no guidance.

**Results screen.** Replaces the form entirely, doesn't appear below it. A "see the full breakdown" toggle can progressively disclose the raw formulas for anyone curious, keeping the default view free of jargon.

**Going back.** Full back navigation through all 5 screens, values pre-filled, live recalculation on any change, no re-entering data.

## 11. Build Sequence

| Step | What gets built | Time | Test before moving on |
|---|---|---|---|
| A | `calc.js` functions, validated in a quick Python or Node script against hand-calculated scenarios | 2 to 3 hrs | 5 to 6 scenarios: a clear Buy, a clear Rent, a DTI boundary at 36% to 43%, a break-even boundary. Confirm by hand |
| B | Confirm `calc.js` in its final JS form, no DOM code | 1 to 2 hrs | Re-run the same scenarios via console asserts in `tests/calc.test.js`, confirm identical output to Step A |
| C | `index.html` and `wizard.js`, working Next and Back, state object populated, unstyled | 3 to 4 hrs | Click through with dummy values, confirm the state object logs correctly at each step |
| D | Wire `calc.js` into the final screen via `render.js`, raw unstyled results | 1 to 2 hrs | Re-run the Step A scenarios end to end through the actual UI, confirm no drift from the pure logic |
| E | Apply `styles.css` per Section 8 | 4 to 6 hrs | Full click-through on desktop and mobile viewport widths, check nothing breaks or overflows |
| F | Validation and edge cases in `validate.js` | 2 hrs | Try to break it: blank submits, negative numbers, unrealistic values |
| G | Deploy to Netlify | 30 min to 1 hr | Open the link in a private browser window and on a phone, complete the full flow as a stranger would |
| H | Hand the link to 2 or 3 people unfamiliar with the project, watch them use it without guidance | 1 hr | Note anywhere they hesitate or misread a question, fix copy before calling it done |

Total: roughly 1.5 to 2 focused work days.

## 12. Testing Checklist

- [ ] All 6 hand-calculated scenarios from Step A pass in `calc.js`
- [ ] `calc.js` output is identical whether called directly or through the UI
- [ ] Every number field rejects empty, negative, and non-numeric input
- [ ] Back navigation preserves all previously entered answers
- [ ] Changing an earlier answer and returning to the results screen recalculates correctly
- [ ] Full flow completes on a phone-sized viewport without horizontal scroll
- [ ] Full flow completes with only a mouse, and separately with only a keyboard
- [ ] Rent outcome is never shown in red or any warning colour
- [ ] Disclaimer is visible on every results screen, no exceptions
- [ ] No network requests fire that contain any answered value, checked in the browser's network tab

## 13. Deployment

1. Push the project folder to a GitHub repository, or keep it local for a drag-and-drop deploy
2. In Netlify, either connect the GitHub repo for continuous deployment, or drag the project folder directly onto the Netlify dashboard
3. No build command is needed, this is a static site, set the publish directory to the project root
4. Netlify issues a free HTTPS URL immediately, this is the link to share
5. Optional: attach a custom domain if one is available

## 14. Disclaimer and Limitations

This tool gives a decision-support estimate, not financial advice. The interest rate, appreciation rate, and cost estimates in Section 5 are defaults and will drift out of date. They should be reviewed and updated periodically, particularly `REFERENCE_RATE` after any SARB rate decision. The break-even calculation assumes a simplified selling-cost estimate and doesn't account for capital gains tax, which a real transaction would need to factor in. None of this replaces advice from a bond originator or financial advisor, which is why the disclaimer stays fixed on every results screen.
