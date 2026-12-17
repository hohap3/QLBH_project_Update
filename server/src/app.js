const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const compression = require("compression");
const rateLimit = require("express-rate-limit");
const authRoutes = require("./routes/authRoutes"); // Kiểm tra đường dẫn này
const userRoutes = require("./routes/userRoutes");
const productManagerRoutes = require("./routes/productManagerRoutes");
const productCategoryRoutes = require("./routes/productCategoryRoutes");
const supplierRoutes = require("./routes/supplierRoutes");
const customerRoutes = require("./routes/customerRoutes");
const orderRoutes = require("./routes/orderRoutes");
const thongkeRoutes = require("./routes/thongkeRoutes");
const productRoutesClient = require("./routes/productRoutes");
const profileRoutes = require("./routes/profileRoutes");
const orderHistoryRoutes = require("./routes/orderHistoryRoutes");
const checkoutRoutes = require("./routes/checkoutRoutes");
const accountRoutes = require("./routes/accountRoutes");
const employeeRoutes = require("./routes/employeeRoutes");
const warehouseRoutes = require("./routes/warehouseRoutes");
const wishlistRoutes = require("./routes/wishlistRoutes");
const cartRoutes = require("./routes/cartRoutes");
const reviewRoutes = require("./routes/reviewRoutes");
const aiChatRoutes = require("./routes/aiChatRoutes");
const voucherRoutes = require("./routes/voucherRoutes");
const paymentRoutes = require("./routes/paymentRoutes");
const auditLogRoutes = require("./routes/auditLogRoutes");
const rmaRoutes = require("./routes/rmaRoutes");

const path = require("path");

const app = express();

// Tin tưởng 1 lớp proxy (Render / Vercel) để đọc đúng IP thực của người dùng
app.set("trust proxy", 1);

// 1. Bảo mật HTTP Headers (cho phép tải ảnh tĩnh cross-origin từ /uploads)
app.use(
  helmet({
    crossOriginResourcePolicy: false,
  }),
);

// 2. Nén Gzip phản hồi JSON/HTML giúp tăng tốc độ tải API
app.use(compression());

// 3. Giới hạn tần suất request (chống spam OTP & brute-force đăng nhập)
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 300,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    message: "Bạn thao tác quá nhanh, vui lòng thử lại sau ít phút!",
  },
});

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    message:
      "Quá nhiều lần thử đăng nhập từ thiết bị này. Vui lòng thử lại sau 15 phút!",
  },
});

const otpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    message:
      "Bạn đã yêu cầu mã OTP quá nhiều lần. Vui lòng đợi 15 phút trước khi thử lại!",
  },
});

const aiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 25,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    message:
      "Bạn đã hỏi Trợ lý AI khá nhiều câu liên tiếp. Vui lòng đợi vài phút rồi tiếp tục nhé!",
  },
});

// Middleware (Phải đặt TRƯỚC Routes)
app.use(cors());
app.use(express.json({ limit: "10mb" }));
app.use("/api", apiLimiter);
app.use("/api/auth/login", loginLimiter);
app.use(
  [
    "/api/auth/register",
    "/api/auth/resend-otp",
    "/api/auth/forgot-password",
    "/api/profile/request-password-otp",
    "/api/user/request-password-otp",
  ],
  otpLimiter,
);

// Routes
app.use("/api/auth", authRoutes);
app.use("/api/user", userRoutes);
app.use("/api/products", productManagerRoutes);
app.use("/api/categories", productCategoryRoutes);
app.use("/api/suppliers", supplierRoutes);
app.use("/api/customers", customerRoutes);
app.use("/api/orders", orderRoutes);

app.use(
  "/uploads/products",
  express.static(path.join(process.cwd(), "src/public/uploads/products")),
);

app.use("/api/thongke", thongkeRoutes);
app.use("/api/productsClient", productRoutesClient);
app.use("/api/profile", profileRoutes);
app.use("/api/orderHistory", orderHistoryRoutes);
app.use("/api/checkout", checkoutRoutes);
app.use("/api/account", accountRoutes);
app.use("/api/employees", employeeRoutes);
app.use("/api/warehouse", warehouseRoutes);
app.use("/api/wishlist", wishlistRoutes);
app.use("/api/cart", cartRoutes);
app.use("/api/reviews", reviewRoutes);
app.use("/api/ai", aiLimiter, aiChatRoutes);
app.use("/api/vouchers", voucherRoutes);
app.use("/api/payment", paymentRoutes);
app.use("/api/audit-logs", auditLogRoutes);
app.use("/api/rma", rmaRoutes);

// Test route
app.get("/", (req, res) => {
  res.send("Backend QLBH đang hoạt động ổn định trên Render!");
});

// Centralized Error Handler (Middleware xử lý lỗi tập trung)
app.use((err, req, res, next) => {
  console.error("🔥 Hệ thống gặp lỗi:", err.stack);
  res.status(500).json({
    message: "Đã xảy ra lỗi hệ thống trên server!",
    error:
      process.env.NODE_ENV === "production"
        ? "Internal Server Error"
        : err.message,
  });
});
module.exports = app;
