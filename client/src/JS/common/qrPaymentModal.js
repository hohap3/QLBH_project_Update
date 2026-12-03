import axios from "axios";
import Swal from "sweetalert2";
import { BASE_URL } from "./header.js";

/**
 * Hiển thị Modal thanh toán VietQR nâng cao UX (dùng chung cho Checkout & Lịch sử đơn hàng):
 * - Tự động tải cấu hình ngân hàng từ /api/payment/bank-config (không hardcode STK trong frontend)
 * - Đồng hồ đếm ngược phiên QR (15 phút)
 * - Tự động kiểm tra trạng thái thanh toán mỗi 3 giây (SePay Webhook)
 * - Nút "Kiểm tra giao dịch ngay" cho khách bấm chủ động
 * - Nút Copy 1-click (STK, Số tiền, Nội dung CK) + Tải ảnh QR
 */
export async function showQrPaymentModal({
  orderId,
  amount,
  bankConfig = null,
  onPaidSuccess = null,
  onConfirmManual = null,
  onCancel = null,
  onCancelOrder = null,
  confirmButtonText = "Thanh toán sau · Xem đơn hàng",
  cancelButtonText = "Về trang chủ",
}) {
  let cfg = bankConfig;
  if (!cfg || !cfg.accountNo) {
    try {
      const res = await axios.get(`${BASE_URL}/payment/bank-config`, {
        timeout: 6000,
      });
      if (res.data?.success && res.data?.data) {
        cfg = {
          bankId: res.data.data.bankId || "MB",
          accountNo: res.data.data.accountNo || "",
          accountName: res.data.data.accountName || "HP STORE",
          sepayConfigured: Boolean(res.data.data.sepayConfigured),
        };
      }
    } catch {
      cfg = {
        bankId: "MB",
        accountNo: "",
        accountName: "HP STORE",
        sepayConfigured: false,
      };
    }
  }

  const orderCodeClean = String(orderId || "").trim();
  const totalAmount = Math.max(0, Number(amount) || 0);
  const memo = orderCodeClean.toUpperCase().startsWith("DH")
    ? `HPSTORE ${orderCodeClean}`
    : `HPSTORE DH${orderCodeClean}`;
  const hasBankAccount = Boolean(cfg.accountNo);
  const qrUrl = hasBankAccount
    ? `https://img.vietqr.io/image/${cfg.bankId}-${cfg.accountNo}-compact2.jpg?amount=${totalAmount}&addInfo=${encodeURIComponent(memo)}&accountName=${encodeURIComponent(cfg.accountName)}`
    : "";

  let pollInterval = null;
  let countdownInterval = null;
  let autoPaidHandled = false;
  let remainingSec = 15 * 60; // 15 phút

  const formatCountdown = (sec) => {
    const m = Math.floor(Math.max(0, sec) / 60);
    const s = Math.max(0, sec) % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  };

  const stopTimers = () => {
    if (pollInterval) {
      clearInterval(pollInterval);
      pollInterval = null;
    }
    if (countdownInterval) {
      clearInterval(countdownInterval);
      countdownInterval = null;
    }
  };

  const handlePaidTransition = async () => {
    if (autoPaidHandled) return;
    autoPaidHandled = true;
    stopTimers();
    Swal.close();

    const paidDialog = await Swal.fire({
      icon: "success",
      title: "Thanh toán thành công!",
      html: `
        <div class="text-center">
          <p class="mb-2">Hệ thống đã tự động xác nhận chuyển khoản từ <b>${cfg.bankId.toUpperCase()}</b> cho đơn <b>${orderCodeClean}</b>.</p>
          <div class="d-inline-block px-3 py-2 rounded-3 mb-2" style="background:#ecfdf5; border:1px solid #6ee7b7; color:#047857;">
            <i class="fa-solid fa-circle-check me-1"></i>
            Số tiền đã nhận: <b>${totalAmount.toLocaleString("vi-VN")} đ</b>
          </div>
          <p class="small text-muted mb-0">Đơn hàng đã tự động chuyển sang trạng thái <b>Đang xử lý</b> và email xác nhận đang được gửi tới bạn.</p>
        </div>
      `,
      showCancelButton: Boolean(onCancel),
      confirmButtonColor: "#2563eb",
      cancelButtonColor: "#64748b",
      confirmButtonText: onPaidSuccess ? "Hoàn tất" : "Xem đơn hàng của tôi",
      cancelButtonText: "Về trang chủ",
      allowOutsideClick: false,
    });

    if (typeof onPaidSuccess === "function") {
      onPaidSuccess(paidDialog);
    } else if (paidDialog.isConfirmed) {
      window.location.href = "/src/pages/order-history.html";
    } else {
      window.location.href = "/";
    }
  };

  const checkPaymentOnce = async (isManual = false) => {
    const statusBox = Swal.getPopup()?.querySelector("#qrLiveStatusBox");
    const checkBtn = Swal.getPopup()?.querySelector("#btnCheckQrNow");
    if (isManual && checkBtn) {
      checkBtn.disabled = true;
      checkBtn.innerHTML =
        '<i class="fa-solid fa-spinner fa-spin me-1"></i>Đang kiểm tra...';
    }

    try {
      const statusRes = await axios.get(
        `${BASE_URL}/payment/status/${encodeURIComponent(orderCodeClean)}`,
        { timeout: 6000 },
      );

      if (statusRes.data?.success && statusRes.data?.isPaid) {
        await handlePaidTransition();
        return true;
      }

      if (isManual && statusBox) {
        statusBox.style.background = "#fffbeb";
        statusBox.style.color = "#92400e";
        statusBox.style.borderColor = "#fde68a";
        statusBox.innerHTML = `<i class="fa-solid fa-clock me-1"></i><span>Chưa ghi nhận tiền vào cho đơn <b>${orderCodeClean}</b> — hệ thống vẫn đang tự động kiểm tra mỗi 3 giây...</span>`;
      }
    } catch {
      if (isManual && statusBox) {
        statusBox.style.background = "#fef2f2";
        statusBox.style.color = "#b91c1c";
        statusBox.style.borderColor = "#fecaca";
        statusBox.innerHTML = `<i class="fa-solid fa-wifi me-1"></i><span>Kết nối tạm gián đoạn, vui lòng bấm kiểm tra lại sau vài giây.</span>`;
      }
    } finally {
      if (isManual && checkBtn) {
        checkBtn.disabled = false;
        checkBtn.innerHTML =
          '<i class="fa-solid fa-arrows-rotate me-1"></i>Kiểm tra giao dịch ngay';
      }
    }
    return false;
  };

  const liveStatusBanner = cfg.sepayConfigured
    ? `<div id="qrLiveStatusBox" class="small mt-2 mb-0 px-3 py-2 rounded-3 d-flex align-items-center justify-content-center gap-2 fw-semibold" style="background: #eff6ff; color: #1d4ed8; border: 1px solid #bfdbfe;">
         <i class="fa-solid fa-spinner fa-spin"></i>
         <span>Đang chờ hệ thống tự động xác nhận chuyển khoản từ ${cfg.bankId.toUpperCase()}...</span>
       </div>`
    : `<div id="qrLiveStatusBox" class="small mt-2 mb-0 px-3 py-2 rounded-3" style="background: #fffbeb; color: #92400e; border: 1px solid #fde68a;">
         <i class="fa-solid fa-circle-info me-1"></i> Sau khi chuyển khoản thành công, vui lòng bấm kiểm tra hoặc xác nhận bên dưới.
       </div>`;

  const dialogResult = await Swal.fire({
    title: "Thanh Toán Chuyển Khoản QR",
    width: 510,
    html: `
      <div class="text-center">
        <div class="d-flex flex-wrap justify-content-center align-items-center gap-2 mb-2">
          <span class="badge rounded-pill px-3 py-2 fw-semibold" style="background:#f1f5f9; color:#0f172a; border:1px solid #cbd5e1;">
            <i class="fa-solid fa-receipt me-1 text-primary"></i>Mã đơn: ${orderCodeClean}
          </span>
          <span class="badge rounded-pill px-3 py-2 fw-semibold" style="background:#eff6ff; color:#1d4ed8; border:1px solid #bfdbfe;">
            <i class="fa-regular fa-clock me-1"></i>Hiệu lực: <span id="qrCountdownText">15:00</span>
          </span>
        </div>

        <div class="d-flex justify-content-center gap-2 text-muted mb-2" style="font-size: 0.78rem;">
          <span><b>1.</b> Mở App Ngân hàng</span>
          <span>•</span>
          <span><b>2.</b> Quét mã QR</span>
          <span>•</span>
          <span><b>3.</b> Tự động xác nhận</span>
        </div>

        ${
          hasBankAccount
            ? `<div class="p-2 border rounded-4 bg-white shadow-sm d-inline-block mb-2">
                 <img id="qrPaymentImg" src="${qrUrl}" alt="Mã QR Thanh Toán" style="max-width: 220px; width: 100%; height: auto; border-radius: 10px;">
               </div>
               <div class="d-flex flex-wrap justify-content-center gap-2 mb-3">
                 <button type="button" id="btnDownloadQr" class="btn btn-sm btn-outline-secondary rounded-pill px-3">
                   <i class="fa-solid fa-download me-1"></i>Tải mã QR
                 </button>
                 <button type="button" id="btnCheckQrNow" class="btn btn-sm btn-outline-primary rounded-pill px-3 fw-semibold">
                   <i class="fa-solid fa-arrows-rotate me-1"></i>Kiểm tra giao dịch ngay
                 </button>
               </div>`
            : `<div class="alert alert-warning small text-start mb-3">
                 Chưa cấu hình biến môi trường <b>BANK_ACCOUNT_NO</b> trên server Backend. Vui lòng thiết lập trên Render để hiển thị mã QR ngân hàng.
               </div>`
        }

        <div class="text-start px-3 py-2 border rounded-3 bg-light" style="font-size: 0.87rem;">
          <div class="d-flex justify-content-between align-items-center py-1 border-bottom">
            <span><b>Ngân hàng:</b> ${cfg.bankId.toUpperCase()} (${cfg.accountName})</span>
          </div>
          <div class="d-flex justify-content-between align-items-center py-1 border-bottom">
            <span><b>Số tài khoản:</b> <span class="text-primary fw-bold">${cfg.accountNo || "(Chưa cấu hình)"}</span></span>
            ${
              hasBankAccount
                ? `<button type="button" class="btn btn-sm btn-light border px-2 py-0 qr-copy-btn" data-copy="${cfg.accountNo}" title="Sao chép số tài khoản">
                     <i class="fa-regular fa-copy"></i> Copy
                   </button>`
                : ""
            }
          </div>
          <div class="d-flex justify-content-between align-items-center py-1 border-bottom">
            <span><b>Số tiền:</b> <span class="text-danger fw-bold">${totalAmount.toLocaleString("vi-VN")} đ</span></span>
            <button type="button" class="btn btn-sm btn-light border px-2 py-0 qr-copy-btn" data-copy="${totalAmount}" title="Sao chép số tiền">
              <i class="fa-regular fa-copy"></i> Copy
            </button>
          </div>
          <div class="d-flex justify-content-between align-items-center pt-1">
            <span><b>Nội dung CK:</b> <span class="text-success fw-bold">${memo}</span></span>
            <button type="button" class="btn btn-sm btn-light border px-2 py-0 qr-copy-btn" data-copy="${memo}" title="Sao chép nội dung chuyển khoản">
              <i class="fa-regular fa-copy"></i> Copy
            </button>
          </div>
        </div>

        ${liveStatusBanner}
        ${
          typeof onCancelOrder === "function"
            ? `<div class="mt-2">
                 <button type="button" id="btnCancelQrOrder" class="btn btn-link btn-sm text-danger text-decoration-none p-0" style="font-size: 0.82rem;">
                   <i class="fa-solid fa-trash-can me-1"></i>Đổi ý? Hủy đơn hàng này
                 </button>
               </div>`
            : ""
        }
      </div>
    `,
    showCancelButton: Boolean(cancelButtonText),
    confirmButtonColor: "#2563eb",
    cancelButtonColor: "#64748b",
    confirmButtonText,
    cancelButtonText,
    allowOutsideClick: false,
    didOpen: () => {
      const popup = Swal.getPopup();

      // Copy 1-click
      popup.querySelectorAll(".qr-copy-btn").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const value = btn.getAttribute("data-copy") || "";
          try {
            await navigator.clipboard.writeText(value);
            const orig = btn.innerHTML;
            btn.innerHTML =
              '<i class="fa-solid fa-check text-success"></i> Đã chép';
            btn.classList.add("border-success");
            setTimeout(() => {
              btn.innerHTML = orig;
              btn.classList.remove("border-success");
            }, 1500);
          } catch {
            window.prompt("Sao chép nội dung:", value);
          }
        });
      });

      // Tải ảnh QR
      const downloadBtn = popup.querySelector("#btnDownloadQr");
      if (downloadBtn && qrUrl) {
        downloadBtn.addEventListener("click", async () => {
          try {
            const imgResp = await fetch(qrUrl);
            const blob = await imgResp.blob();
            const blobUrl = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = blobUrl;
            a.download = `QR-HPSTORE-${orderCodeClean}.jpg`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            URL.revokeObjectURL(blobUrl);
          } catch {
            window.open(qrUrl, "_blank");
          }
        });
      }

      // Kiểm tra giao dịch ngay
      const checkBtn = popup.querySelector("#btnCheckQrNow");
      if (checkBtn) {
        checkBtn.addEventListener("click", () => {
          void checkPaymentOnce(true);
        });
      }

      // Hủy đơn ngay từ modal QR (nếu khách đổi ý trước khi chuyển khoản)
      const cancelOrderBtn = popup.querySelector("#btnCancelQrOrder");
      if (cancelOrderBtn && typeof onCancelOrder === "function") {
        cancelOrderBtn.addEventListener("click", async () => {
          stopTimers();
          autoPaidHandled = true;
          Swal.close();
          await onCancelOrder(orderCodeClean);
        });
      }

      // Đếm ngược 15 phút
      const countdownEl = popup.querySelector("#qrCountdownText");
      countdownInterval = setInterval(() => {
        remainingSec -= 1;
        if (countdownEl) {
          countdownEl.innerText = formatCountdown(remainingSec);
        }
        if (remainingSec <= 0) {
          stopTimers();
          const statusBox = popup.querySelector("#qrLiveStatusBox");
          if (statusBox) {
            statusBox.style.background = "#fef2f2";
            statusBox.style.color = "#b91c1c";
            statusBox.style.borderColor = "#fecaca";
            statusBox.innerHTML = `<i class="fa-solid fa-hourglass-end me-1"></i><span>Hết phiên chờ tự động. Bạn vẫn có thể bấm <b>Kiểm tra giao dịch ngay</b> hoặc thanh toán lại trong <b>Lịch sử đơn hàng</b>.</span>`;
          }
        }
      }, 1000);

      // Polling tự động mỗi 3 giây
      pollInterval = setInterval(() => {
        void checkPaymentOnce(false);
      }, 3000);
    },
    willClose: () => {
      stopTimers();
    },
  });

  if (autoPaidHandled) return;
  if (dialogResult.isConfirmed) {
    if (typeof onConfirmManual === "function") onConfirmManual();
    else window.location.href = "/src/pages/order-history.html";
  } else if (typeof onCancel === "function") {
    onCancel();
  }
}
