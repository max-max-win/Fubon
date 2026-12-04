const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { JSDOM, VirtualConsole } = require("jsdom");
test("source text retains UTF-8 Chinese without replacement characters", () => {
  for (const file of [
    "app.js",
    "calculator.js",
    "faqs.js",
    "index.html",
    "style.css",
  ]) {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(
      fs.readFileSync(file),
    );
    assert.doesNotMatch(text, /\?{3,}|\uFFFD/, file);
  }
});
test("annual labels and notes render in Chinese", async () => {
  const p = page();
  p.click('[data-tab="years"]');
  const content = p.text("yearResult");
  for (const label of [
    "觀察日期",
    "保險年齡",
    "年度實繳保費",
    "累計實繳保費",
    "身故／退費",
    "這一年的六大保障",
    "截至當日各項應申領金額合計",
    "未填保單首頁年繳保費",
  ]) {
    assert.ok(content.includes(label), label);
  }
  assert.doesNotMatch(content, /\?|\uFFFD/);
  p.set("policyPremium", 30000);
  assert.match(p.text("yearResult"), /未成年退費依輸入的保單首頁年繳保費計算/);
  await p.close();
});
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
test("both pages show six illustrated numbered benefits and waiver navigation works", async () => {
  const p = page();
  const expected = [
    "一般癌症",
    "特定癌症加給",
    "特定手術",
    "特定傷病",
    "豁免保費・申請",
    "滿期金領回",
  ];
  assert.deepEqual(
    [...p.doc.querySelectorAll("#quoteCoverage h3")].map((e) => e.textContent),
    expected,
  );
  assert.deepEqual(
    [...p.doc.querySelectorAll("#quoteCoverage .coverage-number")].map(
      (e) => e.textContent,
    ),
    ["01", "02", "03", "04", "05", "06"],
  );
  for (const img of p.doc.querySelectorAll("#quoteCoverage img"))
    assert.ok(fs.existsSync(img.getAttribute("src")));
  p.click("#quoteCoverage [data-claim-settings]");
  assert.equal(p.doc.getElementById("years").hidden, false);
  assert.equal(p.doc.getElementById("claimSettings").open, true);
  assert.equal(p.doc.activeElement.id, "waiver");
  assert.deepEqual(
    [...p.doc.querySelectorAll("#yearResult .coverage-title h3")].map(
      (e) => e.textContent,
    ),
    expected,
  );
  p.set("year", 6);
  assert.match(
    p.doc.querySelector("#yearResult .tone-2 .benefit-amount strong")
      .textContent,
    /500,000/,
  );
  p.set("waiver", "2027-12-05");
  assert.match(
    p.doc.querySelector("#yearResult .waiver-status").textContent,
    /已設定豁免情境/,
  );
  p.set("amount", "");
  assert.equal(
    p.doc.querySelectorAll("#quoteCoverage .coverage-card").length,
    0,
  );
  await p.close();
});
