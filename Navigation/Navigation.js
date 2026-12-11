const navScriptUrl = document.currentScript.src;
const navBase = new URL(".", navScriptUrl);
const supabaseRestUrl = "https://gvxhztjsotpneidmicze.supabase.co/rest/v1/";
const supabasePublishableKey = "sb_publishable_aQAzfvCKEUWsGko72FSRSQ_83lQ4fIA";
let navigationPromise = null;
let lowStockAlerts = [];
let lowStockLoading = true;
let lowStockError = null;
let lowStockRequest = null;
let lowStockRefreshQueued = false;
let lowStockFilter = "all";
let navigationEventsBound = false;

const SEARCH_VISIBLE_PAGES = new Set([
    "dashboard",
    "product-management",
    "inventory",
    "customer-management",
    "transactions",
    "report",
    "staff-management"
]);

const SEARCH_SECTION_LABELS = {
    all: "All Sections",
    "product-management": "Product Management",
    inventory: "Inventory",
    "customer-management": "Customer Management",
    transactions: "Transactions",
    report: "Report",
    "staff-management": "Staff Management"
};

const REPORT_SEARCH_ITEMS = [
    { slug: "inventory-valuation", title: "Inventory Valuation & Stock Summary", sub: "Active SKUs, finished & raw units, stock value, status breakdown" },
    { slug: "low-stock", title: "Low-Stock & Reorder Alert", sub: "Items at or below reorder threshold and suggested restock" },
    { slug: "material-consumption", title: "Raw Material Consumption & Production", sub: "Produced units, material usage, and remaining balance" },
    { slug: "production-capacity", title: "Production Capacity (BOM Readiness)", sub: "Max producible units per product and bottleneck materials" },
    { slug: "order-fulfillment", title: "Order Fulfillment & Status", sub: "Orders by status, customizable vs. standard ratio, totals" },
    { slug: "stock-movements", title: "Product & Material Movement Audit Log", sub: "History of stock additions, deductions, edits, and deletions" }
];

const searchTableCache = new Map();
const SEARCH_CACHE_TTL_MS = 30000;
let headerSearchTimer = null;
let headerSearchSeq = 0;
const colorVariationNames = new Set([
    "beige", "black", "blue", "brown", "coral", "cream", "cyan", "gray",
    "green", "grey", "lavender", "light blue", "lilac", "magenta", "maroon",
    "navy", "olive", "orange", "pink", "purple", "red", "teal", "turquoise",
    "violet", "white", "yellow"
]);

function ensureStylesheet(id, href) {
    if (document.getElementById(id)) return;
    if (Array.from(document.querySelectorAll('link[rel="stylesheet"]')).some((link) => link.href === new URL(href, document.baseURI).href)) return;
    const link = document.createElement("link");
    link.id = id;
    link.rel = "stylesheet";
    link.href = href;
    document.head.appendChild(link);
}

function getInitials(email) {
    const parts = email.split("@")[0].split(/[._\-+\d]+/).filter(Boolean);
    if (!parts.length) return "U";
    return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

function updateLowStockCount() {
    const text = document.getElementById("lowStockText");
    if (!text) return;
    if (lowStockLoading) {
        text.textContent = "Low Stock: Loading...";
    } else if (lowStockError) {
        text.textContent = "Low Stock: unavailable";
    } else {
        text.textContent = "Low Stock: " + lowStockAlerts.length + " items";
    }
}

function showAlerts(filter) {
    const list = document.getElementById("lowStockList");
    if (!list) return;
    if (lowStockLoading) {
        list.textContent = "Loading low stock alerts...";
        return;
    }
    if (lowStockError) {
        list.textContent = "Low stock alerts couldn't be loaded.";
        return;
    }
    const shown = lowStockAlerts.filter((item) => filter === "all" || item.type === filter);
    list.replaceChildren();
    if (!shown.length) {
        const empty = document.createElement("p");
        empty.className = "low-stock-empty";
        empty.textContent = "No low stock alerts.";
        list.appendChild(empty);
        return;
    }
    shown.forEach((item) => {
        const card = document.createElement("div");
        card.className = "alert-item";
        const name = document.createElement("strong");
        name.textContent = item.name;
        if (item.productName) {
            const productName = document.createElement("small");
            productName.textContent = item.productName;
            card.appendChild(name);
            card.appendChild(productName);
        } else {
            card.appendChild(name);
        }
        const remaining = document.createElement("small");
        remaining.textContent = "Remaining : " + item.remaining;
        card.appendChild(remaining);
        list.appendChild(card);
    });
}

function numberValue(value) {
    const number = Number(value);
    return Number.isFinite(number) ? number : 0;
}

function findField(row, names) {
    return names.find((name) => Object.prototype.hasOwnProperty.call(row, name));
}

function isColorVariation(name) {
    return colorVariationNames.has(String(name).trim().toLowerCase());
}

async function requestRows(table, select) {
    const url = new URL(table, supabaseRestUrl);
    url.searchParams.set("select", select);
    const response = await fetch(url, {
        headers: {
            apikey: supabasePublishableKey,
            Authorization: "Bearer " + supabasePublishableKey,
            Accept: "application/json"
        }
    });
    if (!response.ok) {
        const detail = await response.text();
        throw new Error("Supabase returned " + response.status + " while loading " + table + ": " + detail);
    }
    const rows = await response.json();
    if (!Array.isArray(rows)) {
        throw new Error("Supabase returned an unexpected response for " + table + ".");
    }
    return rows;
}

function rawMaterialAlert(row) {
    const nameField = findField(row, ["name", "material_name", "raw_material_name", "item_name"]);
    const stockField = findField(row, [
        "variation_quantity", "current_stock", "currentStock", "material_stock", "stock", "quantity",
        "material_quantity", "stock_quantity", "quantity_in_stock"
    ]);
    const reorderField = findField(row, [
        "re-order_level", "reorder_level", "reorderLevel", "low_stock_threshold",
        "lowstock_threshold", "lowstock_thereshold", "min_stock", "minStock"
    ]);
    if (!nameField || !stockField) {
        throw new Error("A raw_materials row is missing its name or stock field.");
    }

    const variationsField = findField(row, ["variations", "material_variations"]);
    let variations = variationsField ? row[variationsField] : null;
    if (typeof variations === "string") {
        try {
            variations = JSON.parse(variations);
        } catch (error) {
            throw new Error("Raw material " + row[nameField] + " has invalid variations data.");
        }
    }

    const stock = Array.isArray(variations) && variations.length
        ? variations.reduce((total, variation) => total + numberValue(
            variation.stock ?? variation.quantity ?? variation.variation_quantity
        ), 0)
        : numberValue(row[stockField]);
    const reorderLevel = reorderField ? numberValue(row[reorderField]) : 0;
    return {
        type: "material",
        name: String(row[nameField]),
        remaining: stock,
        isLow: stock <= reorderLevel
    };
}

async function loadLowStockAlerts() {
    const [products, finishedGoods, materials] = await Promise.all([
        requestRows("product_management", "product_id,product_sku,product_name,lowstock_thereshold,product_variations"),
        requestRows("finished_goods", "product_id,variation_name,variation_quantity"),
        requestRows("raw_materials", 'id,material_SKU,material_name,material_variation,material_unit,variation_quantity,"re-order_level",status')
    ]);

    const finishedGoodsByProduct = new Map();
    finishedGoods.forEach((variation) => {
        const productId = String(variation.product_id);
        if (!finishedGoodsByProduct.has(productId)) finishedGoodsByProduct.set(productId, []);
        finishedGoodsByProduct.get(productId).push({
            name: String(variation.variation_name || "Default"),
            stock: numberValue(variation.variation_quantity)
        });
    });

    const productAlerts = products
        .flatMap((product) => {
            const productName = String(product.product_name || product.product_sku || "Unnamed product");
            let variations = finishedGoodsByProduct.get(String(product.product_id)) || [];
            if (!variations.length) {
                const variationNames = String(product.product_variations || "")
                    .split(",")
                    .map((name) => name.trim())
                    .filter(Boolean);
                variations = (variationNames.length ? variationNames : ["Default"]).map((name) => ({
                    name: name,
                    stock: 0
                }));
            }

            const variationThreshold = Math.ceil(
                numberValue(product.lowstock_thereshold) / variations.length
            );
            return variations
                .filter((variation) => variation.stock <= variationThreshold)
                .map((variation) => {
                    const hasVariationName = variation.name !== "Default";
                    return {
                        type: "product",
                        name: hasVariationName && isColorVariation(variation.name)
                            ? variation.name + " " + productName
                            : hasVariationName ? variation.name : productName,
                        productName: productName,
                        remaining: variation.stock
                    };
                });
        });
    const materialAlerts = materials
        .map(rawMaterialAlert)
        .filter((material) => material.isLow);

    return productAlerts.concat(materialAlerts);
}

function refreshLowStockData(forceRefresh) {
    if (lowStockRequest) {
        if (forceRefresh) lowStockRefreshQueued = true;
        return lowStockRequest;
    }
    lowStockLoading = true;
    lowStockError = null;
    updateLowStockCount();
    showAlerts(lowStockFilter);

    lowStockRequest = loadLowStockAlerts()
        .then((alerts) => {
            lowStockAlerts = alerts;
        })
        .catch((error) => {
            lowStockError = error;
            console.error("Low stock alerts could not be refreshed.", error);
        })
        .finally(() => {
            lowStockLoading = false;
            lowStockRequest = null;
            updateLowStockCount();
            showAlerts(lowStockFilter);
            if (lowStockRefreshQueued) {
                lowStockRefreshQueued = false;
                refreshLowStockData();
            }
        });
    return lowStockRequest;
}

window.refreshLowStockAlerts = function () {
    return refreshLowStockData(true);
};

function closeLowStock() {
    const panel = document.getElementById("lowStockPanel");
    const button = document.getElementById("lowStockBtn");
    if (!panel || !button) return;
    panel.hidden = true;
    button.classList.remove("open");
    button.setAttribute("aria-expanded", "false");
}

function closeHeaderSearch() {
    const panel = document.getElementById("headerSearchPanel");
    const input = document.getElementById("headerSearchInput");
    if (panel) panel.hidden = true;
    if (input) input.setAttribute("aria-expanded", "false");
}

function cachedSearchRows(table, select) {
    const key = table + "|" + select;
    const hit = searchTableCache.get(key);
    if (hit && Date.now() - hit.ts < SEARCH_CACHE_TTL_MS) {
        return Promise.resolve(hit.rows);
    }
    return requestRows(table, select).then((rows) => {
        searchTableCache.set(key, { ts: Date.now(), rows });
        return rows;
    });
}

function tokenizeQuery(query) {
    return String(query || "")
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean);
}

function matchesAllTokens(tokens, fields) {
    if (!tokens.length) return false;
    const haystack = fields
        .filter((v) => v !== null && v !== undefined && v !== "")
        .map((v) => String(v).toLowerCase())
        .join(" ");
    return tokens.every((token) => haystack.includes(token));
}

function formatSearchPeso(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return "";
    return "₱" + n.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

async function searchSectionData(section, tokens) {
    const results = [];
    const want = (name) => section === "all" || section === name;

    const tasks = [];

    if (want("product-management")) {
        tasks.push(
            cachedSearchRows(
                "product_management",
                "product_id,product_sku,product_name,product_category,product_variations,product_description,product_price,product_status"
            ).then((products) => {
                products.forEach((p) => {
                    if (matchesAllTokens(tokens, [
                        p.product_name,
                        p.product_sku,
                        p.product_category,
                        p.product_variations,
                        p.product_description,
                        p.product_status,
                        p.product_price
                    ])) {
                        const meta = [
                            p.product_sku,
                            p.product_category,
                            p.product_variations ? "Variations: " + p.product_variations : "",
                            p.product_price != null ? formatSearchPeso(p.product_price) : ""
                        ].filter(Boolean).join(" · ");
                        results.push({
                            section: "Product Management",
                            title: p.product_name || ("Product #" + p.product_id),
                            subtitle: meta || "Product",
                            href: new URL("../Product Management/ProductManagement.html", navBase).href
                        });
                    }
                });
            })
        );
    }

    if (want("inventory")) {
        tasks.push(
            Promise.all([
                cachedSearchRows("product_management", "product_id,product_sku,product_name,product_category"),
                cachedSearchRows("finished_goods", "id,product_id,variation_name,variation_quantity"),
                cachedSearchRows("raw_materials", "id,material_SKU,material_name,material_category,material_variation,material_unit,variation_quantity,status")
            ]).then(([products, finishedGoods, rawMaterials]) => {
                const productMap = new Map(products.map((p) => [p.product_id, p]));

                finishedGoods.forEach((fg) => {
                    const prod = productMap.get(fg.product_id);
                    const prodName = prod ? prod.product_name : ("Product #" + fg.product_id);
                    if (matchesAllTokens(tokens, [
                        prodName,
                        prod ? prod.product_sku : "",
                        prod ? prod.product_category : "",
                        fg.variation_name,
                        "finished good"
                    ])) {
                        results.push({
                            section: "Inventory",
                            title: prodName + (fg.variation_name ? " (" + fg.variation_name + ")" : ""),
                            subtitle: [
                                "Finished Good",
                                prod && prod.product_category ? prod.product_category : "",
                                "Stock: " + (fg.variation_quantity ?? 0)
                            ].filter(Boolean).join(" · "),
                            href: new URL("../Inventory/Inventory.html", navBase).href
                        });
                    }
                });

                rawMaterials.forEach((rm) => {
                    if (matchesAllTokens(tokens, [
                        rm.material_name,
                        rm.material_SKU,
                        rm.material_category,
                        rm.material_variation,
                        rm.material_unit,
                        rm.status,
                        "raw material"
                    ])) {
                        results.push({
                            section: "Inventory",
                            title: rm.material_name || ("Material #" + rm.id),
                            subtitle: [
                                "Raw Material",
                                rm.material_SKU,
                                rm.material_category,
                                rm.material_variation,
                                "Stock: " + (rm.variation_quantity ?? 0) + (rm.material_unit ? " " + rm.material_unit : "")
                            ].filter(Boolean).join(" · "),
                            href: new URL("../Inventory/Inventory.html", navBase).href
                        });
                    }
                });
            })
        );
    }

    if (want("customer-management")) {
        tasks.push(
            cachedSearchRows(
                "customer_management",
                "customer_id,customer_name,customer_email,customer_number,customer_address"
            ).then((customers) => {
                customers.forEach((c) => {
                    if (matchesAllTokens(tokens, [
                        c.customer_id,
                        c.customer_name,
                        c.customer_email,
                        c.customer_number,
                        c.customer_address
                    ])) {
                        results.push({
                            section: "Customer Management",
                            title: c.customer_name || ("Customer #" + c.customer_id),
                            subtitle: [c.customer_email, c.customer_number, c.customer_address].filter(Boolean).join(" · "),
                            href: new URL("../Customer Management/CustomerManagement.html", navBase).href
                        });
                    }
                });
            })
        );
    }

    if (want("transactions")) {
        tasks.push(
            Promise.all([
                cachedSearchRows("transactions", "transaction_id,txn_code,customer_id,delivery_address,total_amount,payment_method,order_status,created_at"),
                cachedSearchRows("customer_management", "customer_id,customer_name"),
                cachedSearchRows("transaction_details", "transaction_id,product_id,variation_name"),
                cachedSearchRows("product_management", "product_id,product_name,product_category")
            ]).then(([txns, customers, details, products]) => {
                const customerMap = new Map(customers.map((c) => [c.customer_id, c.customer_name]));
                const productMap = new Map(products.map((p) => [p.product_id, p]));
                const detailsByTx = new Map();
                details.forEach((d) => {
                    if (!detailsByTx.has(d.transaction_id)) detailsByTx.set(d.transaction_id, []);
                    detailsByTx.get(d.transaction_id).push(d);
                });

                txns.forEach((tx) => {
                    const code = (tx.txn_code && tx.txn_code.trim()) || ("#" + tx.transaction_id);
                    const customerName = customerMap.get(tx.customer_id) || "";
                    const items = detailsByTx.get(tx.transaction_id) || [];
                    const itemText = items.map((d) => {
                        const prod = productMap.get(d.product_id);
                        return [prod ? prod.product_name : "", prod ? prod.product_category : "", d.variation_name].filter(Boolean).join(" ");
                    }).join(" ");

                    if (matchesAllTokens(tokens, [
                        code,
                        tx.transaction_id,
                        customerName,
                        tx.order_status,
                        tx.payment_method,
                        tx.delivery_address,
                        itemText
                    ])) {
                        results.push({
                            section: "Transactions",
                            title: code + (customerName ? " · " + customerName : ""),
                            subtitle: [
                                tx.order_status,
                                tx.payment_method,
                                tx.total_amount != null ? formatSearchPeso(tx.total_amount) : ""
                            ].filter(Boolean).join(" · "),
                            href: new URL("../Transactions/Transactions.html", navBase).href
                        });
                    }
                });
            })
        );
    }

    if (want("staff-management")) {
        tasks.push(
            cachedSearchRows(
                "staff_management",
                "staff_id,staff_code,full_name,position,contact_number,email,staff_address"
            ).then((staffList) => {
                staffList.forEach((s) => {
                    if (matchesAllTokens(tokens, [
                        s.staff_code,
                        s.full_name,
                        s.position,
                        s.contact_number,
                        s.email,
                        s.staff_address
                    ])) {
                        results.push({
                            section: "Staff Management",
                            title: (s.full_name || "Staff") + (s.staff_code ? " (" + s.staff_code + ")" : ""),
                            subtitle: [s.position, s.email, s.contact_number, s.staff_address].filter(Boolean).join(" · "),
                            href: new URL("../Staff Management/StaffManagement.html", navBase).href
                        });
                    }
                });
            })
        );
    }

    if (want("report")) {
        REPORT_SEARCH_ITEMS.forEach((rep) => {
            if (matchesAllTokens(tokens, [rep.title, rep.sub, rep.slug, "report"])) {
                const url = new URL("../Reports/Reports.html", navBase);
                url.searchParams.set("report", rep.slug);
                results.push({
                    section: "Report",
                    title: rep.title,
                    subtitle: rep.sub,
                    href: url.href
                });
            }
        });
    }

    await Promise.all(tasks);
    return results;
}

function renderHeaderSearchResults(query, section, results, errorMsg) {
    const panel = document.getElementById("headerSearchPanel");
    const meta = document.getElementById("headerSearchMeta");
    const list = document.getElementById("headerSearchList");
    const input = document.getElementById("headerSearchInput");
    if (!panel || !meta || !list) return;

    const sectionLabel = SEARCH_SECTION_LABELS[section] || "All Sections";
    panel.hidden = false;
    if (input) input.setAttribute("aria-expanded", "true");
    list.replaceChildren();

    if (errorMsg) {
        meta.textContent = "Search error · " + sectionLabel;
        const empty = document.createElement("div");
        empty.className = "header-search-empty";
        empty.textContent = errorMsg;
        list.appendChild(empty);
        return;
    }

    meta.textContent = results.length + " " + (results.length === 1 ? "result" : "results") + " in " + sectionLabel;

    if (!results.length) {
        const empty = document.createElement("div");
        empty.className = "header-search-empty";
        empty.textContent = 'No matching records found in ' + sectionLabel + ' for "' + query + '".';
        list.appendChild(empty);
        return;
    }

    const fragment = document.createDocumentFragment();
    results.slice(0, 20).forEach((item) => {
        const link = document.createElement("a");
        link.className = "header-search-item";
        link.href = item.href;
        link.setAttribute("role", "option");

        const main = document.createElement("span");
        main.className = "header-search-item-main";

        const title = document.createElement("span");
        title.className = "header-search-item-title";
        title.textContent = item.title;

        const sub = document.createElement("span");
        sub.className = "header-search-item-sub";
        sub.textContent = item.subtitle;

        main.appendChild(title);
        main.appendChild(sub);

        const badge = document.createElement("span");
        badge.className = "header-search-badge";
        badge.textContent = item.section;

        link.appendChild(main);
        link.appendChild(badge);
        fragment.appendChild(link);
    });
    list.appendChild(fragment);
}

async function runHeaderSearch() {
    const input = document.getElementById("headerSearchInput");
    const select = document.getElementById("headerSearchSection");
    const clearBtn = document.getElementById("headerSearchClear");
    if (!input || !select) return;

    const query = input.value.trim();
    if (clearBtn) clearBtn.hidden = !query;

    if (!query) {
        closeHeaderSearch();
        return;
    }

    const tokens = tokenizeQuery(query);
    const section = select.value || "all";
    const seq = ++headerSearchSeq;

    const panel = document.getElementById("headerSearchPanel");
    const meta = document.getElementById("headerSearchMeta");
    const list = document.getElementById("headerSearchList");
    if (panel && meta && list) {
        panel.hidden = false;
        input.setAttribute("aria-expanded", "true");
        meta.textContent = "Searching in " + (SEARCH_SECTION_LABELS[section] || "All Sections") + "…";
        list.replaceChildren();
    }

    try {
        const results = await searchSectionData(section, tokens);
        if (seq !== headerSearchSeq) return;
        renderHeaderSearchResults(query, section, results, null);
    } catch (error) {
        if (seq !== headerSearchSeq) return;
        console.error("Header search failed:", error);
        renderHeaderSearchResults(query, section, [], "Could not retrieve search results. Please try again.");
    }
}

function updateHeaderSearchPlaceholder() {
    const select = document.getElementById("headerSearchSection");
    const input = document.getElementById("headerSearchInput");
    if (!select || !input) return;
    const label = SEARCH_SECTION_LABELS[select.value] || "All Sections";
    input.placeholder = select.value === "all" ? "Search across all sections…" : "Search in " + label + "…";
}

function setupHeaderSearch(currentPage) {
    const container = document.getElementById("headerSearch");
    const select = document.getElementById("headerSearchSection");
    const input = document.getElementById("headerSearchInput");
    const clearBtn = document.getElementById("headerSearchClear");
    if (!container || !select || !input) return;

    const visible = SEARCH_VISIBLE_PAGES.has(currentPage);
    container.hidden = !visible;
    if (!visible) return;

    if (SEARCH_SECTION_LABELS[currentPage] && currentPage !== "dashboard") {
        select.value = currentPage;
    } else {
        select.value = "all";
    }
    updateHeaderSearchPlaceholder();

    if (container.dataset.bound === "true") return;
    container.dataset.bound = "true";

    select.addEventListener("change", () => {
        updateHeaderSearchPlaceholder();
        if (input.value.trim()) {
            runHeaderSearch();
        }
    });

    input.addEventListener("input", () => {
        if (clearBtn) clearBtn.hidden = !input.value.trim();
        clearTimeout(headerSearchTimer);
        if (!input.value.trim()) {
            closeHeaderSearch();
            return;
        }
        headerSearchTimer = setTimeout(runHeaderSearch, 200);
    });

    input.addEventListener("focus", () => {
        if (input.value.trim()) runHeaderSearch();
    });

    input.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
            event.preventDefault();
            clearTimeout(headerSearchTimer);
            runHeaderSearch();
        } else if (event.key === "Escape") {
            closeHeaderSearch();
            input.blur();
        }
    });

    if (clearBtn) {
        clearBtn.addEventListener("click", () => {
            input.value = "";
            clearBtn.hidden = true;
            closeHeaderSearch();
            input.focus();
        });
    }
}

function setNavExpanded(expanded, persist) {
    document.body.classList.toggle("nav-expanded", expanded);
    const navToggle = document.querySelector(".logo-btn");
    if (navToggle) {
        navToggle.setAttribute("aria-expanded", String(expanded));
    }
    if (persist) {
        try {
            localStorage.setItem("navExpanded", String(expanded));
        } catch (error) {
            // The sidebar state still updates when storage is unavailable.
        }
    }
}

function bindNavigation() {
    const currentPage = document.body.dataset.page;
    const sidebar = document.getElementById("mySidenav");
    if (!sidebar) return;

    sidebar.querySelectorAll("a[data-page]").forEach((link) => {
        const active = link.dataset.page === currentPage;
        link.classList.toggle("active", active);
        if (link.dataset.label) link.title = link.dataset.label;
        if (active) link.setAttribute("aria-current", "page");
        else link.removeAttribute("aria-current");
    });

    setupHeaderSearch(currentPage);

    if (navigationEventsBound) return;
    navigationEventsBound = true;

    sidebar.addEventListener("mouseenter", () => setNavExpanded(true, false));
    sidebar.addEventListener("mouseleave", () => setNavExpanded(false, false));
    sidebar.addEventListener("click", (event) => {
        if (event.target instanceof Element && event.target.closest("a[data-page]")) {
            setNavExpanded(false, false);
        }
    });

    setNavExpanded(false, false);

    let email = "user@gmail.com";
    let fullName = "";
    let avatarUrl = "";
    try {
        const rawSession = sessionStorage.getItem("minilikha_session") || localStorage.getItem("minilikha_session");
        if (rawSession) {
            const parsed = JSON.parse(rawSession);
            if (parsed?.email) email = parsed.email;
            if (parsed?.full_name) fullName = parsed.full_name;
        }
        email = localStorage.getItem("userEmail") || sessionStorage.getItem("userEmail") || email;
        avatarUrl = localStorage.getItem("userAvatarUrl") || "";
    } catch (error) {
        // Use the default initials when storage is unavailable.
    }
    const profile = document.getElementById("profileIcon");
    if (profile) {
        profile.title = fullName ? fullName + " (" + email + ")" : email;
        if (avatarUrl) {
            const img = document.createElement("img");
            img.src = avatarUrl;
            img.alt = fullName || email;
            img.referrerPolicy = "no-referrer";
            profile.replaceChildren(img);
        } else if (fullName) {
            const nameParts = fullName.trim().split(/\s+/).filter(Boolean);
            profile.textContent = nameParts.slice(0, 2).map((p) => p[0].toUpperCase()).join("") || getInitials(email);
        } else {
            profile.textContent = getInitials(email);
        }
        profile.addEventListener("click", () => {
            window.location.href = new URL("../Settings/Settings.html", navBase).href;
        });
    }

    const logoutLink = sidebar.querySelector('a[data-label="Logout"]');
    if (logoutLink) {
        logoutLink.addEventListener("click", async (event) => {
            event.preventDefault();
            let loginId = null;
            try {
                const rawSession = sessionStorage.getItem("minilikha_session") || localStorage.getItem("minilikha_session");
                if (rawSession) {
                    const parsed = JSON.parse(rawSession);
                    loginId = parsed?.login_id ?? null;
                }
            } catch (error) {
                // Ignore storage errors on logout.
            }
            if (loginId != null) {
                try {
                    const url = new URL("login_history", supabaseRestUrl);
                    url.searchParams.set("login_id", "eq." + loginId);
                    await fetch(url, {
                        method: "PATCH",
                        headers: {
                            apikey: supabasePublishableKey,
                            Authorization: "Bearer " + supabasePublishableKey,
                            "Content-Type": "application/json",
                            Prefer: "return=minimal"
                        },
                        body: JSON.stringify({ logged_out_at: new Date().toISOString() })
                    });
                } catch (error) {
                    console.warn("Could not update login_history on logout:", error);
                }
            }
            try {
                sessionStorage.removeItem("minilikha_session");
                sessionStorage.removeItem("userEmail");
                localStorage.removeItem("minilikha_session");
                localStorage.removeItem("userEmail");
            } catch (error) {
                // Ignore storage errors on logout.
            }
            window.location.href = new URL("../index.html", navBase).href;
        });
    }

    const lowStock = document.getElementById("lowStock");
    if (currentPage === "dashboard" || currentPage === "settings") {
        if (lowStock) lowStock.hidden = true;
    }
    updateLowStockCount();

    document.querySelectorAll(".filter-chip").forEach((chip) => {
        chip.addEventListener("click", () => {
            document.querySelectorAll(".filter-chip").forEach((item) => item.classList.remove("active"));
            chip.classList.add("active");
            lowStockFilter = chip.dataset.filter;
            showAlerts(lowStockFilter);
        });
    });

    document.addEventListener("click", (event) => {
        const lowStockElement = document.getElementById("lowStock");
        if (lowStockElement && !lowStockElement.contains(event.target)) closeLowStock();
        const searchElement = document.getElementById("headerSearch");
        if (searchElement && !searchElement.contains(event.target)) closeHeaderSearch();
    });
    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
            closeLowStock();
            closeHeaderSearch();
        }
    });
    showAlerts("all");
    refreshLowStockData();
}

async function loadNavigation() {
    ensureStylesheet("navigation-icons", "https://cdn.jsdelivr.net/npm/bootstrap-icons@1.11.3/font/bootstrap-icons.css");
    ensureStylesheet("navigation-styles", new URL("Navigation.css", navBase).href);

    if (!document.getElementById("mySidenav")) {
        const response = await fetch(new URL("Navigation.html", navBase));
        if (!response.ok) throw new Error("Navigation markup could not be loaded: " + response.status);
        const html = await response.text();
        const template = new DOMParser().parseFromString(html, "text/html");
        const header = template.querySelector(".topbar");
        const sidebar = template.querySelector("#mySidenav");
        if (!header || !sidebar) throw new Error("Navigation.html is missing its header or sidebar.");
        template.querySelectorAll("[src], [href]").forEach((element) => {
            ["src", "href"].forEach((attribute) => {
                const value = element.getAttribute(attribute);
                if (value && !value.startsWith("#") && !/^(?:[a-z]+:|\/\/)/i.test(value)) {
                    element.setAttribute(attribute, new URL(value, navBase).href);
                }
            });
        });
        document.body.insertBefore(sidebar, document.body.firstChild);
        document.body.insertBefore(header, document.body.firstChild);
    }

    bindNavigation();
}

window.toggleNav = function () {
    setNavExpanded(!document.body.classList.contains("nav-expanded"), true);
};

window.toggleLowStock = function () {
    const panel = document.getElementById("lowStockPanel");
    const button = document.getElementById("lowStockBtn");
    if (!panel || !button) return;
    const open = panel.hidden;
    panel.hidden = !open;
    button.classList.toggle("open", open);
    button.setAttribute("aria-expanded", String(open));
    if (open) refreshLowStockData();
};

window.initNavigation = function () {
    if (!navigationPromise) {
        navigationPromise = loadNavigation().catch((error) => {
            navigationPromise = null;
            console.error(error);
            throw error;
        });
    } else if (document.getElementById("mySidenav")) {
        bindNavigation();
    }
    return navigationPromise;
};

window.initNavigation();