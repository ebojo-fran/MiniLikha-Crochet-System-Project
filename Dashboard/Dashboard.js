import { supabase } from '../lib/supabaseClient.js';
import { enableCalendarDragRange } from '../lib/dateRangeDrag.js';

/* =========================================================================
   MiniLikha Real-Time Operational Dashboard
   ========================================================================= */

const DELAYED_SHIPMENT_DAYS = 5;
const TARGET_YEARS = ['2026', '2025', '2024', '2023'];
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const NO_FILTERS = { year: '', quarter: '', month: '', category: '', product: '', from: '', to: '' };
const CANCELLED_STATUSES = new Set(['cancelled', 'canceled', 'void']);
const FULFILL_STATUSES = new Set(['order placed', 'pending', 'processing']);
const COMPLETED_STATUSES = new Set(['delivered', 'completed', 'paid', 'confirmed']);

const state = {
  transactions: [],
  detailsByTxId: new Map(),
  products: [],
  finishedGoods: [],
  rawMaterials: [],
  customers: [],
  reviews: [],
  appliedMode: 'today', // 'today' (default) | 'filtered' (after Apply is clicked)
  draftFilters: { ...NO_FILTERS },
  filters: { ...NO_FILTERS },
  queueMode: 'action', // 'action' | 'recent'
  alertMode: 'all',    // 'all' | 'stock' | 'reviews'
  editingTxId: null,
};

let weekChart = null;
let categoryPieChart = null;
let datePicker = null;
const $ = (id) => document.getElementById(id);

/* ---------------- Formatting & Helpers ---------------- */
function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtPesoWhole(n) {
  const num = Number(n);
  if (!Number.isFinite(num)) return '₱0';
  return '₱' + Math.round(num).toLocaleString('en-PH');
}

function fmtNum(n) {
  const num = Number(n);
  return Number.isFinite(num) ? num.toLocaleString('en-PH') : '0';
}

function toManilaDateStr(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d);
  const y = parts.find(p => p.type === 'year')?.value;
  const m = parts.find(p => p.type === 'month')?.value;
  const day = parts.find(p => p.type === 'day')?.value;
  return `${y}-${m}-${day}`;
}

function formatShortDate(dateStr) {
  if (!dateStr) return '—';
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function getTrackingUrl(courier, tracking) {
  const c = String(courier || '').toLowerCase();
  const code = encodeURIComponent(tracking);
  if (c.includes('j&t') || c.includes('jt')) return `https://www.jtexpress.ph/trajectoryQuery?waybillNo=${code}`;
  if (c.includes('spx') || c.includes('shopee')) return `https://spx.ph/track?${code}`;
  if (c.includes('lbc')) return `https://www.lbcexpress.com/track/?tracking_no=${code}`;
  if (c.includes('flash')) return `https://www.flashexpress.ph/fle/tracking?se=${code}`;
  return `https://www.google.com/search?q=${encodeURIComponent(`${courier} tracking ${tracking}`)}`;
}

function parseAddressMeta(rawAddr) {
  const str = String(rawAddr || '').trim();
  if (!str || !str.includes('|')) return { address: str, courier: '', tracking: '' };
  const parts = str.split('|').map(p => p.trim()).filter(Boolean);
  const addrParts = [];
  let courier = '';
  let tracking = '';
  parts.forEach(p => {
    const cm = p.match(/^courier\s*:\s*(.+)$/i);
    if (cm) { courier = cm[1].replace(/\s*\([^)]*\)\s*$/i, '').trim(); return; }
    const tm = p.match(/^tracking(?:\s*(?:no\.?|number|#))?\s*:\s*(.+)$/i);
    if (tm) { tracking = tm[1].trim(); return; }
    addrParts.push(p);
  });
  return { address: addrParts.join(', '), courier, tracking };
}

function statusBadge(label) {
  const s = String(label || '').toLowerCase();
  let cls = 'badge-neutral';
  if (COMPLETED_STATUSES.has(s) || s === 'in stock') cls = 'badge-success';
  else if (FULFILL_STATUSES.has(s) || s === 'low stock' || s === 'partial') cls = 'badge-warning';
  else if (CANCELLED_STATUSES.has(s) || s === 'out of stock' || s === 'unpaid') cls = 'badge-danger';
  else if (s === 'shipped') cls = 'badge-info';
  else if (s === 'made to order') cls = 'badge-pink';
  return `<span class="badge ${cls}">${escapeHtml(label)}</span>`;
}

function getDaysSince(isoOrDate) {
  if (!isoOrDate) return 0;
  const d = new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return 0;
  return Math.max(0, Math.floor((Date.now() - d.getTime()) / 86400000));
}

/* ---------------- Data Loading ---------------- */
async function safeSelect(table, columns, orderBy) {
  let q = supabase.from(table).select(columns);
  if (orderBy) q = q.order(orderBy.column, { ascending: orderBy.ascending ?? false });
  const res = await q;
  if (res.error) {
    console.warn(`Dashboard query warning (${table}):`, res.error.message);
    return [];
  }
  return res.data || [];
}

async function loadDashboard() {
  const todayDisplay = new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'Asia/Manila',
  });
  $('today-subtitle').textContent = `Live operational snapshot · ${todayDisplay}`;

  try {
    const [products, finishedGoods, rawMaterials, transactions, details, customers, reviews] = await Promise.all([
      safeSelect('product_management', 'product_id,product_sku,product_name,product_category,product_price,lowstock_thereshold,product_status,customizable', { column: 'product_id', ascending: true }),
      safeSelect('finished_goods', 'id,product_id,variation_name,variation_quantity', { column: 'id', ascending: true }),
      safeSelect('raw_materials', '*', { column: 'id', ascending: true }),
      safeSelect('transactions', '*', { column: 'created_at', ascending: false }),
      safeSelect('transaction_details', 'detail_id,transaction_id,product_id,variation_name,quantity,unit_price,subtotal', { column: 'detail_id', ascending: true }),
      safeSelect('customer_management', 'customer_id,customer_code,customer_name,total_orders,total_spent', { column: 'customer_id', ascending: true }),
      safeSelect('product_reviews', 'review_id,product_id,customer_name,rating,comment,created_at', { column: 'created_at', ascending: false }),
    ]);

    const productById = new Map(products.map(p => [String(p.product_id), p]));
    const customerById = new Map(customers.map(c => [String(c.customer_id), c]));

    const detailsByTxId = new Map();
    details.forEach(d => {
      const tid = String(d.transaction_id);
      if (!detailsByTxId.has(tid)) detailsByTxId.set(tid, []);
      const prod = productById.get(String(d.product_id));
      const qty = Number(d.quantity) || 0;
      const price = Number(d.unit_price) || 0;
      const lineSub = Number(d.subtotal) > 0 ? Number(d.subtotal) : qty * price;
      detailsByTxId.get(tid).push({
        productId: String(d.product_id),
        productName: prod?.product_name || `Product #${d.product_id}`,
        variation: d.variation_name || 'Standard',
        quantity: qty,
        unitPrice: price,
        subtotal: lineSub,
      });
    });

    state.products = products;
    state.finishedGoods = finishedGoods;
    state.rawMaterials = rawMaterials;
    state.customers = customers;
    state.reviews = reviews;
    state.detailsByTxId = detailsByTxId;

    state.transactions = transactions.map(tx => {
      const tid = String(tx.transaction_id);
      const items = detailsByTxId.get(tid) || [];
      const parsed = parseAddressMeta(tx.delivery_address || tx.shipping_address || '');
      const rawStatus = String(tx.order_status || 'Order Placed').trim();
      const status = rawStatus.toLowerCase() === 'pending' ? 'Order Placed' : rawStatus;
      const statusLower = status.toLowerCase();
      const total = Number(tx.total_amount) || 0;
      const subtotal = Number(tx.subtotal) || total;
      const discount = Number(tx.discount_amount) || 0;
      const paid = tx.payment_amount != null ? Number(tx.payment_amount) : (COMPLETED_STATUSES.has(statusLower) ? total : 0);
      const paymentStatus = CANCELLED_STATUSES.has(statusLower)
        ? 'Void'
        : (total > 0 && paid >= total - 0.5)
          ? 'Paid'
          : paid > 0
            ? 'Partial'
            : 'Unpaid';

      const cust = customerById.get(String(tx.customer_id));
      const totalQty = items.reduce((s, i) => s + i.quantity, 0);
      const firstItem = items[0]?.productName || '';

      return {
        id: tid,
        numericId: tx.transaction_id,
        txnCode: (tx.txn_code && tx.txn_code.trim()) || `#${tid}`,
        createdAt: tx.created_at || '',
        dateStr: toManilaDateStr(tx.created_at),
        shippedAt: tx.shipped_at || tx.delivery_date || tx.created_at || '',
        customerId: tx.customer_id,
        customerName: (tx.customer_name && tx.customer_name.trim()) || cust?.customer_name || 'Walk-in Customer',
        deliveryAddress: parsed.address || '—',
        items,
        totalQty,
        itemsSummary: totalQty > 0
          ? `${totalQty} ${totalQty === 1 ? 'item' : 'items'}${firstItem ? ` · ${firstItem}` : ''}`
          : '—',
        subtotal,
        discount,
        total,
        paidAmount: paid,
        paymentStatus,
        paymentMethod: tx.payment_method || '—',
        status,
        statusLower,
        courierName: (tx.courier_name && tx.courier_name.trim()) || parsed.courier || '—',
        trackingNumber: (tx.tracking_number && tx.tracking_number.trim()) || parsed.tracking || '',
      };
    });

    populateFilterDropdowns();
    renderAll();
  } catch (err) {
    console.error('Dashboard load failed:', err);
  }
}

/* ---------------- Filtering Helpers ---------------- */
function hasActiveFilters() {
  return state.appliedMode === 'filtered';
}

function populateFilterDropdowns() {
  const fYear = $('f-year');
  const fMonth = $('f-month');
  const fCat = $('f-category');
  const fProd = $('f-product');
  const df = state.draftFilters;

  if (fYear && fYear.options.length === 0) {
    fYear.innerHTML = '<option value="">All Years</option>' +
      TARGET_YEARS.map(y => `<option value="${y}">${y}</option>`).join('');
  }
  if (fMonth && fMonth.options.length === 0) {
    fMonth.innerHTML = '<option value="">All Months</option>' +
      MONTHS.map((m, i) => `<option value="${i + 1}">${m}</option>`).join('');
  }
  if (fCat) {
    const cats = [...new Set(state.products.map(p => p.product_category).filter(Boolean))].sort();
    fCat.innerHTML = '<option value="">All Categories</option>' +
      cats.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
    fCat.value = cats.includes(df.category) ? df.category : '';
  }
  if (fProd) {
    const prods = state.products
      .filter(p => !df.category || p.product_category === df.category)
      .sort((a, b) => String(a.product_name || '').localeCompare(String(b.product_name || '')));
    fProd.innerHTML = '<option value="">All Products</option>' +
      prods.map(p => `<option value="${escapeHtml(String(p.product_id))}">${escapeHtml(p.product_name)}</option>`).join('');
    fProd.value = prods.some(p => String(p.product_id) === df.product) ? df.product : '';
  }
}

function syncCalendarView() {
  if (!datePicker || state.draftFilters.from || state.draftFilters.to) return;
  const { year, quarter, month } = state.draftFilters;
  if (!year && !quarter && !month) return;
  const targetYear = year ? Number(year) : (datePicker.currentYear || new Date().getFullYear());
  let targetMonth = datePicker.currentMonth ?? 0;
  if (month) targetMonth = Number(month) - 1;
  else if (quarter) targetMonth = (Number(quarter) - 1) * 3;
  datePicker.jumpToDate(new Date(targetYear, targetMonth, 1), false);
}

function getFilteredTransactions() {
  const f = state.filters;
  const prodById = new Map(state.products.map(p => [String(p.product_id), p]));
  const todayStr = toManilaDateStr(new Date().toISOString());

  // Default state: reflect today's data until Apply is clicked
  if (state.appliedMode === 'today') {
    return state.transactions.filter(tx => tx.dateStr === todayStr);
  }

  return state.transactions.flatMap(tx => {
    if (f.from && tx.dateStr && tx.dateStr < f.from) return [];
    if (f.to && tx.dateStr && tx.dateStr > f.to) return [];
    if (f.year && tx.dateStr.slice(0, 4) !== f.year) return [];
    if (f.month && Number(tx.dateStr.slice(5, 7)) !== Number(f.month)) return [];
    if (f.quarter) {
      const m = Number(tx.dateStr.slice(5, 7));
      if (Math.ceil(m / 3) !== Number(f.quarter)) return [];
    }
    if (!f.category && !f.product) return [tx];
    const matchingItems = tx.items.filter(it => {
      const p = prodById.get(it.productId);
      const okCat = !f.category || p?.product_category === f.category;
      const okProd = !f.product || it.productId === f.product;
      return okCat && okProd;
    });
    if (!matchingItems.length) return [];
    const totalQty = matchingItems.reduce((s, i) => s + i.quantity, 0);
    const total = matchingItems.reduce((s, i) => s + i.subtotal, 0);
    return [{
      ...tx,
      items: matchingItems,
      totalQty,
      total,
      itemsSummary: `${totalQty} ${totalQty === 1 ? 'item' : 'items'} · ${matchingItems[0]?.productName || ''}`,
    }];
  });
}

/* ---------------- Computed Alerts Helper ---------------- */
function computeStockAlerts() {
  const stockByProduct = new Map();
  state.finishedGoods.forEach(fg => {
    const pid = String(fg.product_id);
    stockByProduct.set(pid, (stockByProduct.get(pid) || 0) + (Number(fg.variation_quantity) || 0));
  });

  const productAlerts = [];
  state.products.forEach(p => {
    if (p.customizable) return; // Made-to-order never flagged as out of stock
    const isActive = String(p.product_status || 'Active').toLowerCase() === 'active';
    if (!isActive) return;
    const stock = stockByProduct.get(String(p.product_id)) ?? 0;
    const threshold = Number(p.lowstock_thereshold) || 0;
    if (stock <= 0 || (threshold > 0 && stock <= threshold)) {
      productAlerts.push({
        kind: 'Product',
        name: p.product_name || 'Unnamed Product',
        stock,
        threshold,
        unit: 'pcs',
        severity: stock <= 0 ? 'danger' : 'warning',
        status: stock <= 0 ? 'Out of Stock' : 'Low Stock',
      });
    }
  });

  const materialAlerts = [];
  state.rawMaterials.forEach(m => {
    const stock = Number(m.variation_quantity) || 0;
    const threshold = Number(m['re-order_level']) || 0;
    if (stock <= 0 || (threshold > 0 && stock <= threshold)) {
      const label = m.material_variation && m.material_variation !== 'No Color'
        ? `${m.material_name} (${m.material_variation})`
        : m.material_name;
      materialAlerts.push({
        kind: 'Raw Material',
        name: label || 'Unnamed Material',
        stock,
        threshold,
        unit: m.material_unit || 'units',
        severity: stock <= 0 ? 'danger' : 'warning',
        status: stock <= 0 ? 'Out of Stock' : 'Low Stock',
      });
    }
  });

  return {
    productAlerts,
    materialAlerts,
    all: [...productAlerts, ...materialAlerts].sort((a, b) => a.stock - b.stock),
    stockByProduct,
  };
}

/* ---------------- Renderers ---------------- */
function setKpi(id, value, sub) {
  const card = $(id);
  if (!card) return;
  card.querySelector('[data-value]').textContent = value;
  card.querySelector('[data-sub]').textContent = sub;
}

function renderKpis(stockAlerts, filteredTxs) {
  const isTodayMode = state.appliedMode === 'today';
  const f = state.filters;
  const hasSpecificFilter = Boolean(f.year || f.quarter || f.month || f.category || f.product || f.from || f.to);

  // 1. Orders to Fulfill (always live active fulfillment queue on Today default; filtered when Apply is clicked)
  const fulfillSource = isTodayMode ? state.transactions : filteredTxs;
  const toFulfill = fulfillSource.filter(t => FULFILL_STATUSES.has(t.statusLower));
  const placedCount = toFulfill.filter(t => t.statusLower === 'order placed' || t.statusLower === 'pending').length;
  const procCount = toFulfill.filter(t => t.statusLower === 'processing').length;
  setKpi('kpi-fulfill', fmtNum(toFulfill.length), `${placedCount} Order Placed · ${procCount} Processing`);

  // 2. Parcels Out with Courier
  const shippedSource = isTodayMode ? state.transactions : filteredTxs;
  const shipped = shippedSource.filter(t => t.statusLower === 'shipped');
  const delayedCount = shipped.filter(t => getDaysSince(t.shippedAt) > DELAYED_SHIPMENT_DAYS).length;
  setKpi(
    'kpi-shipped',
    fmtNum(shipped.length),
    delayedCount > 0 ? `${delayedCount} delayed (> ${DELAYED_SHIPMENT_DAYS} days)` : 'All parcels on schedule'
  );

  // 3. Today's Sales (default) vs. Applied Filter Sales
  const salesCard = $('kpi-today-sales');
  const activeOrders = filteredTxs.filter(t => !CANCELLED_STATUSES.has(t.statusLower));
  const totalRev = activeOrders.reduce((s, t) => s + t.total, 0);
  if (isTodayMode) {
    if (salesCard) salesCard.querySelector('.kpi-label').textContent = "Today's Sales";
    setKpi('kpi-today-sales', fmtPesoWhole(totalRev), `${activeOrders.length} active ${activeOrders.length === 1 ? 'order' : 'orders'} today`);
  } else {
    if (salesCard) salesCard.querySelector('.kpi-label').textContent = hasSpecificFilter ? 'Sales (Filtered)' : 'Total Sales';
    setKpi('kpi-today-sales', fmtPesoWhole(totalRev), `${activeOrders.length} active ${activeOrders.length === 1 ? 'order' : 'orders'}${hasSpecificFilter ? ' in filter' : ' (All Time)'}`);
  }

  // 4. Low / Out-of-Stock Alerts
  setKpi(
    'kpi-low-stock',
    fmtNum(stockAlerts.all.length),
    `${stockAlerts.productAlerts.length} Products · ${stockAlerts.materialAlerts.length} Materials`
  );

  // 5. Customers & Store Rating
  const revCount = state.reviews.length;
  const avgRating = revCount > 0
    ? (state.reviews.reduce((s, r) => s + (Number(r.rating) || 0), 0) / revCount).toFixed(1)
    : '—';
  setKpi(
    'kpi-customers-rating',
    `${fmtNum(state.customers.length)} · ★ ${avgRating}`,
    `${fmtNum(revCount)} verified customer ${revCount === 1 ? 'review' : 'reviews'}`
  );
}

function renderOrdersQueue() {
  const tbody = $('orders-queue-body');
  const countEl = $('orders-queue-count');
  const todayStr = toManilaDateStr(new Date().toISOString());

  let list = state.transactions.filter(t => t.dateStr === todayStr);
  let periodTag = 'today';

  if (!list.length && state.transactions.length > 0) {
    // Fall back to the most recent day that has transactions (yesterday, day before, or latest active date)
    const latestDateStr = state.transactions.reduce((max, t) => (t.dateStr && t.dateStr > max ? t.dateStr : max), '');
    if (latestDateStr) {
      list = state.transactions.filter(t => t.dateStr === latestDateStr);
      const yesterdayStr = toManilaDateStr(new Date(Date.now() - 86400000).toISOString());
      periodTag = latestDateStr === yesterdayStr ? 'yesterday' : `latest (${formatShortDate(latestDateStr)})`;
    }
  }

  countEl.textContent = `${list.length} ${list.length === 1 ? 'order' : 'orders'} · ${periodTag}`;

  if (!list.length) {
    tbody.innerHTML = '<tr><td colspan="7" class="empty-cell">No transactions recorded yet.</td></tr>';
    return;
  }

  tbody.innerHTML = list.map(tx => {
    const isCancelled = CANCELLED_STATUSES.has(tx.statusLower);
    return `
      <tr class="${isCancelled ? 'is-cancelled' : ''}" data-open-tx="${escapeHtml(tx.id)}">
        <td>
          <div class="cell-stack">
            <strong class="mono">${escapeHtml(tx.txnCode)}</strong>
            <span class="cell-sub">${escapeHtml(formatShortDate(tx.dateStr))}</span>
          </div>
        </td>
        <td>${escapeHtml(tx.customerName)}</td>
        <td><span class="cell-sub" style="color:var(--text);">${escapeHtml(tx.itemsSummary)}</span></td>
        <td class="num"><strong>${fmtPesoWhole(tx.total)}</strong></td>
        <td class="center">${statusBadge(tx.paymentStatus)}</td>
        <td class="center">${statusBadge(tx.status)}</td>
        <td>
          <div class="cell-stack">
            <strong>${escapeHtml(tx.courierName)}</strong>
            ${tx.trackingNumber ? `<span class="cell-sub mono">${escapeHtml(tx.trackingNumber)}</span>` : ''}
          </div>
        </td>
      </tr>`;
  }).join('');
}

function renderActiveShipments(filteredTxs) {
  const listEl = $('transit-list');
  const countEl = $('transit-count');

  const shipped = filteredTxs
    .filter(t => t.statusLower === 'shipped')
    .sort((a, b) => getDaysSince(b.shippedAt) - getDaysSince(a.shippedAt));

  countEl.textContent = `${shipped.length} ${shipped.length === 1 ? 'parcel' : 'parcels'}`;

  if (!shipped.length) {
    listEl.innerHTML = '<li class="empty-cell">No parcels currently in transit.</li>';
    return;
  }

  listEl.innerHTML = shipped.map(tx => {
    const days = getDaysSince(tx.shippedAt);
    const isDelayed = days > DELAYED_SHIPMENT_DAYS;
    const daysBadge = isDelayed
      ? `<span class="badge badge-warning">⚠ ${days}d in transit</span>`
      : `<span class="badge badge-info">Shipped ${days}d ago</span>`;
    return `
      <li class="transit-item${isDelayed ? ' is-delayed' : ''}" data-open-tx="${escapeHtml(tx.id)}">
        <div class="transit-top">
          <span class="transit-code mono">${escapeHtml(tx.txnCode)} · ${escapeHtml(tx.courierName)}</span>
          ${daysBadge}
        </div>
        <div class="transit-meta">${escapeHtml(tx.customerName)} · ${fmtPesoWhole(tx.total)}</div>
        ${tx.trackingNumber ? `
          <div class="transit-track-row">
            <span class="mono" style="color:var(--muted);">${escapeHtml(tx.trackingNumber)}</span>
            <button type="button" class="copy-btn" data-copy-track="${escapeHtml(tx.trackingNumber)}">Copy</button>
            <a class="link-more" href="${escapeHtml(getTrackingUrl(tx.courierName, tx.trackingNumber))}" target="_blank" rel="noopener noreferrer" data-stop-prop>Track ↗</a>
          </div>
        ` : ''}
      </li>`;
  }).join('');
}

function renderLast7DaysChart(filteredTxs) {
  if (weekChart) { weekChart.destroy(); weekChart = null; }
  const canvas = $('week-trend-chart');
  const emptyEl = $('week-trend-empty');
  const titleEl = $('week-trend-title');
  const subEl = $('week-trend-sub');
  if (!canvas || typeof window.Chart === 'undefined') return;

  let labels = [];
  let datasets = [];
  let showLegend = false;

  if (state.appliedMode === 'today') {
    // Default: This Week (Last 7 Days) Sales line chart
    if (titleEl) titleEl.textContent = 'Sales (This Week)';
    if (subEl) subEl.textContent = 'Daily sales over the last 7 days';
    const days = [];
    const now = new Date();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 86400000);
      days.push(toManilaDateStr(d.toISOString()));
    }
    const revByDay = new Map(days.map(d => [d, 0]));
    state.transactions.forEach(t => {
      if (CANCELLED_STATUSES.has(t.statusLower)) return;
      if (!revByDay.has(t.dateStr)) return;
      revByDay.set(t.dateStr, revByDay.get(t.dateStr) + t.total);
    });
    labels = days.map(formatShortDate);
    datasets = [{
      label: 'Sales (₱)',
      data: days.map(d => Math.round(revByDay.get(d))),
      borderColor: '#b42857',
      backgroundColor: 'rgba(180, 40, 87, 0.12)',
      borderWidth: 2.5,
      fill: true,
      tension: 0.32,
      pointRadius: 4,
      pointBackgroundColor: '#b42857',
    }];
  } else if (!state.filters.year && !state.filters.month && !state.filters.from) {
    // All Years applied: 2023–2026 per month (Jan – Dec) multi-year line comparison
    if (titleEl) titleEl.textContent = 'Sales (2023 – 2026)';
    if (subEl) subEl.textContent = 'Monthly sales per year (Jan – Dec)';
    const monthsShort = MONTHS.map(m => m.slice(0, 3));
    const yearsAsc = ['2023', '2024', '2025', '2026'];
    const yearColors = {
      '2023': '#2563eb',
      '2024': '#f59e0b',
      '2025': '#2f8f6b',
      '2026': '#b42857',
    };
    const byYear = new Map(yearsAsc.map(y => [y, new Array(12).fill(0)]));
    filteredTxs.forEach(t => {
      if (CANCELLED_STATUSES.has(t.statusLower) || !t.dateStr) return;
      const yr = t.dateStr.slice(0, 4);
      const mIdx = Number(t.dateStr.slice(5, 7)) - 1;
      if (!byYear.has(yr) || mIdx < 0 || mIdx > 11) return;
      byYear.get(yr)[mIdx] += t.total;
    });
    labels = monthsShort;
    showLegend = true;
    datasets = yearsAsc.map(yr => ({
      label: yr,
      data: byYear.get(yr).map(Math.round),
      borderColor: yearColors[yr],
      backgroundColor: yearColors[yr],
      borderWidth: 2.3,
      fill: false,
      tension: 0.3,
      pointRadius: 3.5,
      pointBackgroundColor: yearColors[yr],
    }));
  } else if (state.filters.year && !state.filters.month && !state.filters.from) {
    // Specific Year applied: Jan – Dec monthly line
    if (titleEl) titleEl.textContent = `Sales (${state.filters.year})`;
    if (subEl) subEl.textContent = `Monthly sales in ${state.filters.year}`;
    const monthsShort = MONTHS.map(m => m.slice(0, 3));
    const revArr = new Array(12).fill(0);
    filteredTxs.forEach(t => {
      if (CANCELLED_STATUSES.has(t.statusLower) || !t.dateStr) return;
      const mIdx = Number(t.dateStr.slice(5, 7)) - 1;
      if (mIdx < 0 || mIdx > 11) return;
      revArr[mIdx] += t.total;
    });
    labels = monthsShort;
    datasets = [{
      label: `Sales ${state.filters.year} (₱)`,
      data: revArr.map(Math.round),
      borderColor: '#b42857',
      backgroundColor: 'rgba(180, 40, 87, 0.12)',
      borderWidth: 2.5,
      fill: true,
      tension: 0.32,
      pointRadius: 4,
      pointBackgroundColor: '#b42857',
    }];
  } else if (state.filters.from && state.filters.to) {
    const startMs = new Date(`${state.filters.from}T00:00:00`).getTime();
    const endMs = new Date(`${state.filters.to}T00:00:00`).getTime();
    const spanDays = Math.max(1, Math.round((endMs - startMs) / 86400000) + 1);

    if (spanDays <= 14) {
      // Single day or whole week (<= 14 days): show every day in the selected range
      const dayKeys = [];
      for (let i = 0; i < spanDays; i++) {
        dayKeys.push(toManilaDateStr(new Date(startMs + i * 86400000).toISOString()));
      }
      const revByDay = new Map(dayKeys.map(d => [d, 0]));
      filteredTxs.forEach(t => {
        if (CANCELLED_STATUSES.has(t.statusLower) || !revByDay.has(t.dateStr)) return;
        revByDay.set(t.dateStr, revByDay.get(t.dateStr) + t.total);
      });
      if (titleEl) {
        titleEl.textContent = spanDays === 1
          ? `Sales (${formatShortDate(state.filters.from)})`
          : `Sales (${formatShortDate(state.filters.from)} – ${formatShortDate(state.filters.to)})`;
      }
      if (subEl) {
        subEl.textContent = spanDays === 1
          ? 'Daily sales for the selected date'
          : `Daily sales across the selected ${spanDays}-day range`;
      }
      labels = dayKeys.map(formatShortDate);
      datasets = [{
        label: 'Sales (₱)',
        data: dayKeys.map(d => Math.round(revByDay.get(d))),
        borderColor: '#b42857',
        backgroundColor: 'rgba(180, 40, 87, 0.12)',
        borderWidth: 2.5,
        fill: true,
        tension: 0.32,
        pointRadius: 4,
        pointBackgroundColor: '#b42857',
      }];
    } else {
      // Wider custom range (> 14 days): weekly Sales line
      if (titleEl) titleEl.textContent = 'Sales (Weekly)';
      if (subEl) subEl.textContent = 'Weekly sales for the applied date range';
      const byWeek = new Map();
      filteredTxs.forEach(t => {
        if (CANCELLED_STATUSES.has(t.statusLower) || !t.dateStr) return;
        const d = new Date(`${t.dateStr}T00:00:00`);
        if (Number.isNaN(d.getTime())) return;
        const wkStart = new Date(d);
        wkStart.setDate(d.getDate() - d.getDay());
        const key = wkStart.toISOString().slice(0, 10);
        byWeek.set(key, (byWeek.get(key) || 0) + t.total);
      });
      const keys = [...byWeek.keys()].sort();
      labels = keys.map(k => `Wk ${formatShortDate(k)}`);
      datasets = [{
        label: 'Sales (₱)',
        data: keys.map(k => Math.round(byWeek.get(k))),
        borderColor: '#b42857',
        backgroundColor: 'rgba(180, 40, 87, 0.12)',
        borderWidth: 2.5,
        fill: true,
        tension: 0.32,
        pointRadius: 4,
        pointBackgroundColor: '#b42857',
      }];
    }
  } else {
    // Specific Month applied: weekly Sales line
    if (titleEl) titleEl.textContent = 'Sales (Weekly)';
    if (subEl) subEl.textContent = 'Weekly sales for the applied filter';
    const byWeek = new Map();
    filteredTxs.forEach(t => {
      if (CANCELLED_STATUSES.has(t.statusLower) || !t.dateStr) return;
      const d = new Date(`${t.dateStr}T00:00:00`);
      if (Number.isNaN(d.getTime())) return;
      const wkStart = new Date(d);
      wkStart.setDate(d.getDate() - d.getDay());
      const key = wkStart.toISOString().slice(0, 10);
      byWeek.set(key, (byWeek.get(key) || 0) + t.total);
    });
    const keys = [...byWeek.keys()].sort();
    labels = keys.map(k => `Wk ${formatShortDate(k)}`);
    datasets = [{
      label: 'Sales (₱)',
      data: keys.map(k => Math.round(byWeek.get(k))),
      borderColor: '#b42857',
      backgroundColor: 'rgba(180, 40, 87, 0.12)',
      borderWidth: 2.5,
      fill: true,
      tension: 0.32,
      pointRadius: 4,
      pointBackgroundColor: '#b42857',
    }];
  }

  const hasData = datasets.some(ds => ds.data.some(v => v > 0));
  emptyEl.hidden = hasData;
  canvas.hidden = !hasData;
  if (!hasData) return;

  weekChart = new window.Chart(canvas.getContext('2d'), {
    type: 'line',
    data: { labels, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: showLegend, position: 'top', labels: { boxWidth: 12, font: { size: 11 } } },
        tooltip: {
          callbacks: {
            label: ctx => `${ctx.dataset.label}: ${fmtPesoWhole(ctx.parsed.y)}`,
          },
        },
      },
      scales: {
        y: {
          beginAtZero: true,
          grid: { color: '#f4e6ec' },
          ticks: { callback: v => '₱' + Math.round(Number(v)).toLocaleString('en-PH'), font: { size: 11 } },
        },
        x: { grid: { display: false }, ticks: { font: { size: 11 } } },
      },
    },
  });
}

const pieSlicePercentPlugin = {
  id: 'pieSlicePercent',
  afterDatasetsDraw(chart) {
    const { ctx, data } = chart;
    const meta = chart.getDatasetMeta(0);
    if (!meta || !meta.data || !meta.data.length) return;
    const values = data.datasets[0]?.data || [];
    const total = values.reduce((s, v) => s + (Number(v) || 0), 0);
    if (total <= 0) return;
    const nonZeroCount = values.filter(v => Number(v) > 0).length;

    ctx.save();
    ctx.font = nonZeroCount === 1 ? '700 14px Poppins, sans-serif' : '600 11px Poppins, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    meta.data.forEach((arc, idx) => {
      const val = Number(values[idx]) || 0;
      if (val <= 0) return;
      const pct = Math.round((val / total) * 100);
      if (nonZeroCount > 1 && pct < 4) return;
      if (nonZeroCount === 1) {
        ctx.fillText('100%', arc.x, arc.y);
      } else {
        const angle = (arc.startAngle + arc.endAngle) / 2;
        const radius = arc.innerRadius + (arc.outerRadius - arc.innerRadius) * 0.62;
        ctx.fillText(`${pct}%`, arc.x + Math.cos(angle) * radius, arc.y + Math.sin(angle) * radius);
      }
    });
    ctx.restore();
  },
};

function renderCategoryPieChart(filteredTxs) {
  if (categoryPieChart) { categoryPieChart.destroy(); categoryPieChart = null; }
  const canvas = $('cat-pie-chart');
  const emptyEl = $('cat-pie-empty');
  const subEl = $('cat-pie-sub');
  if (!canvas || typeof window.Chart === 'undefined') return;

  const prodById = new Map(state.products.map(p => [String(p.product_id), p]));
  const catSales = new Map();

  filteredTxs.forEach(tx => {
    if (CANCELLED_STATUSES.has(tx.statusLower)) return;
    tx.items.forEach(it => {
      const cat = prodById.get(it.productId)?.product_category || 'Uncategorized';
      catSales.set(cat, (catSales.get(cat) || 0) + (Number(it.subtotal) || 0));
    });
  });

  if (subEl) {
    subEl.textContent = state.appliedMode === 'today'
      ? "Today's sales share by crochet category"
      : 'Sales share by crochet category (filtered)';
  }

  const entries = [...catSales.entries()]
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1]);

  const hasData = entries.length > 0;
  emptyEl.hidden = hasData;
  canvas.hidden = !hasData;
  if (!hasData) return;

  const palette = ['#b42857', '#d33c6e', '#e88fac', '#2563eb', '#2f8f6b', '#f59e0b', '#7c3aed', '#0891b2'];
  const labels = entries.map(([k]) => k);
  const data = entries.map(([, v]) => Math.round(v));
  const grandTotal = data.reduce((s, v) => s + v, 0) || 1;

  categoryPieChart = new window.Chart(canvas.getContext('2d'), {
    type: 'pie',
    data: {
      labels,
      datasets: [{
        data,
        backgroundColor: labels.map((_, i) => palette[i % palette.length]),
        borderColor: '#ffffff',
        borderWidth: data.filter(v => Number(v) > 0).length > 1 ? 2 : 0,
      }],
    },
    plugins: [pieSlicePercentPlugin],
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          position: 'right',
          labels: {
            boxWidth: 11,
            font: { size: 11 },
            generateLabels(chart) {
              const ds = chart.data.datasets[0];
              return chart.data.labels.map((lbl, i) => {
                const pct = Math.round(((Number(ds.data[i]) || 0) / grandTotal) * 100);
                return {
                  text: `${lbl} (${pct}%)`,
                  fillStyle: ds.backgroundColor[i],
                  strokeStyle: '#ffffff',
                  lineWidth: 1,
                  hidden: !chart.getDataVisibility(i),
                  index: i,
                };
              });
            },
          },
        },
        tooltip: {
          callbacks: {
            label: ctx => {
              const pct = Math.round(((Number(ctx.parsed) || 0) / grandTotal) * 100);
              return `${ctx.label}: ${fmtPesoWhole(ctx.parsed)} (${pct}%)`;
            },
          },
        },
      },
    },
  });
}

function renderTopProducts(stockByProduct, filteredTxs) {
  const listEl = $('top-products-list');
  const perf = new Map();

  filteredTxs.forEach(tx => {
    if (CANCELLED_STATUSES.has(tx.statusLower)) return;
    tx.items.forEach(it => {
      const cur = perf.get(it.productId) || { units: 0, revenue: 0, varCounts: new Map() };
      cur.units += it.quantity;
      cur.revenue += it.subtotal;
      cur.varCounts.set(it.variation, (cur.varCounts.get(it.variation) || 0) + it.quantity);
      perf.set(it.productId, cur);
    });
  });

  const top5 = state.products
    .map(p => {
      const pid = String(p.product_id);
      const st = perf.get(pid) || { units: 0, revenue: 0, varCounts: new Map() };
      const topVar = [...st.varCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
      const stock = stockByProduct.get(pid) ?? 0;
      const threshold = Number(p.lowstock_thereshold) || 0;
      let badge = '';
      if (p.customizable) badge = statusBadge('Made to Order');
      else if (stock <= 0) badge = statusBadge('Out of Stock');
      else if (threshold > 0 && stock <= threshold) badge = statusBadge('Low Stock');
      return {
        name: p.product_name || 'Unnamed Product',
        topVar,
        units: st.units,
        revenue: st.revenue,
        badge,
      };
    })
    .filter(p => p.units > 0)
    .sort((a, b) => b.revenue - a.revenue || b.units - a.units)
    .slice(0, 5);

  if (!top5.length) {
    listEl.innerHTML = '<li class="empty-cell">No product sales recorded yet.</li>';
    return;
  }

  listEl.innerHTML = top5.map((p, i) => `
    <li class="ranking-item">
      <div class="ranking-left">
        <span class="ranking-num">${i + 1}</span>
        <div style="min-width:0;">
          <div class="ranking-name">${escapeHtml(p.name)}</div>
          <div class="ranking-sub">${fmtNum(p.units)} sold${p.topVar && p.topVar !== 'Standard' ? ` · Top: ${escapeHtml(p.topVar)}` : ''}</div>
        </div>
      </div>
      <div class="ranking-right">
        <div class="ranking-val">${fmtPesoWhole(p.revenue)}</div>
        ${p.badge ? `<div style="margin-top:0.15rem;">${p.badge}</div>` : ''}
      </div>
    </li>
  `).join('');
}

function renderTopCustomers(filteredTxs) {
  const listEl = $('top-customers-list');
  const spendByCust = new Map();

  filteredTxs.forEach(tx => {
    if (CANCELLED_STATUSES.has(tx.statusLower)) return;
    const cid = String(tx.customerId ?? tx.customerName);
    const cur = spendByCust.get(cid) || { name: tx.customerName, orders: 0, spent: 0 };
    cur.orders += 1;
    cur.spent += tx.total;
    spendByCust.set(cid, cur);
  });

  const top5 = [...spendByCust.values()]
    .sort((a, b) => b.spent - a.spent || b.orders - a.orders)
    .slice(0, 5);

  if (!top5.length) {
    listEl.innerHTML = '<li class="empty-cell">No customer orders recorded yet.</li>';
    return;
  }

  listEl.innerHTML = top5.map((c, i) => `
    <li class="ranking-item">
      <div class="ranking-left">
        <span class="ranking-num">${i + 1}</span>
        <div style="min-width:0;">
          <div class="ranking-name">${escapeHtml(c.name)}</div>
          <div class="ranking-sub">${fmtNum(c.orders)} ${c.orders === 1 ? 'order' : 'orders'}</div>
        </div>
      </div>
      <div class="ranking-right">
        <div class="ranking-val">${fmtPesoWhole(c.spent)}</div>
      </div>
    </li>
  `).join('');
}

function renderAlertsFeed(stockAlerts) {
  const listEl = $('alerts-feed-list');
  const countEl = $('alerts-feed-count');

  let source = stockAlerts.all;
  if (state.alertMode === 'product') source = stockAlerts.productAlerts;
  else if (state.alertMode === 'material') source = stockAlerts.materialAlerts;

  if (countEl) {
    countEl.textContent = `${source.length} ${source.length === 1 ? 'item' : 'items'}`;
  }

  if (!source.length) {
    listEl.innerHTML = '<li class="empty-cell">All clear! No low-stock items in this category.</li>';
    return;
  }

  listEl.innerHTML = source.map(a => `
    <li class="alert-item ${a.severity === 'danger' ? 'is-danger' : 'is-warning'}">
      <div class="alert-top">
        <span class="alert-title">${escapeHtml(a.name)}</span>
        ${statusBadge(a.status)}
      </div>
      <span class="alert-detail">${escapeHtml(a.kind)} · ${a.stock} ${escapeHtml(a.unit)} left (reorder ≤ ${a.threshold})</span>
    </li>
  `).join('');
}

function renderAll() {
  const filteredTxs = getFilteredTransactions();
  const stockAlerts = computeStockAlerts();
  const resetBtn = $('filters-reset');
  if (resetBtn) resetBtn.disabled = !hasActiveFilters();

  renderKpis(stockAlerts, filteredTxs);
  renderOrdersQueue();
  renderActiveShipments(state.appliedMode === 'today' ? state.transactions : filteredTxs);
  renderLast7DaysChart(filteredTxs);
  renderCategoryPieChart(filteredTxs);
  renderTopProducts(stockAlerts.stockByProduct, filteredTxs);
  renderTopCustomers(filteredTxs);
  renderAlertsFeed(stockAlerts);
}

/* ---------------- Quick Order Action Modal ---------------- */
function openOrderModal(txId) {
  const tx = state.transactions.find(t => t.id === String(txId));
  if (!tx) return;
  state.editingTxId = tx.id;

  $('modal-title').textContent = `Order ${tx.txnCode}`;
  $('modal-sub').textContent = `${tx.customerName} · ${formatShortDate(tx.dateStr)} · ${tx.paymentMethod}`;

  $('modal-summary').innerHTML = `
    <div><span>Total Amount</span><strong>${fmtPesoWhole(tx.total)}</strong> (${escapeHtml(tx.paymentStatus)})</div>
    <div><span>Delivery Address</span>${escapeHtml(tx.deliveryAddress)}</div>
  `;

  $('modal-items-list').innerHTML = tx.items.length
    ? tx.items.map(i => `
        <li>
          <span><strong>${escapeHtml(i.productName)}</strong>${i.variation && i.variation !== 'Standard' ? ` (${escapeHtml(i.variation)})` : ''} × ${i.quantity}</span>
          <strong>${fmtPesoWhole(i.subtotal)}</strong>
        </li>
      `).join('')
    : '<li class="empty-cell">No itemized products recorded.</li>';

  $('m-status').value = ['Order Placed', 'Processing', 'Shipped', 'Delivered', 'Cancelled'].includes(tx.status)
    ? tx.status
    : 'Order Placed';
  const courierSel = $('m-courier');
  const courierOpts = Array.from(courierSel.options).map(o => o.value);
  courierSel.value = courierOpts.includes(tx.courierName) ? tx.courierName : 'J&T Express';
  $('m-tracking').value = tx.trackingNumber || '';

  $('modal-error').hidden = true;
  $('order-modal').hidden = false;
}

function closeOrderModal() {
  $('order-modal').hidden = true;
  state.editingTxId = null;
}

async function saveOrderModal(event) {
  event.preventDefault();
  if (!state.editingTxId) return;
  const tx = state.transactions.find(t => t.id === state.editingTxId);
  if (!tx) return;

  const nextStatus = $('m-status').value;
  const nextCourier = $('m-courier').value;
  const nextTracking = $('m-tracking').value.trim();

  const saveBtn = $('modal-save');
  const errEl = $('modal-error');
  saveBtn.disabled = true;
  saveBtn.textContent = 'Saving…';
  errEl.hidden = true;

  try {
    const patch = {
      order_status: nextStatus,
      courier_name: nextCourier,
      tracking_number: nextTracking,
    };
    const { error } = await supabase
      .from('transactions')
      .update(patch)
      .eq('transaction_id', tx.numericId);
    if (error) throw error;

    closeOrderModal();
    await loadDashboard();
  } catch (err) {
    errEl.textContent = err.message || 'Could not update order. Please try again.';
    errEl.hidden = false;
  } finally {
    saveBtn.disabled = false;
    saveBtn.textContent = 'Save Changes';
  }
}

/* ---------------- Event Wiring & Date Picker ---------------- */
if (typeof window.flatpickr === 'function' && $('date-range')) {
  datePicker = window.flatpickr($('date-range'), {
    mode: 'range',
    showMonths: 1,
    dateFormat: 'Y-m-d',
    altInput: true,
    altFormat: 'M j, Y',
    locale: { rangeSeparator: ' – ' },
    onReady(_selectedDates, _dateStr, instance) {
      enableCalendarDragRange(instance);
    },
    onOpen() { syncCalendarView(); },
    onChange(dates) {
      if (dates.length === 1) {
        const single = datePicker.formatDate(dates[0], 'Y-m-d');
        state.draftFilters.from = single;
        state.draftFilters.to = single;
        state.draftFilters.year = '';
        state.draftFilters.quarter = '';
        state.draftFilters.month = '';
        $('f-year').value = '';
        $('f-quarter').value = '';
        $('f-month').value = '';
      } else if (dates.length === 2) {
        state.draftFilters.from = datePicker.formatDate(dates[0], 'Y-m-d');
        state.draftFilters.to = datePicker.formatDate(dates[1], 'Y-m-d');
        state.draftFilters.year = '';
        state.draftFilters.quarter = '';
        state.draftFilters.month = '';
        $('f-year').value = '';
        $('f-quarter').value = '';
        $('f-month').value = '';
        if (state.draftFilters.from === state.draftFilters.to && datePicker.altInput) {
          datePicker.altInput.value = datePicker.formatDate(dates[0], 'M j, Y');
        }
      } else {
        state.draftFilters.from = '';
        state.draftFilters.to = '';
      }
      // Immediately reflect selected date / dragged week on Dashboard
      if (state.draftFilters.from && state.draftFilters.to) {
        state.filters = { ...state.draftFilters };
        state.appliedMode = 'filtered';
        renderAll();
      }
    },
  });
}

function onDraftPeriodChange() {
  state.draftFilters.year = $('f-year').value;
  state.draftFilters.quarter = $('f-quarter').value;
  state.draftFilters.month = $('f-month').value;
  if ((state.draftFilters.year || state.draftFilters.quarter || state.draftFilters.month) && (state.draftFilters.from || state.draftFilters.to)) {
    if (datePicker) datePicker.clear(false);
    state.draftFilters.from = '';
    state.draftFilters.to = '';
  }
  syncCalendarView();
}

$('f-year')?.addEventListener('change', onDraftPeriodChange);
$('f-quarter')?.addEventListener('change', onDraftPeriodChange);
$('f-month')?.addEventListener('change', onDraftPeriodChange);
$('f-category')?.addEventListener('change', () => {
  state.draftFilters.category = $('f-category').value;
  populateFilterDropdowns();
  state.draftFilters.product = $('f-product').value;
});
$('f-product')?.addEventListener('change', () => {
  state.draftFilters.product = $('f-product').value;
});

$('filters')?.addEventListener('submit', (e) => {
  e.preventDefault();
  state.filters = { ...state.draftFilters };
  state.appliedMode = 'filtered';
  renderAll();
});

$('filters-reset')?.addEventListener('click', () => {
  state.draftFilters = { ...NO_FILTERS };
  state.filters = { ...NO_FILTERS };
  state.appliedMode = 'today';
  $('f-year').value = '';
  $('f-quarter').value = '';
  $('f-month').value = '';
  $('f-category').value = '';
  populateFilterDropdowns();
  $('f-product').value = '';
  if (datePicker) datePicker.clear(false);
  renderAll();
});

$('alert-feed-chips').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-alert-mode]');
  if (!btn) return;
  state.alertMode = btn.dataset.alertMode;
  $('alert-feed-chips').querySelectorAll('.chip').forEach(c => {
    const active = c.dataset.alertMode === state.alertMode;
    c.classList.toggle('is-active', active);
    c.setAttribute('aria-pressed', String(active));
  });
  renderAlertsFeed(computeStockAlerts());
});

$('orders-queue-body').addEventListener('click', (e) => {
  const row = e.target.closest('tr[data-open-tx]');
  if (row) openOrderModal(row.dataset.openTx);
});

$('transit-list').addEventListener('click', async (e) => {
  if (e.target.closest('[data-stop-prop]')) return;
  const copyBtn = e.target.closest('button[data-copy-track]');
  if (copyBtn) {
    e.stopPropagation();
    const code = copyBtn.dataset.copyTrack;
    try { await navigator.clipboard.writeText(code); } catch { /* ignore */ }
    copyBtn.classList.add('is-copied');
    copyBtn.textContent = 'Copied ✓';
    setTimeout(() => {
      copyBtn.classList.remove('is-copied');
      copyBtn.textContent = 'Copy';
    }, 1400);
    return;
  }
  const item = e.target.closest('li[data-open-tx]');
  if (item) openOrderModal(item.dataset.openTx);
});

$('modal-close').addEventListener('click', closeOrderModal);
$('modal-cancel').addEventListener('click', closeOrderModal);
$('order-modal').addEventListener('click', (e) => {
  if (e.target === $('order-modal')) closeOrderModal();
});
$('modal-form').addEventListener('submit', saveOrderModal);

loadDashboard();
