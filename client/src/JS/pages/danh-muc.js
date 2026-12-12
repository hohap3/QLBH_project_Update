import axios from "axios";
import Swal from "sweetalert2";
import { Modal } from "bootstrap";
import { BASE_URL } from "/src/JS/common/header";
import { renderAdminPagination } from "/src/JS/common/pagination";

let categoryModal;
let currentPage = 1; // Lưu trữ trang hiện tại
const LIMIT = 8; // Số danh mục cố định trên mỗi trang

export async function initCategoryManager() {
  // --- DOM Elements ---
  const categoryGrid = document.getElementById("categoryGrid");
  const categoryPagination = document.getElementById("categoryPagination"); // Thanh phân trang Bootstrap UI
  const categoryForm = document.getElementById("categoryForm");
  const modalEl = document.getElementById("categoryModal");
  const modalTitle = document.getElementById("modalTitle");
  const btnAddCategory = document.getElementById("btnAddCategory");
  const searchInput = document.getElementById("searchCategory");
  const totalCount = document.getElementById("totalCategories");

  // Khởi tạo Bootstrap Modal
  if (modalEl) categoryModal = new Modal(modalEl);

  // --- Helper Functions ---

  const loadCategories = async (page = 1) => {
    try {
      currentPage = page; // Ghi nhận vị trí trang hiện tại
      const res = await axios.get(
        `${BASE_URL}/categories?page=${page}&limit=${LIMIT}`,
      );

      const { data, pagination } = res.data;

      renderGrid(data);
      renderPagination(pagination.totalPages, pagination.page, pagination.total);

      if (totalCount) totalCount.innerText = pagination.total;
    } catch (err) {
      console.error("Lỗi tải danh mục:", err);
      Swal.fire("Lỗi", "Không thể kết nối đến máy chủ", "error");
    }
  };

  const escapeHtml = (val) =>
    String(val ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");

  const getCategoryVisual = (dm) => {
    const key = `${dm.madanhmuc || ""} ${dm.tendanhmuc || ""}`.toLowerCase();
    if (key.includes("phone") || key.includes("điện thoại") || key.includes("mobile")) {
      return { icon: "fa-mobile-screen", bg: "#eff6ff", color: "#2563eb" };
    }
    if (key.includes("laptop") || key.includes("macbook") || key.includes("máy tính")) {
      return { icon: "fa-laptop", bg: "#eff6ff", color: "#2563eb" };
    }
    if (key.includes("head") || key.includes("tai nghe") || key.includes("âm thanh") || key.includes("audio")) {
      return { icon: "fa-headphones-simple", bg: "#f5f3ff", color: "#7c3aed" };
    }
    if (key.includes("watch") || key.includes("đồng hồ")) {
      return { icon: "fa-clock", bg: "#ecfdf5", color: "#059669" };
    }
    if (key.includes("tablet") || key.includes("ipad") || key.includes("máy tính bảng")) {
      return { icon: "fa-tablet-screen-button", bg: "#ecfeff", color: "#0891b2" };
    }
    if (key.includes("accessor") || key.includes("phụ kiện") || key.includes("sạc") || key.includes("cáp")) {
      return { icon: "fa-plug", bg: "#fffbeb", color: "#d97706" };
    }
    if (key.includes("game") || key.includes("pc") || key.includes("màn hình") || key.includes("tv")) {
      return { icon: "fa-desktop", bg: "#eef2ff", color: "#4f46e5" };
    }
    return { icon: "fa-layer-group", bg: "#eff6ff", color: "#2563eb" };
  };

  const renderGrid = (data) => {
    if (!categoryGrid) return;

    if (data.length === 0) {
      categoryGrid.innerHTML = `
            <div class="col-12 text-center py-5">
                <i class="fa-solid fa-layer-group text-muted opacity-25 mb-3" style="font-size: 3rem;"></i>
                <p class="text-muted mb-0">Chưa có danh mục nào được tạo.</p>
            </div>`;
      return;
    }

    categoryGrid.innerHTML = data
      .map((dm) => {
        const visual = getCategoryVisual(dm);
        const safeId = escapeHtml(dm.madanhmuc);
        const safeName = escapeHtml(dm.tendanhmuc);
        const safeDesc = dm.mota
          ? escapeHtml(dm.mota)
          : '<span class="fst-italic opacity-75">Chưa có mô tả cho danh mục này.</span>';

        return `
        <div class="col category-item">
            <div class="card h-100 shadow-sm category-card">
                <div class="card-body p-3 pb-2 d-flex flex-column">
                    <div class="d-flex align-items-start justify-content-between gap-2 mb-3">
                        <div class="category-icon-box" style="background: ${visual.bg}; color: ${visual.color};">
                            <i class="fa-solid ${visual.icon} fs-5"></i>
                        </div>
                        <div class="d-flex align-items-center gap-1 flex-wrap justify-content-end">
                            <span class="cat-id-pill fw-semibold">${safeId}</span>
                            <button type="button" class="btn-copy-cat-id" data-copy-id="${safeId}" title="Sao chép mã danh mục (dùng khi nhập Excel)">
                                <i class="fa-regular fa-copy"></i>
                            </button>
                        </div>
                    </div>
                    <h6 class="fw-bold text-dark mb-2 fs-6">${safeName}</h6>
                    <p class="card-text text-muted small line-clamp-3 mb-0">
                        ${safeDesc}
                    </p>
                </div>
                <div class="card-footer bg-transparent border-top border-light-subtle p-3 pt-2">
                    <div class="d-flex gap-2">
                        <button class="btn btn-sm btn-outline-secondary rounded-pill flex-fill fw-medium btn-edit" data-id="${safeId}">
                            <i class="fa-regular fa-pen-to-square me-1"></i> Sửa
                        </button>
                        <button class="btn btn-sm btn-outline-danger rounded-pill flex-fill fw-medium btn-delete" data-id="${safeId}">
                            <i class="fa-regular fa-trash-can me-1"></i> Xóa
                        </button>
                    </div>
                </div>
            </div>
        </div>
    `;
      })
      .join("");
  };

  // Hàm vẽ thanh phân trang nâng cấp
  const renderPagination = (totalPages, activePage, totalItemsCount = null) => {
    renderAdminPagination(categoryPagination, {
      currentPage: activePage,
      totalPages,
      totalItems: totalItemsCount,
      pageSize: LIMIT,
      onPageChange: (targetPage) => loadCategories(targetPage),
    });
  };

  const generateCategoryCode = () => {
    const now = new Date();
    const ymd =
      String(now.getFullYear()).slice(-2) +
      String(now.getMonth() + 1).padStart(2, "0") +
      String(now.getDate()).padStart(2, "0");
    const rand = Math.floor(0x1000 + Math.random() * 0xefff)
      .toString(16)
      .toUpperCase();
    return `DM${ymd}${rand}`; // 12 ký tự <= VARCHAR(20)
  };

  const resetForm = () => {
    categoryForm.reset();
    const maInput = document.getElementById("maDanhMuc");
    const tenInput = document.getElementById("tenDanhMuc");
    const genBtn = document.getElementById("btnGenCatCode");
    [maInput, tenInput].forEach((el) => el.classList.remove("is-invalid"));
    maInput.readOnly = false;
    maInput.classList.remove("bg-light");
    maInput.value = generateCategoryCode();
    if (genBtn) genBtn.classList.remove("d-none");
    modalTitle.innerText = "Thêm Danh Mục Mới";
  };

  const btnGenCatCode = document.getElementById("btnGenCatCode");
  if (btnGenCatCode) {
    btnGenCatCode.onclick = () => {
      const maInput = document.getElementById("maDanhMuc");
      if (maInput && !maInput.readOnly) {
        maInput.value = generateCategoryCode();
      }
    };
  }

  // --- Event Handlers ---

  if (btnAddCategory) {
    btnAddCategory.onclick = () => {
      resetForm();
      categoryModal.show();
    };
  }

  // Tìm kiếm cục bộ trong phạm vi trang hiện tại
  if (searchInput) {
    searchInput.oninput = (e) => {
      const val = e.target.value.toLowerCase();
      const items = categoryGrid.querySelectorAll(".category-item");
      items.forEach((item) => {
        const text = item.innerText.toLowerCase();
        item.classList.toggle("d-none", !text.includes(val));
      });
    };
  }

  // Xử lý Submit (Thêm / Sửa)
  categoryForm.onsubmit = async (e) => {
    e.preventDefault();
    const maInput = document.getElementById("maDanhMuc");
    const tenInput = document.getElementById("tenDanhMuc");
    const moTaInput = document.getElementById("moTaDanhMuc");

    const maDanhMuc = maInput.value.trim();
    const tenDanhMuc = tenInput.value.trim();
    const moTa = moTaInput.value.trim();
    const isEdit = maInput.readOnly;

    if (!tenDanhMuc || (!isEdit && !maDanhMuc)) {
      if (!tenDanhMuc) tenInput.classList.add("is-invalid");
      if (!isEdit && !maDanhMuc) maInput.classList.add("is-invalid");
      return Swal.fire("Thông báo", "Vui lòng điền đủ thông tin", "warning");
    }

    try {
      const data = {
        MaDanhMuc: maDanhMuc,
        TenDanhMuc: tenDanhMuc,
        MoTa: moTa || null,
      };
      if (isEdit) {
        await axios.put(`${BASE_URL}/categories/update/${maDanhMuc}`, data);
      } else {
        await axios.post(`${BASE_URL}/categories/add`, data);
      }
      Swal.fire("Thành công", "Dữ liệu đã được lưu", "success");
      categoryModal.hide();

      // Load lại trang hiện tại sau khi chỉnh sửa hoặc thêm mới
      loadCategories(isEdit ? currentPage : 1);
    } catch (err) {
      Swal.fire("Lỗi", err.response?.data?.message || "Lỗi xử lý", "error");
    }
  };

  // Xử lý Sự kiện Click (Copy mã / Sửa / Xóa) cho Card Grid
  categoryGrid.onclick = async (e) => {
    const btnCopy = e.target.closest(".btn-copy-cat-id");
    if (btnCopy) {
      e.preventDefault();
      const code = btnCopy.getAttribute("data-copy-id") || "";
      try {
        await navigator.clipboard.writeText(code);
        const orig = btnCopy.innerHTML;
        btnCopy.innerHTML = '<i class="fa-solid fa-check text-success"></i>';
        setTimeout(() => {
          btnCopy.innerHTML = orig;
        }, 1200);
      } catch {
        window.prompt("Sao chép mã danh mục:", code);
      }
      return;
    }

    const btnEdit = e.target.closest(".btn-edit");
    const btnDelete = e.target.closest(".btn-delete");

    if (btnDelete) {
      e.preventDefault();
      const id = btnDelete.getAttribute("data-id");
      const result = await Swal.fire({
        title: "Xác nhận xóa?",
        text: `Xóa danh mục [${id}]?`,
        icon: "warning",
        showCancelButton: true,
        confirmButtonColor: "#d33",
        confirmButtonText: "Xóa ngay",
      });

      if (result.isConfirmed) {
        try {
          await axios.delete(`${BASE_URL}/categories/delete/${id}`);
          Swal.fire("Đã xóa", "", "success");

          // Load lại dữ liệu tại trang hiện tại
          loadCategories(currentPage);
        } catch (err) {
          Swal.fire("Lỗi", "Không thể xóa danh mục này", "error");
        }
      }
    }

    if (btnEdit) {
      e.preventDefault();
      const id = btnEdit.getAttribute("data-id");
      try {
        const res = await axios.get(`${BASE_URL}/categories/${id}`);
        const data = res.data;

        const maInput = document.getElementById("maDanhMuc");
        maInput.value = data.madanhmuc;
        maInput.readOnly = true;
        maInput.classList.add("bg-light");
        document.getElementById("btnGenCatCode")?.classList.add("d-none");

        document.getElementById("tenDanhMuc").value = data.tendanhmuc;
        document.getElementById("moTaDanhMuc").value = data.mota || "";

        modalTitle.innerText = "Cập Nhật Danh Mục";
        categoryModal.show();
      } catch (err) {
        Swal.fire("Lỗi", "Không lấy được thông tin", "error");
      }
    }
  };

  // Lần đầu chạy cấu hình hiển thị trang số 1
  loadCategories(1);
}
