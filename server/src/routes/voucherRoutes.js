// routes/voucherRoutes.js
const express = require("express");
const router = express.Router();
const voucherController = require("../controllers/voucherController");
const { verifyToken, authorizeRoles } = require("../middleware/auth");

// Công khai cho khách hàng ở trang Thanh toán
router.get("/public", voucherController.getPublicActive);
router.post("/validate", voucherController.validate);

// Quản trị viên & Quản lý chi nhánh
router.get(
  "/",
  verifyToken,
  authorizeRoles("Admin", "Manager", "Employee", "Staff"),
  voucherController.getAll,
);
router.post(
  "/",
  verifyToken,
  authorizeRoles("Admin", "Manager"),
  voucherController.create,
);
router.put(
  "/:code",
  verifyToken,
  authorizeRoles("Admin", "Manager"),
  voucherController.update,
);
router.delete(
  "/:code",
  verifyToken,
  authorizeRoles("Admin", "Manager"),
  voucherController.remove,
);

module.exports = router;
