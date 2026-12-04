const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { JSDOM, VirtualConsole } = require("jsdom");
function page() {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on("jsdomError", (error) => errors.push(error));
  const dom = new JSDOM(fs.readFileSync("index.html", "utf8"), {
    runScripts: "outside-only",
    virtualConsole,
  });
  dom.window.eval(
    ["rates.js", "calculator.js", "faqs.js", "app.js"]
      .map((file) => fs.readFileSync(file, "utf8"))
      .join("\n"),
  );
  const doc = dom.window.document;
  const set = (id, value) => {
    const el = doc.getElementById(id);
    if (el.type === "checkbox") el.checked = value;
    else el.value = String(value);
    el.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  };
  set("asof", "2026-12-04");
  set("birth", "1996-12-04");
  return {
    dom,
    close: async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      dom.window.close();
      assert.deepEqual(errors, []);
    },
    doc,
    set,
    text: (id) => doc.getElementById(id).textContent,
    click: (selector) => doc.querySelector(selector).click(),
  };
}
test("quote blocks cumulative overflow and planning can repair amount", async () => {
  const p = page();
  p.set("held", 450);
  assert.equal(p.text("price"), "—");
  assert.match(p.text("stats"), /合計不可超過/);
  p.click('[data-tab="plan"]');
  p.click("#applyPlan");
  assert.equal(p.doc.getElementById("amount").value, "50");
  assert.notEqual(p.text("price"), "—");
  assert.equal(p.doc.getElementById("quote").hidden, false);
  await p.close();
});
test("CIA and CIB profiles retain separate age, cap, family and claim inputs", async () => {
  const p = page();
  p.set("held", 450);
  p.set("children", 2);
  p.set("early", "2028-01-01");
  p.click('#sex [value="CIB"]');
  assert.equal(p.doc.getElementById("held").value, "0");
  assert.equal(p.doc.getElementById("early").value, "");
  assert.equal(p.doc.getElementById("children").value, "0");
  p.set("held", 100);
  p.click('#sex [value="CIA"]');
  assert.equal(p.doc.getElementById("held").value, "450");
  assert.equal(p.doc.getElementById("early").value, "2028-01-01");
  assert.equal(p.doc.getElementById("children").value, "2");
  await p.close();
});
test("year table loads lazily and does not rebuild for planning edits", async () => {
  const p = page();
  assert.equal(p.text("full"), "");
  p.click('[data-tab="years"]');
  const details = p.doc.getElementById("fullDetails");
  details.open = true;
  details.dispatchEvent(new p.dom.window.Event("toggle"));
  assert.equal(p.doc.querySelectorAll("#full tbody tr").length, 65);
  const table = p.doc.querySelector("#full table");
  p.set("budget", 3000);
  assert.equal(p.doc.querySelector("#full table"), table);
  p.set("observe", "2027-03-04");
  assert.match(p.text("yearResult"), /2027-03-04/);
  p.set("year", 2);
  assert.equal(p.doc.getElementById("observe").value, "");
  assert.match(p.text("yearResult"), /2028-12-03/);
  await p.close();
});
test("invalid scenarios clear old numbers and valid changes refresh table", async () => {
  const p = page();
  p.click('[data-tab="years"]');
  p.set("early", "2026-12-20");
  assert.match(p.text("scenarioError"), /等待期間/);
  assert.match(p.text("yearResult"), /等待期間/);
  p.set("early", "2028-01-01");
  p.set("severe", "2029-01-01");
  p.set("observe", "2030-01-01");
  assert.equal(p.text("scenarioError"), "");
  assert.match(p.text("yearResult"), /1,000,000/);
  assert.equal(
    p.doc.querySelectorAll("#yearResult .metric b")[0].textContent,
    "0",
  );
  await p.close();
});
test("blank inputs never leak NaN or stale quote amounts", async () => {
  const p = page();
  p.set("amount", "");
  assert.equal(p.text("price"), "—");
  p.set("budget", "");
  assert.match(p.text("recommend"), /有效/);
  assert.ok(!p.text("recommend").includes("NaN"));
  await p.close();
});
test("maturity appears as a dedicated card and final table entry", async () => {
  const p = page();
  p.click('[data-tab="years"]');
  assert.match(p.text("maturityResult"), /95 歲仍生存/);
  assert.match(p.text("maturityResult"), /636,000/);
  p.set("early", "2028-01-01");
  assert.match(p.text("maturityResult"), /536,000/);
  const details = p.doc.getElementById("fullDetails");
  details.open = true;
  details.dispatchEvent(new p.dom.window.Event("toggle"));
  assert.match(p.doc.querySelector("#full tfoot").textContent, /536,000/);
  assert.match(p.doc.querySelector("#full tfoot").textContent, /2091-12-04/);
  await p.close();
});
