// server/src/routes/rmaRoutes.js
const express = require("express");
const router = express.Router();
const RmaController = require("../controllers/rmaController");
const { verifyToken, authorizeRoles } = require("../middleware/auth");

// Khách hàng gửi yêu cầu & xem danh sách yêu cầu của mình
router.post("/", verifyToken, RmaController.createRequest);
router.get("/my", verifyToken, RmaController.getMyRequests);

// Admin / Quản lý / Nhân viên tra cứu & xử lý
router.get(
  "/",
  verifyToken,
  authorizeRoles("Admin", "Manager", "Employee", "Staff"),
  RmaController.getAllRequests,
);
router.put(
  "/:maRma/status",
  verifyToken,
  authorizeRoles("Admin", "Manager"),
  RmaController.updateStatus,
);

module.exports = router;
