/*
 * V5.3.5 PERFORMANCE LITE STEP 1: Frontend Cache + AI Button
 =========================================================
   PEA CARS+ V4 Professional Edition - Turbo V6.2 Stable Filter Logic
   File: script.js
   Patch: V5.5.7B Material Return Frontend Fix + V5.5.4B API Resilience
   Copy ทั้งไฟล์นี้ไปวางทับ script.js เดิม
========================================================= */

let allProjects = [];
let workQueue = [];
let alertCenter = [];
let materialWaiting = [];
let projectTimeline = [];
let dataUpdateInfo = null;

let statusChart = null;
let issueChart = null;
let selectedProject = null;
let activeDashboardFilter = "all";
const detailCache = new Map();
let assistantBusy = false;
let projectAiBusy = false;


// =========================================
// V5.3.5 STEP 1: FRONT-END CACHE ONLY
// ไม่แตะ Backend / Code.gs ใช้ข้อมูล action=init เดิม แล้วเก็บไว้ใน Browser ชั่วคราว
// =========================================
let lastInitLoadedFromFrontendCache = false;

function isFrontendCacheEnabled_() {
  return typeof CONFIG === "undefined" || CONFIG.FRONTEND_CACHE_ENABLED !== false;
}

function frontendCacheTtlMs_(type) {
  if (type === "lazy" && typeof CONFIG !== "undefined" && CONFIG.FRONTEND_CACHE_LAZY_TTL_MS) {
    return Number(CONFIG.FRONTEND_CACHE_LAZY_TTL_MS) || 180000;
  }
  if (typeof CONFIG !== "undefined" && CONFIG.FRONTEND_CACHE_TTL_MS) {
    return Number(CONFIG.FRONTEND_CACHE_TTL_MS) || 180000;
  }
  return 180000;
}

function frontendCacheStorage_() {
  try {
    const storage = window.sessionStorage || window.localStorage;
    const testKey = "PEA_CARS_CACHE_TEST";
    storage.setItem(testKey, "1");
    storage.removeItem(testKey);
    return storage;
  } catch (err) {
    return null;
  }
}

function frontendCacheBaseKey_() {
  const prefix = (typeof CONFIG !== "undefined" && CONFIG.FRONTEND_CACHE_PREFIX) ? CONFIG.FRONTEND_CACHE_PREFIX : "PEA_CARS";
  const version = (typeof CONFIG !== "undefined" && CONFIG.VERSION) ? CONFIG.VERSION : "dev";
  const apiUrl = getApiUrl ? getApiUrl() : ((typeof CONFIG !== "undefined" && CONFIG.API_URL) ? CONFIG.API_URL : "");
  let apiHash = 0;
  for (let i = 0; i < apiUrl.length; i++) {
    apiHash = ((apiHash << 5) - apiHash + apiUrl.charCodeAt(i)) | 0;
  }
  return prefix + "_" + version + "_" + Math.abs(apiHash);
}

function frontendCacheKey_(name) {
  return frontendCacheBaseKey_() + "_" + String(name || "default");
}

function frontendCacheGet_(name, ttlMs) {
  if (!isFrontendCacheEnabled_()) return null;
  const storage = frontendCacheStorage_();
  if (!storage) return null;

  try {
    const raw = storage.getItem(frontendCacheKey_(name));
    if (!raw) return null;

    const item = JSON.parse(raw);
    const age = Date.now() - Number(item.createdAt || 0);
    const ttl = Number(ttlMs || frontendCacheTtlMs_());

    if (!item || !item.data || age < 0 || age > ttl) {
      storage.removeItem(frontendCacheKey_(name));
      return null;
    }

    return item.data;
  } catch (err) {
    return null;
  }
}

function frontendCacheSet_(name, data) {
  if (!isFrontendCacheEnabled_()) return;
  const storage = frontendCacheStorage_();
  if (!storage || !data) return;

  try {
    storage.setItem(frontendCacheKey_(name), JSON.stringify({
      createdAt: Date.now(),
      data: data
    }));
  } catch (err) {
    // ถ้า storage เต็ม ให้ล้าง cache ของระบบนี้แล้วลองใหม่ 1 ครั้ง
    try {
      clearFrontendCache(false);
      storage.setItem(frontendCacheKey_(name), JSON.stringify({
        createdAt: Date.now(),
        data: data
      }));
    } catch (err2) {
      console.warn("Frontend cache skipped:", err2.message);
    }
  }
}

function clearFrontendCache(showLog) {
  const storage = frontendCacheStorage_();
  if (!storage) return;

  const base = frontendCacheBaseKey_();
  const keys = [];

  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key && key.indexOf(base) === 0) keys.push(key);
  }

  keys.forEach(function (key) {
    storage.removeItem(key);
  });

  if (showLog !== false) {
    console.log("PEA CARS+ frontend cache cleared:", keys.length, "items");
  }
}

async function getInitDataWithFrontendCache_(forceRefresh) {
  lastInitLoadedFromFrontendCache = false;

  if (!forceRefresh) {
    const cached = frontendCacheGet_("init", frontendCacheTtlMs_());
    if (cached) {
      lastInitLoadedFromFrontendCache = true;
      cached.frontendCached = true;
      cached.cacheSource = "browser-sessionStorage:init";
      return cached;
    }
  }

  const fresh = await apiAction("init");
  frontendCacheSet_("init", fresh);
  return fresh;
}

async function apiActionCached_(action, params, options) {
  params = params || {};
  options = options || {};

  const cacheName = "api_" + action + "_" + JSON.stringify(params || {});
  const ttlMs = options.ttlMs || frontendCacheTtlMs_(options.type || "lazy");

  if (!options.forceRefresh) {
    const cached = frontendCacheGet_(cacheName, ttlMs);
    if (cached) return cached;
  }

  const fresh = await apiAction(action, params);
  frontendCacheSet_(cacheName, fresh);
  return fresh;
}

if (typeof window !== "undefined") {
  window.clearFrontendCache = clearFrontendCache;
}

document.addEventListener("DOMContentLoaded", function () {
  injectDashboardFilterStyle();
  injectAssistantClearButton();
  bindEvents();
  loadAllData();
});


function injectDashboardFilterStyle() {
  if (document.getElementById("dashboardFilterStyle")) return;

  const style = document.createElement("style");
  style.id = "dashboardFilterStyle";
  style.textContent = `
    .kpi-card { cursor: pointer; }
    .kpi-card.active-filter {
      border-color: rgba(56, 189, 248, 0.9) !important;
      box-shadow: 0 0 0 3px rgba(56, 189, 248, 0.18), 0 18px 45px rgba(37, 99, 235, 0.34) !important;
      transform: translateY(-2px);
    }
    .kpi-card.kpi-c3 {
      background: linear-gradient(135deg, rgba(245, 158, 11, 0.18), rgba(124, 58, 237, 0.16));
    }
    .timeline-summary-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
      gap: 10px;
      margin-top: 10px;
    }
    .timeline-chip {
      padding: 10px 12px;
      border: 1px solid rgba(148, 163, 184, 0.22);
      border-radius: 12px;
      background: rgba(15, 23, 42, 0.42);
    }
    .timeline-chip-label {
      color: #94a3b8;
      font-size: 12px;
      margin-bottom: 4px;
    }
    .timeline-chip-value {
      color: #f8fafc;
      font-weight: 800;
      font-size: 15px;
    }
    .material-tags {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-top: 10px;
    }
    .material-tag {
      border: 1px solid rgba(56, 189, 248, 0.26);
      background: rgba(14, 165, 233, 0.12);
      color: #dbeafe;
      border-radius: 999px;
      padding: 5px 9px;
      font-size: 12px;
      font-weight: 700;
      max-width: 100%;
    }
    .last-update-chip {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 6px 10px;
      border-radius: 999px;
      background: rgba(15, 23, 42, .6);
      border: 1px solid rgba(148, 163, 184, .22);
      color: #cbd5e1;
      font-size: 12px;
      font-weight: 700;
    }
    .row-return {
      background: rgba(251, 146, 60, 0.08);
    }
    .material-status.return {
      background: rgba(251, 146, 60, 0.16);
      border-color: rgba(251, 146, 60, 0.42);
      color: #fed7aa;
    }
    .material-return-card {
      border-color: rgba(251, 146, 60, 0.32);
      background: linear-gradient(135deg, rgba(251, 146, 60, 0.10), rgba(15, 23, 42, 0.72));
    }
    .material-return-note {
      color: #fed7aa;
      font-size: 12px;
      font-weight: 700;
      margin: 4px 0 10px;
    }
  `;
  document.head.appendChild(style);
}


function injectAssistantClearButton() {
  if (document.getElementById("clearChatBtn")) return;

  const chatBox = document.getElementById("chatBox");
  const sendBtn = document.getElementById("assistantSendBtn");
  const input = document.getElementById("assistantInput");

  if (!chatBox && !sendBtn && !input) return;

  const btn = document.createElement("button");
  btn.id = "clearChatBtn";
  btn.type = "button";
  btn.textContent = "🧹 ล้างข้อความ";
  btn.title = "ล้างข้อความใน AI Assistant";
  btn.style.marginLeft = "8px";

  btn.addEventListener("click", clearAssistantChat);

  if (sendBtn && sendBtn.parentNode) {
    sendBtn.parentNode.insertBefore(btn, sendBtn.nextSibling);
  } else if (input && input.parentNode) {
    input.parentNode.appendChild(btn);
  }
}

function clearAssistantChat() {
  const box = document.getElementById("chatBox");
  if (!box) return;

  box.innerHTML = `
    <div class="bot-msg">
      สวัสดีครับ ผมคือ PEA CARS+ Assistant<br>
      พิมพ์ WBS เพื่อให้ AI วิเคราะห์งานจริงจาก Backend หรือพิมพ์ "ติดเอกสาร", "ติดพัสดุ", "ติดค่าใช้จ่าย", "ติด Time" หรือ "พร้อมปิด" ได้เลยครับ
    </div>
  `;
}

if (typeof window !== "undefined") {
  window.clearAssistantChat = clearAssistantChat;
}

function unwrapArray(response) {
  if (Array.isArray(response)) return response;
  if (response && Array.isArray(response.items)) return response.items;
  if (response && Array.isArray(response.data)) return response.data;
  if (response && Array.isArray(response.rows)) return response.rows;
  return [];
}

function unwrapObject(response) {
  if (response && response.data && typeof response.data === "object") {
    return response.data;
  }
  return response || {};
}

function getApiUrl() {
  if (typeof CONFIG !== "undefined" && CONFIG.API_URL) return CONFIG.API_URL;
  if (typeof window !== "undefined" && window.CONFIG && window.CONFIG.API_URL) return window.CONFIG.API_URL;
  throw new Error("ไม่พบ CONFIG.API_URL ใน config.js");
}

function apiAction(action, params) {
  params = params || {};

  return new Promise(function (resolve, reject) {
    const callbackName = "peaCarsCb_" + Date.now() + "_" + Math.random().toString(36).slice(2);
    const timeoutMs = (typeof CONFIG !== "undefined" && CONFIG.API_TIMEOUT) ? CONFIG.API_TIMEOUT : 60000;

    const query = Object.keys(params).map(function (key) {
      return encodeURIComponent(key) + "=" + encodeURIComponent(params[key]);
    }).join("&");

    const url =
      getApiUrl() +
      "?action=" + encodeURIComponent(action) +
      (query ? "&" + query : "") +
      "&callback=" + encodeURIComponent(callbackName) +
      "&_ts=" + Date.now();

    const script = document.createElement("script");
    let done = false;

    const timer = setTimeout(function () {
      if (done) return;
      done = true;
      cleanup();
      reject(new Error("API timeout: " + action));
    }, timeoutMs);

    function cleanup() {
      clearTimeout(timer);
      try { delete window[callbackName]; } catch (e) { window[callbackName] = undefined; }
      if (script && script.parentNode) script.parentNode.removeChild(script);
    }

    window[callbackName] = function (data) {
      if (done) return;
      done = true;
      cleanup();

      if (data && data.success === false) {
        reject(new Error(data.message || ("API error: " + action)));
        return;
      }

      resolve(data);
    };

    script.onerror = function () {
      if (done) return;
      done = true;
      cleanup();
      reject(new Error("โหลด API ไม่สำเร็จ: " + action));
    };

    script.src = url;
    document.head.appendChild(script);
  });
}


function bindEvents() {
  document.querySelectorAll(".nav-btn").forEach(function (btn) {
    btn.addEventListener("click", function () {
      showPage(btn.dataset.page);
    });
  });

  // Dashboard KPI filter: ใช้ Event Delegation แทน inline onclick
  // เพื่อให้ทำงานได้แน่นอนแม้ GitHub Pages โหลด script แบบ defer/module
  const kpiGrid = document.getElementById("kpiGrid");
  if (kpiGrid) {
    kpiGrid.addEventListener("click", function (e) {
      const card = e.target.closest(".kpi-card");
      if (!card || !kpiGrid.contains(card)) return;

      const filter = card.getAttribute("data-filter") || "all";
      applyDashboardFilter(filter);
    });

    kpiGrid.addEventListener("keydown", function (e) {
      if (e.key !== "Enter" && e.key !== " ") return;

      const card = e.target.closest(".kpi-card");
      if (!card || !kpiGrid.contains(card)) return;

      e.preventDefault();
      const filter = card.getAttribute("data-filter") || "all";
      applyDashboardFilter(filter);
    });
  }

  const refreshBtn = document.getElementById("refreshBtn");
  if (refreshBtn) refreshBtn.addEventListener("click", function () {
    // Refresh = ดึงข้อมูลสดจาก Backend และล้าง Browser Cache
    detailCache.clear();
    clearFrontendCache();
    loadAllData({ forceRefresh: true });
  });

  const projectSearchBtn = document.getElementById("projectSearchBtn");
  if (projectSearchBtn) projectSearchBtn.addEventListener("click", searchProjects);

  const projectSearch = document.getElementById("projectSearch");
  if (projectSearch) {
    projectSearch.addEventListener("keydown", function (e) {
      if (e.key === "Enter") searchProjects();
    });
  }

  const globalSearch = document.getElementById("globalSearch");
  if (globalSearch) {
    globalSearch.addEventListener("keydown", function (e) {
      if (e.key === "Enter") {
        showPage("projects");
        const projectSearchInput = document.getElementById("projectSearch");
        if (projectSearchInput) projectSearchInput.value = globalSearch.value;
        searchProjects();
      }
    });
  }

  const assistantSendBtn = document.getElementById("assistantSendBtn");
  if (assistantSendBtn) assistantSendBtn.addEventListener("click", askAssistant);

  const clearChatBtn = document.getElementById("clearChatBtn");
  if (clearChatBtn) clearChatBtn.addEventListener("click", clearAssistantChat);

  const assistantInput = document.getElementById("assistantInput");
  if (assistantInput) {
    assistantInput.addEventListener("keydown", function (e) {
      if (e.key === "Enter") askAssistant();
    });
  }

  const closeModalBtn = document.getElementById("closeModalBtn");
  if (closeModalBtn) closeModalBtn.addEventListener("click", closeModal);

  const modal = document.getElementById("projectModal");
  if (modal) {
    modal.addEventListener("click", function (e) {
      if (e.target === modal) closeModal();
    });
  }
}

function showPage(page) {
  document.querySelectorAll(".page").forEach(function (p) {
    p.classList.remove("active");
  });

  document.querySelectorAll(".nav-btn").forEach(function (b) {
    b.classList.remove("active");
  });

  const pageEl = document.getElementById(page + "Page");
  if (pageEl) pageEl.classList.add("active");

  const navBtn = document.querySelector('.nav-btn[data-page="' + page + '"]');
  if (navBtn) navBtn.classList.add("active");

  const titleMap = {
    dashboard: "Dashboard",
    projects: "Projects",
    workqueue: "Work Queue",
    alerts: "Alert Center",
    assistant: "AI Assistant"
  };

  const pageTitle = document.getElementById("pageTitle");
  if (pageTitle) pageTitle.textContent = titleMap[page] || "Dashboard";
}

async function loadAllData(options) {
  options = options || {};

  try {
    setLoading(true);
    detailCache.clear();

    // TURBO V6: โหลดหน้าแรกด้วย action=init เพียงครั้งเดียว
    // init จะส่งเฉพาะ Dashboard + ACTIVE_PROJECT ไม่โหลด detail หนัก ๆ
    const init = unwrapObject(await getInitDataWithFrontendCache_(!!options.forceRefresh));

    allProjects = init.projects || [];
    workQueue = init.workQueue || [];
    alertCenter = init.alerts || [];
    materialWaiting = normalizeMaterialWaitingRows(init.materialWaiting || init.materialWaitingC3 || init.c3Waiting || []);
    projectTimeline = normalizeTimelineRows(init.projectTimeline || init.timeline || []);
    dataUpdateInfo = init.dataUpdate || init.dataUpdateInfo || (init.dashboard && init.dashboard.dataUpdate) || (init.dashboard && init.dashboard.lastDataUpdate) || init.lastDataUpdate || init.updatedAt || null;

    enrichProjectsWithC3Info();

    // V6.2: คำนวณ KPI จาก allProjects ด้วย Logic เดียวกับตอนกด Filter
    // เพื่อให้จำนวนบนการ์ดตรงกับรายการที่แสดงด้านล่างเสมอ
    const dashboard = buildDashboardFromProjects(allProjects, init.dashboard || {});

    renderKpi(dashboard);
    renderCharts(dashboard);
    activeDashboardFilter = "all";
    renderProjectTable(allProjects);
    renderSearchTable(allProjects);
    renderWorkQueue(workQueue);
    renderAlertCenter(alertCenter);
    renderLastUpdate();

    if (lastInitLoadedFromFrontendCache) {
      console.log("PEA CARS+ ใช้ข้อมูลหน้าแรกจาก Browser Cache");
    }

    // โหลด Work Queue / Alert ตามหลังแบบ background ไม่บล็อก Dashboard
    loadLazyDashboardLists({ forceRefresh: !!options.forceRefresh });

  } catch (err) {
    console.error(err);
    alert("โหลดข้อมูลไม่สำเร็จ: " + err.message);
  } finally {
    setLoading(false);
  }
}

async function loadLazyDashboardLists(options) {
  options = options || {};

  try {
    const results = await Promise.allSettled([
      apiActionCached_("workqueue", {}, { type: "lazy", forceRefresh: !!options.forceRefresh }),
      apiActionCached_("alerts", {}, { type: "lazy", forceRefresh: !!options.forceRefresh }),
      apiActionCached_("materialwaiting", {}, { type: "lazy", forceRefresh: !!options.forceRefresh })
    ]);

    if (results[0].status === "fulfilled") {
      workQueue = unwrapArray(results[0].value);
      renderWorkQueue(workQueue);
    }

    if (results[1].status === "fulfilled") {
      alertCenter = unwrapArray(results[1].value);
      renderAlertCenter(alertCenter);
    }

    if (results[2].status === "fulfilled") {
      if (results[2].value && results[2].value.updatedAt) dataUpdateInfo = results[2].value.updatedAt;
      const mw = unwrapArray(results[2].value);
      if (mw.length) {
        materialWaiting = normalizeMaterialWaitingRows(mw);
        enrichProjectsWithC3Info();
        const dashboard = buildDashboardFromProjects(allProjects, {});
        renderKpi(dashboard);
        renderCharts(dashboard);
        if (activeDashboardFilter === "c3Waiting") applyDashboardFilter("c3Waiting");
      }
    }
  } catch (err) {
    console.warn("Lazy list load skipped:", err);
  }
}

function setLoading(isLoading) {
  const btn = document.getElementById("refreshBtn");
  if (!btn) return;

  btn.disabled = isLoading;
  btn.textContent = isLoading ? "Loading..." : "Refresh";

  const app = document.getElementById("app");
  if (app) app.classList.toggle("loading", isLoading);
}

function renderLastUpdate() {
  const el = document.getElementById("lastUpdate");
  if (!el) return;

  const stamp = getDataUpdateText();
  el.innerHTML = `<span class="last-update-chip">🕘 ข้อมูลล่าสุด: ${escapeHtml(stamp)}</span>`;
}

function getDataUpdateText() {
  if (!dataUpdateInfo) return new Date().toLocaleString("th-TH");

  if (typeof dataUpdateInfo === "string") return formatDateTimeText(dataUpdateInfo);

  if (dataUpdateInfo.lastUpdateDisplay) return String(dataUpdateInfo.lastUpdateDisplay);
  if (dataUpdateInfo.lastUpdate) return formatDateTimeText(dataUpdateInfo.lastUpdate);
  if (dataUpdateInfo.updatedAt) return formatDateTimeText(dataUpdateInfo.updatedAt);
  if (dataUpdateInfo.time) return formatDateTimeText(dataUpdateInfo.time);

  if (Array.isArray(dataUpdateInfo.rows) && dataUpdateInfo.rows.length) {
    const last = dataUpdateInfo.rows
      .map(function (r) { return r.lastUpdate || r.updatedAt || r[1] || ""; })
      .filter(Boolean)
      .sort()
      .pop();
    if (last) return formatDateTimeText(last);
  }

  return new Date().toLocaleString("th-TH");
}

function formatDateTimeText(value) {
  if (!value) return "-";
  const d = new Date(value);
  if (!Number.isNaN(d.getTime())) return d.toLocaleString("th-TH");
  return String(value);
}

/* =========================
   KPI
========================= */


function buildDashboardFromProjects(projects, fallback) {
  projects = Array.isArray(projects) ? projects : [];
  fallback = fallback || {};

  return {
    total: projects.length,
    ready: projects.filter(isReadyProject).length,
    notReady: projects.filter(isNotReadyProject).length,
    closed: projects.filter(isClosedProject).length,
    docIssue: projects.filter(hasDocumentIssue).length,
    materialIssue: projects.filter(hasMaterialIssue).length,
    costIssue: projects.filter(hasCostIssue).length,
    timeIssue: projects.filter(hasTimeIssue).length,
    rel: projects.filter(function (p) { return String(p.systemStatus || "").toUpperCase() === "REL"; }).length,
    teco: projects.filter(function (p) { return String(p.systemStatus || "").toUpperCase() === "TECO"; }).length,
    clsd: projects.filter(function (p) { return String(p.systemStatus || "").toUpperCase() === "CLSD"; }).length,
    c3Waiting: projects.filter(isC3WaitingProject).length,
    c3MaxDays: getC3MaxWaitingDays(projects),
    materialWaitingValue: getMaterialWaitingTotalValue(),
    _source: fallback._source || "frontend-v6-2"
  };
}

function isClosedProject(p) {
  return String(p.systemStatus || "").toUpperCase() === "CLSD" ||
    String(p.closureStatus || "").trim() === "ปิดแล้ว";
}

function isReadyProject(p) {
  // V6.3: พร้อมปิดงานต้องยึด Ready/Closure เท่านั้น
  // ไม่ใช้ Priority P4 เป็นเงื่อนไข เพราะ P4 อาจเป็นเพียงระดับความพร้อม
  // และอาจมีงาน CLSD / ปิดแล้วปนมาได้
  const ready = String(p.readyToClose || "").toUpperCase() === "YES" ||
    String(p.closureStatus || "").trim() === "พร้อมปิดงาน";

  return ready && !isClosedProject(p);
}

function isNotReadyProject(p) {
  return !isReadyProject(p) && !isClosedProject(p);
}

function hasDocumentIssue(p) {
  return !isPassStatus(p.documentStatus) && !isClosedProject(p);
}

function hasMaterialIssue(p) {
  return !isPassStatus(p.materialStatus) && !isClosedProject(p);
}

function hasCostIssue(p) {
  return !isPassStatus(p.costStatus) && !isClosedProject(p);
}

function hasTimeIssue(p) {
  return !!p.timeStatus && !isPassStatus(p.timeStatus) && !isClosedProject(p);
}


function normalizeMaterialWaitingRows(rows) {
  rows = unwrapArray(rows);
  return rows.map(function (r) {
    if (!r) return null;

    if (Array.isArray(r)) {
      return {
        wbs: safeValueRaw(r[0]),
        jobName: safeValueRaw(r[1]),
        owner: safeValueRaw(r[2]),
        province: safeValueRaw(r[3]),
        status: safeValueRaw(r[4]),
        waitingDays: numberOrBlank(r[5]),
        totalItems: numberOrBlank(r[6]),
        pendingCount: numberOrBlank(r[7]),
        pendingValue: numberOrBlank(r[8]),
        pendingMaterials: safeValueRaw(r[9]),
        priority: safeValueRaw(r[10]),
        remark: safeValueRaw(r[11]),
        mainMaterials: safeValueRaw(r[12])
      };
    }

    return {
      wbs: safeValueRaw(r.wbs || r.WBS),
      jobName: safeValueRaw(r.jobName || r["ชื่องาน"]),
      owner: safeValueRaw(r.owner || r.responsible || r["ผู้รับผิดชอบ"]),
      province: safeValueRaw(r.province || r["จังหวัด"]),
      status: safeValueRaw(r.status || r.currentStatus || r["สถานะ"]),
      waitingDays: numberOrBlank(r.waitingDays || r.materialWaitingDays || r["รอพัสดุ (วัน)"] || r["รอพัสดุ"]),
      totalItems: numberOrBlank(r.totalItems || r.materialTotalItems || r["จำนวนรายการทั้งหมด"] || r["รายการทั้งหมด"]),
      pendingCount: numberOrBlank(r.pendingCount || r.pendingItems || r["จำนวนรายการค้างจริง"] || r["จำนวนรายการค้าง"]),
      pendingValue: numberOrBlank(r.pendingValue || r.pendingAmount || r["มูลค่าค้าง"]),
      pendingMaterials: safeValueRaw(r.pendingMaterials || r.allPendingMaterials || r["รายการพัสดุค้างทั้งหมด"]),
      priority: safeValueRaw(r.priority || r.Priority),
      remark: safeValueRaw(r.remark || r["หมายเหตุ"]),
      mainMaterials: safeValueRaw(r.mainMaterials || r.criticalMaterials || r["สรุปพัสดุหลักที่ค้าง"])
    };
  }).filter(function (r) {
    return r && r.wbs;
  });
}

function normalizeTimelineRows(rows) {
  rows = unwrapArray(rows);
  return rows.map(function (r) {
    if (!r) return null;

    if (Array.isArray(r)) {
      return {
        wbs: safeValueRaw(r[0]),
        jobName: safeValueRaw(r[1]),
        owner: safeValueRaw(r[2]),
        province: safeValueRaw(r[3]),
        systemStatus: safeValueRaw(r[4]),
        userStatus: safeValueRaw(r[5]),
        source: safeValueRaw(r[32]),
        sapChangeCount: numberOrBlank(r[33]),
        cpmChangeCount: numberOrBlank(r[34])
      };
    }

    return {
      wbs: safeValueRaw(r.wbs || r.WBS),
      jobName: safeValueRaw(r.jobName || r["ชื่องาน"]),
      owner: safeValueRaw(r.owner || r["ผู้รับผิดชอบ"]),
      province: safeValueRaw(r.province || r["จังหวัด"]),
      systemStatus: safeValueRaw(r.systemStatus || r["สถานะ SAP ปัจจุบัน"]),
      userStatus: safeValueRaw(r.userStatus || r.stage || r["Stage ปัจจุบัน"]),
      source: safeValueRaw(r.a0Source || r["A0 Source"]),
      sapChangeCount: numberOrBlank(r.sapChangeCount || r["SAP Change Count"]),
      cpmChangeCount: numberOrBlank(r.cpmChangeCount || r["CPM Change Count"])
    };
  }).filter(function (r) {
    return r && r.wbs;
  });
}

function enrichProjectsWithC3Info() {
  const mwMap = new Map();
  materialWaiting.forEach(function (m) {
    mwMap.set(normalizeKey(m.wbs), m);
  });

  const tlMap = new Map();
  projectTimeline.forEach(function (t) {
    tlMap.set(normalizeKey(t.wbs), t);
  });

  allProjects = allProjects.map(function (p) {
    const key = normalizeKey(p.wbs);
    const mw = mwMap.get(key);
    const tl = tlMap.get(key);

    if (mw) {
      p.materialWaiting = mw;
      p.isC3Waiting = true;
      p.c3WaitingDays = mw.waitingDays;
      p.c3TotalItems = mw.totalItems;
      p.c3PendingCount = mw.pendingCount;
      p.c3PendingValue = mw.pendingValue;
      p.c3MainMaterials = mw.mainMaterials || mw.pendingMaterials || "";
    }

    if (tl) {
      p.timeline = tl;
      p.a0Source = normalizeWorkflowSource(tl.a0Source, tl.source || p.a0Source || "");
      p.sapChangeCount = tl.sapChangeCount;
      p.cpmChangeCount = tl.cpmChangeCount;
    }

    return p;
  });
}

function isC3WaitingProject(p) {
  const userStatus = String(
    p.userStatus || p.stage || ""
  ).trim().toUpperCase();

  return userStatus === "C3" &&
    !!getMaterialWaitingForWbs(p.wbs);
}

function getMaterialWaitingForWbs(wbs) {
  const key = normalizeKey(wbs);
  return materialWaiting.find(function (m) {
    return normalizeKey(m.wbs) === key;
  }) || null;
}

function getTimelineForWbs(wbs) {
  const key = normalizeKey(wbs);
  return projectTimeline.find(function (m) {
    return normalizeKey(m.wbs) === key;
  }) || null;
}

function getC3MaxWaitingDays(projects) {
  const values = projects
    .filter(isC3WaitingProject)
    .map(function (p) {
      const mw = getMaterialWaitingForWbs(p.wbs);
      return Number((mw && mw.waitingDays) || p.c3WaitingDays || 0);
    });

  return values.length ? Math.max.apply(null, values) : 0;
}

function getMaterialWaitingTotalValue() {
  return materialWaiting.reduce(function (sum, m) {
    return sum + Number(m.pendingValue || 0);
  }, 0);
}

function safeValueRaw(value) {
  if (value === null || value === undefined) return "";
  return String(value).trim();
}

function numberOrBlank(value) {
  if (value === null || value === undefined || value === "") return "";
  const n = Number(String(value).replace(/,/g, "").replace(/บาท/g, "").trim());
  return Number.isNaN(n) ? value : n;
}

function isWorkflowSourceValue(value) {
  const s = String(value || "").trim().toUpperCase();
  return s === "SAP" || s === "CPM" || s === "SAP+CPM" || s === "SAP / CPM";
}

function normalizeWorkflowSource(primary, fallback) {
  if (isWorkflowSourceValue(primary)) return String(primary).trim().toUpperCase();
  if (isWorkflowSourceValue(fallback)) return String(fallback).trim().toUpperCase();

  const p = String(primary || "");
  const f = String(fallback || "");

  // กันกรณี Code.gs ดึงคอลัมน์ A0 วันที่มาใส่ A0 Source ผิด
  if (p.includes("GMT") || p.includes("Jan") || p.includes("/")) {
    return isWorkflowSourceValue(f) ? String(f).trim().toUpperCase() : "-";
  }

  return primary || fallback || "-";
}

function getMaterialWaitingDaysForWbs(wbs) {
  const mw = getMaterialWaitingForWbs(wbs) || (selectedProject && selectedProject.materialWaiting) || null;
  return mw ? (mw.waitingDays || mw.materialWaitingDays || 0) : 0;
}


function renderKpi(data) {
  const kpiGrid = document.getElementById("kpiGrid");
  if (!kpiGrid) return;

  const items = [
    { key: "all", title: "งานทั้งหมด", value: data.total || 0, sub: "โครงการทั้งหมด", icon: "📁", tone: "blue" },
    { key: "ready", title: "พร้อมปิดงาน", value: data.ready || 0, sub: "Ready to Close", icon: "✅", tone: "green" },
    { key: "notReady", title: "ยังไม่พร้อม", value: data.notReady || 0, sub: "Need Action", icon: "⏱️", tone: "orange" },
    { key: "closed", title: "ปิดแล้ว", value: data.closed || 0, sub: "Closed", icon: "🔒", tone: "purple" },
    { key: "docIssue", title: "ติดเอกสาร", value: data.docIssue || 0, sub: "Document Issue", icon: "📄", tone: "red" },
    { key: "materialIssue", title: "ติดพัสดุ", value: data.materialIssue || 0, sub: "Material Issue", icon: "📦", tone: "orange" },
    { key: "costIssue", title: "ติดค่าใช้จ่าย", value: data.costIssue || 0, sub: "Cost Issue", icon: "💰", tone: "yellow" },
    { key: "timeIssue", title: "ติด Time", value: data.timeIssue || 0, sub: "Time Issue", icon: "🕘", tone: "blue" },
    { key: "c3Waiting", title: "C3 รอพัสดุ", value: data.c3Waiting || 0, sub: "Material Waiting", icon: "📦", tone: "c3" },
    { key: "rel", title: "REL", value: data.rel || 0, sub: "Released", icon: "📋", tone: "purple" },
    { key: "teco", title: "TECO", value: data.teco || 0, sub: "Technically Complete", icon: "☑️", tone: "cyan" },
    { key: "clsd", title: "CLSD", value: data.clsd || 0, sub: "Closed Status", icon: "🔐", tone: "green" }
  ];

  kpiGrid.innerHTML = items.map(function (item) {
    const activeClass = item.key === activeDashboardFilter ? " active-filter" : "";

    return `
      <div
        class="kpi-card kpi-${escapeAttr(item.tone)}${activeClass}"
        data-filter="${escapeAttr(item.key)}"
        title="คลิกเพื่อกรองรายการด้านล่าง"
        role="button"
        tabindex="0"
      >
        <div class="kpi-icon">${escapeHtml(item.icon)}</div>
        <div class="kpi-title">${escapeHtml(item.title)}</div>
        <div class="kpi-value">${escapeHtml(item.value)}</div>
        <div class="kpi-sub">${escapeHtml(item.sub)}</div>
      </div>
    `;
  }).join("");
}

function applyDashboardFilter(type) {
  activeDashboardFilter = type || "all";

  let filtered = allProjects.slice();
  let filterTitle = "งานทั้งหมด";

  switch (activeDashboardFilter) {
    case "ready":
      filterTitle = "พร้อมปิดงาน";
      filtered = allProjects.filter(isReadyProject);
      break;

    case "notReady":
      filterTitle = "ยังไม่พร้อม";
      filtered = allProjects.filter(isNotReadyProject);
      break;

    case "closed":
      filterTitle = "ปิดแล้ว";
      filtered = allProjects.filter(isClosedProject);
      break;

    case "docIssue":
      filterTitle = "ติดเอกสาร";
      filtered = allProjects.filter(hasDocumentIssue);
      break;

    case "materialIssue":
      filterTitle = "ติดพัสดุ";
      filtered = allProjects.filter(hasMaterialIssue);
      break;

    case "costIssue":
      filterTitle = "ติดค่าใช้จ่าย";
      filtered = allProjects.filter(hasCostIssue);
      break;

    case "timeIssue":
      filterTitle = "ติด Time";
      filtered = allProjects.filter(hasTimeIssue);
      break;

    case "c3Waiting":
      filterTitle = "C3 รอพัสดุ";
      filtered = allProjects.filter(isC3WaitingProject);
      break;

    case "rel":
      filterTitle = "REL";
      filtered = allProjects.filter(function (p) {
        return String(p.systemStatus || "").toUpperCase() === "REL";
      });
      break;

    case "teco":
      filterTitle = "TECO";
      filtered = allProjects.filter(function (p) {
        return String(p.systemStatus || "").toUpperCase() === "TECO";
      });
      break;

    case "clsd":
      filterTitle = "CLSD";
      filtered = allProjects.filter(function (p) {
        return String(p.systemStatus || "").toUpperCase() === "CLSD";
      });
      break;

    default:
      activeDashboardFilter = "all";
      filterTitle = "งานทั้งหมด";
      filtered = allProjects.slice();
  }

  renderProjectTable(filtered);
  renderSearchTable(filtered);
  updateDashboardFilterLabel(filterTitle, filtered.length);
  refreshKpiActiveState();
  scrollToProjectOverview();
}

function updateDashboardFilterLabel(title, count) {
  const projectCount = document.getElementById("projectCount");
  if (projectCount) {
    projectCount.textContent = title + " " + count + " งาน";
  }
}

function refreshKpiActiveState() {
  document.querySelectorAll(".kpi-card").forEach(function (card) {
    card.classList.remove("active-filter");
  });

  const activeCard = document.querySelector('.kpi-card[data-filter="' + activeDashboardFilter + '"]');
  if (activeCard) activeCard.classList.add("active-filter");
}

function scrollToProjectOverview() {
  const table = document.getElementById("projectTable");
  const card = table ? table.closest(".card") || table.closest("section") || table : null;

  if (card && typeof card.scrollIntoView === "function") {
    setTimeout(function () {
      card.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
  }
}

if (typeof window !== "undefined") {
  window.applyDashboardFilter = applyDashboardFilter;
}

/* =========================
   Charts
========================= */

function renderCharts(data) {
  renderStatusChart(data);
  renderIssueChart(data);
}

function prepareStatusChartLayout(canvas) {
  const card = canvas.closest(".card") || canvas.parentElement;
  if (!card) return null;

  card.classList.add("status-chart-card");

  let body = card.querySelector(".chart-body");
  let canvasWrap = card.querySelector(".status-canvas-wrap");
  let legend = card.querySelector(".status-legend-custom");

  if (!body) {
    body = document.createElement("div");
    body.className = "chart-body";
    canvasWrap = document.createElement("div");
    canvasWrap.className = "status-canvas-wrap";
    legend = document.createElement("div");
    legend.className = "status-legend-custom";

    canvas.parentNode.insertBefore(body, canvas);
    canvasWrap.appendChild(canvas);
    body.appendChild(canvasWrap);
    body.appendChild(legend);
  }

  return legend;
}

function renderStatusLegend(legendEl, ready, notReady, closed) {
  if (!legendEl) return;

  const total = ready + notReady + closed;

  const rows = [
    { label: "พร้อมปิด", value: ready, color: "#22c55e" },
    { label: "ยังไม่พร้อม", value: notReady, color: "#ff3b3b" },
    { label: "ปิดแล้ว", value: closed, color: "#38bdf8" }
  ];

  legendEl.innerHTML = rows.map(function (r) {
    const percent = total ? ((r.value / total) * 100).toFixed(1) : "0.0";
    return `
      <div class="status-legend-row">
        <span class="status-dot" style="background:${r.color}; color:${r.color};"></span>
        <span class="status-legend-label">${escapeHtml(r.label)}</span>
        <span class="status-legend-value">${escapeHtml(r.value)} (${percent}%)</span>
      </div>
    `;
  }).join("");
}

function renderStatusChart(data) {
  const canvas = document.getElementById("statusChart");
  if (!canvas || typeof Chart === "undefined") return;

  const ready = Number(data.ready || 0);
  const notReady = Number(data.notReady || 0);
  const closed = Number(data.closed || 0);
  const total = ready + notReady + closed;

  const legendEl = prepareStatusChartLayout(canvas);
  renderStatusLegend(legendEl, ready, notReady, closed);

  if (statusChart) statusChart.destroy();

  const centerTextPlugin = {
    id: "centerTextPlugin",
    afterDraw(chart) {
      const meta = chart.getDatasetMeta(0);
      if (!meta || !meta.data || !meta.data[0]) return;

      const ctx = chart.ctx;
      const x = meta.data[0].x;
      const y = meta.data[0].y;

      ctx.save();
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";

      ctx.fillStyle = "#f8fafc";
      ctx.font = "800 16px Segoe UI";
      ctx.fillText("รวมทั้งสิ้น", x, y - 42);

      ctx.fillStyle = "#ffffff";
      ctx.shadowColor = "rgba(255,255,255,.35)";
      ctx.shadowBlur = 10;
      ctx.font = "950 46px Segoe UI";
      ctx.fillText(String(total), x, y + 4);

      ctx.shadowBlur = 0;
      ctx.fillStyle = "#f8fafc";
      ctx.font = "800 16px Segoe UI";
      ctx.fillText("โครงการ", x, y + 48);

      ctx.restore();
    }
  };

  statusChart = new Chart(canvas, {
    type: "doughnut",
    data: {
      labels: ["พร้อมปิด", "ยังไม่พร้อม", "ปิดแล้ว"],
      datasets: [{
        data: [ready, notReady, closed],
        backgroundColor: ["#22c55e", "#ff3b3b", "#38bdf8"],
        hoverBackgroundColor: ["#4ade80", "#ff6464", "#7dd3fc"],
        borderColor: "#0f172a",
        borderWidth: 3,
        spacing: 1,
        hoverOffset: 8
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: "58%",
      radius: "92%",
      layout: {
        padding: 8
      },
      animation: {
        animateRotate: true,
        animateScale: true,
        duration: 900,
        easing: "easeOutQuart"
      },
      plugins: {
        legend: {
          display: false
        },
        tooltip: {
          backgroundColor: "rgba(15, 23, 42, 0.96)",
          titleColor: "#ffffff",
          bodyColor: "#dbeafe",
          borderColor: "rgba(148, 163, 184, 0.25)",
          borderWidth: 1,
          padding: 12,
          callbacks: {
            label: function (context) {
              const value = Number(context.raw || 0);
              const percent = total ? ((value / total) * 100).toFixed(1) : "0.0";
              return " " + context.label + ": " + value + " งาน (" + percent + "%)";
            }
          }
        }
      }
    },
    plugins: [centerTextPlugin]
  });
}

function renderIssueChart(data) {
  const canvas = document.getElementById("issueChart");
  if (!canvas || typeof Chart === "undefined") return;

  const parent = canvas.closest(".card") || canvas.parentElement;
  if (parent) parent.classList.add("issue-chart-card");

  if (issueChart) issueChart.destroy();

  const values = [
    Number(data.docIssue || 0),
    Number(data.materialIssue || 0),
    Number(data.costIssue || 0),
    Number(data.timeIssue || 0)
  ];

  const barValuePlugin = {
    id: "barValuePlugin",
    afterDatasetsDraw(chart) {
      const ctx = chart.ctx;
      const meta = chart.getDatasetMeta(0);

      ctx.save();
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      ctx.fillStyle = "#ffffff";
      ctx.font = "900 15px Segoe UI";

      meta.data.forEach(function (bar, index) {
        ctx.fillText(String(values[index]), bar.x, bar.y - 8);
      });

      ctx.restore();
    }
  };

  issueChart = new Chart(canvas, {
    type: "bar",
    data: {
      labels: ["เอกสาร", "พัสดุ", "ค่าใช้จ่าย", "Time"],
      datasets: [{
        label: "จำนวนงาน",
        data: values,
        backgroundColor: ["#ff3b3b", "#fb923c", "#facc15", "#38bdf8"],
        hoverBackgroundColor: ["#ff6464", "#fdba74", "#fde047", "#7dd3fc"],
        borderRadius: 8,
        borderSkipped: false,
        barPercentage: 0.5,
        categoryPercentage: 0.66
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: {
        duration: 900,
        easing: "easeOutQuart"
      },
      plugins: {
        legend: {
          position: "top",
          align: "end",
          labels: {
            color: "#f8fafc",
            boxWidth: 12,
            boxHeight: 12,
            padding: 16,
            font: {
              size: 13,
              weight: "bold"
            }
          }
        },
        tooltip: {
          backgroundColor: "rgba(15, 23, 42, 0.96)",
          titleColor: "#ffffff",
          bodyColor: "#dbeafe",
          borderColor: "rgba(148, 163, 184, 0.25)",
          borderWidth: 1,
          padding: 12
        }
      },
      scales: {
        x: {
          ticks: {
            color: "#f8fafc",
            font: {
              size: 13,
              weight: "bold"
            }
          },
          grid: {
            color: "rgba(148,163,184,0.08)",
            drawBorder: false
          }
        },
        y: {
          beginAtZero: true,
          suggestedMax: Math.max.apply(null, values.concat([10])) + 10,
          ticks: {
            color: "#f8fafc",
            precision: 0
          },
          grid: {
            color: "rgba(148,163,184,0.16)",
            borderDash: [3, 4],
            drawBorder: false
          }
        }
      }
    },
    plugins: [barValuePlugin]
  });
}

/* =========================
   Tables
========================= */

function renderProjectTable(rows) {
  const tbody = document.getElementById("projectTable");
  const count = document.getElementById("projectCount");

  if (!tbody) return;
  if (count) count.textContent = rows.length + " งาน";

  if (!rows.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="10" class="empty-state">ไม่พบข้อมูลโครงการ</td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = rows.map(projectRowTemplate).join("");
}

function renderSearchTable(rows) {
  const tbody = document.getElementById("searchTable");
  if (!tbody) return;

  if (!rows.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="10" class="empty-state">ไม่พบข้อมูลที่ค้นหา</td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = rows.map(projectRowTemplate).join("");
}

function projectRowTemplate(p) {
  const wbs = safeValue(p.wbs);

  return `
    <tr class="clickable" onclick="openProjectDetail('${escapeAttr(wbs)}')">
      <td>${priorityBadge(p.priority)}</td>
      <td>${escapeHtml(p.wbs)}</td>
      <td class="text-wrap">${escapeHtml(p.jobName)}</td>
      <td>${escapeHtml(p.owner)}</td>
      <td>${statusBadge(p.systemStatus, p.userStatus)}</td>
      <td>${metricBadge(p.costPercent, p.costStatus, wbs)}</td>
      <td>${metricBadge(p.materialPercent, p.materialStatus, wbs)}</td>
      <td>${metricBadge(p.documentPercent, p.documentStatus, wbs)}</td>
      <td>${metricBadge(p.timePercent, p.timeStatus, wbs)}</td>
      <td>${escapeHtml(p.readyToClose || p.closureStatus || "-")}</td>
    </tr>
  `;
}

function searchProjects() {
  const input = document.getElementById("projectSearch");
  const keyword = input ? input.value.trim().toLowerCase() : "";

  if (!keyword) {
    renderSearchTable(allProjects);
    return;
  }

  const filtered = allProjects.filter(function (p) {
    return [
      p.wbs,
      p.jobName,
      p.owner,
      p.province,
      p.systemStatus,
      p.userStatus,
      p.workType,
      p.mainIssue
    ].some(function (v) {
      return String(v || "").toLowerCase().includes(keyword);
    });
  });

  renderSearchTable(filtered);
}

function renderWorkQueue(rows) {
  const tbody = document.getElementById("workQueueTable");
  if (!tbody) return;

  if (!rows.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="7" class="empty-state">ไม่พบข้อมูล Work Queue</td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = rows.map(function (r) {
    return `
      <tr class="clickable" onclick="openProjectDetail('${escapeAttr(r.wbs)}')">
        <td>${priorityBadge(r.priority)}</td>
        <td>${escapeHtml(r.wbs)}</td>
        <td class="text-wrap">${escapeHtml(r.jobName)}</td>
        <td>${escapeHtml(r.owner)}</td>
        <td>${escapeHtml(r.mainIssue)}</td>
        <td class="text-wrap">${escapeHtml(r.action)}</td>
        <td>${escapeHtml(r.province)}</td>
      </tr>
    `;
  }).join("");
}

function renderAlertCenter(rows) {
  const tbody = document.getElementById("alertTable");
  if (!tbody) return;

  if (!rows.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="7" class="empty-state">ไม่พบข้อมูล Alert Center</td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = rows.map(function (r) {
    return `
      <tr class="clickable" onclick="openProjectDetail('${escapeAttr(r.wbs)}')">
        <td>${escapeHtml(r.alertType)}</td>
        <td>${priorityBadge(r.priority)}</td>
        <td>${escapeHtml(r.wbs)}</td>
        <td class="text-wrap">${escapeHtml(r.jobName)}</td>
        <td>${escapeHtml(r.owner)}</td>
        <td>${escapeHtml(r.issue)}</td>
        <td class="text-wrap">${escapeHtml(r.action)}</td>
      </tr>
    `;
  }).join("");
}

/* =========================
   Modal
========================= */

async function openProjectDetail(wbs) {
  const modal = document.getElementById("projectModal");
  const title = document.getElementById("modalTitle");
  const body = document.getElementById("modalBody");

  if (!modal || !title || !body) return;

  const cacheKey = normalizeKey(wbs);
  const localProject = getProjectFromLocal(wbs) || { wbs: wbs };

  selectedProject = localProject;

  // TURBO V6.1 FULL DETAIL:
  // 1) เปิด Modal ทันทีจาก ACTIVE_PROJECT
  // 2) แสดง placeholder ครบทุกส่วน
  // 3) โหลด Cost / Material / Document / Time แยก API แล้วแทนที่ทีละส่วน
  modal.classList.remove("hidden");
  title.textContent = "รายละเอียดงาน: " + (localProject.wbs || wbs);
  body.innerHTML = renderProjectDetailShell(localProject);

  if (detailCache.has(cacheKey)) {
    const cachedDetail = detailCache.get(cacheKey);
    const cachedProject = cachedDetail.project || localProject;
    selectedProject = cachedProject;
    body.innerHTML = renderProjectDetail(cachedProject, cachedDetail);
    return;
  }

  const detail = {
    success: true,
    project: localProject,
    cost: null,
    material: null,
    document: null,
    time: null,
    timeline: null,
    errors: [],
    cacheMode: "frontend-lazy-v6-1-full-detail",
    updatedAt: new Date()
  };

  loadDetailPart("cost", wbs, detail, function (data) {
    detail.cost = data;
    replaceDetailPart("cost", renderCostDetail(data));
  });

  loadDetailPart("material", wbs, detail, function (data) {
    detail.material = data;
    replaceDetailPart("material", renderMaterialDetail(data));
  });

  loadDetailPart("document", wbs, detail, function (data) {
    detail.document = data;
    replaceDetailPart("document", renderDocumentDetail(data));
  });

  loadDetailPart("time", wbs, detail, function (data) {
    detail.time = data;
    replaceDetailPart("time", renderTimeDetail(data));
  });

  loadDetailPart("timeline", wbs, detail, function (data) {
    detail.timeline = data;
    applyTimelineDetailToProject(localProject, data);
    replaceDetailPart("timeline", renderTimelineDetail(data, localProject));
  });

  // เก็บ cache หลังจากให้ API แต่ละส่วนมีเวลาตอบกลับเล็กน้อย
  // ถ้ากดย้ำเร็ว ๆ จะยังเห็น shell ทันที และส่วนที่โหลดแล้วจะขึ้นเร็ว
  setTimeout(function () {
    detailCache.set(cacheKey, detail);
  }, 1200);
}

function loadDetailPart(part, wbs, detail, onSuccess) {
  const actionMap = {
    cost: "costdetail",
    material: "materialdetail",
    document: "documentdetail",
    time: "timedetail",
    timeline: "timelinedetail"
  };

  const action = actionMap[part];
  if (!action) return;

  setDetailPartLoading(part);

  apiAction(action, { wbs: wbs })
    .then(function (raw) {
      const data = unwrapObject(raw);
      onSuccess(data);
    })
    .catch(function (err) {
      console.error("โหลดรายละเอียดส่วน " + part + " ไม่สำเร็จ", err);
      detail.errors.push(part + ": " + err.message);
      replaceDetailPart(part, renderDetailPartError(part, err.message, wbs));
    });
}

function replaceDetailPart(part, html) {
  const el = document.getElementById("detail-part-" + part);
  if (!el) return;
  el.outerHTML = html;
}

function renderDetailPartError(part, message, wbs) {
  const titleMap = {
    cost: "Cost Detail",
    material: "Material Pending",
    document: "Document Checklist",
    time: "Time Detail",
    timeline: "Project Timeline / Workflow"
  };

  return `
    <div class="detail-section card" id="detail-part-${escapeAttr(part)}">
      <h3>${escapeHtml(titleMap[part] || part)}</h3>
      <div class="empty-state">
        โหลดข้อมูลส่วนนี้ไม่สำเร็จ<br>
        ${escapeHtml(message)}<br><br>
        <button type="button" onclick="openProjectDetail('${escapeAttr(wbs)}')">ลองโหลดใหม่</button>
      </div>
    </div>
  `;
}

function renderModalLoading(wbs, project) {
  return `
    <div class="modal-loading">
      <div>
        <div class="loader-ring"></div>
        <div class="loading-title">กำลังโหลดรายละเอียดงาน</div>
        <div class="loading-sub">กำลังดึงข้อมูล Cost / Material / Document / Time</div>

        <div class="loading-mini-card">
          <strong>${escapeHtml(wbs)}</strong><br>
          ${escapeHtml(project ? project.jobName : "กรุณารอสักครู่...")}
        </div>
      </div>
    </div>
  `;
}

function getProjectFromLocal(wbs) {
  const key = normalizeKey(wbs);
  return allProjects.find(function (p) {
    return normalizeKey(p.wbs) === key;
  }) || null;
}

function normalizeKey(value) {
  return String(value || "").trim().toUpperCase();
}

function renderProjectDetailShell(project) {
  return `
    <div class="detail-grid">
      ${detailItem("WBS", project.wbs)}
      ${detailItem("ชื่องาน", project.jobName)}
      ${detailItem("ผู้รับผิดชอบ", project.owner)}
      ${detailItem("จังหวัด", project.province)}
      ${detailItem("สถานะระบบ", project.systemStatus)}
      ${detailItem("สถานะผู้ใช้", project.userStatus)}
      ${detailItem("Priority", project.priority)}
      ${detailItem("Ready", project.readyToClose || project.closureStatus)}
      ${detailItem("Cost", formatPercent(project.costPercent) + " / " + safeValue(project.costStatus))}
      ${detailItem("Material", formatPercent(project.materialPercent) + " / " + safeValue(project.materialStatus))}
      ${detailItem("Document", formatPercent(project.documentPercent) + " / " + safeValue(project.documentStatus))}
      ${detailItem("Time", formatPercent(project.timePercent) + " / " + safeValue(project.timeStatus))}
    </div>

    <div class="detail-section card">
      <h3>Main Issue</h3>
      <p>${escapeHtml(project.mainIssue || "-")}</p>
    </div>

    <div class="detail-section card">
      <h3>Recommended Action</h3>
      <p>${escapeHtml(project.action || "-")}</p>
    </div>

    ${renderProjectAiPanel(project.wbs)}

    ${renderProjectTimelineSummary(project)}
    ${renderMaterialWaitingSummary(project)}

    ${renderLazyDetailPlaceholder("timeline", "Project Timeline / Workflow")}
    ${renderLazyDetailPlaceholder("cost", "Cost Detail")}
    ${renderLazyDetailPlaceholder("material", "Material Pending")}
    ${renderLazyDetailPlaceholder("document", "Document Checklist")}
    ${renderLazyDetailPlaceholder("time", "Time Detail")}
  `;
}


function renderProjectTimelineSummary(project) {
  const timeline = project.timeline || getTimelineForWbs(project.wbs);
  if (!timeline && !project.a0Source && project.sapChangeCount === undefined && project.cpmChangeCount === undefined) {
    return "";
  }

  return `
    <div class="detail-section card">
      <h3>Project Timeline / Workflow</h3>
      <div class="timeline-summary-grid">
        ${timelineDetailChip("A0 ผ่านจาก", normalizeWorkflowSource(project.a0Source, timeline && timeline.source))}
        ${timelineDetailChip("SAP Change", safeValue((timeline && timeline.sapChangeCount) ?? project.sapChangeCount ?? 0) + " ครั้ง")}
        ${timelineDetailChip("CPM Change", safeValue((timeline && timeline.cpmChangeCount) ?? project.cpmChangeCount ?? 0) + " ครั้ง")}
        ${timelineDetailChip("Stage ปัจจุบัน", project.userStatus || (timeline && timeline.userStatus) || "-")}
      </div>
    </div>
  `;
}

function renderMaterialWaitingSummary(project) {
  const mw = project.materialWaiting || getMaterialWaitingForWbs(project.wbs);
  if (!mw) return "";

  const tagText = mw.mainMaterials || mw.pendingMaterials || "";
  const tags = tagText
    ? tagText.split(",").map(function (x) { return x.trim(); }).filter(Boolean).slice(0, 18)
    : [];

  return `
    <div class="detail-section card">
      <h3>Material Waiting C3</h3>
      <div class="timeline-summary-grid">
        ${timelineDetailChip("รอพัสดุแล้ว", safeValue(mw.waitingDays) + " วัน")}
        ${timelineDetailChip("รายการทั้งหมด", safeValue(mw.totalItems || "-") + " รายการ")}
        ${timelineDetailChip("รายการค้างจริง", safeValue(mw.pendingCount) + " รายการ")}
        ${timelineDetailChip("มูลค่าค้าง", formatMoney(mw.pendingValue || 0) + " บาท")}
        ${timelineDetailChip("Priority", mw.priority || "-")}
      </div>
      <div class="material-tags">
        ${tags.length ? tags.map(function (t) {
          return `<span class="material-tag">${escapeHtml(t)}</span>`;
        }).join("") : `<span class="material-tag">ไม่มีรายการพัสดุหลัก</span>`}
      </div>
    </div>
  `;
}

function timelineDetailChip(label, value) {
  return `
    <div class="timeline-chip">
      <div class="timeline-chip-label">${escapeHtml(label)}</div>
      <div class="timeline-chip-value">${escapeHtml(value)}</div>
    </div>
  `;
}



function applyTimelineDetailToProject(project, data) {
  if (!project || !data) return;

  const tl = data.timeline || null;
  const mw = data.materialWaiting || null;

  if (tl) {
    project.timeline = tl;
    project.a0Source = normalizeWorkflowSource(tl.a0Source, tl.source || project.a0Source || "");
    project.sapChangeCount = tl.sapChangeCount;
    project.cpmChangeCount = tl.cpmChangeCount;
  }

  if (mw) {
    project.materialWaiting = mw;
    project.isC3Waiting = true;
    project.c3WaitingDays = mw.waitingDays;
    project.c3TotalItems = mw.totalItems;
    project.c3PendingCount = mw.pendingCount;
    project.c3PendingValue = mw.pendingValue;
    project.c3MainMaterials = mw.mainItems || mw.mainMaterialSummary || mw.mainMaterials || mw.allItems || "";
  }
}

function renderTimelineDetail(data, project) {
  data = data || {};
  project = project || selectedProject || {};

  const tl = data.timeline || project.timeline || getTimelineForWbs(project.wbs) || {};
  const mw = data.materialWaiting || project.materialWaiting || getMaterialWaitingForWbs(project.wbs) || null;

  const a0Source = normalizeWorkflowSource(tl.a0Source, tl.source || project.a0Source || "");
  const sapCount = (tl.sapChangeCount !== undefined && tl.sapChangeCount !== "") ? tl.sapChangeCount : (project.sapChangeCount ?? 0);
  const cpmCount = (tl.cpmChangeCount !== undefined && tl.cpmChangeCount !== "") ? tl.cpmChangeCount : (project.cpmChangeCount ?? 0);
  const stageCurrent = tl.currentStage || tl.userStatus || project.userStatus || "-";
  const stageAge = (tl.stageAgeDays !== undefined && tl.stageAgeDays !== "") ? tl.stageAgeDays : "-";
  const projectAge = (tl.projectAgeDays !== undefined && tl.projectAgeDays !== "") ? tl.projectAgeDays : "-";
  const waitingDays = mw ? (mw.waitingDays || tl.materialWaitingDays || project.c3WaitingDays || 0) : (tl.materialWaitingDays || project.c3WaitingDays || 0);
  const totalItems = mw ? (mw.totalItems || project.c3TotalItems || "-") : (project.c3TotalItems || "-");
  const pendingCount = mw ? (mw.pendingCount || project.c3PendingCount || 0) : (project.c3PendingCount || 0);
  const pendingValue = mw ? (mw.pendingValue || project.c3PendingValue || 0) : (project.c3PendingValue || 0);
  const delayReason = tl.delayReason || (mw ? (mw.remark || "หยุดงานรอพัสดุ") : "-");
  const lastUser = tl.lastUser || "-";
  const startDate = tl.projectStartDate || "-";
  const updateText = getDataUpdateText();

  const materialText = (mw && (mw.mainItems || mw.mainMaterialSummary || mw.mainMaterials || mw.allItems || mw.materialItems)) || project.c3MainMaterials || "";
  const materialTags = String(materialText || "")
    .split(",")
    .map(function (x) { return x.trim(); })
    .filter(Boolean)
    .slice(0, 20);

  return `
    <div class="detail-section card" id="detail-part-timeline">
      <h3>Project Timeline / Workflow</h3>
      <p class="muted">ข้อมูลล่าสุดจากหลังบ้าน: ${escapeHtml(updateText)}</p>

      <div class="timeline-summary-grid">
        ${timelineDetailChip("รอพัสดุแล้ว", safeValue(waitingDays) + " วัน")}
        ${timelineDetailChip("Stage ปัจจุบัน", stageCurrent)}
        ${timelineDetailChip("Stage ค้าง", safeValue(stageAge) + " วัน")}
        ${timelineDetailChip("อายุโครงการ", safeValue(projectAge) + " วัน")}
        ${timelineDetailChip("A0 Source", a0Source)}
        ${timelineDetailChip("SAP Change", safeValue(sapCount) + " ครั้ง")}
        ${timelineDetailChip("CPM Change", safeValue(cpmCount) + " ครั้ง")}
        ${timelineDetailChip("ผู้เปลี่ยนล่าสุด", lastUser)}
        ${timelineDetailChip("วันเริ่มต้น", startDate)}
        ${timelineDetailChip("รายการทั้งหมด", safeValue(totalItems) + " รายการ")}
        ${timelineDetailChip("รายการค้างจริง", safeValue(pendingCount) + " รายการ")}
        ${timelineDetailChip("มูลค่าพัสดุค้าง", formatMoney(pendingValue || 0) + " บาท")}
        ${timelineDetailChip("Delay Reason", delayReason)}
      </div>

      <div class="material-tags">
        ${materialTags.length ? materialTags.map(function (t) {
          return `<span class="material-tag">${escapeHtml(t)}</span>`;
        }).join("") : `<span class="material-tag">ไม่มีข้อมูลพัสดุหลักที่ค้าง</span>`}
      </div>
    </div>
  `;
}

function renderLazyDetailPlaceholder(part, title) {
  return `
    <div class="detail-section card" id="detail-part-${escapeAttr(part)}">
      <h3>${escapeHtml(title)}</h3>
      <div class="modal-loading mini">
        <div>
          <div class="loader-ring small"></div>
          <div class="loading-title">กำลังโหลด ${escapeHtml(title)}</div>
          <div class="loading-sub">ระบบกำลังดึงข้อมูลเฉพาะส่วนนี้...</div>
        </div>
      </div>
    </div>
  `;
}

function setDetailPartLoading(part) {
  const el = document.getElementById("detail-part-" + part);
  if (!el) return;
}

function renderProjectDetail(project, detail) {
  return `
    <div class="detail-grid">
      ${detailItem("WBS", project.wbs)}
      ${detailItem("ชื่องาน", project.jobName)}
      ${detailItem("ผู้รับผิดชอบ", project.owner)}
      ${detailItem("จังหวัด", project.province)}
      ${detailItem("สถานะระบบ", project.systemStatus)}
      ${detailItem("สถานะผู้ใช้", project.userStatus)}
      ${detailItem("Priority", project.priority)}
      ${detailItem("Ready", project.readyToClose || project.closureStatus)}
      ${detailItem("Cost", formatPercent(project.costPercent) + " / " + safeValue(project.costStatus))}
      ${detailItem("Material", formatPercent(project.materialPercent) + " / " + safeValue(project.materialStatus))}
      ${detailItem("Document", formatPercent(project.documentPercent) + " / " + safeValue(project.documentStatus))}
      ${detailItem("Time", formatPercent(project.timePercent) + " / " + safeValue(project.timeStatus))}
    </div>

    <div class="detail-section card">
      <h3>Main Issue</h3>
      <p>${escapeHtml(project.mainIssue || "-")}</p>
    </div>

    <div class="detail-section card">
      <h3>Recommended Action</h3>
      <p>${escapeHtml(project.action || "-")}</p>
    </div>

    ${renderProjectAiPanel(project.wbs)}

    ${renderDetailSections(detail)}
  `;
}

function renderDetailSections(detail) {
  let html = "";

  if (detail.cost && detail.cost.items) html += renderCostDetail(detail.cost);
  if (detail.material && (detail.material.items || detail.material.allItems || detail.material.pendingItems)) html += renderMaterialDetail(detail.material);
  if (detail.document && detail.document.items) html += renderDocumentDetail(detail.document);
  if (detail.time) html += renderTimeDetail(detail.time);
  if (detail.timeline) html += renderTimelineDetail(detail.timeline, detail.project);

  return html;
}

function renderCostDetail(cost) {
  const rows = (cost.items || []).map(function (x) {
    return `
      <tr>
        <td>${escapeHtml(x.type)}</td>
        <td>${formatMoney(x.plan)}</td>
        <td>${formatMoney(x.actual)}</td>
        <td>${escapeHtml(x.percent)}</td>
        <td>${escapeHtml(x.status)}</td>
      </tr>
    `;
  }).join("");

  return `
    <div class="detail-section card" id="detail-part-cost">
      <h3>Cost Detail</h3>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>ประเภทค่าใช้จ่าย</th>
              <th>แผน</th>
              <th>เบิกจริง</th>
              <th>%</th>
              <th>สถานะ</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </div>
  `;
}


// =========================================
// V5.5.7C MATERIAL RETURN FRONTEND FIX - SINGLE RETURN BOX
// - แยก Movement 581 / RETURN ออกจากตารางเบิกใช้งาน
// - แสดงพัสดุส่งคืนเป็นกล่องแยก
// - ไม่ให้นับ RETURN เป็น "ครบ"
// =========================================

function toNumberMaterial_(value) {
  if (value === null || value === undefined || value === "") return 0;
  const n = Number(String(value).replace(/,/g, "").trim());
  return Number.isNaN(n) ? 0 : n;
}

function isReturnMaterialItem(item) {
  if (!item) return false;

  const movementType = String(item.movementType || item.movement || "").trim();
  const materialFlow = String(item.materialFlow || "").trim().toUpperCase();
  const flowLabel = String(item.flowLabel || item.status || "").trim();
  const requiredRaw = String(item.requiredRaw || "").trim();
  const requiredSigned = toNumberMaterial_(item.requiredSigned);
  const returnQty = toNumberMaterial_(item.returnQty);

  return movementType === "581" ||
    materialFlow === "RETURN" ||
    flowLabel === "พัสดุส่งคืน" ||
    requiredRaw.startsWith("-") ||
    requiredRaw.endsWith("-") ||
    requiredSigned < 0 ||
    returnQty > 0;
}

function uniqueMaterialItems(items) {
  const seen = new Set();

  return (items || []).filter(function (item) {
    const key = [
      safeValue(item.materialId),
      safeValue(item.wbs),
      safeValue(item.network),
      safeValue(item.reservationNo),
      safeValue(item.materialCode),
      safeValue(item.movementType),
      safeValue(item.requiredRaw)
    ].join("|");

    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function getReturnMaterialItems(material, allItemsRaw) {
  material = material || {};
  allItemsRaw = Array.isArray(allItemsRaw) ? allItemsRaw : [];

  let returnItems = [];

  if (Array.isArray(material.materialReturnItems) && material.materialReturnItems.length) {
    returnItems = returnItems.concat(material.materialReturnItems);
  }

  if (Array.isArray(material.returnItems) && material.returnItems.length) {
    returnItems = returnItems.concat(material.returnItems);
  }

  if (!returnItems.length) {
    returnItems = allItemsRaw.filter(isReturnMaterialItem);
  }

  return uniqueMaterialItems(returnItems).filter(isReturnMaterialItem);
}

function getIssueMaterialItems(material, allItemsRaw) {
  allItemsRaw = Array.isArray(allItemsRaw) ? allItemsRaw : [];
  return allItemsRaw.filter(function (item) {
    return !isReturnMaterialItem(item);
  });
}

function getPendingIssueMaterialItems(material, issueItems) {
  material = material || {};
  issueItems = Array.isArray(issueItems) ? issueItems : [];

  let pendingList = [];

  if (Array.isArray(material.materialPendingItems) && material.materialPendingItems.length) {
    pendingList = pendingList.concat(material.materialPendingItems);
  } else if (Array.isArray(material.pendingIssueItems) && material.pendingIssueItems.length) {
    pendingList = pendingList.concat(material.pendingIssueItems);
  } else if (Array.isArray(material.pendingItems) && material.pendingItems.length) {
    pendingList = pendingList.concat(material.pendingItems);
  } else {
    pendingList = issueItems.filter(function (x) {
      return toNumberMaterial_(x.issuePendingQty ?? x.pendingQty ?? x.remain) > 0;
    });
  }

  return uniqueMaterialItems(pendingList).filter(function (x) {
    return !isReturnMaterialItem(x) &&
      toNumberMaterial_(x.issuePendingQty ?? x.pendingQty ?? x.remain) > 0;
  });
}

function formatMaterialQty(value, unit) {
  const raw = safeValue(value);
  const u = safeValue(unit);
  if (u === "-") return raw;
  return raw + " " + u;
}

function getReturnQty(item) {
  const qty = toNumberMaterial_(item.returnQty || item.requiredQty || item.required || Math.abs(toNumberMaterial_(item.requiredSigned)));
  return qty;
}

function renderMaterialReturnDetail(returnItems, material) {
  returnItems = Array.isArray(returnItems) ? returnItems : [];
  if (!returnItems.length) return "";

  const returnQtyTotal = material.returnQtyTotal !== undefined
    ? toNumberMaterial_(material.returnQtyTotal)
    : returnItems.reduce(function (sum, x) {
        return sum + getReturnQty(x);
      }, 0);

  const returnValueTotal = material.returnValueTotal !== undefined
    ? toNumberMaterial_(material.returnValueTotal)
    : returnItems.reduce(function (sum, x) {
        return sum + toNumberMaterial_(x.returnValue);
      }, 0);

  const rows = returnItems.map(function (x) {
    const materialCode = safeValue(x.materialCode);
    const materialName = getMaterialDisplayName(x);
    const network = safeValue(x.network);
    const reservationNo = safeValue(x.reservationNo);
    const movementType = safeValue(x.movementType || "581");
    const qty = getReturnQty(x);
    const unit = safeValue(x.unit);
    const returnValue = toNumberMaterial_(x.returnValue);

    return `
      <tr class="row-return">
        <td><span class="material-code-text">${escapeHtml(materialCode)}</span></td>
        <td class="text-wrap">${escapeHtml(materialName)}</td>
        <td>${escapeHtml(network)}</td>
        <td>${escapeHtml(reservationNo)}</td>
        <td>${escapeHtml(movementType)}</td>
        <td>${escapeHtml(formatMaterialQty(qty, unit))}</td>
        <td>${formatMoney(returnValue)}</td>
        <td><span class="material-status return">พัสดุส่งคืน</span></td>
      </tr>
    `;
  }).join("");

  return `
    <div class="detail-section card material-return-card" id="detail-part-material-return">
      <div class="section-title-row">
        <div>
          <h3>พัสดุส่งคืน</h3>
          <p class="muted">
            รายการส่งคืน ${returnItems.length} รายการ /
            จำนวนส่งคืนรวม ${escapeHtml(returnQtyTotal)} /
            มูลค่าส่งคืนรวม ${formatMoney(returnValueTotal)} บาท
          </p>
          <div class="material-return-note">หมายเหตุ: รายการ Movement 581 / RETURN ไม่ถูกนับเป็นพัสดุค้างจริงหรือเบิกครบ</div>
        </div>
      </div>

      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>รหัสพัสดุ</th>
              <th>ชื่อพัสดุ</th>
              <th>Network</th>
              <th>เลขที่จอง</th>
              <th>Movement</th>
              <th>จำนวนส่งคืน</th>
              <th>มูลค่าส่งคืน</th>
              <th>สถานะ</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </div>
  `;
}

function renderMaterialDetail(material) {
  const wbs = material.wbs || (selectedProject && selectedProject.wbs) || "";
  const mw = getMaterialWaitingForWbs(wbs) || (selectedProject && selectedProject.materialWaiting) || null;
  const waitingDays = mw ? (mw.waitingDays || 0) : getMaterialWaitingDaysForWbs(wbs);

  // V5.5.7B: Backend ส่ง items/allItems รวม ISSUE + RETURN
  // ตาราง Material Detail หลักต้องแสดงเฉพาะ ISSUE/281 เท่านั้น
  // RETURN/581 ต้องแยกไปกล่อง "พัสดุส่งคืน"
  const allItemsRaw = Array.isArray(material.allItems) && material.allItems.length
    ? material.allItems
    : (Array.isArray(material.items) ? material.items : []);

  const returnItems = getReturnMaterialItems(material, allItemsRaw);
  const allItems = getIssueMaterialItems(material, allItemsRaw);

  const pendingList = getPendingIssueMaterialItems(material, allItems);

  const pendingQtyTotal = pendingList.reduce(function (sum, x) {
    return sum + toNumberMaterial_(x.issuePendingQty ?? x.pendingQty ?? x.remain);
  }, 0);

  const computedTotalItems = allItems.length || Number(material.issueItemsCount || 0);
  const computedPendingCount = pendingList.length || Number(material.pendingIssueCount || material.pendingCount || 0);
  const computedCompleteCount = Math.max(
    Number(material.completeCount || computedTotalItems - computedPendingCount),
    0
  );

  window.currentMaterialDetail = Object.assign({}, material, {
    items: allItems,
    allItems: allItems,
    pendingItems: pendingList,
    pendingIssueItems: pendingList,
    materialPendingItems: pendingList,
    returnItems: returnItems,
    materialReturnItems: returnItems
  });
  window.currentMaterialWaitingDays = waitingDays;

  const rows = allItems.map(function (x) {
    const pendingQty = toNumberMaterial_(x.issuePendingQty ?? x.pendingQty ?? x.remain);
    const statusText = pendingQty > 0 ? "ค้าง" : "ครบ";
    const statusClass = pendingQty > 0 ? "material-status pending" : "material-status complete";
    const materialCode = safeValue(x.materialCode);
    const materialName = getMaterialDisplayName(x);
    const unit = safeValue(x.unit);
    const requiredQty = x.issueRequiredQty !== undefined ? x.issueRequiredQty : x.requiredQty;
    const issuedQty = x.issueIssuedQty !== undefined ? x.issueIssuedQty : x.issuedQty;

    return `
      <tr class="${pendingQty > 0 ? "row-pending" : "row-complete"}">
        <td><span class="material-code-text">${escapeHtml(materialCode)}</span></td>
        <td class="text-wrap">${escapeHtml(materialName)}</td>
        <td>${escapeHtml(formatMaterialQty(requiredQty, unit))}</td>
        <td>${escapeHtml(formatMaterialQty(issuedQty, unit))}</td>
        <td>${escapeHtml(formatMaterialQty(pendingQty, unit))}</td>
        <td>${pendingQty > 0 && waitingDays ? escapeHtml(waitingDays + " วัน") : "-"}</td>
        <td>${formatMoney(x.issuePendingValue !== undefined ? x.issuePendingValue : x.pendingValue)}</td>
        <td><span class="${statusClass}">${statusText}</span></td>
      </tr>
    `;
  }).join("");

  return `
    <div class="detail-section card" id="detail-part-material">
      <div class="section-title-row">
        <div>
          <h3>Material Detail</h3>
          <p class="muted">
            รายการพัสดุเบิกใช้งาน ${computedTotalItems} รายการ /
            เบิกครบ ${computedCompleteCount} รายการ /
            ค้างจริง ${computedPendingCount} รายการ /
            พัสดุส่งคืน ${returnItems.length} รายการ /
            จำนวนค้างรวม ${pendingQtyTotal} /
            ค้างมาแล้ว ${waitingDays ? escapeHtml(waitingDays + " วัน") : "-"} /
            มูลค่าค้าง ${formatMoney(material.pendingIssueValue || material.pendingValue || 0)} บาท
          </p>
        </div>
        <button type="button" class="secondary-action" onclick="openPendingMaterialPopup()">
          ดูพัสดุค้างจริง ${computedPendingCount} รายการ
        </button>
      </div>

      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>รหัสพัสดุ</th>
              <th>ชื่อพัสดุ</th>
              <th>ต้องการ</th>
              <th>เบิกแล้ว</th>
              <th>ค้าง</th>
              <th>ค้างมาแล้ว</th>
              <th>มูลค่าค้าง</th>
              <th>สถานะ</th>
            </tr>
          </thead>
          <tbody>
            ${rows || `<tr><td colspan="8" class="empty-state">ไม่พบข้อมูลพัสดุเบิกใช้งาน</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function getMaterialDisplayName(item) {
  const code = safeValue(item.materialCode);
  const name = safeValue(item.materialName || item.materialDescription || item.description || item.materialText);

  // Core Rule: ชื่อพัสดุต้องไม่แสดงซ้ำเป็นรหัสพัสดุ
  if (!name || name === "-" || normalizeKey(name) === normalizeKey(code)) {
    return "(ไม่พบชื่อพัสดุจากข้อความวัสดุ SAP)";
  }
  return name;
}

function openPendingMaterialPopup() {
  const material = window.currentMaterialDetail || {};
  const waitingDays = window.currentMaterialWaitingDays || 0;
  const allItems = material.allItems || material.items || [];
  const issueItems = getIssueMaterialItems(material, allItems);
  const pendingList = getPendingIssueMaterialItems(material, issueItems);

  const rows = pendingList.map(function (x) {
    const pendingQty = toNumberMaterial_(x.issuePendingQty ?? x.pendingQty ?? x.remain);
    const materialCode = safeValue(x.materialCode);
    const materialName = getMaterialDisplayName(x);
    const unit = safeValue(x.unit);
    const requiredQty = x.issueRequiredQty !== undefined ? x.issueRequiredQty : x.requiredQty;
    const issuedQty = x.issueIssuedQty !== undefined ? x.issueIssuedQty : x.issuedQty;

    return `
      <tr>
        <td><span class="material-code-text">${escapeHtml(materialCode)}</span></td>
        <td class="text-wrap">${escapeHtml(materialName)}</td>
        <td>${escapeHtml(formatMaterialQty(requiredQty, unit))}</td>
        <td>${escapeHtml(formatMaterialQty(issuedQty, unit))}</td>
        <td>${escapeHtml(formatMaterialQty(pendingQty, unit))}</td>
        <td>${waitingDays ? escapeHtml(waitingDays + " วัน") : "-"}</td>
        <td>${formatMoney(x.issuePendingValue !== undefined ? x.issuePendingValue : x.pendingValue)}</td>
      </tr>
    `;
  }).join("");

  const popup = document.createElement("div");
  popup.id = "pendingMaterialPopup";
  popup.className = "mini-modal";
  popup.innerHTML = `
    <div class="mini-modal-box">
      <div class="mini-modal-head">
        <div>
          <h3>พัสดุค้างจริง</h3>
          <p class="muted">ค้าง ${pendingList.length} จาก ${issueItems.length || material.issueItemsCount || 0} รายการ / ค้างมาแล้ว ${waitingDays ? escapeHtml(waitingDays + " วัน") : "-"}</p>
        </div>
        <button type="button" onclick="closePendingMaterialPopup()">ปิด</button>
      </div>
      <div class="mini-modal-body">
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>รหัสพัสดุ</th>
                <th>ชื่อพัสดุ</th>
                <th>ต้องการ</th>
                <th>เบิกแล้ว</th>
                <th>ค้าง</th>
                <th>ค้างมาแล้ว</th>
                <th>มูลค่าค้าง</th>
              </tr>
            </thead>
            <tbody>${rows || `<tr><td colspan="7" class="empty-state">ไม่มีพัสดุค้างจริง</td></tr>`}</tbody>
          </table>
        </div>
      </div>
    </div>
  `;

  const old = document.getElementById("pendingMaterialPopup");
  if (old) old.remove();
  document.body.appendChild(popup);
}

function closePendingMaterialPopup() {
  const popup = document.getElementById("pendingMaterialPopup");
  if (popup) popup.remove();
}

// V5.3 STABLE: ยกเลิก Material History รายพัสดุชั่วคราว
// คงไว้เฉพาะ Material Detail = รายการทั้งหมด + ปุ่มดูเฉพาะรายการค้างจริง
function openMaterialItemDetailPopup(wbs, materialCode, network) {
  return false;
}

function closeMaterialItemDetailPopup() {
  const popup = document.getElementById("materialItemDetailPopup");
  if (popup) popup.remove();
}

function renderDocumentDetail(documentDetail) {
  const items = documentDetail.items || [];
  const wbs = documentDetail.wbs || "";

  const rows = items.map(function (x, index) {
    const currentStatus = String(x.status || "ยังไม่ตรวจ");

    return `
      <tr>
        <td>${escapeHtml(x.docCode)}</td>
        <td>${escapeHtml(x.category)}</td>
        <td class="text-wrap">${escapeHtml(x.documentName || x.docName)}</td>
        <td>
          <select
            class="doc-status-select checklist-control"
            data-row="${escapeAttr(x.row)}"
            data-doc-code="${escapeAttr(x.docCode)}"
            data-index="${index}"
            disabled
          >
            <option value="ยังไม่ตรวจ" ${currentStatus === "ยังไม่ตรวจ" ? "selected" : ""}>ยังไม่ตรวจ</option>
            <option value="ครบ" ${currentStatus === "ครบ" ? "selected" : ""}>ครบ</option>
            <option value="ขาด" ${currentStatus === "ขาด" ? "selected" : ""}>ขาด</option>
            <option value="ไม่เกี่ยวข้อง" ${currentStatus === "ไม่เกี่ยวข้อง" ? "selected" : ""}>ไม่เกี่ยวข้อง</option>
          </select>
        </td>
        <td>${escapeHtml(x.importance)}</td>
        <td>${escapeHtml(x.required)}</td>
        <td>
          <input
            class="doc-remark-input checklist-control"
            type="text"
            data-row="${escapeAttr(x.row)}"
            placeholder="หมายเหตุ"
            value="${escapeAttr(x.remark || "")}"
            disabled
          />
        </td>
      </tr>
    `;
  }).join("");

  return `
    <div class="detail-section card" id="detail-part-document">
      <h3>Document Checklist</h3>

      <p class="muted">
        เอกสารทั้งหมด ${documentDetail.total || items.length || 0} รายการ /
        เกี่ยวข้อง ${documentDetail.applicableTotal || items.length || 0} รายการ /
        ไม่เกี่ยวข้อง ${documentDetail.notApplicable || 0} รายการ /
        ผ่าน ${documentDetail.passCount || 0} รายการ /
        ยังไม่ครบ ${documentDetail.missing || 0} รายการ /
        ${documentDetail.documentPercent !== undefined ? "คิดเป็น " + formatPercent(documentDetail.documentPercent) : ""}
      </p>

      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>DocCode</th>
              <th>หมวด</th>
              <th>รายการเอกสาร</th>
              <th>สถานะ</th>
              <th>ความสำคัญ</th>
              <th>จำเป็น</th>
              <th>หมายเหตุ</th>
            </tr>
          </thead>
          <tbody>
            ${rows || `<tr><td colspan="7" class="empty-state">ไม่พบข้อมูลเอกสาร</td></tr>`}
          </tbody>
        </table>
      </div>

      <br>

      <div class="checklist-actions">
        <button type="button" onclick="openInlineChecklistEditor('${escapeAttr(wbs)}')" style="background:#16a34a;color:#fff;font-weight:700">
          ✅ ตรวจ / บันทึก Checklist ที่นี่
        </button>
        <button type="button" onclick="exportExcel()">
          📊 Export Excel
        </button>
        <button type="button" onclick="exportProjectPdf('${escapeAttr(wbs)}')">
          📄 Export PDF Checklist
        </button>
      </div>
    </div>
  `;
}

// PEA CARS+ CHECKLIST INLINE V2 — เปิดฟอร์มใน GitHub modal โดยไม่เปิดแท็บใหม่
// ใช้ Google Apps Script HTMLService + google.script.run ใน iframe เท่านั้น
// ไม่มีการส่ง savechecklist ผ่าน Public JSONP API
function openInlineChecklistEditor(wbs) {
  const key = String(wbs || (selectedProject && selectedProject.wbs) || "").trim();
  if (!key) { alert("ไม่พบรหัส WBS"); return; }
  const host = document.getElementById("detail-part-document");
  if (!host) { alert("ไม่พบส่วน Document Checklist"); return; }
  let base;
  try {
    base = new URL(getApiUrl());
    if (base.protocol !== "https:" || base.hostname !== "script.google.com" ||
        !/^\/macros\/s\/[^/]+\/exec\/?$/.test(base.pathname)) {
      throw new Error("Web App URL ไม่ถูกต้อง");
    }
  } catch (err) {
    alert("ไม่พบ URL ของ Apps Script Web App ที่ถูกต้อง: " + err.message);
    return;
  }
  base.search = "";
  base.searchParams.set("view", "checklistembed");
  base.searchParams.set("wbs", key);
  // หน้าฟอร์ม ChecklistEmbed ต้องติดตั้งและ deploy บน Apps Script ก่อนใช้งาน
  let existing = document.getElementById("peaChecklistInlinePanel");
  if (existing) existing.remove();
  const panel = document.createElement("section");
  panel.id = "peaChecklistInlinePanel";
  panel.style.cssText = "margin-top:14px;border:1px solid #475569;border-radius:12px;padding:12px;background:#0b1222";
  const heading = document.createElement("div");
  heading.style.cssText = "display:flex;justify-content:space-between;gap:10px;align-items:center;margin-bottom:10px";
  const label = document.createElement("strong");
  label.textContent = "ตรวจและบันทึกเอกสาร — " + key;
  label.style.cssText = "color:#f8fafc;overflow-wrap:anywhere";
  const close = document.createElement("button");
  close.type = "button";
  close.textContent = "ปิดแบบฟอร์ม";
  close.onclick = closeInlineChecklistEditor;
  heading.appendChild(label);
  heading.appendChild(close);
  const frame = document.createElement("iframe");
  frame.id = "peaChecklistInlineFrame";
  frame.title = "ตรวจและบันทึก Checklist " + key;
  frame.src = base.toString();
  frame.style.cssText = "width:100%;height:620px;border:0;border-radius:10px;background:#0f172a";
  frame.setAttribute("referrerpolicy", "no-referrer");
  panel.appendChild(heading);
  panel.appendChild(frame);
  host.appendChild(panel);
  panel.scrollIntoView({behavior:"smooth",block:"nearest"});
}
function closeInlineChecklistEditor() {
  const panel = document.getElementById("peaChecklistInlinePanel");
  if (panel) panel.remove();
}
// รับแจ้งหลังบันทึกจาก iframe เท่านั้น ไม่อนุญาตให้หน้าภายนอกสั่งบันทึก
window.addEventListener("message", function(evt) {
  const frame = document.getElementById("peaChecklistInlineFrame");
  if (!frame || evt.source !== frame.contentWindow) return;
  const msg = evt.data;
  if (!msg || msg.type !== "PEA_CARS_CHECKLIST_SAVED") return;
  const key = selectedProject && String(selectedProject.wbs || "").trim();
  if (key && String(msg.wbs || "").trim().toUpperCase() !== key.toUpperCase()) return;
  detailCache.delete(normalizeKey(key));
  clearFrontendCache();
  alert("บันทึก Checklist สำเร็จ กรุณากด Refresh เพื่อดึงผลสรุปล่าสุด");
});
// กันการเรียกฟังก์ชันเก่า: ไม่ส่งคำสั่งเขียนผ่าน Public API
function saveDocumentChecklistFromModal(wbs) {
  openInlineChecklistEditor(wbs);
}

function toggleChecklistEdit() {
  const controls = document.querySelectorAll(".checklist-control");

  if (!controls.length) {
    alert("ไม่พบรายการ Checklist");
    return;
  }

  const willEnable = Array.from(controls).some(function (control) {
    return control.disabled;
  });

  setChecklistControlsEnabled(willEnable);

  if (willEnable) {
    alert("เปิดโหมดตรวจเช็คแล้ว สามารถแก้ไขสถานะและหมายเหตุได้");
  }
}

function setChecklistControlsEnabled(enabled) {
  document.querySelectorAll(".checklist-control").forEach(function (control) {
    control.disabled = !enabled;
  });
}

function setAllChecklistStatus(status) {
  const selects = document.querySelectorAll(".doc-status-select");

  if (!selects.length) {
    alert("ไม่พบรายการ Checklist");
    return;
  }

  setChecklistControlsEnabled(true);

  selects.forEach(function (select) {
    select.value = status;
  });
}

function renderTimeDetail(time) {
  return `
    <div class="detail-section card" id="detail-part-time">
      <h3>Time Detail</h3>
      <div class="detail-grid">
        ${detailItem("Plan Time", time.planTime)}
        ${detailItem("Actual Time", time.actualTime)}
        ${detailItem("Time %", time.timePercent)}
        ${detailItem("Time Status", time.timeStatus)}
      </div>
    </div>
  `;
}

function closeModal() {
  const modal = document.getElementById("projectModal");
  if (modal) modal.classList.add("hidden");
}


/* =========================
   Project AI Analysis Panel
========================= */

function renderProjectAiPanel(wbs) {
  const safeWbs = escapeAttr(wbs || "");

  return `
    <div class="detail-section card ai-analysis-card" id="detail-part-ai">
      <div class="section-title-row ai-title-row">
        <div>
          <h3>AI วิเคราะห์งาน</h3>
          <p class="muted">กดปุ่มเพื่อให้ Gemini วิเคราะห์จากข้อมูลจริงของ WBS นี้ โดยใช้ Backend Decision จาก Code.gs</p>
        </div>
        <button type="button" class="secondary-action ai-action-btn" onclick="analyzeProjectFromModal('${safeWbs}')">
          ✨ วิเคราะห์ด้วย AI
        </button>
      </div>

      <div class="ai-status-row">
        <span class="ai-chip">Backend AI</span>
        <span class="ai-chip">Gemini 2.5 Flash</span>
        <span class="ai-chip">WBS: ${escapeHtml(wbs || "-")}</span>
      </div>

      <div id="projectAiResult" class="ai-result-box muted">
        ยังไม่ได้วิเคราะห์ กดปุ่ม “วิเคราะห์ด้วย AI” เพื่อดูสรุปสถานะ สาเหตุ และสิ่งที่ควรดำเนินการต่อ
      </div>
    </div>
  `;
}

async function analyzeProjectFromModal(wbs) {
  const resultBox = document.getElementById("projectAiResult");
  const btn = document.querySelector(".ai-action-btn");

  if (!wbs) {
    alert("ไม่พบ WBS สำหรับวิเคราะห์");
    return;
  }

  if (projectAiBusy) return;
  projectAiBusy = true;

  if (btn) {
    btn.disabled = true;
    btn.textContent = "กำลังวิเคราะห์...";
  }

  if (resultBox) {
    resultBox.classList.remove("ai-error");
    resultBox.classList.add("ai-loading");
    resultBox.innerHTML = `
      <div class="ai-loading-line">⏳ กำลังส่งข้อมูล WBS ${escapeHtml(wbs)} ให้ AI วิเคราะห์...</div>
      <div class="muted">โดยใช้ข้อมูล Cost / Material / Document / Time / Timeline จาก Backend</div>
    `;
  }

  try {
    const raw = await apiAction(getAssistantActionName_(), { wbs: wbs });
    const data = unwrapObject(raw);

    if (!data || data.success === false) {
      throw new Error((data && data.message) || "AI วิเคราะห์ไม่สำเร็จ");
    }

    if (resultBox) {
      resultBox.classList.remove("ai-loading");
      resultBox.innerHTML = renderProjectAiResult(data);
    }
  } catch (err) {
    console.error("AI วิเคราะห์งานไม่สำเร็จ", err);
    if (resultBox) {
      resultBox.classList.remove("ai-loading");
      resultBox.classList.add("ai-error");
      resultBox.innerHTML = `
        <strong>AI วิเคราะห์ไม่สำเร็จ</strong><br>
        ${escapeHtml(err.message || err)}<br>
        <span class="muted">ตรวจสอบว่า Code.gs มี action assistant และตั้งค่า GEMINI_API_KEY แล้ว</span>
      `;
    }
  } finally {
    projectAiBusy = false;
    if (btn) {
      btn.disabled = false;
      btn.textContent = "✨ วิเคราะห์ด้วย AI";
    }
  }
}

function renderProjectAiResult(data) {
  const flags = data.statusFlags || {};
  const flagItems = [
    ["ปิดงาน", flags.isClosedWork],
    ["ค่าใช้จ่าย", flags.isCostPass],
    ["เอกสาร", flags.isDocumentPass],
    ["พัสดุ", flags.isMaterialPass],
    ["เวลา", flags.isTimePass]
  ];

  return `
    <div class="ai-decision-row">
      <span class="ai-decision-label">Backend Decision</span>
      <span class="ai-decision-value ${getAiDecisionClass(data.backendDecision)}">
        ${escapeHtml(data.backendDecision || "-")}
      </span>
      <span class="ai-updated">${escapeHtml(formatDateTimeDisplay(data.updatedAt))}</span>
    </div>

    <div class="ai-flag-grid">
      ${flagItems.map(function (item) {
        return `
          <span class="ai-flag ${item[1] ? "pass" : "fail"}">
            ${item[1] ? "✅" : "⚠️"} ${escapeHtml(item[0])}
          </span>
        `;
      }).join("")}
    </div>

    <div class="ai-answer-text">${formatAiAnswer(data.result || "AI ไม่ส่งคำตอบกลับมา")}</div>
  `;
}

function getAssistantActionName_() {
  if (typeof CONFIG !== "undefined" && CONFIG.AI_ACTION) return CONFIG.AI_ACTION;
  return "assistant";
}

function getAiDecisionClass(decision) {
  const s = String(decision || "").toLowerCase();
  if (s.includes("ยังไม่พร้อม")) return "fail";
  if (s.includes("ปิดแล้ว") || s.includes("พร้อมปิด") || s === "พร้อม") return "pass";
  return "warn";
}

function formatAiAnswer(text) {
  return escapeHtml(text || "")
    .replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>")
    .replace(/\n/g, "<br>");
}

function formatDateTimeDisplay(value) {
  if (!value) return "";
  try {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return String(value);
    return d.toLocaleString("th-TH", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit"
    });
  } catch (err) {
    return String(value);
  }
}

/* =========================
   Export
========================= */

async function exportExcel() {
  try {
    const result = await apiAction("exportexcel");

    if (result && result.url) {
      window.open(result.url, "_blank");
    } else {
      alert("ไม่พบลิงก์ Export Excel");
    }
  } catch (err) {
    alert("Export Excel ไม่สำเร็จ: " + err.message);
  }
}

// V5.5.11 — PDF Checklist A4 PORTRAIT ONE PAGE: ใช้ข้อมูลอ่านอย่างเดียวจาก documentdetail
// ไม่เรียก exportpdf บน Public API ซึ่งถูกปิดไว้เพื่อความปลอดภัย
async function exportProjectPdf(wbs) {
  const key = String(wbs || (selectedProject && selectedProject.wbs) || "").trim();
  if (!key) {
    alert("ไม่พบ WBS สำหรับออกรายงาน Checklist");
    return;
  }

  // เปิดแท็บทันทีจากการกดปุ่ม เพื่อไม่ให้ Browser บล็อก popup หลัง await
  const printWindow = window.open("", "_blank");
  if (!printWindow) {
    alert("เบราว์เซอร์บล็อกหน้าพิมพ์ กรุณาอนุญาต Pop-ups สำหรับเว็บไซต์นี้แล้วลองใหม่");
    return;
  }

  const showMessage = function (message) {
    if (printWindow.closed) return;
    printWindow.document.open();
    printWindow.document.write('<!doctype html><html lang="th"><head><meta charset="utf-8"><title>Checklist ' +
      escapeHtml(key) + '</title><style>body{font:15px Tahoma,Arial,sans-serif;padding:28px;color:#172033}p{line-height:1.7}</style></head><body><h2>PEA CARS+ — Document Checklist</h2><p>' +
      escapeHtml(message) + '</p></body></html>');
    printWindow.document.close();
  };
  showMessage("กำลังโหลดข้อมูลเอกสารล่าสุดสำหรับ WBS " + key + " ...");

  try {
    // อ่านข้อมูลล่าสุด แทนการใช้ค่าจาก DOM ที่อาจยังโหลดไม่เสร็จ
    const raw = await apiAction("documentdetail", { wbs: key });
    const info = unwrapObject(raw);
    if (!info || !Array.isArray(info.items)) {
      throw new Error("API documentdetail ไม่ส่งรายการเอกสารกลับมา");
    }
    if (info.wbs && normalizeKey(info.wbs) !== normalizeKey(key)) {
      throw new Error("WBS ที่ได้รับจาก API ไม่ตรงกับงานที่เลือก");
    }
    if (printWindow.closed) return;

    const items = info.items;
    const project = (selectedProject && normalizeKey(selectedProject.wbs) === normalizeKey(key))
      ? selectedProject : getProjectFromLocal(key);
    const p = project || {};
    const count = items.length;
    const passed = items.filter(function (x) { return String(x.status || "").trim() === "ครบ"; }).length;
    const exempt = items.filter(function (x) { return String(x.status || "").trim() === "ไม่เกี่ยวข้อง"; }).length;
    const missing = items.filter(function (x) { return String(x.status || "").trim() === "ขาด"; }).length;
    const pending = items.filter(function (x) { return !["ครบ", "ไม่เกี่ยวข้อง", "ขาด"].includes(String(x.status || "").trim()); }).length;
    // ดึงชื่อผู้ตรวจจากรายการ Checklist จริง โดยไม่สมมติชื่อขึ้นเอง
    const auditors = Array.from(new Set(items.map(function (x) {
      return String(x.auditor || x.inspector || "").trim();
    }).filter(Boolean)));
    const auditorName = auditors.length ? auditors.join(", ") : "ยังไม่มีข้อมูลผู้ตรวจ";
    // ใช้วันที่ที่บันทึกจริงลง DOCUMENT_AUDIT (auditDate) ไม่ใช่วันที่กด Export หรือวันที่เครื่อง
    // Backend ส่ง auditDate เป็นข้อความแสดงผล จึงแสดงค่าที่บันทึกไว้ตรง ๆ เพื่อไม่แปลงปี พ.ศ. ซ้ำ
    const auditRecords = items.map(function (x) {
      return { name: String(x.auditor || x.inspector || "").trim(), date: String(x.auditDate || "").trim() };
    }).filter(function (x) { return x.date; });
    // เมื่อบันทึก Checklist ครบชุด ทุกแถวจะมีวันที่เดียวกัน; ถ้าเคยตรวจต่างรอบ ให้เลือกแถวล่าสุดที่มีข้อมูล
    const auditDate = auditRecords.length ? auditRecords[auditRecords.length - 1].date : "ยังไม่มีข้อมูลวันที่ตรวจ";
    const exportStamp = new Date().toLocaleString("th-TH", { timeZone: "Asia/Bangkok", dateStyle: "medium", timeStyle: "short" });
    const summaryField = function (label, value) {
      return '<div><span class="muted">' + escapeHtml(label) + '</span><strong>' + escapeHtml(value ?? "-") + '</strong></div>';
    };
    // แบบ 1 หน้า: ชื่อผู้ตรวจแสดงในหัวรายงานและช่องลงชื่อ ไม่กินพื้นที่ในทุกแถว
    const rows = items.map(function (x, i) {
      const status = String(x.status || "ยังไม่ตรวจ");
      const noteParts = [x.otherDoc, x.remark].filter(function (v) {
        return v !== null && v !== undefined && String(v).trim();
      });
      return '<tr><td class="center">' + (i + 1) + '</td>' +
        '<td>' + escapeHtml(x.docCode || "-") + '</td>' +
        '<td>' + escapeHtml(x.documentName || x.docName || "-") + '</td>' +
        '<td class="center">' + escapeHtml(status) + '</td>' +
        '<td class="center">' + escapeHtml(x.required || "-") + '</td>' +
        '<td>' + escapeHtml(noteParts.join(" / ") || "-") + '</td></tr>';
    }).join("");
    const html = `<!doctype html>
<html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Document Checklist - ${escapeHtml(key)}</title>
<style>
@page{size:A4 portrait;margin:7mm}
*{box-sizing:border-box}
html{font-synthesis:none}
body{margin:0;background:#eaf0f8;color:#172336;font-family:Tahoma,'Noto Sans Thai',Arial,sans-serif;font-size:12px}
/* Full-page print layout: use the actual paper area instead of shrinking the whole sheet. */
.sheet{width:196mm;min-height:280mm;margin:18px auto;padding:7mm;background:#fff;box-shadow:0 6px 24px #0002;border-radius:8px;display:flex;flex-direction:column}
header{display:flex;justify-content:space-between;align-items:flex-start;gap:9px;border-bottom:2px solid #54237f;padding-bottom:9px;margin-bottom:9px;flex-shrink:0}
h1{font-size:19px;line-height:1.3;color:#54237f;margin:0 0 3px;font-weight:800}
h2{font-size:12.5px;margin:10px 0 7px;color:#293648;flex-shrink:0}
.muted{color:#596879}.subtitle{font-size:10.8px;color:#53647c}.stamp{font-size:10px;white-space:nowrap;color:#526178;padding-top:3px}
.meta{display:grid;grid-template-columns:1fr 1fr;gap:3px 12px;margin:8px 0 9px;flex-shrink:0}
.meta>div{min-width:0;display:flex;gap:6px;align-items:baseline;border-bottom:1px dotted #d3dce7;padding:4px 0;font-size:11.3px;line-height:1.3}
.meta .muted{flex:none;min-width:76px}.meta strong{font-weight:700;overflow-wrap:anywhere}
.summary{display:flex;flex-wrap:wrap;gap:5px;margin:8px 0 9px;flex-shrink:0}
.chip{padding:5px 8px;background:#f1edf8;border:1px solid #ddd4ec;border-radius:5px;font-size:10.5px;font-weight:700;color:#43216b}
/* A fixed physical height expands all 23 rows evenly down the page. */
table{width:100%;height:181mm;border-collapse:collapse;table-layout:fixed;font-size:11.7px;line-height:1.35}
th,td{border:1px solid #bdc9d8;padding:5px 5px;vertical-align:middle;overflow-wrap:anywhere;word-break:normal}
th{background:#ebe4f5;color:#40215b;text-align:left;font-weight:800;padding-top:7px;padding-bottom:7px}
tbody tr{height:7.55mm}
.center{text-align:center}tbody tr:nth-child(even){background:#f8fafc}
.auditor-signature{margin:10px 0 0 auto;width:68%;text-align:right;font-size:11px;line-height:1.6;padding-top:5px;flex-shrink:0}
footer{font-size:9px;color:#64748b;border-top:1px solid #d6deea;margin-top:9px;padding-top:6px;line-height:1.35;flex-shrink:0}
.print-actions{max-width:196mm;margin:16px auto 0;display:flex;gap:10px;align-items:center;font-size:12px}
.print-actions button{background:#662382;color:#fff;border:0;border-radius:8px;padding:11px 16px;font-weight:700;cursor:pointer}
.print-actions span{color:#475569}
@media print{
 html,body{width:auto!important;background:#fff!important;margin:0!important;padding:0!important;-webkit-print-color-adjust:exact;print-color-adjust:exact}
 .sheet{width:196mm!important;min-height:279mm!important;margin:0!important;padding:0!important;box-shadow:none!important;border-radius:0!important;overflow:visible!important}
 .print-actions{display:none!important}
 thead{display:table-header-group}tr{break-inside:avoid;page-break-inside:avoid}
 .auditor-signature,footer{break-inside:avoid;page-break-inside:avoid}
}
/* Only dense text-heavy checklists use the fallback compact class. */
.sheet.compact table{height:auto;min-height:168mm;font-size:10.7px;line-height:1.25}
.sheet.compact tbody tr{height:6.8mm}
.sheet.compact th,.sheet.compact td{padding:3px 4px}
@media screen and (max-width:750px){.sheet{max-width:100%;width:auto;min-height:auto;margin:10px;padding:10px}.print-actions{padding:0 10px;flex-wrap:wrap}table{font-size:10px;height:auto}}
</style></head><body>
<div class="print-actions"><button type="button" onclick="printChecklistOnePage()">🖨️ พิมพ์ / Save as PDF (1 หน้า)</button><span>A4 แนวตั้ง • ตารางขยายเต็มหน้ากระดาษ • 23 รายการ</span></div>
<div class="sheet" id="checklistPrintSheet">
<header><div><h1>PEA CARS+ | รายงานตรวจสอบเอกสาร</h1><div class="subtitle">Document Checklist • กระดาษ A4 แนวตั้ง 1 หน้า</div></div><div class="stamp">ออกรายงาน ${escapeHtml(exportStamp)}</div></header>
<div class="meta">
${summaryField("WBS",key)}${summaryField("ชื่องาน",p.jobName || p.name || "-")}
${summaryField("ผู้รับผิดชอบ",p.owner || "-")}${summaryField("จังหวัด",p.province || "-")}
${summaryField("ผู้ตรวจเอกสาร",auditorName)}${summaryField("วันที่ตรวจและบันทึก",auditDate)}
${summaryField("สถานะ SAP / User",(p.systemStatus || "-") + " / " + (p.userStatus || "-"))}
</div>
<div class="summary"><span class="chip">ทั้งหมด ${count} รายการ</span><span class="chip">ครบ ${passed}</span><span class="chip">ไม่เกี่ยวข้อง ${exempt}</span><span class="chip">ขาด ${missing}</span><span class="chip">ยังไม่ตรวจ ${pending}</span></div>
<h2>ผลการตรวจเอกสาร (23 รายการตามข้อมูลจริง)</h2>
<table><colgroup><col style="width:5%"><col style="width:12%"><col style="width:49%"><col style="width:10%"><col style="width:10%"><col style="width:14%"></colgroup>
<thead><tr><th>#</th><th>DocCode</th><th>รายการเอกสาร</th><th>สถานะ</th><th>จำเป็น</th><th>หมายเหตุ</th></tr></thead>
<tbody>${rows || '<tr><td colspan="6">ไม่พบรายการเอกสาร</td></tr>'}</tbody></table>
<section class="auditor-signature"><div><strong>ผู้ตรวจเอกสาร:</strong> ${escapeHtml(auditorName)}</div><div><strong>วันที่ตรวจและบันทึก:</strong> ${escapeHtml(auditDate)}</div></section>
<footer>ข้อมูลผู้ตรวจและวันที่ตรวจนำมาจาก DOCUMENT_AUDIT ตามที่บันทึกในระบบ • รายงานนี้ไม่ได้ลงลายมือชื่ออิเล็กทรอนิกส์ • ไม่แก้ไข Google Sheets</footer>
</div>
<script>
// For ordinary 23-item checklists print at real size; do not zoom to 60%.
function printChecklistOnePage(){
  var sheet=document.getElementById('checklistPrintSheet');
  if(!sheet)return window.print();
  sheet.classList.remove('compact');
  // If unusually long remarks make the content taller than an A4 printable page,
  // compact row spacing only, keeping the font readable.
  var measure=document.createElement('div');
  measure.style.cssText='position:absolute;visibility:hidden;pointer-events:none;height:279mm;width:1px';
  document.body.appendChild(measure);
  var maxHeight=measure.getBoundingClientRect().height;
  measure.remove();
  // Measurement uses the same width and no padding as print layout.
  var originalPadding=sheet.style.padding;
  var originalMinHeight=sheet.style.minHeight;
  sheet.style.padding='0';
  sheet.style.minHeight='279mm';
  var actualHeight=sheet.scrollHeight;
  if(actualHeight>maxHeight+3){sheet.classList.add('compact');}
  sheet.style.padding=originalPadding;
  sheet.style.minHeight=originalMinHeight;
  window.requestAnimationFrame(function(){window.requestAnimationFrame(function(){window.print();});});
}
window.addEventListener('afterprint',function(){
  var sheet=document.getElementById('checklistPrintSheet');if(sheet)sheet.classList.remove('compact');
});
</script>
</body></html>`;
    printWindow.document.open();
    printWindow.document.write(html);
    printWindow.document.close();
    printWindow.focus();
  } catch (err) {
    console.error("PEA CARS+ PDF Checklist print failed", err);
    showMessage("สร้างหน้าพิมพ์ Checklist ไม่สำเร็จ: " + (err && err.message ? err.message : String(err)) + " — กรุณาตรวจการเชื่อมต่อ API แล้วลองใหม่");
  }
}

/* =========================
   AI Assistant
========================= */

async function askAssistant() {
  const input = document.getElementById("assistantInput");
  if (!input) return;

  const text = input.value.trim();
  if (!text || assistantBusy) return;

  addChatMessage("user", text);
  input.value = "";

  const wbs = extractWbsFromText(text);

  // ถ้าคำถามมี WBS ให้เรียก Backend AI จริงก่อน
  if (wbs) {
    assistantBusy = true;
    addChatMessage("bot", "⏳ กำลังวิเคราะห์ WBS " + wbs + " ด้วย AI จาก Backend...");

    try {
      const raw = await apiAction(getAssistantActionName_(), { wbs: wbs });
      const data = unwrapObject(raw);
      const answer = buildAssistantBackendAnswer(data);
      replaceLastBotMessage(answer);
    } catch (err) {
      console.error("Assistant backend AI failed", err);
      replaceLastBotMessage(
        "AI Backend วิเคราะห์ไม่สำเร็จ: " + (err.message || err) +
        "\n\nระบบจะแสดงสรุปแบบ Local ให้แทน:\n" +
        localAssistant(text)
      );
    } finally {
      assistantBusy = false;
    }
    return;
  }

  // ถ้าไม่มี WBS ใช้ Local Assistant เดิม เพื่อไม่ให้ฟีเจอร์เดิมพัง
  const answer = localAssistant(text);
  setTimeout(function () {
    addChatMessage("bot", answer);
  }, 250);
}

function addChatMessage(type, text) {
  const box = document.getElementById("chatBox");
  if (!box) return;

  const div = document.createElement("div");
  div.className = type === "user" ? "user-msg" : "bot-msg";
  div.innerHTML = escapeHtml(text).replace(/\n/g, "<br>");

  box.appendChild(div);
  box.scrollTop = box.scrollHeight;
}


function replaceLastBotMessage(text) {
  const box = document.getElementById("chatBox");
  if (!box) return;

  const messages = box.querySelectorAll(".bot-msg");
  const last = messages[messages.length - 1];

  if (!last) {
    addChatMessage("bot", text);
    return;
  }

  last.innerHTML = escapeHtml(text).replace(/\n/g, "<br>");
  box.scrollTop = box.scrollHeight;
}

function extractWbsFromText(text) {
  const raw = String(text || "").trim();
  if (!raw) return "";

  const project = allProjects.find(function (p) {
    const wbs = String(p.wbs || "").trim();
    return wbs && raw.toUpperCase().indexOf(wbs.toUpperCase()) !== -1;
  });

  if (project && project.wbs) return project.wbs;

  const match = raw.match(/[A-Z]-\d{2}-[A-Z]-[A-Z0-9]+\.\d{4}\.\d{2}\.\d/ig);
  return match && match[0] ? match[0].toUpperCase() : "";
}

function buildAssistantBackendAnswer(data) {
  if (!data || data.success === false) {
    return "AI Backend วิเคราะห์ไม่สำเร็จ: " + ((data && data.message) || "ไม่ทราบสาเหตุ");
  }

  const flags = data.statusFlags || {};
  const flagText = [
    "ปิดงาน: " + (flags.isClosedWork ? "ผ่าน" : "ไม่ผ่าน/ยังไม่ปิด"),
    "ค่าใช้จ่าย: " + (flags.isCostPass ? "PASS" : "FAIL"),
    "เอกสาร: " + (flags.isDocumentPass ? "PASS" : "FAIL"),
    "พัสดุ: " + (flags.isMaterialPass ? "PASS" : "FAIL"),
    "เวลา: " + (flags.isTimePass ? "PASS" : "FAIL")
  ].join(" | ");

  return [
    "ผลวิเคราะห์ AI สำหรับ " + (data.wbs || "-"),
    "Backend Decision: " + (data.backendDecision || "-"),
    flagText,
    "",
    data.result || "AI ไม่ส่งคำตอบกลับมา"
  ].join("\n");
}

function localAssistant(text) {
  const q = text.toLowerCase();

  const byWbs = allProjects.find(function (p) {
    return String(p.wbs || "").toLowerCase().includes(q) ||
      q.includes(String(p.wbs || "").toLowerCase());
  });

  if (byWbs) return projectSummaryText(byWbs);

  const byOwner = allProjects.filter(function (p) {
    return String(p.owner || "").toLowerCase().includes(q);
  });

  if (byOwner.length) return ownerSummaryText(byOwner);

  if (q.includes("c3") || q.includes("รอพัสดุ") || q.includes("หยุดงานรอพัสดุ")) {
    const list = allProjects.filter(isC3WaitingProject);

    return "งาน C3 รอพัสดุ " + list.length + " งาน\n" +
      list.slice(0, 10).map(function (p, i) {
        const mw = getMaterialWaitingForWbs(p.wbs);
        return (i + 1) + ") " + p.wbs +
          " / รอ " + safeValue((mw && mw.waitingDays) || p.c3WaitingDays) + " วัน" +
          " / " + safeValue((mw && mw.mainMaterials) || p.c3MainMaterials || "");
      }).join("\n");
  }

  if (q.includes("ติดพัสดุ")) {
    const list = allProjects.filter(hasMaterialIssue);

    return "งานติดพัสดุ " + list.length + " งาน\n" +
      list.slice(0, 10).map(function (p, i) {
        return (i + 1) + ") " + p.wbs + " " + formatPercent(p.materialPercent);
      }).join("\n");
  }

  if (q.includes("ติดเอกสาร")) {
    const list = allProjects.filter(hasDocumentIssue);

    return "งานติดเอกสาร " + list.length + " งาน\n" +
      list.slice(0, 10).map(function (p, i) {
        return (i + 1) + ") " + p.wbs;
      }).join("\n");
  }

  if (q.includes("ติดค่าใช้จ่าย") || q.includes("ค่าใช้จ่าย")) {
    const list = allProjects.filter(hasCostIssue);

    return "งานติดค่าใช้จ่าย " + list.length + " งาน\n" +
      list.slice(0, 10).map(function (p, i) {
        return (i + 1) + ") " + p.wbs + " " + formatPercent(p.costPercent);
      }).join("\n");
  }

  if (q.includes("ติด time") || q.includes("ติดไทม์") || q.includes("time")) {
    const list = allProjects.filter(hasTimeIssue);

    return "งานติด Time " + list.length + " งาน\n" +
      list.slice(0, 10).map(function (p, i) {
        return (i + 1) + ") " + p.wbs + " " + formatPercent(p.timePercent);
      }).join("\n");
  }

  if (q.includes("พร้อมปิด")) {
    const list = allProjects.filter(isReadyProject);

    return "งานพร้อมปิด " + list.length + " งาน\n" +
      list.slice(0, 10).map(function (p, i) {
        return (i + 1) + ") " + p.wbs + " - " + p.jobName;
      }).join("\n");
  }

  return "ยังไม่พบข้อมูลจากคำถามนี้";
}

function projectSummaryText(p) {
  return `
พบงาน ${p.wbs}

${p.jobName}

ผู้รับผิดชอบ: ${p.owner}
สถานะ: ${p.systemStatus || "-"} / ${p.userStatus || "-"}

Cost: ${formatPercent(p.costPercent)} / ${p.costStatus || "-"}
Material: ${formatPercent(p.materialPercent)} / ${p.materialStatus || "-"}
Document: ${formatPercent(p.documentPercent)} / ${p.documentStatus || "-"}
Time: ${formatPercent(p.timePercent)} / ${p.timeStatus || "-"}

ปัญหาหลัก: ${p.mainIssue || "-"}
Priority: ${p.priority || "-"}
${isC3WaitingProject(p) ? "\nC3 รอพัสดุ: " + safeValue((getMaterialWaitingForWbs(p.wbs) || {}).waitingDays || p.c3WaitingDays) + " วัน" : ""}
  `.trim();
}

function ownerSummaryText(list) {
  const owner = list[0].owner || "-";
  const notReady = list.filter(isNotReadyProject);

  return `
พบงานของ ${owner} จำนวน ${list.length} งาน
ยังไม่พร้อม ${notReady.length} งาน

งานเร่งด่วน:
${notReady.slice(0, 8).map(function (p, i) {
    return (i + 1) + ") " + p.wbs + " - " + (p.mainIssue || "-");
  }).join("\n")}
  `.trim();
}

/* =========================
   UI Helpers
========================= */

function priorityBadge(priority) {
  const p = String(priority || "-").toUpperCase();

  let cls = "badge-p3";

  if (p === "P1") cls = "badge-p1";
  if (p === "P2") cls = "badge-p2";
  if (p === "P3") cls = "badge-p3";
  if (p === "P4") cls = "badge-p4";

  return `<span class="badge ${cls}">${escapeHtml(p)}</span>`;
}

function statusBadge(systemStatus, userStatus) {
  const sys = String(systemStatus || "-").toUpperCase();
  const usr = String(userStatus || "-").toUpperCase();

  let cls = "";

  if (sys === "REL") cls = "status-rel";
  if (sys === "TECO") cls = "status-teco";
  if (sys === "CLSD") cls = "status-clsd";

  return `<span class="status-pill ${cls}">${escapeHtml(sys)} / ${escapeHtml(usr)}</span>`;
}

function metricBadge(value, status, wbs) {
  const s = String(status || "-").toUpperCase();

  let cls = "metric-warning";

  if (isPassStatus(s)) {
    cls = "metric-pass";
  } else if (s === "FAIL" || s === "NO" || s === "-") {
    cls = "metric-fail";
  }

  return `
    <span
      class="metric-pill ${cls}"
      onclick="event.stopPropagation(); openProjectDetail('${escapeAttr(wbs)}')"
      title="คลิกเพื่อดูรายละเอียด"
    >
      ${escapeHtml(formatPercent(value))} / ${escapeHtml(status || "-")}
    </span>
  `;
}

function detailItem(label, value) {
  return `
    <div class="detail-item">
      <div class="detail-label">${escapeHtml(label)}</div>
      <div class="detail-value">${escapeHtml(safeValue(value))}</div>
    </div>
  `;
}

/* =========================
   Format Helpers
========================= */

function safeValue(value) {
  if (value === null || value === undefined || value === "") return "-";
  return value;
}

function formatPercent(value) {
  if (value === null || value === undefined || value === "") return "-";

  if (typeof value === "number") {
    if (value <= 1) return (value * 100).toFixed(2) + "%";
    return value.toFixed(2) + "%";
  }

  const text = String(value);

  if (text.includes("%")) return text;

  const n = Number(text);

  if (!Number.isNaN(n)) return n.toFixed(2) + "%";

  return text;
}

function formatMoney(value) {
  const n = Number(String(value || 0).replace(/,/g, ""));

  if (Number.isNaN(n)) return "0.00";

  return n.toLocaleString("th-TH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

function isPassStatus(value) {
  const s = String(value || "").trim().toUpperCase();

  return s === "PASS" ||
    s === "ผ่าน" ||
    s === "YES" ||
    s === "ครบ";
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function escapeAttr(value) {
  return escapeHtml(value).replaceAll("`", "");
}

if (typeof window !== "undefined") {
  window.analyzeProjectFromModal = analyzeProjectFromModal;
}

/* ==========================================================
   PEA CARS+ V5.5.4B API Resilience / Offline Cache Integrated
   Purpose:
   - ไม่เด้ง alert ตอน init timeout
   - ใช้ localStorage เก็บ init ล่าสุดแบบข้าม session / มือถือปิดเปิดใหม่ยังอยู่
   - ถ้ามี Offline Cache ให้แสดง Dashboard ทันทีก่อน แล้ว refresh API เบื้องหลัง
   - ถ้า API ล้ม แต่มี cache ให้ใช้ cache ต่อ
   - ถ้า API ล้มและไม่มี cache ให้แสดงกล่องแจ้งเตือนในหน้าเว็บแทน popup
   - Refresh / Save Checklist จะไม่ล้าง Offline Cache หลักทิ้ง
========================================================== */
(function () {
  var V554B_VERSION = "V5.5.4B-API-RESILIENCE-OFFLINE-CACHE-INTEGRATED";
  var INIT_CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // 7 วัน
  var LAZY_CACHE_MAX_AGE_MS = 6 * 60 * 60 * 1000;      // 6 ชั่วโมง
  var RETRY_DELAYS_MS = [0, 1800, 4200];

  function v554bText_(value) {
    return value === null || value === undefined ? "" : String(value);
  }

  function v554bEscape_(value) {
    return v554bText_(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/\"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function v554bSleep_(ms) {
    return new Promise(function (resolve) {
      window.setTimeout(resolve, ms || 0);
    });
  }

  function v554bStorage_() {
    var stores = [];
    try { stores.push(window.localStorage); } catch (err1) {}
    try { stores.push(window.sessionStorage); } catch (err2) {}

    for (var i = 0; i < stores.length; i++) {
      var s = stores[i];
      if (!s) continue;
      try {
        var key = "PEA_CARS_V554B_STORAGE_TEST";
        s.setItem(key, "1");
        s.removeItem(key);
        return s;
      } catch (err3) {}
    }
    return null;
  }

  function v554bApiUrl_() {
    try {
      if (typeof CONFIG !== "undefined" && CONFIG.API_URL) return CONFIG.API_URL;
      if (window.CONFIG && window.CONFIG.API_URL) return window.CONFIG.API_URL;
    } catch (err) {}
    return "";
  }

  function v554bApiHash_() {
    var apiUrl = v554bApiUrl_();
    var h = 0;
    for (var i = 0; i < apiUrl.length; i++) {
      h = ((h << 5) - h + apiUrl.charCodeAt(i)) | 0;
    }
    return Math.abs(h || 0);
  }

  function v554bBaseKey_() {
    return "PEA_CARS_V554B_" + v554bApiHash_();
  }

  function v554bKey_(name) {
    return v554bBaseKey_() + "_" + String(name || "default");
  }

  function v554bGetRaw_(name) {
    var s = v554bStorage_();
    if (!s) return null;
    try {
      var raw = s.getItem(v554bKey_(name));
      return raw ? JSON.parse(raw) : null;
    } catch (err) {
      return null;
    }
  }

  function v554bSetRaw_(name, data) {
    var s = v554bStorage_();
    if (!s || !data) return;
    try {
      s.setItem(v554bKey_(name), JSON.stringify({
        version: V554B_VERSION,
        createdAt: Date.now(),
        data: data
      }));
    } catch (err1) {
      try {
        v554bClearCache_(false, { keepInit: true });
        s.setItem(v554bKey_(name), JSON.stringify({
          version: V554B_VERSION,
          createdAt: Date.now(),
          data: data
        }));
      } catch (err2) {
        console.warn("[PEA CARS+ V5.5.4B] cache write skipped", err2);
      }
    }
  }

  function v554bGetData_(name, maxAgeMs, allowStale) {
    var item = v554bGetRaw_(name);
    if (!item || !item.data) return null;

    var age = Date.now() - Number(item.createdAt || 0);
    var maxAge = Number(maxAgeMs || INIT_CACHE_MAX_AGE_MS);

    if (!allowStale && (age < 0 || age > maxAge)) {
      return null;
    }

    item.data.frontendCached = true;
    item.data.offlineSavedAt = item.createdAt;
    item.data.cacheSource = age > maxAge ? "browser-offline-stale" : "browser-offline-cache";
    return item.data;
  }

  function v554bClearCache_(showLog, options) {
    options = options || {};
    var stores = [];
    try { stores.push(window.localStorage); } catch (err1) {}
    try { stores.push(window.sessionStorage); } catch (err2) {}

    var removed = 0;
    stores.forEach(function (s) {
      if (!s) return;
      var keys = [];
      for (var i = 0; i < s.length; i++) {
        var key = s.key(i);
        if (!key) continue;
        var isOurKey = key.indexOf(v554bBaseKey_()) === 0 || key.indexOf("PEA_CARS_") === 0;
        if (!isOurKey) continue;
        if (options.keepInit && (key.indexOf("_init") >= 0 || key.indexOf("OFFLINE_INIT") >= 0)) continue;
        keys.push(key);
      }
      keys.forEach(function (key) {
        s.removeItem(key);
        removed++;
      });
    });

    if (showLog !== false) console.log("PEA CARS+ cache cleared:", removed, "items");
  }

  function v554bSavedAtText_(ms) {
    try {
      return new Date(Number(ms || Date.now())).toLocaleString("th-TH");
    } catch (err) {
      return "ไม่ทราบเวลา";
    }
  }

  function v554bInjectStyle_() {
    if (document.getElementById("peaCarsV554BStyle")) return;

    var style = document.createElement("style");
    style.id = "peaCarsV554BStyle";
    style.textContent = `
      .pea-v554b-status {
        margin-top: 8px;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 7px 11px;
        border-radius: 999px;
        border: 1px solid rgba(148, 163, 184, 0.25);
        background: rgba(15, 23, 42, 0.70);
        color: #cbd5e1;
        font-size: 12px;
        font-weight: 800;
        max-width: 100%;
      }
      .pea-v554b-status.online {
        border-color: rgba(34, 197, 94, 0.38);
        background: rgba(22, 163, 74, 0.12);
        color: #bbf7d0;
      }
      .pea-v554b-status.offline {
        border-color: rgba(245, 158, 11, 0.42);
        background: rgba(245, 158, 11, 0.13);
        color: #fde68a;
      }
      .pea-v554b-status.error {
        border-color: rgba(248, 113, 113, 0.44);
        background: rgba(239, 68, 68, 0.13);
        color: #fecaca;
      }
      .pea-v554b-no-data {
        grid-column: 1 / -1;
        padding: 18px;
        border-radius: 18px;
        border: 1px solid rgba(248, 113, 113, .35);
        background: rgba(127, 29, 29, .16);
      }
      .pea-v554b-no-data h3 { margin: 0 0 8px; color: #fecaca; }
      .pea-v554b-no-data p { margin: 4px 0; color: #cbd5e1; }
    `;
    document.head.appendChild(style);
  }

  function v554bSetStatus_(mode, message) {
    v554bInjectStyle_();

    var lastUpdate = document.getElementById("lastUpdate");
    if (!lastUpdate) return;

    var chip = document.getElementById("peaCarsV554BStatus");
    if (!chip) {
      chip = document.createElement("div");
      chip.id = "peaCarsV554BStatus";
      lastUpdate.insertAdjacentElement("afterend", chip);
    }

    chip.className = "pea-v554b-status " + (mode || "");
    chip.innerHTML = v554bEscape_(message || "");
  }

  function v554bUnwrapInit_(raw) {
    if (typeof unwrapObject === "function") return unwrapObject(raw);
    if (raw && raw.data && typeof raw.data === "object") return raw.data;
    return raw || {};
  }

  function v554bApplyInit_(rawInit, meta) {
    meta = meta || {};
    var init = v554bUnwrapInit_(rawInit);

    allProjects = init.projects || [];
    workQueue = init.workQueue || [];
    alertCenter = init.alerts || [];
    materialWaiting = typeof normalizeMaterialWaitingRows === "function"
      ? normalizeMaterialWaitingRows(init.materialWaiting || init.materialWaitingC3 || init.c3Waiting || [])
      : (init.materialWaiting || init.materialWaitingC3 || init.c3Waiting || []);
    projectTimeline = typeof normalizeTimelineRows === "function"
      ? normalizeTimelineRows(init.projectTimeline || init.timeline || [])
      : (init.projectTimeline || init.timeline || []);

    dataUpdateInfo = init.dataUpdate || init.dataUpdateInfo ||
      (init.dashboard && init.dashboard.dataUpdate) ||
      (init.dashboard && init.dashboard.lastDataUpdate) ||
      init.lastDataUpdate || init.updatedAt || meta.savedAt || null;

    if (typeof enrichProjectsWithC3Info === "function") enrichProjectsWithC3Info();

    var dashboard = typeof buildDashboardFromProjects === "function"
      ? buildDashboardFromProjects(allProjects, init.dashboard || {})
      : (init.dashboard || { total: allProjects.length });

    if (typeof renderKpi === "function") renderKpi(dashboard);
    if (typeof renderCharts === "function") renderCharts(dashboard);
    activeDashboardFilter = "all";
    if (typeof renderProjectTable === "function") renderProjectTable(allProjects);
    if (typeof renderSearchTable === "function") renderSearchTable(allProjects);
    if (typeof renderWorkQueue === "function") renderWorkQueue(workQueue);
    if (typeof renderAlertCenter === "function") renderAlertCenter(alertCenter);
    if (typeof renderLastUpdate === "function") renderLastUpdate();

    if (meta.offline) {
      v554bSetStatus_("offline", "📦 ใช้ข้อมูลล่าสุดในเครื่อง เวลา " + v554bSavedAtText_(meta.savedAt) + " / API กำลังลองเชื่อมต่อใหม่");
    } else if (meta.background) {
      v554bSetStatus_("online", "✅ อัปเดตข้อมูลสดสำเร็จ " + new Date().toLocaleString("th-TH"));
    } else {
      v554bSetStatus_("online", "✅ โหลดข้อมูลสดสำเร็จ " + new Date().toLocaleString("th-TH"));
    }
  }

  async function v554bApiActionRetry_(action, params, retryCount) {
    retryCount = Number(retryCount || (typeof CONFIG !== "undefined" && CONFIG.API_RETRY_COUNT) || 3) || 3;
    var lastErr = null;

    for (var i = 0; i < retryCount; i++) {
      if (RETRY_DELAYS_MS[i]) await v554bSleep_(RETRY_DELAYS_MS[i]);
      try {
        v554bSetStatus_("", "🔄 กำลังเชื่อมต่อ API " + action + " รอบที่ " + (i + 1) + "/" + retryCount + "...");
        return await apiAction(action, params || {});
      } catch (err) {
        lastErr = err;
        console.warn("[PEA CARS+ V5.5.4B] API retry failed", action, i + 1, err);
      }
    }

    throw lastErr || new Error("API timeout: " + action);
  }

  async function v554bRefreshInitInBackground_() {
    try {
      var fresh = await v554bApiActionRetry_("init", {}, 3);
      v554bSetRaw_("init", fresh);
      v554bApplyInit_(fresh, { background: true });
      if (typeof loadLazyDashboardLists === "function") loadLazyDashboardLists({ forceRefresh: false });
    } catch (err) {
      var offlineItem = v554bGetRaw_("init");
      v554bSetStatus_("offline", "📦 API ยังไม่ตอบ ใช้ข้อมูลล่าสุดในเครื่องต่อ เวลา " + v554bSavedAtText_(offlineItem && offlineItem.createdAt));
    }
  }

  function v554bShowNoData_(err) {
    var message = "โหลด API ไม่สำเร็จ และเครื่องนี้ยังไม่มี Offline Cache";
    v554bSetStatus_("error", "⚠️ " + message + (err && err.message ? " : " + err.message : ""));

    var kpi = document.getElementById("kpiGrid");
    if (kpi) {
      kpi.innerHTML = `
        <div class="pea-v554b-no-data">
          <h3>ยังโหลดข้อมูลไม่ได้</h3>
          <p>${v554bEscape_(message)}</p>
          <p>กด Refresh อีกครั้ง หรือเปิดจากเครื่องที่เคยโหลดข้อมูลสำเร็จแล้วอย่างน้อย 1 ครั้ง</p>
        </div>
      `;
    }

    if (typeof renderProjectTable === "function") renderProjectTable([]);
    if (typeof renderSearchTable === "function") renderSearchTable([]);
  }

  async function v554bLoadAllData_(options) {
    options = options || {};

    try {
      if (typeof setLoading === "function") setLoading(true);
      if (typeof detailCache !== "undefined" && detailCache && detailCache.clear) detailCache.clear();

      var offlineItem = v554bGetRaw_("init");

      // เปิดเว็บปกติ: ถ้ามี Offline Cache ให้แสดงทันที ไม่ต้องรอ Apps Script
      if (!options.forceRefresh && offlineItem && offlineItem.data) {
        v554bApplyInit_(offlineItem.data, { offline: true, savedAt: offlineItem.createdAt });
        if (typeof setLoading === "function") setLoading(false);
        v554bRefreshInitInBackground_();
        return;
      }

      // Refresh หรือเครื่องยังไม่มี cache: พยายามดึงข้อมูลสด
      var fresh = await v554bApiActionRetry_("init", {}, 3);
      v554bSetRaw_("init", fresh);
      v554bApplyInit_(fresh, {});

      if (typeof loadLazyDashboardLists === "function") {
        loadLazyDashboardLists({ forceRefresh: !!options.forceRefresh });
      }
    } catch (err) {
      console.error(err);
      var fallback = v554bGetRaw_("init");
      if (fallback && fallback.data) {
        v554bApplyInit_(fallback.data, { offline: true, savedAt: fallback.createdAt });
      } else {
        v554bShowNoData_(err);
      }
    } finally {
      if (typeof setLoading === "function") setLoading(false);
    }
  }

  async function v554bGetInitDataWithFrontendCache_(forceRefresh) {
    lastInitLoadedFromFrontendCache = false;

    if (!forceRefresh) {
      var cached = v554bGetData_("init", INIT_CACHE_MAX_AGE_MS, true);
      if (cached) {
        lastInitLoadedFromFrontendCache = true;
        return cached;
      }
    }

    try {
      var fresh = await v554bApiActionRetry_("init", {}, 3);
      v554bSetRaw_("init", fresh);
      return fresh;
    } catch (err) {
      var stale = v554bGetData_("init", INIT_CACHE_MAX_AGE_MS, true);
      if (stale) {
        lastInitLoadedFromFrontendCache = true;
        return stale;
      }
      throw err;
    }
  }

  async function v554bApiActionCached_(action, params, options) {
    params = params || {};
    options = options || {};
    var name = "api_" + action + "_" + JSON.stringify(params || {});
    var ttl = options.type === "lazy" ? LAZY_CACHE_MAX_AGE_MS : INIT_CACHE_MAX_AGE_MS;

    if (!options.forceRefresh) {
      var cached = v554bGetData_(name, ttl, false);
      if (cached) return cached;
    }

    try {
      var fresh = await apiAction(action, params);
      v554bSetRaw_(name, fresh);
      return fresh;
    } catch (err) {
      var stale = v554bGetData_(name, ttl, true);
      if (stale) return stale;
      throw err;
    }
  }

  function v554bReplaceProjectInCache_(wbs, updatedProject) {
    if (!wbs || !updatedProject) return null;

    var item = v554bGetRaw_("init");
    if (!item || !item.data) return null;

    var init = item.data;
    var list = Array.isArray(init.projects) ? init.projects : [];
    var key = v554bText_(wbs).trim().toUpperCase();
    var replaced = false;

    init.projects = list.map(function (p) {
      var pwbs = v554bText_(p && (p.wbs || p.WBS)).trim().toUpperCase();
      if (pwbs === key) {
        replaced = true;
        return Object.assign({}, p, updatedProject);
      }
      return p;
    });

    if (!replaced) init.projects.push(updatedProject);

    if (typeof buildDashboardFromProjects === "function") {
      init.dashboard = buildDashboardFromProjects(init.projects, init.dashboard || {});
    }
    init.updatedAt = new Date().toISOString();
    v554bSetRaw_("init", init);
    return init;
  }

  // ปิดการส่ง savechecklist ผ่าน Public API ในเวอร์ชัน Offline Cache ด้วย
  function v554bSaveDocumentChecklistFromModal_(wbs) {
    openInlineChecklistEditor(wbs);
  }

  // ปรับให้ timeout ไม่ต่ำเกินไป แต่ไม่รอนานเกินบนมือถือ
  try {
    if (typeof CONFIG !== "undefined") {
      var currentTimeout = Number(CONFIG.API_TIMEOUT || 0);
      if (!currentTimeout || currentTimeout < 25000) CONFIG.API_TIMEOUT = 25000;
      if (currentTimeout > 45000) CONFIG.API_TIMEOUT = 45000;
      CONFIG.API_RETRY_COUNT = Number(CONFIG.API_RETRY_COUNT || 3);
      CONFIG.FRONTEND_CACHE_TTL_MS = INIT_CACHE_MAX_AGE_MS;
      CONFIG.FRONTEND_CACHE_LAZY_TTL_MS = LAZY_CACHE_MAX_AGE_MS;
    }
  } catch (err) {
    console.warn("[PEA CARS+ V5.5.4B] CONFIG tuning skipped", err);
  }

  // Override ของเดิมใน script.js
  try { frontendCacheStorage_ = v554bStorage_; } catch (err1) { window.frontendCacheStorage_ = v554bStorage_; }
  try { frontendCacheTtlMs_ = function (type) { return type === "lazy" ? LAZY_CACHE_MAX_AGE_MS : INIT_CACHE_MAX_AGE_MS; }; } catch (err2) {}
  try { frontendCacheGet_ = function (name, ttlMs) { return v554bGetData_(name, ttlMs || INIT_CACHE_MAX_AGE_MS, false); }; } catch (err3) {}
  try { frontendCacheSet_ = function (name, data) { v554bSetRaw_(name, data); }; } catch (err4) {}
  try { clearFrontendCache = function (showLog) { v554bClearCache_(showLog, { keepInit: true }); }; } catch (err5) {}
  try { getInitDataWithFrontendCache_ = v554bGetInitDataWithFrontendCache_; } catch (err6) { window.getInitDataWithFrontendCache_ = v554bGetInitDataWithFrontendCache_; }
  try { apiActionCached_ = v554bApiActionCached_; } catch (err7) { window.apiActionCached_ = v554bApiActionCached_; }
  try { loadAllData = v554bLoadAllData_; } catch (err8) { window.loadAllData = v554bLoadAllData_; }
  try { saveDocumentChecklistFromModal = v554bSaveDocumentChecklistFromModal_; } catch (err9) { window.saveDocumentChecklistFromModal = v554bSaveDocumentChecklistFromModal_; }

  window.PEA_CARS_V554B_RESILIENCE = {
    version: V554B_VERSION,
    loadAllData: v554bLoadAllData_,
    refreshBackground: v554bRefreshInitInBackground_,
    getOfflineInit: function () { return v554bGetRaw_("init"); },
    clearOfflineInit: function () {
      var s = v554bStorage_();
      if (s) s.removeItem(v554bKey_("init"));
    },
    forceClearAllCache: function () { v554bClearCache_(true, { keepInit: false }); }
  };

  window.addEventListener("online", function () {
    v554bRefreshInitInBackground_();
  });

  v554bInjectStyle_();
  console.log("PEA CARS+", V554B_VERSION, "loaded");
})();
