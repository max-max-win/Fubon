"use strict";
const $ = (id) => document.getElementById(id);
const C = Calculator;
const money = (n) => Math.round(n).toLocaleString("zh-TW");
const today = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Taipei",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
}).format(new Date());
const number = (id) => ($(id).value === "" ? NaN : Number($(id).value));
let product = "CIA",
  term = 20,
  activeTab = "quote",
  quote,
  scenario,
  tableDirty = true;
const profiles = {};
const scenarioIds = [
  "early",
  "severe",
  "specific",
  "surgery",
  "accident",
  "injury",
  "waiver",
  "policyPremium",
];
function snapshot() {
  return Object.fromEntries(
    [...document.querySelectorAll("input, select")]
      .filter((e) => e.id !== "year")
      .map((e) => [e.id, e.type === "checkbox" ? e.checked : e.value]),
  );
}
function restore(profile) {
  for (const [id, value] of Object.entries(profile)) {
    if (id === "term") continue;
    if ($(id).type === "checkbox") $(id).checked = value;
    else $(id).value = value;
  }
}
function mark(id, value) {
  for (const b of $(id).children) {
    const active = b.value === String(value);
    b.classList.toggle("on", active);
    b.setAttribute("aria-pressed", String(active));
  }
}
function showTab(id) {
  activeTab = id;
  for (const s of document.querySelectorAll("main section"))
    s.hidden = s.id !== id;
  for (const b of document.querySelectorAll("nav button")) {
    b.classList.toggle("on", b.dataset.tab === id);
    b.setAttribute("aria-pressed", String(b.dataset.tab === id));
  }
  if (id === "years") renderYear();
}
function readQuote() {
  return {
    product,
    term,
    birth: $("birth").value,
    start: $("asof").value,
    amount: number("amount"),
    held: number("held"),
    first: number("first"),
    renew: number("renew"),
    health: $("check").checked,
  };
}
function readScenario() {
  return Object.fromEntries(
    scenarioIds.map((id) => [
      id,
      $(id).type === "checkbox"
        ? $(id).checked
        : id === "policyPremium" && $(id).value !== ""
          ? number(id)
          : $(id).value,
    ]),
  );
}
function updateQuote() {
  quote = C.quote(readQuote(), rates);
  mark("sex", product);
  mark("terms", term);
  $("heldName").textContent = "已投保 " + product + " 保額（萬元）";
  $("prod").textContent = product + "・" + C.products[product].name;
  $("source").textContent =
    "費率來源：" +
    C.products[product].source +
    "｜保障來源：" +
    C.products[product].termsSource;
  const context =
    product +
    " " +
    C.products[product].name +
    "／" +
    term +
    " 年期／新增 " +
    ($("amount").value || "—") +
    " 萬元";
  $("contextY").textContent = context;
  $("contextP").textContent = context + "。既有額度與生日可回保費試算調整。";
  $("price").textContent = quote.error ? "—" : money(C.premium(quote, 1));
  if (quote.error) $("stats").textContent = quote.error;
  else
    $("stats").innerHTML = [
      ["投保保險年齡", quote.age + " 歲"],
      ["原始年繳保費", money(quote.base) + " 元"],
      ["第 2 年續期（未豁免）", money(C.premium(quote, 2)) + " 元"],
      ["累計投保額度", money(quote.held + quote.amount) + "／500 萬元"],
    ]
      .map(([a, b]) => "<div><dt>" + a + "</dt><dd>" + b + "</dd></div>")
      .join("");
  if (!quote.error) {
    const count = 95 - quote.age,
      selected = Math.min(count, Math.max(1, number("year") || 1));
    if ($("year").options.length !== count)
      $("year").innerHTML = Array.from(
        { length: count },
        (_, i) =>
          '<option value="' + (i + 1) + '">第 ' + (i + 1) + " 年</option>",
      ).join("");
    $("year").value = selected;
    $("observe").min = quote.start;
    $("observe").max = C.iso(new Date(+C.date(quote.maturity) - 86400000));
  } else $("year").replaceChildren();
  updateScenario();
  renderQuoteCoverage();
  renderPlan();
}
const coverageItems = [
  {
    title: "一般癌症",
    image: "cancer",
    icon: '<path d="M12 21s-9-5.4-9-12a5 5 0 0 1 9-3 5 5 0 0 1 9 3c0 6.6-9 12-9 12Z"/><path d="M5 12h4l2-4 3 8 2-4h3"/>',
  },
  {
    title: "特定癌症加給",
    image: "extra",
    icon: '<path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6Z"/><path d="M8 12h8m-4-4v8"/>',
  },
  {
    title: "特定手術",
    image: "surgery",
    icon: '<path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6Z"/>',
  },
  {
    title: "特定傷病",
    image: "injury",
    icon: '<path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6Z"/><path d="m8 12 3 3 5-6"/>',
  },
  {
    title: "豁免保費・申請",
    image: "waiver",
    icon: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18m-13 5 3 3 5-5"/>',
  },
  {
    title: "滿期金領回",
    image: "maturity",
    icon: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18m-9 3v5m-3-2 3 3 3-3"/>',
  },
];
function amountMarkup(label, amount) {
  return `<div class="benefit-amount"><span>${label}</span><div><strong>${money(amount)}</strong><small>元</small></div></div>`;
}
function coverageCards(q, sc, row, prefix) {
  const maturity = C.maturityBenefit(q, sc);
  const waiverActive = sc.waiver && sc.waiver <= row.at;
  const waiverText = waiverActive
    ? "已設定豁免情境"
    : sc.waiver
      ? "已設定未來豁免日期"
      : "符合條件可申請";
  const content = [
    amountMarkup("首次初期／輕度癌症", row.early) +
      amountMarkup("首次重度癌症", row.severe) +
      "<p>初期／輕度及重度各限一次；先領初期／輕度，須由重度給付扣除。</p>",
    amountMarkup("首次特定重度額外給付", row.extra) +
      "<p>第 <strong>2</strong> 年起加給；第 <strong>6</strong> 年起最高為保額的 <strong>50%</strong>。須與首次重度同時符合。</p>",
    amountMarkup("符合指定手術之給付", row.surgery) +
      "<p>依商品約定手術項目，給付保額的 <strong>2%</strong>，限一次；須符合等待期或意外條件。</p>",
    amountMarkup("符合指定傷病之給付", row.injury) +
      "<p>依條款約定特定傷病，給付保額的 <strong>10%</strong>，限一次。</p>",
    `<div class="waiver-status">${waiverText}</div><p>繳費期間內首次符合重度癌症，或符合意外 <strong>1–6</strong> 級失能，經核定後豁免診斷日後續期應繳保費。</p>${sc.waiver ? `<p>情境診斷日：<strong>${sc.waiver}</strong></p>` : ""}<button type="button" class="card-action" data-claim-settings>設定豁免試算 <span aria-hidden="true">↗</span></button><small>此處僅設定試算，實際申請須向富邦人壽辦理。</small>`,
    amountMarkup("95 歲仍生存・祝壽保險金", maturity.amount) +
      `<p>保險年齡 <strong>95</strong> 歲屆滿日：<strong>${maturity.date}</strong>。給付後契約終止。</p><details class="formula-details"><summary>滿期金計算方式</summary><p>條款年繳保險費總和 × <strong>1.06</strong> − 應申領給付</p><p><strong>${money(maturity.standardPremiumTotal)}</strong> × <strong>1.06</strong> − <strong>${money(maturity.deductions)}</strong> ＝ <strong>${money(maturity.amount)}</strong> 元（最低以 <strong>0</strong> 元顯示）。</p><small>以標準年繳保費 × 繳費年期計算，非折扣後累計實繳保費。計入所有已輸入理賠情境，假設此後無其他應扣款項。</small></details>`,
  ];
  return coverageItems
    .map(
      (item, i) =>
        `<article class="coverage-card tone-${i + 1}" ${prefix === "year" && i === 5 ? 'id="maturityResult"' : ""} aria-labelledby="${prefix}-coverage-${i}"><div class="coverage-art"><img src="assets/${item.image}.png" width="1448" height="1086" alt="" loading="lazy" decoding="async"><span class="coverage-number">${String(i + 1).padStart(2, "0")}</span></div><div class="coverage-body"><div class="coverage-title"><span class="coverage-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${item.icon}</svg></span><h3 id="${prefix}-coverage-${i}">${item.title}</h3></div>${content[i]}</div></article>`,
    )
    .join("");
}
function renderQuoteCoverage() {
  if (quote.error) {
    $("quoteCoverage").textContent = quote.error;
    return;
  }
  const baseline = C.scenario(quote);
  const row = C.benefits(quote, baseline, yearEnd(1));
  $("quoteCoverage").innerHTML = coverageCards(quote, baseline, row, "quote");
}
function updateScenario() {
  scenario = quote.error
    ? { error: quote.error }
    : C.scenario(quote, readScenario());
  tableDirty = true;
  if (activeTab === "years") renderYear();
}
const titles = [
  "年度實繳保費",
  "累計實繳保費",
  "首次初期／輕度癌症",
  "首次重度癌症",
  "特定重度加給",
  "特定手術",
  "特定傷病",
  "身故／退費",
];
const values = (r) => [
  r.premium,
  r.total,
  r.early,
  r.severe,
  r.extra,
  r.surgery,
  r.injury,
  r.death,
];
function yearEnd(year) {
  return C.iso(new Date(+C.date(C.shift(quote.start, year * 12)) - 86400000));
}
function renderYear() {
  const error = quote.error || scenario.error;
  $("scenarioError").textContent = error || "";
  if (error) {
    $("yearResult").textContent = error;
    $("full").textContent = error;
    return;
  }
  const at = $("observe").value || yearEnd(number("year") || 1),
    row = C.benefits(quote, scenario, at);
  if (row.error) {
    $("yearResult").textContent = row.error;
    return;
  }
  $("year").value = row.year;
  $("yearResult").innerHTML =
    `<div class="observation"><span>觀察日期 <strong>${at}</strong></span><span>第 <strong>${row.year}</strong> 年</span><span>保險年齡 <strong>${row.age}</strong> 歲</span></div>
    <div class="summaryGrid premium-summary">
      <div class="metric">年度實繳保費<b>${money(row.premium)}</b><small>元</small></div>
      <div class="metric">累計實繳保費<b>${money(row.total)}</b><small>元</small></div>
      <div class="metric">身故／退費<b>${money(row.death)}</b><small>元</small></div>
    </div><div class="coverage-heading"><div><h3>這一年的六大保障</h3><p>依觀察日期與理賠情境，顯示剩餘可給付額度；滿期金另以 95 歲屆滿計算。</p></div></div>
    <div class="coverage-grid">${coverageCards(quote, scenario, row, "year")}</div>
    <div class="note">${row.deathLabel}；截至當日各項應申領金額合計 <strong>${money(row.deductions)}</strong> 元。<br><small>${scenario.estimatedPolicyPremium ? "未填保單首頁年繳保費：未成年退費暫以標準年繳保費估算，實際依保單首頁金額。" : "未成年退費依輸入的保單首頁年繳保費計算。"}</small></div>`;
  if ($("fullDetails").open) renderTable();
}
function renderTable() {
  if (!tableDirty || quote.error || scenario.error) return;
  const rows = Array.from({ length: 95 - quote.age }, (_, i) =>
    C.benefits(quote, scenario, yearEnd(i + 1)),
  );
  const maturity = C.maturityBenefit(quote, scenario);
  $("full").innerHTML =
    "<table><caption>各保單年度末之剩餘保障，單位：元</caption><thead><tr>" +
    ["年度", "觀察日期", "保險年齡", ...titles]
      .map((t) => '<th scope="col">' + t + "</th>")
      .join("") +
    "</tr></thead><tbody>" +
    rows
      .map(
        (r) =>
          '<tr><th scope="row">' +
          r.year +
          "</th><td>" +
          r.at +
          "</td><td>" +
          r.age +
          "</td>" +
          values(r)
            .map((v) => "<td>" + money(v) + "</td>")
            .join("") +
          "</tr>",
      )
      .join("") +
    '</tbody><tfoot><tr><th scope="row">95 歲仍生存</th><td>' +
    maturity.date +
    '</td><td>95</td><td colspan="8">滿期金領回（祝壽保險金）：' +
    money(maturity.amount) +
    " 元；條款年繳保費總和 × 1.06 − 應申領給付，給付後契約終止。</td></tr></tfoot></table>";
  tableDirty = false;
}
function renderPlan() {
  const input = readQuote(),
    age = C.insuranceAge(input.birth, input.start),
    rate = rates[product]?.[age]?.[term / 10 - 1];
  if (
    !rate ||
    !C.date(input.start) ||
    input.start < C.products[product].effective ||
    !Number.isInteger(input.held) ||
    input.held < 0 ||
    input.held > 500
  ) {
    $("recommend").textContent =
      "請先確認保費試算頁的生日、生效日、年期及既有保額。";
    return;
  }
  const data = Object.fromEntries(
    [
      "budget",
      "expense",
      "months",
      "reserve",
      "existing",
      "share",
      "children",
      "childCost",
      "childYears",
      "parents",
      "parentCost",
      "parentYears",
    ].map((id) => [id, number(id)]),
  );
  const result = C.plan(data, { ...input, rate });
  if (result.error) {
    $("recommend").textContent = result.error;
    return;
  }
  const jobTips = [
    "請確認實際職務與工作地點。",
    "請備妥外勤比例、車種或機械操作內容。",
    "請備妥作業高度或深度、環境及工作頻率，供人工核保確認。",
    "請依要保書填寫目前身分與實際工作情形。",
  ];
  const historyTips = [
    "請依要保書健康問項據實填寫。",
    "如要保書詢問家族病史，請準備親屬關係、癌別與發病年齡。",
    "病史不確定時，請先確認問項與可取得的資料。",
  ];
  $("recommend").innerHTML =
    "<h3>家庭保障缺口 " +
    money(result.gap) +
    " 元</h3><p>分擔後家庭責任 " +
    money(result.responsibility) +
    " 元＋照護目標－既有資源。</p><p>預算與剩餘額度可支持新增 " +
    money(result.cap) +
    " 萬元" +
    (result.cap < 50 ? "，未達最低投保額度。" : "。") +
    "</p><p>" +
    (!result.gap
      ? "目前既有資源已涵蓋輸入目標，無需為此缺口新增保額。"
      : !result.pick
        ? "目前無法新增本商品，請調整預算或檢視其他保障安排。"
        : "規劃新增 " +
          result.pick +
          " 萬元，原始年繳 " +
          money(result.pick * rate) +
          " 元，尚有 " +
          money(result.remaining) +
          " 元缺口。") +
    "</p>" +
    (result.pick
      ? '<button type="button" id="applyPlan">將 ' +
        result.pick +
        " 萬元帶入試算</button>"
      : "") +
    "<p><small>按原始年繳保費預留預算，未計折扣；以第 2 年起重度基本保額對照。月預算是年繳準備金，不是月繳費率。首年癌症給付不同。</small></p><hr><h3>投保前資料確認</h3><p>" +
    jobTips[$("job").selectedIndex] +
    historyTips[$("history").selectedIndex] +
    " 本工具不推算拒保機率；承保、補件或拒保由富邦核定。</p>";
  if ($("applyPlan"))
    $("applyPlan").onclick = () => {
      $("amount").value = result.pick;
      updateQuote();
      showTab("quote");
    };
}
$("asof").value = today;
const defaults = snapshot();
profiles.CIA = { ...defaults, term: 20 };
profiles.CIB = { ...defaults, term: 20 };
$("questions").innerHTML = faqs
  .map(
    ([q, a]) =>
      "<details><summary>" + q + "</summary><p>" + a + "</p></details>",
  )
  .join("");
document
  .querySelectorAll("[data-tab]")
  .forEach((b) => (b.onclick = () => showTab(b.dataset.tab)));
$("sex").onclick = (e) => {
  const next = e.target.value;
  if (!C.products[next] || next === product) return;
  profiles[product] = { ...snapshot(), term };
  product = next;
  restore(profiles[product]);
  term = profiles[product].term;
  updateQuote();
};
$("terms").onclick = (e) => {
  if ([10, 20, 30].includes(+e.target.value)) {
    term = +e.target.value;
    updateQuote();
  }
};
document.addEventListener("input", (e) => {
  const id = e.target.id;
  if (id === "year") {
    $("observe").value = "";
    renderYear();
  } else if (id === "observe") renderYear();
  else if (scenarioIds.includes(id)) updateScenario();
  else if (e.target.closest("#plan")) renderPlan();
  else if (e.target.closest("#quote")) updateQuote();
});
document.addEventListener("click", (event) => {
  if (!event.target.closest("[data-claim-settings]")) return;
  showTab("years");
  $("claimSettings").open = true;
  $("waiver").focus();
});
$("fullDetails").addEventListener("toggle", () => {
  if ($("fullDetails").open) renderTable();
});
updateQuote();
showTab("quote");
