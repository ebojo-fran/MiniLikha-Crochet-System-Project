import { supabase } from '../lib/supabaseClient.js';

/* ==========================================================
   CONFIG
   ========================================================== */
const TABLES = {
  transactions: 'transactions',
  transactionDetails: 'transaction_details',
  shipmentUpdates: 'shipment_updates',
  customers: 'customer_management',
  products: 'product_management',
  materialsRequired: 'materials_required',
  rawMaterials: 'raw_materials',
  staff: 'staff_management',
};

const DEFAULT_DELIVERY_STATUSES = [
  'Order Placed',
  'Processing',
  'Shipped',
  'Delivered',
  'Cancelled',
];

const STATUS_PILL_OPTIONS = ['All', 'Order Placed', 'Processing', 'Shipped', 'Delivered', 'Cancelled'];
const DELAYED_SHIPMENT_DAYS = 5;

const COLUMNS = [
  { key: 'displayId',       label: 'Tnx Code',         className: 'cell-code col-code' },
  { key: 'date',            label: 'Order Placed',     className: 'col-date',     format: formatDate },
  { key: 'customer',        label: 'Customer Name',    className: 'col-customer' },
  { key: 'deliveryAddress', label: 'Customer Address', className: 'col-address' },
  { key: 'total',           label: 'Total Amount',     className: 'num cell-amount col-amount', format: formatMoney },
  { key: 'paymentMethod',   label: 'Payment Method',   className: 'col-payment' },
  { key: 'courierName',     label: 'Courier',          className: 'col-courier',  render: renderCourierCell },
  { key: 'deliveryStatus',  label: 'Delivery Status',  className: 'col-status',   render: renderStatusCell },
  { key: 'details',         label: '',                 className: 'center col-action', render: renderViewCell },
];

const MATERIAL_COLUMNS = [
  { key: 'txnCode',           label: 'Txn Code',        className: 'cell-code' },
  { key: 'orderedProduct',    label: 'Ordered Product' },
  { key: 'materialName',      label: 'Material' },
  { key: 'materialVariation', label: 'Variations' },
  { key: 'orderQty',          label: 'Qty',             className: 'num' },
  { key: 'qtyRequiredText',   label: 'Qty Required',    className: 'num' },
  { key: 'availableStock',    label: 'Available Stock', className: 'num' },
  { key: 'stockStatus',       label: 'Stock Status',    className: 'center', render: renderStockStatusCell },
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
  statusFilter: 'All',
  dateFilter: '',
};

let detailsController = null;

const els = {
  typeFilter:         document.getElementById('typeFilter'),
  dateFilter:         document.getElementById('dateFilter'),
  clearDate:          document.getElementById('clearDate'),
  statusPills:        document.getElementById('statusPills'),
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
  modalCourier:       document.getElementById('modalCourier'),
  modalTracking:      document.getElementById('modalTracking'),
  modalSubtotal:      document.getElementById('modalSubtotal'),
  modalVat:           document.getElementById('modalVat'),
  modalShipping:      document.getElementById('modalShipping'),
  modalDiscountRow:   document.getElementById('modalDiscountRow'),
  modalDiscount:      document.getElementById('modalDiscount'),
  modalTotalAmount:   document.getElementById('modalTotalAmount'),
  modalPaymentAmount: document.getElementById('modalPaymentAmount'),
  modalDeliveryDate:  document.getElementById('modalDeliveryDate'),
  modalAddress:       document.getElementById('modalAddress'),
  modalItemCount:     document.getElementById('modalItemCount'),
  modalDetailRows:    document.getElementById('modalDetailRows'),
  modalTrackMeta:     document.getElementById('modalTrackMeta'),
  modalTrackActions:  document.getElementById('modalTrackActions'),
  modalTrackBanner:   document.getElementById('modalTrackBanner'),
  modalTrackTimeline: document.getElementById('modalTrackTimeline'),
};

/* ==========================================================
   DATA LOADING (SUPABASE)
   ========================================================== */
function parseAddressMeta(rawAddress) {
  const str = typeof rawAddress === 'string' ? rawAddress.trim() : '';
  if (!str) return { address: '', courier: '', tracking: '' };
  const parts = str.split('|').map(p => p.trim()).filter(Boolean);
  const addressParts = [];
  let courier = '';
  let tracking = '';

  parts.forEach(part => {
    const courierMatch = part.match(/^courier\s*:\s*(.+)$/i);
    if (courierMatch) {
      courier = courierMatch[1].replace(/\s*\([^)]*\)\s*$/i, '').trim();
      return;
    }
    const trackingMatch = part.match(/^tracking(?:\s*(?:no\.?|number|#))?\s*:\s*(.+)$/i);
    if (trackingMatch) {
      tracking = trackingMatch[1].trim();
      return;
    }
    addressParts.push(part);
  });

  return {
    address: addressParts.join(', '),
    courier,
    tracking,
  };
}

function generateWaybill(courierName, txId, createdAt) {
  const c = String(courierName || '').toLowerCase();
  let prefix = 'MLW';
  if (c.includes('j&t') || c.includes('jt')) prefix = 'JT';
  else if (c.includes('spx') || c.includes('shopee')) prefix = 'SPXPH';
  else if (c.includes('lbc')) prefix = 'LBC';
  else if (c.includes('flash')) prefix = 'FE';

  const d = createdAt ? new Date(createdAt) : new Date();
  const safeDate = Number.isNaN(d.getTime()) ? new Date() : d;
  const yy = String(safeDate.getFullYear()).slice(-2);
  const mm = String(safeDate.getMonth() + 1).padStart(2, '0');
  const dd = String(safeDate.getDate()).padStart(2, '0');
  const numPart = String(Number(txId) || 0).padStart(4, '0').slice(-4);
  return `${prefix}${yy}${mm}${dd}${numPart}`;
}

function normalizeDeliveryStatus(raw) {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!s || s.toLowerCase() === 'pending') return 'Order Placed';
  return s;
}

function syncMissingCourierFields(rows) {
  const updates = [];
  rows.forEach(row => {
    const rawAddr = (typeof row.delivery_address === 'string' && row.delivery_address.trim())
      || (typeof row.shipping_address === 'string' && row.shipping_address.trim())
      || '';
    const parsed = rawAddr.includes('|') ? parseAddressMeta(rawAddr) : { address: rawAddr, courier: '', tracking: '' };
    const dbCourier = typeof row.courier_name === 'string' ? row.courier_name.trim() : '';
    const dbTracking = typeof row.tracking_number === 'string' ? row.tracking_number.trim() : '';
    const resolvedCourier = dbCourier || parsed.courier || 'J&T Express';
    const resolvedTracking = dbTracking || parsed.tracking || generateWaybill(resolvedCourier, row.transaction_id, row.created_at);

    const patch = {};
    if (!dbCourier) patch.courier_name = resolvedCourier;
    if (!dbTracking) patch.tracking_number = resolvedTracking;
    if (rawAddr.includes('|') && parsed.address && parsed.address !== rawAddr && (parsed.courier || parsed.tracking)) {
      patch.delivery_address = parsed.address;
    }
    if (String(row.order_status || '').trim().toLowerCase() === 'pending') {
      patch.order_status = 'Order Placed';
    }
    if (Object.keys(patch).length > 0) {
      updates.push({ id: row.transaction_id, patch });
    }
  });

  if (!updates.length) return;
  Promise.all(
    updates.map(({ id, patch }) =>
      supabase.from(TABLES.transactions).update(patch).eq('transaction_id', id)
    )
  ).catch(err => console.warn('Could not sync courier/tracking fields:', err));
}

function mapTransactionRow(row, customersById, staffById, categoriesByTxId) {
  const txId = row.transaction_id;
  const tnx = typeof row.tnx_code === 'string' ? row.tnx_code.trim() : '';
  const txn = typeof row.txn_code === 'string' ? row.txn_code.trim() : '';
  const code = tnx || txn;
  const customerRecord = customersById.get(row.customer_id);
  const directCustomerName = typeof row.customer_name === 'string' ? row.customer_name.trim() : '';
  const directShippingAddr = typeof row.shipping_address === 'string' ? row.shipping_address.trim() : '';
  const fallbackDeliveryAddr = typeof row.delivery_address === 'string' ? row.delivery_address.trim() : '';
  const parsedAddr = parseAddressMeta(directShippingAddr || fallbackDeliveryAddr);
  const rawDriverId = row.deliverer_driver_id ?? row.processed_by ?? null;
  const driverRecord = rawDriverId != null ? staffById.get(rawDriverId) : null;
  const assignedDriver = driverRecord?.full_name
    || (rawDriverId != null ? `Driver #${rawDriverId}` : 'Unassigned');
  const deliveryStatus = normalizeDeliveryStatus(
    (typeof row.delivery_status === 'string' && row.delivery_status.trim())
      ? row.delivery_status.trim()
      : row.order_status
  );
  const dbCourier = typeof row.courier_name === 'string' ? row.courier_name.trim() : '';
  const dbTracking = typeof row.tracking_number === 'string' ? row.tracking_number.trim() : '';
  const courierName = dbCourier || parsedAddr.courier || 'J&T Express';
  const trackingNumber = dbTracking || parsedAddr.tracking || generateWaybill(courierName, txId, row.created_at);

  return {
    id: txId,
    txnCode: code,
    displayId: code || `#${txId}`,
    date: row.created_at ?? null,
    customerId: row.customer_id ?? null,
    customer: directCustomerName || customerRecord?.customer_name || (row.customer_id != null ? `Customer #${row.customer_id}` : '—'),
    deliveryAddress: parsedAddr.address || '—',
    subtotal: Number(row.subtotal ?? 0),
    vatAmount: Number(row.vat_amount ?? 0),
    shippingFee: Number(row.shipping_fee ?? 0),
    discountAmount: Number(row.discount_amount ?? 0),
    total: row.total_amount ?? 0,
    paymentAmount: row.payment_amount ?? 0,
    paymentMethod: row.payment_method || '—',
    courierName,
    trackingNumber,
    shippedAt: row.shipped_at ?? row.delivery_date ?? row.created_at ?? null,
    driverId: rawDriverId,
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
        .select('*')
        .order('created_at', { ascending: false })
        .order('transaction_id', { ascending: false }),
      supabase
        .from(TABLES.transactionDetails)
        .select('detail_id, transaction_id, product_id, variation_name, quantity, custom_options, custom_notes')
        .order('detail_id', { ascending: false }),
      supabase
        .from(TABLES.customers)
        .select('customer_id, customer_name'),
      supabase
        .from(TABLES.products)
        .select('product_id, product_name, product_category, product_sku, customizable'),
      supabase
        .from(TABLES.materialsRequired)
        .select('requirement_id, product_id, material_id, material_name, color, quantity_required, unit')
        .order('requirement_id', { ascending: true }),
      supabase
        .from(TABLES.rawMaterials)
        .select('id, material_name, variation_quantity, "re-order_level", material_unit'),
      supabase
        .from(TABLES.staff)
        .select('staff_id, staff_code, full_name, position'),
    ]);

    if (txRes.error) throw txRes.error;

    // Auto-persist courier_name, tracking_number, and cleaned delivery_address for new storefront orders
    syncMissingCourierFields(txRes.data ?? []);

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

    const parseReqColorTag = (rawColor) => {
      const str = String(rawColor ?? '').trim();
      const m = str.match(/^\[([^\]]+)\]\s*(.*)$/);
      if (m) {
        return { varTag: m[1].trim(), color: m[2].trim() };
      }
      return { varTag: '', color: str };
    };

    const materialRows = [];
    (detailSummaryRes.data ?? []).forEach(detail => {
      const tx = txById.get(detail.transaction_id);
      if (!tx) return;
      const stLower = String(tx.deliveryStatus || '').toLowerCase();
      if (stLower === 'cancelled' || stLower === 'canceled' || stLower === 'void') return;

      const product = state.productsById.get(detail.product_id);
      const productName = product?.product_name || `Product #${detail.product_id}`;
      const variation = String(detail.variation_name ?? '').trim();
      const varLower = variation.toLowerCase();
      const orderedProduct = variation && varLower !== 'default'
        ? `${variation} ${productName}`
        : productName;
      const orderQty = Number(detail.quantity) || 0;
      const allReqs = bomByProductId.get(detail.product_id) ?? [];
      if (!allReqs.length || orderQty <= 0) return;

      // Filter materials_required to match the ordered variation / custom options cleanly
      const parsedReqs = allReqs.map(req => ({ req, ...parseReqColorTag(req.color) }));
      const hasVarTags = parsedReqs.some(p => p.varTag);

      // Extract chosen yarn type and colors from custom_options / custom_notes
      const customEntries = detail.custom_options && typeof detail.custom_options === 'object'
        ? Object.entries(detail.custom_options)
        : [];
      const customText = [
        ...customEntries.map(([k, v]) => `${k} ${v}`),
        String(detail.custom_notes || ''),
      ].join(' ').toLowerCase();

      const chosenYarnEntry = customEntries.find(([k]) => /yarn/i.test(String(k)));
      const chosenYarnText = chosenYarnEntry
        ? String(chosenYarnEntry[1] || '').trim().toLowerCase()
        : '';

      const isYarnMaterial = (name) => /yarn/i.test(String(name || ''));

      let matchedReqs;
      if (product?.customizable) {
        // For customizable products: ONLY record the chosen yarn type + chosen colors + shared non-yarn materials
        const byMatName = new Map();
        parsedReqs.forEach(p => {
          const matName = String(p.req.material_name || p.req.material_id || '').trim();
          const key = matName.toLowerCase();
          if (!byMatName.has(key)) byMatName.set(key, { matName, items: [] });
          byMatName.get(key).items.push(p);
        });

        // Separate yarn groups from non-yarn groups
        const yarnGroups = [];
        const otherGroups = [];
        for (const grp of byMatName.values()) {
          if (isYarnMaterial(grp.matName)) yarnGroups.push(grp);
          else otherGroups.push(grp);
        }

        // Pick ONLY the chosen yarn type (never all yarn types)
        let selectedYarnGroups = [];
        if (yarnGroups.length > 0) {
          const exactYarn = yarnGroups.filter(g => {
            const gLower = g.matName.toLowerCase();
            const shortYarn = gLower.replace(/\s*yarn\s*/g, '').trim();
            if (chosenYarnText && (gLower.includes(chosenYarnText) || chosenYarnText.includes(shortYarn))) return true;
            if (customText && shortYarn && customText.includes(shortYarn)) return true;
            return false;
          });
          if (exactYarn.length > 0) {
            selectedYarnGroups = [exactYarn[0]];
          } else {
            // Default to Milk Cotton Yarn if available, otherwise first yarn type only
            const milkCotton = yarnGroups.find(g => g.matName.toLowerCase().includes('milk cotton'));
            selectedYarnGroups = [milkCotton || yarnGroups[0]];
          }
        }

        matchedReqs = [];
        const pickColorsForGroup = (items) => {
          if (items.length <= 1) return items;
          const byCustomColor = customText
            ? items.filter(p => p.color && p.color.toLowerCase() !== 'no color' && customText.includes(p.color.toLowerCase()))
            : [];
          if (byCustomColor.length > 0) return byCustomColor;
          const byVarColor = varLower
            ? items.filter(p => p.color && (p.color.toLowerCase() === varLower || varLower.includes(p.color.toLowerCase())))
            : [];
          if (byVarColor.length > 0) return byVarColor;
          const general = items.filter(p => !p.color || p.color.toLowerCase() === 'no color');
          return general.length > 0 ? general : [items[0]];
        };

        selectedYarnGroups.forEach(g => matchedReqs.push(...pickColorsForGroup(g.items)));
        otherGroups.forEach(g => matchedReqs.push(...pickColorsForGroup(g.items)));
      } else if (hasVarTags && variation && varLower !== 'default') {
        const taggedMatch = parsedReqs.filter(p => !p.varTag || p.varTag.toLowerCase() === varLower);
        matchedReqs = taggedMatch.length > 0 ? taggedMatch : parsedReqs;
      } else {
        // Group by material_name; if a material has multiple color rows and variation specifies a color, pick only matching color(s)
        const byMatName = new Map();
        parsedReqs.forEach(p => {
          const key = String(p.req.material_name || p.req.material_id || '').trim().toLowerCase();
          if (!byMatName.has(key)) byMatName.set(key, []);
          byMatName.get(key).push(p);
        });
        matchedReqs = [];
        for (const group of byMatName.values()) {
          if (group.length <= 1) {
            matchedReqs.push(...group);
            continue;
          }
          const byVarColor = group.filter(p => p.color && varLower && (p.color.toLowerCase() === varLower || varLower.includes(p.color.toLowerCase())));
          if (byVarColor.length > 0) {
            matchedReqs.push(...byVarColor);
            continue;
          }
          const general = group.filter(p => !p.color || p.color.toLowerCase() === 'no color');
          matchedReqs.push(...(general.length > 0 ? general : [group[0]]));
        }
      }

      matchedReqs.forEach(({ req, color }) => {
        const baseline = Number(req.quantity_required) || 0;
        if (baseline <= 0) return;
        const totalRequired = Math.round(baseline * orderQty * 100) / 100;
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
        const materialName = String(req.material_name || raw?.material_name || 'Material').trim();
        const materialVariation = color && color.toLowerCase() !== 'no color' ? color : 'No Color';

        materialRows.push({
          txId: tx.id,
          detailId: detail.detail_id,
          txnCode: tx.displayId,
          date: tx.date,
          productCategory: product?.product_category?.trim() || '',
          orderedProduct,
          materialName,
          materialVariation,
          orderQty,
          qtyRequiredText: `${totalRequired}${unitLabel}`,
          availableStock,
          stockStatus,
        });
      });
    });

    // Sort newest transactions first, then keep each transaction -> ordered product -> material grouped cleanly
    materialRows.sort((a, b) => {
      const dateDiff = new Date(b.date || 0) - new Date(a.date || 0);
      if (dateDiff !== 0) return dateDiff;
      if (String(a.txnCode) !== String(b.txnCode)) return String(b.txnCode).localeCompare(String(a.txnCode));
      if (a.detailId !== b.detailId) return a.detailId - b.detailId;
      const matCmp = a.materialName.localeCompare(b.materialName);
      if (matCmp !== 0) return matCmp;
      return a.materialVariation.localeCompare(b.materialVariation);
    });
    state.materialRequirements = materialRows;

    const statusSet = new Set(DEFAULT_DELIVERY_STATUSES);
    state.transactions.forEach(tx => {
      if (tx.deliveryStatus && tx.deliveryStatus.toLowerCase() !== 'pending') {
        statusSet.add(tx.deliveryStatus);
      }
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
      .update({ order_status: status })
      .eq('transaction_id', tx.id);

    if (error) throw error;

    // Record the new shipment update in shipment_updates (best-effort if RLS allows)
    const courier = tx.courierName && tx.courierName !== '—' ? tx.courierName : 'MiniLikha Courier';
    const stLower = String(status || '').toLowerCase();
    let statusTitle = `Order ${status}`;
    let desc = `Status updated to ${status}`;
    let location = 'MiniLikha Workshop';
    if (stLower === 'processing') {
      statusTitle = '[MiniLikha Workshop] Order Confirmed & Packed';
      desc = 'Items handcrafted, quality-checked, and packed for courier handover';
      location = 'MiniLikha Workshop';
    } else if (stLower === 'shipped') {
      statusTitle = `[Bacolod Hub] Picked Up by ${courier}`;
      desc = tx.trackingNumber ? `Parcel scanned outbound · Waybill ${tx.trackingNumber}` : 'Parcel collected by courier';
      location = 'Bacolod Hub';
    } else if (stLower === 'delivered') {
      statusTitle = `Delivered · Signed by ${tx.customer}`;
      desc = `Parcel delivered to ${tx.deliveryAddress}`;
      location = tx.deliveryAddress || 'Destination';
    } else if (stLower === 'cancelled') {
      statusTitle = 'Order Cancelled';
      desc = 'Order was cancelled before dispatch';
      location = 'MiniLikha Workshop';
    }
    supabase
      .from(TABLES.shipmentUpdates)
      .insert([{
        transaction_id: tx.id,
        status_title: statusTitle,
        description: desc,
        location,
        created_at: new Date().toISOString(),
      }])
      .then(({ error: shipErr }) => {
        if (shipErr) console.warn('Could not insert shipment_updates row:', shipErr.message);
      });

    render();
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

function getBaseFilteredTransactions() {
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
  const base = getBaseFilteredTransactions();
  if (state.statusFilter === 'All') return base;
  return base.filter(t => String(t.deliveryStatus || '').toLowerCase() === state.statusFilter.toLowerCase());
}

function getDaysInTransit(tx) {
  if (String(tx.deliveryStatus || '').toLowerCase() !== 'shipped') return null;
  const ref = tx.shippedAt || tx.date;
  if (!ref) return null;
  const d = new Date(ref);
  if (Number.isNaN(d.getTime())) return null;
  const diffMs = Date.now() - d.getTime();
  return Math.max(0, Math.floor(diffMs / 86400000));
}

function getTrackingUrl(courier, tracking) {
  const c = String(courier || '').toLowerCase();
  const code = encodeURIComponent(tracking);
  if (c.includes('j&t') || c.includes('jt')) {
    return `https://www.jtexpress.ph/trajectoryQuery?waybillNo=${code}`;
  }
  if (c.includes('spx') || c.includes('shopee')) {
    return `https://spx.ph/track?${code}`;
  }
  if (c.includes('lbc')) {
    return `https://www.lbcexpress.com/track/?tracking_no=${code}`;
  }
  if (c.includes('flash')) {
    return `https://www.flashexpress.ph/fle/tracking?se=${code}`;
  }
  return `https://www.google.com/search?q=${encodeURIComponent(`${courier} tracking ${tracking}`)}`;
}

function renderStatusPills() {
  if (!els.statusPills) return;
  const isMaterials = state.section === 'materials';
  els.statusPills.hidden = isMaterials;
  if (isMaterials) return;

  const base = getBaseFilteredTransactions();
  const counts = new Map();
  STATUS_PILL_OPTIONS.forEach(s => counts.set(s, 0));
  counts.set('All', base.length);
  base.forEach(tx => {
    const match = STATUS_PILL_OPTIONS.find(
      s => s !== 'All' && s.toLowerCase() === String(tx.deliveryStatus || '').toLowerCase()
    );
    if (match) counts.set(match, (counts.get(match) || 0) + 1);
  });

  const frag = document.createDocumentFragment();
  STATUS_PILL_OPTIONS.forEach(status => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'status-pill' + (state.statusFilter === status ? ' is-active' : '');
    btn.setAttribute('aria-pressed', String(state.statusFilter === status));
    const label = document.createElement('span');
    label.textContent = status;
    const count = document.createElement('span');
    count.className = 'status-pill__count';
    count.textContent = `(${counts.get(status) || 0})`;
    btn.append(label, count);
    btn.addEventListener('click', () => {
      state.statusFilter = status;
      render();
    });
    frag.appendChild(btn);
  });
  els.statusPills.replaceChildren(frag);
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

  let prevTxnKey = null;
  let prevProdKey = null;
  let prevMatKey = null;

  rows.forEach((item, rowIndex) => {
    const tr = document.createElement('tr');
    const isMaterials = state.section === 'materials';
    let hideTxn = false;
    let hideProd = false;
    let hideMat = false;

    if (isMaterials) {
      const txnKey = String(item.txnCode ?? '');
      const prodKey = `${txnKey}||${item.detailId ?? item.orderedProduct}`;
      const matKey = `${prodKey}||${item.materialName}`;
      hideTxn = txnKey === prevTxnKey;
      hideProd = prodKey === prevProdKey;
      hideMat = matKey === prevMatKey;
      if (!hideTxn && rowIndex > 0) tr.classList.add('mat-group-start');
      prevTxnKey = txnKey;
      prevProdKey = prodKey;
      prevMatKey = matKey;
    } else if (state.section === 'transactions') {
      const statusLower = String(item.deliveryStatus || '').toLowerCase();
      if (statusLower === 'cancelled' || statusLower === 'canceled') {
        tr.classList.add('row-cancelled');
      } else if (statusLower === 'delivered') {
        tr.classList.add('row-delivered');
      } else {
        const days = getDaysInTransit(item);
        if (days !== null && days > DELAYED_SHIPMENT_DAYS) {
          tr.classList.add('row-delayed');
        }
      }
    }

    cols.forEach(col => {
      const td = document.createElement('td');
      if (col.className) td.className = col.className;
      if (isMaterials && (
        (col.key === 'txnCode' && hideTxn) ||
        (col.key === 'orderedProduct' && hideProd) ||
        (col.key === 'materialName' && hideMat)
      )) {
        td.textContent = '';
        td.classList.add('cell-grouped-empty');
      } else if (col.render) {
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
      .update({ processed_by: nextId })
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

function renderCourierCell(tx) {
  const wrap = document.createElement('div');
  wrap.className = 'courier-cell';

  const nameEl = document.createElement('span');
  nameEl.className = 'courier-name';
  nameEl.textContent = tx.courierName || '—';
  wrap.appendChild(nameEl);

  const waybill = tx.trackingNumber || generateWaybill(tx.courierName, tx.id, tx.date);
  const trackRow = document.createElement('div');
  trackRow.className = 'courier-track-row';

  const codeEl = document.createElement('span');
  codeEl.className = 'courier-waybill';
  codeEl.textContent = waybill;

  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'copy-track-btn';
  copyBtn.title = 'Copy tracking number';
  copyBtn.setAttribute('aria-label', `Copy tracking number ${waybill}`);
  const ICON_COPY = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
  const ICON_CHECK = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
  copyBtn.innerHTML = ICON_COPY;
  copyBtn.addEventListener('click', async event => {
    event.stopPropagation();
    try {
      await navigator.clipboard.writeText(waybill);
    } catch {
      const tmp = document.createElement('input');
      tmp.value = waybill;
      document.body.appendChild(tmp);
      tmp.select();
      document.execCommand('copy');
      tmp.remove();
    }
    copyBtn.classList.add('is-copied');
    copyBtn.innerHTML = ICON_CHECK;
    setTimeout(() => {
      copyBtn.classList.remove('is-copied');
      copyBtn.innerHTML = ICON_COPY;
    }, 1400);
  });

  const trackLink = document.createElement('a');
  trackLink.className = 'track-link';
  trackLink.href = getTrackingUrl(tx.courierName, waybill);
  trackLink.target = '_blank';
  trackLink.rel = 'noopener noreferrer';
  trackLink.textContent = 'Track ↗';
  trackLink.addEventListener('click', event => event.stopPropagation());

  trackRow.append(codeEl, copyBtn, trackLink);
  wrap.appendChild(trackRow);

  return wrap;
}

function renderStatusCell(tx) {
  const wrap = document.createElement('div');
  wrap.className = 'status-cell-wrap';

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
  wrap.appendChild(select);

  const days = getDaysInTransit(tx);
  if (days !== null) {
    const badge = document.createElement('span');
    const isDelayed = days > DELAYED_SHIPMENT_DAYS;
    badge.className = 'transit-badge' + (isDelayed ? ' transit-badge--delayed' : '');
    const text = days === 0 ? 'Shipped today' : `Shipped ${days}d ago`;
    badge.textContent = isDelayed ? `⚠ ${text}` : text;
    if (isDelayed) {
      badge.title = `In transit for ${days} days — check for courier delay`;
    }
    wrap.appendChild(badge);
  }

  return wrap;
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
  renderStatusPills();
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

function formatTimelineStamp(dateObj) {
  if (!dateObj || Number.isNaN(dateObj.getTime())) return '—';
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  const hh = String(dateObj.getHours()).padStart(2, '0');
  const mm = String(dateObj.getMinutes()).padStart(2, '0');
  const ss = String(dateObj.getSeconds()).padStart(2, '0');
  return `${y}-${m}-${d} ${hh}:${mm}:${ss}`;
}

function renderTrackingTimeline(tx, dbUpdates = null) {
  if (!els.modalTrackTimeline || !els.modalTrackBanner) return;

  const courier = tx.courierName && tx.courierName !== '—' ? tx.courierName : 'MiniLikha Courier';
  const waybill = tx.trackingNumber || '';
  const status = String(tx.status || 'Pending').trim();
  const stLower = status.toLowerCase();
  const days = getDaysInTransit(tx);
  const isDelayed = days !== null && days > DELAYED_SHIPMENT_DAYS;

  // Header meta + Copy / Track actions
  if (els.modalTrackMeta) {
    els.modalTrackMeta.replaceChildren();
    const strong = document.createElement('strong');
    strong.textContent = courier;
    els.modalTrackMeta.append(strong);
    if (waybill) {
      const sep = document.createTextNode(': ');
      const code = document.createElement('span');
      code.className = 'mono';
      code.textContent = waybill;
      els.modalTrackMeta.append(sep, code);
    }
  }

  if (els.modalTrackActions) {
    els.modalTrackActions.replaceChildren();
    if (waybill) {
      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'tx-copy-pill';
      copyBtn.textContent = 'Copy';
      copyBtn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(waybill);
        } catch {
          const tmp = document.createElement('input');
          tmp.value = waybill;
          document.body.appendChild(tmp);
          tmp.select();
          document.execCommand('copy');
          tmp.remove();
        }
        copyBtn.classList.add('is-copied');
        copyBtn.textContent = 'Copied!';
        setTimeout(() => {
          copyBtn.classList.remove('is-copied');
          copyBtn.textContent = 'Copy';
        }, 1400);
      });

      const trackLink = document.createElement('a');
      trackLink.className = 'track-link';
      trackLink.href = getTrackingUrl(courier, waybill);
      trackLink.target = '_blank';
      trackLink.rel = 'noopener noreferrer';
      trackLink.textContent = 'Track ↗';

      els.modalTrackActions.append(copyBtn, trackLink);
    }
  }

  // Contextual notice banner
  els.modalTrackBanner.className = 'tx-tracking-banner';
  if (stLower === 'delivered') {
    els.modalTrackBanner.classList.add('is-delivered');
    els.modalTrackBanner.textContent = `Parcel has been delivered to ${tx.customer}. Thank you for shopping with MiniLikha Crochet!`;
  } else if (stLower === 'shipped' && isDelayed) {
    els.modalTrackBanner.classList.add('is-delayed');
    els.modalTrackBanner.textContent = `⚠ This parcel has been in transit for ${days} days via ${courier}. Please check the tracking link or contact courier support for an update.`;
  } else if (stLower === 'shipped') {
    els.modalTrackBanner.textContent = `Your package has left MiniLikha Workshop via ${courier} and is on its way to ${tx.deliveryAddress}. Expected arrival within 2–4 business days.`;
  } else if (stLower === 'processing') {
    els.modalTrackBanner.textContent = `Order is being handcrafted and packed at MiniLikha Workshop. ${waybill ? `Waybill ${waybill} has been generated for ${courier} pickup.` : 'Waybill will be assigned once ready for pickup.'}`;
  } else if (stLower === 'cancelled') {
    els.modalTrackBanner.classList.add('is-cancelled');
    els.modalTrackBanner.textContent = 'This order was cancelled and will no longer be dispatched.';
  } else {
    els.modalTrackBanner.textContent = 'Order has been received and is awaiting confirmation and preparation at MiniLikha Workshop.';
  }

  // Use stored shipment_updates from Supabase when available; otherwise fall back to generated milestones
  let ordered;
  if (Array.isArray(dbUpdates) && dbUpdates.length > 0) {
    ordered = dbUpdates
      .slice()
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
      .map(u => ({
        title: u.status_title || 'Shipment Update',
        desc: u.description || (u.location ? `Location: ${u.location}` : ''),
        time: u.created_at ? new Date(u.created_at) : null,
      }));
  } else {
    const baseDate = tx.date ? new Date(tx.date) : new Date();
    const addHours = (d, h) => new Date(d.getTime() + h * 3600000);
    const events = [];

    events.push({
      title: 'Order Placed',
      desc: `Order ${tx.displayId} received by MiniLikha Crochet`,
      time: baseDate,
    });

    if (stLower === 'cancelled') {
      events.push({
        title: 'Order Cancelled',
        desc: 'Order was cancelled before dispatch',
        time: addHours(baseDate, 4),
      });
    } else {
      if (stLower === 'processing' || stLower === 'shipped' || stLower === 'delivered') {
        events.push({
          title: '[MiniLikha Workshop] Order Confirmed & Packed',
          desc: 'Items handcrafted, quality-checked, and packed for courier handover',
          time: addHours(baseDate, 6),
        });
      }
      if (stLower === 'shipped' || stLower === 'delivered') {
        events.push({
          title: `[Bacolod Hub] Picked Up by ${courier}`,
          desc: waybill ? `Parcel scanned outbound · Waybill ${waybill}` : 'Parcel collected by courier',
          time: addHours(baseDate, 22),
        });
        events.push({
          title: `[Bacolod Sorting Facility] Departed Facility`,
          desc: 'In transit to destination delivery hub',
          time: addHours(baseDate, 34),
        });
        if (stLower === 'delivered' || (days !== null && days >= 2)) {
          events.push({
            title: 'In Transit to Delivery Address',
            desc: `Arrived at local delivery hub for ${tx.deliveryAddress}`,
            time: addHours(baseDate, 52),
          });
        }
      }
      if (stLower === 'delivered') {
        const delDate = tx.deliveryDate ? new Date(`${tx.deliveryDate}T15:30:00`) : addHours(baseDate, 74);
        events.push({
          title: `Delivered · Signed by ${tx.customer}`,
          desc: `Parcel delivered to ${tx.deliveryAddress}`,
          time: delDate,
        });
      }
    }
    ordered = events.reverse();
  }
  const frag = document.createDocumentFragment();
  ordered.forEach((ev, idx) => {
    const li = document.createElement('li');
    li.className = 'tx-timeline-item';
    if (idx === 0) {
      li.classList.add('is-active');
      if (isDelayed) li.classList.add('is-delayed');
      if (stLower === 'cancelled') li.classList.add('is-cancelled');
    }

    const dot = document.createElement('span');
    dot.className = 'tx-timeline-dot';
    dot.setAttribute('aria-hidden', 'true');

    const title = document.createElement('p');
    title.className = 'tx-timeline-title';
    title.textContent = ev.title;

    const desc = document.createElement('p');
    desc.className = 'tx-timeline-desc';
    desc.textContent = ev.desc;

    const time = document.createElement('p');
    time.className = 'tx-timeline-time';
    time.textContent = formatTimelineStamp(ev.time);

    li.append(dot, title, desc, time);
    frag.appendChild(li);
  });

  els.modalTrackTimeline.replaceChildren(frag);
}

async function openTransactionModal(tx) {
  detailsController?.abort();
  detailsController = new AbortController();

  els.modalTitle.textContent = 'Transaction Details';
  els.modalTxnCode.textContent = tx.displayId;
  els.modalCustomer.textContent = tx.customer;
  els.modalDate.textContent = formatDateTime(tx.date);

  const stKey = String(tx.status || '').trim().toLowerCase();
  let stVariant = 'neutral';
  if (stKey === 'delivered' || stKey === 'completed') stVariant = 'delivered';
  else if (stKey === 'shipped') stVariant = 'shipped';
  else if (stKey === 'processing' || stKey === 'preparing') stVariant = 'processing';
  else if (stKey === 'pending') stVariant = 'pending';
  else if (stKey === 'cancelled' || stKey === 'canceled') stVariant = 'cancelled';
  els.modalStatus.className = `tx-status-pill status-${stVariant}`;
  els.modalStatus.textContent = tx.status || 'Pending';

  if (els.modalCourier) els.modalCourier.textContent = tx.courierName || '—';
  if (els.modalTracking) {
    els.modalTracking.replaceChildren();
    if (tx.trackingNumber) {
      const code = document.createElement('span');
      code.className = 'courier-waybill';
      code.textContent = tx.trackingNumber;
      const link = document.createElement('a');
      link.className = 'track-link';
      link.style.marginLeft = '0.45rem';
      link.href = getTrackingUrl(tx.courierName, tx.trackingNumber);
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = 'Track ↗';
      els.modalTracking.append(code, link);
    } else {
      els.modalTracking.textContent = 'Awaiting waybill';
    }
  }

  els.modalPaymentMethod.textContent = tx.paymentMethod;
  if (els.modalSubtotal) els.modalSubtotal.textContent = formatMoney(tx.subtotal);
  if (els.modalVat) els.modalVat.textContent = formatMoney(tx.vatAmount);
  if (els.modalShipping) els.modalShipping.textContent = formatMoney(tx.shippingFee);
  if (els.modalDiscountRow && els.modalDiscount) {
    const hasDiscount = Number(tx.discountAmount) > 0;
    els.modalDiscountRow.hidden = !hasDiscount;
    if (hasDiscount) els.modalDiscount.textContent = `-${formatMoney(tx.discountAmount)}`;
  }
  els.modalTotalAmount.textContent = formatMoney(tx.total);
  els.modalPaymentAmount.textContent = formatMoney(tx.paymentAmount);
  els.modalDeliveryDate.textContent = tx.deliveryDate ? formatDate(tx.deliveryDate) : '—';
  els.modalAddress.textContent = tx.deliveryAddress || '—';
  renderTrackingTimeline(tx);
  els.modalItemCount.textContent = 'Loading…';

  setDetailStateRow('Loading transaction details…');
  els.modal.showModal();

  try {
    const [detailRes, shipRes] = await Promise.all([
      supabase
        .from(TABLES.transactionDetails)
        .select('detail_id, transaction_id, product_id, variation_name, quantity, unit_price, custom_options, custom_notes')
        .eq('transaction_id', tx.id)
        .order('detail_id', { ascending: true })
        .abortSignal(detailsController.signal),
      supabase
        .from(TABLES.shipmentUpdates)
        .select('update_id, transaction_id, status_title, description, location, created_at')
        .eq('transaction_id', tx.id)
        .order('created_at', { ascending: false })
        .abortSignal(detailsController.signal),
    ]);

    if (detailRes.error) throw detailRes.error;

    renderTransactionDetails(detailRes.data ?? []);
    if (!shipRes.error && Array.isArray(shipRes.data) && shipRes.data.length > 0) {
      renderTrackingTimeline(tx, shipRes.data);
    }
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
