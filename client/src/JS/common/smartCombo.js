// client/src/JS/common/smartCombo.js
// Gợi ý Combo mua kèm thông minh (Hybrid 4 lớp: Market Basket + Tương thích hệ sinh thái + Chặn xung đột hãng)

import axios from "axios";
import { BASE_URL } from "./header";
import { getActiveCartKey, getLoggedInCartUser, syncAddCartItem } from "./cartSync";
import { toastSuccess, toastError } from "./notify";

const DEFAULT_IMG = "/img/default.jpg";

function esc(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function resolveImg(hinhanh) {
  if (!hinhanh || ["NULL", "null", "undefined", ""].includes(String(hinhanh).trim())) {
    return DEFAULT_IMG;
  }
  const s = String(hinhanh).trim();
  if (s.startsWith("http://") || s.startsWith("https://")) return s;
  return `${BASE_URL.replace("/api", "")}/uploads/products/${s}`;
}

function fmtVnd(n) {
  return `${Math.round(Number(n || 0)).toLocaleString("vi-VN")}đ`;
}

async function addItemToActiveCart(prod, qty = 1) {
  const maSP = String(prod.masp || prod.MaSP || "").trim();
  if (!maSP) return false;

  const user = getLoggedInCartUser();
  if (user) {
    const synced = await syncAddCartItem(maSP, qty);
    if (synced) return true;
  }

  // Fallback / khách chưa đăng nhập -> lưu localStorage
  const cartKey = getActiveCartKey();
  let cart = [];
  try {
    cart = JSON.parse(localStorage.getItem(cartKey) || "[]");
    if (!Array.isArray(cart)) cart = [];
  } catch {
    cart = [];
  }

  const idx = cart.findIndex((i) => String(i.MaSP || i.masp) === maSP);
  if (idx >= 0) {
    const cur = parseInt(cart[idx].SoLuong || cart[idx].soluong || 1, 10);
    cart[idx].SoLuong = cur + qty;
    cart[idx].soluong = cur + qty;
  } else {
    cart.push({
      MaSP: maSP,
      masp: maSP,
      TenSP: prod.tensp || prod.TenSP || "",
      tensp: prod.tensp || prod.TenSP || "",
      GiaBan: Number(prod.giaban || prod.GiaBan || 0),
      giaban: Number(prod.giaban || prod.GiaBan || 0),
      HinhAnh: prod.hinhanh || prod.HinhAnh || "",
      hinhanh: prod.hinhanh || prod.HinhAnh || "",
      SoLuong: qty,
      soluong: qty,
    });
  }

  localStorage.setItem(cartKey, JSON.stringify(cart));
  const totalCount = cart.reduce(
    (s, i) => s + (parseInt(i.SoLuong || i.soluong || 0, 10) || 0),
    0,
  );
  const badge = document.getElementById("cart-count");
  if (badge) badge.innerText = totalCount;
  return true;
}

/**
 * 1. Khối "Mua kèm tiết kiệm (-5%)" trên trang Chi tiết sản phẩm (product-detail.html)
 */
export async function initProductComboWidget(mainProduct) {
  const host = document.getElementById("smart-combo-section");
  if (!host || !mainProduct) return;

  const maSP = String(mainProduct.masp || mainProduct.MaSP || "").trim();
  if (!maSP) return;

  try {
    const res = await axios.get(
      `${BASE_URL}/ai/combo-suggestions/${encodeURIComponent(maSP)}?limit=3`,
    );
    const items = Array.isArray(res.data?.items) ? res.data.items : [];
    const discountPct = Number(res.data?.discountPercent || 5);

    if (items.length === 0) {
      host.classList.add("d-none");
      return;
    }

    const mainPrice = Number(mainProduct.giaban || mainProduct.GiaBan || 0);
    const mainImg = resolveImg(mainProduct.hinhanh || mainProduct.HinhAnh);
    const mainName = mainProduct.tensp || mainProduct.TenSP || "Sản phẩm chính";

    const selectedSet = new Set(items.slice(0, 2).map((i) => i.masp));

    const render = () => {
      const selectedItems = items.filter((i) => selectedSet.has(i.masp));
      const origTotal = mainPrice + selectedItems.reduce((s, i) => s + Number(i.giaban || 0), 0);
      const comboTotal =
        mainPrice + selectedItems.reduce((s, i) => s + Number(i.comboPrice || i.giaban || 0), 0);
      const savedTotal = Math.max(0, origTotal - comboTotal);

      const cardsHtml = items
        .map((item) => {
          const checked = selectedSet.has(item.masp);
          return `
            <div class="col-md-4">
              <label class="d-flex flex-column h-100 p-3 rounded-3 border ${
                checked ? "border-primary bg-primary-subtle bg-opacity-10" : "bg-white"
              }" style="cursor: pointer; transition: all 0.15s ease;">
                <div class="d-flex align-items-start justify-content-between gap-2 mb-2">
                  <span class="badge rounded-pill bg-primary-subtle text-primary border border-primary-subtle" style="font-size: 10.5px;">
                    ${esc(item.comboReason || "Phụ kiện tương thích")}
                  </span>
                  <input
                    type="checkbox"
                    class="form-check-input hp-combo-check m-0 flex-shrink-0"
                    data-masp="${esc(item.masp)}"
                    ${checked ? "checked" : ""}
                    style="width: 18px; height: 18px; cursor: pointer;"
                  />
                </div>
                <div class="d-flex align-items-center gap-2 mb-2">
                  <img
                    src="${resolveImg(item.hinhanh)}"
                    alt="${esc(item.tensp)}"
                    onerror="this.src='${DEFAULT_IMG}'"
                    class="rounded-2 border bg-white flex-shrink-0"
                    style="width: 56px; height: 56px; object-fit: contain; padding: 4px;"
                  />
                  <div class="min-w-0">
                    <a
                      href="/src/pages/product-detail.html?id=${encodeURIComponent(item.masp)}"
                      class="fw-semibold text-dark text-decoration-none d-block text-truncate"
                      style="font-size: 13px;"
                      title="${esc(item.tensp)}"
                    >${esc(item.tensp)}</a>
                    <div class="d-flex align-items-baseline gap-2 mt-1">
                      <span class="fw-bold text-danger" style="font-size: 13.5px;">${fmtVnd(item.comboPrice)}</span>
                      <span class="text-muted text-decoration-line-through" style="font-size: 11px;">${fmtVnd(item.giaban)}</span>
                      <span class="badge bg-danger-subtle text-danger" style="font-size: 10px;">-${discountPct}%</span>
                    </div>
                  </div>
                </div>
                <div class="mt-auto text-muted" style="font-size: 11px;">
                  <i class="fa-solid fa-box-open text-success me-1"></i>Còn ${item.soluongton} sản phẩm
                </div>
              </label>
            </div>
          `;
        })
        .join("");

      host.classList.remove("d-none");
      host.innerHTML = `
        <div class="bg-white rounded-4 shadow-sm border p-3 p-md-4 mb-4">
          <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 pb-3 mb-3 border-bottom">
            <div>
              <h5 class="fw-bold text-dark mb-1 d-flex align-items-center gap-2">
                <i class="fa-solid fa-layer-group text-primary"></i>
                <span>Mua kèm tiết kiệm (Gợi ý Combo thông minh)</span>
                <span class="badge rounded-pill bg-danger text-white" style="font-size: 11px;">Giảm thêm ${discountPct}% phụ kiện</span>
              </h5>
              <small class="text-muted">Phụ kiện tương thích cao được gợi ý dựa trên hệ sinh thái máy &amp; lịch sử mua chung tại HP STORE</small>
            </div>
          </div>

          <!-- Sản phẩm chính + Phụ kiện gợi ý -->
          <div class="row g-3 align-items-stretch mb-3">
            <div class="col-12">
              <div class="d-flex align-items-center gap-3 p-2 px-3 rounded-3 bg-light border">
                <img
                  src="${mainImg}"
                  alt="${esc(mainName)}"
                  onerror="this.src='${DEFAULT_IMG}'"
                  class="rounded-2 bg-white border flex-shrink-0"
                  style="width: 48px; height: 48px; object-fit: contain; padding: 3px;"
                />
                <div class="flex-grow-1 min-w-0">
                  <span class="badge bg-dark text-white me-1" style="font-size: 10px;">Sản phẩm đang xem</span>
                  <span class="fw-bold text-dark" style="font-size: 13.5px;">${esc(mainName)}</span>
                </div>
                <div class="fw-bold text-primary text-nowrap">${fmtVnd(mainPrice)}</div>
              </div>
            </div>
            ${cardsHtml}
          </div>

          <!-- Thanh tổng kết Combo -->
          <div class="d-flex flex-wrap align-items-center justify-content-between gap-3 pt-3 border-top">
            <div>
              <div class="small text-muted">
                Tổng tiền Combo (<strong>${1 + selectedItems.length} sản phẩm</strong>):
                ${
                  savedTotal > 0
                    ? `<span class="text-decoration-line-through ms-1">${fmtVnd(origTotal)}</span>`
                    : ""
                }
              </div>
              <div class="d-flex align-items-center gap-2">
                <span class="fs-4 fw-bold text-danger">${fmtVnd(comboTotal)}</span>
                ${
                  savedTotal > 0
                    ? `<span class="badge bg-success-subtle text-success border border-success-subtle">Tiết kiệm ${fmtVnd(savedTotal)}</span>`
                    : ""
                }
              </div>
            </div>
            <button
              type="button"
              class="btn btn-primary px-4 py-2 fw-bold rounded-3 shadow-sm"
              id="btnAddSmartCombo"
              ${selectedItems.length === 0 ? "disabled" : ""}
            >
              <i class="fa-solid fa-cart-plus me-2"></i>Thêm cả Combo (${1 + selectedItems.length} món) vào giỏ
            </button>
          </div>
        </div>
      `;

      host.querySelectorAll(".hp-combo-check").forEach((chk) => {
        chk.onchange = () => {
          const id = chk.getAttribute("data-masp");
          if (chk.checked) selectedSet.add(id);
          else selectedSet.delete(id);
          render();
        };
      });

      const addBtn = host.querySelector("#btnAddSmartCombo");
      if (addBtn) {
        addBtn.onclick = async () => {
          const mainAddBtn = document.getElementById("btn-add-to-cart");
          if (mainAddBtn && mainAddBtn.disabled) {
            toastError(
              "Chi nhánh tạm hết hàng",
              "Sản phẩm chính đang tạm hết ở chi nhánh bạn chọn. Vui lòng chọn chi nhánh còn hàng trước nhé!",
            );
            return;
          }

          const origHtml = addBtn.innerHTML;
          addBtn.disabled = true;
          addBtn.innerHTML = `<span class="spinner-border spinner-border-sm me-2"></span>Đang thêm Combo...`;
          try {
            await addItemToActiveCart(mainProduct, 1);
            for (const sub of selectedItems) {
              await addItemToActiveCart(sub, 1);
            }
            toastSuccess(
              "Đã thêm Combo vào giỏ!",
              `Đã thêm ${1 + selectedItems.length} sản phẩm vào giỏ hàng HP STORE.`,
            );
          } catch {
            toastError("Lỗi", "Không thể thêm Combo vào giỏ hàng lúc này!");
          } finally {
            addBtn.disabled = false;
            addBtn.innerHTML = origHtml;
          }
        };
      }
    };

    render();
  } catch (err) {
    console.warn("Không tải được gợi ý Combo:", err?.message);
    host.classList.add("d-none");
  }
}

/**
 * 2. Thanh gợi ý "Phụ kiện nên mua kèm" trên trang Giỏ hàng (cart.html)
 */
export async function initCartComboSuggestions(cartItems, onItemAdded) {
  const host = document.getElementById("cart-combo-suggestions");
  if (!host) return;

  if (!Array.isArray(cartItems) || cartItems.length === 0) {
    host.classList.add("d-none");
    host.innerHTML = "";
    return;
  }

  // Chọn sản phẩm giá trị cao nhất trong giỏ (thường là Điện thoại / Laptop / Tablet) làm gốc gợi ý
  const sorted = [...cartItems].sort(
    (a, b) => Number(b.GiaBan || b.giaban || 0) - Number(a.GiaBan || a.giaban || 0),
  );
  const anchor = sorted[0];
  const anchorId = String(anchor?.MaSP || anchor?.masp || "").trim();
  if (!anchorId) return;

  const inCartIds = new Set(cartItems.map((i) => String(i.MaSP || i.masp || "").trim()));

  try {
    const res = await axios.get(
      `${BASE_URL}/ai/combo-suggestions/${encodeURIComponent(anchorId)}?limit=4`,
    );
    const items = (res.data?.items || []).filter((i) => !inCartIds.has(String(i.masp))).slice(0, 3);
    const discountPct = Number(res.data?.discountPercent || 5);

    if (items.length === 0) {
      host.classList.add("d-none");
      host.innerHTML = "";
      return;
    }

    host.classList.remove("d-none");
    host.innerHTML = `
      <div class="card cart-card p-3 p-md-4 mt-3 bg-white border">
        <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
          <div>
            <h6 class="fw-bold text-dark mb-0">
              <i class="fa-solid fa-wand-magic-sparkles text-primary me-2"></i>Phụ kiện nên mua kèm cùng ${esc(anchor.TenSP || anchor.tensp || "đơn hàng")}
            </h6>
            <small class="text-muted">Gợi ý thông minh tương thích thiết bị trong giỏ · Ưu đãi mua kèm -${discountPct}%</small>
          </div>
        </div>
        <div class="row g-2">
          ${items
            .map(
              (item) => `
            <div class="col-md-4">
              <div class="border rounded-3 p-2 h-100 d-flex flex-column justify-content-between bg-light bg-opacity-50">
                <div class="d-flex align-items-center gap-2 mb-2">
                  <img
                    src="${resolveImg(item.hinhanh)}"
                    alt="${esc(item.tensp)}"
                    onerror="this.src='${DEFAULT_IMG}'"
                    class="rounded-2 bg-white border flex-shrink-0"
                    style="width: 48px; height: 48px; object-fit: contain; padding: 3px;"
                  />
                  <div class="min-w-0">
                    <div class="fw-semibold text-dark text-truncate" style="font-size: 12.5px;" title="${esc(item.tensp)}">${esc(item.tensp)}</div>
                    <div class="text-primary" style="font-size: 10.5px;">${esc(item.comboReason || "")}</div>
                    <div class="fw-bold text-danger" style="font-size: 13px;">${fmtVnd(item.comboPrice)}</div>
                  </div>
                </div>
                <button
                  type="button"
                  class="btn btn-sm btn-outline-primary w-100 fw-semibold rounded-2 btn-add-cart-combo"
                  data-masp="${esc(item.masp)}"
                >
                  <i class="fa-solid fa-plus me-1"></i>Thêm vào giỏ
                </button>
              </div>
            </div>
          `,
            )
            .join("")}
        </div>
      </div>
    `;

    host.querySelectorAll(".btn-add-cart-combo").forEach((btn) => {
      btn.onclick = async () => {
        const id = btn.getAttribute("data-masp");
        const target = items.find((x) => String(x.masp) === id);
        if (!target) return;
        btn.disabled = true;
        btn.innerHTML = `<span class="spinner-border spinner-border-sm"></span>`;
        await addItemToActiveCart(target, 1);
        toastSuccess("Đã thêm phụ kiện!", `Đã thêm ${target.tensp} vào giỏ hàng.`);
        if (typeof onItemAdded === "function") onItemAdded();
      };
    });
  } catch {
    host.classList.add("d-none");
  }
}
