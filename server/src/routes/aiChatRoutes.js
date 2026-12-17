// routes/aiChatRoutes.js
const express = require("express");
const router = express.Router();
const aiChatController = require("../controllers/aiChatController");
const aiExtrasController = require("../controllers/aiExtrasController");
const { verifyToken, authorizeRoles } = require("../middleware/auth");

router.get("/status", aiChatController.status);
router.post("/chat", aiChatController.chat);

// 3 tính năng AI mở rộng: Tóm tắt đánh giá, Viết mô tả sản phẩm, Cố vấn kinh doanh Dashboard
router.get("/review-summary/:maSP", aiExtrasController.getReviewSummary);
router.post(
  "/generate-description",
  verifyToken,
  authorizeRoles("Admin", "Manager", "Employee", "Staff"),
  aiExtrasController.generateProductDescription,
);
router.get(
  "/business-insights",
  verifyToken,
  authorizeRoles("Admin", "Manager"),
  aiExtrasController.getBusinessInsights,
);
router.post(
  "/admin-copilot",
  verifyToken,
  authorizeRoles("Admin", "Manager", "Employee", "Staff"),
  aiExtrasController.adminCopilot,
);
router.post(
  "/rma-assist",
  verifyToken,
  authorizeRoles("Admin", "Manager", "Employee", "Staff"),
  aiExtrasController.rmaAssist,
);
router.get("/combo-suggestions/:maSP", aiExtrasController.getComboSuggestions);
router.post(
  "/scan-order",
  verifyToken,
  authorizeRoles("Admin", "Manager", "Employee", "Staff"),
  aiExtrasController.scanHandwrittenOrder,
);
router.post(
  "/scan-products",
  verifyToken,
  authorizeRoles("Admin", "Manager", "Employee", "Staff"),
  aiExtrasController.scanHandwrittenProducts,
);

module.exports = router;
