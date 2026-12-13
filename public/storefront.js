let catalogContract;
let storeRevision = null;
let sharedCatalog = null;
let storeBusy = false;
let storeDraftBaseline = "";
let hasImportedStore = false;
let storeNeedsReload = false;
let managerInvite = "";

const emptyCatalog = {
  categories: [], products: [], promotions: [],
  shopSettings: { ...appState.shopSettings, isStoreOpen: false },
};

function escapeStoreHtml(value) {
  const entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return String(value ?? "").replace(/[&<>"']/g, character => entities[character]);
}

function storeImageSrc(value) {
  return escapeStoreHtml(catalogContract?.safeStoreImage(value) || "");
}

function setSharedStoreStatus(message, tone = "light text-dark") {
  const badge = document.getElementById("sharedStoreStatus");
  badge.className = `badge bg-${tone}`;
  badge.textContent = message;
}

function storeDraftChanged() {
  return Boolean(catalogContract && appState.adminSession.isLoggedIn &&
    (hasImportedStore || JSON.stringify(catalogContract.storeSnapshot(appState)) !== storeDraftBaseline));
}

function updateStoreManagerControls() {
  const isManager = appState.adminSession.isLoggedIn;
  const dirty = storeDraftChanged();
  document.getElementById("storeImportButton").disabled = !isManager || !catalogContract || !legacyStore || storeBusy || storeRevision !== 0 || storeNeedsReload;
  document.getElementById("storePublishButton").disabled = !isManager || storeBusy || storeNeedsReload || storeRevision === null || !dirty;
  document.getElementById("storeReloadButton").disabled = !isManager || storeBusy;
  document.getElementById("storeManagerNotice").textContent = storeNeedsReload
    ? "มีการเผยแพร่จากอุปกรณ์อื่นแล้ว โหลดฉบับล่าสุดก่อนแก้ไขอีกครั้ง"
    : storeRevision === null ? "ยังอ่านข้อมูลกลางไม่ได้ จึงยังเผยแพร่ไม่ได้"
    : dirty ? "มีการแก้ไขที่ยังไม่เผยแพร่ โปรดตรวจสอบก่อนกดเผยแพร่"
    : storeRevision === 0 ? (legacyStore ? "ยังไม่มีข้อมูลกลาง เริ่มจากข้อมูลเดิมบนอุปกรณ์นี้ได้" : "ไม่พบข้อมูลเดิมในเบราว์เซอร์นี้ ให้เปิดด้วยเบราว์เซอร์ที่ใช้จัดการร้านเดิม หรือเพิ่มรายการด้วยตนเอง")
    : `กำลังใช้ข้อมูลที่เผยแพร่แล้ว (ฉบับ ${storeRevision})`;
}

function applyStoreCatalog(catalog) {
  const source = structuredClone(catalog ?? emptyCatalog);
  appState.categories = source.categories;
  appState.products = source.products;
  appState.promotions = source.promotions;
  Object.assign(appState.shopSettings, source.shopSettings);
  if (!appState.categories.some(category => category.name === appState.selectedCategory)) appState.selectedCategory = "ALL";
  if (catalogContract) storeDraftBaseline = JSON.stringify(catalogContract.storeSnapshot(appState));
}

function renderSharedStore() {
  renderCategoryChips();
  renderProducts();
  renderPromotionsBanner();
  renderOrderRoundsRealtime(new Date());
  updateAlcoholStatusDisplay();
  renderSelfContainedMapCanvas();
  updateAdminAuthUI();
  updateStoreManagerControls();
}

async function refreshStoreCatalog({ discardDraft = false } = {}) {
  if (!catalogContract || storeBusy || (!discardDraft && storeDraftChanged())) return false;
  storeBusy = true;
  updateStoreManagerControls();
  try {
    const headers = storeRevision === null || discardDraft ? {} : { "If-None-Match": `"store-${storeRevision}"` };
    const response = await fetch("/api/storefront", { cache: "no-store", headers, signal: AbortSignal.timeout(10_000) });
    if (response.status === 304) {
      setSharedStoreStatus(storeRevision ? "ข้อมูลหน้าร้านล่าสุด" : "ยังไม่มีข้อมูลหน้าร้านที่เผยแพร่", storeRevision ? "success" : "warning text-dark");
      return true;
    }
    if (!response.ok) throw new Error();
    const { revision, catalog } = await response.json();
    if (!Number.isInteger(revision) || revision < 0 || (revision === 0) !== (catalog === null)) throw new Error();
    if (!storeDraftChanged() || discardDraft) {
      if (revision !== storeRevision || discardDraft) {
        sharedCatalog = catalog === null ? null : catalogContract.validateCatalog(catalog);
        storeRevision = revision;
        hasImportedStore = false;
        storeNeedsReload = false;
        applyStoreCatalog(sharedCatalog);
        renderSharedStore();
      }
      setSharedStoreStatus(revision ? "ข้อมูลหน้าร้านล่าสุด" : "ยังไม่มีข้อมูลหน้าร้านที่เผยแพร่", revision ? "success" : "warning text-dark");
    }
    return true;
  } catch {
    setSharedStoreStatus(sharedCatalog ? "อัปเดตไม่ได้ · แสดงข้อมูลล่าสุดที่โหลดได้" : "ยังโหลดข้อมูลหน้าร้านไม่ได้", "warning text-dark");
    return false;
  } finally {
    storeBusy = false;
    updateStoreManagerControls();
  }
}

async function reloadStoreCatalog() {
  if (storeDraftChanged()) {
    const result = await Swal.fire({ title: "โหลดฉบับที่เผยแพร่?", text: "การแก้ไขที่ยังไม่เผยแพร่จะถูกยกเลิก", icon: "warning", showCancelButton: true, confirmButtonText: "โหลดข้อมูล", cancelButtonText: "กลับไปแก้ไข" });
    if (!result.isConfirmed) return;
  }
  if (!await refreshStoreCatalog({ discardDraft: true })) Swal.fire("ยังโหลดข้อมูลไม่ได้", "ข้อมูลที่แก้ไขไว้ยังอยู่บนหน้านี้", "warning");
}

function importExistingStore() {
  if (!appState.adminSession.isLoggedIn || !legacyStore || storeRevision !== 0 || storeBusy || storeNeedsReload) return;
  try {
    const current = catalogContract.validateCatalog(legacyStore);
    applyStoreCatalog(current);
    hasImportedStore = true;
    renderSharedStore();
    Swal.fire("โหลดข้อมูลเดิมแล้ว", "ตรวจสอบสินค้า ราคา และสถานะร้านก่อนกดเผยแพร่หน้าร้าน", "info");
  } catch {
    Swal.fire("ข้อมูลเดิมบางรายการไม่รองรับ", "ตรวจสอบข้อมูลสินค้าในระบบเดิม เช่น ราคาและรูปภาพ ก่อนนำเข้าอีกครั้ง", "warning");
  }
}

async function publishStoreCatalog() {
  if (storeBusy || storeNeedsReload || storeRevision === null || !storeDraftChanged()) return;
  storeBusy = true;
  updateStoreManagerControls();
  try {
    const confirmation = await Swal.fire({ title: "เผยแพร่ข้อมูลหน้าร้าน?", text: "ผู้เข้าชมทุกอุปกรณ์จะเห็นข้อมูลชุดนี้ ไม่รวมข้อมูลลูกค้า", icon: "question", showCancelButton: true, confirmButtonText: "เผยแพร่", cancelButtonText: "ยกเลิก" });
    if (!confirmation.isConfirmed || !appState.adminSession.isLoggedIn) return;
    const catalog = catalogContract.validateCatalog(appState);
    const response = await fetch("/api/storefront", {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ revision: storeRevision, catalog }),
    });
    if (response.status === 409) {
      storeNeedsReload = true;
      await Swal.fire("ยังไม่เผยแพร่", "มีข้อมูลฉบับใหม่จากอุปกรณ์อื่น กรุณาโหลดฉบับที่เผยแพร่ก่อนแก้ไขต่อ", "warning");
      return;
    }
    if ([401, 403].includes(response.status)) {
      await Swal.fire("ไม่มีสิทธิ์เผยแพร่หรือเซสชันหมดอายุ", "เข้าสู่ระบบผู้จัดการอีกครั้งเพื่อบันทึกข้อมูลที่กำลังแก้ไข", "warning");
      openAdminLoginModal();
      return;
    }
    if (response.status === 413) {
      await Swal.fire("ข้อมูลใหญ่เกินไป", "ลดขนาดรูปสินค้าก่อนเผยแพร่ใหม่", "warning");
      return;
    }
    if (!response.ok) throw new Error();
    const result = await response.json();
    storeRevision = result.revision;
    sharedCatalog = catalog;
    hasImportedStore = false;
    storeDraftBaseline = JSON.stringify(catalog);
    setSharedStoreStatus("ข้อมูลหน้าร้านล่าสุด", "success");
    await Swal.fire("เผยแพร่ข้อมูลหน้าร้านแล้ว", "อุปกรณ์ที่เปิดหน้าอยู่จะอัปเดตภายในประมาณ 15 วินาทีเมื่อออนไลน์", "success");
  } catch (error) {
    await Swal.fire("ยังเผยแพร่ไม่สำเร็จ", error instanceof TypeError ? "ตรวจสอบข้อมูลและรูปสินค้า หรือการเชื่อมต่อ แล้วลองอีกครั้ง" : "ข้อมูลที่แก้ไขยังอยู่บนหน้านี้ ลองเผยแพร่อีกครั้ง", "warning");
  } finally {
    storeBusy = false;
    updateStoreManagerControls();
  }
}

function openAdminLoginModal() {
  const email = document.getElementById("loginUsernameInput");
  const password = document.getElementById("loginPasswordInput");
  email.value = "";
  email.required = !managerInvite;
  document.getElementById("managerEmailField").hidden = Boolean(managerInvite);
  password.value = "";
  password.autocomplete = managerInvite ? "new-password" : "current-password";
  document.getElementById("managerLoginButton").textContent = managerInvite ? "ตั้งรหัสผ่านและรับคำเชิญ" : "เข้าสู่ระบบหลังร้าน";
  bootstrap.Modal.getOrCreateInstance(document.getElementById("adminLoginModal")).show();
}

function startManagerSession() {
  appState.adminSession = { isLoggedIn: true, loginTime: Date.now(), lastActivity: Date.now() };
  updateAdminAuthUI();
  updateStoreManagerControls();
}

async function performAdminLogin() {
  const button = document.getElementById("managerLoginButton");
  const password = document.getElementById("loginPasswordInput");
  const email = document.getElementById("loginUsernameInput").value.trim();
  if (button.disabled) return;
  button.disabled = true;
  try {
    const response = await fetch("/api/store-manager", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password: password.value, invite: managerInvite }),
    });
    if (!response.ok) throw new Error();
    bootstrap.Modal.getInstance(document.getElementById("adminLoginModal")).hide();
    if (managerInvite) {
      managerInvite = "";
      await Swal.fire("รับคำเชิญแล้ว", "เข้าสู่ระบบด้วยอีเมลที่ได้รับคำเชิญเมื่อบัญชีได้รับสิทธิ์ผู้จัดการร้าน", "success");
      return;
    }
    startManagerSession();
    switchTab("tabAdmin");
  } catch {
    await Swal.fire("ดำเนินการไม่สำเร็จ", "ตรวจสอบอีเมล รหัสผ่าน และสิทธิ์ผู้จัดการร้าน หรือขอคำเชิญใหม่หากคำเชิญหมดอายุ", "warning");
  } finally {
    password.value = "";
    button.disabled = false;
  }
}

async function logoutAdmin() {
  if (!appState.adminSession.isLoggedIn) return;
  appState.adminSession = { isLoggedIn: false, loginTime: null, lastActivity: null };
  hasImportedStore = false;
  applyStoreCatalog(sharedCatalog);
  renderSharedStore();
  switchTab("tabStore");
  try {
    const response = await fetch("/api/store-manager", { method: "DELETE" });
    if (!response.ok) throw new Error();
  } catch {
    await Swal.fire("ยังยืนยันการออกจากระบบไม่ได้", "หากใช้อุปกรณ์ร่วมกัน ให้ล้างข้อมูลเว็บไซต์ในเบราว์เซอร์", "warning");
  }
}

async function startSharedStore() {
  applyStoreCatalog(null);
  try {
    catalogContract = await import("/catalog-contract.mjs");
    storeDraftBaseline = JSON.stringify(catalogContract.storeSnapshot(appState));
  } catch {
    setSharedStoreStatus("ยังโหลดข้อมูลหน้าร้านไม่ได้", "warning text-dark");
    return;
  }
  managerInvite = new URLSearchParams(location.hash.slice(1)).get("invite_token") || "";
  if (managerInvite) {
    history.replaceState(null, "", location.pathname + location.search);
    openAdminLoginModal();
  }
  void refreshStoreCatalog();
  setInterval(() => { if (!document.hidden) void refreshStoreCatalog(); }, 15_000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) void refreshStoreCatalog(); });
  for (const event of ["pointerdown", "keydown"]) {
    document.addEventListener(event, () => {
      if (appState.adminSession.isLoggedIn) appState.adminSession.lastActivity = Date.now();
    });
  }
  window.addEventListener("beforeunload", event => {
    if (storeDraftChanged()) event.preventDefault();
  });
  window.addEventListener("online", () => void refreshStoreCatalog());
  window.addEventListener("offline", () => setSharedStoreStatus(sharedCatalog ? "ออฟไลน์ · แสดงข้อมูลล่าสุดที่โหลดได้" : "ออฟไลน์ · ยังไม่มีข้อมูลหน้าร้าน", "warning text-dark"));
  if (!managerInvite) {
    try {
      const response = await fetch("/api/store-manager", { cache: "no-store" });
      if (response.ok && (await response.json()).manager) startManagerSession();
    } catch {
      return;
    }
  }
}
