// src/JS/auth-guard.js
import Swal from "sweetalert2";
import axios from "axios";
import { BASE_URL } from "/src/JS/common/header";

const OVERLAY_ID = "hpAuthGuardOverlay";

function showAuthLoadingOverlay() {
  if (typeof document === "undefined") return;
  if (document.getElementById(OVERLAY_ID)) return;

  if (!document.getElementById("hp-auth-guard-style")) {
    const style = document.createElement("style");
    style.id = "hp-auth-guard-style";
    style.textContent = `
      @keyframes hpAuthSpin {
        to { transform: rotate(360deg); }
      }
      #${OVERLAY_ID} {
        position: fixed;
        inset: 0;
        z-index: 99999;
        background: #f8fafc;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 14px;
        font-family: 'Inter', system-ui, -apple-system, sans-serif;
        transition: opacity 0.22s ease;
      }
      #${OVERLAY_ID}.hp-auth-fadeout {
        opacity: 0;
        pointer-events: none;
      }
      .hp-auth-card {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 12px;
        padding: 28px 36px;
        background: #ffffff;
        border: 1px solid #e2e8f0;
        border-radius: 18px;
        box-shadow: 0 12px 32px rgba(15, 23, 42, 0.08);
      }
      .hp-auth-brand {
        display: flex;
        align-items: center;
        gap: 8px;
        font-weight: 800;
        font-size: 18px;
        color: #0f172a;
        letter-spacing: -0.3px;
      }
      .hp-auth-logo {
        width: 34px;
        height: 34px;
        border-radius: 10px;
        background: linear-gradient(135deg, #0f172a, #2563eb);
        color: #ffffff;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        font-size: 15px;
        font-weight: 800;
      }
      .hp-auth-spinner {
        width: 30px;
        height: 30px;
        border: 3px solid #dbeafe;
        border-top-color: #2563eb;
        border-radius: 50%;
        animation: hpAuthSpin 0.75s linear infinite;
      }
      .hp-auth-text {
        font-size: 13px;
        color: #475569;
        font-weight: 500;
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  const overlay = document.createElement("div");
  overlay.id = OVERLAY_ID;
  overlay.innerHTML = `
    <div class="hp-auth-card">
      <div class="hp-auth-brand">
        <span class="hp-auth-logo">HP</span>
        <span>HP STORE</span>
      </div>
      <div class="hp-auth-spinner"></div>
      <div class="hp-auth-text">Đang xác thực phiên quản trị...</div>
    </div>
  `;

  const mountTarget = document.body || document.documentElement;
  mountTarget.appendChild(overlay);
}

function hideAuthLoadingOverlay() {
  if (typeof document === "undefined") return;
  const overlay = document.getElementById(OVERLAY_ID);
  if (!overlay) return;
  overlay.classList.add("hp-auth-fadeout");
  setTimeout(() => {
    overlay.remove();
  }, 240);
}

function lowerOverlayForModal() {
  if (typeof document === "undefined") return;
  const overlay = document.getElementById(OVERLAY_ID);
  if (overlay) {
    // Hạ z-index xuống dưới SweetAlert2 (1060) nhưng vẫn che kín giao diện quản trị phía sau
    overlay.style.zIndex = "1050";
  }
}

// Hiển thị lớp phủ chờ mượt mà ngay lập tức (vừa chặn lộ giao diện vừa không bị trắng trang)
showAuthLoadingOverlay();

/**
 * Hàm kiểm tra và phân quyền truy cập hệ thống (Thời gian thực)
 * @param {Array} allowedRoles Mảng các mã vai trò được phép truy cập (Ví dụ: ['Manager', 'Employee'])
 */
export async function checkAuth(allowedRoles) {
  showAuthLoadingOverlay();
  const savedUser = localStorage.getItem("hpstore_user");

  // 1. Kiểm tra sự tồn tại của phiên đăng nhập trong localStorage
  if (!savedUser) {
    return redirectToLogin("Bạn cần đăng nhập để vào hệ thống quản lý!");
  }

  try {
    const user = JSON.parse(savedUser);

    if (!user || !user.token) {
      return redirectToLogin("Phiên đăng nhập không hợp lệ!");
    }

    // ─── ĐỒNG BỘ URL: Dùng BASE_URL đồng bộ với môi trường hiện tại ───
    const response = await axios.get(`${BASE_URL}/auth/verify-role`, {
      headers: {
        Authorization: `Bearer ${user.token}`,
      },
    });

    // Lấy vai trò thực tế chuẩn xác được Backend giải mã từ Token trong PostgreSQL
    const realRole = response.data.role;

    // Cập nhật lại thông tin chuẩn vào localStorage
    user.role = realRole;
    user.fullname = response.data.fullname;
    user.machinhanh = response.data.machinhanh || user.machinhanh || null;
    localStorage.setItem("hpstore_user", JSON.stringify(user));
    localStorage.setItem("user", JSON.stringify(user));
    if (user.token) localStorage.setItem("token", user.token);

    // 2. Kiểm tra quyền hạn thời gian thực (Không phân biệt chữ hoa/thường)
    const normalizedAllowed = (allowedRoles || []).map((r) => String(r).toUpperCase());
    const normalizedReal = String(realRole || "").toUpperCase();

    if (!normalizedAllowed.includes(normalizedReal)) {
      lowerOverlayForModal();
      await Swal.fire({
        icon: "error",
        title: "Không đủ quyền hạn",
        text: "Tài khoản của bạn không được phép truy cập vào trang này!",
        confirmButtonColor: "#2563eb",
        allowOutsideClick: false,
      });

      // Điều hướng thông minh dựa trên VAI TRÒ THỰC TẾ
      if (normalizedReal === "EMPLOYEE" || normalizedReal === "STAFF") {
        window.location.replace("/src/pages/employeeManager.html");
      } else if (normalizedReal === "MANAGER" || normalizedReal === "ADMIN") {
        window.location.replace("/src/pages/dashboard.html");
      } else {
        window.location.replace("/");
      }
      return;
    }

    // Nếu Token hợp lệ + Quyền hạn chính xác -> Mờ dần lớp phủ chờ để hiện Dashboard mượt mà
    hideAuthLoadingOverlay();
  } catch (error) {
    console.error("Auth Guard Error:", error);

    let message = "Phiên làm việc đã hết hạn hoặc không hợp lệ!";

    // Nếu tài khoản bị khóa đột xuất hoặc token hết hạn, Backend trả về 403 hoặc 401
    if (
      error.response &&
      (error.response.status === 403 || error.response.status === 401)
    ) {
      message =
        error.response.data.message ||
        "Tài khoản của bạn hiện đang bị khóa hoặc hết hạn phiên làm việc!";
    }

    // Xóa sạch toàn bộ khóa phiên đăng nhập lỗi/hết hạn trong localStorage (KHÔNG xóa giỏ hàng)
    localStorage.removeItem("hpstore_user");
    localStorage.removeItem("user");
    localStorage.removeItem("token");
    return redirectToLogin(message);
  }
}

/**
 * Hàm phụ hỗ trợ hiển thị thông báo và đá người dùng về trang Login
 */
async function redirectToLogin(message) {
  lowerOverlayForModal();
  await Swal.fire({
    icon: "warning",
    title: "Truy cập bị từ chối",
    text: message,
    confirmButtonColor: "#2563eb",
    allowOutsideClick: false,
  });
  window.location.replace("/src/pages/login.html");
}
