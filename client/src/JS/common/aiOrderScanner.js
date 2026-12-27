// client/src/JS/common/aiOrderScanner.js
// AI Scan ảnh tờ đơn / danh sách viết tay -> Đối chiếu kho thật -> Tạo đơn hàng lưu Neon PostgreSQL

import axios from "axios";
import Swal from "sweetalert2";
import { Modal } from "bootstrap";
import { BASE_URL } from "./header";

function esc(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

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

function fmtVnd(n) {
  return `${Math.round(Number(n || 0)).toLocaleString("vi-VN")}đ`;
}

// Nén ảnh phía trình duyệt bằng Canvas (max width 1400px, JPEG 0.85) chống lỗi 413 và tăng tốc quét AI
function compressImageFileToBase64(file, maxWidth = 1400, quality = 0.85) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Không thể đọc file ảnh"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("File ảnh không hợp lệ"));
      img.onload = () => {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const w = Math.round(img.width * scale);
        const h = Math.round(img.height * scale);
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL("image/jpeg", quality);
        resolve(dataUrl);
      };
      img.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
  });
}

// Tạo ảnh tờ đơn viết tay mẫu (Canvas) để kiểm thử nhanh 1 chạm ngay trên web
function generateSampleHandwrittenSlipDataUrl() {
  const canvas = document.createElement("canvas");
  canvas.width = 920;
  canvas.height = 640;
  const ctx = canvas.getContext("2d");

  // Nền giấy sổ tay kẻ dòng nhẹ
  ctx.fillStyle = "#fffef7";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = "#dbeafe";
  ctx.lineWidth = 1;
  for (let y = 90; y < 600; y += 44) {
    ctx.beginPath();
    ctx.moveTo(40, y);
    ctx.lineTo(880, y);
    ctx.stroke();
  }

  // Viền khung
  ctx.strokeStyle = "#94a3b8";
  ctx.lineWidth = 2;
  ctx.strokeRect(24, 24, canvas.width - 48, canvas.height - 48);

  // Tiêu đề phiếu
  ctx.fillStyle = "#0f172a";
  ctx.font = "bold 28px Georgia, serif";
  ctx.fillText("PHIEU DAT HANG HP STORE (GHI TAY)", 180, 72);

  // Nội dung kiểu chữ viết tay
  ctx.fillStyle = "#1e3a8a";
  ctx.font = "italic 25px 'Segoe Print', 'Comic Sans MS', cursive, sans-serif";
  const lines = [
    "Khach hang: Nguyen Minh Tuan",
    "SDT: 0912345678",
    "Dia chi: 120 Nguyen Thai Hoc, Quan 1, TP.HCM",
    "",
    "Danh sach san pham:",
    "- iPhone 15 Pro Max 256GB x 1",
    "- Sac nhanh Belkin 50W x 2",
    "- Apple EarPods USB-C x 1",
    "",
    "Ghi chu: Giao gio hanh chinh, goi truoc 15 phut",
  ];
  lines.forEach((line, idx) => {
    ctx.fillText(line, 62, 130 + idx * 44);
  });

  return canvas.toDataURL("image/jpeg", 0.9);
}

// Mở trang in phiếu ghi đơn mẫu khổ A5
function openPrintableOrderTemplate() {
  const win = window.open("", "_blank", "width=760,height=900");
  if (!win) {
    Swal.fire("Thông báo", "Trình duyệt đã chặn cửa sổ in. Vui lòng cho phép pop-up!", "info");
    return;
  }
  win.document.write(`
    <!doctype html>
    <html lang="vi">
    <head>
      <meta charset="UTF-8" />
      <title>Phiếu Ghi Đơn Mẫu A5 - HP STORE</title>
      <style>
        body { font-family: Arial, sans-serif; color: #0f172a; padding: 24px; max-width: 640px; margin: auto; }
        .box { border: 2px solid #0f172a; border-radius: 10px; padding: 22px; }
        h2 { margin: 0 0 4px; text-align: center; letter-spacing: 0.5px; }
        .sub { text-align: center; color: #475569; font-size: 12.5px; margin-bottom: 18px; }
        .field { margin-bottom: 14px; font-size: 14px; display: flex; align-items: flex-end; gap: 8px; }
        .label { font-weight: 700; white-space: nowrap; }
        .line { flex: 1; border-bottom: 1.5px dotted #64748b; height: 20px; }
        table { width: 100%; border-collapse: collapse; margin: 16px 0; }
        th, td { border: 1.5px solid #334155; padding: 9px 10px; font-size: 13.5px; }
        th { background: #f1f5f9; }
        td { height: 32px; }
        .tip { font-size: 11.5px; color: #475569; margin-top: 12px; }
        @media print { .no-print { display: none; } }
      </style>
    </head>
    <body>
      <div class="no-print" style="text-align:right; margin-bottom:12px;">
        <button onclick="window.print()" style="padding:8px 16px; background:#2563eb; color:#fff; border:0; border-radius:6px; cursor:pointer; font-weight:700;">🖨️ In phiếu ngay</button>
      </div>
      <div class="box">
        <h2>PHIẾU ĐẶT HÀNG · HP STORE</h2>
        <div class="sub">Mẫu chuẩn hỗ trợ AI Scan nhận diện tạo đơn hàng tự động</div>
        <div class="field"><span class="label">Khách hàng:</span><span class="line"></span></div>
        <div class="field"><span class="label">Số điện thoại:</span><span class="line"></span></div>
        <div class="field"><span class="label">Email (tùy chọn):</span><span class="line"></span></div>
        <div class="field"><span class="label">Địa chỉ giao hàng:</span><span class="line"></span></div>
        <table>
          <thead>
            <tr>
              <th style="width: 48px;">STT</th>
              <th>Tên sản phẩm (có thể ghi gọn)</th>
              <th style="width: 90px;">Số lượng</th>
            </tr>
          </thead>
          <tbody>
            <tr><td style="text-align:center;">1</td><td></td><td></td></tr>
            <tr><td style="text-align:center;">2</td><td></td><td></td></tr>
            <tr><td style="text-align:center;">3</td><td></td><td></td></tr>
            <tr><td style="text-align:center;">4</td><td></td><td></td></tr>
            <tr><td style="text-align:center;">5</td><td></td><td></td></tr>
          </tbody>
        </table>
        <div class="field"><span class="label">Ghi chú:</span><span class="line"></span></div>
        <div class="tip">Mẹo chụp ảnh rõ nét: đặt phiếu nơi đủ sáng, chụp thẳng góc để AI đọc chính xác nhất.</div>
      </div>
    </body>
    </html>
  `);
  win.document.close();
}

export function initAiOrderScanner(onOrderCreated) {
  const btnOpen = document.getElementById("btnOpenAiScanOrder");
  const modalEl = document.getElementById("aiScanOrderModal");
  if (!btnOpen || !modalEl) return;

  const modal = new Modal(modalEl);
  const fileInput = document.getElementById("aiScanFileInput");
  const previewImg = document.getElementById("aiScanPreviewImg");
  const previewPlaceholder = document.getElementById("aiScanPlaceholder");
  const btnRunScan = document.getElementById("btnRunAiScan");
  const btnUseSample = document.getElementById("btnUseSampleSlip");
  const btnPrintTpl = document.getElementById("btnPrintOrderTemplate");
  const branchSelect = document.getElementById("aiScanBranch");
  const paymentSelect = document.getElementById("aiScanPayment");
  const statusBanner = document.getElementById("aiScanStatusBanner");

  const custNameInput = document.getElementById("aiScanCustName");
  const custPhoneInput = document.getElementById("aiScanCustPhone");
  const custEmailInput = document.getElementById("aiScanCustEmail");
  const custAddrInput = document.getElementById("aiScanCustAddress");
  const custNoteInput = document.getElementById("aiScanCustNote");
  const customerBadgeEl = document.getElementById("aiScanCustomerBadge");
  const btnWalkIn = document.getElementById("btnAiScanWalkIn");

  const itemsTbody = document.getElementById("aiScanItemsBody");
  const btnAddRow = document.getElementById("btnAiScanAddRow");
  const grandTotalEl = document.getElementById("aiScanGrandTotal");
  const btnConfirmCreate = document.getElementById("btnAiScanConfirmOrder");

  let currentImageDataUrl = "";
  let catalogProducts = [];
  let scannedRows = [];

  const loadCatalogFallback = async () => {
    if (catalogProducts.length > 0) return;
    try {
      const res = await axios.get(`${BASE_URL}/productsClient?limit=100`);
      const list = Array.isArray(res.data) ? res.data : res.data?.data || res.data?.products || [];
      catalogProducts = list
        .filter((p) => Number(p.giaban || p.GiaBan || 0) >= 10000 && !/test/i.test(p.tensp || p.TenSP || ""))
        .map((p) => ({
          masp: p.masp || p.MaSP,
          tensp: p.tensp || p.TenSP,
          giaban: Number(p.giaban || p.GiaBan || 0),
          tonkho: Number(p.soluongton ?? p.SoLuongTon ?? 0),
        }));
    } catch {}
  };

  const setBanner = (type, html) => {
    if (!statusBanner) return;
    if (!html) {
      statusBanner.className = "d-none";
      statusBanner.innerHTML = "";
      return;
    }
    const cls =
      type === "success"
        ? "alert alert-success py-2 px-3 small mb-3 rounded-3"
        : type === "warning"
          ? "alert alert-warning py-2 px-3 small mb-3 rounded-3"
          : type === "danger"
            ? "alert alert-danger py-2 px-3 small mb-3 rounded-3"
            : "alert alert-info py-2 px-3 small mb-3 rounded-3";
    statusBanner.className = cls;
    statusBanner.innerHTML = html;
  };

  const renderScannedRows = () => {
    if (!itemsTbody) return;
    if (scannedRows.length === 0) {
      itemsTbody.innerHTML = `
        <tr>
          <td colspan="5" class="text-center text-muted py-4 small">
            Chưa có sản phẩm nào. Hãy tải ảnh tờ đơn và bấm <strong>AI Quét ảnh đơn</strong> hoặc bấm <strong>+ Thêm dòng</strong>.
          </td>
        </tr>
      `;
      if (grandTotalEl) grandTotalEl.innerText = "0đ";
      return;
    }

    let grandTotal = 0;
    const optionsHtml = catalogProducts
      .map(
        (p) =>
          `<option value="${esc(p.masp)}">${esc(p.tensp)} (${fmtVnd(p.giaban)} · Tồn: ${p.tonkho})</option>`,
      )
      .join("");

    itemsTbody.innerHTML = scannedRows
      .map((row, idx) => {
        const lineTotal = Number(row.giaBan || 0) * Math.max(1, Number(row.soLuong || 1));
        grandTotal += lineTotal;
        const unmatchedHint = !row.maSP
          ? `<div class="text-warning-emphasis mt-1" style="font-size: 11px;"><i class="fa-solid fa-triangle-exclamation me-1"></i>Chưa khớp kho (giấy ghi: "${esc(row.rawText)}") — chọn sản phẩm bên trên</div>`
          : row.rawText && row.rawText.toLowerCase() !== String(row.tenSP || "").toLowerCase()
            ? `<div class="text-muted mt-1" style="font-size: 11px;">Giấy ghi: "${esc(row.rawText)}"</div>`
            : "";

        return `
          <tr class="${!row.maSP ? "table-warning" : ""}">
            <td>
              <select class="form-select form-select-sm ai-scan-prod-select" data-idx="${idx}">
                <option value="">-- Chọn sản phẩm trong kho --</option>
                ${optionsHtml}
              </select>
              ${unmatchedHint}
            </td>
            <td style="width: 82px;">
              <input
                type="number"
                min="1"
                max="99"
                class="form-control form-control-sm text-center ai-scan-qty-input"
                data-idx="${idx}"
                value="${Math.max(1, Number(row.soLuong || 1))}"
              />
            </td>
            <td class="text-end text-nowrap small fw-semibold">${fmtVnd(row.giaBan)}</td>
            <td class="text-end text-nowrap small fw-bold text-primary">${fmtVnd(lineTotal)}</td>
            <td class="text-center" style="width: 44px;">
              <button type="button" class="btn btn-sm btn-outline-danger border-0 ai-scan-del-row" data-idx="${idx}" title="Xóa dòng">
                <i class="fa-regular fa-trash-can"></i>
              </button>
            </td>
          </tr>
        `;
      })
      .join("");

    // Gán selected value cho từng dropdown
    itemsTbody.querySelectorAll(".ai-scan-prod-select").forEach((sel) => {
      const idx = Number(sel.getAttribute("data-idx"));
      sel.value = scannedRows[idx]?.maSP || "";
      sel.onchange = () => {
        const chosenId = sel.value;
        const prod = catalogProducts.find((p) => p.masp === chosenId);
        if (prod) {
          scannedRows[idx].maSP = prod.masp;
          scannedRows[idx].tenSP = prod.tensp;
          scannedRows[idx].giaBan = prod.giaban;
          scannedRows[idx].tonKho = prod.tonkho;
          scannedRows[idx].matched = true;
        } else {
          scannedRows[idx].maSP = "";
          scannedRows[idx].tenSP = "";
          scannedRows[idx].giaBan = 0;
          scannedRows[idx].matched = false;
        }
        renderScannedRows();
      };
    });

    itemsTbody.querySelectorAll(".ai-scan-qty-input").forEach((inp) => {
      const idx = Number(inp.getAttribute("data-idx"));
      inp.onchange = () => {
        scannedRows[idx].soLuong = Math.max(1, parseInt(inp.value, 10) || 1);
        renderScannedRows();
      };
    });

    itemsTbody.querySelectorAll(".ai-scan-del-row").forEach((btn) => {
      const idx = Number(btn.getAttribute("data-idx"));
      btn.onclick = () => {
        scannedRows.splice(idx, 1);
        renderScannedRows();
      };
    });

    if (grandTotalEl) grandTotalEl.innerText = fmtVnd(grandTotal);
  };

  const setPreviewImage = (dataUrl) => {
    currentImageDataUrl = dataUrl;
    if (previewImg) {
      previewImg.src = dataUrl;
      previewImg.classList.remove("d-none");
    }
    if (previewPlaceholder) previewPlaceholder.classList.add("d-none");
    if (btnRunScan) btnRunScan.disabled = false;
  };

  const setCustomerBadge = (match) => {
    if (!customerBadgeEl) return;
    if (!match || !match.type) {
      customerBadgeEl.className = "d-none";
      customerBadgeEl.innerHTML = "";
      return;
    }
    if (match.type === "MEMBER") {
      customerBadgeEl.className = "rounded-3 px-3 py-2 small border border-success-subtle bg-success-subtle text-success-emphasis mb-2";
      customerBadgeEl.innerHTML = `<i class="fa-solid fa-user-check me-1"></i><strong>Đã nhận diện tài khoản thành viên</strong> (${esc(match.hoTen || "Thành viên")}${match.maKH ? ` · Mã: ${esc(match.maKH)}` : ""}${match.email ? ` · ${esc(match.email)}` : ""}). Đơn sẽ gắn trực tiếp vào lịch sử của khách.`;
    } else if (match.type === "RETURNING_GUEST") {
      customerBadgeEl.className = "rounded-3 px-3 py-2 small border border-primary-subtle bg-primary-subtle text-primary-emphasis mb-2";
      customerBadgeEl.innerHTML = `<i class="fa-solid fa-user-clock me-1"></i><strong>Khách vãng lai đã từng mua</strong> (${esc(match.hoTen || "Khách vãng lai")} · Mã: ${esc(match.maKH || "")}). Hệ thống sẽ gom vào hồ sơ khách cũ, không tạo trùng.`;
    } else {
      customerBadgeEl.className = "rounded-3 px-3 py-2 small border bg-light text-secondary mb-2";
      customerBadgeEl.innerHTML = `<i class="fa-solid fa-user-tag me-1"></i><strong>Khách vãng lai mới</strong> (chưa có tài khoản web). Hệ thống sẽ tạo hồ sơ khách vãng lai theo SĐT — không cần tạo tài khoản, không sinh email giả.`;
    }
  };

  btnOpen.onclick = async () => {
    setBanner("", "");
    setCustomerBadge(null);
    await loadCatalogFallback();
    renderScannedRows();
    modal.show();
  };

  if (btnWalkIn) {
    btnWalkIn.onclick = () => {
      if (custNameInput && !custNameInput.value.trim()) custNameInput.value = "Khách vãng lai";
      if (custAddrInput && !custAddrInput.value.trim()) custAddrInput.value = "Mua trực tiếp tại quầy HP STORE";
      if (custPhoneInput && !custPhoneInput.value.trim()) custPhoneInput.focus();
      setCustomerBadge({ type: "NEW_GUEST" });
    };
  }

  if (btnPrintTpl) {
    btnPrintTpl.onclick = () => openPrintableOrderTemplate();
  }

  if (btnUseSample) {
    btnUseSample.onclick = () => {
      const sampleUrl = generateSampleHandwrittenSlipDataUrl();
      setPreviewImage(sampleUrl);
      setBanner(
        "info",
        `<i class="fa-solid fa-wand-magic-sparkles me-1"></i>Đã tải <strong>ảnh tờ đơn viết tay mẫu</strong>. Bấm nút <strong>AI Quét ảnh đơn</strong> để trải nghiệm Gemini Vision đọc ảnh tự động!`,
      );
    };
  }

  if (fileInput) {
    fileInput.onchange = async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      try {
        const compressed = await compressImageFileToBase64(file);
        setPreviewImage(compressed);
        setBanner(
          "info",
          `<i class="fa-solid fa-image me-1"></i>Đã tải &amp; tối ưu ảnh <strong>${esc(file.name)}</strong>. Bấm <strong>AI Quét ảnh đơn</strong> để trích xuất thông tin.`,
        );
      } catch (err) {
        Swal.fire("Lỗi ảnh", err.message || "Không thể đọc file ảnh này!", "error");
      }
    };
  }

  if (btnAddRow) {
    btnAddRow.onclick = async () => {
      await loadCatalogFallback();
      scannedRows.push({
        rawText: "",
        maSP: "",
        tenSP: "",
        giaBan: 0,
        tonKho: 0,
        soLuong: 1,
        matched: false,
      });
      renderScannedRows();
    };
  }

  if (btnRunScan) {
    btnRunScan.onclick = async () => {
      if (!currentImageDataUrl) {
        Swal.fire("Chưa có ảnh", "Vui lòng chọn ảnh tờ đơn hoặc bấm Dùng ảnh mẫu test nhanh!", "warning");
        return;
      }

      const origHtml = btnRunScan.innerHTML;
      btnRunScan.disabled = true;
      btnRunScan.innerHTML = `<span class="spinner-border spinner-border-sm me-2"></span>Gemini AI đang đọc ảnh...`;
      setBanner("info", `<span class="spinner-border spinner-border-sm me-2"></span>Đang gửi ảnh cho <strong>Gemini Vision</strong> đối chiếu danh mục sản phẩm thật trong kho...`);

      try {
        const res = await axios.post(
          `${BASE_URL}/ai/scan-order`,
          {
            imageBase64: currentImageDataUrl,
            mimeType: "image/jpeg",
            maKho: branchSelect?.value || "KHO_TONG",
          },
          getAuthHeaders(),
        );

        const d = res.data?.data;
        if (Array.isArray(d?.catalog) && d.catalog.length > 0) {
          catalogProducts = d.catalog;
        }

        if (d?.isOrderImage === false) {
          setBanner(
            "warning",
            `<i class="fa-solid fa-triangle-exclamation me-1"></i>${esc(d.message || "Ảnh tải lên không giống tờ đơn hàng.")}`,
          );
          return;
        }

        if (custNameInput) custNameInput.value = d?.customer?.name || "";
        if (custPhoneInput) custPhoneInput.value = d?.customer?.phone || "";
        if (custEmailInput) custEmailInput.value = d?.customer?.email || "";
        if (custAddrInput) custAddrInput.value = d?.customer?.address || "";
        if (custNoteInput) custNoteInput.value = d?.customer?.note || "";
        setCustomerBadge(d?.customerMatch || null);

        scannedRows = Array.isArray(d?.items) ? d.items : [];
        renderScannedRows();

        const matchedCount = scannedRows.filter((x) => x.maSP).length;
        const unmatchedCount = scannedRows.length - matchedCount;
        setBanner(
          unmatchedCount > 0 ? "warning" : "success",
          `<i class="fa-solid fa-circle-check me-1"></i><strong>AI Quét thành công</strong> (${esc(d?.source || "Gemini Vision")}): nhận diện <strong>${scannedRows.length} dòng sản phẩm</strong> (khớp kho: <strong>${matchedCount}</strong>${unmatchedCount > 0 ? `, cần chọn lại: <strong>${unmatchedCount}</strong>` : ""}). Vui lòng kiểm tra lại thông tin trước khi bấm Tạo đơn!`,
        );
      } catch (err) {
        const dataCatalog = err.response?.data?.catalog;
        if (Array.isArray(dataCatalog) && dataCatalog.length > 0) catalogProducts = dataCatalog;
        setBanner(
          "danger",
          `<i class="fa-solid fa-circle-xmark me-1"></i>${esc(err.response?.data?.message || "Không thể quét ảnh lúc này. Vui lòng thử lại!")}`,
        );
      } finally {
        btnRunScan.disabled = false;
        btnRunScan.innerHTML = origHtml;
      }
    };
  }

  if (btnConfirmCreate) {
    btnConfirmCreate.onclick = async () => {
      const NguoiNhan = (custNameInput?.value || "").trim();
      const SDTNguoiNhan = (custPhoneInput?.value || "").trim();
      const Email = (custEmailInput?.value || "").trim();
      const DiaChi = (custAddrInput?.value || "").trim();
      const GhiChu = (custNoteInput?.value || "").trim();
      const MaKho = branchSelect?.value || "KHO_TONG";
      const PhuongThucThanhToan = paymentSelect?.value || "COD";

      if (!NguoiNhan || !SDTNguoiNhan || !DiaChi) {
        Swal.fire(
          "Thiếu thông tin khách hàng",
          "Vui lòng điền đầy đủ Họ tên, Số điện thoại và Địa chỉ giao hàng trước khi tạo đơn!",
          "warning",
        );
        return;
      }

      const validItems = scannedRows.filter((r) => r.maSP && Number(r.soLuong) > 0);
      if (validItems.length === 0) {
        Swal.fire(
          "Chưa có sản phẩm hợp lệ",
          "Vui lòng chọn ít nhất 1 sản phẩm hợp lệ trong kho trước khi lưu đơn hàng!",
          "warning",
        );
        return;
      }

      const origHtml = btnConfirmCreate.innerHTML;
      btnConfirmCreate.disabled = true;
      btnConfirmCreate.innerHTML = `<span class="spinner-border spinner-border-sm me-2"></span>Đang lưu vào Database...`;

      try {
        const res = await axios.post(
          `${BASE_URL}/orders/from-scan`,
          {
            MaKho,
            NguoiNhan,
            SDTNguoiNhan,
            Email,
            DiaChi,
            PhuongThucThanhToan,
            GhiChu,
            ChiTiet: validItems.map((r) => ({
              MaSP: r.maSP,
              SoLuong: Number(r.soLuong || 1),
              GiaBan: Number(r.giaBan || 0),
              GiamGia: 0,
            })),
          },
          getAuthHeaders(),
        );

        modal.hide();
        const custTypeLabel = res.data?.customerLabel || "Khách hàng";
        const mailNote = res.data?.emailSent
          ? "<br/><span class='text-success small'>✉️ Đã gửi email xác nhận đơn hàng cho khách.</span>"
          : "<br/><span class='text-muted small'>ℹ️ Không có email khách — bỏ qua bước gửi email tự động.</span>";
        await Swal.fire({
          icon: "success",
          title: "Tạo đơn hàng thành công!",
          html: `Đơn hàng <strong>#${esc(res.data?.maDonHang || "")}</strong> đã được lưu vào Database và trừ tồn kho chi nhánh <strong>${esc(res.data?.makho || MaKho)}</strong>.<br/>Phân loại khách: <strong>${esc(custTypeLabel)}</strong> (${esc(res.data?.maKH || "")})<br/>Tổng tiền: <strong class="text-primary">${fmtVnd(res.data?.tongTien || 0)}</strong>${mailNote}`,
          confirmButtonColor: "#2563eb",
        });

        // Reset form sau khi lưu thành công
        scannedRows = [];
        if (custNameInput) custNameInput.value = "";
        if (custPhoneInput) custPhoneInput.value = "";
        if (custEmailInput) custEmailInput.value = "";
        if (custAddrInput) custAddrInput.value = "";
        if (custNoteInput) custNoteInput.value = "";
        setCustomerBadge(null);
        setBanner("", "");

        if (typeof onOrderCreated === "function") onOrderCreated();
      } catch (err) {
        Swal.fire(
          "Không thể tạo đơn hàng",
          err.response?.data?.message || "Lỗi hệ thống khi lưu đơn hàng!",
          "error",
        );
      } finally {
        btnConfirmCreate.disabled = false;
        btnConfirmCreate.innerHTML = origHtml;
      }
    };
  }
}
