// client/src/JS/common/productCompare.js
import axios from "axios";
import { getActiveCartKey, syncAddCartItem } from "./cartSync";

const COMPARE_KEY = "hpstore_compare_list_v1";
const MAX_COMPARE = 3;
const STYLE_ID = "hp-compare-style";
const BAR_ID = "hp-compare-bar";
const MODAL_ID = "hp-compare-modal-overlay";

function getApiBase() {
  return (
    import.meta.env.VITE_API_URL ||
    (typeof window !== "undefined" &&
    (window.location.hostname === "localhost" ||
      window.location.hostname === "127.0.0.1")
      ? "http://localhost:5000/api"
      : "https://qlbh-project.onrender.com/api")
  );
}

function escapeHtml(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function resolveImg(hinhanh) {
  if (!hinhanh || hinhanh === "null" || hinhanh === "NULL") {
    return "/img/default.jpg";
  }
  if (/^https?:\/\//i.test(hinhanh) || hinhanh.startsWith("/")) return hinhanh;
  return `${getApiBase().replace("/api", "")}/uploads/products/${hinhanh}`;
}

export function getCompareList() {
  try {
    const raw = localStorage.getItem(COMPARE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.slice(0, MAX_COMPARE) : [];
  } catch {
    return [];
  }
}

function saveCompareList(list) {
  try {
    localStorage.setItem(COMPARE_KEY, JSON.stringify(list.slice(0, MAX_COMPARE)));
  } catch {}
}

export function isInCompareList(maSP) {
  const id = String(maSP || "");
  return getCompareList().some((p) => String(p.masp) === id);
}

function showMiniToast(msg, isWarn = false) {
  const existing = document.getElementById("hp-compare-toast");
  if (existing) existing.remove();
  const toast = document.createElement("div");
  toast.id = "hp-compare-toast";
  toast.style.cssText = `
    position: fixed; bottom: 96px; left: 50%; transform: translateX(-50%);
    z-index: 1090; background: ${isWarn ? "#b45309" : "#0f172a"}; color: #fff;
    padding: 8px 16px; border-radius: 999px; font-size: 13px; font-weight: 600;
    box-shadow: 0 10px 25px rgba(15,23,42,0.28); white-space: nowrap;
  `;
  toast.textContent = msg;
  document.body.appendChild(toast);
  setTimeout(() => toast.remove(), 2200);
}

function syncAllCompareButtons() {
  const ids = new Set(getCompareList().map((p) => String(p.masp)));
  document.querySelectorAll(".btn-hp-compare[data-compare-id]").forEach((btn) => {
    const id = String(btn.getAttribute("data-compare-id") || "");
    const active = Boolean(id) && ids.has(id);
    if (btn.classList.contains("is-comparing") !== active) {
      btn.classList.toggle("is-comparing", active);
    }
    const labelEl = btn.querySelector(".hp-compare-btn-text");
    const targetText = active ? "Đã chọn so sánh" : "So sánh";
    if (labelEl && labelEl.textContent !== targetText) {
      labelEl.textContent = targetText;
    }
    const iconEl = btn.querySelector("i");
    const targetIcon = active
      ? "fa-solid fa-check me-1"
      : "fa-solid fa-scale-balanced me-1";
    if (iconEl && iconEl.className !== targetIcon) {
      iconEl.className = targetIcon;
    }
  });
}

export function toggleCompareProduct(prod) {
  const id = String(prod?.masp || "").trim();
  if (!id) return;
  let list = getCompareList();
  const exists = list.some((p) => String(p.masp) === id);

  if (exists) {
    list = list.filter((p) => String(p.masp) !== id);
    saveCompareList(list);
    showMiniToast("Đã bỏ sản phẩm khỏi danh sách so sánh");
  } else {
    if (list.length >= MAX_COMPARE) {
      showMiniToast(`Chỉ so sánh tối đa ${MAX_COMPARE} sản phẩm cùng lúc!`, true);
      return;
    }
    list.push({
      masp: id,
      tensp: String(prod.tensp || "Sản phẩm").trim(),
      giaban: Number(prod.giaban || 0),
      hinhanh: prod.hinhanh || "",
    });
    saveCompareList(list);
    showMiniToast(`Đã thêm vào so sánh (${list.length}/${MAX_COMPARE})`);
  }

  renderCompareBar();
  syncAllCompareButtons();
}

function injectCompareStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = `
    .btn-hp-compare {
      border: 1px solid #cbd5e1;
      background: #f8fafc;
      color: #334155;
      font-size: 11.5px;
      font-weight: 600;
      border-radius: 999px;
      padding: 3px 10px;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      transition: all 0.16s ease;
    }
    .btn-hp-compare:hover {
      border-color: #2563eb;
      color: #2563eb;
      background: #eff6ff;
    }
    .btn-hp-compare.is-comparing {
      border-color: #2563eb;
      background: #2563eb;
      color: #ffffff;
    }
    #${BAR_ID} {
      position: fixed;
      left: 50%;
      bottom: 18px;
      transform: translateX(-50%);
      z-index: 1050;
      background: #ffffff;
      border: 1.5px solid #cbd5e1;
      border-radius: 16px;
      box-shadow: 0 18px 48px rgba(15, 23, 42, 0.22);
      padding: 10px 14px;
      display: none;
      align-items: center;
      gap: 10px;
      max-width: calc(100vw - 24px);
    }
    #${BAR_ID}.is-visible {
      display: flex;
    }
    .hp-cmp-slot {
      display: flex;
      align-items: center;
      gap: 8px;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 11px;
      padding: 6px 8px;
      width: 170px;
      position: relative;
    }
    .hp-cmp-slot.is-empty {
      border-style: dashed;
      justify-content: center;
      color: #94a3b8;
      font-size: 11.5px;
      height: 50px;
    }
    .hp-cmp-slot img {
      width: 36px;
      height: 36px;
      object-fit: contain;
      border-radius: 6px;
      background: #fff;
      flex-shrink: 0;
    }
    .hp-cmp-slot-name {
      font-size: 11.5px;
      font-weight: 700;
      color: #0f172a;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      max-width: 98px;
    }
    .hp-cmp-slot-price {
      font-size: 11px;
      color: #2563eb;
      font-weight: 600;
    }
    .hp-cmp-remove {
      position: absolute;
      top: -6px;
      right: -6px;
      width: 19px;
      height: 19px;
      border-radius: 50%;
      border: none;
      background: #0f172a;
      color: #fff;
      font-size: 10px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
    }
    #${MODAL_ID} {
      position: fixed;
      inset: 0;
      z-index: 1085;
      background: rgba(15, 23, 42, 0.62);
      backdrop-filter: blur(3px);
      display: none;
      align-items: center;
      justify-content: center;
      padding: 16px;
    }
    #${MODAL_ID}.open {
      display: flex;
    }
    .hp-cmp-dialog {
      background: #ffffff;
      border-radius: 18px;
      width: 1020px;
      max-width: 100%;
      max-height: 90vh;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      box-shadow: 0 24px 64px rgba(15, 23, 42, 0.35);
    }
    .hp-cmp-header {
      background: linear-gradient(135deg, #0f172a 0%, #1e293b 65%, #1d4ed8 100%);
      color: #ffffff;
      padding: 14px 20px;
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .hp-cmp-body {
      overflow: auto;
      padding: 18px 20px;
    }
    .hp-cmp-table {
      width: 100%;
      border-collapse: separate;
      border-spacing: 0;
    }
    .hp-cmp-table th, .hp-cmp-table td {
      border: 1px solid #e2e8f0;
      padding: 12px 14px;
      vertical-align: top;
      font-size: 13.2px;
    }
    .hp-cmp-table th {
      width: 165px;
      background: #f8fafc;
      color: #334155;
      font-weight: 700;
      text-align: left;
    }
    .hp-cmp-table td.is-best {
      background: #eff6ff;
    }
    @media (max-width: 767.98px) {
      #${BAR_ID} {
        bottom: 66px;
        padding: 8px 10px;
        gap: 6px;
      }
      .hp-cmp-slot {
        width: 112px;
        padding: 4px 6px;
      }
      .hp-cmp-slot.is-empty {
        display: none;
      }
      .hp-cmp-slot-name {
        max-width: 58px;
      }
    }
  `;
  document.head.appendChild(style);
}

function renderCompareBar() {
  const bar = document.getElementById(BAR_ID);
  if (!bar) return;
  const list = getCompareList();
  if (list.length === 0) {
    bar.classList.remove("is-visible");
    bar.innerHTML = "";
    return;
  }

  const slotsHtml = Array.from({ length: MAX_COMPARE })
    .map((_, idx) => {
      const p = list[idx];
      if (!p) {
        return `<div class="hp-cmp-slot is-empty"><i class="fa-solid fa-plus me-1"></i>Thêm máy ${idx + 1}</div>`;
      }
      return `
        <div class="hp-cmp-slot">
          <button type="button" class="hp-cmp-remove" data-remove-cmp="${escapeHtml(p.masp)}" title="Bỏ sản phẩm">
            <i class="fa-solid fa-xmark"></i>
          </button>
          <img src="${resolveImg(p.hinhanh)}" alt="${escapeHtml(p.tensp)}" onerror="this.src='/img/default.jpg'" />
          <div class="min-w-0">
            <div class="hp-cmp-slot-name" title="${escapeHtml(p.tensp)}">${escapeHtml(p.tensp)}</div>
            <div class="hp-cmp-slot-price">${Number(p.giaban || 0).toLocaleString("vi-VN")}₫</div>
          </div>
        </div>
      `;
    })
    .join("");

  bar.innerHTML = `
    <div class="d-flex align-items-center gap-2 flex-nowrap">${slotsHtml}</div>
    <div class="d-flex flex-column gap-1 ps-1">
      <button
        type="button"
        class="btn btn-primary btn-sm rounded-pill px-3 fw-bold text-nowrap"
        id="hpCmpOpenModalBtn"
        ${list.length < 2 ? "disabled" : ""}
      >
        <i class="fa-solid fa-scale-balanced me-1"></i>So sánh (${list.length}/${MAX_COMPARE})
      </button>
      <button
        type="button"
        class="btn btn-link btn-sm text-muted p-0 text-decoration-none"
        id="hpCmpClearAllBtn"
        style="font-size: 11px;"
      >
        Xóa tất cả
      </button>
    </div>
  `;
  bar.classList.add("is-visible");
}

async function quickAddToCartFromCompare(prod) {
  const maSP = String(prod.masp || "").trim();
  if (!maSP) return;
  const synced = await syncAddCartItem(maSP, 1);
  if (!synced) {
    const cartKey = getActiveCartKey();
    let cart = [];
    try {
      cart = JSON.parse(localStorage.getItem(cartKey) || "[]");
    } catch {
      cart = [];
    }
    const existing = cart.find((c) => String(c.MaSP || c.masp) === maSP);
    if (existing) {
      existing.SoLuong = (parseInt(existing.SoLuong || existing.soluong, 10) || 0) + 1;
    } else {
      cart.push({
        MaSP: maSP,
        TenSP: prod.tensp || "Sản phẩm",
        GiaBan: Number(prod.giaban || 0),
        HinhAnh: prod.hinhanh || "",
        SoLuong: 1,
        SoLuongTon: Number(prod.soluongton || 99),
      });
    }
    localStorage.setItem(cartKey, JSON.stringify(cart));
    const total = cart.reduce((s, i) => s + (parseInt(i.SoLuong || i.soluong, 10) || 0), 0);
    const badge = document.getElementById("cart-count");
    if (badge) badge.innerText = total;
  }
  showMiniToast(`Đã thêm "${prod.tensp}" vào giỏ hàng!`);
}

async function openCompareModal() {
  const list = getCompareList();
  if (list.length < 2) {
    showMiniToast("Vui lòng chọn ít nhất 2 sản phẩm để so sánh!", true);
    return;
  }

  const overlay = document.getElementById(MODAL_ID);
  const bodyEl = document.getElementById("hpCmpModalBody");
  if (!overlay || !bodyEl) return;

  overlay.classList.add("open");
  bodyEl.innerHTML = `
    <div class="text-center py-5 text-muted">
      <div class="spinner-border text-primary mb-2" role="status"></div>
      <div>Đang tải thông số chi tiết &amp; tồn kho 3 chi nhánh...</div>
    </div>
  `;

  try {
    const fetched = await Promise.all(
      list.map(async (item) => {
        try {
          const res = await axios.get(`${getApiBase()}/productsClient/${encodeURIComponent(item.masp)}`);
          const p = res.data?.product || res.data?.data || res.data;
          if (p && p.masp) return p;
        } catch {}
        return item;
      }),
    );

    const prices = fetched.map((p) => Number(p.giaban || 0)).filter((v) => v > 0);
    const minPrice = prices.length ? Math.min(...prices) : 0;

    const colHtml = (fn) => fetched.map(fn).join("");

    bodyEl.innerHTML = `
      <div class="table-responsive">
        <table class="hp-cmp-table">
          <tbody>
            <tr>
              <th>Sản phẩm</th>
              ${colHtml((p) => {
                const isLowest = minPrice > 0 && Number(p.giaban || 0) === minPrice;
                return `
                  <td class="text-center ${isLowest ? "is-best" : ""}" style="min-width: 220px;">
                    ${isLowest ? `<div class="mb-2"><span class="badge bg-primary rounded-pill px-2 py-1"><i class="fa-solid fa-trophy me-1"></i>Giá tốt nhất</span></div>` : ""}
                    <a href="/src/pages/product-detail.html?id=${encodeURIComponent(p.masp)}" class="text-decoration-none d-block">
                      <img src="${resolveImg(p.hinhanh)}" alt="${escapeHtml(p.tensp)}" style="width: 110px; height: 110px; object-fit: contain;" onerror="this.src='/img/default.jpg'" />
                      <div class="fw-bold text-dark mt-2" style="font-size: 14px;">${escapeHtml(p.tensp)}</div>
                    </a>
                    <div class="d-flex justify-content-center gap-2 mt-2">
                      <button type="button" class="btn btn-primary btn-sm rounded-pill px-3 fw-semibold hp-cmp-add-cart" data-id="${escapeHtml(p.masp)}">
                        <i class="fa-solid fa-cart-plus me-1"></i>Thêm giỏ
                      </button>
                      <a href="/src/pages/product-detail.html?id=${encodeURIComponent(p.masp)}" class="btn btn-outline-secondary btn-sm rounded-pill px-3">
                        Chi tiết
                      </a>
                    </div>
                  </td>
                `;
              })}
            </tr>
            <tr>
              <th><i class="fa-solid fa-tag text-primary me-1"></i>Giá bán</th>
              ${colHtml((p) => {
                const price = Number(p.giaban || 0);
                const diff = price - minPrice;
                return `
                  <td class="${minPrice > 0 && price === minPrice ? "is-best" : ""}">
                    <div class="fs-5 fw-bold text-primary">${price.toLocaleString("vi-VN")}₫</div>
                    ${
                      diff > 0
                        ? `<small class="text-muted">Cao hơn +${diff.toLocaleString("vi-VN")}₫</small>`
                        : `<small class="text-success fw-semibold">Tiết kiệm nhất trong nhóm</small>`
                    }
                  </td>
                `;
              })}
            </tr>
            <tr>
              <th><i class="fa-solid fa-credit-card text-primary me-1"></i>Trả góp 0% (12T)</th>
              ${colHtml((p) => {
                const monthly = Math.round(Number(p.giaban || 0) / 12);
                return `<td><strong>~ ${monthly.toLocaleString("vi-VN")}₫</strong> / tháng</td>`;
              })}
            </tr>
            <tr>
              <th><i class="fa-solid fa-layer-group text-primary me-1"></i>Danh mục</th>
              ${colHtml((p) => `<td><span class="badge bg-light text-dark border">${escapeHtml(p.tendanhmuc || "Chính hãng")}</span></td>`)}
            </tr>
            <tr>
              <th><i class="fa-solid fa-star text-warning me-1"></i>Đánh giá &amp; Đã bán</th>
              ${colHtml((p) => {
                const stars = Number(p.sodanhgia || 0) > 0 ? `${Number(p.diemtrungbinh || 5).toFixed(1)}/5 ⭐ (${p.sodanhgia} đánh giá)` : "5.0/5 ⭐ (Mới)";
                return `<td><div class="fw-semibold">${stars}</div><small class="text-muted">Đã bán: ${Number(p.tongdaban || 0)} sản phẩm</small></td>`;
              })}
            </tr>
            <tr>
              <th><i class="fa-solid fa-store text-primary me-1"></i>Tồn kho 3 chi nhánh</th>
              ${colHtml((p) => {
                const bs = p.branchStock;
                if (bs) {
                  return `
                    <td class="small">
                      <div>• Kho Tổng: <strong>${bs.khoTong ?? 0}</strong> SP</div>
                      <div>• CN1 TP.HCM: <strong>${bs.cn1_HCM ?? 0}</strong> SP</div>
                      <div>• CN2 Hà Nội: <strong>${bs.cn2_HaNoi ?? 0}</strong> SP</div>
                    </td>
                  `;
                }
                const total = Math.round(Number(p.soluongton || 0));
                return `<td>${total > 0 ? `<span class="text-success fw-semibold">Còn ${total} SP</span>` : `<span class="text-danger">Tạm hết hàng</span>`}</td>`;
              })}
            </tr>
            <tr>
              <th><i class="fa-solid fa-circle-info text-primary me-1"></i>Mô tả nổi bật</th>
              ${colHtml((p) => `<td class="small text-secondary">${escapeHtml(String(p.mota || "Sản phẩm chính hãng HP STORE, bảo hành 12 tháng, 1 đổi 1 trong 30 ngày.").slice(0, 260))}</td>`)}
            </tr>
          </tbody>
        </table>
      </div>
      <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mt-3 pt-3 border-top">
        <small class="text-muted"><i class="fa-solid fa-shield-halved text-primary me-1"></i>Tất cả sản phẩm đều bảo hành chính hãng 12 tháng · 1 đổi 1 trong 30 ngày.</small>
        <button type="button" class="btn btn-primary rounded-pill px-4 fw-semibold" id="hpCmpAskAiBtn">
          <i class="fa-solid fa-robot me-1"></i>Nhờ Trợ lý AI phân tích nên chọn máy nào
        </button>
      </div>
    `;

    // Bind quick add-to-cart inside compare modal
    bodyEl.querySelectorAll(".hp-cmp-add-cart").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-id");
        const target = fetched.find((x) => String(x.masp) === String(id));
        if (target) quickAddToCartFromCompare(target);
      });
    });

    // Bind "Ask AI to compare" button
    const askAiBtn = document.getElementById("hpCmpAskAiBtn");
    if (askAiBtn) {
      askAiBtn.addEventListener("click", () => {
        overlay.classList.remove("open");
        const names = fetched.slice(0, 2).map((p) => p.tensp).join(" và ");
        if (typeof window.hpOpenAiWithQuery === "function") {
          window.hpOpenAiWithQuery(`So sánh ${names} giúp mình, nên chọn máy nào?`);
        }
      });
    }
  } catch (err) {
    bodyEl.innerHTML = `<div class="alert alert-danger mb-0">Không thể tải dữ liệu so sánh. Vui lòng thử lại!</div>`;
  }
}

export function initProductCompare() {
  if (typeof document === "undefined" || document.getElementById(BAR_ID)) return;
  const path = window.location.pathname || "";
  if (/dashboard|employeeManager/i.test(path)) return;

  const mount = () => {
    if (document.getElementById(BAR_ID)) return;
    injectCompareStyles();

    const bar = document.createElement("div");
    bar.id = BAR_ID;
    document.body.appendChild(bar);

    const modalOverlay = document.createElement("div");
    modalOverlay.id = MODAL_ID;
    modalOverlay.innerHTML = `
      <div class="hp-cmp-dialog" role="dialog" aria-label="So sánh sản phẩm HP STORE">
        <div class="hp-cmp-header">
          <div class="fw-bold d-flex align-items-center gap-2">
            <i class="fa-solid fa-scale-balanced"></i>
            <span>So Sánh Sản Phẩm Trực Quan</span>
          </div>
          <button type="button" class="btn btn-sm text-white p-1" id="hpCmpCloseModalBtn" aria-label="Đóng">
            <i class="fa-solid fa-xmark fs-5"></i>
          </button>
        </div>
        <div class="hp-cmp-body" id="hpCmpModalBody"></div>
      </div>
    `;
    document.body.appendChild(modalOverlay);

    // Global click delegation for compare buttons, bar buttons, and modal close
    document.addEventListener("click", (e) => {
      const cmpBtn = e.target.closest(".btn-hp-compare[data-compare-id]");
      if (cmpBtn) {
        e.preventDefault();
        e.stopPropagation();
        toggleCompareProduct({
          masp: cmpBtn.getAttribute("data-compare-id"),
          tensp: cmpBtn.getAttribute("data-compare-name") || "Sản phẩm",
          giaban: Number(cmpBtn.getAttribute("data-compare-price") || 0),
          hinhanh: cmpBtn.getAttribute("data-compare-img") || "",
        });
        return;
      }

      const removeBtn = e.target.closest("[data-remove-cmp]");
      if (removeBtn) {
        const id = removeBtn.getAttribute("data-remove-cmp");
        const next = getCompareList().filter((p) => String(p.masp) !== String(id));
        saveCompareList(next);
        renderCompareBar();
        syncAllCompareButtons();
        return;
      }

      if (e.target.closest("#hpCmpOpenModalBtn")) {
        openCompareModal();
        return;
      }

      if (e.target.closest("#hpCmpClearAllBtn")) {
        saveCompareList([]);
        renderCompareBar();
        syncAllCompareButtons();
        return;
      }

      if (e.target.closest("#hpCmpCloseModalBtn") || e.target === modalOverlay) {
        modalOverlay.classList.remove("open");
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        modalOverlay.classList.remove("open");
      }
    });

    renderCompareBar();
    // Đồng bộ nút mỗi khi danh sách sản phẩm render động (có debounce rAF chống lặp)
    let syncScheduled = false;
    const scheduleSync = () => {
      if (syncScheduled) return;
      syncScheduled = true;
      requestAnimationFrame(() => {
        syncScheduled = false;
        syncAllCompareButtons();
      });
    };
    const observer = new MutationObserver(scheduleSync);
    observer.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("hpCompareSync", scheduleSync);
    syncAllCompareButtons();
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mount);
  } else {
    mount();
  }
}
