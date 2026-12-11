import { supabase } from '../lib/supabaseClient.js';

/* ---------- Configuration ---------- */
const CUSTOMER_TABLE = 'customer_management';
const CUSTOMER_COLUMNS = [
  'customer_id',
  'customer_code',
  'customer_name',
  'customer_address',
  'customer_email',
  'customer_number',
  'total_orders',
  'total_spent',
  'last_order',
  'order_details',
].join(', ');

/* ---------- DOM refs ---------- */
const customerRows = document.getElementById('customer-rows');
const modal = document.getElementById('order-modal');
const modalTitle = document.getElementById('order-modal-title');
const modalCustomerId = document.getElementById('modal-customer-id');
const modalTxCount = document.getElementById('modal-transaction-count');
const orderRows = document.getElementById('order-rows');

let customers = [];
let detailsController = null;

/* ---------- Helpers ---------- */
const peso = value => `₱${Number(value ?? 0).toLocaleString('en-PH')}`;

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString('en-PH', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function mapCustomerRow(row) {
  return {
    id: row.customer_id ?? '',
    code: row.customer_code ?? '',
    name: row.customer_name ?? '',
    address: row.customer_address ?? '',
    email: row.customer_email ?? '',
    contactNumber: row.customer_number ?? '',
    totalOrders: Number(row.total_orders ?? 0),
    totalSpent: Number(row.total_spent ?? 0),
    lastOrder: row.last_order ?? null,
    orderDetails: row.order_details ?? '',
  };
}

function parseOrderDetails(raw) {
  if (!raw) return [];

  let parsed = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return [
        {
          date: '',
          items: [{ product: trimmed, variation: '—', quantity: '', amount: null }],
        },
      ];
    }
  }

  if (Array.isArray(parsed)) {
    return parsed
      .filter(Boolean)
      .map(entry => {
        if (Array.isArray(entry.items)) {
          return {
            id: entry.id ?? '',
            date: entry.date ?? entry.order_date ?? '',
            items: entry.items,
          };
        }
        return {
          id: entry.id ?? '',
          date: entry.date ?? entry.order_date ?? '',
          items: [
            {
              product: entry.product ?? entry.product_name ?? '',
              variation: entry.variation ?? entry.variant ?? '—',
              quantity: entry.quantity ?? entry.qty ?? 0,
              amount: entry.amount ?? entry.total ?? 0,
            },
          ],
        };
      });
  }

  if (typeof parsed === 'object') {
    return parseOrderDetails([parsed]);
  }

  return [];
}

// Builds an element with text set via textContent, so database values are never parsed as HTML.
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function td(className, ...children) {
  const cell = el('td', className);
  children.forEach(child => cell.append(child));
  return cell;
}

function stateRow(tbody, colspan, message, isError = false) {
  const row = el('tr', isError ? 'state-row error' : 'state-row');
  const cell = el('td', '', message);
  cell.colSpan = colspan;
  row.append(cell);
  tbody.replaceChildren(row);
}

/* ---------- Customers table ---------- */
function renderAddress(address) {
  const wrap = document.createDocumentFragment();
  if (!address) {
    wrap.append(el('div', 'address-street', '—'));
    return wrap;
  }

  if (typeof address === 'string') {
    wrap.append(el('div', 'address-street', address));
    return wrap;
  }

  const areaParts = [
    address.barangay ? `Brgy. ${address.barangay}` : '',
    address.city ?? '',
  ].filter(Boolean);
  const regionParts = [address.province ?? '', address.region ?? ''].filter(Boolean);
  const regionLine = [regionParts.join(', '), address.postalCode ?? ''].filter(Boolean).join(' · ');

  if (address.street) wrap.append(el('div', 'address-street', address.street));
  if (areaParts.length) wrap.append(el('div', 'address-area', areaParts.join(', ')));
  if (regionLine) wrap.append(el('div', 'address-region', regionLine));
  return wrap;
}

function renderCustomers() {
  if (customers.length === 0) {
    stateRow(customerRows, 9, 'No customers found');
    return;
  }

  const fragment = document.createDocumentFragment();
  customers.forEach(c => {
    const row = el('tr');

    const emailNode = c.email
      ? Object.assign(el('a', 'email-link', c.email), { href: `mailto:${c.email}` })
      : '—';

    const viewBtn = el('button', 'btn-view', 'View');
    viewBtn.type = 'button';
    viewBtn.dataset.customerId = c.id;

    row.append(
      td('cell-id', c.code || '—'),
      td('cell-name', c.name || '—'),
      td('cell-address', renderAddress(c.address)),
      td('cell-nowrap', emailNode),
      td('cell-nowrap cell-tabular', c.contactNumber || '—'),
      td('text-right cell-num', c.totalOrders ?? 0),
      td('text-right cell-amount', peso(c.totalSpent)),
      td('text-right cell-muted', formatDate(c.lastOrder)),
      td('text-center', viewBtn),
    );
    fragment.append(row);
  });
  customerRows.replaceChildren(fragment);
}

async function loadCustomers() {
  stateRow(customerRows, 9, 'Loading customers…');
  try {
    const { data, error } = await supabase
      .from(CUSTOMER_TABLE)
      .select(CUSTOMER_COLUMNS)
      .order('customer_id', { ascending: true });

    if (error) throw error;

    customers = (data ?? []).map(mapCustomerRow);
    renderCustomers();
  } catch (error) {
    console.error('Failed to load customers from Supabase:', error);
    stateRow(customerRows, 9, 'Customers could not be loaded. Refresh the page to try again.', true);
  }
}

/* ---------- Order details modal ---------- */
function renderOrders(orders) {
  modalTxCount.textContent = orders.length;

  if (orders.length === 0) {
    stateRow(orderRows, 5, 'No transaction details found');
    return;
  }

  const fragment = document.createDocumentFragment();
  orders
    .slice()
    .sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')))
    .forEach(order => {
      (order.items ?? []).forEach(item => {
        const row = el('tr');
        row.append(
          td('cell-date', formatDate(order.date)),
          td('cell-product', item.product ?? '—'),
          td('cell-variation', item.variation ?? '—'),
          td('text-right cell-num', item.quantity === '' || item.quantity == null ? '—' : item.quantity),
          td('text-right cell-amount', item.amount == null ? '—' : peso(item.amount)),
        );
        fragment.append(row);
      });
    });
  orderRows.replaceChildren(fragment);
}

async function openCustomer(customer) {
  // Cancel a previous request if the user opens another customer quickly.
  detailsController?.abort();
  detailsController = new AbortController();

  modalTitle.textContent = `${customer.name} · Order Details`;
  modalCustomerId.textContent = customer.code || customer.id;
  modalTxCount.textContent = '…';
  stateRow(orderRows, 5, 'Loading transactions…');
  modal.showModal();

  try {
    const { data, error } = await supabase
      .from(CUSTOMER_TABLE)
      .select('order_details')
      .eq('customer_id', customer.id)
      .abortSignal(detailsController.signal)
      .maybeSingle();

    if (error) throw error;

    const orders = parseOrderDetails(data?.order_details ?? customer.orderDetails);
    renderOrders(orders);
  } catch (error) {
    if (error.name === 'AbortError' || detailsController.signal.aborted) return;
    console.error('Failed to load customer order details from Supabase:', error);
    modalTxCount.textContent = '—';
    stateRow(orderRows, 5, 'Transactions could not be loaded. Close this window and try again.', true);
  }
}

function closeModal() {
  detailsController?.abort();
  modal.close();
}

/* ---------- Events ---------- */
customerRows.addEventListener('click', event => {
  const btn = event.target.closest('.btn-view');
  if (!btn) return;
  const customer = customers.find(c => String(c.id) === btn.dataset.customerId);
  if (customer) openCustomer(customer);
});

modal.addEventListener('click', event => {
  // Close on the close button or on a click on the backdrop.
  if (event.target.closest('[data-close-modal]') || event.target === modal) closeModal();
});

modal.addEventListener('close', () => detailsController?.abort());

/* ---------- Init ---------- */
loadCustomers();