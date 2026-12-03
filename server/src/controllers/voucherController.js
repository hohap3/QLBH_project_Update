// controllers/voucherController.js
const VoucherModel = require("../models/voucherModel");

const voucherController = {
  getAll: async (req, res) => {
    try {
      const vouchers = await VoucherModel.getAll();
      res.status(200).json({ success: true, data: vouchers });
    } catch (error) {
      console.error("Lỗi lấy danh sách voucher:", error);
      res.status(500).json({ success: false, message: "Không thể tải danh sách mã giảm giá." });
    }
  },

  getPublicActive: async (req, res) => {
    try {
      const vouchers = await VoucherModel.getPublicActive();
      res.status(200).json({ success: true, data: vouchers });
    } catch (error) {
      console.error("Lỗi lấy voucher công khai:", error);
      res.status(500).json({ success: false, message: "Không thể tải ưu đãi hiện tại." });
    }
  },

  validate: async (req, res) => {
    try {
      const { code, maVoucher, orderTotal } = req.body || {};
      const result = await VoucherModel.validateCode(
        code || maVoucher,
        Number(orderTotal || 0),
      );
      if (!result.valid) {
        return res.status(400).json({ success: false, message: result.message });
      }
      return res.status(200).json({
        success: true,
        message: result.message,
        discount: result.discount,
        voucher: result.voucher,
      });
    } catch (error) {
      console.error("Lỗi kiểm tra voucher:", error);
      res.status(500).json({ success: false, message: "Không thể kiểm tra mã giảm giá." });
    }
  },

  create: async (req, res) => {
    try {
      const created = await VoucherModel.create(req.body || {});
      res.status(201).json({
        success: true,
        message: `Đã tạo mã giảm giá ${created.mavoucher} thành công!`,
        data: created,
      });
    } catch (error) {
      if (error.code === "23505") {
        return res.status(400).json({
          success: false,
          message: "Mã giảm giá này đã tồn tại trong hệ thống!",
        });
      }
      res.status(400).json({
        success: false,
        message: error.message || "Không thể tạo mã giảm giá.",
      });
    }
  },

  update: async (req, res) => {
    try {
      const updated = await VoucherModel.update(req.params.code, req.body || {});
      res.status(200).json({
        success: true,
        message: `Đã cập nhật mã ${updated.mavoucher}!`,
        data: updated,
      });
    } catch (error) {
      res.status(400).json({
        success: false,
        message: error.message || "Không thể cập nhật mã giảm giá.",
      });
    }
  },

  remove: async (req, res) => {
    try {
      const ok = await VoucherModel.remove(req.params.code);
      if (!ok) {
        return res.status(404).json({ success: false, message: "Không tìm thấy mã voucher." });
      }
      res.status(200).json({ success: true, message: "Đã xóa mã giảm giá thành công!" });
    } catch (error) {
      res.status(500).json({ success: false, message: "Không thể xóa mã giảm giá." });
    }
  },
};

module.exports = voucherController;
