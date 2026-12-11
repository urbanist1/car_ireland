/* Cars and car ownership in Ireland: chart code (d3 v7). Data comes from data.js (window.CAR_DATA). */
(() => {
"use strict";
const D = window.CAR_DATA;
const root = document.documentElement;
const $ = s => document.querySelector(s);
const css = n => getComputedStyle(root).getPropertyValue(n).trim();
const f0 = d3.format(",.0f"), f1 = d3.format(".1f");
const pc = v => (v == null || isNaN(v)) ? "–" : f1(v) + "%";
const pts = v => (v >= 0 ? "+" : "−") + f1(Math.abs(v)) + " pts";
const mill = v => d3.format(".2f")(v / 1e6) + " million";
const short = v => Math.abs(v) >= 1e6 ? d3.format(".2~f")(v / 1e6) + "M" : Math.abs(v) >= 1e4 ? d3.format(".0f")(v / 1e3) + "K" : f0(v);
const by = (arr, k) => d3.group(arr, d => d[k]);

/* ------------------------------------------------------------------ state + URL */
const CENSUS = [2002, 2006, 2011, 2016, 2022];
const FACTORS = [
  ["disposable_income_per_person_2022", "Disposable income per person, 2022 (€)", v => "€" + f0(v)],
  ["pct_population_rural_2011", "Population living outside towns, 2011 (%)", pc],
  ["pct_commute_by_car_2022", "Commuters who go by car, 2022 (%)", pc],
  ["pct_commute_pt_2022", "Commuters who go by bus or rail, 2022 (%)", pc],
  ["km_to_nearest_gp", "Average distance to nearest GP (km)", v => f1(v) + " km"],
];
const qs = new URLSearchParams(location.search);
const state = {
  year: CENSUS.includes(+qs.get("year")) ? +qs.get("year") : 2022,
  county: qs.get("county") || "",
  factor: FACTORS.some(f => f[0] === qs.get("factor")) ? qs.get("factor") : FACTORS[0][0],
  base: qs.get("base") === "all" ? "all" : "travelling",
  theme: "auto",
};
function pushState() {
  const p = new URLSearchParams();
  if (state.year !== 2022) p.set("year", state.year);
  if (state.county) p.set("county", state.county);
  if (state.factor !== FACTORS[0][0]) p.set("factor", state.factor);
  if (state.base !== "travelling") p.set("base", state.base);
  history.replaceState(null, "", (p.toString() ? "?" + p : location.pathname) + location.hash);
}

/* ------------------------------------------------------------------ tooltip */
const tip = $("#tip");
function showTip(ev, title, rows) {
  tip.replaceChildren();
  const t = document.createElement("div"); t.className = "t"; t.textContent = title; tip.append(t);
  for (const r of rows) {
    const row = document.createElement("div"); row.className = "r";
    const k = document.createElement("span"); k.className = "k";
    if (r.color) { const i = document.createElement("i"); if (r.box) i.className = "box"; i.style.background = r.color; k.append(i); }
    k.append(document.createTextNode(r.key));
    const v = document.createElement("strong"); v.textContent = r.value;
    row.append(k, v); tip.append(row);
  }
  tip.style.opacity = 1;
  const pad = 14, w = tip.offsetWidth, h = tip.offsetHeight;
  let x = ev.clientX + pad, y = ev.clientY + pad;
  if (x + w > innerWidth - 8) x = ev.clientX - w - pad;
  if (y + h > innerHeight - 8) y = ev.clientY - h - pad;
  tip.style.left = Math.max(8, x) + "px"; tip.style.top = Math.max(8, y) + "px";
}
const hideTip = () => { tip.style.opacity = 0; };

/* ------------------------------------------------------------------ card scaffolding */
const openTables = new Set();
function card(name, { title, sub, take, legend, source, table }) {
  const el = document.querySelector(`[data-chart="${name}"]`);
  el.replaceChildren();
  const h = document.createElement("h3"); h.textContent = title; el.append(h);
  if (sub) { const s = document.createElement("div"); s.className = "sub"; s.textContent = sub; el.append(s); }
  if (take) { const t = document.createElement("div"); t.className = "take"; t.textContent = take; el.append(t); }
  if (legend && legend.length) {
    const lg = document.createElement("div"); lg.className = "legend";
    for (const l of legend) {
      const s = document.createElement("span"); const i = document.createElement("i");
      if (l.line) i.className = "line"; i.style.background = l.color; s.append(i, document.createTextNode(l.name)); lg.append(s);
    }
    el.append(lg);
  }
  const chart = document.createElement("div"); chart.className = "chart"; el.append(chart);
  const tbl = document.createElement("div"); tbl.className = "tbl" + (openTables.has(name) ? " open" : "");
  if (table) {
    const t = document.createElement("table"); const thead = t.createTHead().insertRow();
    for (const c of table.cols) { const th = document.createElement("th"); th.textContent = c; thead.append(th); }
    const tb = t.createTBody();
    for (const r of table.rows) { const tr = tb.insertRow(); for (const c of r) { const td = tr.insertCell(); td.textContent = c; } }
    tbl.append(t);
  }
  el.append(tbl);
  const ft = document.createElement("footer");
  const src = document.createElement("span"); src.textContent = "Source: CSO " + source; ft.append(src);
  if (table) {
    const b = document.createElement("button"); b.type = "button";
    const sync = () => { b.textContent = tbl.classList.contains("open") ? "Hide table" : "Show table"; };
    b.onclick = () => { tbl.classList.toggle("open"); tbl.classList.contains("open") ? openTables.add(name) : openTables.delete(name); sync(); };
    sync(); ft.append(b);
  }
  el.append(ft);
  return chart;
}

function frame(el, height, m = { t: 12, r: 16, b: 28, l: 44 }) {
  const W = Math.max(260, el.clientWidth);
  const svg = d3.select(el).append("svg").attr("width", W).attr("height", height).attr("role", "img");
  const g = svg.append("g").attr("transform", `translate(${m.l},${m.t})`);
  return { svg, g, w: W - m.l - m.r, h: height - m.t - m.b, W, m };
}
function yGrid(g, y, w, fmt, ticks = 5) {
  const a = g.append("g").attr("class", "grid");
  for (const t of y.ticks(ticks)) {
    a.append("line").attr("x1", 0).attr("x2", w).attr("y1", y(t)).attr("y2", y(t));
    a.append("text").attr("x", -8).attr("y", y(t)).attr("dy", "0.32em").attr("text-anchor", "end").attr("class", "tick").text(fmt(t));
  }
}
function xAxisYears(g, x, h, years) {
  const a = g.append("g").attr("class", "axis");
  a.append("line").attr("x1", 0).attr("x2", x.range()[1]).attr("y1", h).attr("y2", h);
  for (const t of years) a.append("text").attr("x", x(t)).attr("y", h + 18).attr("text-anchor", "middle").attr("class", "tick").text(t);
}
function yearTicks(x, w) {
  const [a, b] = x.domain(); const span = b - a; const n = Math.max(2, Math.floor(w / 64));
  const step = [1, 2, 5, 10, 20].find(s => span / s <= n) || 20;
  return d3.range(Math.ceil(a / step) * step, b + 1, step);
}
function inkOn(color) { const c = d3.rgb(color); const L = (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) / 255; return L > 0.55 ? "#0b0b0b" : "#ffffff"; }

/* ------------------------------------------------------------------ line chart with crosshair */
function lineChart(el, { series, height = 260, yFmt = f0, tipFmt, yDomain, ref, endLabels = true, annotate, xTicks, m }) {
  if (endLabels && el.clientWidth < 480) {   // narrow screens: legend instead of end labels, so the plot keeps its width
    endLabels = false; m = { t: 12, r: 16, b: 28, l: 40 };
    if (series.length > 1) {
      const lg = document.createElement("div"); lg.className = "legend";
      for (const s of series) { const sp = document.createElement("span"); const i = document.createElement("i"); i.className = "line"; i.style.background = s.color; sp.append(i, document.createTextNode(s.name)); lg.append(sp); }
      el.append(lg);
    }
  }
  const M = m || { t: 12, r: endLabels ? 136 : 16, b: 28, l: 48 };
  const { svg, g, w, h } = frame(el, height, M);
  const xs = d3.extent(series.flatMap(s => s.values.map(v => v.x)));
  const x = d3.scaleLinear().domain(xs).range([0, w]);
  const ys = series.flatMap(s => s.values.map(v => v.y)).filter(v => v != null);
  if (ref != null) ys.push(ref.y);
  const y = d3.scaleLinear().domain(yDomain || [Math.min(0, d3.min(ys)), d3.max(ys)]).nice().range([h, 0]);
  yGrid(g, y, w, yFmt);
  xAxisYears(g, x, h, xTicks || yearTicks(x, w));
  if (ref != null) {
    g.append("line").attr("x1", 0).attr("x2", w).attr("y1", y(ref.y)).attr("y2", y(ref.y))
      .style("stroke", "var(--ink-2)").attr("stroke-width", 1.5).attr("stroke-dasharray", "6 4");
    const atEnd = ref.at !== "start", below = ref.below;
    g.append("text").attr("x", atEnd ? w - 4 : 4).attr("y", y(ref.y) + (below ? 15 : -6)).attr("text-anchor", atEnd ? "end" : "start").text(ref.label);
  }
  const line = d3.line().defined(d => d.y != null).x(d => x(d.x)).y(d => y(d.y));
  for (const s of series) {
    g.append("path").datum(s.values).attr("fill", "none").style("stroke", s.color).attr("stroke-width", 2)
      .attr("stroke-linejoin", "round").attr("stroke-linecap", "round").attr("d", line);
    const last = [...s.values].reverse().find(v => v.y != null);
    g.append("circle").attr("cx", x(last.x)).attr("cy", y(last.y)).attr("r", 4).style("fill", s.color)
      .style("stroke", "var(--surface)").attr("stroke-width", 2);
    s._last = last;
  }
  if (endLabels) {
    const items = series.map(s => ({ s, y: y(s._last.y) })).sort((a, b) => a.y - b.y);
    for (let i = 1; i < items.length; i++) if (items[i].y - items[i - 1].y < 30) items[i].y = items[i - 1].y + 30;
    for (const it of items) {
      const t = g.append("text").attr("x", w + 10).attr("y", it.y).attr("dy", "-0.15em");
      t.append("tspan").attr("class", "lbl-strong").text((tipFmt || yFmt)(it.s._last.y));
      g.append("text").attr("x", w + 10).attr("y", it.y).attr("dy", "1.05em").text(it.s.name);
    }
  }
  if (annotate) annotate(g, x, y, w, h);
  // crosshair
  const xsAll = Array.from(new Set(series.flatMap(s => s.values.filter(v => v.y != null).map(v => v.x)))).sort((a, b) => a - b);
  const cross = g.append("line").attr("y1", 0).attr("y2", h).style("stroke", "var(--axis)").attr("stroke-width", 1).style("opacity", 0);
  const dots = g.append("g");
  g.append("rect").attr("class", "hit").attr("width", w).attr("height", h)
    .on("pointermove", ev => {
      const [mx] = d3.pointer(ev); const xv = x.invert(mx);
      const xn = xsAll.reduce((a, b) => Math.abs(b - xv) < Math.abs(a - xv) ? b : a);
      cross.attr("x1", x(xn)).attr("x2", x(xn)).style("opacity", 1);
      dots.selectAll("*").remove();
      const rows = [];
      for (const s of series) {
        const p = s.values.find(v => v.x === xn); if (!p || p.y == null) continue;
        dots.append("circle").attr("cx", x(xn)).attr("cy", y(p.y)).attr("r", 4).style("fill", s.color).style("stroke", "var(--surface)").attr("stroke-width", 2);
        rows.push({ key: s.name, color: s.color, value: (tipFmt || yFmt)(p.y), y: p.y, extra: p.extra });
      }
      rows.sort((a, b) => b.y - a.y);
      const extra = series.length === 1 && rows[0] && rows[0].extra ? rows[0].extra : [];
      showTip(ev, String(xn), rows.concat(extra));
    })
    .on("pointerleave", () => { cross.style("opacity", 0); dots.selectAll("*").remove(); hideTip(); });
  svg.attr("aria-label", series.map(s => s.name).join(", "));
}

/* ------------------------------------------------------------------ tall segmented bars (one whole per row) */
function segBars(el, { rows, keys, fmt = pc, labelW = 96, rowH = 28, gapY = 10, minLabel = 34, highlight }) {
  const height = rows.length * (rowH + gapY) + 4;
  const { svg, g, w } = frame(el, height, { t: 2, r: 4, b: 2, l: labelW });
  rows.forEach((r, i) => {
    const y0 = i * (rowH + gapY);
    const tot = d3.sum(keys, k => r.parts[k.key] || 0);
    g.append("text").attr("x", -10).attr("y", y0 + rowH / 2).attr("dy", "0.32em").attr("text-anchor", "end")
      .attr("class", highlight && highlight(r) ? "lbl-strong" : "lbl").text(r.label);
    let x0 = 0;
    keys.forEach((k, j) => {
      const v = r.parts[k.key] || 0; if (!v) return;
      const bw = w * v / tot; const gap = (x0 + bw < w - 0.5) ? 2 : 0;
      const col = css(k.cssVar);
      g.append("rect").attr("x", x0).attr("y", y0).attr("width", Math.max(0, bw - gap)).attr("height", rowH)
        .attr("rx", 4).style("fill", col)
        .on("pointermove", ev => showTip(ev, r.label, keys.map(kk => ({ key: kk.name, color: css(kk.cssVar), box: true,
          value: fmt(100 * (r.parts[kk.key] || 0) / tot) + (r.counts ? "  (" + f0(r.counts[kk.key] || 0) + ")" : "") }))))
        .on("pointerleave", hideTip);
      const label = fmt(100 * v / tot).replace(".0%", "%");
      if (bw - gap > Math.max(minLabel, label.length * 7 + 10))
        g.append("text").attr("x", x0 + 6).attr("y", y0 + rowH / 2).attr("dy", "0.32em").attr("pointer-events", "none")
          .style("fill", inkOn(col)).style("font-size", "12px").text(label);
      x0 += bw;
    });
  });
  svg.attr("aria-label", "Segmented bars: " + rows.map(r => r.label).join(", "));
}

/* ------------------------------------------------------------------ dumbbell (two values per row) */
function dumbbell(el, { rows, a, b, fmt = pc, labelW = 100, rowH = 22, xDomain, highlight }) {
  const height = rows.length * rowH + 34;
  const { svg, g, w, h } = frame(el, height, { t: 6, r: 52, b: 26, l: labelW });
  const vals = rows.flatMap(r => [r.a, r.b]);
  const x = d3.scaleLinear().domain(xDomain || [d3.min(vals), d3.max(vals)]).nice().range([0, w]);
  const ax = g.append("g").attr("class", "grid");
  for (const t of x.ticks(5)) {
    ax.append("line").attr("x1", x(t)).attr("x2", x(t)).attr("y1", 0).attr("y2", h);
    ax.append("text").attr("x", x(t)).attr("y", h + 18).attr("text-anchor", "middle").attr("class", "tick").text(fmt(t).replace(".0%", "%"));
  }
  rows.forEach((r, i) => {
    const yy = i * rowH + rowH / 2; const hl = highlight && highlight(r);
    if (hl) g.append("rect").attr("x", -labelW).attr("y", yy - rowH / 2).attr("width", w + labelW + 52).attr("height", rowH).attr("rx", 4).style("fill", "var(--accent-wash)");
    g.append("text").attr("x", -10).attr("y", yy).attr("dy", "0.32em").attr("text-anchor", "end").attr("class", hl ? "lbl-strong" : "lbl").text(r.label);
    g.append("line").attr("x1", x(r.a)).attr("x2", x(r.b)).attr("y1", yy).attr("y2", yy).style("stroke", "var(--axis)").attr("stroke-width", 2);
    g.append("circle").attr("cx", x(r.a)).attr("cy", yy).attr("r", 4.5).style("fill", a.color).style("stroke", "var(--surface)").attr("stroke-width", 2);
    g.append("circle").attr("cx", x(r.b)).attr("cy", yy).attr("r", 4.5).style("fill", b.color).style("stroke", "var(--surface)").attr("stroke-width", 2);
    g.append("text").attr("x", Math.max(x(r.a), x(r.b)) + 9).attr("y", yy).attr("dy", "0.32em").attr("class", "lbl").style("font-size", "11.5px").text(fmt(r.b).replace(".0%", "%"));
    g.append("rect").attr("class", "hit").attr("x", -labelW).attr("y", yy - rowH / 2).attr("width", w + labelW + 52).attr("height", rowH)
      .on("pointermove", ev => showTip(ev, r.label, [
        { key: b.name, color: b.color, value: fmt(r.b) }, { key: a.name, color: a.color, value: fmt(r.a) },
        { key: "Change", value: r.b - r.a >= 0 ? "+" + f1(r.b - r.a) : "−" + f1(r.a - r.b) }]))
      .on("pointerleave", hideTip)
      .on("click", () => { if (r.county) setCounty(state.county === r.county ? "" : r.county); });
  });
  svg.attr("aria-label", `${a.name} vs ${b.name}`);
}

/* ================================================================== data prep */
const fleet = D.fleet.filter(d => d.private_cars != null);
const hhState = D.households_cars_state;
const hhCounty = D.households_cars_county;
const hhSettle = D.households_cars_settlement;
const twoPlus = (rows, year, filt = () => true) => d3.sum(rows.filter(d => d.year === year && filt(d) && (d.cars === "2" || d.cars === "3+")), d => d.share_pct);
const share = (rows, year, cars, filt = () => true) => d3.sum(rows.filter(d => d.year === year && d.cars === cars && filt(d)), d => d.share_pct);
const counties = Array.from(new Set(hhCounty.map(d => d.county))).sort();
const CARKEYS = [
  { key: "0", name: "No car", cssVar: "--muted" }, { key: "1", name: "1 car", cssVar: "--c0" },
  { key: "2", name: "2 cars", cssVar: "--c2" }, { key: "3+", name: "3 or more", cssVar: "--c3" }];
const MODES = [
  { key: "Car driver", cssVar: "--s1" }, { key: "Car passenger", cssVar: "--s2" }, { key: "Bus", cssVar: "--s3" },
  { key: "Rail / Luas", cssVar: "--s4" }, { key: "Walk", cssVar: "--s5" }, { key: "Cycle", cssVar: "--s6" },
  { key: "Other", cssVar: "--s7" }, { key: "Work from home", cssVar: "--muted" }].map(m => ({ ...m, name: m.key }));
function commuteCarShare(year) {
  const r = D.modal_commute.filter(d => d.year === year && (d.mode === "Car driver" || d.mode === "Car passenger"));
  return d3.sum(r, d => d.share_travelling_pct);
}
function setCounty(c) { state.county = c; $("#f-county").value = c; pushState(); renderAll(); }

/* ================================================================== KPIs */
function renderKPIs() {
  const el = $("#kpis"); el.replaceChildren();
  const lastF = fleet[fleet.length - 1], f2000 = fleet.find(d => d.year === 2000);
  const peak = d3.greatest(D.modal_commute.map(d => d.year).filter((v, i, a) => a.indexOf(v) === i), y => commuteCarShare(y));
  const tiles = [
    { hero: true, label: "Households with 2 or more cars, 2022", value: pc(twoPlus(hhState, 2022)),
      delta: [pts(twoPlus(hhState, 2022) - twoPlus(hhState, 2002)), ` since 2002 (${pc(twoPlus(hhState, 2002))})`] },
    { label: `Licensed private cars, ${lastF.year}`, value: mill(lastF.private_cars).replace(" million", "M"),
      delta: ["+" + f0(100 * (lastF.private_cars / f2000.private_cars - 1)) + "%", " since 2000"] },
    { label: `Cars per 1,000 adults, ${lastF.year}`, value: f0(lastF.cars_per_1000_adults),
      delta: [f0(f2000.cars_per_1000_adults), " in 2000"] },
    { label: "Households with no car, 2022", value: pc(share(hhState, 2022, "0")),
      delta: [pc(share(hhState, 2002, "0")), " in 2002"] },
    { label: "Commuters who travel by car, 2022", value: pc(commuteCarShare(2022)),
      delta: [pc(commuteCarShare(d3.min(D.modal_commute, d => d.year))), ` in ${d3.min(D.modal_commute, d => d.year)}; peak ${pc(commuteCarShare(peak))} in ${peak}`] },
  ];
  for (const t of tiles) {
    const d = document.createElement("div"); d.className = "kpi" + (t.hero ? " hero" : "");
    const l = document.createElement("div"); l.className = "label"; l.textContent = t.label;
    const v = document.createElement("div"); v.className = "value"; v.textContent = t.value;
    const dl = document.createElement("div"); dl.className = "delta"; const b = document.createElement("b"); b.textContent = t.delta[0];
    dl.append(b, document.createTextNode(t.delta[1]));
    d.append(l, v, dl); el.append(d);
  }
}

/* ================================================================== 1. ownership over time */
function renderFleet() {
  const el = card("fleet", {
    title: "Private cars under licence, and cars per 1,000 adults",
    sub: "Cars under current licence at year end, 1985 onwards. Adults are people aged 15 and over.",
    take: (() => { const pk = d3.greatest(fleet.filter(d => d.year <= 2012), d => d.cars_per_1000_adults); const l = fleet[fleet.length - 1];
      return `Cars per adult peaked at ${f0(pk.cars_per_1000_adults)} per 1,000 in ${pk.year} and only passed that level again in ${fleet.find(d => d.year > pk.year && d.cars_per_1000_adults > pk.cars_per_1000_adults).year}. The fleet itself kept growing with the population, to ${mill(l.private_cars)} in ${l.year}.`; })(),
    source: "EIIEEA25, TTA02, PEA01",
    table: { cols: ["Year", "Private cars", "Population 15+", "Cars per 1,000 adults", "Cars per 1,000 people"],
      rows: fleet.map(d => [d.year, f0(d.private_cars), f0(d.population_15plus), f0(d.cars_per_1000_adults), f0(d.cars_per_1000)]) },
  });
  const two = document.createElement("div"); two.style.display = "grid"; two.style.gridTemplateColumns = "repeat(auto-fit, minmax(300px, 1fr))"; two.style.gap = "18px";
  const a = document.createElement("div"), b = document.createElement("div"); two.append(a, b); el.append(two);
  const cap = (t, s) => { const d = document.createElement("div"); d.className = "sub"; d.style.margin = "0 0 4px"; d.textContent = t; s.append(d); };
  cap("Licensed private cars (millions)", a); cap("Cars per 1,000 adults", b);
  const ca = document.createElement("div"); a.append(ca); const cb = document.createElement("div"); b.append(cb);
  lineChart(ca, { series: [{ name: "Private cars", color: css("--s1"), values: fleet.map(d => ({ x: d.year, y: d.private_cars,
      extra: [{ key: "Cars per 1,000 adults", value: f0(d.cars_per_1000_adults) }] })) }],
    yFmt: v => d3.format(".1f")(v / 1e6), tipFmt: v => mill(v), endLabels: false, height: 230, m: { t: 12, r: 16, b: 28, l: 40 } });
  lineChart(cb, { series: [{ name: "Cars per 1,000 adults", color: css("--s1"), values: fleet.map(d => ({ x: d.year, y: d.cars_per_1000_adults,
      extra: [{ key: "Private cars", value: f0(d.private_cars) }] })) }],
    yFmt: f0, endLabels: false, height: 230, m: { t: 12, r: 16, b: 28, l: 40 },
    annotate: (g, x, y) => {
      const pk = d3.greatest(fleet.filter(d => d.year <= 2012), d => d.cars_per_1000_adults);
      g.append("text").attr("x", x(pk.year)).attr("y", y(pk.cars_per_1000_adults) - 10).attr("text-anchor", "middle").attr("class", "lbl").text(`${pk.year}: ${f0(pk.cars_per_1000_adults)}`);
      const l = fleet[fleet.length - 1];
      g.append("text").attr("x", x(l.year)).attr("y", y(l.cars_per_1000_adults) - 10).attr("text-anchor", "end").attr("class", "lbl-strong").text(`${l.year}: ${f0(l.cars_per_1000_adults)}`);
    } });
}

function renderRegistrations() {
  const rows = D.fleet.filter(d => d.new_cars_registered != null);
  const el = card("registrations", {
    title: "Cars entering the fleet: new and used imports",
    sub: "Private cars licensed for the first time in Ireland each year",
    take: (() => { const mx = d3.greatest(rows, d => d.used_imports_registered); const l = rows[rows.length - 1];
      return `Used imports, mostly from the UK, peaked at ${f0(mx.used_imports_registered)} in ${mx.year}. After Brexit they fell back, to ${f0(l.used_imports_registered)} in ${l.year}.`; })(),
    legend: [{ name: "New cars", color: css("--s1") }, { name: "Used imports", color: css("--s2") }],
    source: "TEA02",
    table: { cols: ["Year", "New", "Used imports", "Total"], rows: rows.map(d => [d.year, f0(d.new_cars_registered), f0(d.used_imports_registered), f0(d.new_cars_registered + d.used_imports_registered)]) },
  });
  const { svg, g, w, h } = frame(el, 250, { t: 12, r: 8, b: 28, l: 44 });
  const x = d3.scaleBand().domain(rows.map(d => d.year)).range([0, w]).padding(0.3);
  const y = d3.scaleLinear().domain([0, d3.max(rows, d => d.new_cars_registered + d.used_imports_registered)]).nice().range([h, 0]);
  yGrid(g, y, w, short);
  const yrs = rows.map(d => d.year).filter(yy => yy % 4 === 2);
  const ax = g.append("g").attr("class", "axis"); ax.append("line").attr("x1", 0).attr("x2", w).attr("y1", h).attr("y2", h);
  for (const t of yrs) ax.append("text").attr("x", x(t) + x.bandwidth() / 2).attr("y", h + 18).attr("text-anchor", "middle").attr("class", "tick").text(t);
  const bw = Math.min(24, x.bandwidth());
  for (const d of rows) {
    const cx = x(d.year) + (x.bandwidth() - bw) / 2;
    const yN = y(d.new_cars_registered), yT = y(d.new_cars_registered + d.used_imports_registered);
    g.append("path").attr("d", roundTop(cx, yN, bw, h - yN, 0)).style("fill", css("--s1"));
    g.append("path").attr("d", roundTop(cx, yT, bw, Math.max(0, yN - yT - 2), 4)).style("fill", css("--s2"));
    g.append("rect").attr("class", "hit").attr("x", x(d.year)).attr("width", x.step()).attr("y", 0).attr("height", h)
      .on("pointermove", ev => showTip(ev, String(d.year), [{ key: "New cars", color: css("--s1"), box: true, value: f0(d.new_cars_registered) },
        { key: "Used imports", color: css("--s2"), box: true, value: f0(d.used_imports_registered) }, { key: "Total", value: f0(d.new_cars_registered + d.used_imports_registered) }]))
      .on("pointerleave", hideTip);
  }
  svg.attr("aria-label", "Stacked columns of new and used cars registered by year");
}
function roundTop(x, y, w, h, r) {
  if (h <= 0) return "";
  r = Math.min(r, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

function renderLicences() {
  const rows = D.fleet.filter(d => d.full_licences != null && d.private_cars != null);
  const base = rows[0];
  const el = card("licences", {
    title: "Licence holders and cars, indexed",
    sub: `Full driving licences and licensed private cars, ${base.year} = 100`,
    take: `Since ${base.year} the number of full licence holders has grown by ${f0(100 * (rows[rows.length - 1].full_licences / base.full_licences - 1))}%, faster than the car fleet (${f0(100 * (rows[rows.length - 1].private_cars / base.private_cars - 1))}%). Each car is now shared by more potential drivers.`,
    source: "ROA04, EIIEEA25, TTA02",
    table: { cols: ["Year", "Full licences", "Private cars", "Licences per car"], rows: rows.map(d => [d.year, f0(d.full_licences), f0(d.private_cars), d3.format(".2f")(d.full_licences / d.private_cars)]) },
  });
  lineChart(el, { series: [
      { name: "Full licences", color: css("--s1"), values: rows.map(d => ({ x: d.year, y: 100 * d.full_licences / base.full_licences })) },
      { name: "Private cars", color: css("--s2"), values: rows.map(d => ({ x: d.year, y: 100 * d.private_cars / base.private_cars })) }],
    yFmt: f0, yDomain: [90, 140], height: 250, ref: { y: 100, label: `${base.year} level`, below: true } });
}

/* ================================================================== 2. households */
function renderHHStack() {
  const rows = CENSUS.map(y => ({ label: String(y), parts: Object.fromEntries(CARKEYS.map(k => [k.key, share(hhState, y, k.key)])),
    counts: Object.fromEntries(CARKEYS.map(k => [k.key, d3.sum(hhState.filter(d => d.year === y && d.cars === k.key), d => d.households)])) }));
  const el = card("hhStack", {
    title: "Households by number of cars, Ireland",
    sub: "Share of private households, Census 2002 to 2022",
    take: `The share of households with two or more cars rose from ${pc(twoPlus(hhState, 2002))} to ${pc(twoPlus(hhState, 2022))}, and the share with none fell from ${pc(share(hhState, 2002, "0"))} to ${pc(share(hhState, 2022, "0"))}. In 2022, ${f0(d3.sum(hhState.filter(d => d.year === 2022 && d.cars !== "0" && d.cars !== "1"), d => d.households))} households had two or more cars.`,
    legend: CARKEYS.map(k => ({ name: k.name, color: css(k.cssVar) })),
    source: "B0922, C1222, EZ046, F1053",
    table: { cols: ["Year", ...CARKEYS.map(k => k.name), "Households"], rows: rows.map(r => [r.label, ...CARKEYS.map(k => pc(r.parts[k.key])), f0(d3.sum(Object.values(r.counts)))]) },
  });
  segBars(el, { rows, keys: CARKEYS, labelW: 48, highlight: r => +r.label === state.year });
}

function renderTownRural() {
  const tr = hhSettle.filter(d => d.scheme === "town_rural");
  const groups = [["Rural & small towns", "--s1"], ["Towns (1,500+)", "--s2"]];
  const series = groups.map(([g, c]) => ({ name: g, color: css(c), values: CENSUS.map(y => ({ x: y, y: twoPlus(tr, y, d => d.group === g) })) }));
  series.push({ name: "Ireland", color: css("--s3"), values: CENSUS.map(y => ({ x: y, y: twoPlus(hhState, y) })) });
  const r22 = series[0].values[4].y, t22 = series[1].values[4].y;
  const el = card("townRural", {
    title: "Two-plus car households: towns and rural areas",
    sub: "Share of households with 2 or more cars",
    take: `In rural areas and small towns, ${pc(r22)} of households had two or more cars in 2022, compared with ${pc(t22)} in towns of 1,500 people or more.`,
    source: "B0922, C1222, EZ046, F1053",
    table: { cols: ["Year", ...series.map(s => s.name)], rows: CENSUS.map((y, i) => [y, ...series.map(s => pc(s.values[i].y))]) },
  });
  lineChart(el, { series, yFmt: v => v + "%", tipFmt: pc, yDomain: [20, 65], xTicks: CENSUS, height: 260 });
}

function geoFeatures() {
  // d3 expects clockwise exterior rings; fix any polygon that would otherwise cover the globe.
  const fc = JSON.parse(JSON.stringify(D.geo));
  const fix = poly => { if (d3.geoArea({ type: "Polygon", coordinates: poly }) > 2 * Math.PI) poly.forEach(r => r.reverse()); };
  for (const f of fc.features) {
    if (f.geometry.type === "Polygon") fix(f.geometry.coordinates); else f.geometry.coordinates.forEach(fix);
  }
  return fc;
}
const GEO = geoFeatures();
function renderMap() {
  const yr = state.year;
  const val = c => twoPlus(hhCounty, yr, d => d.county === c);
  const all = hhCounty.filter(d => d.cars === "2" || d.cars === "3+");
  const ext = d3.extent(Array.from(d3.rollup(all, v => d3.sum(v, d => d.share_pct), d => d.year + d.county).values()));
  const ramp = d3.piecewise(d3.interpolateRgb, ["--q1", "--q2", "--q3", "--q4", "--q5"].map(css));
  const color = v => ramp((v - ext[0]) / (ext[1] - ext[0]));
  const ranked = counties.map(c => ({ c, v: val(c) })).sort((a, b) => b.v - a.v);
  const el = card("map", {
    title: `Two-plus car households by county, ${yr}`,
    sub: "Share of households with 2 or more cars. Colour scale fixed across years. Click a county to highlight it.",
    take: `Highest: ${ranked[0].c} (${pc(ranked[0].v)}), ${ranked[1].c} (${pc(ranked[1].v)}). Lowest: Dublin (${pc(val("Dublin"))}), ${ranked[ranked.length - 2].c} (${pc(ranked[ranked.length - 2].v)}).`,
    source: "B0922, C1222, SAP2011/2016/2022 T15T1CTY",
    table: { cols: ["County", `${yr}`, "2002"], rows: ranked.map(r => [r.c, pc(r.v), pc(twoPlus(hhCounty, 2002, d => d.county === r.c))]) },
  });
  const W = Math.max(260, el.clientWidth);
  const proj = d3.geoMercator().fitWidth(Math.min(W - 110, 360), GEO);
  const path = d3.geoPath(proj);
  const H = Math.ceil(path.bounds(GEO)[1][1]) + 6;
  const svg = d3.select(el).append("svg").attr("width", W).attr("height", H).attr("role", "img").attr("aria-label", "Map of counties");
  svg.append("g").selectAll("path").data(GEO.features).join("path").attr("d", path)
    .style("fill", f => color(val(f.properties.county))).style("stroke", "var(--surface)").attr("stroke-width", 1)
    .style("cursor", "pointer")
    .on("pointermove", (ev, f) => { const c = f.properties.county; const v0 = twoPlus(hhCounty, 2002, d => d.county === c);
      showTip(ev, c, [{ key: `2+ cars, ${yr}`, value: pc(val(c)) }, { key: "2+ cars, 2002", value: pc(v0) }, { key: "No car, " + yr, value: pc(share(hhCounty, yr, "0", d => d.county === c)) }]); })
    .on("pointerleave", hideTip)
    .on("click", (ev, f) => setCounty(state.county === f.properties.county ? "" : f.properties.county));
  if (state.county) {
    const fs = { type: "FeatureCollection", features: GEO.features.filter(f => f.properties.county === state.county) };
    svg.append("path").datum(fs).attr("d", path).attr("fill", "none").style("stroke", "var(--ink)").attr("stroke-width", 2).attr("pointer-events", "none");
  }
  // gradient legend
  const lg = svg.append("g").attr("transform", `translate(${Math.min(W - 92, 400)},${H / 2 - 70})`);
  const id = "grad-map";
  const gr = svg.append("defs").append("linearGradient").attr("id", id).attr("x1", 0).attr("x2", 0).attr("y1", 1).attr("y2", 0);
  d3.range(0, 1.01, 0.25).forEach(t => gr.append("stop").attr("offset", t).attr("stop-color", color(ext[0] + t * (ext[1] - ext[0]))));
  lg.append("rect").attr("width", 12).attr("height", 140).attr("rx", 3).attr("fill", `url(#${id})`);
  const ly = d3.scaleLinear().domain(ext).range([140, 0]);
  for (const t of ly.ticks(4)) lg.append("text").attr("x", 18).attr("y", ly(t)).attr("dy", "0.32em").text(t + "%");
}

function renderCountyDumbbell() {
  const yb = state.year === 2002 ? 2022 : state.year;
  const rows = counties.map(c => ({ label: c, county: c, a: twoPlus(hhCounty, 2002, d => d.county === c), b: twoPlus(hhCounty, yb, d => d.county === c) }))
    .sort((p, q) => q.b - p.b);
  const up = rows.slice().sort((p, q) => (q.b - q.a) - (p.b - p.a));
  const el = card("countyDumbbell", {
    title: `Change in two-plus car households, 2002 to ${yb}`,
    sub: "Share of households with 2 or more cars, by county",
    take: `${rows.every(r => r.b > r.a) ? "Every county rose." : `${rows.filter(r => r.b > r.a).length} of ${rows.length} counties rose.`} The biggest increases were in ${up[0].label} (+${f1(up[0].b - up[0].a)} pts) and ${up[1].label} (+${f1(up[1].b - up[1].a)}); the smallest was in ${up[up.length - 1].label} (+${f1(up[up.length - 1].b - up[up.length - 1].a)}).`,
    legend: [{ name: "2002", color: css("--muted") }, { name: String(yb), color: css("--s1") }],
    source: "B0922, SAP T15T1CTY",
    table: { cols: ["County", "2002", String(yb), "Change (pts)"], rows: rows.map(r => [r.label, pc(r.a), pc(r.b), f1(r.b - r.a)]) },
  });
  dumbbell(el, { rows, a: { name: "2002", color: css("--muted") }, b: { name: String(yb), color: css("--s1") }, labelW: 86, rowH: 19,
    highlight: r => r.county === state.county });
}

function renderSettlement() {
  const ss = hhSettle.filter(d => d.scheme === "settlement");
  const yrs = Array.from(new Set(ss.map(d => d.year)));
  const yr = yrs.includes(state.year) ? state.year : 2022;
  const order = ["Dublin city & suburbs", "Other cities", "Large towns (5,000+)", "Small towns (under 5,000)", "Rural (outside towns)"];
  const rows = order.map(g => ({ label: g, parts: Object.fromEntries(CARKEYS.map(k => [k.key, share(ss, yr, k.key, d => d.group === g)])),
    counts: Object.fromEntries(CARKEYS.map(k => [k.key, d3.sum(ss.filter(d => d.year === yr && d.group === g && d.cars === k.key), d => d.households)])) }));
  const rural = rows[4].parts, dub = rows[0].parts;
  const el = card("settlement", {
    title: `Cars per household by type of place, ${yr}`,
    sub: (yr !== state.year ? `Town-size data starts in 2011, so this shows 2022. ` : "") + "Share of private households. Other cities are Cork, Limerick, Galway and Waterford.",
    take: `Outside towns, ${pc(rural["2"] + rural["3+"])} of households have two or more cars and only ${pc(rural["0"])} have none. In Dublin city and suburbs, ${pc(dub["0"])} have no car.`,
    legend: CARKEYS.map(k => ({ name: k.name, color: css(k.cssVar) })),
    source: "EZ046, F1053",
    table: { cols: ["Type of place", ...CARKEYS.map(k => k.name), "Households"], rows: rows.map(r => [r.label, ...CARKEYS.map(k => pc(r.parts[k.key])), f0(d3.sum(Object.values(r.counts)))]) },
  });
  segBars(el, { rows, keys: CARKEYS, labelW: 170 });
}

/* ================================================================== 3. drivers */
function renderIndex() {
  const rows = D.drivers_national.filter(d => d.cars_per_1000_adults != null && d.real_disposable_income_per_person != null && d.persons_at_work_000 != null);
  const s = [
    ["People at work", "persons_at_work_000_idx2000", "--s1"],
    ["Real income per person", "real_disposable_income_per_person_idx2000", "--s2"],
    ["Cars per adult", "cars_per_1000_adults_idx2000", "--s3"]].map(([n, k, c]) => ({ name: n, color: css(c), values: rows.map(d => ({ x: d.year, y: d[k] })) }));
  const corr = (a, b) => { const x = rows.map(d => d[a]), y = rows.map(d => d[b]); const mx = d3.mean(x), my = d3.mean(y);
    return d3.sum(x, (v, i) => (v - mx) * (y[i] - my)) / Math.sqrt(d3.sum(x, v => (v - mx) ** 2) * d3.sum(y, v => (v - my) ** 2)); };
  const el = card("index", {
    title: "Cars, jobs and incomes, 2000 = 100",
    sub: "Cars per adult against people at work and real disposable income per person",
    take: `Cars per adult rose with jobs and incomes to 2008 and fell when both fell. Across 2000 to ${rows[rows.length - 1].year}, the correlation of its yearly values is ${d3.format(".2f")(corr("cars_per_1000_adults", "persons_at_work_000"))} with employment and ${d3.format(".2f")(corr("cars_per_1000_adults", "real_disposable_income_per_person"))} with real income.`,
    source: "EIIEEA25, PEA01, RAA02, CPA07",
    table: { cols: ["Year", ...s.map(x => x.name)], rows: rows.map((d, i) => [d.year, ...s.map(x => f0(x.values[i].y))]) },
  });
  lineChart(el, { series: s, yFmt: f0, yDomain: [90, 160], height: 270, ref: { y: 100, label: "2000 level", below: true } });
}

function renderFuel() {
  const rows = D.drivers_national.filter(d => d.cpi_petrol != null);
  const s = [["Diesel", "cpi_diesel_real_idx2000", "--s1"], ["Petrol", "cpi_petrol_real_idx2000", "--s2"], ["All transport", "cpi_transport_real_idx2000", "--s3"]]
    .map(([n, k, c]) => ({ name: n, color: css(c), values: rows.map(d => ({ x: d.year, y: d[k] })) }));
  const el = card("fuel", {
    title: "Fuel and transport prices, relative to all prices",
    sub: "Consumer price index divided by the all-items CPI, 2000 = 100",
    take: "Fuel got much dearer in real terms after 2010 and spiked in 2022, but cars per adult barely moved. Price changes on this scale have had little visible effect on ownership.",
    source: "EIIEEA04, CPA07",
    table: { cols: ["Year", ...s.map(x => x.name)], rows: rows.map((d, i) => [d.year, ...s.map(x => f0(x.values[i].y))]) },
  });
  lineChart(el, { series: s, yFmt: f0, yDomain: [70, 160], height: 270, ref: { y: 100, label: "In line with all prices" } });
}

function pearson(pts) { const mx = d3.mean(pts, p => p.x), my = d3.mean(pts, p => p.y);
  return d3.sum(pts, p => (p.x - mx) * (p.y - my)) / Math.sqrt(d3.sum(pts, p => (p.x - mx) ** 2) * d3.sum(pts, p => (p.y - my) ** 2)); }
function renderScatter() {
  const [fk, fname, ffmt] = FACTORS.find(f => f[0] === state.factor);
  const pts = D.drivers_county.map(d => ({ c: d.county, x: d[fk], y: d.pct_two_plus, d }));
  const r = pearson(pts), r2 = pearson(pts.filter(p => p.c !== "Dublin"));
  const word = v => Math.abs(v) < 0.2 ? "no real" : Math.abs(v) < 0.4 ? "a weak" : Math.abs(v) < 0.6 ? "a moderate" : "a strong";
  const el = card("scatter", {
    title: "What goes with two-plus car households? County comparison",
    sub: `Each dot is a county. Vertical: share of households with 2 or more cars, 2022. Horizontal: ${fname}. Pick the factor in the filter row.`,
    take: `Correlation r = ${d3.format(".2f")(r)} across all 26 counties, or ${d3.format(".2f")(r2)} leaving out Dublin: ${word(r2)} ${r2 >= 0 ? "positive" : "negative"} link outside Dublin.`,
    source: "SAP2022 T15T1CTY, RAA02, CD112, SAP2022 T11T1CTY, MDSI84",
    table: { cols: ["County", "2+ cars, 2022", fname], rows: pts.slice().sort((a, b) => b.y - a.y).map(p => [p.c, pc(p.y), ffmt(p.x)]) },
  });
  const { svg, g, w, h } = frame(el, 300, { t: 12, r: 20, b: 40, l: 44 });
  const pad = ([a, b]) => [a - (b - a) * 0.06, b + (b - a) * 0.06];
  const x = d3.scaleLinear().domain(pad(d3.extent(pts, p => p.x))).nice().range([0, w]);
  const y = d3.scaleLinear().domain(pad(d3.extent(pts, p => p.y))).nice().range([h, 0]);
  yGrid(g, y, w, v => v + "%");
  const ax = g.append("g").attr("class", "axis"); ax.append("line").attr("x1", 0).attr("x2", w).attr("y1", h).attr("y2", h);
  for (const t of x.ticks(5)) ax.append("text").attr("x", x(t)).attr("y", h + 18).attr("text-anchor", "middle").attr("class", "tick").text(fk.startsWith("disp") ? "€" + short(t) : fk.startsWith("km") ? t + " km" : t + "%");
  ax.append("text").attr("x", w).attr("y", h + 34).attr("text-anchor", "end").text(fname);
  const label = new Set(["Dublin", state.county, d3.greatest(pts, p => p.y).c, d3.least(pts, p => p.x).c, d3.greatest(pts, p => p.x).c].filter(Boolean));
  for (const p of pts) {
    const sel = p.c === state.county;
    g.append("circle").attr("cx", x(p.x)).attr("cy", y(p.y)).attr("r", sel ? 6 : 5).style("fill", css("--s1"))
      .style("stroke", sel ? "var(--ink)" : "var(--surface)").attr("stroke-width", 2);
  }
  for (const p of pts) if (label.has(p.c)) {
    const right = x(p.x) < w - 70;
    g.append("text").attr("x", x(p.x) + (right ? 9 : -9)).attr("y", y(p.y)).attr("dy", "0.32em").attr("text-anchor", right ? "start" : "end")
      .attr("class", p.c === state.county ? "lbl-strong" : "lbl").text(p.c);
  }
  const vor = d3.Delaunay.from(pts, p => x(p.x), p => y(p.y)).voronoi([-10, -10, w + 10, h + 10]);
  g.append("g").selectAll("path").data(pts).join("path").attr("class", "hit").attr("d", (p, i) => vor.renderCell(i))
    .style("cursor", "pointer")
    .on("pointermove", (ev, p) => showTip(ev, p.c, [{ key: "2+ cars, 2022", value: pc(p.y) }, { key: fname.replace(/ \(.*\)$/, ""), value: ffmt(p.x) }, { key: "No car, 2022", value: pc(p.d.pct_no_car) }]))
    .on("pointerleave", hideTip).on("click", (ev, p) => setCounty(state.county === p.c ? "" : p.c));
  svg.attr("aria-label", "Scatter of counties");
}

function renderLicenceAge() {
  const lr = D.licence_rates; const y0 = d3.min(lr, d => d.year), y1 = d3.max(lr, d => d.year);
  const rows = Array.from(new Set(lr.map(d => d.age_group))).map(a => ({ label: a.replace(" years", ""),
    a: lr.find(d => d.age_group === a && d.year === y0).pct_with_licence, b: lr.find(d => d.age_group === a && d.year === y1).pct_with_licence }));
  const old = rows[rows.length - 1];
  const el = card("licenceAge", {
    title: `Share of people with a full driving licence, ${y0} and ${y1}`,
    sub: "Full licences by age, divided by population of that age",
    take: `Older people are keeping their licences: among 70 to 79 year olds the share rose from ${pc(old.a)} to ${pc(old.b)}. As the population ages, this adds cars rather than removing them.`,
    legend: [{ name: String(y0), color: css("--muted") }, { name: String(y1), color: css("--s1") }],
    source: "ROA04, PEA01",
    table: { cols: ["Age", String(y0), String(y1)], rows: rows.map(r => [r.label, pc(r.a), pc(r.b)]) },
  });
  dumbbell(el, { rows, a: { name: String(y0), color: css("--muted") }, b: { name: String(y1), color: css("--s1") }, labelW: 64, rowH: 30, xDomain: [50, 100] });
}

function renderSilc() {
  const s = D.silc_no_car;
  const mk = (area, status, name, c) => ({ name, color: css(c), values: s.filter(d => d.area === area && d.status === status).map(d => ({ x: d.year, y: d.pct })) });
  const series = [mk("Urban areas", "No, cannot afford", "Urban: can't afford a car", "--s1"), mk("Rural areas", "No, cannot afford", "Rural: can't afford a car", "--s2"), mk("State", "No, other reason", "No car, other reason (all)", "--s3")];
  const last = d3.max(s, d => d.year);
  const v = (a, st, y) => s.find(d => d.area === a && d.status === st && d.year === y).pct;
  const el = card("silc", {
    title: "Households without a car: can't afford, or choose not to",
    sub: `Survey on Income and Living Conditions, 2004 to ${last}, share of households`,
    take: `In ${last}, ${pc(v("Urban areas", "No, cannot afford", last))} of urban households and ${pc(v("Rural areas", "No, cannot afford", last))} of rural ones said they couldn't afford a car. Rural households rarely go without: ${pc(v("Rural areas", "Yes", last))} had a car, against ${pc(v("Urban areas", "Yes", last))} in urban areas. A further ${pc(v("State", "No, other reason", last))} of all households had no car for other reasons.`,
    source: "HAS04",
    table: { cols: ["Year", "Area", "Has a car", "Can't afford", "Other reason"], rows: Array.from(d3.group(s, d => d.year, d => d.area)).flatMap(([y, m]) => Array.from(m).map(([a, rs]) => [y, a,
      pc(rs.find(r => r.status === "Yes").pct), pc(rs.find(r => r.status === "No, cannot afford").pct), pc(rs.find(r => r.status === "No, other reason").pct)])) },
  });
  lineChart(el, { series, yFmt: v => v + "%", tipFmt: pc, yDomain: [0, 20], height: 250, m: { t: 12, r: 190, b: 28, l: 40 } });
}

/* ================================================================== 4. modal choice */
function renderCommute() {
  const mc = D.modal_commute; const years = Array.from(new Set(mc.map(d => d.year)));
  const keys = state.base === "all" ? MODES : MODES.filter(m => m.key !== "Work from home");
  const f = state.base === "all" ? "share_all_pct" : "share_travelling_pct";
  const rows = years.map(y => ({ label: String(y), parts: Object.fromEntries(keys.map(k => [k.key, (mc.find(d => d.year === y && d.mode === k.key) || {})[f] || 0])),
    counts: Object.fromEntries(keys.map(k => [k.key, (mc.find(d => d.year === y && d.mode === k.key) || {}).workers || 0])) }));
  const pk = d3.greatest(years, y => commuteCarShare(y));
  const el = card("commute", {
    title: `How people get to work, Census ${years[0]} to ${years[years.length - 1]}`,
    sub: state.base === "all" ? "Share of all people aged 15+ at work, including those working mainly from home" : "Share of people aged 15+ at work who travel to work (working from home excluded)",
    take: `Driving to work grew from ${pc(rows[0].parts["Car driver"])} of ${state.base === "all" ? "workers" : "commuters"} in ${years[0]} to ${pc(rows.find(r => +r.label === pk).parts["Car driver"])} in ${pk}, while walking and the bus shrank. By 2022, car and passenger together were ${pc(commuteCarShare(2022))} of people who travel, close to the ${pk} peak, and working from home had risen to ${pc(mc.find(d => d.year === 2022 && d.mode === "Work from home").share_all_pct)} of workers.`,
    legend: keys.map(k => ({ name: k.name, color: css(k.cssVar) })),
    source: "CNA01, SAP2022T11T1CTY",
    table: { cols: ["Year", ...keys.map(k => k.name)], rows: rows.map(r => [r.label, ...keys.map(k => pc(r.parts[k.key]))]) },
  });
  segBars(el, { rows, keys, labelW: 48, rowH: 28, gapY: 8, highlight: r => +r.label === state.year });
}

function renderNTS() {
  const n = D.modal_nts; const areas = [["Rural (thinly populated)", "--s1"], ["Towns & suburbs", "--s2"], ["Cities (densely populated)", "--s3"]];
  const car = (a, y) => d3.sum(n.filter(d => d.area === a && d.year === y && (d.mode === "Car driver" || d.mode === "Car passenger")), d => d.share_pct);
  const years = Array.from(new Set(n.map(d => d.year))).sort();
  const series = areas.map(([a, c]) => ({ name: a, color: css(c), values: years.map(y => ({ x: y, y: car(a, y) })) }));
  const y0 = years[0], y1 = years[years.length - 1];
  const el = card("nts", {
    title: "Share of all journeys made by car",
    sub: `National Travel Survey, adults' journeys, car driver plus passenger, ${y0} to ${y1}`,
    take: `For all trips, not just commuting, the car dominates: ${pc(car("All areas", y1))} of journeys in ${y1}, down from ${pc(car("All areas", y0))} in ${y0}. In rural areas it's ${pc(car("Rural (thinly populated)", y1))}.`,
    source: "NTA07, NTA08",
    table: { cols: ["Year", "Area", ...MODES.slice(0, 7).map(m => m.name)], rows: years.flatMap(y => ["All areas", ...areas.map(a => a[0])].map(a => [y, a,
      ...MODES.slice(0, 7).map(m => pc((n.find(d => d.year === y && d.area === a && d.mode === m.key) || {}).share_pct))])) },
  });
  lineChart(el, { series, yFmt: v => v + "%", tipFmt: pc, yDomain: [50, 90], xTicks: years, height: 260, m: { t: 12, r: 150, b: 28, l: 40 } });
}

function renderAccess() {
  const a = D.modal_by_car_access; const keys = MODES.slice(0, 7);
  const rows = ["Car(s) in household", "No car in household"].map(hh => ({ label: hh, parts: Object.fromEntries(keys.map(k => [k.key, (a.find(d => d.household === hh && d.mode === k.key) || {}).share_pct || 0])),
    counts: Object.fromEntries(keys.map(k => [k.key, (a.find(d => d.household === hh && d.mode === k.key) || {}).workers || 0])) }));
  const nc = rows[1].parts;
  const el = card("access", {
    title: "Commuting with and without a car at home, 2006",
    sub: "Share of people at work who travel to work, by whether their household has a car. Census 2006 is the latest Census that publishes this for workers only.",
    take: `Without a car at home, ${pc(nc.Walk)} of commuters walk and ${pc(nc.Bus + nc["Rail / Luas"])} take the bus or rail. Owning a car largely decides how people travel.`,
    legend: keys.map(k => ({ name: k.name, color: css(k.cssVar) })),
    source: "C1225 (Census 2006)",
    table: { cols: ["Household", ...keys.map(k => k.name)], rows: rows.map(r => [r.label, ...keys.map(k => pc(r.parts[k.key]))]) },
  });
  segBars(el, { rows, keys, labelW: 140, rowH: 28 });
}

/* ================================================================== sources, filters, render */
function renderSources() {
  $("#updated").textContent = D.updated;
  const t = document.createElement("table"); const hr = t.createTHead().insertRow();
  for (const c of ["Table", "Title", "CSO last updated"]) { const th = document.createElement("th"); th.textContent = c; hr.append(th); }
  const tb = t.createTBody();
  for (const s of D.sources) {
    const r = tb.insertRow(); const a = document.createElement("a"); a.href = "https://data.cso.ie/table/" + encodeURIComponent(s.code); a.textContent = s.code; a.target = "_blank"; a.rel = "noopener";
    r.insertCell().append(a); r.insertCell().textContent = s.title; r.insertCell().textContent = (s.updated || "").slice(0, 10);
  }
  $("#src").replaceChildren(t);
}
function setupFilters() {
  const ys = $("#f-year"); for (const y of CENSUS) ys.add(new Option(y, y)); ys.value = state.year;
  ys.onchange = () => { state.year = +ys.value; pushState(); renderAll(); };
  const cs = $("#f-county"); for (const c of counties) cs.add(new Option(c, c)); cs.value = state.county;
  cs.onchange = () => setCounty(cs.value);
  const fs = $("#f-factor"); for (const [k, n] of FACTORS) fs.add(new Option(n, k)); fs.value = state.factor;
  fs.onchange = () => { state.factor = fs.value; pushState(); renderAll(); };
  const seg = (id, key, after) => { const el = $(id); const sync = () => el.querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", b.dataset.v === state[key]));
    el.querySelectorAll("button").forEach(b => b.onclick = () => { state[key] = b.dataset.v; sync(); after(); }); sync(); };
  seg("#f-base", "base", () => { pushState(); renderAll(); });
  try { state.theme = localStorage.getItem("car-dash-theme") || "auto"; } catch (e) { /* storage unavailable */ }
  const applyTheme = () => { if (state.theme === "auto") delete root.dataset.theme; else root.dataset.theme = state.theme;
    try { localStorage.setItem("car-dash-theme", state.theme); } catch (e) { /* ignore */ } };
  applyTheme();
  seg("#f-theme", "theme", () => { applyTheme(); renderAll(); });
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { if (state.theme === "auto") renderAll(); });
}
const RENDER = [renderKPIs, renderFleet, renderRegistrations, renderLicences, renderHHStack, renderTownRural, renderMap, renderCountyDumbbell,
  renderSettlement, renderIndex, renderFuel, renderScatter, renderLicenceAge, renderSilc, renderCommute, renderNTS, renderAccess];
function renderAll() {
  hideTip();
  for (const f of RENDER) { try { f(); } catch (e) { console.error(f.name, e); } }
}
setupFilters(); renderSources(); renderAll();
let rt; addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(renderAll, 150); });
})();
