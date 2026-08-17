/* End-to-end wizard checks driven through jsdom: validation gating, back
   navigation, prefill, Enter-key and keyboard-only flows, and result-screen
   rendering. Requires jsdom as a dev dependency:
     npm install --no-save jsdom
     node tests/wizard.test.js */

const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");

const ROOT = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");

function boot() {
  const dom = new JSDOM(html, { url: "https://example.test/", runScripts: "outside-only", pretendToBeVisual: true });
  const { window } = dom;
  window.scrollTo = () => {};
  window.location.reload = () => {};
  for (const f of ["js/calc.js", "js/validate.js", "js/render.js", "js/wizard.js"]) {
    window.eval(fs.readFileSync(path.join(ROOT, f), "utf8"));
  }
  const document = window.document;
  return {
    window, document,
    $: (sel) => document.querySelector(sel),
    click: (el) => el.dispatchEvent(new window.MouseEvent("click", { bubbles: true })),
    setNumber(name, value) {
      const el = document.getElementById(name);
      el.value = String(value);
      el.dispatchEvent(new window.Event("input", { bubbles: true }));
      el.dispatchEvent(new window.FocusEvent("blur", { bubbles: true }));
    },
    choose(group, value) {
      this.click(document.querySelector(`.choice[data-group="${group}"][data-value="${value}"]`));
    },
    keydown() {
      document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    },
    digits(text) { return text.replace(/[^0-9]/g, ""); },
  };
}

let passed = 0;
let failed = 0;
function check(name, actual, expected) {
  const ok = actual === expected;
  console.log((ok ? "  ok  " : "FAIL  ") + name + (ok ? "" : ` — expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`));
  ok ? passed++ : failed++;
}
function checkTrue(name, cond) { check(name, Boolean(cond), true); }

// Scenario A through the full UI: clear Buy
const t = boot();
const $ = t.$;
const click = t.click;
const stepVisible = (n) => !$(`.step[data-step='${n}']`).hidden;

checkTrue("starts on step 1", stepVisible(1));
checkTrue("step 2 hidden initially", !stepVisible(2));
check("continue disabled initially", $("#nextBtn").disabled, true);
checkTrue("back hidden on step 1", $("#backBtn").hidden);

click($("#nextBtn"));
checkTrue("still on step 1 after empty continue", stepVisible(1));
checkTrue("empty income error shown", $("#error-income").textContent.length > 0);

t.setNumber("income", -100);
checkTrue("negative income rejected", $("#income").classList.contains("is-invalid"));
t.setNumber("income", 2000000);
checkTrue("over-range income rejected", $("#income").classList.contains("is-invalid"));
t.setNumber("income", 60000);
t.setNumber("savings", 15000);
t.setNumber("existingDebt", 3000);
check("continue enabled after valid step 1", $("#nextBtn").disabled, false);

click($("#nextBtn"));
checkTrue("advanced to step 2", stepVisible(2));
check("progress label", $("#progressLabel").textContent, "Step 2 of 5");
check("rail label", $("#railLabel").textContent, "Deposit and credit");

click($("#nextBtn"));
checkTrue("blocked on step 2 without answers", !stepVisible(3));
checkTrue("credit error shown", $("#error-credit").textContent.length > 0);

t.setNumber("deposit", 300000);
$("#credit").value = "Excellent";
$("#credit").dispatchEvent(new t.window.Event("input", { bubbles: true }));
$("#credit").dispatchEvent(new t.window.FocusEvent("blur", { bubbles: true }));
click($("#nextBtn"));
checkTrue("advanced to step 3", stepVisible(3));

t.setNumber("price", 1500000);
t.setNumber("rent", 14000);
t.setNumber("monthlyCosts", 1800);
click($("#nextBtn"));
checkTrue("advanced to step 4", stepVisible(4));

check("slider default 5", $("#stayYears").value, "5");
check("slider label", $("#stayYearsValue").textContent, "5 years");
click($("#nextBtn"));
checkTrue("blocked on step 4 without choice", !stepVisible(5));
checkTrue("stability error shown", $("#error-jobStability").textContent.length > 0);

t.choose("jobStability", "Very stable");
check("stability error cleared", $("#error-jobStability").textContent, "");
$("#stayYears").value = "10";
$("#stayYears").dispatchEvent(new t.window.Event("input", { bubbles: true }));
check("slider label updates", $("#stayYearsValue").textContent, "10 years");
click($("#nextBtn"));
checkTrue("advanced to step 5", stepVisible(5));
check("next button is 'See my result'", $("#nextBtn").textContent, "See my result");

click($("#backBtn"));
checkTrue("back to step 4", stepVisible(4));
check("slider preserved", $("#stayYears").value, "10");
checkTrue("choice preserved", t.document.querySelector('.choice[data-group="jobStability"][data-value="Very stable"]').getAttribute("aria-pressed") === "true");
click($("#backBtn"));
check("step 3 price preserved", $("#price").value, "1500000");
click($("#nextBtn"));
click($("#nextBtn"));

t.choose("preference", "Stability");
t.choose("maintenanceOk", "Yes");
click($("#nextBtn"));

checkTrue("form hidden after result", $("#wizard").hidden);
checkTrue("results shown", !$("#results").hidden);
check("recommendation is Buy", $("#resultTitle").textContent, "Buy");
check("results class", $("#results").className, "result-buy");
check("ledger has 3 rows", t.document.querySelectorAll("#ledger .ledger-row").length, 3);
checkTrue("disclaimer visible", $("#results .disclaimer").textContent.includes("not financial, tax, or legal advice"));
checkTrue("change section hidden for Buy", $("#changeSection").hidden);
check("breakdown numbered 02 for Buy", $("#sectionNumBreakdown").textContent, "02");
check("ledger bond figure", t.digits($("#ledger .ledger-value").textContent), "13634");
check("break-even figure", t.document.querySelectorAll("#ledger .ledger-value")[2].textContent, "2 years");
checkTrue("compare chart visible for Buy", !$("#compare").hidden);
check("compare has two ticks", t.document.querySelectorAll("#compareAxis .compare-tick").length, 2);
check("compare labels", t.document.querySelectorAll("#compareLabels .compare-label").length, 2);
checkTrue("compare fig shows both figures", $("#compareFig").textContent.includes("vs"));
checkTrue("verdict panel exists", !!$(".verdict") && !!$(".verdict #resultTitle"));
check("breakdown rows for Buy", t.document.querySelectorAll("#breakdownList .ledger-row").length, 12);
check("score row in breakdown", (function () {
  const rows = [...t.document.querySelectorAll("#breakdownList .ledger-row")];
  const score = rows.find((r) => r.querySelector(".ledger-label")?.textContent === "Score");
  return score ? score.querySelector(".ledger-value").textContent : "missing";
})(), "0");

// Scenario F through the UI: Rent with 'what would change' line
const t2 = boot();
t2.setNumber("income", 70000); t2.setNumber("savings", 12000); t2.setNumber("existingDebt", 0);
t2.click(t2.$("#nextBtn"));
t2.setNumber("deposit", 300000); t2.$("#credit").value = "Good";
t2.$("#credit").dispatchEvent(new t2.window.Event("input", { bubbles: true }));
t2.$("#credit").dispatchEvent(new t2.window.FocusEvent("blur", { bubbles: true }));
t2.click(t2.$("#nextBtn"));
t2.setNumber("price", 2000000); t2.setNumber("rent", 7500); t2.setNumber("monthlyCosts", 1800);
t2.click(t2.$("#nextBtn"));
t2.$("#stayYears").value = "1";
t2.$("#stayYears").dispatchEvent(new t2.window.Event("input", { bubbles: true }));
t2.choose("jobStability", "Likely to relocate");
t2.click(t2.$("#nextBtn"));
t2.choose("preference", "Flexibility"); t2.choose("maintenanceOk", "Not sure");
t2.click(t2.$("#nextBtn"));

check("scenario F recommendation", t2.$("#resultTitle").textContent, "Rent");
check("scenario F class", t2.$("#results").className, "result-rent");
checkTrue("change section visible for Rent", !t2.$("#changeSection").hidden);
check("breakdown numbered 03 for Rent", t2.$("#sectionNumBreakdown").textContent, "03");
checkTrue("what-would-change visible", !t2.$("#resultChange").hidden);
checkTrue("change line mentions affordable property", t2.$("#resultChange").textContent.includes("afford a property around R"));
checkTrue("compare chart visible for Rent", !t2.$("#compare").hidden);
check("near-equal rent and rule merge to one mark", t2.document.querySelectorAll("#compareAxis .compare-tick").length, 1);
checkTrue("merged label says approx", t2.$("#compareLabels .compare-label").textContent.includes("≈"));
check("breakdown score row", (function () {
  const rows = [...t2.document.querySelectorAll("#breakdownList .ledger-row")];
  const score = rows.find((r) => r.querySelector(".ledger-label")?.textContent === "Score");
  return score ? score.querySelector(".ledger-value").textContent : "missing";
})(), "6");
check("breakdown rows for Rent", t2.document.querySelectorAll("#breakdownList .ledger-row").length, 16);

// Scenario C through the UI: hard-fail Rent (deposit below 5%)
const t5 = boot();
t5.setNumber("income", 80000); t5.setNumber("savings", 10000); t5.setNumber("existingDebt", 0);
t5.keydown();
t5.setNumber("deposit", 30000);
t5.$("#credit").value = "Excellent";
t5.$("#credit").dispatchEvent(new t5.window.Event("input", { bubbles: true }));
t5.$("#credit").dispatchEvent(new t5.window.FocusEvent("blur", { bubbles: true }));
t5.keydown();
t5.setNumber("price", 1500000); t5.setNumber("rent", 15000); t5.setNumber("monthlyCosts", 1800);
t5.keydown();
t5.choose("jobStability", "Very stable");
t5.keydown();
t5.choose("preference", "Stability"); t5.choose("maintenanceOk", "Yes");
t5.keydown();

check("hard-fail recommendation is Rent", t5.$("#resultTitle").textContent, "Rent");
checkTrue("hard-fail reason names the deposit gate", t5.$("#resultReason").textContent.includes("5% of the property price"));
checkTrue("change section shown for hard fail", !t5.$("#changeSection").hidden);
checkTrue("change line renders a real figure", t5.digits(t5.$("#resultChange").textContent).includes("150000"));
check("no score row for hard fail", (function () {
  const rows = [...t5.document.querySelectorAll("#breakdownList .ledger-row")];
  return rows.some((r) => r.querySelector(".ledger-label")?.textContent === "Score");
})(), false);

// Enter key advances when valid, not when invalid
const t3 = boot();
t3.setNumber("income", 60000); t3.setNumber("savings", 0); t3.setNumber("existingDebt", 0);
t3.keydown();
checkTrue("enter advances to step 2", !t3.$(".step[data-step='2']").hidden);
t3.keydown();
checkTrue("enter does not advance on invalid step 2", t3.$(".step[data-step='2']").hidden === false);
t3.setNumber("deposit", 200000);
t3.$("#credit").value = "Good";
t3.$("#credit").dispatchEvent(new t3.window.Event("input", { bubbles: true }));
t3.$("#credit").dispatchEvent(new t3.window.FocusEvent("blur", { bubbles: true }));
t3.keydown();
checkTrue("enter advances to step 3 once valid", !t3.$(".step[data-step='3']").hidden);

// Full keyboard-only flow to results (no mouse clicks)
const t4 = boot();
t4.setNumber("income", 80000); t4.setNumber("savings", 20000); t4.setNumber("existingDebt", 0);
t4.keydown();
t4.setNumber("deposit", 400000);
t4.$("#credit").value = "Excellent";
t4.$("#credit").dispatchEvent(new t4.window.Event("input", { bubbles: true }));
t4.$("#credit").dispatchEvent(new t4.window.FocusEvent("blur", { bubbles: true }));
t4.keydown();
t4.setNumber("price", 1800000); t4.setNumber("rent", 12000); t4.setNumber("monthlyCosts", 1500);
t4.keydown();
t4.choose("jobStability", "Very stable");
t4.keydown();
t4.choose("preference", "Stability"); t4.choose("maintenanceOk", "Yes");
t4.keydown();
check("keyboard-only flow completes", t4.$("#resultTitle").textContent, "Buy");

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
