import {
  MONTHS,
  buildCustomersReport,
  buildInventoryReport,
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
};

const state = {
  tab: 'products', // 'products' | 'customers' | 'transactions' | 'inventory' | 'suppliers' | 'staff'
  filters: { ...DEFAULT_FILTERS },
  dataset: null,
  currentReport: null,
  expandedTxIds: new Set(),
};

let chartInstance = null;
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
  filterType: $('filter-type'),
  labelType: $('label-type'),
  filterStatusSelect: $('filter-status-select'),
  filterSupplier: $('filter-supplier'),
  filterRole: $('filter-role'),
  wrapCategory: $('wrap-category'),
  wrapType: $('wrap-type'),
  wrapStatus: $('wrap-status'),
  wrapSupplier: $('wrap-supplier'),
  wrapRole: $('wrap-role'),
  btnResetFilters: $('btn-reset-filters'),
  kpiGrid: $('kpi-grid'),
  chartTitle: $('chart-title'),
  chartSubtitle: $('chart-subtitle'),
  chartCanvas: $('report-chart'),
  chartEmpty: $('chart-empty'),
  tableTitle: $('table-title'),
  tableCount: $('table-count'),
  tableHead: $('table-head'),
  tableBody: $('table-body'),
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
  if (s === 'active' || s === 'in stock' || s === 'completed' || s === 'confirmed' || s === 'paid' || s === 'delivered') {
    return 'badge-success';
  }
  if (s === 'low stock' || s === 'materials low' || s === 'pending' || s === 'processing' || s === 'order placed') {
    return 'badge-warning';
  }
  if (s === 'out of stock' || s === 'cancelled' || s === 'canceled' || s === 'inactive' || s === 'hidden') {
    return 'badge-danger';
  }
  if (s === 'made to order' || s === 'customized') {
    return 'badge-custom';
  }
  if (s === 'repeat') {
    return 'badge-pink';
  }
  if (s === 'new' || s === 'pre-made' || s === 'pre-made goods') {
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
  products: {
    title: 'Products Report',
    builder: buildProductsReport,
    filters: { category: true, type: 'Product Type', status: true, supplier: false, role: false },
    typeOptions: ['Pre-Made', 'Customized'],
    statusOptions: ['Active', 'Hidden'],
    columns: [
      { key: 'sku', label: 'SKU', cls: 'mono' },
      { key: 'name', label: 'Product' },
      { key: 'productType', label: 'Type', render: r => renderBadge(r.productType) },
      { key: 'category', label: 'Category' },
      { key: 'basePrice', label: 'Base Price', cls: 'num', render: r => fmtPeso(r.basePrice) },
      { key: 'customizationInfo', label: 'Customization / Variations' },
      { key: 'unitsSold', label: 'Units Sold', cls: 'num', render: r => fmtNum(r.unitsSold) },
      { key: 'revenue', label: 'Revenue', cls: 'num', render: r => fmtPeso(r.revenue) },
      { key: 'status', label: 'Status', cls: 'center', render: r => renderBadge(r.status) },
    ],
  },
  customers: {
    title: 'Customers Report',
    builder: buildCustomersReport,
    filters: { category: false, type: 'Customer Type', status: false, supplier: false, role: false },
    typeOptions: ['Repeat', 'New'],
    statusOptions: [],
    columns: [
      { key: 'code', label: 'Code', cls: 'mono' },
      { key: 'name', label: 'Customer Name' },
      { key: 'email', label: 'Email' },
      { key: 'phone', label: 'Contact Number' },
      { key: 'totalOrders', label: 'Total Orders', cls: 'num', render: r => fmtNum(r.totalOrders) },
      { key: 'totalSpend', label: 'Total Spend', cls: 'num', render: r => fmtPeso(r.totalSpend) },
      { key: 'lastOrder', label: 'Last Order', render: r => (r.lastOrder ? formatReadableDate(r.lastOrder) : '—') },
      { key: 'customerType', label: 'Type', cls: 'center', render: r => renderBadge(r.customerType) },
    ],
  },
  transactions: {
    title: 'Transactions Report',
    builder: buildTransactionsReport,
    filters: { category: false, type: 'Order Type', status: true, supplier: false, role: false },
    typeOptions: ['Pre-Made', 'Customized'],
    statusOptions: null, // dynamic from data
    expandable: true,
    columns: [
      { key: 'orderCode', label: 'Order ID', cls: 'mono' },
      { key: 'createdAt', label: 'Date / Time', render: r => fmtDateTime(r.createdAt) },
      { key: 'customerName', label: 'Customer' },
      { key: 'subtotal', label: 'Subtotal', cls: 'num', render: r => fmtPeso(r.subtotal) },
      { key: 'tax', label: 'Tax', cls: 'num', render: r => fmtPeso(r.tax) },
      { key: 'total', label: 'Total', cls: 'num', render: r => `<strong>${fmtPeso(r.total)}</strong>` },
      { key: 'status', label: 'Status', cls: 'center', render: r => renderBadge(r.status) },
      { key: 'handledBy', label: 'Handled By' },
    ],
  },
  inventory: {
    title: 'Inventory Report',
    builder: buildInventoryReport,
    filters: { category: false, type: 'Inventory Section', status: true, supplier: false, role: false },
    typeOptions: ['Pre-Made Goods', 'Customized Goods', 'Raw Materials'],
    statusOptions: ['In Stock', 'Low Stock', 'Out of Stock', 'Made to Order', 'Materials Low'],
    columns: [
      { key: 'sku', label: 'SKU', cls: 'mono' },
      { key: 'name', label: 'Item' },
      { key: 'itemType', label: 'Section', render: r => renderBadge(r.itemType) },
      { key: 'category', label: 'Category' },
      { key: 'variation', label: 'Variation / Color' },
      { key: 'stockDisplay', label: 'Stock', cls: 'num' },
      { key: 'threshold', label: 'Threshold', cls: 'num', render: r => (r.threshold != null ? fmtNum(r.threshold) : '—') },
      { key: 'supplier', label: 'Supplier' },
      { key: 'status', label: 'Status', cls: 'center', render: r => renderBadge(r.status) },
    ],
  },
  suppliers: {
    title: 'Suppliers Report',
    builder: buildSuppliersReport,
    filters: { category: false, type: false, status: true, supplier: true, role: false },
    typeOptions: [],
    statusOptions: ['Active', 'Inactive'],
    columns: [
      { key: 'code', label: 'Code', cls: 'mono' },
      { key: 'name', label: 'Supplier Name' },
      { key: 'contactPerson', label: 'Contact Person' },
      { key: 'contactInfo', label: 'Contact Info' },
      { key: 'materialFocus', label: 'Material Focus' },
      { key: 'suppliedCount', label: 'Supplied Materials', cls: 'num', render: r => fmtNum(r.suppliedCount) },
      { key: 'lowStockCount', label: 'Low-Stock Materials', cls: 'num', render: r => fmtNum(r.lowStockCount) },
      { key: 'leadTime', label: 'Lead Time' },
      { key: 'status', label: 'Status', cls: 'center', render: r => renderBadge(r.status) },
    ],
  },
  staff: {
    title: 'Staff Report',
    builder: buildStaffReport,
    filters: { category: false, type: false, status: true, supplier: false, role: true },
    typeOptions: [],
    statusOptions: ['Active', 'Inactive'],
    columns: [
      { key: 'staffCode', label: 'Staff Code', cls: 'mono' },
      { key: 'fullName', label: 'Full Name' },
      { key: 'position', label: 'Position / Role' },
      { key: 'status', label: 'Status', cls: 'center', render: r => renderBadge(r.status) },
      { key: 'lastActivity', label: 'Last Activity / Login', render: r => fmtDateTime(r.lastActivity) },
      { key: 'actionCount', label: 'Logged Actions', cls: 'num', render: r => fmtNum(r.actionCount) },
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
    f.role !== 'All'
  );
}

function syncFilterVisibility(cfg, filterOptions) {
  el.wrapCategory.hidden = !cfg.filters.category;
  el.wrapType.hidden = !cfg.filters.type;
  el.wrapStatus.hidden = !cfg.filters.status;
  el.wrapSupplier.hidden = !cfg.filters.supplier;
  el.wrapRole.hidden = !cfg.filters.role;

  if (cfg.filters.category) {
    state.filters.category = populateSelect(el.filterCategory, 'All Categories', filterOptions.categories || [], state.filters.category);
  }
  if (cfg.filters.type) {
    el.labelType.textContent = cfg.filters.type;
    state.filters.type = populateSelect(el.filterType, 'All Types', cfg.typeOptions || [], state.filters.type);
  }
  if (cfg.filters.status) {
    const statuses = cfg.statusOptions || filterOptions.statuses || [];
    state.filters.status = populateSelect(el.filterStatusSelect, 'All Statuses', statuses, state.filters.status);
  }
  if (cfg.filters.supplier) {
    state.filters.supplier = populateSelect(el.filterSupplier, 'All Suppliers', filterOptions.suppliers || [], state.filters.supplier);
  }
  if (cfg.filters.role) {
    state.filters.role = populateSelect(el.filterRole, 'All Staff Roles', filterOptions.roles || [], state.filters.role);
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
  el.kpiGrid.innerHTML = kpis.map(k => {
    const formatted = k.format === 'currency'
      ? fmtPeso(k.value)
      : k.format === 'number'
        ? fmtNum(k.value)
        : String(k.value);
    return `
      <article class="card kpi">
        <span class="kpi-label">${escapeHtml(k.label)}</span>
        <span class="kpi-value">${escapeHtml(formatted)}</span>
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
  if (chartSpec.type === 'doughnut') {
    config = {
      type: 'doughnut',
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
        cutout: '62%',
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
    const isExpandable = Boolean(cfg.expandable);
    const isOpen = isExpandable && state.expandedTxIds.has(String(row.id));

    const cells = cfg.columns.map((c, idx) => {
      const content = c.render ? c.render(row) : escapeHtml(row[c.key] ?? '—');
      if (isExpandable && idx === 0) {
        return `<td class="${c.cls || ''}"><button type="button" class="tx-expand-btn" aria-expanded="${isOpen}" aria-label="Toggle details for ${escapeHtml(row.orderCode)}">▸</button>${content}</td>`;
      }
      return `<td class="${c.cls || ''}">${content}</td>`;
    }).join('');

    const mainTr = `<tr class="${isExpandable ? 'tx-row' + (isOpen ? ' is-open' : '') : ''}" ${isExpandable ? `data-tx-id="${escapeHtml(row.id)}"` : ''}>${cells}</tr>`;
    return isOpen ? mainTr + renderTransactionDetailsRow(row, cfg.columns.length) : mainTr;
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

function renderCurrentReport() {
  if (!state.dataset) return;
  const cfg = TAB_CONFIG[state.tab] || TAB_CONFIG.products;
  const period = getActivePeriod();

  const result = cfg.builder(state.dataset, period, state.filters);
  state.currentReport = { cfg, range: period, ...result };

  syncFilterVisibility(cfg, result.filterOptions || {});
  updateHeaderMeta(period, result.rows.length);
  renderKpis(result.kpis);
  renderChart(result.chart);
  renderTable(cfg, result.rows);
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
      onOpen() {
        syncCalendarView();
      },
      onChange(dates) {
        if (dates.length === 1) return; // wait for end date
        if (dates.length === 2) {
          state.filters.from = datePicker.formatDate(dates[0], 'Y-m-d');
          state.filters.to = datePicker.formatDate(dates[1], 'Y-m-d');
          state.filters.year = '';
          state.filters.quarter = '';
          state.filters.month = '';
          el.filterYear.value = '';
          el.filterQuarter.value = '';
          el.filterMonth.value = '';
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
    year: state.filters.year,
    quarter: state.filters.quarter,
    month: state.filters.month,
    from: state.filters.from,
    to: state.filters.to,
  };
  state.expandedTxIds.clear();

  document.querySelectorAll('.report-tab').forEach(btn => {
    const active = btn.dataset.tab === tabName;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  });

  renderCurrentReport();
}

function resetFilters() {
  state.filters = { ...DEFAULT_FILTERS };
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
el.btnResetFilters.addEventListener('click', resetFilters);
el.btnExportCsv.addEventListener('click', exportCurrentCsv);
el.btnPrint.addEventListener('click', () => window.print());
el.btnRetry.addEventListener('click', () => loadReports(true));

// Expand / collapse Transaction Details rows
el.tableBody.addEventListener('click', (event) => {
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
