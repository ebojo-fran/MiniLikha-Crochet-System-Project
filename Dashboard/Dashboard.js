import { supabase } from "../lib/supabaseClient.js"

/* =========================================================================
   Dashboard — all data is loaded from Supabase; nothing is hard-coded.
   ========================================================================= */

const CONFIG = {
  lowStockThreshold: 10, // used only when an item has no reorder level of its own
  trailingMonths: 5,     // number of bars shown on each KPI card
  startYear: 2023,       // fixed sales reporting window: 2023 – 2026
  endYear: 2026,
  topN: 5,
  recentRows: 10,
  currency: "PHP",
  locale: "en-PH",
}

const TARGET_YEARS = Array.from(
  { length: CONFIG.endYear - CONFIG.startYear + 1 },
  (_, i) => String(CONFIG.startYear + i),
)

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
]
const MONTHS_SHORT = MONTHS.map((m) => m.slice(0, 3))

const CATEGORY_COLORS = [
  "#2563eb", "#16a34a", "#f59e0b", "#db2777", "#7c3aed", "#0891b2", "#94a3b8",
]
const YEAR_COLORS = ["#2563eb", "#f59e0b", "#16a34a", "#b42857"] // 2023 → 2024 → 2025 → 2026
const CANCELLED = new Set(["cancelled", "canceled", "void"])
const PENDING_STATUSES = new Set(["pending", "order placed", "processing"])
const NO_FILTERS = { year: "", quarter: "", month: "", category: "", product: "", from: "", to: "" }

const state = {
  products: [],
  lowStockProducts: [],
  materials: [],
  lowStockAlerts: [],
  lowStockFilter: "all",
  base: [],
  filters: { ...NO_FILTERS },
}
let picker
const $ = (id) => document.getElementById(id)

function toManilaDateStr(iso) {
  if (!iso) return ""
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10)
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(d)
  const y = parts.find((p) => p.type === "year")?.value
  const m = parts.find((p) => p.type === "month")?.value
  const day = parts.find((p) => p.type === "day")?.value
  return `${y}-${m}-${day}`
}

function statusPillClass(status) {
  const s = String(status ?? "").toLowerCase()
  if (CANCELLED.has(s)) return "cancelled"
  if (PENDING_STATUSES.has(s)) return "pending"
  return "completed"
}

/* -------------------------------------------------------------------------
   Normalisers — map Supabase rows to the shape Dashboard uses.
   ------------------------------------------------------------------------- */
function normalizeProduct(p, stockByProductId) {
  const status = p.product_status ? String(p.product_status).toLowerCase() : null
  const id = String(p.product_id)
  return {
    id,
    name: p.product_name ?? "Unnamed product",
    category: p.product_category ?? "Uncategorized",
    price: Number(p.product_price ?? 0),
    stock: stockByProductId.get(id) ?? 0,
    reorderLevel: p.lowstock_thereshold ?? null,
    active: status ? status === "active" : true,
  }
}

function normalizeMaterial(m) {
  return {
    id: String(m.id),
    name: m.material_name ?? "Unnamed material",
    unit: m.material_unit ?? "",
    stock: Number(m.variation_quantity ?? 0),
    reorderLevel: m["re-order_level"] ?? null,
  }
}

function normalizeTransaction(t, customerMap, detailsByTxId) {
  const rawItems = detailsByTxId.get(t.transaction_id) ?? []
  const items = rawItems.map((i) => {
    const quantity = Number(i.quantity ?? 0)
    const price = Number(i.unit_price ?? 0)
    return {
      productId: String(i.product_id),
      quantity,
      amount: quantity * price,
    }
  })

  const customer = customerMap.get(t.customer_id) ?? (t.customer_id != null ? `Customer #${t.customer_id}` : "Walk-in")
  const code = typeof t.txn_code === "string" ? t.txn_code.trim() : ""
  const statusLabel = t.order_status || "Order Placed"
  return {
    id: code || `#${t.transaction_id}`,
    txNumericId: t.transaction_id,
    date: toManilaDateStr(t.created_at),
    customer,
    customerKey: String(t.customer_id ?? customer),
    statusLabel,
    status: String(statusLabel).toLowerCase(),
    items,
    total: t.total_amount != null ? Number(t.total_amount) : items.reduce((s, i) => s + i.amount, 0),
  }
}

/* ---------------------------- Data loading ------------------------------- */
async function loadDashboardData() {
  const [productsRes, finishedRes, materialsRes, txRes, detailsRes, customersRes] = await Promise.all([
    supabase
      .from("product_management")
      .select("product_id, product_sku, product_name, product_category, product_price, lowstock_thereshold, product_status"),
    supabase
      .from("finished_goods")
      .select("id, product_id, variation_name, variation_quantity"),
    supabase
      .from("raw_materials")
      .select('id, material_SKU, material_name, material_category, material_unit, variation_quantity, "re-order_level", status'),
    supabase
      .from("transactions")
      .select("transaction_id, txn_code, customer_id, total_amount, order_status, created_at")
      .order("created_at", { ascending: false }),
    supabase
      .from("transaction_details")
      .select("detail_id, transaction_id, product_id, variation_name, quantity, unit_price"),
    supabase
      .from("customer_management")
      .select("customer_id, customer_name"),
  ])

  if (productsRes.error) throw productsRes.error
  if (txRes.error) throw txRes.error

  return {
    products: productsRes.data ?? [],
    finishedGoods: finishedRes.error ? [] : (finishedRes.data ?? []),
    materials: materialsRes.error ? null : (materialsRes.data ?? []),
    transactions: txRes.data ?? [],
    details: detailsRes.error ? [] : (detailsRes.data ?? []),
    customers: customersRes.error ? [] : (customersRes.data ?? []),
  }
}

/* ------------------------------ Formatting ------------------------------- */
const money = new Intl.NumberFormat(CONFIG.locale, {
  style: "currency",
  currency: CONFIG.currency,
  maximumFractionDigits: 0,
})
const compactNum = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 })
const peso = (n) => money.format(n)
const pesoCompact = (n) => `${money.format(0).replace(/[\d\s.,]/g, "")}${compactNum.format(n)}`
const plural = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`

/* ------------------------------ Filtering -------------------------------- */
function applyFilters() {
  const f = state.filters
  const byId = new Map(state.products.map((p) => [p.id, p]))

  return state.base.flatMap((t) => {
    if (f.from && (t.date < f.from || t.date > f.to)) return []
    if (f.year && t.date.slice(0, 4) !== f.year) return []
    const month = Number(t.date.slice(5, 7))
    if (f.month && month !== Number(f.month)) return []
    if (f.quarter && Math.ceil(month / 3) !== Number(f.quarter)) return []

    if (!f.category && !f.product) return [t]
    // Category/product filters keep only the matching lines and re-total the order
    const items = t.items.filter((i) => {
      const p = byId.get(i.productId)
      return (!f.category || p?.category === f.category) && (!f.product || i.productId === f.product)
    })
    if (!items.length) return []
    return [{ ...t, items, total: items.reduce((s, i) => s + i.amount, 0) }]
  })
}

/* ------------------------------ Analytics -------------------------------- */
const monthKey = (date) => date.slice(0, 7) // "YYYY-MM"
const isCounted = (t) => !CANCELLED.has(t.status)

function summarize(filtered) {
  const f = state.filters
  const byId = new Map(state.products.map((p) => [p.id, p]))
  const counted = filtered.filter(isCounted)

  const baseYears = TARGET_YEARS
  const years = f.year ? [f.year] : baseYears
  const monthly = Object.fromEntries(years.map((y) => [y, Array(12).fill(0)]))
  const quarterly = Object.fromEntries(years.map((y) => [y, Array(4).fill(0)]))
  const categories = new Map()
  const products = new Map()
  const customers = new Map()
  let revenue = 0

  for (const t of counted) {
    revenue += t.total
    const y = t.date.slice(0, 4)
    const m = Number(t.date.slice(5, 7)) - 1
    if (monthly[y]) {
      monthly[y][m] += t.total
      quarterly[y][Math.floor(m / 3)] += t.total
    }

    const c = customers.get(t.customerKey) ?? { name: t.customer, orders: 0, total: 0 }
    c.orders += 1
    c.total += t.total
    customers.set(t.customerKey, c)

    for (const i of t.items) {
      const p = byId.get(i.productId)
      const cat = p?.category ?? "Uncategorized"
      categories.set(cat, (categories.get(cat) ?? 0) + i.amount)
      const row = products.get(i.productId) ?? { name: p?.name ?? "Unknown product", qty: 0, total: 0 }
      row.qty += i.quantity
      row.total += i.amount
      products.set(i.productId, row)
    }
  }

  // Trailing months for the little bars on each KPI card
  const months = [...new Set(filtered.map((t) => monthKey(t.date)))].sort().slice(-CONFIG.trailingMonths)
  const buckets = months.map((m) => {
    const all = filtered.filter((t) => monthKey(t.date) === m)
    const ok = all.filter(isCounted)
    return {
      revenue: ok.reduce((s, t) => s + t.total, 0),
      orders: ok.length,
      customers: new Set(ok.map((t) => t.customerKey)).size,
      pending: all.filter((t) => PENDING_STATUSES.has(t.status)).length,
      products: new Set(ok.flatMap((t) => t.items.map((i) => i.productId))).size,
    }
  })

  const activeProducts = state.products.filter(
    (p) => p.active && (!f.category || p.category === f.category) && (!f.product || p.id === f.product),
  ).length

  const top = (map) => [...map.values()].sort((a, b) => b.total - a.total).slice(0, CONFIG.topN)

  return {
    revenue,
    orders: counted.length,
    customerCount: customers.size,
    pending: filtered.filter((t) => PENDING_STATUSES.has(t.status)).length,
    activeProducts,
    years,
    latestBaseYear: baseYears[baseYears.length - 1],
    monthly,
    quarterly,
    buckets,
    categories: [...categories].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value),
    topProducts: top(products),
    topCustomers: top(customers),
  }
}

function lowStock(items) {
  return items
    .filter((i) => i.stock <= (i.reorderLevel ?? CONFIG.lowStockThreshold))
    .sort((a, b) => a.stock - b.stock)
}

/* ------------------------------ DOM helpers ------------------------------ */
// Builds elements with textContent so database values are never parsed as HTML.
function el(tag, className, text) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

function emptyRow(list, message) {
  list.replaceChildren(el("li", "empty", message))
}

const SVG_NS = "http://www.w3.org/2000/svg"
function svg(tag, attrs = {}, text) {
  const node = document.createElementNS(SVG_NS, tag)
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v)
  if (text !== undefined) node.textContent = text
  return node
}

/* ------------------------------- Renderers ------------------------------- */
function renderKpi(id, value, bars) {
  const card = $(id)
  card.querySelector("[data-value]").textContent = value
  const max = Math.max(...bars, 1)
  card.querySelector("[data-bars]").replaceChildren(
    ...bars.map((v) => {
      const bar = el("span")
      bar.style.height = `${(v / max) * 100}%`
      return bar
    }),
  )
}

// Rounds the top of the y axis to a tidy number with 4 even steps
function niceScale(maxValue) {
  if (maxValue <= 0) return { max: 4, step: 1 }
  const raw = maxValue / 4
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)
  return { max: step * 4, step }
}

function drawChart(node, type, labels, series) {
  const W = 640, H = 250, L = 54, R = 14, T = 12, B = 28
  const pw = W - L - R
  const ph = H - T - B
  const peak = Math.max(0, ...series.flatMap((s) => s.values.filter((v) => v != null)))
  const { max, step } = niceScale(peak)
  const y = (v) => T + ph - (v / max) * ph
  const kids = []

  for (let v = 0; v <= max + 1e-9; v += step) {
    kids.push(svg("line", { x1: L, x2: W - R, y1: y(v), y2: y(v), class: "grid-line" }))
    kids.push(svg("text", { x: L - 8, y: y(v) + 4, "text-anchor": "end", class: "axis-label" }, pesoCompact(v)))
  }

  if (type === "line") {
    const x = (i) => L + (labels.length > 1 ? (i * pw) / (labels.length - 1) : pw / 2)
    labels.forEach((l, i) => kids.push(svg("text", { x: x(i), y: H - 8, "text-anchor": "middle", class: "axis-label" }, l)))
    for (const s of series) {
      let d = ""
      s.values.forEach((v, i) => {
        if (v == null) return
        d += `${d && s.values[i - 1] != null ? "L" : "M"}${x(i)} ${y(v)} `
      })
      kids.push(svg("path", { d, fill: "none", stroke: s.color, "stroke-width": 2.5, "stroke-linejoin": "round", "stroke-linecap": "round" }))
      s.values.forEach((v, i) => {
        if (v == null) return
        const dot = svg("circle", { cx: x(i), cy: y(v), r: 3.5, fill: s.color })
        dot.append(svg("title", {}, `${s.name} · ${labels[i]}: ${peso(v)}`))
        kids.push(dot)
      })
    }
  } else {
    const gw = pw / labels.length
    const bw = Math.min(30, (gw * 0.7) / series.length)
    labels.forEach((l, i) => {
      const cx = L + gw * i + gw / 2
      kids.push(svg("text", { x: cx, y: H - 8, "text-anchor": "middle", class: "axis-label" }, l))
      series.forEach((s, j) => {
        const v = s.values[i] ?? 0
        const bar = svg("rect", {
          x: cx - (series.length * bw) / 2 + j * bw + 1,
          y: y(v),
          width: Math.max(bw - 2, 1),
          height: Math.max(T + ph - y(v), 0),
          rx: 3,
          fill: s.color,
        })
        bar.append(svg("title", {}, `${s.name} · ${l}: ${peso(v)}`))
        kids.push(bar)
      })
    })
  }
  node.replaceChildren(...kids)
}

function renderLegend(listId, series) {
  $(listId).replaceChildren(
    ...series.map((s) => {
      const li = el("li")
      const sw = el("span", "swatch")
      sw.style.background = s.color
      li.append(sw, el("span", "", s.name))
      return li
    }),
  )
}

function renderCharts(s) {
  const colorOf = (i) => YEAR_COLORS[YEAR_COLORS.length - s.years.length + i] ?? YEAR_COLORS[0]
  const line = s.years.map((y, i) => ({
    name: y,
    color: colorOf(i),
    // don't draw the still-to-come months of the latest year as zero sales
    values: s.monthly[y].map((v, m, arr) => {
      if (y !== s.latestBaseYear) return v
      const last = arr.reduce((acc, val, idx) => (val > 0 ? idx : acc), -1)
      return m <= last ? v : null
    }),
  }))
  const bars = s.years.map((y, i) => ({ name: y, color: colorOf(i), values: s.quarterly[y] }))

  drawChart($("trend-chart"), "line", MONTHS_SHORT, line)
  drawChart($("quarter-chart"), "bar", ["Q1", "Q2", "Q3", "Q4"], bars)
  renderLegend("trend-legend", line)
  renderLegend("quarter-legend", bars)
  for (const id of ["trend-chart", "quarter-chart"]) {
    $(id).parentElement.querySelector(".chart-empty").hidden = s.revenue > 0
  }
}

function renderDonut(categories) {
  const chart = $("donut")
  const legend = $("donut-legend")
  const total = categories.reduce((sum, c) => sum + c.value, 0)
  chart.replaceChildren()

  if (!total) {
    emptyRow(legend, "No sales recorded yet.")
    return
  }

  // Fold anything past the 6th category into "Other"
  const shown = categories.slice(0, 6)
  const rest = categories.slice(6).reduce((sum, c) => sum + c.value, 0)
  if (rest) shown.push({ name: "Other", value: rest })

  const r = 45
  const circumference = 2 * Math.PI * r
  let offset = 0

  chart.append(svg("circle", { cx: 60, cy: 60, r, fill: "none", stroke: "var(--line)", "stroke-width": 16 }))
  shown.forEach((c, i) => {
    const len = (c.value / total) * circumference
    chart.append(
      svg("circle", {
        cx: 60, cy: 60, r,
        fill: "none",
        stroke: CATEGORY_COLORS[i % CATEGORY_COLORS.length],
        "stroke-width": 16,
        "stroke-dasharray": `${len} ${circumference - len}`,
        "stroke-dashoffset": -offset,
        transform: "rotate(-90 60 60)",
      }),
    )
    offset += len
  })

  chart.append(
    svg("text", { x: 60, y: 60, "text-anchor": "middle", class: "donut-total" }, peso(total)),
    svg("text", { x: 60, y: 71, "text-anchor": "middle", class: "donut-caption" }, "Total"),
  )

  legend.replaceChildren(
    ...shown.map((c, i) => {
      const li = el("li")
      const swatch = el("span", "swatch")
      swatch.style.background = CATEGORY_COLORS[i % CATEGORY_COLORS.length]
      li.append(swatch, el("span", "", c.name), el("span", "pct", `${((c.value / total) * 100).toFixed(1)}%`))
      return li
    }),
  )
}

function renderRanking(listId, rows, metaOf, emptyMsg) {
  const list = $(listId)
  if (!rows.length) return emptyRow(list, emptyMsg)
  list.replaceChildren(
    ...rows.map((r, i) => {
      const li = el("li")
      const info = el("div")
      const name = el("div", "cust-name", r.name)
      name.title = r.name
      info.append(name, el("div", "cust-meta", metaOf(r)))
      li.append(el("span", "rank", String(i + 1)), info, el("span", "cust-total", peso(r.total)))
      return li
    }),
  )
}

function renderLowStockAlerts() {
  const list = $("low-stock-list")
  const count = $("low-stock-count")
  const filter = state.lowStockFilter
  const shown = state.lowStockAlerts.filter((item) => filter === "all" || item.type === filter)

  if (count) count.textContent = shown.length ? plural(shown.length, "item") : "0 items"
  if (!shown.length) {
    const emptyMsg =
      filter === "product"
        ? "No low stock products."
        : filter === "material"
          ? "No low stock materials."
          : "Nothing running low."
    return emptyRow(list, emptyMsg)
  }

  list.replaceChildren(
    ...shown.map((i) => {
      const li = el("li")
      const name = el("span", "stock-name", i.name)
      name.title = i.name
      const out = i.stock <= 0
      li.append(
        name,
        el(
          "span",
          out ? "stock-badge out" : "stock-badge",
          out ? "Out of stock" : `${i.stock}${i.unit ? " " + i.unit : ""} left`,
        ),
      )
      return li
    }),
  )
}

function bindLowStockFilters() {
  document.querySelectorAll("[data-stock-filter]").forEach((chip) => {
    chip.addEventListener("click", () => {
      state.lowStockFilter = chip.dataset.stockFilter || "all"
      document.querySelectorAll("[data-stock-filter]").forEach((btn) => {
        const active = btn === chip
        btn.classList.toggle("is-active", active)
        btn.setAttribute("aria-pressed", String(active))
      })
      renderLowStockAlerts()
    })
  })
}

function renderTransactions(filtered) {
  const body = $("sales-body")
  const byId = new Map(state.products.map((p) => [p.id, p]))
  const recent = [...filtered]
    .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id, undefined, { numeric: true }))
    .slice(0, CONFIG.recentRows)

  $("sales-subtitle").textContent = filtered.length
    ? `Latest ${recent.length} of ${filtered.length.toLocaleString()}`
    : ""

  if (!recent.length) {
    const tr = el("tr")
    const td = el("td", "empty", "No transactions for the selected filters.")
    td.colSpan = 7
    tr.append(td)
    return body.replaceChildren(tr)
  }

  body.replaceChildren(
    ...recent.map((t) => {
      const tr = el("tr")
      const names = t.items.length
        ? t.items.map((i) => byId.get(i.productId)?.name ?? "Unknown product").join(", ")
        : "—"
      const status = el("td")
      status.append(el("span", `pill ${statusPillClass(t.status)}`, t.statusLabel || t.status))
      tr.append(
        el("td", "", new Date(`${t.date}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })),
        el("td", "", t.id),
        el("td", "", t.customer),
        el("td", "", names),
        el("td", "num", t.items.reduce((sum, i) => sum + i.quantity, 0).toLocaleString()),
        el("td", "num", peso(t.total)),
        status,
      )
      return tr
    }),
  )
}

function render() {
  const filtered = applyFilters()
  const s = summarize(filtered)
  const b = s.buckets

  renderKpi("kpi-revenue", peso(s.revenue), b.map((x) => x.revenue))
  renderKpi("kpi-orders", s.orders.toLocaleString(), b.map((x) => x.orders))
  renderKpi("kpi-customers", s.customerCount.toLocaleString(), b.map((x) => x.customers))
  renderKpi("kpi-pending", s.pending.toLocaleString(), b.map((x) => x.pending))
  renderKpi("kpi-products", s.activeProducts.toLocaleString(), b.map((x) => x.products))

  renderCharts(s)
  renderDonut(s.categories)
  renderRanking("product-list", s.topProducts, (p) => `${p.qty.toLocaleString()} sold`, "No sales for the selected filters.")
  renderRanking("customer-list", s.topCustomers, (c) => plural(c.orders, "order"), "No customers for the selected filters.")
  renderTransactions(filtered)
}

/* ------------------------------ Filter wiring ---------------------------- */
function fillSelect(id, allLabel, options) {
  $(id).replaceChildren(
    new Option(allLabel, ""),
    ...options.map((o) => (typeof o === "string" ? new Option(o, o) : new Option(o.label, o.value))),
  )
}

function setupFilters() {
  const years = [...TARGET_YEARS].reverse()
  fillSelect("f-year", `All years (${CONFIG.startYear} – ${CONFIG.endYear})`, years)
  fillSelect("f-month", "All months", MONTHS.map((m, i) => ({ label: m, value: String(i + 1) })))
  fillSelect("f-category", "All categories", [...new Set(state.products.map((p) => p.category))].sort())
  fillSelect(
    "f-product",
    "All products",
    [...state.products].sort((a, b) => a.name.localeCompare(b.name)).map((p) => ({ label: p.name, value: p.id })),
  )

  // Calendar limits cover the 2024 – 2026 reporting window
  picker.set("minDate", `${CONFIG.startYear}-01-01`)
  picker.set("maxDate", `${CONFIG.endYear}-12-31`)
}

function readSidebarFilters() {
  Object.assign(state.filters, {
    year: $("f-year").value,
    quarter: $("f-quarter").value,
    month: $("f-month").value,
    category: $("f-category").value,
    product: $("f-product").value,
  })
  // Year/quarter/month and the calendar range are alternatives, so picking one clears the other
  const usesPeriod = state.filters.year || state.filters.quarter || state.filters.month
  if (usesPeriod && state.filters.from) {
    picker.clear(false)
    Object.assign(state.filters, { from: "", to: "" })
    $("date-clear").hidden = true
  }
  syncPickerViewToFilters()
  render()
}

function syncPickerViewToFilters() {
  if (!picker) return
  const y = Number(state.filters.year) || CONFIG.endYear
  const m = state.filters.month
    ? Number(state.filters.month) - 1
    : state.filters.quarter
      ? (Number(state.filters.quarter) - 1) * 3
      : new Date().getMonth()
  picker.jumpToDate(new Date(y, m, 1))
}

function initPicker() {
  picker = flatpickr("#date-range", {
    mode: "range",
    showMonths: 1,
    dateFormat: "Y-m-d",
    altInput: true,
    altFormat: "M j, Y",
    locale: { rangeSeparator: " – " },
    onOpen() {
      if (!state.filters.from) syncPickerViewToFilters()
    },
    onChange(dates) {
      if (dates.length === 1) return // wait for the end date
      const f = state.filters
      if (dates.length === 2) {
        f.from = picker.formatDate(dates[0], "Y-m-d")
        f.to = picker.formatDate(dates[1], "Y-m-d")
        Object.assign(f, { year: "", quarter: "", month: "" })
        $("f-year").value = $("f-quarter").value = $("f-month").value = ""
      } else {
        f.from = f.to = ""
      }
      $("date-clear").hidden = !f.from
      render()
    },
  })
  $("date-clear").addEventListener("click", () => picker.clear())
}

function resetFilters() {
  $("filters").reset()
  picker.clear(false)
  state.filters = { ...NO_FILTERS }
  $("date-clear").hidden = true
  render()
}

/* -------------------------------- Main ----------------------------------- */
async function init() {
  const status = $("status")
  initPicker()
  bindLowStockFilters()
  $("filters").addEventListener("change", readSidebarFilters)
  $("filters-reset").addEventListener("click", resetFilters)

  try {
    const { products, finishedGoods, materials, transactions, details, customers } = await loadDashboardData()

    const stockByProductId = new Map()
    for (const fg of finishedGoods) {
      const pid = String(fg.product_id)
      stockByProductId.set(pid, (stockByProductId.get(pid) ?? 0) + (Number(fg.variation_quantity) || 0))
    }

    state.products = products.map((p) => normalizeProduct(p, stockByProductId))
    const productById = new Map(state.products.map((p) => [p.id, p]))

    // Per-variation low stock list for active finished goods
    state.lowStockProducts = finishedGoods
      .map((fg) => {
        const prod = productById.get(String(fg.product_id))
        if (!prod || !prod.active) return null
        const label = fg.variation_name ? `${prod.name} (${fg.variation_name})` : prod.name
        return {
          id: `${prod.id}-${fg.id}`,
          name: label,
          stock: Number(fg.variation_quantity) || 0,
          reorderLevel: prod.reorderLevel,
        }
      })
      .filter(Boolean)

    const customerMap = new Map(customers.map((c) => [c.customer_id, c.customer_name]))
    const detailsByTxId = new Map()
    for (const d of details) {
      if (!detailsByTxId.has(d.transaction_id)) detailsByTxId.set(d.transaction_id, [])
      detailsByTxId.get(d.transaction_id).push(d)
    }

    const all = transactions
      .map((t) => normalizeTransaction(t, customerMap, detailsByTxId))
      .filter((t) => t.date)

    // Sales reporting window: 2024 – 2026
    state.base = all.filter((t) => {
      const year = Number(t.date.slice(0, 4))
      return year >= CONFIG.startYear && year <= CONFIG.endYear
    })

    setupFilters()
    const productStockSource = state.lowStockProducts.length
      ? state.lowStockProducts
      : state.products.filter((p) => p.active)
    const productAlerts = lowStock(productStockSource).map((item) => ({
      ...item,
      type: "product",
      unit: "",
    }))
    let materialAlerts = []
    if (materials) {
      state.materials = materials.map(normalizeMaterial)
      materialAlerts = lowStock(state.materials).map((item) => ({
        ...item,
        type: "material",
      }))
    }
    state.lowStockAlerts = [...productAlerts, ...materialAlerts].sort((a, b) => a.stock - b.stock)
    renderLowStockAlerts()
    render()
    status.textContent = ""
    status.classList.remove("error")
  } catch (err) {
    console.error("Failed to load dashboard data from Supabase:", err)
    status.textContent = "Couldn’t load dashboard data. Check your Supabase connection and try refreshing."
    status.classList.add("error")
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init)
} else {
  init()
}