/**
 * =====================================================
 * FIVEMART — SISTEM INFORMASI PENJUALAN RETAIL
 * File: script.js
 * =====================================================
 * Fitur utama:
 * - Multi-role (Admin / Manager & Kasir) dengan pemisahan menu
 * - Manajemen Produk (Harga Modal, Laba/Margin, Stok, Kadaluarsa)
 * - Transaksi Penjualan (Multi-item, Promo, Tunai + Kembalian, Struk)
 * - Pengingat Stok Menipis dari Kasir -> Pop-up Notifikasi & Restock Cepat di Manager
 * - Manajemen Pelanggan, Membership (Silver/Gold/Platinum) & Reward
 * - Promosi & Diskon, Grafik Analisis (Chart.js) & Laporan (Export CSV / Cetak)
 * - Backup & Restore JSON, Reset Data Bersih, Tema Gelap (Default) & Terang
 */

// =====================================================
// 1. KONSTANTA & KONFIGURASI SISTEM
// =====================================================
const STORAGE_KEY = "fivemart_retail_v6_state";

const PAGE_TITLES = {
  dashboard: "Ringkasan Toko",
  produk: "Manajemen Produk",
  transaksi: "Kasir & Transaksi",
  pelanggan: "Pelanggan",
  membership: "Membership & Reward",
  promosi: "Promosi & Diskon",
  "analisis-laporan": "Analisis & Laporan",
  "kasir-katalog": "Cek Katalog & Stok",
  "kasir-member": "Member & Tukar Poin",
  "kasir-promo": "Promo Berlaku",
};

const ROLE_CONFIG = {
  manager: {
    label: "Admin / Manager",
    sidebarSub: "Panel Manager",
    defaultPage: "dashboard",
    defaultUser: "Admin Manager",
    allowedPages: ["dashboard", "produk", "pelanggan", "membership", "promosi", "analisis-laporan"],
  },
  kasir: {
    label: "Kasir",
    sidebarSub: "Meja Kasir",
    defaultPage: "transaksi",
    defaultUser: "Kasir 01",
    allowedPages: ["transaksi", "kasir-katalog", "kasir-member", "kasir-promo"],
  },
};

const TIERS = [
  { name: "Silver", min: 0, max: 999999, cls: "tier-silver", desc: "Belanja < Rp1.000.000" },
  { name: "Gold", min: 1000000, max: 2999999, cls: "tier-gold", desc: "Belanja Rp1jt – Rp2,99jt" },
  { name: "Platinum", min: 3000000, max: Infinity, cls: "tier-platinum", desc: "Belanja >= Rp3.000.000" },
];

const ICON_MOON = `<svg viewBox="0 0 24 24"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>`;
const ICON_SUN = `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>`;

// =====================================================
// 2. STATE APLIKASI
// =====================================================
let state = {
  products: [],
  customers: [],
  promos: [],
  rewards: [],
  redeemLogs: [],
  transactions: [],
  stockAlerts: [],
  theme: "dark",
};

let txDraftItems = [];
let txEditMode = null; // null = buat baru, "full" = Belum Lunas, "limited" = Lunas
let pendingConfirmFn = null;
let currentDetailProdId = null;
let currentRole = "manager";
let currentUser = "Admin Manager";
let currentPage = "dashboard";
let userEditedLoginName = false;
let notifTimer = null;
let charts = { dash: null, trend: null, cat: null, pay: null };

// =====================================================
// 3. FUNGSI UTILITAS & FORMATTER
// =====================================================
function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function offsetISO(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function nowTimeStr() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function fmtDate(iso) {
  if (!iso) return "-";
  const parts = String(iso).split("-");
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function todayReadable() {
  return new Date().toLocaleDateString("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function rupiah(n) {
  const num = Math.round(Number(n || 0));
  const prefix = num < 0 ? "-Rp" : "Rp";
  return prefix + Math.abs(num).toLocaleString("id-ID");
}

function showNotif(msg) {
  const el = document.getElementById("notifBar");
  if (!el) return;
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(notifTimer);
  notifTimer = setTimeout(() => el.classList.remove("show"), 3000);
}

/**
 * Menghitung status kadaluarsa produk berdasarkan tanggal hari ini.
 */
function getExpiryInfo(expiryDate) {
  if (!expiryDate) {
    return { state: "none", label: "Tanpa Exp", badgeCls: "badge-neutral", daysLeft: Infinity };
  }
  const today = new Date(`${todayISO()}T00:00:00`);
  const exp = new Date(`${expiryDate}T00:00:00`);
  if (Number.isNaN(exp.getTime())) {
    return { state: "none", label: "Tanpa Exp", badgeCls: "badge-neutral", daysLeft: Infinity };
  }
  const daysLeft = Math.round((exp - today) / 86400000);
  if (daysLeft < 0) {
    return { state: "expired", label: `Lewat ${Math.abs(daysLeft)} hr`, badgeCls: "badge-maroon", daysLeft };
  }
  if (daysLeft === 0) {
    return { state: "soon", label: "Exp hari ini", badgeCls: "badge-maroon", daysLeft };
  }
  if (daysLeft <= 30) {
    return { state: "soon", label: `${daysLeft} hr lagi`, badgeCls: "badge-amber", daysLeft };
  }
  return { state: "safe", label: "Aman", badgeCls: "badge-green", daysLeft };
}

function renderExpiryCell(expiryDate) {
  if (!expiryDate) return `<span class="text-muted">-</span>`;
  const info = getExpiryInfo(expiryDate);
  const text = info.state === "expired" ? `Kadaluarsa · ${info.label}` : info.label;
  return `
    <div class="mono" style="font-size:12px">${fmtDate(expiryDate)}</div>
    <span class="badge ${info.badgeCls}" style="font-size:10px;margin-top:2px">${esc(text)}</span>
  `;
}

function getTier(totalSpend) {
  const val = Number(totalSpend || 0);
  return TIERS.find((t) => val >= t.min && val <= t.max) || TIERS[0];
}

function getStatusBadge(status) {
  if (status === "Lunas") return `<span class="badge badge-green">Lunas</span>`;
  if (status === "Belum Lunas") return `<span class="badge badge-amber">Belum Lunas</span>`;
  return `<span class="badge badge-maroon">Dibatalkan</span>`;
}

// =====================================================
// 4. DATA AWAL (SEED) & PERSISTENCE (localStorage)
// =====================================================
function createInitialState() {
  return {
    theme: "dark",
    products: [
      { id: "PRD-001", name: "Teh Pucuk Harum 350ml", category: "Minuman", cost: 2700, price: 4000, stock: 45, expiryDate: offsetISO(120), desc: "Minuman teh melati siap minum kemasan botol 350ml.", status: "Aktif" },
      { id: "PRD-002", name: "Le Minerale 600ml", category: "Minuman", cost: 2200, price: 3500, stock: 60, expiryDate: offsetISO(240), desc: "Air mineral pegunungan dengan proteksi segel ganda.", status: "Aktif" },
      { id: "PRD-003", name: "Indomie Goreng Original", category: "Makanan & Mi", cost: 2800, price: 3500, stock: 80, expiryDate: offsetISO(18), desc: "Mi instan goreng favorit dengan bumbu lengkap dan bawang goreng.", status: "Aktif" },
      { id: "PRD-004", name: "Chitato Sapi Panggang 68g", category: "Camilan", cost: 8800, price: 11500, stock: 24, expiryDate: offsetISO(9), desc: "Keripik kentang bergelombang rasa sapi panggang gurih.", status: "Aktif" },
      { id: "PRD-005", name: "Minyak Goreng Bimoli 1L", category: "Kebutuhan Harian", cost: 16200, price: 19500, stock: 18, expiryDate: offsetISO(180), desc: "Minyak goreng kelapa sawit jernih kemasan pouch 1 liter.", status: "Aktif" },
      { id: "PRD-006", name: "Sabun Lifebuoy Cair 400ml", category: "Perawatan Diri", cost: 19800, price: 25500, stock: 4, expiryDate: offsetISO(300), desc: "Sabun mandi cair antibakteri kemasan isi ulang 400ml.", status: "Aktif" },
      { id: "PRD-007", name: "Baterai Alkaline AA (Isi 2)", category: "Elektronik Ringan", cost: 11500, price: 16000, stock: 3, expiryDate: "", desc: "Baterai tahan lama untuk remote, jam dinding, dan mainan.", status: "Aktif" },
      { id: "PRD-008", name: "Kopi Susu Botol 220ml", category: "Minuman", cost: 6500, price: 9500, stock: 0, expiryDate: offsetISO(-2), desc: "Kopi susu gula aren siap minum (sementara nonaktif).", status: "Tidak Aktif" },
    ],
    customers: [
      { id: "CUST-001", name: "Aryak", phone: "0812-3456-7890", email: "aryak@mail.com", address: "Jl. Merdeka No. 12", isMember: true, points: 340, baseSpend: 3150000 },
      { id: "CUST-002", name: "Tsalisa", phone: "0857-8821-4409", email: "tsalisa@mail.com", address: "Jl. Kenanga No. 8", isMember: true, points: 165, baseSpend: 1320000 },
      { id: "CUST-003", name: "Gabriel Tambunan", phone: "0813-9023-1122", email: "gabriel@mail.com", address: "Perum Griya Asri Blok B4", isMember: true, points: 65, baseSpend: 420000 },
      { id: "CUST-004", name: "Naheer Arashi", phone: "0821-7701-5530", email: "naheer.arashi@mail.com", address: "Jl. Diponegoro No. 45", isMember: true, points: 95, baseSpend: 680000 },
      { id: "CUST-005", name: "Hazelnut", phone: "0819-4412-6678", email: "hazelnut@mail.com", address: "Jl. Melati No. 19", isMember: true, points: 120, baseSpend: 1180000 },
      { id: "CUST-006", name: "Niken Adji", phone: "0852-6609-3314", email: "niken.adji@mail.com", address: "Jl. Ahmad Yani No. 27", isMember: true, points: 85, baseSpend: 560000 },
      { id: "CUST-007", name: "Aryak Kenwayy", phone: "0878-5510-9921", email: "", address: "Jl. Sudirman No. 10", isMember: false, points: 0, baseSpend: 0 },
    ],
    promos: [
      { id: "PRM-001", code: "HEMAT10", name: "Diskon Belanja 10%", type: "Persen", value: 10, minSpend: 30000, start: offsetISO(-10), end: offsetISO(30), active: true },
      { id: "PRM-002", code: "POTONG5RB", name: "Potongan Langsung Rp5.000", type: "Nominal", value: 5000, minSpend: 45000, start: offsetISO(-5), end: offsetISO(20), active: true },
      { id: "PRM-003", code: "PAYDAY15", name: "Promo Gajian 15%", type: "Persen", value: 15, minSpend: 100000, start: offsetISO(-30), end: offsetISO(-1), active: false },
    ],
    rewards: [
      { id: "REW-001", name: "Voucher Belanja Rp10.000", points: 100, desc: "Potongan langsung di kasir", stock: 25 },
      { id: "REW-002", name: "Voucher Belanja Rp25.000", points: 220, desc: "Berlaku untuk semua produk", stock: 15 },
      { id: "REW-003", name: "Tumbler Eksklusif FiveMart", points: 350, desc: "Botol minum stainless 500ml", stock: 8 },
    ],
    redeemLogs: [
      { id: "RDM-001", date: offsetISO(-2), customerId: "CUST-001", customerName: "Aryak", rewardName: "Voucher Belanja Rp10.000", points: 100 },
    ],
    transactions: [
      {
        id: "TRX-0001",
        date: offsetISO(-3),
        customerId: "CUST-001",
        customerName: "Aryak",
        cashierName: "Kasir 01",
        items: [
          { productId: "PRD-005", name: "Minyak Goreng Bimoli 1L", category: "Kebutuhan Harian", cost: 16200, price: 19500, qty: 2 },
          { productId: "PRD-003", name: "Indomie Goreng Original", category: "Makanan & Mi", cost: 2800, price: 3500, qty: 6 },
        ],
        subtotal: 60000,
        promoCode: "HEMAT10",
        discount: 6000,
        total: 54000,
        payment: "QRIS",
        cashReceived: 54000,
        change: 0,
        status: "Lunas",
        pointsEarned: 5,
        note: "Belanja mingguan",
        cancelReason: "",
      },
      {
        id: "TRX-0002",
        date: offsetISO(-2),
        customerId: "CUST-002",
        customerName: "Tsalisa",
        cashierName: "Kasir 01",
        items: [
          { productId: "PRD-006", name: "Sabun Lifebuoy Cair 400ml", category: "Perawatan Diri", cost: 19800, price: 25500, qty: 2 },
          { productId: "PRD-004", name: "Chitato Sapi Panggang 68g", category: "Camilan", cost: 8800, price: 11500, qty: 2 },
        ],
        subtotal: 74000,
        promoCode: "POTONG5RB",
        discount: 5000,
        total: 69000,
        payment: "Transfer",
        cashReceived: 69000,
        change: 0,
        status: "Lunas",
        pointsEarned: 6,
        note: "",
        cancelReason: "",
      },
      {
        id: "TRX-0003",
        date: offsetISO(-1),
        customerId: "CUST-003",
        customerName: "Gabriel Tambunan",
        cashierName: "Kasir 01",
        items: [
          { productId: "PRD-001", name: "Teh Pucuk Harum 350ml", category: "Minuman", cost: 2700, price: 4000, qty: 5 },
          { productId: "PRD-002", name: "Le Minerale 600ml", category: "Minuman", cost: 2200, price: 3500, qty: 4 },
        ],
        subtotal: 34000,
        promoCode: "",
        discount: 0,
        total: 34000,
        payment: "Tunai",
        cashReceived: 50000,
        change: 16000,
        status: "Lunas",
        pointsEarned: 3,
        note: "",
        cancelReason: "",
      },
      {
        id: "TRX-0004",
        date: todayISO(),
        customerId: "CUST-004",
        customerName: "Naheer Arashi",
        cashierName: "Kasir 01",
        items: [
          { productId: "PRD-007", name: "Baterai Alkaline AA (Isi 2)", category: "Elektronik Ringan", cost: 11500, price: 16000, qty: 2 },
          { productId: "PRD-001", name: "Teh Pucuk Harum 350ml", category: "Minuman", cost: 2700, price: 4000, qty: 3 },
        ],
        subtotal: 44000,
        promoCode: "",
        discount: 0,
        total: 44000,
        payment: "Tunai",
        cashReceived: 50000,
        change: 6000,
        status: "Lunas",
        pointsEarned: 4,
        note: "Struk dicetak",
        cancelReason: "",
      },
      {
        id: "TRX-0005",
        date: todayISO(),
        customerId: "CUST-005",
        customerName: "Hazelnut",
        cashierName: "Kasir 01",
        items: [
          { productId: "PRD-004", name: "Chitato Sapi Panggang 68g", category: "Camilan", cost: 8800, price: 11500, qty: 2 },
          { productId: "PRD-002", name: "Le Minerale 600ml", category: "Minuman", cost: 2200, price: 3500, qty: 2 },
        ],
        subtotal: 30000,
        promoCode: "HEMAT10",
        discount: 3000,
        total: 27000,
        payment: "QRIS",
        cashReceived: 27000,
        change: 0,
        status: "Lunas",
        pointsEarned: 2,
        note: "",
        cancelReason: "",
      },
      {
        id: "TRX-0006",
        date: todayISO(),
        customerId: "CUST-006",
        customerName: "Niken Adji",
        cashierName: "Kasir 01",
        items: [
          { productId: "PRD-005", name: "Minyak Goreng Bimoli 1L", category: "Kebutuhan Harian", cost: 16200, price: 19500, qty: 2 },
        ],
        subtotal: 39000,
        promoCode: "",
        discount: 0,
        total: 39000,
        payment: "Transfer",
        cashReceived: 0,
        change: 0,
        status: "Belum Lunas",
        pointsEarned: 0,
        note: "Menunggu bukti transfer",
        cancelReason: "",
      },
    ],
    stockAlerts: [
      {
        id: "ALT-001",
        productId: "PRD-006",
        productName: "Sabun Lifebuoy Cair 400ml",
        stockAtReport: 4,
        reportedBy: "Kasir 01",
        date: todayISO(),
        time: "09:15",
        note: "Di rak depan tinggal 4 pouch, biasa cepat habis pas sore.",
        status: "pending",
      },
    ],
  };
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (err) {
    console.error("Gagal menyimpan ke localStorage:", err);
  }
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      state = createInitialState();
      saveState();
      return;
    }
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") {
      state = createInitialState();
      saveState();
      return;
    }

    // Normalisasi struktur agar aman dari data versi lama
    state = {
      theme: parsed.theme === "light" ? "light" : "dark",
      products: Array.isArray(parsed.products) ? parsed.products : [],
      customers: Array.isArray(parsed.customers) ? parsed.customers : [],
      promos: Array.isArray(parsed.promos) ? parsed.promos : [],
      rewards: Array.isArray(parsed.rewards) ? parsed.rewards : [],
      redeemLogs: Array.isArray(parsed.redeemLogs) ? parsed.redeemLogs : [],
      transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
      stockAlerts: Array.isArray(parsed.stockAlerts) ? parsed.stockAlerts : [],
    };

    // Migrasi otomatis field baru (cost, expiryDate, cashierName, cashReceived)
    let migrated = false;
    state.products.forEach((p) => {
      if (typeof p.cost !== "number" || Number.isNaN(p.cost)) {
        p.cost = Math.round((Number(p.price) || 0) * 0.72);
        migrated = true;
      }
      if (typeof p.expiryDate !== "string") {
        p.expiryDate = "";
        migrated = true;
      }
    });

    state.transactions.forEach((t) => {
      if (!t.cashierName) {
        t.cashierName = "Kasir 01";
        migrated = true;
      }
      if (typeof t.cashReceived !== "number") {
        t.cashReceived = t.status === "Lunas" ? Number(t.total || 0) : 0;
        t.change = 0;
        migrated = true;
      }
      if (Array.isArray(t.items)) {
        t.items.forEach((it) => {
          if (typeof it.cost !== "number") {
            const prod = state.products.find((p) => p.id === it.productId);
            it.cost = prod ? Number(prod.cost || 0) : Math.round((Number(it.price) || 0) * 0.72);
            migrated = true;
          }
        });
      }
    });

    if (migrated) saveState();
  } catch (err) {
    console.error("Gagal memuat localStorage, membuat state awal:", err);
    state = createInitialState();
    saveState();
  }
}

/**
 * Reset total: menghapus seluruh data toko sampai benar-benar kosong.
 */
function resetAllData() {
  state = {
    theme: state.theme || "dark",
    products: [],
    customers: [],
    promos: [],
    rewards: [],
    redeemLogs: [],
    transactions: [],
    stockAlerts: [],
  };
  saveState();

  // Bersihkan seluruh filter pencarian
  ["prodSearch", "txSearch", "txDateFrom", "txDateTo", "custSearch", "repDateFrom", "repDateTo", "kasirKatSearch", "kasirMemSearch"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.value = "";
  });
  ["prodFilterCat", "prodFilterStatus", "prodFilterExpiry", "txFilterStatus", "txFilterPay", "custFilterType", "repStatus", "kasirKatCat"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.value = "all";
  });

  cancelCustomerEdit();
  renderAll();
  renderManagerAlerts(false);
  showNotif("Semua data toko telah direset dan dikosongkan.");
}

// =====================================================
// 5. BACKUP & RESTORE JSON (MANAGER)
// =====================================================
function exportBackupJson() {
  try {
    const payload = {
      app: "FiveMart Retail",
      version: 4,
      exportedAt: new Date().toISOString(),
      data: state,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `fivemart-backup-${todayISO()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showNotif("File backup JSON berhasil diunduh.");
  } catch (err) {
    console.error(err);
    showNotif("Gagal membuat file backup.");
  }
}

function handleRestoreFile(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(String(reader.result || "{}"));
      const data = parsed.data && typeof parsed.data === "object" ? parsed.data : parsed;
      if (!Array.isArray(data.products) || !Array.isArray(data.transactions)) {
        showNotif("Format file backup tidak valid.");
        return;
      }
      openConfirm(
        "Restore Data dari Backup?",
        `Memulihkan ${data.products.length} produk, ${data.transactions.length} transaksi, dan ${(data.customers || []).length} pelanggan akan mengganti data saat ini. Lanjutkan?`,
        () => {
          state = {
            theme: state.theme,
            products: Array.isArray(data.products) ? data.products : [],
            customers: Array.isArray(data.customers) ? data.customers : [],
            promos: Array.isArray(data.promos) ? data.promos : [],
            rewards: Array.isArray(data.rewards) ? data.rewards : [],
            redeemLogs: Array.isArray(data.redeemLogs) ? data.redeemLogs : [],
            transactions: Array.isArray(data.transactions) ? data.transactions : [],
            stockAlerts: Array.isArray(data.stockAlerts) ? data.stockAlerts : [],
          };
          saveState();
          renderAll();
          renderManagerAlerts(false);
          showNotif("Data toko berhasil dipulihkan dari file backup.");
        }
      );
    } catch (err) {
      console.error(err);
      showNotif("File JSON rusak atau tidak dapat dibaca.");
    }
  };
  reader.readAsText(file);
}

// =====================================================
// 6. TEMA, MODAL & KONFIRMASI
// =====================================================
function applyTheme(theme) {
  state.theme = theme === "light" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", state.theme);
  const isDark = state.theme === "dark";
  document.querySelectorAll("[data-theme-toggle]").forEach((btn) => {
    const icon = btn.querySelector(".theme-icon");
    const label = btn.querySelector(".theme-label");
    if (icon) icon.innerHTML = isDark ? ICON_SUN : ICON_MOON;
    if (label) label.textContent = isDark ? "Mode Terang" : "Mode Gelap";
  });
  saveState();
  // Segarkan warna grid/teks Chart.js jika grafik sedang tampil
  if (!document.getElementById("appView").classList.contains("hidden")) {
    renderCharts();
  }
}

function openModal(id) {
  const el = document.getElementById(id);
  if (el) el.classList.remove("hidden");
}

function closeModal(id) {
  const el = document.getElementById(id);
  if (el) el.classList.add("hidden");
}

function closeAllModals() {
  document.querySelectorAll(".modal-overlay").forEach((m) => m.classList.add("hidden"));
}

function openConfirm(title, message, onConfirm) {
  document.getElementById("confirmTitle").textContent = title;
  document.getElementById("confirmMessage").textContent = message;
  pendingConfirmFn = onConfirm;
  openModal("confirmModal");
}

// =====================================================
// 7. GENERATOR ID & HELPER STATISTIK
// =====================================================
function generateNextId(list, prefix, pad = 3) {
  let maxNum = 0;
  list.forEach((item) => {
    const match = String(item.id || "").match(/(\d+)$/);
    if (match) maxNum = Math.max(maxNum, parseInt(match[1], 10));
  });
  return `${prefix}-${String(maxNum + 1).padStart(pad, "0")}`;
}

function generateNextProductId() {
  return generateNextId(state.products, "PRD", 3);
}

function generateNextTxId() {
  return generateNextId(state.transactions, "TRX", 4);
}

function generateNextCustId() {
  return generateNextId(state.customers, "CUST", 3);
}

function generateNextPromoId() {
  return generateNextId(state.promos, "PRM", 3);
}

function generateNextRewardId() {
  return generateNextId(state.rewards, "REW", 3);
}

function generateNextAlertId() {
  return generateNextId(state.stockAlerts, "ALT", 3);
}

/**
 * Menghitung estimasi laba bersih satu transaksi:
 * (Total Bayar setelah diskon) - (Total Harga Modal seluruh item)
 */
function calcTxProfit(tx) {
  if (!tx || tx.status !== "Lunas") return 0;
  const totalCost = (tx.items || []).reduce((sum, it) => {
    const prod = state.products.find((p) => p.id === it.productId);
    const unitCost = typeof it.cost === "number" ? it.cost : (prod ? Number(prod.cost || 0) : 0);
    return sum + unitCost * Number(it.qty || 0);
  }, 0);
  return Number(tx.total || 0) - totalCost;
}

/**
 * Menghitung statistik penjualan per produk dari seluruh transaksi berstatus Lunas.
 */
function getProductSalesStats() {
  const map = {};
  state.transactions.forEach((tx) => {
    if (tx.status !== "Lunas") return;
    const sub = Number(tx.subtotal || 0);
    const discRatio = sub > 0 ? Number(tx.total || 0) / sub : 1;
    (tx.items || []).forEach((it) => {
      if (!map[it.productId]) {
        const prod = state.products.find((p) => p.id === it.productId);
        map[it.productId] = {
          productId: it.productId,
          name: it.name || (prod ? prod.name : it.productId),
          category: it.category || (prod ? prod.category : "-"),
          qty: 0,
          rev: 0,
        };
      }
      const lineSub = Number(it.price || 0) * Number(it.qty || 0);
      map[it.productId].qty += Number(it.qty || 0);
      map[it.productId].rev += Math.round(lineSub * discRatio);
    });
  });
  return map;
}

/**
 * Menghitung total belanja dan jumlah transaksi Lunas untuk satu pelanggan.
 */
function getCustomerStats(cust) {
  const lunasTxs = state.transactions.filter((t) => t.customerId === cust.id && t.status === "Lunas");
  const txSpend = lunasTxs.reduce((s, t) => s + Number(t.total || 0), 0);
  return {
    txCount: lunasTxs.length,
    totalSpend: Number(cust.baseSpend || 0) + txSpend,
  };
}

function getPendingAlerts() {
  return state.stockAlerts.filter((a) => a.status === "pending");
}

function isPromoCurrentlyValid(promo, refDate = todayISO()) {
  if (!promo || !promo.active) return false;
  if (promo.start && refDate < promo.start) return false;
  if (promo.end && refDate > promo.end) return false;
  return true;
}

// =====================================================
// 8. LOGIN, ROLE & NAVIGASI
// =====================================================
function selectLoginRole(role) {
  const cfg = ROLE_CONFIG[role] || ROLE_CONFIG.manager;
  document.getElementById("loginRole").value = role;

  document.querySelectorAll("[data-select-role]").forEach((btn) => {
    const isActive = btn.dataset.selectRole === role;
    btn.classList.toggle("active", isActive);
    btn.setAttribute("aria-pressed", String(isActive));
  });

  const userInput = document.getElementById("loginUser");
  if (!userEditedLoginName) {
    userInput.value = cfg.defaultUser;
  }
  document.getElementById("btnLoginSubmit").textContent = `Masuk sebagai ${cfg.label}`;
}

function applyRoleUI(role, username) {
  currentRole = ROLE_CONFIG[role] ? role : "manager";
  const cfg = ROLE_CONFIG[currentRole];
  currentUser = username && username.trim() ? username.trim() : cfg.defaultUser;

  document.getElementById("sidebarRoleSub").textContent = cfg.sidebarSub;
  document.getElementById("displayUsername").textContent = currentUser;

  const badge = document.getElementById("displayRoleBadge");
  badge.textContent = cfg.label;
  badge.className = `role-pill ${currentRole === "manager" ? "role-pill-manager" : "role-pill-kasir"}`;

  // Tampilkan/sembunyikan menu sidebar sesuai role
  document.querySelectorAll("[data-roles]").forEach((el) => {
    const roles = el.dataset.roles.split(",");
    el.classList.toggle("hidden", !roles.includes(currentRole));
  });

  // Tombol khusus Manager di Topbar
  const isManager = currentRole === "manager";
  document.getElementById("btnManagerAlerts").classList.toggle("hidden", !isManager);
  document.getElementById("btnBackupJson").classList.toggle("hidden", !isManager);
  document.getElementById("btnRestoreJson").classList.toggle("hidden", !isManager);
  document.getElementById("btnResetAll").classList.toggle("hidden", !isManager);
}

function switchPage(pageKey) {
  const cfg = ROLE_CONFIG[currentRole];
  if (!cfg.allowedPages.includes(pageKey)) {
    pageKey = cfg.defaultPage;
  }
  currentPage = pageKey;

  document.querySelectorAll(".nav-item[data-page]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.page === pageKey);
  });
  document.querySelectorAll(".page").forEach((sec) => {
    sec.classList.toggle("active", sec.id === `page-${pageKey}`);
  });
  document.getElementById("topbarTitle").textContent = PAGE_TITLES[pageKey] || "FiveMart";

  // Tutup sidebar mobile
  document.getElementById("sidebar").classList.remove("open");
  document.getElementById("sidebarBackdrop").classList.remove("show");

  if (pageKey === "dashboard" || pageKey === "analisis-laporan") {
    setTimeout(renderCharts, 30);
  }
}

// =====================================================
// 9. NOTIFIKASI PENGINGAT STOK (KASIR <-> MANAGER)
// =====================================================
function openKasirAlertModal(preselectProdId = "") {
  const sel = document.getElementById("alertProdSelect");
  const sorted = [...state.products].sort((a, b) => a.stock - b.stock);

  if (sorted.length === 0) {
    showNotif("Belum ada data produk untuk dilaporkan.");
    return;
  }

  sel.innerHTML = sorted
    .map((p) => {
      const expInfo = getExpiryInfo(p.expiryDate);
      const tag = expInfo.state === "expired" ? " · [KADALUARSA]" : p.stock <= 5 ? " · [MENIPIS]" : "";
      return `<option value="${esc(p.id)}">${esc(p.name)} — Stok: ${p.stock} pcs${tag}</option>`;
    })
    .join("");

  if (preselectProdId && sorted.some((p) => p.id === preselectProdId)) {
    sel.value = preselectProdId;
  }

  document.getElementById("alertKasirNameInfo").textContent = currentUser;
  document.getElementById("alertNoteInput").value = "";
  updateKasirAlertStockInfo();
  openModal("kasirAlertModal");
}

function updateKasirAlertStockInfo() {
  const pid = document.getElementById("alertProdSelect").value;
  const prod = state.products.find((p) => p.id === pid);
  const infoEl = document.getElementById("alertProdStockInfo");
  const expEl = document.getElementById("alertProdExpiryInfo");
  if (!prod) {
    infoEl.textContent = "-";
    expEl.textContent = "-";
    return;
  }
  infoEl.textContent = `${prod.stock} pcs${prod.stock === 0 ? " (Habis)" : prod.stock <= 5 ? " (Menipis)" : ""}`;
  if (!prod.expiryDate) {
    expEl.textContent = "Tanpa kadaluarsa";
  } else {
    const expInfo = getExpiryInfo(prod.expiryDate);
    expEl.textContent = `${fmtDate(prod.expiryDate)} (${expInfo.label})`;
  }
}

function renderManagerAlerts(autoPopup = false) {
  const pending = getPendingAlerts();
  const btn = document.getElementById("btnManagerAlerts");
  const dot = document.getElementById("alertBadgeCount");
  const listEl = document.getElementById("managerAlertList");
  const subEl = document.getElementById("managerAlertSub");
  const resolveAllBtn = document.getElementById("btnResolveAllAlerts");

  btn.classList.toggle("has-alert", pending.length > 0);
  dot.classList.toggle("hidden", pending.length === 0);
  dot.textContent = String(pending.length);
  resolveAllBtn.classList.toggle("hidden", pending.length === 0);

  if (pending.length === 0) {
    subEl.textContent = "Tidak ada pengingat stok yang menunggu tindak lanjut";
    listEl.innerHTML = `<div class="empty-td" style="padding:26px 12px">Semua laporan stok dari kasir sudah selesai ditangani.</div>`;
    return;
  }

  subEl.textContent = `${pending.length} laporan barang perlu segera dicek atau direstock`;
  listEl.innerHTML = pending
    .map((a) => {
      const prod = state.products.find((p) => p.id === a.productId);
      const curStock = prod ? prod.stock : a.stockAtReport;
      const isCrit = curStock === 0 || (prod && getExpiryInfo(prod.expiryDate).state === "expired");
      return `
        <div class="alert-item-card ${isCrit ? "critical" : ""}">
          <div class="alert-item-top">
            <div>
              <strong>${esc(prod ? prod.name : a.productName)}</strong>
              <span class="mono text-muted" style="font-size:11px;margin-left:6px">${esc(a.productId)}</span>
              <div class="alert-item-meta">Dilaporkan oleh <strong>${esc(a.reportedBy)}</strong> · ${fmtDate(a.date)} pukul ${esc(a.time || "-")}</div>
            </div>
            <span class="badge ${curStock === 0 ? "badge-maroon" : curStock <= 5 ? "badge-amber" : "badge-green"}">Stok sekarang: ${curStock} pcs</span>
          </div>
          ${a.note ? `<div class="alert-item-note">"${esc(a.note)}"</div>` : ""}
          <div class="alert-item-actions">
            ${
              prod
                ? `
              <div class="restock-inline">
                <span class="text-muted" style="font-size:11.5px">Restock:</span>
                <input type="number" min="1" value="20" data-restock-qty="${esc(a.id)}" aria-label="Jumlah tambah stok" title="Jumlah stok masuk" />
                <input type="date" value="${esc(prod.expiryDate || "")}" data-restock-exp="${esc(a.id)}" aria-label="Tanggal kadaluarsa batch baru" title="Tanggal kadaluarsa batch baru (opsional)" />
                <button type="button" class="btn btn-primary btn-xs" data-alert-restock="${esc(a.id)}">+ Tambah Stok</button>
              </div>
            `
                : `<span class="text-muted" style="font-size:11.5px">Produk sudah dihapus</span>`
            }
            <div class="action-group">
              ${prod ? `<button type="button" class="btn btn-outline btn-xs" data-alert-edit-prod="${esc(prod.id)}">Edit Produk</button>` : ""}
              <button type="button" class="btn btn-ghost btn-xs" data-alert-resolve="${esc(a.id)}">Tandai Selesai</button>
            </div>
          </div>
        </div>
      `;
    })
    .join("");

  if (autoPopup && currentRole === "manager" && pending.length > 0) {
    openModal("managerAlertModal");
  }
}

// =====================================================
// 10. RENDER DASHBOARD (MANAGER)
// =====================================================
function renderDashboard() {
  const lunas = state.transactions.filter((t) => t.status === "Lunas");
  const belum = state.transactions.filter((t) => t.status === "Belum Lunas");
  const batal = state.transactions.filter((t) => t.status === "Dibatalkan");

  const totalPendapatan = lunas.reduce((s, t) => s + Number(t.total || 0), 0);
  const totalLaba = lunas.reduce((s, t) => s + calcTxProfit(t), 0);
  const marginPct = totalPendapatan > 0 ? ((totalLaba / totalPendapatan) * 100).toFixed(1).replace(".", ",") : "0";

  const aktifProd = state.products.filter((p) => p.status === "Aktif").length;
  const nonAktifProd = state.products.length - aktifProd;
  const expWarnCount = state.products.filter((p) => {
    const info = getExpiryInfo(p.expiryDate);
    return info.state === "expired" || info.state === "soon";
  }).length;

  const memberCount = state.customers.filter((c) => c.isMember).length;
  const memPct = state.customers.length > 0 ? Math.round((memberCount / state.customers.length) * 100) : 0;

  const prodSales = Object.values(getProductSalesStats()).sort((a, b) => b.qty - a.qty);
  const topProd = prodSales[0];

  document.getElementById("dashTotalPendapatan").textContent = rupiah(totalPendapatan);
  document.getElementById("dashProfitFoot").textContent = `Estimasi laba: ${rupiah(totalLaba)} (margin ${marginPct}%)`;
  document.getElementById("dashTotalTransaksi").textContent = state.transactions.length;
  document.getElementById("dashTransaksiSub").textContent = `${lunas.length} Lunas · ${belum.length} Belum Lunas · ${batal.length} Batal`;
  document.getElementById("dashTotalProduk").textContent = state.products.length;
  document.getElementById("dashProdukSub").textContent =
    expWarnCount > 0
      ? `${aktifProd} Aktif · ${nonAktifProd} Nonaktif · ${expWarnCount} perlu cek exp`
      : `${aktifProd} Aktif · ${nonAktifProd} Tidak Aktif`;
  document.getElementById("dashTotalPelanggan").textContent = state.customers.length;
  document.getElementById("dashTotalMember").textContent = memberCount;
  document.getElementById("dashMemberSub").textContent = `${memPct}% dari total pelanggan`;

  document.getElementById("dashTopProduct").textContent = topProd ? topProd.name : "-";
  document.getElementById("dashTopProductSub").textContent = topProd
    ? `${topProd.qty} unit terjual · ${rupiah(topProd.rev)}`
    : "Belum ada transaksi Lunas";

  // Tabel Produk Terlaris
  const bestBody = document.getElementById("dashBestProdBody");
  if (prodSales.length === 0) {
    bestBody.innerHTML = `<tr><td colspan="4" class="empty-td">Belum ada data penjualan Lunas.</td></tr>`;
  } else {
    bestBody.innerHTML = prodSales
      .slice(0, 5)
      .map(
        (p) => `
        <tr>
          <td><strong>${esc(p.name)}</strong></td>
          <td>${esc(p.category)}</td>
          <td class="num">${p.qty} pcs</td>
          <td class="num"><strong>${rupiah(p.rev)}</strong></td>
        </tr>`
      )
      .join("");
  }

  // Tabel Transaksi Terbaru
  const recentBody = document.getElementById("dashRecentTxBody");
  const recent = [...state.transactions].sort((a, b) => (b.date + b.id).localeCompare(a.date + a.id)).slice(0, 5);
  if (recent.length === 0) {
    recentBody.innerHTML = `<tr><td colspan="5" class="empty-td">Belum ada transaksi tercatat.</td></tr>`;
  } else {
    recentBody.innerHTML = recent
      .map(
        (t) => `
        <tr>
          <td class="mono"><strong>${esc(t.id)}</strong></td>
          <td>${esc(t.customerName)}</td>
          <td class="num"><strong>${rupiah(t.total)}</strong></td>
          <td>${getStatusBadge(t.status)}</td>
          <td class="num"><button type="button" class="btn btn-outline btn-xs" data-tx-detail="${esc(t.id)}">Detail</button></td>
        </tr>`
      )
      .join("");
  }
}

// =====================================================
// 11. MANAJEMEN PRODUK (MANAGER)
// =====================================================
function updateProdMarginHint() {
  const cost = Number(document.getElementById("prodCost").value) || 0;
  const price = Number(document.getElementById("prodPrice").value) || 0;
  const profit = price - cost;
  const margin = price > 0 ? ((profit / price) * 100).toFixed(1).replace(".", ",") : "0";
  const hint = document.getElementById("prodMarginHint");
  hint.textContent = `Estimasi laba per pcs: ${rupiah(profit)} (margin ${margin}%)`;
  hint.className = `field-hint ${profit < 0 ? "text-maroon" : profit > 0 ? "text-green" : ""}`;
}

function renderProducts() {
  const q = (document.getElementById("prodSearch").value || "").trim().toLowerCase();
  const cat = document.getElementById("prodFilterCat").value;
  const st = document.getElementById("prodFilterStatus").value;
  const expF = document.getElementById("prodFilterExpiry").value;

  const list = state.products.filter((p) => {
    const mq =
      !q ||
      p.id.toLowerCase().includes(q) ||
      p.name.toLowerCase().includes(q) ||
      (p.desc || "").toLowerCase().includes(q);
    const mc = cat === "all" || p.category === cat;
    const ms = st === "all" || p.status === st;
    const info = getExpiryInfo(p.expiryDate);
    const me =
      expF === "all" ||
      (expF === "expired" && info.state === "expired") ||
      (expF === "soon" && info.state === "soon") ||
      (expF === "safe" && (info.state === "safe" || info.state === "none"));
    return mq && mc && ms && me;
  });

  document.getElementById("prodCountLabel").textContent = `${state.products.length} produk terdaftar (${list.length} ditampilkan)`;
  const tbody = document.getElementById("prodTableBody");

  if (list.length === 0) {
    tbody.innerHTML = `<tr><td colspan="9" class="empty-td">Tidak ada produk yang cocok dengan filter.</td></tr>`;
    return;
  }

  tbody.innerHTML = list
    .map((p) => {
      const unitProfit = (Number(p.price) || 0) - (Number(p.cost) || 0);
      const margin = p.price > 0 ? Math.round((unitProfit / p.price) * 100) : 0;
      return `
        <tr>
          <td class="mono"><strong>${esc(p.id)}</strong></td>
          <td>
            <strong>${esc(p.name)}</strong>
            <div class="truncate text-muted" style="font-size:11px">${esc(p.desc)}</div>
          </td>
          <td>${esc(p.category)}</td>
          <td class="num text-muted">${rupiah(p.cost || 0)}</td>
          <td class="num">
            <strong>${rupiah(p.price)}</strong>
            <div class="${unitProfit >= 0 ? "text-green" : "text-maroon"} mono" style="font-size:10.5px">${unitProfit >= 0 ? "+" : ""}${rupiah(unitProfit)} (${margin}%)</div>
          </td>
          <td class="num"><span class="badge ${p.stock > 5 ? "badge-green" : p.stock > 0 ? "badge-amber" : "badge-maroon"}">${p.stock} pcs</span></td>
          <td>${renderExpiryCell(p.expiryDate)}</td>
          <td><span class="badge ${p.status === "Aktif" ? "badge-green" : "badge-neutral"}">${esc(p.status)}</span></td>
          <td class="num">
            <div class="action-group">
              <button type="button" class="btn btn-outline btn-xs" data-prod-detail="${esc(p.id)}">Detail</button>
              <button type="button" class="btn btn-ghost btn-xs" data-prod-edit="${esc(p.id)}">Edit</button>
              <button type="button" class="btn btn-danger-outline btn-xs" data-prod-del="${esc(p.id)}">Hapus</button>
            </div>
          </td>
        </tr>`;
    })
    .join("");
}

function openProductModal(prodId = null) {
  const form = document.getElementById("formProduct");
  form.reset();
  const prod = prodId ? state.products.find((x) => x.id === prodId) : null;
  const idInput = document.getElementById("prodId");

  if (!prod) {
    document.getElementById("prodModalTitle").textContent = "Tambah Produk Baru";
    document.getElementById("prodEditMode").value = "";
    idInput.value = generateNextProductId();
    idInput.disabled = false;
    document.getElementById("prodStock").value = 20;
    document.getElementById("prodExpiry").value = "";
    document.getElementById("prodStatus").value = "Aktif";
  } else {
    document.getElementById("prodModalTitle").textContent = `Edit Produk (${prod.id})`;
    document.getElementById("prodEditMode").value = prod.id;
    idInput.value = prod.id;
    idInput.disabled = true;
    document.getElementById("prodName").value = prod.name;
    document.getElementById("prodCategory").value = prod.category;
    document.getElementById("prodCost").value = prod.cost || 0;
    document.getElementById("prodPrice").value = prod.price;
    document.getElementById("prodStock").value = prod.stock;
    document.getElementById("prodExpiry").value = prod.expiryDate || "";
    document.getElementById("prodDesc").value = prod.desc || "";
    document.getElementById("prodStatus").value = prod.status;
  }

  updateProdMarginHint();
  openModal("productModal");
}

function openProductDetail(prodId) {
  const p = state.products.find((x) => x.id === prodId);
  if (!p) return;
  currentDetailProdId = p.id;

  const salesStat = getProductSalesStats()[p.id] || { qty: 0, rev: 0 };
  const unitProfit = (Number(p.price) || 0) - (Number(p.cost) || 0);
  const margin = p.price > 0 ? ((unitProfit / p.price) * 100).toFixed(1).replace(".", ",") : "0";
  const expInfo = getExpiryInfo(p.expiryDate);

  document.getElementById("productDetailBody").innerHTML = `
    <div class="form-stack">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
        <span class="mono badge badge-neutral">${esc(p.id)}</span>
        <span class="badge ${p.status === "Aktif" ? "badge-green" : "badge-neutral"}">${esc(p.status)}</span>
      </div>
      <div>
        <h4 style="font-size:16px;font-weight:700">${esc(p.name)}</h4>
        <p class="text-muted" style="font-size:12px">${esc(p.category)}</p>
      </div>
      <p style="font-size:13px;color:var(--ink-secondary)">${esc(p.desc || "Tidak ada deskripsi.")}</p>
      <div class="receipt-box">
        ${currentRole === "manager" ? `<div class="receipt-row"><span>Harga Modal</span><strong>${rupiah(p.cost || 0)}</strong></div>` : ""}
        <div class="receipt-row"><span>Harga Jual</span><strong>${rupiah(p.price)}</strong></div>
        ${currentRole === "manager" ? `<div class="receipt-row"><span>Laba / Margin per pcs</span><strong class="${unitProfit >= 0 ? "text-green" : "text-maroon"}">${rupiah(unitProfit)} (${margin}%)</strong></div>` : ""}
        <div class="receipt-row"><span>Stok Tersedia</span><strong>${p.stock} pcs</strong></div>
        <div class="receipt-row"><span>Tanggal Kadaluarsa</span><strong class="${expInfo.state === "expired" ? "text-maroon" : expInfo.state === "soon" ? "text-amber" : ""}">${p.expiryDate ? `${fmtDate(p.expiryDate)} (${expInfo.label})` : "Tanpa kadaluarsa"}</strong></div>
        <div class="receipt-divider"></div>
        <div class="receipt-row"><span>Total Terjual (Lunas)</span><strong>${salesStat.qty} pcs</strong></div>
        <div class="receipt-row"><span>Total Omzet Produk</span><strong class="text-green">${rupiah(salesStat.rev)}</strong></div>
      </div>
    </div>
  `;

  // Tombol Edit Produk hanya tampil untuk Manager
  document.getElementById("btnDetailToEditProd").classList.toggle("hidden", currentRole !== "manager");
  openModal("productDetailModal");
}

// =====================================================
// 12. TRANSAKSI PENJUALAN & SHIFT KASIR
// =====================================================
function renderKasirSummary() {
  const today = todayISO();
  const todayTxs = state.transactions.filter((t) => t.date === today);
  const todayLunas = todayTxs.filter((t) => t.status === "Lunas");
  const todayBelum = todayTxs.filter((t) => t.status === "Belum Lunas");

  const revTotal = todayLunas.reduce((s, t) => s + Number(t.total || 0), 0);
  const revTunai = todayLunas.filter((t) => t.payment === "Tunai").reduce((s, t) => s + Number(t.total || 0), 0);
  const revTransfer = todayLunas.filter((t) => t.payment === "Transfer").reduce((s, t) => s + Number(t.total || 0), 0);
  const revQris = todayLunas.filter((t) => t.payment === "QRIS").reduce((s, t) => s + Number(t.total || 0), 0);

  const allPending = state.transactions.filter((t) => t.status === "Belum Lunas").length;
  const lowStockProds = state.products.filter((p) => p.status === "Aktif" && p.stock <= 5);
  const pendingAlerts = getPendingAlerts().length;

  document.getElementById("kasirTodayRev").textContent = rupiah(revTotal);
  document.getElementById("kasirTodayDate").textContent = todayReadable();
  document.getElementById("kasirShiftBreakdown").textContent = `Tunai ${rupiah(revTunai)} · TF ${rupiah(revTransfer)} · QRIS ${rupiah(revQris)}`;
  document.getElementById("kasirTodayTx").textContent = todayTxs.length;
  document.getElementById("kasirTodayTxSub").textContent = `${todayLunas.length} Lunas · ${todayBelum.length} Belum Lunas`;
  document.getElementById("kasirPendingTx").textContent = allPending;
  document.getElementById("kasirLowStockCount").textContent = `${lowStockProds.length} barang`;
  document.getElementById("kasirLowStockHint").textContent =
    pendingAlerts > 0 ? `${pendingAlerts} pengingat aktif ke Manager` : "Stok <= 5 pcs (Aktif)";
}

function renderTransactions() {
  renderKasirSummary();

  const q = (document.getElementById("txSearch").value || "").trim().toLowerCase();
  const dFrom = document.getElementById("txDateFrom").value;
  const dTo = document.getElementById("txDateTo").value;
  const st = document.getElementById("txFilterStatus").value;
  const pay = document.getElementById("txFilterPay").value;

  const list = [...state.transactions]
    .sort((a, b) => (b.date + b.id).localeCompare(a.date + a.id))
    .filter((t) => {
      const itemNames = (t.items || []).map((i) => i.name.toLowerCase()).join(" ");
      const mq =
        !q ||
        t.id.toLowerCase().includes(q) ||
        (t.customerName || "").toLowerCase().includes(q) ||
        itemNames.includes(q);
      const mf = !dFrom || t.date >= dFrom;
      const mt = !dTo || t.date <= dTo;
      const ms = st === "all" || t.status === st;
      const mp = pay === "all" || t.payment === pay;
      return mq && mf && mt && ms && mp;
    });

  document.getElementById("txCountLabel").textContent = `${list.length} transaksi ditampilkan (dari ${state.transactions.length} total)`;
  const tbody = document.getElementById("txTableBody");

  if (list.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8" class="empty-td">Tidak ada transaksi yang sesuai filter.</td></tr>`;
    return;
  }

  tbody.innerHTML = list
    .map((t) => {
      const totalQty = (t.items || []).reduce((s, i) => s + Number(i.qty || 0), 0);
      const jenisCount = (t.items || []).length;
      const isCancelled = t.status === "Dibatalkan";
      return `
        <tr>
          <td class="mono"><strong>${esc(t.id)}</strong></td>
          <td class="mono">${fmtDate(t.date)}</td>
          <td>
            <strong>${esc(t.customerName)}</strong>
            <div class="text-muted" style="font-size:11px">Kasir: ${esc(t.cashierName || "-")}</div>
          </td>
          <td>${totalQty} pcs <span class="text-muted">(${jenisCount} item)</span></td>
          <td class="num">
            <strong>${rupiah(t.total)}</strong>
            ${t.discount > 0 ? `<div class="text-maroon mono" style="font-size:10.5px">Disc -${rupiah(t.discount)}</div>` : ""}
          </td>
          <td><span class="badge badge-neutral">${esc(t.payment)}</span></td>
          <td>${getStatusBadge(t.status)}</td>
          <td class="num">
            <div class="action-group">
              <button type="button" class="btn btn-outline btn-xs" data-tx-detail="${esc(t.id)}">Detail</button>
              ${!isCancelled ? `<button type="button" class="btn btn-ghost btn-xs" data-tx-edit="${esc(t.id)}">Edit</button>` : ""}
              ${!isCancelled ? `<button type="button" class="btn btn-ghost btn-xs" data-tx-status="${esc(t.id)}">Status</button>` : ""}
              ${!isCancelled ? `<button type="button" class="btn btn-danger-outline btn-xs" data-tx-cancel="${esc(t.id)}">Batal</button>` : ""}
            </div>
          </td>
        </tr>`;
    })
    .join("");
}

function populateTxFormDropdowns(selectedCustId = "", selectedPromoCode = "") {
  const pSel = document.getElementById("txAddProduct");
  const activeProds = state.products.filter((p) => p.status === "Aktif");
  pSel.innerHTML =
    activeProds.length === 0
      ? `<option value="">-- Tidak ada produk Aktif --</option>`
      : activeProds
          .map((p) => {
            const expInfo = getExpiryInfo(p.expiryDate);
            const expTag = p.expiryDate
              ? expInfo.state === "expired"
                ? " · [KADALUARSA]"
                : expInfo.state === "soon"
                  ? ` · Exp ${fmtDate(p.expiryDate)}`
                  : ""
              : "";
            return `<option value="${esc(p.id)}">${esc(p.name)} — ${rupiah(p.price)} (Stok: ${p.stock}${expTag})</option>`;
          })
          .join("");

  const cSel = document.getElementById("txCustomer");
  cSel.innerHTML =
    `<option value="">Pelanggan Umum (Non-Member)</option>` +
    state.customers
      .map((c) => `<option value="${esc(c.id)}">${esc(c.name)}${c.isMember ? " (Member)" : ""}</option>`)
      .join("");
  cSel.value = selectedCustId || "";

  const prSel = document.getElementById("txPromo");
  const validPromos = state.promos.filter(
    (pr) => isPromoCurrentlyValid(pr) || (selectedPromoCode && pr.code === selectedPromoCode)
  );
  prSel.innerHTML =
    `<option value="">-- Tanpa Promo --</option>` +
    validPromos
      .map((pr) => {
        const label = pr.type === "Persen" ? `${pr.value}%` : rupiah(pr.value);
        return `<option value="${esc(pr.code)}">${esc(pr.code)} — ${esc(pr.name)} (${label}, min ${rupiah(pr.minSpend)})</option>`;
      })
      .join("");
  prSel.value = selectedPromoCode || "";
}

function calculateTxTotals() {
  const subtotal = txDraftItems.reduce((s, it) => s + Number(it.price || 0) * Number(it.qty || 0), 0);
  const code = document.getElementById("txPromo").value;
  let discount = 0;

  if (code) {
    const promo = state.promos.find((p) => p.code === code);
    if (promo && subtotal >= Number(promo.minSpend || 0)) {
      discount =
        promo.type === "Persen"
          ? Math.round((subtotal * Number(promo.value || 0)) / 100)
          : Math.min(subtotal, Number(promo.value || 0));
    }
  }

  const total = Math.max(0, subtotal - discount);
  return { subtotal, discount, total, promoCode: discount > 0 ? code : "" };
}

function updateTxCashUI() {
  const payMethod = document.getElementById("txPayment").value;
  const status = document.getElementById("txStatus").value;
  const isCash = payMethod === "Tunai" && status === "Lunas";

  document.getElementById("txCashBox").classList.toggle("hidden", !isCash);
  document.getElementById("txCashSummaryRows").classList.toggle("hidden", !isCash);

  const { subtotal, discount, total } = calculateTxTotals();
  document.getElementById("txCalcSub").textContent = rupiah(subtotal);
  document.getElementById("txCalcDisc").textContent = `-${rupiah(discount)}`;
  document.getElementById("txCalcTotal").textContent = rupiah(total);

  if (isCash) {
    const rawInput = document.getElementById("txCashReceived").value;
    const paid = rawInput === "" ? total : Math.max(0, Number(rawInput) || 0);
    const change = paid - total;
    document.getElementById("txCalcPaid").textContent = rupiah(paid);
    const chEl = document.getElementById("txCalcChange");
    const hintEl = document.getElementById("txCashHint");

    if (change < 0) {
      chEl.textContent = `Kurang ${rupiah(Math.abs(change))}`;
      chEl.className = "text-maroon";
      hintEl.textContent = `Uang diterima kurang ${rupiah(Math.abs(change))} dari total bayar.`;
      hintEl.className = "field-hint text-maroon";
    } else {
      chEl.textContent = rupiah(change);
      chEl.className = "text-green";
      hintEl.textContent = "Kembalian otomatis dihitung dan dicetak pada struk.";
      hintEl.className = "field-hint";
    }
  }
}

function renderTxCart() {
  const box = document.getElementById("txCartBox");
  if (txDraftItems.length === 0) {
    box.innerHTML = `<div class="empty-td" style="padding:18px 12px">Keranjang masih kosong. Pilih barang lalu klik + Tambah.</div>`;
  } else {
    const readonly = txEditMode === "limited";
    box.innerHTML = txDraftItems
      .map(
        (it, idx) => `
        <div class="cart-item">
          <div>
            <strong>${esc(it.name)}</strong>
            <div class="text-muted mono" style="font-size:11px">${rupiah(it.price)} &times; ${it.qty} = ${rupiah(it.price * it.qty)}</div>
          </div>
          ${
            readonly
              ? `<span class="mono badge badge-neutral">${it.qty} pcs</span>`
              : `
            <div class="action-group">
              <button type="button" class="qty-btn" data-cart-dec="${idx}">&minus;</button>
              <span class="mono" style="min-width:24px;text-align:center">${it.qty}</span>
              <button type="button" class="qty-btn" data-cart-inc="${idx}">+</button>
              <button type="button" class="btn btn-danger-outline btn-xs" data-cart-rem="${idx}">&times;</button>
            </div>`
          }
        </div>`
      )
      .join("");
  }
  updateTxCashUI();
}

function openTxModal(txId = null, prefillProdId = null) {
  const form = document.getElementById("formTx");
  form.reset();
  const banner = document.getElementById("txEditRuleBanner");
  const tx = txId ? state.transactions.find((t) => t.id === txId) : null;

  if (tx && tx.status === "Dibatalkan") {
    showNotif("Transaksi yang sudah dibatalkan tidak dapat diedit.");
    return;
  }

  // Reset status disabled field
  ["txDate", "txCustomer", "txPromo", "txPayment", "txStatus", "txAddProduct", "txAddQty", "btnTxAddItem"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.disabled = false;
  });

  if (!tx) {
    txEditMode = null;
    txDraftItems = [];
    document.getElementById("txModalTitle").textContent = "Tambah Transaksi Baru";
    document.getElementById("txEditId").value = "";
    banner.classList.add("hidden");
    document.getElementById("txDate").value = todayISO();
    document.getElementById("txPayment").value = "Tunai";
    document.getElementById("txStatus").value = "Lunas";
    document.getElementById("txCashReceived").value = "";
    populateTxFormDropdowns();

    // Jika berasal dari tombol "+ Jual" di Katalog Kasir
    if (prefillProdId) {
      const prod = state.products.find((p) => p.id === prefillProdId && p.status === "Aktif");
      const expInfo = prod ? getExpiryInfo(prod.expiryDate) : null;
      if (prod && prod.stock > 0 && expInfo.state !== "expired") {
        txDraftItems.push({
          productId: prod.id,
          name: prod.name,
          category: prod.category,
          cost: Number(prod.cost || 0),
          price: Number(prod.price || 0),
          qty: 1,
        });
      }
    }
  } else {
    document.getElementById("txEditId").value = tx.id;
    txDraftItems = (tx.items || []).map((it) => ({ ...it }));
    document.getElementById("txDate").value = tx.date;
    document.getElementById("txPayment").value = tx.payment;
    document.getElementById("txStatus").value = tx.status;
    document.getElementById("txNote").value = tx.note || "";
    document.getElementById("txCashReceived").value = tx.payment === "Tunai" && tx.cashReceived ? tx.cashReceived : "";
    populateTxFormDropdowns(tx.customerId, tx.promoCode);

    if (tx.status === "Belum Lunas") {
      txEditMode = "full";
      document.getElementById("txModalTitle").textContent = `Edit Transaksi (${tx.id})`;
      banner.classList.remove("hidden");
      banner.textContent = "Status Belum Lunas: seluruh data transaksi (item, pelanggan, promo, pembayaran) dapat diubah.";
    } else {
      txEditMode = "limited";
      document.getElementById("txModalTitle").textContent = `Edit Terbatas (${tx.id})`;
      banner.classList.remove("hidden");
      banner.textContent = "Status Lunas: item & promo dikunci. Hanya metode pembayaran, uang tunai, dan catatan yang dapat diperbarui.";
      ["txDate", "txCustomer", "txPromo", "txStatus", "txAddProduct", "txAddQty", "btnTxAddItem"].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.disabled = true;
      });
    }
  }

  renderTxCart();
  openModal("txModal");
}

function getAvailableStockForDraft(productId, existingTxId) {
  const prod = state.products.find((p) => p.id === productId);
  if (!prod) return 0;
  let available = Number(prod.stock || 0);
  // Jika sedang mengedit transaksi Belum Lunas, kembalikan kuota stok lama transaksi ini ke perhitungan
  if (existingTxId) {
    const oldTx = state.transactions.find((t) => t.id === existingTxId);
    if (oldTx && oldTx.status !== "Dibatalkan") {
      const oldItem = (oldTx.items || []).find((i) => i.productId === productId);
      if (oldItem) available += Number(oldItem.qty || 0);
    }
  }
  return available;
}

function openTxDetail(txId) {
  const t = state.transactions.find((x) => x.id === txId);
  if (!t) return;
  const totalQty = (t.items || []).reduce((s, i) => s + Number(i.qty || 0), 0);

  document.getElementById("txDetailBody").innerHTML = `
    <div class="form-stack">
      ${
        t.status === "Dibatalkan"
          ? `<div class="cancel-box"><strong>Transaksi Dibatalkan</strong><br/>Alasan: ${esc(t.cancelReason || "-")}</div>`
          : ""
      }
      <div class="receipt-paper">
        <div class="receipt-paper-head">
          <strong style="font-size:15px">FIVEMART RETAIL</strong><br/>
          <span>Struk Transaksi Penjualan</span>
        </div>
        <div class="receipt-paper-line"><span>ID Transaksi</span><strong>${esc(t.id)}</strong></div>
        <div class="receipt-paper-line"><span>Tanggal</span><span>${fmtDate(t.date)}</span></div>
        <div class="receipt-paper-line"><span>Kasir</span><span>${esc(t.cashierName || "-")}</span></div>
        <div class="receipt-paper-line"><span>Pelanggan</span><span>${esc(t.customerName)}</span></div>
        <div class="receipt-paper-line"><span>Pembayaran</span><span>${esc(t.payment)}</span></div>
        <div class="receipt-paper-line"><span>Status</span><strong>${esc(t.status)}</strong></div>

        <div class="receipt-paper-sep"></div>
        ${(t.items || [])
          .map(
            (it) => `
          <div style="margin-bottom:5px">
            <div><strong>${esc(it.name)}</strong></div>
            <div class="receipt-paper-line">
              <span>${it.qty} &times; ${rupiah(it.price)}</span>
              <span>${rupiah(it.qty * it.price)}</span>
            </div>
          </div>`
          )
          .join("")}
        <div class="receipt-paper-sep"></div>

        <div class="receipt-paper-line"><span>Total Item</span><span>${totalQty} pcs</span></div>
        <div class="receipt-paper-line"><span>Subtotal</span><span>${rupiah(t.subtotal)}</span></div>
        ${t.discount > 0 ? `<div class="receipt-paper-line"><span>Promo (${esc(t.promoCode)})</span><span>-${rupiah(t.discount)}</span></div>` : ""}
        <div class="receipt-paper-line" style="font-size:13.5px;margin-top:4px"><strong>TOTAL BAYAR</strong><strong>${rupiah(t.total)}</strong></div>

        ${
          t.payment === "Tunai" && t.status === "Lunas"
            ? `
          <div class="receipt-paper-line"><span>Tunai Diterima</span><span>${rupiah(t.cashReceived || t.total)}</span></div>
          <div class="receipt-paper-line"><span>Kembalian</span><strong>${rupiah(t.change || 0)}</strong></div>
        `
            : ""
        }

        ${t.pointsEarned > 0 && t.status === "Lunas" ? `<div class="receipt-paper-sep"></div><div class="receipt-paper-line"><span>Poin Member Didapat</span><strong>+${t.pointsEarned} poin</strong></div>` : ""}
        ${t.note ? `<div class="receipt-paper-sep"></div><div>Catatan: ${esc(t.note)}</div>` : ""}
        <div class="receipt-paper-sep"></div>
        <div style="text-align:center">Terima kasih telah berbelanja di FiveMart!</div>
      </div>
    </div>
  `;

  openModal("txDetailModal");
}

function openChangeStatusModal(txId) {
  const t = state.transactions.find((x) => x.id === txId);
  if (!t || t.status === "Dibatalkan") return;
  document.getElementById("statusTxId").value = t.id;
  document.getElementById("statusTxInfo").innerHTML = `<strong>${esc(t.id)}</strong> · ${esc(t.customerName)} · Total <strong>${rupiah(t.total)}</strong> (Status sekarang: <strong>${esc(t.status)}</strong>)`;
  document.getElementById("newTxStatus").value = t.status === "Lunas" ? "Belum Lunas" : "Lunas";
  openModal("txStatusModal");
}

function openCancelTxModal(txId) {
  const t = state.transactions.find((x) => x.id === txId);
  if (!t || t.status === "Dibatalkan") return;
  document.getElementById("cancelTxId").value = t.id;
  document.getElementById("cancelTxInfo").innerHTML = `Anda akan membatalkan transaksi <strong>${esc(t.id)}</strong> atas nama <strong>${esc(t.customerName)}</strong> senilai <strong>${rupiah(t.total)}</strong>.`;
  document.getElementById("cancelReason").value = "";
  openModal("txCancelModal");
}

// =====================================================
// 13. MANAJEMEN PELANGGAN (MANAGER)
// =====================================================
function renderCustomers() {
  const q = (document.getElementById("custSearch").value || "").trim().toLowerCase();
  const typeF = document.getElementById("custFilterType").value;

  const list = state.customers.filter((c) => {
    const mq =
      !q ||
      c.id.toLowerCase().includes(q) ||
      c.name.toLowerCase().includes(q) ||
      (c.phone || "").toLowerCase().includes(q);
    const mt = typeF === "all" || (typeF === "member" ? c.isMember : !c.isMember);
    return mq && mt;
  });

  document.getElementById("custCountLabel").textContent = `${state.customers.length} pelanggan terdaftar (${list.length} ditampilkan)`;
  const tbody = document.getElementById("custTableBody");

  if (list.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" class="empty-td">Tidak ada data pelanggan yang cocok.</td></tr>`;
    return;
  }

  tbody.innerHTML = list
    .map((c) => {
      const stats = getCustomerStats(c);
      const tier = getTier(stats.totalSpend);
      return `
        <tr>
          <td class="mono"><strong>${esc(c.id)}</strong></td>
          <td>
            <strong>${esc(c.name)}</strong>
            <div class="text-muted" style="font-size:11.5px">${esc(c.phone)}${c.email ? ` · ${esc(c.email)}` : ""}</div>
          </td>
          <td>
            ${
              c.isMember
                ? `<span class="badge ${tier.cls}">Member · ${tier.name}</span><div class="mono text-muted" style="font-size:11px;margin-top:2px">${c.points || 0} poin</div>`
                : `<span class="badge badge-neutral">Non-Member</span>`
            }
          </td>
          <td class="num">${stats.txCount}x</td>
          <td class="num"><strong>${rupiah(stats.totalSpend)}</strong></td>
          <td class="num">
            <div class="action-group">
              <button type="button" class="btn btn-ghost btn-xs" data-cust-edit="${esc(c.id)}">Edit</button>
              <button type="button" class="btn btn-danger-outline btn-xs" data-cust-del="${esc(c.id)}">Hapus</button>
            </div>
          </td>
        </tr>`;
    })
    .join("");
}

function startCustomerEdit(custId) {
  const c = state.customers.find((x) => x.id === custId);
  if (!c) return;
  document.getElementById("custEditId").value = c.id;
  document.getElementById("custFormTitle").textContent = `Edit Pelanggan (${c.id})`;
  document.getElementById("custName").value = c.name;
  document.getElementById("custPhone").value = c.phone;
  document.getElementById("custIsMember").value = String(Boolean(c.isMember));
  document.getElementById("custEmail").value = c.email || "";
  document.getElementById("custAddress").value = c.address || "";
  document.getElementById("btnSubmitCust").textContent = "Perbarui Pelanggan";
  document.getElementById("btnCancelCustEdit").classList.remove("hidden");
}

function cancelCustomerEdit() {
  const form = document.getElementById("formCustomer");
  if (form) form.reset();
  document.getElementById("custEditId").value = "";
  document.getElementById("custFormTitle").textContent = "Tambah Pelanggan";
  document.getElementById("custIsMember").value = "true";
  document.getElementById("btnSubmitCust").textContent = "Simpan Pelanggan";
  document.getElementById("btnCancelCustEdit").classList.add("hidden");
}

// =====================================================
// 14. MEMBERSHIP & REWARD (MANAGER & KASIR)
// =====================================================
function renderMembership() {
  const members = state.customers.filter((c) => c.isMember);

  // Ringkasan 3 Tier
  const tierCards = document.getElementById("tierSummaryCards");
  tierCards.innerHTML = TIERS.map((t) => {
    const count = members.filter((m) => getTier(getCustomerStats(m).totalSpend).name === t.name).length;
    return `
      <div class="metric-card">
        <div style="display:flex;justify-content:space-between;align-items:center">
          <span class="metric-label">Tier ${t.name}</span>
          <span class="badge ${t.cls}">${t.name}</span>
        </div>
        <strong class="metric-num">${count} member</strong>
        <span class="metric-foot">${t.desc}</span>
      </div>`;
  }).join("");

  // Tabel Member
  const mBody = document.getElementById("memberListBody");
  if (members.length === 0) {
    mBody.innerHTML = `<tr><td colspan="4" class="empty-td">Belum ada pelanggan berstatus Member.</td></tr>`;
  } else {
    mBody.innerHTML = members
      .map((m) => {
        const spend = getCustomerStats(m).totalSpend;
        const tier = getTier(spend);
        return `
          <tr>
            <td><strong>${esc(m.name)}</strong><div class="text-muted" style="font-size:11px">${esc(m.phone)}</div></td>
            <td><span class="badge ${tier.cls}">${tier.name}</span></td>
            <td class="num">${rupiah(spend)}</td>
            <td class="num"><strong class="text-green">${m.points || 0} poin</strong></td>
          </tr>`;
      })
      .join("");
  }

  // Dropdown Redeem (Manager & Kasir)
  populateRedeemSelects("redeemMember", "redeemReward", "redeemCustPts", "redeemReqPts", "redeemRemainPts");

  // Katalog Reward
  const rewBody = document.getElementById("rewardCatalogBody");
  if (state.rewards.length === 0) {
    rewBody.innerHTML = `<tr><td colspan="4" class="empty-td">Belum ada katalog reward.</td></tr>`;
  } else {
    rewBody.innerHTML = state.rewards
      .map(
        (r) => `
        <tr>
          <td><strong>${esc(r.name)}</strong><div class="text-muted" style="font-size:11px">${esc(r.desc)}</div></td>
          <td class="num mono"><strong>${r.points}</strong></td>
          <td class="num">${r.stock}</td>
          <td class="num"><button type="button" class="btn btn-danger-outline btn-xs" data-rew-del="${esc(r.id)}">Hapus</button></td>
        </tr>`
      )
      .join("");
  }

  // Riwayat Penukaran
  const logBody = document.getElementById("redeemHistoryBody");
  if (state.redeemLogs.length === 0) {
    logBody.innerHTML = `<tr><td colspan="4" class="empty-td">Belum ada riwayat penukaran poin.</td></tr>`;
  } else {
    logBody.innerHTML = [...state.redeemLogs]
      .reverse()
      .map(
        (l) => `
        <tr>
          <td class="mono">${fmtDate(l.date)}</td>
          <td><strong>${esc(l.customerName)}</strong></td>
          <td>${esc(l.rewardName)}</td>
          <td class="num text-maroon mono">-${l.points}</td>
        </tr>`
      )
      .join("");
  }
}

function populateRedeemSelects(memSelId, rewSelId, ptsId, reqId, remId) {
  const memSel = document.getElementById(memSelId);
  const rewSel = document.getElementById(rewSelId);
  const members = state.customers.filter((c) => c.isMember);
  const availRew = state.rewards.filter((r) => r.stock > 0);

  const prevM = memSel.value;
  const prevR = rewSel.value;

  memSel.innerHTML =
    members.length === 0
      ? `<option value="">-- Belum ada member --</option>`
      : members.map((m) => `<option value="${esc(m.id)}">${esc(m.name)} (${m.points || 0} poin)</option>`).join("");

  rewSel.innerHTML =
    availRew.length === 0
      ? `<option value="">-- Reward kosong --</option>`
      : availRew.map((r) => `<option value="${esc(r.id)}">${esc(r.name)} (${r.points} poin · stok ${r.stock})</option>`).join("");

  if (members.some((m) => m.id === prevM)) memSel.value = prevM;
  if (availRew.some((r) => r.id === prevR)) rewSel.value = prevR;

  updateRedeemPreview(memSelId, rewSelId, ptsId, reqId, remId);
}

function updateRedeemPreview(memSelId, rewSelId, ptsId, reqId, remId) {
  const cust = state.customers.find((c) => c.id === document.getElementById(memSelId).value);
  const rew = state.rewards.find((r) => r.id === document.getElementById(rewSelId).value);

  const pts = cust ? Number(cust.points || 0) : 0;
  const req = rew ? Number(rew.points || 0) : 0;
  const rem = pts - req;

  document.getElementById(ptsId).textContent = `${pts} poin`;
  document.getElementById(reqId).textContent = `${req} poin`;
  const remEl = document.getElementById(remId);

  if (!cust || !rew) {
    remEl.textContent = "-";
    remEl.className = "";
  } else if (rem < 0) {
    remEl.textContent = `Kurang ${Math.abs(rem)} poin`;
    remEl.className = "text-maroon";
  } else {
    remEl.textContent = `${rem} poin`;
    remEl.className = "text-green";
  }
}

function processRedeem(custId, rewId) {
  const cust = state.customers.find((c) => c.id === custId && c.isMember);
  const rew = state.rewards.find((r) => r.id === rewId);
  if (!cust || !rew) {
    showNotif("Pilih member dan reward terlebih dahulu.");
    return;
  }
  if (rew.stock < 1) {
    showNotif("Stok reward sudah habis.");
    return;
  }
  if ((cust.points || 0) < rew.points) {
    showNotif(`Poin ${cust.name} tidak mencukupi (butuh ${rew.points} poin).`);
    return;
  }

  cust.points -= rew.points;
  rew.stock -= 1;
  state.redeemLogs.push({
    id: generateNextId(state.redeemLogs, "RDM", 3),
    date: todayISO(),
    customerId: cust.id,
    customerName: cust.name,
    rewardName: rew.name,
    points: rew.points,
  });

  saveState();
  renderAll();
  showNotif(`Penukaran "${rew.name}" untuk ${cust.name} berhasil!`);
}

// =====================================================
// 15. PROMOSI & DISKON (MANAGER & KASIR)
// =====================================================
function renderPromos() {
  document.getElementById("promoCountLabel").textContent = `${state.promos.length} promo terdaftar`;
  const tbody = document.getElementById("promoTableBody");

  if (state.promos.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" class="empty-td">Belum ada promosi terdaftar.</td></tr>`;
    return;
  }

  tbody.innerHTML = state.promos
    .map((p) => {
      const validNow = isPromoCurrentlyValid(p);
      const discText = p.type === "Persen" ? `${p.value}%` : rupiah(p.value);
      return `
        <tr>
          <td class="mono"><strong>${esc(p.code)}</strong></td>
          <td>
            <strong>${esc(p.name)}</strong>
            <div class="text-muted mono" style="font-size:11px">${fmtDate(p.start)} s/d ${fmtDate(p.end)}</div>
          </td>
          <td><span class="badge badge-maroon">${discText}</span></td>
          <td class="num">${rupiah(p.minSpend)}</td>
          <td><span class="badge ${validNow ? "badge-green" : "badge-neutral"}">${validNow ? "Aktif" : p.active ? "Di luar periode" : "Nonaktif"}</span></td>
          <td class="num">
            <div class="action-group">
              <button type="button" class="btn btn-outline btn-xs" data-promo-toggle="${esc(p.id)}">${p.active ? "Nonaktifkan" : "Aktifkan"}</button>
              <button type="button" class="btn btn-danger-outline btn-xs" data-promo-del="${esc(p.id)}">Hapus</button>
            </div>
          </td>
        </tr>`;
    })
    .join("");
}

// =====================================================
// 16. HALAMAN KHUSUS KASIR (KATALOG, MEMBER, PROMO)
// =====================================================
function renderKasirKatalog() {
  const q = (document.getElementById("kasirKatSearch").value || "").trim().toLowerCase();
  const cat = document.getElementById("kasirKatCat").value;
  const activeList = state.products.filter((p) => p.status === "Aktif");

  const list = activeList.filter((p) => {
    const mq =
      !q ||
      p.id.toLowerCase().includes(q) ||
      p.name.toLowerCase().includes(q) ||
      (p.desc || "").toLowerCase().includes(q);
    const mc = cat === "all" || p.category === cat;
    return mq && mc;
  });

  const pendingProdIds = new Set(getPendingAlerts().map((a) => a.productId));
  document.getElementById("kasirKatCountLabel").textContent = `${activeList.length} produk aktif (${list.length} ditampilkan)`;
  const tbody = document.getElementById("kasirKatBody");

  if (list.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" class="empty-td">Tidak ada produk aktif yang cocok.</td></tr>`;
    return;
  }

  tbody.innerHTML = list
    .map((p) => {
      const alreadyReported = pendingProdIds.has(p.id);
      const expInfo = getExpiryInfo(p.expiryDate);
      const isExpired = expInfo.state === "expired";
      const isLow = p.stock <= 5 || isExpired || expInfo.state === "soon";
      return `
        <tr>
          <td class="mono"><strong>${esc(p.id)}</strong></td>
          <td>
            <strong>${esc(p.name)}</strong>
            <div class="truncate text-muted" style="font-size:11px">${esc(p.desc)}</div>
          </td>
          <td>${esc(p.category)}</td>
          <td class="num"><strong>${rupiah(p.price)}</strong></td>
          <td class="num">
            <span class="badge ${p.stock > 5 ? "badge-green" : p.stock > 0 ? "badge-amber" : "badge-maroon"}">${p.stock} pcs</span>
            ${alreadyReported ? `<div style="margin-top:3px"><span class="badge badge-blue" style="font-size:10px">Sudah Dilaporkan</span></div>` : ""}
          </td>
          <td>${renderExpiryCell(p.expiryDate)}</td>
          <td class="num">
            <div class="action-group">
              <button type="button" class="btn btn-outline btn-xs" data-kasir-prod-detail="${esc(p.id)}">Detail</button>
              <button type="button" class="btn ${isLow && !alreadyReported ? "btn-danger-outline" : "btn-ghost"} btn-xs" data-kasir-alert="${esc(p.id)}">${alreadyReported ? "Ingatkan Lagi" : "Ingatkan Manager"}</button>
              <button type="button" class="btn btn-primary btn-xs" data-kasir-quick-sell="${esc(p.id)}" ${p.stock < 1 || isExpired ? "disabled" : ""} title="${isExpired ? "Barang sudah kadaluarsa" : ""}">+ Jual</button>
            </div>
          </td>
        </tr>`;
    })
    .join("");
}

function renderKasirMember() {
  populateRedeemSelects("krMember", "krReward", "krCustPts", "krReqPts", "krRemainPts");

  const q = (document.getElementById("kasirMemSearch").value || "").trim().toLowerCase();
  const list = state.customers.filter((c) => {
    return (
      !q ||
      c.id.toLowerCase().includes(q) ||
      c.name.toLowerCase().includes(q) ||
      (c.phone || "").toLowerCase().includes(q)
    );
  });

  document.getElementById("kasirMemCountLabel").textContent = `${state.customers.length} pelanggan terdaftar (${list.length} ditampilkan)`;
  const tbody = document.getElementById("kasirMemBody");

  if (list.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" class="empty-td">Tidak ada pelanggan yang cocok.</td></tr>`;
    return;
  }

  tbody.innerHTML = list
    .map((c) => {
      const spend = getCustomerStats(c).totalSpend;
      const tier = getTier(spend);
      return `
        <tr>
          <td class="mono"><strong>${esc(c.id)}</strong></td>
          <td><strong>${esc(c.name)}</strong><div class="text-muted" style="font-size:11px">${esc(c.phone)}</div></td>
          <td>${c.isMember ? `<span class="badge ${tier.cls}">Member · ${tier.name}</span>` : `<span class="badge badge-neutral">Non-Member</span>`}</td>
          <td class="num">${rupiah(spend)}</td>
          <td class="num"><strong class="${c.isMember ? "text-green" : "text-muted"}">${c.isMember ? `${c.points || 0} poin` : "-"}</strong></td>
        </tr>`;
    })
    .join("");
}

function renderKasirPromo() {
  const activePromos = state.promos.filter((p) => isPromoCurrentlyValid(p));
  document.getElementById("kasirPromoCountLabel").textContent = `${activePromos.length} promo aktif berlaku hari ini`;
  const tbody = document.getElementById("kasirPromoBody");

  if (activePromos.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" class="empty-td">Saat ini tidak ada promo aktif.</td></tr>`;
    return;
  }

  tbody.innerHTML = activePromos
    .map(
      (p) => `
      <tr>
        <td class="mono"><strong>${esc(p.code)}</strong></td>
        <td><strong>${esc(p.name)}</strong></td>
        <td><span class="badge badge-maroon">${p.type === "Persen" ? `${p.value}%` : rupiah(p.value)}</span></td>
        <td class="num">${rupiah(p.minSpend)}</td>
        <td class="mono">${fmtDate(p.start)} s/d ${fmtDate(p.end)}</td>
        <td><span class="badge badge-green">Berlaku</span></td>
      </tr>`
    )
    .join("");
}

// =====================================================
// 17. GRAFIK ANALISIS (Chart.js) & LAPORAN PENJUALAN
// =====================================================
function destroyChart(key) {
  if (charts[key]) {
    charts[key].destroy();
    charts[key] = null;
  }
}

function renderCharts() {
  if (typeof Chart === "undefined") return;

  const isDark = state.theme === "dark";
  const textColor = isDark ? "#a8a39a" : "#57544d";
  const gridColor = isDark ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.06)";
  const accentColor = isDark ? "#c24553" : "#821d28";

  const lunas = state.transactions.filter((t) => t.status === "Lunas");

  // 1. Pendapatan Harian
  const byDate = {};
  lunas.forEach((t) => {
    byDate[t.date] = (byDate[t.date] || 0) + Number(t.total || 0);
  });
  const sortedDates = Object.keys(byDate).sort();
  const dateLabels = sortedDates.length > 0 ? sortedDates.map(fmtDate) : [fmtDate(todayISO())];
  const dateValues = sortedDates.length > 0 ? sortedDates.map((d) => byDate[d]) : [0];

  const commonBarOpts = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: false },
      tooltip: {
        callbacks: {
          label: (ctx) => ` ${rupiah(ctx.parsed.y)}`,
        },
      },
    },
    scales: {
      x: { ticks: { color: textColor }, grid: { display: false } },
      y: {
        beginAtZero: true,
        ticks: { color: textColor, callback: (v) => "Rp" + Number(v).toLocaleString("id-ID") },
        grid: { color: gridColor },
      },
    },
  };

  // Grafik Dashboard
  const dashCanvas = document.getElementById("dashSalesChart");
  if (dashCanvas) {
    destroyChart("dash");
    charts.dash = new Chart(dashCanvas, {
      type: "bar",
      data: {
        labels: dateLabels,
        datasets: [{ data: dateValues, backgroundColor: accentColor, borderRadius: 4, maxBarThickness: 38 }],
      },
      options: commonBarOpts,
    });
  }

  // Grafik Tren di Analisis
  const trendCanvas = document.getElementById("anTrendChart");
  if (trendCanvas) {
    destroyChart("trend");
    charts.trend = new Chart(trendCanvas, {
      type: "line",
      data: {
        labels: dateLabels,
        datasets: [
          {
            data: dateValues,
            borderColor: accentColor,
            backgroundColor: isDark ? "rgba(194,69,83,0.16)" : "rgba(130,29,40,0.12)",
            fill: true,
            tension: 0.3,
            pointRadius: 4,
          },
        ],
      },
      options: commonBarOpts,
    });
  }

  // 2. Performa per Kategori
  const byCat = {};
  lunas.forEach((t) => {
    const sub = Number(t.subtotal || 0);
    const ratio = sub > 0 ? Number(t.total || 0) / sub : 1;
    (t.items || []).forEach((it) => {
      const cat = it.category || "Lainnya";
      byCat[cat] = (byCat[cat] || 0) + Math.round(Number(it.price || 0) * Number(it.qty || 0) * ratio);
    });
  });
  const catEntries = Object.entries(byCat).sort((a, b) => b[1] - a[1]);

  const catCanvas = document.getElementById("anCatChart");
  if (catCanvas) {
    destroyChart("cat");
    charts.cat = new Chart(catCanvas, {
      type: "bar",
      data: {
        labels: catEntries.length ? catEntries.map((x) => x[0]) : ["Belum ada data"],
        datasets: [
          {
            data: catEntries.length ? catEntries.map((x) => x[1]) : [0],
            backgroundColor: ["#9f2936", "#3d78b2", "#2f855a", "#b7791f", "#6b46c1", "#718096"],
            borderRadius: 4,
          },
        ],
      },
      options: {
        ...commonBarOpts,
        indexAxis: "y",
        scales: {
          x: {
            beginAtZero: true,
            ticks: { color: textColor, callback: (v) => "Rp" + Number(v).toLocaleString("id-ID") },
            grid: { color: gridColor },
          },
          y: { ticks: { color: textColor }, grid: { display: false } },
        },
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: { label: (ctx) => ` ${rupiah(ctx.parsed.x)}` } },
        },
      },
    });
  }

  // 3. Metode Pembayaran
  const payMap = { Tunai: 0, Transfer: 0, QRIS: 0 };
  lunas.forEach((t) => {
    payMap[t.payment] = (payMap[t.payment] || 0) + Number(t.total || 0);
  });

  const payCanvas = document.getElementById("anPayChart");
  if (payCanvas) {
    destroyChart("pay");
    charts.pay = new Chart(payCanvas, {
      type: "doughnut",
      data: {
        labels: Object.keys(payMap),
        datasets: [
          {
            data: Object.values(payMap),
            backgroundColor: ["#2f855a", "#3d78b2", "#9f2936"],
            borderColor: isDark ? "#171615" : "#ffffff",
            borderWidth: 2,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: "bottom", labels: { color: textColor, padding: 14 } },
          tooltip: { callbacks: { label: (ctx) => ` ${ctx.label}: ${rupiah(ctx.parsed)}` } },
        },
      },
    });
  }

  // 4. Tabel Peringkat Produk Terlaris
  const prodSales = Object.values(getProductSalesStats()).sort((a, b) => b.qty - a.qty);
  const topBody = document.getElementById("anTopProdBody");
  if (prodSales.length === 0) {
    topBody.innerHTML = `<tr><td colspan="5" class="empty-td">Belum ada data transaksi Lunas.</td></tr>`;
  } else {
    topBody.innerHTML = prodSales
      .slice(0, 8)
      .map(
        (p, idx) => `
        <tr>
          <td class="mono">${idx + 1}</td>
          <td><strong>${esc(p.name)}</strong></td>
          <td>${esc(p.category)}</td>
          <td class="num">${p.qty} pcs</td>
          <td class="num"><strong>${rupiah(p.rev)}</strong></td>
        </tr>`
      )
      .join("");
  }
}

function getFilteredReportTxs() {
  const from = document.getElementById("repDateFrom").value;
  const to = document.getElementById("repDateTo").value;
  const st = document.getElementById("repStatus").value;
  return [...state.transactions]
    .sort((a, b) => (b.date + b.id).localeCompare(a.date + a.id))
    .filter((t) => (!from || t.date >= from) && (!to || t.date <= to) && (st === "all" || t.status === st));
}

function renderReport() {
  const from = document.getElementById("repDateFrom").value;
  const to = document.getElementById("repDateTo").value;
  const list = getFilteredReportTxs();

  const lunas = list.filter((t) => t.status === "Lunas");
  const belum = list.filter((t) => t.status === "Belum Lunas");
  const batal = list.filter((t) => t.status === "Dibatalkan");

  const omzet = lunas.reduce((s, t) => s + Number(t.total || 0), 0);
  const laba = lunas.reduce((s, t) => s + calcTxProfit(t), 0);
  const margin = omzet > 0 ? ((laba / omzet) * 100).toFixed(1).replace(".", ",") : "0";
  const totalItems = lunas.reduce((s, t) => s + (t.items || []).reduce((x, i) => x + Number(i.qty || 0), 0), 0);
  const totalDisc = lunas.reduce((s, t) => s + Number(t.discount || 0), 0);

  document.getElementById("repOmzetLunas").textContent = rupiah(omzet);
  document.getElementById("repLabaFoot").textContent = `Estimasi laba: ${rupiah(laba)} (margin ${margin}%)`;
  document.getElementById("repTxTotal").textContent = list.length;
  document.getElementById("repTxBreakdown").textContent = `${lunas.length} Lunas · ${belum.length} Belum · ${batal.length} Batal`;
  document.getElementById("repTotalItems").textContent = `${totalItems} pcs`;
  document.getElementById("repTotalDisc").textContent = rupiah(totalDisc);

  document.getElementById("repPeriodLabel").textContent =
    from || to ? `Periode ${from ? fmtDate(from) : "awal"} s/d ${to ? fmtDate(to) : "sekarang"}` : "Menampilkan seluruh periode";

  const tbody = document.getElementById("repTableBody");
  if (list.length === 0) {
    tbody.innerHTML = `<tr><td colspan="11" class="empty-td">Tidak ada transaksi pada periode/filter ini.</td></tr>`;
    return;
  }

  tbody.innerHTML = list
    .map((t) => {
      const qty = (t.items || []).reduce((s, i) => s + Number(i.qty || 0), 0);
      const txLaba = calcTxProfit(t);
      return `
        <tr>
          <td class="mono"><strong>${esc(t.id)}</strong></td>
          <td class="mono">${fmtDate(t.date)}</td>
          <td>${esc(t.customerName)}</td>
          <td>${esc(t.cashierName || "-")}</td>
          <td>${qty} pcs</td>
          <td>${esc(t.payment)}</td>
          <td class="num text-maroon">${t.discount > 0 ? `-${rupiah(t.discount)}` : "-"}</td>
          <td class="num"><strong>${rupiah(t.total)}</strong></td>
          <td class="num ${t.status === "Lunas" ? (txLaba >= 0 ? "text-green" : "text-maroon") : "text-muted"}">${t.status === "Lunas" ? rupiah(txLaba) : "-"}</td>
          <td>${getStatusBadge(t.status)}</td>
          <td class="num no-print"><button type="button" class="btn btn-outline btn-xs" data-tx-detail="${esc(t.id)}">Detail</button></td>
        </tr>`;
    })
    .join("");
}

function exportReportCsv() {
  const list = getFilteredReportTxs();
  if (list.length === 0) {
    showNotif("Tidak ada data untuk diexport.");
    return;
  }

  const headers = ["ID Transaksi", "Tanggal", "Pelanggan", "Kasir", "Total Produk", "Pembayaran", "Subtotal", "Diskon", "Total Harga", "Estimasi Laba", "Status", "Catatan"];
  const rows = list.map((t) => {
    const qty = (t.items || []).reduce((s, i) => s + Number(i.qty || 0), 0);
    return [
      t.id,
      t.date,
      t.customerName,
      t.cashierName || "-",
      qty,
      t.payment,
      t.subtotal,
      t.discount,
      t.total,
      t.status === "Lunas" ? calcTxProfit(t) : 0,
      t.status,
      t.status === "Dibatalkan" ? `Batal: ${t.cancelReason}` : t.note || "",
    ];
  });

  const csvCell = (val) => `"${String(val ?? "").replace(/"/g, '""')}"`;
  const csv = [headers.map(csvCell).join(","), ...rows.map((r) => r.map(csvCell).join(","))].join("\n");

  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `laporan-penjualan-fivemart-${todayISO()}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  showNotif("Laporan penjualan berhasil diexport ke CSV.");
}

// =====================================================
// 18. RENDER GLOBAL
// =====================================================
function renderAll() {
  renderDashboard();
  renderProducts();
  renderTransactions();
  renderCustomers();
  renderMembership();
  renderPromos();
  renderReport();
  renderKasirKatalog();
  renderKasirMember();
  renderKasirPromo();
  renderManagerAlerts(false);

  if (!document.getElementById("appView").classList.contains("hidden")) {
    renderCharts();
  }
}

// =====================================================
// 19. INISIALISASI EVENT LISTENER (DOMContentLoaded)
// =====================================================
document.addEventListener("DOMContentLoaded", () => {
  loadState();
  applyTheme(state.theme || "dark");

  // Tanggal & Jam Sidebar
  document.getElementById("todayLabel").textContent = todayReadable();
  document.getElementById("promoStart").value = todayISO();
  document.getElementById("promoEnd").value = offsetISO(30);

  const updateClock = () => {
    const el = document.getElementById("sidebarClock");
    if (el) el.textContent = nowTimeStr();
  };
  updateClock();
  setInterval(updateClock, 15000);

  // ---------------- TEMA ----------------
  document.querySelectorAll("[data-theme-toggle]").forEach((btn) => {
    btn.addEventListener("click", () => applyTheme(state.theme === "dark" ? "light" : "dark"));
  });

  // ---------------- LOGIN & LOGOUT ----------------
  document.querySelectorAll("[data-select-role]").forEach((btn) => {
    btn.addEventListener("click", () => selectLoginRole(btn.dataset.selectRole));
  });
  document.getElementById("loginUser").addEventListener("input", () => {
    userEditedLoginName = true;
  });

  document.getElementById("loginForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const role = document.getElementById("loginRole").value;
    const username = document.getElementById("loginUser").value.trim();

    applyRoleUI(role, username);
    document.getElementById("loginView").classList.add("hidden");
    document.getElementById("appView").classList.remove("hidden");
    switchPage(ROLE_CONFIG[currentRole].defaultPage);
    renderAll();

    showNotif(`Selamat datang, ${currentUser} (${ROLE_CONFIG[currentRole].label}).`);
    // Pop-up otomatis pengingat stok di POV Manager jika ada laporan tertunda
    if (currentRole === "manager") {
      renderManagerAlerts(true);
    }
  });

  document.getElementById("btnLogout").addEventListener("click", () => {
    closeAllModals();
    document.getElementById("appView").classList.add("hidden");
    document.getElementById("loginView").classList.remove("hidden");
    userEditedLoginName = false;
    selectLoginRole(currentRole);
    document.getElementById("loginPass").value = "123456";
  });

  // ---------------- SIDEBAR & NAVIGASI ----------------
  const sidebar = document.getElementById("sidebar");
  const backdrop = document.getElementById("sidebarBackdrop");
  const toggleSidebar = (open) => {
    sidebar.classList.toggle("open", open);
    backdrop.classList.toggle("show", open);
  };
  document.getElementById("btnOpenSidebar").addEventListener("click", () => toggleSidebar(true));
  document.getElementById("btnCloseSidebar").addEventListener("click", () => toggleSidebar(false));
  backdrop.addEventListener("click", () => toggleSidebar(false));

  document.querySelectorAll(".nav-item[data-page]").forEach((btn) => {
    btn.addEventListener("click", () => switchPage(btn.dataset.page));
  });
  document.querySelectorAll("[data-goto]").forEach((btn) => {
    btn.addEventListener("click", () => switchPage(btn.dataset.goto));
  });

  // ---------------- SHORTCUT KEYBOARD ('/' CARI & ESC TUTUP MODAL) ----------------
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeAllModals();
      return;
    }
    if (e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const tag = (document.activeElement && document.activeElement.tagName || "").toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select") return;
      const map = {
        produk: "prodSearch",
        transaksi: "txSearch",
        pelanggan: "custSearch",
        "kasir-katalog": "kasirKatSearch",
        "kasir-member": "kasirMemSearch",
      };
      const targetId = map[currentPage];
      if (targetId) {
        const el = document.getElementById(targetId);
        if (el) {
          e.preventDefault();
          el.focus();
        }
      }
    }
  });

  // ---------------- TOPBAR: BACKUP, RESTORE, RESET & ALERT ----------------
  document.getElementById("btnBackupJson").addEventListener("click", exportBackupJson);
  document.getElementById("btnRestoreJson").addEventListener("click", () => {
    const inp = document.getElementById("restoreJsonInput");
    inp.value = "";
    inp.click();
  });
  document.getElementById("restoreJsonInput").addEventListener("change", (e) => {
    if (e.target.files && e.target.files[0]) handleRestoreFile(e.target.files[0]);
  });

  document.getElementById("btnResetAll").addEventListener("click", () => {
    openConfirm(
      "Reset Semua Data Toko?",
      "Semua produk, transaksi, pelanggan, member, promo, reward, dan pengingat stok akan dihapus bersih hingga kosong. Tindakan ini tidak bisa dibatalkan (kecuali Anda sudah Backup JSON).",
      resetAllData
    );
  });

  document.getElementById("btnManagerAlerts").addEventListener("click", () => {
    renderManagerAlerts(false);
    openModal("managerAlertModal");
  });

  // ---------------- TUTUP MODAL & KONFIRMASI ----------------
  document.querySelectorAll("[data-close-modal]").forEach((btn) => {
    btn.addEventListener("click", () => closeModal(btn.dataset.closeModal));
  });
  document.querySelectorAll(".modal-overlay").forEach((overlay) => {
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) overlay.classList.add("hidden");
    });
  });

  document.getElementById("btnConfirmOk").addEventListener("click", () => {
    const fn = pendingConfirmFn;
    pendingConfirmFn = null;
    closeModal("confirmModal");
    if (typeof fn === "function") fn();
  });

  // ---------------- DASHBOARD SHORTCUTS ----------------
  document.getElementById("btnQuickAddProd").addEventListener("click", () => {
    switchPage("produk");
    openProductModal();
  });
  document.getElementById("dashRecentTxBody").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-tx-detail]");
    if (btn) openTxDetail(btn.dataset.txDetail);
  });

  // ---------------- PENGINGAT STOK (KASIR & MANAGER) ----------------
  document.getElementById("btnKasirAlertFromTx").addEventListener("click", () => openKasirAlertModal());
  document.getElementById("btnKasirAlertFromKat").addEventListener("click", () => openKasirAlertModal());
  document.getElementById("alertProdSelect").addEventListener("change", updateKasirAlertStockInfo);

  document.getElementById("formKasirAlert").addEventListener("submit", (e) => {
    e.preventDefault();
    const pid = document.getElementById("alertProdSelect").value;
    const note = document.getElementById("alertNoteInput").value.trim();
    const prod = state.products.find((p) => p.id === pid);
    if (!prod) return;

    state.stockAlerts.unshift({
      id: generateNextAlertId(),
      productId: prod.id,
      productName: prod.name,
      stockAtReport: prod.stock,
      reportedBy: currentUser,
      date: todayISO(),
      time: nowTimeStr(),
      note: note || `Sisa stok ${prod.stock} pcs, mohon segera direstock.`,
      status: "pending",
    });

    saveState();
    renderAll();
    closeModal("kasirAlertModal");
    showNotif(`Pengingat stok "${prod.name}" telah dikirim ke Manager.`);
  });

  document.getElementById("managerAlertList").addEventListener("click", (e) => {
    const restockBtn = e.target.closest("[data-alert-restock]");
    if (restockBtn) {
      const aid = restockBtn.dataset.alertRestock;
      const alertObj = state.stockAlerts.find((a) => a.id === aid);
      if (!alertObj) return;
      const qtyInput = document.querySelector(`[data-restock-qty="${aid}"]`);
      const expInput = document.querySelector(`[data-restock-exp="${aid}"]`);
      const addQty = Math.max(1, Number(qtyInput ? qtyInput.value : 0) || 1);
      const newExp = expInput ? expInput.value : "";
      const prod = state.products.find((p) => p.id === alertObj.productId);

      if (prod) {
        prod.stock += addQty;
        if (newExp) prod.expiryDate = newExp;
      }
      alertObj.status = "resolved";
      saveState();
      renderAll();
      renderManagerAlerts(false);
      showNotif(`Stok "${alertObj.productName}" ditambah +${addQty} pcs${newExp ? ` (Exp ${fmtDate(newExp)})` : ""} & laporan selesai.`);
      return;
    }

    const editBtn = e.target.closest("[data-alert-edit-prod]");
    if (editBtn) {
      closeModal("managerAlertModal");
      switchPage("produk");
      openProductModal(editBtn.dataset.alertEditProd);
      return;
    }

    const resBtn = e.target.closest("[data-alert-resolve]");
    if (resBtn) {
      const alertObj = state.stockAlerts.find((a) => a.id === resBtn.dataset.alertResolve);
      if (alertObj) {
        alertObj.status = "resolved";
        saveState();
        renderAll();
        renderManagerAlerts(false);
        showNotif(`Pengingat untuk "${alertObj.productName}" ditandai selesai.`);
      }
    }
  });

  document.getElementById("btnResolveAllAlerts").addEventListener("click", () => {
    state.stockAlerts.forEach((a) => {
      if (a.status === "pending") a.status = "resolved";
    });
    saveState();
    renderAll();
    renderManagerAlerts(false);
    showNotif("Semua pengingat stok ditandai selesai.");
  });

  // ---------------- MANAJEMEN PRODUK ----------------
  document.getElementById("btnOpenAddProduct").addEventListener("click", () => openProductModal());
  document.getElementById("prodSearch").addEventListener("input", renderProducts);
  document.getElementById("prodFilterCat").addEventListener("change", renderProducts);
  document.getElementById("prodFilterStatus").addEventListener("change", renderProducts);
  document.getElementById("prodFilterExpiry").addEventListener("change", renderProducts);
  document.getElementById("prodCost").addEventListener("input", updateProdMarginHint);
  document.getElementById("prodPrice").addEventListener("input", updateProdMarginHint);

  document.getElementById("formProduct").addEventListener("submit", (e) => {
    e.preventDefault();
    const editId = document.getElementById("prodEditMode").value;
    const id = document.getElementById("prodId").value.trim().toUpperCase();
    const name = document.getElementById("prodName").value.trim();
    const category = document.getElementById("prodCategory").value;
    const cost = Math.max(0, Number(document.getElementById("prodCost").value) || 0);
    const price = Math.max(0, Number(document.getElementById("prodPrice").value) || 0);
    const stock = Math.max(0, Number(document.getElementById("prodStock").value) || 0);
    const expiryDate = document.getElementById("prodExpiry").value || "";
    const desc = document.getElementById("prodDesc").value.trim();
    const status = document.getElementById("prodStatus").value;

    if (!id || !name) return;

    if (editId) {
      const p = state.products.find((x) => x.id === editId);
      if (p) Object.assign(p, { name, category, cost, price, stock, expiryDate, desc, status });
      showNotif(`Produk "${name}" berhasil diperbarui.`);
    } else {
      if (state.products.some((x) => x.id === id)) {
        showNotif(`ID Produk "${id}" sudah digunakan.`);
        return;
      }
      state.products.push({ id, name, category, cost, price, stock, expiryDate, desc, status });
      showNotif(`Produk "${name}" berhasil ditambahkan.`);
    }

    saveState();
    renderAll();
    closeModal("productModal");
  });

  document.getElementById("prodTableBody").addEventListener("click", (e) => {
    const det = e.target.closest("[data-prod-detail]");
    if (det) {
      openProductDetail(det.dataset.prodDetail);
      return;
    }
    const ed = e.target.closest("[data-prod-edit]");
    if (ed) {
      openProductModal(ed.dataset.prodEdit);
      return;
    }
    const del = e.target.closest("[data-prod-del]");
    if (del) {
      const p = state.products.find((x) => x.id === del.dataset.prodDel);
      if (!p) return;
      openConfirm("Hapus Produk?", `Hapus produk "${p.name}" (${p.id}) dari daftar?`, () => {
        state.products = state.products.filter((x) => x.id !== p.id);
        saveState();
        renderAll();
        showNotif(`Produk "${p.name}" telah dihapus.`);
      });
    }
  });

  document.getElementById("btnDetailToEditProd").addEventListener("click", () => {
    if (!currentDetailProdId) return;
    closeModal("productDetailModal");
    openProductModal(currentDetailProdId);
  });

  // ---------------- TRANSAKSI PENJUALAN ----------------
  document.getElementById("btnOpenAddTx").addEventListener("click", () => openTxModal());
  ["txSearch", "txDateFrom", "txDateTo", "txFilterStatus", "txFilterPay"].forEach((id) => {
    const ev = id === "txSearch" ? "input" : "change";
    document.getElementById(id).addEventListener(ev, renderTransactions);
  });
  document.getElementById("btnResetTxFilter").addEventListener("click", () => {
    document.getElementById("txSearch").value = "";
    document.getElementById("txDateFrom").value = "";
    document.getElementById("txDateTo").value = "";
    document.getElementById("txFilterStatus").value = "all";
    document.getElementById("txFilterPay").value = "all";
    renderTransactions();
  });

  document.getElementById("btnTxAddItem").addEventListener("click", () => {
    const pid = document.getElementById("txAddProduct").value;
    const qty = Math.max(1, Number(document.getElementById("txAddQty").value) || 1);
    const prod = state.products.find((p) => p.id === pid);
    if (!prod) return;

    // Blokir penjualan barang kadaluarsa
    if (getExpiryInfo(prod.expiryDate).state === "expired") {
      showNotif(`"${prod.name}" sudah melewati tanggal kadaluarsa (${fmtDate(prod.expiryDate)}) dan tidak dapat dijual.`);
      return;
    }

    const editId = document.getElementById("txEditId").value;
    const availStock = getAvailableStockForDraft(prod.id, editId);
    const existing = txDraftItems.find((i) => i.productId === prod.id);
    const nextQty = (existing ? existing.qty : 0) + qty;

    if (nextQty > availStock) {
      showNotif(`Stok "${prod.name}" tidak mencukupi (tersedia ${availStock} pcs).`);
      return;
    }

    if (existing) {
      existing.qty = nextQty;
    } else {
      txDraftItems.push({
        productId: prod.id,
        name: prod.name,
        category: prod.category,
        cost: Number(prod.cost || 0),
        price: Number(prod.price || 0),
        qty,
      });
    }
    document.getElementById("txAddQty").value = 1;
    renderTxCart();
  });

  document.getElementById("txCartBox").addEventListener("click", (e) => {
    const editId = document.getElementById("txEditId").value;
    const dec = e.target.closest("[data-cart-dec]");
    if (dec) {
      const idx = Number(dec.dataset.cartDec);
      if (txDraftItems[idx].qty > 1) txDraftItems[idx].qty -= 1;
      else txDraftItems.splice(idx, 1);
      renderTxCart();
      return;
    }
    const inc = e.target.closest("[data-cart-inc]");
    if (inc) {
      const idx = Number(inc.dataset.cartInc);
      const item = txDraftItems[idx];
      const avail = getAvailableStockForDraft(item.productId, editId);
      if (item.qty + 1 > avail) {
        showNotif(`Stok maksimal ${avail} pcs.`);
        return;
      }
      item.qty += 1;
      renderTxCart();
      return;
    }
    const rem = e.target.closest("[data-cart-rem]");
    if (rem) {
      txDraftItems.splice(Number(rem.dataset.cartRem), 1);
      renderTxCart();
    }
  });

  ["txPromo", "txPayment", "txStatus", "txCashReceived"].forEach((id) => {
    const ev = id === "txCashReceived" ? "input" : "change";
    document.getElementById(id).addEventListener(ev, updateTxCashUI);
  });

  document.querySelectorAll("[data-cash-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const preset = btn.dataset.cashPreset;
      const { total } = calculateTxTotals();
      document.getElementById("txCashReceived").value = preset === "exact" ? total : Number(preset);
      updateTxCashUI();
    });
  });

  document.getElementById("formTx").addEventListener("submit", (e) => {
    e.preventDefault();
    if (txDraftItems.length === 0) {
      showNotif("Tambahkan minimal 1 barang ke keranjang terlebih dahulu.");
      return;
    }

    const editId = document.getElementById("txEditId").value;
    const date = document.getElementById("txDate").value || todayISO();
    const custId = document.getElementById("txCustomer").value;
    const cust = state.customers.find((c) => c.id === custId);
    const customerName = cust ? cust.name : "Pelanggan Umum";
    const payment = document.getElementById("txPayment").value;
    const status = document.getElementById("txStatus").value;
    const note = document.getElementById("txNote").value.trim();

    const { subtotal, discount, total, promoCode } = calculateTxTotals();

    // Validasi uang tunai jika pembayaran Tunai & Lunas
    let cashReceived = status === "Lunas" ? total : 0;
    let change = 0;
    if (payment === "Tunai" && status === "Lunas") {
      const rawPaid = document.getElementById("txCashReceived").value;
      cashReceived = rawPaid === "" ? total : Math.max(0, Number(rawPaid) || 0);
      if (cashReceived < total) {
        showNotif(`Uang tunai kurang ${rupiah(total - cashReceived)}.`);
        return;
      }
      change = cashReceived - total;
    }

    if (editId && txEditMode === "limited") {
      // Edit terbatas untuk transaksi Lunas
      const tx = state.transactions.find((t) => t.id === editId);
      if (tx) {
        tx.payment = payment;
        tx.note = note;
        tx.cashReceived = payment === "Tunai" ? cashReceived : tx.total;
        tx.change = payment === "Tunai" ? change : 0;
      }
      saveState();
      renderAll();
      closeModal("txModal");
      showNotif(`Transaksi ${editId} berhasil diperbarui.`);
      return;
    }

    if (editId && txEditMode === "full") {
      // Edit penuh untuk transaksi Belum Lunas: kembalikan stok lama, lalu potong stok baru
      const oldTx = state.transactions.find((t) => t.id === editId);
      if (!oldTx) return;
      (oldTx.items || []).forEach((it) => {
        const p = state.products.find((x) => x.id === it.productId);
        if (p) p.stock += Number(it.qty || 0);
      });

      txDraftItems.forEach((it) => {
        const p = state.products.find((x) => x.id === it.productId);
        if (p) p.stock = Math.max(0, p.stock - Number(it.qty || 0));
      });

      const pointsEarned = cust && cust.isMember && status === "Lunas" ? Math.floor(total / 10000) : 0;
      if (pointsEarned > 0 && cust) cust.points = (cust.points || 0) + pointsEarned;

      Object.assign(oldTx, {
        date,
        customerId: custId,
        customerName,
        items: txDraftItems.map((it) => ({ ...it })),
        subtotal,
        promoCode,
        discount,
        total,
        payment,
        cashReceived,
        change,
        status,
        pointsEarned,
        note,
      });

      saveState();
      renderAll();
      closeModal("txModal");
      showNotif(`Transaksi ${editId} berhasil diperbarui.`);
      return;
    }

    // Buat Transaksi Baru
    txDraftItems.forEach((it) => {
      const p = state.products.find((x) => x.id === it.productId);
      if (p) p.stock = Math.max(0, p.stock - Number(it.qty || 0));
    });

    const pointsEarned = cust && cust.isMember && status === "Lunas" ? Math.floor(total / 10000) : 0;
    if (pointsEarned > 0 && cust) cust.points = (cust.points || 0) + pointsEarned;

    const newTx = {
      id: generateNextTxId(),
      date,
      customerId: custId,
      customerName,
      cashierName: currentUser,
      items: txDraftItems.map((it) => ({ ...it })),
      subtotal,
      promoCode,
      discount,
      total,
      payment,
      cashReceived,
      change,
      status,
      pointsEarned,
      note,
      cancelReason: "",
    };

    state.transactions.unshift(newTx);
    saveState();
    renderAll();
    closeModal("txModal");
    showNotif(`Transaksi ${newTx.id} tersimpan${payment === "Tunai" && status === "Lunas" && change > 0 ? ` · Kembalian ${rupiah(change)}` : ""}.`);
  });

  // Aksi Tabel Transaksi & Tabel Laporan (Detail, Edit, Status, Batal)
  document.getElementById("txTableBody").addEventListener("click", (e) => {
    const det = e.target.closest("[data-tx-detail]");
    if (det) return openTxDetail(det.dataset.txDetail);
    const ed = e.target.closest("[data-tx-edit]");
    if (ed) return openTxModal(ed.dataset.txEdit);
    const st = e.target.closest("[data-tx-status]");
    if (st) return openChangeStatusModal(st.dataset.txStatus);
    const cn = e.target.closest("[data-tx-cancel]");
    if (cn) return openCancelTxModal(cn.dataset.txCancel);
  });

  document.getElementById("repTableBody").addEventListener("click", (e) => {
    const det = e.target.closest("[data-tx-detail]");
    if (det) openTxDetail(det.dataset.txDetail);
  });

  document.getElementById("btnPrintStruk").addEventListener("click", () => window.print());

  // Ubah Status Pembayaran
  document.getElementById("formChangeStatus").addEventListener("submit", (e) => {
    e.preventDefault();
    const id = document.getElementById("statusTxId").value;
    const nextStatus = document.getElementById("newTxStatus").value;
    const tx = state.transactions.find((t) => t.id === id);
    if (!tx || tx.status === "Dibatalkan" || tx.status === nextStatus) {
      closeModal("txStatusModal");
      return;
    }

    const cust = state.customers.find((c) => c.id === tx.customerId);
    if (nextStatus === "Lunas" && tx.status === "Belum Lunas") {
      const pts = cust && cust.isMember ? Math.floor(Number(tx.total || 0) / 10000) : 0;
      tx.pointsEarned = pts;
      if (pts > 0 && cust) cust.points = (cust.points || 0) + pts;
      if (!tx.cashReceived) tx.cashReceived = tx.total;
    } else if (nextStatus === "Belum Lunas" && tx.status === "Lunas") {
      if (cust && tx.pointsEarned > 0) {
        cust.points = Math.max(0, (cust.points || 0) - tx.pointsEarned);
      }
      tx.pointsEarned = 0;
    }

    tx.status = nextStatus;
    saveState();
    renderAll();
    closeModal("txStatusModal");
    showNotif(`Status transaksi ${tx.id} diubah menjadi ${nextStatus}.`);
  });

  // Batalkan Transaksi (Wajib Alasan & Kembalikan Stok)
  document.getElementById("formCancelTx").addEventListener("submit", (e) => {
    e.preventDefault();
    const id = document.getElementById("cancelTxId").value;
    const reason = document.getElementById("cancelReason").value.trim();
    const tx = state.transactions.find((t) => t.id === id);
    if (!tx || tx.status === "Dibatalkan" || !reason) return;

    // Kembalikan stok seluruh item
    (tx.items || []).forEach((it) => {
      const p = state.products.find((x) => x.id === it.productId);
      if (p) p.stock += Number(it.qty || 0);
    });

    // Tarik kembali poin jika sebelumnya Lunas
    if (tx.status === "Lunas" && tx.pointsEarned > 0) {
      const cust = state.customers.find((c) => c.id === tx.customerId);
      if (cust) cust.points = Math.max(0, (cust.points || 0) - tx.pointsEarned);
      tx.pointsEarned = 0;
    }

    tx.status = "Dibatalkan";
    tx.cancelReason = reason;
    saveState();
    renderAll();
    closeModal("txCancelModal");
    showNotif(`Transaksi ${tx.id} dibatalkan dan stok barang dikembalikan.`);
  });

  // ---------------- PELANGGAN (MANAGER) ----------------
  document.getElementById("custSearch").addEventListener("input", renderCustomers);
  document.getElementById("custFilterType").addEventListener("change", renderCustomers);
  document.getElementById("btnCancelCustEdit").addEventListener("click", cancelCustomerEdit);

  document.getElementById("formCustomer").addEventListener("submit", (e) => {
    e.preventDefault();
    const editId = document.getElementById("custEditId").value;
    const name = document.getElementById("custName").value.trim();
    const phone = document.getElementById("custPhone").value.trim();
    const isMember = document.getElementById("custIsMember").value === "true";
    const email = document.getElementById("custEmail").value.trim();
    const address = document.getElementById("custAddress").value.trim();

    if (!name || !phone) return;

    if (editId) {
      const c = state.customers.find((x) => x.id === editId);
      if (c) Object.assign(c, { name, phone, isMember, email, address });
      showNotif(`Data pelanggan "${name}" diperbarui.`);
    } else {
      state.customers.push({
        id: generateNextCustId(),
        name,
        phone,
        email,
        address,
        isMember,
        points: 0,
        baseSpend: 0,
      });
      showNotif(`Pelanggan "${name}" berhasil ditambahkan.`);
    }

    cancelCustomerEdit();
    saveState();
    renderAll();
  });

  document.getElementById("custTableBody").addEventListener("click", (e) => {
    const ed = e.target.closest("[data-cust-edit]");
    if (ed) return startCustomerEdit(ed.dataset.custEdit);

    const del = e.target.closest("[data-cust-del]");
    if (del) {
      const c = state.customers.find((x) => x.id === del.dataset.custDel);
      if (!c) return;
      openConfirm("Hapus Pelanggan?", `Hapus pelanggan "${c.name}" (${c.id}) dari daftar?`, () => {
        state.customers = state.customers.filter((x) => x.id !== c.id);
        if (document.getElementById("custEditId").value === c.id) cancelCustomerEdit();
        saveState();
        renderAll();
        showNotif(`Pelanggan "${c.name}" dihapus.`);
      });
    }
  });

  // ---------------- MEMBERSHIP & REWARD (MANAGER) ----------------
  document.getElementById("redeemMember").addEventListener("change", () =>
    updateRedeemPreview("redeemMember", "redeemReward", "redeemCustPts", "redeemReqPts", "redeemRemainPts")
  );
  document.getElementById("redeemReward").addEventListener("change", () =>
    updateRedeemPreview("redeemMember", "redeemReward", "redeemCustPts", "redeemReqPts", "redeemRemainPts")
  );
  document.getElementById("formRedeem").addEventListener("submit", (e) => {
    e.preventDefault();
    processRedeem(document.getElementById("redeemMember").value, document.getElementById("redeemReward").value);
  });

  document.getElementById("formAddReward").addEventListener("submit", (e) => {
    e.preventDefault();
    const name = document.getElementById("rewName").value.trim();
    const points = Math.max(10, Number(document.getElementById("rewPoints").value) || 10);
    const desc = document.getElementById("rewDesc").value.trim();
    const stock = Math.max(1, Number(document.getElementById("rewStock").value) || 1);
    if (!name) return;

    state.rewards.push({ id: generateNextRewardId(), name, points, desc, stock });
    e.target.reset();
    document.getElementById("rewStock").value = 20;
    saveState();
    renderAll();
    showNotif(`Reward "${name}" ditambahkan ke katalog.`);
  });

  document.getElementById("rewardCatalogBody").addEventListener("click", (e) => {
    const del = e.target.closest("[data-rew-del]");
    if (!del) return;
    const r = state.rewards.find((x) => x.id === del.dataset.rewDel);
    if (!r) return;
    openConfirm("Hapus Reward?", `Hapus reward "${r.name}" dari katalog?`, () => {
      state.rewards = state.rewards.filter((x) => x.id !== r.id);
      saveState();
      renderAll();
      showNotif(`Reward "${r.name}" dihapus.`);
    });
  });

  // ---------------- PROMOSI & DISKON (MANAGER) ----------------
  document.getElementById("formPromo").addEventListener("submit", (e) => {
    e.preventDefault();
    const name = document.getElementById("promoName").value.trim();
    const code = document.getElementById("promoCode").value.trim().toUpperCase().replace(/\s+/g, "");
    const type = document.getElementById("promoType").value;
    const value = Math.max(1, Number(document.getElementById("promoValue").value) || 1);
    const minSpend = Math.max(0, Number(document.getElementById("promoMinSpend").value) || 0);
    const start = document.getElementById("promoStart").value;
    const end = document.getElementById("promoEnd").value;

    if (!name || !code) return;
    if (state.promos.some((p) => p.code === code)) {
      showNotif(`Kode promo "${code}" sudah terdaftar.`);
      return;
    }
    if (type === "Persen" && value > 100) {
      showNotif("Diskon persen tidak boleh lebih dari 100%.");
      return;
    }
    if (start && end && end < start) {
      showNotif("Tanggal berakhir tidak boleh sebelum tanggal mulai.");
      return;
    }

    state.promos.push({ id: generateNextPromoId(), code, name, type, value, minSpend, start, end, active: true });
    e.target.reset();
    document.getElementById("promoMinSpend").value = 30000;
    document.getElementById("promoStart").value = todayISO();
    document.getElementById("promoEnd").value = offsetISO(30);
    saveState();
    renderAll();
    showNotif(`Promo "${code}" berhasil disimpan.`);
  });

  document.getElementById("promoTableBody").addEventListener("click", (e) => {
    const tog = e.target.closest("[data-promo-toggle]");
    if (tog) {
      const p = state.promos.find((x) => x.id === tog.dataset.promoToggle);
      if (p) {
        p.active = !p.active;
        saveState();
        renderAll();
        showNotif(`Promo "${p.code}" ${p.active ? "diaktifkan" : "dinonaktifkan"}.`);
      }
      return;
    }
    const del = e.target.closest("[data-promo-del]");
    if (del) {
      const p = state.promos.find((x) => x.id === del.dataset.promoDel);
      if (!p) return;
      openConfirm("Hapus Promo?", `Hapus kode promo "${p.code}" (${p.name})?`, () => {
        state.promos = state.promos.filter((x) => x.id !== p.id);
        saveState();
        renderAll();
        showNotif(`Promo "${p.code}" dihapus.`);
      });
    }
  });

  // ---------------- ANALISIS & LAPORAN ----------------
  document.querySelectorAll("[data-al-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tab = btn.dataset.alTab;
      document.querySelectorAll("[data-al-tab]").forEach((b) => {
        b.classList.toggle("active", b.dataset.alTab === tab);
      });
      document.getElementById("alTabAnalisis").classList.toggle("hidden", tab !== "analisis");
      document.getElementById("alTabLaporan").classList.toggle("hidden", tab !== "laporan");
      if (tab === "analisis") {
        setTimeout(renderCharts, 30);
      } else {
        renderReport();
      }
    });
  });

  ["repDateFrom", "repDateTo", "repStatus"].forEach((id) => {
    document.getElementById(id).addEventListener("change", renderReport);
  });
  document.getElementById("btnExportCsv").addEventListener("click", exportReportCsv);
  document.getElementById("btnPrintReport").addEventListener("click", () => window.print());

  // ---------------- KASIR: KATALOG & STOK ----------------
  document.getElementById("kasirKatSearch").addEventListener("input", renderKasirKatalog);
  document.getElementById("kasirKatCat").addEventListener("change", renderKasirKatalog);

  document.getElementById("kasirKatBody").addEventListener("click", (e) => {
    const det = e.target.closest("[data-kasir-prod-detail]");
    if (det) return openProductDetail(det.dataset.kasirProdDetail);

    const al = e.target.closest("[data-kasir-alert]");
    if (al) return openKasirAlertModal(al.dataset.kasirAlert);

    const sell = e.target.closest("[data-kasir-quick-sell]");
    if (sell) {
      const pid = sell.dataset.kasirQuickSell;
      switchPage("transaksi");
      openTxModal(null, pid);
    }
  });

  // ---------------- KASIR: MEMBER & TUKAR POIN ----------------
  document.getElementById("kasirMemSearch").addEventListener("input", renderKasirMember);

  document.getElementById("formKasirQuickCust").addEventListener("submit", (e) => {
    e.preventDefault();
    const name = document.getElementById("kqName").value.trim();
    const phone = document.getElementById("kqPhone").value.trim();
    const isMember = document.getElementById("kqIsMember").value === "true";
    if (!name || !phone) return;

    state.customers.push({
      id: generateNextCustId(),
      name,
      phone,
      email: "",
      address: "",
      isMember,
      points: 0,
      baseSpend: 0,
    });
    e.target.reset();
    document.getElementById("kqIsMember").value = "true";
    saveState();
    renderAll();
    showNotif(`Pelanggan "${name}" berhasil didaftarkan${isMember ? " sebagai Member" : ""}.`);
  });

  document.getElementById("krMember").addEventListener("change", () =>
    updateRedeemPreview("krMember", "krReward", "krCustPts", "krReqPts", "krRemainPts")
  );
  document.getElementById("krReward").addEventListener("change", () =>
    updateRedeemPreview("krMember", "krReward", "krCustPts", "krReqPts", "krRemainPts")
  );
  document.getElementById("formKasirRedeem").addEventListener("submit", (e) => {
    e.preventDefault();
    processRedeem(document.getElementById("krMember").value, document.getElementById("krReward").value);
  });

  // Inisialisasi tampilan awal
  selectLoginRole("manager");
  renderAll();
});