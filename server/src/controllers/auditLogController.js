const AuditLogModel = require("../models/auditLogModel");

const auditLogController = {
  getLogs: async (req, res) => {
    try {
      const { page = 1, limit = 15, phanHe = "ALL", search = "" } = req.query || {};
      const result = await AuditLogModel.getLogs({ page, limit, phanHe, search });
      return res.status(200).json({
        success: true,
        ...result,
      });
    } catch (err) {
      console.error("❌ Lỗi lấy nhật ký hệ thống:", err.message);
      return res.status(500).json({
        success: false,
        message: "Không thể tải nhật ký hoạt động hệ thống.",
      });
    }
  },

  cleanupOldLogs: async (req, res) => {
    try {
      const retentionDays = req.body?.retentionDays || req.query?.days || 90;
      const result = await AuditLogModel.cleanupOldLogs(retentionDays);
      void AuditLogModel.logAction({
        req,
        phanHe: "HE_THONG",
        hanhDong: "DON_NHAT_KY",
        doiTuong: `>${result.retentionDays} ngày`,
        moTa: `Đã dọn ${result.deletedCount} bản ghi nhật ký cũ hơn ${result.retentionDays} ngày.`,
      });
      return res.status(200).json({
        success: true,
        message: `Đã dọn sạch ${result.deletedCount} bản ghi nhật ký cũ hơn ${result.retentionDays} ngày.`,
        data: result,
      });
    } catch (err) {
      console.error("❌ Lỗi dọn nhật ký cũ:", err.message);
      return res.status(500).json({
        success: false,
        message: "Không thể dọn nhật ký cũ lúc này.",
      });
    }
  },
};

module.exports = auditLogController;
