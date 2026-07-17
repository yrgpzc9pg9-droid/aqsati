"use strict";

const STORAGE_KEY = "aqsati.data.v1";
const pageTitles = { dashboard: "أقساطي", customers: "العملاء", installments: "الأقساط", contracts: "العقود" };
const money = new Intl.NumberFormat("ar-SA", { style: "currency", currency: "SAR", maximumFractionDigits: 2 });
const shortDate = new Intl.DateTimeFormat("ar-SA", { day: "numeric", month: "long", year: "numeric" });
let data = loadData();
let installmentFilter = "all";
let activeContractId = null;
let deferredInstallPrompt = null;

const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const todayStart = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
const uuid = () => crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
const escapeHTML = value => String(value ?? "").replace(/[&<>'"]/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[char]);

function loadData() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (saved && Array.isArray(saved.customers) && Array.isArray(saved.contracts) && Array.isArray(saved.installments)) return saved;
  } catch (error) { console.error("Invalid local data", error); }
  return { version: 1, customers: [], contracts: [], installments: [] };
}

function saveData() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  renderAll();
}

function parseDate(value) {
  if (!value) return new Date(NaN);
  const [year, month, day] = String(value).slice(0, 10).split("-").map(Number);
  return new Date(year, month - 1, day);
}

function isoDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function addMonths(dateString, increment) {
  const origin = parseDate(dateString);
  const targetMonth = origin.getMonth() + increment;
  const lastDay = new Date(origin.getFullYear(), targetMonth + 1, 0).getDate();
  return isoDate(new Date(origin.getFullYear(), targetMonth, Math.min(origin.getDate(), lastDay)));
}

function statusOf(installment) {
  if (installment.status === "paid") return "paid";
  return parseDate(installment.dueDate) < todayStart() ? "overdue" : "upcoming";
}

function customerById(id) { return data.customers.find(item => item.id === id); }
function contractById(id) { return data.contracts.find(item => item.id === id); }
function contractInstallments(id) { return data.installments.filter(item => item.contractId === id).sort((a, b) => a.dueDate.localeCompare(b.dueDate)); }

function navigate(page) {
  $$(".page").forEach(element => element.classList.toggle("active", element.dataset.page === page));
  $$("[data-nav]").forEach(element => element.classList.toggle("active", element.dataset.nav === page));
  $("#page-title").textContent = pageTitles[page];
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function emptyState(icon, text) {
  return `<div class="empty-state"><span class="empty-icon">${icon}</span>${escapeHTML(text)}</div>`;
}

function metricCard(type, icon, value, label) {
  return `<article class="metric-card ${type}"><span class="metric-icon">${icon}</span><strong>${escapeHTML(value)}</strong><small>${escapeHTML(label)}</small></article>`;
}

function installmentRow(item, card = false) {
  const customer = customerById(item.customerId);
  const state = statusOf(item);
  const labels = { paid: "مدفوع", overdue: "متأخر", upcoming: "قادم" };
  const icons = { paid: "✓", overdue: "!", upcoming: "◷" };
  const row = `<div class="installment-row">
    <span class="status-icon ${state}">${icons[state]}</span>
    <div class="row-content"><strong>${escapeHTML(customer?.name || "عميل غير معروف")}</strong><span>القسط ${item.sequence} · ${shortDate.format(parseDate(item.dueDate))}</span></div>
    <div class="row-value"><strong>${money.format(item.amount)}</strong><small class="${state}">${labels[state]}</small></div>
  </div>`;
  if (!card) return row;
  return `<article class="installment-card">${row}<button class="payment-button ${state === "paid" ? "undo" : ""}" data-payment-id="${item.id}">${state === "paid" ? "إلغاء تسجيل السداد" : "تسجيل القسط كمدفوع"}</button></article>`;
}

function renderDashboard() {
  const pending = data.installments.filter(i => i.status !== "paid");
  const paid = data.installments.filter(i => i.status === "paid");
  const overdue = data.installments.filter(i => statusOf(i) === "overdue").sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const upcoming = data.installments.filter(i => statusOf(i) === "upcoming").sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  $("#today-label").textContent = shortDate.format(new Date());
  $("#metrics").innerHTML = [
    metricCard("success", "✓", money.format(paid.reduce((sum, i) => sum + i.amount, 0)), "المبالغ المحصلة"),
    metricCard("warning", "◷", money.format(pending.reduce((sum, i) => sum + i.amount, 0)), "المبالغ المتبقية"),
    metricCard("danger", "!", String(overdue.length), "الأقساط المتأخرة"),
    metricCard("brand", "♙", String(data.customers.length), "العملاء")
  ].join("");
  $("#upcoming-list").innerHTML = upcoming.length ? upcoming.slice(0, 4).map(i => installmentRow(i)).join("") : emptyState("✓", "لا توجد أقساط قادمة");
  $("#overdue-section").classList.toggle("hidden", overdue.length === 0);
  $("#overdue-list").innerHTML = overdue.slice(0, 3).map(i => installmentRow(i)).join("");
}

function renderCustomers() {
  const query = $("#customer-search").value.trim().toLocaleLowerCase("ar");
  const customers = data.customers.filter(customer => [customer.name, customer.phone, customer.nationalId].some(value => String(value || "").toLocaleLowerCase("ar").includes(query)));
  $("#customers-list").innerHTML = customers.length ? customers.map(customer => {
    const contracts = data.contracts.filter(item => item.customerId === customer.id).length;
    return `<article class="customer-card">
      <span class="avatar">${escapeHTML(customer.name.trim().charAt(0) || "ع")}</span>
      <div class="row-content"><strong>${escapeHTML(customer.name)}</strong><span>${escapeHTML(customer.phone || "لا يوجد رقم جوال")} · ${contracts} عقد</span></div>
      <button class="row-menu" data-delete-customer="${customer.id}" aria-label="حذف العميل">⋮</button>
    </article>`;
  }).join("") : emptyState("♙", query ? "لا توجد نتائج مطابقة" : "أضف أول عميل للبدء");
}

function renderInstallments() {
  const sorted = [...data.installments].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const visible = sorted.filter(item => installmentFilter === "all" || statusOf(item) === installmentFilter);
  $("#installments-list").innerHTML = visible.length ? visible.map(i => installmentRow(i, true)).join("") : emptyState("◷", "لا توجد أقساط ضمن هذه الفئة");
}

function renderContracts() {
  const sorted = [...data.contracts].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  $("#contracts-list").innerHTML = sorted.length ? sorted.map(contract => {
    const customer = customerById(contract.customerId);
    return `<button class="contract-card" data-contract-id="${contract.id}" type="button">
      <span class="document-icon">▤</span>
      <span class="row-content"><strong>${escapeHTML(contract.title)}</strong><span>${escapeHTML(customer?.name || "عميل غير معروف")} · رقم ${escapeHTML(contract.number)}</span></span>
      <span class="row-value"><strong>${money.format(contract.totalAmount)}</strong><small>${shortDate.format(parseDate(contract.createdAt))}</small></span>
    </button>`;
  }).join("") : emptyState("▤", data.customers.length ? "أنشئ أول عقد وجدول أقساط" : "أضف عميلًا أولًا ثم أنشئ عقده");
}

function renderAll() {
  renderDashboard();
  renderCustomers();
  renderInstallments();
  renderContracts();
}

function nextContractNumber() {
  const now = new Date();
  return `AQ-${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}-${String(now.getHours()).padStart(2, "0")}${String(now.getMinutes()).padStart(2, "0")}`;
}

function setDefaultDueDate() {
  const date = new Date();
  date.setMonth(date.getMonth() + 1);
  $("#contract-form").elements.firstDueDate.value = isoDate(date);
}

function openContractForm() {
  if (!data.customers.length) { showToast("أضف عميلًا قبل إنشاء العقد"); navigate("customers"); return; }
  const form = $("#contract-form");
  form.reset();
  form.elements.title.value = "عقد بيع بالتقسيط";
  form.elements.number.value = nextContractNumber();
  form.elements.installmentCount.value = 12;
  form.elements.downPayment.value = 0;
  form.elements.city.value = "الرياض";
  form.elements.terms.value = "يلتزم الطرف الثاني بسداد الأقساط في مواعيدها المحددة. وأي تعديل على هذا العقد لا يكون نافذًا إلا بموافقة الطرفين كتابةً. وتخضع العلاقة للأنظمة السارية في المملكة العربية السعودية.";
  $("#contract-customer").innerHTML = data.customers.map(c => `<option value="${c.id}">${escapeHTML(c.name)}</option>`).join("");
  setDefaultDueDate();
  updateCalculationPreview();
  $("#contract-dialog").showModal();
}

function updateCalculationPreview() {
  const form = $("#contract-form");
  const total = Number(form.elements.totalAmount.value) || 0;
  const down = Number(form.elements.downPayment.value) || 0;
  const count = Number(form.elements.installmentCount.value) || 1;
  const remaining = Math.max(total - down, 0);
  $("#remaining-preview").textContent = money.format(remaining);
  $("#installment-preview").textContent = money.format(remaining / count);
}

function createInstallments(contract) {
  const financed = Math.max(contract.totalAmount - contract.downPayment, 0);
  if (!financed) return [];
  const regular = Math.round((financed / contract.installmentCount) * 100) / 100;
  let allocated = 0;
  return Array.from({ length: contract.installmentCount }, (_, index) => {
    const amount = index === contract.installmentCount - 1 ? Math.round((financed - allocated) * 100) / 100 : regular;
    allocated += amount;
    return { id: uuid(), customerId: contract.customerId, contractId: contract.id, sequence: index + 1, amount, dueDate: addMonths(contract.firstDueDate, index), status: "pending", paidAt: null };
  });
}

function contractText(contract) {
  const customer = customerById(contract.customerId) || {};
  const financed = Math.max(contract.totalAmount - contract.downPayment, 0);
  const approximate = financed / contract.installmentCount;
  return `${contract.title}
رقم العقد: ${contract.number}
التاريخ: ${shortDate.format(parseDate(contract.createdAt))} — المدينة: ${contract.city || "—"}

أولًا: الطرف الأول (البائع)
الاسم: ${contract.sellerName}
رقم الهوية/السجل: ${contract.sellerId || "—"}

ثانيًا: الطرف الثاني (المشتري)
الاسم: ${customer.name || "—"}
رقم الهوية: ${customer.nationalId || "—"}
الجوال: ${customer.phone || "—"}
العنوان: ${customer.address || "—"}

موضوع العقد
اتفق الطرفان على بيع: ${contract.itemDescription}

القيمة والسداد
إجمالي قيمة العقد: ${money.format(contract.totalAmount)}
الدفعة المقدمة: ${money.format(contract.downPayment)}
المبلغ المتبقي: ${money.format(financed)}
عدد الأقساط: ${contract.installmentCount}
قيمة القسط التقريبية: ${money.format(approximate)}
تاريخ أول استحقاق: ${shortDate.format(parseDate(contract.firstDueDate))}

الشروط والأحكام
${contract.terms || "—"}

توقيع الطرف الأول: ____________________
توقيع الطرف الثاني: ____________________

تنبيه: هذا القالب تنظيمي وإرشادي، ولا يُعد استشارة قانونية أو عقدًا معتمدًا قبل مراجعته من مختص وفق الأنظمة السارية وطبيعة المعاملة.`;
}

function openContractDetail(id) {
  const contract = contractById(id);
  if (!contract) return;
  activeContractId = id;
  $("#contract-detail").innerHTML = `<div class="contract-paper">${escapeHTML(contractText(contract))}</div>
    <div class="detail-actions">
      <button class="secondary-button" id="print-contract">طباعة / PDF</button>
      <button class="secondary-button danger-button" id="delete-contract">حذف العقد</button>
    </div>
    <p class="legal-note">هذا القالب إرشادي ويجب مراجعته قانونيًا قبل التوقيع أو الاعتماد.</p>`;
  $("#detail-dialog").showModal();
  $("#print-contract").addEventListener("click", () => window.print());
  $("#delete-contract").addEventListener("click", () => deleteContract(id));
}

function deleteContract(id) {
  if (!confirm("سيُحذف العقد وجدول أقساطه نهائيًا. هل تريد المتابعة؟")) return;
  data.contracts = data.contracts.filter(item => item.id !== id);
  data.installments = data.installments.filter(item => item.contractId !== id);
  $("#detail-dialog").close();
  saveData();
  showToast("تم حذف العقد");
}

function deleteCustomer(id) {
  const customer = customerById(id);
  if (!customer || !confirm(`سيُحذف العميل «${customer.name}» وجميع عقوده وأقساطه نهائيًا. هل تريد المتابعة؟`)) return;
  const contractIds = data.contracts.filter(item => item.customerId === id).map(item => item.id);
  data.customers = data.customers.filter(item => item.id !== id);
  data.contracts = data.contracts.filter(item => item.customerId !== id);
  data.installments = data.installments.filter(item => !contractIds.includes(item.contractId));
  saveData();
  showToast("تم حذف العميل وبياناته المرتبطة");
}

async function shareContract() {
  const contract = contractById(activeContractId);
  if (!contract) return;
  const text = contractText(contract);
  try {
    if (navigator.share) await navigator.share({ title: contract.title, text });
    else { await navigator.clipboard.writeText(text); showToast("تم نسخ نص العقد"); }
  } catch (error) { if (error.name !== "AbortError") showToast("تعذرت المشاركة"); }
}

async function exportData() {
  const exportObject = { ...data, exportedAt: new Date().toISOString() };
  const file = new File([JSON.stringify(exportObject, null, 2)], `aqsati-backup-${isoDate(new Date())}.json`, { type: "application/json" });
  try {
    if (navigator.canShare?.({ files: [file] })) await navigator.share({ title: "نسخة أقساطي الاحتياطية", files: [file] });
    else {
      const link = document.createElement("a");
      link.href = URL.createObjectURL(file); link.download = file.name; link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    }
    showToast("تم تجهيز النسخة الاحتياطية");
  } catch (error) { if (error.name !== "AbortError") showToast("تعذر تصدير البيانات"); }
}

async function importData(file) {
  try {
    const imported = JSON.parse(await file.text());
    if (!Array.isArray(imported.customers) || !Array.isArray(imported.contracts) || !Array.isArray(imported.installments)) throw new Error("Invalid backup");
    if (!confirm("سيستبدل الاستيراد جميع البيانات الحالية. هل تريد المتابعة؟")) return;
    data = { version: 1, customers: imported.customers, contracts: imported.contracts, installments: imported.installments };
    saveData();
    $("#backup-dialog").close();
    showToast("تم استيراد البيانات بنجاح");
  } catch { showToast("الملف غير صالح أو لا يخص تطبيق أقساطي"); }
}

let toastTimer;
function showToast(message) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2600);
}

function setupEvents() {
  document.addEventListener("click", event => {
    const nav = event.target.closest("[data-nav]");
    if (nav) navigate(nav.dataset.nav);
    const payment = event.target.closest("[data-payment-id]");
    if (payment) {
      const item = data.installments.find(i => i.id === payment.dataset.paymentId);
      if (item) { item.status = item.status === "paid" ? "pending" : "paid"; item.paidAt = item.status === "paid" ? new Date().toISOString() : null; saveData(); showToast(item.status === "paid" ? "تم تسجيل السداد" : "تم إلغاء السداد"); }
    }
    const contract = event.target.closest("[data-contract-id]");
    if (contract) openContractDetail(contract.dataset.contractId);
    const deleteButton = event.target.closest("[data-delete-customer]");
    if (deleteButton) deleteCustomer(deleteButton.dataset.deleteCustomer);
  });

  $("#customer-search").addEventListener("input", renderCustomers);
  $("#add-customer-button").addEventListener("click", () => { $("#customer-form").reset(); $("#customer-dialog").showModal(); });
  $("#customer-form").addEventListener("submit", event => {
    event.preventDefault();
    if (event.submitter?.value === "cancel") { $("#customer-dialog").close(); return; }
    if (!event.currentTarget.reportValidity()) return;
    const form = new FormData(event.currentTarget);
    data.customers.push({ id: uuid(), name: form.get("name").trim(), phone: form.get("phone").trim(), nationalId: form.get("nationalId").trim(), address: form.get("address").trim(), notes: form.get("notes").trim(), createdAt: new Date().toISOString() });
    $("#customer-dialog").close(); saveData(); showToast("تم حفظ العميل");
  });

  $("#add-contract-button").addEventListener("click", openContractForm);
  $("#contract-form").addEventListener("input", updateCalculationPreview);
  $("#contract-form").addEventListener("submit", event => {
    event.preventDefault();
    if (event.submitter?.value === "cancel") { $("#contract-dialog").close(); return; }
    if (!event.currentTarget.reportValidity()) return;
    const form = new FormData(event.currentTarget);
    const totalAmount = Number(form.get("totalAmount"));
    const downPayment = Number(form.get("downPayment"));
    if (downPayment > totalAmount) { showToast("الدفعة المقدمة لا يمكن أن تتجاوز إجمالي العقد"); return; }
    const contract = { id: uuid(), customerId: form.get("customerId"), number: form.get("number").trim(), title: form.get("title").trim() || "عقد بيع بالتقسيط", itemDescription: form.get("itemDescription").trim(), totalAmount, downPayment, installmentCount: Number(form.get("installmentCount")), firstDueDate: form.get("firstDueDate"), sellerName: form.get("sellerName").trim(), sellerId: form.get("sellerId").trim(), city: form.get("city").trim(), terms: form.get("terms").trim(), createdAt: isoDate(new Date()) };
    data.contracts.push(contract);
    data.installments.push(...createInstallments(contract));
    $("#contract-dialog").close(); saveData(); navigate("contracts"); showToast("تم إنشاء العقد وجدول الأقساط");
  });

  $("#installment-filters").addEventListener("click", event => {
    const button = event.target.closest("[data-filter]");
    if (!button) return;
    installmentFilter = button.dataset.filter;
    $$("#installment-filters button").forEach(item => item.classList.toggle("active", item === button));
    renderInstallments();
  });

  $("#close-detail").addEventListener("click", () => $("#detail-dialog").close());
  $("#share-contract").addEventListener("click", shareContract);
  $("#backup-button").addEventListener("click", () => $("#backup-dialog").showModal());
  $("#close-backup").addEventListener("click", () => $("#backup-dialog").close());
  $("#export-data").addEventListener("click", exportData);
  $("#import-data").addEventListener("change", event => { if (event.target.files[0]) importData(event.target.files[0]); event.target.value = ""; });

  window.addEventListener("beforeinstallprompt", event => { event.preventDefault(); deferredInstallPrompt = event; $("#install-button").classList.remove("hidden"); });
  const standalone = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  if (/iPhone|iPad|iPod/.test(navigator.userAgent) && !standalone) $("#install-button").classList.remove("hidden");
  $("#install-button").addEventListener("click", async () => {
    if (deferredInstallPrompt) { await deferredInstallPrompt.prompt(); deferredInstallPrompt = null; }
    else showToast("من زر المشاركة اختر «إضافة إلى الشاشة الرئيسية»");
  });
}

setupEvents();
renderAll();
if ("serviceWorker" in navigator) window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(console.error));
