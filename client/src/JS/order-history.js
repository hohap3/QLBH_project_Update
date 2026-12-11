import axios from "axios";
import { BASE_URL } from "/src/JS/common/header";
import {
  getActiveCartKey,
  syncAddCartItem,
} from "/src/JS/common/cartSync";
import { showQrPaymentModal } from "/src/JS/common/qrPaymentModal";
import Swal from "sweetalert2";

const DEFAULT_IMAGE = "/img/default.jpg";
let globalOrdersArray = [];
let globalRmaByOrder = new Map();

const RMA_TYPE_LABELS = {
  BAO_HANH: "Bảo hành chính hãng",
  DOI_MOI: "1 đổi 1 (30 ngày)",
  HOAN_TIEN: "Hoàn tiền",
};

const RMA_STATUS_META = {
  CHO_XU_LY: { label: "Chờ xử lý", bg: "#fffbeb", color: "#b45309", border: "#fcd34d" },
  DANG_XU_LY: { label: "Đang kiểm tra", bg: "#eff6ff", color: "#1d4ed8", border: "#93c5fd" },
  DA_DUYET: { label: "Đã duyệt", bg: "#ecfeff", color: "#0e7490", border: "#67e8f9" },
  HOAN_TAT: { label: "Hoàn tất", bg: "#ecfdf5", color: "#047857", border: "#6ee7b7" },
  TU_CHOI: { label: "Từ chối", bg: "#fef2f2", color: "#b91c1c", border: "#fca5a5" },
};

document.addEventListener("DOMContentLoaded", () => {
  const userData = JSON.parse(localStorage.getItem("hpstore_user"));
  const printBtn = document.getElementById("btn-print-invoice");

  if (!userData || !userData.token) {
    const sidebarUser = document.getElementById("sidebar-user-name");
    if (sidebarUser) sidebarUser.innerText = "Khách chưa đăng nhập";
    const textTotal = document.getElementById("total-display-text");
    if (textTotal) textTotal.innerText = "Vui lòng đăng nhập để tra cứu";
    const listContainer = document.getElementById("order-history-list");
    if (listContainer) {
      listContainer.innerHTML = `
        <div class="text-center py-5 px-3 bg-white rounded-4 shadow-sm border">
          <div class="d-inline-flex align-items-center justify-content-center rounded-circle bg-primary bg-opacity-10 text-primary mb-3" style="width: 68px; height: 68px; font-size: 1.8rem;">
            <i class="fa-solid fa-bag-shopping"></i>
          </div>
          <h5 class="fw-bold text-dark mb-2">Đăng nhập để xem lịch sử đơn hàng</h5>
          <p class="text-muted small mb-4 mx-auto" style="max-width: 420px;">
            Theo dõi tiến độ giao hàng 5 bước, xuất hóa đơn, mua lại 1-click và gửi yêu cầu đổi trả / bảo hành ngay trên tài khoản HP STORE của bạn.
          </p>
          <div class="d-flex flex-wrap justify-content-center gap-2">
            <a href="/src/pages/login.html" class="btn btn-primary px-4 py-2 fw-semibold rounded-pill">
              <i class="fa-solid fa-right-to-bracket me-1"></i> Đăng nhập ngay
            </a>
            <a href="/index.html" class="btn btn-outline-secondary px-4 py-2 fw-semibold rounded-pill">
              <i class="fa-solid fa-house me-1"></i> Về trang chủ
            </a>
          </div>
        </div>
      `;
    }
    return;
  }

  if (userData.name) {
    const sidebarUser = document.getElementById("sidebar-user-name");
    if (sidebarUser) sidebarUser.innerText = userData.name;
  }

  // 🟢 Khối xử lý in hóa đơn chuyên nghiệp (In riêng vùng hóa đơn, không in toàn trang)
  if (printBtn) {
    printBtn.addEventListener("click", () => {
      const invoiceContent =
        document.getElementById("invoice-modal-body").innerHTML;
      if (!invoiceContent) return;

      const printWindow = window.open("", "_blank");
      printWindow.document.write(`
        <html>
          <head>
            <title>Hóa đơn mua hàng - HP STORE</title>
            <link href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.0/dist/css/bootstrap.min.css" rel="stylesheet">
            <style>
              body { padding: 40px; font-family: 'Segoe UI', Roboto, sans-serif; background: #fff; }
              @media print { body { padding: 0; } .no-print { display: none; } }
            </style>
          </head>
          <body>
            ${invoiceContent}
            <script>
              window.onload = function() { 
                window.print(); 
                setTimeout(() => { window.close(); }, 500);
              };
            <\/script>
          </body>
        </html>
      `);
      printWindow.document.close();
    });
  }

  loadOrderHistoryFromServer(userData.token);
  setupFilterEvents();
});

// Hiệu ứng Skeleton Loading
function showSkeletonLoading() {
  const listContainer = document.getElementById("order-history-list");
  if (!listContainer) return;

  listContainer.innerHTML = Array(2)
    .fill(0)
    .map(
      () => `
    <div class="card mb-3 border-0 shadow-sm placeholder-glow" style="border-radius: 16px;">
      <div class="card-header bg-light p-3 d-flex justify-content-between align-items-center">
        <div class="col-3 placeholder bg-secondary opacity-20 py-2 rounded"></div>
        <div class="col-2 placeholder bg-secondary opacity-20 py-2 rounded"></div>
      </div>
      <div class="card-body p-3">
        <div class="d-flex align-items-center gap-3">
          <div class="placeholder bg-secondary opacity-20 rounded" style="width: 65px; height: 65px;"></div>
          <div class="w-70">
            <div class="col-6 placeholder bg-secondary opacity-20 py-2 mb-2 rounded"></div>
            <div class="col-4 placeholder bg-secondary opacity-20 py-1 rounded"></div>
          </div>
        </div>
      </div>
    </div>
  `,
    )
    .join("");
}

// Hàm lấy danh sách hóa đơn từ Server
async function loadOrderHistoryFromServer(token) {
  showSkeletonLoading();
  try {
    const [orderRes, rmaRes] = await Promise.allSettled([
      axios.get(`${BASE_URL}/orderHistory/history`, {
        headers: { Authorization: `Bearer ${token}` },
      }),
      axios.get(`${BASE_URL}/rma/my`, {
        headers: { Authorization: `Bearer ${token}` },
      }),
    ]);

    if (orderRes.status !== "fulfilled") {
      throw orderRes.reason || new Error("Lỗi kết nối API máy chủ.");
    }

    const result = orderRes.value.data;
    if (!result.success) {
      throw new Error(result.message || "Lỗi kết nối API máy chủ.");
    }

    globalRmaByOrder = new Map();
    if (rmaRes.status === "fulfilled" && rmaRes.value.data?.success) {
      for (const rma of rmaRes.value.data.data || []) {
        const key = String(rma.madonhang);
        if (!globalRmaByOrder.has(key)) globalRmaByOrder.set(key, []);
        globalRmaByOrder.get(key).push(rma);
      }
    }

    globalOrdersArray = result.data || [];
    updateSidebarCounters(globalOrdersArray);
    renderOrdersToUI(globalOrdersArray);
  } catch (error) {
    console.error("Lỗi tải lịch sử đơn hàng:", error);
    const listContainer = document.getElementById("order-history-list");
    if (listContainer) {
      listContainer.innerHTML = `
        <div class="alert alert-danger border-0 shadow-sm p-4 rounded-4" role="alert">
            <i class="fa-solid fa-triangle-exclamation me-2 fs-5"></i>
            Có lỗi xảy ra trong quá trình kết nối dữ liệu hóa đơn. Vui lòng tải lại trang!
        </div>
      `;
    }
  }
}

// 🟢 SỬA LOGIC: Đồng bộ mượt mà đếm đúng trạng thái từ DB trả về
function updateSidebarCounters(orders) {
  const setBadge = (id, count) => {
    const el = document.getElementById(id);
    if (el) el.innerText = count;
  };

  const isPendingStatus = (st) =>
    ["Chờ xử lý", "Chờ xác nhận", "Chờ Xác Nhận"].includes(String(st || "").trim());

  setBadge("count-all", orders.length);
  setBadge(
    "count-pending",
    orders.filter((o) => isPendingStatus(o.trangthai)).length,
  );
  setBadge(
    "count-processing",
    orders.filter((o) => o.trangthai === "Đang xử lý").length,
  );
  setBadge(
    "count-shipping",
    orders.filter((o) => o.trangthai === "Đang giao").length,
  );
  // Đồng bộ hoàn toàn chữ "Thành công" từ backend lên UI "Đã giao"
  setBadge(
    "count-success",
    orders.filter(
      (o) => o.trangthai === "Thành công" || o.trangthai === "Đã giao",
    ).length,
  );
  setBadge(
    "count-canceled",
    orders.filter((o) => o.trangthai === "Đã hủy").length,
  );
}

function setupFilterEvents() {
  const filterItems = document.querySelectorAll(
    "#status-filter-group .filter-link-item",
  );
  filterItems.forEach((item) => {
    item.addEventListener("click", (e) => {
      e.preventDefault();
      filterItems.forEach((i) => i.classList.remove("active"));
      item.classList.add("active");

      const selectedStatus = item.getAttribute("data-status");
      if (selectedStatus === "Tất cả") {
        renderOrdersToUI(globalOrdersArray);
      } else {
        // Chuẩn hóa bộ lọc cho cả 2 trường hợp đặt tên trạng thái thành công
        const filtered = globalOrdersArray.filter((order) => {
          if (selectedStatus === "Chờ xác nhận") {
            return ["Chờ xử lý", "Chờ xác nhận", "Chờ Xác Nhận"].includes(
              String(order.trangthai || "").trim(),
            );
          }
          if (selectedStatus === "Đã giao") {
            return (
              order.trangthai === "Thành công" || order.trangthai === "Đã giao"
            );
          }
          return order.trangthai === selectedStatus;
        });
        renderOrdersToUI(filtered);
      }
    });
  });
}

// 🟢 THANH LỘ TRÌNH ĐƠN HÀNG 5 CHẶNG + THÔNG TIN GIAO NHẬN
function buildOrderTrackingHTML(order, isQrPaid) {
  const status = String(order.trangthai || "").trim();

  const branchLabelMap = {
    KHO_TONG: "Kho Tổng HP STORE",
    KHO_CN1: "Chi nhánh TP. Hồ Chí Minh",
    KHO_CN2: "Chi nhánh Hà Nội",
  };
  const branchText =
    branchLabelMap[String(order.makho || "").trim()] || "Kho Tổng HP STORE";

  const metaParts = [];
  if (order.nguoinhan) {
    metaParts.push(
      `<span><i class="fa-solid fa-user"></i><b>${order.nguoinhan}</b>${order.sdtnguoinhan ? ` (${order.sdtnguoinhan})` : ""}</span>`,
    );
  }
  if (order.diachigiao) {
    metaParts.push(
      `<span><i class="fa-solid fa-location-dot"></i>${order.diachigiao}</span>`,
    );
  }
  metaParts.push(
    `<span><i class="fa-solid fa-warehouse"></i>Xuất từ: <b>${branchText}</b></span>`,
  );

  const deliveryMetaHTML =
    metaParts.length > 0
      ? `<div class="tracking-delivery-meta">${metaParts.join("")}</div>`
      : "";

  if (status === "Đã hủy") {
    return `
      <div class="order-tracking-box">
        <div class="tracking-canceled-bar">
          <i class="fa-solid fa-ban fs-5"></i>
          <div>
            <strong>Đơn hàng đã bị hủy</strong>
            <div class="small opacity-75">Đơn hàng không còn hiệu lực. Bạn có thể bấm <b>Mua lại</b> bên dưới để đặt lại nhanh chóng.</div>
          </div>
        </div>
        ${deliveryMetaHTML}
      </div>
    `;
  }

  let currentStep = 0;
  if (status === "Đang xử lý") currentStep = 1;
  else if (status === "Đang giao") currentStep = 2;
  else if (status === "Đã giao") currentStep = 3;
  else if (status === "Thành công") currentStep = 4;

  const steps = [
    {
      label: "Đặt hàng",
      sub: "Đã tiếp nhận",
      icon: "fa-clipboard-check",
    },
    {
      label: "Đang xử lý",
      sub: isQrPaid ? "Đã nhận tiền QR" : "Xác nhận & đóng gói",
      icon: "fa-box-open",
    },
    {
      label: "Đang giao",
      sub: "Đơn vị vận chuyển",
      icon: "fa-truck-fast",
    },
    {
      label: "Đã giao",
      sub: "Khách đã nhận",
      icon: "fa-house-circle-check",
    },
    {
      label: "Hoàn tất",
      sub: "Tích điểm HP Member",
      icon: "fa-award",
    },
  ];

  const stepsHTML = steps
    .map((step, idx) => {
      const isAllDone = status === "Thành công";
      let cls = "";
      let iconClass = step.icon;
      if (isAllDone || idx < currentStep) {
        cls = "is-done";
        iconClass = "fa-check";
      } else if (idx === currentStep) {
        cls = "is-active";
      }
      return `
        <div class="tracking-step ${cls}">
          <div class="tracking-step-dot">
            <i class="fa-solid ${iconClass}"></i>
          </div>
          <div class="tracking-step-label">${step.label}</div>
          <div class="tracking-step-sub">${step.sub}</div>
        </div>
      `;
    })
    .join("");

  return `
    <div class="order-tracking-box">
      <div class="tracking-stepper">${stepsHTML}</div>
      ${deliveryMetaHTML}
    </div>
  `;
}

function renderOrdersToUI(ordersList) {
  const listContainer = document.getElementById("order-history-list");
  const textTotal = document.getElementById("total-display-text");

  if (textTotal)
    textTotal.innerText = `Tìm thấy ${ordersList.length} đơn hàng tương ứng`;
  if (!listContainer) return;

  if (ordersList.length === 0) {
    listContainer.innerHTML = `
      <div class="text-center py-5 bg-white rounded-4 shadow-sm border-0">
          <i class="fa-solid fa-receipt text-muted mb-3" style="font-size: 3.5rem; opacity: 0.4;"></i>
          <h5 class="text-secondary fw-semibold">Không tìm thấy đơn hàng nào!</h5>
          <p class="text-muted small">Trạng thái này hiện tại chưa phát sinh dữ liệu mua sắm của bạn.</p>
          <a href="/" class="btn text-white mt-2 px-4 py-2" style="background-color: #6f42c1; border-radius: 10px;">Tiếp tục mua sắm</a>
      </div>
    `;
    return;
  }

  listContainer.innerHTML = ordersList
    .map((order) => {
      const formatNgay = new Date(order.ngaydat).toLocaleDateString("vi-VN", {
        year: "numeric",
        month: "long",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });

      const noteStr = String(order.ghichu || "");
      const payMethod = String(order.phuongthucthanhtoan || "").toUpperCase();
      const payStatus = String(order.trangthaithanhtoan || "").toLowerCase();
      const isBankTransfer =
        payMethod.includes("CHUYEN") || payMethod.includes("BANK") || payMethod.includes("QR");
      const isQrPaid =
        noteStr.includes("Đã thanh toán QR") || payStatus === "đã thanh toán";
      const isUnderpaid = noteStr.includes("Cảnh báo CK thiếu");
      const isPendingOrder = ["Chờ xử lý", "Chờ xác nhận", "Chờ Xác Nhận"].includes(
        String(order.trangthai || "").trim(),
      );

      let statusBadgeHTML = "";
      let actionButtonsHTML = "";

      switch (order.trangthai) {
        case "Chờ xử lý":
        case "Chờ xác nhận":
        case "Chờ Xác Nhận":
          statusBadgeHTML = `<span class="badge-status fw-bold" style="background-color: #fffbeb; color: #b45309; border: 1px solid #fcd34d; padding: 6px 14px; border-radius: 20px; font-size: 0.85rem;"><i class="fa-solid fa-clock-rotate-left me-1"></i> ${order.trangthai}</span>`;
          if (!isQrPaid) {
            actionButtonsHTML = `
              <button class="btn btn-outline-danger px-3" style="border-radius: 8px;" onclick="window.cancelOrder('${order.madonhang}')">
                  <i class="fa-solid fa-trash-can me-1"></i> Hủy đơn
              </button>
            `;
          }
          break;
        case "Đang xử lý":
          statusBadgeHTML = `<span class="badge-status fw-bold" style="background-color: #fffbeb; color: #b45309; border: 1px solid #fcd34d; padding: 6px 14px; border-radius: 20px; font-size: 0.85rem;"><i class="fa-solid fa-spinner fa-spin me-1"></i> Đang xử lý</span>`;
          break;
        case "Đang giao":
          statusBadgeHTML = `<span class="badge-status fw-bold" style="background-color: #eff6ff; color: #1d4ed8; border: 1px solid #93c5fd; padding: 6px 14px; border-radius: 20px; font-size: 0.85rem;"><i class="fa-solid fa-truck-fast me-1"></i> Đang giao</span>`;
          break;
        case "Thành công":
        case "Đã giao":
          statusBadgeHTML = `<span class="badge-status fw-bold" style="background-color: #ecfdf5; color: #047857; border: 1px solid #6ee7b7; padding: 6px 14px; border-radius: 20px; font-size: 0.85rem;"><i class="fa-solid fa-circle-check me-1"></i> Đã giao / Hoàn tất</span>`;
          actionButtonsHTML = `
            <button class="btn btn-outline-primary px-3 fw-semibold" style="border-radius: 8px;" onclick="window.requestRmaForOrder('${order.madonhang}')">
                <i class="fa-solid fa-shield-halved me-1"></i> Đổi trả / Bảo hành
            </button>
            <button class="btn btn-success px-3 text-white" style="border-radius: 8px;" onclick="window.viewInvoice('${order.madonhang}')">
                <i class="fa-solid fa-file-invoice me-1"></i> Xuất hóa đơn
            </button>
          `;
          break;
        case "Đã hủy":
          statusBadgeHTML = `<span class="badge-status fw-bold" style="background-color: #f1f5f9; color: #64748b; border: 1px solid #cbd5e1; text-decoration: line-through; padding: 6px 14px; border-radius: 20px; font-size: 0.85rem;"><i class="fa-solid fa-circle-xmark me-1" style="text-decoration: none;"></i> Đã hủy</span>`;
          break;
        default:
          statusBadgeHTML = `<span class="badge-status bg-secondary text-white">${order.trangthai}</span>`;
      }

      const productsHTML = (order.sanpham || [])
        .map((item) => {
          const hasValidImg =
            item.hinhanh &&
            item.hinhanh.trim() !== "" &&
            item.hinhanh !== "NULL" &&
            item.hinhanh !== "null";
          let pathImg = DEFAULT_IMAGE;

          if (hasValidImg) {
            if (
              item.hinhanh.startsWith("http://") ||
              item.hinhanh.startsWith("https://")
            ) {
              pathImg = item.hinhanh;
            } else {
              pathImg = `${BASE_URL.replace("/api", "")}/uploads/products/${item.hinhanh}`;
            }
          }

          const priceFormatted = (Number(item.giaban) || 0).toLocaleString(
            "vi-VN",
          );

          return `
          <div class="row align-items-center py-3 mx-0 border-bottom last-border-none">
              <div class="col-auto">
                  <img src="${pathImg}" class="product-thumbnail" alt="product" style="width:65px; height:65px; object-fit:contain;" onerror="this.onerror=null; this.src='${DEFAULT_IMAGE}';">
              </div>
              <div class="col">
                  <h6 class="fw-bold text-dark mb-1">${item.tensp || "Sản phẩm không rõ tên"}</h6>
                  <div class="d-flex align-items-center gap-3 text-muted small">
                      <span>Mã SP: <strong class="text-secondary">${item.masp}</strong></span>
                      <span>Số lượng: <strong class="text-dark">${item.soluong}</strong></span>
                  </div>
              </div>
              <div class="col-auto text-end">
                  <span class="fw-bold text-dark">${priceFormatted} đ</span>
              </div>
          </div>
        `;
        })
        .join("");

      const hopLeGhiChu =
        order.ghichu && order.ghichu !== "NULL" && order.ghichu.trim() !== "";
      const totalAmountFormatted = (Number(order.tongtien) || 0).toLocaleString(
        "vi-VN",
      );

      let paymentPillHTML = "";
      if (isQrPaid) {
        paymentPillHTML = `<span class="badge rounded-pill fw-semibold" style="background:#ecfdf5; color:#047857; border:1px solid #6ee7b7; padding:6px 12px; font-size:0.78rem;"><i class="fa-solid fa-circle-check me-1"></i>Đã thanh toán QR</span>`;
      } else if (isUnderpaid) {
        paymentPillHTML = `<span class="badge rounded-pill fw-semibold" style="background:#fffbeb; color:#b45309; border:1px solid #fcd34d; padding:6px 12px; font-size:0.78rem;"><i class="fa-solid fa-triangle-exclamation me-1"></i>CK thiếu tiền</span>`;
      } else if (isBankTransfer && isPendingOrder) {
        paymentPillHTML = `<span class="badge rounded-pill fw-semibold" style="background:#eff6ff; color:#1d4ed8; border:1px solid #bfdbfe; padding:6px 12px; font-size:0.78rem;"><i class="fa-solid fa-qrcode me-1"></i>Chờ chuyển khoản QR</span>`;
      }

      const payQrAgainBtnHTML =
        isBankTransfer && !isQrPaid && isPendingOrder
          ? `<button class="btn btn-primary px-3 fw-semibold" style="border-radius: 8px;" onclick="window.openQrPaymentModal('${order.madonhang}', ${Number(order.tongtien) || 0})">
                <i class="fa-solid fa-qrcode me-1"></i> Quét QR thanh toán
             </button>`
          : "";

      const reorderBtnHTML =
        Array.isArray(order.sanpham) && order.sanpham.length > 0
          ? `<button class="btn btn-outline-danger px-3 fw-semibold" style="border-radius: 8px;" onclick="window.reorderOrder('${order.madonhang}')">
                <i class="fa-solid fa-cart-plus me-1"></i> Mua lại
             </button>`
          : "";

      const trackingHTML = buildOrderTrackingHTML(order, isQrPaid);

      const orderRmas = globalRmaByOrder.get(String(order.madonhang)) || [];
      const rmaBannerHTML =
        orderRmas.length > 0
          ? `<div class="px-3 py-2 bg-white border-top">
              ${orderRmas
                .map((rma) => {
                  const st = RMA_STATUS_META[rma.trangthai] || RMA_STATUS_META.CHO_XU_LY;
                  const typeLabel = RMA_TYPE_LABELS[rma.loaiyeucau] || rma.loaiyeucau;
                  const isRejected = rma.trangthai === "TU_CHOI";
                  const rejectedTotal = orderRmas.filter((x) => x.trangthai === "TU_CHOI").length;
                  const rejectedActions = isRejected
                    ? `<div class="d-flex flex-wrap align-items-center gap-2 mt-2">
                        ${
                          rejectedTotal < 2
                            ? `<button type="button" class="btn btn-sm btn-outline-primary py-0 px-2 rounded-pill" style="font-size:0.76rem;" onclick="window.requestRmaForOrder('${order.madonhang}')">
                                <i class="fa-solid fa-rotate-right me-1"></i>Gửi lại yêu cầu khác
                              </button>`
                            : ""
                        }
                        <a href="tel:18006868" class="btn btn-sm btn-outline-danger py-0 px-2 rounded-pill text-decoration-none" style="font-size:0.76rem;">
                          <i class="fa-solid fa-phone me-1"></i>Khiếu nại / Hotline 1800.6868
                        </a>
                      </div>`
                    : "";
                  return `
                    <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 p-2 rounded-3 mb-1" style="background:${st.bg}; border:1px solid ${st.border}; font-size:0.84rem;">
                      <div>
                        <i class="fa-solid fa-shield-halved me-1" style="color:${st.color};"></i>
                        <strong>${typeLabel}</strong> (${rma.marma}) · <span class="text-muted">${rma.tensp || "Đơn hàng"}</span>
                        ${rma.phanhoi_admin ? `<div class="small mt-1 text-dark"><i class="fa-solid fa-reply me-1 text-primary"></i><strong>HP STORE phản hồi:</strong> ${rma.phanhoi_admin}</div>` : ""}
                        ${rejectedActions}
                      </div>
                      <span class="badge rounded-pill fw-semibold" style="background:#ffffff; color:${st.color}; border:1px solid ${st.border};">${st.label}</span>
                    </div>
                  `;
                })
                .join("")}
            </div>`
          : "";

      return `
        <div class="card order-container-card mb-3 shadow-sm border-0" style="border-radius: 14px; overflow: hidden;">
            <div class="order-card-header d-flex flex-wrap justify-content-between align-items-center gap-2 p-3 bg-light">
                <div>
                    <span class="text-muted small d-block">MÃ ĐƠN HÀNG</span>
                    <h6 class="fw-bold text-primary mb-0">${order.madonhang}</h6>
                </div>
                <div class="d-flex flex-wrap align-items-center gap-2">
                    <div class="text-md-end me-1">
                        <span class="text-muted small d-block">NGÀY ĐẶT</span>
                        <small class="fw-medium text-dark">${formatNgay}</small>
                    </div>
                    ${paymentPillHTML}
                    ${statusBadgeHTML}
                </div>
            </div>

            ${trackingHTML}

            <div class="p-2 bg-white">
                ${productsHTML}
            </div>

            ${rmaBannerHTML}

            <div class="order-card-footer d-flex flex-wrap justify-content-between align-items-center gap-3 p-3 bg-light border-top">
                <div class="text-muted small">
                    ${hopLeGhiChu ? `<i class="fa-regular fa-comment-dots me-1"></i> Ghi chú: ${order.ghichu}` : ""}
                </div>
                <div class="d-flex align-items-center gap-3 flex-wrap">
                    <div class="text-end">
                        <span class="text-muted small d-block">TỔNG SỐ TIỀN</span>
                        <span class="fs-4 fw-bold text-danger">${totalAmountFormatted} đ</span>
                    </div>
                    <div class="d-flex align-items-center gap-2 flex-wrap">
                        ${payQrAgainBtnHTML}
                        ${reorderBtnHTML}
                        ${actionButtonsHTML}
                    </div>
                </div>
            </div>
        </div>
      `;
    })
    .join("");
}

// 🟢 GỬI YÊU CẦU ĐỔI TRẢ / BẢO HÀNH (RMA)
window.requestRmaForOrder = async function (maDonHang) {
  const userData = JSON.parse(localStorage.getItem("hpstore_user") || "{}");
  if (!userData?.token) return;

  const order = globalOrdersArray.find((o) => String(o.madonhang) === String(maDonHang));
  const productOptions = (order?.sanpham || [])
    .map(
      (p) =>
        `<option value="${p.masp || ""}" data-name="${(p.tensp || "").replace(/"/g, "&quot;")}">${p.tensp || p.masp}</option>`,
    )
    .join("");

  const { value: formValues } = await Swal.fire({
    title: `<span class="fs-5 fw-bold text-dark"><i class="fa-solid fa-shield-halved text-primary me-2"></i>Yêu cầu Đổi trả / Bảo hành</span>`,
    html: `
      <div class="text-start small">
        <div class="mb-2 text-muted">Đơn hàng áp dụng: <strong class="text-primary">#${maDonHang}</strong></div>
        <div class="p-2 rounded-3 mb-3" style="background:#eff6ff; border:1px solid #bfdbfe; font-size:0.78rem; color:#1e3a8a; line-height:1.45;">
          <div class="fw-bold mb-1"><i class="fa-solid fa-circle-info me-1"></i>Chính sách Đổi trả &amp; Bảo hành HP STORE:</div>
          <div>• <strong>1 đổi 1 (30 ngày):</strong> Lỗi phần cứng NSX, còn nguyên hộp/phụ kiện.</div>
          <div>• <strong>Hoàn tiền (30 ngày):</strong> Lỗi NSX hoặc sản phẩm chưa kích hoạt; hoàn trong 3–5 ngày làm việc.</div>
          <div>• <strong>Bảo hành 12 tháng:</strong> Sửa chữa chính hãng miễn phí lỗi kỹ thuật (không áp dụng rơi vỡ/vào nước).</div>
        </div>
        <div class="mb-3">
          <label class="form-label fw-semibold mb-1">Hình thức yêu cầu</label>
          <select id="swalRmaType" class="form-select form-select-sm">
            <option value="BAO_HANH">🛡️ Bảo hành chính hãng (trong 12 tháng)</option>
            <option value="DOI_MOI">🔄 1 đổi 1 lỗi nhà sản xuất (trong 30 ngày)</option>
            <option value="HOAN_TIEN">💳 Yêu cầu hoàn tiền (trong 30 ngày)</option>
          </select>
        </div>
        <div class="mb-3">
          <label class="form-label fw-semibold mb-1">Sản phẩm cần hỗ trợ</label>
          <select id="swalRmaProduct" class="form-select form-select-sm">
            ${productOptions || '<option value="">Toàn bộ đơn hàng</option>'}
          </select>
        </div>
        <div class="mb-1">
          <label class="form-label fw-semibold mb-1">Mô tả chi tiết tình trạng / lỗi <span class="text-danger">*</span></label>
          <textarea id="swalRmaReason" class="form-control form-control-sm" rows="3" placeholder="VD: Máy bị sọc màn hình / không sạc được / muốn đổi máy mới..."></textarea>
        </div>
      </div>
    `,
    showCancelButton: true,
    confirmButtonText: "Gửi yêu cầu ngay",
    cancelButtonText: "Hủy",
    confirmButtonColor: "#2563eb",
    preConfirm: () => {
      const loaiYeuCau = document.getElementById("swalRmaType")?.value;
      const prodSel = document.getElementById("swalRmaProduct");
      const maSP = prodSel?.value || null;
      const tenSP =
        prodSel?.options?.[prodSel.selectedIndex]?.text || "Toàn bộ đơn hàng";
      const lyDo = document.getElementById("swalRmaReason")?.value.trim() || "";
      if (lyDo.length < 8) {
        Swal.showValidationMessage(
          "Vui lòng mô tả chi tiết tình trạng sản phẩm (ít nhất 8 ký tự)!",
        );
        return false;
      }
      return { loaiYeuCau, maSP, tenSP, lyDo };
    },
  });

  if (!formValues) return;

  try {
    const res = await axios.post(
      `${BASE_URL}/rma`,
      {
        maDonHang,
        maSP: formValues.maSP,
        tenSP: formValues.tenSP,
        loaiYeuCau: formValues.loaiYeuCau,
        lyDo: formValues.lyDo,
      },
      { headers: { Authorization: `Bearer ${userData.token}` } },
    );

    await Swal.fire({
      icon: "success",
      title: "Đã tiếp nhận yêu cầu!",
      text: res.data?.message || "HP STORE sẽ phản hồi qua Email / SĐT trong 24h.",
      confirmButtonColor: "#2563eb",
    });

    loadOrderHistoryFromServer(userData.token);
  } catch (err) {
    Swal.fire({
      icon: "error",
      title: "Không thể gửi yêu cầu",
      text: err.response?.data?.message || "Lỗi hệ thống, vui lòng thử lại sau!",
      confirmButtonColor: "#dc3545",
    });
  }
};

// 🟢 MỞ LẠI MÃ QR THANH TOÁN CHO ĐƠN CHỜ CHUYỂN KHOẢN
window.openQrPaymentModal = async function (maDonHang, tongTien) {
  await showQrPaymentModal({
    orderId: maDonHang,
    amount: tongTien,
    confirmButtonText: "Thanh toán sau · Cập nhật danh sách",
    cancelButtonText: "Đóng",
    onPaidSuccess: () => {
      window.location.reload();
    },
    onConfirmManual: () => {
      window.location.reload();
    },
    onCancel: () => {},
    onCancelOrder: async (id) => {
      await window.cancelOrder(id);
    },
  });
};

// 🟢 MUA LẠI 1-CLICK: Đổ toàn bộ sản phẩm còn hàng của đơn cũ vào Giỏ hàng (đồng bộ DB)
window.reorderOrder = async function (maDonHang) {
  const order = globalOrdersArray.find((o) => o.madonhang === maDonHang);
  if (!order || !Array.isArray(order.sanpham) || order.sanpham.length === 0) {
    Swal.fire("Thông báo", "Đơn hàng này không có sản phẩm để mua lại.", "info");
    return;
  }

  Swal.fire({
    title: "Đang kiểm tra tồn kho...",
    text: "Đang thêm sản phẩm từ đơn cũ vào giỏ hàng của bạn",
    allowOutsideClick: false,
    didOpen: () => Swal.showLoading(),
  });

  try {
    // Lấy tồn kho hiện tại từ server để tránh thêm sản phẩm đã hết hàng
    let liveProductMap = new Map();
    try {
      const prodRes = await axios.get(`${BASE_URL}/products`, { timeout: 10000 });
      const prodList = Array.isArray(prodRes.data)
        ? prodRes.data
        : prodRes.data?.data || prodRes.data?.products || [];
      prodList.forEach((p) => {
        const id = String(p.masp || p.MaSP || "").trim();
        if (id) liveProductMap.set(id, p);
      });
    } catch {
      // Nếu không tải được danh sách live, vẫn tiếp tục thêm với dữ liệu đơn cũ
    }

    const cartKey = getActiveCartKey();
    let localCart = [];
    try {
      localCart = JSON.parse(localStorage.getItem(cartKey) || "[]");
    } catch {
      localCart = [];
    }

    let addedCount = 0;
    const skippedNames = [];

    for (const item of order.sanpham) {
      const maSP = String(item.masp || item.MaSP || "").trim();
      if (!maSP) continue;

      const desiredQty = Math.max(1, parseInt(item.soluong || 1, 10) || 1);
      const liveProd = liveProductMap.get(maSP);

      if (liveProd) {
        const stock = Number(liveProd.soluongton ?? liveProd.SoLuongTon ?? 0);
        if (stock <= 0) {
          skippedNames.push(item.tensp || liveProd.tensp || maSP);
          continue;
        }
        const qtyToAdd = Math.min(desiredQty, stock);
        const synced = await syncAddCartItem(maSP, qtyToAdd);
        if (!synced) {
          const existing = localCart.find(
            (c) => String(c.MaSP || c.masp) === maSP,
          );
          if (existing) {
            existing.SoLuong = Math.min(
              stock,
              (parseInt(existing.SoLuong || existing.soluong, 10) || 0) + qtyToAdd,
            );
          } else {
            localCart.push({
              MaSP: maSP,
              TenSP: liveProd.tensp || liveProd.TenSP || item.tensp,
              GiaBan: Number(liveProd.giaban ?? liveProd.GiaBan ?? item.giaban ?? 0),
              HinhAnh: liveProd.hinhanh || liveProd.HinhAnh || item.hinhanh || "",
              SoLuong: qtyToAdd,
              SoLuongTon: stock,
            });
          }
          localStorage.setItem(cartKey, JSON.stringify(localCart));
        }
        addedCount += 1;
      } else {
        const synced = await syncAddCartItem(maSP, desiredQty);
        if (!synced) {
          const existing = localCart.find(
            (c) => String(c.MaSP || c.masp) === maSP,
          );
          if (existing) {
            existing.SoLuong =
              (parseInt(existing.SoLuong || existing.soluong, 10) || 0) +
              desiredQty;
          } else {
            localCart.push({
              MaSP: maSP,
              TenSP: item.tensp || "Sản phẩm",
              GiaBan: Number(item.giaban || 0),
              HinhAnh: item.hinhanh || "",
              SoLuong: desiredQty,
            });
          }
          localStorage.setItem(cartKey, JSON.stringify(localCart));
        }
        addedCount += 1;
      }
    }

    if (addedCount === 0) {
      Swal.fire({
        icon: "warning",
        title: "Không thể mua lại",
        text: "Các sản phẩm trong đơn hàng này hiện đã hết hàng.",
        confirmButtonColor: "#2563eb",
      });
      return;
    }

    const skippedHtml =
      skippedNames.length > 0
        ? `<div class="small text-warning mt-2">Đã bỏ qua ${skippedNames.length} sản phẩm hết hàng: <b>${skippedNames.join(", ")}</b></div>`
        : "";

    const dialog = await Swal.fire({
      icon: "success",
      title: "Đã thêm vào giỏ hàng!",
      html: `Đã nạp lại <b>${addedCount} sản phẩm</b> từ đơn <b>${maDonHang}</b> vào giỏ hàng của bạn.${skippedHtml}`,
      showCancelButton: true,
      confirmButtonColor: "#2563eb",
      cancelButtonColor: "#64748b",
      confirmButtonText: "Đến giỏ hàng ngay",
      cancelButtonText: "Ở lại trang này",
    });

    if (dialog.isConfirmed) {
      window.location.href = "/src/pages/cart.html";
    }
  } catch (err) {
    console.error("Lỗi mua lại đơn hàng:", err);
    Swal.fire(
      "Lỗi",
      "Không thể thêm sản phẩm vào giỏ hàng lúc này. Vui lòng thử lại!",
      "error",
    );
  }
};

// 🟢 ĐỒNG BỘ WINDOW GLOBAL CHO ES MODULES AN TOÀN
window.cancelOrder = async function (maDonHang) {
  const userData = JSON.parse(localStorage.getItem("hpstore_user"));

  const confirmResult = await Swal.fire({
    title: "Xác nhận hủy đơn?",
    text: `Bạn có chắc chắn muốn hủy đơn hàng ${maDonHang} không? Hành động này không thể hoàn tác!`,
    icon: "question",
    showCancelButton: true,
    confirmButtonColor: "#dc3545",
    cancelButtonColor: "#6c757d",
    confirmButtonText: "Đồng ý hủy",
    cancelButtonText: "Suy nghĩ lại",
  });

  if (confirmResult.isConfirmed) {
    try {
      const response = await axios.patch(
        `${BASE_URL}/orders/cancel/${maDonHang}`,
        {},
        { headers: { Authorization: `Bearer ${userData.token}` } },
      );

      if (response.data.success) {
        await Swal.fire(
          "Đã hủy!",
          "Đơn hàng của bạn đã được hủy thành công.",
          "success",
        );
        loadOrderHistoryFromServer(userData.token);
      } else {
        Swal.fire(
          "Thất bại",
          response.data.message || "Không thể hủy đơn.",
          "error",
        );
      }
    } catch (err) {
      console.error("Lỗi hủy đơn:", err);
      Swal.fire(
        "Lỗi hệ thống",
        err.response?.data?.message || "Không thể thực hiện yêu cầu lúc này.",
        "error",
      );
    }
  }
};

window.viewInvoice = function (maDonHang) {
  const order = globalOrdersArray.find((o) => o.madonhang === maDonHang);
  if (!order) return;

  const modalBody = document.getElementById("invoice-modal-body");
  if (!modalBody) return;

  modalBody.innerHTML = `
    <div id="invoice-print-area" class="p-4" style="font-family: 'Segoe UI', Roboto, sans-serif; background: #fff;">
      <div class="text-center mb-4">
        <h4 class="fw-bold text-uppercase tracking-wide m-0" style="color: #6f42c1;">HP STORE</h4>
        <small class="text-muted">Đẳng cấp công nghệ - Trải nghiệm đỉnh cao</small>
        <hr class="my-3 opacity-50">
      </div>
      
      <div class="row g-2 small mb-4 text-dark">
        <div class="col-6"><strong>Mã hóa đơn:</strong> HD-${order.madonhang}</div>
        <div class="col-6 text-end"><strong>Ngày xuất:</strong> ${new Date().toLocaleDateString("vi-VN")}</div>
        <div class="col-12"><strong>Mã đơn hàng liên kết:</strong> ${order.madonhang}</div>
        <div class="col-12"><strong>Trạng thái giao dịch:</strong> <span class="text-success fw-bold"><i class="fa-solid fa-shield-check"></i> Đã thanh toán</span></div>
      </div>

      <table class="table table-sm table-borderless small mb-4">
        <thead>
          <tr class="border-bottom text-muted">
            <th>Tên sản phẩm</th>
            <th class="text-center">SL</th>
            <th class="text-end">Thành tiền</th>
          </tr>
        </thead>
        <tbody>
          ${(order.sanpham || [])
            .map(
              (item) => `
            <tr class="border-bottom-subtle">
              <td style="padding: 8px 0;">${item.tensp}</td>
              <td class="text-center" style="padding: 8px 0;">${item.soluong}</td>
              <td class="text-end fw-medium" style="padding: 8px 0;">${(Number(item.giaban) || 0).toLocaleString("vi-VN")} đ</td>
            </tr>
          `,
            )
            .join("")}
        </tbody>
      </table>

      <div class="border-top pt-3 text-end">
        <span class="text-muted small d-block">TỔNG TIỀN THANH TOÁN</span>
        <h3 class="fw-bold text-danger m-0">${(Number(order.tongtien) || 0).toLocaleString("vi-VN")} đ</h3>
      </div>
      
      <div class="text-center mt-5 text-muted small">
        <p class="fst-italic mb-1">Cảm ơn quý khách đã tin tưởng và mua sắm tại HP STORE!</p>
        <small style="font-size: 10px;">(Hóa đơn điện tử được khởi tạo tự động dựa trên giao dịch hợp lệ)</small>
      </div>
    </div>
  `;

  const btnDownload = document.getElementById("btn-download-pdf");
  if (btnDownload) {
    btnDownload.onclick = function () {
      const element = document.getElementById("invoice-print-area");
      if (typeof html2pdf === "undefined") {
        Swal.fire(
          "Thông báo",
          "Thư viện PDF đang tải, vui lòng thử lại sau vài giây!",
          "warning",
        );
        return;
      }

      const options = {
        margin: 10,
        filename: `HoaDon_HPSTORE_${order.madonhang}.pdf`,
        image: { type: "jpeg", quality: 0.98 },
        html2canvas: { scale: 2, useCORS: true },
        jsPDF: { unit: "mm", format: "a4", orientation: "portrait" },
      };

      html2pdf().set(options).from(element).save();
    };
  }

  const invoiceModalElement = document.getElementById("invoiceModal");
  if (invoiceModalElement) {
    const invoiceModal = new bootstrap.Modal(invoiceModalElement);
    invoiceModal.show();
  }
};
