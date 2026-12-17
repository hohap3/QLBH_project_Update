import axios from "axios";
import Swal from "sweetalert2";
import { BASE_URL } from "/src/JS/common/header";
import { syncAddCartItem } from "/src/JS/common/cartSync";
import { toastSuccess, toastInfo, toastError } from "/src/JS/common/notify";
import { initProductComboWidget } from "/src/JS/common/smartCombo";

const DEFAULT_IMAGE = "/img/default.jpg";
let currentProductData = null;

// ─── 1. HÀM BỔ TRỢ: CHUẨN HÓA ĐƯỜNG DẪN ẢNH ───
function getProductImageUrl(hinhanh) {
  if (
    !hinhanh ||
    hinhanh === "NULL" ||
    hinhanh === "null" ||
    hinhanh.trim() === ""
  ) {
    return DEFAULT_IMAGE;
  }
  if (hinhanh.startsWith("http://") || hinhanh.startsWith("https://")) {
    return hinhanh;
  }
  const rootUrl = BASE_URL.replace("/api", "");
  return `${rootUrl}/uploads/products/${hinhanh}`;
}

// ─── 2. KHỞI TẠO KÍNH LÚP ZOOM GÓC CẠNH (MAGNIFIER LENS) ───
function initImageMagnifier(imgId, containerId, lensId, zoomRatio = 2.4) {
  const img = document.getElementById(imgId);
  const container = document.getElementById(containerId);
  const lens = document.getElementById(lensId);

  if (!img || !container || !lens) return;

  function updateZoom(e) {
    const rect = container.getBoundingClientRect();
    const lensRadius = lens.offsetWidth / 2;

    // Vị trí chuột so với khung ảnh
    const clientX = e.clientX !== undefined ? e.clientX : (e.touches && e.touches[0].clientX);
    const clientY = e.clientY !== undefined ? e.clientY : (e.touches && e.touches[0].clientY);

    if (clientX === undefined || clientY === undefined) return;

    let x = clientX - rect.left;
    let y = clientY - rect.top;

    // Giới hạn trong khung ảnh
    let lensX = Math.max(lensRadius, Math.min(x, rect.width - lensRadius));
    let lensY = Math.max(lensRadius, Math.min(y, rect.height - lensRadius));

    lens.style.left = `${lensX - lensRadius}px`;
    lens.style.top = `${lensY - lensRadius}px`;
    lens.style.display = "block";

    // Phóng to chi tiết ảnh
    lens.style.backgroundImage = `url('${img.src}')`;
    lens.style.backgroundSize = `${rect.width * zoomRatio}px ${rect.height * zoomRatio}px`;
    lens.style.backgroundPosition = `-${(lensX * zoomRatio) - lensRadius}px -${(lensY * zoomRatio) - lensRadius}px`;
  }

  container.addEventListener("mousemove", updateZoom);
  container.addEventListener("mouseenter", (e) => {
    lens.style.display = "block";
    updateZoom(e);
  });
  container.addEventListener("mouseleave", () => {
    lens.style.display = "none";
  });

  // Hỗ trợ cảm ứng trên thiết bị di động
  container.addEventListener("touchmove", (e) => {
    e.preventDefault();
    updateZoom(e);
  }, { passive: false });
  container.addEventListener("touchend", () => {
    lens.style.display = "none";
  });
}

// ─── 3. TẠO BỘ SƯU TẬP GÓC NHÌN (THUMBNAILS ĐA GÓC CHỤP THỰC TẾ) ───
function getProductAngleSet(mainImgUrl, sp) {
  const name = (sp?.tensp || "").toLowerCase();
  const cat = (sp?.tendanhmuc || "").toLowerCase();

  let prefix = "iphone";
  if (
    name.includes("samsung") ||
    name.includes("galaxy") ||
    name.includes("z fold") ||
    name.includes("z flip") ||
    name.includes("s21") ||
    name.includes("s22") ||
    name.includes("s23") ||
    name.includes("s24")
  ) {
    prefix = "samsung";
  } else if (
    name.includes("laptop") ||
    name.includes("macbook") ||
    name.includes("dell") ||
    name.includes("asus") ||
    name.includes("hp victus") ||
    name.includes("lenovo") ||
    cat.includes("laptop")
  ) {
    prefix = "laptop";
  } else if (
    name.includes("iphone") ||
    name.includes("apple") ||
    name.includes("ipad") ||
    name.includes("pro max")
  ) {
    prefix = "iphone";
  } else {
    prefix = "samsung";
  }

  return [
    {
      label: "Mặt trước",
      type: "front",
      imgUrl: mainImgUrl || `/img/angles/${prefix}_front.jpg`,
    },
    {
      label: "Mặt sau",
      type: "back",
      imgUrl: `/img/angles/${prefix}_back.jpg`,
    },
    {
      label: "Cạnh viền",
      type: "side",
      imgUrl: `/img/angles/${prefix}_side.jpg`,
    },
    {
      label: "Cụm Camera",
      type: "camera",
      imgUrl: `/img/angles/${prefix}_camera.jpg`,
    },
    {
      label: "Hộp & PK",
      type: "box",
      imgUrl: `/img/angles/${prefix}_box.jpg`,
    },
  ];
}

function renderAngleThumbnails(mainImgUrl, sp) {
  const container = document.getElementById("angleThumbnailsContainer");
  if (!container) return;

  // Ưu tiên dùng bộ ảnh thật từ bảng hinhanh_sanpham (nếu có)
  let angles = [];
  if (Array.isArray(sp?.images) && sp.images.length > 0) {
    angles = sp.images.map((img, idx) => ({
      label: img.nhan || (idx === 0 ? "Mặt trước" : `Góc chụp ${idx}`),
      type: img.loaigoc || `angle_${idx}`,
      imgUrl: getProductImageUrl(img.duongdan),
    }));
  } else {
    angles = [
      {
        label: "Mặt trước",
        type: "front",
        imgUrl: mainImgUrl,
      },
    ];
  }

  container.innerHTML = angles
    .map(
      (angle, idx) => `
      <button type="button" class="thumb-angle-btn ${idx === 0 ? "active" : ""}" data-angle="${angle.type}" data-img="${angle.imgUrl}">
        <img src="${angle.imgUrl}" alt="${angle.label}" onerror="this.onerror=null; this.src='${DEFAULT_IMAGE}';" />
        <span>${angle.label}</span>
      </button>
    `
    )
    .join("");

  const mainImgEl = document.getElementById("product-detail-img");
  const lens = document.getElementById("magnifierLens");

  container.querySelectorAll(".thumb-angle-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      container.querySelectorAll(".thumb-angle-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");

      const newImgUrl = btn.getAttribute("data-img") || mainImgUrl;

      // Hiệu ứng mượt mà khi đổi góc ảnh
      mainImgEl.style.opacity = "0.4";
      mainImgEl.style.transform = "scale(0.97)";
      setTimeout(() => {
        mainImgEl.src = newImgUrl;
        mainImgEl.style.opacity = "1";
        mainImgEl.style.transform = "scale(1)";
        if (lens) {
          lens.style.backgroundImage = `url("${newImgUrl}")`;
        }
      }, 120);
    });
  });
}

// ─── 4. KHỞI TẠO TRANG CHI TIẾT SẢN PHẨM ───
document.addEventListener("DOMContentLoaded", async () => {
  const urlParams = new URLSearchParams(window.location.search);
  const productId = urlParams.get("id");

  if (!productId) {
    alert("Không tìm thấy mã sản phẩm!");
    window.location.href = "index.html";
    return;
  }

  try {
    const res = await fetch(`${BASE_URL}/productsClient/${productId}`);
    if (!res.ok) throw new Error("Sản phẩm không tồn tại");

    const sp = await res.json();
    currentProductData = sp;

    // Breadcrumb
    document.getElementById("breadcrumb-category").innerText = sp.tendanhmuc || "Điện thoại";
    document.getElementById("breadcrumb-product").innerText = sp.tensp;

    // Ảnh chính & Kính lúp
    const mainImgUrl = getProductImageUrl(sp.hinhanh);
    const imgElement = document.getElementById("product-detail-img");
    imgElement.src = mainImgUrl;
    imgElement.alt = sp.tensp || "Sản phẩm";

    // Khởi tạo tính năng kính lúp soi chi tiết
    initImageMagnifier("product-detail-img", "magnifierContainer", "magnifierLens", 2.4);

    // Khởi tạo các góc nhìn sản phẩm
    renderAngleThumbnails(mainImgUrl, sp);

    // Tiêu đề & Thông số cơ bản
    document.getElementById("product-detail-category").innerText = sp.tendanhmuc || "Công nghệ";
    document.getElementById("product-detail-name").innerText = sp.tensp;
    document.getElementById("product-detail-sold").innerText = sp.tongdaban || 0;
    const cleanStock = Math.round(Number(sp.soluongton) || 0);
  sp.soluongton = cleanStock;
  document.getElementById("product-detail-stock").innerText =
    cleanStock.toLocaleString("vi-VN");

    // Định dạng Giá bán & Giá gốc tham chiếu CellphoneS (giảm 10 - 15%)
    const giaban = Number(sp.giaban) || 0;
    const giaGoc = Math.round(giaban * 1.15);
    document.getElementById("product-detail-price").innerText = `${new Intl.NumberFormat("vi-VN").format(giaban)}đ`;
    const originalPriceEl = document.getElementById("product-original-price");
    if (originalPriceEl) {
      originalPriceEl.innerText = `${new Intl.NumberFormat("vi-VN").format(giaGoc)}đ`;
    }

    // Cập nhật thông tin cho Sticky Mobile Action Bar
    const stickyPrice = document.getElementById("stickyMobilePrice");
    const stickyName = document.getElementById("stickyMobileName");
    if (stickyPrice) stickyPrice.innerText = `${new Intl.NumberFormat("vi-VN").format(giaban)}đ`;
    if (stickyName) stickyName.innerText = sp.tensp;
    setupStickyMobileBar();

    // Tình trạng kho
    const statusElement = document.getElementById("product-detail-status");
    const btnAddToCart = document.getElementById("btn-add-to-cart");
    const btnBuyNow = document.getElementById("btn-buy-now");
    const quantityInput = document.getElementById("quantity-input");

    // Cập nhật tình trạng kho theo chi nhánh đang chọn trên Header (realtime khi đổi chi nhánh)
    const updateBranchAwareStockUI = () => {
      const selectedMakho =
        localStorage.getItem("hpstore_selected_makho") || "KHO_CN1";
      const branchNames = {
        KHO_CN1: "TP. Hồ Chí Minh",
        KHO_CN2: "Hà Nội",
        KHO_TONG: "Kho Tổng Trung Tâm",
      };
      const selectedName = branchNames[selectedMakho] || "TP. Hồ Chí Minh";

      const bs = sp.branchStock || null;
      const totalStock = Math.max(0, Math.round(Number(sp.soluongton) || 0));
      const hcmQty = bs ? Math.max(0, Number(bs.KHO_CN1 || 0)) : totalStock;
      const hnQty = bs ? Math.max(0, Number(bs.KHO_CN2 || 0)) : totalStock;
      const tongQty = bs ? Math.max(0, Number(bs.KHO_TONG || 0)) : totalStock;

      const selectedQty = bs
        ? Math.max(0, Number(bs[selectedMakho] || 0))
        : totalStock;

      const stockEl = document.getElementById("product-detail-stock");
      if (stockEl) {
        stockEl.innerText = bs
          ? `${selectedQty.toLocaleString("vi-VN")} (tại ${selectedName} · Tổng ${totalStock.toLocaleString("vi-VN")})`
          : totalStock.toLocaleString("vi-VN");
      }

      if (statusElement) {
        if (totalStock <= 0) {
          statusElement.className = "status-indicator-badge out-of-stock";
          statusElement.innerHTML = `
            <span class="pulse-dot-wrapper danger">
              <span class="pulse-dot"></span>
            </span>
            <span>Tạm hết hàng toàn hệ thống</span>
          `;
        } else if (selectedQty > 5) {
          statusElement.className = "status-indicator-badge in-stock";
          statusElement.innerHTML = `
            <span class="pulse-dot-wrapper">
              <span class="pulse-ring"></span>
              <span class="pulse-dot"></span>
            </span>
            <span>Còn hàng tại ${selectedName} (${selectedQty} SP)</span>
          `;
        } else if (selectedQty > 0) {
          statusElement.className = "status-indicator-badge low-stock";
          statusElement.innerHTML = `
            <span class="pulse-dot-wrapper warning">
              <span class="pulse-ring"></span>
              <span class="pulse-dot"></span>
            </span>
            <span>Sắp hết tại ${selectedName} (còn ${selectedQty} SP)</span>
          `;
        } else {
          statusElement.className = "status-indicator-badge low-stock";
          statusElement.innerHTML = `
            <span class="pulse-dot-wrapper warning">
              <span class="pulse-ring"></span>
              <span class="pulse-dot"></span>
            </span>
            <span>Tạm hết tại ${selectedName} (Kho khác còn ${totalStock} SP)</span>
          `;
        }
      }

      const btnStickyCart = document.getElementById("btnStickyCart");
      const btnStickyBuy = document.getElementById("btnStickyBuy");

      if (totalStock <= 0 || selectedQty <= 0) {
        if (btnAddToCart) {
          btnAddToCart.disabled = true;
          btnAddToCart.classList.add("disabled");
        }
        if (btnBuyNow) {
          btnBuyNow.disabled = true;
          btnBuyNow.classList.add("disabled");
          btnBuyNow.innerHTML =
            totalStock <= 0
              ? `<span class="fw-bold fs-6">HẾT HÀNG</span>`
              : `<span class="fw-bold fs-6">TẠM HẾT TẠI ${selectedName.toUpperCase()}</span><small class="d-none d-sm-inline" style="font-size: 11px; font-weight: normal; text-transform: none;">(Chọn chi nhánh khác còn hàng bên trên)</small>`;
        }
        if (quantityInput) {
          quantityInput.value = 0;
          quantityInput.disabled = true;
        }
        if (btnStickyCart) {
          btnStickyCart.disabled = true;
          btnStickyCart.classList.add("disabled");
        }
        if (btnStickyBuy) {
          btnStickyBuy.disabled = true;
          btnStickyBuy.classList.add("disabled");
          btnStickyBuy.innerText = totalStock <= 0 ? "HẾT HÀNG" : "TẠM HẾT TẠI KHO NÀY";
        }
        setupQuantityEvents(0);
      } else {
        if (btnAddToCart) {
          btnAddToCart.disabled = false;
          btnAddToCart.classList.remove("disabled");
        }
        if (btnBuyNow) {
          btnBuyNow.disabled = false;
          btnBuyNow.classList.remove("disabled");
          btnBuyNow.innerHTML = `<span class="fw-bold fs-6">MUA NGAY</span><small class="d-none d-sm-inline" style="font-size: 11px; font-weight: normal; text-transform: none;">(Giao tận nơi hoặc nhận tại cửa hàng)</small>`;
        }
        if (quantityInput) {
          quantityInput.disabled = false;
          const curVal = parseInt(quantityInput.value, 10) || 1;
          quantityInput.value = Math.min(Math.max(1, curVal), selectedQty);
        }
        if (btnStickyCart) {
          btnStickyCart.disabled = false;
          btnStickyCart.classList.remove("disabled");
        }
        if (btnStickyBuy) {
          btnStickyBuy.disabled = false;
          btnStickyBuy.classList.remove("disabled");
          btnStickyBuy.innerText = "MUA NGAY";
        }
        setupQuantityEvents(selectedQty);
      }

      const branchStockList = document.getElementById("branchStockList");
      const cmpDetailBtn = document.getElementById("btn-compare-detail");
      if (cmpDetailBtn && sp?.masp) {
        cmpDetailBtn.setAttribute("data-compare-id", String(sp.masp));
        cmpDetailBtn.setAttribute("data-compare-name", String(sp.tensp || ""));
        cmpDetailBtn.setAttribute("data-compare-price", String(Number(sp.giaban || 0)));
        cmpDetailBtn.setAttribute("data-compare-img", String(sp.hinhanh || ""));
        window.dispatchEvent(new Event("hpCompareSync"));
      }
      if (branchStockList) {
        const renderBranchRow = (code, title, addr, qty) => {
          const isSelected = code === selectedMakho;
          const activeStyle = isSelected
            ? 'style="border: 1.5px solid #2563eb; background: #eff6ff; border-radius: 10px; padding: 8px 10px; cursor: pointer;"'
            : 'style="cursor: pointer; padding: 8px 10px; border-radius: 10px;"';
          const dotClass =
            qty > 5
              ? "pulse-dot-wrapper"
              : qty > 0
                ? "pulse-dot-wrapper warning"
                : "pulse-dot-wrapper danger";
          const badgeHtml =
            qty > 5
              ? `<span class="badge bg-success-subtle text-success fw-bold rounded-pill px-3 py-1">Còn ${qty} SP</span>`
              : qty > 0
                ? `<span class="badge bg-warning-subtle text-warning-emphasis fw-bold rounded-pill px-3 py-1">Còn ${qty} SP</span>`
                : `<span class="badge bg-danger-subtle text-danger fw-bold rounded-pill px-3 py-1">Tạm hết</span>`;
          const selectedTag = isSelected
            ? `<span class="badge bg-primary text-white rounded-pill ms-1" style="font-size:10px;">Đang xem</span>`
            : "";

          return `
            <div class="branch-stock-item" data-pick-makho="${code}" ${activeStyle}>
              <div>
                <div class="fw-bold ${qty > 0 ? "text-dark" : "text-muted"} d-flex align-items-center gap-2 flex-wrap">
                  <span class="${dotClass}">${qty > 0 ? '<span class="pulse-ring"></span>' : ""}<span class="pulse-dot"></span></span>
                  <span>${title}</span>${selectedTag}
                </div>
                <div class="branch-stock-meta ps-3">${addr}</div>
              </div>
              ${badgeHtml}
            </div>`;
        };

        branchStockList.innerHTML =
          renderBranchRow(
            "KHO_CN1",
            "Chi nhánh 1: TP. Hồ Chí Minh",
            "120 Nguyễn Thái Học, Q.1 • <b>Giao siêu tốc 2h</b>",
            hcmQty,
          ) +
          renderBranchRow(
            "KHO_CN2",
            "Chi nhánh 2: Hà Nội",
            "250 Cầu Giấy, Q. Cầu Giấy • <b>Giao siêu tốc 2h</b>",
            hnQty,
          ) +
          renderBranchRow(
            "KHO_TONG",
            "Kho Tổng Trung Tâm",
            "Tổng kho điều phối toàn quốc • Sẵn hàng chuyển kho",
            tongQty,
          );

        branchStockList.querySelectorAll("[data-pick-makho]").forEach((row) => {
          row.onclick = () => {
            const picked = row.getAttribute("data-pick-makho");
            if (!picked) return;
            localStorage.setItem("hpstore_selected_makho", picked);
            const locTextEl = document.getElementById("currentLocationText");
            if (locTextEl && branchNames[picked]) {
              locTextEl.innerText = branchNames[picked];
            }
            updateBranchAwareStockUI();
          };
        });
      }
    };

    updateBranchAwareStockUI();
    window.addEventListener("hpstore:branchChanged", updateBranchAwareStockUI);

    // Bảng thông số kỹ thuật chi tiết
    document.getElementById("spec-id").innerText = sp.masp;
    document.getElementById("spec-category").innerText = sp.tendanhmuc;
    document.getElementById("spec-vendor").innerText = sp.tenncc || "Chính Hãng";
    document.getElementById("spec-unit").innerText = sp.donvitinh || "Cái";
    renderDynamicSpecs(sp);

    // Nội dung bài viết đánh giá chi tiết
    renderFullArticle(sp);

    // Đã cài đặt nút tăng giảm số lượng theo tồn kho chi nhánh bên trong updateBranchAwareStockUI()

    // Tải Gợi ý Combo mua kèm thông minh & sản phẩm liên quan
    void initProductComboWidget(sp);
    await loadRelatedProducts(sp.madanhmuc, sp.masp);

    // Kích hoạt các nút Mua ngay & Thêm vào giỏ
    setupActionButtons();

    // Khởi tạo nút Xem thêm / Thu gọn bài viết
    setupArticleToggle();
  } catch (err) {
    console.error(err);
    alert("Có lỗi xảy ra khi tải thông tin sản phẩm!");
  }
});

// ─── 5. HIỂN THỊ THÔNG SỐ VÀ BÀI VIẾT ĐÁNH GIÁ CHUYÊN SÂU CHUẨN CELLPHONES ───
function renderDynamicSpecs(sp) {
  const tableBody = document.getElementById("specsTableBody");
  if (!tableBody) return;

  const cat = (sp.madanhmuc || "").toUpperCase();
  let extraRows = [];

  if (cat === "DM01") { // Điện thoại
    extraRows = [
      { label: "Màn hình", val: "OLED / Super Retina XDR, 120Hz ProMotion" },
      { label: "Chip xử lý", val: "CPU thế hệ mới tối ưu tiến trình 3nm" },
      { label: "Camera sau", val: "Chính 48MP/50MP + Tele 5x + Góc siêu rộng" },
      { label: "Pin & Sạc", val: "Sạc nhanh 50% trong 30 phút, hỗ trợ sạc không dây" },
      { label: "Kháng nước & bụi", val: "IP68 tiêu chuẩn quân đội" },
    ];
  } else if (cat === "DM02") { // Laptop
    extraRows = [
      { label: "Vi xử lý (CPU)", val: "Chip đa nhân hiệu năng cao thế hệ mới" },
      { label: "Bộ nhớ RAM", val: "16GB / 32GB LPDDR5 tốc độ cao" },
      { label: "Ổ cứng", val: "SSD NVMe PCIe Gen4 siêu tốc" },
      { label: "Màn hình", val: "Độ phân giải 2.8K / Liquid Retina, chuẩn màu DCI-P3" },
      { label: "Hệ điều hành", val: "Windows 11 Home bản quyền / macOS Sonoma" },
    ];
  } else if (cat === "DM05") { // Tablet
    extraRows = [
      { label: "Kích thước màn hình", val: "11 inch - 13 inch Ultra Retina" },
      { label: "Chip đồ họa", val: "Tích hợp Neural Engine xử lý AI chuyên sâu" },
      { label: "Bút cảm ứng", val: "Hỗ trợ Apple Pencil Pro / S-Pen độ trễ siêu thấp" },
      { label: "Thời lượng pin", val: "Lên đến 10 giờ lướt web hoặc xem video" },
    ];
  } else if (cat === "DM06") { // Âm thanh
    extraRows = [
      { label: "Công nghệ âm thanh", val: "Hi-Res Audio, Spatial Audio không gian 360" },
      { label: "Chống ồn chủ động", val: "ANC kép thích ứng môi trường" },
      { label: "Thời lượng pin", val: "Từ 30h - 40h (kèm hộp sạc)" },
      { label: "Kết nối", val: "Bluetooth 5.3 chuẩn codec LDAC / AAC" },
    ];
  } else if (cat === "DM04") { // Smartwatch
    extraRows = [
      { label: "Kích thước vỏ", val: "40mm - 49mm Hợp kim Titan / Nhôm hàng không" },
      { label: "Cảm biến sức khỏe", val: "Điện tâm đồ ECG, Oxy máu SpO2, đo nhịp tim liên tục" },
      { label: "Định vị", val: "GPS tần số kép chuẩn xác mọi địa hình" },
      { label: "Chống nước", val: "Chuẩn WR50 / 100M lặn biển chuyên nghiệp" },
    ];
  } else {
    extraRows = [
      { label: "Xuất xứ", val: "Chính hãng nhập khẩu ủy quyền" },
      { label: "Tương thích", val: "Mọi hệ sinh thái iOS, Android, Windows, macOS" },
      { label: "Chính sách", val: "1 đổi 1 trong 30 ngày nếu phát sinh lỗi phần cứng" },
    ];
  }

  const existingExtra = tableBody.querySelectorAll(".dynamic-spec-row");
  existingExtra.forEach(r => r.remove());

  extraRows.forEach(row => {
    const tr = document.createElement("tr");
    tr.className = "dynamic-spec-row";
    tr.innerHTML = `
      <td class="spec-label">${row.label}</td>
      <td class="spec-value">${row.val}</td>
    `;
    tableBody.appendChild(tr);
  });
}

function renderFullArticle(product) {
  const fullDescEl = document.getElementById("product-full-description");
  if (!fullDescEl) return;

  const tenSP = product.tensp || "Sản phẩm";
  const danhMuc = product.tendanhmuc || "Thiết bị công nghệ";
  const motaGoc = product.mota && product.mota !== "NULL" ? product.mota : "";

  fullDescEl.innerHTML = `
    <div class="product-article-content">
      <!-- Khối tóm tắt đặc điểm nổi bật -->
      <div class="p-3 mb-4 rounded-3 border border-danger border-opacity-25" style="background: #fff8f8;">
        <h6 class="fw-bold text-primary mb-2"><i class="fa-solid fa-sparkles me-2"></i>ĐẶC ĐIỂM NỔI BẬT CỦA ${tenSP.toUpperCase()}</h6>
        <ul class="mb-0 text-dark small ps-3" style="line-height: 1.8;">
          <li><b>Thiết kế sang trọng, độ hoàn thiện tinh xảo</b> từ vật liệu cao cấp, độ bền vượt chuẩn.</li>
          <li><b>Hiệu năng bứt phá</b> đáp ứng từ các tác vụ văn phòng, học tập đến sáng tạo nội dung và đồ họa nặng.</li>
          <li><b>Tối ưu thời lượng sử dụng</b> cùng công nghệ quản lý điện năng thông minh thế hệ mới.</li>
          <li><b>Bảo hành chính hãng 12 tháng</b>, cam kết 1 đổi 1 trong 30 ngày tại 120 chi nhánh HP STORE.</li>
        </ul>
      </div>

      <h5 class="fw-bold text-dark mb-3">1. Đánh giá chi tiết thiết kế & Cảm giác trải nghiệm</h5>
      <p class="text-secondary mb-3">
        <b>${tenSP}</b> đại diện cho ngôn ngữ thiết kế công nghệ hiện đại thuộc phân khúc <b>${danhMuc}</b>. Mỗi đường nét và góc cạnh đều được gia công tỉ mỉ bằng máy CNC độ chính xác micro-met, mang lại cảm giác cầm nắm chắc tay, sang trọng và giảm thiểu bám vân tay tối đa trong quá trình sử dụng thường ngày.
      </p>

      ${motaGoc ? `<div class="p-3 mb-3 bg-light rounded-3 border-start border-4 border-danger text-dark fw-medium">${motaGoc}</div>` : ""}

      <h5 class="fw-bold text-dark mb-3 mt-4">2. Hiệu năng dẫn đầu & Trải nghiệm đa nhiệm mượt mà</h5>
      <p class="text-secondary mb-3">
        Sở hữu cấu hình phần cứng tối tân, <b>${tenSP}</b> xử trị mượt mà các tác vụ nặng nhất từ đồ họa, render video đến gaming eSports tốc độ khung hình cao. Hệ thống tản nhiệt thông minh duy trì nhiệt độ máy mát mẻ ổn định kể cả khi chạy liên tục nhiều giờ liền.
      </p>

      <h5 class="fw-bold text-dark mb-3 mt-4">3. Màn hình & Chất lượng hiển thị đỉnh cao</h5>
      <p class="text-secondary mb-3">
        Trang bị công nghệ tấm nền cao cấp với dải màu rộng đạt 100% không gian DCI-P3, độ sáng cao giúp tái tạo hình ảnh sắc nét, chân thực ngay cả dưới ánh nắng chói gắt ngoài trời. Tần số quét cao loại bỏ hiện tượng bóng mờ, đem lại thao tác vuốt chạm mượt mà tự nhiên.
      </p>

      <h5 class="fw-bold text-dark mb-3 mt-4">4. Thời lượng pin dài lâu & Công nghệ sạc nhanh</h5>
      <p class="text-secondary mb-3">
        Viên pin dung lượng lớn kết hợp chip xử lý tiết kiệm điện năng cho phép người dùng thoải mái làm việc và giải trí suốt cả ngày dài. Công nghệ sạc nhanh hiện đại nạp đầy hơn 50% dung lượng chỉ trong 30 phút, sẵn sàng cho mọi hành trình di chuyển.
      </p>

      <h5 class="fw-bold text-dark mb-3 mt-4">5. Đặc quyền mua sắm & Hậu mãi VIP tại HP STORE</h5>
      <div class="row g-2 text-dark small mt-2">
        <div class="col-md-6">
          <div class="p-2 border rounded-2 bg-light">
            <i class="fa-solid fa-arrows-rotate text-success me-1"></i> <b>1 Đổi 1 trong 30 ngày:</b> Đổi máy mới ngay nếu có lỗi từ nhà sản xuất.
          </div>
        </div>
        <div class="col-md-6">
          <div class="p-2 border rounded-2 bg-light">
            <i class="fa-solid fa-truck-fast text-primary me-1"></i> <b>Giao siêu tốc 2 Giờ:</b> Miễn phí giao hàng nội thành toàn quốc.
          </div>
        </div>
        <div class="col-md-6">
          <div class="p-2 border rounded-2 bg-light">
            <i class="fa-solid fa-shield-halved text-danger me-1"></i> <b>Bảo hành 12 Tháng:</b> Tiếp nhận sửa chữa tại 120 trung tâm ủy quyền.
          </div>
        </div>
        <div class="col-md-6">
          <div class="p-2 border rounded-2 bg-light">
            <i class="fa-solid fa-credit-card text-warning me-1"></i> <b>Trả góp 0% Lãi suất:</b> Thủ tục xét duyệt trong 5 phút qua CCCD.
          </div>
        </div>
      </div>
    </div>
  `;
}

// ─── 6. NÚT THU GỌN / XEM THÊM NỘI DUNG ───
function setupArticleToggle() {
  const btnToggle = document.getElementById("btnToggleArticle");
  const wrapper = document.getElementById("articleCollapseWrapper");
  const overlay = document.getElementById("articleFadeOverlay");

  if (!btnToggle || !wrapper) return;

  btnToggle.addEventListener("click", () => {
    const isExpanded = wrapper.classList.toggle("expanded");
    if (isExpanded) {
      if (overlay) overlay.classList.add("d-none");
      btnToggle.innerHTML = `Thu gọn bài viết <i class="fa-solid fa-chevron-up ms-1"></i>`;
    } else {
      if (overlay) overlay.classList.remove("d-none");
      btnToggle.innerHTML = `Xem thêm nội dung <i class="fa-solid fa-chevron-down ms-1"></i>`;
      wrapper.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  });
}

// ─── 7. HÀNH ĐỘNG NÚT MUA NGAY & THÊM GIỎ HÀNG ───
function setupActionButtons() {
  const btnAddToCart = document.getElementById("btn-add-to-cart");
  const btnBuyNow = document.getElementById("btn-buy-now");

  if (btnAddToCart) {
    btnAddToCart.addEventListener("click", () => {
      if (!currentProductData || btnAddToCart.disabled) return;
      const quantityInput = document.getElementById("quantity-input");
      const selectedQty = parseInt(quantityInput?.value, 10) || 1;
      executeAddProductToCart(currentProductData, selectedQty);
    });
  }

  if (btnBuyNow) {
    btnBuyNow.addEventListener("click", () => {
      if (!currentProductData || btnBuyNow.disabled) return;
      const quantityInput = document.getElementById("quantity-input");
      const selectedQty = parseInt(quantityInput?.value, 10) || 1;
      const success = executeAddProductToCart(currentProductData, selectedQty);
      if (success === true) {
        // Ghi đúng sản phẩm cần thanh toán vào hpstore_checkout_cart để checkout.html nhận ngay
        const buyNowItem = {
          MaSP: currentProductData.masp || currentProductData.MaSP,
          TenSP: currentProductData.tensp || currentProductData.TenSP,
          GiaBan: currentProductData.giaban || currentProductData.GiaBan,
          HinhAnh: currentProductData.hinhanh || currentProductData.HinhAnh,
          SoLuong: selectedQty,
        };
        localStorage.setItem("hpstore_checkout_cart", JSON.stringify([buyNowItem]));
        localStorage.removeItem("hpstore_checkout_discount");
        setTimeout(() => {
          window.location.href = "/src/pages/checkout.html";
        }, 350);
      }
    });
  }
}

// ─── 8. LOGIC THÊM SẢN PHẨM VÀO GIỎ HÀNG ───
function getSelectedBranchStock(product) {
  const totalStock = Number(
    product.soluongton !== undefined ? product.soluongton : product.SoLuongTon || 0,
  );
  const bs = product.branchStock;
  if (!bs) {
    return { effectiveStock: totalStock, totalStock, branchName: "kho hàng" };
  }
  const selectedMakho = localStorage.getItem("hpstore_selected_makho") || "KHO_TONG";
  const branchNames = {
    KHO_TONG: "Kho Tổng Trung Tâm",
    KHO_CN1: "Chi nhánh 1 (TP.HCM)",
    KHO_CN2: "Chi nhánh 2 (Hà Nội)",
  };
  const branchQty =
    selectedMakho === "KHO_CN1"
      ? Number(bs.cn1_HCM ?? 0)
      : selectedMakho === "KHO_CN2"
        ? Number(bs.cn2_HaNoi ?? 0)
        : Number(bs.khoTong ?? totalStock);
  return {
    effectiveStock: branchQty,
    totalStock,
    branchName: branchNames[selectedMakho] || "chi nhánh đang chọn",
  };
}

function executeAddProductToCart(product, quantityToBuy) {
  const { effectiveStock: stock, totalStock, branchName } = getSelectedBranchStock(product);
  const maSP = product.masp || product.MaSP;
  const tenSP = product.tensp || product.TenSP;
  const giaBan = product.giaban || product.GiaBan;
  const hinhAnh = product.hinhanh || product.HinhAnh;

  if (stock <= 0) {
    Swal.fire(
      "Tạm hết hàng tại chi nhánh này",
      totalStock > 0
        ? `Sản phẩm hiện đã hết tại ${branchName} (nhưng vẫn còn ${totalStock} SP ở chi nhánh khác). Vui lòng chọn chi nhánh còn hàng để đặt mua!`
        : "Sản phẩm này hiện tại đã hết hàng trên toàn hệ thống!",
      "warning",
    );
    return false;
  }

  const userData = JSON.parse(localStorage.getItem("hpstore_user"));
  if (!userData || !userData.token) {
    Swal.fire({
      title: "Yêu cầu đăng nhập",
      text: "Bạn cần đăng nhập tài khoản thành viên để thêm sản phẩm vào giỏ hàng.",
      icon: "warning",
      confirmButtonText: "Đăng nhập ngay",
      confirmButtonColor: "#2563eb",
    }).then((result) => {
      if (result.isConfirmed) window.location.href = "/src/pages/login.html";
    });
    return false;
  }

  const currentUserId = userData.MaND || userData.id;
  const userCartKey = `hpstore_cart_${currentUserId}`;
  let userCart = JSON.parse(localStorage.getItem(userCartKey)) || [];
  const existIndex = userCart.findIndex((item) => item.MaSP === maSP);

  if (existIndex > -1) {
    const currentInCart = userCart[existIndex].SoLuong;
    const newQty = currentInCart + quantityToBuy;

    if (newQty > stock) {
      const maxCanAdd = stock - currentInCart;
      if (maxCanAdd <= 0) {
        Swal.fire(
          "Giới hạn kho hàng",
          `Bạn đã thêm tối đa số lượng cho phép của sản phẩm này vào giỏ hàng (${stock} sản phẩm).`,
          "warning"
        );
      } else {
        Swal.fire(
          "Vượt quá số lượng",
          `Sản phẩm này đã có ${currentInCart} cái trong giỏ. Kho chỉ còn tồn ${stock} cái, bạn chỉ có thể thêm tối đa ${maxCanAdd} cái nữa thôi!`,
          "error"
        );
      }
      return false;
    }
    userCart[existIndex].SoLuong = newQty;
  } else {
    if (quantityToBuy > stock) {
      Swal.fire("Vượt quá số lượng", `Trong kho chỉ còn tối đa ${stock} sản phẩm.`, "error");
      return false;
    }

    userCart.push({
      MaSP: maSP,
      TenSP: tenSP,
      GiaBan: giaBan,
      HinhAnh: hinhAnh,
      SoLuong: quantityToBuy,
    });
  }

  localStorage.setItem(userCartKey, JSON.stringify(userCart));
  syncAddCartItem(maSP, quantityToBuy);

  Swal.fire({
    title: "Đã thêm vào giỏ hàng!",
    text: `Đã thêm ${quantityToBuy} x ${tenSP} vào giỏ hàng.`,
    icon: "success",
    toast: true,
    position: "top-end",
    showConfirmButton: false,
    timer: 2000,
    timerProgressBar: true,
  });

  const badge = document.getElementById("cart-count");
  if (badge) {
    badge.innerText = userCart.reduce((sum, item) => sum + item.SoLuong, 0);
  }

  return true;
}

window.quickAddToCart = function (productStr) {
  try {
    const product = JSON.parse(decodeURIComponent(productStr));
    executeAddProductToCart(product, 1);
  } catch (e) {
    console.error("Lỗi parse dữ liệu sản phẩm liên quan:", e);
  }
};

function setupQuantityEvents(maxStock) {
  const input = document.getElementById("quantity-input");
  const btnDecrease = document.getElementById("btn-decrease");
  const btnIncrease = document.getElementById("btn-increase");

  if (!input) return;

  if (maxStock <= 0) {
    if (btnDecrease) btnDecrease.onclick = null;
    if (btnIncrease) btnIncrease.onclick = null;
    return;
  }

  btnDecrease.onclick = () => {
    let val = parseInt(input.value) || 1;
    if (val > 1) input.value = val - 1;
  };

  btnIncrease.onclick = () => {
    let val = parseInt(input.value) || 1;
    if (val < maxStock) {
      input.value = val + 1;
    } else {
      Swal.fire("Thông báo", `Sản phẩm này hiện chỉ còn tối đa ${maxStock} cái trong kho.`, "info");
    }
  };

  input.onchange = () => {
    let val = parseInt(input.value);
    if (isNaN(val) || val < 1) input.value = 1;
    if (val > maxStock) {
      input.value = maxStock;
      Swal.fire("Thông báo", `Sản phẩm này hiện chỉ còn tối đa ${maxStock} cái trong kho.`, "info");
    }
  };
}

async function loadRelatedProducts(categoryId, currentProductId) {
  try {
    const response = await fetch(
      `${BASE_URL}/productsClient/${currentProductId}/related?categoryId=${categoryId}`
    );
    if (!response.ok) return;

    const relatedProducts = await response.json();
    const container = document.getElementById("related-products-container");
    if (!container) return;
    container.innerHTML = "";

    if (relatedProducts.length === 0) {
      container.innerHTML = `<div class="col-12 text-muted text-center py-4">Không tìm thấy sản phẩm tương tự nào khác trong danh mục này.</div>`;
      return;
    }

    relatedProducts.forEach((sp) => {
      const imgUrl = getProductImageUrl(sp.hinhanh);
      const targetObjectString = encodeURIComponent(JSON.stringify(sp));

      let actionButtonHtml = "";
      if (sp.soluongton > 0) {
        actionButtonHtml = `
          <button class="btn btn-outline-danger w-100 rounded-pill btn-sm py-2 fw-semibold" onclick="window.quickAddToCart('${targetObjectString}')">
              <i class="fa fa-shopping-cart me-1"></i>Thêm vào giỏ
          </button>`;
      } else {
        actionButtonHtml = `
          <button class="btn btn-secondary w-100 rounded-pill btn-sm py-2 disabled" disabled>
              <i class="fa fa-ban me-1"></i>Hết hàng
          </button>`;
      }

      const itemHtml = `
        <div class="col">
          <div class="card h-100 border-0 shadow-sm" style="border-radius: 14px; overflow: hidden; transition: transform 0.2s;">
            <a href="product-detail.html?id=${sp.masp}" class="text-decoration-none">
              <div class="text-center p-3" style="background: #ffffff; height: 160px; display: flex; align-items: center; justify-content: center;">
                <img src="${imgUrl}" class="card-img-top p-2" alt="${sp.tensp || "Sản phẩm"}" style="max-height: 100%; object-fit: contain;" onerror="this.onerror=null; this.src='${DEFAULT_IMAGE}';">
              </div>
            </a>
            <div class="card-body d-flex flex-column justify-content-between p-3">
              <div>
                <small class="text-primary fw-bold d-block mb-1" style="font-size: 0.75rem;">${sp.tendanhmuc || "Công nghệ"}</small>
                <a href="product-detail.html?id=${sp.masp}" class="text-decoration-none text-dark">
                  <h6 class="card-title text-truncate fw-bold mb-1" style="font-size: 0.9rem;">${sp.tensp}</h6>
                </a>
              </div>
              <div class="mt-2">
                <h5 class="text-primary fw-bolder mb-2" style="font-size: 1rem;">${new Intl.NumberFormat("vi-VN").format(sp.giaban)}đ</h5>
                ${actionButtonHtml}
              </div>
            </div>
          </div>
        </div>
      `;
      container.insertAdjacentHTML("beforeend", itemHtml);
    });
  } catch (error) {
    console.error("Không thể tải khối sản phẩm liên quan:", error);
  }
}


// ─── THIẾT LẬP THANH TÁC VỤ DÍNH ĐÁY CHO MOBILE (STICKY ACTION BAR) ───
function setupStickyMobileBar() {
  const stickyBar = document.getElementById("stickyMobileBar");
  const mainBuyBtn = document.getElementById("btn-buy-now");
  const btnStickyCart = document.getElementById("btnStickyCart");
  const btnStickyBuy = document.getElementById("btnStickyBuy");

  if (!stickyBar || !mainBuyBtn) return;

  // Tránh đăng ký nhiều lần khi hàm được gọi lại
  if (stickyBar.dataset.initialized === "true") return;
  stickyBar.dataset.initialized = "true";

  if (btnStickyCart) {
    btnStickyCart.addEventListener("click", () => {
      const mainAddToCartBtn = document.getElementById("btn-add-to-cart");
      if (mainAddToCartBtn && !mainAddToCartBtn.disabled) {
        mainAddToCartBtn.click();
      }
    });
  }

  if (btnStickyBuy) {
    btnStickyBuy.addEventListener("click", () => {
      if (mainBuyBtn && !mainBuyBtn.disabled) {
        mainBuyBtn.click();
      }
    });
  }

  // Tối ưu hiệu năng scroll bằng requestAnimationFrame
  let ticking = false;
  const checkStickyVisibility = () => {
    if (window.innerWidth >= 768) {
      stickyBar.classList.remove("visible");
      return;
    }
    const rect = mainBuyBtn.getBoundingClientRect();
    // Khi cuộn vượt qua nút Mua hàng chính (mép dưới của nút trượt lên trên mép hiển thị)
    if (rect.bottom < 60) {
      stickyBar.classList.add("visible");
    } else {
      stickyBar.classList.remove("visible");
    }
  };

  window.addEventListener(
    "scroll",
    () => {
      if (!ticking) {
        window.requestAnimationFrame(() => {
          checkStickyVisibility();
          ticking = false;
        });
        ticking = true;
      }
    },
    { passive: true }
  );

  window.addEventListener("resize", checkStickyVisibility, { passive: true });

  // Kiểm tra ngay sau khi khởi tạo
  checkStickyVisibility();
}

// =========================================================================
// ĐÁNH GIÁ & BÌNH LUẬN SẢN PHẨM (CÁCH A: VERIFIED PURCHASE + ADMIN REPLY)
// =========================================================================
(function initProductReviewsModule() {
  const STAR_LABELS = {
    1: "Rất tệ",
    2: "Không hài lòng",
    3: "Bình thường",
    4: "Hài lòng",
    5: "Tuyệt vời",
  };

  let activeFilter = "all";
  let currentProductId = null;
  let cachedReviews = [];
  let paintStarPicker = () => {};
  let isEditingReview = false;

  const esc = (str = "") =>
    String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const getCurrentAuthUser = () => {
    try {
      const raw =
        localStorage.getItem("hpstore_user") || localStorage.getItem("user");
      const parsed = raw ? JSON.parse(raw) : null;
      const token = parsed?.token || localStorage.getItem("token");
      const id = parsed?.id || parsed?.maND || parsed?.mand || parsed?.MaND;
      if (!parsed || !token || !id) return null;
      return {
        id: String(id),
        role: String(parsed.role || parsed.mavaitro || "").toUpperCase(),
        token,
      };
    } catch {
      return null;
    }
  };

  const renderStarsHtml = (rating = 0) => {
    const r = Math.round(Number(rating) || 0);
    let html = "";
    for (let i = 1; i <= 5; i++) {
      html += i <= r
        ? '<i class="fa-solid fa-star text-warning"></i>'
        : '<i class="fa-regular fa-star text-warning"></i>';
    }
    return html;
  };

  const renderStats = (stats) => {
    const avgEl = document.getElementById("reviewAvgScore");
    const starsEl = document.getElementById("reviewAvgStars");
    const countEl = document.getElementById("reviewTotalCount");
    const barsEl = document.getElementById("reviewStarBars");

    const total = Number(stats?.total || 0);
    const avg = Number(stats?.avg_rating || 0);

    if (avgEl) avgEl.textContent = `${avg.toFixed(1)}/5`;
    if (starsEl) starsEl.innerHTML = renderStarsHtml(avg);
    if (countEl) {
      countEl.textContent =
        total > 0
          ? `${total} đánh giá (${stats.verified_count || 0} đã mua hàng)`
          : "Chưa có đánh giá nào — hãy là người đầu tiên!";
    }

    if (barsEl) {
      barsEl.innerHTML = [5, 4, 3, 2, 1]
        .map((star) => {
          const cnt = Number(stats?.[`star_${star}`] || 0);
          const pct = total > 0 ? Math.round((cnt / total) * 100) : 0;
          return `
            <div class="d-flex align-items-center gap-2 mb-1 small">
              <span class="fw-semibold text-nowrap" style="width: 36px;">${star} <i class="fa-solid fa-star text-warning"></i></span>
              <div class="progress flex-grow-1" style="height: 8px; background: #e2e8f0;">
                <div class="progress-bar bg-warning" role="progressbar" style="width: ${pct}%;"></div>
              </div>
              <span class="text-muted text-end" style="width: 64px;">${cnt} (${pct}%)</span>
            </div>
          `;
        })
        .join("");
    }
  };

  const renderReviewsList = (reviews = []) => {
    const listEl = document.getElementById("reviewListContainer");
    if (!listEl) return;

    if (!reviews || reviews.length === 0) {
      listEl.innerHTML = `
        <div class="text-center py-4 text-muted small border rounded-3 bg-light">
          <i class="fa-regular fa-comment-dots fs-3 d-block mb-2 opacity-50"></i>
          Chưa có đánh giá nào phù hợp với bộ lọc này.
        </div>
      `;
      return;
    }

    const user = getCurrentAuthUser();
    const isStaff =
      user && ["ADMIN", "MANAGER", "STAFF", "EMPLOYEE"].includes(user.role);

    listEl.innerHTML = reviews
      .map((rv) => {
        const displayName = esc(rv.tennguoidung || "Thành viên HP STORE");
        const initial = displayName.trim().slice(0, 1).toUpperCase() || "H";
        const createdAt = rv.ngaytao
          ? new Date(rv.ngaytao).toLocaleString("vi-VN")
          : "";
        const isOwner = user && String(rv.mand) === String(user.id);
        const canDelete = isOwner || isStaff;

        const verifiedBadge = rv.damuahang
          ? '<span class="badge bg-success-subtle text-success border border-success-subtle ms-1" style="font-size: 11px;"><i class="fa-solid fa-circle-check me-1"></i>Đã mua tại HP STORE</span>'
          : "";

        const replyHtml = rv.phanhoi_admin
          ? `
            <div class="mt-2 p-2 px-3 rounded-3 bg-primary-subtle bg-opacity-25 border border-primary-subtle small">
              <div class="d-flex align-items-center justify-content-between mb-1">
                <div>
                  <span class="badge bg-primary me-1">HP STORE</span>
                  <strong class="text-dark">${esc(rv.ten_admin || "Quản trị viên")}</strong>
                </div>
                <span class="text-muted" style="font-size: 11px;">${rv.ngayphanhoi ? new Date(rv.ngayphanhoi).toLocaleString("vi-VN") : ""}</span>
              </div>
              <div class="text-dark">${esc(rv.phanhoi_admin)}</div>
            </div>
          `
          : "";

        return `
          <div class="p-3 rounded-3 border bg-white">
            <div class="d-flex justify-content-between align-items-start gap-2">
              <div class="d-flex align-items-center gap-2">
                <div class="rounded-circle bg-danger text-white fw-bold d-flex align-items-center justify-content-center flex-shrink-0" style="width: 36px; height: 36px; font-size: 14px;">
                  ${initial}
                </div>
                <div>
                  <div class="fw-bold text-dark small d-flex flex-wrap align-items-center gap-1">
                    <span>${displayName}</span>
                    ${verifiedBadge}
                  </div>
                  <div class="d-flex align-items-center gap-2 mt-1">
                    <span class="small">${renderStarsHtml(rv.sosao)}</span>
                    <span class="text-muted" style="font-size: 11px;">${createdAt}</span>
                  </div>
                </div>
              </div>

              <div class="d-flex gap-1 flex-shrink-0">
                ${
                  isOwner
                    ? `<button type="button" class="btn btn-sm btn-outline-secondary py-0 px-2 btn-edit-review" data-review-id="${rv.madanhgia}" style="font-size: 12px;" title="Chỉnh sửa đánh giá của bạn">
                        <i class="fa-regular fa-pen-to-square me-1"></i>Sửa
                      </button>`
                    : ""
                }
                ${
                  isStaff
                    ? `<button type="button" class="btn btn-sm btn-outline-primary py-0 px-2 btn-reply-review" data-review-id="${rv.madanhgia}" style="font-size: 12px;">
                        <i class="fa-solid fa-reply me-1"></i>${rv.phanhoi_admin ? "Sửa phản hồi" : "Phản hồi"}
                      </button>`
                    : ""
                }
                ${
                  canDelete
                    ? `<button type="button" class="btn btn-sm btn-outline-danger py-0 px-2 btn-delete-review" data-review-id="${rv.madanhgia}" style="font-size: 12px;" title="Xóa đánh giá">
                        <i class="fa-regular fa-trash-can"></i>
                      </button>`
                    : ""
                }
              </div>
            </div>

            <p class="text-dark small mb-0 mt-2" style="white-space: pre-line; line-height: 1.55;">${esc(rv.noidung)}</p>
            ${replyHtml}
          </div>
        `;
      })
      .join("");
  };

  const fetchReviews = async () => {
    if (!currentProductId) return;
    try {
      const params = new URLSearchParams();
      if (activeFilter === "verified") {
        params.append("verified", "true");
      } else if (["1", "2", "3", "4", "5"].includes(activeFilter)) {
        params.append("star", activeFilter);
      }

      const url = `${BASE_URL}/reviews/${encodeURIComponent(currentProductId)}${
        params.toString() ? `?${params.toString()}` : ""
      }`;
      const res = await axios.get(url);
      if (res.data?.success) {
        cachedReviews = Array.isArray(res.data.reviews) ? res.data.reviews : [];
        renderStats(res.data.stats);
        renderReviewsList(cachedReviews);
      }
    } catch (err) {
      console.error("Lỗi tải đánh giá:", err);
    }
  };

  const setupStarPicker = () => {
    const picker = document.getElementById("reviewStarPicker");
    const input = document.getElementById("reviewStarValue");
    const label = document.getElementById("reviewStarLabel");
    if (!picker || !input) return;

    paintStarPicker = (val) => {
      input.value = String(val);
      picker.querySelectorAll("i[data-star]").forEach((icon) => {
        const s = Number(icon.getAttribute("data-star"));
        icon.classList.toggle("fa-solid", s <= val);
        icon.classList.toggle("fa-regular", s > val);
      });
      if (label) label.textContent = STAR_LABELS[val] || "";
    };

    picker.addEventListener("click", (e) => {
      const starEl = e.target.closest("i[data-star]");
      if (!starEl) return;
      const val = Number(starEl.getAttribute("data-star"));
      paintStarPicker(val);
    });

    paintStarPicker(5);
  };

  document.addEventListener("DOMContentLoaded", () => {
    const urlParams = new URLSearchParams(window.location.search);
    currentProductId = urlParams.get("id");
    if (!currentProductId || !document.getElementById("product-reviews-section")) {
      return;
    }

    const user = getCurrentAuthUser();
    const form = document.getElementById("reviewForm");
    const loginPrompt = document.getElementById("reviewLoginPrompt");

    if (user) {
      form?.classList.remove("d-none");
      loginPrompt?.classList.add("d-none");
    } else {
      form?.classList.add("d-none");
      loginPrompt?.classList.remove("d-none");
    }

    setupStarPicker();
    fetchReviews();
    loadAiReviewSummary();

    async function loadAiReviewSummary() {
      const box = document.getElementById("aiReviewSummaryBox");
      if (!box || !currentProductId) return;
      try {
        const res = await axios.get(
          `${BASE_URL}/ai/review-summary/${encodeURIComponent(currentProductId)}`,
        );
        if (!res.data?.success || !res.data?.hasReviews || !res.data?.data) {
          box.classList.add("d-none");
          return;
        }
        const d = res.data.data;
        const escText = (v) =>
          String(v ?? "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");
        const prosHtml = (d.pros || [])
          .map(
            (p) =>
              `<span class="badge rounded-pill bg-success-subtle text-success border border-success-subtle px-2 py-1"><i class="fa-solid fa-thumbs-up me-1"></i>${escText(p)}</span>`,
          )
          .join(" ");
        const consHtml = (d.cons || [])
          .map(
            (c) =>
              `<span class="badge rounded-pill bg-warning-subtle text-warning-emphasis border border-warning-subtle px-2 py-1"><i class="fa-solid fa-circle-exclamation me-1"></i>${escText(c)}</span>`,
          )
          .join(" ");

        box.innerHTML = `
          <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-2">
            <div class="fw-bold text-primary d-flex align-items-center gap-2" style="font-size: 0.92rem;">
              <i class="fa-solid fa-wand-magic-sparkles"></i>
              <span>AI tóm tắt từ ${Number(d.totalReviews || 0)} đánh giá thực tế</span>
            </div>
            <span class="badge rounded-pill bg-primary text-white px-3 py-1" style="font-size: 0.78rem;">
              ${Number(d.satisfactionPct || 0)}% khách hài lòng
            </span>
          </div>
          <p class="mb-2 text-dark small" style="line-height: 1.55;">${escText(d.summary || "")}</p>
          ${prosHtml || consHtml ? `<div class="d-flex flex-wrap gap-1">${prosHtml} ${consHtml}</div>` : ""}
        `;
        box.classList.remove("d-none");
      } catch {
        box.classList.add("d-none");
      }
    }

    // Lọc đánh giá
    const filterBar = document.getElementById("reviewFilterBar");
    if (filterBar) {
      filterBar.addEventListener("click", (e) => {
        const btn = e.target.closest(".review-filter-btn");
        if (!btn) return;
        activeFilter = btn.getAttribute("data-filter") || "all";
        filterBar.querySelectorAll(".review-filter-btn").forEach((b) => {
          const isMatch = b === btn;
          b.classList.toggle("active", isMatch);
          b.classList.toggle("btn-danger", isMatch);
          b.classList.toggle("fw-semibold", isMatch);
          b.classList.toggle("btn-outline-secondary", !isMatch);
        });
        fetchReviews();
      });
    }

    // Gửi đánh giá mới / cập nhật đánh giá của bản thân
    if (form) {
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const soSao = parseInt(
          document.getElementById("reviewStarValue")?.value || "5",
          10,
        );
        const noiDung = (
          document.getElementById("reviewContent")?.value || ""
        ).trim();

        if (noiDung.length < 3) {
          toastError("Nội dung quá ngắn", "Vui lòng nhập ít nhất 3 ký tự!");
          return;
        }

        const btn = document.getElementById("btnSubmitReview");
        const oldHtml = btn?.innerHTML;
        if (btn) {
          btn.disabled = true;
          btn.innerHTML =
            '<span class="spinner-border spinner-border-sm me-1"></span>Đang gửi...';
        }

        try {
          const res = await axios.post(
            `${BASE_URL}/reviews/${encodeURIComponent(currentProductId)}`,
            { soSao, noiDung },
          );
          if (res.data?.success) {
            const wasEditing = isEditingReview;
            isEditingReview = false;
            document.getElementById("reviewContent").value = "";
            paintStarPicker(5);
            toastSuccess(
              wasEditing ? "Đã cập nhật đánh giá!" : "Đã gửi đánh giá!",
              wasEditing
                ? "Đánh giá của bạn đã được cập nhật thành công."
                : res.data.message,
            );
            await fetchReviews();
          }
        } catch (err) {
          toastError(
            "Không thể gửi đánh giá",
            err.response?.data?.message || "Vui lòng thử lại sau!",
          );
        } finally {
          if (btn) {
            btn.disabled = false;
            btn.innerHTML = isEditingReview
              ? '<i class="fa-solid fa-check me-1"></i>Cập nhật đánh giá'
              : '<i class="fa-solid fa-paper-plane me-1"></i>Gửi đánh giá';
          }
        }
      });
    }

    // Event delegation cho nút Sửa (Chính chủ), Phản hồi (Admin) & Xóa đánh giá
    const listEl = document.getElementById("reviewListContainer");
    if (listEl) {
      listEl.addEventListener("click", async (e) => {
        const editBtn = e.target.closest(".btn-edit-review");
        if (editBtn) {
          const reviewId = editBtn.getAttribute("data-review-id");
          const targetReview = cachedReviews.find(
            (r) => String(r.madanhgia) === String(reviewId),
          );
          if (!targetReview) return;

          isEditingReview = true;
          paintStarPicker(Number(targetReview.sosao) || 5);
          const contentEl = document.getElementById("reviewContent");
          if (contentEl) {
            contentEl.value = targetReview.noidung || "";
            contentEl.focus();
          }
          const submitBtn = document.getElementById("btnSubmitReview");
          if (submitBtn) {
            submitBtn.innerHTML =
              '<i class="fa-solid fa-check me-1"></i>Cập nhật đánh giá';
          }
          document
            .getElementById("reviewFormWrapper")
            ?.scrollIntoView({ behavior: "smooth", block: "center" });
          return;
        }

        const replyBtn = e.target.closest(".btn-reply-review");
        if (replyBtn) {
          const reviewId = replyBtn.getAttribute("data-review-id");
          const result = await Swal.fire({
            title: "Phản hồi khách hàng",
            input: "textarea",
            inputPlaceholder: "Nhập nội dung phản hồi từ HP STORE...",
            showCancelButton: true,
            confirmButtonText: "Gửi phản hồi",
            cancelButtonText: "Hủy",
            confirmButtonColor: "#2563eb",
            inputValidator: (v) =>
              !v || v.trim().length < 2
                ? "Vui lòng nhập nội dung phản hồi!"
                : null,
          });
          if (result.isConfirmed) {
            try {
              const res = await axios.put(
                `${BASE_URL}/reviews/${reviewId}/reply`,
                { phanHoi: result.value.trim() },
              );
              toastSuccess("Đã phản hồi!", res.data?.message || "");
              await fetchReviews();
            } catch (err) {
              toastError(
                "Lỗi phản hồi",
                err.response?.data?.message || "Không thể gửi phản hồi!",
              );
            }
          }
          return;
        }

        const delBtn = e.target.closest(".btn-delete-review");
        if (delBtn) {
          const reviewId = delBtn.getAttribute("data-review-id");
          const confirm = await Swal.fire({
            title: "Xóa đánh giá này?",
            text: "Hành động này không thể hoàn tác.",
            icon: "warning",
            showCancelButton: true,
            confirmButtonColor: "#dc3545",
            confirmButtonText: "Xóa ngay",
            cancelButtonText: "Hủy",
          });
          if (confirm.isConfirmed) {
            try {
              await axios.delete(`${BASE_URL}/reviews/${reviewId}`);
              toastInfo("Đã xóa đánh giá");
              await fetchReviews();
            } catch (err) {
              toastError(
                "Không thể xóa",
                err.response?.data?.message || "Lỗi khi xóa đánh giá!",
              );
            }
          }
        }
      });
    }
  });
})();
