import { supabase } from './supabaseClient.js';

export const MANILA_TZ = 'Asia/Manila';
export const DEFAULT_TAX_RATE = 0.12; // 12% VAT fallback when snapshotted tax is not stored

/* ============================================================================
   Date Range Helpers (Asia/Manila)
   ============================================================================ */
export function getManilaDateParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: MANILA_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  return {
    year: Number(parts.find(p => p.type === 'year')?.value || date.getFullYear()),
    month: Number(parts.find(p => p.type === 'month')?.value || date.getMonth() + 1),
    day: Number(parts.find(p => p.type === 'day')?.value || date.getDate()),
  };
}

export function toManilaDateStr(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
  const { year, month, day } = getManilaDateParts(d);
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatYmd(year, month, day) {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

export function formatReadableDate(ymd) {
  if (!ymd) return '—';
  const [y, m, d] = String(ymd).slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return ymd;
  return new Date(y, m - 1, d).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function resolveDateRange(preset, customStart = '', customEnd = '') {
  const { year, month, day } = getManilaDateParts();
  const today = formatYmd(year, month, day);

  if (preset === 'all') {
    return { preset: 'all', start: '', end: '', label: 'All Time' };
  }
  if (preset === 'today') {
    return { preset: 'today', start: today, end: today, label: `Today (${formatReadableDate(today)})` };
  }
  if (preset === 'week') {
    const dt = new Date(year, month - 1, day);
    const dow = dt.getDay(); // 0 = Sun
    dt.setDate(dt.getDate() - dow);
    const start = formatYmd(dt.getFullYear(), dt.getMonth() + 1, dt.getDate());
    return { preset: 'week', start, end: today, label: `This Week (${formatReadableDate(start)} – ${formatReadableDate(today)})` };
  }
  if (preset === 'month') {
    const start = formatYmd(year, month, 1);
    return { preset: 'month', start, end: today, label: `This Month (${formatReadableDate(start)} – ${formatReadableDate(today)})` };
  }
  if (preset === 'quarter') {
    const qStartMonth = Math.floor((month - 1) / 3) * 3 + 1;
    const start = formatYmd(year, qStartMonth, 1);
    const qNum = Math.floor((month - 1) / 3) + 1;
    return { preset: 'quarter', start, end: today, label: `This Quarter (Q${qNum} ${year})` };
  }
  if (preset === 'year') {
    const start = formatYmd(year, 1, 1);
    return { preset: 'year', start, end: today, label: `This Year (${year})` };
  }
  if (preset === 'custom') {
    const start = customStart || '';
    const end = customEnd || '';
    if (start && end) {
      const [s, e] = start <= end ? [start, end] : [end, start];
      return { preset: 'custom', start: s, end: e, label: `${formatReadableDate(s)} – ${formatReadableDate(e)}` };
    }
    if (start) return { preset: 'custom', start, end: '', label: `From ${formatReadableDate(start)}` };
    if (end) return { preset: 'custom', start: '', end, label: `Up to ${formatReadableDate(end)}` };
    return { preset: 'custom', start: '', end: '', label: 'Custom Range' };
  }
  return { preset: 'all', start: '', end: '', label: 'All Time' };
}

export const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export function describeDateFilter(period) {
  if (!period) return 'All Time';
  if (period.from && period.to) {
    return `${formatReadableDate(period.from)} – ${formatReadableDate(period.to)}`;
  }
  const parts = [];
  if (period.year) parts.push(period.year);
  if (period.quarter) parts.push(`Q${period.quarter}`);
  if (period.month) parts.push(MONTHS[Number(period.month) - 1] || `Month ${period.month}`);
  return parts.length ? parts.join(' · ') : 'All Time';
}

export function hasDateFilter(period) {
  return Boolean(period && (period.from || period.to || period.year || period.quarter || period.month));
}

export function isDateInRange(isoOrYmd, period) {
  if (!hasDateFilter(period)) return true;
  if (!isoOrYmd) return false;
  const ymd = isoOrYmd.length === 10 ? isoOrYmd : toManilaDateStr(isoOrYmd);
  if (!ymd) return false;

  if (period.from && ymd < period.from) return false;
  if (period.to && ymd > period.to) return false;
  if (period.year && ymd.slice(0, 4) !== String(period.year)) return false;
  const month = Number(ymd.slice(5, 7));
  if (period.month && month !== Number(period.month)) return false;
  if (period.quarter && Math.ceil(month / 3) !== Number(period.quarter)) return false;
  return true;
}

/* ============================================================================
   Supabase Data Fetcher (Safe, Non-Sensitive Columns Only)
   ============================================================================ */
let cachedDataset = null;

export function clearReportsCache() {
  cachedDataset = null;
}

async function safeSelect(table, columns, orderBy = null) {
  let query = supabase.from(table).select(columns);
  if (orderBy) {
    query = query.order(orderBy.column, { ascending: Boolean(orderBy.ascending) });
  }
  const { data, error } = await query;
  if (error) {
    console.warn(`Reports: could not load ${table}:`, error.message);
    return { data: [], error };
  }
  return { data: data || [], error: null };
}

/**
 * Fetches all MiniLikha operational tables in parallel.
 * Strictly excludes sensitive credential fields (password_hash, security_questions, customer_password).
 */
export async function fetchAllReportData(forceRefresh = false) {
  if (cachedDataset && !forceRefresh) return cachedDataset;

  const [
    productsRes,
    finishedGoodsRes,
    rawMaterialsRes,
    materialsReqRes,
    customersRes,
    transactionsRes,
    txDetailsRes,
    suppliersRes,
    staffRes,
    loginHistoryRes,
  ] = await Promise.all([
    safeSelect(
      'product_management',
      'product_id,product_sku,product_name,product_category,product_description,product_variations,product_price,lowstock_thereshold,product_status,customizable,creation_timestamp',
      { column: 'product_id', ascending: true }
    ),
    safeSelect(
      'finished_goods',
      'id,product_id,variation_name,variation_quantity',
      { column: 'id', ascending: true }
    ),
    safeSelect(
      'raw_materials',
      'id,material_SKU,material_name,material_category,material_price,"re-order_level",status,material_variation,material_unit,variation_quantity',
      { column: 'id', ascending: true }
    ),
    safeSelect(
      'materials_required',
      'requirement_id,product_id,material_id,material_name,color,quantity_required,unit'
    ),
    safeSelect(
      'customer_management',
      'customer_id,customer_code,customer_name,customer_email,customer_number,customer_address,total_orders,total_spent,last_order',
      { column: 'customer_id', ascending: true }
    ),
    safeSelect(
      'transactions',
      'transaction_id,txn_code,customer_id,delivery_address,total_amount,payment_amount,payment_method,order_status,delivery_date,processed_by,created_at',
      { column: 'created_at', ascending: false }
    ),
    safeSelect(
      'transaction_details',
      'detail_id,transaction_id,product_id,variation_name,quantity,unit_price,custom_options,custom_notes',
      { column: 'detail_id', ascending: true }
    ),
    safeSelect(
      'suppliers',
      'supplier_id,supplier_code,supplier_name,contact_person,contact_number,email,website_link,address,material_focus,payment_terms,lead_time_days,is_active,notes',
      { column: 'supplier_id', ascending: true }
    ),
    // SAFE STAFF COLUMNS ONLY — never fetch password_hash or security_questions
    safeSelect(
      'staff_management',
      'staff_id,staff_code,full_name,contact_number,email,position,staff_address,updated_at',
      { column: 'staff_id', ascending: true }
    ),
    safeSelect(
      'login_history',
      'login_id,staff_id,role,status,logged_in_at,logged_out_at',
      { column: 'logged_in_at', ascending: false }
    ),
  ]);

  if (productsRes.error && transactionsRes.error) {
    throw new Error('Could not connect to Supabase to load report data.');
  }

  cachedDataset = {
    fetchedAt: new Date(),
    products: productsRes.data,
    finishedGoods: finishedGoodsRes.data,
    rawMaterials: rawMaterialsRes.data,
    materialsRequired: materialsReqRes.data,
    customers: customersRes.data,
    transactions: transactionsRes.data,
    transactionDetails: txDetailsRes.data,
    suppliers: suppliersRes.data,
    staff: staffRes.data,
    loginHistory: loginHistoryRes.data,
  };
  return cachedDataset;
}

/* ============================================================================
   Shared Normalizers & Tax Breakdown
   ============================================================================ */
const CANCELLED_STATUSES = new Set(['cancelled', 'canceled', 'void']);
const COMPLETED_STATUSES = new Set(['completed', 'delivered', 'paid', 'confirmed']);

export function isCancelledStatus(status) {
  return CANCELLED_STATUSES.has(String(status || '').toLowerCase());
}

export function isCompletedStatus(status) {
  return COMPLETED_STATUSES.has(String(status || '').toLowerCase());
}

export function computeOrderTaxBreakdown(tx, lineSum) {
  const total = tx.total_amount != null ? Number(tx.total_amount) : lineSum;
  // Use snapshotted tax/subtotal if present in the database row
  if (tx.subtotal != null && tx.tax_amount != null) {
    return {
      subtotal: Number(tx.subtotal) || 0,
      tax: Number(tx.tax_amount) || 0,
      total: Number(total) || 0,
    };
  }
  // Configurable VAT-inclusive fallback (preserves total integrity)
  const safeTotal = Number.isFinite(total) ? total : 0;
  const subtotal = safeTotal / (1 + DEFAULT_TAX_RATE);
  const tax = safeTotal - subtotal;
  return { subtotal, tax, total: safeTotal };
}

/* ============================================================================
   6 Section Aggregators (Products, Customers, Transactions, Inventory, Suppliers, Staff)
   ============================================================================ */

export function buildProductsReport(data, range, filters) {
  const txInRange = data.transactions.filter(
    tx => !isCancelledStatus(tx.order_status) && isDateInRange(tx.created_at, range)
  );
  const validTxIds = new Set(txInRange.map(tx => String(tx.transaction_id)));

  const salesByProduct = new Map();
  data.transactionDetails.forEach(d => {
    if (!validTxIds.has(String(d.transaction_id))) return;
    const pid = String(d.product_id);
    const cur = salesByProduct.get(pid) || { units: 0, revenue: 0 };
    const qty = Number(d.quantity) || 0;
    const price = Number(d.unit_price) || 0;
    cur.units += qty;
    cur.revenue += qty * price;
    salesByProduct.set(pid, cur);
  });

  const allRows = data.products.map(p => {
    const pid = String(p.product_id);
    const stats = salesByProduct.get(pid) || { units: 0, revenue: 0 };
    const productType = p.customizable ? 'Customized' : 'Pre-Made';
    const rawStatus = String(p.product_status || 'Active');
    const isActive = rawStatus.toLowerCase() === 'active';
    const variations = String(p.product_variations || '').trim();
    return {
      id: pid,
      sku: p.product_sku || `PRD-${pid}`,
      name: p.product_name || 'Unnamed Product',
      productType,
      category: p.product_category || 'Uncategorized',
      basePrice: Number(p.product_price) || 0,
      customizationInfo: p.customizable
        ? (variations ? `Customizable parts: ${variations}` : 'Made to Order')
        : (variations ? `Variations: ${variations}` : 'Standard'),
      unitsSold: stats.units,
      revenue: stats.revenue,
      status: isActive ? 'Active' : 'Hidden',
    };
  });

  const categories = [...new Set(allRows.map(r => r.category))].sort();
  const q = String(filters.search || '').trim().toLowerCase();

  const rows = allRows.filter(r => {
    if (filters.category && filters.category !== 'All' && r.category !== filters.category) return false;
    if (filters.type && filters.type !== 'All' && r.productType !== filters.type) return false;
    if (filters.status && filters.status !== 'All' && r.status !== filters.status) return false;
    if (q) {
      const hay = `${r.sku} ${r.name} ${r.category} ${r.productType} ${r.customizationInfo} ${r.status}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const preMadeCount = rows.filter(r => r.productType === 'Pre-Made').length;
  const customCount = rows.filter(r => r.productType === 'Customized').length;
  const activeCount = rows.filter(r => r.status === 'Active').length;
  const hiddenCount = rows.length - activeCount;

  const topProducts = [...rows]
    .sort((a, b) => b.revenue - a.revenue || b.unitsSold - a.unitsSold || a.name.localeCompare(b.name))
    .slice(0, 8);

  return {
    filterOptions: { categories },
    kpis: [
      { label: 'Total Products', value: rows.length, format: 'number', sub: `${categories.length} categories` },
      { label: 'Pre-Made vs. Customized', value: `${preMadeCount} / ${customCount}`, format: 'raw', sub: `${preMadeCount} Pre-Made · ${customCount} Customized` },
      { label: 'Active vs. Hidden', value: `${activeCount} / ${hiddenCount}`, format: 'raw', sub: `${activeCount} Active · ${hiddenCount} Hidden` },
    ],
    chart: {
      title: 'Top Products by Revenue',
      subtitle: 'Top catalog items ranked by revenue in the selected date range',
      type: 'horizontalBar',
      labels: topProducts.map(p => p.name),
      datasets: [
        {
          label: 'Revenue (₱)',
          data: topProducts.map(p => p.revenue),
          units: topProducts.map(p => p.unitsSold),
        },
      ],
    },
    rows,
  };
}

export function buildCustomersReport(data, range, filters) {
  const txByCustomer = new Map();
  data.transactions.forEach(tx => {
    if (isCancelledStatus(tx.order_status)) return;
    if (!isDateInRange(tx.created_at, range)) return;
    const cid = String(tx.customer_id);
    const cur = txByCustomer.get(cid) || { orders: 0, spend: 0, lastDate: '' };
    cur.orders += 1;
    cur.spend += Number(tx.total_amount) || 0;
    const dt = toManilaDateStr(tx.created_at);
    if (dt > cur.lastDate) cur.lastDate = dt;
    txByCustomer.set(cid, cur);
  });

  const isAllTime = !hasDateFilter(range);

  const allRows = data.customers.map(c => {
    const cid = String(c.customer_id);
    const rangeStats = txByCustomer.get(cid);
    const totalOrders = isAllTime
      ? Math.max(Number(c.total_orders) || 0, rangeStats?.orders || 0)
      : (rangeStats?.orders || 0);
    const totalSpend = isAllTime
      ? Math.max(Number(c.total_spent) || 0, rangeStats?.spend || 0)
      : (rangeStats?.spend || 0);
    const lastOrder = rangeStats?.lastDate || (c.last_order ? toManilaDateStr(c.last_order) : '');
    const customerType = totalOrders > 1 ? 'Repeat' : 'New';

    return {
      id: cid,
      code: c.customer_code || `CUST-${cid}`,
      name: c.customer_name || 'Unnamed Customer',
      email: c.customer_email || '—',
      phone: c.customer_number || '—',
      address: c.customer_address || '—',
      totalOrders,
      totalSpend,
      lastOrder,
      customerType,
    };
  });

  const q = String(filters.search || '').trim().toLowerCase();
  const rows = allRows.filter(r => {
    if (!isAllTime && r.totalOrders === 0 && !isDateInRange(r.lastOrder, range)) return false;
    if (filters.type && filters.type !== 'All' && r.customerType !== filters.type) return false;
    if (q) {
      const hay = `${r.code} ${r.name} ${r.email} ${r.phone} ${r.address} ${r.customerType}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const repeatCount = rows.filter(r => r.customerType === 'Repeat').length;
  const newCount = rows.length - repeatCount;
  const totalSpendAll = rows.reduce((s, r) => s + r.totalSpend, 0);
  const avgSpend = rows.length > 0 ? totalSpendAll / rows.length : 0;

  return {
    filterOptions: {},
    kpis: [
      { label: 'Total Customers', value: rows.length, format: 'number', sub: `${newCount} New · ${repeatCount} Repeat` },
      { label: 'Repeat Customers', value: repeatCount, format: 'number', sub: rows.length ? `${Math.round((repeatCount / rows.length) * 100)}% retention` : '0% retention' },
      { label: 'Avg. Customer Spend', value: avgSpend, format: 'currency', sub: `Total spend: ₱${totalSpendAll.toLocaleString('en-PH', { maximumFractionDigits: 2 })}` },
    ],
    chart: {
      title: 'New vs. Repeat Customers',
      subtitle: 'Customer loyalty breakdown for the selected period',
      type: 'doughnut',
      labels: ['Repeat Customers', 'New Customers'],
      datasets: [{ label: 'Customers', data: [repeatCount, newCount] }],
    },
    rows,
  };
}

export function buildTransactionsReport(data, range, filters) {
  const customerMap = new Map(data.customers.map(c => [String(c.customer_id), c.customer_name || `Customer #${c.customer_id}`]));
  const productMap = new Map(data.products.map(p => [String(p.product_id), p]));
  const staffMap = new Map(data.staff.map(s => [String(s.staff_id), s.full_name || s.staff_code || `Staff #${s.staff_id}`]));

  const detailsByTx = new Map();
  data.transactionDetails.forEach(d => {
    const tid = String(d.transaction_id);
    if (!detailsByTx.has(tid)) detailsByTx.set(tid, []);
    const prod = productMap.get(String(d.product_id));
    const qty = Number(d.quantity) || 0;
    const unitPrice = Number(d.unit_price) || 0;
    detailsByTx.get(tid).push({
      detailId: d.detail_id,
      productName: prod?.product_name || `Product #${d.product_id}`,
      productType: prod?.customizable ? 'Customized' : 'Pre-Made',
      variation: d.variation_name || 'Standard',
      customOptions: d.custom_options || null,
      customNotes: d.custom_notes || '',
      quantity: qty,
      unitPrice,
      lineSubtotal: qty * unitPrice,
    });
  });

  const allRows = data.transactions
    .filter(tx => isDateInRange(tx.created_at, range))
    .map(tx => {
      const tid = String(tx.transaction_id);
      const items = detailsByTx.get(tid) || [];
      const lineSum = items.reduce((s, i) => s + i.lineSubtotal, 0);
      const { subtotal, tax, total } = computeOrderTaxBreakdown(tx, lineSum);
      const hasCustom = items.some(i => i.productType === 'Customized');
      const hasPreMade = items.some(i => i.productType === 'Pre-Made');
      const orderType = hasCustom && hasPreMade ? 'Mixed' : hasCustom ? 'Customized' : 'Pre-Made';
      const staffName = tx.processed_by != null
        ? (staffMap.get(String(tx.processed_by)) || String(tx.processed_by))
        : 'System / Unassigned';

      return {
        id: tid,
        orderCode: (tx.txn_code && tx.txn_code.trim()) || `#${tid}`,
        createdAt: tx.created_at || '',
        dateStr: toManilaDateStr(tx.created_at),
        customerName: customerMap.get(String(tx.customer_id)) || 'Walk-in Customer',
        paymentMethod: tx.payment_method || '—',
        status: tx.order_status || 'Pending',
        orderType,
        subtotal,
        tax,
        total,
        handledBy: staffName,
        items,
      };
    });

  const statuses = [...new Set(allRows.map(r => r.status))].sort();
  const q = String(filters.search || '').trim().toLowerCase();

  const rows = allRows.filter(r => {
    if (filters.status && filters.status !== 'All' && r.status !== filters.status) return false;
    if (filters.type && filters.type !== 'All') {
      if (filters.type === 'Customized' && r.orderType !== 'Customized' && r.orderType !== 'Mixed') return false;
      if (filters.type === 'Pre-Made' && r.orderType !== 'Pre-Made' && r.orderType !== 'Mixed') return false;
    }
    if (q) {
      const itemNames = r.items.map(i => `${i.productName} ${i.variation}`).join(' ');
      const hay = `${r.orderCode} ${r.customerName} ${r.status} ${r.paymentMethod} ${r.handledBy} ${itemNames}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const nonCancelled = rows.filter(r => !isCancelledStatus(r.status));
  const grossSales = nonCancelled.reduce((s, r) => s + r.total, 0);
  const netSubtotal = nonCancelled.reduce((s, r) => s + r.subtotal, 0);
  const taxCollected = nonCancelled.reduce((s, r) => s + r.tax, 0);
  const completedCount = rows.filter(r => isCompletedStatus(r.status)).length;
  const pendingCancelledCount = rows.length - completedCount;
  const avgOrderValue = nonCancelled.length > 0 ? grossSales / nonCancelled.length : 0;

  // Group sales over time by date (YYYY-MM-DD)
  const byDate = new Map();
  nonCancelled.forEach(r => {
    const key = r.dateStr || 'Unknown';
    byDate.set(key, (byDate.get(key) || 0) + r.total);
  });
  const sortedDates = [...byDate.keys()].sort();

  return {
    filterOptions: { statuses },
    kpis: [
      {
        label: 'Gross Sales',
        value: grossSales,
        format: 'currency',
        sub: `Net: ₱${netSubtotal.toLocaleString('en-PH', { maximumFractionDigits: 2 })} · Tax: ₱${taxCollected.toLocaleString('en-PH', { maximumFractionDigits: 2 })}`,
      },
      {
        label: 'Completed vs. Other Orders',
        value: `${completedCount} / ${pendingCancelledCount}`,
        format: 'raw',
        sub: `${completedCount} Completed/Confirmed · ${pendingCancelledCount} Pending/Cancelled`,
      },
      {
        label: 'Average Order Value',
        value: avgOrderValue,
        format: 'currency',
        sub: `Across ${nonCancelled.length} active ${nonCancelled.length === 1 ? 'order' : 'orders'}`,
      },
    ],
    chart: {
      title: 'Sales & Revenue Over Time',
      subtitle: 'Daily gross sales across the selected date range',
      type: 'line',
      labels: sortedDates.map(formatReadableDate),
      datasets: [
        {
          label: 'Gross Sales (₱)',
          data: sortedDates.map(d => byDate.get(d)),
        },
      ],
    },
    rows,
  };
}

export function buildInventoryReport(data, _range, filters) {
  const rawMatById = new Map(data.rawMaterials.map(m => [String(m.id), m]));
  const unavailableCustomProducts = new Set();
  data.materialsRequired.forEach(req => {
    const m = rawMatById.get(String(req.material_id));
    const qty = Number(m?.variation_quantity) || 0;
    const reorder = Number(m?.['re-order_level']) || 0;
    const needed = Number(req.quantity_required) || 0;
    if (!m || qty <= 0 || qty <= reorder || (needed > 0 && qty < needed)) {
      unavailableCustomProducts.add(String(req.product_id));
    }
  });

  // Match supplier names to raw materials via material_focus / category when no explicit supplier column exists
  const findSupplierForMaterial = (mat) => {
    if (mat.supplier_name || mat.supplier) return mat.supplier_name || mat.supplier;
    const cat = String(mat.material_category || '').toLowerCase();
    const name = String(mat.material_name || '').toLowerCase();
    const match = data.suppliers.find(s => {
      const focus = String(s.material_focus || '').toLowerCase();
      return focus && (focus.includes(cat) || cat.includes(focus) || name.includes(focus));
    });
    return match ? match.supplier_name : '—';
  };

  const fgByProduct = new Map();
  data.finishedGoods.forEach(fg => {
    const pid = String(fg.product_id);
    if (!fgByProduct.has(pid)) fgByProduct.set(pid, []);
    fgByProduct.get(pid).push(fg);
  });

  const allRows = [];

  // 1. Pre-Made & Customized Products
  data.products.forEach(p => {
    const pid = String(p.product_id);
    const isCustom = Boolean(p.customizable);
    const fgs = fgByProduct.get(pid) || [];
    const totalThreshold = Number(p.lowstock_thereshold) || 0;

    if (isCustom) {
      const matLow = unavailableCustomProducts.has(pid);
      allRows.push({
        id: `custom-${pid}`,
        sku: p.product_sku || `PRD-${pid}`,
        name: p.product_name || 'Unnamed Product',
        itemType: 'Customized Goods',
        category: p.product_category || 'Uncategorized',
        variation: String(p.product_variations || 'Custom Parts'),
        stock: null,
        stockDisplay: matLow ? '—' : 'On Demand',
        threshold: null,
        status: matLow ? 'Materials Low' : 'Made to Order',
        supplier: '—',
        isTrackedStock: false,
      });
    } else if (fgs.length > 0) {
      const perVarThreshold = Math.ceil(totalThreshold / fgs.length);
      fgs.forEach(fg => {
        const stock = Number(fg.variation_quantity) || 0;
        const status = stock <= 0 ? 'Out of Stock' : stock <= perVarThreshold ? 'Low Stock' : 'In Stock';
        allRows.push({
          id: `fg-${fg.id}`,
          sku: p.product_sku || `PRD-${pid}`,
          name: p.product_name || 'Unnamed Product',
          itemType: 'Pre-Made Goods',
          category: p.product_category || 'Uncategorized',
          variation: fg.variation_name || 'Default',
          stock,
          stockDisplay: String(stock),
          threshold: perVarThreshold,
          status,
          supplier: '—',
          isTrackedStock: true,
        });
      });
    } else {
      allRows.push({
        id: `prod-${pid}`,
        sku: p.product_sku || `PRD-${pid}`,
        name: p.product_name || 'Unnamed Product',
        itemType: 'Pre-Made Goods',
        category: p.product_category || 'Uncategorized',
        variation: String(p.product_variations || 'Default'),
        stock: 0,
        stockDisplay: '0',
        threshold: totalThreshold,
        status: 'Out of Stock',
        supplier: '—',
        isTrackedStock: true,
      });
    }
  });

  // 2. Raw Materials
  data.rawMaterials.forEach(m => {
    const stock = Number(m.variation_quantity) || 0;
    const threshold = Number(m['re-order_level']) || 0;
    const status = stock <= 0 ? 'Out of Stock' : stock <= threshold ? 'Low Stock' : 'In Stock';
    const unit = m.material_unit ? ` ${m.material_unit}` : '';
    allRows.push({
      id: `mat-${m.id}`,
      sku: m.material_SKU || `MTL-${m.id}`,
      name: m.material_name || 'Unnamed Material',
      itemType: 'Raw Materials',
      category: m.material_category || 'Uncategorized',
      variation: m.material_variation || 'No Color',
      stock,
      stockDisplay: `${stock}${unit}`,
      threshold,
      status,
      supplier: findSupplierForMaterial(m),
      isTrackedStock: true,
    });
  });

  const q = String(filters.search || '').trim().toLowerCase();
  const rows = allRows.filter(r => {
    if (filters.type && filters.type !== 'All' && r.itemType !== filters.type) return false;
    if (filters.status && filters.status !== 'All' && r.status !== filters.status) return false;
    if (q) {
      const hay = `${r.sku} ${r.name} ${r.itemType} ${r.category} ${r.variation} ${r.status} ${r.supplier}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  // Never falsely flag Made to Order customized items in low-stock or out-of-stock KPIs
  const tracked = rows.filter(r => r.isTrackedStock);
  const lowStockCount = tracked.filter(r => r.status === 'Low Stock').length;
  const outOfStockCount = tracked.filter(r => r.status === 'Out of Stock').length;
  const rawMaterialUnits = rows
    .filter(r => r.itemType === 'Raw Materials')
    .reduce((s, r) => s + (Number(r.stock) || 0), 0);

  // Closest to reorder (tracked items only, sorted by stock - threshold ascending)
  const closestToReorder = [...tracked]
    .sort((a, b) => (a.stock - a.threshold) - (b.stock - b.threshold))
    .slice(0, 8);

  return {
    filterOptions: {},
    kpis: [
      { label: 'Low Stock Alerts', value: lowStockCount, format: 'number', sub: 'Pre-Made & Raw Materials at/below threshold' },
      { label: 'Out of Stock Items', value: outOfStockCount, format: 'number', sub: 'Excludes Made to Order custom products' },
      { label: 'Tracked Items / Raw Stock', value: `${tracked.length} items`, format: 'raw', sub: `${rawMaterialUnits.toLocaleString()} raw material units on hand` },
    ],
    chart: {
      title: 'Current Stock vs. Low Stock Threshold',
      subtitle: 'Tracked items closest to reorder (excludes Made to Order)',
      type: 'groupedBar',
      labels: closestToReorder.map(i => `${i.name} (${i.variation})`),
      datasets: [
        { label: 'Current Stock', data: closestToReorder.map(i => i.stock) },
        { label: 'Low Stock Threshold', data: closestToReorder.map(i => i.threshold) },
      ],
    },
    rows,
  };
}

export function buildSuppliersReport(data, _range, filters) {
  const allRows = data.suppliers.map(s => {
    const focus = String(s.material_focus || '').toLowerCase();
    const linkedMaterials = data.rawMaterials.filter(m => {
      const explicitSupplier = String(m.supplier_name || m.supplier || '').toLowerCase();
      if (explicitSupplier && explicitSupplier === String(s.supplier_name || '').toLowerCase()) return true;
      if (!focus) return false;
      const cat = String(m.material_category || '').toLowerCase();
      const name = String(m.material_name || '').toLowerCase();
      return focus.includes(cat) || cat.includes(focus) || name.includes(focus);
    });
    const lowStockMaterials = linkedMaterials.filter(m => {
      const stock = Number(m.variation_quantity) || 0;
      const threshold = Number(m['re-order_level']) || 0;
      return stock <= threshold;
    });

    const isActive = s.is_active !== false;
    return {
      id: String(s.supplier_id),
      code: s.supplier_code || `SUP-${s.supplier_id}`,
      name: s.supplier_name || 'Unnamed Supplier',
      contactPerson: s.contact_person || '—',
      contactInfo: [s.contact_number, s.email].filter(Boolean).join(' · ') || '—',
      materialFocus: s.material_focus || '—',
      leadTime: s.lead_time_days != null ? `${s.lead_time_days} days` : '—',
      suppliedCount: linkedMaterials.length,
      lowStockCount: lowStockMaterials.length,
      status: isActive ? 'Active' : 'Inactive',
    };
  });

  const q = String(filters.search || '').trim().toLowerCase();
  const rows = allRows.filter(r => {
    if (filters.status && filters.status !== 'All' && r.status !== filters.status) return false;
    if (filters.supplier && filters.supplier !== 'All' && r.name !== filters.supplier) return false;
    if (q) {
      const hay = `${r.code} ${r.name} ${r.contactPerson} ${r.contactInfo} ${r.materialFocus} ${r.status}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const activeCount = rows.filter(r => r.status === 'Active').length;
  const withLowStock = rows.filter(r => r.lowStockCount > 0).length;

  return {
    filterOptions: {
      suppliers: [...new Set(allRows.map(r => r.name))].sort(),
    },
    kpis: [
      { label: 'Total Suppliers', value: rows.length, format: 'number', sub: `${activeCount} active accounts` },
      { label: 'Active Suppliers', value: activeCount, format: 'number', sub: `${rows.length - activeCount} inactive` },
      { label: 'Suppliers w/ Low Stock', value: withLowStock, format: 'number', sub: 'Linked to materials at/below reorder' },
    ],
    chart: {
      title: 'Supplied & Low-Stock Materials per Supplier',
      subtitle: 'Comparison of linked raw materials and low-stock items',
      type: 'groupedBar',
      labels: rows.map(r => r.name),
      datasets: [
        { label: 'Supplied Materials', data: rows.map(r => r.suppliedCount) },
        { label: 'Low-Stock Materials', data: rows.map(r => r.lowStockCount) },
      ],
    },
    rows,
  };
}

export function buildStaffReport(data, range, filters) {
  const logsInRange = data.loginHistory.filter(l => isDateInRange(l.logged_in_at, range));
  const logsByStaff = new Map();
  logsInRange.forEach(l => {
    const sid = String(l.staff_id);
    const cur = logsByStaff.get(sid) || { count: 0, lastAt: '' };
    cur.count += 1;
    if (l.logged_in_at && l.logged_in_at > cur.lastAt) cur.lastAt = l.logged_in_at;
    logsByStaff.set(sid, cur);
  });

  // Also check overall latest login if none in current range
  const latestOverallByStaff = new Map();
  data.loginHistory.forEach(l => {
    const sid = String(l.staff_id);
    if (l.logged_in_at && l.logged_in_at > (latestOverallByStaff.get(sid) || '')) {
      latestOverallByStaff.set(sid, l.logged_in_at);
    }
  });

  const allRows = data.staff.map(s => {
    const sid = String(s.staff_id);
    const stats = logsByStaff.get(sid) || { count: 0, lastAt: '' };
    const status = String(s.status || s.staff_status || 'Active').toLowerCase() === 'inactive' ? 'Inactive' : 'Active';
    return {
      id: sid,
      staffCode: s.staff_code || `STF-${sid}`,
      fullName: s.full_name || 'Unnamed Staff',
      position: s.position || 'Staff',
      email: s.email || '—',
      status,
      lastActivity: stats.lastAt || latestOverallByStaff.get(sid) || '',
      actionCount: stats.count,
    };
  });

  const roles = [...new Set(allRows.map(r => r.position))].sort();
  const q = String(filters.search || '').trim().toLowerCase();

  const rows = allRows.filter(r => {
    if (filters.role && filters.role !== 'All' && r.position !== filters.role) return false;
    if (filters.status && filters.status !== 'All' && r.status !== filters.status) return false;
    if (q) {
      const hay = `${r.staffCode} ${r.fullName} ${r.position} ${r.email} ${r.status}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const activeCount = rows.filter(r => r.status === 'Active').length;
  const inactiveCount = rows.length - activeCount;
  const totalActions = rows.reduce((s, r) => s + r.actionCount, 0);

  const sortedByActions = [...rows].sort((a, b) => b.actionCount - a.actionCount || a.fullName.localeCompare(b.fullName));

  return {
    filterOptions: { roles },
    kpis: [
      { label: 'Total Staff Accounts', value: rows.length, format: 'number', sub: `${roles.length} positions` },
      { label: 'Active vs. Inactive', value: `${activeCount} / ${inactiveCount}`, format: 'raw', sub: `${activeCount} Active · ${inactiveCount} Inactive` },
      { label: 'Total Logged Actions', value: totalActions, format: 'number', sub: `Sign-in & session logs in range` },
    ],
    chart: {
      title: 'Logged Actions per Staff Member',
      subtitle: 'Recorded login & session activity within the selected date range',
      type: 'horizontalBar',
      labels: sortedByActions.map(s => s.fullName),
      datasets: [
        { label: 'Logged Actions', data: sortedByActions.map(s => s.actionCount) },
      ],
    },
    rows,
  };
}
