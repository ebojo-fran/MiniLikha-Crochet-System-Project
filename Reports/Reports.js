import {
  MONTHS,
  buildCustomersReport,
  buildInventoryReport,
  buildOverallReport,
  buildProductsReport,
  buildStaffReport,
  buildSuppliersReport,
  buildTransactionsReport,
  clearReportsCache,
  describeDateFilter,
  fetchAllReportData,
  formatReadableDate,
  hasDateFilter,
} from '../lib/reportsApi.js';
import { enableCalendarDragRange } from '../lib/dateRangeDrag.js';

/* ============================================================================
   State & DOM References
   ============================================================================ */
const TARGET_YEARS = ['2026', '2025', '2024', '2023'];

const DEFAULT_FILTERS = {
  year: '',
  quarter: '',
  month: '',
  from: '',
  to: '',
  category: 'All',
  type: 'All',
  status: 'All',
  supplier: 'All',
  role: 'All',
  sortBy: 'revenue',
};

const state = {
  tab: 'overall', // 'overall' | 'products' | 'customers' | 'transactions' | 'inventory' | 'suppliers' | 'staff'
  pieMode: 'category', // 'category' | 'courier' | 'payment'
  filters: { ...DEFAULT_FILTERS },
  dataset: null,
  currentReport: null,
  expandedTxIds: new Set(),
  expandedProdIds: new Set(),
};

let chartInstance = null;
let overallTrendChart = null;
let overallPieChart = null;
let prodCompChart = null;
let prodCatChart = null;
let custOvertimeChart = null;
let custLocationsChart = null;
let txPmChart = null;
let txCourierChart = null;
let txTrendChart = null;
let invHealthChart = null;
let invConsumedChart = null;
let supSpendChart = null;
let supLeadtimeChart = null;
let staffRoleChart = null;
let staffStatusChart = null;
let datePicker = null;

const $ = (id) => document.getElementById(id);

const el = {
  filterStatus: $('filter-status'),
  timestamp: $('report-timestamp'),
  dateRange: $('date-range'),
  dateClear: $('date-clear'),
  btnExportCsv: $('btn-export-csv'),
  btnPrint: $('btn-print'),
  errorBanner: $('error-banner'),
  errorMessage: $('error-message'),
  btnRetry: $('btn-retry'),
  filterYear: $('filter-year'),
  filterQuarter: $('filter-quarter'),
  filterMonth: $('filter-month'),
  filterCategory: $('filter-category'),
  labelCategory: $('label-category'),
  filterType: $('filter-type'),
  labelType: $('label-type'),
  labelStatus: $('label-status'),
  filterStatusSelect: $('filter-status-select'),
  filterSupplier: $('filter-supplier'),
  labelSupplier: $('label-supplier'),
  filterRole: $('filter-role'),
  filterSort: $('filter-sort'),
  wrapCategory: $('wrap-category'),
  wrapType: $('wrap-type'),
  wrapStatus: $('wrap-status'),
  wrapSupplier: $('wrap-supplier'),
  wrapRole: $('wrap-role'),
  wrapSort: $('wrap-sort'),
  btnResetFilters: $('btn-reset-filters'),
  kpiGrid: $('kpi-grid'),
  productsChartsGrid: $('products-charts-grid'),
  prodCompTitle: $('prod-comp-title'),
  prodCompSubtitle: $('prod-comp-subtitle'),
  prodCompCanvas: $('prod-comp-chart'),
  prodCompEmpty: $('prod-comp-empty'),
  prodCatTitle: $('prod-cat-title'),
  prodCatSubtitle: $('prod-cat-subtitle'),
  prodCatCanvas: $('prod-cat-chart'),
  prodCatEmpty: $('prod-cat-empty'),
  customersChartsGrid: $('customers-charts-grid'),
  custOvertimeTitle: $('cust-overtime-title'),
  custOvertimeSubtitle: $('cust-overtime-subtitle'),
  custOvertimeCanvas: $('cust-overtime-chart'),
  custOvertimeEmpty: $('cust-overtime-empty'),
  custLocationsTitle: $('cust-locations-title'),
  custLocationsSubtitle: $('cust-locations-subtitle'),
  custLocationsCanvas: $('cust-locations-chart'),
  custLocationsEmpty: $('cust-locations-empty'),
  customersEngagementCard: $('customers-engagement-card'),
  customersEngagementCount: $('customers-engagement-count'),
  customersEngagementStats: $('customers-engagement-stats'),
  customersEngagementList: $('customers-engagement-list'),
  transactionsChartsSection: $('transactions-charts-section'),
  txPmTitle: $('tx-pm-title'),
  txPmSubtitle: $('tx-pm-subtitle'),
  txPmCanvas: $('tx-pm-chart'),
  txPmEmpty: $('tx-pm-empty'),
  txCourierTitle: $('tx-courier-title'),
  txCourierSubtitle: $('tx-courier-subtitle'),
  txCourierCanvas: $('tx-courier-chart'),
  txCourierEmpty: $('tx-courier-empty'),
  txTrendTitle: $('tx-trend-title'),
  txTrendSubtitle: $('tx-trend-subtitle'),
  txTrendCanvas: $('tx-trend-chart'),
  txTrendEmpty: $('tx-trend-empty'),
  inventoryChartsGrid: $('inventory-charts-grid'),
  invHealthTitle: $('inv-health-title'),
  invHealthSubtitle: $('inv-health-subtitle'),
  invHealthCanvas: $('inv-health-chart'),
  invHealthEmpty: $('inv-health-empty'),
  invConsumedTitle: $('inv-consumed-title'),
  invConsumedSubtitle: $('inv-consumed-subtitle'),
  invConsumedCanvas: $('inv-consumed-chart'),
  invConsumedEmpty: $('inv-consumed-empty'),
  inventoryDeadstockCard: $('inventory-deadstock-card'),
  inventoryDeadstockCount: $('inventory-deadstock-count'),
  inventoryDeadstockList: $('inventory-deadstock-list'),
  invTableToggle: $('inv-table-toggle'),
  suppliersChartsGrid: $('suppliers-charts-grid'),
  supSpendTitle: $('sup-spend-title'),
  supSpendSubtitle: $('sup-spend-subtitle'),
  supSpendCanvas: $('sup-spend-chart'),
  supSpendEmpty: $('sup-spend-empty'),
  supLeadtimeTitle: $('sup-leadtime-title'),
  supLeadtimeSubtitle: $('sup-leadtime-subtitle'),
  supLeadtimeCanvas: $('sup-leadtime-chart'),
  supLeadtimeEmpty: $('sup-leadtime-empty'),
  suppliersRestockCard: $('suppliers-restock-card'),
  suppliersRestockCount: $('suppliers-restock-count'),
  suppliersRestockList: $('suppliers-restock-list'),
  staffChartsGrid: $('staff-charts-grid'),
  staffRoleTitle: $('staff-role-title'),
  staffRoleSubtitle: $('staff-role-subtitle'),
  staffRoleCanvas: $('staff-role-chart'),
  staffRoleEmpty: $('staff-role-empty'),
  staffStatusTitle: $('staff-status-title'),
  staffStatusSubtitle: $('staff-status-subtitle'),
  staffStatusCanvas: $('staff-status-chart'),
  staffStatusEmpty: $('staff-status-empty'),
  chartTitle: $('chart-title'),
  chartSubtitle: $('chart-subtitle'),
  chartCanvas: $('report-chart'),
  chartEmpty: $('chart-empty'),
  tableTitle: $('table-title'),
  tableCount: $('table-count'),
  tableHead: $('table-head'),
  tableBody: $('table-body'),
  overallWorkspace: $('overall-workspace'),
  standardChartCard: $('standard-chart-card'),
  standardTableCard: $('standard-table-card'),
  overallTrendTitle: $('overall-trend-title'),
  overallTrendSubtitle: $('overall-trend-subtitle'),
  overallTrendCanvas: $('overall-trend-chart'),
  overallTrendEmpty: $('overall-trend-empty'),
  overallPieSubtitle: $('overall-pie-subtitle'),
  overallPieToggle: $('overall-pie-toggle'),
  overallPieCanvas: $('overall-pie-chart'),
  overallPieEmpty: $('overall-pie-empty'),
  overallTopProductsBody: $('overall-top-products-body'),
  overallAlertsCard: $('overall-alerts-card'),
  overallAlertsCount: $('overall-alerts-count'),
  overallAlertsList: $('overall-alerts-list'),
};

/* ============================================================================
   Formatting & Safety Helpers
   ============================================================================ */
function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtPeso(n) {
  const num = Number(n);
  if (!Number.isFinite(num)) return '₱0.00';
  return '₱' + num.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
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

function fmtDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) +
    ' · ' + d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
}

function badgeClass(label) {
  const s = String(label || '').toLowerCase();
  if (s === 'active' || s === 'in stock' || s === 'completed' || s === 'confirmed' || s === 'paid' || s === 'delivered' || s === 'configured') {
    return 'badge-success';
  }
  if (s === 'low stock' || s === 'materials low' || s === 'pending' || s === 'processing' || s === 'order placed' || s === 'partial' || s === 'not set') {
    return 'badge-warning';
  }
  if (s === 'out of stock' || s === 'cancelled' || s === 'canceled' || s === 'inactive' || s === 'hidden' || s === 'unpaid') {
    return 'badge-danger';
  }
  if (s === 'made to order' || s === 'customized') {
    return 'badge-custom';
  }
  if (s === 'repeat' || s === 'returning') {
    return 'badge-pink';
  }
  if (s === 'new' || s === 'pre-made' || s === 'pre-made goods' || s === 'shipped') {
    return 'badge-info';
  }
  return 'badge-neutral';
}

function renderBadge(label) {
  return `<span class="badge ${badgeClass(label)}">${escapeHtml(label)}</span>`;
}

function formatCustomOptions(opts, notes) {
  const parts = [];
  if (opts && typeof opts === 'object' && Object.keys(opts).length > 0) {
    Object.entries(opts).forEach(([k, v]) => {
      if (v != null && v !== '') parts.push(`${k}: ${v}`);
    });
  }
  if (notes && String(notes).trim()) {
    parts.push(`Notes: ${String(notes).trim()}`);
  }
  return parts.join(' · ');
}

/* ============================================================================
   Tab Definitions & Contextual Filter Configuration
   ============================================================================ */
const TAB_CONFIG = {
  overall: {
    title: 'Overall Executive Summary',
    builder: buildOverallReport,
    filters: { category: false, type: false, status: false, supplier: false, role: false },
    typeOptions: [],
    statusOptions: [],
    columns: [
      { key: 'name', label: 'Product' },
      { key: 'category', label: 'Category' },
      { key: 'unitsSold', label: 'Units Sold', cls: 'num', render: r => fmtNum(r.unitsSold) },
      { key: 'revenue', label: 'Sales', cls: 'num', render: r => fmtPesoWhole(r.revenue) },
      { key: 'stockDisplay', label: 'Stock on Hand', cls: 'num' },
      { key: 'avgRating', label: 'Avg Rating', cls: 'center' },
    ],
  },
  products: {
    title: 'Product Performance',
    builder: buildProductsReport,
    filters: { category: true, type: false, status: true, supplier: false, role: false, sort: true },
    typeOptions: [],
    statusLabel: 'Stock Status',
    statusOptions: ['In Stock', 'Low Stock', 'Out of Stock', 'Made to Order'],
    defaultSort: 'revenue',
    sortOptions: [
      { value: 'revenue', label: 'Highest Sales' },
      { value: 'units', label: 'Most Units Sold' },
      { value: 'rating', label: 'Highest Rated' },
      { value: 'wishlisted', label: 'Most Wishlisted' },
      { value: 'lowestStock', label: 'Lowest Stock' },
    ],
    expandableProducts: true,
    columns: [
      {
        key: 'name',
        label: 'Product & Category',
        render: r => `<span class="prod-name-cell"><strong>${escapeHtml(r.name)}</strong><span class="prod-meta-sub">${escapeHtml(r.sku)} · ${escapeHtml(r.category)}</span></span>`,
      },
      { key: 'basePrice', label: 'Unit Price', cls: 'num', render: r => fmtPesoWhole(r.basePrice) },
      { key: 'unitsSold', label: 'Units Sold', cls: 'num', render: r => fmtNum(r.unitsSold) },
      { key: 'orderCount', label: 'Order Count', cls: 'num', render: r => fmtNum(r.orderCount) },
      { key: 'revenue', label: 'Total Sales', cls: 'num', render: r => `<strong>${fmtPesoWhole(r.revenue)}</strong>` },
      { key: 'salesShare', label: 'Sale Share (%)', cls: 'num', render: r => `${Number(r.salesShare || 0).toFixed(1)}%` },
      {
        key: 'stockDisplay',
        label: 'Current Stock & Status',
        render: r => `<span class="prod-stock-cell"><span>${escapeHtml(r.stockDisplay)}</span>${renderBadge(r.stockStatus)}</span>`,
      },
      {
        key: 'ratingDisplay',
        label: 'Customer Rating',
        cls: 'center',
        render: r => `<span class="rating-pill">${escapeHtml(r.ratingDisplay)}</span>${r.wishlistCount > 0 ? `<span class="prod-wishlist-tag">♥ ${fmtNum(r.wishlistCount)} wishlisted</span>` : ''}`,
      },
    ],
  },
  customers: {
    title: 'Customer Leaderboard & Activity',
    builder: buildCustomersReport,
    filters: { category: false, type: 'Segment', status: false, supplier: false, role: false, sort: true },
    typeAllLabel: 'All Customers',
    typeOptions: ['Repeat Buyers (2+ Orders)', 'One-Time Buyers', 'Registered (No Orders Yet)'],
    statusOptions: [],
    defaultSort: 'totalSpent',
    sortOptions: [
      { value: 'totalSpent', label: 'Highest Total Spent' },
      { value: 'totalOrders', label: 'Most Orders' },
      { value: 'lastOrder', label: 'Most Recent Order' },
      { value: 'newestSignup', label: 'Newest Signup' },
    ],
    columns: [
      {
        key: 'name',
        label: 'Customer Name & Contact',
        render: r => `<span class="prod-name-cell"><strong>${escapeHtml(r.name)}</strong><span class="prod-meta-sub">${escapeHtml(r.code)} · ${escapeHtml(r.email)}${r.phone && r.phone !== '—' ? ' · ' + escapeHtml(r.phone) : ''}</span></span>`,
      },
      { key: 'segment', label: 'Segment', cls: 'center', render: r => renderBadge(r.segment) },
      { key: 'totalOrders', label: 'Total Orders', cls: 'num', render: r => fmtNum(r.totalOrders) },
      { key: 'totalSpend', label: 'Total Spent', cls: 'num', render: r => `<strong>${fmtPesoWhole(r.totalSpend)}</strong>` },
      { key: 'avgOrderValue', label: 'Avg. Order Value', cls: 'num', render: r => fmtPesoWhole(r.avgOrderValue) },
      { key: 'lastOrder', label: 'Last Order Date', render: r => (r.lastOrder ? formatReadableDate(r.lastOrder) : 'No orders yet') },
      { key: 'engagementText', label: 'Engagement', render: r => `<span class="prod-meta-sub" style="color:${r.reviewCount || r.wishlistCount ? '#2b1e24' : '#78666e'};font-weight:${r.reviewCount || r.wishlistCount ? '500' : '400'};">${escapeHtml(r.engagementText)}</span>` },
    ],
  },
  transactions: {
    title: 'Transactions Audit Ledger',
    builder: buildTransactionsReport,
    filters: { category: true, type: 'Payment Status', status: true, supplier: true, role: false, sort: true },
    categoryLabel: 'Payment Method',
    categoryAllLabel: 'All Payment Methods',
    typeAllLabel: 'All Payment Statuses',
    typeOptions: ['Paid', 'Partial', 'Unpaid'],
    statusLabel: 'Order Status',
    statusOptions: ['Order Placed', 'Processing', 'Shipped', 'Delivered', 'Cancelled'],
    supplierLabel: 'Courier Partner',
    supplierAllLabel: 'All Couriers',
    defaultSort: 'newest',
    sortOptions: [
      { value: 'newest', label: 'Newest First' },
      { value: 'highestTotal', label: 'Highest Total' },
      { value: 'unpaidFirst', label: 'Unpaid Balance First' },
      { value: 'oldest', label: 'Oldest First' },
    ],
    expandable: true,
    columns: [
      {
        key: 'orderCode',
        label: 'Order Code & Date',
        render: r => `<span class="prod-name-cell"><strong class="mono">${escapeHtml(r.orderCode)}</strong><span class="prod-meta-sub">${escapeHtml(fmtDateTime(r.createdAt))}</span></span>`,
      },
      { key: 'customerName', label: 'Customer' },
      { key: 'itemsSummary', label: 'Items', cls: 'center' },
      {
        key: 'subtotal',
        label: 'Subtotal & Discount',
        cls: 'num',
        render: r => `${fmtPesoWhole(r.subtotal)}${r.discount > 0 ? `<div class="prod-meta-sub" style="color:#b42857;">−${fmtPesoWhole(r.discount)} disc</div>` : ''}`,
      },
      { key: 'shippingFee', label: 'Shipping Fee', cls: 'num', render: r => fmtPesoWhole(r.shippingFee) },
      {
        key: 'total',
        label: 'Total & Paid',
        cls: 'num',
        render: r => `<strong>${fmtPesoWhole(r.total)}</strong><div style="margin-top:0.2rem;">${renderBadge(r.paymentStatus)}</div><div class="prod-meta-sub">${r.balanceDue > 0 ? `Bal: ${fmtPesoWhole(r.balanceDue)}` : `Paid: ${fmtPesoWhole(r.paidAmount)}`}</div>`,
      },
      { key: 'paymentMethod', label: 'Payment Method' },
      {
        key: 'courierName',
        label: 'Courier & Tracking',
        render: r => `<span class="prod-name-cell"><strong>${escapeHtml(r.courierName)}</strong>${r.trackingNumber ? `<span class="prod-meta-sub mono">${escapeHtml(r.trackingNumber)}</span>` : ''}</span>`,
      },
      {
        key: 'status',
        label: 'Status & Dates',
        cls: 'center',
        render: r => `${renderBadge(r.status)}${r.deliveryDateStr ? `<div class="prod-meta-sub">${escapeHtml(formatReadableDate(r.deliveryDateStr))}${r.turnaroundDays != null ? ` (${r.turnaroundDays}d)` : ''}</div>` : ''}`,
      },
    ],
  },
  inventory: {
    title: 'Stock Breakdown',
    builder: buildInventoryReport,
    filters: { category: false, type: 'Inventory Type', status: true, supplier: false, role: false },
    typeAllLabel: 'All Inventory',
    typeOptions: ['Raw Materials', 'Finished Goods'],
    statusLabel: 'Stock Status',
    statusOptions: ['Low Stock Only', 'Out of Stock Only', 'Slow-Moving'],
    columns: [
      {
        key: 'name',
        label: 'Item / Material & SKU',
        render: r => `<span class="prod-name-cell"><strong>${escapeHtml(r.name)}</strong><span class="prod-meta-sub"><span class="mono">${escapeHtml(r.sku)}</span>${r.variation && r.variation !== 'No Color' && r.variation !== 'Default' ? ' · ' + escapeHtml(r.variation) : ''}</span></span>`,
      },
      {
        key: 'category',
        label: 'Category / Supplier',
        render: r => `<span class="prod-name-cell"><span>${escapeHtml(r.category)}</span><span class="prod-meta-sub">${escapeHtml(r.supplier)}</span></span>`,
      },
      { key: 'stockDisplay', label: 'Current Stock', cls: 'num' },
      { key: 'usedDisplay', label: 'Used / Sold (Period)', cls: 'num' },
      {
        key: 'status',
        label: 'Reorder Level & Status',
        cls: 'center',
        render: r => `${renderBadge(r.status)}${r.threshold != null ? `<div class="prod-meta-sub">Reorder ≤ ${fmtNum(r.threshold)}</div>` : ''}`,
      },
      {
        key: 'stockValue',
        label: 'Unit Cost & Stock Value',
        cls: 'num',
        render: r => `<strong>${fmtPesoWhole(r.stockValue)}</strong><div class="prod-meta-sub">Unit: ${fmtPesoWhole(r.unitCost)}</div>`,
      },
      {
        key: 'daysOfSupplyDisplay',
        label: 'Est. Days of Supply',
        cls: 'center',
        render: r => {
          const cls = r.daysOfSupply === 0 ? 'supply-urgent' : (r.daysOfSupply != null && r.daysOfSupply <= 14) ? 'supply-warn' : '';
          return `<span class="${cls}">${escapeHtml(r.daysOfSupplyDisplay)}</span>`;
        },
      },
    ],
  },
  suppliers: {
    title: 'Supplier Performance & Spend',
    builder: buildSuppliersReport,
    filters: { category: true, type: false, status: false, supplier: false, role: false, sort: true },
    categoryLabel: 'Material Category',
    categoryAllLabel: 'All Material Categories',
    defaultSort: 'spend',
    sortOptions: [
      { value: 'spend', label: 'Highest Total Spend' },
      { value: 'materials', label: 'Most Materials Supplied' },
      { value: 'leadTime', label: 'Fastest Lead Time' },
      { value: 'lastRestock', label: 'Most Recent Restock' },
    ],
    columns: [
      {
        key: 'name',
        label: 'Supplier Name & Contact',
        render: r => `<span class="prod-name-cell"><strong>${escapeHtml(r.name)}</strong><span class="prod-meta-sub"><span class="mono">${escapeHtml(r.code)}</span> · ${escapeHtml(r.contactPerson)}${r.contactInfo && r.contactInfo !== '—' ? ' · ' + escapeHtml(r.contactInfo) : ''}</span></span>`,
      },
      {
        key: 'suppliedCount',
        label: 'Materials Supplied',
        render: r => `<span class="prod-name-cell"><strong>${fmtNum(r.suppliedCount)} ${r.suppliedCount === 1 ? 'SKU' : 'SKUs'}</strong>${r.matNamesSample ? `<span class="prod-meta-sub">${escapeHtml(r.matNamesSample)}</span>` : ''}${r.isSoleSupplier ? '<span class="badge badge-warning" style="align-self:flex-start;margin-top:0.15rem;">Single-Supplier Risk</span>' : ''}</span>`,
      },
      { key: 'restockOrders', label: 'Restock Orders', cls: 'num', render: r => fmtNum(r.restockOrders) },
      { key: 'totalSpent', label: 'Total Amount Spent', cls: 'num', render: r => `<strong>${fmtPesoWhole(r.totalSpent)}</strong>` },
      { key: 'spendShare', label: 'Spend Share (%)', cls: 'num', render: r => `${Number(r.spendShare || 0).toFixed(1)}%` },
      { key: 'leadTimeDisplay', label: 'Avg. Lead Time', cls: 'center' },
      {
        key: 'otifRate',
        label: 'On-Time / Complete',
        cls: 'center',
        render: r => {
          const cls = r.otifRate >= 90 ? 'badge-success' : r.otifRate >= 75 ? 'badge-warning' : 'badge-danger';
          return `<span class="badge ${cls}">${r.otifRate}%</span>`;
        },
      },
      { key: 'lastRestockDate', label: 'Last Restock Date', render: r => (r.lastRestockDate ? formatReadableDate(r.lastRestockDate) : '—') },
    ],
  },
  staff: {
    title: 'Staff Roster & Access',
    builder: buildStaffReport,
    filters: { category: false, type: false, status: true, supplier: false, role: true, sort: true },
    statusLabel: 'Account Status',
    statusOptions: ['Active', 'Inactive'],
    defaultSort: 'staffCode',
    sortOptions: [
      { value: 'staffCode', label: 'Staff ID' },
      { value: 'fullName', label: 'Full Name (A–Z)' },
      { value: 'role', label: 'Assigned Role' },
      { value: 'onboarded', label: 'Newest Onboarded' },
    ],
    columns: [
      {
        key: 'fullName',
        label: 'Staff ID & Full Name',
        render: r => `<span class="prod-name-cell"><strong>${escapeHtml(r.fullName)}</strong><span class="prod-meta-sub mono">${escapeHtml(r.staffCode)}</span></span>`,
      },
      { key: 'email', label: 'Email / Username' },
      { key: 'position', label: 'Assigned Role', render: r => renderBadge(r.position) },
      { key: 'status', label: 'Account Status', cls: 'center', render: r => renderBadge(r.status) },
      { key: 'securitySetLabel', label: 'Security Question Set', cls: 'center', render: r => renderBadge(r.securitySetLabel) },
      { key: 'onboardedDate', label: 'Date Added / Onboarded', render: r => (r.onboardedDate ? formatReadableDate(r.onboardedDate) : '—') },
    ],
  },
};

/* ============================================================================
   Contextual Filter UI Helpers
   ============================================================================ */
function populateSelect(select, allLabel, items, currentValue) {
  const unique = [...new Set(items.filter(Boolean))];
  select.innerHTML = `<option value="All">${escapeHtml(allLabel)}</option>` +
    unique.map(v => `<option value="${escapeHtml(v)}">${escapeHtml(v)}</option>`).join('');
  select.value = unique.includes(currentValue) ? currentValue : 'All';
  return select.value;
}

function hasActiveFilters() {
  const f = state.filters;
  const defaultSort = TAB_CONFIG[state.tab]?.defaultSort || 'revenue';
  return Boolean(
    f.year ||
    f.quarter ||
    f.month ||
    f.from ||
    f.to ||
    f.category !== 'All' ||
    f.type !== 'All' ||
    f.status !== 'All' ||
    f.supplier !== 'All' ||
    f.role !== 'All' ||
    (TAB_CONFIG[state.tab]?.filters?.sort && f.sortBy !== defaultSort)
  );
}

function syncFilterVisibility(cfg, filterOptions) {
  el.wrapCategory.hidden = !cfg.filters.category;
  el.wrapType.hidden = !cfg.filters.type;
  el.wrapStatus.hidden = !cfg.filters.status;
  el.wrapSupplier.hidden = !cfg.filters.supplier;
  el.wrapRole.hidden = !cfg.filters.role;
  if (el.wrapSort) el.wrapSort.hidden = !cfg.filters.sort;

  if (cfg.filters.category) {
    if (el.labelCategory) el.labelCategory.textContent = cfg.categoryLabel || 'Category';
    state.filters.category = populateSelect(el.filterCategory, cfg.categoryAllLabel || 'All Categories', filterOptions.categories || [], state.filters.category);
  }
  if (cfg.filters.type) {
    el.labelType.textContent = cfg.filters.type;
    state.filters.type = populateSelect(el.filterType, cfg.typeAllLabel || 'All Types', cfg.typeOptions || [], state.filters.type);
  }
  if (cfg.filters.status) {
    if (el.labelStatus) el.labelStatus.textContent = cfg.statusLabel || 'Status';
    const statuses = cfg.statusOptions || filterOptions.statuses || [];
    state.filters.status = populateSelect(el.filterStatusSelect, 'All Statuses', statuses, state.filters.status);
  }
  if (cfg.filters.supplier) {
    if (el.labelSupplier) el.labelSupplier.textContent = cfg.supplierLabel || 'Supplier';
    state.filters.supplier = populateSelect(el.filterSupplier, cfg.supplierAllLabel || 'All Suppliers', filterOptions.suppliers || [], state.filters.supplier);
  }
  if (cfg.filters.role) {
    state.filters.role = populateSelect(el.filterRole, 'All Staff Roles', filterOptions.roles || [], state.filters.role);
  }
  if (cfg.filters.sort && el.filterSort) {
    const opts = cfg.sortOptions || [];
    el.filterSort.innerHTML = opts.map(o => `<option value="${escapeHtml(o.value)}">${escapeHtml(o.label)}</option>`).join('');
    const validVals = opts.map(o => o.value);
    const desired = validVals.includes(state.filters.sortBy) ? state.filters.sortBy : (cfg.defaultSort || validVals[0] || '');
    state.filters.sortBy = desired;
    el.filterSort.value = desired;
  }

  el.btnResetFilters.disabled = !hasActiveFilters();
}

function updateHeaderMeta(period, rowCount) {
  const activeLabels = [
    state.filters.category !== 'All' ? state.filters.category : '',
    state.filters.type !== 'All' ? state.filters.type : '',
    state.filters.status !== 'All' ? state.filters.status : '',
    state.filters.supplier !== 'All' ? state.filters.supplier : '',
    state.filters.role !== 'All' ? state.filters.role : '',
  ].filter(Boolean);

  const scope = activeLabels.length
    ? `Filtered (${activeLabels.join(', ')}) · ${rowCount} ${rowCount === 1 ? 'record' : 'records'}`
    : `All records (${rowCount})`;
  const dateLabel = describeDateFilter(period);
  el.filterStatus.textContent = `Showing: ${scope} · ${dateLabel}`;

  if (state.dataset?.fetchedAt) {
    el.timestamp.textContent = `Generated: ${fmtDateTime(state.dataset.fetchedAt.toISOString())}`;
  }
}

/* ============================================================================
   Renderers: KPIs, Chart.js, Data Table + Transaction Details
   ============================================================================ */
function renderKpis(kpis) {
  el.kpiGrid.classList.toggle('is-five', kpis.length === 5);
  el.kpiGrid.classList.toggle('is-four', kpis.length === 4);
  el.kpiGrid.innerHTML = kpis.map(k => {
    const formatted = k.format === 'pesoWhole'
      ? fmtPesoWhole(k.value)
      : (k.format === 'currency' || k.format === 'peso')
        ? fmtPeso(k.value)
        : k.format === 'number'
          ? fmtNum(k.value)
          : String(k.value);
    const isTextVal = k.format === 'raw' && formatted.length > 10;
    return `
      <article class="card kpi">
        <span class="kpi-label">${escapeHtml(k.label)}</span>
        <span class="kpi-value${isTextVal ? ' is-text' : ''}">${escapeHtml(formatted)}</span>
        <span class="kpi-sub">${escapeHtml(k.sub || '')}</span>
      </article>`;
  }).join('');
}

function renderChart(chartSpec) {
  el.chartTitle.textContent = chartSpec.title;
  el.chartSubtitle.textContent = chartSpec.subtitle || '';

  if (chartInstance) {
    chartInstance.destroy();
    chartInstance = null;
  }

  const hasData = Array.isArray(chartSpec.labels) && chartSpec.labels.length > 0 &&
    chartSpec.datasets.some(ds => ds.data.some(v => Number(v) > 0));

  el.chartEmpty.hidden = hasData;
  if (!hasData || typeof window.Chart !== 'function') return;

  const ctx = el.chartCanvas.getContext('2d');
  const pink = '#f0508c';
  const pinkSoft = 'rgba(240, 80, 140, 0.16)';
  const amber = '#f59e0b';
  const teal = '#0ea5e9';

  let config;
  if (chartSpec.type === 'doughnut' || chartSpec.type === 'pie') {
    config = {
      type: 'pie',
      data: {
        labels: chartSpec.labels,
        datasets: [{
          data: chartSpec.datasets[0].data,
          backgroundColor: [pink, '#fbcfe8'],
          borderColor: '#ffffff',
          borderWidth: 2,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: 'right', labels: { font: { family: 'Poppins' }, boxWidth: 12 } },
        },
      },
    };
  } else if (chartSpec.type === 'line') {
    config = {
      type: 'line',
      data: {
        labels: chartSpec.labels,
        datasets: [{
          label: chartSpec.datasets[0].label,
          data: chartSpec.datasets[0].data,
          borderColor: pink,
          backgroundColor: pinkSoft,
          fill: true,
          tension: 0.3,
          pointRadius: 4,
          pointBackgroundColor: pink,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          y: { beginAtZero: true, grid: { color: '#f5e7ee' } },
          x: { grid: { display: false } },
        },
      },
    };
  } else if (chartSpec.type === 'groupedBar') {
    config = {
      type: 'bar',
      data: {
        labels: chartSpec.labels,
        datasets: [
          {
            label: chartSpec.datasets[0].label,
            data: chartSpec.datasets[0].data,
            backgroundColor: pink,
            borderRadius: 6,
          },
          {
            label: chartSpec.datasets[1].label,
            data: chartSpec.datasets[1].data,
            backgroundColor: amber,
            borderRadius: 6,
          },
        ],
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { position: 'top', labels: { font: { family: 'Poppins' }, boxWidth: 12 } } },
        scales: {
          x: { beginAtZero: true, grid: { color: '#f5e7ee' } },
          y: { grid: { display: false } },
        },
      },
    };
  } else {
    // horizontalBar
    config = {
      type: 'bar',
      data: {
        labels: chartSpec.labels,
        datasets: [{
          label: chartSpec.datasets[0].label,
          data: chartSpec.datasets[0].data,
          backgroundColor: state.tab === 'staff' ? teal : pink,
          borderRadius: 6,
        }],
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { beginAtZero: true, grid: { color: '#f5e7ee' } },
          y: { grid: { display: false } },
        },
      },
    };
  }

  chartInstance = new window.Chart(ctx, config);
}

function renderTransactionDetailsRow(tx, colSpan) {
  const items = tx.items || [];
  const innerRows = items.length > 0
    ? items.map(item => {
        const optsText = formatCustomOptions(item.customOptions, item.customNotes);
        return `
          <tr>
            <td><strong>${escapeHtml(item.productName)}</strong></td>
            <td>${renderBadge(item.productType)}</td>
            <td>
              ${escapeHtml(item.variation)}
              ${optsText ? `<div class="custom-opts-text">${escapeHtml(optsText)}</div>` : ''}
            </td>
            <td class="num">${fmtNum(item.quantity)}</td>
            <td class="num">${fmtPeso(item.unitPrice)}</td>
            <td class="num"><strong>${fmtPeso(item.lineSubtotal)}</strong></td>
          </tr>`;
      }).join('')
    : '<tr><td colspan="6" class="empty-cell">No itemized transaction details recorded for this order.</td></tr>';

  return `
    <tr class="tx-detail-row" data-detail-for="${escapeHtml(tx.id)}">
      <td colspan="${colSpan}" class="tx-detail-cell">
        <div class="tx-detail-box">
          <div class="tx-detail-title">Transaction Details · ${escapeHtml(tx.orderCode)} (${escapeHtml(tx.paymentMethod)})</div>
          <table class="tx-detail-table">
            <thead>
              <tr>
                <th>Product</th>
                <th>Type</th>
                <th>Variation / Selected Options</th>
                <th class="num">Qty</th>
                <th class="num">Unit Price</th>
                <th class="num">Line Subtotal</th>
              </tr>
            </thead>
            <tbody>${innerRows}</tbody>
          </table>
        </div>
      </td>
    </tr>`;
}

function renderProductVariationsRow(prod, colSpan) {
  const vars = prod.variationBreakdown || [];
  const innerRows = vars.length > 0
    ? vars.map(v => `
        <tr>
          <td><strong>${escapeHtml(v.variation)}</strong></td>
          <td class="num">${fmtNum(v.unitsSold)}</td>
          <td class="num"><strong>${fmtPesoWhole(v.revenue)}</strong></td>
          <td class="num">${v.stockDisplay === 'Made to Order' ? renderBadge('Made to Order') : escapeHtml(v.stockDisplay)}</td>
        </tr>`).join('')
    : '<tr><td colspan="4" class="empty-cell">No variation breakdown available for this product.</td></tr>';

  return `
    <tr class="tx-detail-row" data-prod-detail-for="${escapeHtml(prod.id)}">
      <td colspan="${colSpan}" class="tx-detail-cell">
        <div class="tx-detail-box">
          <div class="tx-detail-title">Variation Breakdown · ${escapeHtml(prod.name)} (${escapeHtml(prod.sku)})</div>
          <table class="tx-detail-table">
            <thead>
              <tr>
                <th>Variation</th>
                <th class="num">Units Sold</th>
                <th class="num">Total Sales</th>
                <th class="num">Stock on Hand</th>
              </tr>
            </thead>
            <tbody>${innerRows}</tbody>
          </table>
        </div>
      </td>
    </tr>`;
}

function renderTable(cfg, rows) {
  el.tableTitle.textContent = cfg.title;
  el.tableCount.textContent = `${rows.length} ${rows.length === 1 ? 'record' : 'records'}`;

  el.tableHead.innerHTML = `<tr>${cfg.columns
    .map(c => `<th class="${c.cls || ''}">${escapeHtml(c.label)}</th>`)
    .join('')}</tr>`;

  if (!rows.length) {
    el.tableBody.innerHTML = `<tr><td colspan="${cfg.columns.length}" class="empty-cell">No records match the selected date range and filters.</td></tr>`;
    return;
  }

  el.tableBody.innerHTML = rows.map(row => {
    const isExpandableTx = Boolean(cfg.expandable);
    const isExpandableProd = Boolean(cfg.expandableProducts);
    const isOpenTx = isExpandableTx && state.expandedTxIds.has(String(row.id));
    const isOpenProd = isExpandableProd && state.expandedProdIds.has(String(row.id));
    const isOpen = isOpenTx || isOpenProd;

    const cells = cfg.columns.map((c, idx) => {
      const content = c.render ? c.render(row) : escapeHtml(row[c.key] ?? '—');
      if ((isExpandableTx || isExpandableProd) && idx === 0) {
        const label = isExpandableTx ? row.orderCode : row.name;
        return `<td class="${c.cls || ''}"><button type="button" class="tx-expand-btn" aria-expanded="${isOpen}" aria-label="Toggle details for ${escapeHtml(label)}">▸</button>${content}</td>`;
      }
      return `<td class="${c.cls || ''}">${content}</td>`;
    }).join('');

    if (isExpandableTx) {
      const mainTr = `<tr class="tx-row${isOpenTx ? ' is-open' : ''}" data-tx-id="${escapeHtml(row.id)}">${cells}</tr>`;
      return isOpenTx ? mainTr + renderTransactionDetailsRow(row, cfg.columns.length) : mainTr;
    }
    if (isExpandableProd) {
      const mainTr = `<tr class="tx-row prod-row${isOpenProd ? ' is-open' : ''}" data-prod-id="${escapeHtml(row.id)}">${cells}</tr>`;
      return isOpenProd ? mainTr + renderProductVariationsRow(row, cfg.columns.length) : mainTr;
    }
    return `<tr>${cells}</tr>`;
  }).join('');
}

/* ============================================================================
   Main Render Cycle
   ============================================================================ */
function getActivePeriod() {
  return {
    from: state.filters.from,
    to: state.filters.to,
    year: state.filters.year,
    quarter: state.filters.quarter,
    month: state.filters.month,
    label: describeDateFilter(state.filters),
  };
}

function renderOverallTrendChart(trend) {
  if (overallTrendChart) {
    overallTrendChart.destroy();
    overallTrendChart = null;
  }
  if (!el.overallTrendCanvas || !trend) return;
  el.overallTrendTitle.textContent = trend.title;
  el.overallTrendSubtitle.textContent = trend.subtitle;

  const hasData = Array.isArray(trend.labels) && trend.labels.length > 0 &&
    (trend.revenue.some(v => v > 0) || trend.orders.some(v => v > 0));
  el.overallTrendEmpty.hidden = hasData;
  el.overallTrendCanvas.hidden = !hasData;
  if (!hasData || typeof window.Chart === 'undefined') return;

  overallTrendChart = new window.Chart(el.overallTrendCanvas.getContext('2d'), {
    type: 'bar',
    data: {
      labels: trend.labels,
      datasets: [
        {
          type: 'line',
          label: 'Sales (₱)',
          data: trend.revenue,
          yAxisID: 'yRev',
          order: 0,
          borderColor: '#b42857',
          backgroundColor: 'rgba(180, 40, 87, 0.12)',
          borderWidth: 2.5,
          fill: false,
          tension: 0.32,
          pointRadius: 4,
          pointBackgroundColor: '#b42857',
        },
        {
          type: 'bar',
          label: 'Orders',
          data: trend.orders,
          yAxisID: 'yOrd',
          order: 1,
          backgroundColor: 'rgba(232, 143, 172, 0.55)',
          borderColor: '#d0658d',
          borderWidth: 1,
          borderRadius: 6,
          maxBarThickness: 28,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { position: 'top', labels: { boxWidth: 12, font: { size: 11 } } },
        tooltip: {
          callbacks: {
            label: ctx => ctx.dataset.yAxisID === 'yRev'
              ? `Sales: ${fmtPesoWhole(ctx.parsed.y)}`
              : `Orders: ${fmtNum(ctx.parsed.y)}`,
          },
        },
      },
      scales: {
        yRev: {
          type: 'linear',
          position: 'left',
          beginAtZero: true,
          ticks: { callback: v => '₱' + Math.round(Number(v)).toLocaleString('en-PH'), font: { size: 11 } },
          grid: { color: '#f4e6ec' },
        },
        yOrd: {
          type: 'linear',
          position: 'right',
          beginAtZero: true,
          ticks: { precision: 0, font: { size: 11 } },
          grid: { drawOnChartArea: false },
        },
        x: {
          grid: { display: false },
          ticks: { font: { size: 11 } },
        },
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

function pieBorderWidthFor(values) {
  return (values || []).filter(v => Number(v) > 0).length > 1 ? 2 : 0;
}

function pieLegendWithPct(grandTotal) {
  return {
    position: 'right',
    labels: {
      boxWidth: 11,
      font: { size: 11 },
      generateLabels(chart) {
        const ds = chart.data.datasets[0];
        return chart.data.labels.map((lbl, i) => {
          const pct = Math.round(((Number(ds.data[i]) || 0) / (grandTotal || 1)) * 100);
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
  };
}

function renderOverallPieChart(breakdownCharts) {
  if (overallPieChart) {
    overallPieChart.destroy();
    overallPieChart = null;
  }
  if (!el.overallPieCanvas || !breakdownCharts) return;

  const mode = state.pieMode || 'category';
  const pie = breakdownCharts[mode] || breakdownCharts.category;
  const subLabels = {
    category: 'Sales share by crochet product category',
    courier: 'Order share by courier partner',
    payment: 'Order share by payment method',
  };
  if (el.overallPieSubtitle) el.overallPieSubtitle.textContent = subLabels[mode] || '';

  const hasData = pie && Array.isArray(pie.labels) && pie.labels.length > 0 && pie.data.some(v => v > 0);
  el.overallPieEmpty.hidden = hasData;
  el.overallPieCanvas.hidden = !hasData;
  if (!hasData || typeof window.Chart === 'undefined') return;

  const palette = ['#b42857', '#d33c6e', '#e88fac', '#2563eb', '#2f8f6b', '#f59e0b', '#7c3aed', '#0891b2'];
  const grandTotal = pie.data.reduce((a, b) => a + (Number(b) || 0), 0) || 1;
  overallPieChart = new window.Chart(el.overallPieCanvas.getContext('2d'), {
    type: 'pie',
    data: {
      labels: pie.labels,
      datasets: [{
        label: pie.valueLabel,
        data: pie.data,
        backgroundColor: pie.labels.map((_, i) => palette[i % palette.length]),
        borderColor: '#ffffff',
        borderWidth: pieBorderWidthFor(pie.data),
      }],
    },
    plugins: [pieSlicePercentPlugin],
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: pieLegendWithPct(grandTotal),
        tooltip: {
          callbacks: {
            label: ctx => {
              const pct = Math.round((ctx.parsed / grandTotal) * 100);
              const val = pie.isMoney ? fmtPesoWhole(ctx.parsed) : `${fmtNum(ctx.parsed)} orders`;
              return `${ctx.label}: ${val} (${pct}%)`;
            },
          },
        },
      },
    },
  });
}

function renderOverallBottomCards(topProducts, alerts) {
  if (el.overallTopProductsBody) {
    if (!topProducts || topProducts.length === 0) {
      el.overallTopProductsBody.innerHTML = '<tr><td colspan="5" class="empty-cell">No product sales in the selected period.</td></tr>';
    } else {
      el.overallTopProductsBody.innerHTML = topProducts.map(p => `
        <tr>
          <td>
            <strong>${escapeHtml(p.name)}</strong>
            <div style="font-size:0.72rem;color:#78666e;">${escapeHtml(p.category)}</div>
          </td>
          <td class="num">${fmtNum(p.unitsSold)}</td>
          <td class="num"><strong>${fmtPesoWhole(p.revenue)}</strong></td>
          <td class="num">${p.stockDisplay === 'Made to Order' ? renderBadge('Made to Order') : escapeHtml(p.stockDisplay)}</td>
          <td class="center"><span class="rating-pill">${escapeHtml(p.avgRating)}</span></td>
        </tr>
      `).join('');
    }
  }

  if (el.overallAlertsCount) {
    const n = alerts ? alerts.length : 0;
    el.overallAlertsCount.textContent = `${n} ${n === 1 ? 'item' : 'items'}`;
  }
  if (el.overallAlertsList) {
    if (!alerts || alerts.length === 0) {
      el.overallAlertsList.innerHTML = '<li class="overall-alerts-empty">All clear! No low-stock items, delayed shipments, or low-star reviews.</li>';
    } else {
      el.overallAlertsList.innerHTML = alerts.map(a => `
        <li class="overall-alert-item is-${escapeHtml(a.severity)}" data-jump-tab="${escapeHtml(a.targetTab)}">
          <span class="badge ${a.severity === 'danger' ? 'badge-danger' : 'badge-warning'}">${escapeHtml(a.category)}</span>
          <div class="overall-alert-main">
            <p class="overall-alert-title">${escapeHtml(a.title)}</p>
            <p class="overall-alert-detail">${escapeHtml(a.detail)}</p>
          </div>
        </li>
      `).join('');
    }
  }
}

function renderProductsCharts(productsCharts) {
  if (prodCompChart) { prodCompChart.destroy(); prodCompChart = null; }
  if (prodCatChart) { prodCatChart.destroy(); prodCatChart = null; }
  if (!productsCharts || typeof window.Chart === 'undefined') return;

  const comp = productsCharts.comparison;
  if (el.prodCompCanvas && comp) {
    if (el.prodCompTitle) el.prodCompTitle.textContent = comp.title;
    if (el.prodCompSubtitle) el.prodCompSubtitle.textContent = comp.subtitle;
    const hasComp = Array.isArray(comp.labels) && comp.labels.length > 0;
    el.prodCompEmpty.hidden = hasComp;
    el.prodCompCanvas.hidden = !hasComp;
    if (hasComp) {
      const colors = comp.tiers.map(t => t === 'Top Seller' ? '#b42857' : '#d97706');
      prodCompChart = new window.Chart(el.prodCompCanvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels: comp.labels,
          datasets: [{
            label: 'Total Sales (₱)',
            data: comp.data,
            backgroundColor: colors,
            borderRadius: 6,
            maxBarThickness: 22,
          }],
        },
        options: {
          indexAxis: 'y',
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                label: ctx => {
                  const idx = ctx.dataIndex;
                  const tier = comp.tiers[idx] || '';
                  const units = comp.units[idx] || 0;
                  return `${tier}: ${fmtPesoWhole(ctx.parsed.x)} (${fmtNum(units)} sold)`;
                },
              },
            },
          },
          scales: {
            x: {
              beginAtZero: true,
              grid: { color: '#f4e6ec' },
              ticks: { callback: v => '₱' + Math.round(Number(v)).toLocaleString('en-PH'), font: { size: 11 } },
            },
            y: {
              grid: { display: false },
              ticks: { font: { size: 11 } },
            },
          },
        },
      });
    }
  }

  const donut = productsCharts.categoryDonut;
  if (el.prodCatCanvas && donut) {
    if (el.prodCatTitle) el.prodCatTitle.textContent = donut.title;
    if (el.prodCatSubtitle) el.prodCatSubtitle.textContent = donut.subtitle;
    const hasDonut = Array.isArray(donut.labels) && donut.labels.length > 0 && donut.revenue.some(v => v > 0);
    el.prodCatEmpty.hidden = hasDonut;
    el.prodCatCanvas.hidden = !hasDonut;
    if (hasDonut) {
      const palette = ['#b42857', '#d33c6e', '#e88fac', '#2563eb', '#2f8f6b', '#f59e0b', '#7c3aed', '#0891b2'];
      const grandTotal = donut.revenue.reduce((a, b) => a + (Number(b) || 0), 0) || 1;
      prodCatChart = new window.Chart(el.prodCatCanvas.getContext('2d'), {
        type: 'pie',
        data: {
          labels: donut.labels,
          datasets: [{
            label: 'Sales (₱)',
            data: donut.revenue,
            backgroundColor: donut.labels.map((_, i) => palette[i % palette.length]),
            borderColor: '#ffffff',
            borderWidth: pieBorderWidthFor(donut.revenue),
          }],
        },
        plugins: [pieSlicePercentPlugin],
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: pieLegendWithPct(grandTotal),
            tooltip: {
              callbacks: {
                label: ctx => {
                  const total = ctx.dataset.data.reduce((a, b) => a + b, 0) || 1;
                  const pct = Math.round((ctx.parsed / total) * 100);
                  const units = donut.units[ctx.dataIndex] || 0;
                  return `${ctx.label}: ${fmtPesoWhole(ctx.parsed)} (${pct}%) · ${fmtNum(units)} units`;
                },
              },
            },
          },
        },
      });
    }
  }
}

function renderCustomersCharts(customersCharts) {
  if (custOvertimeChart) { custOvertimeChart.destroy(); custOvertimeChart = null; }
  if (custLocationsChart) { custLocationsChart.destroy(); custLocationsChart = null; }
  if (!customersCharts || typeof window.Chart === 'undefined') return;

  const ot = customersCharts.overTime;
  if (el.custOvertimeCanvas && ot) {
    if (el.custOvertimeTitle) el.custOvertimeTitle.textContent = ot.title;
    if (el.custOvertimeSubtitle) el.custOvertimeSubtitle.textContent = ot.subtitle;
    const hasOt = Array.isArray(ot.labels) && ot.labels.length > 0 &&
      (ot.newOrders.some(v => v > 0) || ot.returningOrders.some(v => v > 0));
    el.custOvertimeEmpty.hidden = hasOt;
    el.custOvertimeCanvas.hidden = !hasOt;
    if (hasOt) {
      custOvertimeChart = new window.Chart(el.custOvertimeCanvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels: ot.labels,
          datasets: [
            {
              label: 'New Customers',
              data: ot.newOrders,
              backgroundColor: '#e88fac',
              borderRadius: 4,
              maxBarThickness: 26,
            },
            {
              label: 'Returning Customers',
              data: ot.returningOrders,
              backgroundColor: '#b42857',
              borderRadius: 4,
              maxBarThickness: 26,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { position: 'top', labels: { boxWidth: 12, font: { size: 11 } } },
          },
          scales: {
            x: { stacked: true, grid: { display: false }, ticks: { font: { size: 11 } } },
            y: { stacked: true, beginAtZero: true, ticks: { precision: 0, font: { size: 11 } }, grid: { color: '#f4e6ec' } },
          },
        },
      });
    }
  }

  const loc = customersCharts.locations;
  if (el.custLocationsCanvas && loc) {
    if (el.custLocationsTitle) el.custLocationsTitle.textContent = loc.title;
    if (el.custLocationsSubtitle) el.custLocationsSubtitle.textContent = loc.subtitle;
    const hasLoc = Array.isArray(loc.labels) && loc.labels.length > 0 && loc.orders.some(v => v > 0);
    el.custLocationsEmpty.hidden = hasLoc;
    el.custLocationsCanvas.hidden = !hasLoc;
    if (hasLoc) {
      custLocationsChart = new window.Chart(el.custLocationsCanvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels: loc.labels,
          datasets: [{
            label: 'Orders',
            data: loc.orders,
            backgroundColor: '#b42857',
            borderRadius: 6,
            maxBarThickness: 22,
          }],
        },
        options: {
          indexAxis: 'y',
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                label: ctx => {
                  const sales = loc.sales[ctx.dataIndex] || 0;
                  return `${fmtNum(ctx.parsed.x)} orders · ${fmtPesoWhole(sales)} sales`;
                },
              },
            },
          },
          scales: {
            x: { beginAtZero: true, ticks: { precision: 0, font: { size: 11 } }, grid: { color: '#f4e6ec' } },
            y: { grid: { display: false }, ticks: { font: { size: 11 } } },
          },
        },
      });
    }
  }
}

function renderCustomersEngagement(summary) {
  if (!summary) return;
  const leads = summary.wishlistNoOrders || [];
  if (el.customersEngagementCount) {
    el.customersEngagementCount.textContent = `${leads.length} ${leads.length === 1 ? 'lead' : 'leads'}`;
  }
  if (el.customersEngagementStats) {
    el.customersEngagementStats.innerHTML = `
      <div class="cust-eng-pill">
        <strong>${fmtNum(summary.totalReviewers || 0)}</strong>
        <span>Reviewers</span>
      </div>
      <div class="cust-eng-pill">
        <strong>${fmtNum(summary.totalWishlisters || 0)}</strong>
        <span>Wishlisters</span>
      </div>
    `;
  }
  if (el.customersEngagementList) {
    if (!leads.length) {
      el.customersEngagementList.innerHTML = '<li class="overall-alerts-empty">No unconverted wishlist shoppers right now. Every wishlister has already ordered or no wishlist items are saved yet.</li>';
    } else {
      el.customersEngagementList.innerHTML = leads.map(c => `
        <li class="overall-alert-item is-warning">
          <span class="badge badge-pink">♥ ${fmtNum(c.wishlistCount)} saved</span>
          <div class="overall-alert-main">
            <p class="overall-alert-title">${escapeHtml(c.name)}</p>
            <p class="overall-alert-detail">${escapeHtml(c.email)}${c.phone && c.phone !== '—' ? ' · ' + escapeHtml(c.phone) : ''} — no order placed yet</p>
          </div>
        </li>
      `).join('');
    }
  }
}

function destroyTransactionsCharts() {
  if (txPmChart) { txPmChart.destroy(); txPmChart = null; }
  if (txCourierChart) { txCourierChart.destroy(); txCourierChart = null; }
  if (txTrendChart) { txTrendChart.destroy(); txTrendChart = null; }
}

function renderTransactionsCharts(txCharts) {
  destroyTransactionsCharts();
  if (!txCharts || typeof window.Chart === 'undefined') return;

  const pm = txCharts.paymentMethod;
  if (el.txPmCanvas && pm) {
    if (el.txPmTitle) el.txPmTitle.textContent = pm.title;
    if (el.txPmSubtitle) el.txPmSubtitle.textContent = pm.subtitle;
    const hasPm = Array.isArray(pm.labels) && pm.labels.length > 0 && pm.sales.some(v => v > 0);
    el.txPmEmpty.hidden = hasPm;
    el.txPmCanvas.hidden = !hasPm;
    if (hasPm) {
      const palette = ['#b42857', '#d33c6e', '#e88fac', '#2563eb', '#2f8f6b', '#f59e0b'];
      const grandTotal = pm.sales.reduce((a, b) => a + (Number(b) || 0), 0) || 1;
      txPmChart = new window.Chart(el.txPmCanvas.getContext('2d'), {
        type: 'pie',
        data: {
          labels: pm.labels,
          datasets: [{
            label: 'Sales (₱)',
            data: pm.sales,
            backgroundColor: pm.labels.map((_, i) => palette[i % palette.length]),
            borderColor: '#ffffff',
            borderWidth: pieBorderWidthFor(pm.sales),
          }],
        },
        plugins: [pieSlicePercentPlugin],
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: pieLegendWithPct(grandTotal),
            tooltip: {
              callbacks: {
                label: ctx => {
                  const pct = Math.round((ctx.parsed / grandTotal) * 100);
                  const ord = pm.orders[ctx.dataIndex] || 0;
                  return `${ctx.label}: ${fmtPesoWhole(ctx.parsed)} (${pct}%) · ${fmtNum(ord)} orders`;
                },
              },
            },
          },
        },
      });
    }
  }

  const cr = txCharts.courier;
  if (el.txCourierCanvas && cr) {
    if (el.txCourierTitle) el.txCourierTitle.textContent = cr.title;
    if (el.txCourierSubtitle) el.txCourierSubtitle.textContent = cr.subtitle;
    const hasCr = Array.isArray(cr.labels) && cr.labels.length > 0 && cr.orders.some(v => v > 0);
    el.txCourierEmpty.hidden = hasCr;
    el.txCourierCanvas.hidden = !hasCr;
    if (hasCr) {
      txCourierChart = new window.Chart(el.txCourierCanvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels: cr.labels,
          datasets: [
            {
              label: 'Orders',
              data: cr.orders,
              backgroundColor: '#b42857',
              borderRadius: 6,
              maxBarThickness: 26,
            },
            {
              label: 'Delivery Rate (%)',
              data: cr.completionRates,
              backgroundColor: '#e88fac',
              borderRadius: 6,
              maxBarThickness: 26,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { position: 'top', labels: { boxWidth: 11, font: { size: 11 } } },
            tooltip: {
              callbacks: {
                afterBody: items => {
                  const idx = items[0]?.dataIndex ?? 0;
                  return [
                    `Total Shipping: ${fmtPesoWhole(cr.shippingTotals[idx] || 0)}`,
                    `Avg Shipping: ${fmtPesoWhole(cr.avgShipping[idx] || 0)}`,
                  ];
                },
              },
            },
          },
          scales: {
            x: { grid: { display: false }, ticks: { font: { size: 11 } } },
            y: { beginAtZero: true, ticks: { precision: 0, font: { size: 11 } }, grid: { color: '#f4e6ec' } },
          },
        },
      });
    }
  }

  const tr = txCharts.collectionTrend;
  if (el.txTrendCanvas && tr) {
    if (el.txTrendTitle) el.txTrendTitle.textContent = tr.title;
    if (el.txTrendSubtitle) el.txTrendSubtitle.textContent = tr.subtitle;
    const hasTr = Array.isArray(tr.labels) && tr.labels.length > 0 &&
      (tr.booked.some(v => v > 0) || tr.collected.some(v => v > 0));
    el.txTrendEmpty.hidden = hasTr;
    el.txTrendCanvas.hidden = !hasTr;
    if (hasTr) {
      txTrendChart = new window.Chart(el.txTrendCanvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels: tr.labels,
          datasets: [
            {
              type: 'line',
              label: 'Booked Sales (₱)',
              data: tr.booked,
              borderColor: '#b42857',
              backgroundColor: 'rgba(180, 40, 87, 0.12)',
              borderWidth: 2.5,
              tension: 0.3,
              pointRadius: 3.5,
              pointBackgroundColor: '#b42857',
              order: 0,
            },
            {
              type: 'bar',
              label: 'Cash Collected (₱)',
              data: tr.collected,
              backgroundColor: 'rgba(47, 143, 107, 0.55)',
              borderColor: '#2f8f6b',
              borderWidth: 1,
              borderRadius: 6,
              maxBarThickness: 28,
              order: 1,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          interaction: { mode: 'index', intersect: false },
          plugins: {
            legend: { position: 'top', labels: { boxWidth: 12, font: { size: 11 } } },
            tooltip: {
              callbacks: {
                label: ctx => `${ctx.dataset.label}: ${fmtPesoWhole(ctx.parsed.y)}`,
              },
            },
          },
          scales: {
            x: { grid: { display: false }, ticks: { font: { size: 11 } } },
            y: {
              beginAtZero: true,
              grid: { color: '#f4e6ec' },
              ticks: { callback: v => '₱' + Math.round(Number(v)).toLocaleString('en-PH'), font: { size: 11 } },
            },
          },
        },
      });
    }
  }
}

function destroyInventoryCharts() {
  if (invHealthChart) { invHealthChart.destroy(); invHealthChart = null; }
  if (invConsumedChart) { invConsumedChart.destroy(); invConsumedChart = null; }
}

function renderInventoryCharts(invCharts) {
  destroyInventoryCharts();
  if (!invCharts || typeof window.Chart === 'undefined') return;

  const h = invCharts.stockHealth;
  if (el.invHealthCanvas && h) {
    if (el.invHealthTitle) el.invHealthTitle.textContent = h.title;
    if (el.invHealthSubtitle) el.invHealthSubtitle.textContent = h.subtitle;
    const hasH = Array.isArray(h.data) && h.data.some(v => v > 0);
    el.invHealthEmpty.hidden = hasH;
    el.invHealthCanvas.hidden = !hasH;
    if (hasH) {
      const grandTotal = h.data.reduce((a, b) => a + (Number(b) || 0), 0) || 1;
      invHealthChart = new window.Chart(el.invHealthCanvas.getContext('2d'), {
        type: 'pie',
        data: {
          labels: h.labels,
          datasets: [{
            data: h.data,
            backgroundColor: ['#2f8f6b', '#f59e0b', '#dc2626'],
            borderColor: '#ffffff',
            borderWidth: pieBorderWidthFor(h.data),
          }],
        },
        plugins: [pieSlicePercentPlugin],
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: pieLegendWithPct(grandTotal),
            tooltip: {
              callbacks: {
                label: ctx => {
                  const pct = Math.round((ctx.parsed / grandTotal) * 100);
                  return `${ctx.label}: ${fmtNum(ctx.parsed)} items (${pct}%)`;
                },
              },
            },
          },
        },
      });
    }
  }

  const tc = invCharts.topConsumed;
  if (el.invConsumedCanvas && tc) {
    if (el.invConsumedTitle) el.invConsumedTitle.textContent = tc.title;
    if (el.invConsumedSubtitle) el.invConsumedSubtitle.textContent = tc.subtitle;
    const hasTc = Array.isArray(tc.labels) && tc.labels.length > 0 && tc.used.some(v => v > 0);
    el.invConsumedEmpty.hidden = hasTc;
    el.invConsumedCanvas.hidden = !hasTc;
    if (hasTc) {
      invConsumedChart = new window.Chart(el.invConsumedCanvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels: tc.labels,
          datasets: [{
            label: 'Units Used / Sold',
            data: tc.used,
            backgroundColor: tc.groups.map(g => g === 'Raw Materials' ? '#b42857' : '#e88fac'),
            borderRadius: 6,
            maxBarThickness: 22,
          }],
        },
        options: {
          indexAxis: 'y',
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                label: ctx => {
                  const val = tc.values[ctx.dataIndex] || 0;
                  const grp = tc.groups[ctx.dataIndex] || '';
                  return `${grp}: ${fmtNum(ctx.parsed.x)} units (${fmtPesoWhole(val)})`;
                },
              },
            },
          },
          scales: {
            x: { beginAtZero: true, ticks: { precision: 0, font: { size: 11 } }, grid: { color: '#f4e6ec' } },
            y: { grid: { display: false }, ticks: { font: { size: 11 } } },
          },
        },
      });
    }
  }
}

function renderInventoryDeadStock(deadStock) {
  const list = deadStock || [];
  if (el.inventoryDeadstockCount) {
    el.inventoryDeadstockCount.textContent = `${list.length} ${list.length === 1 ? 'item' : 'items'}`;
  }
  if (el.inventoryDeadstockList) {
    if (!list.length) {
      el.inventoryDeadstockList.innerHTML = '<li class="overall-alerts-empty">No dead or slow-moving stock detected over the last 60+ days.</li>';
    } else {
      el.inventoryDeadstockList.innerHTML = list.map(item => `
        <li class="overall-alert-item is-warning">
          <span class="badge badge-warning">${item.daysIdle >= 999 ? 'No sales yet' : `${item.daysIdle}d idle`}</span>
          <div class="overall-alert-main">
            <p class="overall-alert-title">${escapeHtml(item.name)}${item.variation && item.variation !== 'No Color' && item.variation !== 'Default' ? ` (${escapeHtml(item.variation)})` : ''}</p>
            <p class="overall-alert-detail">${escapeHtml(item.stockDisplay)} on hand · ${fmtPesoWhole(item.stockValue)} tied up</p>
          </div>
        </li>
      `).join('');
    }
  }
}

function syncInventoryTableToggle() {
  if (!el.invTableToggle) return;
  const activeType = state.filters.type || 'All';
  el.invTableToggle.querySelectorAll('.pie-chip').forEach(btn => {
    const active = btn.dataset.invType === activeType;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
}

function destroySuppliersCharts() {
  if (supSpendChart) { supSpendChart.destroy(); supSpendChart = null; }
  if (supLeadtimeChart) { supLeadtimeChart.destroy(); supLeadtimeChart = null; }
}

function renderSuppliersCharts(supCharts) {
  destroySuppliersCharts();
  if (!supCharts || typeof window.Chart === 'undefined') return;

  const sp = supCharts.spendPie;
  if (el.supSpendCanvas && sp) {
    if (el.supSpendTitle) el.supSpendTitle.textContent = sp.title;
    if (el.supSpendSubtitle) el.supSpendSubtitle.textContent = sp.subtitle;
    const hasSp = Array.isArray(sp.labels) && sp.labels.length > 0 && sp.data.some(v => v > 0);
    el.supSpendEmpty.hidden = hasSp;
    el.supSpendCanvas.hidden = !hasSp;
    if (hasSp) {
      const palette = ['#b42857', '#d33c6e', '#e88fac', '#2563eb', '#2f8f6b', '#f59e0b', '#7c3aed', '#0891b2'];
      const grandTotal = sp.data.reduce((a, b) => a + (Number(b) || 0), 0) || 1;
      supSpendChart = new window.Chart(el.supSpendCanvas.getContext('2d'), {
        type: 'pie',
        data: {
          labels: sp.labels,
          datasets: [{
            label: 'Procurement Spend (₱)',
            data: sp.data,
            backgroundColor: sp.labels.map((_, i) => palette[i % palette.length]),
            borderColor: '#ffffff',
            borderWidth: pieBorderWidthFor(sp.data),
          }],
        },
        plugins: [pieSlicePercentPlugin],
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: pieLegendWithPct(grandTotal),
            tooltip: {
              callbacks: {
                label: ctx => {
                  const pct = Math.round((ctx.parsed / grandTotal) * 100);
                  return `${ctx.label}: ${fmtPesoWhole(ctx.parsed)} (${pct}%)`;
                },
              },
            },
          },
        },
      });
    }
  }

  const lt = supCharts.leadTimeBar;
  if (el.supLeadtimeCanvas && lt) {
    if (el.supLeadtimeTitle) el.supLeadtimeTitle.textContent = lt.title;
    if (el.supLeadtimeSubtitle) el.supLeadtimeSubtitle.textContent = lt.subtitle;
    const hasLt = Array.isArray(lt.labels) && lt.labels.length > 0 && lt.days.some(v => v > 0);
    el.supLeadtimeEmpty.hidden = hasLt;
    el.supLeadtimeCanvas.hidden = !hasLt;
    if (hasLt) {
      supLeadtimeChart = new window.Chart(el.supLeadtimeCanvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels: lt.labels,
          datasets: [{
            label: 'Lead Time (Days)',
            data: lt.days,
            backgroundColor: lt.days.map(d => d <= 4 ? '#2f8f6b' : d <= 7 ? '#b42857' : '#d97706'),
            borderRadius: 6,
            maxBarThickness: 24,
          }],
        },
        options: {
          indexAxis: 'y',
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                label: ctx => {
                  const terms = lt.terms[ctx.dataIndex] || '—';
                  return `${ctx.parsed.x} days · Terms: ${terms}`;
                },
              },
            },
          },
          scales: {
            x: { beginAtZero: true, ticks: { precision: 0, font: { size: 11 } }, grid: { color: '#f4e6ec' } },
            y: { grid: { display: false }, ticks: { font: { size: 11 } } },
          },
        },
      });
    }
  }
}

function renderSuppliersRestockCard(groups) {
  const list = groups || [];
  if (el.suppliersRestockCount) {
    el.suppliersRestockCount.textContent = `${list.length} ${list.length === 1 ? 'vendor' : 'vendors'}`;
  }
  if (el.suppliersRestockList) {
    if (!list.length) {
      el.suppliersRestockList.innerHTML = '<li class="overall-alerts-empty">All supplier materials are currently above their reorder levels!</li>';
    } else {
      el.suppliersRestockList.innerHTML = list.map(g => {
        const itemsHtml = g.items.slice(0, 5).map(it =>
          `<li><strong>${escapeHtml(it.name)}</strong>${it.variation && it.variation !== 'No Color' ? ` (${escapeHtml(it.variation)})` : ''}: ${it.stock} / ${it.threshold}${it.unit ? ' ' + escapeHtml(it.unit) : ''}</li>`
        ).join('');
        const more = g.items.length > 5 ? `<li><em>+${g.items.length - 5} more low-stock items…</em></li>` : '';
        return `
          <li class="overall-alert-item is-danger">
            <span class="badge badge-danger">${g.items.length} low-stock</span>
            <div class="overall-alert-main">
              <p class="overall-alert-title">${escapeHtml(g.supplierName)}</p>
              <p class="overall-alert-detail">Lead time: ${escapeHtml(g.leadTimeDisplay)} · ${escapeHtml(g.contactInfo)}</p>
              <ul class="restock-group-items">${itemsHtml}${more}</ul>
            </div>
          </li>
        `;
      }).join('');
    }
  }
}

function destroyStaffCharts() {
  if (staffRoleChart) { staffRoleChart.destroy(); staffRoleChart = null; }
  if (staffStatusChart) { staffStatusChart.destroy(); staffStatusChart = null; }
}

function renderStaffCharts(staffCharts) {
  destroyStaffCharts();
  if (!staffCharts || typeof window.Chart === 'undefined') return;

  const br = staffCharts.byRole;
  if (el.staffRoleCanvas && br) {
    if (el.staffRoleTitle) el.staffRoleTitle.textContent = br.title;
    if (el.staffRoleSubtitle) el.staffRoleSubtitle.textContent = br.subtitle;
    const hasBr = Array.isArray(br.labels) && br.labels.length > 0 && br.data.some(v => v > 0);
    el.staffRoleEmpty.hidden = hasBr;
    el.staffRoleCanvas.hidden = !hasBr;
    if (hasBr) {
      const palette = ['#b42857', '#e88fac', '#2563eb', '#2f8f6b', '#f59e0b', '#7c3aed'];
      const grandTotal = br.data.reduce((a, b) => a + (Number(b) || 0), 0) || 1;
      staffRoleChart = new window.Chart(el.staffRoleCanvas.getContext('2d'), {
        type: 'pie',
        data: {
          labels: br.labels,
          datasets: [{
            label: 'Staff Accounts',
            data: br.data,
            backgroundColor: br.labels.map((_, i) => palette[i % palette.length]),
            borderColor: '#ffffff',
            borderWidth: pieBorderWidthFor(br.data),
          }],
        },
        plugins: [pieSlicePercentPlugin],
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: pieLegendWithPct(grandTotal),
            tooltip: {
              callbacks: {
                label: ctx => {
                  const pct = Math.round((ctx.parsed / grandTotal) * 100);
                  return `${ctx.label}: ${fmtNum(ctx.parsed)} (${pct}%)`;
                },
              },
            },
          },
        },
      });
    }
  }

  const bs = staffCharts.byStatus;
  if (el.staffStatusCanvas && bs) {
    if (el.staffStatusTitle) el.staffStatusTitle.textContent = bs.title;
    if (el.staffStatusSubtitle) el.staffStatusSubtitle.textContent = bs.subtitle;
    const hasBs = Array.isArray(bs.data) && bs.data.some(v => v > 0);
    el.staffStatusEmpty.hidden = hasBs;
    el.staffStatusCanvas.hidden = !hasBs;
    if (hasBs) {
      staffStatusChart = new window.Chart(el.staffStatusCanvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels: bs.labels,
          datasets: [{
            label: 'Accounts',
            data: bs.data,
            backgroundColor: ['#2f8f6b', '#dc2626'],
            borderRadius: 6,
            maxBarThickness: 36,
          }],
        },
        options: {
          indexAxis: 'y',
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                label: ctx => {
                  const total = ctx.dataset.data.reduce((a, b) => a + b, 0) || 1;
                  const pct = Math.round((ctx.parsed.x / total) * 100);
                  return `${ctx.label}: ${fmtNum(ctx.parsed.x)} accounts (${pct}%)`;
                },
              },
            },
          },
          scales: {
            x: { beginAtZero: true, ticks: { precision: 0, font: { size: 11 } }, grid: { color: '#f4e6ec' } },
            y: { grid: { display: false }, ticks: { font: { size: 12 } } },
          },
        },
      });
    }
  }
}

function renderCurrentReport() {
  if (!state.dataset) return;
  const cfg = TAB_CONFIG[state.tab] || TAB_CONFIG.overall;
  const period = getActivePeriod();

  const result = cfg.builder(state.dataset, period, state.filters);
  state.currentReport = { cfg, range: period, ...result };

  syncFilterVisibility(cfg, result.filterOptions || {});
  updateHeaderMeta(period, result.rows.length);
  renderKpis(result.kpis);

  const isOverall = state.tab === 'overall';
  const isProducts = state.tab === 'products';
  const isCustomers = state.tab === 'customers';
  const isTransactions = state.tab === 'transactions';
  const isInventory = state.tab === 'inventory';
  const isSuppliers = state.tab === 'suppliers';
  const isStaff = state.tab === 'staff';
  const layoutEl = document.querySelector('.report-layout');
  const workspaceEl = document.querySelector('.report-workspace');
  const hasSecondaryRail = isInventory || isSuppliers;
  if (layoutEl) {
    layoutEl.classList.toggle('is-products', isProducts || isCustomers || isTransactions || isStaff);
    layoutEl.classList.toggle('is-rail-table', hasSecondaryRail);
  }
  if (el.standardTableCard && layoutEl && workspaceEl) {
    // On Inventory & Suppliers (which have a left-rail alert card), place the table directly under the charts;
    // on other tabs, span the table full-width underneath both Filters and Charts.
    if (hasSecondaryRail && el.standardTableCard.parentElement !== workspaceEl) {
      workspaceEl.appendChild(el.standardTableCard);
    } else if (!hasSecondaryRail && el.standardTableCard.parentElement !== layoutEl) {
      layoutEl.appendChild(el.standardTableCard);
    }
  }
  if (el.overallWorkspace) el.overallWorkspace.hidden = !isOverall;
  if (el.overallAlertsCard) el.overallAlertsCard.hidden = !isOverall;
  if (el.productsChartsGrid) el.productsChartsGrid.hidden = !isProducts;
  if (el.customersChartsGrid) el.customersChartsGrid.hidden = !isCustomers;
  if (el.transactionsChartsSection) el.transactionsChartsSection.hidden = !isTransactions;
  if (el.inventoryChartsGrid) el.inventoryChartsGrid.hidden = !isInventory;
  if (el.inventoryDeadstockCard) el.inventoryDeadstockCard.hidden = !isInventory;
  if (el.invTableToggle) el.invTableToggle.hidden = !isInventory;
  if (el.suppliersChartsGrid) el.suppliersChartsGrid.hidden = !isSuppliers;
  if (el.suppliersRestockCard) el.suppliersRestockCard.hidden = !isSuppliers;
  if (el.staffChartsGrid) el.staffChartsGrid.hidden = !isStaff;
  if (el.standardChartCard) el.standardChartCard.hidden = isOverall || isProducts || isCustomers || isTransactions || isInventory || isSuppliers || isStaff;
  if (el.standardTableCard) el.standardTableCard.hidden = isOverall;

  if (isOverall) {
    if (chartInstance) { chartInstance.destroy(); chartInstance = null; }
    if (prodCompChart) { prodCompChart.destroy(); prodCompChart = null; }
    if (prodCatChart) { prodCatChart.destroy(); prodCatChart = null; }
    if (custOvertimeChart) { custOvertimeChart.destroy(); custOvertimeChart = null; }
    if (custLocationsChart) { custLocationsChart.destroy(); custLocationsChart = null; }
    destroyTransactionsCharts();
    destroyInventoryCharts();
    destroySuppliersCharts();
    destroyStaffCharts();
    renderOverallTrendChart(result.trendChart);
    renderOverallPieChart(result.breakdownCharts);
    renderOverallBottomCards(result.topProducts, result.alerts);
  } else if (isProducts) {
    if (chartInstance) { chartInstance.destroy(); chartInstance = null; }
    if (overallTrendChart) { overallTrendChart.destroy(); overallTrendChart = null; }
    if (overallPieChart) { overallPieChart.destroy(); overallPieChart = null; }
    if (custOvertimeChart) { custOvertimeChart.destroy(); custOvertimeChart = null; }
    if (custLocationsChart) { custLocationsChart.destroy(); custLocationsChart = null; }
    destroyTransactionsCharts();
    destroyInventoryCharts();
    destroySuppliersCharts();
    destroyStaffCharts();
    renderProductsCharts(result.productsCharts);
    renderTable(cfg, result.rows);
  } else if (isCustomers) {
    if (chartInstance) { chartInstance.destroy(); chartInstance = null; }
    if (overallTrendChart) { overallTrendChart.destroy(); overallTrendChart = null; }
    if (overallPieChart) { overallPieChart.destroy(); overallPieChart = null; }
    if (prodCompChart) { prodCompChart.destroy(); prodCompChart = null; }
    if (prodCatChart) { prodCatChart.destroy(); prodCatChart = null; }
    destroyTransactionsCharts();
    destroyInventoryCharts();
    destroySuppliersCharts();
    destroyStaffCharts();
    renderCustomersCharts(result.customersCharts);
    renderCustomersEngagement(result.engagementSummary);
    renderTable(cfg, result.rows);
  } else if (isTransactions) {
    if (chartInstance) { chartInstance.destroy(); chartInstance = null; }
    if (overallTrendChart) { overallTrendChart.destroy(); overallTrendChart = null; }
    if (overallPieChart) { overallPieChart.destroy(); overallPieChart = null; }
    if (prodCompChart) { prodCompChart.destroy(); prodCompChart = null; }
    if (prodCatChart) { prodCatChart.destroy(); prodCatChart = null; }
    if (custOvertimeChart) { custOvertimeChart.destroy(); custOvertimeChart = null; }
    if (custLocationsChart) { custLocationsChart.destroy(); custLocationsChart = null; }
    destroyInventoryCharts();
    destroySuppliersCharts();
    destroyStaffCharts();
    renderTransactionsCharts(result.transactionsCharts);
    renderTable(cfg, result.rows);
  } else if (isInventory) {
    if (chartInstance) { chartInstance.destroy(); chartInstance = null; }
    if (overallTrendChart) { overallTrendChart.destroy(); overallTrendChart = null; }
    if (overallPieChart) { overallPieChart.destroy(); overallPieChart = null; }
    if (prodCompChart) { prodCompChart.destroy(); prodCompChart = null; }
    if (prodCatChart) { prodCatChart.destroy(); prodCatChart = null; }
    if (custOvertimeChart) { custOvertimeChart.destroy(); custOvertimeChart = null; }
    if (custLocationsChart) { custLocationsChart.destroy(); custLocationsChart = null; }
    destroyTransactionsCharts();
    destroySuppliersCharts();
    destroyStaffCharts();
    syncInventoryTableToggle();
    renderInventoryCharts(result.inventoryCharts);
    renderInventoryDeadStock(result.deadStock);
    renderTable(cfg, result.rows);
  } else if (isSuppliers) {
    if (chartInstance) { chartInstance.destroy(); chartInstance = null; }
    if (overallTrendChart) { overallTrendChart.destroy(); overallTrendChart = null; }
    if (overallPieChart) { overallPieChart.destroy(); overallPieChart = null; }
    if (prodCompChart) { prodCompChart.destroy(); prodCompChart = null; }
    if (prodCatChart) { prodCatChart.destroy(); prodCatChart = null; }
    if (custOvertimeChart) { custOvertimeChart.destroy(); custOvertimeChart = null; }
    if (custLocationsChart) { custLocationsChart.destroy(); custLocationsChart = null; }
    destroyTransactionsCharts();
    destroyInventoryCharts();
    destroyStaffCharts();
    renderSuppliersCharts(result.suppliersCharts);
    renderSuppliersRestockCard(result.lowStockBySupplier);
    renderTable(cfg, result.rows);
  } else if (isStaff) {
    if (chartInstance) { chartInstance.destroy(); chartInstance = null; }
    if (overallTrendChart) { overallTrendChart.destroy(); overallTrendChart = null; }
    if (overallPieChart) { overallPieChart.destroy(); overallPieChart = null; }
    if (prodCompChart) { prodCompChart.destroy(); prodCompChart = null; }
    if (prodCatChart) { prodCatChart.destroy(); prodCatChart = null; }
    if (custOvertimeChart) { custOvertimeChart.destroy(); custOvertimeChart = null; }
    if (custLocationsChart) { custLocationsChart.destroy(); custLocationsChart = null; }
    destroyTransactionsCharts();
    destroyInventoryCharts();
    destroySuppliersCharts();
    renderStaffCharts(result.staffCharts);
    renderTable(cfg, result.rows);
  } else {
    if (overallTrendChart) { overallTrendChart.destroy(); overallTrendChart = null; }
    if (overallPieChart) { overallPieChart.destroy(); overallPieChart = null; }
    if (prodCompChart) { prodCompChart.destroy(); prodCompChart = null; }
    if (prodCatChart) { prodCatChart.destroy(); prodCatChart = null; }
    if (custOvertimeChart) { custOvertimeChart.destroy(); custOvertimeChart = null; }
    if (custLocationsChart) { custLocationsChart.destroy(); custLocationsChart = null; }
    destroyTransactionsCharts();
    destroyInventoryCharts();
    destroySuppliersCharts();
    destroyStaffCharts();
    renderChart(result.chart);
    renderTable(cfg, result.rows);
  }
}

/* ============================================================================
   Export CSV
   ============================================================================ */
function exportCurrentCsv() {
  if (!state.currentReport) return;
  const { cfg, range, rows } = state.currentReport;
  if (!rows.length) {
    window.alert('There are no rows to export for the current filters.');
    return;
  }

  const csvCell = (val) => {
    const str = String(val ?? '').replace(/\r?\n/g, ' ');
    return /[",]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
  };

  const header = cfg.columns.map(c => csvCell(c.label)).join(',');
  const body = rows.map(row =>
    cfg.columns.map(c => csvCell(row[c.key] ?? '')).join(',')
  );

  const meta = [
    csvCell(`MiniLikha ${cfg.title}`),
    csvCell(`Date Range: ${range.label}`),
    csvCell(`Generated: ${new Date().toLocaleString('en-US')}`),
  ].join(',');

  const csv = [meta, '', header, ...body].join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `minilikha-${state.tab}-report-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/* ============================================================================
   Event Wiring & Initialization
   ============================================================================ */
function syncCalendarView() {
  if (!datePicker || state.filters.from || state.filters.to) return;
  const { year, quarter, month } = state.filters;
  if (!year && !quarter && !month) return;

  const targetYear = year ? Number(year) : datePicker.currentYear || new Date().getFullYear();
  let targetMonth = 0;
  if (month) {
    targetMonth = Number(month) - 1;
  } else if (quarter) {
    targetMonth = (Number(quarter) - 1) * 3;
  } else {
    targetMonth = datePicker.currentMonth ?? 0;
  }
  datePicker.jumpToDate(new Date(targetYear, targetMonth, 1), false);
}

function initPeriodControls() {
  el.filterYear.innerHTML = '<option value="">All Years</option>' +
    TARGET_YEARS.map(y => `<option value="${y}">${y}</option>`).join('');
  el.filterMonth.innerHTML = '<option value="">All Months</option>' +
    MONTHS.map((m, i) => `<option value="${i + 1}">${m}</option>`).join('');

  if (typeof window.flatpickr === 'function' && el.dateRange) {
    datePicker = window.flatpickr(el.dateRange, {
      mode: 'range',
      showMonths: 1,
      dateFormat: 'Y-m-d',
      altInput: true,
      altFormat: 'M j, Y',
      locale: { rangeSeparator: ' – ' },
      onReady(_selectedDates, _dateStr, instance) {
        enableCalendarDragRange(instance);
      },
      onOpen() {
        syncCalendarView();
      },
      onChange(dates) {
        if (dates.length === 1) {
          const single = datePicker.formatDate(dates[0], 'Y-m-d');
          state.filters.from = single;
          state.filters.to = single;
          state.filters.year = '';
          state.filters.quarter = '';
          state.filters.month = '';
          el.filterYear.value = '';
          el.filterQuarter.value = '';
          el.filterMonth.value = '';
        } else if (dates.length === 2) {
          state.filters.from = datePicker.formatDate(dates[0], 'Y-m-d');
          state.filters.to = datePicker.formatDate(dates[1], 'Y-m-d');
          state.filters.year = '';
          state.filters.quarter = '';
          state.filters.month = '';
          el.filterYear.value = '';
          el.filterQuarter.value = '';
          el.filterMonth.value = '';
          if (state.filters.from === state.filters.to && datePicker.altInput) {
            datePicker.altInput.value = datePicker.formatDate(dates[0], 'M j, Y');
          }
        } else {
          state.filters.from = '';
          state.filters.to = '';
        }
        el.dateClear.hidden = !state.filters.from;
        renderCurrentReport();
      },
    });
  }

  el.dateClear.addEventListener('click', () => {
    if (datePicker) datePicker.clear();
    state.filters.from = '';
    state.filters.to = '';
    el.dateClear.hidden = true;
    renderCurrentReport();
  });
}

function onPeriodDropdownChange() {
  state.filters.year = el.filterYear.value;
  state.filters.quarter = el.filterQuarter.value;
  state.filters.month = el.filterMonth.value;

  if ((state.filters.year || state.filters.quarter || state.filters.month) && (state.filters.from || state.filters.to)) {
    if (datePicker) datePicker.clear(false);
    state.filters.from = '';
    state.filters.to = '';
    el.dateClear.hidden = true;
  }
  syncCalendarView();
  renderCurrentReport();
}

function switchTab(tabName) {
  if (!TAB_CONFIG[tabName]) return;
  state.tab = tabName;
  state.filters = {
    ...DEFAULT_FILTERS,
    sortBy: TAB_CONFIG[tabName].defaultSort || 'revenue',
    year: state.filters.year,
    quarter: state.filters.quarter,
    month: state.filters.month,
    from: state.filters.from,
    to: state.filters.to,
  };
  state.expandedTxIds.clear();
  state.expandedProdIds.clear();

  document.querySelectorAll('.report-tab').forEach(btn => {
    const active = btn.dataset.tab === tabName;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  });

  renderCurrentReport();
}

function resetFilters() {
  const defaultSort = TAB_CONFIG[state.tab]?.defaultSort || 'revenue';
  state.filters = { ...DEFAULT_FILTERS, sortBy: defaultSort };
  el.filterYear.value = '';
  el.filterQuarter.value = '';
  el.filterMonth.value = '';
  if (datePicker) datePicker.clear(false);
  el.dateClear.hidden = true;
  el.filterCategory.value = 'All';
  el.filterType.value = 'All';
  el.filterStatusSelect.value = 'All';
  el.filterSupplier.value = 'All';
  el.filterRole.value = 'All';
  if (el.filterSort) el.filterSort.value = defaultSort;
  renderCurrentReport();
}

initPeriodControls();

document.querySelectorAll('.report-tab').forEach(btn => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

el.filterYear.addEventListener('change', onPeriodDropdownChange);
el.filterQuarter.addEventListener('change', onPeriodDropdownChange);
el.filterMonth.addEventListener('change', onPeriodDropdownChange);

el.filterCategory.addEventListener('change', () => {
  state.filters.category = el.filterCategory.value;
  renderCurrentReport();
});
el.filterType.addEventListener('change', () => {
  state.filters.type = el.filterType.value;
  renderCurrentReport();
});
el.filterStatusSelect.addEventListener('change', () => {
  state.filters.status = el.filterStatusSelect.value;
  renderCurrentReport();
});
el.filterSupplier.addEventListener('change', () => {
  state.filters.supplier = el.filterSupplier.value;
  renderCurrentReport();
});
el.filterRole.addEventListener('change', () => {
  state.filters.role = el.filterRole.value;
  renderCurrentReport();
});
if (el.filterSort) {
  el.filterSort.addEventListener('change', () => {
    state.filters.sortBy = el.filterSort.value;
    renderCurrentReport();
  });
}
el.btnResetFilters.addEventListener('click', resetFilters);
el.btnExportCsv.addEventListener('click', exportCurrentCsv);
el.btnPrint.addEventListener('click', () => window.print());
el.btnRetry.addEventListener('click', () => loadReports(true));

// Inventory Dual-View Table Sub-Toggle (All | Raw Materials | Finished Products)
if (el.invTableToggle) {
  el.invTableToggle.addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-inv-type]');
    if (!btn) return;
    state.filters.type = btn.dataset.invType || 'All';
    if (el.filterType) el.filterType.value = state.filters.type;
    renderCurrentReport();
  });
}

// Overall Pie Chart mode toggle (Category / Courier / Payment)
if (el.overallPieToggle) {
  el.overallPieToggle.addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-pie-mode]');
    if (!btn) return;
    state.pieMode = btn.dataset.pieMode;
    el.overallPieToggle.querySelectorAll('.pie-chip').forEach(b => {
      const active = b.dataset.pieMode === state.pieMode;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-pressed', String(active));
    });
    if (state.currentReport?.breakdownCharts) {
      renderOverallPieChart(state.currentReport.breakdownCharts);
    }
  });
}

// Jump from Overall workspace buttons / Needs Attention rail directly to the corresponding sub-tab
[el.overallWorkspace, el.overallAlertsCard].filter(Boolean).forEach(container => {
  container.addEventListener('click', (event) => {
    const target = event.target.closest('[data-jump-tab]');
    if (!target) return;
    const tab = target.dataset.jumpTab;
    if (tab && TAB_CONFIG[tab]) switchTab(tab);
  });
});

// Expand / collapse Transaction Details & Product Variation rows & jump from Overall rows
el.tableBody.addEventListener('click', (event) => {
  const jumpBtn = event.target.closest('button[data-jump-tab]');
  if (jumpBtn && TAB_CONFIG[jumpBtn.dataset.jumpTab]) {
    switchTab(jumpBtn.dataset.jumpTab);
    return;
  }
  const prodRow = event.target.closest('tr.prod-row');
  if (prodRow) {
    const prodId = prodRow.dataset.prodId;
    if (!prodId) return;
    if (state.expandedProdIds.has(prodId)) state.expandedProdIds.delete(prodId);
    else state.expandedProdIds.add(prodId);
    if (state.currentReport) {
      renderTable(state.currentReport.cfg, state.currentReport.rows);
    }
    return;
  }
  const txRow = event.target.closest('tr.tx-row');
  if (!txRow) return;
  const txId = txRow.dataset.txId;
  if (!txId) return;
  if (state.expandedTxIds.has(txId)) state.expandedTxIds.delete(txId);
  else state.expandedTxIds.add(txId);
  if (state.currentReport) {
    renderTable(state.currentReport.cfg, state.currentReport.rows);
  }
});

async function loadReports(force = false) {
  el.errorBanner.hidden = true;
  try {
    if (force) clearReportsCache();
    state.dataset = await fetchAllReportData(force);
    renderCurrentReport();
  } catch (err) {
    console.error('Reports load failed:', err);
    el.errorMessage.textContent = err.message || "Couldn't load report data.";
    el.errorBanner.hidden = false;
  }
}

loadReports();
