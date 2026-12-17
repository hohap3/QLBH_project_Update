// client/src/JS/common/aiProductScanner.js
// AI Scan ảnh danh sách sản phẩm viết tay -> Bảng xem trước & chỉnh sửa -> Lưu hàng loạt vào Database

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

function generateLocalSpCode() {
  const now = new Date();
  const ymd =
    String(now.getFullYear()).slice(-2) +
    String(now.getMonth() + 1).padStart(2, "0") +
    String(now.getDate()).padStart(2, "0");
  const rand = Math.floor(0x1000 + Math.random() * 0xefff)
    .toString(16)
    .toUpperCase();
  return `SP${ymd}${rand}`;
}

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
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
  });
}

// Ảnh mẫu danh sách phụ kiện viết tay (test nhanh 1 chạm)
function generateSampleProductListDataUrl() {
  const canvas = document.createElement("canvas");
  canvas.width = 960;
  canvas.height = 580;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#fffef7";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = "#dbeafe";
  ctx.lineWidth = 1;
  for (let y = 92; y < 540; y += 46) {
    ctx.beginPath();
    ctx.moveTo(36, y);
    ctx.lineTo(924, y);
    ctx.stroke();
  }

  ctx.strokeStyle = "#94a3b8";
  ctx.lineWidth = 2;
  ctx.strokeRect(20, 20, canvas.width - 40, canvas.height - 40);

  ctx.fillStyle = "#0f172a";
  ctx.font = "bold 26px Georgia, serif";
  ctx.fillText("DANH SACH NHAP SAN PHAM MOI - HP STORE", 170, 68);

  ctx.fillStyle = "#1e3a8a";
  ctx.font = "italic 23px 'Segoe Print', 'Comic Sans MS', cursive, sans-serif";
  const lines = [
    "1. Op lung MagSafe iPhone 15 Pro Max",
    "   Danh muc: Phu kien | Gia nhap: 250k | Gia ban: 390k | SL: 30",
    "",
    "2. Cap sac nhanh Anker USB-C 100W",
    "   Danh muc: Phu kien | Gia nhap: 180k | Gia ban: 290k | SL: 40",
    "",
    "3. Kinh cuong luc KingKong iPhone 15 Series",
    "   Danh muc: Phu kien | Gia nhap: 90k | Gia ban: 180k | SL: 50",
  ];
  lines.forEach((line, i) => {
    ctx.fillText(line, 54, 128 + i * 46);
  });

  return canvas.toDataURL("image/jpeg", 0.9);
}

function openPrintableProductTemplate() {
  const win = window.open("", "_blank", "width=820,height=900");
  if (!win) {
    Swal.fire("Thông báo", "Trình duyệt đã chặn cửa sổ in. Vui lòng cho phép pop-up!", "info");
    return;
  }
  win.document.write(`
    <!doctype html>
    <html lang="vi">
    <head>
      <meta charset="UTF-8" />
      <title>Phiếu Nhập Danh Sách Sản Phẩm Mẫu A5 - HP STORE</title>
      <style>
        body { font-family: Arial, sans-serif; color: #0f172a; padding: 24px; max-width: 720px; margin: auto; }
        .box { border: 2px solid #0f172a; border-radius: 10px; padding: 20px; }
        h2 { margin: 0 0 4px; text-align: center; }
        .sub { text-align: center; color: #475569; font-size: 12.5px; margin-bottom: 16px; }
        table { width: 100%; border-collapse: collapse; margin-top: 10px; }
        th, td { border: 1.5px solid #334155; padding: 8px; font-size: 13px; }
        th { background: #f1f5f9; }
        td { height: 36px; }
        .tip { font-size: 11.5px; color: #475569; margin-top: 12px; }
        @media print { .no-print { display: none; } }
      </style>
    </head>
    <body>
      <div class="no-print" style="text-align:right; margin-bottom:12px;">
        <button onclick="window.print()" style="padding:8px 16px; background:#2563eb; color:#fff; border:0; border-radius:6px; cursor:pointer; font-weight:700;">🖨️ In phiếu ngay</button>
      </div>
      <div class="box">
        <h2>PHIẾU NHẬP DANH SÁCH SẢN PHẨM MỚI · HP STORE</h2>
        <div class="sub">Mẫu chuẩn hỗ trợ AI Scan nhận diện và nhập hàng loạt vào Database</div>
        <table>
          <thead>
            <tr>
              <th style="width: 38px;">STT</th>
              <th>Tên sản phẩm</th>
              <th style="width: 110px;">Danh mục</th>
              <th style="width: 105px;">Giá nhập</th>
              <th style="width: 105px;">Giá bán</th>
              <th style="width: 65px;">SL</th>
            </tr>
          </thead>
          <tbody>
            <tr><td style="text-align:center;">1</td><td></td><td></td><td></td><td></td><td></td></tr>
            <tr><td style="text-align:center;">2</td><td></td><td></td><td></td><td></td><td></td></tr>
            <tr><td style="text-align:center;">3</td><td></td><td></td><td></td><td></td><td></td></tr>
            <tr><td style="text-align:center;">4</td><td></td><td></td><td></td><td></td><td></td></tr>
            <tr><td style="text-align:center;">5</td><td></td><td></td><td></td><td></td><td></td></tr>
            <tr><td style="text-align:center;">6</td><td></td><td></td><td></td><td></td><td></td></tr>
          </tbody>
        </table>
        <div class="tip">Mẹo: Có thể ghi gọn giá như 250k, 1tr5 — AI sẽ tự quy đổi VND và tự sinh mã SP chống trùng.</div>
      </div>
    </body>
    </html>
  `);
  win.document.close();
}

export function initAiProductScanner(onSavedCallback) {
  const btnOpen = document.getElementById("btnOpenAiScanProducts");
  const modalEl = document.getElementById("aiScanProductsModal");
  if (!btnOpen || !modalEl) return;

  const modal = new Modal(modalEl);
  const fileInput = document.getElementById("aiProdFileInput");
  const previewImg = document.getElementById("aiProdPreviewImg");
  const placeholder = document.getElementById("aiProdPlaceholder");
  const btnRunScan = document.getElementById("btnRunAiProdScan");
  const btnUseSample = document.getElementById("btnUseSampleProdSlip");
  const btnPrintTpl = document.getElementById("btnPrintProdTemplate");
  const statusBanner = document.getElementById("aiProdStatusBanner");
  const tbody = document.getElementById("aiProdTableBody");
  const btnAddRow = document.getElementById("btnAiProdAddRow");
  const countBadge = document.getElementById("aiProdCountBadge");
  const btnSaveAll = document.getElementById("btnAiProdSaveAll");

  let currentImageDataUrl = "";
  let categories = [];
  let suppliers = [];
  let rows = [];

  const ensureMetadata = async () => {
    if (categories.length > 0 && suppliers.length > 0) return;
    try {
      const [cRes, sRes] = await Promise.all([
        axios.get(`${BASE_URL}/categories`),
        axios.get(`${BASE_URL}/suppliers`),
      ]);
      const cList = Array.isArray(cRes.data) ? cRes.data : cRes.data?.data || [];
      const sList = Array.isArray(sRes.data) ? sRes.data : sRes.data?.data || [];
      categories = cList.map((c) => ({
        madanhmuc: c.madanhmuc || c.MaDanhMuc,
        tendanhmuc: c.tendanhmuc || c.TenDanhMuc,
      }));
      suppliers = sList
        .filter((s) => s.trangthai !== false && s.TrangThai !== 0)
        .map((s) => ({
          mancc: s.mancc || s.MaNCC,
          tenncc: s.tenncc || s.TenNCC,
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

  const setPreview = (dataUrl) => {
    currentImageDataUrl = dataUrl;
    if (previewImg) {
      previewImg.src = dataUrl;
      previewImg.classList.remove("d-none");
    }
    if (placeholder) placeholder.classList.add("d-none");
    if (btnRunScan) btnRunScan.disabled = false;
  };

  const renderRows = () => {
    if (countBadge) countBadge.innerText = `${rows.length} sản phẩm`;
    if (!tbody) return;

    if (rows.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="8" class="text-center text-muted py-4 small">
            Chưa có dòng sản phẩm nào. Hãy tải ảnh danh sách viết tay và bấm <strong>AI Quét sản phẩm</strong> hoặc bấm <strong>+ Thêm dòng</strong>.
          </td>
        </tr>
      `;
      return;
    }

    const catOptions = categories
      .map((c) => `<option value="${esc(c.madanhmuc)}">${esc(c.tendanhmuc)}</option>`)
      .join("");
    const supOptions = suppliers
      .map((s) => `<option value="${esc(s.mancc)}">${esc(s.tenncc)}</option>`)
      .join("");

    tbody.innerHTML = rows
      .map((r, idx) => {
        const priceInvalid = Number(r.GiaBan || 0) < Number(r.GiaNhap || 0) || Number(r.GiaBan || 0) <= 0;
        return `
          <tr class="${priceInvalid ? "table-danger" : ""}">
            <td style="min-width: 115px;">
              <input type="text" maxlength="20" class="form-control form-control-sm ai-p-code" data-idx="${idx}" value="${esc(r.MaSP)}" />
            </td>
            <td style="min-width: 190px;">
              <input type="text" class="form-control form-control-sm ai-p-name" data-idx="${idx}" value="${esc(r.TenSP)}" placeholder="Tên sản phẩm *" />
              ${priceInvalid ? `<div class="text-danger" style="font-size: 10.5px;">Giá bán phải ≥ Giá nhập và &gt; 0</div>` : ""}
            </td>
            <td style="min-width: 135px;">
              <select class="form-select form-select-sm ai-p-cat" data-idx="${idx}">${catOptions}</select>
            </td>
            <td style="min-width: 135px;">
              <select class="form-select form-select-sm ai-p-sup" data-idx="${idx}">${supOptions}</select>
            </td>
            <td style="width: 115px;">
              <input type="number" min="0" step="1000" class="form-control form-control-sm text-end ai-p-in" data-idx="${idx}" value="${Number(r.GiaNhap || 0)}" />
            </td>
            <td style="width: 115px;">
              <input type="number" min="0" step="1000" class="form-control form-control-sm text-end ai-p-out" data-idx="${idx}" value="${Number(r.GiaBan || 0)}" />
            </td>
            <td style="width: 72px;">
              <input type="number" min="0" class="form-control form-control-sm text-center ai-p-qty" data-idx="${idx}" value="${Number(r.SoLuongTon || 0)}" />
            </td>
            <td class="text-center" style="width: 40px;">
              <button type="button" class="btn btn-sm btn-outline-danger border-0 ai-p-del" data-idx="${idx}" title="Xóa dòng">
                <i class="fa-regular fa-trash-can"></i>
              </button>
            </td>
          </tr>
        `;
      })
      .join("");

    tbody.querySelectorAll(".ai-p-cat").forEach((el) => {
      const idx = Number(el.getAttribute("data-idx"));
      el.value = rows[idx]?.MaDanhMuc || categories[0]?.madanhmuc || "";
      el.onchange = () => {
        rows[idx].MaDanhMuc = el.value;
      };
    });
    tbody.querySelectorAll(".ai-p-sup").forEach((el) => {
      const idx = Number(el.getAttribute("data-idx"));
      el.value = rows[idx]?.MaNCC || suppliers[0]?.mancc || "";
      el.onchange = () => {
        rows[idx].MaNCC = el.value;
      };
    });
    tbody.querySelectorAll(".ai-p-code").forEach((el) => {
      const idx = Number(el.getAttribute("data-idx"));
      el.oninput = () => {
        rows[idx].MaSP = el.value.trim().slice(0, 20);
      };
    });
    tbody.querySelectorAll(".ai-p-name").forEach((el) => {
      const idx = Number(el.getAttribute("data-idx"));
      el.oninput = () => {
        rows[idx].TenSP = el.value;
      };
    });
    tbody.querySelectorAll(".ai-p-in").forEach((el) => {
      const idx = Number(el.getAttribute("data-idx"));
      el.onchange = () => {
        rows[idx].GiaNhap = Math.max(0, Number(el.value || 0));
        renderRows();
      };
    });
    tbody.querySelectorAll(".ai-p-out").forEach((el) => {
      const idx = Number(el.getAttribute("data-idx"));
      el.onchange = () => {
        rows[idx].GiaBan = Math.max(0, Number(el.value || 0));
        renderRows();
      };
    });
    tbody.querySelectorAll(".ai-p-qty").forEach((el) => {
      const idx = Number(el.getAttribute("data-idx"));
      el.onchange = () => {
        rows[idx].SoLuongTon = Math.max(0, parseInt(el.value, 10) || 0);
      };
    });
    tbody.querySelectorAll(".ai-p-del").forEach((el) => {
      const idx = Number(el.getAttribute("data-idx"));
      el.onclick = () => {
        rows.splice(idx, 1);
        renderRows();
      };
    });
  };

  btnOpen.onclick = async () => {
    setBanner("", "");
    await ensureMetadata();
    renderRows();
    modal.show();
  };

  if (btnPrintTpl) btnPrintTpl.onclick = () => openPrintableProductTemplate();

  if (btnUseSample) {
    btnUseSample.onclick = () => {
      setPreview(generateSampleProductListDataUrl());
      setBanner(
        "info",
        `<i class="fa-solid fa-wand-magic-sparkles me-1"></i>Đã tải <strong>ảnh danh sách phụ kiện viết tay mẫu</strong> (Ốp lưng MagSafe, Cáp Anker, Kính cường lực). Bấm <strong>AI Quét sản phẩm</strong> để trích xuất tự động!`,
      );
    };
  }

  if (fileInput) {
    fileInput.onchange = async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      try {
        const compressed = await compressImageFileToBase64(file);
        setPreview(compressed);
        setBanner(
          "info",
          `<i class="fa-solid fa-image me-1"></i>Đã tải &amp; tối ưu ảnh <strong>${esc(file.name)}</strong>. Bấm <strong>AI Quét sản phẩm</strong> để nhận diện.`,
        );
      } catch (err) {
        Swal.fire("Lỗi ảnh", err.message || "Không thể đọc file ảnh!", "error");
      }
    };
  }

  if (btnAddRow) {
    btnAddRow.onclick = async () => {
      await ensureMetadata();
      rows.push({
        MaSP: generateLocalSpCode(),
        TenSP: "",
        MaDanhMuc: categories[0]?.madanhmuc || "Accessories",
        MaNCC: suppliers[0]?.mancc || "",
        GiaNhap: 100000,
        GiaBan: 150000,
        SoLuongTon: 10,
        DonViTinh: "Cái",
        MoTa: "",
      });
      renderRows();
    };
  }

  if (btnRunScan) {
    btnRunScan.onclick = async () => {
      if (!currentImageDataUrl) {
        Swal.fire("Chưa có ảnh", "Vui lòng chọn ảnh danh sách sản phẩm hoặc bấm Ảnh mẫu test!", "warning");
        return;
      }

      const origHtml = btnRunScan.innerHTML;
      btnRunScan.disabled = true;
      btnRunScan.innerHTML = `<span class="spinner-border spinner-border-sm me-2"></span>Gemini AI đang đọc danh sách...`;
      setBanner(
        "info",
        `<span class="spinner-border spinner-border-sm me-2"></span>Đang gửi ảnh cho <strong>Gemini Vision</strong> bóc tách tên máy, giá tiền, số lượng và phân loại danh mục...`,
      );

      try {
        const res = await axios.post(
          `${BASE_URL}/ai/scan-products`,
          { imageBase64: currentImageDataUrl, mimeType: "image/jpeg" },
          getAuthHeaders(),
        );
        const d = res.data?.data;
        if (Array.isArray(d?.categories) && d.categories.length > 0) categories = d.categories;
        if (Array.isArray(d?.suppliers) && d.suppliers.length > 0) suppliers = d.suppliers;

        if (d?.isProductList === false) {
          setBanner(
            "warning",
            `<i class="fa-solid fa-triangle-exclamation me-1"></i>${esc(d.message || "Ảnh không phải danh sách sản phẩm.")}`,
          );
          return;
        }

        rows = Array.isArray(d?.products) ? d.products : [];
        renderRows();
        setBanner(
          "success",
          `<i class="fa-solid fa-circle-check me-1"></i><strong>AI Quét thành công</strong> (${esc(d?.source || "Gemini Vision")}): nhận diện <strong>${rows.length} sản phẩm</strong> và tự sinh mã chống trùng. Kiểm tra lại bảng bên dưới rồi bấm <strong>Lưu danh sách vào Database</strong>!`,
        );
      } catch (err) {
        const dCat = err.response?.data?.categories;
        const dSup = err.response?.data?.suppliers;
        if (Array.isArray(dCat) && dCat.length) categories = dCat;
        if (Array.isArray(dSup) && dSup.length) suppliers = dSup;
        setBanner(
          "danger",
          `<i class="fa-solid fa-circle-xmark me-1"></i>${esc(err.response?.data?.message || "Không thể quét ảnh lúc này!")}`,
        );
      } finally {
        btnRunScan.disabled = false;
        btnRunScan.innerHTML = origHtml;
      }
    };
  }

  if (btnSaveAll) {
    btnSaveAll.onclick = async () => {
      if (rows.length === 0) {
        Swal.fire("Danh sách trống", "Vui lòng quét ảnh hoặc thêm ít nhất 1 sản phẩm trước khi lưu!", "warning");
        return;
      }

      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        if (!String(r.TenSP || "").trim()) {
          Swal.fire("Thiếu tên sản phẩm", `Dòng #${i + 1} chưa có Tên sản phẩm!`, "warning");
          return;
        }
        if (Number(r.GiaBan || 0) <= 0 || Number(r.GiaNhap || 0) <= 0 || Number(r.GiaBan) < Number(r.GiaNhap)) {
          Swal.fire(
            "Giá không hợp lệ",
            `Dòng #${i + 1} (${r.TenSP}): Giá nhập & Giá bán phải > 0 và Giá bán ≥ Giá nhập!`,
            "warning",
          );
          return;
        }
      }

      const origHtml = btnSaveAll.innerHTML;
      btnSaveAll.disabled = true;
      btnSaveAll.innerHTML = `<span class="spinner-border spinner-border-sm me-2"></span>Đang lưu vào Database...`;

      try {
        const res = await axios.post(
          `${BASE_URL}/products/bulk-from-scan`,
          { products: rows },
          getAuthHeaders(),
        );
        modal.hide();
        await Swal.fire({
          icon: "success",
          title: "Nhập sản phẩm thành công!",
          text: res.data?.message || `Đã lưu ${rows.length} sản phẩm vào Database!`,
          confirmButtonColor: "#2563eb",
        });
        rows = [];
        setBanner("", "");
        if (typeof onSavedCallback === "function") onSavedCallback();
      } catch (err) {
        Swal.fire(
          "Không thể lưu danh sách",
          err.response?.data?.message || "Lỗi hệ thống khi lưu sản phẩm!",
          "error",
        );
      } finally {
        btnSaveAll.disabled = false;
        btnSaveAll.innerHTML = origHtml;
      }
    };
  }
}
