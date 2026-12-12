import { getProducedUnitIncrease, saveProducedStock } from "../lib/materialConsumption.js";

"use strict";

const SUPABASE_URL = "https://gvxhztjsotpneidmicze.supabase.co";
const SUPABASE_REST_URL = SUPABASE_URL + "/rest/v1/";
const SUPABASE_STORAGE_URL = SUPABASE_URL + "/storage/v1";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_aQAzfvCKEUWsGko72FSRSQ_83lQ4fIA";
const PRODUCT_TABLE = "product_management";
const FINISHED_GOODS_TABLE = "finished_goods";
const MATERIALS_REQUIRED_TABLE = "materials_required";
const PRODUCT_IMAGE_BUCKET = "product-images";
const MAX_PRODUCT_IMAGE_SIZE = 5 * 1024 * 1024;
const PRODUCT_IMAGE_EXTENSIONS = new Map([
    ["image/jpeg", "jpg"],
    ["image/png", "png"],
    ["image/webp", "webp"],
    ["image/gif", "gif"]
]);

const PRODUCT_FIELDS = [
    "product_id",
    "product_sku",
    "product_name",
    "product_category",
    "product_description",
    "product_price",
    "lowstock_thereshold",
    "customizable",
    "product_status",
    "product_variations",
    "product_image",
    "finished_goods(id,product_id,variation_name,variation_quantity,variation_image)"
];

const productDialog = document.getElementById("productdetails");
const productDialogTitle = document.getElementById("product-dialog-title");
const productForm = document.getElementById("product-form");
const productRows = document.getElementById("product-rows");
const categoryFilter = document.getElementById("category-filter");
const categorySelect = document.getElementById("product-category");
const pageMessage = document.getElementById("product-message");
const formMessage = document.getElementById("form-message");
const saveButton = document.getElementById("save-product");
const productImageInput = document.getElementById("product-image-input");
const productImageUpload = document.getElementById("product-image-upload");
const productImagePreview = document.getElementById("product-image-preview");
const productImageHelp = document.getElementById("product-image-help");
const adjustProductImageBtn = document.getElementById("adjust-product-image");
const imageAdjustDialog = document.getElementById("image-adjust-dialog");
const imageAdjustTitle = document.getElementById("image-adjust-title");
const imageAdjustCanvas = document.getElementById("image-adjust-canvas");
const adjustZoomInput = document.getElementById("adjust-zoom");
const adjustZoomVal = document.getElementById("adjust-zoom-val");
const adjustXInput = document.getElementById("adjust-x");
const adjustYInput = document.getElementById("adjust-y");
const adjustResetBtn = document.getElementById("adjust-reset");
const adjustCancelBtn = document.getElementById("adjust-cancel");
const adjustCloseBtn = document.getElementById("close-image-adjust");
const adjustApplyBtn = document.getElementById("adjust-apply");
const addCategoryLink = document.getElementById("add-category-link");
const newCategoryRow = document.getElementById("new-category-row");
const newCategoryInput = document.getElementById("new-category-input");
const confirmCategoryBtn = document.getElementById("confirm-category");
const productNameInput = document.getElementById("product-name");
const addVariationBtn = document.getElementById("add-variation");
const variationSectionLabel = document.getElementById("variation-section-label");
const customizableCheckbox = document.getElementById("customizable");
const variationList = document.getElementById("variation-list");
const bulkVariationBar = document.getElementById("bulk-variation-bar");
const bulkVariationQty = document.getElementById("bulk-variation-qty");
const bulkVariationLowStock = document.getElementById("bulk-variation-lowstock");
const bulkVariationApply = document.getElementById("bulk-variation-apply");
const materialOptions = document.getElementById("material-options");
const activeVariationHint = document.getElementById("active-variation-hint");
const materialRequirements = document.getElementById("material-requirements");
const standardMaterialsSection = document.getElementById("standard-materials-section");
const customMaterialsSection = document.getElementById("custom-materials-section");
const customYarnOptions = document.getElementById("custom-yarn-options");
const customColorOptions = document.getElementById("custom-color-options");
const customOtherMaterialsOptions = document.getElementById("custom-other-materials-options");
const customYarnSelectAll = document.getElementById("custom-yarn-select-all");
const customColorSelectAll = document.getElementById("custom-color-select-all");
const customOtherSelectAll = document.getElementById("custom-other-select-all");
const customMaterialRequirements = document.getElementById("custom-material-requirements");
const addMaterialLink = document.getElementById("add-material-link");
const newMaterialRow = document.getElementById("new-material-row");
const newMaterialInput = document.getElementById("new-material-input");
const confirmMaterialBtn = document.getElementById("confirm-material");
const cancelNewMaterialBtn = document.getElementById("cancel-new-material");
const materialSkuInput = document.getElementById("material-sku");
const materialCategorySelect = document.getElementById("material-category");
const materialSupplierSelect = document.getElementById("material-supplier");
const materialPriceInput = document.getElementById("material-price");
const materialImageInput = document.getElementById("material-image-input");
const materialImageUpload = document.getElementById("material-image-upload");
const materialImagePreview = document.getElementById("material-image-preview");
const addMaterialCategoryLink = document.getElementById("add-material-category-link");
const newMaterialCategoryRow = document.getElementById("new-material-category-row");
const newMaterialCategoryInput = document.getElementById("new-material-category-input");
const confirmMaterialCategoryBtn = document.getElementById("confirm-material-category");
const addMaterialColorLink = document.getElementById("add-material-color-link");
const newMaterialColorRow = document.getElementById("new-material-color-row");
const newMaterialColorInput = document.getElementById("new-material-color-input");
const confirmMaterialColorBtn = document.getElementById("confirm-material-color");
const materialColorOptions = document.getElementById("material-color-options");
const materialColorVariationFields = document.getElementById("material-color-variation-fields");
const viewDialog = document.getElementById("view-dialog");
const viewBody = document.getElementById("view-body");
const deleteDialog = document.getElementById("delete-dialog");
const deleteText = document.getElementById("delete-text");
const deleteMessage = document.getElementById("delete-message");
const confirmDeleteBtn = document.getElementById("confirm-delete");
const rowMenu = document.getElementById("row-menu");

let products = [];
let imagePreviewUrl = null;
let adjustedProductFile = null;
let rawProductImageUrl = null;
let editingProduct = null;       // the product being edited (null = adding a new one)
let productPendingDelete = null; // the product waiting for delete confirmation
let menuProduct = null;          // the product whose kebab menu is open
let menuButton = null;
let rawMaterials = [];
let rawMaterialsLoadError = null;
let rawMaterialsLoadPromise = Promise.resolve();
const materialRequirementValues = new Map(); // materialId -> legacy rows
const variationMaterialMap = new Map(); // variationKey (lowercase) -> Map<materialId, Array<{ color, quantity }>>
let activeMaterialVariationKey = "";
const selectedCustomYarns = new Set();
const selectedCustomColors = new Set();
const selectedCustomOtherMaterials = new Map(); // materialId -> { color, quantity }
const customPartQuantities = new Map(); // partNameLower -> quantity string
let materialRequirementsLoadGeneration = 0;
let materialRequirementsLoadError = null;
let materialRequirementsLoadPromise = Promise.resolve();
let materialColors = [
    "Pink", "Red", "Orange", "Yellow", "Green", "Blue",
    "Light Blue", "Purple", "Brown", "White", "Grey"
];
const materialColorFieldValues = new Map();

function showMessage(element, message, isSuccess) {
    element.textContent = message;
    element.classList.toggle("alert-success", isSuccess);
    element.classList.toggle("alert-danger", !isSuccess);
    element.hidden = false;
}

function clearMessage(element) {
    element.textContent = "";
    element.hidden = true;
}

function getApiHeaders() {
    return {
        apikey: SUPABASE_PUBLISHABLE_KEY,
        Authorization: "Bearer " + SUPABASE_PUBLISHABLE_KEY
    };
}

function validateProductImage(file) {
    if (!PRODUCT_IMAGE_EXTENSIONS.has(file.type)) {
        throw new Error("Choose a PNG, JPG, WEBP, or GIF image.");
    }
    if (file.size > MAX_PRODUCT_IMAGE_SIZE) {
        throw new Error("The product image must be 5 MB or smaller.");
    }
}

function isWebUrl(value) {
    if (typeof value !== "string" || !value.trim()) {
        return false;
    }
    try {
        const url = new URL(value);
        return url.protocol === "https:" || url.protocol === "http:";
    } catch (error) {
        return false;
    }
}

/* ===== Main product image preview (inside the popup) ===== */

function clearImagePreview() {
    if (imagePreviewUrl) {
        URL.revokeObjectURL(imagePreviewUrl);
        imagePreviewUrl = null;
    }
    if (rawProductImageUrl) {
        URL.revokeObjectURL(rawProductImageUrl);
        rawProductImageUrl = null;
    }
    adjustedProductFile = null;
    productImagePreview.removeAttribute("src");
    productImagePreview.hidden = true;
    productImageUpload.classList.remove("has-image");
    productImageHelp.textContent = "PNG, JPG, WEBP, or GIF; up to 5 MB";
    if (adjustProductImageBtn) adjustProductImageBtn.hidden = true;
}

// While editing, show the image that is already saved
function showExistingProductImage(url) {
    productImagePreview.src = url;
    productImagePreview.hidden = false;
    productImageUpload.classList.add("has-image");
    productImageHelp.textContent = "Current image. Choose a file to replace it.";
    if (adjustProductImageBtn) adjustProductImageBtn.hidden = false;
}

/* ===== Image Position & Size Adjuster ===== */
const adjustState = {
    img: null,
    zoom: 1,
    offsetX: 0, // -100 to 100 (% of canvas)
    offsetY: 0, // -100 to 100 (% of canvas)
    onApply: null,
    dragging: false,
    startX: 0,
    startY: 0,
    startOffsetX: 0,
    startOffsetY: 0
};

function drawAdjustedImage(ctx, size) {
    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, size, size);
    const img = adjustState.img;
    if (!img || !img.naturalWidth || !img.naturalHeight) return;

    const baseScale = Math.max(size / img.naturalWidth, size / img.naturalHeight);
    const scale = baseScale * adjustState.zoom;
    const drawW = img.naturalWidth * scale;
    const drawH = img.naturalHeight * scale;
    const dx = (size - drawW) / 2 + (adjustState.offsetX / 100) * (size * 0.65);
    const dy = (size - drawH) / 2 + (adjustState.offsetY / 100) * (size * 0.65);

    ctx.drawImage(img, dx, dy, drawW, drawH);
}

function renderAdjustCanvas() {
    if (!imageAdjustCanvas) return;
    const ctx = imageAdjustCanvas.getContext("2d");
    drawAdjustedImage(ctx, imageAdjustCanvas.width);
    if (adjustZoomVal) adjustZoomVal.textContent = Math.round(adjustState.zoom * 100) + "%";
}

function resetAdjustControls() {
    adjustState.zoom = 1;
    adjustState.offsetX = 0;
    adjustState.offsetY = 0;
    if (adjustZoomInput) adjustZoomInput.value = "100";
    if (adjustXInput) adjustXInput.value = "0";
    if (adjustYInput) adjustYInput.value = "0";
    renderAdjustCanvas();
}

function openImageAdjuster(src, title, onApply) {
    if (!imageAdjustDialog || !src) return;
    if (imageAdjustTitle) imageAdjustTitle.textContent = title || "Adjust Image";
    adjustState.onApply = onApply;
    adjustState.img = null;
    resetAdjustControls();

    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = function () {
        adjustState.img = img;
        renderAdjustCanvas();
    };
    img.onerror = function () {
        showMessage(formMessage, "Could not load image for adjustment.", false);
        imageAdjustDialog.close();
    };
    img.src = src;

    if (!imageAdjustDialog.open) {
        imageAdjustDialog.showModal();
    }
}

if (adjustZoomInput) {
    adjustZoomInput.addEventListener("input", function () {
        adjustState.zoom = Number(adjustZoomInput.value) / 100;
        renderAdjustCanvas();
    });
}
if (adjustXInput) {
    adjustXInput.addEventListener("input", function () {
        adjustState.offsetX = Number(adjustXInput.value);
        renderAdjustCanvas();
    });
}
if (adjustYInput) {
    adjustYInput.addEventListener("input", function () {
        adjustState.offsetY = Number(adjustYInput.value);
        renderAdjustCanvas();
    });
}
if (adjustResetBtn) {
    adjustResetBtn.addEventListener("click", resetAdjustControls);
}
if (adjustCancelBtn) {
    adjustCancelBtn.addEventListener("click", function () { imageAdjustDialog.close(); });
}
if (adjustCloseBtn) {
    adjustCloseBtn.addEventListener("click", function () { imageAdjustDialog.close(); });
}
if (imageAdjustCanvas) {
    imageAdjustCanvas.addEventListener("pointerdown", function (event) {
        adjustState.dragging = true;
        adjustState.startX = event.clientX;
        adjustState.startY = event.clientY;
        adjustState.startOffsetX = adjustState.offsetX;
        adjustState.startOffsetY = adjustState.offsetY;
        imageAdjustCanvas.setPointerCapture(event.pointerId);
    });
    imageAdjustCanvas.addEventListener("pointermove", function (event) {
        if (!adjustState.dragging) return;
        const deltaX = ((event.clientX - adjustState.startX) / (imageAdjustCanvas.width * 0.65)) * 100;
        const deltaY = ((event.clientY - adjustState.startY) / (imageAdjustCanvas.height * 0.65)) * 100;
        adjustState.offsetX = Math.max(-100, Math.min(100, Math.round(adjustState.startOffsetX + deltaX)));
        adjustState.offsetY = Math.max(-100, Math.min(100, Math.round(adjustState.startOffsetY + deltaY)));
        if (adjustXInput) adjustXInput.value = String(adjustState.offsetX);
        if (adjustYInput) adjustYInput.value = String(adjustState.offsetY);
        renderAdjustCanvas();
    });
    const endDrag = function () { adjustState.dragging = false; };
    imageAdjustCanvas.addEventListener("pointerup", endDrag);
    imageAdjustCanvas.addEventListener("pointercancel", endDrag);
}
if (adjustApplyBtn) {
    adjustApplyBtn.addEventListener("click", function () {
        if (!adjustState.img || typeof adjustState.onApply !== "function") {
            imageAdjustDialog.close();
            return;
        }
        const exportCanvas = document.createElement("canvas");
        exportCanvas.width = 800;
        exportCanvas.height = 800;
        const exportCtx = exportCanvas.getContext("2d");
        drawAdjustedImage(exportCtx, 800);

        exportCanvas.toBlob(function (blob) {
            if (!blob) {
                imageAdjustDialog.close();
                return;
            }
            const file = new File([blob], "adjusted-image.jpg", { type: "image/jpeg" });
            adjustState.onApply(file);
            imageAdjustDialog.close();
        }, "image/jpeg", 0.92);
    });
}
if (adjustProductImageBtn) {
    adjustProductImageBtn.addEventListener("click", function () {
        const src = rawProductImageUrl || (editingProduct && isWebUrl(editingProduct.product_image) ? editingProduct.product_image : productImagePreview.src);
        if (!src) return;
        openImageAdjuster(src, "Adjust Product Image", function (file) {
            adjustedProductFile = file;
            if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl);
            imagePreviewUrl = URL.createObjectURL(file);
            productImagePreview.src = imagePreviewUrl;
            productImagePreview.hidden = false;
            productImageUpload.classList.add("has-image");
            productImageHelp.textContent = "Image adjusted. Choose a file to replace it.";
        });
    });
}

function restoreProductImagePreview() {
    clearImagePreview();
    if (editingProduct && isWebUrl(editingProduct.product_image)) {
        showExistingProductImage(editingProduct.product_image);
    }
}

/* ===== Supabase storage ===== */

function getStorageObjectUrl(path, isPublic) {
    const encodedPath = path.split("/").map(encodeURIComponent).join("/");
    const visibility = isPublic ? "public/" : "";
    return SUPABASE_STORAGE_URL + "/object/" + visibility +
        encodeURIComponent(PRODUCT_IMAGE_BUCKET) + "/" + encodedPath;
}

// Turns a saved public image URL back into its path inside the bucket
function getStoragePathFromUrl(url) {
    const prefix = getStorageObjectUrl("", true);
    if (typeof url !== "string" || !url.startsWith(prefix)) {
        return null;
    }
    try {
        return decodeURIComponent(url.slice(prefix.length)) || null;
    } catch (error) {
        return null;
    }
}

async function uploadProductImage(file, namePrefix) {
    validateProductImage(file);

    const extension = PRODUCT_IMAGE_EXTENSIONS.get(file.type);
    const randomId = window.crypto && typeof window.crypto.randomUUID === "function"
        ? window.crypto.randomUUID()
        : Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
    const path = "products/" + (namePrefix || "") + randomId + "." + extension;
    const response = await fetch(getStorageObjectUrl(path, false), {
        method: "POST",
        headers: {
            ...getApiHeaders(),
            "Content-Type": file.type,
            "x-upsert": "false"
        },
        body: file
    });

    if (!response.ok) {
        throw await getResponseError(response);
    }

    return {
        path: path,
        url: getStorageObjectUrl(path, true)
    };
}

async function removeUploadedProductImage(path) {
    const response = await fetch(getStorageObjectUrl(path, false), {
        method: "DELETE",
        headers: getApiHeaders()
    });

    if (!response.ok) {
        throw await getResponseError(response);
    }
}

// Best-effort clean-up of images that are no longer used. Failures are ignored.
async function removeStoredImages(urls) {
    const paths = Array.from(new Set(urls.map(getStoragePathFromUrl).filter(Boolean)));
    await Promise.allSettled(paths.map(removeUploadedProductImage));
}

async function getResponseError(response) {
    const body = await response.text();
    let detail = body;

    try {
        const parsed = JSON.parse(body);
        detail = parsed.message || parsed.error_description || body;
    } catch (error) {
        // Keep the response body as the error detail when it is not JSON.
    }

    return new Error("Supabase returned " + response.status + ": " + detail);
}

async function requestProducts() {
    const url = new URL(PRODUCT_TABLE, SUPABASE_REST_URL);
    url.searchParams.set("select", PRODUCT_FIELDS.join(","));
    url.searchParams.set("order", "product_id.desc");

    const response = await fetch(url, {
        headers: {
            ...getApiHeaders(),
            Accept: "application/json"
        }
    });

    if (!response.ok) {
        throw await getResponseError(response);
    }

    const rows = await response.json();
    if (!Array.isArray(rows)) {
        throw new Error("Supabase returned an unexpected product list.");
    }
    return rows;
}

async function requestRawMaterials() {
    const url = new URL("raw_materials", SUPABASE_REST_URL);
    url.searchParams.set("select", "*");
    url.searchParams.set("order", "id.asc");

    const response = await fetch(url, {
        headers: {
            ...getApiHeaders(),
            Accept: "application/json"
        }
    });

    if (!response.ok) {
        throw await getResponseError(response);
    }

    const rows = await response.json();
    if (!Array.isArray(rows)) {
        throw new Error("Supabase returned an unexpected raw-material list.");
    }
    return rows;
}

async function insertRawMaterial(payload) {
    let attemptPayload = { ...payload };

    for (let attempt = 0; attempt < 20; attempt += 1) {
        const url = new URL("raw_materials", SUPABASE_REST_URL);
        url.searchParams.set("select", "*");

        const response = await fetch(url, {
            method: "POST",
            headers: {
                ...getApiHeaders(),
                "Content-Type": "application/json",
                Accept: "application/json",
                Prefer: "return=representation"
            },
            body: JSON.stringify(attemptPayload)
        });

        if (response.ok) {
            const rows = await response.json();
            if (!Array.isArray(rows) || rows.length === 0) {
                throw new Error("Supabase did not return the saved raw material.");
            }
            return rows[0];
        }

        const body = await response.text();
        let detail = body;
        try {
            const parsed = JSON.parse(body);
            detail = parsed.message || parsed.error_description || body;
        } catch (error) {
            // Use the raw response body.
        }

        const missingColumn = detail.match(/Could not find the '([^']+)' column/i);
        if (missingColumn) {
            delete attemptPayload[missingColumn[1]];
            continue;
        }

        throw new Error("Supabase returned " + response.status + ": " + detail);
    }

    throw new Error("Supabase rejected too many raw-material fields.");
}

function getRawMaterialName(row, index) {
    const names = ["name", "material_name", "raw_material_name", "item_name", "material_sku"];
    for (const field of names) {
        if (row[field] !== null && row[field] !== undefined && String(row[field]).trim()) {
            return String(row[field]).trim();
        }
    }
    return "Raw Material " + (index + 1);
}

function getRawMaterialId(row, name, index) {
    const ids = ["id", "raw_material_id", "material_id", "material_sku"];
    for (const field of ids) {
        if (row[field] !== null && row[field] !== undefined) {
            return String(row[field]);
        }
    }
    return name + "-" + index;
}

function resetNewMaterialRow() {
    if (newMaterialRow) newMaterialRow.hidden = true;
    if (materialOptions) materialOptions.hidden = false;
    if (newMaterialColorRow) newMaterialColorRow.hidden = true;
    if (newMaterialColorInput) newMaterialColorInput.value = "";
    if (materialColorOptions) {
        materialColorOptions.querySelectorAll('input[type="checkbox"]').forEach(function (checkbox) {
            checkbox.checked = false;
        });
    }
    materialRequirementValues.clear();
    if (materialRequirements) materialRequirements.replaceChildren();
    if (newMaterialInput) newMaterialInput.value = "";
    if (materialSkuInput) materialSkuInput.value = "";
    if (materialCategorySelect) materialCategorySelect.value = "";
    if (materialSupplierSelect) materialSupplierSelect.value = "";
    if (materialPriceInput) materialPriceInput.value = "0";
    if (newMaterialCategoryRow) newMaterialCategoryRow.hidden = true;
    if (newMaterialCategoryInput) newMaterialCategoryInput.value = "";
    materialColorFieldValues.clear();
    if (materialColorVariationFields) materialColorVariationFields.replaceChildren();
    if (materialImageInput) materialImageInput.value = "";
    if (materialImagePreview) {
        materialImagePreview.removeAttribute("src");
        materialImagePreview.hidden = true;
    }
    if (materialImageUpload) materialImageUpload.classList.remove("has-image");
}

async function addNewMaterial() {
    const name = newMaterialInput.value.trim();
    if (!name) {
        newMaterialInput.focus();
        return;
    }

    const existing = rawMaterials.find(function (material) {
        return material.name.toLowerCase() === name.toLowerCase();
    });

    if (existing) {
        const checkbox = Array.from(materialOptions.querySelectorAll('input[type="checkbox"]'))
            .find(function (input) { return input.value === existing.id; });
        if (checkbox) {
            checkbox.checked = true;
            syncMaterialRequirements();
        }
        resetNewMaterialRow();
        return;
    }

    const selectedColors = getSelectedMaterialColors();
    const colors = selectedColors.length > 0 ? selectedColors : ["Default"];
    const variations = colors.map(function (color) {
        const values = materialColorFieldValues.get(color) || {
            stock: "0",
            reorder: "0",
            unit: ""
        };
        const stock = Number(values.stock);
        return {
            id: color,
            name: color,
            stock: Number.isFinite(stock) ? stock : 0,
            quantity: Number.isFinite(stock) ? stock : 0,
            variation_quantity: Number.isFinite(stock) ? stock : 0,
            unit: values.unit || ""
        };
    });
    const totalStock = variations.reduce(function (sum, variation) {
        return sum + variation.variation_quantity;
    }, 0);

    const payload = {
        name: name,
        material_name: name,
        category: materialCategorySelect.value,
        supplier: materialSupplierSelect.value,
        price: Number(materialPriceInput.value) || 0,
        reorder_level: variations.length === 1
            ? Number(materialColorFieldValues.get(colors[0])?.reorder) || 0
            : 0,
        unit: variations.length === 1
            ? (materialColorFieldValues.get(colors[0])?.unit || "")
            : "",
        variation_name: colors.join(", "),
        variation_quantity: totalStock,
        quantity: totalStock,
        variations: variations
    };

    confirmMaterialBtn.disabled = true;
    confirmMaterialBtn.textContent = "Saving...";
    try {
        await insertRawMaterial(payload);
        await loadRawMaterials();
        const saved = rawMaterials.find(function (material) {
            return material.name.toLowerCase() === name.toLowerCase();
        });
        if (saved) {
            const checkbox = Array.from(materialOptions.querySelectorAll('input[type="checkbox"]'))
                .find(function (input) { return input.value === saved.id; });
            if (checkbox) {
                checkbox.checked = true;
                syncMaterialRequirements();
            }
        }
        showMessage(formMessage, "Raw material saved successfully.", true);
    } catch (error) {
        showMessage(formMessage, error.message, false);
        return;
    } finally {
        confirmMaterialBtn.disabled = false;
        confirmMaterialBtn.textContent = "Add Material";
    }

    resetNewMaterialRow();
}

if (addMaterialLink) addMaterialLink.addEventListener("click", function () {
    newMaterialRow.hidden = false;
    materialOptions.hidden = true;
    newMaterialInput.focus();
});

if (confirmMaterialBtn) confirmMaterialBtn.addEventListener("click", addNewMaterial);
if (cancelNewMaterialBtn) cancelNewMaterialBtn.addEventListener("click", resetNewMaterialRow);

if (newMaterialInput) newMaterialInput.addEventListener("keydown", function (event) {
    if (event.key === "Enter") {
        event.preventDefault();
        addNewMaterial();
    }
});

if (addMaterialCategoryLink) addMaterialCategoryLink.addEventListener("click", function (event) {
    event.preventDefault();
    newMaterialCategoryRow.hidden = false;
    newMaterialCategoryInput.focus();
});

function addMaterialCategory() {
    const name = newMaterialCategoryInput.value.trim();
    if (!name) {
        newMaterialCategoryInput.focus();
        return;
    }

    const existing = Array.from(materialCategorySelect.options).find(function (option) {
        return option.value.toLowerCase() === name.toLowerCase();
    });

    if (existing) {
        materialCategorySelect.value = existing.value;
    } else {
        const option = document.createElement("option");
        option.value = name;
        option.textContent = name;
        materialCategorySelect.appendChild(option);
        materialCategorySelect.value = name;
    }

    newMaterialCategoryRow.hidden = true;
    newMaterialCategoryInput.value = "";
}

if (confirmMaterialCategoryBtn) confirmMaterialCategoryBtn.addEventListener("click", addMaterialCategory);

if (newMaterialCategoryInput) newMaterialCategoryInput.addEventListener("keydown", function (event) {
    if (event.key === "Enter") {
        event.preventDefault();
        addMaterialCategory();
    }
});

function renderMaterialColors() {
    if (!materialColorOptions) return;
    materialColorOptions.replaceChildren();

    materialColors.forEach(function (color, index) {
        const label = document.createElement("label");
        label.className = "material-color-option";

        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.className = "form-check-input";
        checkbox.name = "materialColors";
        checkbox.value = color;
        checkbox.id = "material-color-" + index;
        checkbox.addEventListener("change", syncMaterialColorFields);

        const text = document.createElement("span");
        text.textContent = color;

        label.htmlFor = checkbox.id;
        label.append(checkbox, text);
        materialColorOptions.appendChild(label);
    });
}

function renderMaterialColorFields(color) {
    const saved = materialColorFieldValues.get(color) || {
        stock: "0",
        reorder: "0",
        unit: ""
    };

    const row = document.createElement("div");
    row.className = "material-color-fields";
    row.dataset.color = color;

    const name = document.createElement("span");
    name.className = "material-color-name";
    name.textContent = color;

    const fieldNames = [
        { key: "stock", label: "Stock", type: "number", value: saved.stock, placeholder: "0" },
        { key: "reorder", label: "Re-Order Level", type: "number", value: saved.reorder, placeholder: "0" },
        { key: "unit", label: "Unit", type: "text", value: saved.unit, placeholder: "e.g. pcs" }
    ];

    row.appendChild(name);

    fieldNames.forEach(function (fieldInfo, fieldIndex) {
        const field = document.createElement("div");
        field.className = "form-group";

        const label = document.createElement("label");
        label.className = "form-label";
        label.textContent = fieldInfo.label;
        label.htmlFor = "material-" + fieldInfo.key + "-" + color.replace(/[^a-zA-Z0-9_-]/g, "-") + "-" + fieldIndex;

        const input = document.createElement("input");
        input.type = fieldInfo.type;
        input.className = "form-control";
        input.id = label.htmlFor;
        input.value = fieldInfo.value;
        input.placeholder = fieldInfo.placeholder;
        if (fieldInfo.type === "number") {
            input.min = "0";
            input.step = "1";
        } else {
            input.maxLength = 20;
        }

        input.addEventListener("input", function () {
            const current = materialColorFieldValues.get(color) || {
                stock: "0",
                reorder: "0",
                unit: ""
            };
            current[fieldInfo.key] = input.value;
            materialColorFieldValues.set(color, current);
        });

        field.append(label, input);
        row.appendChild(field);
    });

    materialColorVariationFields.appendChild(row);
}

function syncMaterialColorFields() {
    const selectedColors = new Set(
        Array.from(materialColorOptions.querySelectorAll('input[type="checkbox"]:checked'))
            .map(function (checkbox) { return checkbox.value; })
    );

    Array.from(materialColorVariationFields.children).forEach(function (row) {
        if (!selectedColors.has(row.dataset.color)) {
            row.remove();
        }
    });

    selectedColors.forEach(function (color) {
        const exists = materialColorVariationFields.querySelector(
            '[data-color="' + CSS.escape(color) + '"]'
        );
        if (!exists) {
            renderMaterialColorFields(color);
        }
    });
}

function addMaterialColor() {
    const color = newMaterialColorInput.value.trim();
    if (!color) {
        newMaterialColorInput.focus();
        return;
    }

    if (!materialColors.some(function (item) {
        return item.toLowerCase() === color.toLowerCase();
    })) {
        materialColors.push(color);
        renderMaterialColors();
    }

    const existingCheckbox = Array.from(materialColorOptions.querySelectorAll('input[type="checkbox"]'))
        .find(function (checkbox) {
            return checkbox.value.toLowerCase() === color.toLowerCase();
        });
    if (existingCheckbox) {
        existingCheckbox.checked = true;
        syncMaterialColorFields();
    }

    newMaterialColorRow.hidden = true;
    newMaterialColorInput.value = "";
}

if (addMaterialColorLink) addMaterialColorLink.addEventListener("click", function () {
    newMaterialColorRow.hidden = false;
    newMaterialColorInput.focus();
});

if (confirmMaterialColorBtn) confirmMaterialColorBtn.addEventListener("click", addMaterialColor);

if (newMaterialColorInput) newMaterialColorInput.addEventListener("keydown", function (event) {
    if (event.key === "Enter") {
        event.preventDefault();
        addMaterialColor();
    }
});

renderMaterialColors();

if (materialImageInput) materialImageInput.addEventListener("change", function () {
    const file = materialImageInput.files[0];
    if (!file) {
        materialImagePreview.removeAttribute("src");
        materialImagePreview.hidden = true;
        materialImageUpload.classList.remove("has-image");
        return;
    }

    try {
        validateProductImage(file);
    } catch (error) {
        materialImageInput.value = "";
        showMessage(formMessage, error.message, false);
        return;
    }

    materialImagePreview.src = URL.createObjectURL(file);
    materialImagePreview.hidden = false;
    materialImageUpload.classList.add("has-image");
});

function getSelectedMaterialColors() {
    return Array.from(materialColorOptions.querySelectorAll('input[type="checkbox"]:checked'))
        .map(function (checkbox) { return checkbox.value; });
}

// Unit for a material: the chosen color's own unit if it has one, otherwise the material's unit
function getMaterialUnit(material, colorName) {
    const color = material.colors.find(function (item) { return item.name === colorName; });
    return (color && color.unit) || material.unit || "";
}

let materialRowSequence = 0;

function getVariationMaterialTargets() {
    const prodName = productNameInput ? productNameInput.value.trim() : "";
    return getCurrentCustomPartNames().map(function (varName) {
        return {
            variationName: varName,
            variationKey: varName.toLowerCase(),
            label: prodName ? varName + " " + prodName : varName
        };
    });
}

function getOrCreateVariationMaterials(variationKey) {
    if (!variationMaterialMap.has(variationKey)) {
        variationMaterialMap.set(variationKey, new Map());
    }
    return variationMaterialMap.get(variationKey);
}

function renderLeftRawMaterialCheckboxes() {
    if (!materialOptions) return;
    materialOptions.replaceChildren();

    const targets = getVariationMaterialTargets();
    const activeTarget = targets.find(function (t) { return t.variationKey === activeMaterialVariationKey; }) || targets[0] || null;
    if (activeTarget) {
        activeMaterialVariationKey = activeTarget.variationKey;
    } else {
        activeMaterialVariationKey = "";
    }

    if (activeVariationHint) {
        activeVariationHint.textContent = activeTarget
            ? "Assigning materials to: " + activeTarget.label
            : "Add variations on the PRODUCT tab first.";
    }

    if (rawMaterials.length === 0) {
        const empty = document.createElement("p");
        empty.className = "text-muted mb-0";
        empty.textContent = "No raw materials available.";
        materialOptions.appendChild(empty);
        return;
    }

    const activeVarMap = activeTarget ? getOrCreateVariationMaterials(activeTarget.variationKey) : null;

    rawMaterials.forEach(function (material) {
        const matId = String(material.id);
        const label = document.createElement("label");
        label.className = "material-option";

        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.className = "form-check-input";
        checkbox.name = "rawMaterials";
        checkbox.value = matId;
        checkbox.id = "raw-material-" + matId.replace(/[^a-zA-Z0-9_-]/g, "-");
        checkbox.disabled = !activeTarget;
        checkbox.checked = Boolean(activeVarMap && activeVarMap.has(matId));
        checkbox.addEventListener("change", function () {
            if (!activeTarget) return;
            const map = getOrCreateVariationMaterials(activeTarget.variationKey);
            if (checkbox.checked) {
                if (!map.has(matId)) {
                    map.set(matId, [{
                        color: material.colors.length === 1 ? material.colors[0].name : "",
                        quantity: "0"
                    }]);
                }
            } else {
                map.delete(matId);
            }
            refreshStandardMaterialCards();
        });

        const text = document.createElement("span");
        text.textContent = material.name;
        label.htmlFor = checkbox.id;
        label.append(checkbox, text);
        materialOptions.appendChild(label);
    });
}

// Renders one card per product variation on the right side; clicking a card selects it for the left checkbox panel
function renderVariationMaterialCard(target) {
    const varMatMap = getOrCreateVariationMaterials(target.variationKey);
    const safeVarId = target.variationKey.replace(/[^a-zA-Z0-9_-]/g, "-") || "var";
    const isSelected = target.variationKey === activeMaterialVariationKey;

    const card = document.createElement("div");
    card.className = "var-material-card" + (isSelected ? " is-selected" : "");
    card.dataset.variationKey = target.variationKey;

    const head = document.createElement("div");
    head.className = "var-material-card__head";
    const title = document.createElement("span");
    title.className = "var-material-card__title";
    title.textContent = target.label;
    const countBadge = document.createElement("span");
    countBadge.className = "var-material-card__count";
    const n = varMatMap.size;
    countBadge.textContent = (isSelected ? "Selected · " : "") + (n === 0 ? "No materials" : (n === 1 ? "1 material" : n + " materials"));
    head.append(title, countBadge);

    card.addEventListener("click", function (event) {
        if (target.variationKey === activeMaterialVariationKey) return;
        if (event.target.closest("select, input, button")) {
            activeMaterialVariationKey = target.variationKey;
            materialRequirements.querySelectorAll(".var-material-card").forEach(function (c) {
                c.classList.toggle("is-selected", c.dataset.variationKey === activeMaterialVariationKey);
            });
            renderLeftRawMaterialCheckboxes();
            return;
        }
        activeMaterialVariationKey = target.variationKey;
        refreshStandardMaterialCards();
    });

    const body = document.createElement("div");
    body.className = "var-material-card__body";

    const assignedWrap = document.createElement("div");
    assignedWrap.className = "var-material-assigned";

    if (varMatMap.size === 0) {
        const empty = document.createElement("p");
        empty.className = "text-muted mb-0";
        empty.style.fontSize = "0.75rem";
        empty.textContent = isSelected
            ? "Tick raw materials on the left to assign them to " + target.label + "."
            : "Click this variation, then tick raw materials on the left.";
        assignedWrap.appendChild(empty);
    } else {
        rawMaterials.forEach(function (material) {
            const matId = String(material.id);
            if (!varMatMap.has(matId)) return;

            let rowsState = varMatMap.get(matId);
            if (!Array.isArray(rowsState) || rowsState.length === 0) {
                rowsState = [{
                    color: material.colors.length === 1 ? material.colors[0].name : "",
                    quantity: "0"
                }];
                varMatMap.set(matId, rowsState);
            }

            const subcard = document.createElement("div");
            subcard.className = "var-material-subcard";

            const subHead = document.createElement("div");
            subHead.className = "var-material-subcard__head";
            const subName = document.createElement("span");
            subName.className = "var-material-subcard__name";
            subName.textContent = material.name;

            const addColorBtn = document.createElement("button");
            addColorBtn.type = "button";
            addColorBtn.className = "add-link";
            addColorBtn.textContent = "Add Color";
            addColorBtn.setAttribute("aria-label", "Add color of " + material.name + " for " + target.label);

            subHead.append(subName, addColorBtn);

            const rowList = document.createElement("div");
            rowList.className = "material-variation-rows";

            function syncRemoveBtns() {
                Array.from(rowList.children).forEach(function (rowEl) {
                    const rm = rowEl.querySelector(".remove-material-color");
                    if (rm) rm.hidden = rowsState.length === 1;
                });
            }

            function addColorRow(rowState) {
                materialRowSequence += 1;
                const rowId = safeVarId + "-" + matId.replace(/[^a-zA-Z0-9_-]/g, "-") + "-" + materialRowSequence;

                const row = document.createElement("div");
                row.className = "material-color-row";

                // Color
                const colorField = document.createElement("div");
                colorField.className = "material-requirement-field material-color-field";
                const colorLabel = document.createElement("label");
                colorLabel.className = "form-label";
                colorLabel.htmlFor = "var-mat-color-" + rowId;
                colorLabel.textContent = "Color";
                const colorSelect = document.createElement("select");
                colorSelect.className = "form-select material-requirement-color";
                colorSelect.id = colorLabel.htmlFor;

                if (material.colors.length === 0) {
                    colorSelect.appendChild(new Option("No colors set", ""));
                    colorSelect.disabled = true;
                } else {
                    const placeholder = new Option("Select Color", "");
                    placeholder.disabled = true;
                    colorSelect.appendChild(placeholder);
                    material.colors.forEach(function (c) {
                        colorSelect.appendChild(new Option(c.name, c.name));
                    });
                    colorSelect.value = rowState.color || "";
                }
                colorField.append(colorLabel, colorSelect);

                // Quantity + unit
                const quantityField = document.createElement("div");
                quantityField.className = "material-requirement-field";
                const quantityLabel = document.createElement("label");
                quantityLabel.className = "form-label";
                quantityLabel.htmlFor = "var-mat-qty-" + rowId;
                quantityLabel.textContent = "Quantity";

                const quantityRow = document.createElement("div");
                quantityRow.className = "material-quantity-row";
                const quantityInput = document.createElement("input");
                quantityInput.type = "number";
                quantityInput.className = "form-control";
                quantityInput.id = quantityLabel.htmlFor;
                quantityInput.min = "0";
                quantityInput.step = "any";
                quantityInput.value = String(rowState.quantity);

                const unitText = document.createElement("span");
                unitText.className = "material-unit";
                function updateUnit() {
                    const unit = getMaterialUnit(material, colorSelect.value);
                    unitText.textContent = unit || "No unit";
                    unitText.classList.toggle("is-missing", !unit);
                }
                updateUnit();

                quantityRow.append(quantityInput, unitText);
                quantityField.append(quantityLabel, quantityRow);

                // Remove color row
                const removeBtn = document.createElement("button");
                removeBtn.type = "button";
                removeBtn.className = "btn remove-material-color";
                removeBtn.title = "Remove color";
                removeBtn.setAttribute("aria-label", "Remove color for " + target.label);
                removeBtn.innerHTML = '<i class="bi bi-x-lg" aria-hidden="true"></i>';

                colorSelect.addEventListener("change", function () {
                    rowState.color = colorSelect.value;
                    updateUnit();
                });
                quantityInput.addEventListener("input", function () {
                    rowState.quantity = quantityInput.value;
                });
                removeBtn.addEventListener("click", function () {
                    const i = rowsState.indexOf(rowState);
                    if (i >= 0) rowsState.splice(i, 1);
                    row.remove();
                    syncRemoveBtns();
                    addColorBtn.focus();
                });

                row.append(colorField, quantityField, removeBtn);
                rowList.appendChild(row);
                return colorSelect;
            }

            addColorBtn.addEventListener("click", function () {
                const nextState = { color: "", quantity: "0" };
                rowsState.push(nextState);
                const sel = addColorRow(nextState);
                syncRemoveBtns();
                sel.focus();
            });

            rowsState.forEach(addColorRow);
            syncRemoveBtns();

            subcard.append(subHead, rowList);
            assignedWrap.appendChild(subcard);
        });
    }

    body.appendChild(assignedWrap);
    card.append(head, body);
    return card;
}

function refreshStandardMaterialCards() {
    if (!materialRequirements || isCustomizableMode()) return;
    const targets = getVariationMaterialTargets();
    if (!targets.some(function (t) { return t.variationKey === activeMaterialVariationKey; })) {
        activeMaterialVariationKey = targets[0] ? targets[0].variationKey : "";
    }

    renderLeftRawMaterialCheckboxes();
    materialRequirements.replaceChildren();

    if (targets.length === 0) {
        const empty = document.createElement("p");
        empty.className = "text-muted mb-0";
        empty.textContent = "Add variations on the PRODUCT tab to assign materials per variation.";
        materialRequirements.appendChild(empty);
        return;
    }

    targets.forEach(function (target) {
        materialRequirements.appendChild(renderVariationMaterialCard(target));
    });
}

function syncMaterialRequirements() {
    refreshStandardMaterialCards();
}

function getYarnMaterials() {
    const yarnMatches = rawMaterials.filter(function (material) {
        const cat = String(material.category || "").toLowerCase();
        const name = String(material.name || "").toLowerCase();
        return cat.includes("yarn") || name.includes("yarn");
    });
    return yarnMatches.length > 0 ? yarnMatches : rawMaterials;
}

function getOtherRawMaterials() {
    const yarnIds = new Set(getYarnMaterials().map(function (m) { return String(m.id); }));
    return rawMaterials.filter(function (material) {
        return !yarnIds.has(String(material.id));
    });
}

function renderCustomOtherMaterialsOptions() {
    if (!customOtherMaterialsOptions) return;
    customOtherMaterialsOptions.replaceChildren();

    const others = getOtherRawMaterials();
    if (others.length === 0) {
        const empty = document.createElement("p");
        empty.className = "text-muted mb-0";
        empty.textContent = "No other raw materials available.";
        customOtherMaterialsOptions.appendChild(empty);
        updateSelectAllState(customOtherSelectAll, 0, 0);
        return;
    }

    let checkedCount = 0;
    others.forEach(function (material) {
        const id = String(material.id);
        const label = document.createElement("label");
        label.className = "material-option";

        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.className = "form-check-input";
        checkbox.value = id;
        checkbox.id = "custom-other-mat-" + id.replace(/[^a-zA-Z0-9_-]/g, "-");
        checkbox.checked = selectedCustomOtherMaterials.has(id);
        if (checkbox.checked) checkedCount += 1;

        checkbox.addEventListener("change", function () {
            if (checkbox.checked) {
                if (!selectedCustomOtherMaterials.has(id)) {
                    selectedCustomOtherMaterials.set(id, {
                        color: material.colors.length === 1 ? material.colors[0].name : "",
                        quantity: "0"
                    });
                }
            } else {
                selectedCustomOtherMaterials.delete(id);
            }
            const nextCount = customOtherMaterialsOptions.querySelectorAll('input[type="checkbox"]:checked').length;
            updateSelectAllState(customOtherSelectAll, others.length, nextCount);
            renderCustomPartQuantities();
        });

        const text = document.createElement("span");
        text.textContent = material.name;

        label.htmlFor = checkbox.id;
        label.append(checkbox, text);
        customOtherMaterialsOptions.appendChild(label);
    });

    updateSelectAllState(customOtherSelectAll, others.length, checkedCount);
}

function updateSelectAllState(selectAllCheckbox, totalCount, selectedCount) {
    if (!selectAllCheckbox) return;
    selectAllCheckbox.disabled = totalCount === 0;
    selectAllCheckbox.checked = totalCount > 0 && selectedCount === totalCount;
    selectAllCheckbox.indeterminate = selectedCount > 0 && selectedCount < totalCount;
}

function getAvailableCustomColors() {
    const yarns = getYarnMaterials().filter(function (m) {
        return selectedCustomYarns.has(String(m.id));
    });
    const colors = [];
    const seen = new Set();
    yarns.forEach(function (yarn) {
        (yarn.colors || []).forEach(function (c) {
            const name = String(c && c.name ? c.name : "").trim();
            if (!name) return;
            const key = name.toLowerCase();
            if (seen.has(key)) return;
            seen.add(key);
            colors.push(name);
        });
    });
    return colors.sort(function (a, b) { return a.localeCompare(b); });
}

function renderCustomColorOptions() {
    if (!customColorOptions) return;
    customColorOptions.replaceChildren();

    const availableColors = getAvailableCustomColors();
    const availableSet = new Set(availableColors.map(function (c) { return c.toLowerCase(); }));

    // Drop any previously selected colors that are no longer in the selected yarns
    Array.from(selectedCustomColors).forEach(function (color) {
        if (!availableSet.has(String(color).toLowerCase())) {
            selectedCustomColors.delete(color);
        }
    });

    if (selectedCustomYarns.size === 0) {
        const msg = document.createElement("p");
        msg.className = "text-muted mb-0";
        msg.textContent = "Select at least one yarn above to choose colors.";
        customColorOptions.appendChild(msg);
        updateSelectAllState(customColorSelectAll, 0, 0);
        return;
    }

    if (availableColors.length === 0) {
        const msg = document.createElement("p");
        msg.className = "text-muted mb-0";
        msg.textContent = "No colors available for the selected yarn(s).";
        customColorOptions.appendChild(msg);
        updateSelectAllState(customColorSelectAll, 0, 0);
        return;
    }

    let checkedCount = 0;
    availableColors.forEach(function (color, idx) {
        const label = document.createElement("label");
        label.className = "material-option";

        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.className = "form-check-input";
        checkbox.value = color;
        checkbox.id = "custom-color-" + idx + "-" + color.replace(/[^a-zA-Z0-9_-]/g, "-");
        const isChecked = Array.from(selectedCustomColors).some(function (c) {
            return String(c).toLowerCase() === color.toLowerCase();
        });
        checkbox.checked = isChecked;
        if (isChecked) checkedCount += 1;

        checkbox.addEventListener("change", function () {
            Array.from(selectedCustomColors).forEach(function (c) {
                if (String(c).toLowerCase() === color.toLowerCase()) {
                    selectedCustomColors.delete(c);
                }
            });
            if (checkbox.checked) {
                selectedCustomColors.add(color);
            }
            const nextCount = customColorOptions.querySelectorAll('input[type="checkbox"]:checked').length;
            updateSelectAllState(customColorSelectAll, availableColors.length, nextCount);
        });

        const text = document.createElement("span");
        text.textContent = color;

        label.htmlFor = checkbox.id;
        label.append(checkbox, text);
        customColorOptions.appendChild(label);
    });

    updateSelectAllState(customColorSelectAll, availableColors.length, checkedCount);
}

function getCurrentCustomPartNames() {
    const names = [];
    const seen = new Set();
    variationEntries.forEach(function (entry) {
        const name = entry.nameInput.value.trim();
        if (!name) return;
        const key = name.toLowerCase();
        if (seen.has(key)) return;
        seen.add(key);
        names.push(name);
    });
    return names;
}

function renderCustomPartQuantities() {
    if (!customMaterialRequirements) return;
    customMaterialRequirements.replaceChildren();

    const parts = getCurrentCustomPartNames();
    if (parts.length === 0) {
        const empty = document.createElement("p");
        empty.className = "text-muted mb-0";
        empty.textContent = "Add Customizable Parts on the PRODUCT tab to set quantity per part.";
        customMaterialRequirements.appendChild(empty);
    } else {
        const selectedYarns = getYarnMaterials().filter(function (m) {
            return selectedCustomYarns.has(String(m.id));
        });
        const firstYarn = selectedYarns[0] || getYarnMaterials()[0] || null;
        const unit = firstYarn ? (getMaterialUnit(firstYarn, "") || firstYarn.unit || "") : "";

        const card = document.createElement("div");
        card.className = "material-requirement-card";

        const rowList = document.createElement("div");
        rowList.className = "material-requirement-rows";

        parts.forEach(function (partName, idx) {
            const key = partName.toLowerCase();
            const row = document.createElement("div");
            row.className = "custom-part-qty-row";

            const label = document.createElement("label");
            label.className = "custom-part-qty-name";
            const inputId = "custom-part-qty-" + idx;
            label.htmlFor = inputId;
            label.textContent = partName;

            const qtyWrap = document.createElement("div");
            qtyWrap.className = "material-quantity-row";

            const input = document.createElement("input");
            input.type = "number";
            input.className = "form-control";
            input.id = inputId;
            input.min = "0";
            input.step = "any";
            input.value = customPartQuantities.has(key) ? String(customPartQuantities.get(key)) : "0";
            input.addEventListener("input", function () {
                customPartQuantities.set(key, input.value);
            });

            const unitSpan = document.createElement("span");
            unitSpan.className = "material-unit" + (unit ? "" : " is-missing");
            unitSpan.textContent = unit || "No unit";

            qtyWrap.append(input, unitSpan);
            row.append(label, qtyWrap);
            rowList.appendChild(row);
        });

        card.appendChild(rowList);
        customMaterialRequirements.appendChild(card);
    }

    // Render cards for checked Other Raw Materials (non-yarn)
    const selectedOthers = getOtherRawMaterials().filter(function (m) {
        return selectedCustomOtherMaterials.has(String(m.id));
    });

    if (selectedOthers.length > 0) {
        const heading = document.createElement("div");
        heading.className = "custom-other-section-title";
        heading.textContent = "Other Raw Materials";
        customMaterialRequirements.appendChild(heading);

        selectedOthers.forEach(function (material) {
            const matId = String(material.id);
            const state = selectedCustomOtherMaterials.get(matId) || { color: "", quantity: "0" };
            const safeId = matId.replace(/[^a-zA-Z0-9_-]/g, "-");

            const otherCard = document.createElement("div");
            otherCard.className = "material-requirement-card";

            const header = document.createElement("div");
            header.className = "material-requirement-header";
            const nameEl = document.createElement("span");
            nameEl.className = "material-requirement-name";
            nameEl.textContent = material.name;
            header.appendChild(nameEl);

            const row = document.createElement("div");
            row.className = "custom-other-mat-row";

            // Color / Variation dropdown
            const colorField = document.createElement("div");
            colorField.className = "material-requirement-field";
            const colorLabel = document.createElement("label");
            colorLabel.className = "form-label";
            colorLabel.htmlFor = "custom-other-color-" + safeId;
            colorLabel.textContent = "Color / Variation";
            const colorSelect = document.createElement("select");
            colorSelect.className = "form-select material-requirement-color";
            colorSelect.id = colorLabel.htmlFor;

            if (material.colors.length === 0) {
                colorSelect.appendChild(new Option("No variation", ""));
                colorSelect.disabled = true;
            } else {
                const placeholder = new Option("Select Variation", "");
                placeholder.disabled = true;
                colorSelect.appendChild(placeholder);
                material.colors.forEach(function (c) {
                    colorSelect.appendChild(new Option(c.name, c.name));
                });
                colorSelect.value = state.color || "";
            }
            colorField.append(colorLabel, colorSelect);

            // Quantity + unit
            const qtyField = document.createElement("div");
            qtyField.className = "material-requirement-field";
            const qtyLabel = document.createElement("label");
            qtyLabel.className = "form-label";
            qtyLabel.htmlFor = "custom-other-qty-" + safeId;
            qtyLabel.textContent = "Quantity";

            const qtyRow = document.createElement("div");
            qtyRow.className = "material-quantity-row";
            const qtyInput = document.createElement("input");
            qtyInput.type = "number";
            qtyInput.className = "form-control";
            qtyInput.id = qtyLabel.htmlFor;
            qtyInput.min = "0";
            qtyInput.step = "any";
            qtyInput.value = String(state.quantity);

            const unitSpan = document.createElement("span");
            unitSpan.className = "material-unit";
            function syncUnit() {
                const u = getMaterialUnit(material, colorSelect.value);
                unitSpan.textContent = u || "No unit";
                unitSpan.classList.toggle("is-missing", !u);
            }
            syncUnit();

            colorSelect.addEventListener("change", function () {
                state.color = colorSelect.value;
                selectedCustomOtherMaterials.set(matId, state);
                syncUnit();
            });
            qtyInput.addEventListener("input", function () {
                state.quantity = qtyInput.value;
                selectedCustomOtherMaterials.set(matId, state);
            });

            qtyRow.append(qtyInput, unitSpan);
            qtyField.append(qtyLabel, qtyRow);

            row.append(colorField, qtyField);
            otherCard.append(header, row);
            customMaterialRequirements.appendChild(otherCard);
        });
    }
}

function renderCustomYarnOptions() {
    if (!customYarnOptions) return;
    customYarnOptions.replaceChildren();

    const yarns = getYarnMaterials();
    if (yarns.length === 0) {
        const empty = document.createElement("p");
        empty.className = "text-muted mb-0";
        empty.textContent = "No yarn materials available.";
        customYarnOptions.appendChild(empty);
        updateSelectAllState(customYarnSelectAll, 0, 0);
        renderCustomColorOptions();
        renderCustomOtherMaterialsOptions();
        renderCustomPartQuantities();
        return;
    }

    let checkedCount = 0;
    yarns.forEach(function (material) {
        const id = String(material.id);
        const label = document.createElement("label");
        label.className = "material-option";

        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.className = "form-check-input";
        checkbox.value = id;
        checkbox.id = "custom-yarn-" + id.replace(/[^a-zA-Z0-9_-]/g, "-");
        checkbox.checked = selectedCustomYarns.has(id);
        if (checkbox.checked) checkedCount += 1;

        checkbox.addEventListener("change", function () {
            if (checkbox.checked) selectedCustomYarns.add(id);
            else selectedCustomYarns.delete(id);
            const nextCount = customYarnOptions.querySelectorAll('input[type="checkbox"]:checked').length;
            updateSelectAllState(customYarnSelectAll, yarns.length, nextCount);
            renderCustomColorOptions();
            renderCustomPartQuantities();
        });

        const text = document.createElement("span");
        text.textContent = material.name;

        label.htmlFor = checkbox.id;
        label.append(checkbox, text);
        customYarnOptions.appendChild(label);
    });

    updateSelectAllState(customYarnSelectAll, yarns.length, checkedCount);
    renderCustomColorOptions();
    renderCustomOtherMaterialsOptions();
    renderCustomPartQuantities();
}

if (customOtherSelectAll) {
    customOtherSelectAll.addEventListener("change", function () {
        const others = getOtherRawMaterials();
        selectedCustomOtherMaterials.clear();
        if (customOtherSelectAll.checked) {
            others.forEach(function (m) {
                selectedCustomOtherMaterials.set(String(m.id), {
                    color: m.colors.length === 1 ? m.colors[0].name : "",
                    quantity: "0"
                });
            });
        }
        renderCustomOtherMaterialsOptions();
        renderCustomPartQuantities();
    });
}

if (customYarnSelectAll) {
    customYarnSelectAll.addEventListener("change", function () {
        const yarns = getYarnMaterials();
        selectedCustomYarns.clear();
        if (customYarnSelectAll.checked) {
            yarns.forEach(function (m) { selectedCustomYarns.add(String(m.id)); });
        }
        renderCustomYarnOptions();
    });
}

if (customColorSelectAll) {
    customColorSelectAll.addEventListener("change", function () {
        const colors = getAvailableCustomColors();
        selectedCustomColors.clear();
        if (customColorSelectAll.checked) {
            colors.forEach(function (c) { selectedCustomColors.add(c); });
        }
        renderCustomColorOptions();
    });
}

function renderRawMaterials() {
    refreshStandardMaterialCards();
}

const MATERIAL_COLOR_COLUMNS = [
    "materials_variation",
    "materials_variations",
    "material_variation",
    "material_variations"
];
const COLOR_NAME_KEYS = [
    "name", "color", "colour", "color_name", "variation", "variation_name",
    "materials_variation", "material_variation", "value", "label"
];

function parseMaterialColors(value) {
    const colors = [];
    const seen = new Set();

    function addColor(name, unit) {
        const clean = String(name === null || name === undefined ? "" : name)
            .trim()
            .replace(/^"(.*)"$/, "$1")
            .trim();
        if (!clean || seen.has(clean.toLowerCase())) {
            return;
        }
        seen.add(clean.toLowerCase());
        colors.push({ name: clean, unit: String(unit || "").trim() });
    }

    function addItem(item) {
        if (item === null || item === undefined) {
            return;
        }
        if (typeof item !== "object") {
            addColor(item, "");
            return;
        }
        const nameKey = COLOR_NAME_KEYS.find(function (key) {
            return item[key] !== null && item[key] !== undefined && String(item[key]).trim();
        });
        if (nameKey) {
            addColor(item[nameKey], item.unit || item.material_unit);
        }
    }

    if (typeof value === "string") {
        const text = value.trim();
        if (text.startsWith("[") || text.startsWith("{")) {
            try {
                value = JSON.parse(text);
            } catch (error) {
                value = text.replace(/^\{|\}$/g, "").split(",");
            }
        } else {
            value = text.split(",");
        }
    }

    if (Array.isArray(value)) {
        value.forEach(addItem);
    } else if (value && typeof value === "object") {
        const hasNameKey = COLOR_NAME_KEYS.some(function (key) { return key in value; });
        if (hasNameKey) {
            addItem(value);
        } else {
            Object.keys(value).forEach(function (key) {
                const entry = value[key];
                addColor(key, entry && typeof entry === "object" ? entry.unit : "");
            });
        }
    }

    return colors;
}

function getRawMaterialColors(row) {
    const extraColumns = Object.keys(row).filter(function (key) {
        return /variation|colou?r/i.test(key) && !MATERIAL_COLOR_COLUMNS.includes(key);
    });
    const columns = MATERIAL_COLOR_COLUMNS.concat(extraColumns);

    for (const column of columns) {
        if (row[column] === null || row[column] === undefined) {
            continue;
        }
        const colors = parseMaterialColors(row[column]);
        if (colors.length > 0) {
            return colors;
        }
    }

    console.warn("No colors found for raw material:", row);
    return [];
}

async function loadRawMaterials() {
    materialOptions.textContent = "Loading raw materials...";
    rawMaterialsLoadError = null;
    try {
        const rows = await requestRawMaterials();
        rawMaterials = rows.map(function (row, index) {
            const name = getRawMaterialName(row, index);
            const unitField = ["unit", "material_unit", "unit_of_measure"].find(function (field) {
                return row[field] !== null && row[field] !== undefined && String(row[field]).trim();
            });
            const colors = getRawMaterialColors(row);
            const colorUnit = colors.find(function (color) { return color.unit; });
            return {
                id: getRawMaterialId(row, name, index),
                name: name,
                category: String(row.material_category || row.category || "").trim(),
                unit: unitField ? String(row[unitField]).trim() : (colorUnit ? colorUnit.unit : ""),
                colors: colors
            };
        });
        renderRawMaterials();
        syncCustomizableMode();
    } catch (error) {
        rawMaterialsLoadError = error;
        rawMaterials = [];
        materialOptions.replaceChildren();
        const failed = document.createElement("p");
        failed.className = "text-danger mb-0";
        failed.textContent = "Couldn't load raw materials.";
        materialOptions.appendChild(failed);
        console.error(error);
    }
}

function collectMaterialRequirements(productId) {
    const rows = [];

    if (isCustomizableMode()) {
        const yarns = getYarnMaterials().filter(function (m) {
            return selectedCustomYarns.has(String(m.id));
        });
        const selectedColorKeys = new Set(
            Array.from(selectedCustomColors).map(function (c) { return String(c).toLowerCase(); })
        );

        const parts = getCurrentCustomPartNames();
        const totalPartQty = parts.reduce(function (sum, partName) {
            const q = Number(customPartQuantities.get(partName.toLowerCase()));
            return sum + (Number.isFinite(q) && q > 0 ? q : 0);
        }, 0);
        const qtyRequired = Number.isFinite(totalPartQty) && totalPartQty >= 0 ? Math.round(totalPartQty * 100) / 100 : 0;

        yarns.forEach(function (yarn) {
            const matchingColors = (yarn.colors || []).filter(function (c) {
                return c && c.name && selectedColorKeys.has(String(c.name).toLowerCase());
            });

            if (matchingColors.length > 0) {
                matchingColors.forEach(function (c) {
                    rows.push({
                        product_id: productId,
                        material_id: String(yarn.id),
                        material_name: yarn.name,
                        color: c.name,
                        quantity_required: qtyRequired,
                        unit: getMaterialUnit(yarn, c.name) || "pcs"
                    });
                });
            } else {
                rows.push({
                    product_id: productId,
                    material_id: String(yarn.id),
                    material_name: yarn.name,
                    color: null,
                    quantity_required: qtyRequired,
                    unit: yarn.unit || "pcs"
                });
            }
        });

        // Include checked Other Raw Materials (non-yarn)
        getOtherRawMaterials().forEach(function (material) {
            const matId = String(material.id);
            if (!selectedCustomOtherMaterials.has(matId)) return;
            const entry = selectedCustomOtherMaterials.get(matId) || { color: "", quantity: "0" };
            const color = entry.color ? String(entry.color).trim() : "";
            const qty = Number(entry.quantity);
            const resolvedQty = Number.isFinite(qty) && qty >= 0 ? Math.round(qty * 100) / 100 : 0;
            rows.push({
                product_id: productId,
                material_id: matId,
                material_name: material.name,
                color: color || null,
                quantity_required: resolvedQty,
                unit: getMaterialUnit(material, color) || "pcs"
            });
        });

        return rows;
    }

    const activeTargets = getVariationMaterialTargets();
    activeTargets.forEach(function (target) {
        const varMatMap = variationMaterialMap.get(target.variationKey);
        if (!varMatMap) return;

        varMatMap.forEach(function (entries, materialId) {
            const material = rawMaterials.find(function (item) {
                return String(item.id) === String(materialId);
            });
            if (!material || !Array.isArray(entries)) return;

            entries.forEach(function (entry) {
                const color = entry.color ? String(entry.color).trim() : "";
                const rawQty = entry.quantity;
                const hasQuantity = rawQty !== "" && rawQty !== null && rawQty !== undefined;
                const quantity = Number(rawQty);

                if (!color && (!hasQuantity || !Number.isFinite(quantity) || quantity <= 0)) {
                    return;
                }

                const resolvedUnit = getMaterialUnit(material, color) || "pcs";
                rows.push({
                    product_id: productId,
                    variation_name: target.variationName,
                    material_id: String(material.id),
                    material_name: material.name,
                    color: color || null,
                    quantity_required: Number.isFinite(quantity) && quantity >= 0 ? Math.round(quantity * 100) / 100 : 0,
                    unit: resolvedUnit
                });
            });
        });
    });

    return rows;
}

async function syncMaterialsRequirements(productId) {
    const payload = collectMaterialRequirements(productId);

    const deleteUrl = new URL(MATERIALS_REQUIRED_TABLE, SUPABASE_REST_URL);
    deleteUrl.searchParams.set("product_id", "eq." + productId);

    const deleteResponse = await fetch(deleteUrl, {
        method: "DELETE",
        headers: {
            ...getApiHeaders(),
            Accept: "application/json"
        }
    });

    if (!deleteResponse.ok) {
        throw await getResponseError(deleteResponse);
    }

    if (payload.length === 0) {
        return [];
    }

    let attemptPayload = payload.map(function (row) { return { ...row }; });
    for (let i = 0; i < 4; i += 1) {
        const insertUrl = new URL(MATERIALS_REQUIRED_TABLE, SUPABASE_REST_URL);
        const insertResponse = await fetch(insertUrl, {
            method: "POST",
            headers: {
                ...getApiHeaders(),
                "Content-Type": "application/json",
                Accept: "application/json",
                Prefer: "return=representation"
            },
            body: JSON.stringify(attemptPayload)
        });

        if (insertResponse.ok) {
            return await insertResponse.json();
        }

        const err = await getResponseError(insertResponse);
        const missing = String(err.message || "").match(/Could not find the '([^']+)' column/i);
        if (missing && attemptPayload.some(function (r) { return Object.prototype.hasOwnProperty.call(r, missing[1]); })) {
            const missingCol = missing[1];
            attemptPayload = attemptPayload.map(function (r) {
                const copy = { ...r };
                // Preserve per-variation assignment in material_name when DB lacks variation_name column
                if (missingCol === "variation_name" && copy.variation_name && copy.material_name) {
                    const cleanName = String(copy.material_name).replace(/\s*\[[^\]]+\]\s*$/, "").trim();
                    copy.material_name = cleanName + " [" + String(copy.variation_name).trim() + "]";
                }
                delete copy[missingCol];
                return copy;
            });
            continue;
        }
        throw err;
    }

    return [];
}

async function loadProductMaterialRequirements(productId, requestGeneration) {
    materialRequirementValues.clear();
    variationMaterialMap.clear();
    activeMaterialVariationKey = "";
    selectedCustomYarns.clear();
    selectedCustomColors.clear();
    selectedCustomOtherMaterials.clear();
    customPartQuantities.clear();
    if (materialRequirements) {
        materialRequirements.replaceChildren();
    }

    const url = new URL(MATERIALS_REQUIRED_TABLE, SUPABASE_REST_URL);
    url.searchParams.set("select", "*");
    url.searchParams.set("product_id", "eq." + productId);
    url.searchParams.set("order", "requirement_id.asc");

    const response = await fetch(url, {
        headers: {
            ...getApiHeaders(),
            Accept: "application/json"
        }
    });

    if (!response.ok) {
        throw await getResponseError(response);
    }

    const rows = await response.json();
    if (requestGeneration !== materialRequirementsLoadGeneration) {
        return;
    }

    const targets = getVariationMaterialTargets();
    const defaultVarKey = targets[0] ? targets[0].variationKey : "";
    const yarnIdSet = new Set(getYarnMaterials().map(function (m) { return String(m.id); }));
    let savedCustomYarnTotalQty = 0;

    if (Array.isArray(rows) && rows.length > 0) {
        rows.forEach(function (row) {
            const rawMatName = String(row.material_name || "");
            const tagMatch = rawMatName.match(/\s*\[([^\]]+)\]\s*$/);
            const parsedVarName = (row.variation_name && String(row.variation_name).trim())
                || (tagMatch ? tagMatch[1].trim() : "");
            const baseMatName = tagMatch ? rawMatName.replace(/\s*\[[^\]]+\]\s*$/, "").trim() : rawMatName.trim();

            const matchedMaterial = rawMaterials.find(function (m) {
                return String(m.id) === String(row.material_id) ||
                    m.name.toLowerCase() === baseMatName.toLowerCase();
            });
            const matKey = matchedMaterial ? String(matchedMaterial.id) : String(row.material_id);
            if (yarnIdSet.has(matKey)) {
                selectedCustomYarns.add(matKey);
                if (row.color && String(row.color).trim()) {
                    selectedCustomColors.add(String(row.color).trim());
                }
                const qNum = Number(row.quantity_required);
                if (Number.isFinite(qNum) && qNum > savedCustomYarnTotalQty) {
                    savedCustomYarnTotalQty = qNum;
                }
            } else {
                selectedCustomOtherMaterials.set(matKey, {
                    color: row.color ? String(row.color).trim() : "",
                    quantity: row.quantity_required !== null && row.quantity_required !== undefined
                        ? String(row.quantity_required)
                        : "0"
                });
            }

            const entryObj = {
                color: row.color || "",
                quantity: row.quantity_required !== null && row.quantity_required !== undefined
                    ? String(row.quantity_required)
                    : "0"
            };

            if (parsedVarName) {
                const varKey = parsedVarName.toLowerCase();
                const varMatMap = getOrCreateVariationMaterials(varKey);
                const list = varMatMap.get(matKey) || [];
                list.push(entryObj);
                varMatMap.set(matKey, list);
            } else if (targets.length > 0) {
                // Legacy row without variation tag: assign to all variations so none are left blank
                targets.forEach(function (t) {
                    const varMatMap = getOrCreateVariationMaterials(t.variationKey);
                    const list = varMatMap.get(matKey) || [];
                    list.push({ ...entryObj });
                    varMatMap.set(matKey, list);
                });
            } else if (defaultVarKey) {
                const varMatMap = getOrCreateVariationMaterials(defaultVarKey);
                const list = varMatMap.get(matKey) || [];
                list.push(entryObj);
                varMatMap.set(matKey, list);
            }
        });
    }

    // Restore per-part yarn quantities for customizable products
    if (savedCustomYarnTotalQty > 0) {
        const customParts = getCurrentCustomPartNames();
        if (customParts.length > 0) {
            const perPart = Math.max(1, Math.round((savedCustomYarnTotalQty / customParts.length) * 100) / 100);
            customParts.forEach(function (partName) {
                customPartQuantities.set(partName.toLowerCase(), String(perPart));
            });
        }
    }

    refreshStandardMaterialCards();
    renderCustomYarnOptions();
}

async function syncFinishedGoods(productId, variationRows) {
    const payload = variationRows.map(function (item) {
        const row = {
            product_id: productId,
            variation_name: item.name,
            variation_quantity: item.quantity,
            variation_image: item.image || ""
        };
        if (item.id !== null && item.id !== undefined) {
            row.id = item.id;
        }
        return row;
    });

    let savedVariations = [];
    if (payload.length > 0) {
        const upsertUrl = new URL(FINISHED_GOODS_TABLE, SUPABASE_REST_URL);
        upsertUrl.searchParams.set("on_conflict", "id");

        const upsertResponse = await fetch(upsertUrl, {
            method: "POST",
            headers: {
                ...getApiHeaders(),
                "Content-Type": "application/json",
                Accept: "application/json",
                Prefer: "resolution=merge-duplicates,return=representation"
            },
            body: JSON.stringify(payload)
        });

        if (!upsertResponse.ok) {
            throw await getResponseError(upsertResponse);
        }

        savedVariations = await upsertResponse.json();
        if (!Array.isArray(savedVariations) || savedVariations.length !== payload.length) {
            throw new Error("Supabase did not return all saved finished-good variations. Check the finished_goods select policy.");
        }
    }

    const deleteUrl = new URL(FINISHED_GOODS_TABLE, SUPABASE_REST_URL);
    deleteUrl.searchParams.set("product_id", "eq." + productId);
    if (savedVariations.length > 0) {
        const savedIds = savedVariations.map(function (variation) {
            if (variation.id === null || variation.id === undefined) {
                throw new Error("Supabase did not return an ID for a saved finished-good variation.");
            }
            return String(variation.id);
        });
        deleteUrl.searchParams.set("id", "not.in.(" + savedIds.join(",") + ")");
    }

    const deleteResponse = await fetch(deleteUrl, {
        method: "DELETE",
        headers: {
            ...getApiHeaders(),
            Accept: "application/json"
        }
    });

    if (!deleteResponse.ok) {
        throw await getResponseError(deleteResponse);
    }

    return savedVariations;
}

/* ===== Categories ===== */

function addOption(select, value, label) {
    if (Array.from(select.options).some(function (option) { return option.value === value; })) {
        return;
    }

    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    select.appendChild(option);
}

function updateCategories() {
    const categories = new Set(["Keychain", "Bouquet"]);
    products.forEach(function (product) {
        if (product.product_category) {
            categories.add(String(product.product_category));
        }
    });

    Array.from(categorySelect.options).forEach(function (option) {
        if (option.value) {
            categories.add(option.value);
        }
    });

    const selectedFilter = categoryFilter.value;
    categoryFilter.replaceChildren(new Option("All Categories", "all"));
    Array.from(categories).sort().forEach(function (category) {
        addOption(categoryFilter, category, category);
    });
    categoryFilter.value = categories.has(selectedFilter) ? selectedFilter : "all";

    categories.forEach(function (category) {
        addOption(categorySelect, category, category);
    });
}

/* ===== Product table ===== */

function addCell(row, value, className) {
    const cell = document.createElement("td");
    if (className) {
        cell.className = className;
    }
    cell.textContent = value === null || value === undefined ? "" : String(value);
    row.appendChild(cell);
    return cell;
}

// The little square that shows an image, or an icon when there is none
function createImageBox(imageUrl) {
    const container = document.createElement("div");
    container.className = "product-img";

    if (isWebUrl(imageUrl)) {
        const image = document.createElement("img");
        image.src = new URL(imageUrl).href;
        image.alt = "Product";
        image.loading = "lazy";
        container.appendChild(image);
    } else {
        const icon = document.createElement("i");
        icon.className = "bi bi-image";
        container.appendChild(icon);
    }

    return container;
}

function addImageCell(row, imageUrl) {
    const cell = document.createElement("td");
    cell.appendChild(createImageBox(imageUrl));
    row.appendChild(cell);
}

function addActionsCell(row, product) {
    const cell = document.createElement("td");
    cell.className = "actions";

    const button = document.createElement("button");
    button.type = "button";
    button.className = "icon-btn row-menu-btn";
    button.dataset.productId = String(product.product_id);
    button.setAttribute("aria-label", "Actions for " + (product.product_name || product.product_sku || "product"));
    button.setAttribute("aria-haspopup", "true");
    button.setAttribute("aria-expanded", "false");

    const icon = document.createElement("i");
    icon.className = "bi bi-three-dots-vertical";
    button.appendChild(icon);

    cell.appendChild(button);
    row.appendChild(cell);
}

function formatPrice(value) {
    const price = Number(value);
    return Number.isFinite(price)
        ? new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" }).format(price)
        : String(value || "");
}

function renderProducts() {
    closeRowMenu();

    const visibleProducts = products.filter(function (product) {
        return categoryFilter.value === "all" ||
            String(product.product_category) === categoryFilter.value;
    });

    productRows.replaceChildren();
    if (visibleProducts.length === 0) {
        const row = document.createElement("tr");
        const cell = addCell(row, products.length ? "No products in this category." : "No products yet.");
        cell.colSpan = 10;
        cell.className = "text-center text-muted";
        productRows.appendChild(row);
        return;
    }

    visibleProducts.forEach(function (product) {
        const row = document.createElement("tr");
        addCell(row, product.product_sku, "sku");
        addImageCell(row, product.product_image);   // only the main product image, never the variation images
        addCell(row, product.product_name, "product-name");
        addCell(row, product.product_category);
        const variations = getProductVariations(product);
        const variationsLabel = variations.length
            ? variations.map(function (variation) { return variation.name; }).join(", ")
            : "-";
        addCell(row, variationsLabel, "variation");
        addCell(row, product.customizable ? "Yes" : "No");
        addCell(row, formatPrice(product.product_price), "price");
        addCell(row, product.lowstock_thereshold, "threshold");

        const statusCell = addCell(row, "");
        const status = String(product.product_status || "").toLowerCase();
        const badge = document.createElement("span");
        badge.className = "badge " + (status === "active" ? "status-in" : "status-inactive");
        badge.textContent = product.product_status || "";
        statusCell.appendChild(badge);

        addActionsCell(row, product);
        productRows.appendChild(row);
    });
}

async function loadProducts() {
    productRows.innerHTML = '<tr><td colspan="10" class="text-center text-muted">Loading products...</td></tr>';
    try {
        products = await requestProducts();
        updateCategories();
        renderProducts();
        clearMessage(pageMessage);
    } catch (error) {
        productRows.innerHTML = '<tr><td colspan="10" class="text-center text-muted">Products could not be loaded.</td></tr>';
        showMessage(pageMessage, error.message, false);
    }
}

function findProduct(id) {
    return products.find(function (product) {
        return String(product.product_id) === String(id);
    }) || null;
}

/* ===== Product variations ===== */

const variationEntries = [];
let variationSequence = 0;

function isCustomizableMode() {
    return Boolean(customizableCheckbox && customizableCheckbox.checked);
}

function applyEntryMode(entry, customizable) {
    entry.row.classList.toggle("is-customizable", customizable);
    entry.nameInput.placeholder = customizable ? "Part name (e.g. Flower 1)" : "Variation name";
    entry.nameLabel.textContent = customizable ? "Part Name" : "Variation";
    entry.upload.setAttribute("aria-label", customizable ? "Choose part image" : "Choose variation image");
    entry.removeButton.setAttribute("aria-label", customizable ? "Remove part" : "Remove variation");
    entry.removeButton.title = customizable ? "Remove part" : "Remove variation";
}

function updateBulkVariationBar() {
    if (!bulkVariationBar) return;
    bulkVariationBar.hidden = isCustomizableMode() || variationEntries.length < 2;
}

function syncCustomizableMode() {
    const customizable = isCustomizableMode();
    if (variationSectionLabel) {
        variationSectionLabel.textContent = customizable ? "Customizable Parts" : "Variations";
    }
    if (addVariationBtn) {
        addVariationBtn.textContent = customizable ? "Add Part" : "Add Variation";
    }
    if (standardMaterialsSection) {
        standardMaterialsSection.hidden = customizable;
    }
    if (customMaterialsSection) {
        customMaterialsSection.hidden = !customizable;
    }
    if (customizable) {
        renderCustomYarnOptions();
    }
    variationEntries.forEach(function (entry) {
        applyEntryMode(entry, customizable);
    });
    updateBulkVariationBar();
}

function showEntryPreview(entry) {
    const url = entry.previewUrl || entry.existingImage;
    if (url) {
        entry.preview.src = url;
        entry.preview.hidden = false;
        entry.upload.classList.add("has-image");
        if (entry.adjustButton) entry.adjustButton.hidden = false;
    } else {
        entry.preview.removeAttribute("src");
        entry.preview.hidden = true;
        entry.upload.classList.remove("has-image");
        if (entry.adjustButton) entry.adjustButton.hidden = true;
    }
}

function createVariationEntry(variation) {
    variationSequence += 1;
    const sequence = variationSequence;
    const customizable = isCustomizableMode();

    const row = document.createElement("div");
    row.className = "variation-form-row";

    const nameField = document.createElement("div");
    nameField.className = "variation-field";
    const nameLabel = document.createElement("label");
    nameLabel.className = "visually-hidden";
    nameLabel.htmlFor = "variation-name-" + sequence;
    nameLabel.textContent = customizable ? "Part Name" : "Variation";
    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.className = "variation-name-input";
    nameInput.id = nameLabel.htmlFor;
    nameInput.placeholder = customizable ? "Part name (e.g. Flower 1)" : "Variation name";
    nameInput.maxLength = 50;
    nameInput.autocomplete = "off";
    nameInput.value = variation && variation.name ? variation.name : "";
    nameInput.addEventListener("input", function () {
        if (isCustomizableMode()) renderCustomPartQuantities();
        else refreshStandardMaterialCards();
    });
    nameField.append(nameLabel, nameInput);

    const quantityField = document.createElement("div");
    quantityField.className = "variation-field quantity-field";
    const quantityLabel = document.createElement("label");
    quantityLabel.className = "form-label";
    quantityLabel.htmlFor = "variation-quantity-" + sequence;
    quantityLabel.textContent = "Quantity";
    const quantityInput = document.createElement("input");
    quantityInput.type = "number";
    quantityInput.className = "form-control";
    quantityInput.id = quantityLabel.htmlFor;
    quantityInput.min = "0";
    quantityInput.step = "1";
    quantityInput.value = variation && variation.quantity !== undefined
        ? String(variation.quantity)
        : "0";
    quantityField.append(quantityLabel, quantityInput);

    const lowStockField = document.createElement("div");
    lowStockField.className = "variation-field lowstock-field";
    const lowStockLabel = document.createElement("label");
    lowStockLabel.className = "form-label";
    lowStockLabel.htmlFor = "variation-lowstock-" + sequence;
    lowStockLabel.textContent = "Low Stock";
    const lowStockInput = document.createElement("input");
    lowStockInput.type = "number";
    lowStockInput.className = "form-control";
    lowStockInput.id = lowStockLabel.htmlFor;
    lowStockInput.min = "0";
    lowStockInput.step = "1";
    lowStockInput.value = variation && variation.lowStock !== undefined
        ? String(variation.lowStock)
        : "0";
    lowStockField.append(lowStockLabel, lowStockInput);

    const upload = document.createElement("label");
    upload.className = "upload-box variation-image";
    upload.title = "Choose image";
    upload.setAttribute("aria-label", customizable ? "Choose part image" : "Choose variation image");
    const imageField = document.createElement("div");
    imageField.className = "variation-field variation-image-field";
    const imageLabel = document.createElement("span");
    imageLabel.className = "visually-hidden";
    imageLabel.textContent = "Image";
    imageField.appendChild(imageLabel);

    const fileInput = document.createElement("input");
    fileInput.type = "file";
    fileInput.className = "visually-hidden";
    fileInput.id = "variation-image-" + sequence;
    fileInput.accept = "image/png,image/jpeg,image/webp,image/gif";

    const preview = document.createElement("img");
    preview.alt = "Variation preview";
    preview.hidden = true;

    const placeholder = document.createElement("span");
    placeholder.className = "upload-placeholder";
    const placeholderIcon = document.createElement("i");
    placeholderIcon.className = "bi bi-image";
    placeholder.appendChild(placeholderIcon);

    upload.appendChild(fileInput);
    upload.appendChild(preview);
    upload.appendChild(placeholder);

    const adjustButton = document.createElement("button");
    adjustButton.type = "button";
    adjustButton.className = "variation-adjust-btn";
    adjustButton.title = "Adjust image position & size";
    adjustButton.setAttribute("aria-label", "Adjust variation image position and size");
    adjustButton.innerHTML = '<i class="bi bi-crop" aria-hidden="true"></i>';
    adjustButton.hidden = true;

    imageField.appendChild(upload);
    imageField.appendChild(adjustButton);

    const removeButton = document.createElement("button");
    removeButton.type = "button";
    removeButton.className = "btn remove-variation-btn";
    removeButton.setAttribute("aria-label", customizable ? "Remove part" : "Remove variation");
    removeButton.title = customizable ? "Remove part" : "Remove variation";
    removeButton.innerHTML = '<i class="bi bi-x-lg" aria-hidden="true"></i>';

    const entry = {
        id: variation && variation.id !== undefined ? variation.id : null,
        row: row,
        nameLabel: nameLabel,
        nameInput: nameInput,
        upload: upload,
        fileInput: fileInput,
        preview: preview,
        quantityInput: quantityInput,
        lowStockInput: lowStockInput,
        adjustButton: adjustButton,
        removeButton: removeButton,
        existingImage: variation && variation.image ? variation.image : null,
        previewUrl: null,
        rawImageUrl: null,
        adjustedFile: null
    };

    function applyAdjustedVariationFile(file) {
        entry.adjustedFile = file;
        if (entry.previewUrl) URL.revokeObjectURL(entry.previewUrl);
        entry.previewUrl = URL.createObjectURL(file);
        showEntryPreview(entry);
    }

    adjustButton.addEventListener("click", function (event) {
        event.preventDefault();
        event.stopPropagation();
        const src = entry.rawImageUrl || entry.existingImage || entry.previewUrl;
        if (!src) return;
        const label = entry.nameInput.value.trim() || "Variation";
        openImageAdjuster(src, "Adjust " + label + " Image", applyAdjustedVariationFile);
    });

    fileInput.addEventListener("change", function () {
        const file = fileInput.files[0];
        if (!file) {
            showEntryPreview(entry);
            return;
        }

        try {
            validateProductImage(file);
        } catch (error) {
            fileInput.value = "";
            showEntryPreview(entry);
            showMessage(formMessage, error.message, false);
            return;
        }

        clearMessage(formMessage);
        entry.adjustedFile = null;
        if (entry.rawImageUrl) URL.revokeObjectURL(entry.rawImageUrl);
        entry.rawImageUrl = URL.createObjectURL(file);
        if (entry.previewUrl) URL.revokeObjectURL(entry.previewUrl);
        entry.previewUrl = URL.createObjectURL(file);
        showEntryPreview(entry);

        const label = entry.nameInput.value.trim() || "Variation";
        openImageAdjuster(entry.rawImageUrl, "Adjust " + label + " Image", applyAdjustedVariationFile);
    });

    removeButton.addEventListener("click", function () {
        removeVariationEntry(entry);
    });

    row.append(imageField, nameField, quantityField, lowStockField, removeButton);
    applyEntryMode(entry, customizable);
    variationEntries.push(entry);
    variationList.appendChild(row);
    showEntryPreview(entry);
    updateBulkVariationBar();
    return entry;
}

function removeVariationEntry(entry) {
    if (entry.previewUrl) {
        URL.revokeObjectURL(entry.previewUrl);
    }
    if (entry.rawImageUrl) {
        URL.revokeObjectURL(entry.rawImageUrl);
    }
    const index = variationEntries.indexOf(entry);
    if (index >= 0) {
        variationEntries.splice(index, 1);
    }
    entry.row.remove();
    updateBulkVariationBar();
    if (isCustomizableMode()) renderCustomPartQuantities();
    else refreshStandardMaterialCards();
}

function clearVariations() {
    variationEntries.forEach(function (entry) {
        if (entry.previewUrl) {
            URL.revokeObjectURL(entry.previewUrl);
        }
        if (entry.rawImageUrl) {
            URL.revokeObjectURL(entry.rawImageUrl);
        }
    });
    variationEntries.splice(0, variationEntries.length);
    variationList.replaceChildren();
    updateBulkVariationBar();
}

function resetVariations() {
    clearVariations();
    createVariationEntry();
}

function collectVariations() {
    const result = [];
    const seen = new Set();
    const customizable = isCustomizableMode();

    variationEntries.forEach(function (entry) {
        const name = entry.nameInput.value.trim();

        if (customizable) {
            if (!name) {
                return;
            }

            const key = name.toLowerCase();
            if (seen.has(key)) {
                throw new Error('The customizable part "' + name + '" is listed more than once.');
            }
            seen.add(key);

            result.push({
                id: entry.id,
                name: name,
                quantity: 0,
                file: null,
                existingImage: null
            });
            return;
        }

        const file = entry.adjustedFile || entry.fileInput.files[0] || null;
        const quantityValue = entry.quantityInput.value.trim();
        const lowStockValue = entry.lowStockInput ? entry.lowStockInput.value.trim() : "0";
        if (!name && !file && !entry.existingImage && (!quantityValue || quantityValue === "0") && (!lowStockValue || lowStockValue === "0")) {
            return;
        }
        if (!name) {
            throw new Error("Enter a name for each variation, or remove the empty row.");
        }

        const key = name.toLowerCase();
        if (seen.has(key)) {
            throw new Error('The variation "' + name + '" is listed more than once.');
        }
        seen.add(key);

        const quantity = Number(quantityValue);
        if (!quantityValue || !Number.isInteger(quantity) || quantity < 0) {
            throw new Error("Enter a whole-number quantity (0 or more) for " + name + ".");
        }

        const lowStock = Number(lowStockValue === "" ? "0" : lowStockValue);
        if (!Number.isInteger(lowStock) || lowStock < 0) {
            throw new Error("Enter a whole-number low stock threshold (0 or more) for " + name + ".");
        }

        result.push({
            id: entry.id,
            name: name,
            quantity: quantity,
            lowStock: lowStock,
            file: file,
            existingImage: entry.existingImage
        });
    });

    return result;
}

// Reads the saved variations of a product from finished_goods (used by edit and view)
function getProductVariations(product) {
    const rows = product && Array.isArray(product.finished_goods) ? product.finished_goods : [];
    const totalLowStock = Number(product && product.lowstock_thereshold);

    if (rows.length > 0) {
        const validRows = rows.filter(function (row) {
            return row && typeof row.variation_name === "string" && row.variation_name.trim();
        });
        const perVarLowStock = Number.isFinite(totalLowStock) && totalLowStock > 0 && validRows.length > 0
            ? Math.ceil(totalLowStock / validRows.length)
            : 0;
        return validRows.map(function (row) {
            const quantity = Number(row.variation_quantity);
            return {
                id: row.id,
                name: row.variation_name.trim(),
                quantity: Number.isFinite(quantity) && quantity > 0 ? Math.trunc(quantity) : 0,
                lowStock: perVarLowStock,
                image: isWebUrl(row.variation_image) ? row.variation_image : null
            };
        });
    }

    // Fallback for older products that only have comma-separated variation names
    const names = String(product.product_variations || "")
        .split(",")
        .map(function (name) { return name.trim(); })
        .filter(Boolean);
    const perVarLowStock = Number.isFinite(totalLowStock) && totalLowStock > 0 && names.length > 0
        ? Math.ceil(totalLowStock / names.length)
        : 0;
    return names.map(function (name) {
        return { name: name, quantity: 0, lowStock: perVarLowStock, image: null };
    });
}

function applyVariations(variations) {
    clearVariations();
    if (variations.length === 0) {
        createVariationEntry();
        return;
    }
    variations.forEach(createVariationEntry);
}

resetVariations();
syncCustomizableMode();
addVariationBtn.addEventListener("click", function () {
    createVariationEntry().nameInput.focus();
});
if (productNameInput) {
    productNameInput.addEventListener("input", function () {
        if (!isCustomizableMode()) refreshStandardMaterialCards();
    });
}
if (customizableCheckbox) {
    customizableCheckbox.addEventListener("change", syncCustomizableMode);
}
if (bulkVariationApply) {
    bulkVariationApply.addEventListener("click", function () {
        const qtyRaw = bulkVariationQty ? bulkVariationQty.value.trim() : "";
        const lowRaw = bulkVariationLowStock ? bulkVariationLowStock.value.trim() : "";
        if (qtyRaw === "" && lowRaw === "") {
            if (bulkVariationQty) bulkVariationQty.focus();
            return;
        }
        if (qtyRaw !== "") {
            const q = Number(qtyRaw);
            if (!Number.isInteger(q) || q < 0) {
                showMessage(formMessage, "Bulk quantity must be a whole number (0 or more).", false);
                return;
            }
        }
        if (lowRaw !== "") {
            const l = Number(lowRaw);
            if (!Number.isInteger(l) || l < 0) {
                showMessage(formMessage, "Bulk low stock threshold must be a whole number (0 or more).", false);
                return;
            }
        }
        clearMessage(formMessage);
        variationEntries.forEach(function (entry) {
            if (qtyRaw !== "") entry.quantityInput.value = qtyRaw;
            if (lowRaw !== "" && entry.lowStockInput) entry.lowStockInput.value = lowRaw;
        });
    });
}

/* ===== Add New Category ===== */

function resetNewCategoryRow() {
    newCategoryRow.hidden = true;
    newCategoryInput.value = "";
}

addCategoryLink.addEventListener("click", function (event) {
    event.preventDefault();
    newCategoryRow.hidden = false;
    newCategoryInput.focus();
});

function addCategory() {
    const name = newCategoryInput.value.trim();
    if (!name) {
        newCategoryInput.focus();
        return;
    }

    const existing = Array.from(categorySelect.options).find(function (option) {
        return option.value.toLowerCase() === name.toLowerCase();
    });

    if (existing) {
        categorySelect.value = existing.value;
    } else {
        addOption(categorySelect, name, name);
        categorySelect.value = name;
        addOption(categoryFilter, name, name);
    }

    newCategoryInput.value = "";
    newCategoryInput.focus();
}

confirmCategoryBtn.addEventListener("click", addCategory);

newCategoryInput.addEventListener("keydown", function (event) {
    if (event.key === "Enter") {
        event.preventDefault();
        addCategory();
    }
});

/* ===== Add / Edit popup ===== */

function setSaveLabel() {
    saveButton.textContent = editingProduct ? "Save Changes" : "Save Product";
}

// Puts the popup back to a blank "Add New Product" form
function resetProductForm() {
    editingProduct = null;
    materialRequirementsLoadGeneration += 1;
    materialRequirementsLoadError = null;
    materialRequirementsLoadPromise = Promise.resolve();
    materialRequirementValues.clear();
    variationMaterialMap.clear();
    activeMaterialVariationKey = "";
    selectedCustomYarns.clear();
    selectedCustomColors.clear();
    selectedCustomOtherMaterials.clear();
    customPartQuantities.clear();
    productForm.reset();
    if (bulkVariationQty) bulkVariationQty.value = "";
    if (bulkVariationLowStock) bulkVariationLowStock.value = "";
    clearImagePreview();
    syncCustomizableMode();
    resetVariations();
    refreshStandardMaterialCards();
    renderCustomYarnOptions();
    resetNewCategoryRow();
    resetNewMaterialRow();
    materialOptions.querySelectorAll('input[type="checkbox"]').forEach(function (checkbox) {
        checkbox.checked = false;
    });
    clearMessage(formMessage);
    productDialogTitle.textContent = "Add New Product";
    setSaveLabel();
}

function showProductTab() {
    try {
        new bootstrap.Tab(document.getElementById("product-tab")).show();
    } catch (error) {
        // Bootstrap's tab script is not available; nothing to switch.
    }
}

function openAddDialog() {
    resetProductForm();
    showProductTab();
    productDialog.showModal();
}

function openEditDialog(product) {
    resetProductForm();
    editingProduct = product;
    productDialogTitle.textContent = "Edit Product";
    setSaveLabel();

    const fields = productForm.elements;
    fields.sku.value = product.product_sku || "";
    fields.productName.value = product.product_name || "";
    fields.description.value = product.product_description || "";
    fields.price.value = product.product_price === null || product.product_price === undefined ? "0" : String(product.product_price);
    fields.customizable.checked = Boolean(product.customizable);
    syncCustomizableMode();
    fields.status.value = String(product.product_status).toLowerCase() === "inactive" ? "Inactive" : "Active";

    const category = String(product.product_category || "");
    if (category) {
        addOption(categorySelect, category, category);
        categorySelect.value = category;
    }

    if (isWebUrl(product.product_image)) {
        showExistingProductImage(product.product_image);
    }

    applyVariations(getProductVariations(product));
    materialRequirementsLoadError = null;
    const requestGeneration = ++materialRequirementsLoadGeneration;
    materialRequirementsLoadPromise = rawMaterialsLoadPromise
        .then(function () {
            if (rawMaterialsLoadError) {
                throw rawMaterialsLoadError;
            }
            return loadProductMaterialRequirements(product.product_id, requestGeneration);
        })
        .catch(function (error) {
            if (requestGeneration === materialRequirementsLoadGeneration) {
                materialRequirementsLoadError = error;
                console.error(error);
            }
        });

    showProductTab();
    productDialog.showModal();
}

document.getElementById("open-product-dialog").addEventListener("click", openAddDialog);
document.getElementById("close-product-dialog").addEventListener("click", function () {
    productDialog.close();
});
document.getElementById("cancel-product-dialog").addEventListener("click", function () {
    productDialog.close();
});
// Runs whenever the popup closes (Cancel, X, Esc, or after saving)
productDialog.addEventListener("close", resetProductForm);

productImageInput.addEventListener("change", function () {
    const file = productImageInput.files[0];
    if (!file) {
        restoreProductImagePreview();
        return;
    }

    try {
        validateProductImage(file);
    } catch (error) {
        productImageInput.value = "";
        restoreProductImagePreview();
        showMessage(formMessage, error.message, false);
        return;
    }

    clearMessage(formMessage);
    adjustedProductFile = null;
    if (rawProductImageUrl) URL.revokeObjectURL(rawProductImageUrl);
    rawProductImageUrl = URL.createObjectURL(file);
    if (imagePreviewUrl) {
        URL.revokeObjectURL(imagePreviewUrl);
    }
    imagePreviewUrl = URL.createObjectURL(file);
    productImagePreview.src = imagePreviewUrl;
    productImagePreview.hidden = false;
    productImageUpload.classList.add("has-image");
    productImageHelp.textContent = "Image selected. Choose a file to replace it.";
    if (adjustProductImageBtn) adjustProductImageBtn.hidden = false;

    openImageAdjuster(rawProductImageUrl, "Adjust Product Image", function (adjustedFile) {
        adjustedProductFile = adjustedFile;
        if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl);
        imagePreviewUrl = URL.createObjectURL(adjustedFile);
        productImagePreview.src = imagePreviewUrl;
        productImagePreview.hidden = false;
        productImageUpload.classList.add("has-image");
        productImageHelp.textContent = "Image adjusted. Choose a file to replace it.";
    });
});

/* ===== Save (add or edit) ===== */

// Every saved image URL of a product: the main image + the variation images
function collectImageUrls(product) {
    const urls = [product.product_image];
    getProductVariations(product).forEach(function (variation) {
        urls.push(variation.image);
    });
    return urls.filter(isWebUrl);
}

async function saveProduct(event) {
    event.preventDefault();
    clearMessage(formMessage);

    const isEdit = editingProduct !== null;
    const editedProductId = isEdit ? editingProduct.product_id : null;
    if (isEdit && (editedProductId === null || editedProductId === undefined)) {
        showMessage(formMessage, "This product cannot be updated because its ID is missing. Close the form and try again.", false);
        return;
    }
    const formData = new FormData(productForm);

    let variations;
    try {
        variations = collectVariations();
    } catch (error) {
        showMessage(formMessage, error.message, false);
        return;
    }

    const isCustomizable = formData.get("customizable") === "on";
    const totalLowStockThreshold = isCustomizable
        ? 0
        : variations.reduce(function (sum, v) { return sum + (Number(v.lowStock) || 0); }, 0);

    const payload = {
        product_sku: String(formData.get("sku")).trim(),
        product_name: String(formData.get("productName")).trim(),
        product_category: String(formData.get("category")),
        product_description: String(formData.get("description") || "").trim(),
        product_price: Number(formData.get("price")),
        lowstock_thereshold: totalLowStockThreshold,
        customizable: isCustomizable,
        product_status: String(formData.get("status")),
        product_variations: variations.map(function (variation) { return variation.name; }).join(", ")
    };
    const imageFile = adjustedProductFile || productImageInput.files[0] || null;
    const uploadedPaths = [];
    let writeAccepted = false;

    saveButton.disabled = true;

    try {
        if (imageFile) {
            saveButton.textContent = "Uploading image...";
            const uploaded = await uploadProductImage(imageFile, "");
            uploadedPaths.push(uploaded.path);
            payload.product_image = uploaded.url;
        } else if (!isEdit) {
            payload.product_image = null;   // when editing, the saved image is left as it is
        }

        const variationRows = [];
        const producedUnits = getProducedUnitIncrease(
            isEdit && Array.isArray(editingProduct.finished_goods) ? editingProduct.finished_goods : [],
            variations
        );
        await rawMaterialsLoadPromise;
        if (producedUnits > 0 && rawMaterialsLoadError) {
            throw new Error("Raw materials could not be loaded, so production was not saved. " + rawMaterialsLoadError.message);
        }
        await materialRequirementsLoadPromise;
        if (materialRequirementsLoadError) {
            throw new Error("Saved material requirements could not be loaded, so changes were not saved. " + materialRequirementsLoadError.message);
        }
        for (const variation of variations) {
            let image = variation.existingImage;
            if (variation.file) {
                saveButton.textContent = "Uploading image...";
                const uploaded = await uploadProductImage(variation.file, "variation-");
                uploadedPaths.push(uploaded.path);
                image = uploaded.url;
            }
            variationRows.push({
                id: variation.id,
                name: variation.name,
                quantity: variation.quantity,
                image: image || null
            });
        }

        saveButton.textContent = "Saving...";
        const url = new URL(PRODUCT_TABLE, SUPABASE_REST_URL);
        if (isEdit) {
            url.searchParams.set("product_id", "eq." + editedProductId);
        }

        const response = await fetch(url, {
            method: isEdit ? "PATCH" : "POST",
            headers: {
                ...getApiHeaders(),
                "Content-Type": "application/json",
                Accept: "application/json",
                Prefer: "return=representation"
            },
            body: JSON.stringify(payload)
        });

        if (!response.ok) {
            throw await getResponseError(response);
        }

        const savedRows = await response.json();
        if (!Array.isArray(savedRows) || savedRows.length !== 1) {
            if (isEdit) {
                throw new Error("Nothing was updated. Check that the table has an update policy and that the product still exists.");
            }
            writeAccepted = true;   // the row was inserted; it just could not be read back
            throw new Error("Supabase accepted the request but did not return the saved product. Check the table's select policy.");
        }
        writeAccepted = true;

        const savedProduct = savedRows[0];
        if (isEdit && String(savedProduct.product_id) !== String(editedProductId)) {
            throw new Error("Supabase returned a different product after the update. The product list was not changed.");
        }
        await syncMaterialsRequirements(savedProduct.product_id);
        const previousVariations = isEdit && Array.isArray(editingProduct.finished_goods)
            ? editingProduct.finished_goods
            : [];
        const perVariationIncreases = new Map();
        variationRows.forEach(function (nextVar) {
            const prevMatch = previousVariations.find(function (p) {
                return (nextVar.id != null && String(p.id) === String(nextVar.id)) ||
                    String(p.variation_name || "").trim().toLowerCase() === String(nextVar.name || "").trim().toLowerCase();
            });
            const prevQty = prevMatch ? (Number(prevMatch.variation_quantity) || 0) : 0;
            const added = Math.max(0, (Number(nextVar.quantity) || 0) - prevQty);
            if (added > 0) {
                perVariationIncreases.set(String(nextVar.name || "").trim().toLowerCase(), added);
            }
        });
        const savedFinishedGoods = await saveProducedStock(
            savedProduct.product_id,
            producedUnits,
            function () {
                return syncFinishedGoods(savedProduct.product_id, variationRows);
            },
            collectMaterialRequirements(savedProduct.product_id),
            perVariationIncreases
        );
        savedProduct.finished_goods = savedFinishedGoods;

        const newUrls = collectImageUrls(savedProduct);
        const staleUrls = isEdit
            ? collectImageUrls(editingProduct).filter(function (oldUrl) { return !newUrls.includes(oldUrl); })
            : [];

        if (isEdit) {
            const index = products.findIndex(function (product) {
                return String(product.product_id) === String(editedProductId);
            });
            if (index >= 0) {
                products[index] = savedProduct;
            } else {
                products = await requestProducts();
            }
        } else {
            products.unshift(savedProduct);
            categoryFilter.value = "all";
        }

        updateCategories();
        renderProducts();
        if (typeof window.refreshLowStockAlerts === "function") {
            window.refreshLowStockAlerts();
        }
        if (EMBED_EDIT_ID) {
            embedDidSave = true;
        }
        productDialog.close();
        showMessage(pageMessage, isEdit ? "Product updated successfully." : "Product saved successfully.", true);

        removeStoredImages(staleUrls);   // replaced or removed images; not waited for
    } catch (error) {
        let message = error.message;
        if (!writeAccepted) {
            for (const path of uploadedPaths) {
                try {
                    await removeUploadedProductImage(path);
                } catch (cleanupError) {
                    message += " An uploaded image could not be removed: " + cleanupError.message;
                }
            }
        }
        showMessage(formMessage, message, false);
    } finally {
        saveButton.disabled = false;
        setSaveLabel();
    }
}

productForm.addEventListener("submit", saveProduct);
categoryFilter.addEventListener("change", renderProducts);

/* ===== Delete ===== */

function openDeleteDialog(product) {
    productPendingDelete = product;
    clearMessage(deleteMessage);
    deleteText.textContent = 'Delete "' + (product.product_name || product.product_sku || "this product") +
        '"? The product and its images will be removed permanently. This cannot be undone.';
    confirmDeleteBtn.disabled = false;
    confirmDeleteBtn.textContent = "Delete";
    deleteDialog.showModal();
}

async function deleteProduct() {
    const product = productPendingDelete;
    if (!product) {
        return;
    }

    confirmDeleteBtn.disabled = true;
    confirmDeleteBtn.textContent = "Deleting...";
    clearMessage(deleteMessage);

    try {
        const url = new URL(PRODUCT_TABLE, SUPABASE_REST_URL);
        url.searchParams.set("product_id", "eq." + product.product_id);

        const response = await fetch(url, {
            method: "DELETE",
            headers: {
                ...getApiHeaders(),
                Accept: "application/json",
                Prefer: "return=representation"
            }
        });

        if (!response.ok) {
            throw await getResponseError(response);
        }

        const deletedRows = await response.json();
        if (!Array.isArray(deletedRows) || deletedRows.length !== 1) {
            throw new Error("Nothing was deleted. Check that the table has a delete policy and that the product still exists.");
        }

        products = products.filter(function (item) {
            return String(item.product_id) !== String(product.product_id);
        });
        updateCategories();
        renderProducts();
        deleteDialog.close();
        showMessage(pageMessage, "Product deleted successfully.", true);

        removeStoredImages(collectImageUrls(product));   // not waited for
    } catch (error) {
        showMessage(deleteMessage, error.message, false);
    } finally {
        confirmDeleteBtn.disabled = false;
        confirmDeleteBtn.textContent = "Delete";
    }
}

confirmDeleteBtn.addEventListener("click", deleteProduct);
document.getElementById("cancel-delete").addEventListener("click", function () {
    deleteDialog.close();
});
document.getElementById("close-delete-dialog").addEventListener("click", function () {
    deleteDialog.close();
});
deleteDialog.addEventListener("close", function () {
    productPendingDelete = null;
});

/* ===== View Details ===== */

function createDetailItem(label, value, isFullWidth) {
    const item = document.createElement("div");
    item.className = "detail-item" + (isFullWidth ? " full" : "");

    const labelElement = document.createElement("span");
    labelElement.className = "detail-label";
    labelElement.textContent = label;

    const valueElement = document.createElement("span");
    valueElement.className = "detail-value";
    valueElement.textContent = value;

    item.appendChild(labelElement);
    item.appendChild(valueElement);
    return item;
}

function renderProductDetails(product) {
    viewBody.replaceChildren();

    // Top: image + name, SKU, status
    const top = document.createElement("div");
    top.className = "detail-top";
    top.appendChild(createImageBox(product.product_image));

    const heading = document.createElement("div");
    const name = document.createElement("h6");
    name.className = "detail-name";
    name.textContent = product.product_name || "";
    const sku = document.createElement("small");
    sku.className = "detail-sku";
    sku.textContent = product.product_sku || "";
    const badge = document.createElement("span");
    const status = String(product.product_status || "").toLowerCase();
    badge.className = "badge " + (status === "active" ? "status-in" : "status-inactive");
    badge.textContent = product.product_status || "";
    heading.appendChild(name);
    heading.appendChild(sku);
    heading.appendChild(badge);
    top.appendChild(heading);
    viewBody.appendChild(top);

    // Details grid
    const grid = document.createElement("div");
    grid.className = "detail-grid";
    grid.appendChild(createDetailItem("Category", product.product_category || "-"));
    grid.appendChild(createDetailItem("Price", formatPrice(product.product_price)));
    grid.appendChild(createDetailItem("Low Stock Threshold",
        product.lowstock_thereshold === null || product.lowstock_thereshold === undefined ? "-" : String(product.lowstock_thereshold)));
    grid.appendChild(createDetailItem("Customizable", product.customizable ? "Yes" : "No"));
    grid.appendChild(createDetailItem("Description", product.product_description || "No description", true));
    viewBody.appendChild(grid);

    // Variations or Customizable Parts
    const isCustomizable = Boolean(product.customizable);
    const title = document.createElement("div");
    title.className = "detail-section-title";
    title.textContent = isCustomizable ? "Customizable Parts" : "Variations";
    viewBody.appendChild(title);

    const variations = getProductVariations(product);
    if (variations.length === 0) {
        const empty = document.createElement("p");
        empty.className = "text-muted mb-0";
        empty.textContent = isCustomizable ? "No customizable parts." : "No variations.";
        viewBody.appendChild(empty);
        return;
    }

    variations.forEach(function (variation) {
        const card = document.createElement("div");
        card.className = isCustomizable ? "variation-card is-customizable-part" : "variation-card";

        const cardName = document.createElement("span");
        cardName.className = "variation-name";
        cardName.textContent = variation.name;

        if (isCustomizable) {
            card.appendChild(cardName);
        } else {
            const quantity = document.createElement("span");
            quantity.className = "variation-qty-text";
            quantity.textContent = "Quantity: " + variation.quantity;

            card.appendChild(createImageBox(variation.image));
            card.appendChild(cardName);
            card.appendChild(quantity);
        }
        viewBody.appendChild(card);
    });
}

function openViewDialog(product) {
    renderProductDetails(product);
    viewBody.scrollTop = 0;
    viewDialog.showModal();
}

document.getElementById("close-view-dialog").addEventListener("click", function () {
    viewDialog.close();
});
document.getElementById("close-view-footer").addEventListener("click", function () {
    viewDialog.close();
});

/* ===== Kebab menu on each table row (View Details / Edit / Delete) ===== */

function closeRowMenu() {
    if (menuButton) {
        menuButton.setAttribute("aria-expanded", "false");
    }
    rowMenu.hidden = true;
    menuProduct = null;
    menuButton = null;
}

function openRowMenu(button, product) {
    closeRowMenu();
    menuProduct = product;
    menuButton = button;
    button.setAttribute("aria-expanded", "true");

    // Show it first so its size can be measured, then place it next to the button
    rowMenu.hidden = false;
    const buttonBox = button.getBoundingClientRect();
    const menuBox = rowMenu.getBoundingClientRect();

    let top = buttonBox.bottom + 4;
    if (top + menuBox.height > window.innerHeight - 8) {
        top = buttonBox.top - menuBox.height - 4;   // not enough room below: open upwards
    }
    let left = buttonBox.right - menuBox.width;
    left = Math.max(8, Math.min(left, window.innerWidth - menuBox.width - 8));

    rowMenu.style.top = Math.max(8, top) + "px";
    rowMenu.style.left = left + "px";
}

productRows.addEventListener("click", function (event) {
    const button = event.target.closest(".row-menu-btn");
    if (!button) {
        return;
    }

    const product = findProduct(button.dataset.productId);
    if (!product) {
        return;
    }

    if (menuButton === button && !rowMenu.hidden) {
        closeRowMenu();
    } else {
        openRowMenu(button, product);
    }
});

rowMenu.addEventListener("click", function (event) {
    const item = event.target.closest("[data-action]");
    if (!item || !menuProduct) {
        return;
    }

    const product = menuProduct;
    const action = item.dataset.action;
    closeRowMenu();

    if (action === "view") {
        openViewDialog(product);
    } else if (action === "edit") {
        openEditDialog(product);
    } else if (action === "delete") {
        openDeleteDialog(product);
    }
});

document.addEventListener("click", function (event) {
    if (rowMenu.hidden) {
        return;
    }
    if (rowMenu.contains(event.target) || event.target.closest(".row-menu-btn")) {
        return;
    }
    closeRowMenu();
});

document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && !rowMenu.hidden) {
        const button = menuButton;
        closeRowMenu();
        if (button) {
            button.focus();
        }
    }
});

window.addEventListener("resize", closeRowMenu);
window.addEventListener("scroll", closeRowMenu, true);

const EMBED_EDIT_ID = new URLSearchParams(window.location.search).get("embedEdit");
let embedDidSave = false;

if (EMBED_EDIT_ID) {
    document.body.classList.add("is-embed-edit");
    productDialog.addEventListener("close", function () {
        if (window.parent && window.parent !== window) {
            window.parent.postMessage({
                type: "minilikha:embed-product-close",
                saved: embedDidSave
            }, "*");
        }
    });
}

rawMaterialsLoadPromise = loadRawMaterials();
const productsInitPromise = loadProducts();

if (EMBED_EDIT_ID) {
    Promise.all([productsInitPromise, rawMaterialsLoadPromise]).then(function () {
        const target = findProduct(EMBED_EDIT_ID);
        if (target) {
            openEditDialog(target);
        } else if (window.parent && window.parent !== window) {
            window.parent.postMessage({
                type: "minilikha:embed-product-close",
                saved: false
            }, "*");
        }
    }).catch(function () {
        if (window.parent && window.parent !== window) {
            window.parent.postMessage({
                type: "minilikha:embed-product-close",
                saved: false
            }, "*");
        }
    });
}