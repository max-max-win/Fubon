(function (root) {
  "use strict";
  const DAY = 86400000;
  const products = Object.freeze({
    CIA: {
      name: "豪愛守護",
      effective: "2026-10-23",
      unit: "元／每萬元保額",
      min: 50,
      max: 500,
      step: 1,
      ages: { 10: 65, 20: 55, 30: 45 },
      source: "CIA保險費費率表(自1151023起適用).pdf",
      termsSource: "CIA保險單條款樣張(自1151023起適用).pdf",
    },
    CIB: {
      name: "真馨守護",
      effective: "2026-10-23",
      unit: "元／每萬元保額",
      min: 50,
      max: 500,
      step: 1,
      ages: { 10: 65, 20: 55, 30: 45 },
      source: "CIB 保險費費率表.pdf",
      termsSource: "CIB-簡報(1151023起適用).pdf（待完整條款覆核）",
    },
  });
  function date(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) return null;
    const d = new Date(value + "T00:00:00Z");
    return Number.isFinite(+d) && d.toISOString().slice(0, 10) === value
      ? d
      : null;
  }
  const iso = (d) => d.toISOString().slice(0, 10);
  function shift(value, months) {
    const d = date(value);
    const target = new Date(
      Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, 1),
    );
    const last = new Date(
      Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
    ).getUTCDate();
    target.setUTCDate(Math.min(d.getUTCDate(), last));
    return iso(target);
  }
  function fullYears(birth, asof) {
    if (!date(birth) || !date(asof) || asof < birth) return NaN;
    let years = date(asof).getUTCFullYear() - date(birth).getUTCFullYear();
    if (shift(birth, years * 12) > asof) years--;
    return years;
  }
  function insuranceAge(birth, asof) {
    const years = fullYears(birth, asof);
    return Number.isFinite(years)
      ? years + Number(asof > shift(birth, years * 12 + 6))
      : NaN;
  }
  const policyYear = (start, at) => fullYears(start, at) + 1;
  const round = (n) => Math.round(n + Number.EPSILON);
  function validate(input, rates) {
    const p = products[input.product];
    if (!p) return "請選擇商品。";
    const age = insuranceAge(input.birth, input.start);
    if (!Number.isFinite(age))
      return "請確認生日與契約生效日，生日不可晚於生效日。";
    if (input.start < p.effective)
      return "此費率版本僅供 2026-10-23 起生效契約試算。";
    if (!(input.term in p.ages) || age > p.ages[input.term])
      return "此保險年齡超出所選年期的投保範圍。";
    if (!Number.isInteger(input.held) || input.held < 0 || input.held > p.max)
      return "既有同險種保額須為 0 至 500 萬元整數。";
    if (
      !Number.isInteger(input.amount) ||
      input.amount < p.min ||
      input.amount > p.max
    )
      return "新增保額須為 50 至 500 萬元整數。";
    if (input.held + input.amount > p.max)
      return (
        "既有與新增保額合計不可超過 500 萬元；目前剩餘 " +
        (p.max - input.held) +
        " 萬元。"
      );
    if (![0, 1].includes(input.first) || ![0, 1].includes(input.renew))
      return "請確認繳費方式。";
    if (!rates[input.product]?.[age]?.[input.term / 10 - 1])
      return "查無適用費率。";
    return "";
  }
  function quote(input, rates) {
    const error = validate(input, rates);
    if (error) return { error };
    const age = insuranceAge(input.birth, input.start);
    const rate = rates[input.product][age][input.term / 10 - 1];
    return {
      ...input,
      age,
      rate,
      base: rate * input.amount,
      maturity: shift(input.start, (95 - age) * 12),
    };
  }
  function premium(q, year, waiver = "") {
    const due = shift(q.start, (year - 1) * 12);
    if (year > q.term || (waiver && due > waiver)) return 0;
    const discount =
      year === 1
        ? q.first
        : q.renew + Number(q.health && q.age + year - 2 >= 18);
    return round((q.base * (100 - discount)) / 100);
  }
  const accrued = (q, year) => round(q.base * Math.min(q.term, year) * 1.06);
  function scenario(q, s = {}) {
    const names = {
      early: "初期／輕度癌症",
      severe: "重度癌症",
      surgery: "特定手術",
      injury: "特定傷病",
      waiver: "意外失能豁免",
    };
    for (const [key, name] of Object.entries(names)) {
      if (!s[key]) continue;
      if (!date(s[key]) || s[key] < q.start || s[key] >= q.maturity)
        return { error: name + "日期須在契約有效期間內。" };
      const elapsed = (+date(s[key]) - +date(q.start)) / DAY;
      if (["early", "severe"].includes(key) && elapsed < 90)
        return { error: name + "在 90 日等待期間內，本工具不試算此情境。" };
      if (key === "surgery" && !s.accident && elapsed < 30)
        return { error: "疾病特定手術須在 30 日等待期間屆滿後。" };
      if (key === "waiver" && s[key] >= shift(q.start, q.term * 12))
        return { error: "豁免診斷日期須在繳費期間內。" };
    }
    if (s.early && s.severe && s.early >= s.severe)
      return {
        error: "先領初期／輕度的日期必須早於重度；同時確診時請只填重度。",
      };
    if (s.specific && !s.severe)
      return { error: "特定重度加給須同時填寫首次重度癌症日期。" };
    if (
      s.policyPremium !== "" &&
      s.policyPremium != null &&
      (!Number.isSafeInteger(s.policyPremium) || s.policyPremium < 0)
    )
      return { error: "保單首頁年繳保費須為非負整數。" };
    const events = [];
    if (s.early)
      events.push({
        kind: "early",
        date: s.early,
        amount:
          policyYear(q.start, s.early) === 1 ? accrued(q, 1) : q.amount * 1000,
      });
    if (s.severe) {
      const y = policyYear(q.start, s.severe);
      events.push({
        kind: "severe",
        date: s.severe,
        amount: Math.max(
          0,
          (y === 1
            ? accrued(q, 1)
            : Math.max(q.amount * 10000, accrued(q, y))) -
            (events[0]?.amount || 0),
        ),
      });
      if (s.specific)
        events.push({
          kind: "extra",
          date: s.severe,
          amount: Math.min(5, y - 1) * q.amount * 1000,
        });
    }
    for (const [kind, ratio] of [
      ["surgery", 200],
      ["injury", 1000],
    ]) {
      if (s[kind])
        events.push({ kind, date: s[kind], amount: q.amount * ratio });
    }
    const waiver =
      [
        s.waiver,
        s.severe && s.severe < shift(q.start, q.term * 12) ? s.severe : "",
      ]
        .filter(Boolean)
        .sort()[0] || "";
    return {
      events,
      waiver,
      policyPremium:
        s.policyPremium === "" || s.policyPremium == null
          ? q.base
          : s.policyPremium,
      estimatedPolicyPremium: s.policyPremium === "" || s.policyPremium == null,
    };
  }
  function benefits(q, sc, at) {
    if (!date(at) || at < q.start || at >= q.maturity)
      return { error: "觀察日期須在生效日至 95 歲屆滿日前。" };
    const year = policyYear(q.start, at),
      age = q.age + year - 1;
    const past = sc.events.filter((e) => e.date <= at);
    const used = (kind) => past.some((e) => e.kind === kind);
    const earlyPaid = past.find((e) => e.kind === "early")?.amount || 0;
    const deductions = past.reduce((sum, e) => sum + e.amount, 0);
    const total = Array.from({ length: year }, (_, i) =>
      premium(q, i + 1, sc.waiver),
    ).reduce((a, b) => a + b, 0);
    const contractual =
      sc.policyPremium *
      Array.from({ length: Math.min(q.term, year) }, (_, i) =>
        shift(q.start, i * 12),
      ).filter((d) => !sc.waiver || d <= sc.waiver).length;
    const cancerReady = +date(at) - +date(q.start) >= 90 * DAY;
    return {
      year,
      age,
      at,
      premium: premium(q, year, sc.waiver),
      total,
      deductions,
      early:
        cancerReady && !used("early") && !used("severe")
          ? year === 1
            ? accrued(q, 1)
            : q.amount * 1000
          : 0,
      severe:
        cancerReady && !used("severe")
          ? Math.max(
              0,
              (year === 1
                ? accrued(q, 1)
                : Math.max(q.amount * 10000, accrued(q, year))) - earlyPaid,
            )
          : 0,
      extra:
        cancerReady && !used("severe")
          ? Math.min(5, year - 1) * q.amount * 1000
          : 0,
      surgery: used("surgery") ? 0 : q.amount * 200,
      injury: used("injury") ? 0 : q.amount * 1000,
      death:
        age < 16 ? contractual : Math.max(0, accrued(q, year) - deductions),
      deathLabel:
        fullYears(q.birth, at) < 15
          ? "未滿 15 足歲：退還所繳保費"
          : age < 16
            ? "滿 15 足歲：依所繳保費給付"
            : "身故保障（扣抵後）",
    };
  }
  function plan(input, q) {
    const fields = [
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
    ];
    if (
      fields.some((k) => !Number.isSafeInteger(input[k]) || input[k] < 0) ||
      input.share > 100 ||
      input.months > 1200 ||
      input.childYears > 100 ||
      input.parentYears > 100 ||
      input.children > 30 ||
      input.parents > 30
    )
      return {
        error:
          "請填入有效的非負整數；分擔比例 0～100%、人數 0～30、扶養年限 0～100 年、生活月數 0～1200。",
      };
    const household = input.expense * input.months;
    const dependents =
      input.children * input.childCost * input.childYears * 12 +
      input.parents * input.parentCost * input.parentYears * 12;
    const responsibility = ((household + dependents) * input.share) / 100;
    if (
      !Number.isSafeInteger(
        household + dependents + input.reserve + input.existing,
      )
    )
      return { error: "輸入金額過大，請降低金額。" };
    const gap = Math.max(
      0,
      Math.ceil(responsibility + input.reserve - input.existing),
    );
    const cap = Math.max(
      0,
      Math.min(
        products[q.product].max - q.held,
        Math.floor((input.budget * 12) / q.rate),
      ),
    );
    const pick =
      gap && cap >= 50
        ? Math.min(cap, Math.max(50, Math.ceil(gap / 10000)))
        : 0;
    return {
      gap,
      cap,
      pick,
      responsibility,
      remaining: Math.max(0, gap - pick * 10000),
    };
  }
  function maturityBenefit(q, sc) {
    const standardPremiumTotal = q.base * q.term;
    const gross = round(standardPremiumTotal * 1.06);
    const deductions = sc.events.reduce((sum, event) => sum + event.amount, 0);
    return {
      date: q.maturity,
      standardPremiumTotal,
      gross,
      deductions,
      amount: Math.max(0, gross - deductions),
    };
  }
  const api = {
    maturityBenefit,
    products,
    date,
    iso,
    shift,
    fullYears,
    insuranceAge,
    policyYear,
    validate,
    quote,
    premium,
    scenario,
    benefits,
    plan,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Calculator = api;
})(globalThis);
