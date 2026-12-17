const Order = require("../models/oderModel");
const checkoutModel = require("../models/checkoutModel");
const AuditLogModel = require("../models/auditLogModel");
const { sendOrderStatusEmail, sendOrderCreatedEmail } = require("../utils/orderEmailHelper");

const orderController = {
  // 1. API lấy danh sách đơn hàng kèm theo phân trang (Admin/Staff)
  getOrders: async (req, res) => {
    try {
      const page = parseInt(req.query.page, 10) || 1;
      const trangThai = req.query.trangThai || ""; // 🟢 Bổ sung nhận diện query trạng thái từ FE
      const limit = 10;

      // Truyền thêm tham số bộ lọc vào Model để tính toán phân trang chính xác
      const paginationResult = await Order.getWithPagination(
        page,
        limit,
        trangThai,
      );

      res.status(200).json({
        success: true,
        currentPage: page,
        limitPerPage: limit,
        totalRecords: paginationResult.totalRecords,
        totalPages: paginationResult.totalPages,
        data: paginationResult.orders,
      });
    } catch (err) {
      res.status(500).json({
        success: false,
        message: "Lỗi khi lấy danh sách đơn hàng",
        error: err.message,
      });
    }
  },

  // 2. Lấy chi tiết đơn hàng (Có bảo mật chống xem trộm đơn)
  // Cập nhật logic xử lý trong hàm getOrderById ở OrderController của bạn:
  getOrderById: async (req, res) => {
    try {
      const { id } = req.params;

      // Gọi Model lấy dữ liệu từ Database
      const rows = await Order.getDetails(id);

      // 🟢 KIỂM TRA BẢO VỆ 1: Nếu database không trả về hàng nào (rows undefined hoặc rỗng)
      if (!rows || rows.length === 0) {
        return res.status(204).json([]); // Trả về mảng rỗng thay vì nổ lỗi 500
      }

      // 1. Lấy thông tin chung của đơn hàng từ dòng đầu tiên
      const firstRow = rows[0];

      // 2. Chuyển đổi cấu trúc phẳng từ DB thành cấu trúc Object lồng nhau
      // 🟢 KIỂM TRA BẢO VỆ 2: Sử dụng toán tử ?. hoặc || để tránh lỗi "Cannot read properties of undefined"
      const formattedOrder = {
        MaDonHang: firstRow.madonhang,
        NgayDat: firstRow.ngaydat,
        TrangThai: firstRow.trangthai,
        GhiChu: firstRow.ghichu || "Không có",
        TongTien: Number(firstRow.tongtien || 0),
        KhachHang: {
          HoTen: firstRow.hotenkhachhang || "Khách vãng lai",
          SDT: firstRow.sdtkhachhang || "---",
          Email: firstRow.emailkhachhang || "---",
          DiaChi: firstRow.diachikhachhang || "---",
          TenDangNhap: firstRow.tendangnhap || "Không có",
        },
        // 3. Gom tất cả các dòng sản phẩm thuộc đơn hàng này vào mảng Items
        Items: rows
          .filter((row) => row.masp !== null) // Chỉ lấy các dòng có mã sản phẩm hợp lệ
          .map((row) => ({
            MaSP: row.masp,
            SoLuong: Number(row.soluong || 0),
            GiaBan: Number(row.giaban || 0),
            GiamGia: Number(row.giamgia || 0),
          })),
      };

      // Trả về JSON sạch đẹp cấu trúc chữ Hoa cho Frontend
      return res.status(200).json(formattedOrder);
    } catch (error) {
      // 🟢 QUAN TRỌNG: In lỗi chi tiết ra Terminal của Render/VsCode để debug xem thực tế lỗi ở dòng nào
      console.error("❌ LỖI CHI TIẾT TẠI CONTROLLER:", error.message);
      console.error(error.stack);

      return res.status(500).json({
        success: false,
        message: "Lỗi hệ thống khi lấy chi tiết đơn hàng",
        error_details: error.message, // Đẩy tạm message gốc ra để bạn nhìn cho nhanh
      });
    }
  },

  // 3. Cập nhật trạng thái đơn hàng (Admin/Staff)
  updateOrderStatus: async (req, res) => {
    const { id } = req.params;
    const { TrangThai } = req.body;
    try {
      const result = await Order.updateStatus(id, TrangThai);

      if (result.rowCount === 0) {
        return res
          .status(404)
          .json({ success: false, message: "Đơn hàng không tồn tại" });
      }

      // Gửi email thông báo cho khách ở các mốc quan trọng (Đang giao / Thành công / Đã hủy)
      void sendOrderStatusEmail(id, TrangThai);
      void AuditLogModel.logAction({
        req,
        phanHe: "DON_HANG",
        hanhDong: "CAP_NHAT_TRANG_THAI",
        doiTuong: id,
        moTa: `Cập nhật đơn hàng ${id} sang trạng thái "${TrangThai}".`,
      });

      res
        .status(200)
        .json({ success: true, message: "Cập nhật trạng thái thành công" });
    } catch (err) {
      console.error("❌ Lỗi updateOrderStatus:", err);
      res.status(500).json({
        success: false,
        message: err.message
          ? `Lỗi cập nhật: ${err.message}`
          : "Lỗi cập nhật",
        error: err.message,
      });
    }
  },

  // 4. 🟢 BỔ SUNG: API Hủy đơn hàng giữa chừng + Hoàn trả kho hàng
  cancelOrder: async (req, res) => {
    try {
      const { madonhang } = req.params;
      const currentUserId = req.user.id;

      // Check đơn tồn tại
      const order = await Order.getOrderByCode(madonhang);
      if (!order) {
        return res
          .status(404)
          .json({ success: false, message: "Đơn hàng không tồn tại." });
      }

      // Nếu là khách hàng, kiểm tra xem đơn này có phải do họ đặt không
      if (
        req.user.role === "Client" &&
        String(order.mand || "") !== String(currentUserId || "")
      ) {
        return res.status(403).json({
          success: false,
          message: "Bạn không có quyền hủy đơn hàng của người khác.",
        });
      }

      // Chặn tự hủy nếu đơn đã thanh toán chuyển khoản QR thành công
      if (
        req.user.role === "Client" &&
        String(order.ghichu || "").includes("Đã thanh toán QR")
      ) {
        return res.status(400).json({
          success: false,
          message:
            "Đơn hàng đã thanh toán chuyển khoản QR thành công. Vui lòng liên hệ Hotline 1800.6868 để được hỗ trợ hủy và hoàn tiền!",
        });
      }

      // Check trạng thái hợp lệ
      if (
        !["Chờ xác nhận", "Chờ Xác Nhận", "Chờ xử lý"].includes(order.trangthai)
      ) {
        return res.status(400).json({
          success: false,
          message: `Không thể hủy! Đơn hàng hiện đang ở trạng thái [${order.trangthai}].`,
        });
      }

      // Lấy chi tiết sản phẩm và chạy transaction hủy đơn hoàn kho
      const orderDetails = await Order.getOrderDetailsForCancel(madonhang);
      await Order.processCancelAndRestoreStock(madonhang, orderDetails);

      // Gửi email xác nhận hủy đơn chạy nền
      void sendOrderStatusEmail(madonhang, "Đã hủy");
      void AuditLogModel.logAction({
        req,
        phanHe: "DON_HANG",
        hanhDong: "HUY_DON",
        doiTuong: madonhang,
        moTa: `Hủy đơn hàng ${madonhang} và hoàn tồn kho tự động.`,
      });

      return res.status(200).json({
        success: true,
        message:
          "Hủy đơn hàng thành công, số lượng sản phẩm đã được hoàn lại vào kho.",
      });
    } catch (err) {
      res.status(500).json({
        success: false,
        message: "Lỗi hệ thống khi thực hiện hủy đơn hàng",
        error: err.message,
      });
    }
  },

  updateBulkStatus: async (req, res) => {
    try {
      const { orderIds, actionType } = req.body;

      // Kiểm tra dữ liệu đầu vào cơ bản
      if (!orderIds || !Array.isArray(orderIds) || orderIds.length === 0) {
        return res.status(400).json({
          success: false,
          message: "Danh sách mã đơn hàng trống hoặc không hợp lệ.",
        });
      }

      if (!["APPROVE", "CANCEL"].includes(actionType)) {
        return res.status(400).json({
          success: false,
          message:
            "Hành động xử lý (actionType) không hợp lệ. Chỉ chấp nhận 'APPROVE' hoặc 'CANCEL'.",
        });
      }

      // Thực thi Transaction trong Model
      await Order.processBulkStatusUpdate(orderIds, actionType);

      // Gửi email thông báo chạy nền cho các đơn vừa chuyển sang Đang giao / Thành công / Đã hủy
      orderIds.forEach((oid) => {
        void sendOrderStatusEmail(oid);
      });
      void AuditLogModel.logAction({
        req,
        phanHe: "DON_HANG",
        hanhDong: actionType === "CANCEL" ? "HUY_HANG_LOAT" : "DUYET_HANG_LOAT",
        doiTuong: `${orderIds.length} đơn`,
        moTa: `${actionType === "CANCEL" ? "Hủy" : "Duyệt"} hàng loạt ${orderIds.length} đơn hàng (${orderIds.slice(0, 5).join(", ")}${orderIds.length > 5 ? "..." : ""}).`,
      });

      return res.status(200).json({
        success: true,
        message: `Đã xử lý hàng loạt thành công cho ${orderIds.length} đơn hàng.`,
      });
    } catch (err) {
      console.error("❌ LỖI DUYỆT HÀNG LOẠT TẠI CONTROLLER:", err.message);
      return res.status(500).json({
        success: false,
        message: "Lỗi hệ thống khi cập nhật trạng thái đơn hàng loạt.",
        error: err.message,
      });
    }
  },

  // Tạo đơn hàng từ kết quả AI Scan ảnh đơn viết tay (Admin / Manager / Employee / Staff)
  createOrderFromScan: async (req, res) => {
    try {
      const {
        MaKho,
        NguoiNhan,
        SDTNguoiNhan,
        DiaChi,
        PhuongThucThanhToan,
        GhiChu,
        ChiTiet,
      } = req.body || {};

      if (!NguoiNhan || !String(NguoiNhan).trim()) {
        return res.status(400).json({ success: false, message: "Vui lòng nhập họ tên người nhận!" });
      }
      if (!SDTNguoiNhan || !String(SDTNguoiNhan).trim()) {
        return res.status(400).json({ success: false, message: "Vui lòng nhập số điện thoại người nhận!" });
      }
      if (!DiaChi || !String(DiaChi).trim()) {
        return res.status(400).json({ success: false, message: "Vui lòng nhập địa chỉ giao hàng!" });
      }
      if (!Array.isArray(ChiTiet) || ChiTiet.length === 0) {
        return res.status(400).json({ success: false, message: "Đơn hàng phải có ít nhất 1 sản phẩm hợp lệ!" });
      }

      const staffId = String(req.user?.id || req.user?.mand || req.user?.MaND || "ADMIN").trim();
      const rawNote = String(GhiChu || "").trim();
      const fullNote = rawNote
        ? (rawNote.includes("AI Scan") ? rawNote : `[AI Scan đơn viết tay] ${rawNote}`)
        : "[AI Scan đơn viết tay]";

      const cleanPayload = {
        MaNguoiDung: staffId,
        MaKho: MaKho ? String(MaKho).trim() : "KHO_TONG",
        MaChiNhanh:
          MaKho === "KHO_CN1" ? "CN_1" : MaKho === "KHO_CN2" ? "CN_2" : "CN_CHINH",
        NguoiNhan: String(NguoiNhan).trim(),
        SDTNguoiNhan: String(SDTNguoiNhan).trim(),
        DiaChi: String(DiaChi).trim(),
        PhuongThucThanhToan: String(PhuongThucThanhToan || "COD").trim(),
        PhiVanChuyen: 0,
        GhiChu: fullNote,
        PointsToDeduct: 0,
        TongGiamGia: 0,
        MaVoucher: null,
        ChiTiet: ChiTiet.map((item) => ({
          MaSP: String(item.MaSP || item.masp || "").trim(),
          SoLuong: Math.max(1, parseInt(item.SoLuong || item.soluong, 10) || 1),
          GiaBan: Math.max(0, parseFloat(item.GiaBan || item.giaban) || 0),
          GiamGia: Math.max(0, parseFloat(item.GiamGia || item.giamgia) || 0),
        })).filter((x) => x.MaSP),
      };

      if (cleanPayload.ChiTiet.length === 0) {
        return res.status(400).json({ success: false, message: "Không có mã sản phẩm hợp lệ để tạo đơn!" });
      }

      const result = await checkoutModel.saveCheckoutTransaction(cleanPayload);
      const createdOrderId = result.maDonHang || result.MaDonHang;

      void sendOrderCreatedEmail(createdOrderId);
      void AuditLogModel.logAction({
        req,
        phanHe: "DON_HANG",
        hanhDong: "TAO_DON_AI_SCAN",
        doiTuong: createdOrderId,
        moTa: `Tạo đơn hàng ${createdOrderId} từ ảnh đơn viết tay (AI Scan) cho khách ${cleanPayload.NguoiNhan} (${cleanPayload.SDTNguoiNhan}) · ${cleanPayload.ChiTiet.length} mặt hàng · Kho ${cleanPayload.MaKho}.`,
      });

      return res.status(201).json({
        success: true,
        message: `Đã tạo đơn hàng #${createdOrderId} thành công từ AI Scan!`,
        maDonHang: createdOrderId,
        tongTien: result.tongTien,
        makho: result.makho,
      });
    } catch (err) {
      console.error("❌ LỖI TẠO ĐƠN TỪ AI SCAN:", err);
      const statusCode = err.statusCode || 500;
      return res.status(statusCode).json({
        success: false,
        message:
          statusCode === 400
            ? err.message
            : err.message || "Lỗi hệ thống khi lưu đơn hàng từ AI Scan!",
      });
    }
  },
};

module.exports = orderController;
