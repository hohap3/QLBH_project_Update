import axios from "axios";
import Swal from "sweetalert2";
import { Modal } from "bootstrap";
import { BASE_URL } from "/src/JS/common/header";
import { renderAdminPagination } from "/src/JS/common/pagination";
import { exportToExcelCsv } from "/src/JS/common/exportCsv";

let employeeModal;
let roleModal;
let currentEditId = null;
let currentPage = 1;
const limitPerPage = 10;
let currentEmployeeRows = [];

function getCurrentUser() {
  try {
    return JSON.parse(
      localStorage.getItem("hpstore_user") || localStorage.getItem("user") || "{}",
    );
  } catch (e) {
    return {};
  }
}

function getAuthHeaders() {
  const user = getCurrentUser();
  const token = user?.token || localStorage.getItem("token");
  return token ? { headers: { Authorization: `Bearer ${token}` } } : {};
}

document.addEventListener("DOMContentLoaded", () => {
  initEmployeeManager();
});

export async function initEmployeeManager() {
  const tableBody = document.getElementById("employeeTableBody");
  const employeeForm = document.getElementById("employeeForm");
  const modalEl = document.getElementById("employeeModal");
  const modalTitle = document.getElementById("modalTitle");
  const btnAddEmployee = document.getElementById("btnAddEmployee");
  const searchInput = document.getElementById("searchEmployee");
  const filterStatus = document.getElementById("filterStatus");
  const filterRole = document.getElementById("filterRole");
  const filterEmpBranch = document.getElementById("filterEmpBranch");
  const btnExportEmployeesCsv = document.getElementById("btnExportEmployeesCsv");
  const totalCount = document.getElementById("totalEmployees");
  const usernameWrapper = document.getElementById("usernameWrapper");
  const passwordWrapper = document.getElementById("passwordWrapper");

  // Modal phân quyền
  const roleModalEl = document.getElementById("roleModal");
  const roleForm = document.getElementById("roleForm");
  const newRoleSelect = document.getElementById("newRoleSelect");
  const roleBranchWrapper = document.getElementById("roleBranchWrapper");

  let paginationContainer = document.getElementById("employeePagination");
  if (!paginationContainer) {
    paginationContainer = document.createElement("nav");
    paginationContainer.id = "employeePagination";
    paginationContainer.className = "d-flex justify-content-center mt-3";
    tableBody.closest(".table-responsive")?.after(paginationContainer);
  }

  if (modalEl) employeeModal = new Modal(modalEl);
  if (roleModalEl) roleModal = new Modal(roleModalEl);

  const currentUser = getCurrentUser();
  const isSuperAdmin = (currentUser.role || "").toUpperCase() === "ADMIN";

  // Thay đổi giao diện modal phân quyền khi chọn vai trò
  if (newRoleSelect && roleBranchWrapper) {
    newRoleSelect.onchange = () => {
      const selected = newRoleSelect.value;
      if (selected === "ADMIN") {
        roleBranchWrapper.style.display = "none";
      } else {
        roleBranchWrapper.style.display = "block";
      }
    };
  }

  // 1. Tải danh sách nhân sự từ Backend
  const loadEmployees = async () => {
    try {
      const searchVal = searchInput ? searchInput.value.trim() : "";
      const statusVal = filterStatus ? filterStatus.value : "";
      const roleVal = filterRole ? filterRole.value : "ALL";
      const branchVal = filterEmpBranch ? filterEmpBranch.value : "ALL";

      const res = await axios.get(`${BASE_URL}/employees`, {
        params: {
          page: currentPage,
          limit: limitPerPage,
          search: searchVal,
          status: statusVal,
          role: roleVal,
          branch: branchVal,
        },
        ...getAuthHeaders(),
      });

      if (res.data.success) {
        currentEmployeeRows = res.data.data || [];
        const paginationInfo = res.data.pagination || {};
        const summary = res.data.summary || null;

        if (totalCount) {
          totalCount.innerText = (
            summary?.totalAll ?? paginationInfo.totalItems ?? currentEmployeeRows.length
          ).toLocaleString("vi-VN");
        }
        const activeEl = document.getElementById("kpiActiveEmployees");
        const lockedEl = document.getElementById("kpiLockedEmployees");
        const mgrEl = document.getElementById("kpiManagersCount");
        if (summary) {
          if (activeEl) activeEl.innerText = Number(summary.totalActive || 0).toLocaleString("vi-VN");
          if (lockedEl) lockedEl.innerText = Number(summary.totalLocked || 0).toLocaleString("vi-VN");
          if (mgrEl) mgrEl.innerText = Number(summary.totalManagers || 0).toLocaleString("vi-VN");
        }

        renderTable(currentEmployeeRows);

        renderPagination(
          paginationInfo.totalPages || 1,
          paginationInfo.currentPage || 1,
          paginationInfo.totalItems || null,
        );
      }
    } catch (err) {
      console.error("Lỗi lấy danh sách nhân viên:", err);
      tableBody.innerHTML = `<tr><td colspan="7" class="text-center text-danger py-4">Không thể kết nối API danh sách nhân viên</td></tr>`;
    }
  };

  const applyLocalEmployeeFilters = () => {
    const roleVal = filterRole?.value || "ALL";
    const branchVal = filterEmpBranch?.value || "ALL";
    const filtered = currentEmployeeRows.filter((nv) => {
      const rUpper = String(nv.mavaitro || "").toUpperCase();
      const matchRole =
        roleVal === "ALL" ||
        (roleVal === "STAFF"
          ? !["ADMIN", "MANAGER"].includes(rUpper)
          : rUpper === roleVal);
      const bCode = String(nv.machinhanh || "CN_CHINH").toUpperCase();
      const matchBranch = branchVal === "ALL" || bCode === branchVal;
      return matchRole && matchBranch;
    });
    renderTable(filtered);
  };

  if (btnExportEmployeesCsv) {
    btnExportEmployeesCsv.onclick = () => {
      if (!currentEmployeeRows.length) {
        Swal.fire("Thông báo", "Chưa có dữ liệu nhân sự để xuất.", "info");
        return;
      }
      exportToExcelCsv({
        filename: "HPSTORE_DanhSachNhanSu",
        headers: [
          "Mã NV",
          "Tài khoản",
          "Họ và tên",
          "Vai trò",
          "Chi nhánh",
          "Số điện thoại",
          "Email",
          "Trạng thái",
        ],
        rows: currentEmployeeRows.map((nv) => [
          nv.mand || "",
          nv.tendangnhap || "",
          nv.hoten || "",
          nv.mavaitro || "",
          nv.tenchinhanh || "Toàn hệ thống (Hội sở)",
          nv.sdt || "",
          nv.email || "",
          nv.trangthai === "HOAT_DONG" || nv.trangthai === true || nv.trangthai === "1"
            ? "Hoạt động"
            : "Đang khóa",
        ]),
      });
    };
  }

  const escapeHtml = (val) =>
    String(val ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");

  const empAvatarColors = ["#2563eb", "#7c3aed", "#059669", "#ea580c", "#0ea5e9", "#334155"];

  // 2. Render bảng danh sách nhân sự (Có Avatar + chống XSS cho toàn bộ dữ liệu)
  const renderTable = (data) => {
    if (!data || data.length === 0) {
      tableBody.innerHTML = `<tr><td colspan="7" class="text-center py-4 text-muted">Không tìm thấy nhân sự nào khớp bộ lọc</td></tr>`;
      return;
    }

    tableBody.innerHTML = data
      .map((nv, idx) => {
        const roleUpper = (nv.mavaitro || "").toUpperCase();
        let roleBadge = `<span class="badge bg-secondary-subtle text-secondary border border-secondary-subtle rounded-pill px-2 py-1"><i class="fa-solid fa-user me-1"></i>Nhân viên</span>`;
        if (roleUpper === "ADMIN") {
          roleBadge = `<span class="badge bg-danger-subtle text-danger border border-danger-subtle rounded-pill px-2 py-1"><i class="fa-solid fa-crown me-1"></i>Quản trị viên</span>`;
        } else if (roleUpper === "MANAGER") {
          roleBadge = `<span class="badge bg-primary-subtle text-primary border border-primary-subtle rounded-pill px-2 py-1"><i class="fa-solid fa-user-tie me-1"></i>Quản lý CN</span>`;
        } else if (roleUpper === "CLIENT") {
          roleBadge = `<span class="badge bg-light text-secondary border rounded-pill px-2 py-1"><i class="fa-regular fa-user me-1"></i>Khách hàng</span>`;
        }

        const safeMaND = escapeHtml(nv.mand);
        const safeShortId = escapeHtml(String(nv.mand || "").slice(0, 8));
        const safeUsername = escapeHtml(nv.tendangnhap);
        const rawHoten = nv.hoten ? String(nv.hoten).trim() : "";
        const safeHoten = rawHoten ? escapeHtml(rawHoten) : "<i>Chưa cập nhật</i>";
        const firstLetter = escapeHtml((rawHoten || nv.tendangnhap || "?").charAt(0).toUpperCase());
        const avatarBg = empAvatarColors[idx % empAvatarColors.length];
        const safeDataName = escapeHtml(nv.hoten || nv.tendangnhap);
        const safeBranchText = escapeHtml(nv.tenchinhanh || "Toàn hệ thống (Hội sở)");
        const safeSDT = escapeHtml(nv.sdt || "N/A");
        const safeEmail = escapeHtml(nv.email || "N/A");
        const safeRole = escapeHtml(nv.mavaitro);
        const safeBranchCode = escapeHtml(nv.machinhanh || "CN_CHINH");
        const isActive =
          nv.trangthai === "HOAT_DONG" || nv.trangthai === true || nv.trangthai === "1";

        return `
          <tr style="${!isActive ? "opacity: 0.7; background-color: #f8fafc;" : ""}">
            <td class="ps-4">
              <div class="d-flex align-items-center gap-2">
                <div class="rounded-circle text-white fw-bold d-inline-flex align-items-center justify-content-center flex-shrink-0" style="width: 36px; height: 36px; background-color: ${avatarBg}; font-size: 14px;">
                  ${firstLetter}
                </div>
                <div>
                  <div class="fw-bold text-dark">${safeHoten}</div>
                  <small class="text-muted" title="Mã đầy đủ: ${safeMaND}">ID: #${safeShortId}</small>
                </div>
              </div>
            </td>
            <td><span class="badge bg-light text-dark border px-2 py-1">${safeUsername}</span></td>
            <td>${roleBadge}</td>
            <td><span class="badge bg-light text-secondary border px-2 py-1">${safeBranchText}</span></td>
            <td>
              <div class="small"><i class="fa-solid fa-phone me-1 text-muted"></i>${safeSDT}</div>
              <div class="small text-muted"><i class="fa-solid fa-envelope me-1"></i>${safeEmail}</div>
            </td>
            <td>
              ${
                isActive
                  ? `<span class="badge rounded-pill bg-success-subtle text-success border border-success-subtle px-2 py-1">
                      <i class="fa-solid fa-circle-check me-1"></i>Hoạt động
                    </span>`
                  : `<span class="badge rounded-pill bg-danger-subtle text-danger border border-danger-subtle px-2 py-1">
                      <i class="fa-solid fa-circle-xmark me-1"></i>Đang khóa
                    </span>`
              }
            </td>
            <td class="text-end pe-4">
              <div class="d-inline-flex justify-content-end gap-1 flex-nowrap">
                ${
                  isSuperAdmin
                    ? `<button class="btn btn-sm btn-outline-info btn-role text-nowrap" 
                        data-id="${safeMaND}" 
                        data-name="${safeDataName}" 
                        data-role="${safeRole}" 
                        data-branch="${safeBranchCode}"
                        title="Ủy quyền Admin / Phân bổ Chi nhánh">
                        <i class="fa-solid fa-shield-halved me-1"></i>Phân quyền
                      </button>`
                    : ""
                }
                <button class="btn btn-sm btn-outline-primary btn-edit text-nowrap" data-id="${safeMaND}" title="Sửa thông tin">
                  <i class="fa-regular fa-pen-to-square me-1"></i>Sửa
                </button>
                <button class="btn btn-sm ${
                  isActive ? "btn-outline-warning" : "btn-outline-success"
                } btn-toggle-status" data-id="${safeMaND}" data-status="${escapeHtml(nv.trangthai)}" title="${isActive ? "Khóa tài khoản" : "Mở khóa tài khoản"}">
                  <i class="fa-solid ${isActive ? "fa-user-lock" : "fa-user-check"}"></i>
                </button>
              </div>
            </td>
          </tr>
        `;
      })
      .join("");
  };

  // Phân trang nâng cấp
  const renderPagination = (totalPages, activePage, totalItemsCount = null) => {
    renderAdminPagination(paginationContainer, {
      currentPage: activePage,
      totalPages,
      totalItems: totalItemsCount,
      pageSize: 10,
      onPageChange: (targetPage) => {
        currentPage = targetPage;
        loadEmployees();
      },
    });
  };

  // Reset form thêm/sửa
  const resetForm = () => {
    employeeForm.reset();
    currentEditId = null;
    modalTitle.innerText = "Thêm Nhân Viên Mới";
    if (usernameWrapper) usernameWrapper.style.display = "block";
    if (passwordWrapper) passwordWrapper.style.display = "block";
    document.getElementById("tenDangNhap").required = true;
  };

  if (btnAddEmployee) {
    btnAddEmployee.onclick = () => {
      resetForm();
      employeeModal.show();
    };
  }

  const handleFilter = () => {
    currentPage = 1;
    loadEmployees();
  };

  if (searchInput) {
    let typingTimer;
    searchInput.oninput = () => {
      clearTimeout(typingTimer);
      typingTimer = setTimeout(handleFilter, 400);
    };
  }
  if (filterStatus) filterStatus.onchange = handleFilter;
  if (filterRole) filterRole.onchange = handleFilter;
  if (filterEmpBranch) filterEmpBranch.onchange = handleFilter;

  // Submit form thêm/sửa nhân viên
  employeeForm.onsubmit = async (e) => {
    e.preventDefault();

    const inputHoTen = document.getElementById("hoTen");
    const inputSdt = document.getElementById("sdt");
    const inputEmail = document.getElementById("email");
    const inputTenDangNhap = document.getElementById("tenDangNhap");
    const inputMatKhau = document.getElementById("matKhau");
    const selectChiNhanh = document.getElementById("maChiNhanh");

    const hoTen = inputHoTen.value.trim();
    const sdt = inputSdt.value.trim();
    const email = inputEmail.value.trim();
    const chiNhanh = selectChiNhanh ? selectChiNhanh.value : "CN_CHINH";

    if (!currentEditId) {
      const tenDangNhap = inputTenDangNhap.value.trim();
      const matKhau = inputMatKhau ? inputMatKhau.value.trim() : "123456";

      if (!tenDangNhap || !hoTen || !sdt || !email) {
        Swal.fire("Cảnh báo", "Vui lòng nhập đầy đủ các trường bắt buộc!", "warning");
        return;
      }

      try {
        await axios.post(
          `${BASE_URL}/employees`,
          {
            TenDangNhap: tenDangNhap,
            MatKhau: matKhau || "123456",
            HoTen: hoTen,
            SDT: sdt,
            Email: email,
            MaChiNhanh: chiNhanh,
          },
          getAuthHeaders()
        );
        Swal.fire("Thành công", "Đã thêm mới tài khoản nhân sự thành công!", "success");
        employeeModal.hide();
        currentPage = 1;
        loadEmployees();
      } catch (err) {
        Swal.fire("Thất bại", err.response?.data?.message || "Lỗi tạo tài khoản", "error");
      }
    } else {
      if (!hoTen || !sdt || !email) {
        Swal.fire("Cảnh báo", "Họ tên, SĐT và Email không được để trống!", "warning");
        return;
      }

      try {
        await axios.put(
          `${BASE_URL}/employees/${currentEditId}`,
          { HoTen: hoTen, SDT: sdt, Email: email, MaChiNhanh: chiNhanh },
          getAuthHeaders()
        );
        Swal.fire("Thành công", "Đã cập nhật thông tin nhân viên", "success");
        employeeModal.hide();
        loadEmployees();
      } catch (err) {
        Swal.fire("Thất bại", err.response?.data?.message || "Lỗi cập nhật", "error");
      }
    }
  };

  // Submit form Phân Quyền (Chỉ Super Admin)
  if (roleForm) {
    roleForm.onsubmit = async (e) => {
      e.preventDefault();
      const targetId = document.getElementById("roleUserId").value;
      const newRole = document.getElementById("newRoleSelect").value;
      const newBranch = document.getElementById("newBranchSelect").value;

      try {
        const res = await axios.put(
          `${BASE_URL}/employees/${targetId}/role`,
          { newRole, newBranch },
          getAuthHeaders()
        );
        Swal.fire("Thành công", res.data.message || "Đã phân quyền thành công!", "success");
        roleModal.hide();
        loadEmployees();
      } catch (err) {
        Swal.fire("Từ chối", err.response?.data?.message || "Lỗi phân quyền", "error");
      }
    };
  }

  // Click sự kiện trên bảng (Sửa, Phân quyền, Khóa/Mở)
  tableBody.onclick = async (e) => {
    const btnRole = e.target.closest(".btn-role");
    const btnEdit = e.target.closest(".btn-edit");
    const btnToggle = e.target.closest(".btn-toggle-status");

    // Xử lý nút Phân quyền
    if (btnRole) {
      e.stopPropagation();
      const id = btnRole.getAttribute("data-id");
      const name = btnRole.getAttribute("data-name");
      const rawRole = (btnRole.getAttribute("data-role") || "STAFF").toUpperCase();
      const role = rawRole === "EMPLOYEE" ? "STAFF" : rawRole;
      const branch = btnRole.getAttribute("data-branch") || "CN_CHINH";

      document.getElementById("roleUserId").value = id;
      document.getElementById("roleTargetName").innerText = `${name} (Mã: ${id.slice(0, 8)}...)`;
      document.getElementById("newRoleSelect").value = role;
      document.getElementById("newBranchSelect").value = branch;

      if (role === "ADMIN") {
        roleBranchWrapper.style.display = "none";
      } else {
        roleBranchWrapper.style.display = "block";
      }

      roleModal.show();
      return;
    }

    // Xử lý nút Chỉnh sửa
    if (btnEdit) {
      e.stopPropagation();
      const id = btnEdit.getAttribute("data-id");
      try {
        const res = await axios.get(`${BASE_URL}/employees/${id}`, getAuthHeaders());
        if (res.data.success) {
          const nv = res.data.data;
          currentEditId = nv.mand;

          modalTitle.innerText = `Chỉnh Sửa Nhân Viên: ${nv.mand.slice(0, 8)}...`;
          if (usernameWrapper) usernameWrapper.style.display = "none";
          if (passwordWrapper) passwordWrapper.style.display = "none";
          document.getElementById("tenDangNhap").required = false;

          document.getElementById("hoTen").value = nv.hoten || "";
          document.getElementById("sdt").value = nv.sdt || "";
          document.getElementById("email").value = nv.email || "";
          if (document.getElementById("maChiNhanh") && nv.machinhanh) {
            document.getElementById("maChiNhanh").value = nv.machinhanh;
          }

          employeeModal.show();
        }
      } catch (err) {
        Swal.fire("Lỗi", "Không thể lấy thông tin chi tiết nhân viên", "error");
      }
      return;
    }

    // Xử lý nút Khóa / Kích hoạt
    if (btnToggle) {
      e.stopPropagation();
      const id = btnToggle.getAttribute("data-id");
      const isCurrentActive =
        btnToggle.getAttribute("data-status") === "HOAT_DONG" ||
        btnToggle.getAttribute("data-status") === "true" ||
        btnToggle.getAttribute("data-status") === "1";
      const targetStatus = !isCurrentActive;

      const confirmResult = await Swal.fire({
        title: isCurrentActive ? "Xác nhận khóa tài khoản?" : "Kích hoạt lại tài khoản?",
        text: isCurrentActive
          ? "Nhân viên bị khóa sẽ không thể đăng nhập vào hệ thống!"
          : "Nhân viên sẽ được khôi phục quyền thao tác!",
        icon: "warning",
        showCancelButton: true,
        confirmButtonColor: targetStatus ? "#198754" : "#dc3545",
        confirmButtonText: isCurrentActive ? "Đồng ý khóa" : "Đồng ý mở lại",
        cancelButtonText: "Hủy bỏ",
      });

      if (confirmResult.isConfirmed) {
        try {
          await axios.patch(
            `${BASE_URL}/employees/${id}/toggle-status`,
            { TrangThai: targetStatus },
            getAuthHeaders()
          );
          Swal.fire(
            "Thành công!",
            targetStatus ? "Đã kích hoạt lại tài khoản." : "Đã khóa tài khoản thành công.",
            "success"
          );
          loadEmployees();
        } catch (err) {
          Swal.fire("Thất bại", err.response?.data?.message || "Không thể thực thi lệnh", "error");
        }
      }
    }
  };

  loadEmployees();
}
