/* Input validation rules. No DOM access — returns messages, applies nothing.
   Number fields reject empty, negative, and non-numeric input inline. */

(function () {
  const NUMBER_RULES = {
    income: { min: 3000, max: 1000000 },
    savings: { min: 0 },
    existingDebt: { min: 0 },
    deposit: { min: 0 },
    price: { min: 100000 },
    rent: { min: 0 },
    monthlyCosts: { min: 0 },
  };

  const REQUIRED_CHOICES = ["credit", "jobStability", "preference", "maintenanceOk"];

  const nf = new Intl.NumberFormat("en-ZA", { maximumFractionDigits: 0 });

  function validateField(name, raw) {
    if (name in NUMBER_RULES) {
      const rule = NUMBER_RULES[name];
      if (raw === "" || raw === null || raw === undefined) {
        return "Enter an amount in Rand.";
      }
      const n = Number(raw);
      if (!Number.isFinite(n)) {
        return "Enter an amount in Rand.";
      }
      if (n < rule.min) {
        return rule.min > 0
          ? `Enter an amount of at least R${nf.format(rule.min)}.`
          : "Enter an amount of R0 or more.";
      }
      if (rule.max !== undefined && n > rule.max) {
        return `Enter an amount no higher than R${nf.format(rule.max)}.`;
      }
      return "";
    }
    if (REQUIRED_CHOICES.includes(name)) {
      return raw ? "" : "Choose an option to continue.";
    }
    return "";
  }

  window.Validate = { validateField, NUMBER_RULES, REQUIRED_CHOICES };
})();
