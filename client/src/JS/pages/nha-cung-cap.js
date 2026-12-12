import axios from "axios";
import Swal from "sweetalert2";
import { Modal } from "bootstrap";
import { BASE_URL } from "/src/JS/common/header";
import { renderAdminPagination } from "/src/JS/common/pagination";
import { exportToExcelCsv } from "/src/JS/common/exportCsv";

let supplierModal;

function escapeHtml(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function generateSupplierCode() {
  const now = new Date();
  const ymd =
    String(now.getFullYear()).slice(-2) +
    String(now.getMonth() + 1).padStart(2, "0") +
    String(now.getDate()).padStart(2, "0");
  const rand = Math.floor(0x1000 + Math.random() * 0xefff)
    .toString(16)
    .toUpperCase();
  return `NCC${ymd}${rand}`; // 13 ký tự <= VARCHAR(20)
}

export async function initSupplierManager() {
  const tableBody = document.getElementById("supplierTableBody");
  const supplierForm = document.getElementById("supplierForm");
  const modalEl = document.getElementById("supplierModal");
  const modalTitle = document.getElementById("modalTitle");
  const btnAddSupplier = document.getElementById("btnAddSupplier");
  const btnExportCsv = document.getElementById("btnExportSuppliersCsv");
  const btnGenCode = document.getElementById("btnGenSupplierCode");
  const searchInput = document.getElementById("searchSupplier");
  const filterStatus = document.getElementById("filterStatus");
  const totalCount = document.getElementById("totalSuppliers");
  const activeCountEl = document.getElementById("kpiActiveSuppliers");
  const inactiveCountEl = document.getElementById("kpiInactiveSuppliers");
  const paginationContainer = document.getElementById("supplierPaginationContainer");

  let allSuppliers = [];
  let filteredSuppliers = [];
  let currentPage = 1;
  const LIMIT = 8;
  const avatarColors = ["#2563eb", "#059669", "#0ea5e9", "#7c3aed", "#ea580c", "#334155"];

  if (modalEl) supplierModal = new Modal(modalEl);

  const renderPaginatedSuppliers = () => {
    const totalItems = filteredSuppliers.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / LIMIT));
    if (currentPage > totalPages) currentPage = totalPages;
    if (currentPage < 1) currentPage = 1;

    const startIdx = (currentPage - 1) * LIMIT;
    const pageData = filteredSuppliers.slice(startIdx, startIdx + LIMIT);

    renderTable(pageData);
    renderAdminPagination(paginationContainer, {
      currentPage,
      totalPages,
      totalItems,
      pageSize: LIMIT,
      onPageChange: (targetPage) => {
        currentPage = targetPage;
        renderPaginatedSuppliers();
      },
    });
  };

  const loadSuppliers = async () => {
    try {
      const res = await axios.get(`${BASE_URL}/suppliers`);
      allSuppliers = Array.isArray(res.data) ? res.data : [];

      const activeTotal = allSuppliers.filter((s) => Boolean(s.trangthai)).length;
      const inactiveTotal = allSuppliers.length - activeTotal;

      if (totalCount) totalCount.innerText = allSuppliers.length.toLocaleString("vi-VN");
      if (activeCountEl) activeCountEl.innerText = activeTotal.toLocaleString("vi-VN");
      if (inactiveCountEl) inactiveCountEl.innerText = inactiveTotal.toLocaleString("vi-VN");

      handleFilter(false);
    } catch (err) {
      console.error("Lỗi tải nhà cung cấp:", err);
      if (tableBody) {
        tableBody.innerHTML = `<tr><td colspan="6" class="text-center text-danger py-4">Không thể kết nối đến máy chủ</td></tr>`;
      }
    }
  };

  const renderTable = (data) => {
    if (!data || data.length === 0) {
      tableBody.innerHTML = `<tr><td colspan="6" class="text-center py-5 text-muted">Không tìm thấy nhà cung cấp nào phù hợp</td></tr>`;
      return;
    }

    tableBody.innerHTML = data
      .map((ncc, idx) => {
        const safeId = escapeHtml(ncc.mancc);
        const safeName = escapeHtml(ncc.tenncc || "Chưa đặt tên");
        const safeSdt = escapeHtml(ncc.sdt || "Chưa cập nhật");
        const safeEmail = escapeHtml(ncc.email || "Chưa cập nhật");
        const safeAddr = ncc.diachi ? escapeHtml(ncc.diachi) : "<i>Chưa cập nhật</i>";
        const initial = escapeHtml((String(ncc.tenncc || "N").trim()[0] || "N").toUpperCase());
        const bg = avatarColors[idx % avatarColors.length];
        const isActive = Boolean(ncc.trangthai);

        return `
          <tr style="${!isActive ? "opacity: 0.72; background-color: #f8fafc;" : ""}">
            <td class="ps-4">
              <div class="d-flex align-items-center gap-2">
                <div class="rounded-circle text-white fw-bold d-inline-flex align-items-center justify-content-center flex-shrink-0" style="width: 36px; height: 36px; background-color: ${bg}; font-size: 14px;">
                  ${initial}
                </div>
                <div class="fw-bold text-dark">${safeName}</div>
              </div>
            </td>
            <td>
              <div class="d-inline-flex align-items-center gap-1">
                <span class="badge bg-light text-dark border px-2 py-1 fw-semibold">${safeId}</span>
                <button type="button" class="btn btn-sm btn-link text-muted p-1 btn-copy-ncc" data-copy="${safeId}" title="Sao chép mã NCC">
                  <i class="fa-regular fa-copy"></i>
                </button>
              </div>
            </td>
            <td>
              <div class="small"><i class="fa-solid fa-phone me-1 text-muted"></i>${safeSdt}</div>
              <div class="small text-muted"><i class="fa-solid fa-envelope me-1"></i>${safeEmail}</div>
            </td>
            <td><small class="text-muted">${safeAddr}</small></td>
            <td>
              ${
                isActive
                  ? `<span class="badge rounded-pill bg-success-subtle text-success border border-success-subtle px-2 py-1">
                      <i class="fa-solid fa-circle-check me-1"></i>Đang hoạt động
                    </span>`
                  : `<span class="badge rounded-pill bg-danger-subtle text-danger border border-danger-subtle px-2 py-1">
                      <i class="fa-solid fa-circle-xmark me-1"></i>Ngừng hợp tác
                    </span>`
              }
            </td>
            <td class="text-end pe-4">
              <div class="d-inline-flex justify-content-end gap-1 flex-nowrap">
                <button type="button" class="btn btn-sm btn-outline-primary btn-edit text-nowrap" data-id="${safeId}" title="Chỉnh sửa">
                  <i class="fa-regular fa-pen-to-square me-1"></i>Sửa
                </button>
                <button type="button" class="btn btn-sm btn-outline-danger btn-delete text-nowrap" data-id="${safeId}" title="Xóa nhà cung cấp">
                  <i class="fa-regular fa-trash-can"></i>
                </button>
              </div>
            </td>
          </tr>
        `;
      })
      .join("");
  };

  const resetForm = () => {
    supplierForm.reset();
    const maInput = document.getElementById("maNCC");
    const tenInput = document.getElementById("tenNCC");
    [maInput, tenInput].forEach((el) => el.classList.remove("is-invalid"));

    maInput.readOnly = false;
    maInput.classList.remove("bg-light");
    maInput.value = generateSupplierCode();
    if (btnGenCode) btnGenCode.classList.remove("d-none");
    document.getElementById("trangThai").checked = true;
    modalTitle.innerText = "Thêm Nhà Cung Cấp Mới";
  };

  if (btnGenCode) {
    btnGenCode.onclick = () => {
      const maInput = document.getElementById("maNCC");
      if (maInput && !maInput.readOnly) {
        maInput.value = generateSupplierCode();
      }
    };
  }

  if (btnAddSupplier) {
    btnAddSupplier.onclick = () => {
      resetForm();
      supplierModal.show();
    };
  }

  if (btnExportCsv) {
    btnExportCsv.onclick = () => {
      if (!filteredSuppliers.length) {
        Swal.fire("Thông báo", "Chưa có dữ liệu nhà cung cấp để xuất.", "info");
        return;
      }
      exportToExcelCsv({
        filename: "HPSTORE_NhaCungCap",
        headers: ["Mã NCC", "Tên nhà cung cấp", "Số điện thoại", "Email", "Địa chỉ", "Trạng thái"],
        rows: filteredSuppliers.map((n) => [
          n.mancc || "",
          n.tenncc || "",
          n.sdt || "",
          n.email || "",
          n.diachi || "",
          n.trangthai ? "Đang hoạt động" : "Ngừng hợp tác",
        ]),
      });
    };
  }

  const handleFilter = (resetPage = true) => {
    const searchVal = (searchInput?.value || "").toLowerCase().trim();
    const statusVal = filterStatus?.value || "";

    filteredSuppliers = allSuppliers.filter((ncc) => {
      const haystack = [ncc.mancc, ncc.tenncc, ncc.sdt, ncc.email, ncc.diachi]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

      const searchMatch = !searchVal || haystack.includes(searchVal);
      let statusMatch = true;
      if (statusVal === "1") statusMatch = Boolean(ncc.trangthai);
      else if (statusVal === "0") statusMatch = !ncc.trangthai;

      return searchMatch && statusMatch;
    });

    if (resetPage) currentPage = 1;
    renderPaginatedSuppliers();
  };

  if (searchInput) searchInput.oninput = () => handleFilter(true);
  if (filterStatus) filterStatus.onchange = () => handleFilter(true);

  supplierForm.onsubmit = async (e) => {
    e.preventDefault();

    const maInput = document.getElementById("maNCC");
    const tenInput = document.getElementById("tenNCC");
    const sdt = document.getElementById("sdt").value.trim();
    const email = document.getElementById("email").value.trim();
    const diaChi = document.getElementById("diaChi").value.trim();
    const trangThai = document.getElementById("trangThai").checked;

    const isEdit = maInput.readOnly;
    let isValid = true;

    [maInput, tenInput].forEach((el) => el.classList.remove("is-invalid"));
    if (!tenInput.value.trim()) {
      tenInput.classList.add("is-invalid");
      isValid = false;
    }
    if (!isEdit && (!maInput.value.trim() || maInput.value.trim().length > 20)) {
      maInput.classList.add("is-invalid");
      isValid = false;
    }
    if (!isValid) return;

    const data = {
      MaNCC: maInput.value.trim(),
      TenNCC: tenInput.value.trim(),
      SDT: sdt || null,
      Email: email || null,
      DiaChi: diaChi || null,
      TrangThai: Boolean(trangThai),
    };

    try {
      if (isEdit) {
        await axios.put(`${BASE_URL}/suppliers/update/${encodeURIComponent(data.MaNCC)}`, data);
        Swal.fire("Thành công", "Đã cập nhật nhà cung cấp", "success");
      } else {
        await axios.post(`${BASE_URL}/suppliers/add`, data);
        Swal.fire("Thành công", "Đã thêm nhà cung cấp mới", "success");
      }
      supplierModal.hide();
      loadSuppliers();
    } catch (err) {
      const errorMsg = err.response?.data?.message || "Lỗi xử lý dữ liệu";
      Swal.fire("Thất bại", errorMsg, "error");
    }
  };

  tableBody.onclick = async (e) => {
    const btnCopy = e.target.closest(".btn-copy-ncc");
    if (btnCopy) {
      const code = btnCopy.getAttribute("data-copy") || "";
      try {
        await navigator.clipboard.writeText(code);
        const orig = btnCopy.innerHTML;
        btnCopy.innerHTML = `<i class="fa-solid fa-check text-success"></i>`;
        setTimeout(() => {
          btnCopy.innerHTML = orig;
        }, 1200);
      } catch {}
      return;
    }

    const btnEdit = e.target.closest(".btn-edit");
    const btnDelete = e.target.closest(".btn-delete");

    if (btnDelete) {
      const id = btnDelete.getAttribute("data-id");
      const result = await Swal.fire({
        title: "Xác nhận xóa?",
        text: `Xóa nhà cung cấp [${id}]? Dữ liệu này sẽ không thể khôi phục!`,
        icon: "warning",
        showCancelButton: true,
        confirmButtonColor: "#dc2626",
        cancelButtonText: "Hủy",
        confirmButtonText: "Xác nhận xóa",
      });

      if (result.isConfirmed) {
        try {
          await axios.delete(`${BASE_URL}/suppliers/delete/${encodeURIComponent(id)}`);
          Swal.fire("Thành công", "Đã xóa nhà cung cấp", "success");
          loadSuppliers();
        } catch (err) {
          Swal.fire(
            "Lỗi",
            err.response?.data?.message || "Không thể xóa nhà cung cấp này",
            "error",
          );
        }
      }
      return;
    }

    if (btnEdit) {
      const id = btnEdit.getAttribute("data-id");
      try {
        const res = await axios.get(`${BASE_URL}/suppliers/${encodeURIComponent(id)}`);
        const data = res.data;

        const maInput = document.getElementById("maNCC");
        maInput.value = data.mancc;
        maInput.readOnly = true;
        maInput.classList.add("bg-light");
        if (btnGenCode) btnGenCode.classList.add("d-none");

        document.getElementById("tenNCC").value = data.tenncc || "";
        document.getElementById("sdt").value = data.sdt || "";
        document.getElementById("email").value = data.email || "";
        document.getElementById("diaChi").value = data.diachi || "";
        document.getElementById("trangThai").checked = Boolean(data.trangthai);

        modalTitle.innerText = "Cập Nhật Nhà Cung Cấp";
        supplierModal.show();
      } catch (err) {
        Swal.fire("Lỗi", "Không thể lấy dữ liệu chi tiết", "error");
      }
    }
  };

  loadSuppliers();
}
