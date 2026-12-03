import axios from "axios";
import Swal from "sweetalert2";
import { Modal } from "bootstrap";
import { BASE_URL } from "/src/JS/common/header";

let voucherModal = null;
let allVouchers = [];
let editingCode = null;

function getAuthHeaders() {
  const raw =
    localStorage.getItem("hpstore_user") || localStorage.getItem("user");
  let token = localStorage.getItem("token") || "";
  if (!token && raw) {
    try {
      token = JSON.parse(raw)?.token || "";
    } catch {
      token = "";
    }
  }
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function escapeHtml(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function toInputDate(dateVal) {
  if (!dateVal) return "";
  const d = new Date(dateVal);
  if (Number.isNaN(d.getTime())) return "";
  return d.toISOString().slice(0, 10);
}

function getVoucherStatus(v) {
  const now = new Date();
  if (!v.trangthai) {
    return { label: "Tạm tắt", cls: "bg-secondary-subtle text-secondary" };
  }
  if (new Date(v.ngayketthuc) < now) {
    return { label: "Hết hạn", cls: "bg-danger-subtle text-danger" };
  }
  if (v.dasudung >= v.soluongtoida) {
    return { label: "Hết lượt", cls: "bg-warning-subtle text-warning" };
  }
  if (new Date(v.ngaybatdau) > now) {
    return { label: "Sắp chạy", cls: "bg-info-subtle text-info" };
  }
  return { label: "Đang chạy", cls: "bg-success-subtle text-success" };
}

export async function initVoucherManager() {
  const modalEl = document.getElementById("voucherModal");
  const tableBody = document.getElementById("voucherTableBody");
  const searchInput = document.getElementById("searchVoucherInput");
  const btnAdd = document.getElementById("btnAddVoucher");
  const form = document.getElementById("voucherForm");

  if (modalEl) voucherModal = new Modal(modalEl);

  const updateKpis = (list) => {
    const now = new Date();
    const active = list.filter(
      (v) =>
        v.trangthai &&
        new Date(v.ngaybatdau) <= now &&
        new Date(v.ngayketthuc) >= now &&
        v.dasudung < v.soluongtoida,
    ).length;
    const totalUsed = list.reduce((s, v) => s + Number(v.dasudung || 0), 0);
    const expired = list.filter(
      (v) => new Date(v.ngayketthuc) < now || v.dasudung >= v.soluongtoida,
    ).length;

    const setTxt = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.innerText = val;
    };
    setTxt("kpiTotalVouchers", list.length);
    setTxt("kpiActiveVouchers", active);
    setTxt("kpiTotalUsed", totalUsed);
    setTxt("kpiExpiredVouchers", expired);
  };

  const renderTable = (list) => {
    if (!tableBody) return;
    if (!list.length) {
      tableBody.innerHTML = `<tr><td colspan="7" class="text-center py-4 text-muted">Chưa có mã giảm giá nào.</td></tr>`;
      return;
    }

    tableBody.innerHTML = list
      .map((v) => {
        const st = getVoucherStatus(v);
        const pct = Math.min(
          100,
          Math.round((v.dasudung / Math.max(1, v.soluongtoida)) * 100),
        );
        const discountText =
          v.loaigiam === "PERCENT"
            ? `<span class="fw-bold text-primary">-${v.giatrigiam}%</span>${v.giamtoida > 0 ? `<div class="small text-muted">Tối đa ${v.giamtoida.toLocaleString("vi-VN")}đ</div>` : ""}`
            : `<span class="fw-bold text-primary">-${v.giatrigiam.toLocaleString("vi-VN")}đ</span>`;

        return `
          <tr>
            <td class="ps-3">
              <div class="fw-bold text-dark font-monospace">${escapeHtml(v.mavoucher)}</div>
              <div class="small text-muted">${escapeHtml(v.tenvoucher)}</div>
            </td>
            <td>${discountText}</td>
            <td class="fw-medium">${Number(v.dontoithieu || 0).toLocaleString("vi-VN")}đ</td>
            <td style="min-width:130px;">
              <div class="small fw-semibold">${v.dasudung} / ${v.soluongtoida}</div>
              <div class="progress mt-1" style="height:6px;">
                <div class="progress-bar bg-primary" style="width:${pct}%"></div>
              </div>
            </td>
            <td class="small text-muted">
              ${new Date(v.ngaybatdau).toLocaleDateString("vi-VN")} →<br>
              <strong class="text-dark">${new Date(v.ngayketthuc).toLocaleDateString("vi-VN")}</strong>
            </td>
            <td><span class="badge rounded-pill px-3 py-1 fw-semibold ${st.cls}">${st.label}</span></td>
            <td class="text-end pe-3 text-nowrap">
              <button type="button" class="btn btn-sm btn-outline-secondary rounded-pill me-1 btn-edit-voucher" data-code="${escapeHtml(v.mavoucher)}" title="Sửa">
                <i class="fa-regular fa-pen-to-square"></i>
              </button>
              <button type="button" class="btn btn-sm btn-outline-danger rounded-pill btn-del-voucher" data-code="${escapeHtml(v.mavoucher)}" title="Xóa">
                <i class="fa-regular fa-trash-can"></i>
              </button>
            </td>
          </tr>
        `;
      })
      .join("");
  };

  const loadVouchers = async () => {
    try {
      const res = await axios.get(`${BASE_URL}/vouchers`, {
        headers: getAuthHeaders(),
      });
      allVouchers = res.data?.data || [];
      updateKpis(allVouchers);
      renderTable(allVouchers);
    } catch (err) {
      console.error("Lỗi tải danh sách voucher:", err);
      if (tableBody) {
        tableBody.innerHTML = `<tr><td colspan="7" class="text-center py-4 text-danger">Không thể tải dữ liệu mã giảm giá.</td></tr>`;
      }
    }
  };

  if (searchInput) {
    searchInput.oninput = () => {
      const q = searchInput.value.trim().toLowerCase();
      const filtered = allVouchers.filter(
        (v) =>
          v.mavoucher.toLowerCase().includes(q) ||
          v.tenvoucher.toLowerCase().includes(q),
      );
      renderTable(filtered);
    };
  }

  if (btnAdd) {
    btnAdd.onclick = () => {
      editingCode = null;
      form.reset();
      const codeInput = document.getElementById("vMaVoucher");
      codeInput.readOnly = false;
      codeInput.classList.remove("bg-light");

      const today = new Date();
      const nextMonth = new Date(Date.now() + 30 * 86400000);
      document.getElementById("vNgayBatDau").value = toInputDate(today);
      document.getElementById("vNgayKetThuc").value = toInputDate(nextMonth);
      document.getElementById("vTrangThai").checked = true;
      document.getElementById("voucherModalTitle").innerHTML =
        '<i class="fa-solid fa-ticket text-primary me-2"></i>Tạo mã giảm giá mới';
      if (voucherModal) voucherModal.show();
    };
  }

  if (tableBody) {
    tableBody.onclick = async (e) => {
      const btnEdit = e.target.closest(".btn-edit-voucher");
      if (btnEdit) {
        const code = btnEdit.getAttribute("data-code");
        const v = allVouchers.find((x) => x.mavoucher === code);
        if (!v) return;
        editingCode = code;
        const codeInput = document.getElementById("vMaVoucher");
        codeInput.value = v.mavoucher;
        codeInput.readOnly = true;
        codeInput.classList.add("bg-light");

        document.getElementById("vTenVoucher").value = v.tenvoucher;
        document.getElementById("vLoaiGiam").value = v.loaigiam;
        document.getElementById("vGiaTriGiam").value = v.giatrigiam;
        document.getElementById("vGiamToiDa").value = v.giamtoida;
        document.getElementById("vDonToiThieu").value = v.dontoithieu;
        document.getElementById("vSoLuongToiDa").value = v.soluongtoida;
        document.getElementById("vNgayBatDau").value = toInputDate(v.ngaybatdau);
        document.getElementById("vNgayKetThuc").value = toInputDate(v.ngayketthuc);
        document.getElementById("vTrangThai").checked = v.trangthai;
        document.getElementById("voucherModalTitle").innerHTML =
          `<i class="fa-solid fa-pen-to-square text-primary me-2"></i>Cập nhật mã ${escapeHtml(code)}`;
        if (voucherModal) voucherModal.show();
        return;
      }

      const btnDel = e.target.closest(".btn-del-voucher");
      if (btnDel) {
        const code = btnDel.getAttribute("data-code");
        const confirm = await Swal.fire({
          icon: "warning",
          title: `Xóa mã ${code}?`,
          text: "Khách hàng sẽ không thể áp dụng mã này nữa.",
          showCancelButton: true,
          confirmButtonColor: "#dc2626",
          confirmButtonText: "Xóa ngay",
          cancelButtonText: "Hủy",
        });
        if (!confirm.isConfirmed) return;
        try {
          await axios.delete(
            `${BASE_URL}/vouchers/${encodeURIComponent(code)}`,
            { headers: getAuthHeaders() },
          );
          Swal.fire("Đã xóa!", `Đã xóa mã ${code}.`, "success");
          loadVouchers();
        } catch (err) {
          Swal.fire(
            "Lỗi",
            err.response?.data?.message || "Không thể xóa mã giảm giá.",
            "error",
          );
        }
      }
    };
  }

  if (form) {
    form.onsubmit = async (e) => {
      e.preventDefault();
      const payload = {
        MaVoucher: document.getElementById("vMaVoucher").value.trim().toUpperCase(),
        TenVoucher: document.getElementById("vTenVoucher").value.trim(),
        LoaiGiam: document.getElementById("vLoaiGiam").value,
        GiaTriGiam: Number(document.getElementById("vGiaTriGiam").value || 0),
        GiamToiDa: Number(document.getElementById("vGiamToiDa").value || 0),
        DonToiThieu: Number(document.getElementById("vDonToiThieu").value || 0),
        SoLuongToiDa: parseInt(document.getElementById("vSoLuongToiDa").value, 10) || 1,
        NgayBatDau: document.getElementById("vNgayBatDau").value,
        NgayKetThuc: document.getElementById("vNgayKetThuc").value + "T23:59:59",
        TrangThai: document.getElementById("vTrangThai").checked,
      };

      try {
        if (editingCode) {
          await axios.put(
            `${BASE_URL}/vouchers/${encodeURIComponent(editingCode)}`,
            payload,
            { headers: getAuthHeaders() },
          );
        } else {
          await axios.post(`${BASE_URL}/vouchers`, payload, {
            headers: getAuthHeaders(),
          });
        }
        if (voucherModal) voucherModal.hide();
        Swal.fire("Thành công", "Đã lưu mã giảm giá!", "success");
        loadVouchers();
      } catch (err) {
        Swal.fire(
          "Không thể lưu",
          err.response?.data?.message || "Vui lòng kiểm tra lại dữ liệu.",
          "error",
        );
      }
    };
  }

  await loadVouchers();
}
