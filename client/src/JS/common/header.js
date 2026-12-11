// src/JS/common/header.js
// Có thể ghi đè bằng biến môi trường VITE_API_URL (vd: trong client/.env.local)
export const BASE_URL =
  import.meta.env.VITE_API_URL ||
  (typeof window !== "undefined" &&
  (window.location.hostname === "localhost" ||
    window.location.hostname === "127.0.0.1")
    ? "http://localhost:5000/api"
    : "https://qlbh-project.onrender.com/api");

import axios from "axios";
import Swal from "sweetalert2";
import "./notify";
import { syncCartFromServer } from "./cartSync";
import { initModernMotion } from "./motion";
import { initAiChatWidget } from "./aiChatWidget";
import { initProductCompare } from "./productCompare";
// Import CSS qua Vite để được bundle khi build (link động "/src/..." không tồn tại trên Vercel)
import "../../styles/header.css";
import "../../styles/theme-modern.css";

initModernMotion();
initAiChatWidget();
initProductCompare();

// Tự động đính kèm JWT Authorization cho mọi request Axios gửi về API nội bộ HP STORE
if (typeof window !== "undefined" && !window.__hpAxiosAuthBound) {
  window.__hpAxiosAuthBound = true;
  axios.interceptors.request.use((config) => {
    try {
      const reqUrl = String(config?.url || "");
      const isInternalApi =
        reqUrl.startsWith(BASE_URL) ||
        reqUrl.startsWith("/api") ||
        reqUrl.includes("qlbh-project.onrender.com/api") ||
        reqUrl.startsWith("http://localhost:5000/api");

      if (isInternalApi && !config.headers?.Authorization) {
        const raw =
          localStorage.getItem("hpstore_user") || localStorage.getItem("user");
        const parsed = raw ? JSON.parse(raw) : null;
        const token = parsed?.token || localStorage.getItem("token");
        if (token) {
          config.headers = config.headers || {};
          config.headers.Authorization = `Bearer ${token}`;
        }
      }
    } catch {
      // Bỏ qua nếu localStorage lỗi định dạng
    }
    return config;
  });

  // Tự động phát hiện Token hết hạn (401/403) -> xóa phiên cũ & điều hướng đăng nhập lại mượt mà
  axios.interceptors.response.use(
    (response) => response,
    (error) => {
      try {
        const status = error?.response?.status;
        const msg = String(error?.response?.data?.message || "");
        const reqUrl = String(error?.config?.url || "");
        const isInternalApi =
          reqUrl.startsWith(BASE_URL) ||
          reqUrl.startsWith("/api") ||
          reqUrl.includes("qlbh-project.onrender.com/api") ||
          reqUrl.startsWith("http://localhost:5000/api");
        const isTokenExpired =
          (status === 401 || status === 403) &&
          /token|hết hạn|het han|không hợp lệ|khong hop le|jwt expired/i.test(msg);
        const onAuthPage = /\/(login|register|forgot-password)\.html/i.test(
          window.location.pathname,
        );
        const hasSavedSession = Boolean(
          localStorage.getItem("hpstore_user") ||
            localStorage.getItem("user") ||
            localStorage.getItem("token"),
        );

        if (
          isInternalApi &&
          isTokenExpired &&
          hasSavedSession &&
          !onAuthPage &&
          !window.__hpSessionExpiredHandled
        ) {
          window.__hpSessionExpiredHandled = true;
          localStorage.removeItem("hpstore_user");
          localStorage.removeItem("user");
          localStorage.removeItem("token");

          Swal.fire({
            icon: "info",
            title: "Phiên đăng nhập đã hết hạn",
            text: "Vui lòng đăng nhập lại để tiếp tục sử dụng tài khoản HP STORE.",
            confirmButtonColor: "#2563eb",
            confirmButtonText: "Đăng nhập lại",
            allowOutsideClick: false,
          }).then(() => {
            window.location.href = "/src/pages/login.html";
          });
        }
      } catch {
        // Không chặn luồng lỗi gốc nếu có ngoại lệ
      }
      return Promise.reject(error);
    },
  );
}

// Khởi tạo Header
export function initHeader() {
  renderHeader();
  renderMobileBottomNav();
  renderMobileCategoryDrawer();
  initGlobalHeaderSearch();
  checkLoginStatus();
  updateCartBadge();
  syncCartFromServer();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initHeader);
} else {
  initHeader();
}

// Cập nhật số lượng giỏ hàng trên Header
export function updateCartBadge() {
  const savedUser =
    localStorage.getItem("hpstore_user") || localStorage.getItem("user");
  let totalItems = 0;

  if (savedUser) {
    try {
      const u = JSON.parse(savedUser);
      const uid = u.id || u.maND;
      const userCart =
        JSON.parse(localStorage.getItem(`hpstore_cart_${uid}`)) || [];
      totalItems = userCart.reduce(
        (sum, item) => sum + (parseInt(item.SoLuong || item.soluong) || 0),
        0,
      );
    } catch (e) {}
  } else {
    const guestCart =
      JSON.parse(localStorage.getItem("hpstore_cart_guest")) || [];
    totalItems = guestCart.reduce(
      (sum, item) => sum + (parseInt(item.SoLuong || item.soluong) || 0),
      0,
    );
  }

  const badgeEl = document.getElementById("cart-count");
  if (badgeEl) {
    badgeEl.innerText = totalItems;
  }
  const mobileBadgeEl = document.getElementById("mobile-cart-count");
  if (mobileBadgeEl) {
    mobileBadgeEl.innerText = totalItems;
  }
}

// Sinh giao diện Header chuẩn HP STORE (Độc quyền, không sợ trùng lặp thương hiệu)
export function renderHeader() {
  const headerElement = document.getElementById("main-header");
  if (!headerElement) return;

  headerElement.innerHTML = `
    <!-- 1. Topbar Tiện ích Siêu khuyến mãi & Hỗ trợ -->
    <div class="hp-topbar py-1 d-none d-lg-block">
      <div class="container d-flex align-items-center justify-content-between">
        <div class="d-flex align-items-center gap-3">
          <span><i class="fa-solid fa-circle-check text-warning me-1"></i> Sản phẩm <b>Chính hãng - Xuất VAT đầy đủ</b></span>
          <span>•</span>
          <span><i class="fa-solid fa-truck-fast text-info me-1"></i> <b>Giao siêu tốc 2h - Miễn phí</b> cho đơn từ 300k</span>
          <span>•</span>
          <span><i class="fa-solid fa-arrows-rotate text-success me-1"></i> <b>Thu cũ đổi mới</b> trợ giá lên đến 5 triệu</span>
        </div>
        <div class="d-flex align-items-center gap-3">
          <a href="#"><i class="fa-solid fa-location-dot me-1"></i> Hệ thống 120 cửa hàng</a>
          <a href="/src/pages/order-history.html"><i class="fa-solid fa-receipt me-1"></i> Tra cứu đơn hàng</a>
          <span><i class="fa-solid fa-phone me-1"></i> Tổng đài <b>1800.6868</b> (Miễn phí)</span>
        </div>
      </div>
    </div>

    <!-- 2. Main Navigation Header HP STORE -->
    <div class="hp-main-header py-2">
      <div class="container">
        <div class="row align-items-center g-2 g-md-3">
          
          <!-- Nút Hamburger Mở Danh Mục cho Mobile (< 768px) -->
          <div class="col-auto d-md-none order-1">
            <button class="btn btn-link text-white p-1 text-decoration-none d-inline-flex align-items-center justify-content-center" style="min-width: 40px; min-height: 40px;" id="btn-mobile-hamburger" type="button" data-bs-toggle="offcanvas" data-bs-target="#mobileCategoryDrawer" aria-controls="mobileCategoryDrawer" aria-label="Mở danh mục">
              <i class="fa-solid fa-bars fs-4"></i>
            </button>
          </div>

          <!-- Logo HP STORE độc quyền -->
          <div class="col-auto order-1 me-auto me-md-0">
            <a class="hp-brand-logo" href="/" title="HP STORE - Hệ thống Bán lẻ Công nghệ Chính hãng">
              <span class="hp-logo-badge"><i class="fa-solid fa-bolt me-1"></i>HP</span>
              <div class="hp-logo-text d-flex">
                <span class="title">HP <span>STORE</span></span>
                <span class="slogan d-none d-sm-block">Công nghệ chính hãng</span>
              </div>
            </a>
          </div>

          <!-- Nút Danh mục -->
          <div class="col-auto d-none d-xl-block order-md-2">
            <button class="hp-header-btn" type="button" id="btnHeaderCategory" onclick="document.getElementById('category-filter')?.scrollIntoView({behavior: 'smooth'})">
              <i class="fa-solid fa-grid-2 me-1"></i>
              <i class="fa-solid fa-bars"></i>
              <span>Danh mục SP</span>
            </button>
          </div>

          <!-- Nút Chọn vị trí xem giá -->
          <div class="col-auto d-none d-lg-block order-md-2">
            <div class="dropdown">
              <button class="hp-header-btn dropdown-toggle" type="button" data-bs-toggle="dropdown" aria-expanded="false">
                <i class="fa-solid fa-location-dot"></i>
                <div class="text-start" style="line-height: 1.1;">
                  <span style="font-size: 10px; opacity: 0.85; display: block;">Xem kho tại</span>
                  <span id="currentLocationText">TP. Hồ Chí Minh</span>
                </div>
              </button>
              <ul class="dropdown-menu shadow" id="headerBranchDropdown">
                <li><a class="dropdown-item hp-branch-option" href="#" data-makho="KHO_CN1" data-label="TP. Hồ Chí Minh"><i class="fa-solid fa-building me-2 text-danger"></i>Chi nhánh 1: TP. Hồ Chí Minh</a></li>
                <li><a class="dropdown-item hp-branch-option" href="#" data-makho="KHO_CN2" data-label="Hà Nội"><i class="fa-solid fa-landmark me-2 text-primary"></i>Chi nhánh 2: Hà Nội (Cầu Giấy)</a></li>
                <li><a class="dropdown-item hp-branch-option" href="#" data-makho="KHO_TONG" data-label="Kho Tổng Trung Tâm"><i class="fa-solid fa-warehouse me-2 text-warning"></i>Kho Tổng Trung Tâm</a></li>
              </ul>
            </div>
          </div>

          <!-- Thanh tìm kiếm thông minh (Full-width hàng 2 trên Mobile < 768px) -->
          <div class="col-12 col-md flex-grow-1 position-relative order-3 order-md-2">
            <div class="hp-search-container">
              <input type="text" id="search-input" class="hp-search-input" placeholder="Bạn cần tìm sản phẩm gì? (iPhone, Laptop Gaming, Smartwatch...)" autocomplete="off">
              <button class="hp-search-btn" id="btnSearchSubmit" type="button" aria-label="Tìm kiếm"><i class="fa-solid fa-magnifying-glass"></i></button>
              <div id="search-suggestions" class="list-group d-none"></div>
            </div>
          </div>

          <!-- Nhóm Action: Đơn hàng, Giỏ hàng, Đăng nhập / HP Member -->
          <div class="col-auto d-flex align-items-center gap-2 order-2 order-md-3" id="auth-section">
            <a href="/src/pages/order-history.html" class="hp-header-btn d-none d-md-flex" title="Tra cứu tiến độ giao hàng">
              <i class="fa-solid fa-truck-ramp-box fs-6"></i>
              <span class="d-none d-xxl-inline">Đơn hàng</span>
            </a>

            <!-- Giỏ hàng -->
            <button class="hp-cart-btn" id="btn-header-cart" type="button" aria-label="Xem giỏ hàng">
              <i class="fa-solid fa-cart-shopping fs-6"></i>
              <span class="d-none d-sm-inline">Giỏ hàng</span>
              <span class="hp-cart-badge" id="cart-count">0</span>
            </button>

            <!-- Tài khoản / Đăng nhập mặc định -->
            <a href="/src/pages/login.html" class="hp-auth-btn" id="btn-login-nav">
              <i class="fa-regular fa-circle-user fs-5"></i>
              <span class="d-none d-sm-inline">HP Member</span>
            </a>
          </div>

        </div>
      </div>
    </div>
  `;

  const cartBtn = document.getElementById("btn-header-cart");
  if (cartBtn) {
    cartBtn.addEventListener("click", () => {
      window.location.href = "/src/pages/cart.html";
    });
  }

  // Đồng bộ chọn chi nhánh ("Xem kho tại") lưu vào localStorage
  const branchLabelMap = {
    KHO_CN1: "TP. Hồ Chí Minh",
    KHO_CN2: "Hà Nội",
    KHO_TONG: "Kho Tổng Trung Tâm",
  };
  const savedMakho = localStorage.getItem("hpstore_selected_makho");
  const locTextEl = document.getElementById("currentLocationText");
  if (savedMakho && branchLabelMap[savedMakho] && locTextEl) {
    locTextEl.innerText = branchLabelMap[savedMakho];
  }
  const branchDropdown = document.getElementById("headerBranchDropdown");
  if (branchDropdown) {
    branchDropdown.querySelectorAll(".hp-branch-option").forEach((item) => {
      item.addEventListener("click", (e) => {
        e.preventDefault();
        const makho = item.getAttribute("data-makho") || "KHO_TONG";
        const label = item.getAttribute("data-label") || branchLabelMap[makho];
        localStorage.setItem("hpstore_selected_makho", makho);
        if (locTextEl) locTextEl.innerText = label;
        window.dispatchEvent(
          new CustomEvent("hpstore:branchChanged", { detail: { makho, label } }),
        );
      });
    });
  }
}

// Kiểm tra trạng thái đăng nhập và hiển thị Menu cá nhân HP Member
export function checkLoginStatus() {
  const authSection = document.getElementById("auth-section");
  if (!authSection) return;

  let userData = null;
  try {
    const raw =
      localStorage.getItem("hpstore_user") || localStorage.getItem("user");
    if (raw) userData = JSON.parse(raw);
  } catch (e) {}

  if (userData && (userData.token || userData.id)) {
    const displayName =
      userData.name || userData.fullname || userData.username || "Hội viên";
    const userRole = String(userData.role || "").toUpperCase();

    const drawerUserBox = document.getElementById("drawer-user-box");
    if (drawerUserBox) {
      drawerUserBox.innerHTML = `
        <div class="drawer-user-avatar">
          ${displayName.substring(0, 1).toUpperCase()}
        </div>
        <div>
          <div class="text-white fw-bold small">${displayName}</div>
          <small class="badge bg-warning text-dark fw-bold" style="font-size: 10px;">👑 HP VIP Member</small>
        </div>
      `;
    }
    // Thay thế nút đăng nhập bằng menu Dropdown HP Member cao cấp
    const loginBtn = document.getElementById("btn-login-nav");
    if (loginBtn) {
      const dropdownContainer = document.createElement("div");
      dropdownContainer.className = "dropdown user-dropdown";
      dropdownContainer.innerHTML = `
        <button class="hp-header-btn dropdown-toggle" type="button" data-bs-toggle="dropdown" aria-expanded="false" style="background: rgba(255,255,255,0.25);">
          <div class="d-flex align-items-center gap-2">
            <div style="width: 26px; height: 26px; background: #ffffff; color: var(--hp-brand-primary); border-radius: 50%; display: flex; align-items: center; justify-content: center; font-weight: bold; font-size: 11px;">
              ${displayName.substring(0, 1).toUpperCase()}
            </div>
            <div class="text-start d-none d-sm-block" style="line-height: 1.1;">
              <span style="font-size: 10px; opacity: 0.85;">HP Member</span>
              <span class="fw-bold d-block text-truncate" style="max-width: 95px;">${displayName}</span>
            </div>
          </div>
        </button>
        <ul class="dropdown-menu dropdown-menu-end shadow">
          <li class="px-3 py-2 border-bottom">
            <div class="small text-muted">Hội viên HP STORE</div>
            <div class="fw-bold text-danger">${displayName}</div>
            <small class="badge bg-danger-subtle text-danger border border-danger-subtle mt-1">Hạng: HP VIP Member</small>
          </li>
          <li><a class="dropdown-item py-2" href="/src/pages/hoso.html"><i class="fa-solid fa-id-card me-2 text-secondary"></i>Tài khoản của tôi</a></li>
          <li><a class="dropdown-item py-2" href="/src/pages/wishlist.html"><i class="fa-solid fa-heart me-2 text-danger"></i>Sản phẩm yêu thích</a></li>
          <li><a class="dropdown-item py-2" href="/src/pages/order-history.html"><i class="fa-solid fa-box-open me-2 text-secondary"></i>Lịch sử mua hàng</a></li>
          
          ${
            ["MANAGER", "ADMIN"].includes(userRole)
              ? `
            <li><hr class="dropdown-divider"></li>
            <li><a class="dropdown-item py-2 text-primary fw-bold" href="/src/pages/dashboard.html" onclick="localStorage.setItem('current_admin_page', 'tong-quan')"><i class="fa-solid fa-gauge-high me-2"></i>Trang Quản trị Hệ thống</a></li>
            `
              : ""
          }

          ${
            ["EMPLOYEE", "STAFF"].includes(userRole)
              ? `
            <li><hr class="dropdown-divider"></li>
            <li><a class="dropdown-item py-2 text-success fw-bold" href="/src/pages/employeeManager.html"><i class="fa-solid fa-user-gear me-2"></i>Giao diện Nhân viên</a></li>
            `
              : ""
          }

          <li><hr class="dropdown-divider"></li>
          <li><a class="dropdown-item py-2 text-danger" id="btnLogout" href="#" style="cursor: pointer;"><i class="fa-solid fa-power-off me-2"></i>Đăng xuất</a></li>
        </ul>
      `;

      loginBtn.replaceWith(dropdownContainer);

      const logoutBtn = dropdownContainer.querySelector("#btnLogout");
      if (logoutBtn) {
        logoutBtn.addEventListener("click", (e) => {
          e.preventDefault();
          Swal.fire({
            title: "Xác nhận đăng xuất?",
            text: "Bạn có chắc chắn muốn rời khỏi tài khoản HP STORE?",
            icon: "question",
            showCancelButton: true,
            confirmButtonColor: "#2563eb",
            cancelButtonColor: "#6c757d",
            confirmButtonText: "Đăng xuất",
            cancelButtonText: "Ở lại",
          }).then((res) => {
            if (res.isConfirmed) {
              localStorage.removeItem("hpstore_user");
              localStorage.removeItem("user");
              localStorage.removeItem("token");
              const isProtectedPage =
                /\/(order-history|hoso|checkout|dashboard|employeeManager)(\.html)?$/i.test(
                  window.location.pathname || "",
                );
              if (isProtectedPage) {
                window.location.href = "/index.html";
              } else {
                window.location.reload();
              }
            }
          });
        });
      }
    }
  }
}

// ─── RENDER THANH ĐIỀU HƯỚNG DÍNH ĐÁY CHO MOBILE (BOTTOM DOCK) ───
export function renderMobileBottomNav() {
  if (document.getElementById("mobile-bottom-nav")) return;

  const pathname = window.location.pathname.toLowerCase();
  // Trên trang chi tiết sản phẩm, ưu tiên Sticky Purchase Bar để mua nhanh
  const isProductDetail = pathname.includes("product-detail");
  if (isProductDetail) return;

  const isHome = pathname === "/" || pathname.endsWith("index.html");
  const isCart = pathname.endsWith("cart.html");
  const isOrder = pathname.endsWith("order-history.html");
  const isUser =
    pathname.endsWith("login.html") ||
    pathname.endsWith("register.html") ||
    pathname.endsWith("hoso.html");

  let userData = null;
  try {
    const raw =
      localStorage.getItem("hpstore_user") || localStorage.getItem("user");
    if (raw) userData = JSON.parse(raw);
  } catch (e) {}
  const userProfileLink =
    userData && (userData.token || userData.id)
      ? "/src/pages/hoso.html"
      : "/src/pages/login.html";

  const navEl = document.createElement("nav");
  navEl.className = "mobile-bottom-nav d-md-none";
  navEl.id = "mobile-bottom-nav";
  navEl.setAttribute("aria-label", "Thanh điều hướng di động");
  navEl.innerHTML = `
    <a href="/index.html" class="mobile-nav-item ${isHome ? "active" : ""}">
      <i class="fa-solid fa-house"></i>
      <span>Trang chủ</span>
    </a>
    <button type="button" class="mobile-nav-item" id="btn-bottom-category" data-bs-toggle="offcanvas" data-bs-target="#mobileCategoryDrawer" aria-controls="mobileCategoryDrawer">
      <i class="fa-solid fa-layer-group"></i>
      <span>Danh mục</span>
    </button>
    <a href="/src/pages/order-history.html" class="mobile-nav-item ${isOrder ? "active" : ""}">
      <i class="fa-solid fa-receipt"></i>
      <span>Đơn hàng</span>
    </a>
    <a href="/src/pages/cart.html" class="mobile-nav-item ${isCart ? "active" : ""}">
      <i class="fa-solid fa-cart-shopping"></i>
      <span>Giỏ hàng</span>
      <span class="mobile-nav-badge" id="mobile-cart-count">0</span>
    </a>
    <a href="${userProfileLink}" class="mobile-nav-item ${isUser ? "active" : ""}">
      <i class="fa-solid fa-circle-user"></i>
      <span>Tài khoản</span>
    </a>
  `;

  document.body.appendChild(navEl);
}

// ─── RENDER MENU DANH MỤC TRƯỢT TỪ BÊN TRÁI (OFFCANVAS DRAWER) ───
export function renderMobileCategoryDrawer() {
  if (document.getElementById("mobileCategoryDrawer")) return;

  const drawerEl = document.createElement("div");
  drawerEl.className = "offcanvas offcanvas-start mobile-category-drawer";
  drawerEl.tabIndex = -1;
  drawerEl.id = "mobileCategoryDrawer";
  drawerEl.setAttribute("aria-labelledby", "mobileCategoryDrawerLabel");
  drawerEl.innerHTML = `
    <div class="drawer-header offcanvas-header border-bottom">
      <div class="d-flex flex-column w-100">
        <div class="d-flex align-items-center justify-content-between mb-2">
          <a href="/index.html" class="d-flex align-items-center gap-2 text-white text-decoration-none">
            <span style="font-weight: 900; font-size: 20px; letter-spacing: -0.5px;">⚡ HP STORE</span>
          </a>
          <button type="button" class="btn-close btn-close-white" data-bs-dismiss="offcanvas" aria-label="Đóng"></button>
        </div>
        <div class="drawer-user-info" id="drawer-user-box">
          <div class="drawer-user-avatar">
            <i class="fa-regular fa-user"></i>
          </div>
          <div>
            <div class="text-white fw-bold small">Chào mừng bạn đến với HP STORE!</div>
            <a href="/src/pages/login.html" class="text-white-50 small text-decoration-underline">Đăng nhập / Đăng ký</a>
          </div>
        </div>
      </div>
    </div>
    <div class="offcanvas-body p-0">
      <div class="p-3 border-bottom bg-light">
        <div class="small fw-bold text-uppercase text-secondary mb-2" style="font-size: 11px; letter-spacing: 0.5px;">
          Danh mục sản phẩm
        </div>
        <div class="d-flex flex-column gap-1">
          <a href="/index.html?cat=SmartPhone#category-filter" class="drawer-category-item">
            <span><i class="fa-solid fa-mobile-screen category-icon"></i> Điện thoại thông minh</span>
            <i class="fa-solid fa-angle-right text-muted small"></i>
          </a>
          <a href="/index.html?cat=Laptop#category-filter" class="drawer-category-item">
            <span><i class="fa-solid fa-laptop category-icon"></i> Laptop & MacBook</span>
            <i class="fa-solid fa-angle-right text-muted small"></i>
          </a>
          <a href="/index.html?cat=Tablet#category-filter" class="drawer-category-item">
            <span><i class="fa-solid fa-tablet-screen-button category-icon"></i> Tablet / Máy tính bảng</span>
            <i class="fa-solid fa-angle-right text-muted small"></i>
          </a>
          <a href="/index.html?cat=HeadPhone#category-filter" class="drawer-category-item">
            <span><i class="fa-solid fa-headphones category-icon"></i> Âm thanh & Tai nghe</span>
            <i class="fa-solid fa-angle-right text-muted small"></i>
          </a>
          <a href="/index.html?cat=SmartWatch#category-filter" class="drawer-category-item">
            <span><i class="fa-solid fa-clock category-icon"></i> Đồng hồ thông minh</span>
            <i class="fa-solid fa-angle-right text-muted small"></i>
          </a>
          <a href="/index.html?cat=Accessories#category-filter" class="drawer-category-item">
            <span><i class="fa-solid fa-plug category-icon"></i> Phụ kiện công nghệ</span>
            <i class="fa-solid fa-angle-right text-muted small"></i>
          </a>
        </div>
      </div>

      <!-- Tiện ích & Hỗ trợ -->
      <div class="p-3">
        <div class="small fw-bold text-uppercase text-secondary mb-2" style="font-size: 11px; letter-spacing: 0.5px;">
          Tiện ích & Dịch vụ
        </div>
        <div class="d-flex flex-column gap-1">
          <a href="/src/pages/wishlist.html" class="drawer-category-item">
            <span><i class="fa-solid fa-heart text-danger me-2"></i> Sản phẩm yêu thích</span>
            <i class="fa-solid fa-angle-right text-muted small"></i>
          </a>
          <a href="/src/pages/order-history.html" class="drawer-category-item">
            <span><i class="fa-solid fa-receipt text-danger me-2"></i> Tra cứu đơn hàng</span>
            <i class="fa-solid fa-angle-right text-muted small"></i>
          </a>
          <a href="/index.html#branch-section" class="drawer-category-item" data-bs-dismiss="offcanvas">
            <span><i class="fa-solid fa-location-dot text-danger me-2"></i> Hệ thống 120 cửa hàng</span>
            <i class="fa-solid fa-angle-right text-muted small"></i>
          </a>
          <a href="tel:18006868" class="drawer-category-item text-danger fw-bold">
            <span><i class="fa-solid fa-phone text-danger me-2"></i> Hotline: 1800.6868 (Miễn phí)</span>
          </a>
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(drawerEl);
}

// ─── TÌM KIẾM THÔNG MINH TOÀN TRANG (HOẠT ĐỘNG TRÊN MỌI TRANG + DEBOUNCE + ENTER + KÍNH LÚP) ───
function initGlobalHeaderSearch() {
  const searchInput = document.getElementById("search-input");
  const suggestionsBox = document.getElementById("search-suggestions");
  const searchBtn = document.getElementById("btnSearchSubmit");
  if (!searchInput || !suggestionsBox) return;

  if (searchInput.dataset.hpSearchBound === "1") return;
  searchInput.dataset.hpSearchBound = "1";

  const DEFAULT_IMG =
    "https://images.unsplash.com/photo-1592750475338-74b7b21085ab?w=500";
  const rootUrl = BASE_URL.replace("/api", "");

  const resolveImg = (hinhanh) => {
    if (!hinhanh || hinhanh === "NULL" || hinhanh === "null" || !String(hinhanh).trim()) {
      return DEFAULT_IMG;
    }
    if (String(hinhanh).startsWith("http://") || String(hinhanh).startsWith("https://")) {
      return hinhanh;
    }
    return `${rootUrl}/uploads/products/${hinhanh}`;
  };

  const escapeHtml = (str = "") =>
    String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  // Đồng bộ từ khóa đang tìm từ URL (?q=... hoặc ?search=...) vào ô input nếu có
  const urlParams = new URLSearchParams(window.location.search);
  const urlSearch = urlParams.get("q") || urlParams.get("search");
  if (urlSearch && !searchInput.value) {
    searchInput.value = urlSearch;
  }

  let debounceTimer = null;
  let latestReqId = 0;

  const executeFullSearch = () => {
    const keyword = searchInput.value.trim();
    suggestionsBox.classList.add("d-none");

    if (typeof window.hpUpdateSearchKeyword === "function") {
      window.hpUpdateSearchKeyword(keyword);
      return;
    }

    if (!keyword) {
      window.location.href = "/src/pages/search.html";
      return;
    }

    window.location.href = `/src/pages/search.html?q=${encodeURIComponent(keyword)}`;
  };

  const fetchSuggestions = async (keyword) => {
    const reqId = ++latestReqId;
    suggestionsBox.innerHTML = `
      <div class="p-3 text-center text-muted small">
        <span class="spinner-border spinner-border-sm text-danger me-2"></span>Đang tìm kiếm...
      </div>
    `;
    suggestionsBox.classList.remove("d-none");

    try {
      const res = await fetch(
        `${BASE_URL}/productsClient/search?q=${encodeURIComponent(keyword)}`,
      );
      const result = await res.json();

      // Bỏ qua kết quả cũ nếu người dùng đã gõ thêm ký tự mới
      if (reqId !== latestReqId) return;

      const products = result.data || (Array.isArray(result) ? result : []);
      const safeKeyword = escapeHtml(keyword);

      if (products.length > 0) {
        const itemsHtml = products
          .slice(0, 6)
          .map((sp) => {
            const imgPath = resolveImg(sp.hinhanh);
            const safeName = escapeHtml(sp.tensp || "Sản phẩm");
            const safeCat = escapeHtml(sp.tendanhmuc || "Chính hãng");
            const price = new Intl.NumberFormat("vi-VN").format(
              Number(sp.giaban) || 0,
            );
            return `
              <a href="/src/pages/product-detail.html?id=${encodeURIComponent(sp.masp)}" class="list-group-item list-group-item-action d-flex align-items-center gap-3 py-2">
                <img src="${imgPath}" alt="${safeName}" style="width: 44px; height: 44px; object-fit: contain; border-radius: 6px; flex-shrink: 0;" onerror="this.onerror=null; this.src='${DEFAULT_IMG}';">
                <div class="overflow-hidden flex-grow-1">
                  <div class="fw-bold text-dark text-truncate" style="font-size: 13px;">${safeName}</div>
                  <div class="d-flex align-items-center justify-content-between mt-1">
                    <span class="text-danger fw-bold small">${price}₫</span>
                    <span class="badge bg-light text-secondary border" style="font-size: 10px;">${safeCat}</span>
                  </div>
                </div>
              </a>
            `;
          })
          .join("");

        suggestionsBox.innerHTML = `
          ${itemsHtml}
          <button type="button" id="btnViewAllSearchResults" class="list-group-item list-group-item-action text-center fw-semibold text-danger small bg-light py-2">
            <i class="fa-solid fa-magnifying-glass me-1"></i>Xem tất cả kết quả cho "${safeKeyword}"
          </button>
        `;

        const viewAllBtn = document.getElementById("btnViewAllSearchResults");
        if (viewAllBtn) {
          viewAllBtn.addEventListener("click", executeFullSearch);
        }
      } else {
        suggestionsBox.innerHTML = `
          <div class="p-3 text-center text-muted small">
            Không tìm thấy sản phẩm nào cho <strong>"${safeKeyword}"</strong>.
          </div>
        `;
      }
      suggestionsBox.classList.remove("d-none");
    } catch (err) {
      if (reqId !== latestReqId) return;
      console.error("Lỗi tìm kiếm gợi ý:", err);
      suggestionsBox.classList.add("d-none");
    }
  };

  searchInput.addEventListener("input", (e) => {
    const keyword = e.target.value.trim();
    clearTimeout(debounceTimer);
    if (keyword.length < 1) {
      latestReqId++;
      suggestionsBox.classList.add("d-none");
      return;
    }
    debounceTimer = setTimeout(() => fetchSuggestions(keyword), 280);
  });

  searchInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      clearTimeout(debounceTimer);
      executeFullSearch();
    } else if (e.key === "Escape") {
      suggestionsBox.classList.add("d-none");
    }
  });

  if (searchBtn) {
    searchBtn.addEventListener("click", (e) => {
      e.preventDefault();
      clearTimeout(debounceTimer);
      executeFullSearch();
    });
  }

  document.addEventListener("click", (e) => {
    if (
      !searchInput.contains(e.target) &&
      !suggestionsBox.contains(e.target) &&
      (!searchBtn || !searchBtn.contains(e.target))
    ) {
      suggestionsBox.classList.add("d-none");
    }
  });
}
