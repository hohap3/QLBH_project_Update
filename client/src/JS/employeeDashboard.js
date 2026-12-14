// employeeDashboard.js
import axios from "axios";
import "../styles/theme-modern.css";
import Swal from "sweetalert2";
import { checkAuth } from "./auth-guard.js";
import { initModernMotion } from "./common/motion.js";
import {
  fetchOperationalNotifications,
  renderNotificationMenuHtml,
} from "./common/adminNotifications.js";
import { initAdminCopilot } from "./common/adminCopilot.js";

initModernMotion();
initAdminCopilot();

let latestStaffNotifSummary = null;

document.addEventListener("DOMContentLoaded", () => {
  checkAuth(["Manager", "ADMIN", "Employee", "STAFF"]);
});

const API_BASE = import.meta.env.VITE_API_URL || "http://localhost:5000/api";

function getBranchLabel(branchCode) {
  const code = String(branchCode || "").toUpperCase();
  if (code === "CN_1") return "CN1 TP.HCM";
  if (code === "CN_2") return "CN2 Hà Nội";
  if (code === "CN_CHINH") return "Kho Tổng";
  return branchCode || "Toàn hệ thống";
}

/**
 * Cập nhật thông tin tài khoản nhân viên lên thanh Sidebar & Mobile drawer
 */
function updateUserSection() {
  const userSection = document.querySelector(".user-section");
  const raw =
    localStorage.getItem("hpstore_user") || localStorage.getItem("user");
  if (!raw) return;

  try {
    const userData = JSON.parse(raw);
    if (!userData) return;

    const displayName =
      userData.fullName ||
      userData.name ||
      userData.HoTen ||
      userData.username ||
      "Nhân viên";
    const displayEmail =
      userData.email ||
      (userData.username
        ? `${userData.username}@hpstore.vn`
        : "employee@hpstore.vn");

    if (userSection) {
      const avatarEl = userSection.querySelector(".user-avatar");
      const nameEl = userSection.querySelector(".user-name");
      const emailEl = userSection.querySelector(".user-email");

      if (nameEl) nameEl.innerText = displayName;
      if (emailEl) emailEl.innerText = displayEmail;

      if (avatarEl) {
        const initials = displayName
          .trim()
          .split(/\s+/)
          .filter((n) => n.length > 0)
          .map((n) => n[0])
          .join("")
          .toUpperCase()
          .substring(0, 2);
        avatarEl.innerText = initials || "NV";
      }
    }

    const roleUpper = String(
      userData.role || userData.mavaitro || "STAFF",
    ).toUpperCase();
    const branchLabel = getBranchLabel(userData.machinhanh);
    const badgeText =
      roleUpper === "MANAGER"
        ? `🏢 Quản lý · ${branchLabel}`
        : roleUpper === "ADMIN"
          ? `👑 Admin · ${branchLabel}`
          : `💼 Nhân viên · ${branchLabel}`;

    document.querySelectorAll(".emp-branch-badge").forEach((el) => {
      el.textContent = badgeText;
    });
  } catch (e) {
    console.error("Lỗi đọc thông tin nhân viên:", e);
  }
}

async function refreshStaffPendingOrdersBadge() {
  try {
    const summary = await fetchOperationalNotifications();
    latestStaffNotifSummary = summary;

    document.querySelectorAll(".staff-pending-orders-badge").forEach((el) => {
      if (summary.pendingOrders > 0) {
        el.textContent =
          summary.pendingOrders > 99 ? "99+" : String(summary.pendingOrders);
        el.classList.remove("d-none");
      } else {
        el.textContent = "0";
        el.classList.add("d-none");
      }
    });

    document.querySelectorAll(".staff-notif-badge").forEach((el) => {
      if (summary.total > 0) {
        el.textContent = summary.total > 99 ? "99+" : String(summary.total);
        el.classList.remove("d-none");
      } else {
        el.textContent = "0";
        el.classList.add("d-none");
      }
    });
  } catch {
    // Im lặng khi chưa tải được
  }
}

async function openStaffNotificationModal(setActivePageLinks) {
  const summary =
    latestStaffNotifSummary || (await fetchOperationalNotifications());
  latestStaffNotifSummary = summary;

  Swal.fire({
    title: '<i class="fa-solid fa-bell text-danger me-2"></i>Việc cần xử lý',
    html: `<div class="text-start border rounded-3 overflow-hidden">${renderNotificationMenuHtml(summary)}</div>`,
    showConfirmButton: false,
    showCloseButton: true,
    width: 420,
    didOpen: () => {
      const popup = Swal.getPopup();
      if (!popup) return;
      popup.querySelectorAll(".notif-nav-item").forEach((btn) => {
        btn.addEventListener("click", () => {
          const targetPage = btn.getAttribute("data-target-page");
          Swal.close();
          if (targetPage && pageUrls[targetPage]) {
            setActivePageLinks(targetPage);
            switchPage(targetPage, targetPage);
          }
        });
      });
    },
  });
}

async function handleStaffLogout() {
  const result = await Swal.fire({
    icon: "question",
    title: "Đăng xuất khỏi hệ thống?",
    text: "Bạn sẽ cần đăng nhập lại để tiếp tục làm việc tại HP STORE.",
    showCancelButton: true,
    confirmButtonColor: "#2563eb",
    cancelButtonColor: "#64748b",
    confirmButtonText: "Đăng xuất",
    cancelButtonText: "Ở lại",
  });
  if (result.isConfirmed) {
    localStorage.removeItem("hpstore_user");
    localStorage.removeItem("user");
    localStorage.removeItem("token");
    localStorage.removeItem("current_employee_page");
    window.location.href = "/src/pages/login.html";
  }
}

// 1. Cấu hình danh mục trang hiển thị được phép của Nhân viên
const pageUrls = {
  "san-pham": "/src/pages/san-pham.html",
  "danh-muc": "/src/pages/danh-muc.html",
  "nha-cung-cap": "/src/pages/nha-cung-cap.html",
  "don-hang": "/src/pages/don-hang.html",
  "doi-tra": "/src/pages/doi-tra.html",
  "quanly-khohang": "/src/pages/quanly-khohang.html",
  "update-pass": "/src/pages/update-pass.html",
  "cai-dat": "/src/pages/cai-dat.html",
};

const STAFF_PAGE_TITLES = {
  "san-pham": "Quản lý sản phẩm",
  "danh-muc": "Quản lý danh mục",
  "nha-cung-cap": "Quản lý nhà cung cấp",
  "don-hang": "Quản lý đơn hàng",
  "doi-tra": "Đổi trả & Bảo hành (RMA)",
  "quanly-khohang": "Quản lý kho hàng",
  "update-pass": "Đổi mật khẩu",
  "cai-dat": "Cài đặt hệ thống",
};

// 2. Hàm chuyển đổi trang động bằng Fetch API
async function switchPage(pageKey, title) {
  const contentArea = document.getElementById("dynamic-content");
  if (!contentArea) return;

  // Kiểm tra tính hợp lệ bảo mật: Nếu trang không nằm trong danh sách của nhân viên thì chặn lại
  if (!pageUrls[pageKey]) {
    contentArea.innerHTML = `<div class="alert alert-warning">Bạn không có quyền truy cập chức năng này.</div>`;
    return;
  }

  const pageUrl = pageUrls[pageKey];

  try {
    const response = await fetch(pageUrl);
    if (!response.ok) throw new Error("Không thể tải trang");

    const html = await response.text();
    contentArea.innerHTML = html;

    const titleEl = document.getElementById("staffPageTitle");
    if (titleEl) {
      titleEl.textContent = STAFF_PAGE_TITLES[pageKey] || title || "Không gian nhân viên";
    }

    // Lưu lại trang hiện tại của nhân viên để không bị mất khi F5 (Refresh)
    localStorage.setItem("current_employee_page", pageKey);
    refreshStaffPendingOrdersBadge();

    // KÍCH HOẠT LOGIC JAVASCRIPT RIÊNG CHO TỪNG PHÂN HỆ
    switch (pageKey) {
      case "san-pham": {
        const { initProductManager } = await import("./pages/san-pham.js");
        initProductManager();
        break;
      }
      case "danh-muc": {
        const { initCategoryManager } = await import("./pages/danh-muc.js");
        initCategoryManager();
        break;
      }
      case "nha-cung-cap": {
        const { initSupplierManager } = await import("./pages/nha-cung-cap.js");
        initSupplierManager();
        break;
      }
      case "don-hang": {
        const { initOrderManager } = await import("./pages/don-hang.js");
        initOrderManager();
        break;
      }

      case "doi-tra": {
        const { initRmaManager } = await import("./pages/doi-tra.js");
        initRmaManager();
        break;
      }

      case "update-pass": {
        const { initUpdatePass } = await import("./pages/update-pass.js");
        initUpdatePass();
        break;
      }

      case "cai-dat": {
        const { initCaiDat } = await import("./pages/cai-dat.js");
        initCaiDat();
        break;
      }

      case "quanly-khohang": {
        const { initWarehouseManager } = await import("./pages/warehouse.js");
        initWarehouseManager();
        break;
      }
    }
  } catch (error) {
    console.error("Lỗi khi chuyển phân hệ trang:", error);
    contentArea.innerHTML = `<div class="alert alert-danger">Lỗi tải nội dung phân hệ. Vui lòng thử lại!</div>`;
  }
}

// 3. Khởi chạy và lắng nghe sự kiện chuyển đổi giao diện công việc
document.addEventListener("DOMContentLoaded", () => {
  const menuLinks = document.querySelectorAll(".staff-menu-link");
  const setActivePageLinks = (pageKey) => {
    menuLinks.forEach((l) => {
      l.classList.toggle("active", l.getAttribute("data-page") === pageKey);
    });
  };

  // Gắn thông tin nhân viên đăng nhập lên giao diện
  updateUserSection();
  refreshStaffPendingOrdersBadge();

  // Bắt sự kiện click chuột trên thanh điều hướng Sidebar (cả Desktop & Mobile)
  menuLinks.forEach((link) => {
    link.addEventListener("click", (e) => {
      e.preventDefault();
      const pageKey = link.getAttribute("data-page");
      if (!pageKey) return;
      setActivePageLinks(pageKey);
      switchPage(pageKey, link.innerText.trim());
    });
  });

  // Bắt sự kiện mở hộp thoại thông báo vận hành
  document.querySelectorAll(".btn-staff-notif").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      openStaffNotificationModal(setActivePageLinks);
    });
  });

  // Bắt sự kiện đăng xuất
  document.querySelectorAll(".btn-staff-logout").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      handleStaffLogout();
    });
  });

  // Khôi phục lại trang làm việc trước đó khi tải lại trình duyệt (Mặc định ban đầu là: san-pham)
  const lastPage = localStorage.getItem("current_employee_page") || "san-pham";
  const initialPage = pageUrls[lastPage] ? lastPage : "san-pham";
  setActivePageLinks(initialPage);
  switchPage(initialPage, initialPage);
});
