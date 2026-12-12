import { supabase } from '../lib/supabaseClient.js';
import { getProducedUnitIncrease } from '../lib/materialConsumption.js';

const API = {
  base: '/api',
  products: '/products',
  materials: '/raw-materials',
};

const MATERIALS_REQUIRED_TABLE = 'materials_required';

async function request(path, options = {}) {
  const response = await fetch(API.base + path, {
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    credentials: 'same-origin',
    ...options,
  });
  if (!response.ok) throw new Error(`Request failed (${response.status})`);
  if (response.status === 204) return null;
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

/* ------------------------------ State ------------------------------ */
const state = {
  section: 'finished',        // 'finished' | 'materials'
  categoryFilter: 'All',
  materialNameFilter: 'All',
  statusFilter: 'All',
  products: [],
  materials: [],
  suppliers: [],
  productTypes: [],
  materialCategories: [],
  loading: true,
  loadError: null,
  editTarget: null,           // { owner, index }
  removeTarget: null,         // { owner, index }
};

/* ----------------------------- Helpers ----------------------------- */
const $ = selector => document.querySelector(selector);
const body = $('#inventoryBody');

const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, ch => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
));

const isProductSection = () => state.section === 'finished' || state.section === 'customized';
const splitMinimum = (minimum, count) => Math.ceil(minimum / Math.max(1, count));
const ownerId = owner => owner.kind === 'product' ? owner.item.sku : owner.item.id;
const ownerTotal = owner => owner.kind === 'product' ? owner.item.stock : owner.item.currentStock;
const ownerMinimum = owner => owner.kind === 'product' ? owner.item.minStock : owner.item.reorderLevel;
const variationMinimum = owner => splitMinimum(ownerMinimum(owner), owner.item.variations.length);
// A variation's own Re-Order level wins; older rows without one share the item's level.
const variationThreshold = (owner, variation) => (
  Number.isFinite(variation.reorderLevel) ? variation.reorderLevel : variationMinimum(owner)
);
// Column names are matched case-insensitively (e.g. material_sku finds material_SKU) and the real key is returned.
const findField = (row, names) => {
  const keys = Object.keys(row);
  for (const name of names) {
    const key = keys.find(k => k.toLowerCase() === name.toLowerCase());
    if (key) return key;
  }
  return undefined;
};

function buildFallbackMaterialVariations(row, id, variationNameField, defaultStock, imageField) {
  const rawNames = variationNameField && row[variationNameField] != null
    ? String(row[variationNameField]).trim()
    : '';
  const names = rawNames
    ? rawNames.split(',').map(name => name.trim()).filter(Boolean)
    : ['Default'];

  if (names.length <= 1) {
    return [{
      id: `${id}-0`,
      name: names[0] || 'Default',
      stock: defaultStock,
      image: imageField ? row[imageField] || null : null,
    }];
  }

  // Split total stock across listed variations when individual variation rows aren't stored separately
  const baseStock = Math.floor(defaultStock / names.length);
  const remainder = defaultStock % names.length;
  return names.map((name, index) => ({
    id: `${id}-${index}`,
    name,
    stock: baseStock + (index < remainder ? 1 : 0),
    image: imageField ? row[imageField] || null : null,
  }));
}

function normalizeRawMaterial(row) {
  const idField = findField(row, ['id', 'raw_material_id', 'material_id', 'material_sku', 'sku']);
  const nameField = findField(row, ['name', 'material_name', 'raw_material_name', 'item_name']);
  const stockField = findField(row, [
    'current_stock', 'currentStock', 'material_stock', 'stock', 'quantity',
    'material_quantity', 'stock_quantity', 'quantity_in_stock', 'variation_quantity',
  ]);
  if (!idField || !nameField || !stockField) {
    throw new Error('A raw_materials row is missing its id, name, or stock field.');
  }

  const id = String(row[idField]);
  const variationsField = findField(row, ['variations', 'material_variations']);
  let savedVariations = variationsField ? row[variationsField] : null;
  if (typeof savedVariations === 'string') {
    try {
      savedVariations = JSON.parse(savedVariations);
    } catch (error) {
      throw new Error(`Raw material ${id} has invalid variations data.`);
    }
  }

  const reorderField = findField(row, [
    're-order_level', 'reorder_level', 'reorderLevel', 'low_stock_threshold',
    'lowstock_threshold', 'lowstock_thereshold', 'min_stock', 'minStock',
  ]);
  const categoryField = findField(row, [
    'category', 'material_category', 'raw_material_category', 'material_type',
  ]);
  const variationNameField = findField(row, [
    'material_variation', 'variation_name', 'variant_name', 'material_variant', 'variation', 'unit', 'color',
  ]);
  const imageField = findField(row, ['variation_image', 'image', 'image_url']);
  const skuField = findField(row, ['material_SKU', 'material_sku', 'sku']);
  const materialImageField = findField(row, ['material_image']);
  const priceField = findField(row, ['material_price', 'price', 'unit_price']);
  const unitField = findField(row, ['material_unit', 'unit']);
  const supplierField = findField(row, ['supplier', 'material_supplier', 'supplier_name']);
  const defaultStock = Number(row[stockField]) || 0;
  const variations = Array.isArray(savedVariations) && savedVariations.length
    ? savedVariations.map((variation, index) => ({
      id: String(variation.id ?? `${id}-${index}`),
      name: String(variation.name ?? variation.variation_name ?? variation.variant_name ?? variation.unit ?? 'Default'),
      stock: Number(variation.stock ?? variation.quantity ?? variation.variation_quantity) || 0,
      image: variation.image ?? variation.variation_image ?? null,
      ...(variation.reorder_level ?? variation.reorderLevel) != null
        ? { reorderLevel: Number(variation.reorder_level ?? variation.reorderLevel) || 0 }
        : {},
    }))
    : buildFallbackMaterialVariations(row, id, variationNameField, defaultStock, imageField);
  const currentStock = variations.reduce((sum, variation) => sum + variation.stock, 0);
  const reorderLevel = reorderField ? Number(row[reorderField]) || 0 : 0;
  const rawPrice = priceField ? row[priceField] : null;
  const parsedPrice = rawPrice != null && rawPrice !== '' && Number.isFinite(Number(rawPrice)) ? Number(rawPrice) : null;

  return {
    id,
    sku: skuField && row[skuField] ? String(row[skuField]) : '',
    image: materialImageField ? row[materialImageField] || null : null,
    name: String(row[nameField]),
    category: String(categoryField ? row[categoryField] || 'Uncategorized' : 'Uncategorized'),
    price: parsedPrice,
    unit: unitField && row[unitField] ? String(row[unitField]) : '',
    supplier: supplierField && row[supplierField] ? String(row[supplierField]) : '',
    currentStock,
    reorderLevel,
    status: getStockStatus(currentStock, reorderLevel),
    variations,
  };
}

function normalizeFinishedGoods(rows, products) {
  const productsById = new Map(products.map(product => [String(product.product_id), product]));
  const grouped = new Map();

  products.forEach(product => {
    const productId = String(product.product_id);
    grouped.set(productId, {
      productId,
      source: product,
      sku: String(product.product_sku || productId),
      name: String(product.product_name || `Product ${productId}`),
      type: String(product.product_category || 'Uncategorized'),
      image: product.product_image || null,
      price: product.product_price != null ? Number(product.product_price) : 0,
      description: String(product.product_description || ''),
      status: String(product.product_status || 'Active'),
      customizable: Boolean(product.customizable),
      minStock: Number(product.lowstock_thereshold) || 0,
      variations: [],
    });
  });

  rows.forEach(row => {
    const productId = String(row.product_id);
    const product = productsById.get(productId);
    if (!grouped.has(productId)) {
      grouped.set(productId, {
        productId,
        source: product,
        sku: String(product?.product_sku || productId),
        name: String(product?.product_name || `Product ${productId}`),
        type: String(product?.product_category || 'Uncategorized'),
        status: String(product?.product_status || 'Active'),
        customizable: Boolean(product?.customizable),
        minStock: Number(product?.lowstock_thereshold) || 0,
        variations: [],
      });
    }
    grouped.get(productId).variations.push({
      id: row.id,
      name: String(row.variation_name || 'Default'),
      stock: Number(row.variation_quantity) || 0,
      image: row.variation_image || null,
    });
  });

  return Array.from(grouped.values()).map(product => {
    if (product.variations.length === 0) {
      const variationNames = String(product.source?.product_variations || '')
        .split(',')
        .map(name => name.trim())
        .filter(Boolean);
      product.variations = (variationNames.length ? variationNames : ['Default']).map((name, index) => ({
        id: `catalog-${product.productId}-${index}`,
        name,
        stock: 0,
        image: null,
      }));
    }

    return {
      ...product,
      stock: product.variations.reduce((sum, variation) => sum + variation.stock, 0),
    };
  });
}

function getStockStatus(stock, minimum) {
  if (stock === 0) return 'Out of Stock';
  if (stock <= minimum) return 'Low Stock';
  return 'In Stock';
}

const statusKey = status => status === 'In Stock' ? 'in' : status === 'Low Stock' ? 'low' : 'out';

/* --------------------------- Small components ---------------------- */
const typeBadge = type => `<span class="badge badge-type">${escapeHtml(type)}</span>`;
const statusBadge = status => `<span class="badge badge-${statusKey(status)}">${escapeHtml(status)}</span>`;

function levelBar(stock, minimum) {
  const status = getStockStatus(stock, minimum);
  const ceiling = Math.max(1, minimum * 2);
  const pct = Math.min(100, Math.round((stock / ceiling) * 100));
  return `<div class="bar" role="img" aria-label="${escapeHtml(status)}"><div class="bar-fill ${statusKey(status)}" style="width:${pct}%"></div></div>`;
}

const ICON_EDIT = '<svg fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15.232 5.232l3.536 3.536M9 13l6.586-6.586a2 2 0 112.828 2.828L11.828 15.828a2 2 0 01-.879.515L7 17l.657-3.95A2 2 0 019 13z"/></svg>';
const ICON_TRASH = '<svg fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>';

/* ------------------------- Derived data ---------------------------- */
function getOwners() {
  if (state.section === 'finished') {
    return state.products
      .filter(p => p.status === 'Active' && !p.customizable)
      .filter(p => state.categoryFilter === 'All' || p.type === state.categoryFilter)
      .map(item => ({ kind: 'product', item }));
  }
  if (state.section === 'customized') {
    return state.products
      .filter(p => p.status === 'Active' && p.customizable)
      .filter(p => state.categoryFilter === 'All' || p.type === state.categoryFilter)
      .map(item => ({ kind: 'product', item }));
  }
  if (state.section === 'suppliers') {
    return [];
  }
  return state.materials
    .filter(m => state.categoryFilter === 'All' || m.category === state.categoryFilter)
    .filter(m => state.materialNameFilter === 'All' || m.name === state.materialNameFilter)
    .map(item => ({ kind: 'material', item }));
}

function getInventoryBadge(item, activeTab) {
  if (activeTab === 'customized') {
    // Check if linked raw materials are unavailable or low
    if (item.materials_unavailable) {
      return { label: 'Materials Low', className: 'status-warning', stockText: '—' };
    }
    return { label: 'Made to Order', className: 'status-custom', stockText: 'On Demand' };
  }

  // Standard logic for Pre-Made Goods & Raw Materials
  if (item.stock <= 0) {
    return { label: 'Out of Stock', className: 'status-danger', stockText: '0' };
  }
  if (item.stock <= item.low_stock_threshold) {
    return { label: 'Low Stock', className: 'status-warning', stockText: String(item.stock) };
  }
  return { label: 'In Stock', className: 'status-success', stockText: String(item.stock) };
}

function getFilteredOwners() {
  return getOwners()
    .map(owner => {
      const rows = (owner.item.variations || [])
        .map((variation, index) => ({ variation, index }))
        .filter(({ variation }) => {
          if (state.statusFilter === 'All') return true;
          const badge = getInventoryBadge({
            stock: variation.stock,
            low_stock_threshold: variationThreshold(owner, variation),
            materials_unavailable: Boolean(owner.item.materials_unavailable),
          }, state.section);
          return badge.label === state.statusFilter;
        });
      return { owner, rows };
    })
    .filter(({ rows }) => rows.length > 0);
}

/* ----------------------------- Render ------------------------------ */
function renderFilters() {
  const select = $('#categoryFilter');
  const options = isProductSection()
    ? state.productTypes
    : state.section === 'materials'
      ? state.materialCategories
      : [];
  select.innerHTML = '<option value="All">All Categories</option>' +
    options.map(o => `<option value="${escapeHtml(o)}">${escapeHtml(o)}</option>`).join('');
  select.value = state.categoryFilter;

  const matSelect = $('#materialNameFilter');
  if (matSelect) {
    const names = [...new Set(
      state.materials
        .filter(m => state.categoryFilter === 'All' || m.category === state.categoryFilter)
        .map(m => String(m.name || '').trim())
        .filter(Boolean)
    )].sort((a, b) => a.localeCompare(b));
    if (state.materialNameFilter !== 'All' && !names.includes(state.materialNameFilter)) {
      state.materialNameFilter = 'All';
    }
    matSelect.innerHTML = '<option value="All">All Materials</option>' +
      names.map(n => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join('');
    matSelect.value = state.materialNameFilter;
  }

  const statusSelect = $('#statusFilter');
  if (statusSelect) {
    const statuses = state.section === 'customized'
      ? ['Made to Order', 'Materials Low']
      : ['In Stock', 'Low Stock', 'Out of Stock'];
    if (state.statusFilter !== 'All' && !statuses.includes(state.statusFilter)) {
      state.statusFilter = 'All';
    }
    statusSelect.innerHTML = '<option value="All">All Statuses</option>' +
      statuses.map(s => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('');
    statusSelect.value = state.statusFilter;
  }
}

function renderTabs() {
  document.querySelectorAll('.tab').forEach(tab => {
    const active = tab.dataset.section === state.section;
    tab.classList.toggle('is-active', active);
    tab.setAttribute('aria-selected', String(active));
  });

  const isSuppliers = state.section === 'suppliers';
  const isMaterials = state.section === 'materials';
  const filtersBar = $('#inventoryFilters');
  if (filtersBar) filtersBar.hidden = isSuppliers;
  $('#categoryFilter').hidden = isSuppliers;
  $('#materialNameFilter').hidden = !isMaterials;
  $('#statusFilter').hidden = isSuppliers;
  $('#addMaterialBtn').hidden = !isMaterials;
  $('#addSupplierBtn').hidden = !isSuppliers;

  const tableWrap = $('#inventoryTableWrap');
  const suppliersGrid = $('#suppliersGrid');
  if (tableWrap) tableWrap.hidden = isSuppliers;
  if (suppliersGrid) suppliersGrid.hidden = !isSuppliers;

  const head = $('#inventoryHead');
  if (!isSuppliers) {
    const isFinished = state.section === 'finished';
    if (isFinished) {
      head.innerHTML = `
        <tr>
          <th id="thId" class="text-left">Product SKU</th>
          <th id="thName" class="text-left">Product</th>
          <th class="text-left">Category</th>
          <th class="text-center">Image</th>
          <th class="text-left">Variations</th>
          <th class="text-right">Stock</th>
          <th class="text-center">Status</th>
          <th class="text-center">Level</th>
          <th class="text-center"><span class="visually-hidden">Actions</span></th>
        </tr>`;
    } else {
      head.innerHTML = `
        <tr>
          <th id="thId" class="text-left">${isProductSection() ? 'Product SKU' : 'Material SKU'}</th>
          <th class="text-center">Image</th>
          <th id="thName" class="text-left">${isProductSection() ? 'Product' : 'Materials'}</th>
          <th class="text-left">Category</th>
          ${isMaterials ? '<th class="text-right">Price</th>' : ''}
          <th class="text-left">Variations</th>
          <th class="text-right">Stock</th>
          <th class="text-center">Status</th>
          <th class="text-center">Level</th>
          <th class="text-center"><span class="visually-hidden">Actions</span></th>
        </tr>`;
    }
  }
}

function formatSupplierNotesHtml(raw) {
  const text = String(raw || '').trim();
  if (!text) return '<span class="supplier-notes__empty">No notes added.</span>';

  const lines = text.split(/\r?\n/);
  const html = [];
  let inList = false;

  for (const line of lines) {
    const trimmed = line.trim();
    const bulletMatch = trimmed.match(/^(?:[-*•])\s+(.*)$/);
    if (bulletMatch) {
      if (!inList) {
        html.push('<ul class="supplier-notes__list">');
        inList = true;
      }
      html.push(`<li>${escapeHtml(bulletMatch[1])}</li>`);
    } else {
      if (inList) {
        html.push('</ul>');
        inList = false;
      }
      if (trimmed) {
        html.push(`<p>${escapeHtml(line)}</p>`);
      }
    }
  }
  if (inList) html.push('</ul>');
  return html.join('');
}

function formatSupplierWebsite(raw) {
  const value = String(raw || '').trim();
  if (!value) return '—';
  const href = /^https?:\/\//i.test(value) ? value : `https://${value}`;
  try {
    const parsed = new URL(href);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return `<a class="supplier-detail__link" href="${escapeHtml(parsed.href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(value)}</a>`;
    }
  } catch {
    // Fall back to plain text if not a valid URL
  }
  return escapeHtml(value);
}

function renderSuppliersCards() {
  const grid = $('#suppliersGrid');
  if (!grid) return;

  if (state.loading) {
    grid.innerHTML = '<div class="suppliers-empty">Loading suppliers…</div>';
    return;
  }
  if (state.loadError) {
    grid.innerHTML = `<div class="suppliers-empty error">${escapeHtml(state.loadError)}</div>`;
    return;
  }
  if (state.suppliers.length === 0) {
    grid.innerHTML = '<div class="suppliers-empty">No suppliers found. Click “Add New Supplier” to create one.</div>';
    return;
  }

  grid.innerHTML = state.suppliers.map(s => {
    const leadTime = s.lead_time_days != null && s.lead_time_days !== ''
      ? `${escapeHtml(s.lead_time_days)} ${Number(s.lead_time_days) === 1 ? 'day' : 'days'}`
      : '—';
    const hasNotes = Boolean(String(s.notes || '').trim());
    return `
      <article class="supplier-card">
        <div class="supplier-card__head">
          <div class="supplier-card__title-wrap">
            <span class="supplier-card__code">${escapeHtml(s.supplier_code || '—')}</span>
            <h3 class="supplier-card__name">${escapeHtml(s.supplier_name || '—')}</h3>
          </div>
          <div class="supplier-card__actions">
            <button type="button" class="icon-btn edit" data-action="edit-supplier" data-id="${escapeHtml(s.supplier_id)}" title="Edit ${escapeHtml(s.supplier_name || '')}" aria-label="Edit ${escapeHtml(s.supplier_name || '')}">${ICON_EDIT}</button>
            <button type="button" class="icon-btn remove" data-action="remove-supplier" data-id="${escapeHtml(s.supplier_id)}" title="Remove ${escapeHtml(s.supplier_name || '')}" aria-label="Remove ${escapeHtml(s.supplier_name || '')}">${ICON_TRASH}</button>
          </div>
        </div>

        <div class="supplier-card__details">
          <div class="supplier-detail">
            <span class="supplier-detail__label">Contact Person</span>
            <span class="supplier-detail__value">${escapeHtml(s.contact_person || '—')}</span>
          </div>
          <div class="supplier-detail">
            <span class="supplier-detail__label">Contact Number</span>
            <span class="supplier-detail__value">${escapeHtml(s.contact_number || '—')}</span>
          </div>
          <div class="supplier-detail">
            <span class="supplier-detail__label">Email</span>
            <span class="supplier-detail__value">${escapeHtml(s.email || '—')}</span>
          </div>
          <div class="supplier-detail">
            <span class="supplier-detail__label">Website Link</span>
            <span class="supplier-detail__value">${formatSupplierWebsite(s.website_link)}</span>
          </div>
          <div class="supplier-detail">
            <span class="supplier-detail__label">Material Focus</span>
            <span class="supplier-detail__value">${escapeHtml(s.material_focus || '—')}</span>
          </div>
          <div class="supplier-detail">
            <span class="supplier-detail__label">Payment Terms</span>
            <span class="supplier-detail__value">${escapeHtml(s.payment_terms || '—')}</span>
          </div>
          <div class="supplier-detail">
            <span class="supplier-detail__label">Lead Time Days</span>
            <span class="supplier-detail__value">${leadTime}</span>
          </div>
          <div class="supplier-detail supplier-detail--full">
            <span class="supplier-detail__label">Address</span>
            <span class="supplier-detail__value">${escapeHtml(s.address || '—')}</span>
          </div>
        </div>

        <details class="supplier-notes">
          <summary class="supplier-notes__summary">
            <span>Notes${hasNotes ? '' : ' (Empty)'}</span>
            <span class="supplier-notes__chevron" aria-hidden="true">▾</span>
          </summary>
          <div class="supplier-notes__body">${formatSupplierNotesHtml(s.notes)}</div>
        </details>
      </article>`;
  }).join('');
}

function formatMaterialPrice(value) {
  if (value == null || !Number.isFinite(Number(value))) return '—';
  return '₱' + Number(value).toLocaleString('en-PH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function renderTable() {
  if (state.section === 'suppliers') {
    renderSuppliersCards();
    return;
  }

  const colSpan = state.section === 'materials' ? 10 : 9;

  if (state.loading) {
    body.innerHTML = `<tr><td colspan="${colSpan}" class="empty">Loading inventory…</td></tr>`;
    return;
  }
  if (state.loadError) {
    body.innerHTML = `<tr><td colspan="${colSpan}" class="empty error">${escapeHtml(state.loadError)}</td></tr>`;
    return;
  }

  const groups = getFilteredOwners();
  if (groups.length === 0) {
    const msg = state.section === 'customized' && state.products.every(p => p.status !== 'Active' || !p.customizable)
      ? 'No customizable products found'
      : 'No inventory items match this filter';
    body.innerHTML = `<tr><td colspan="${colSpan}" class="empty">${msg}</td></tr>`;
    return;
  }

  const EMPTY_IMG_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="m4 18 5-5 4 4 3-3 4 4"/></svg>';
  const ICON_KEBAB = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="1.75"/><circle cx="12" cy="12" r="1.75"/><circle cx="12" cy="19" r="1.75"/></svg>';

  closeMaterialMenu();

  body.innerHTML = groups.map(({ owner, rows }, groupIndex) => {
    const id = ownerId(owner);
    const isMaterial = owner.kind === 'material';
    const displayId = isMaterial ? (owner.item.sku || id) : id;
    const category = owner.kind === 'product'
      ? typeBadge(owner.item.type)
      : `<span class="muted-sm">${escapeHtml(owner.item.category)}</span>`;

    const trs = rows.map(({ variation, index }, rowIndex) => {
      const minimum = variationThreshold(owner, variation);
      const isCustomized = state.section === 'customized';
      const image = (isMaterial || isCustomized)
        ? (owner.item.image || variation.image)
        : (variation.image || owner.item.image);
      const thumb = image
        ? `<img class="variation-thumb" src="${escapeHtml(image)}" alt="${escapeHtml((isMaterial || isCustomized) ? owner.item.name : variation.name)}">`
        : `<span class="variation-thumb variation-thumb-empty" aria-hidden="true">${EMPTY_IMG_ICON}</span>`;

      const rowClasses = [];
      if (rowIndex > 0) rowClasses.push('row-extra');
      else if (groupIndex > 0) rowClasses.push('row-group-start');

      let leadingCells = '';
      if (isMaterial) {
        leadingCells = rowIndex === 0
          ? `
          <td class="mono cell-group-lead" rowspan="${rows.length}">${escapeHtml(displayId)}</td>
          <td class="text-center cell-group-lead" rowspan="${rows.length}">${thumb}</td>
          <td class="name cell-group-lead" rowspan="${rows.length}">${escapeHtml(owner.item.name)}</td>
          <td class="cell-group-lead" rowspan="${rows.length}">${category}</td>
          <td class="text-right num cell-group-lead" rowspan="${rows.length}">${escapeHtml(formatMaterialPrice(owner.item.price))}</td>`
          : '';
      } else if (isCustomized) {
        leadingCells = rowIndex === 0
          ? `
          <td class="mono cell-group-lead" rowspan="${rows.length}">${escapeHtml(displayId)}</td>
          <td class="text-center cell-group-lead" rowspan="${rows.length}">${thumb}</td>
          <td class="name cell-group-lead" rowspan="${rows.length}">${escapeHtml(owner.item.name)}</td>
          <td class="cell-group-lead" rowspan="${rows.length}">${category}</td>`
          : '';
      } else {
        // Pre-Made Goods: SKU, Product Name, Category grouped once; Image per variation right before Variations
        leadingCells = rowIndex === 0
          ? `
          <td class="mono cell-group-lead" rowspan="${rows.length}">${escapeHtml(displayId)}</td>
          <td class="name cell-group-lead" rowspan="${rows.length}">${escapeHtml(owner.item.name)}</td>
          <td class="cell-group-lead" rowspan="${rows.length}">${category}</td>
          <td class="text-center">${thumb}</td>`
          : `
          <td class="text-center">${thumb}</td>`;
      }

      const actionButtons = `<button type="button" class="icon-btn kebab-btn" data-action="material-menu" data-owner="${escapeHtml(id)}" data-index="${index}" aria-haspopup="menu" aria-expanded="false" title="Actions" aria-label="Actions for ${escapeHtml(variation.name)}">${ICON_KEBAB}</button>`;

      const badge = getInventoryBadge({
        stock: variation.stock,
        low_stock_threshold: minimum,
        materials_unavailable: Boolean(owner.item.materials_unavailable),
      }, state.section);

      const levelCell = state.section === 'customized'
        ? '<span class="muted-sm">—</span>'
        : `<div class="center">${levelBar(variation.stock, minimum)}</div>`;

      return `
        <tr class="${rowClasses.join(' ')}">
          ${leadingCells}
          <td><div class="variation"><span class="dot"></span>${escapeHtml(variation.name)}</div></td>
          <td class="text-right num">${escapeHtml(badge.stockText)}</td>
          <td class="text-center"><span class="badge ${escapeHtml(badge.className)}">${escapeHtml(badge.label)}</span></td>
          <td class="text-center">${levelCell}</td>
          <td>
            <div class="actions">
              ${actionButtons}
            </div>
          </td>
        </tr>`;
    }).join('');

    return trs;
  }).join('');
}

function render() {
  renderTabs();
  renderFilters();
  renderTable();
}

async function updateStockWithReason(rpcName, id, newQty, changeType, note) {
  const { error } = await supabase.rpc(rpcName, {
    p_id: Number(id),
    p_new_quantity: Number(newQty),
    p_change_type: changeType,
    p_note: note ?? null,
  });
  if (!error) return true;
  const code = String(error.code ?? '');
  const msg = String(error.message ?? '').toLowerCase();
  if (code === '42883' || code === 'PGRST202' || msg.includes('could not find the function')) {
    return false;
  }
  throw error;
}

/* --------------------- Raw Material Stock Deduction ---------------- */
async function deductRawMaterialsForProduction(productId, producedUnits) {
  const units = Number(producedUnits) || 0;
  if (units <= 0) return;

  const { data: requirements, error: reqError } = await supabase
    .from(MATERIALS_REQUIRED_TABLE)
    .select('material_id,material_name,color,quantity_required')
    .eq('product_id', productId);

  if (reqError) throw reqError;
  if (!Array.isArray(requirements) || requirements.length === 0) return;

  const { data: rawRows, error: rawError } = await supabase
    .from('raw_materials')
    .select('*');

  if (rawError) throw rawError;
  if (!Array.isArray(rawRows) || rawRows.length === 0) return;

  for (const req of requirements) {
    const qtyPerUnit = Number(req.quantity_required) || 0;
    const totalToDeduct = qtyPerUnit * units;
    if (totalToDeduct <= 0) continue;

    const reqId = String(req.material_id ?? '').trim();
    const reqName = String(req.material_name ?? '').trim().toLowerCase();
    const reqColor = String(req.color ?? '').trim().toLowerCase();

    // Find matching raw_materials row(s) by id first, then by material_name / name
    let candidates = rawRows.filter(row => {
      const idField = findField(row, ['id', 'raw_material_id', 'material_id', 'material_sku', 'sku']);
      return idField && String(row[idField]).trim() === reqId;
    });

    if (candidates.length === 0 && reqName) {
      candidates = rawRows.filter(row => {
        const nameField = findField(row, ['material_name', 'name', 'raw_material_name', 'item_name']);
        return nameField && String(row[nameField] ?? '').trim().toLowerCase() === reqName;
      });
    }

    if (candidates.length === 0) continue;

    // Prefer a row whose color/variation column matches req.color when multiple rows share the material
    let targetRow = candidates[0];
    if (reqColor && candidates.length > 1) {
      const colorMatch = candidates.find(row => {
        const varField = findField(row, ['color', 'material_variation', 'variation_name', 'variant_name', 'variation']);
        if (!varField) return false;
        const val = String(row[varField] ?? '').toLowerCase();
        return val === reqColor || val.split(',').map(s => s.trim()).includes(reqColor);
      });
      if (colorMatch) targetRow = colorMatch;
    }

    const pkField = findField(targetRow, ['id', 'raw_material_id', 'material_id']);
    const stockField = findField(targetRow, [
      'variation_quantity', 'current_stock', 'currentStock', 'material_stock',
      'stock', 'quantity', 'material_quantity', 'stock_quantity', 'quantity_in_stock',
    ]);
    if (!pkField || !stockField) continue;

    const currentRowStock = Number(targetRow[stockField]) || 0;
    const newRowStock = Math.max(0, currentRowStock - totalToDeduct);
    targetRow[stockField] = newRowStock;

    const patch = { [stockField]: newRowStock };

    // Also update nested variations JSON array if the table stores per-color stock inside `variations`
    const variationsField = findField(targetRow, ['variations', 'material_variations']);
    if (variationsField && targetRow[variationsField] != null) {
      let parsedVariations = targetRow[variationsField];
      const wasString = typeof parsedVariations === 'string';
      if (wasString) {
        try {
          parsedVariations = JSON.parse(parsedVariations);
        } catch (e) {
          parsedVariations = null;
        }
      }

      if (Array.isArray(parsedVariations) && parsedVariations.length > 0) {
        let deductedInVariation = false;
        const updatedVariations = parsedVariations.map(v => {
          const vName = String(v.name ?? v.variation_name ?? v.variant_name ?? '').trim().toLowerCase();
          if (!deductedInVariation && (!reqColor || vName === reqColor)) {
            deductedInVariation = true;
            const prev = Number(v.stock ?? v.quantity ?? v.variation_quantity) || 0;
            const next = Math.max(0, prev - totalToDeduct);
            return {
              ...v,
              ...(v.stock !== undefined ? { stock: next } : {}),
              ...(v.quantity !== undefined ? { quantity: next } : {}),
              ...(v.variation_quantity !== undefined ? { variation_quantity: next } : {}),
            };
          }
          return v;
        });

        if (deductedInVariation) {
          const summed = updatedVariations.reduce(
            (sum, v) => sum + (Number(v.stock ?? v.quantity ?? v.variation_quantity) || 0),
            0
          );
          targetRow[stockField] = summed;
          patch[stockField] = summed;
          targetRow[variationsField] = wasString ? JSON.stringify(updatedVariations) : updatedVariations;
          patch[variationsField] = targetRow[variationsField];
        }
      }
    }

    const reorderField = findField(targetRow, [
      're-order_level', 'reorder_level', 'reorderLevel', 'low_stock_threshold',
      'lowstock_threshold', 'lowstock_thereshold', 'min_stock', 'minStock',
    ]);
    const statusField = findField(targetRow, ['status', 'material_status']);
    if (statusField) {
      const reorderLevel = reorderField ? Number(targetRow[reorderField]) || 0 : 0;
      const newStatus = getStockStatus(patch[stockField], reorderLevel);
      targetRow[statusField] = newStatus;
      patch[statusField] = newStatus;
    }

    const usedRpc = stockField === 'variation_quantity'
      ? await updateStockWithReason(
          'update_raw_material_stock',
          targetRow[pkField],
          patch[stockField],
          'production',
          `Consumed for product #${productId} (${units} unit${units === 1 ? '' : 's'})`
        )
      : false;

    const remainingPatch = usedRpc
      ? Object.fromEntries(Object.entries(patch).filter(([k]) => k !== stockField))
      : patch;

    if (Object.keys(remainingPatch).length > 0) {
      const { error: updateError } = await supabase
        .from('raw_materials')
        .update(remainingPatch)
        .eq(pkField, targetRow[pkField]);

      if (updateError) throw updateError;
    }
  }

  // Reload raw materials in memory so switching to the Raw Materials tab shows updated stock immediately
  const { data: refreshedMaterials, error: refreshError } = await supabase
    .from('raw_materials')
    .select('*');
  if (!refreshError && Array.isArray(refreshedMaterials)) {
    state.materials = refreshedMaterials.map(normalizeRawMaterial);
    state.materialCategories = [...new Set(state.materials.map(material => material.category))].sort();
  }
}

async function persistFinishedGoodsVariations(productId, variations, previousVariations = []) {
  const prevById = new Map(previousVariations.map(v => [String(v.id), v]));
  const existingRows = variations.filter(v => Number.isFinite(Number(v.id)));
  const newRows = variations.filter(v => !Number.isFinite(Number(v.id)));

  for (const v of existingRows) {
    const prev = prevById.get(String(v.id));
    const prevStock = prev ? Number(prev.stock) || 0 : 0;
    const changeType = v.stock > prevStock ? 'production' : 'adjustment';
    const usedRpc = await updateStockWithReason(
      'update_finished_good_stock',
      v.id,
      v.stock,
      changeType,
      changeType === 'production' ? `Produced ${v.stock - prevStock} unit(s)` : 'Inventory adjustment'
    );

    if (!usedRpc || (prev && prev.name !== v.name)) {
      const patch = usedRpc
        ? { variation_name: v.name }
        : { variation_name: v.name, variation_quantity: v.stock };
      const { error } = await supabase
        .from('finished_goods')
        .update(patch)
        .eq('id', Number(v.id));
      if (error) throw error;
    }
  }

  if (newRows.length > 0) {
    const insertPayload = newRows.map(v => ({
      product_id: Number(productId),
      variation_name: v.name,
      variation_quantity: v.stock,
      variation_image: v.image || '',
    }));
    const { data: inserted, error } = await supabase
      .from('finished_goods')
      .insert(insertPayload)
      .select('id,product_id,variation_name,variation_quantity,variation_image');
    if (error) throw error;

    let idx = 0;
    return variations.map(v => {
      if (Number.isFinite(Number(v.id))) return v;
      const saved = inserted?.[idx++];
      return saved
        ? { id: saved.id, name: saved.variation_name, stock: Number(saved.variation_quantity) || 0, image: saved.variation_image || null }
        : v;
    });
  }

  return variations;
}

/* ----------------------------- Saving ------------------------------ */
async function saveOwner(owner, variations) {
  const total = variations.reduce((sum, v) => sum + v.stock, 0);

  if (owner.kind === 'product') {
    const producedUnits = getProducedUnitIncrease(owner.item.variations, variations);
    const savedVariations = await persistFinishedGoodsVariations(
      owner.item.productId,
      variations,
      owner.item.variations
    );

    await deductRawMaterialsForProduction(owner.item.productId, producedUnits);

    const updatedProduct = {
      ...owner.item,
      variations: savedVariations,
      stock: total,
    };
    replaceItem(state.products, 'sku', updatedProduct);
  } else {
    const prevStock = Number(owner.item.currentStock) || 0;
    const changeType = total > prevStock ? 'restock' : 'adjustment';
    const updatedItem = {
      ...owner.item,
      variations,
      currentStock: total,
      status: getStockStatus(total, owner.item.reorderLevel),
    };
    const usedRpc = total !== prevStock
      ? await updateStockWithReason(
          'update_raw_material_stock',
          owner.item.id,
          total,
          changeType,
          changeType === 'restock' ? `Restocked ${total - prevStock} unit(s)` : 'Inventory adjustment'
        )
      : false;

    const dbPatch = usedRpc
      ? {
          material_variation: variations.map(v => v.name).join(', '),
          status: updatedItem.status,
        }
      : {
          variation_quantity: total,
          material_variation: variations.map(v => v.name).join(', '),
          status: updatedItem.status,
        };
    const { error } = await supabase
      .from('raw_materials')
      .update(dbPatch)
      .eq('id', owner.item.id);
    if (error) throw error;
    replaceItem(state.materials, 'id', updatedItem);
  }
}

function replaceItem(list, key, item) {
  const i = list.findIndex(existing => existing[key] === item[key]);
  if (i >= 0) list[i] = item;
}

function findOwner(id) {
  const owner = isProductSection()
    ? state.products.find(p => p.sku === id)
    : state.materials.find(m => m.id === id);
  if (!owner) return null;
  return { kind: isProductSection() ? 'product' : 'material', item: owner };
}

/* ----------------------------- Modals ------------------------------ */
const editModal = $('#editModal');
const removeModal = $('#removeModal');
const editVarTabs = $('#editVarTabs');
const editVarPaneProduct = $('#editVarPaneProduct');
const editVarPaneMaterials = $('#editVarPaneMaterials');
const editVarImageField = $('#editVarImageField');
const editVarImageInput = $('#editVarImageInput');
const editVarImagePreview = $('#editVarImagePreview');
const editVarImagePlaceholder = $('#editVarImagePlaceholder');
const editStockField = $('#editStockField');
const editVarMaterialOptions = $('#editVarMaterialOptions');
const editVarMaterialCards = $('#editVarMaterialCards');
const editVarMatHint = $('#editVarMatHint');

let editVarPendingImageData = null; // null = keep existing; string = new data URL
let editVarMaterialsMap = new Map(); // materialId -> Array<{ color, quantity }>
let editVarOtherRows = []; // other variations' rows in materials_required to preserve on save

function setEditVarTab(tabName) {
  const isMaterials = tabName === 'materials';
  if (editVarPaneProduct) editVarPaneProduct.hidden = isMaterials;
  if (editVarPaneMaterials) editVarPaneMaterials.hidden = !isMaterials;
  document.querySelectorAll('#editVarTabs .inv-dialog-tab').forEach(btn => {
    const active = btn.dataset.editTab === tabName;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  });
}

if (editVarTabs) {
  editVarTabs.addEventListener('click', event => {
    const btn = event.target.closest('button[data-edit-tab]');
    if (!btn) return;
    setEditVarTab(btn.dataset.editTab);
  });
}

if (editVarImageInput) {
  editVarImageInput.addEventListener('change', () => {
    const file = editVarImageInput.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      editVarPendingImageData = String(reader.result || '');
      if (editVarImagePreview) {
        editVarImagePreview.src = editVarPendingImageData;
        editVarImagePreview.hidden = false;
      }
      if (editVarImagePlaceholder) editVarImagePlaceholder.hidden = true;
    };
    reader.readAsDataURL(file);
  });
}

function getRawMaterialColorsForEdit(mat) {
  return (mat.variations || []).map(v => String(v.name || '').trim()).filter(Boolean);
}

function renderEditVarMaterialOptions() {
  if (!editVarMaterialOptions) return;
  editVarMaterialOptions.replaceChildren();

  if (!state.materials.length) {
    editVarMaterialOptions.innerHTML = '<p class="muted-sm">No raw materials available.</p>';
    return;
  }

  state.materials.forEach(mat => {
    const matId = String(mat.id);
    const label = document.createElement('label');
    label.className = 'inv-mat-option';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = editVarMaterialsMap.has(matId);
    cb.addEventListener('change', () => {
      if (cb.checked) {
        if (!editVarMaterialsMap.has(matId)) {
          const colors = getRawMaterialColorsForEdit(mat);
          editVarMaterialsMap.set(matId, [{ color: colors.length === 1 ? colors[0] : '', quantity: '1' }]);
        }
      } else {
        editVarMaterialsMap.delete(matId);
      }
      renderEditVarMaterialCards();
    });
    const span = document.createElement('span');
    span.textContent = mat.name;
    label.append(cb, span);
    editVarMaterialOptions.appendChild(label);
  });
}

function renderEditVarMaterialCards() {
  if (!editVarMaterialCards) return;
  editVarMaterialCards.replaceChildren();

  const selectedMats = state.materials.filter(m => editVarMaterialsMap.has(String(m.id)));
  if (selectedMats.length === 0) {
    const p = document.createElement('p');
    p.className = 'muted-sm';
    p.textContent = 'Tick raw materials on the left to assign them to this variation.';
    editVarMaterialCards.appendChild(p);
    return;
  }

  selectedMats.forEach(mat => {
    const matId = String(mat.id);
    const rowsState = editVarMaterialsMap.get(matId) || [];
    const colors = getRawMaterialColorsForEdit(mat);

    const card = document.createElement('div');
    card.className = 'inv-mat-card';

    const head = document.createElement('div');
    head.className = 'inv-mat-card__head';
    const title = document.createElement('span');
    title.className = 'inv-mat-card__name';
    title.textContent = mat.name;
    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'inv-mat-card__add';
    addBtn.textContent = 'Add Color';
    head.append(title, addBtn);

    const rowsWrap = document.createElement('div');
    rowsWrap.className = 'inv-mat-rows';

    function syncRemoveButtons() {
      rowsWrap.querySelectorAll('.inv-mat-row__rm').forEach(btn => {
        btn.hidden = rowsState.length <= 1;
      });
    }

    function appendRow(rowObj) {
      const rowEl = document.createElement('div');
      rowEl.className = 'inv-mat-row';

      const colorWrap = document.createElement('div');
      colorWrap.className = 'field';
      const colorLbl = document.createElement('label');
      colorLbl.textContent = 'Color';
      const select = document.createElement('select');
      select.className = 'select input';
      if (colors.length === 0) {
        select.appendChild(new Option('No Color', ''));
        select.disabled = true;
      } else {
        const ph = new Option('Select Color', '');
        ph.disabled = true;
        select.appendChild(ph);
        colors.forEach(c => select.appendChild(new Option(c, c)));
        select.value = rowObj.color || '';
      }
      select.addEventListener('change', () => { rowObj.color = select.value; });
      colorWrap.append(colorLbl, select);

      const qtyWrap = document.createElement('div');
      qtyWrap.className = 'field';
      const qtyLbl = document.createElement('label');
      qtyLbl.textContent = 'Quantity';
      const qtyInner = document.createElement('div');
      qtyInner.className = 'inv-mat-row__qty';
      const qtyInput = document.createElement('input');
      qtyInput.type = 'number';
      qtyInput.className = 'input';
      qtyInput.min = '0';
      qtyInput.step = '1';
      qtyInput.value = String(rowObj.quantity ?? '0');
      qtyInput.addEventListener('input', () => { rowObj.quantity = qtyInput.value; });
      const unitSpan = document.createElement('span');
      unitSpan.className = 'inv-mat-row__unit';
      unitSpan.textContent = mat.unit || 'pcs';
      qtyInner.append(qtyInput, unitSpan);
      qtyWrap.append(qtyLbl, qtyInner);

      const rmBtn = document.createElement('button');
      rmBtn.type = 'button';
      rmBtn.className = 'inv-mat-row__rm';
      rmBtn.title = 'Remove color';
      rmBtn.textContent = '×';
      rmBtn.addEventListener('click', () => {
        const idx = rowsState.indexOf(rowObj);
        if (idx >= 0) rowsState.splice(idx, 1);
        rowEl.remove();
        syncRemoveButtons();
      });

      rowEl.append(colorWrap, qtyWrap, rmBtn);
      rowsWrap.appendChild(rowEl);
    }

    addBtn.addEventListener('click', () => {
      const next = { color: '', quantity: '1' };
      rowsState.push(next);
      appendRow(next);
      syncRemoveButtons();
    });

    rowsState.forEach(appendRow);
    syncRemoveButtons();

    card.append(head, rowsWrap);
    editVarMaterialCards.appendChild(card);
  });
}

async function loadVariationMaterialsForEdit(product, variationName) {
  editVarMaterialsMap = new Map();
  editVarOtherRows = [];
  if (editVarMaterialCards) editVarMaterialCards.innerHTML = '<p class="muted-sm">Loading materials…</p>';
  if (editVarMaterialOptions) editVarMaterialOptions.innerHTML = '';

  const { data, error } = await supabase
    .from(MATERIALS_REQUIRED_TABLE)
    .select('requirement_id,product_id,material_id,material_name,color,quantity_required,unit')
    .eq('product_id', product.productId)
    .order('requirement_id', { ascending: true });

  if (error) {
    if (editVarMaterialCards) editVarMaterialCards.innerHTML = '<p class="form-error">Could not load materials.</p>';
    return;
  }

  const targetKey = String(variationName || '').trim().toLowerCase();
  const isCustom = Boolean(product.customizable);

  (data || []).forEach(r => {
    const rawName = String(r.material_name || '');
    const m = rawName.match(/\s*\[([^\]]+)\]\s*$/);
    const taggedVar = m ? m[1].trim().toLowerCase() : '';
    const belongsToThis = isCustom
      ? (!taggedVar || taggedVar === targetKey)
      : (taggedVar === targetKey || !taggedVar);

    if (belongsToThis) {
      const matId = String(r.material_id);
      const list = editVarMaterialsMap.get(matId) || [];
      list.push({
        color: r.color || '',
        quantity: r.quantity_required != null ? String(r.quantity_required) : '0',
      });
      editVarMaterialsMap.set(matId, list);
    } else {
      editVarOtherRows.push({
        product_id: r.product_id,
        material_id: String(r.material_id),
        material_name: r.material_name,
        color: r.color || null,
        quantity_required: Number(r.quantity_required) || 0,
        unit: r.unit || 'pcs',
      });
    }
  });

  renderEditVarMaterialOptions();
  renderEditVarMaterialCards();
}

function openModal(modal) { modal.hidden = false; }
function closeModal(modal) {
  modal.hidden = true;
  if (modal === editModal) {
    state.editTarget = null;
    editVarPendingImageData = null;
  }
  if (modal === removeModal) state.removeTarget = null;
}

function openEdit(owner, index) {
  const variation = owner.item.variations[index];
  const isProduct = owner.kind === 'product';
  const isCustomized = isProduct && Boolean(owner.item.customizable);

  state.editTarget = { owner, index };
  editVarPendingImageData = null;
  if (editVarImageInput) editVarImageInput.value = '';

  $('#editTitle').textContent = `Edit Variation · ${owner.item.name}`;
  $('#editNameLabel').textContent = isCustomized ? 'Part Name' : 'Variation Name';
  $('#editName').value = variation.name;
  $('#editStock').value = variation.stock;
  $('#editError').hidden = true;

  // Toggle tabs (Product + Materials for products; Product only for raw materials)
  if (editVarTabs) editVarTabs.hidden = !isProduct;
  setEditVarTab('product');

  // Toggle image field (shown for Pre-Made Goods only)
  const showImage = isProduct && !isCustomized;
  if (editVarImageField) editVarImageField.hidden = !showImage;
  const topWrap = editModal.querySelector('.edit-var-top');
  if (topWrap) topWrap.classList.toggle('no-image', !showImage);
  if (showImage) {
    const imgUrl = variation.image || '';
    if (imgUrl && editVarImagePreview && editVarImagePlaceholder) {
      editVarImagePreview.src = imgUrl;
      editVarImagePreview.hidden = false;
      editVarImagePlaceholder.hidden = true;
    } else if (editVarImagePreview && editVarImagePlaceholder) {
      editVarImagePreview.removeAttribute('src');
      editVarImagePreview.hidden = true;
      editVarImagePlaceholder.hidden = false;
    }
  }

  // Hide Stock input for Customized Goods (Made to Order)
  if (editStockField) editStockField.hidden = isCustomized;

  if (isProduct) {
    if (editVarMatHint) {
      editVarMatHint.textContent = `Assigning materials to: ${variation.name} ${owner.item.name}`;
    }
    loadVariationMaterialsForEdit(owner.item, variation.name);
  }

  openModal(editModal);
  $('#editName').focus();
}

function openRemove(owner, index) {
  const variation = owner.item.variations[index];
  state.removeTarget = { owner, index };
  const only = owner.item.variations.length <= 1;
  $('#removeText').innerHTML =
    `Remove <strong>${escapeHtml(variation.name)}</strong> from <strong>${escapeHtml(owner.item.name)}</strong>?` +
    (only ? '<span class="remove-warning">This is the only variation — the whole item will be removed.</span>' : '');
  $('#removeError').hidden = true;
  openModal(removeModal);
}

async function submitEdit() {
  if (!state.editTarget) return;
  const { owner, index } = state.editTarget;
  const isProduct = owner.kind === 'product';
  const isCustomized = isProduct && Boolean(owner.item.customizable);
  const name = $('#editName').value.trim();
  const stockValue = $('#editStock').value.trim();
  const stock = isCustomized ? 0 : (stockValue === '' ? 0 : Number(stockValue));
  const button = $('#editSave');

  if (!isCustomized && (!Number.isInteger(stock) || stock < 0)) {
    const error = $('#editError');
    error.textContent = 'Enter a whole-number stock quantity.';
    error.hidden = false;
    return;
  }

  button.disabled = true;
  try {
    const resolvedName = name || owner.item.variations[index].name;
    const variations = owner.item.variations.map((v, i) => {
      if (i !== index) return v;
      return {
        ...v,
        name: resolvedName,
        stock,
        image: editVarPendingImageData !== null ? editVarPendingImageData : v.image,
      };
    });
    await saveOwner(owner, variations);

    // Sync variation materials for products
    if (isProduct) {
      const nextRowsForThisVar = [];
      state.materials.forEach(mat => {
        const matId = String(mat.id);
        const entries = editVarMaterialsMap.get(matId);
        if (!entries || !entries.length) return;
        entries.forEach(entry => {
          const qty = Math.max(0, Math.round(Number(entry.quantity) || 0));
          const color = entry.color ? String(entry.color).trim() : null;
          if (!color && qty <= 0) return;
          nextRowsForThisVar.push({
            product_id: Number(owner.item.productId),
            material_id: matId,
            material_name: isCustomized ? mat.name : `${mat.name} [${resolvedName}]`,
            color,
            quantity_required: qty,
            unit: mat.unit || 'pcs',
          });
        });
      });

      const allRows = [...editVarOtherRows, ...nextRowsForThisVar];
      const { error: delErr } = await supabase
        .from(MATERIALS_REQUIRED_TABLE)
        .delete()
        .eq('product_id', owner.item.productId);
      if (delErr) throw delErr;

      if (allRows.length > 0) {
        const { error: insErr } = await supabase
          .from(MATERIALS_REQUIRED_TABLE)
          .insert(allRows);
        if (insErr) throw insErr;
      }
    }

    if (typeof window.refreshLowStockAlerts === 'function') window.refreshLowStockAlerts();
    closeModal(editModal);
    renderTable();
  } catch (error) {
    const el = $('#editError');
    el.textContent = `Couldn't save changes. ${error.message}`;
    el.hidden = false;
  } finally {
    button.disabled = false;
  }
}

async function submitRemove() {
  if (!state.removeTarget) return;
  const { owner, index } = state.removeTarget;
  const button = $('#removeConfirm');

  button.disabled = true;
  try {
    if (owner.item.variations.length <= 1) {
      if (owner.kind === 'product') {
        await request(`${API.products}/${encodeURIComponent(owner.item.sku)}`, { method: 'DELETE' });
        state.products = state.products.filter(p => p.sku !== owner.item.sku);
      } else {
        const { error } = await supabase
          .from('raw_materials')
          .delete()
          .eq('id', owner.item.id);
        if (error) throw error;
        state.materials = state.materials.filter(m => m.id !== owner.item.id);
      }
    } else {
      const targetVariation = owner.item.variations[index];
      if (owner.kind === 'product' && Number.isFinite(Number(targetVariation?.id))) {
        const { error } = await supabase
          .from('finished_goods')
          .delete()
          .eq('id', Number(targetVariation.id));
        if (error) throw error;
      }
      await saveOwner(owner, owner.item.variations.filter((_, i) => i !== index));
    }
    if (typeof window.refreshLowStockAlerts === 'function') window.refreshLowStockAlerts();
    closeModal(removeModal);
    renderTable();
  } catch (error) {
    const el = $('#removeError');
    el.textContent = `Couldn't remove this variation. ${error.message}`;
    el.hidden = false;
  } finally {
    button.disabled = false;
  }
}

/* ----------------------------- Events ------------------------------ */
const addMaterialModal = $('#addMaterialModal');
const colorCheckboxGrid = $('#colorCheckboxGrid');
const colorFieldsList = $('#colorFieldsList');

const DEFAULT_MATERIAL_CATEGORIES = ['Yarn', 'Thread', 'Filling', 'Accessories'];
const NO_COLOR_OPTION = 'No Color';
const DEFAULT_COLORS = [
  NO_COLOR_OPTION,
  'Pink', 'Red', 'Orange',
  'Yellow', 'Green', 'Blue',
  'Light Blue', 'Purple', 'Brown',
  'Black', 'White', 'Grey',
];

const addMaterialForm = {
  colors: [...DEFAULT_COLORS],
  checked: new Set(),
  quantities: new Map(),   // color -> last typed quantity, kept if a box is unchecked then rechecked
  reorders: new Map(),     // color -> last typed re-order level
  image: null,             // compressed data URL
};

const sameText = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

function showAddMaterialError(message, focusEl) {
  const el = $('#addMaterialError');
  el.textContent = message;
  el.hidden = false;
  if (focusEl) {
    focusEl.classList.add('is-invalid');
    focusEl.focus?.();
  }
}

function clearAddMaterialErrors() {
  $('#addMaterialError').hidden = true;
  addMaterialModal.querySelectorAll('.is-invalid').forEach(el => el.classList.remove('is-invalid'));
}

/* Category select: built-in categories + any already used in the database */
function renderMaterialCategoryOptions(selected = '') {
  const categories = [...new Set([
    ...DEFAULT_MATERIAL_CATEGORIES,
    ...state.materialCategories.filter(c => c && c !== 'Uncategorized'),
  ])];
  $('#addMaterialCategory').innerHTML =
    '<option value="" disabled>Select Category</option>' +
    categories.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
  $('#addMaterialCategory').value = selected;
}

function addNewCategory() {
  const input = $('#newCategoryInput');
  const name = input.value.trim();
  if (!name) { input.focus(); return; }
  const select = $('#addMaterialCategory');
  const existing = Array.from(select.options).find(o => o.value && sameText(o.value, name));
  if (existing) {
    select.value = existing.value;
  } else {
    select.add(new Option(name, name));
    select.value = name;
  }
  input.value = '';
  $('#newCategoryRow').hidden = true;
  select.classList.remove('is-invalid');
}

/* Color checkboxes */
const selectAllColorsCheckbox = $('#addMaterialSelectAllColors');
const bulkColorBar = $('#bulkColorBar');
const bulkColorQty = $('#bulkColorQty');
const bulkColorReorder = $('#bulkColorReorder');
const bulkColorApply = $('#bulkColorApply');

function getSelectableColorOptions() {
  return addMaterialForm.colors.filter(c => !sameText(c, NO_COLOR_OPTION));
}

function updateSelectAllColorsState() {
  if (!selectAllColorsCheckbox) return;
  const selectable = getSelectableColorOptions();
  const selectedCount = selectable.filter(c => addMaterialForm.checked.has(c)).length;
  selectAllColorsCheckbox.checked = selectable.length > 0 && selectedCount === selectable.length;
  selectAllColorsCheckbox.indeterminate = selectedCount > 0 && selectedCount < selectable.length;
}

function renderColorCheckboxes() {
  colorCheckboxGrid.innerHTML = addMaterialForm.colors.map((color, i) => `
    <label class="color-checkbox">
      <input type="checkbox" value="${escapeHtml(color)}" id="color-${i}" ${addMaterialForm.checked.has(color) ? 'checked' : ''}>
      <span>${escapeHtml(color)}</span>
    </label>`).join('');
  updateSelectAllColorsState();
}

function renderColorFields() {
  // Keep the order of the checkbox grid, not the order they were ticked.
  const selected = addMaterialForm.colors.filter(color => addMaterialForm.checked.has(color));
  if (bulkColorBar) {
    bulkColorBar.hidden = selected.length < 2;
  }
  colorFieldsList.innerHTML = selected.map((color, i) => `
    <div class="color-stock-card">
      <span class="color-stock-name">${escapeHtml(color)}</span>
      <label class="color-stock-field color-unit-field" for="qty-${i}">
        Quantity
        <input id="qty-${i}" class="input color-qty" type="number" min="0" step="1"
          data-color="${escapeHtml(color)}" value="${escapeHtml(addMaterialForm.quantities.get(color) ?? 0)}">
      </label>
      <label class="color-stock-field color-unit-field" for="reorder-${i}">
        Re-Order
        <input id="reorder-${i}" class="input color-reorder" type="number" min="0" step="1"
          data-color="${escapeHtml(color)}" value="${escapeHtml(addMaterialForm.reorders.get(color) ?? 0)}">
      </label>
    </div>`).join('');
}

if (selectAllColorsCheckbox) {
  selectAllColorsCheckbox.addEventListener('change', () => {
    const selectable = getSelectableColorOptions();
    addMaterialForm.checked.clear();
    if (selectAllColorsCheckbox.checked) {
      selectable.forEach(c => addMaterialForm.checked.add(c));
    }
    colorCheckboxGrid.classList.remove('is-invalid');
    renderColorCheckboxes();
    renderColorFields();
  });
}

if (bulkColorApply) {
  bulkColorApply.addEventListener('click', () => {
    const qtyRaw = bulkColorQty.value.trim();
    const reorderRaw = bulkColorReorder.value.trim();
    if (qtyRaw === '' && reorderRaw === '') {
      bulkColorQty.focus();
      return;
    }
    if (qtyRaw !== '') {
      const q = Number(qtyRaw);
      if (!Number.isInteger(q) || q < 0) {
        showAddMaterialError('Bulk Quantity must be a whole number (0 or more).', bulkColorQty);
        return;
      }
    }
    if (reorderRaw !== '') {
      const r = Number(reorderRaw);
      if (!Number.isInteger(r) || r < 0) {
        showAddMaterialError('Bulk Re-Order must be a whole number (0 or more).', bulkColorReorder);
        return;
      }
    }
    clearAddMaterialErrors();
    const selected = addMaterialForm.colors.filter(color => addMaterialForm.checked.has(color));
    selected.forEach(color => {
      if (qtyRaw !== '') addMaterialForm.quantities.set(color, qtyRaw);
      if (reorderRaw !== '') addMaterialForm.reorders.set(color, reorderRaw);
    });
    renderColorFields();
  });
}

colorCheckboxGrid.addEventListener('change', event => {
  const box = event.target.closest('input[type="checkbox"]');
  if (!box) return;
  if (box.checked) {
    if (sameText(box.value, NO_COLOR_OPTION)) {
      addMaterialForm.checked.clear();
      addMaterialForm.checked.add(box.value);
      renderColorCheckboxes();
    } else {
      addMaterialForm.checked.delete(NO_COLOR_OPTION);
      addMaterialForm.checked.add(box.value);
      const noColorBox = Array.from(colorCheckboxGrid.querySelectorAll('input[type="checkbox"]'))
        .find(input => sameText(input.value, NO_COLOR_OPTION));
      if (noColorBox) noColorBox.checked = false;
    }
  } else {
    addMaterialForm.checked.delete(box.value);
  }
  colorCheckboxGrid.classList.remove('is-invalid');
  updateSelectAllColorsState();
  renderColorFields();
});

colorFieldsList.addEventListener('input', event => {
  const input = event.target;
  if (input.classList.contains('color-qty')) addMaterialForm.quantities.set(input.dataset.color, input.value);
  if (input.classList.contains('color-reorder')) addMaterialForm.reorders.set(input.dataset.color, input.value);
});

function addNewColor() {
  const input = $('#newColorInput');
  const name = input.value.trim();
  if (!name) { input.focus(); return; }
  const existing = addMaterialForm.colors.find(c => sameText(c, name));
  const color = existing || name;
  if (!existing) addMaterialForm.colors.push(color);
  if (!sameText(color, NO_COLOR_OPTION)) {
    addMaterialForm.checked.delete(NO_COLOR_OPTION);
  } else {
    addMaterialForm.checked.clear();
  }
  addMaterialForm.checked.add(color);       // a new color is ticked straight away
  input.value = '';
  $('#newColorRow').hidden = true;
  if (bulkColorQty) bulkColorQty.value = '';
  if (bulkColorReorder) bulkColorReorder.value = '';
  renderColorCheckboxes();
  renderColorFields();
  colorFieldsList.querySelector(`.color-qty[data-color="${CSS.escape(color)}"]`)?.focus();
}

/* Image: shrink to max 400px JPEG so it fits comfortably in a table column */
function compressImage(file, maxSize = 400) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('That file is not a supported image.'));
      img.onload = () => {
        const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.8));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function setImagePreview(dataUrl) {
  addMaterialForm.image = dataUrl;
  const preview = $('#addMaterialImagePreview');
  preview.hidden = !dataUrl;
  $('#addMaterialImagePlaceholder').hidden = Boolean(dataUrl);
  if (dataUrl) preview.src = dataUrl;
  else preview.removeAttribute('src');
}

$('#addMaterialImage').addEventListener('change', async event => {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    setImagePreview(await compressImage(file));
    clearAddMaterialErrors();
  } catch (error) {
    setImagePreview(null);
    showAddMaterialError(error.message);
  }
});

function renderMaterialSupplierOptions(selected = '') {
  const select = $('#addMaterialSupplier');
  if (!select) return;
  const names = [...new Set(
    state.suppliers
      .map(s => String(s.supplier_name || '').trim())
      .filter(Boolean)
  )].sort((a, b) => a.localeCompare(b));

  const placeholder = names.length ? 'Select Supplier' : 'No suppliers available';
  select.innerHTML = `<option value="" disabled${selected ? '' : ' selected'}>${placeholder}</option>` +
    names.map(name => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`).join('');
  select.value = selected && names.includes(selected) ? selected : '';
  select.classList.remove('is-invalid');
}

/* Open / reset */
let editingMaterialId = null;

function resetAddMaterialForm() {
  editingMaterialId = null;
  $('#addMaterialTitle').textContent = 'Add New Raw Material';
  $('#addMaterialSave').textContent = 'Save Material';
  $('#addMaterialSku').value = '';
  $('#addMaterialName').value = '';
  renderMaterialCategoryOptions('');
  renderMaterialSupplierOptions('');
  $('#addMaterialPrice').value = '0';
  $('#addMaterialUnit').value = '';
  $('#addMaterialImage').value = '';
  $('#newCategoryInput').value = '';
  $('#newColorInput').value = '';
  $('#newCategoryRow').hidden = true;
  $('#newColorRow').hidden = true;
  setImagePreview(null);
  addMaterialForm.colors = [...DEFAULT_COLORS];
  addMaterialForm.checked.clear();
  addMaterialForm.quantities.clear();
  addMaterialForm.reorders.clear();
  if (bulkColorQty) bulkColorQty.value = '';
  if (bulkColorReorder) bulkColorReorder.value = '';
  renderColorCheckboxes();
  renderColorFields();
  clearAddMaterialErrors();
}

function openAddMaterialModal() {
  resetAddMaterialForm();
  addMaterialModal.hidden = false;
  $('#addMaterialSku').focus();
}

function openEditMaterialModal(material) {
  if (!material) return;
  resetAddMaterialForm();
  editingMaterialId = material.id;
  $('#addMaterialTitle').textContent = 'Edit Material Details';
  $('#addMaterialSave').textContent = 'Save Changes';

  $('#addMaterialSku').value = material.sku || '';
  $('#addMaterialName').value = material.name || '';
  renderMaterialCategoryOptions(material.category || '');
  renderMaterialSupplierOptions(material.supplier || '');
  $('#addMaterialPrice').value = material.price != null ? String(material.price) : '0';
  $('#addMaterialUnit').value = material.unit || '';
  setImagePreview(material.image || null);

  const existingVariations = Array.isArray(material.variations) ? material.variations : [];
  const defaultReorderPerVar = existingVariations.length
    ? Math.max(0, Math.round((Number(material.reorderLevel) || 0) / existingVariations.length))
    : 0;

  existingVariations.forEach(v => {
    const name = String(v.name || '').trim();
    if (!name) return;
    if (!addMaterialForm.colors.some(c => sameText(c, name))) {
      addMaterialForm.colors.push(name);
    }
    const canonical = addMaterialForm.colors.find(c => sameText(c, name)) || name;
    addMaterialForm.checked.add(canonical);
    addMaterialForm.quantities.set(canonical, Number(v.stock) || 0);
    addMaterialForm.reorders.set(canonical, v.reorderLevel != null ? Number(v.reorderLevel) : defaultReorderPerVar);
  });

  if (bulkColorQty) bulkColorQty.value = '';
  if (bulkColorReorder) bulkColorReorder.value = '';
  renderColorCheckboxes();
  renderColorFields();
  addMaterialModal.hidden = false;
  $('#addMaterialName').focus();
}

/* Save */
const REQUIRED_MATERIAL_FIELDS = { SKU: ['material_SKU', 'material_sku', 'sku'] };

async function getRawMaterialColumns() {
  const { data, error } = await supabase.from('raw_materials').select('*').limit(1);
  if (error || !data?.length) return null;
  return Object.keys(data[0]);
}

function matchPayloadToColumns(payload, columns) {
  const matched = {};
  const dropped = [];
  Object.entries(payload).forEach(([key, value]) => {
    const column = columns.find(c => c.toLowerCase() === key.toLowerCase());
    if (column) matched[column] = value;
    else dropped.push(key);
  });
  return { matched, dropped };
}

async function insertRawMaterial(payload) {
  const cleanSku = String(payload.material_SKU ?? '').trim();
  if (!cleanSku) {
    throw new Error('SKU cannot be empty.');
  }

  let attemptPayload = { ...payload, material_SKU: cleanSku };
  const dropped = [];
  const columns = await getRawMaterialColumns();
  if (columns) {
    const result = matchPayloadToColumns(attemptPayload, columns);
    attemptPayload = {
      ...result.matched,
      material_SKU: cleanSku,
    };
    dropped.push(...result.dropped);
  }

  const assertRequired = () => {
    const hasSku = Boolean(String(attemptPayload.material_SKU ?? '').trim());
    if (!hasSku) {
      const lost = Object.entries(REQUIRED_MATERIAL_FIELDS)
        .find(([, keys]) => keys.every(key => dropped.includes(key)));
      if (lost) {
        throw new Error(`The raw_materials table has no column for the ${lost[0]} (expected "${lost[1][0]}").`);
      }
    }
  };
  assertRequired();

  for (let attempt = 0; attempt < 20; attempt += 1) {
    const { data, error } = await supabase
      .from('raw_materials')
      .insert([attemptPayload])
      .select('*');

    if (!error) {
      if (dropped.length) console.warn('raw_materials has no column(s) for:', dropped.join(', '));
      return data?.[0] || attemptPayload;
    }

    const missing = String(error.message || '').match(/Could not find the '([^']+)' column/i);
    if (missing && Object.prototype.hasOwnProperty.call(attemptPayload, missing[1])) {
      delete attemptPayload[missing[1]];
      dropped.push(missing[1]);
      assertRequired();
      continue;
    }
    throw error;
  }
  throw new Error('Supabase rejected too many raw-material fields.');
}

async function updateRawMaterial(id, payload) {
  const cleanSku = String(payload.material_SKU ?? '').trim();
  if (!cleanSku) throw new Error('SKU cannot be empty.');

  let attemptPayload = { ...payload, material_SKU: cleanSku };
  const columns = await getRawMaterialColumns();
  if (columns) {
    const result = matchPayloadToColumns(attemptPayload, columns);
    attemptPayload = { ...result.matched, material_SKU: cleanSku };
  }

  for (let attempt = 0; attempt < 20; attempt += 1) {
    const { data, error } = await supabase
      .from('raw_materials')
      .update(attemptPayload)
      .eq('id', id)
      .select('*');

    if (!error) return data?.[0] || attemptPayload;

    const missing = String(error.message || '').match(/Could not find the '([^']+)' column/i);
    if (missing && Object.prototype.hasOwnProperty.call(attemptPayload, missing[1])) {
      delete attemptPayload[missing[1]];
      continue;
    }
    throw error;
  }
  throw new Error('Supabase rejected too many raw-material fields.');
}

async function saveNewRawMaterial() {
  clearAddMaterialErrors();
  const skuInput = $('#addMaterialSku');
  const nameInput = $('#addMaterialName');
  const categorySelect = $('#addMaterialCategory');
  const supplierSelect = $('#addMaterialSupplier');
  const priceInput = $('#addMaterialPrice');

  const sku = skuInput.value.trim();
  const name = nameInput.value.trim();
  const category = categorySelect.value;
  const supplier = supplierSelect.value;
  const price = Number(priceInput.value);
  const unit = $('#addMaterialUnit').value.trim();
  const isEdit = editingMaterialId != null;

  if (!sku) return showAddMaterialError('Enter a SKU.', skuInput);
  if (state.materials.some(m => (!isEdit || String(m.id) !== String(editingMaterialId)) && sameText(m.sku || m.id, sku))) {
    return showAddMaterialError(`SKU ${sku} is already used by another material.`, skuInput);
  }
  if (!name) return showAddMaterialError('Enter a material name.', nameInput);
  if (!category) return showAddMaterialError('Select a category.', categorySelect);
  if (!isEdit && !supplier) return showAddMaterialError('Select a supplier.', supplierSelect);
  if (!Number.isFinite(price) || price < 0) return showAddMaterialError('Price must be 0 or more.', priceInput);

  const qtyInputs = Array.from(colorFieldsList.querySelectorAll('.color-qty'));
  if (!qtyInputs.length) {
    colorCheckboxGrid.classList.add('is-invalid');
    return showAddMaterialError('Tick at least one color variation.', colorCheckboxGrid.querySelector('input'));
  }
  const notWholeNumber = input => {
    const n = Number(input.value);
    return input.value === '' || !Number.isInteger(n) || n < 0;
  };
  const badQty = qtyInputs.find(notWholeNumber);
  if (badQty) return showAddMaterialError(`Quantity for ${badQty.dataset.color} must be a whole number, 0 or more.`, badQty);
  const reorderInputs = Array.from(colorFieldsList.querySelectorAll('.color-reorder'));
  const badReorder = reorderInputs.find(notWholeNumber);
  if (badReorder) return showAddMaterialError(`Re-Order for ${badReorder.dataset.color} must be a whole number, 0 or more.`, badReorder);

  const variations = qtyInputs.map((input, i) => {
    const qty = Number(input.value);
    const reorder = Number(reorderInputs[i].value);
    const color = input.dataset.color;
    return {
      id: `${sku}-${color}`.toLowerCase().replace(/\s+/g, '-'),
      name: color,
      stock: qty,
      quantity: qty,
      variation_quantity: qty,
      reorder_level: reorder,
    };
  });
  const totalStock = variations.reduce((sum, v) => sum + v.stock, 0);
  // The item-level re-order point is the sum of its colors' re-order points (used for the Total column).
  const reorderLevel = variations.reduce((sum, v) => sum + v.reorder_level, 0);
  const materialStatus = getStockStatus(totalStock, reorderLevel);

  const payload = {
    material_SKU: sku,
    material_name: name,
    material_category: category,
    material_price: Math.round(price),
    're-order_level': Math.round(reorderLevel),
    status: materialStatus,
    material_variation: variations.map(v => v.name).join(', '),
    material_unit: unit || null,
    variation_quantity: totalStock,
    material_image: addMaterialForm.image || null,
  };

  const button = $('#addMaterialSave');
  button.disabled = true;
  button.textContent = 'Saving…';
  try {
    if (isEdit) {
      await updateRawMaterial(editingMaterialId, payload);
    } else {
      await insertRawMaterial(payload);
    }
    editingMaterialId = null;
    closeModal(addMaterialModal);
    await loadData();
    if (typeof window.refreshLowStockAlerts === 'function') window.refreshLowStockAlerts();
  } catch (error) {
    showAddMaterialError(`Couldn't save this raw material. ${error.message}`);
  } finally {
    button.disabled = false;
    button.textContent = editingMaterialId != null ? 'Save Changes' : 'Save Material';
  }
}

function toggleInlineRow(row, input) {
  row.hidden = !row.hidden;
  if (!row.hidden) input.focus();
}

/* ----------------------------- Add / Edit Supplier Modal ------------------------------ */
const addSupplierModal = $('#addSupplierModal');
const supplierNotesInput = $('#addSupplierNotes');
let editingSupplierId = null;

function autoSizeSupplierNotes() {
  if (!supplierNotesInput) return;
  supplierNotesInput.style.height = 'auto';
  supplierNotesInput.style.height = Math.max(80, supplierNotesInput.scrollHeight) + 'px';
}

function insertTextAtCursor(textarea, text) {
  const start = textarea.selectionStart ?? textarea.value.length;
  const end = textarea.selectionEnd ?? textarea.value.length;
  const before = textarea.value.slice(0, start);
  const after = textarea.value.slice(end);
  textarea.value = before + text + after;
  const pos = start + text.length;
  textarea.setSelectionRange(pos, pos);
  autoSizeSupplierNotes();
  textarea.focus();
}

function handleSupplierNotesKeydown(event) {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    const ta = event.target;
    const pos = ta.selectionStart ?? ta.value.length;
    const lineStart = ta.value.lastIndexOf('\n', pos - 1) + 1;
    const currentLine = ta.value.slice(lineStart, pos);
    const bulletMatch = currentLine.match(/^(\s*(?:•|-|\*)\s+)/);
    if (bulletMatch && currentLine.trim().length > 1) {
      insertTextAtCursor(ta, '\n' + bulletMatch[1]);
    } else {
      insertTextAtCursor(ta, '\n');
    }
  }
}

function insertSupplierBullet() {
  if (!supplierNotesInput) return;
  const pos = supplierNotesInput.selectionStart ?? supplierNotesInput.value.length;
  const before = supplierNotesInput.value.slice(0, pos);
  const needsNewline = before.length > 0 && !before.endsWith('\n');
  insertTextAtCursor(supplierNotesInput, (needsNewline ? '\n' : '') + '• ');
}

function openAddSupplierModal() {
  editingSupplierId = null;
  $('#addSupplierTitle').textContent = 'Add New Supplier';
  $('#addSupplierSave').textContent = 'Save Supplier';
  $('#addSupplierCode').value = '';
  $('#addSupplierName').value = '';
  $('#addSupplierContactPerson').value = '';
  $('#addSupplierContactNumber').value = '';
  $('#addSupplierEmail').value = '';
  $('#addSupplierAddress').value = '';
  $('#addSupplierWebsiteLink').value = '';
  $('#addSupplierMaterialFocus').value = '';
  $('#addSupplierPaymentTerms').value = '';
  $('#addSupplierLeadTimeDays').value = '';
  supplierNotesInput.value = '';
  $('#addSupplierError').hidden = true;
  openModal(addSupplierModal);
  autoSizeSupplierNotes();
  $('#addSupplierCode').focus();
}

function openEditSupplierModal(supplier) {
  if (!supplier) return;
  editingSupplierId = supplier.supplier_id;
  $('#addSupplierTitle').textContent = 'Edit Supplier';
  $('#addSupplierSave').textContent = 'Save Changes';
  $('#addSupplierCode').value = supplier.supplier_code || '';
  $('#addSupplierName').value = supplier.supplier_name || '';
  $('#addSupplierContactPerson').value = supplier.contact_person || '';
  $('#addSupplierContactNumber').value = supplier.contact_number || '';
  $('#addSupplierEmail').value = supplier.email || '';
  $('#addSupplierAddress').value = supplier.address || '';
  $('#addSupplierWebsiteLink').value = supplier.website_link || '';
  $('#addSupplierMaterialFocus').value = supplier.material_focus || '';
  $('#addSupplierPaymentTerms').value = supplier.payment_terms || '';
  $('#addSupplierLeadTimeDays').value = supplier.lead_time_days != null ? String(supplier.lead_time_days) : '';
  supplierNotesInput.value = supplier.notes || '';
  $('#addSupplierError').hidden = true;
  openModal(addSupplierModal);
  autoSizeSupplierNotes();
  $('#addSupplierName').focus();
}

async function saveNewSupplier() {
  const errEl = $('#addSupplierError');
  errEl.hidden = true;

  const supplier_code = $('#addSupplierCode').value.trim();
  const supplier_name = $('#addSupplierName').value.trim();
  const contact_person = $('#addSupplierContactPerson').value.trim();
  const contact_number = $('#addSupplierContactNumber').value.trim();
  const email = $('#addSupplierEmail').value.trim();
  const address = $('#addSupplierAddress').value.trim();
  const website_link = $('#addSupplierWebsiteLink').value.trim();
  const material_focus = $('#addSupplierMaterialFocus').value.trim();
  const payment_terms = $('#addSupplierPaymentTerms').value.trim();
  const leadTimeRaw = $('#addSupplierLeadTimeDays').value.trim();
  const notes = supplierNotesInput.value.trim();

  if (!supplier_code) {
    errEl.textContent = 'Enter a supplier code.';
    errEl.hidden = false;
    $('#addSupplierCode').focus();
    return;
  }
  if (!supplier_name) {
    errEl.textContent = 'Enter a supplier name.';
    errEl.hidden = false;
    $('#addSupplierName').focus();
    return;
  }

  let lead_time_days = null;
  if (leadTimeRaw !== '') {
    const parsed = Number(leadTimeRaw);
    if (!Number.isInteger(parsed) || parsed < 0) {
      errEl.textContent = 'Lead time days must be a whole number (0 or greater).';
      errEl.hidden = false;
      $('#addSupplierLeadTimeDays').focus();
      return;
    }
    lead_time_days = parsed;
  }

  const isEdit = editingSupplierId != null;
  const button = $('#addSupplierSave');
  button.disabled = true;
  button.textContent = 'Saving…';
  try {
    const attempt = {
      supplier_code,
      supplier_name,
      contact_person: contact_person || null,
      contact_number: contact_number || null,
      email: email || null,
      address: address || null,
      website_link: website_link || null,
      material_focus: material_focus || null,
      payment_terms: payment_terms || null,
      lead_time_days,
      notes: notes || null,
    };

    for (let i = 0; i < 6; i += 1) {
      const query = isEdit
        ? supabase.from('suppliers').update(attempt).eq('supplier_id', editingSupplierId)
        : supabase.from('suppliers').insert([attempt]);
      const { error } = await query;
      if (!error) break;
      const missing = String(error.message || '').match(/Could not find the '([^']+)' column/i);
      if (missing && Object.prototype.hasOwnProperty.call(attempt, missing[1])) {
        delete attempt[missing[1]];
        continue;
      }
      throw error;
    }

    editingSupplierId = null;
    closeModal(addSupplierModal);
    await loadData();
  } catch (error) {
    errEl.textContent = `Couldn't save supplier. ${error.message}`;
    errEl.hidden = false;
  } finally {
    button.disabled = false;
    button.textContent = editingSupplierId != null ? 'Save Changes' : 'Save Supplier';
  }
}

$('#addSupplierBtn').addEventListener('click', openAddSupplierModal);
$('#addSupplierSave').addEventListener('click', saveNewSupplier);
$('#addSupplierBulletBtn').addEventListener('click', insertSupplierBullet);
supplierNotesInput.addEventListener('input', autoSizeSupplierNotes);
supplierNotesInput.addEventListener('keydown', handleSupplierNotesKeydown);

$('#suppliersGrid').addEventListener('click', async event => {
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  const id = button.dataset.id;

  if (button.dataset.action === 'edit-supplier') {
    const supplier = state.suppliers.find(s => String(s.supplier_id) === String(id));
    if (supplier) openEditSupplierModal(supplier);
    return;
  }

  if (button.dataset.action === 'remove-supplier') {
    if (!window.confirm('Remove this supplier? This cannot be undone.')) return;
    try {
      const { error } = await supabase.from('suppliers').delete().eq('supplier_id', id);
      if (error) throw error;
      await loadData();
    } catch (err) {
      window.alert(`Couldn't remove supplier: ${err.message}`);
    }
  }
});

$('#addMaterialBtn').addEventListener('click', openAddMaterialModal);
$('#addMaterialSave').addEventListener('click', saveNewRawMaterial);
$('#addCategoryToggle').addEventListener('click', () => toggleInlineRow($('#newCategoryRow'), $('#newCategoryInput')));
$('#addColorToggle').addEventListener('click', () => toggleInlineRow($('#newColorRow'), $('#newColorInput')));
$('#newCategoryAdd').addEventListener('click', addNewCategory);
$('#newColorAdd').addEventListener('click', addNewColor);
$('#newCategoryInput').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addNewCategory(); } });
$('#newColorInput').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addNewColor(); } });
addMaterialModal.addEventListener('input', event => event.target.classList?.remove('is-invalid'));
addMaterialModal.addEventListener('change', event => event.target.classList?.remove('is-invalid'));

document.querySelectorAll('.tab').forEach(tab => {
  tab.addEventListener('click', () => {
    state.section = tab.dataset.section;
    state.categoryFilter = 'All';
    state.materialNameFilter = 'All';
    render();
  });
});

$('#categoryFilter').addEventListener('change', event => {
  state.categoryFilter = event.target.value;
  renderFilters();
  renderTable();
});

$('#materialNameFilter').addEventListener('change', event => {
  state.materialNameFilter = event.target.value;
  renderTable();
});

$('#statusFilter').addEventListener('change', event => {
  state.statusFilter = event.target.value;
  renderTable();
});

/* ----------------------------- Full Edit Product Popup & Row Kebab Menu ------------------------------ */
const embedProductOverlay = $('#embedProductOverlay');
const embedProductFrame = $('#embedProductFrame');

function closeEmbedProductOverlay() {
  if (embedProductOverlay) embedProductOverlay.hidden = true;
  if (embedProductFrame) embedProductFrame.src = 'about:blank';
}

function openEditProductModal(product) {
  if (!embedProductOverlay || !embedProductFrame || !product) return;
  embedProductFrame.src = `../Product Management/ProductManagement.html?embedEdit=${encodeURIComponent(product.productId)}`;
  embedProductOverlay.hidden = false;
}

window.addEventListener('message', event => {
  const data = event.data;
  if (!data || data.type !== 'minilikha:embed-product-close') return;
  closeEmbedProductOverlay();
  if (data.saved) {
    loadData();
    if (typeof window.refreshLowStockAlerts === 'function') window.refreshLowStockAlerts();
  }
});

const materialRowMenu = $('#materialRowMenu');
let activeMenuTarget = null;
let activeMenuButton = null;

function closeMaterialMenu() {
  if (materialRowMenu) materialRowMenu.hidden = true;
  if (activeMenuButton) activeMenuButton.setAttribute('aria-expanded', 'false');
  activeMenuTarget = null;
  activeMenuButton = null;
}

function openMaterialMenu(button, owner, index) {
  if (!materialRowMenu) return;
  if (activeMenuButton === button && !materialRowMenu.hidden) {
    closeMaterialMenu();
    return;
  }
  closeMaterialMenu();
  activeMenuTarget = { owner, index };
  activeMenuButton = button;
  button.setAttribute('aria-expanded', 'true');

  const isMaterial = owner.kind === 'material';
  const editMaterialBtn = materialRowMenu.querySelector('[data-menu-action="edit-material"]');
  const editVariationBtn = materialRowMenu.querySelector('[data-menu-action="edit-variation"]');
  if (editMaterialBtn) {
    editMaterialBtn.hidden = false;
    editMaterialBtn.textContent = isMaterial ? 'Edit Material Details' : 'Edit Product Details';
  }
  if (editVariationBtn) editVariationBtn.textContent = 'Edit Variation Details';

  materialRowMenu.hidden = false;
  const rect = button.getBoundingClientRect();
  const menuW = materialRowMenu.offsetWidth || 195;
  const menuH = materialRowMenu.offsetHeight || 120;
  let left = rect.right - menuW;
  let top = rect.bottom + 4;
  if (left < 8) left = 8;
  if (top + menuH > window.innerHeight - 8) {
    top = Math.max(8, rect.top - menuH - 4);
  }
  materialRowMenu.style.left = `${left}px`;
  materialRowMenu.style.top = `${top}px`;
}

if (materialRowMenu) {
  materialRowMenu.addEventListener('click', event => {
    const item = event.target.closest('button[data-menu-action]');
    if (!item || !activeMenuTarget) return;
    const { owner, index } = activeMenuTarget;
    const action = item.dataset.menuAction;
    closeMaterialMenu();

    if (action === 'edit-material') {
      if (owner.kind === 'material') openEditMaterialModal(owner.item);
      else openEditProductModal(owner.item);
    } else if (action === 'edit-variation') {
      openEdit(owner, index);
    } else if (action === 'delete-variation') {
      openRemove(owner, index);
    }
  });
}

document.addEventListener('click', event => {
  if (materialRowMenu && !materialRowMenu.hidden) {
    if (!materialRowMenu.contains(event.target) && !event.target.closest('button[data-action="material-menu"]')) {
      closeMaterialMenu();
    }
  }
});

window.addEventListener('scroll', closeMaterialMenu, true);
window.addEventListener('resize', closeMaterialMenu);

body.addEventListener('click', async event => {
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  if (button.dataset.action === 'remove-supplier') {
    const id = Number(button.dataset.id);
    if (!Number.isFinite(id)) return;
    if (!window.confirm('Remove this supplier? This cannot be undone.')) return;
    try {
      const { error } = await supabase.from('suppliers').delete().eq('supplier_id', id);
      if (error) throw error;
      await loadData();
    } catch (err) {
      window.alert(`Couldn't remove supplier: ${err.message}`);
    }
    return;
  }
  const owner = findOwner(button.dataset.owner);
  if (!owner) return;
  const index = Number(button.dataset.index);
  if (button.dataset.action === 'material-menu') {
    event.stopPropagation();
    openMaterialMenu(button, owner, index);
    return;
  }
  if (button.dataset.action === 'edit') openEdit(owner, index);
  else openRemove(owner, index);
});

[addMaterialModal, addSupplierModal, editModal, removeModal].filter(Boolean).forEach(modal => {
  modal.addEventListener('click', event => {
    if (event.target.closest('[data-close]')) closeModal(modal);
  });
});

document.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  closeMaterialMenu();
  if (!addMaterialModal.hidden) closeModal(addMaterialModal);
  if (!addSupplierModal.hidden) closeModal(addSupplierModal);
  if (embedProductOverlay && !embedProductOverlay.hidden) closeEmbedProductOverlay();
  if (!editModal.hidden) closeModal(editModal);
  if (!removeModal.hidden) closeModal(removeModal);
});

$('#editSave').addEventListener('click', submitEdit);
$('#removeConfirm').addEventListener('click', submitRemove);
[$('#editName'), $('#editStock')].forEach(input =>
  input.addEventListener('keydown', event => { if (event.key === 'Enter') submitEdit(); }));

/* ------------------------------ Init ------------------------------- */
async function loadData() {
  state.loading = true;
  state.loadError = null;
  render();
  try {
    const [finishedGoodsResult, productsResult, materialsResult, suppliersResult, requirementsResult] = await Promise.all([
      supabase
        .from('finished_goods')
        .select('id,product_id,variation_name,variation_quantity,variation_image')
        .order('id'),
      supabase
        .from('product_management')
        .select('product_id,product_sku,product_name,product_category,product_image,product_price,product_description,product_status,lowstock_thereshold,product_variations,customizable'),
      supabase
        .from('raw_materials')
        .select('*'),
      supabase
        .from('suppliers')
        .select('*')
        .order('supplier_id', { ascending: true }),
      supabase
        .from(MATERIALS_REQUIRED_TABLE)
        .select('product_id,material_id,quantity_required'),
    ]);
    if (finishedGoodsResult.error) throw finishedGoodsResult.error;
    if (productsResult.error) throw productsResult.error;
    if (materialsResult.error) throw materialsResult.error;

    state.materials = (materialsResult.data || []).map(normalizeRawMaterial);
    const materialsById = new Map(state.materials.map(m => [String(m.id), m]));
    const unavailableProducts = new Set();
    if (!requirementsResult.error && Array.isArray(requirementsResult.data)) {
      requirementsResult.data.forEach(req => {
        const mat = materialsById.get(String(req.material_id));
        const needed = Number(req.quantity_required ?? 0);
        if (!mat || mat.currentStock <= 0 || mat.currentStock <= mat.reorderLevel || (needed > 0 && mat.currentStock < needed)) {
          unavailableProducts.add(String(req.product_id));
        }
      });
    }

    state.products = normalizeFinishedGoods(finishedGoodsResult.data || [], productsResult.data || []).map(p => ({
      ...p,
      materials_unavailable: unavailableProducts.has(String(p.productId)),
    }));
    state.suppliers = suppliersResult.error ? [] : (suppliersResult.data || []);
    renderMaterialSupplierOptions($('#addMaterialSupplier')?.value || '');
    state.productTypes = [...new Set(state.products.map(product => product.type))].sort();
    state.materialCategories = [...new Set(state.materials.map(material => material.category))].sort();
  } catch (error) {
    console.error(error);
    state.loadError = `Couldn't load inventory. ${error.message}`;
  } finally {
    state.loading = false;
    render();
  }
}

loadData();