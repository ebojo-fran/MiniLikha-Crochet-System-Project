import { supabase } from '../lib/supabaseClient.js';

/* ==========================================================
   CONFIG
   ========================================================== */
const TABLES = {
  transactions: 'transactions',
  transactionDetails: 'transaction_details',
  customers: 'customer_management',
  products: 'product_management',
  materialsRequired: 'materials_required',
  rawMaterials: 'raw_materials',
  staff: 'staff_management',
};

const DEFAULT_DELIVERY_STATUSES = [
  'Pending',
  'Preparing',
  'Shipped',
  'Out for Delivery',
  'Delivered',
  'Cancelled',
];

const COLUMNS = [
  { key: 'displayId',       label: 'Tnx Code',         className: 'cell-code col-code' },
  { key: 'date',            label: 'Order Placed',     className: 'col-date',     format: formatDate },
  { key: 'customer',        label: 'Customer Name',    className: 'col-customer' },
  { key: 'deliveryAddress', label: 'Customer Address', className: 'col-address' },
  { key: 'total',           label: 'Total Amount',     className: 'num cell-amount col-amount', format: formatMoney },
  { key: 'paymentMethod',   label: 'Payment Method',   className: 'col-payment' },
  { key: 'assignedDriver',  label: 'Delivery Driver',  className: 'col-driver',   render: renderDriverCell },
  { key: 'deliveryStatus',  label: 'Delivery Status',  className: 'col-status',   render: renderStatusCell },
  { key: 'details',         label: '',                 className: 'center col-action', render: renderViewCell },
];

const MATERIAL_COLUMNS = [
  { key: 'txnCode',        label: 'Txn Code',        className: 'cell-code' },
  { key: 'orderedProduct', label: 'Ordered Product' },
  { key: 'orderQty',       label: 'Order Qty',       className: 'num' },
  { key: 'materialName',   label: 'Material Name' },
  { key: 'qtyRequiredText',label: 'Qty Required',    className: 'num' },
  { key: 'availableStock', label: 'Available Stock', className: 'num' },
  { key: 'stockStatus',    label: 'Stock Status',    className: 'center', render: renderStockStatusCell },
];

/* ==========================================================
   STATE
   ========================================================== */
const state = {
  section: 'transactions', // 'transactions' | 'materials'
  transactions: [],
  materialRequirements: [],
  statuses: [...DEFAULT_DELIVERY_STATUSES],
  productsById: new Map(),
  customersById: new Map(),
  staffById: new Map(),
  deliveryDrivers: [],
  typeFilter: 'All',
  dateFilter: '',
};

let detailsController = null;

const els = {
  typeFilter:         document.getElementById('typeFilter'),
  dateFilter:         document.getElementById('dateFilter'),
  clearDate:          document.getElementById('clearDate'),
  head:               document.getElementById('tableHead'),
  body:               document.getElementById('tableBody'),
  message:            document.getElementById('tableMessage'),
  modal:              document.getElementById('transactionModal'),
  modalTitle:         document.getElementById('modalTitle'),
  modalTxnCode:       document.getElementById('modalTxnCode'),
  modalCustomer:      document.getElementById('modalCustomer'),
  modalDate:          document.getElementById('modalDate'),
  modalStatus:        document.getElementById('modalStatus'),
  modalPaymentMethod: document.getElementById('modalPaymentMethod'),
  modalTotalAmount:   document.getElementById('modalTotalAmount'),
  modalPaymentAmount: document.getElementById('modalPaymentAmount'),
  modalDeliveryDate:  document.getElementById('modalDeliveryDate'),
  modalAddress:       document.getElementById('modalAddress'),
  modalItemCount:     document.getElementById('modalItemCount'),
  modalDetailRows:    document.getElementById('modalDetailRows'),
};

/* ==========================================================
   DATA LOADING (SUPABASE)
   ========================================================== */
function mapTransactionRow(row, customersById, staffById, categoriesByTxId) {
  const txId = row.transaction_id;
  const tnx = typeof row.tnx_code === 'string' ? row.tnx_code.trim() : '';
  const txn = typeof row.txn_code === 'string' ? row.txn_code.trim() : '';
  const code = tnx || txn;
  const customerRecord = customersById.get(row.customer_id);
  const directCustomerName = typeof row.customer_name === 'string' ? row.customer_name.trim() : '';
  const directShippingAddr = typeof row.shipping_address === 'string' ? row.shipping_address.trim() : '';
  const fallbackDeliveryAddr = typeof row.delivery_address === 'string' ? row.delivery_address.trim() : '';
  const driverRecord = row.deliverer_driver_id != null ? staffById.get(row.deliverer_driver_id) : null;
  const assignedDriver = driverRecord?.full_name
    || (row.deliverer_driver_id != null ? `Driver #${row.deliverer_driver_id}` : 'Unassigned');
  const deliveryStatus = (typeof row.delivery_status === 'string' && row.delivery_status.trim())
    ? row.delivery_status.trim()
    : (row.order_status || 'Pending');

  return {
    id: txId,
    txnCode: code,
    displayId: code || `#${txId}`,
    date: row.created_at ?? null,
    customerId: row.customer_id ?? null,
    customer: directCustomerName || customerRecord?.customer_name || (row.customer_id != null ? `Customer #${row.customer_id}` : '—'),
    deliveryAddress: directShippingAddr || fallbackDeliveryAddr || '—',
    total: row.total_amount ?? 0,
    paymentAmount: row.payment_amount ?? 0,
    paymentMethod: row.payment_method || '—',
    driverId: row.deliverer_driver_id ?? null,
    assignedDriver,
    deliveryStatus,
    status: deliveryStatus,
    deliveryDate: row.delivery_date ?? null,
    processedBy: row.processed_by ?? null,
    productTypes: categoriesByTxId.get(txId) ?? [],
  };
}

async function loadData() {
  showMessage('Loading transactions…');
  try {
    const [txRes, detailSummaryRes, customerRes, productRes, bomRes, rawRes, staffRes] = await Promise.all([
      supabase
        .from(TABLES.transactions)
        .select('transaction_id, txn_code, tnx_code, customer_id, customer_name, delivery_address, shipping_address, total_amount, payment_amount, payment_method, order_status, delivery_status, delivery_date, deliverer_driver_id, processed_by, created_at')
        .order('created_at', { ascending: false })
        .order('transaction_id', { ascending: false }),
      supabase
        .from(TABLES.transactionDetails)
        .select('detail_id, transaction_id, product_id, variation_name, quantity'),
      supabase
        .from(TABLES.customers)
        .select('customer_id, customer_name'),
      supabase
        .from(TABLES.products)
        .select('product_id, product_name, product_category, product_sku'),
      supabase
        .from(TABLES.materialsRequired)
        .select('requirement_id, product_id, material_id, material_name, color, quantity_required, unit'),
      supabase
        .from(TABLES.rawMaterials)
        .select('id, material_name, variation_quantity, "re-order_level", material_unit'),
      supabase
        .from(TABLES.staff)
        .select('staff_id, staff_code, full_name, position'),
    ]);

    if (txRes.error) throw txRes.error;

    // Lookup maps (gracefully tolerate empty/missing auxiliary tables)
    state.customersById = new Map(
      (customerRes.data ?? []).map(c => [c.customer_id, c])
    );
    state.productsById = new Map(
      (productRes.data ?? []).map(p => [p.product_id, p])
    );
    state.staffById = new Map(
      (staffRes.data ?? []).map(s => [s.staff_id, s])
    );
    state.deliveryDrivers = (staffRes.data ?? [])
      .filter(s => String(s.position ?? '').trim().toLowerCase() === 'dispatch staff')
      .sort((a, b) => String(a.full_name ?? '').localeCompare(String(b.full_name ?? '')));

    const categoriesByTxId = new Map();
    (detailSummaryRes.data ?? []).forEach(d => {
      const product = state.productsById.get(d.product_id);
      const category = product?.product_category?.trim();
      if (!category) return;
      if (!categoriesByTxId.has(d.transaction_id)) {
        categoriesByTxId.set(d.transaction_id, new Set());
      }
      categoriesByTxId.get(d.transaction_id).add(category);
    });
    for (const [txId, set] of categoriesByTxId.entries()) {
      categoriesByTxId.set(txId, Array.from(set));
    }

    state.transactions = (txRes.data ?? []).map(row =>
      mapTransactionRow(row, state.customersById, state.staffById, categoriesByTxId)
    );

    const txById = new Map(state.transactions.map(t => [t.id, t]));
    const rawById = new Map((rawRes.data ?? []).map(r => [String(r.id), r]));
    const rawByName = new Map(
      (rawRes.data ?? []).map(r => [String(r.material_name ?? '').trim().toLowerCase(), r])
    );
    const bomByProductId = new Map();
    (bomRes.data ?? []).forEach(req => {
      if (!bomByProductId.has(req.product_id)) bomByProductId.set(req.product_id, []);
      bomByProductId.get(req.product_id).push(req);
    });

    const materialRows = [];
    (detailSummaryRes.data ?? []).forEach(detail => {
      const tx = txById.get(detail.transaction_id);
      if (!tx) return;
      const product = state.productsById.get(detail.product_id);
      const productName = product?.product_name || `Product #${detail.product_id}`;
      const variation = String(detail.variation_name ?? '').trim();
      const orderedProduct = variation && variation.toLowerCase() !== 'default'
        ? `${variation} ${productName}`
        : productName;
      const orderQty = Number(detail.quantity) || 0;
      const reqs = bomByProductId.get(detail.product_id) ?? [];

      reqs.forEach(req => {
        const baseline = Number(req.quantity_required) || 0;
        if (baseline <= 0) return;
        const totalRequired = baseline * orderQty;
        const raw =
          rawById.get(String(req.material_id ?? '').trim()) ||
          rawByName.get(String(req.material_name ?? '').trim().toLowerCase());
        const unit = String(req.unit || raw?.material_unit || '').trim();
        const unitLabel = unit ? ` ${unit}${totalRequired === 1 ? '' : unit.endsWith('s') ? '' : 's'}` : '';
        const availableStock = raw ? Number(raw.variation_quantity) || 0 : 0;
        const reorderLevel = raw ? Number(raw['re-order_level']) || 0 : 0;
        const stockStatus = availableStock <= 0
          ? 'Out of Stock'
          : availableStock <= reorderLevel
            ? 'Low Stock'
            : 'In Stock';
        const colorSuffix = req.color && String(req.color).trim() ? ` (${req.color.trim()})` : '';

        materialRows.push({
          txnCode: tx.displayId,
          date: tx.date,
          productCategory: product?.product_category?.trim() || '',
          orderedProduct,
          orderQty,
          materialName: `${req.material_name || raw?.material_name || 'Material'}${colorSuffix}`,
          qtyRequiredText: `${totalRequired}${unitLabel}`,
          availableStock,
          stockStatus,
        });
      });
    });
    state.materialRequirements = materialRows;

    const statusSet = new Set(DEFAULT_DELIVERY_STATUSES);
    state.transactions.forEach(tx => {
      if (tx.deliveryStatus) statusSet.add(tx.deliveryStatus);
    });
    state.statuses = Array.from(statusSet);

    const productCategories = Array.from(
      new Set(
        (productRes.data ?? [])
          .map(p => p.product_category?.trim())
          .filter(Boolean)
      )
    ).sort((a, b) => a.localeCompare(b));
    populateTypeOptions(productCategories);

    render();
  } catch (err) {
    console.error('Failed to load transactions from Supabase:', err);
    showMessage('Couldn’t load transactions. Check the database connection and refresh.', true);
  }
}

async function updateStatus(id, status, selectEl) {
  const tx = state.transactions.find(t => String(t.id) === String(id));
  if (!tx) return;
  const previous = tx.deliveryStatus;

  tx.deliveryStatus = status; // optimistic update
  tx.status = status;
  selectEl.disabled = true;
  try {
    const { error } = await supabase
      .from(TABLES.transactions)
      .update({ delivery_status: status })
      .eq('transaction_id', tx.id);

    if (error) throw error;
  } catch (err) {
    console.error('Failed to update delivery status:', err);
    tx.deliveryStatus = previous; // roll back
    tx.status = previous;
    selectEl.value = previous;
    alert('Delivery status wasn’t saved. Try again.');
  } finally {
    selectEl.disabled = false;
  }
}

/* ==========================================================
   FILTERING
   ========================================================== */
function toDateInputValue(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value).slice(0, 10);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getFiltered() {
  if (state.section === 'materials') {
    return state.materialRequirements.filter(m => {
      const matchType = state.typeFilter === 'All' || m.productCategory === state.typeFilter;
      const matchDate =
        !state.dateFilter ||
        toDateInputValue(m.date) === state.dateFilter ||
        String(m.date ?? '').slice(0, 10) === state.dateFilter;
      return matchType && matchDate;
    });
  }
  return state.transactions.filter(t => {
    const matchType =
      state.typeFilter === 'All' || t.productTypes.includes(state.typeFilter);
    const matchDate =
      !state.dateFilter ||
      toDateInputValue(t.date) === state.dateFilter ||
      String(t.date ?? '').slice(0, 10) === state.dateFilter;
    return matchType && matchDate;
  });
}

/* ==========================================================
   RENDERING
   ========================================================== */
function populateTypeOptions(types) {
  const current = state.typeFilter;
  const frag = document.createDocumentFragment();

  const allOpt = document.createElement('option');
  allOpt.value = 'All';
  allOpt.textContent = 'All Product Types';
  frag.appendChild(allOpt);

  types.forEach(type => {
    const opt = document.createElement('option');
    opt.value = type;
    opt.textContent = type;
    frag.appendChild(opt);
  });

  els.typeFilter.replaceChildren(frag);
  els.typeFilter.value = types.includes(current) ? current : 'All';
  state.typeFilter = els.typeFilter.value;
}

function getActiveColumns() {
  return state.section === 'materials' ? MATERIAL_COLUMNS : COLUMNS;
}

function renderTabs() {
  document.querySelectorAll('.tab').forEach(tab => {
    const active = tab.dataset.section === state.section;
    tab.classList.toggle('is-active', active);
    tab.setAttribute('aria-selected', String(active));
  });
}

function renderHead() {
  const tr = document.createElement('tr');
  getActiveColumns().forEach(col => {
    const th = document.createElement('th');
    th.textContent = col.label;
    if (col.className) th.className = col.className;
    tr.appendChild(th);
  });
  els.head.replaceChildren(tr);
}

function renderBody() {
  const cols = getActiveColumns();
  const rows = getFiltered();
  const frag = document.createDocumentFragment();

  rows.forEach(item => {
    const tr = document.createElement('tr');
    cols.forEach(col => {
      const td = document.createElement('td');
      if (col.className) td.className = col.className;
      if (col.render) {
        td.appendChild(col.render(item));
      } else {
        const value = item[col.key];
        td.textContent = col.format ? col.format(value) : (value ?? '—');
      }
      tr.appendChild(td);
    });
    frag.appendChild(tr);
  });

  els.body.replaceChildren(frag);

  const sourceList = state.section === 'materials' ? state.materialRequirements : state.transactions;
  if (sourceList.length === 0) {
    showMessage(state.section === 'materials' ? 'No required materials for current orders.' : 'No transactions yet.');
  } else if (rows.length === 0) {
    showMessage('No records match these filters.');
  } else {
    hideMessage();
  }
}

function renderStockStatusCell(item) {
  const span = document.createElement('span');
  const key = item.stockStatus === 'In Stock' ? 'in' : item.stockStatus === 'Low Stock' ? 'low' : 'out';
  span.className = `badge badge-${key}`;
  span.textContent = item.stockStatus;
  return span;
}

async function updateDriver(id, driverIdRaw, selectEl) {
  const tx = state.transactions.find(t => String(t.id) === String(id));
  if (!tx) return;
  const previousId = tx.driverId;
  const previousName = tx.assignedDriver;
  const nextId = driverIdRaw === '' ? null : Number(driverIdRaw);
  const driverRecord = nextId != null ? state.staffById.get(nextId) : null;

  tx.driverId = nextId;
  tx.assignedDriver = driverRecord?.full_name || (nextId != null ? `Driver #${nextId}` : 'Unassigned');
  selectEl.disabled = true;
  try {
    const { error } = await supabase
      .from(TABLES.transactions)
      .update({ deliverer_driver_id: nextId })
      .eq('transaction_id', tx.id);

    if (error) throw error;
  } catch (err) {
    console.error('Failed to update delivery driver:', err);
    tx.driverId = previousId;
    tx.assignedDriver = previousName;
    selectEl.value = previousId != null ? String(previousId) : '';
    alert('Delivery driver wasn’t saved. Try again.');
  } finally {
    selectEl.disabled = false;
  }
}

function renderDriverCell(tx) {
  const select = document.createElement('select');
  select.className = 'input driver-select';
  select.setAttribute('aria-label', `Delivery driver for order ${tx.displayId}`);

  const unassignedOpt = document.createElement('option');
  unassignedOpt.value = '';
  unassignedOpt.textContent = 'Unassigned';
  select.appendChild(unassignedOpt);

  const driverOptions = [...state.deliveryDrivers];
  if (tx.driverId != null && !driverOptions.some(d => String(d.staff_id) === String(tx.driverId))) {
    const existing = state.staffById.get(tx.driverId);
    driverOptions.unshift({
      staff_id: tx.driverId,
      full_name: existing?.full_name || `Driver #${tx.driverId}`,
    });
  }

  driverOptions.forEach(driver => {
    const opt = document.createElement('option');
    opt.value = String(driver.staff_id);
    opt.textContent = driver.full_name || driver.staff_code || `Staff #${driver.staff_id}`;
    select.appendChild(opt);
  });

  select.value = tx.driverId != null ? String(tx.driverId) : '';
  select.addEventListener('change', e => updateDriver(tx.id, e.target.value, select));
  return select;
}

function renderStatusCell(tx) {
  const select = document.createElement('select');
  select.className = 'input status-select';
  select.setAttribute('aria-label', `Delivery status for order ${tx.displayId}`);

  const current = tx.deliveryStatus || 'Pending';
  const options = state.statuses.includes(current)
    ? state.statuses
    : [current, ...state.statuses];

  options.forEach(status => {
    const opt = document.createElement('option');
    opt.value = status;
    opt.textContent = status;
    select.appendChild(opt);
  });
  select.value = current;
  select.addEventListener('change', e => updateStatus(tx.id, e.target.value, select));
  return select;
}

function renderViewCell(tx) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn-view';
  btn.textContent = 'View';
  btn.dataset.transactionId = String(tx.id);
  return btn;
}

function render() {
  els.clearDate.hidden = !state.dateFilter;
  renderTabs();
  renderHead();
  renderBody();
}

function showMessage(text, isError = false) {
  els.message.textContent = text;
  els.message.classList.toggle('error', isError);
  els.message.hidden = false;
}

function hideMessage() {
  els.message.hidden = true;
}

/* ==========================================================
   TRANSACTION DETAILS MODAL
   ========================================================== */
function setDetailStateRow(message, isError = false) {
  const tr = document.createElement('tr');
  tr.className = isError ? 'state-row error' : 'state-row';
  const td = document.createElement('td');
  td.colSpan = 6;
  td.textContent = message;
  tr.appendChild(td);
  els.modalDetailRows.replaceChildren(tr);
}

function formatCustomDetails(options, notes) {
  const parts = [];
  if (options && typeof options === 'object' && !Array.isArray(options)) {
    const entries = Object.entries(options).filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '');
    if (entries.length > 0) {
      parts.push(entries.map(([k, v]) => `${k}: ${v}`).join(', '));
    }
  } else if (Array.isArray(options) && options.length > 0) {
    parts.push(options.join(', '));
  } else if (typeof options === 'string' && options.trim()) {
    parts.push(options.trim());
  }

  if (notes && String(notes).trim()) {
    parts.push(String(notes).trim());
  }

  return parts.length > 0 ? parts.join(' · ') : '—';
}

function renderTransactionDetails(details) {
  const count = details.length;
  els.modalItemCount.textContent = `${count} ${count === 1 ? 'item' : 'items'}`;

  if (count === 0) {
    setDetailStateRow('No transaction details found.');
    return;
  }

  const frag = document.createDocumentFragment();
  details.forEach(item => {
    const product = state.productsById.get(item.product_id);
    const productName = product?.product_name || (item.product_id != null ? `Product #${item.product_id}` : '—');
    const qty = Number(item.quantity ?? 0);
    const unitPrice = Number(item.unit_price ?? 0);
    const subtotal = qty * unitPrice;

    const tr = document.createElement('tr');

    const productTd = document.createElement('td');
    productTd.className = 'detail-product';
    productTd.textContent = productName;

    const variationTd = document.createElement('td');
    variationTd.textContent = item.variation_name || '—';

    const qtyTd = document.createElement('td');
    qtyTd.className = 'num';
    qtyTd.textContent = String(qty);

    const priceTd = document.createElement('td');
    priceTd.className = 'num';
    priceTd.textContent = formatMoney(unitPrice);

    const subtotalTd = document.createElement('td');
    subtotalTd.className = 'num cell-amount';
    subtotalTd.textContent = formatMoney(subtotal);

    const notesTd = document.createElement('td');
    notesTd.className = 'detail-notes';
    notesTd.textContent = formatCustomDetails(item.custom_options, item.custom_notes);

    tr.append(productTd, variationTd, qtyTd, priceTd, subtotalTd, notesTd);
    frag.appendChild(tr);
  });

  els.modalDetailRows.replaceChildren(frag);
}

async function openTransactionModal(tx) {
  detailsController?.abort();
  detailsController = new AbortController();

  els.modalTitle.textContent = `Transaction Details · ${tx.displayId}`;
  els.modalTxnCode.textContent = tx.txnCode ? `${tx.txnCode} (ID #${tx.id})` : `#${tx.id}`;
  els.modalCustomer.textContent = tx.customer;
  els.modalDate.textContent = formatDateTime(tx.date);
  els.modalStatus.textContent = tx.status;
  els.modalPaymentMethod.textContent = tx.paymentMethod;
  els.modalTotalAmount.textContent = formatMoney(tx.total);
  els.modalPaymentAmount.textContent = formatMoney(tx.paymentAmount);
  els.modalDeliveryDate.textContent = tx.deliveryDate ? formatDate(tx.deliveryDate) : '—';
  els.modalAddress.textContent = tx.deliveryAddress || '—';
  els.modalItemCount.textContent = 'Loading…';

  setDetailStateRow('Loading transaction details…');
  els.modal.showModal();

  try {
    const { data, error } = await supabase
      .from(TABLES.transactionDetails)
      .select('detail_id, transaction_id, product_id, variation_name, quantity, unit_price, custom_options, custom_notes')
      .eq('transaction_id', tx.id)
      .order('detail_id', { ascending: true })
      .abortSignal(detailsController.signal);

    if (error) throw error;

    renderTransactionDetails(data ?? []);
  } catch (err) {
    if (err.name === 'AbortError' || detailsController.signal.aborted) return;
    console.error('Failed to load transaction details from Supabase:', err);
    els.modalItemCount.textContent = '—';
    setDetailStateRow('Transaction details could not be loaded. Close this window and try again.', true);
  }
}

function closeModal() {
  detailsController?.abort();
  els.modal.close();
}

/* ==========================================================
   FORMATTERS
   ========================================================== */
function formatDate(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString('en-PH', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatDateTime(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString('en-PH', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatMoney(value) {
  if (value == null || value === '') return '—';
  const n = Number(value);
  if (Number.isNaN(n)) return String(value);
  return `₱${n.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/* ==========================================================
   EVENTS + INIT
   ========================================================== */
document.querySelectorAll('.tab').forEach(tab => {
  tab.addEventListener('click', () => {
    state.section = tab.dataset.section;
    render();
  });
});

els.typeFilter.addEventListener('change', e => {
  state.typeFilter = e.target.value;
  render();
});

els.dateFilter.addEventListener('change', e => {
  state.dateFilter = e.target.value;
  render();
});

els.clearDate.addEventListener('click', () => {
  state.dateFilter = '';
  els.dateFilter.value = '';
  render();
});

els.body.addEventListener('click', e => {
  const btn = e.target.closest('.btn-view');
  if (!btn) return;
  const tx = state.transactions.find(t => String(t.id) === btn.dataset.transactionId);
  if (tx) openTransactionModal(tx);
});

els.modal.addEventListener('click', e => {
  if (e.target.closest('[data-close-modal]') || e.target === els.modal) closeModal();
});

els.modal.addEventListener('close', () => detailsController?.abort());

renderHead();
loadData();
