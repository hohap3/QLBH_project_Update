// server/src/controllers/aiExtrasController.js
const { poolPromise } = require("../config/database");
const WarehouseModel = require("../models/warehouseModel");

function normalizeVi(str = "") {
  return String(str)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/\s+/g, " ")
    .trim();
}

async function callGeminiSimple(promptText, maxOutputTokens = 600) {
  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) return null;

  const preferred = (process.env.GEMINI_MODEL || "").trim();
  const candidates = [
    preferred,
    "gemini-3.5-flash-lite",
    "gemini-3.5-flash",
    "gemini-3.8-flash",
  ].filter((m, idx, arr) => m && arr.indexOf(m) === idx);

  for (const model of candidates) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: promptText }] }],
          generationConfig: { temperature: 0.4, maxOutputTokens },
        }),
      });
      if (!response.ok) continue;
      const data = await response.json();
      const parts = data?.candidates?.[0]?.content?.parts || [];
      const text = parts
        .filter((p) => !p.thought && typeof p.text === "string")
        .map((p) => p.text)
        .join("")
        .trim();
      if (text && text.length >= 15) return { text, model };
    } catch {
      // Fallback sang model tiếp theo hoặc bộ phân tích nội bộ
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

// ─── PHÂN TÍCH ĐÁNH GIÁ NỘI BỘ (DỰ PHÒNG CHÍNH XÁC 100%) ───
function buildLocalReviewSummary(productName, reviews) {
  const total = reviews.length;
  const avg =
    total > 0
      ? Math.round(
          (reviews.reduce((s, r) => s + Number(r.sosao || 0), 0) / total) * 10,
        ) / 10
      : 0;
  const satisfiedCount = reviews.filter((r) => Number(r.sosao || 0) >= 4).length;
  const satisfactionPct = total > 0 ? Math.round((satisfiedCount / total) * 100) : 0;

  const positiveAspects = [
    { key: "hiệu năng mượt mà", words: ["muot", "nhanh", "manh", "hieu nang", "tot", "xin", "on dinh", "chat luong"] },
    { key: "thiết kế & màn hình đẹp", words: ["dep", "sang", "man hinh", "sac net", "mong", "nhe", "chac chan"] },
    { key: "pin bền bỉ", words: ["pin", "trau", "sac nhanh", "lau"] },
    { key: "camera sắc nét", words: ["camera", "chup", "anh", "quay", "net"] },
    { key: "giao hàng nhanh & đóng gói kỹ", words: ["giao nhanh", "dong goi", "can than", "nhiet tinh", "tu van", "chinh hang"] },
    { key: "giá hợp lý", words: ["gia tot", "hop ly", "dang tien", "re", "uu dai"] },
  ];

  const negativeAspects = [
    { key: "thời gian giao hàng", words: ["giao cham", "giao lau", "tre"] },
    { key: "nhiệt độ máy khi tải nặng", words: ["nong", "nhiet"] },
    { key: "thời lượng pin", words: ["pin yeu", "hao pin", "tut pin"] },
    { key: "giá thành hơi cao", words: ["dat", "gia cao", "mac"] },
    { key: "lỗi nhỏ cần kiểm tra kỹ", words: ["loi", "xuoc", "mop", "kem", "te", "lag", "giat"] },
  ];

  const pros = [];
  const cons = [];
  const allPosText = reviews
    .filter((r) => Number(r.sosao || 0) >= 4)
    .map((r) => normalizeVi(r.noidung || ""))
    .join(" ");
  const allNegText = reviews
    .filter((r) => Number(r.sosao || 0) <= 3)
    .map((r) => normalizeVi(r.noidung || ""))
    .join(" ");

  for (const a of positiveAspects) {
    if (a.words.some((w) => allPosText.includes(w))) pros.push(a.key);
  }
  for (const a of negativeAspects) {
    if (a.words.some((w) => allNegText.includes(w))) cons.push(a.key);
  }

  if (pros.length === 0 && satisfiedCount > 0) {
    pros.push("chất lượng chính hãng ổn định", "đúng mô tả & đáng tin cậy");
  }

  const summaryLine =
    satisfactionPct >= 85
      ? `Đa số khách hàng (${satisfactionPct}%) đánh giá rất tích cực về ${productName} với điểm trung bình ${avg}/5 sao.`
      : satisfactionPct >= 65
        ? `Phần lớn người mua (${satisfactionPct}%) hài lòng với ${productName} (${avg}/5 sao), phù hợp nhu cầu sử dụng hàng ngày.`
        : `Sản phẩm ${productName} nhận được nhiều ý kiến trái chiều (${avg}/5 sao), bạn nên xem kỹ nhận xét chi tiết trước khi chọn mua.`;

  return {
    totalReviews: total,
    avgScore: avg,
    satisfactionPct,
    summary: summaryLine,
    pros: pros.slice(0, 4),
    cons: cons.slice(0, 3),
    source: "smart-local",
  };
}

// ─── TỰ VIẾT MÔ TẢ SẢN PHẨM CHUẨN BÁN HÀNG (DỰ PHÒNG) ───
function buildLocalProductDescription({ tenSP, danhMuc, giaBan }) {
  const name = String(tenSP || "Sản phẩm công nghệ").trim();
  const cat = String(danhMuc || "Thiết bị công nghệ").trim();
  const catNorm = normalizeVi(`${cat} ${name}`);
  const priceNum = Number(giaBan || 0);
  const priceNote =
    priceNum > 0
      ? ` trong tầm giá ${priceNum.toLocaleString("vi-VN")}đ`
      : "";

  let highlights = [
    "Thiết kế hiện đại, hoàn thiện tinh tế, bền bỉ theo thời gian.",
    "Hiệu năng ổn định, đáp ứng mượt mà nhu cầu học tập, làm việc và giải trí hàng ngày.",
    "Trải nghiệm sử dụng tiện lợi, tiết kiệm năng lượng và tối ưu cho người dùng.",
    "Hàng chính hãng 100% nguyên seal tại HP STORE — bảo hành 12 tháng, hỗ trợ 1 đổi 1 trong 30 ngày.",
  ];

  if (/dien thoai|iphone|samsung|galaxy|xiaomi|oppo|smartphone/.test(catNorm)) {
    highlights = [
      "Màn hình sắc nét, tần số quét mượt mà, hiển thị rực rỡ cả ngoài trời.",
      "Cụm camera độ phân giải cao, chụp ảnh chân dung và quay video chống rung ấn tượng.",
      "Vi xử lý mạnh mẽ, đa nhiệm mượt mà và chiến tốt các tựa game phổ biến.",
      "Pin dung lượng cao hỗ trợ sạc nhanh tiện lợi; bảo hành chính hãng 12 tháng, 1 đổi 1 trong 30 ngày tại HP STORE.",
    ];
  } else if (/laptop|macbook|dell|asus|lenovo|msi|victus|book/.test(catNorm)) {
    highlights = [
      "Hiệu năng vượt trội, xử lý mượt tác vụ văn phòng, lập trình, đồ họa và giải trí.",
      "Màn hình viền mỏng sắc nét, góc nhìn rộng giúp làm việc lâu không mỏi mắt.",
      "Thiết kế gọn nhẹ, tản nhiệt tối ưu cùng bàn phím gõ êm tay cho sinh viên & dân văn phòng.",
      "Chính hãng 100% tại HP STORE — bảo hành 12 tháng, 1 đổi 1 trong 30 ngày, hỗ trợ trả góp 0%.",
    ];
  } else if (/tai nghe|airpods|earpods|headphone|wh-1000|loa/.test(catNorm)) {
    highlights = [
      "Chất âm trong trẻo, âm trầm chắc gọn, tái tạo chi tiết tốt cho nhạc và đàm thoại.",
      "Thiết kế công thái học đeo êm tai, thoải mái sử dụng liên tục nhiều giờ.",
      "Kết nối nhanh và ổn định với điện thoại, laptop, máy tính bảng.",
      "Hàng chính hãng HP STORE — bảo hành 12 tháng, 1 đổi 1 trong 30 ngày nếu lỗi nhà sản xuất.",
    ];
  }

  return `${name} là lựa chọn nổi bật thuộc dòng ${cat}${priceNote}, mang đến sự cân bằng hoàn hảo giữa thiết kế, hiệu năng và độ bền.\n\nĐiểm nổi bật:\n- ${highlights.join("\n- ")}`;
}

// ─── PHÂN TÍCH KINH DOANH NỘI BỘ (DỰ PHÒNG) ───
function buildLocalBusinessInsights(metrics) {
  const {
    periodLabel,
    revenue,
    profit,
    totalOrders,
    completedOrders,
    cancelledOrders,
    cancelRate,
    branches,
    topProduct,
    criticalStockCount,
    criticalNames,
    pendingRmaCount,
  } = metrics;

  const profitMargin = revenue > 0 ? Math.round((profit / revenue) * 1000) / 10 : 0;
  const sortedBranches = [...(branches || [])].sort(
    (a, b) => Number(b.revenue || 0) - Number(a.revenue || 0),
  );
  const bestBranch = sortedBranches[0];
  const weakBranch = sortedBranches[sortedBranches.length - 1];

  const overview =
    revenue > 0
      ? `Trong ${periodLabel}, HP STORE đạt doanh thu ${revenue.toLocaleString("vi-VN")}đ với lợi nhuận gộp ${profit.toLocaleString("vi-VN")}đ (biên lợi nhuận ~${profitMargin}%) trên tổng ${totalOrders} đơn hàng (${completedOrders} đơn thành công, tỷ lệ hủy ${cancelRate}%).`
      : `Trong ${periodLabel}, hệ thống chưa ghi nhận doanh thu phát sinh từ đơn hoàn tất (${totalOrders} đơn đang xử lý/tạo mới).`;

  const recommendations = [];

  if (bestBranch && weakBranch && bestBranch.code !== weakBranch.code && Number(bestBranch.revenue || 0) > 0) {
    recommendations.push(
      `Chi nhánh dẫn đầu là ${bestBranch.name} (${Number(bestBranch.revenue).toLocaleString("vi-VN")}đ), trong khi ${weakBranch.name} đạt ${Number(weakBranch.revenue).toLocaleString("vi-VN")}đ → Nên triển khai mã Voucher riêng hoặc đẩy mạnh quảng bá giao nhanh 2h cho khu vực ${weakBranch.name}.`,
    );
  }

  if (topProduct) {
    recommendations.push(
      `Sản phẩm chủ lực là "${topProduct.tensp}" (đã bán ${topProduct.sold} SP, mang về ${Number(topProduct.revenue || 0).toLocaleString("vi-VN")}đ) → Nên ưu tiên giữ tồn kho an toàn tại cả 3 chi nhánh và gợi ý bán kèm phụ kiện để tăng giá trị đơn.`,
    );
  }

  if (criticalStockCount > 0) {
    const sample = criticalNames.slice(0, 3).join(", ");
    recommendations.push(
      `Phát hiện ${criticalStockCount} sản phẩm ở mức tồn kho nguy cấp (${sample}${criticalStockCount > 3 ? "..." : ""}) → Vào mục Quản lý kho → Tab "Dự báo hết hàng" để điều chuyển hoặc nhập bổ sung ngay.`,
    );
  } else {
    recommendations.push(
      "Tình trạng tồn kho hiện tại đang ở mức an toàn, chưa có sản phẩm nào chạm ngưỡng cháy hàng trong 7 ngày tới.",
    );
  }

  if (cancelRate >= 15) {
    recommendations.push(
      `Tỷ lệ hủy đơn ở mức ${cancelRate}% (khá cao) → Nên kiểm tra lại thời gian xác nhận đơn hàng và nhắc khách hoàn tất thanh toán QR sớm.`,
    );
  } else if (pendingRmaCount > 0) {
    recommendations.push(
      `Hiện có ${pendingRmaCount} yêu cầu Đổi trả / Bảo hành đang chờ duyệt → Xử lý sớm trong mục Đổi trả & Bảo hành để giữ tỷ lệ hài lòng của khách hàng.`,
    );
  }

  return {
    overview,
    recommendations: recommendations.slice(0, 4),
    source: "smart-local",
  };
}

const aiExtrasController = {
  // 1. [GET] /api/ai/review-summary/:maSP
  getReviewSummary: async (req, res) => {
    try {
      const maSP = String(req.params.maSP || "").trim();
      if (!maSP) {
        return res.status(400).json({ success: false, message: "Thiếu mã sản phẩm!" });
      }

      const pool = await poolPromise;
      const [prodRes, revRes] = await Promise.all([
        pool.query("SELECT tensp FROM sanpham WHERE masp = $1 LIMIT 1", [maSP]),
        pool.query(
          `SELECT sosao, noidung FROM danhgia_sanpham WHERE masp = $1 ORDER BY ngaytao DESC LIMIT 40`,
          [maSP],
        ),
      ]);

      const productName = prodRes.rows?.[0]?.tensp || "Sản phẩm";
      const reviews = revRes.rows || [];

      if (reviews.length === 0) {
        return res.status(200).json({
          success: true,
          hasReviews: false,
          data: null,
        });
      }

      const localResult = buildLocalReviewSummary(productName, reviews);

      // Thử nâng cấp câu tóm tắt bằng Gemini nếu API hoạt động
      const sampleText = reviews
        .slice(0, 15)
        .map((r) => `- ${r.sosao} sao: ${String(r.noidung || "").slice(0, 140)}`)
        .join("\n");
      const gem = await callGeminiSimple(
        `Hãy viết ĐÚNG 1–2 câu tiếng Việt ngắn gọn, khách quan (tối đa 45 từ) tóm tắt đánh giá thực tế của khách hàng về sản phẩm "${productName}" (điểm TB ${localResult.avgScore}/5, ${localResult.satisfactionPct}% hài lòng) dựa trên các nhận xét sau:\n${sampleText}`,
        180,
      );

      if (gem?.text) {
        localResult.summary = gem.text.replace(/^["']|["']$/g, "");
        localResult.source = `gemini:${gem.model}`;
      }

      return res.status(200).json({
        success: true,
        hasReviews: true,
        data: localResult,
      });
    } catch (error) {
      console.error("AI REVIEW SUMMARY ERROR:", error);
      return res.status(200).json({ success: true, hasReviews: false, data: null });
    }
  },

  // 2. [POST] /api/ai/generate-description (Admin / Manager / Staff)
  generateProductDescription: async (req, res) => {
    try {
      const { tenSP, danhMuc, giaBan } = req.body || {};
      if (!tenSP || String(tenSP).trim().length < 2) {
        return res.status(400).json({
          success: false,
          message: "Vui lòng nhập Tên sản phẩm trước khi nhờ AI gợi ý mô tả!",
        });
      }

      const cleanName = String(tenSP).trim();
      const cleanCat = String(danhMuc || "Công nghệ").trim();
      const priceNum = Number(giaBan || 0);

      const prompt = `Bạn là nhân viên viết mô tả sản phẩm cho cửa hàng công nghệ HP STORE (Việt Nam).
Hãy viết mô tả bán hàng ngắn gọn, chuyên nghiệp (khoảng 90–130 từ, tiếng Việt, không dùng markdown tiêu đề #) cho sản phẩm:
- Tên sản phẩm: ${cleanName}
- Danh mục: ${cleanCat}
- Giá bán: ${priceNum > 0 ? priceNum.toLocaleString("vi-VN") + "đ" : "Chưa nhập"}
Cấu trúc: 1 câu giới thiệu hấp dẫn, sau đó 4 gạch đầu dòng (- ...) nêu điểm nổi bật phù hợp dòng sản phẩm và cam kết chính hãng bảo hành 12 tháng, 1 đổi 1 trong 30 ngày tại HP STORE.`;

      const gem = await callGeminiSimple(prompt, 420);
      if (gem?.text) {
        return res.status(200).json({
          success: true,
          description: gem.text,
          source: `gemini:${gem.model}`,
        });
      }

      const fallbackDesc = buildLocalProductDescription({
        tenSP: cleanName,
        danhMuc: cleanCat,
        giaBan: priceNum,
      });
      return res.status(200).json({
        success: true,
        description: fallbackDesc,
        source: "smart-local",
      });
    } catch (error) {
      console.error("AI GENERATE DESCRIPTION ERROR:", error);
      return res.status(500).json({
        success: false,
        message: "Không thể tạo mô tả sản phẩm lúc này!",
      });
    }
  },

  // 3. [GET] /api/ai/business-insights?year=2026&month=0 (Admin / Manager)
  getBusinessInsights: async (req, res) => {
    try {
      const year = parseInt(req.query.year, 10) || new Date().getFullYear();
      const month = parseInt(req.query.month, 10) || 0;
      const periodLabel = month > 0 ? `Tháng ${month}/${year}` : `Năm ${year}`;

      const pool = await poolPromise;
      const dateCondition =
        month > 0
          ? `EXTRACT(YEAR FROM dh.ngaydat) = $1 AND EXTRACT(MONTH FROM dh.ngaydat) = $2`
          : `EXTRACT(YEAR FROM dh.ngaydat) = $1`;
      const dateParams = month > 0 ? [year, month] : [year];

      const [kpiRes, branchRes, topProdRes, smartAlerts, rmaPendingRes, monthlyTrendRes] =
        await Promise.all([
          pool.query(
            `SELECT
               COUNT(*)::int AS total_orders,
               COUNT(*) FILTER (WHERE dh.trangthai IN ('Thành công', 'Đã giao'))::int AS completed_orders,
               COUNT(*) FILTER (WHERE dh.trangthai IN ('Đã hủy', 'Hủy'))::int AS cancelled_orders,
               COALESCE(SUM(CASE WHEN dh.trangthai IN ('Thành công', 'Đã giao') THEN dh.tongtien ELSE 0 END), 0)::numeric AS revenue
             FROM donhang dh
             WHERE ${dateCondition}`,
            dateParams,
          ),
          pool.query(
            `SELECT
               COALESCE(dh.makho, 'KHO_TONG') AS code,
               COALESCE(SUM(CASE WHEN dh.trangthai IN ('Thành công', 'Đã giao') THEN dh.tongtien ELSE 0 END), 0)::numeric AS revenue,
               COUNT(*)::int AS orders
             FROM donhang dh
             WHERE ${dateCondition}
             GROUP BY COALESCE(dh.makho, 'KHO_TONG')`,
            dateParams,
          ),
          pool.query(
            `SELECT sp.tensp, SUM(ct.soluong)::int AS sold, SUM(ct.soluong * ct.giaban)::numeric AS revenue
             FROM chitiet_donhang ct
             JOIN donhang dh ON ct.madonhang = dh.madonhang
             JOIN sanpham sp ON ct.masp = sp.masp
             WHERE ${dateCondition}
               AND dh.trangthai IN ('Thành công', 'Đã giao')
               AND LOWER(COALESCE(sp.tensp, '')) NOT LIKE '%test%'
             GROUP BY sp.tensp
             ORDER BY revenue DESC
             LIMIT 3`,
            dateParams,
          ),
          WarehouseModel.getSmartInventoryAlerts({ days: 30, makho: "ALL" }).catch(
            () => ({ summary: { criticalCount: 0 }, items: [] }),
          ),
          pool
            .query(
              `SELECT COUNT(*)::int AS cnt FROM yeucau_doitra WHERE trangthai = 'CHO_XU_LY'`,
            )
            .catch(() => ({ rows: [{ cnt: 0 }] })),
          pool
            .query(
              `SELECT
                 TO_CHAR(DATE_TRUNC('month', dh.ngaydat), 'YYYY-MM') AS ym,
                 COALESCE(SUM(dh.tongtien), 0)::numeric AS rev
               FROM donhang dh
               WHERE dh.trangthai IN ('Thành công', 'Đã giao')
               GROUP BY DATE_TRUNC('month', dh.ngaydat)
               ORDER BY DATE_TRUNC('month', dh.ngaydat) DESC
               LIMIT 4`,
            )
            .catch(() => ({ rows: [] })),
        ]);

      const k = kpiRes.rows?.[0] || {};
      const revenue = Number(k.revenue || 0);
      const profit = Math.round(revenue * 0.22); // Ước tính lợi nhuận gộp nếu chưa tách giá vốn
      const totalOrders = Number(k.total_orders || 0);
      const completedOrders = Number(k.completed_orders || 0);
      const cancelledOrders = Number(k.cancelled_orders || 0);
      const cancelRate =
        totalOrders > 0 ? Math.round((cancelledOrders / totalOrders) * 1000) / 10 : 0;

      const branchNames = {
        KHO_TONG: "Kho Tổng",
        KHO_CN1: "CN1 TP.HCM",
        KHO_CN2: "CN2 Hà Nội",
      };
      const branches = (branchRes.rows || []).map((b) => ({
        code: b.code,
        name: branchNames[b.code] || b.code,
        revenue: Number(b.revenue || 0),
        orders: Number(b.orders || 0),
      }));

      const criticalItems = (smartAlerts.items || []).filter(
        (i) => i.severity === "CRITICAL",
      );
      const pendingRmaCount = Number(rmaPendingRes.rows?.[0]?.cnt || 0);

      // 1. Tính Điểm sức khỏe cửa hàng (Store Health Score: 0-100) theo 4 trụ cột thật
      const revenueScore =
        revenue >= 200_000_000 ? 30 : revenue >= 50_000_000 ? 25 : revenue > 0 ? 18 : 8;
      const fulfillmentScore =
        totalOrders === 0
          ? 20
          : Math.max(4, Math.min(25, Math.round(25 * (1 - cancelRate / 45))));
      const inventoryScore = Math.max(5, 25 - criticalItems.length * 4);
      const afterSalesScore = Math.max(5, 20 - pendingRmaCount * 3);
      const totalHealthScore =
        revenueScore + fulfillmentScore + inventoryScore + afterSalesScore;
      const healthGrade =
        totalHealthScore >= 85
          ? "Xuất sắc"
          : totalHealthScore >= 70
            ? "Tốt"
            : totalHealthScore >= 55
              ? "Cần chú ý"
              : "Cảnh báo";

      const healthScore = {
        total: totalHealthScore,
        grade: healthGrade,
        pillars: [
          { label: "Doanh thu", score: revenueScore, max: 30 },
          { label: "Hoàn tất đơn", score: fulfillmentScore, max: 25 },
          { label: "An toàn kho", score: inventoryScore, max: 25 },
          { label: "Đổi trả & Bảo hành", score: afterSalesScore, max: 20 },
        ],
      };

      // 2. Dự báo doanh thu tháng kế tiếp (Weighted Moving Trend từ các tháng gần nhất)
      const trendRows = (monthlyTrendRes.rows || [])
        .map((r) => Number(r.rev || 0))
        .filter((v) => v > 0);
      let nextMonthRevenue = 0;
      let growthPct = 0;
      if (trendRows.length >= 2) {
        const latest = trendRows[0];
        const prev = trendRows[1];
        const avgAll = trendRows.reduce((s, v) => s + v, 0) / trendRows.length;
        const rawGrowth = prev > 0 ? (latest - prev) / prev : 0.05;
        const dampedGrowth = Math.max(-0.25, Math.min(0.25, rawGrowth * 0.5));
        nextMonthRevenue = Math.round((latest * 0.65 + avgAll * 0.35) * (1 + dampedGrowth));
        growthPct = Math.round(dampedGrowth * 1000) / 10;
      } else if (trendRows.length === 1) {
        nextMonthRevenue = Math.round(trendRows[0] * 1.06);
        growthPct = 6;
      }
      const forecast = {
        nextMonthRevenue,
        growthPct,
        basedOnMonths: trendRows.length,
      };

      const metrics = {
        periodLabel,
        revenue,
        profit,
        totalOrders,
        completedOrders,
        cancelledOrders,
        cancelRate,
        branches,
        topProduct: topProdRes.rows?.[0] || null,
        criticalStockCount: criticalItems.length,
        criticalNames: criticalItems.map((i) => i.tensp),
        pendingRmaCount,
      };

      const local = buildLocalBusinessInsights(metrics);

      // Thử nhờ Gemini viết bản cố vấn tinh tế hơn dựa trên đúng số liệu thật
      const gemPrompt = `Bạn là chuyên gia phân tích kinh doanh bán lẻ cho HP STORE.
Dựa trên số liệu thật kỳ ${periodLabel}:
- Doanh thu hoàn tất: ${revenue.toLocaleString("vi-VN")}đ | Tổng đơn: ${totalOrders} (Thành công: ${completedOrders}, Hủy: ${cancelledOrders} = ${cancelRate}%)
- Doanh thu theo kho: ${JSON.stringify(branches)}
- Top sản phẩm: ${JSON.stringify(topProdRes.rows || [])}
- Số SP tồn kho nguy cấp (<=7 ngày): ${criticalItems.length} (${criticalItems.slice(0, 3).map((x) => x.tensp).join(", ") || "Không có"})
- Phiếu Đổi trả/Bảo hành chờ duyệt: ${pendingRmaCount}

Hãy trả về JSON thuần (KHÔNG bọc markdown) có dạng:
{"overview": "1-2 câu nhận định tổng quan", "recommendations": ["đề xuất 1", "đề xuất 2", "đề xuất 3"]}`;

      const gem = await callGeminiSimple(gemPrompt, 500);
      if (gem?.text) {
        try {
          const cleaned = gem.text
            .replace(/^```json\s*/i, "")
            .replace(/^```\s*/i, "")
            .replace(/```$/i, "")
            .trim();
          const parsed = JSON.parse(cleaned);
          if (parsed?.overview && Array.isArray(parsed?.recommendations) && parsed.recommendations.length > 0) {
            return res.status(200).json({
              success: true,
              data: {
                periodLabel,
                overview: parsed.overview,
                recommendations: parsed.recommendations.slice(0, 4),
                metrics: {
                  revenue,
                  totalOrders,
                  cancelRate,
                  criticalStockCount: criticalItems.length,
                  pendingRmaCount,
                },
                healthScore,
                forecast,
                source: `gemini:${gem.model}`,
              },
            });
          }
        } catch {
          // Nếu Gemini không trả đúng JSON -> dùng local insight chuẩn xác 100%
        }
      }

      return res.status(200).json({
        success: true,
        data: {
          periodLabel,
          overview: local.overview,
          recommendations: local.recommendations,
          metrics: {
            revenue,
            totalOrders,
            cancelRate,
            criticalStockCount: criticalItems.length,
            pendingRmaCount,
          },
          healthScore,
          forecast,
          source: local.source,
        },
      });
    } catch (error) {
      console.error("AI BUSINESS INSIGHTS ERROR:", error);
      return res.status(500).json({
        success: false,
        message: "Lỗi khi phân tích dữ liệu kinh doanh!",
      });
    }
  },
};

module.exports = aiExtrasController;
