/* Step navigation and the answers state object. One plain object holds every
   answer; nothing is written anywhere else. Closing the tab discards it all. */

(function () {
  const form = document.getElementById("wizard");
  const resultsEl = document.getElementById("results");
  const nextBtn = document.getElementById("nextBtn");
  const backBtn = document.getElementById("backBtn");
  const progressFill = document.getElementById("progressFill");
  const progressLabel = document.getElementById("progressLabel");
  const railStep = document.getElementById("railStep");
  const railLabel = document.getElementById("railLabel");
  const stayYearsValue = document.getElementById("stayYearsValue");
  const steps = Array.from(form.querySelectorAll(".step"));

  const TOTAL = steps.length;
  const STEP_LABELS = [
    "Income and debt",
    "Deposit and credit",
    "The property",
    "Staying power",
    "Your priorities",
  ];

  const state = {};
  let currentStep = 0;

  function sliderLabel(value) {
    return value >= 15 ? "15+ years" : value === 1 ? "1 year" : `${value} years`;
  }

  function setFieldError(name, message) {
    const input = form.elements[name];
    const error = document.getElementById(`error-${name}`);
    if (input) input.classList.toggle("is-invalid", Boolean(message));
    if (error) error.textContent = message || "";
  }

  /* Checks the current screen's fields and enables Continue only when valid.
     When showErrors is true, writes messages to the DOM; otherwise it stays
     silent so errors appear on blur and on Continue, not while typing. */
  function assessScreen(stepIndex, showErrors) {
    const step = steps[stepIndex];
    let valid = true;

    step.querySelectorAll("input[name], select[name]").forEach((el) => {
      const message = Validate.validateField(el.name, el.value);
      if (message) valid = false;
      if (showErrors) setFieldError(el.name, message);
    });

    step.querySelectorAll(".choice[data-group]").forEach((btn) => {
      const group = btn.dataset.group;
      if (!state[group]) valid = false;
    });
    if (showErrors) {
      step.querySelectorAll(".choice[data-group]").forEach((btn) => {
        const group = btn.dataset.group;
        const error = document.getElementById(`error-${group}`);
        if (error) error.textContent = state[group] ? "" : "Choose an option to continue.";
      });
    }

    nextBtn.disabled = !valid;
    return valid;
  }

  function saveStep(stepIndex) {
    const step = steps[stepIndex];
    step.querySelectorAll("input[name], select[name]").forEach((el) => {
      if (el.type === "range") {
        state[el.name] = Number(el.value);
      } else if (el.tagName === "SELECT") {
        state[el.name] = el.value || null;
      } else {
        state[el.name] = el.value === "" ? null : Number(el.value);
      }
    });
    step.querySelectorAll(".choice[data-group]").forEach((btn) => {
      if (btn.getAttribute("aria-pressed") === "true") {
        state[btn.dataset.group] = btn.dataset.value;
      }
    });
  }

  function fillStep(stepIndex) {
    const step = steps[stepIndex];
    step.querySelectorAll("input[name], select[name]").forEach((el) => {
      const value = state[el.name];
      if (value === undefined || value === null) return;
      el.value = value;
    });
    step.querySelectorAll(".choice[data-group]").forEach((btn) => {
      const pressed = state[btn.dataset.group] === btn.dataset.value;
      btn.setAttribute("aria-pressed", String(pressed));
      btn.classList.toggle("is-selected", pressed);
    });
    if (stayYearsValue) {
      const slider = form.elements.stayYears;
      if (slider) stayYearsValue.textContent = sliderLabel(Number(slider.value));
    }
  }

  function showStep(stepIndex) {
    steps.forEach((step, i) => {
      step.hidden = i !== stepIndex;
    });
    currentStep = stepIndex;
    backBtn.hidden = stepIndex === 0;
    nextBtn.textContent = stepIndex === TOTAL - 1 ? "See my result" : "Continue";
    progressFill.style.width = `${(stepIndex / (TOTAL - 1)) * 100}%`;
    progressLabel.textContent = `Step ${stepIndex + 1} of ${TOTAL}`;
    railStep.textContent = `Step ${stepIndex + 1}`;
    railLabel.textContent = STEP_LABELS[stepIndex];
    fillStep(stepIndex);
    assessScreen(stepIndex, false);
    window.scrollTo({ top: 0 });
  }

  function advance() {
    saveStep(currentStep);
    if (!assessScreen(currentStep, true)) return;
    if (currentStep === TOTAL - 1) {
      const result = Calc.decide(state);
      form.hidden = true;
      resultsEl.hidden = false;
      Render.renderResult(resultsEl, result, state);
      window.scrollTo({ top: 0 });
    } else {
      showStep(currentStep + 1);
    }
  }

  nextBtn.addEventListener("click", advance);
  backBtn.addEventListener("click", () => {
    if (currentStep > 0) showStep(currentStep - 1);
  });

  form.addEventListener("submit", (event) => event.preventDefault());
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    if (event.target && event.target.tagName === "BUTTON") return;
    if (nextBtn.disabled) return;
    event.preventDefault();
    advance();
  });

  form.addEventListener("input", (event) => {
    if (event.target.name === "stayYears") {
      stayYearsValue.textContent = sliderLabel(Number(event.target.value));
    }
    assessScreen(currentStep, false);
  });

  form.addEventListener("blur", (event) => {
    if (event.target.matches("input[name], select[name]")) {
      const message = Validate.validateField(event.target.name, event.target.value);
      setFieldError(event.target.name, message);
      assessScreen(currentStep, false);
    }
  }, true);

  form.querySelectorAll(".choice").forEach((btn) => {
    btn.addEventListener("click", () => {
      const group = btn.dataset.group;
      form.querySelectorAll(`.choice[data-group="${group}"]`).forEach((b) => {
        b.setAttribute("aria-pressed", "false");
        b.classList.remove("is-selected");
      });
      btn.setAttribute("aria-pressed", "true");
      btn.classList.add("is-selected");
      state[group] = btn.dataset.value;
      setFieldError(group, "");
      assessScreen(currentStep, false);
    });
  });

  document.getElementById("startOverBtn").addEventListener("click", () => {
    window.location.reload();
  });

  showStep(0);
})();
