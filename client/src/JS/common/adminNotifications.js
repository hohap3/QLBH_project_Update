import axios from "axios";

const API_BASE = import.meta.env.VITE_API_URL || "http://localhost:5000/api";

function getAuthHeaders() {
  const token = localStorage.getItem("token") || "";
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/**
 * Tổng hợp thông báo vận hành từ 3 bảng dữ liệu thật có sẵn (không cần bảng mới):
 * 1. Đơn hàng Chờ xử lý / Chờ xác nhận
 * 2. Phiếu yêu cầu chuyển kho Chờ duyệt
 * 3. Sản phẩm sắp hết hàng / hết hàng (tồn <= 5)
 */
export async function fetchOperationalNotifications() {
  const headers = getAuthHeaders();

  const [ordersRes, transfersRes, productsRes, rmaRes] = await Promise.allSettled([
    axios.get(`${API_BASE}/orders`, { headers, timeout: 10000 }),
    axios.get(`${API_BASE}/warehouse/transfers`, { headers, timeout: 10000 }),
    axios.get(`${API_BASE}/products`, { headers, timeout: 10000 }),
    axios.get(`${API_BASE}/rma`, { params: { status: "CHO_XU_LY", limit: 1 }, headers, timeout: 10000 }),
  ]);

  let pendingOrders = 0;
  if (ordersRes.status === "fulfilled") {
    const raw = ordersRes.value.data;
    const list = Array.isArray(raw) ? raw : raw?.data || [];
    pendingOrders = list.filter((o) => {
      const st = String(o.trangthai || o.TrangThai || "")
        .trim()
        .toLowerCase();
      return (
        st === "chờ xử lý" ||
        st === "chờ xác nhận" ||
        st === "cho_xu_ly" ||
        st === "pending"
      );
    }).length;
  }

  let pendingTransfers = 0;
  if (transfersRes.status === "fulfilled") {
    const raw = transfersRes.value.data;
    const list = Array.isArray(raw) ? raw : raw?.data || [];
    pendingTransfers = list.filter((t) => {
      const st = String(t.trangthai || t.TrangThai || "")
        .trim()
        .toUpperCase();
      return st === "CHO_DUYET" || st === "CHỜ DUYỆT" || st === "PENDING";
    }).length;
  }

  let lowStockItems = [];
  if (productsRes.status === "fulfilled") {
    const raw = productsRes.value.data;
    const list = Array.isArray(raw) ? raw : raw?.data || [];
    lowStockItems = list
      .filter((p) => {
        const qty = Number(p.soluongton ?? p.SoLuongTon ?? p.tonkho ?? 999);
        return !Number.isNaN(qty) && qty <= 5;
      })
      .slice(0, 50);
  }

  let pendingRma = 0;
  if (rmaRes.status === "fulfilled") {
    pendingRma = Number(rmaRes.value.data?.summary?.totalPending || 0);
  }

  const lowStockCount = lowStockItems.length;
  const total = pendingOrders + pendingTransfers + pendingRma + lowStockCount;

  return {
    total,
    pendingOrders,
    pendingTransfers,
    pendingRma,
    lowStockCount,
    lowStockItems,
  };
}

export function renderNotificationMenuHtml(summary) {
  const { pendingOrders, pendingTransfers, pendingRma = 0, lowStockCount, lowStockItems } =
    summary;

  const items = [];

  if (pendingOrders > 0) {
    items.push(`
      <button type="button" class="dropdown-item py-2 px-3 d-flex align-items-start gap-2 notif-nav-item" data-target-page="don-hang">
        <span class="badge bg-danger bg-opacity-10 text-danger rounded-circle p-2 mt-1">
          <i class="fa-solid fa-cart-shopping"></i>
        </span>
        <div class="text-wrap">
          <div class="fw-semibold text-dark small">${pendingOrders} đơn hàng chờ xử lý</div>
          <div class="text-muted" style="font-size: 12px;">Bấm để mở trang Đơn hàng và duyệt ngay</div>
        </div>
      </button>
    `);
  }

  if (pendingTransfers > 0) {
    items.push(`
      <button type="button" class="dropdown-item py-2 px-3 d-flex align-items-start gap-2 notif-nav-item" data-target-page="quanly-khohang">
        <span class="badge bg-warning bg-opacity-25 text-dark rounded-circle p-2 mt-1">
          <i class="fa-solid fa-truck-ramp-box"></i>
        </span>
        <div class="text-wrap">
          <div class="fw-semibold text-dark small">${pendingTransfers} phiếu chuyển kho chờ duyệt</div>
          <div class="text-muted" style="font-size: 12px;">Bấm để kiểm tra trong Quản lý kho hàng</div>
        </div>
      </button>
    `);
  }

  if (pendingRma > 0) {
    items.push(`
      <button type="button" class="dropdown-item py-2 px-3 d-flex align-items-start gap-2 notif-nav-item" data-target-page="doi-tra">
        <span class="badge bg-info bg-opacity-10 text-info rounded-circle p-2 mt-1">
          <i class="fa-solid fa-rotate-left"></i>
        </span>
        <div class="text-wrap">
          <div class="fw-semibold text-dark small">${pendingRma} yêu cầu Đổi trả / Bảo hành chờ xử lý</div>
          <div class="text-muted" style="font-size: 12px;">Bấm để duyệt yêu cầu hậu mãi của khách</div>
        </div>
      </button>
    `);
  }

  if (lowStockCount > 0) {
    const sampleNames = lowStockItems
      .slice(0, 2)
      .map((p) => p.tensp || p.TenSP || p.masp || p.MaSP)
      .filter(Boolean)
      .join(", ");
    const moreText = lowStockCount > 2 ? ` và ${lowStockCount - 2} SP khác` : "";
    items.push(`
      <button type="button" class="dropdown-item py-2 px-3 d-flex align-items-start gap-2 notif-nav-item" data-target-page="quanly-khohang">
        <span class="badge bg-info bg-opacity-25 text-primary rounded-circle p-2 mt-1">
          <i class="fa-solid fa-triangle-exclamation"></i>
        </span>
        <div class="text-wrap">
          <div class="fw-semibold text-dark small">${lowStockCount} sản phẩm sắp hết hàng (≤ 5)</div>
          <div class="text-muted" style="font-size: 12px;">${sampleNames}${moreText}</div>
        </div>
      </button>
    `);
  }

  if (items.length === 0) {
    return `
      <div class="text-center py-4 px-3 text-muted small">
        <i class="fa-regular fa-circle-check text-success fs-4 d-block mb-2"></i>
        Mọi thứ đều ổn! Không có việc tồn đọng cần xử lý.
      </div>
    `;
  }

  return items.join('<hr class="dropdown-divider my-0 opacity-25">');
}
