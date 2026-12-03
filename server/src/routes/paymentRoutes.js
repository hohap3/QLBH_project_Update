// routes/paymentRoutes.js
const express = require("express");
const router = express.Router();
const paymentController = require("../controllers/paymentController");

// Lấy cấu hình ngân hàng công khai (từ biến môi trường Backend)
router.get("/bank-config", paymentController.getBankConfig);

// Frontend QR modal kiểm tra trạng thái thanh toán realtime
router.get("/status/:maDonHang", paymentController.getPaymentStatus);

// SePay Webhook nhận biến động số dư tự động (bảo vệ bằng SEPAY_WEBHOOK_API_KEY)
router.post("/sepay-webhook", paymentController.handleSePayWebhook);

module.exports = router;
