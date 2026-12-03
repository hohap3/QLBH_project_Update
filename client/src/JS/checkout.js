import axios from "axios"; // Đồng bộ sử dụng axios giống cart.js nếu cần, hoặc dùng fetch chuẩn hóa
import Swal from "sweetalert2";
import { BASE_URL } from "/src/JS/common/header";

const DEFAULT_IMAGE = "/img/default.jpg";
let baseTotalMoney = 0; // Tổng tiền sản phẩm gốc
let voucherDiscountAmount = 0; // Số tiền được giảm từ đổi điểm

// Thông tin ngân hàng được nạp động từ biến môi trường Backend (không ghi cứng STK lên GitHub)
let BANK_CONFIG = {
  bankId: "mbbank",
  accountNo: "",
  accountName: "HP STORE",
  sepayConfigured: false,
};

async function loadBankConfigFromServer() {
  try {
    const res = await axios.get(`${BASE_URL}/payment/bank-config`, {
      timeout: 8000,
    });
    if (res.data?.success && res.data?.data) {
      BANK_CONFIG = { ...BANK_CONFIG, ...res.data.data };
    }
  } catch (err) {
    console.warn("Không tải được cấu hình ngân hàng từ server:", err?.message);
  }
}

document.addEventListener("DOMContentLoaded", async () => {
  // 🟢 ĐÃ CẬP NHẬT: Đảm bảo dropdown địa chính được nạp danh sách Tỉnh trước khi fill dữ liệu người dùng
  await Promise.all([initLocationDropdowns(), loadBankConfigFromServer()]);
  autofillUserInfo();
  renderCheckoutSummary();

  const shippingOptions = document.querySelectorAll(
    'input[name="shippingMethod"]',
  );
  shippingOptions.forEach((option) => {
    option.addEventListener("change", updateFinalTotalDisplay);
  });

  const checkoutForm = document.getElementById("checkout-form");
  if (checkoutForm) {
    checkoutForm.addEventListener("submit", handleCheckoutSubmit);
  }
});

function getCartKey() {
  const userData = JSON.parse(localStorage.getItem("hpstore_user"));
  if (
    userData &&
    (userData.maND || userData.id || userData.MaND || userData.mand)
  ) {
    return `hpstore_cart_${userData.maND || userData.id || userData.MaND || userData.mand}`;
  }
  return "hpstore_cart_guest";
}

// 🟢 HÀM LẤY KEY CỦA CÁC MÓN ĐƯỢC TÍCH CHỌN SANG ĐỂ ĐỒNG BỘ
function getCheckedItemsKey() {
  return getCartKey() + "_checked_items";
}

// 🟢 ĐỐI CHIẾU hpstore_checkout_cart VỚI GIỎ HÀNG THẬT (tránh hiện sản phẩm đã bị xóa khi dán link trực tiếp)
function getSyncedCheckoutCart() {
  try {
    const rawCheckout = JSON.parse(
      localStorage.getItem("hpstore_checkout_cart") || "[]",
    );
    const fullCart = JSON.parse(localStorage.getItem(getCartKey()) || "[]");

    if (!Array.isArray(rawCheckout) || rawCheckout.length === 0 || !Array.isArray(fullCart) || fullCart.length === 0) {
      localStorage.removeItem("hpstore_checkout_cart");
      localStorage.removeItem("hpstore_checkout_discount");
      return [];
    }

    const fullCartMap = new Map(
      fullCart.map((item) => [String(item.MaSP || item.masp), item]),
    );

    const synced = rawCheckout
      .filter((item) => fullCartMap.has(String(item.MaSP || item.masp)))
      .map((item) => ({ ...fullCartMap.get(String(item.MaSP || item.masp)) }));

    if (synced.length === 0) {
      localStorage.removeItem("hpstore_checkout_cart");
      localStorage.removeItem("hpstore_checkout_discount");
    } else {
      localStorage.setItem("hpstore_checkout_cart", JSON.stringify(synced));
    }

    return synced;
  } catch {
    localStorage.removeItem("hpstore_checkout_cart");
    localStorage.removeItem("hpstore_checkout_discount");
    return [];
  }
}

function getProductImageUrl(hinhanh) {
  if (
    !hinhanh ||
    hinhanh === "NULL" ||
    hinhanh === "null" ||
    hinhanh === "undefined" ||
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

// 🟢 ĐÃ CẬP NHẬT: Tự động điền thông tin và bóc tách chuỗi địa chỉ 4 cấp an toàn chống null
async function autofillUserInfo() {
  const userData = JSON.parse(localStorage.getItem("hpstore_user"));
  const maND =
    userData?.maND || userData?.id || userData?.MaND || userData?.mand;

  if (!maND) {
    resetPlaceholdersToGuest();
    return;
  }

  try {
    const res = await fetch(`${BASE_URL}/user/profile?id=${maND}`);
    const result = await res.json();

    const user = result.data || result;

    if (user) {
      if (user.hoten || user.HoTen) {
        document.getElementById("checkout-fullname").value =
          user.hoten || user.HoTen;
      }
      if (user.sdt || user.SDT) {
        document.getElementById("checkout-phone").value = user.sdt || user.SDT;
      }

      // 🟢 XỬ LÝ ĐỔ DỮ LIỆU ĐỊA CHỈ LÊN DROPDOWN 3 CẤP
      const rawAddress = user.diachi || user.DiaChi;
      if (
        rawAddress &&
        rawAddress.trim() !== "" &&
        rawAddress !== "null" &&
        rawAddress !== "undefined"
      ) {
        const parts = rawAddress.split(",").map((p) => p.trim());

        // Nếu chuỗi chuẩn cấu trúc: [Số nhà], [Phường/Xã], [Quận/Huyện], [Tỉnh/Thành]
        if (parts.length >= 4) {
          const provinceText = parts.pop();
          const districtText = parts.pop();
          const wardText = parts.pop();
          const streetText = parts.join(", "); // Phần còn lại là số nhà, tên đường

          document.getElementById("checkout-street").value = streetText;

          // Khớp chọn Tỉnh/Thành -> await load Huyện -> await load Xã (không dùng setTimeout cứng)
          const provinceSel = document.getElementById("checkout-province");
          const districtSel = document.getElementById("checkout-district");
          const wardSel = document.getElementById("checkout-ward");

          for (let i = 0; i < provinceSel.options.length; i++) {
            if (provinceSel.options[i].text === provinceText) {
              provinceSel.selectedIndex = i;
              await loadDistrictsByProvince(provinceSel.value);
              break;
            }
          }

          if (districtSel && !districtSel.disabled) {
            for (let i = 0; i < districtSel.options.length; i++) {
              if (districtSel.options[i].text === districtText) {
                districtSel.selectedIndex = i;
                await loadWardsByDistrict(districtSel.value);
                break;
              }
            }
          }

          if (wardSel && !wardSel.disabled) {
            for (let i = 0; i < wardSel.options.length; i++) {
              if (wardSel.options[i].text === wardText) {
                wardSel.selectedIndex = i;
                break;
              }
            }
          }
        } else {
          // Fallback nếu địa chỉ cũ lưu tự do thì đẩy hết vào ô số nhà
          document.getElementById("checkout-street").value = rawAddress;
        }
      } else {
        // Địa chỉ là null/rỗng: Reset sạch các ô để khách tự chọn mới
        document.getElementById("checkout-street").value = "";
        document.getElementById("checkout-province").selectedIndex = 0;
        document.getElementById("checkout-district").innerHTML =
          '<option value="">-- Chọn Quận/Huyện --</option>';
        document.getElementById("checkout-ward").innerHTML =
          '<option value="">-- Chọn Phường/Xã --</option>';
        document.getElementById("checkout-district").disabled = true;
        document.getElementById("checkout-ward").disabled = true;
      }

      if (user.diemtichluy !== undefined) {
        localStorage.setItem("hpstore_user_points", user.diemtichluy);
      }
    } else {
      resetPlaceholdersToGuest();
    }
  } catch (error) {
    console.error("Không thể kết nối API lấy thông tin tài khoản:", error);
    resetPlaceholdersToGuest();
  }
}

async function loadDistrictsByProvince(provinceCode) {
  const districtSel = document.getElementById("checkout-district");
  const wardSel = document.getElementById("checkout-ward");
  if (!districtSel || !wardSel) return;

  districtSel.innerHTML = '<option value="">-- Chọn Quận/Huyện --</option>';
  wardSel.innerHTML = '<option value="">-- Chọn Phường/Xã --</option>';
  districtSel.disabled = true;
  wardSel.disabled = true;

  if (!provinceCode) return;

  try {
    const dRes = await axios.get(
      `https://provinces.open-api.vn/api/p/${provinceCode}?depth=2`,
    );
    (dRes.data?.districts || []).forEach((d) => {
      districtSel.options[districtSel.options.length] = new Option(
        d.name,
        d.code,
      );
    });
    districtSel.disabled = false;
  } catch (err) {
    console.error("Không thể tải danh sách Quận/Huyện:", err);
  }
}

async function loadWardsByDistrict(districtCode) {
  const wardSel = document.getElementById("checkout-ward");
  if (!wardSel) return;

  wardSel.innerHTML = '<option value="">-- Chọn Phường/Xã --</option>';
  wardSel.disabled = true;

  if (!districtCode) return;

  try {
    const wRes = await axios.get(
      `https://provinces.open-api.vn/api/d/${districtCode}?depth=2`,
    );
    (wRes.data?.wards || []).forEach((w) => {
      wardSel.options[wardSel.options.length] = new Option(w.name, w.code);
    });
    wardSel.disabled = false;
  } catch (err) {
    console.error("Không thể tải danh sách Phường/Xã:", err);
  }
}

// 🟢 HÀM KHỞI TẠO ĐỊA CHỈ 3 CẤP TỪ API PUBLIC
async function initLocationDropdowns() {
  const provinceSel = document.getElementById("checkout-province");
  const districtSel = document.getElementById("checkout-district");

  if (!provinceSel) return;

  try {
    provinceSel.innerHTML =
      '<option value="">-- Chọn Tỉnh/Thành phố --</option>';

    const res = await axios.get("https://provinces.open-api.vn/api/p/");
    res.data.forEach((p) => {
      provinceSel.options[provinceSel.options.length] = new Option(
        p.name,
        p.code,
      );
    });

    provinceSel.addEventListener("change", () => {
      loadDistrictsByProvince(provinceSel.value);
    });

    districtSel.addEventListener("change", () => {
      loadWardsByDistrict(districtSel.value);
    });
  } catch (error) {
    console.error("Không thể tải API địa chính:", error);
  }
}

function resetPlaceholdersToGuest() {
  const nameEl = document.getElementById("checkout-fullname");
  const phoneEl = document.getElementById("checkout-phone");
  if (nameEl) nameEl.placeholder = "Nhập họ tên người nhận...";
  if (phoneEl) phoneEl.placeholder = "Nhập số điện thoại nhận hàng...";
}

function renderCheckoutSummary() {
  const container = document.getElementById("checkout-items-list");
  if (!container) return;

  const checkoutCart = getSyncedCheckoutCart();

  if (checkoutCart.length === 0) {
    Swal.fire({
      icon: "warning",
      title: "Chưa chọn sản phẩm!",
      text: "Không tìm thấy dữ liệu mặt hàng được chọn để thanh toán. Quay lại giỏ hàng nhé!",
      confirmButtonColor: "#6366f1",
    }).then(() => {
      window.location.href = "/src/pages/cart.html";
    });
    return;
  }

  baseTotalMoney = checkoutCart.reduce((sum, item) => {
    const gia = parseFloat(item.GiaBan || item.giaban) || 0;
    const qty = parseInt(item.SoLuong || item.soluong) || 0;
    return sum + gia * qty;
  }, 0);

  container.innerHTML = checkoutCart
    .map((item) => {
      const gia = parseFloat(item.GiaBan || item.giaban) || 0;
      const qty = parseInt(item.SoLuong || item.soluong) || 0;
      const rawImg = item.hinhanh || item.hinhAnh || item.HinhAnh;
      const tenSP = item.tensp || item.TenSP || "Sản phẩm";
      const imgPath = getProductImageUrl(rawImg);

      return `
            <div class="d-flex align-items-center gap-3 mb-3">
                <img src="${imgPath}" class="product-checkout-img border" alt="${tenSP}" onerror="this.onerror=null; this.src='${DEFAULT_IMAGE}';" style="width:50px; height:50px; object-fit:contain; border-radius: 6px;">
                <div class="flex-grow-1 min-w-0">
                    <h6 class="small fw-bold text-dark mb-0 text-truncate" style="max-width: 220px;">${tenSP}</h6>
                    <small class="text-muted">SL: ${qty} x ${gia.toLocaleString("vi-VN")} đ</small>
                </div>
                <span class="small fw-bold text-dark text-end">${(gia * qty).toLocaleString("vi-VN")} đ</span>
            </div>
        `;
    })
    .join("");

  document.getElementById("checkout-subtotal").innerText =
    `${baseTotalMoney.toLocaleString("vi-VN")} đ`;

  const discountInfo = JSON.parse(
    localStorage.getItem("hpstore_checkout_discount"),
  );
  const discountLabelEl = document.getElementById("checkout-discount-fee");

  if (discountInfo && discountInfo.amount > 0) {
    voucherDiscountAmount = discountInfo.amount;
    if (discountLabelEl) {
      discountLabelEl.innerText = `-${voucherDiscountAmount.toLocaleString("vi-VN")} đ (${discountInfo.percent}%)`;
      discountLabelEl.className = "fw-bold text-danger";
    }
  } else {
    voucherDiscountAmount = 0;
    if (discountLabelEl) discountLabelEl.innerText = "0 đ";
  }

  updateFinalTotalDisplay();
  initCheckoutVoucherSection();
}

let appliedPromoCode = null;
let appliedPromoDiscount = 0;

async function initCheckoutVoucherSection() {
  const inputEl = document.getElementById("checkout-voucher-input");
  const applyBtn = document.getElementById("btn-apply-voucher");
  const msgEl = document.getElementById("checkout-voucher-msg");
  const chipsContainer = document.getElementById("checkout-public-vouchers");
  const voucherRow = document.getElementById("checkout-voucher-row");
  const voucherFeeEl = document.getElementById("checkout-promo-voucher-fee");

  if (!inputEl || !applyBtn) return;

  const setMsg = (text, isSuccess = false) => {
    if (!msgEl) return;
    if (!text) {
      msgEl.className = "small mt-1 d-none";
      msgEl.innerHTML = "";
      return;
    }
    msgEl.className = `small mt-1 ${isSuccess ? "text-success fw-semibold" : "text-danger"}`;
    msgEl.innerHTML = text;
  };

  const clearAppliedVoucher = () => {
    appliedPromoCode = null;
    appliedPromoDiscount = 0;
    if (voucherRow) voucherRow.classList.add("d-none");
    if (voucherFeeEl) voucherFeeEl.innerText = "0 đ";
    setMsg("");
    updateFinalTotalDisplay();
  };

  const applyCode = async (rawCode) => {
    const code = String(rawCode || "").trim().toUpperCase();
    if (!code) {
      clearAppliedVoucher();
      return;
    }
    inputEl.value = code;
    applyBtn.disabled = true;
    applyBtn.innerText = "...";

    try {
      const res = await axios.post(`${BASE_URL}/vouchers/validate`, {
        code,
        orderTotal: baseTotalMoney,
      });
      if (res.data?.success) {
        appliedPromoCode = res.data.voucher?.mavoucher || code;
        appliedPromoDiscount = Number(res.data.discount || 0);
        if (voucherRow) voucherRow.classList.remove("d-none");
        if (voucherFeeEl) {
          voucherFeeEl.innerText = `-${appliedPromoDiscount.toLocaleString("vi-VN")} đ (${appliedPromoCode})`;
        }
        setMsg(
          `<i class="fa-solid fa-circle-check me-1"></i>${res.data.message} <button type="button" id="btnRemoveVoucher" class="btn btn-link btn-sm p-0 ms-2 text-danger text-decoration-none">Gỡ mã</button>`,
          true,
        );
        const rmBtn = document.getElementById("btnRemoveVoucher");
        if (rmBtn) {
          rmBtn.onclick = () => {
            inputEl.value = "";
            clearAppliedVoucher();
          };
        }
        updateFinalTotalDisplay();
      }
    } catch (err) {
      appliedPromoCode = null;
      appliedPromoDiscount = 0;
      if (voucherRow) voucherRow.classList.add("d-none");
      updateFinalTotalDisplay();
      setMsg(
        `<i class="fa-solid fa-circle-exclamation me-1"></i>${err.response?.data?.message || "Mã giảm giá không hợp lệ!"}`,
        false,
      );
    } finally {
      applyBtn.disabled = false;
      applyBtn.innerText = "Áp dụng";
    }
  };

  applyBtn.onclick = () => applyCode(inputEl.value);
  inputEl.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter") {
      ev.preventDefault();
      applyCode(inputEl.value);
    }
  });

  // Tải các mã công khai đang hoạt động để khách bấm chọn 1-click
  if (chipsContainer) {
    try {
      const res = await axios.get(`${BASE_URL}/vouchers/public`);
      const list = res.data?.data || [];
      if (list.length > 0) {
        chipsContainer.innerHTML = list
          .slice(0, 4)
          .map((v) => {
            const label =
              v.loaigiam === "PERCENT"
                ? `-${v.giatrigiam}%`
                : `-${Math.round(v.giatrigiam / 1000)}K`;
            return `<button type="button" class="btn btn-outline-primary btn-sm rounded-pill py-0 px-2 checkout-voucher-chip" data-code="${v.mavoucher}" style="font-size:11.5px;" title="${v.tenvoucher}">
              <i class="fa-solid fa-tag me-1"></i>${v.mavoucher} (${label})
            </button>`;
          })
          .join("");
        chipsContainer.querySelectorAll(".checkout-voucher-chip").forEach((btn) => {
          btn.onclick = () => applyCode(btn.getAttribute("data-code"));
        });
      }
    } catch {
      // Bỏ qua nếu chưa tải được danh sách gợi ý
    }
  }
}

function updateFinalTotalDisplay() {
  const selectedShipElement = document.querySelector(
    'input[name="shippingMethod"]:checked',
  );
  const shipFee = selectedShipElement ? parseInt(selectedShipElement.value) : 0;

  const feeLabel = document.getElementById("checkout-shipping-fee");
  if (feeLabel) {
    if (shipFee === 0) {
      feeLabel.innerText = "Miễn phí";
      feeLabel.className = "fw-bold text-success";
    } else {
      feeLabel.innerText = `${shipFee.toLocaleString("vi-VN")} đ`;
      feeLabel.className = "fw-bold text-dark";
    }
  }

  const finalTotal = Math.max(
    0,
    baseTotalMoney + shipFee - voucherDiscountAmount - appliedPromoDiscount,
  );

  const totalEl = document.getElementById("checkout-total");
  if (totalEl) {
    totalEl.innerText = `${finalTotal.toLocaleString("vi-VN")} đ`;
  }
  return finalTotal;
}

async function handleCheckoutSubmit(e) {
  e.preventDefault();

  const name = document.getElementById("checkout-fullname").value.trim();
  const phone = document.getElementById("checkout-phone").value.trim();

  // 🟢 ĐÃ CẬP NHẬT: Gom dữ liệu từ bộ chọn địa chỉ mới để tạo chuỗi gán cho payload gửi lên API
  const pEl = document.getElementById("checkout-province");
  const dEl = document.getElementById("checkout-district");
  const wEl = document.getElementById("checkout-ward");
  const streetText = document.getElementById("checkout-street").value.trim();

  const provinceText = pEl.options[pEl.selectedIndex]?.value
    ? pEl.options[pEl.selectedIndex].text
    : "";
  const districtText = dEl.options[dEl.selectedIndex]?.value
    ? dEl.options[dEl.selectedIndex].text
    : "";
  const wardText = wEl.options[wEl.selectedIndex]?.value
    ? wEl.options[wEl.selectedIndex].text
    : "";

  // Validate nghiêm ngặt nếu nhập thiếu các tầng cấp hành chính
  if (!streetText || !provinceText || !districtText || !wardText) {
    Swal.fire({
      icon: "warning",
      title: "Thiếu thông tin địa chỉ",
      text: "Vui lòng nhập số nhà/tên đường và chọn đầy đủ Tỉnh thành, Quận huyện, Phường xã nhận hàng!",
      confirmButtonColor: "#6366f1",
    });
    return;
  }

  const address = `${streetText}, ${wardText}, ${districtText}, ${provinceText}`;
  const note = document.getElementById("checkout-note").value.trim();
  const paymentElement = document.querySelector(
    'input[name="paymentMethod"]:checked',
  );

  if (!paymentElement) {
    Swal.fire("Thông báo", "Vui lòng chọn phương thức thanh toán!", "warning");
    return;
  }
  const paymentMethod = paymentElement.value;

  if (!name || !phone) {
    Swal.fire({
      icon: "warning",
      title: "Thiếu thông tin nhận hàng",
      text: "Vui lòng cung cấp đầy đủ Tên và Số điện thoại nhận hàng chính xác!",
      confirmButtonColor: "#6366f1",
    });
    return;
  }

  const checkoutCart = getSyncedCheckoutCart();
  const userData = JSON.parse(localStorage.getItem("hpstore_user")) || {};
  const finalTotalMoney = updateFinalTotalDisplay();

  const discountInfo = JSON.parse(
    localStorage.getItem("hpstore_checkout_discount"),
  ) || { percent: 0, amount: 0, pointsToDeduct: 0 };

  const selectedBranchEl = document.querySelector('input[name="checkoutBranch"]:checked');
  const selectedMakho = selectedBranchEl ? selectedBranchEl.value : "KHO_TONG";
  const selectedMachinhanh = selectedMakho === "KHO_CN1" ? "CN_1" : selectedMakho === "KHO_CN2" ? "CN_2" : "CN_CHINH";
  const selectedShipEl = document.querySelector('input[name="shippingMethod"]:checked');
  const shipFee = selectedShipEl ? parseInt(selectedShipEl.value, 10) || 0 : 0;

  const checkoutPayload = {
    MaNguoiDung:
      userData.maND || userData.id || userData.MaND || userData.mand || null,
    MaKho: selectedMakho,
    MaChiNhanh: selectedMachinhanh,
    PhiVanChuyen: shipFee,
    GhiChu: note || null,
    NguoiNhan: name,
    SDTNguoiNhan: phone,
    DiaChi: address,
    PhuongThucThanhToan: paymentMethod,
    PointsToDeduct: discountInfo.pointsToDeduct,
    TongGiamGia: discountInfo.amount + appliedPromoDiscount,
    MaVoucher: appliedPromoCode,
    ChiTiet: checkoutCart.map((item) => {
      const giaBan = parseFloat(item.GiaBan || item.giaban) || 0;
      const soLuong = parseInt(item.SoLuong || item.soluong) || 0;

      let itemDiscount = 0;
      if (discountInfo.percent > 0) {
        itemDiscount = Math.round(giaBan * (discountInfo.percent / 100));
      }

      return {
        MaSP: item.MaSP || item.masp,
        SoLuong: soLuong,
        GiaBan: giaBan,
        GiamGia: itemDiscount,
      };
    }),
  };

  try {
    Swal.fire({
      title: "Đang xử lý đơn hàng...",
      text: "Vui lòng không tắt trình duyệt hoặc tải lại trang.",
      allowOutsideClick: false,
      didOpen: () => {
        Swal.showLoading();
      },
    });

    const response = await fetch(`${BASE_URL}/checkout/process`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(checkoutPayload),
    });

    const result = await response.json();

    if (response.ok && result.success) {
      const createdOrderId = result.maDonHang || result.MaDonHang;
      // Dùng đúng tổng tiền chuẩn do Server tính toán để khớp 100% giữa QR và Database
      const serverTotalMoney =
        typeof result.tongTien === "number" ? result.tongTien : finalTotalMoney;

      // Xóa ngay các món đã đặt khỏi giỏ hàng (tránh đặt trùng nếu khách tắt tab ở màn hình QR)
      clearPurchasedItems(false);
      localStorage.removeItem("hpstore_checkout_discount");

      const methodCheck = paymentMethod.toUpperCase();
      if (
        methodCheck === "CHUYEN_KHOAN" ||
        methodCheck === "BANK_TRANSFER" ||
        methodCheck === "CHUYENKHOAN"
      ) {
        if (!BANK_CONFIG.accountNo) {
          await loadBankConfigFromServer();
        }
        const orderCodeClean = String(createdOrderId || "").trim();
        const memo = orderCodeClean.toUpperCase().startsWith("DH")
          ? `HPSTORE ${orderCodeClean}`
          : `HPSTORE DH${orderCodeClean}`;
        const hasBankAccount = Boolean(BANK_CONFIG.accountNo);
        const qrUrl = hasBankAccount
          ? `https://img.vietqr.io/image/${BANK_CONFIG.bankId}-${BANK_CONFIG.accountNo}-compact2.jpg?amount=${serverTotalMoney}&addInfo=${encodeURIComponent(memo)}&accountName=${encodeURIComponent(BANK_CONFIG.accountName)}`
          : "";

        let pollInterval = null;
        let autoPaidHandled = false;

        const liveStatusBanner = BANK_CONFIG.sepayConfigured
          ? `<div id="qrLiveStatusBox" class="small mt-2 mb-0 px-2 py-2 rounded-2 d-flex align-items-center justify-content-center gap-2 fw-semibold" style="background: #eff6ff; color: #1d4ed8; border: 1px solid #bfdbfe;">
               <i class="fa-solid fa-spinner fa-spin"></i>
               <span>Đang chờ hệ thống tự động xác nhận chuyển khoản từ ${BANK_CONFIG.bankId.toUpperCase()}...</span>
             </div>`
          : `<p class="small mt-2 mb-0 px-2 py-1 rounded-2" style="background: #fffbeb; color: #92400e; border: 1px solid #fde68a;">
               <i class="fa-solid fa-circle-info me-1"></i> Sau khi chuyển khoản thành công, vui lòng bấm xác nhận bên dưới — cửa hàng sẽ kiểm tra và duyệt đơn trong ít phút.
             </p>`;

        Swal.fire({
          title: "Thanh Toán Chuyển Khoản QR",
          width: 490,
          html: `
            <div class="text-center">
              <p class="text-muted small mb-2">Quét mã QR bằng ứng dụng Ngân hàng hoặc sao chép thông tin bên dưới.</p>
              ${
                hasBankAccount
                  ? `<div class="p-2 border rounded-3 bg-light d-inline-block mb-2">
                       <img id="qrPaymentImg" src="${qrUrl}" alt="Mã QR Thanh Toán" style="max-width: 230px; width: 100%; height: auto; border-radius: 8px;">
                     </div>
                     <div class="mb-3">
                       <button type="button" id="btnDownloadQr" class="btn btn-sm btn-outline-secondary rounded-pill px-3">
                         <i class="fa-solid fa-download me-1"></i> Tải mã QR về máy
                       </button>
                     </div>`
                  : `<div class="alert alert-warning small text-start mb-3">
                       Chưa cấu hình biến môi trường <b>BANK_ACCOUNT_NO</b> trên server Backend. Vui lòng thiết lập trên Render để hiển thị mã QR ngân hàng.
                     </div>`
              }
              <div class="text-start px-3 py-2 border rounded-3 bg-light" style="font-size: 0.88rem;">
                <div class="d-flex justify-content-between align-items-center py-1 border-bottom">
                  <span><b>Ngân hàng:</b> ${BANK_CONFIG.bankId.toUpperCase()} (${BANK_CONFIG.accountName})</span>
                </div>
                <div class="d-flex justify-content-between align-items-center py-1 border-bottom">
                  <span><b>Số tài khoản:</b> <span class="text-primary fw-bold">${BANK_CONFIG.accountNo || "(Chưa cấu hình)"}</span></span>
                  ${
                    hasBankAccount
                      ? `<button type="button" class="btn btn-sm btn-light border px-2 py-0 qr-copy-btn" data-copy="${BANK_CONFIG.accountNo}" title="Sao chép số tài khoản">
                           <i class="fa-regular fa-copy"></i> Copy
                         </button>`
                      : ""
                  }
                </div>
                <div class="d-flex justify-content-between align-items-center py-1 border-bottom">
                  <span><b>Số tiền:</b> <span class="text-danger fw-bold">${serverTotalMoney.toLocaleString("vi-VN")} đ</span></span>
                  <button type="button" class="btn btn-sm btn-light border px-2 py-0 qr-copy-btn" data-copy="${serverTotalMoney}" title="Sao chép số tiền">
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
            </div>
          `,
          showCancelButton: true,
          confirmButtonColor: "#2563eb",
          cancelButtonColor: "#64748b",
          confirmButtonText: "Đã chuyển khoản · Xem đơn hàng",
          cancelButtonText: "Về trang chủ",
          allowOutsideClick: false,
          didOpen: () => {
            const copyBtns = Swal.getPopup().querySelectorAll(".qr-copy-btn");
            copyBtns.forEach((btn) => {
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

            const downloadBtn = Swal.getPopup().querySelector("#btnDownloadQr");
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

            // Polling kiểm tra trạng thái thanh toán realtime mỗi 3 giây (SePay Webhook)
            pollInterval = setInterval(async () => {
              try {
                const statusRes = await axios.get(
                  `${BASE_URL}/payment/status/${encodeURIComponent(orderCodeClean)}`,
                  { timeout: 6000 },
                );
                if (statusRes.data?.success && statusRes.data?.isPaid) {
                  clearInterval(pollInterval);
                  pollInterval = null;
                  autoPaidHandled = true;
                  Swal.close();

                  const paidDialog = await Swal.fire({
                    icon: "success",
                    title: "Thanh toán thành công!",
                    html: `Hệ thống đã tự động xác nhận chuyển khoản từ <b>${BANK_CONFIG.bankId.toUpperCase()}</b> cho đơn <b>${orderCodeClean}</b>.<br>Số tiền: <b class="text-primary">${serverTotalMoney.toLocaleString("vi-VN")} đ</b>`,
                    showCancelButton: true,
                    confirmButtonColor: "#2563eb",
                    cancelButtonColor: "#64748b",
                    confirmButtonText: "Xem đơn hàng của tôi",
                    cancelButtonText: "Về trang chủ",
                    allowOutsideClick: false,
                  });

                  if (paidDialog.isConfirmed) {
                    window.location.href = "/src/pages/order-history.html";
                  } else {
                    window.location.href = "/";
                  }
                }
              } catch {
                // Bỏ qua lỗi mạng thoáng qua, tiếp tục kiểm tra lượt sau
              }
            }, 3000);
          },
          willClose: () => {
            if (pollInterval) {
              clearInterval(pollInterval);
              pollInterval = null;
            }
          },
        }).then((invoiceResult) => {
          if (autoPaidHandled) return;
          if (invoiceResult.isConfirmed) {
            window.location.href = "/src/pages/order-history.html";
          } else {
            window.location.href = "/";
          }
        });
      } else {
        Swal.fire({
          icon: "success",
          title: "Đặt hàng thành công!",
          html: `Cảm ơn bạn đã mua sắm tại HP STORE.<br>Mã đơn hàng của bạn là: <b>${createdOrderId}</b><br>Tổng thanh toán: <b class="text-danger">${serverTotalMoney.toLocaleString("vi-VN")} đ</b>`,
          showCancelButton: true,
          confirmButtonColor: "#2563eb",
          cancelButtonColor: "#64748b",
          confirmButtonText: "Xem đơn hàng của tôi",
          cancelButtonText: "Tiếp tục mua sắm",
        }).then((resDialog) => {
          if (resDialog.isConfirmed) {
            window.location.href = "/src/pages/order-history.html";
          } else {
            window.location.href = "/";
          }
        });
      }
    } else {
      Swal.fire({
        icon: "error",
        title: "Không thể tạo đơn hàng",
        text:
          result.message ||
          result.error ||
          "Có lỗi ngoài ý muốn xảy ra, vui lòng thử lại.",
        confirmButtonColor: "#ef4444",
      });
    }
  } catch (error) {
    console.error("Lỗi API Gửi dữ liệu Checkout:", error);
    Swal.fire({
      icon: "error",
      title: "Lỗi kết nối máy chủ",
      text: "Đường truyền mạng bị gián đoạn, vui lòng thử lại sau!",
      confirmButtonColor: "#ef4444",
    });
  }
}

function clearPurchasedItems(shouldRedirect = true) {
  const cartKey = getCartKey();
  const fullCart = JSON.parse(localStorage.getItem(cartKey)) || [];
  const checkoutCart = getSyncedCheckoutCart();

  const purchasedIds = checkoutCart.map((item) => String(item.MaSP || item.masp));

  const remainingCart = fullCart.filter(
    (item) => !purchasedIds.includes(String(item.MaSP || item.masp)),
  );

  localStorage.setItem(cartKey, JSON.stringify(remainingCart));

  localStorage.removeItem("hpstore_checkout_cart");
  localStorage.removeItem(getCheckedItemsKey());

  const totalItems = remainingCart.reduce(
    (sum, item) => sum + (parseInt(item.SoLuong || item.soluong) || 0),
    0,
  );
  const badge = document.getElementById("cart-count");
  if (badge) badge.innerText = totalItems;

  if (shouldRedirect) {
    window.location.href = "/";
  }
}
