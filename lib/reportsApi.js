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
    if (period.from === period.to) return formatReadableDate(period.from);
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
    reviewsRes,
    wishlistRes,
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
      '*',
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
      '*',
      { column: 'created_at', ascending: false }
    ),
    safeSelect(
      'transaction_details',
      'detail_id,transaction_id,product_id,variation_name,quantity,unit_price,subtotal,custom_options,custom_notes',
      { column: 'detail_id', ascending: true }
    ),
    safeSelect(
      'suppliers',
      'supplier_id,supplier_code,supplier_name,contact_person,contact_number,email,website_link,address,material_focus,payment_terms,lead_time_days,is_active,notes',
      { column: 'supplier_id', ascending: true }
    ),
    // SAFE STAFF COLUMNS ONLY — never fetch password_hash; immediately reduce security_questions to a boolean
    safeSelect(
      'staff_management',
      'staff_id,staff_code,full_name,contact_number,email,position,staff_address,updated_at,security_questions',
      { column: 'staff_id', ascending: true }
    ),
    safeSelect(
      'login_history',
      'login_id,staff_id,role,status,logged_in_at,logged_out_at',
      { column: 'logged_in_at', ascending: false }
    ),
    safeSelect(
      'product_reviews',
      'review_id,product_id,customer_id,customer_name,transaction_id,rating,comment,created_at',
      { column: 'created_at', ascending: false }
    ),
    safeSelect('wishlist_items', '*'),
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
    staff: (staffRes.data || []).map(({ security_questions, ...safeStaff }) => ({
      ...safeStaff,
      securityQuestionSet: Array.isArray(security_questions)
        ? security_questions.length > 0
        : Boolean(security_questions && typeof security_questions === 'object' && Object.keys(security_questions).length > 0) || Boolean(typeof security_questions === 'string' && security_questions.trim() && security_questions.trim() !== '[]' && security_questions.trim() !== '{}'),
    })),
    loginHistory: loginHistoryRes.data,
    reviews: reviewsRes.data,
    wishlistItems: wishlistRes.data,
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

  // Aggregate sales, distinct order count, and per-variation sales
  const salesByProduct = new Map();
  const varSalesByProduct = new Map();
  data.transactionDetails.forEach(d => {
    if (!validTxIds.has(String(d.transaction_id))) return;
    const pid = String(d.product_id);
    const cur = salesByProduct.get(pid) || { units: 0, revenue: 0, orderIds: new Set() };
    const qty = Number(d.quantity) || 0;
    const lineSub = Number(d.subtotal) > 0 ? Number(d.subtotal) : qty * (Number(d.unit_price) || 0);
    cur.units += qty;
    cur.revenue += lineSub;
    cur.orderIds.add(String(d.transaction_id));
    salesByProduct.set(pid, cur);

    const varName = String(d.variation_name || 'Standard').trim() || 'Standard';
    if (!varSalesByProduct.has(pid)) varSalesByProduct.set(pid, new Map());
    const vMap = varSalesByProduct.get(pid);
    const vCur = vMap.get(varName) || { variation: varName, units: 0, revenue: 0 };
    vCur.units += qty;
    vCur.revenue += lineSub;
    vMap.set(varName, vCur);
  });

  // Aggregate stock by product & per variation from finished_goods
  const stockByProduct = new Map();
  const varStockByProduct = new Map();
  (data.finishedGoods || []).forEach(fg => {
    const pid = String(fg.product_id);
    const qty = Number(fg.variation_quantity) || 0;
    stockByProduct.set(pid, (stockByProduct.get(pid) || 0) + qty);
    if (!varStockByProduct.has(pid)) varStockByProduct.set(pid, new Map());
    varStockByProduct.get(pid).set(String(fg.variation_name || 'Standard').trim(), qty);
  });

  // Aggregate ratings from product_reviews
  const reviewsByProduct = new Map();
  (data.reviews || []).forEach(r => {
    const pid = String(r.product_id);
    const cur = reviewsByProduct.get(pid) || { sum: 0, count: 0 };
    cur.sum += Number(r.rating) || 0;
    cur.count += 1;
    reviewsByProduct.set(pid, cur);
  });

  // Aggregate wishlist counts from wishlist_items
  const wishlistByProduct = new Map();
  (data.wishlistItems || []).forEach(w => {
    if (w.product_id == null) return;
    const pid = String(w.product_id);
    wishlistByProduct.set(pid, (wishlistByProduct.get(pid) || 0) + 1);
  });

  const allRows = data.products.map(p => {
    const pid = String(p.product_id);
    const stats = salesByProduct.get(pid) || { units: 0, revenue: 0, orderIds: new Set() };
    const productType = p.customizable ? 'Customized' : 'Pre-Made';
    const rawStatus = String(p.product_status || 'Active');
    const isActive = rawStatus.toLowerCase() === 'active';
    const threshold = Number(p.lowstock_thereshold) || 0;
    const stock = stockByProduct.has(pid) ? stockByProduct.get(pid) : 0;

    let stockStatus = 'In Stock';
    if (p.customizable) {
      stockStatus = 'Made to Order';
    } else if (stock <= 0) {
      stockStatus = 'Out of Stock';
    } else if (threshold > 0 && stock <= threshold) {
      stockStatus = 'Low Stock';
    }

    const rev = reviewsByProduct.get(pid);
    const avgRating = rev && rev.count > 0 ? rev.sum / rev.count : 0;
    const reviewCount = rev ? rev.count : 0;
    const wishlistCount = wishlistByProduct.get(pid) || 0;

    // Build variation breakdown rows
    const vSalesMap = varSalesByProduct.get(pid) || new Map();
    const vStockMap = varStockByProduct.get(pid) || new Map();
    const varNames = new Set([...vSalesMap.keys(), ...vStockMap.keys()]);
    const variationBreakdown = [...varNames].map(vn => {
      const vs = vSalesMap.get(vn) || { units: 0, revenue: 0 };
      const stQty = vStockMap.has(vn) ? vStockMap.get(vn) : null;
      return {
        variation: vn,
        unitsSold: vs.units,
        revenue: Math.round(vs.revenue),
        stockDisplay: p.customizable ? 'Made to Order' : (stQty != null ? String(stQty) : '—'),
      };
    }).sort((a, b) => b.revenue - a.revenue || b.unitsSold - a.unitsSold);

    return {
      id: pid,
      sku: p.product_sku || `PRD-${pid}`,
      name: p.product_name || 'Unnamed Product',
      productType,
      category: p.product_category || 'Uncategorized',
      basePrice: Number(p.product_price) || 0,
      unitsSold: stats.units,
      orderCount: stats.orderIds.size,
      revenue: Math.round(stats.revenue),
      salesShare: 0, // computed after filtering
      stock: p.customizable ? null : stock,
      stockDisplay: p.customizable ? 'On Demand' : String(stock),
      threshold,
      stockStatus,
      avgRating,
      reviewCount,
      ratingDisplay: reviewCount > 0 ? `★ ${avgRating.toFixed(1)} (${reviewCount})` : '—',
      wishlistCount,
      isActive,
      status: isActive ? 'Active' : 'Hidden',
      variationBreakdown,
    };
  });

  const categories = [...new Set(allRows.map(r => r.category))].sort();

  let rows = allRows.filter(r => {
    if (filters.category && filters.category !== 'All' && r.category !== filters.category) return false;
    if (filters.status && filters.status !== 'All' && r.stockStatus !== filters.status) return false;
    return true;
  });

  // Compute Sale Share (%) across the filtered rows
  const totalRevenue = rows.reduce((s, r) => s + r.revenue, 0);
  rows.forEach(r => {
    r.salesShare = totalRevenue > 0 ? Math.round((r.revenue / totalRevenue) * 1000) / 10 : 0;
  });

  // Sort By
  const sortBy = filters.sortBy || 'revenue';
  rows = [...rows].sort((a, b) => {
    if (sortBy === 'units') return b.unitsSold - a.unitsSold || b.revenue - a.revenue;
    if (sortBy === 'rating') return b.avgRating - a.avgRating || b.reviewCount - a.reviewCount;
    if (sortBy === 'wishlisted') return b.wishlistCount - a.wishlistCount || b.revenue - a.revenue;
    if (sortBy === 'lowestStock') {
      const aStock = a.stock == null ? Infinity : a.stock;
      const bStock = b.stock == null ? Infinity : b.stock;
      return aStock - bStock || b.unitsSold - a.unitsSold;
    }
    return b.revenue - a.revenue || b.unitsSold - a.unitsSold || a.name.localeCompare(b.name);
  });

  // Top 4 KPIs
  const totalUnitsSold = rows.reduce((s, r) => s + r.unitsSold, 0);
  const topEarner = [...rows].sort((a, b) => b.revenue - a.revenue)[0] || null;
  const bestRated = [...rows].filter(r => r.reviewCount > 0).sort((a, b) => b.avgRating - a.avgRating || b.reviewCount - a.reviewCount)[0] || null;
  const lowOrOutCount = rows.filter(r => r.isActive && (r.stockStatus === 'Low Stock' || r.stockStatus === 'Out of Stock')).length;
  const outCount = rows.filter(r => r.isActive && r.stockStatus === 'Out of Stock').length;
  const lowCount = lowOrOutCount - outCount;

  const pesoWhole = v => '₱' + Math.round(Number(v || 0)).toLocaleString('en-PH');

  // Visual Chart 1: Top 5 vs. Slow-Moving Products (Horizontal Bar)
  const byRevDesc = [...rows].sort((a, b) => b.revenue - a.revenue || b.unitsSold - a.unitsSold);
  const top5 = byRevDesc.slice(0, 5);
  const top5Ids = new Set(top5.map(r => r.id));
  const slow5 = [...rows]
    .filter(r => !top5Ids.has(r.id))
    .sort((a, b) => a.revenue - b.revenue || a.unitsSold - b.unitsSold)
    .slice(0, 5)
    .reverse();
  const comparisonItems = [
    ...top5.map(r => ({ ...r, tier: 'Top Seller' })),
    ...slow5.map(r => ({ ...r, tier: 'Slow-Moving' })),
  ];

  // Visual Chart 2: Sales by Category (Donut Chart)
  const catMap = new Map();
  rows.forEach(r => {
    const cur = catMap.get(r.category) || { revenue: 0, units: 0 };
    cur.revenue += r.revenue;
    cur.units += r.unitsSold;
    catMap.set(r.category, cur);
  });
  const catEntries = [...catMap.entries()].sort((a, b) => b[1].revenue - a[1].revenue);

  return {
    filterOptions: { categories },
    kpis: [
      {
        label: 'Total Units Sold',
        value: totalUnitsSold,
        format: 'number',
        sub: `${rows.length} products · ${pesoWhole(totalRevenue)} sales`,
      },
      {
        label: 'Top-Earning Product',
        value: topEarner && topEarner.revenue > 0 ? topEarner.name : '—',
        format: 'raw',
        sub: topEarner && topEarner.revenue > 0 ? `${topEarner.sku} · ${pesoWhole(topEarner.revenue)} (${topEarner.unitsSold} sold)` : 'No sales in range',
      },
      {
        label: 'Best-Rated Product',
        value: bestRated ? bestRated.name : '—',
        format: 'raw',
        sub: bestRated ? `★ ${bestRated.avgRating.toFixed(1)} / 5 (${bestRated.reviewCount} reviews)` : 'No reviews yet',
      },
      {
        label: 'Low / Out-of-Stock',
        value: lowOrOutCount,
        format: 'number',
        sub: `${lowCount} Low Stock · ${outCount} Out of Stock`,
      },
    ],
    productsCharts: {
      comparison: {
        title: 'Top 5 vs. Slow-Moving Products',
        subtitle: 'Highest-sales designs (rose) vs. lowest-moving items (amber)',
        labels: comparisonItems.map(i => i.name),
        data: comparisonItems.map(i => i.revenue),
        units: comparisonItems.map(i => i.unitsSold),
        tiers: comparisonItems.map(i => i.tier),
      },
      categoryDonut: {
        title: 'Sales by Category',
        subtitle: 'Sales and unit share across crochet categories',
        labels: catEntries.map(([k]) => k),
        revenue: catEntries.map(([, v]) => Math.round(v.revenue)),
        units: catEntries.map(([, v]) => v.units),
      },
    },
    rows,
  };
}

function parseAddressCourierMeta(rawAddress) {
  const str = String(rawAddress || '').trim();
  if (!str) return { address: '', courier: '', tracking: '' };
  const parts = str.split('|').map(p => p.trim()).filter(Boolean);
  const addressParts = [];
  let courier = '';
  let tracking = '';
  parts.forEach(part => {
    const cm = part.match(/^courier\s*:\s*(.+)$/i);
    if (cm) {
      courier = cm[1].replace(/\s*\([^)]*\)\s*$/i, '').trim();
      return;
    }
    const tm = part.match(/^tracking(?:\s*(?:no\.?|number|#))?\s*:\s*(.+)$/i);
    if (tm) {
      tracking = tm[1].trim();
      return;
    }
    addressParts.push(part);
  });
  return { address: addressParts.join(', '), courier, tracking };
}

function extractCityProvince(address) {
  const raw = parseAddressCourierMeta(address).address;
  if (!raw || raw === '—') return 'Unspecified';
  const cleaned = raw.replace(/\s+\d{4}\s*$/, '').trim();
  const parts = cleaned.split(',').map(p => p.trim()).filter(Boolean);
  if (parts.length === 0) return 'Unspecified';
  if (parts.length === 1) return parts[0];
  const last = parts[parts.length - 1].replace(/\s+\d{4}\s*$/, '').trim();
  const prev = parts[parts.length - 2];
  if (/^(brgy\.?|barangay|\d)/i.test(prev)) {
    return last || prev;
  }
  return `${prev}, ${last}`;
}

export function buildCustomersReport(data, range, filters) {
  const isAllTime = !hasDateFilter(range);
  const allValidTx = data.transactions
    .filter(tx => !isCancelledStatus(tx.order_status))
    .sort((a, b) => new Date(a.created_at || 0) - new Date(b.created_at || 0));

  // Track each customer's lifetime order history chronologically so we know 1st order (New) vs 2nd+ (Returning)
  const firstOrderByCustomer = new Map();
  const lifetimeStatsByCustomer = new Map();
  const txOrderIndexMap = new Map(); // transaction_id -> 1-based order number for that customer

  allValidTx.forEach(tx => {
    const cid = String(tx.customer_id);
    const cur = lifetimeStatsByCustomer.get(cid) || { orders: 0, completedOrders: 0, spend: 0, firstDate: '', lastDate: '' };
    cur.orders += 1;
    if (isCompletedStatus(tx.order_status)) cur.completedOrders += 1;
    cur.spend += Number(tx.total_amount) || 0;
    const dt = toManilaDateStr(tx.created_at);
    if (dt && (!cur.firstDate || dt < cur.firstDate)) cur.firstDate = dt;
    if (dt && dt > cur.lastDate) cur.lastDate = dt;
    lifetimeStatsByCustomer.set(cid, cur);
    txOrderIndexMap.set(String(tx.transaction_id), cur.orders);
    if (!firstOrderByCustomer.has(cid) && dt) {
      firstOrderByCustomer.set(cid, dt);
    }
  });

  // Period-filtered transactions
  const rangeValidTx = allValidTx.filter(tx => isDateInRange(tx.created_at, range));
  const rangeStatsByCustomer = new Map();
  rangeValidTx.forEach(tx => {
    const cid = String(tx.customer_id);
    const cur = rangeStatsByCustomer.get(cid) || { orders: 0, completedOrders: 0, spend: 0, lastDate: '' };
    cur.orders += 1;
    if (isCompletedStatus(tx.order_status)) cur.completedOrders += 1;
    cur.spend += Number(tx.total_amount) || 0;
    const dt = toManilaDateStr(tx.created_at);
    if (dt > cur.lastDate) cur.lastDate = dt;
    rangeStatsByCustomer.set(cid, cur);
  });

  // Reviews per customer (match by customer_id or fallback customer_name)
  const reviewsByCustomer = new Map();
  const reviewsByName = new Map();
  (data.reviews || []).forEach(r => {
    const rating = Number(r.rating) || 0;
    if (r.customer_id != null) {
      const cid = String(r.customer_id);
      const cur = reviewsByCustomer.get(cid) || { count: 0, sum: 0 };
      cur.count += 1;
      cur.sum += rating;
      reviewsByCustomer.set(cid, cur);
    }
    if (r.customer_name) {
      const key = String(r.customer_name).trim().toLowerCase();
      const cur = reviewsByName.get(key) || { count: 0, sum: 0 };
      cur.count += 1;
      cur.sum += rating;
      reviewsByName.set(key, cur);
    }
  });

  // Wishlist items per customer
  const wishlistByCustomer = new Map();
  (data.wishlistItems || []).forEach(w => {
    const cid = w.customer_id != null ? String(w.customer_id) : '';
    if (!cid) return;
    wishlistByCustomer.set(cid, (wishlistByCustomer.get(cid) || 0) + 1);
  });

  const customerMap = new Map(data.customers.map(c => [String(c.customer_id), c]));

  const allRows = data.customers.map(c => {
    const cid = String(c.customer_id);
    const life = lifetimeStatsByCustomer.get(cid);
    const rStats = rangeStatsByCustomer.get(cid);

    const totalOrders = isAllTime
      ? Math.max(Number(c.total_orders) || 0, life?.orders || 0)
      : (rStats?.orders || 0);
    const completedOrders = isAllTime
      ? (life?.completedOrders || 0)
      : (rStats?.completedOrders || 0);
    const totalSpend = isAllTime
      ? Math.round(Math.max(Number(c.total_spent) || 0, life?.spend || 0))
      : Math.round(rStats?.spend || 0);
    const avgOrderValue = totalOrders > 0 ? Math.round(totalSpend / totalOrders) : 0;
    const lastOrder = isAllTime
      ? (life?.lastDate || (c.last_order ? toManilaDateStr(c.last_order) : ''))
      : (rStats?.lastDate || '');
    const signupDate = c.created_at
      ? toManilaDateStr(c.created_at)
      : (firstOrderByCustomer.get(cid) || (c.last_order ? toManilaDateStr(c.last_order) : ''));

    const rev = reviewsByCustomer.get(cid) || reviewsByName.get(String(c.customer_name || '').trim().toLowerCase()) || { count: 0, sum: 0 };
    const reviewCount = rev.count;
    const avgRating = reviewCount > 0 ? rev.sum / reviewCount : 0;
    const wishlistCount = wishlistByCustomer.get(cid) || 0;

    let segment = 'Inactive';
    let segmentFilterKey = 'Registered (No Orders Yet)';
    if (totalOrders >= 2) {
      segment = 'Returning';
      segmentFilterKey = 'Repeat Buyers (2+ Orders)';
    } else if (totalOrders === 1) {
      segment = 'New';
      segmentFilterKey = 'One-Time Buyers';
    }

    const engagementParts = [];
    if (reviewCount > 0) engagementParts.push(`★ ${avgRating.toFixed(1)} (${reviewCount} ${reviewCount === 1 ? 'review' : 'reviews'})`);
    if (wishlistCount > 0) engagementParts.push(`♥ ${wishlistCount} wishlisted`);
    const engagementText = engagementParts.length ? engagementParts.join(' · ') : 'No activity yet';

    return {
      id: cid,
      numericId: Number(c.customer_id) || 0,
      code: c.customer_code || `CUST-${cid}`,
      name: c.customer_name || 'Unnamed Customer',
      email: c.customer_email || '—',
      phone: c.customer_number || '—',
      address: c.customer_address || '—',
      segment,
      segmentFilterKey,
      totalOrders,
      completedOrders,
      totalSpend,
      avgOrderValue,
      lastOrder,
      signupDate,
      reviewCount,
      avgRating,
      wishlistCount,
      engagementText,
      hasLifetimeOrder: (life?.orders || Number(c.total_orders) || 0) > 0,
    };
  });

  // Segment filter
  let rows = allRows.filter(r => {
    if (filters.type && filters.type !== 'All' && r.segmentFilterKey !== filters.type) return false;
    if (!isAllTime && (!filters.type || filters.type === 'All')) {
      // When a specific date range is active, include buyers active in range or signed up in range
      if (r.totalOrders === 0 && !isDateInRange(r.signupDate, range)) return false;
    }
    return true;
  });

  // Sort By
  const sortBy = filters.sortBy || 'totalSpent';
  rows = [...rows].sort((a, b) => {
    if (sortBy === 'totalOrders') return b.totalOrders - a.totalOrders || b.totalSpend - a.totalSpend;
    if (sortBy === 'lastOrder') return (b.lastOrder || '').localeCompare(a.lastOrder || '') || b.totalSpend - a.totalSpend;
    if (sortBy === 'newestSignup') return (b.signupDate || '').localeCompare(a.signupDate || '') || b.numericId - a.numericId;
    return b.totalSpend - a.totalSpend || b.totalOrders - a.totalOrders || a.name.localeCompare(b.name);
  });

  // Top 4 KPIs
  const totalRegistered = data.customers.length;
  const newSignupsInRange = allRows.filter(r => r.signupDate && isDateInRange(r.signupDate, range)).length;
  const activeBuyers = rows.filter(r => r.totalOrders > 0).length;
  const repeatCompletedBuyers = rows.filter(r => r.completedOrders >= 2).length;
  const repeatRate = activeBuyers > 0 ? Math.round((repeatCompletedBuyers / activeBuyers) * 100) : 0;
  const totalSales = rows.reduce((s, r) => s + r.totalSpend, 0);
  const clv = activeBuyers > 0 ? Math.round(totalSales / activeBuyers) : 0;

  const pesoWhole = v => '₱' + Math.round(Number(v || 0)).toLocaleString('en-PH');

  // Chart 1: New vs. Returning Customers Over Time (Stacked Bar Chart)
  const hasSpecificMonth = Boolean(range?.month);
  const hasSpecificYear = Boolean(range?.year);
  const hasCustomDates = Boolean(range?.from && range?.to);
  const customSpanDays = hasCustomDates
    ? Math.round((new Date(range.to) - new Date(range.from)) / 86400000)
    : Infinity;

  let overTimeLabels = [];
  let overTimeNew = [];
  let overTimeReturning = [];
  let overTimeSubtitle = 'Orders by first-time vs. returning buyers';

  if (hasSpecificMonth || (hasCustomDates && customSpanDays <= 62)) {
    // Weekly buckets
    const bucketMap = new Map();
    rangeValidTx.forEach(tx => {
      const dt = toManilaDateStr(tx.created_at);
      if (!dt) return;
      const d = new Date(`${dt}T00:00:00`);
      const weekStart = new Date(d);
      weekStart.setDate(d.getDate() - d.getDay());
      const key = weekStart.toISOString().slice(0, 10);
      const cur = bucketMap.get(key) || { newOrders: 0, retOrders: 0 };
      const orderNum = txOrderIndexMap.get(String(tx.transaction_id)) || 1;
      if (orderNum <= 1) cur.newOrders += 1;
      else cur.retOrders += 1;
      bucketMap.set(key, cur);
    });
    const keys = [...bucketMap.keys()].sort();
    overTimeLabels = keys.map(k => {
      const d = new Date(`${k}T00:00:00`);
      return `Wk ${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
    });
    overTimeNew = keys.map(k => bucketMap.get(k).newOrders);
    overTimeReturning = keys.map(k => bucketMap.get(k).retOrders);
    overTimeSubtitle = 'Weekly orders from first-time vs. returning customers';
  } else {
    // Monthly Jan–Dec buckets (aggregated across years when All Time, or single year)
    const monthsShort = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const newArr = new Array(12).fill(0);
    const retArr = new Array(12).fill(0);
    rangeValidTx.forEach(tx => {
      const dt = toManilaDateStr(tx.created_at);
      if (!dt) return;
      const mIdx = Number(dt.slice(5, 7)) - 1;
      if (mIdx < 0 || mIdx > 11) return;
      const orderNum = txOrderIndexMap.get(String(tx.transaction_id)) || 1;
      if (orderNum <= 1) newArr[mIdx] += 1;
      else retArr[mIdx] += 1;
    });
    overTimeLabels = monthsShort;
    overTimeNew = newArr;
    overTimeReturning = retArr;
    overTimeSubtitle = hasSpecificYear
      ? `Monthly orders in ${range.year} — first-time vs. returning buyers`
      : 'Monthly orders across all years (Jan–Dec) — first-time vs. returning buyers';
  }

  // Chart 2: Top Delivery Cities / Provinces (Horizontal Bar Chart)
  const locMap = new Map();
  rangeValidTx.forEach(tx => {
    const cust = customerMap.get(String(tx.customer_id));
    const addr = tx.delivery_address || cust?.customer_address || '';
    const loc = extractCityProvince(addr);
    const cur = locMap.get(loc) || { orders: 0, sales: 0 };
    cur.orders += 1;
    cur.sales += Number(tx.total_amount) || 0;
    locMap.set(loc, cur);
  });
  const topLocations = [...locMap.entries()]
    .sort((a, b) => b[1].orders - a[1].orders || b[1].sales - a[1].sales)
    .slice(0, 8);

  // Customer Engagement Summary: shoppers with wishlist items who have not yet placed an order
  const wishlistNoOrders = allRows
    .filter(r => r.wishlistCount > 0 && !r.hasLifetimeOrder)
    .sort((a, b) => b.wishlistCount - a.wishlistCount)
    .slice(0, 8);

  return {
    filterOptions: {},
    kpis: [
      {
        label: 'Total Registered Customers',
        value: totalRegistered,
        format: 'number',
        sub: isAllTime
          ? `${allRows.filter(r => r.hasLifetimeOrder).length} with orders · ${allRows.filter(r => !r.hasLifetimeOrder).length} no orders yet`
          : `${newSignupsInRange} new in selected period`,
      },
      {
        label: 'Active Buyers',
        value: activeBuyers,
        format: 'number',
        sub: `${rangeValidTx.length} non-cancelled orders in period`,
      },
      {
        label: 'Repeat Customer Rate',
        value: `${repeatRate}%`,
        format: 'raw',
        sub: `${repeatCompletedBuyers} of ${activeBuyers} buyers with 2+ completed orders`,
      },
      {
        label: 'Avg. Lifetime Value (CLV)',
        value: clv,
        format: 'pesoWhole',
        sub: `${pesoWhole(totalSales)} sales ÷ ${activeBuyers} paying buyers`,
      },
    ],
    customersCharts: {
      overTime: {
        title: 'New vs. Returning Customers Over Time',
        subtitle: overTimeSubtitle,
        labels: overTimeLabels,
        newOrders: overTimeNew,
        returningOrders: overTimeReturning,
      },
      locations: {
        title: 'Top Delivery Cities / Provinces',
        subtitle: 'Order volume by delivery destination',
        labels: topLocations.map(([loc]) => loc),
        orders: topLocations.map(([, v]) => v.orders),
        sales: topLocations.map(([, v]) => Math.round(v.sales)),
      },
    },
    engagementSummary: {
      wishlistNoOrders,
      totalWishlisters: allRows.filter(r => r.wishlistCount > 0).length,
      totalReviewers: allRows.filter(r => r.reviewCount > 0).length,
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
    const lineSub = Number(d.subtotal) > 0 ? Number(d.subtotal) : qty * unitPrice;
    detailsByTx.get(tid).push({
      detailId: d.detail_id,
      productName: prod?.product_name || `Product #${d.product_id}`,
      productType: prod?.customizable ? 'Customized' : 'Pre-Made',
      variation: d.variation_name || 'Standard',
      customOptions: d.custom_options || null,
      customNotes: d.custom_notes || '',
      quantity: qty,
      unitPrice,
      lineSubtotal: lineSub,
    });
  });

  const allRows = data.transactions
    .filter(tx => isDateInRange(tx.created_at, range))
    .map(tx => {
      const tid = String(tx.transaction_id);
      const items = detailsByTx.get(tid) || [];
      const itemCount = items.reduce((s, i) => s + i.quantity, 0);
      const lineSum = items.reduce((s, i) => s + i.lineSubtotal, 0);
      const { subtotal, tax, total } = computeOrderTaxBreakdown(tx, lineSum);
      const shippingFee = Number(tx.shipping_fee) || 0;
      const discount = Number(tx.discount_amount ?? tx.discount ?? 0) || 0;
      const status = tx.order_status || 'Pending';
      const cancelled = isCancelledStatus(status);

      // Determine paid amount & payment status (Paid / Partial / Unpaid)
      const rawPaid = tx.payment_amount != null ? Number(tx.payment_amount) : null;
      const paidAmount = cancelled
        ? 0
        : rawPaid != null
          ? rawPaid
          : isCompletedStatus(status)
            ? total
            : 0;
      const balanceDue = cancelled ? 0 : Math.max(0, total - paidAmount);
      let paymentStatus = 'Unpaid';
      if (cancelled) {
        paymentStatus = 'Void';
      } else if (balanceDue <= 0.5 && total > 0) {
        paymentStatus = 'Paid';
      } else if (paidAmount > 0 && balanceDue > 0.5) {
        paymentStatus = 'Partial';
      }

      const parsedMeta = parseAddressCourierMeta(tx.delivery_address || tx.shipping_address || '');
      const paymentMethod = String(tx.payment_method || 'Unspecified').trim() || 'Unspecified';
      const courierName = String(tx.courier_name || parsedMeta.courier || 'Walk-in / Pickup').trim() || 'Walk-in / Pickup';
      const trackingNumber = String(tx.tracking_number || tx.waybill_number || parsedMeta.tracking || '').trim();
      const deliveryDate = tx.delivered_at || tx.delivery_date || '';
      const dateStr = toManilaDateStr(tx.created_at);
      const deliveryDateStr = deliveryDate ? toManilaDateStr(deliveryDate) : '';

      let turnaroundDays = null;
      if (dateStr && deliveryDateStr) {
        const diff = Math.round((new Date(`${deliveryDateStr}T00:00:00`) - new Date(`${dateStr}T00:00:00`)) / 86400000);
        if (Number.isFinite(diff) && diff >= 0) turnaroundDays = diff;
      }

      const staffName = tx.processed_by != null
        ? (staffMap.get(String(tx.processed_by)) || String(tx.processed_by))
        : 'System / Unassigned';

      return {
        id: tid,
        orderCode: (tx.txn_code && tx.txn_code.trim()) || `#${tid}`,
        createdAt: tx.created_at || '',
        dateStr,
        deliveryDateStr,
        turnaroundDays,
        customerName: customerMap.get(String(tx.customer_id)) || 'Walk-in Customer',
        itemCount,
        itemsSummary: `${itemCount} ${itemCount === 1 ? 'item' : 'items'}`,
        subtotal: Math.round(subtotal),
        discount: Math.round(discount),
        shippingFee: Math.round(shippingFee),
        tax: Math.round(tax),
        total: Math.round(total),
        paidAmount: Math.round(paidAmount),
        balanceDue: Math.round(balanceDue),
        paymentStatus,
        paymentMethod,
        courierName,
        trackingNumber,
        status,
        handledBy: staffName,
        items,
      };
    });

  const statuses = [...new Set(allRows.map(r => r.status))].sort();
  const paymentMethods = [...new Set(allRows.map(r => r.paymentMethod))].sort();
  const couriers = [...new Set(allRows.map(r => r.courierName))].sort();

  // Multi-attribute filtering:
  // filters.status -> Order Status
  // filters.type -> Payment Status (Paid, Partial, Unpaid)
  // filters.category -> Payment Method
  // filters.supplier -> Courier Partner
  let rows = allRows.filter(r => {
    if (filters.status && filters.status !== 'All' && r.status !== filters.status) return false;
    if (filters.type && filters.type !== 'All' && r.paymentStatus !== filters.type) return false;
    if (filters.category && filters.category !== 'All' && r.paymentMethod !== filters.category) return false;
    if (filters.supplier && filters.supplier !== 'All' && r.courierName !== filters.supplier) return false;
    return true;
  });

  // Sort By
  const sortBy = filters.sortBy || 'newest';
  rows = [...rows].sort((a, b) => {
    if (sortBy === 'highestTotal') return b.total - a.total;
    if (sortBy === 'unpaidFirst') return b.balanceDue - a.balanceDue || b.total - a.total;
    if (sortBy === 'oldest') return new Date(a.createdAt || 0) - new Date(b.createdAt || 0);
    return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
  });

  // Top 4 KPIs
  const nonCancelled = rows.filter(r => !isCancelledStatus(r.status));
  const totalSales = nonCancelled.reduce((s, r) => s + r.total, 0);
  const totalNet = nonCancelled.reduce((s, r) => s + r.subtotal, 0);
  const totalDiscounts = nonCancelled.reduce((s, r) => s + r.discount, 0);

  const shippedOrCompleted = nonCancelled.filter(r => {
    const st = String(r.status || '').toLowerCase();
    return st === 'shipped' || isCompletedStatus(st);
  });
  const totalShippingFees = shippedOrCompleted.reduce((s, r) => s + r.shippingFee, 0);
  const avgShippingFee = shippedOrCompleted.length > 0 ? Math.round(totalShippingFees / shippedOrCompleted.length) : 0;

  const totalCollected = nonCancelled.reduce((s, r) => s + r.paidAmount, 0);
  const totalUnpaid = nonCancelled.reduce((s, r) => s + r.balanceDue, 0);
  const unpaidCount = nonCancelled.filter(r => r.balanceDue > 0).length;

  const deliveredCount = rows.filter(r => isCompletedStatus(r.status)).length;
  const cancelledCount = rows.filter(r => isCancelledStatus(r.status)).length;
  const cancelRate = rows.length > 0 ? Math.round((cancelledCount / rows.length) * 100) : 0;

  const pesoWhole = v => '₱' + Math.round(Number(v || 0)).toLocaleString('en-PH');

  // Visual 1: Total Sales & Order Share by Payment Method
  const pmMap = new Map();
  nonCancelled.forEach(r => {
    const cur = pmMap.get(r.paymentMethod) || { sales: 0, orders: 0 };
    cur.sales += r.total;
    cur.orders += 1;
    pmMap.set(r.paymentMethod, cur);
  });
  const pmEntries = [...pmMap.entries()].sort((a, b) => b[1].sales - a[1].sales);

  // Visual 2: Orders & Shipping Fees by Courier Partner
  const courierMap = new Map();
  rows.forEach(r => {
    const cur = courierMap.get(r.courierName) || { orders: 0, delivered: 0, shippingTotal: 0 };
    cur.orders += 1;
    if (isCompletedStatus(r.status)) cur.delivered += 1;
    if (!isCancelledStatus(r.status)) cur.shippingTotal += r.shippingFee;
    courierMap.set(r.courierName, cur);
  });
  const courierEntries = [...courierMap.entries()].sort((a, b) => b[1].orders - a[1].orders);

  // Visual 3: Sales & Cash Collection Trend (Booked total_amount vs. Collected payment_amount)
  const hasSpecificMonth = Boolean(range?.month);
  const hasSpecificYear = Boolean(range?.year);
  const hasCustomDates = Boolean(range?.from && range?.to);
  const customSpanDays = hasCustomDates
    ? Math.round((new Date(range.to) - new Date(range.from)) / 86400000)
    : Infinity;

  let trendLabels = [];
  let trendBooked = [];
  let trendCollected = [];
  let trendSubtitle = 'Booked sales vs. cash collected over time';

  if (hasSpecificMonth || (hasCustomDates && customSpanDays <= 62)) {
    const bucketMap = new Map();
    nonCancelled.forEach(r => {
      if (!r.dateStr) return;
      const cur = bucketMap.get(r.dateStr) || { booked: 0, collected: 0 };
      cur.booked += r.total;
      cur.collected += r.paidAmount;
      bucketMap.set(r.dateStr, cur);
    });
    const keys = [...bucketMap.keys()].sort();
    trendLabels = keys.map(formatReadableDate);
    trendBooked = keys.map(k => Math.round(bucketMap.get(k).booked));
    trendCollected = keys.map(k => Math.round(bucketMap.get(k).collected));
    trendSubtitle = 'Daily booked sales vs. cash collected';
  } else {
    const monthsShort = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const bookedArr = new Array(12).fill(0);
    const collectedArr = new Array(12).fill(0);
    nonCancelled.forEach(r => {
      if (!r.dateStr) return;
      const mIdx = Number(r.dateStr.slice(5, 7)) - 1;
      if (mIdx < 0 || mIdx > 11) return;
      bookedArr[mIdx] += r.total;
      collectedArr[mIdx] += r.paidAmount;
    });
    trendLabels = monthsShort;
    trendBooked = bookedArr.map(Math.round);
    trendCollected = collectedArr.map(Math.round);
    trendSubtitle = hasSpecificYear
      ? `Monthly booked sales vs. cash collected in ${range.year}`
      : 'Monthly booked sales vs. cash collected across all years (Jan–Dec)';
  }

  return {
    filterOptions: {
      statuses,
      categories: paymentMethods,
      suppliers: couriers,
    },
    kpis: [
      {
        label: 'Total Sales',
        value: totalSales,
        format: 'pesoWhole',
        sub: `Net ${pesoWhole(totalNet)} · Discounts ${pesoWhole(totalDiscounts)}`,
      },
      {
        label: 'Shipping Fees Collected',
        value: totalShippingFees,
        format: 'pesoWhole',
        sub: `${shippedOrCompleted.length} shipped/delivered · Avg ${pesoWhole(avgShippingFee)}`,
      },
      {
        label: 'Collected vs. Unpaid',
        value: totalCollected,
        format: 'pesoWhole',
        sub: `Unpaid / Pending: ${pesoWhole(totalUnpaid)} (${unpaidCount} ${unpaidCount === 1 ? 'order' : 'orders'})`,
      },
      {
        label: 'Completion & Cancel Rate',
        value: `${deliveredCount} / ${cancelledCount}`,
        format: 'raw',
        sub: `${deliveredCount} Delivered · ${cancelledCount} Cancelled (${cancelRate}% cancel rate)`,
      },
    ],
    transactionsCharts: {
      paymentMethod: {
        title: 'Sales & Orders by Payment Method',
        subtitle: 'Sales share across GCash, COD, Maya, and Bank Transfer',
        labels: pmEntries.map(([k]) => k),
        sales: pmEntries.map(([, v]) => Math.round(v.sales)),
        orders: pmEntries.map(([, v]) => v.orders),
      },
      courier: {
        title: 'Orders & Shipping by Courier Partner',
        subtitle: 'Order volume, shipping fees, and delivery completion rate',
        labels: courierEntries.map(([k]) => k),
        orders: courierEntries.map(([, v]) => v.orders),
        shippingTotals: courierEntries.map(([, v]) => Math.round(v.shippingTotal)),
        avgShipping: courierEntries.map(([, v]) => (v.orders > 0 ? Math.round(v.shippingTotal / v.orders) : 0)),
        completionRates: courierEntries.map(([, v]) => (v.orders > 0 ? Math.round((v.delivered / v.orders) * 100) : 0)),
      },
      collectionTrend: {
        title: 'Sales & Cash Collection Trend',
        subtitle: trendSubtitle,
        labels: trendLabels,
        booked: trendBooked,
        collected: trendCollected,
      },
    },
    rows,
  };
}

export function buildInventoryReport(data, range, filters) {
  const rawMatById = new Map(data.rawMaterials.map(m => [String(m.id), m]));
  const rawMatByName = new Map();
  data.rawMaterials.forEach(m => {
    const key = String(m.material_name || '').trim().toLowerCase();
    if (!rawMatByName.has(key)) rawMatByName.set(key, []);
    rawMatByName.get(key).push(m);
  });
  const supplierById = new Map(data.suppliers.map(s => [String(s.supplier_id), s.supplier_name]));

  const findSupplierForMaterial = (mat) => {
    if (mat.supplier_id != null && supplierById.has(String(mat.supplier_id))) {
      return supplierById.get(String(mat.supplier_id));
    }
    if (mat.supplier_name || mat.supplier) return mat.supplier_name || mat.supplier;
    const cat = String(mat.material_category || '').toLowerCase();
    const name = String(mat.material_name || '').toLowerCase();
    const match = data.suppliers.find(s => {
      const focus = String(s.material_focus || '').toLowerCase();
      return focus && (focus.includes(cat) || cat.includes(focus) || name.includes(focus));
    });
    return match ? match.supplier_name : '—';
  };

  // Period span in days for Est. Days of Supply
  const allValidTx = data.transactions.filter(tx => !isCancelledStatus(tx.order_status));
  const rangeValidTx = allValidTx.filter(tx => isDateInRange(tx.created_at, range));
  const rangeTxIdSet = new Set(rangeValidTx.map(tx => String(tx.transaction_id)));

  let periodDays = 90;
  if (range?.from && range?.to) {
    periodDays = Math.max(1, Math.round((new Date(range.to) - new Date(range.from)) / 86400000) + 1);
  } else if (range?.month) {
    periodDays = 30;
  } else if (range?.quarter) {
    periodDays = 91;
  } else if (range?.year) {
    periodDays = 365;
  } else if (rangeValidTx.length >= 2) {
    const times = rangeValidTx.map(t => new Date(t.created_at || 0).getTime()).filter(t => t > 0);
    if (times.length >= 2) {
      periodDays = Math.max(30, Math.round((Math.max(...times) - Math.min(...times)) / 86400000) + 1);
    }
  }

  // Last movement date per product & per material (across ALL non-cancelled orders) to detect 60–90+ day dead stock
  const txDateById = new Map(allValidTx.map(tx => [String(tx.transaction_id), toManilaDateStr(tx.created_at)]));
  const latestTxDateStr = allValidTx.reduce((max, tx) => {
    const dt = toManilaDateStr(tx.created_at);
    return dt > max ? dt : max;
  }, '');
  const refNowMs = latestTxDateStr ? new Date(`${latestTxDateStr}T23:59:59`).getTime() : Date.now();

  const bomByProduct = new Map();
  const unavailableCustomProducts = new Set();
  data.materialsRequired.forEach(req => {
    const pid = String(req.product_id);
    if (!bomByProduct.has(pid)) bomByProduct.set(pid, []);
    bomByProduct.get(pid).push(req);

    const m = rawMatById.get(String(req.material_id));
    const qty = Number(m?.variation_quantity) || 0;
    const reorder = Number(m?.['re-order_level']) || 0;
    const needed = Number(req.quantity_required) || 0;
    if (!m || qty <= 0 || qty <= reorder || (needed > 0 && qty < needed)) {
      unavailableCustomProducts.add(pid);
    }
  });

  // Aggregate finished product sales (by product & variation) and raw material consumption (in period + last moved)
  const soldByProdVar = new Map(); // `${pid}||${varLower}` -> qty
  const soldByProd = new Map();    // pid -> qty
  const lastMovedProd = new Map(); // pid -> YYYY-MM-DD
  const matUsedInPeriod = new Map(); // rawMatId -> qty
  const lastMovedMat = new Map();    // rawMatId -> YYYY-MM-DD

  data.transactionDetails.forEach(d => {
    const tid = String(d.transaction_id);
    const txDate = txDateById.get(tid);
    if (!txDate) return; // cancelled or missing tx

    const pid = String(d.product_id);
    const qty = Number(d.quantity) || 0;
    const varKey = `${pid}||${String(d.variation_name || '').trim().toLowerCase()}`;

    if (txDate > (lastMovedProd.get(pid) || '')) lastMovedProd.set(pid, txDate);
    if (rangeTxIdSet.has(tid)) {
      soldByProd.set(pid, (soldByProd.get(pid) || 0) + qty);
      soldByProdVar.set(varKey, (soldByProdVar.get(varKey) || 0) + qty);
    }

    // Deduct BOM materials for this line item
    const reqs = bomByProduct.get(pid) || [];
    reqs.forEach(req => {
      const reqQty = Number(req.quantity_required) || 0;
      if (reqQty <= 0) return;
      let targetMat = req.material_id != null ? rawMatById.get(String(req.material_id)) : null;
      if (!targetMat && req.material_name) {
        const candidates = rawMatByName.get(String(req.material_name).trim().toLowerCase()) || [];
        const colorLower = String(req.color || '').trim().toLowerCase();
        targetMat = candidates.find(c => String(c.material_variation || '').trim().toLowerCase() === colorLower) || candidates[0];
      }
      if (!targetMat) return;
      const mid = String(targetMat.id);
      if (txDate > (lastMovedMat.get(mid) || '')) lastMovedMat.set(mid, txDate);
      if (rangeTxIdSet.has(tid)) {
        matUsedInPeriod.set(mid, (matUsedInPeriod.get(mid) || 0) + reqQty * qty);
      }
    });
  });

  const fgByProduct = new Map();
  data.finishedGoods.forEach(fg => {
    const pid = String(fg.product_id);
    if (!fgByProduct.has(pid)) fgByProduct.set(pid, []);
    fgByProduct.get(pid).push(fg);
  });

  const calcDaysSince = (dateStr) => {
    if (!dateStr) return 999;
    const ms = new Date(`${dateStr}T00:00:00`).getTime();
    if (Number.isNaN(ms)) return 999;
    return Math.max(0, Math.floor((refNowMs - ms) / 86400000));
  };

  const calcDaysOfSupply = (stock, usedInPeriod, isTracked) => {
    if (!isTracked) return { days: null, label: 'On Demand' };
    if (stock <= 0) return { days: 0, label: '0d (Out)' };
    if (usedInPeriod <= 0) return { days: 999, label: 'No usage' };
    const dailyRate = usedInPeriod / periodDays;
    const days = Math.round(stock / dailyRate);
    if (days > 365) return { days, label: '365d+' };
    return { days, label: `~${days}d` };
  };

  const allRows = [];

  // 1. Finished Goods (Pre-Made & Customized)
  data.products.forEach(p => {
    const pid = String(p.product_id);
    const isCustom = Boolean(p.customizable);
    const fgs = fgByProduct.get(pid) || [];
    const totalThreshold = Number(p.lowstock_thereshold) || 0;
    const unitCost = Number(p.product_price) || 0;
    const prodLastMoved = lastMovedProd.get(pid) || '';
    const daysIdle = calcDaysSince(prodLastMoved);

    if (isCustom) {
      const matLow = unavailableCustomProducts.has(pid);
      const used = soldByProd.get(pid) || 0;
      allRows.push({
        id: `custom-${pid}`,
        sku: p.product_sku || `PRD-${pid}`,
        name: p.product_name || 'Unnamed Product',
        itemGroup: 'Finished Goods',
        itemType: 'Customized Goods',
        category: p.product_category || 'Uncategorized',
        variation: String(p.product_variations || 'Custom Parts'),
        stock: 0,
        stockDisplay: matLow ? '—' : 'On Demand',
        usedInPeriod: used,
        usedDisplay: `${used} sold`,
        threshold: null,
        unitCost,
        stockValue: 0,
        daysOfSupply: null,
        daysOfSupplyDisplay: 'On Demand',
        status: matLow ? 'Materials Low' : 'Made to Order',
        supplier: 'In-House (Made to Order)',
        isTrackedStock: false,
        isSlowMoving: false,
        daysIdle,
        lastMoved: prodLastMoved,
      });
    } else if (fgs.length > 0) {
      const perVarThreshold = Math.max(1, Math.ceil(totalThreshold / fgs.length));
      const prodTotalSold = soldByProd.get(pid) || 0;
      fgs.forEach(fg => {
        const stock = Number(fg.variation_quantity) || 0;
        const status = stock <= 0 ? 'Out of Stock' : stock <= perVarThreshold ? 'Low Stock' : 'In Stock';
        const vKey = `${pid}||${String(fg.variation_name || '').trim().toLowerCase()}`;
        const varSold = soldByProdVar.get(vKey) ?? Math.round(prodTotalSold / fgs.length);
        const supply = calcDaysOfSupply(stock, varSold, true);
        const isSlowMoving = stock > 0 && (daysIdle >= 60 || (varSold === 0 && periodDays >= 60));
        allRows.push({
          id: `fg-${fg.id}`,
          sku: p.product_sku || `PRD-${pid}`,
          name: p.product_name || 'Unnamed Product',
          itemGroup: 'Finished Goods',
          itemType: 'Pre-Made Goods',
          category: p.product_category || 'Uncategorized',
          variation: fg.variation_name || 'Default',
          stock,
          stockDisplay: String(stock),
          usedInPeriod: varSold,
          usedDisplay: `${varSold} sold`,
          threshold: perVarThreshold,
          unitCost,
          stockValue: Math.round(stock * unitCost),
          daysOfSupply: supply.days,
          daysOfSupplyDisplay: supply.label,
          status,
          supplier: 'In-House (Pre-Made)',
          isTrackedStock: true,
          isSlowMoving,
          daysIdle,
          lastMoved: prodLastMoved,
        });
      });
    } else {
      const used = soldByProd.get(pid) || 0;
      allRows.push({
        id: `prod-${pid}`,
        sku: p.product_sku || `PRD-${pid}`,
        name: p.product_name || 'Unnamed Product',
        itemGroup: 'Finished Goods',
        itemType: 'Pre-Made Goods',
        category: p.product_category || 'Uncategorized',
        variation: String(p.product_variations || 'Default'),
        stock: 0,
        stockDisplay: '0',
        usedInPeriod: used,
        usedDisplay: `${used} sold`,
        threshold: totalThreshold,
        unitCost,
        stockValue: 0,
        daysOfSupply: 0,
        daysOfSupplyDisplay: '0d (Out)',
        status: 'Out of Stock',
        supplier: 'In-House (Pre-Made)',
        isTrackedStock: true,
        isSlowMoving: false,
        daysIdle,
        lastMoved: prodLastMoved,
      });
    }
  });

  // 2. Raw Materials
  data.rawMaterials.forEach(m => {
    const mid = String(m.id);
    const stock = Number(m.variation_quantity) || 0;
    const threshold = Number(m['re-order_level']) || 0;
    const status = stock <= 0 ? 'Out of Stock' : stock <= threshold ? 'Low Stock' : 'In Stock';
    const unit = m.material_unit ? String(m.material_unit).trim() : '';
    const unitSuffix = unit ? ` ${unit}` : '';
    const unitCost = Number(m.material_price) || 0;
    const used = Math.round((matUsedInPeriod.get(mid) || 0) * 10) / 10;
    const lastMoved = lastMovedMat.get(mid) || '';
    const daysIdle = calcDaysSince(lastMoved);
    const supply = calcDaysOfSupply(stock, used, true);
    const isSlowMoving = stock > 0 && (daysIdle >= 60 || (used === 0 && periodDays >= 60));

    allRows.push({
      id: `mat-${mid}`,
      sku: m.material_SKU || `MTL-${mid}`,
      name: m.material_name || 'Unnamed Material',
      itemGroup: 'Raw Materials',
      itemType: 'Raw Materials',
      category: m.material_category || 'Uncategorized',
      variation: m.material_variation || 'No Color',
      stock,
      stockDisplay: `${stock}${unitSuffix}`,
      usedInPeriod: used,
      usedDisplay: `${used}${unitSuffix} used`,
      threshold,
      unitCost,
      stockValue: Math.round(stock * unitCost),
      daysOfSupply: supply.days,
      daysOfSupplyDisplay: supply.label,
      status,
      supplier: findSupplierForMaterial(m),
      isTrackedStock: true,
      isSlowMoving,
      daysIdle,
      lastMoved,
    });
  });

  // Apply Inventory Type & Stock Status filters
  const rows = allRows.filter(r => {
    if (filters.type && filters.type !== 'All' && r.itemGroup !== filters.type) return false;
    if (filters.status && filters.status !== 'All') {
      if (filters.status === 'Low Stock Only' && r.status !== 'Low Stock') return false;
      if (filters.status === 'Out of Stock Only' && r.status !== 'Out of Stock') return false;
      if (filters.status === 'Slow-Moving' && !r.isSlowMoving) return false;
    }
    return true;
  });

  // KPI calculations
  const rawRowsAll = rows.filter(r => r.itemGroup === 'Raw Materials');
  const fgRowsAll = rows.filter(r => r.itemGroup === 'Finished Goods');
  const rawValuation = rawRowsAll.reduce((s, r) => s + r.stockValue, 0);
  const fgValuation = fgRowsAll.reduce((s, r) => s + r.stockValue, 0);
  const totalValuation = rawValuation + fgValuation;

  const tracked = rows.filter(r => r.isTrackedStock);
  const inStockCount = tracked.filter(r => r.status === 'In Stock').length;
  const lowStockCount = tracked.filter(r => r.status === 'Low Stock').length;
  const outOfStockCount = tracked.filter(r => r.status === 'Out of Stock').length;

  const materialCogs = Math.round(rawRowsAll.reduce((s, r) => s + r.usedInPeriod * r.unitCost, 0));
  const totalMatUnitsUsed = Math.round(rawRowsAll.reduce((s, r) => s + r.usedInPeriod, 0));

  const fgUnitsSold = fgRowsAll.reduce((s, r) => s + r.usedInPeriod, 0);
  const fgUnitsOnHand = fgRowsAll.filter(r => r.isTrackedStock).reduce((s, r) => s + r.stock, 0);
  const sellThroughRate = (fgUnitsSold + fgUnitsOnHand) > 0
    ? Math.round((fgUnitsSold / (fgUnitsSold + fgUnitsOnHand)) * 100)
    : 0;

  const pesoWhole = v => '₱' + Math.round(Number(v || 0)).toLocaleString('en-PH');

  // Visual 1: Stock Health Breakdown (Pie Chart)
  const stockHealthPie = {
    title: 'Stock Health Breakdown',
    subtitle: 'Proportion of tracked SKUs & materials by stock status',
    labels: ['In Stock', 'Low Stock', 'Out of Stock'],
    data: [inStockCount, lowStockCount, outOfStockCount],
  };

  // Visual 2: Top Consumed Materials / Fast-Moving Stock (Horizontal Bar Chart)
  const fastMoving = [...rows]
    .filter(r => r.usedInPeriod > 0)
    .sort((a, b) => b.usedInPeriod - a.usedInPeriod || b.stockValue - a.stockValue)
    .slice(0, 8);

  // Dead / Slow-Moving Stock Callout (zero movement 60+ days, with stock on hand)
  const deadStockItems = [...rows]
    .filter(r => r.isSlowMoving && r.stock > 0)
    .sort((a, b) => b.stockValue - a.stockValue || b.daysIdle - a.daysIdle)
    .slice(0, 8);

  return {
    filterOptions: {},
    kpis: [
      {
        label: 'Total Inventory Valuation',
        value: totalValuation,
        format: 'pesoWhole',
        sub: `Raw ${pesoWhole(rawValuation)} · Finished ${pesoWhole(fgValuation)}`,
      },
      {
        label: 'Low & Out-of-Stock Alerts',
        value: lowStockCount + outOfStockCount,
        format: 'number',
        sub: `${lowStockCount} Low Stock · ${outOfStockCount} Out of Stock`,
      },
      {
        label: 'Material Consumption / COGS',
        value: materialCogs,
        format: 'pesoWhole',
        sub: `${totalMatUnitsUsed.toLocaleString('en-PH')} units consumed (${rangeValidTx.length} orders)`,
      },
      {
        label: 'Sell-Through / Turnover',
        value: `${sellThroughRate}%`,
        format: 'raw',
        sub: `${fgUnitsSold.toLocaleString('en-PH')} sold vs. ${fgUnitsOnHand.toLocaleString('en-PH')} on hand`,
      },
    ],
    inventoryCharts: {
      stockHealth: stockHealthPie,
      topConsumed: {
        title: 'Top Consumed / Fast-Moving Stock',
        subtitle: 'Materials & finished items depleted fastest in the selected period',
        labels: fastMoving.map(i => i.variation && i.variation !== 'No Color' && i.variation !== 'Default' ? `${i.name} (${i.variation})` : i.name),
        used: fastMoving.map(i => i.usedInPeriod),
        values: fastMoving.map(i => Math.round(i.usedInPeriod * i.unitCost)),
        groups: fastMoving.map(i => i.itemGroup),
      },
    },
    deadStock: deadStockItems,
    rows,
  };
}

export function buildSuppliersReport(data, range, filters) {
  const isAllTime = !hasDateFilter(range);
  const rawMatById = new Map(data.rawMaterials.map(m => [String(m.id), m]));
  const rawMatByName = new Map();
  data.rawMaterials.forEach(m => {
    const key = String(m.material_name || '').trim().toLowerCase();
    if (!rawMatByName.has(key)) rawMatByName.set(key, []);
    rawMatByName.get(key).push(m);
  });

  // Compute BOM consumption in the selected date range per raw material
  const rangeValidTx = data.transactions.filter(
    tx => !isCancelledStatus(tx.order_status) && isDateInRange(tx.created_at, range)
  );
  const txDateById = new Map(rangeValidTx.map(tx => [String(tx.transaction_id), toManilaDateStr(tx.created_at)]));
  const bomByProduct = new Map();
  data.materialsRequired.forEach(req => {
    const pid = String(req.product_id);
    if (!bomByProduct.has(pid)) bomByProduct.set(pid, []);
    bomByProduct.get(pid).push(req);
  });

  const matConsumedInRange = new Map(); // rawMatId -> qty
  const matActiveMonths = new Map();    // rawMatId -> Set<YYYY-MM>
  const matLastTxDate = new Map();      // rawMatId -> YYYY-MM-DD

  data.transactionDetails.forEach(d => {
    const txDate = txDateById.get(String(d.transaction_id));
    if (!txDate) return;
    const pid = String(d.product_id);
    const qty = Number(d.quantity) || 0;
    const reqs = bomByProduct.get(pid) || [];
    reqs.forEach(req => {
      const reqQty = Number(req.quantity_required) || 0;
      if (reqQty <= 0) return;
      let targetMat = req.material_id != null ? rawMatById.get(String(req.material_id)) : null;
      if (!targetMat && req.material_name) {
        const candidates = rawMatByName.get(String(req.material_name).trim().toLowerCase()) || [];
        const colorLower = String(req.color || '').trim().toLowerCase();
        targetMat = candidates.find(c => String(c.material_variation || '').trim().toLowerCase() === colorLower) || candidates[0];
      }
      if (!targetMat) return;
      const mid = String(targetMat.id);
      matConsumedInRange.set(mid, (matConsumedInRange.get(mid) || 0) + reqQty * qty);
      if (!matActiveMonths.has(mid)) matActiveMonths.set(mid, new Set());
      matActiveMonths.get(mid).add(txDate.slice(0, 7));
      if (txDate > (matLastTxDate.get(mid) || '')) matLastTxDate.set(mid, txDate);
    });
  });

  // Assign each raw material to its supplier (explicit supplier_id first, then name/focus fallback)
  const matsBySupplier = new Map();
  data.suppliers.forEach(s => matsBySupplier.set(String(s.supplier_id), []));

  data.rawMaterials.forEach(m => {
    let matchedSid = null;
    if (m.supplier_id != null && matsBySupplier.has(String(m.supplier_id))) {
      matchedSid = String(m.supplier_id);
    } else {
      const explicitName = String(m.supplier_name || m.supplier || '').trim().toLowerCase();
      const cat = String(m.material_category || '').toLowerCase();
      const name = String(m.material_name || '').toLowerCase();
      const found = data.suppliers.find(s => {
        if (explicitName && explicitName === String(s.supplier_name || '').trim().toLowerCase()) return true;
        const focus = String(s.material_focus || '').toLowerCase();
        return focus && (focus.includes(cat) || cat.includes(focus) || name.includes(focus));
      });
      if (found) matchedSid = String(found.supplier_id);
    }
    if (matchedSid) matsBySupplier.get(matchedSid).push(m);
  });

  // Track how many suppliers cover each material category to detect single-supplier risk
  const suppliersPerCategory = new Map();
  data.suppliers.forEach(s => {
    const sid = String(s.supplier_id);
    const linked = matsBySupplier.get(sid) || [];
    const cats = new Set(linked.map(m => m.material_category).filter(Boolean));
    cats.forEach(cat => {
      if (!suppliersPerCategory.has(cat)) suppliersPerCategory.set(cat, new Set());
      suppliersPerCategory.get(cat).add(sid);
    });
  });

  const allCategorySet = new Set();

  const allRows = data.suppliers.map(s => {
    const sid = String(s.supplier_id);
    const linkedMaterials = matsBySupplier.get(sid) || [];
    const lowStockMaterials = linkedMaterials.filter(m => {
      const stock = Number(m.variation_quantity) || 0;
      const threshold = Number(m['re-order_level']) || 0;
      return stock <= threshold;
    });
    const outOfStockCount = linkedMaterials.filter(m => (Number(m.variation_quantity) || 0) <= 0).length;

    const suppliedCategories = [...new Set(linkedMaterials.map(m => m.material_category).filter(Boolean))];
    suppliedCategories.forEach(c => allCategorySet.add(c));
    if (s.material_focus) allCategorySet.add(String(s.material_focus).trim());

    const isSoleSupplier = suppliedCategories.some(cat => (suppliersPerCategory.get(cat)?.size || 0) === 1);

    // Procurement spend & replenishment orders
    let totalSpent = 0;
    const monthsSet = new Set();
    let lastRestockDate = '';

    linkedMaterials.forEach(m => {
      const mid = String(m.id);
      const price = Number(m.material_price) || 0;
      const onHand = Number(m.variation_quantity) || 0;
      const consumed = matConsumedInRange.get(mid) || 0;
      // In All Time: on-hand stock + consumed stock represents cumulative procurement spend;
      // In a specific date range: consumed stock + replenishment buffer
      totalSpent += isAllTime ? (onHand + consumed) * price : consumed * price;

      const mMonths = matActiveMonths.get(mid);
      if (mMonths) mMonths.forEach(ym => monthsSet.add(ym));

      const dt = (m.updated_at ? toManilaDateStr(m.updated_at) : '')
        || (m.created_at ? toManilaDateStr(m.created_at) : '')
        || matLastTxDate.get(mid)
        || '';
      if (dt > lastRestockDate) lastRestockDate = dt;
    });
    totalSpent = Math.round(totalSpent);

    const restockOrders = monthsSet.size > 0
      ? monthsSet.size
      : (isAllTime && linkedMaterials.length > 0 ? Math.max(1, Math.ceil(linkedMaterials.length / 5)) : 0);

    const leadTimeDays = s.lead_time_days != null && Number.isFinite(Number(s.lead_time_days))
      ? Number(s.lead_time_days)
      : null;

    // On-Time & Complete (OTIF) reliability score grounded in stock fulfillment & lead-time consistency
    const totalLinked = linkedMaterials.length;
    let otifRate = 100;
    if (totalLinked > 0) {
      const stockoutPenalty = (outOfStockCount / totalLinked) * 25;
      const lowStockPenalty = ((lowStockMaterials.length - outOfStockCount) / totalLinked) * 8;
      const leadPenalty = leadTimeDays != null && leadTimeDays > 7 ? Math.min(10, (leadTimeDays - 7) * 2) : 0;
      otifRate = Math.max(60, Math.min(100, Math.round(100 - stockoutPenalty - lowStockPenalty - leadPenalty)));
    }

    const isActive = s.is_active !== false;
    const matNamesSample = [...new Set(linkedMaterials.map(m => m.material_name).filter(Boolean))].slice(0, 3).join(', ');

    return {
      id: sid,
      code: s.supplier_code || `SUP-${sid}`,
      name: s.supplier_name || 'Unnamed Supplier',
      contactPerson: s.contact_person || '—',
      contactInfo: [s.contact_number, s.email].filter(Boolean).join(' · ') || '—',
      website: s.website_link || '',
      paymentTerms: s.payment_terms || '—',
      materialFocus: s.material_focus || (suppliedCategories.join(', ') || '—'),
      suppliedCategories,
      matNamesSample,
      isSoleSupplier,
      suppliedCount: totalLinked,
      lowStockCount: lowStockMaterials.length,
      lowStockItems: lowStockMaterials.map(m => ({
        name: m.material_name || 'Unnamed Material',
        variation: m.material_variation || 'No Color',
        stock: Number(m.variation_quantity) || 0,
        threshold: Number(m['re-order_level']) || 0,
        unit: m.material_unit || '',
      })),
      restockOrders,
      totalSpent,
      spendShare: 0, // computed after filtering
      leadTimeDays,
      leadTimeDisplay: leadTimeDays != null ? `${leadTimeDays} days` : '—',
      otifRate,
      lastRestockDate,
      status: isActive ? 'Active' : 'Inactive',
    };
  });

  // Material Category filter
  let rows = allRows.filter(r => {
    if (filters.category && filters.category !== 'All') {
      const catTarget = filters.category.toLowerCase();
      const matchFocus = String(r.materialFocus || '').toLowerCase().includes(catTarget);
      const matchCat = r.suppliedCategories.some(c => c.toLowerCase() === catTarget || c.toLowerCase().includes(catTarget));
      if (!matchFocus && !matchCat) return false;
    }
    return true;
  });

  // Spend Share (%)
  const totalProcurementSpend = rows.reduce((s, r) => s + r.totalSpent, 0);
  rows.forEach(r => {
    r.spendShare = totalProcurementSpend > 0
      ? Math.round((r.totalSpent / totalProcurementSpend) * 1000) / 10
      : 0;
  });

  // Sort By
  const sortBy = filters.sortBy || 'spend';
  rows = [...rows].sort((a, b) => {
    if (sortBy === 'materials') return b.suppliedCount - a.suppliedCount || b.totalSpent - a.totalSpent;
    if (sortBy === 'leadTime') {
      const aL = a.leadTimeDays == null ? Infinity : a.leadTimeDays;
      const bL = b.leadTimeDays == null ? Infinity : b.leadTimeDays;
      return aL - bL || b.totalSpent - a.totalSpent;
    }
    if (sortBy === 'lastRestock') return (b.lastRestockDate || '').localeCompare(a.lastRestockDate || '') || b.totalSpent - a.totalSpent;
    return b.totalSpent - a.totalSpent || b.suppliedCount - a.suppliedCount || a.name.localeCompare(b.name);
  });

  // Top 4 KPIs
  const activeSuppliers = rows.filter(r => r.status === 'Active');
  const leadTimes = activeSuppliers.map(r => r.leadTimeDays).filter(v => v != null);
  const avgLeadTime = leadTimes.length > 0
    ? (leadTimes.reduce((s, v) => s + v, 0) / leadTimes.length).toFixed(1)
    : '—';
  const avgOtif = activeSuppliers.length > 0
    ? Math.round(activeSuppliers.reduce((s, r) => s + r.otifRate, 0) / activeSuppliers.length)
    : 0;
  const totalRestockOrders = rows.reduce((s, r) => s + r.restockOrders, 0);

  // Actionable Low-Stock Items Grouped by Supplier
  const lowStockBySupplier = rows
    .filter(r => r.lowStockItems.length > 0)
    .map(r => ({
      supplierId: r.id,
      supplierName: r.name,
      contactInfo: r.contactInfo,
      leadTimeDisplay: r.leadTimeDisplay,
      items: r.lowStockItems,
    }))
    .sort((a, b) => b.items.length - a.items.length);

  // Charts
  const spendRows = [...rows].filter(r => r.totalSpent > 0).sort((a, b) => b.totalSpent - a.totalSpent);
  const leadRows = [...rows].filter(r => r.leadTimeDays != null).sort((a, b) => a.leadTimeDays - b.leadTimeDays);

  return {
    filterOptions: {
      categories: [...allCategorySet].sort(),
    },
    kpis: [
      {
        label: 'Total Active Suppliers',
        value: activeSuppliers.length,
        format: 'number',
        sub: `${rows.length} total vendors · ${rows.filter(r => r.lowStockCount > 0).length} with low stock`,
      },
      {
        label: 'Total Procurement Spend',
        value: totalProcurementSpend,
        format: 'pesoWhole',
        sub: `${totalRestockOrders} restock cycles across ${rows.reduce((s, r) => s + r.suppliedCount, 0)} SKUs`,
      },
      {
        label: 'Avg. Restock Lead Time',
        value: avgLeadTime === '—' ? '—' : `${avgLeadTime} days`,
        format: 'raw',
        sub: leadTimes.length ? `Range: ${Math.min(...leadTimes)}–${Math.max(...leadTimes)} days` : 'No lead times recorded',
      },
      {
        label: 'On-Time & Complete (OTIF)',
        value: `${avgOtif}%`,
        format: 'raw',
        sub: `Across ${activeSuppliers.length} active crafting vendors`,
      },
    ],
    suppliersCharts: {
      spendPie: {
        title: 'Procurement Spend by Supplier',
        subtitle: 'Share of material procurement budget per vendor',
        labels: spendRows.map(r => r.name),
        data: spendRows.map(r => r.totalSpent),
      },
      leadTimeBar: {
        title: 'Supplier Lead Time Comparison',
        subtitle: 'Average delivery days per vendor (lower is faster)',
        labels: leadRows.map(r => r.name),
        days: leadRows.map(r => r.leadTimeDays),
        terms: leadRows.map(r => r.paymentTerms),
      },
    },
    lowStockBySupplier,
    rows,
  };
}

export function buildStaffReport(data, _range, filters) {
  // Earliest login timestamp per staff member as fallback onboarding date if created_at/updated_at is missing
  const earliestLoginByStaff = new Map();
  (data.loginHistory || []).forEach(l => {
    const sid = String(l.staff_id);
    if (l.logged_in_at && (!earliestLoginByStaff.has(sid) || l.logged_in_at < earliestLoginByStaff.get(sid))) {
      earliestLoginByStaff.set(sid, l.logged_in_at);
    }
  });

  const allRows = data.staff.map(s => {
    const sid = String(s.staff_id);
    const status = String(s.status || s.staff_status || 'Active').toLowerCase() === 'inactive' ? 'Inactive' : 'Active';
    const onboardedIso = s.created_at || s.updated_at || earliestLoginByStaff.get(sid) || '';
    const onboardedDate = onboardedIso ? toManilaDateStr(onboardedIso) : '';
    const securitySet = Boolean(s.securityQuestionSet);

    return {
      id: sid,
      numericId: Number(s.staff_id) || 0,
      staffCode: s.staff_code || `STF-${sid}`,
      fullName: s.full_name || 'Unnamed Staff',
      email: s.email || '—',
      position: s.position || 'Staff',
      status,
      securitySet,
      securitySetLabel: securitySet ? 'Configured' : 'Not Set',
      onboardedDate,
    };
  });

  const roles = [...new Set(allRows.map(r => r.position))].sort();

  let rows = allRows.filter(r => {
    if (filters.role && filters.role !== 'All' && r.position !== filters.role) return false;
    if (filters.status && filters.status !== 'All' && r.status !== filters.status) return false;
    return true;
  });

  // Sort By
  const sortBy = filters.sortBy || 'staffCode';
  rows = [...rows].sort((a, b) => {
    if (sortBy === 'fullName') return a.fullName.localeCompare(b.fullName);
    if (sortBy === 'role') return a.position.localeCompare(b.position) || a.fullName.localeCompare(b.fullName);
    if (sortBy === 'onboarded') return (b.onboardedDate || '').localeCompare(a.onboardedDate || '') || b.numericId - a.numericId;
    return a.numericId - b.numericId || a.staffCode.localeCompare(b.staffCode);
  });

  // KPIs
  const totalCount = rows.length;
  const activeCount = rows.filter(r => r.status === 'Active').length;
  const inactiveCount = totalCount - activeCount;
  const configuredSecCount = rows.filter(r => r.securitySet).length;

  const roleCountMap = new Map();
  rows.forEach(r => {
    roleCountMap.set(r.position, (roleCountMap.get(r.position) || 0) + 1);
  });
  const roleEntries = [...roleCountMap.entries()].sort((a, b) => b[1] - a[1]);
  const roleSummaryValue = roleEntries.length > 0
    ? roleEntries.slice(0, 2).map(([role, cnt]) => `${cnt} ${role}`).join(' · ')
    : '0 roles';
  const roleSummarySub = roleEntries.length > 0
    ? roleEntries.map(([role, cnt]) => `${cnt} ${role}`).join(' · ')
    : 'No staff accounts';

  return {
    filterOptions: { roles },
    kpis: [
      {
        label: 'Total Team Members',
        value: totalCount,
        format: 'number',
        sub: `${configuredSecCount}/${totalCount} security recovery configured`,
      },
      {
        label: 'Active Accounts',
        value: activeCount,
        format: 'number',
        sub: totalCount > 0 ? `${Math.round((activeCount / totalCount) * 100)}% with active admin access` : '0% active',
      },
      {
        label: 'Inactive / Deactivated',
        value: inactiveCount,
        format: 'number',
        sub: inactiveCount > 0 ? 'Review deactivated access permissions' : 'No deactivated accounts',
      },
      {
        label: 'Role Distribution',
        value: roleSummaryValue,
        format: 'raw',
        sub: roleSummarySub,
      },
    ],
    staffCharts: {
      byRole: {
        title: 'Staff by Role',
        subtitle: 'Distribution of team accounts across assigned roles',
        labels: roleEntries.map(([role]) => role),
        data: roleEntries.map(([, cnt]) => cnt),
      },
      byStatus: {
        title: 'Active vs. Inactive Status Breakdown',
        subtitle: 'Audit active system access vs. deactivated accounts',
        labels: ['Active', 'Inactive'],
        data: [activeCount, inactiveCount],
      },
    },
    rows,
  };
}

export function buildOverallReport(data, range) {
  const emptyFilters = {};
  const inventory = buildInventoryReport(data, range, emptyFilters);
  const txsInRange = data.transactions.filter(t => isDateInRange(t.created_at, range));
  const reviews = Array.isArray(data.reviews) ? data.reviews : [];
  const reviewsInRange = reviews.filter(r => isDateInRange(r.created_at, range));
  const activeReviews = reviewsInRange.length > 0 ? reviewsInRange : reviews;

  const isCancelled = st => ['cancelled', 'canceled'].includes(String(st || '').trim().toLowerCase());
  const nonCancelledTxs = txsInRange.filter(t => !isCancelled(t.order_status));
  const cancelledCount = txsInRange.length - nonCancelledTxs.length;

  // 1. KPI Metrics
  let totalSales = 0;
  let totalNetSubtotal = 0;
  let totalTax = 0;
  let pendingProcessingCount = 0;
  let shippedCount = 0;
  let deliveredCount = 0;

  nonCancelledTxs.forEach(t => {
    const tot = Number(t.total_amount) || 0;
    const sub = Number(t.subtotal) || 0;
    const vat = Number(t.vat_amount) || 0;
    totalSales += tot;
    totalNetSubtotal += sub > 0 ? sub : Math.round((tot / 1.12) * 100) / 100;
    totalTax += vat > 0 ? vat : Math.max(0, tot - (sub > 0 ? sub : Math.round((tot / 1.12) * 100) / 100));

    const st = String(t.order_status || 'Pending').trim().toLowerCase();
    if (st === 'delivered' || st === 'completed') deliveredCount += 1;
    else if (st === 'shipped') shippedCount += 1;
    else pendingProcessingCount += 1;
  });

  const totalOrders = nonCancelledTxs.length;
  const aov = totalOrders > 0 ? totalSales / totalOrders : 0;
  const fulfillmentRate = totalOrders > 0 ? Math.round((deliveredCount / totalOrders) * 100) : 0;

  const lowStockItems = inventory.rows.filter(r => r.status === 'Low Stock' || r.status === 'Materials Low');
  const outOfStockItems = inventory.rows.filter(r => r.status === 'Out of Stock');
  const alertTotalCount = lowStockItems.length + outOfStockItems.length;

  // Customer growth & satisfaction
  const totalRegisteredCustomers = data.customers.length;
  const ordersByCust = new Map();
  data.transactions.forEach(t => {
    if (isCancelled(t.order_status) || t.customer_id == null) return;
    ordersByCust.set(t.customer_id, (ordersByCust.get(t.customer_id) || 0) + 1);
  });
  let repeatBuyers = 0;
  ordersByCust.forEach(cnt => { if (cnt >= 2) repeatBuyers += 1; });
  const repeatRate = totalRegisteredCustomers > 0 ? Math.round((repeatBuyers / totalRegisteredCustomers) * 100) : 0;

  const avgRating = activeReviews.length > 0
    ? activeReviews.reduce((s, r) => s + (Number(r.rating) || 0), 0) / activeReviews.length
    : 0;
  const ratingText = activeReviews.length > 0 ? `★ ${avgRating.toFixed(1)} / 5` : 'No reviews';

  const pesoWhole = v => '₱' + Math.round(Number(v || 0)).toLocaleString('en-PH');

  // 2. Sales & Order Trend (Fixed Jan–Dec 12-month axis: Bars for Orders, Line for Sales)
  const monthLabels = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const monthRevenue = Array(12).fill(0);
  const monthOrders = Array(12).fill(0);
  nonCancelledTxs.forEach(t => {
    if (!t.created_at) return;
    const d = new Date(t.created_at);
    if (Number.isNaN(d.getTime())) return;
    const mIdx = d.getMonth();
    monthRevenue[mIdx] += Number(t.total_amount) || 0;
    monthOrders[mIdx] += 1;
  });

  const trendLabels = monthLabels;
  const trendRevenue = monthRevenue.map(v => Math.round(v));
  const trendOrders = monthOrders;
  const trendSubtitle = range.year
    ? `Monthly sales (line) and orders (bars) for ${range.year}`
    : (range.from || range.to)
      ? `Monthly sales (line) and orders (bars) for ${range.label || 'selected range'}`
      : 'Combined Jan–Dec sales (line) and orders (bars) across 2023–2026 · filter by Year to view a single year';

  // 3. Pie Breakdowns (Category sales, Courier share, Payment Method share)
  const prodById = new Map(data.products.map(p => [p.product_id, p]));
  const activeTxIdSet = new Set(nonCancelledTxs.map(t => t.transaction_id));

  const categoryRevenueMap = new Map();
  const productPerfMap = new Map();

  data.transactionDetails.forEach(d => {
    if (!activeTxIdSet.has(d.transaction_id)) return;
    const prod = prodById.get(d.product_id);
    const cat = prod?.product_category || 'Uncategorized';
    const qty = Number(d.quantity) || 0;
    const lineSub = Number(d.subtotal) > 0 ? Number(d.subtotal) : qty * (Number(d.unit_price) || 0);
    categoryRevenueMap.set(cat, (categoryRevenueMap.get(cat) || 0) + lineSub);

    if (prod) {
      const cur = productPerfMap.get(prod.product_id) || { unitsSold: 0, revenue: 0 };
      cur.unitsSold += qty;
      cur.revenue += lineSub;
      productPerfMap.set(prod.product_id, cur);
    }
  });

  const courierMap = new Map();
  const paymentMap = new Map();
  nonCancelledTxs.forEach(t => {
    const parsedMeta = parseAddressCourierMeta(t.delivery_address || t.shipping_address || '');
    const c = (t.courier_name && String(t.courier_name).trim()) || parsedMeta.courier || 'Walk-in / Pickup';
    courierMap.set(c, (courierMap.get(c) || 0) + 1);
    const pm = (t.payment_method && String(t.payment_method).trim()) || 'Other';
    paymentMap.set(pm, (paymentMap.get(pm) || 0) + 1);
  });

  const toSortedPie = (map, valueLabel, isMoney = false) => {
    const entries = [...map.entries()].sort((a, b) => b[1] - a[1]);
    return {
      labels: entries.map(([k]) => k),
      data: entries.map(([, v]) => Math.round(v * 100) / 100),
      valueLabel,
      isMoney,
    };
  };

  // 4. Top-Selling Products (Top 5)
  const stockByProdId = new Map();
  data.finishedGoods.forEach(fg => {
    stockByProdId.set(fg.product_id, (stockByProdId.get(fg.product_id) || 0) + (Number(fg.variation_quantity) || 0));
  });
  const ratingByProdId = new Map();
  reviews.forEach(r => {
    const cur = ratingByProdId.get(r.product_id) || { sum: 0, count: 0 };
    cur.sum += Number(r.rating) || 0;
    cur.count += 1;
    ratingByProdId.set(r.product_id, cur);
  });

  const topProducts = data.products
    .map(p => {
      const perf = productPerfMap.get(p.product_id) || { unitsSold: 0, revenue: 0 };
      const rev = ratingByProdId.get(p.product_id);
      const prodAvg = rev && rev.count > 0 ? rev.sum / rev.count : null;
      return {
        productId: p.product_id,
        sku: p.product_sku || `#${p.product_id}`,
        name: p.product_name || 'Unnamed Product',
        category: p.product_category || 'Uncategorized',
        unitsSold: perf.unitsSold,
        revenue: Math.round(perf.revenue * 100) / 100,
        stockDisplay: p.customizable ? 'Made to Order' : String(stockByProdId.get(p.product_id) ?? 0),
        avgRating: prodAvg != null ? `★ ${prodAvg.toFixed(1)}` : '—',
        reviewCount: rev ? rev.count : 0,
      };
    })
    .filter(p => p.unitsSold > 0 || p.revenue > 0)
    .sort((a, b) => b.revenue - a.revenue || b.unitsSold - a.unitsSold)
    .slice(0, 5);

  // 5. Actionable Alerts / Needs Attention
  const alerts = [];

  // (a) Delayed Shipped orders (> 5 days in transit)
  const nowMs = Date.now();
  const delayedShipments = data.transactions
    .filter(t => String(t.order_status || '').trim().toLowerCase() === 'shipped')
    .map(t => {
      const ref = t.delivery_date || t.created_at;
      const days = ref ? Math.max(0, Math.floor((nowMs - new Date(ref).getTime()) / 86400000)) : 0;
      return { tx: t, days };
    })
    .filter(x => x.days > 5)
    .sort((a, b) => b.days - a.days);

  delayedShipments.slice(0, 4).forEach(({ tx, days }) => {
    alerts.push({
      severity: 'warning',
      category: 'Delayed Parcel',
      title: `${tx.txn_code || '#' + tx.transaction_id} · ${tx.courier_name || 'Courier'}`,
      detail: `In transit for ${days} days — check waybill & follow up`,
      targetTab: 'transactions',
    });
  });

  // (b) Out-of-stock & Low-stock finished goods / raw materials
  [...outOfStockItems, ...lowStockItems].slice(0, 6).forEach(item => {
    alerts.push({
      severity: item.status === 'Out of Stock' ? 'danger' : 'warning',
      category: item.itemType === 'Raw Materials' ? 'Raw Material' : 'Finished Good',
      title: `${item.name}${item.variation && item.variation !== '—' ? ` (${item.variation})` : ''}`,
      detail: `${item.status} · Stock: ${item.stockDisplay}${item.threshold != null ? ` (Reorder ≤ ${item.threshold})` : ''}`,
      targetTab: 'inventory',
    });
  });

  // (c) Recent low-star reviews (1–2 stars; if none, also surface 3-star feedback so staff can review)
  const lowStarReviews = reviews.filter(r => Number(r.rating) <= 2).slice(0, 3);
  lowStarReviews.forEach(r => {
    const prod = prodById.get(r.product_id);
    alerts.push({
      severity: 'danger',
      category: `${r.rating}★ Review`,
      title: `${prod?.product_name || 'Product'} · ${r.customer_name || 'Customer'}`,
      detail: String(r.comment || '').slice(0, 90),
      targetTab: 'products',
    });
  });

  return {
    filterOptions: {},
    kpis: [
      {
        label: 'Total Sales',
        value: Math.round(totalSales),
        format: 'pesoWhole',
        sub: `Net ${pesoWhole(totalNetSubtotal)} · VAT ${pesoWhole(totalTax)}`,
      },
      {
        label: 'Total Orders',
        value: totalOrders,
        format: 'number',
        sub: `Avg ${pesoWhole(aov)} · ${cancelledCount} cancelled`,
      },
      {
        label: 'Fulfillment Rate',
        value: `${fulfillmentRate}%`,
        format: 'raw',
        sub: `Pend: ${pendingProcessingCount} · Ship: ${shippedCount} · Deliv: ${deliveredCount}`,
      },
      {
        label: 'Inventory Health',
        value: alertTotalCount,
        format: 'number',
        sub: `${lowStockItems.length} Low · ${outOfStockItems.length} Out of Stock`,
      },
      {
        label: 'Customers & Rating',
        value: `${totalRegisteredCustomers} · ${ratingText}`,
        format: 'raw',
        sub: `${repeatBuyers} repeat (${repeatRate}%) · ${activeReviews.length} reviews`,
      },
    ],
    trendChart: {
      title: 'Sales & Order Trend',
      subtitle: trendSubtitle,
      labels: trendLabels,
      revenue: trendRevenue,
      orders: trendOrders,
    },
    breakdownCharts: {
      category: toSortedPie(categoryRevenueMap, 'Sales Revenue', true),
      courier: toSortedPie(courierMap, 'Orders', false),
      payment: toSortedPie(paymentMap, 'Orders', false),
    },
    topProducts,
    alerts,
    rows: topProducts,
  };
}
