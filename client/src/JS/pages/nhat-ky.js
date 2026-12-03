import axios from "axios";
import Swal from "sweetalert2";
import { BASE_URL } from "/src/JS/common/header";
import { renderAdminPagination } from "/src/JS/common/pagination";
import { exportToExcelCsv } from "/src/JS/common/exportCsv";

let currentLogs = [];
let currentPage = 1;
let searchTimer = null;

function getAuthHeaders() {
  try {
    const raw =
      localStorage.getItem("hpstore_user") || localStorage.getItem("user");
    const parsed = raw ? JSON.parse(raw) : null;
    const token = parsed?.token || localStorage.getItem("token") || "";
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

function escapeHtml(str = "") {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderModuleBadge(phanHe) {
  const map = {
    DON_HANG: { label: "Đơn hàng", cls: "bg-primary-subtle text-primary" },
    THANH_TOAN: { label: "Thanh toán QR", cls: "bg-success-subtle text-success" },
    SAN_PHAM: { label: "Sản phẩm", cls: "bg-info-subtle text-info-emphasis" },
    KHO_HANG: { label: "Kho hàng", cls: "bg-warning-subtle text-warning-emphasis" },
    KHUYEN_MAI: { label: "Voucher", cls: "bg-danger-subtle text-danger" },
    HE_THONG: { label: "Hệ thống", cls: "bg-secondary-subtle text-secondary" },
  };
  const info = map[phanHe] || {
    label: phanHe || "Khác",
    cls: "bg-light text-dark",
  };
  return `<span class="badge ${info.cls} border rounded-pill px-2 py-1" style="font-size: 11px;">${info.label}</span>`;
}

function formatDateTime(ts) {
  if (!ts) return "---";
  try {
    return new Date(ts).toLocaleString("vi-VN", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
  } catch {
    return String(ts);
  }
}

async function fetchAuditLogs(page = 1) {
  currentPage = page;
  const tbody = document.getElementById("auditLogTableBody");
  const totalBadge = document.getElementById("auditTotalBadge");
  const phanHe = document.getElementById("auditModuleFilter")?.value || "ALL";
  const search = document.getElementById("auditSearchInput")?.value?.trim() || "";

  if (tbody) {
    tbody.innerHTML = `<tr><td colspan="7" class="text-center py-4 text-muted"><div class="spinner-border spinner-border-sm text-primary me-2"></div>Đang tải nhật ký...</td></tr>`;
  }

  try {
    const res = await axios.get(`${BASE_URL}/audit-logs`, {
      params: { page, limit: 15, phanHe, search },
      headers: getAuthHeaders(),
    });
    const data = res.data || {};
    currentLogs = data.logs || [];
    if (totalBadge) {
      totalBadge.innerText = `${Number(data.totalRecords || 0).toLocaleString("vi-VN")} bản ghi`;
    }

    if (!tbody) return;
    if (currentLogs.length === 0) {
      tbody.innerHTML = `<tr><td colspan="7" class="text-center py-5 text-muted">Chưa có bản ghi nhật ký nào khớp điều kiện lọc.</td></tr>`;
    } else {
      tbody.innerHTML = currentLogs
        .map(
          (log) => `
          <tr>
            <td class="ps-3 text-muted small text-nowrap">${formatDateTime(log.thoigian)}</td>
            <td>
              <div class="fw-semibold text-dark">${escapeHtml(log.ten_thuchien)}</div>
              <div class="text-muted" style="font-size: 11px;">${escapeHtml(log.vaitro)}</div>
            </td>
            <td>${renderModuleBadge(log.phanhe)}</td>
            <td><code class="text-primary fw-semibold" style="font-size: 12px;">${escapeHtml(log.hanhdong)}</code></td>
            <td class="fw-semibold text-dark">${escapeHtml(log.doi_tuong || "—")}</td>
            <td class="text-secondary">${escapeHtml(log.mota)}</td>
            <td class="pe-3 text-end text-muted small">${escapeHtml(log.ip_address || "—")}</td>
          </tr>
        `,
        )
        .join("");
    }

    const paginationEl = document.getElementById("auditLogPagination");
    if (paginationEl) {
      renderAdminPagination(paginationEl, {
        currentPage: data.currentPage || 1,
        totalPages: data.totalPages || 1,
        totalItems: data.totalRecords || 0,
        pageSize: 15,
        onPageChange: (p) => fetchAuditLogs(p),
      });
    }
  } catch (err) {
    console.error("Lỗi tải nhật ký hệ thống:", err);
    if (tbody) {
      tbody.innerHTML = `<tr><td colspan="7" class="text-center py-4 text-danger">Không thể tải nhật ký hệ thống (${escapeHtml(err.response?.data?.message || err.message)}).</td></tr>`;
    }
  }
}

export async function initAuditLogManager() {
  const searchInput = document.getElementById("auditSearchInput");
  const moduleFilter = document.getElementById("auditModuleFilter");
  const btnRefresh = document.getElementById("btnRefreshAuditLogs");
  const btnExport = document.getElementById("btnExportAuditExcel");
  const btnCleanup = document.getElementById("btnCleanupAuditLogs");

  if (searchInput) {
    searchInput.oninput = () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => fetchAuditLogs(1), 350);
    };
  }
  if (moduleFilter) {
    moduleFilter.onchange = () => fetchAuditLogs(1);
  }
  if (btnRefresh) {
    btnRefresh.onclick = () => fetchAuditLogs(currentPage);
  }
  if (btnExport) {
    btnExport.onclick = () => {
      if (!currentLogs.length) {
        Swal.fire("Thông báo", "Chưa có dữ liệu nhật ký để xuất.", "info");
        return;
      }
      exportToExcelCsv({
        filename: "NhatKyHeThong_HPSTORE",
        headers: [
          "Thời gian",
          "Người thực hiện",
          "Vai trò",
          "Phân hệ",
          "Hành động",
          "Đối tượng",
          "Mô tả chi tiết",
          "IP",
        ],
        rows: currentLogs.map((r) => [
          formatDateTime(r.thoigian),
          r.ten_thuchien,
          r.vaitro,
          r.phanhe,
          r.hanhdong,
          r.doi_tuong || "",
          r.mota,
          r.ip_address || "",
        ]),
      });
    };
  }
  if (btnCleanup) {
    btnCleanup.onclick = async () => {
      const ask = await Swal.fire({
        title: "Dọn nhật ký cũ hơn 90 ngày?",
        text: "Các bản ghi cũ hơn 90 ngày sẽ bị xóa khỏi Database để giữ hệ thống nhẹ. Bạn nên Xuất Excel trước nếu cần lưu trữ lâu dài.",
        icon: "warning",
        showCancelButton: true,
        confirmButtonColor: "#dc3545",
        cancelButtonColor: "#64748b",
        confirmButtonText: "Đồng ý dọn",
        cancelButtonText: "Hủy",
      });
      if (!ask.isConfirmed) return;

      try {
        const res = await axios.delete(`${BASE_URL}/audit-logs/cleanup`, {
          data: { retentionDays: 90 },
          headers: getAuthHeaders(),
        });
        await Swal.fire("Hoàn tất", res.data?.message || "Đã dọn nhật ký cũ.", "success");
        fetchAuditLogs(1);
      } catch (err) {
        Swal.fire(
          "Thất bại",
          err.response?.data?.message || "Không thể dọn nhật ký cũ.",
          "error",
        );
      }
    };
  }

  await fetchAuditLogs(1);
}
