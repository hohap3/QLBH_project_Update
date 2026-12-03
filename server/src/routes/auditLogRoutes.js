const express = require("express");
const router = express.Router();
const auditLogController = require("../controllers/auditLogController");
const { verifyToken, authorizeRoles } = require("../middleware/auth");

// Chỉ Admin / Manager được phép xem và dọn nhật ký kiểm toán hệ thống
router.get(
  "/",
  verifyToken,
  authorizeRoles("Admin", "Manager"),
  auditLogController.getLogs,
);

router.delete(
  "/cleanup",
  verifyToken,
  authorizeRoles("Admin", "Manager"),
  auditLogController.cleanupOldLogs,
);

module.exports = router;
