// controllers/paymentController.js
const crypto = require("crypto");
const { poolPromise } = require("../config/database");
const AuditLogModel = require("../models/auditLogModel");
const { sendOrderStatusUpdatedEmail } = require("../utils/orderEmailHelper");

function safeCompareSecret(provided, expected) {
  const a = Buffer.from(String(provided || ""), "utf8");
  const b = Buffer.from(String(expected || ""), "utf8");
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

function extractSePayApiKey(req) {
  const auth = String(req.headers?.authorization || "").trim();
  // SePay chuẩn gửi header: "Authorization: Apikey <YOUR_API_KEY>" (hoặc Bearer)
  const match = auth.match(/^(?:Apikey|Bearer)\s+(.+)$/i);
  if (match && match[1]) return match[1].trim();
  if (req.headers["x-sepay-apikey"]) {
    return String(req.headers["x-sepay-apikey"]).trim();
  }
  return "";
}

function extractOrderCode(payload) {
  const candidates = [payload?.code, payload?.content, payload?.description]
    .filter(Boolean)
    .map((s) => String(s).toUpperCase());

  for (const text of candidates) {
    // Khớp mã đơn định dạng DH + 6..12 chữ số (VD: DH14075249)
    const m = text.match(/DH\d{6,12}/);
    if (m) return m[0];
  }
  return null;
}

const paymentController = {
  /**
   * 1. Cung cấp cấu hình ngân hàng nhận chuyển khoản từ biến môi trường (không hardcode STK lên GitHub)
   */
  getBankConfig: async (req, res) => {
    const bankId = (process.env.BANK_ID || "mbbank").trim().toLowerCase();
    const accountNo = (process.env.BANK_ACCOUNT_NO || "").trim();
    const accountName = (process.env.BANK_ACCOUNT_NAME || "HP STORE").trim();
    const sepayConfigured = Boolean(
      (process.env.SEPAY_WEBHOOK_API_KEY || "").trim(),
    );

    return res.status(200).json({
      success: true,
      data: {
        bankId,
        accountNo,
        accountName,
        sepayConfigured,
      },
    });
  },

  /**
   * 2. Kiểm tra trạng thái thanh toán của đơn hàng (dùng cho Checkout QR polling mỗi 3 giây)
   */
  getPaymentStatus: async (req, res) => {
    try {
      const maDonHang = String(req.params.maDonHang || "").trim();
      if (!maDonHang) {
        return res
          .status(400)
          .json({ success: false, message: "Thiếu mã đơn hàng!" });
      }

      const pool = await poolPromise;
      const result = await pool.query(
        `SELECT madonhang, trangthai, tongtien, ghichu
         FROM donhang
         WHERE UPPER(madonhang) = UPPER($1)
         LIMIT 1`,
        [maDonHang],
      );

      if (result.rows.length === 0) {
        return res
          .status(404)
          .json({ success: false, message: "Không tìm thấy đơn hàng!" });
      }

      const order = result.rows[0];
      const note = String(order.ghichu || "");
      const status = String(order.trangthai || "").trim();
      const statusLower = status.toLowerCase();

      const isPaid =
        note.includes("Đã thanh toán QR") ||
        statusLower === "đang xử lý" ||
        statusLower === "đang giao" ||
        statusLower === "đã giao" ||
        statusLower === "thành công";

      return res.status(200).json({
        success: true,
        maDonHang: order.madonhang,
        trangThai: status,
        tongTien: Number(order.tongtien || 0),
        isPaid,
      });
    } catch (error) {
      console.error("🔥 Lỗi kiểm tra trạng thái thanh toán:", error);
      return res.status(500).json({
        success: false,
        message: "Không thể kiểm tra trạng thái thanh toán lúc này.",
      });
    }
  },

  /**
   * 3. Webhook nhận biến động số dư tự động từ SePay (MB Bank / ACB / BIDV / TPBank...)
   * Bảo mật 4 lớp:
   *  - Xác thực Apikey bí mật bằng timingSafeEqual
   *  - Chỉ xử lý giao dịch tiền VÀO (transferType === 'in')
   *  - Đối chiếu đúng mã đơn DH... và transferAmount >= tongtien trong DB
   *  - Khóa dòng SELECT ... FOR UPDATE chống xử lý trùng lặp (Idempotency)
   */
  handleSePayWebhook: async (req, res) => {
    const expectedKey = (process.env.SEPAY_WEBHOOK_API_KEY || "").trim();
    if (!expectedKey) {
      console.warn("⚠️ SePay Webhook gọi tới nhưng chưa cấu hình SEPAY_WEBHOOK_API_KEY.");
      return res.status(503).json({
        success: false,
        message: "Webhook thanh toán chưa được kích hoạt trên server.",
      });
    }

    const providedKey = extractSePayApiKey(req);
    if (!safeCompareSecret(providedKey, expectedKey)) {
      console.warn("🚫 SePay Webhook bị từ chối: sai API Key.");
      return res.status(401).json({
        success: false,
        message: "Unauthorized: Invalid SePay API Key",
      });
    }

    const payload = req.body || {};
    const transferType = String(payload.transferType || "").toLowerCase();
    const transferAmount = Number(payload.transferAmount || 0);
    const sepayTxId = payload.id || payload.referenceCode || Date.now();

    // Chỉ xử lý tiền VÀO tài khoản
    if (transferType !== "in" || transferAmount <= 0) {
      return res.status(200).json({
        success: true,
        ignored: true,
        message: "Bỏ qua giao dịch không phải tiền vào.",
      });
    }

    const maDonHang = extractOrderCode(payload);
    if (!maDonHang) {
      return res.status(200).json({
        success: true,
        ignored: true,
        message: "Không tìm thấy mã đơn hàng HP STORE trong nội dung chuyển khoản.",
      });
    }

    const pool = await poolPromise;
    const client = await pool.connect();

    try {
      await client.query("BEGIN");

      const orderRes = await client.query(
        `SELECT madonhang, trangthai, tongtien, ghichu
         FROM donhang
         WHERE UPPER(madonhang) = UPPER($1)
         FOR UPDATE`,
        [maDonHang],
      );

      if (orderRes.rows.length === 0) {
        await client.query("ROLLBACK");
        return res.status(200).json({
          success: true,
          ignored: true,
          message: `Không tìm thấy đơn hàng ${maDonHang}.`,
        });
      }

      const order = orderRes.rows[0];
      const currentStatus = String(order.trangthai || "").trim();
      const currentNote = String(order.ghichu || "");
      const requiredAmount = Math.round(Number(order.tongtien || 0));

      // Idempotency: nếu đơn đã được thanh toán/duyệt trước đó thì bỏ qua
      if (
        currentNote.includes("Đã thanh toán QR") ||
        ["đang xử lý", "đang giao", "đã giao", "thành công"].includes(
          currentStatus.toLowerCase(),
        )
      ) {
        await client.query("COMMIT");
        return res.status(200).json({
          success: true,
          alreadyProcessed: true,
          maDonHang: order.madonhang,
        });
      }

      if (currentStatus.toLowerCase() === "đã hủy") {
        await client.query("COMMIT");
        return res.status(200).json({
          success: true,
          ignored: true,
          message: `Đơn hàng ${order.madonhang} đã bị hủy trước đó.`,
        });
      }

      // Kiểm tra đủ tiền (chống chuyển thiếu)
      if (transferAmount < requiredAmount) {
        const shortfallNote = `[Cảnh báo CK thiếu: nhận ${transferAmount.toLocaleString("vi-VN")}đ / cần ${requiredAmount.toLocaleString("vi-VN")}đ - GD #${sepayTxId}]`;
        const mergedNote = [currentNote, shortfallNote].filter(Boolean).join(" | ");
        await client.query(
          `UPDATE donhang SET ghichu = $1 WHERE madonhang = $2`,
          [mergedNote, order.madonhang],
        );
        await client.query("COMMIT");
        return res.status(200).json({
          success: true,
          underpaid: true,
          message: "Số tiền chuyển khoản chưa đủ tổng đơn hàng.",
        });
      }

      // Đủ tiền -> Tự động xác nhận đơn hàng sang "Đang xử lý"
      const paidTag = `[Đã thanh toán QR MB Bank tự động - GD #${sepayTxId} - ${transferAmount.toLocaleString("vi-VN")}đ]`;
      const updatedNote = [currentNote, paidTag].filter(Boolean).join(" | ");

      await client.query(
        `UPDATE donhang
         SET trangthai = 'Đang xử lý', ghichu = $1
         WHERE madonhang = $2`,
        [updatedNote, order.madonhang],
      );

      // Đồng bộ trạng thái & mã giao dịch ngân hàng sang bảng thanhtoan
      await client.query(
        `UPDATE thanhtoan
         SET trangthai = 'Đã thanh toán',
             magiaodich = $1,
             ngaythanhtoan = NOW()
         WHERE madonhang = $2`,
        [String(sepayTxId).slice(0, 50), order.madonhang],
      );

      await client.query("COMMIT");

      // Gửi email tự động báo khách đơn hàng đã được xác nhận thanh toán
      void sendOrderStatusUpdatedEmail(order.madonhang, "Đang xử lý");
      void AuditLogModel.logAction({
        req,
        phanHe: "THANH_TOAN",
        hanhDong: "QR_TU_DONG",
        doiTuong: order.madonhang,
        nguoiThucHien: "SePay Webhook (MB Bank)",
        moTa: `Xác nhận thanh toán QR tự động cho đơn ${order.madonhang}: ${transferAmount.toLocaleString("vi-VN")}đ (GD #${sepayTxId}).`,
      });

      console.log(
        `✅ SePay Webhook: Đơn ${order.madonhang} đã thanh toán tự động ${transferAmount.toLocaleString("vi-VN")}đ (GD #${sepayTxId})`,
      );

      return res.status(200).json({
        success: true,
        maDonHang: order.madonhang,
        trangThaiMoi: "Đang xử lý",
      });
    } catch (error) {
      await client.query("ROLLBACK");
      console.error("🔥 Lỗi xử lý SePay Webhook:", error);
      return res.status(500).json({
        success: false,
        message: "Lỗi xử lý webhook thanh toán.",
      });
    } finally {
      client.release();
    }
  },
};

module.exports = paymentController;
