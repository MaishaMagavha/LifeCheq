/* Renders the results screen from calc.js output. Editorial layout: a tinted
   verdict panel, numbered sections, a two-column ledger with tabular figures,
   and a hairline rent-vs-5%-rule axis chart. */

(function () {
  const OUTCOMES = {
    BUY: {
      word: "Buy",
      kicker: "Your recommendation",
    },
    RENT: {
      word: "Rent",
      kicker: "Your recommendation",
    },
    BORDERLINE: {
      word: "Borderline",
      kicker: "A close call",
    },
  };

  const nf = new Intl.NumberFormat("en-ZA", {
    style: "currency",
    currency: "ZAR",
    maximumFractionDigits: 0,
  });

  function formatRand(value) {
    return nf.format(Math.round(value));
  }

  function formatPct(value) {
    return `${(value * 100).toFixed(1)}%`;
  }

  function ledgerRow(label, sub, value) {
    const row = document.createElement("div");
    row.className = "ledger-row";
    const labelCell = document.createElement("dt");
    const labelText = document.createElement("span");
    labelText.className = "ledger-label";
    labelText.textContent = label;
    const subText = document.createElement("span");
    subText.className = "ledger-sub";
    subText.textContent = sub;
    labelCell.append(labelText, subText);
    const valueCell = document.createElement("dd");
    valueCell.className = "ledger-value";
    valueCell.textContent = value;
    row.append(labelCell, valueCell);
    return row;
  }

  /* Keeps axis marks and labels inside the track on narrow screens. */
  function clampPct(pct) {
    return `clamp(30px, ${pct}%, calc(100% - 30px))`;
  }

  /* Hairline axis with two tick marks: your rent vs the 5% rule benchmark. */
  function renderCompare(result, inputs) {
    const block = document.getElementById("compare");
    const axis = document.getElementById("compareAxis");
    const labels = document.getElementById("compareLabels");
    const fig = document.getElementById("compareFig");

    const rent = inputs.rent;
    const rule = result.fivePercentRuleMonthly;
    fig.textContent = `${formatRand(rent)} vs ${formatRand(rule)}`;

    if (rule <= 0) {
      block.hidden = true;
      return;
    }
    block.hidden = false;

    const max = Math.max(rent, rule);
    const rentPct = (rent / max) * 100;
    const rulePct = (rule / max) * 100;

    axis.replaceChildren();
    labels.replaceChildren();

    const addMark = (pct, isRent, text) => {
      const tick = document.createElement("span");
      tick.className = isRent ? "compare-tick is-rent" : "compare-tick";
      tick.style.left = clampPct(pct);
      const label = document.createElement("span");
      label.className = isRent ? "compare-label is-rent" : "compare-label";
      label.style.left = clampPct(pct);
      label.innerHTML = text;
      axis.append(tick);
      labels.append(label);
    };

    if (Math.abs(rentPct - rulePct) < 15) {
      addMark((rentPct + rulePct) / 2, true, `rent ≈ 5% rule<br>${formatRand(rule)}`);
      return;
    }

    addMark(rentPct, true, `rent<br>${formatRand(rent)}`);
    addMark(rulePct, false, `5% rule<br>${formatRand(rule)}`);
  }

  function renderResult(container, result, inputs) {
    const outcome = OUTCOMES[result.recommendation];
    container.classList.remove("result-buy", "result-rent", "result-borderline");
    container.classList.add(`result-${result.recommendation.toLowerCase()}`);

    document.getElementById("resultTitle").textContent = outcome.word;
    document.getElementById("resultKicker").textContent = outcome.kicker;
    document.getElementById("resultReason").textContent = result.primaryReason;

    const appliedRate =
      Calc.REFERENCE_RATE + Calc.STRESS_MARGIN + Calc.creditMargin(inputs.credit);
    const breakEvenText =
      result.breakEven === null ? "15+ years" : `${result.breakEven} years`;

    document.getElementById("ledger").replaceChildren(
      ledgerRow(
        "Estimated monthly bond repayment",
        `at a stress-tested rate of ${formatPct(appliedRate)}`,
        formatRand(result.bondRepayment)
      ),
      ledgerRow(
        "Debt-to-income ratio",
        "caution line at 36%",
        formatPct(result.dti)
      ),
      ledgerRow(
        "Buying costs break-even",
        `you plan to stay ${inputs.stayYears} years`,
        breakEvenText
      )
    );

    renderCompare(result, inputs);

    const showChange = result.recommendation !== "BUY";
    document.getElementById("changeSection").hidden = !showChange;
    document.getElementById("sectionNumBreakdown").textContent = showChange ? "03" : "02";
    if (showChange) {
      document.getElementById("resultChange").textContent =
        `What would change this: on your income and deposit you could realistically ` +
        `afford a property around ${formatRand(result.maxAffordablePrice)}, and a 10% deposit ` +
        `on the property you're considering would be ${formatRand(result.depositNeededFor10Pct)}.`;
    }

    renderBreakdown(result, inputs, appliedRate);
  }

  function renderBreakdown(result, inputs, appliedRate) {
    const loan = Math.max(0, inputs.price - inputs.deposit);
    const depositPct = inputs.deposit / inputs.price;
    const transferDuty = Calc.transferDuty(inputs.price);
    const bondReg = Calc.BOND_REG_PCT * loan;

    const rows = [
      ledgerRow("Property price", "", formatRand(inputs.price)),
      ledgerRow("Deposit", `${formatPct(depositPct)} of the price`, formatRand(inputs.deposit)),
      ledgerRow("Loan amount", "price minus deposit", formatRand(loan)),
      ledgerRow(
        "Applied rate",
        `${formatPct(Calc.REFERENCE_RATE)} reference + ${formatPct(Calc.STRESS_MARGIN)} stress + credit margin`,
        formatPct(appliedRate)
      ),
      ledgerRow("Transfer duty", "SARS 2026/27 brackets", formatRand(transferDuty)),
      ledgerRow("Bond registration and fees", "estimated at 1% of the loan", formatRand(bondReg)),
      ledgerRow("Upfront buying costs", "transfer duty plus registration", formatRand(transferDuty + bondReg)),
      ledgerRow("Monthly bond repayment", `over ${Calc.BOND_TERM_MONTHS / 12} years`, formatRand(result.bondRepayment)),
      ledgerRow(
        "Debt-to-income",
        `existing debt ${formatRand(inputs.existingDebt)} plus bond on income ${formatRand(inputs.income)}`,
        formatPct(result.dti)
      ),
      ledgerRow("Affordability", "bond repayment against the 30% cap", formatPct(result.affordability)),
      ledgerRow("Break-even horizon", `${formatPct(Calc.APPRECIATION_RATE)} annual growth assumed`, result.breakEven === null ? "15+ years" : `${result.breakEven} years`),
    ];

    if (result.score !== null) {
      rows.push(ledgerRow("Score", "out of a possible 8, the two financial signals weigh 2 each", String(result.score)));
      result.reasons.forEach((reason) => {
        rows.push(ledgerRow(`+${reason.weight}`, "weighted signal", reason.text));
      });
    }

    document.getElementById("breakdownList").replaceChildren(...rows);
  }

  window.Render = { renderResult, formatRand, formatPct };
})();