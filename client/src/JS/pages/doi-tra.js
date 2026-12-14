import axios from "axios";
import Swal from "sweetalert2";
import { Modal } from "bootstrap";
import { BASE_URL } from "/src/JS/common/header";
import { renderAdminPagination } from "/src/JS/common/pagination";
import { exportToExcelCsv } from "/src/JS/common/exportCsv";

let rmaModal = null;
let currentPage = 1;
const limitPerPage = 10;
let currentRmaRows = [];

const TYPE_MAP = {
  BAO_HANH: {
    label: "Bảo hành 12T",
    badge: "bg-primary-subtle text-primary border-primary-subtle",
    icon: "fa-shield-halved",
  },
  DOI_MOI: {
    label: "1 đổi 1 (30 ngày)",
    badge: "bg-info-subtle text-info border-info-subtle",
    icon: "fa-arrows-rotate",
  },
  HOAN_TIEN: {
    label: "Hoàn tiền",
    badge: "bg-warning-subtle text-warning border-warning-subtle",
    icon: "fa-money-bill-transfer",
  },
};

const STATUS_MAP = {
  CHO_XU_LY: {
    label: "Chờ xử lý",
    badge: "bg-warning-subtle text-warning border-warning-subtle",
    icon: "fa-hourglass-half",
  },
  DANG_XU_LY: {
    label: "Đang xử lý",
    badge: "bg-info-subtle text-info border-info-subtle",
    icon: "fa-screwdriver-wrench",
  },
  DA_DUYET: {
    label: "Đã duyệt",
    badge: "bg-primary-subtle text-primary border-primary-subtle",
    icon: "fa-thumbs-up",
  },
  HOAN_TAT: {
    label: "Hoàn tất",
    badge: "bg-success-subtle text-success border-success-subtle",
    icon: "fa-circle-check",
  },
  TU_CHOI: {
    label: "Từ chối",
    badge: "bg-danger-subtle text-danger border-danger-subtle",
    icon: "fa-circle-xmark",
  },
};

function getAuthHeaders() {
  let token = localStorage.getItem("token") || "";
  if (!token) {
    try {
      const u = JSON.parse(
        localStorage.getItem("hpstore_user") || localStorage.getItem("user") || "{}",
      );
      token = u?.token || "";
    } catch {}
  }
  return token ? { headers: { Authorization: `Bearer ${token}` } } : {};
}

function escapeHtml(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export async function initRmaManager() {
  const tableBody = document.getElementById("rmaTableBody");
  const paginationEl = document.getElementById("rmaPagination");
  const searchInput = document.getElementById("searchRma");
  const filterType = document.getElementById("filterRmaType");
  const filterStatus = document.getElementById("filterRmaStatus");
  const btnRefresh = document.getElementById("btnRefreshRma");
  const btnExport = document.getElementById("btnExportRmaCsv");
  const modalEl = document.getElementById("rmaProcessModal");
  const form = document.getElementById("rmaProcessForm");
  const btnAiRmaAssist = document.getElementById("btnAiRmaAssist");
  const rmaAiResultBox = document.getElementById("rmaAiResultBox");
  const rmaAiDecisionBadge = document.getElementById("rmaAiDecisionBadge");
  const rmaAiSourceTag = document.getElementById("rmaAiSourceTag");
  const rmaAiPolicyNote = document.getElementById("rmaAiPolicyNote");
  const rmaAiReplyPreview = document.getElementById("rmaAiReplyPreview");
  const btnApplyAiRma = document.getElementById("btnApplyAiRma");
  let lastAiSuggestion = null;

  if (!tableBody) return;
  if (modalEl) rmaModal = new Modal(modalEl);

  const loadRmaList = async () => {
    try {
      const res = await axios.get(`${BASE_URL}/rma`, {
        params: {
          page: currentPage,
          limit: limitPerPage,
          search: searchInput?.value.trim() || "",
          type: filterType?.value || "",
          status: filterStatus?.value || "",
        },
        ...getAuthHeaders(),
      });

      if (res.data?.success) {
        currentRmaRows = res.data.data || [];
        const s = res.data.summary || {};
        const setKpi = (id, val) => {
          const el = document.getElementById(id);
          if (el) el.innerText = Number(val || 0).toLocaleString("vi-VN");
        };
        setKpi("kpiRmaTotal", s.totalAll);
        setKpi("kpiRmaPending", s.totalPending);
        setKpi("kpiRmaProcessing", s.totalProcessing);
        setKpi("kpiRmaCompleted", s.totalCompleted);

        renderTable(currentRmaRows);

        const p = res.data.pagination || {};
        renderAdminPagination(paginationEl, {
          currentPage: p.currentPage || 1,
          totalPages: p.totalPages || 1,
          totalItems: p.totalItems || 0,
          pageSize: limitPerPage,
          onPageChange: (target) => {
            currentPage = target;
            loadRmaList();
          },
        });
      }
    } catch (err) {
      console.error("Lỗi tải danh sách RMA:", err);
      tableBody.innerHTML = `<tr><td colspan="6" class="text-center text-danger py-4">Không thể tải dữ liệu đổi trả / bảo hành</td></tr>`;
    }
  };

  const renderTable = (rows) => {
    if (!rows.length) {
      tableBody.innerHTML = `<tr><td colspan="6" class="text-center py-5 text-muted">Chưa có yêu cầu đổi trả / bảo hành nào phù hợp bộ lọc.</td></tr>`;
      return;
    }

    tableBody.innerHTML = rows
      .map((item) => {
        const tInfo = TYPE_MAP[item.loaiyeucau] || {
          label: item.loaiyeucau,
          badge: "bg-secondary-subtle text-secondary",
          icon: "fa-tag",
        };
        const stInfo = STATUS_MAP[item.trangthai] || {
          label: item.trangthai,
          badge: "bg-secondary-subtle text-secondary",
          icon: "fa-circle",
        };
        const createdDate = item.ngaytao
          ? new Date(item.ngaytao).toLocaleString("vi-VN")
          : "";

        return `
          <tr>
            <td class="ps-4">
              <div class="fw-bold text-primary">${escapeHtml(item.marma)}</div>
              <div class="small text-muted">Đơn: <strong>#${escapeHtml(item.madonhang)}</strong></div>
              <div class="text-muted" style="font-size: 11px;">${escapeHtml(createdDate)}</div>
            </td>
            <td>
              <div class="fw-semibold text-dark">${escapeHtml(item.tenkhachhang || "Khách hàng")}</div>
              <div class="small text-muted"><i class="fa-solid fa-phone me-1"></i>${escapeHtml(item.sdt || "N/A")}</div>
              <div class="small text-muted text-truncate" style="max-width: 180px;" title="${escapeHtml(item.email || "")}">
                <i class="fa-solid fa-envelope me-1"></i>${escapeHtml(item.email || "N/A")}
              </div>
            </td>
            <td>
              <div class="fw-semibold text-dark text-truncate" style="max-width: 210px;" title="${escapeHtml(item.tensp)}">${escapeHtml(item.tensp || "Toàn bộ đơn hàng")}</div>
              <span class="badge rounded-pill border mt-1 ${tInfo.badge}">
                <i class="fa-solid ${tInfo.icon} me-1"></i>${tInfo.label}
              </span>
            </td>
            <td>
              <div class="small text-dark">${escapeHtml(item.lydo)}</div>
              ${
                item.phanhoi_admin
                  ? `<div class="small text-primary mt-1 bg-primary-subtle bg-opacity-25 rounded px-2 py-1">
                      <i class="fa-solid fa-reply me-1"></i><strong>Phản hồi:</strong> ${escapeHtml(item.phanhoi_admin)}
                    </div>`
                  : ""
              }
            </td>
            <td>
              <span class="badge rounded-pill border px-2 py-1 ${stInfo.badge}">
                <i class="fa-solid ${stInfo.icon} me-1"></i>${stInfo.label}
              </span>
              ${
                item.tennguoixuly
                  ? `<div class="text-muted mt-1" style="font-size: 11px;">Bởi: ${escapeHtml(item.tennguoixuly)}</div>`
                  : ""
              }
            </td>
            <td class="text-end pe-4">
              <button
                type="button"
                class="btn btn-sm btn-outline-primary rounded-3 btn-process-rma text-nowrap"
                data-rma="${escapeHtml(item.marma)}"
              >
                <i class="fa-solid fa-pen-to-square me-1"></i>Xử lý
              </button>
            </td>
          </tr>
        `;
      })
      .join("");
  };

  tableBody.onclick = (e) => {
    const btn = e.target.closest(".btn-process-rma");
    if (!btn) return;
    const maRma = btn.getAttribute("data-rma");
    const item = currentRmaRows.find((r) => r.marma === maRma);
    if (!item || !rmaModal) return;

    document.getElementById("rmaTargetId").value = item.marma;
    document.getElementById("rmaModalCode").innerText = item.marma;
    document.getElementById("rmaModalOrder").innerText = `#${item.madonhang}`;
    document.getElementById("rmaModalProduct").innerText = item.tensp || "Toàn bộ đơn hàng";
    document.getElementById("rmaModalReason").innerText = item.lydo || "";
    document.getElementById("rmaNewStatus").value = item.trangthai || "CHO_XU_LY";
    document.getElementById("rmaAdminReply").value = item.phanhoi_admin || "";
    lastAiSuggestion = null;
    if (rmaAiResultBox) rmaAiResultBox.classList.add("d-none");
    rmaModal.show();
  };

  const statusSelectEl = document.getElementById("rmaNewStatus");

  const updateAiPreviewForStatus = (statusCode) => {
    if (!lastAiSuggestion || !rmaAiReplyPreview) return;
    const map = lastAiSuggestion.repliesByStatus || {};
    const text = map[statusCode] || lastAiSuggestion.suggestedReply || "";
    rmaAiReplyPreview.innerText = text;
  };

  if (statusSelectEl) {
    statusSelectEl.onchange = () => {
      if (lastAiSuggestion) {
        updateAiPreviewForStatus(statusSelectEl.value);
      }
    };
  }

  if (btnAiRmaAssist) {
    btnAiRmaAssist.onclick = async () => {
      const maRma = document.getElementById("rmaTargetId")?.value || "";
      if (!maRma) return;
      const selectedStatus = statusSelectEl?.value || "";
      const targetStatus = selectedStatus && selectedStatus !== "CHO_XU_LY" ? selectedStatus : "";
      const origHtml = btnAiRmaAssist.innerHTML;
      btnAiRmaAssist.disabled = true;
      btnAiRmaAssist.innerHTML = `<span class="spinner-border spinner-border-sm me-1"></span>Đang phân tích...`;

      try {
        const res = await axios.post(
          `${BASE_URL}/ai/rma-assist`,
          { maRma, targetStatus },
          getAuthHeaders(),
        );
        const ai = res.data?.data;
        if (res.data?.success && ai) {
          lastAiSuggestion = ai;
          if (rmaAiDecisionBadge) {
            rmaAiDecisionBadge.innerText = ai.decisionLabel || "Đề xuất xử lý";
            rmaAiDecisionBadge.className =
              ai.recommendedStatus === "TU_CHOI"
                ? "badge rounded-pill bg-danger"
                : ai.recommendedStatus === "DANG_XU_LY"
                  ? "badge rounded-pill bg-warning text-dark"
                  : "badge rounded-pill bg-success";
          }
          if (rmaAiSourceTag) {
            rmaAiSourceTag.innerText = String(ai.source || "").startsWith("gemini:")
              ? "✨ Gemini AI"
              : "Chính sách HP STORE";
          }
          if (rmaAiPolicyNote) rmaAiPolicyNote.innerText = ai.policyCheck || "";
          const activeStatus = targetStatus || ai.recommendedStatus || selectedStatus;
          updateAiPreviewForStatus(activeStatus);
          if (rmaAiResultBox) rmaAiResultBox.classList.remove("d-none");
        }
      } catch (err) {
        Swal.fire(
          "Không thể gợi ý",
          err.response?.data?.message || "Lỗi kết nối trợ lý AI!",
          "error",
        );
      } finally {
        btnAiRmaAssist.disabled = false;
        btnAiRmaAssist.innerHTML = origHtml;
      }
    };
  }

  if (btnApplyAiRma) {
    btnApplyAiRma.onclick = () => {
      if (!lastAiSuggestion) return;
      const statusEl = document.getElementById("rmaNewStatus");
      const replyEl = document.getElementById("rmaAdminReply");
      if (statusEl) {
        // Nếu đang ở Chờ xử lý thì tự động chuyển sang trạng thái AI đề xuất; nếu nhân viên đã chọn trạng thái khác thì giữ nguyên trạng thái họ chọn
        if (statusEl.value === "CHO_XU_LY" && lastAiSuggestion.recommendedStatus) {
          statusEl.value = lastAiSuggestion.recommendedStatus;
        }
      }
      const chosenStatus = statusEl?.value || lastAiSuggestion.recommendedStatus;
      const matchedReply =
        lastAiSuggestion.repliesByStatus?.[chosenStatus] ||
        lastAiSuggestion.suggestedReply ||
        "";
      if (replyEl && matchedReply) {
        replyEl.value = matchedReply;
      }
    };
  }

  if (form) {
    form.onsubmit = async (e) => {
      e.preventDefault();
      const maRma = document.getElementById("rmaTargetId").value;
      const trangThai = document.getElementById("rmaNewStatus").value;
      const phanHoiAdmin = document.getElementById("rmaAdminReply").value.trim();

      if (trangThai === "TU_CHOI" && phanHoiAdmin.length < 8) {
        Swal.fire(
          "Thiếu lý do từ chối",
          "Vui lòng nhập rõ lý do từ chối (ít nhất 8 ký tự) để khách hàng nắm được thông tin và hướng xử lý tiếp theo!",
          "warning",
        );
        return;
      }

      try {
        const res = await axios.put(
          `${BASE_URL}/rma/${encodeURIComponent(maRma)}/status`,
          { trangThai, phanHoiAdmin },
          getAuthHeaders(),
        );
        rmaModal?.hide();
        Swal.fire(
          "Thành công",
          res.data?.message || "Đã cập nhật trạng thái yêu cầu!",
          "success",
        );
        loadRmaList();
      } catch (err) {
        Swal.fire(
          "Lỗi",
          err.response?.data?.message || "Không thể cập nhật trạng thái yêu cầu!",
          "error",
        );
      }
    };
  }

  const resetAndLoad = () => {
    currentPage = 1;
    loadRmaList();
  };

  if (searchInput) {
    let timer;
    searchInput.oninput = () => {
      clearTimeout(timer);
      timer = setTimeout(resetAndLoad, 350);
    };
  }
  if (filterType) filterType.onchange = resetAndLoad;
  if (filterStatus) filterStatus.onchange = resetAndLoad;
  if (btnRefresh) btnRefresh.onclick = loadRmaList;

  if (btnExport) {
    btnExport.onclick = () => {
      if (!currentRmaRows.length) {
        Swal.fire("Thông báo", "Chưa có dữ liệu đổi trả để xuất.", "info");
        return;
      }
      exportToExcelCsv({
        filename: "HPSTORE_YeuCauDoiTraBaoHanh",
        headers: [
          "Mã RMA",
          "Mã đơn hàng",
          "Khách hàng",
          "SĐT",
          "Sản phẩm",
          "Loại yêu cầu",
          "Lý do",
          "Trạng thái",
          "Phản hồi Admin",
          "Ngày tạo",
        ],
        rows: currentRmaRows.map((r) => [
          r.marma,
          r.madonhang,
          r.tenkhachhang || "",
          r.sdt || "",
          r.tensp || "",
          TYPE_MAP[r.loaiyeucau]?.label || r.loaiyeucau,
          r.lydo || "",
          STATUS_MAP[r.trangthai]?.label || r.trangthai,
          r.phanhoi_admin || "",
          r.ngaytao ? new Date(r.ngaytao).toLocaleString("vi-VN") : "",
        ]),
      });
    };
  }

  loadRmaList();
}
