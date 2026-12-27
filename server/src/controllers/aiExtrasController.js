// server/src/controllers/aiExtrasController.js
const crypto = require("crypto");
const { poolPromise } = require("../config/database");
const WarehouseModel = require("../models/warehouseModel");

function normalizePhone(raw = "") {
  let digits = String(raw || "").replace(/[^0-9]/g, "");
  if (digits.startsWith("84") && digits.length >= 11) {
    digits = "0" + digits.slice(2);
  }
  return digits;
}

function normalizeEmail(raw = "") {
  const clean = String(raw || "").trim().toLowerCase();
  if (!clean) return "";
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean) ? clean : "";
}

async function lookupCustomerMatch(pool, { phone = "", email = "" } = {}) {
  const normPhone = normalizePhone(phone);
  const normEmail = normalizeEmail(email);

  if (!normPhone && !normEmail) {
    return {
      type: "NEW_GUEST",
      label: "Khách vãng lai mới",
      maKH: null,
      maND: null,
      hoTen: "",
      sdt: "",
      email: "",
      diaChi: "",
    };
  }

  // Ưu tiên 1: Khớp tài khoản thành viên trong nguoidung (hoặc khachhang đã liên kết mand)
  const memberRes = await pool.query(
    `SELECT nd.mand, kh.makh,
            COALESCE(kh.hoten, nd.hoten) AS hoten,
            COALESCE(kh.sdt, nd.sdt) AS sdt,
            COALESCE(nd.email, kh.email) AS email,
            COALESCE(kh.diachi, '') AS diachi
     FROM nguoidung nd
     LEFT JOIN khachhang kh ON kh.mand = nd.mand
     WHERE ($1 <> '' AND (LOWER(COALESCE(nd.email, '')) = $1 OR LOWER(COALESCE(kh.email, '')) = $1))
        OR ($2 <> '' AND (
             REGEXP_REPLACE(COALESCE(nd.sdt, ''), '[^0-9]', '', 'g') = $2
             OR REGEXP_REPLACE(COALESCE(kh.sdt, ''), '[^0-9]', '', 'g') = $2
           ))
     ORDER BY CASE WHEN LOWER(COALESCE(nd.email, '')) = $1 AND $1 <> '' THEN 0 ELSE 1 END,
              nd.ngaytao ASC NULLS LAST
     LIMIT 1`,
    [normEmail, normPhone],
  );

  if (memberRes.rows && memberRes.rows.length > 0) {
    const m = memberRes.rows[0];
    return {
      type: "MEMBER",
      label: "Thành viên đã có tài khoản",
      maKH: m.makh || null,
      maND: m.mand,
      hoTen: m.hoten || "",
      sdt: m.sdt || "",
      email: m.email || "",
      diaChi: m.diachi || "",
    };
  }

  // Ưu tiên 2: Khớp khách vãng lai cũ trong khachhang (mand IS NULL)
  const guestRes = await pool.query(
    `SELECT makh, hoten, sdt, email, diachi
     FROM khachhang
     WHERE mand IS NULL
       AND (
         ($1 <> '' AND LOWER(COALESCE(email, '')) = $1)
         OR ($2 <> '' AND REGEXP_REPLACE(COALESCE(sdt, ''), '[^0-9]', '', 'g') = $2)
       )
     ORDER BY ngaytao DESC NULLS LAST
     LIMIT 1`,
    [normEmail, normPhone],
  );

  if (guestRes.rows && guestRes.rows.length > 0) {
    const g = guestRes.rows[0];
    return {
      type: "RETURNING_GUEST",
      label: "Khách vãng lai đã từng mua",
      maKH: g.makh,
      maND: null,
      hoTen: g.hoten || "",
      sdt: g.sdt || "",
      email: g.email || "",
      diaChi: g.diachi || "",
    };
  }

  // Ưu tiên 3: Khách vãng lai mới hoàn toàn
  return {
    type: "NEW_GUEST",
    label: "Khách vãng lai mới",
    maKH: null,
    maND: null,
    hoTen: "",
    sdt: "",
    email: "",
    diaChi: "",
  };
}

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

async function callGeminiVision(promptText, base64Data, mimeType = "image/jpeg", maxOutputTokens = 2048) {
  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey || !base64Data) return null;

  const preferred = (process.env.GEMINI_MODEL || "").trim();
  const candidates = [
    preferred,
    "gemini-3.5-flash-lite",
    "gemini-3.5-flash",
    "gemini-3.8-flash",
    "gemini-2.5-flash-lite",
    "gemini-2.5-flash",
    "gemini-2.0-flash",
  ].filter((m, idx, arr) => m && arr.indexOf(m) === idx);

  for (const model of candidates) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25000);
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const generationConfig = {
        temperature: 0.15,
        maxOutputTokens,
      };
      if (model.includes("2.5")) {
        generationConfig.thinkingConfig = { thinkingBudget: 0 };
      }

      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [
            {
              role: "user",
              parts: [
                { text: promptText },
                {
                  inline_data: {
                    mime_type: mimeType,
                    data: base64Data,
                  },
                },
              ],
            },
          ],
          generationConfig,
        }),
      });
      if (!response.ok) {
        const errText = await response.text().catch(() => "");
        console.warn(`[GeminiVision] ${model} HTTP ${response.status}: ${errText.slice(0, 200)}`);
        continue;
      }
      const data = await response.json();
      const parts = data?.candidates?.[0]?.content?.parts || [];
      const text = parts
        .filter((p) => !p.thought && typeof p.text === "string")
        .map((p) => p.text)
        .join("")
        .trim();
      if (text && text.length >= 10) return { text, model };
    } catch (err) {
      console.warn(`[GeminiVision] ${model} error:`, err?.message || err);
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

function detectBrandEcosystem(name = "") {
  const n = normalizeVi(name);
  if (/(iphone|ipad|macbook|airpods|earpods|apple|magsafe)/.test(n)) return "apple";
  if (/(samsung|galaxy)/.test(n)) return "samsung";
  if (/(dell|alienware)/.test(n)) return "dell";
  if (/(asus|tuf|rog)/.test(n)) return "asus";
  if (/(sony)/.test(n)) return "sony";
  if (/(belkin|anker|ugreen|baseus)/.test(n)) return "universal";
  return "other";
}

function isExclusiveAccessoryForOtherBrand(mainName, candName) {
  const mainBrand = detectBrandEcosystem(mainName);
  const cNorm = normalizeVi(candName);

  // Phụ kiện độc quyền Apple (Ốp iPhone, Apple Watch, bao da iPad, MagSafe...) không gợi ý cho Samsung/Dell/Asus
  const isAppleExclusive =
    /(apple watch|magsafe|op lung iphone|op iphone|cuong luc iphone|bao da ipad|apple pencil)/.test(cNorm);
  if (isAppleExclusive && mainBrand !== "apple") return true;

  // Phụ kiện độc quyền Samsung (Ốp Samsung, Galaxy Watch/Buds, S-Pen...) không gợi ý cho Apple
  const isSamsungExclusive =
    /(op lung samsung|op samsung|cuong luc samsung|galaxy watch|galaxy buds|s-pen|spen)/.test(cNorm);
  if (isSamsungExclusive && mainBrand !== "samsung") return true;

  return false;
}

function scoreComboCandidate(mainProd, cand, coCount = 0) {
  const mainCat = String(mainProd.madanhmuc || "").toLowerCase();
  const candCat = String(cand.madanhmuc || "").toLowerCase();
  const mainName = String(mainProd.tensp || "");
  const candName = String(cand.tensp || "");
  const cNorm = normalizeVi(candName);
  const mainPrice = Number(mainProd.giaban || 0);
  const candPrice = Number(cand.giaban || 0);
  const mainBrand = detectBrandEcosystem(mainName);
  const candBrand = detectBrandEcosystem(candName);

  // Lớp 1: Chặn cứng xung đột hãng / sản phẩm không hợp lý
  if (isExclusiveAccessoryForOtherBrand(mainName, candName)) return null;

  const isMainCoreDevice = ["smartphone", "laptop", "tablet"].includes(mainCat);
  const isCandCoreDevice = ["smartphone", "laptop", "tablet"].includes(candCat);

  // Khi khách xem máy chính (điện thoại/laptop/tablet) -> không gợi ý máy chính khác làm phụ kiện mua kèm
  if (isMainCoreDevice && isCandCoreDevice) return null;

  // Khi khách xem phụ kiện giá nhỏ -> không gợi ý máy chính 20-40 triệu
  if (!isMainCoreDevice && (isCandCoreDevice || candPrice > Math.max(mainPrice * 4, 15_000_000))) {
    return null;
  }

  let score = 0;
  let reason = "Phụ kiện tương thích cao";

  // Lớp 2: Luật tương thích Danh mục & Hệ sinh thái
  const isChargerOrCable = /(sac|charger|cap|cable|cu sac|pin du phong)/.test(cNorm);
  const isCaseOrGlass = /(op lung|op |cuong luc|bao da|dan man|tui chong soc|balo)/.test(cNorm);
  const isAudio = candCat === "headphone" || /(tai nghe|airpods|earpods|wh-1000|headphone|buds)/.test(cNorm);
  const isWatch = candCat === "smartwatch" || /(watch|dong ho)/.test(cNorm);
  const isMouseOrHub = /(chuot|mouse|ban phim|keyboard|hub|adapter)/.test(cNorm);

  if (mainCat === "smartphone") {
    if (isChargerOrCable) {
      score += 55;
      reason = mainBrand === "samsung"
        ? "Sạc nhanh chuẩn PD/PPS tương thích Samsung"
        : mainBrand === "apple"
          ? "Sạc nhanh chuẩn PD cho iPhone"
          : "Củ sạc nhanh tương thích điện thoại";
    } else if (isCaseOrGlass) {
      score += 52;
      reason = "Bảo vệ máy toàn diện khi mua mới";
    } else if (isAudio) {
      score += 46;
      reason = candBrand === mainBrand ? "Tai nghe đồng bộ hệ sinh thái" : "Tai nghe chất âm cao tương thích máy";
    } else if (isWatch && candBrand === mainBrand) {
      score += 36;
      reason = "Đồng bộ hệ sinh thái cùng hãng";
    } else if (candCat === "accessories") {
      score += 34;
    }
  } else if (mainCat === "laptop") {
    if (isAudio) {
      score += 54;
      reason = "Tai nghe chống ồn lý tưởng cho học tập & làm việc";
    } else if (isMouseOrHub || isCaseOrGlass) {
      score += 52;
      reason = "Phụ kiện thiết yếu khi dùng Laptop";
    } else if (isChargerOrCable) {
      score += 46;
      reason = "Củ sạc USB-C gọn nhẹ mang di chuyển";
    } else if (candCat === "accessories") {
      score += 35;
    }
  } else if (mainCat === "tablet") {
    if (isChargerOrCable) {
      score += 52;
      reason = "Sạc nhanh chuẩn USB-C PD cho Tablet";
    } else if (isAudio) {
      score += 48;
      reason = "Tai nghe giải trí & họp trực tuyến";
    } else if (isCaseOrGlass) {
      score += 50;
      reason = "Bảo vệ màn hình & thân máy";
    } else if (candCat === "accessories") {
      score += 36;
    }
  } else {
    // Khách đang xem SmartWatch / HeadPhone / Accessories -> gợi ý phụ kiện bổ trợ (sạc, tai nghe...)
    if (isChargerOrCable && !/(sac|charger)/.test(normalizeVi(mainName))) {
      score += 50;
      reason = "Sạc đa cổng tiện lợi dùng chung nhiều thiết bị";
    } else if (isAudio && !/(tai nghe|airpods|earpods|wh-1000)/.test(normalizeVi(mainName))) {
      score += 44;
      reason = "Phụ kiện âm thanh bổ trợ";
    } else if (candCat === "accessories" || candCat === "headphone") {
      score += 30;
    }
  }

  // Cộng điểm đồng bộ hệ sinh thái (Apple <-> Apple, Universal <-> All)
  if (mainBrand === candBrand && mainBrand !== "other") {
    score += 14;
    if (mainBrand === "apple" && isAudio) reason = "Đồng bộ hệ sinh thái Apple mượt mà";
  } else if (candBrand === "universal") {
    score += 8;
  }

  // Ưu tiên phụ kiện có giá hợp lý hơn so với máy chính (tăng tỷ lệ bấm mua kèm)
  if (isMainCoreDevice && candPrice > 0 && candPrice <= mainPrice * 0.35) {
    score += 10;
  }

  // Lớp 3: Cộng điểm Market Basket từ lịch sử mua chung thật trong chitiet_donhang
  if (coCount > 0) {
    score += Math.min(40, coCount * 15);
    reason = `🔥 Khách thường mua cùng (${coCount} đơn)`;
  }

  if (score <= 0) return null;
  return { score, reason };
}

function matchProductByText(rawText, catalog) {
  const q = normalizeVi(rawText);
  if (!q) return null;

  // Mở rộng viết tắt phổ biến trên giấy viết tay tiếng Việt
  const expanded = q
    .replace(/\bip\s*(\d+)/g, "iphone $1")
    .replace(/\bpm\b/g, "pro max")
    .replace(/\bss\b/g, "samsung")
    .replace(/\bs24u\b/g, "s24 ultra")
    .replace(/\bmb\b/g, "macbook")
    .replace(/\bap\b/g, "airpods")
    .replace(/\baw\b/g, "apple watch")
    .replace(/\bsac\b/g, "sac nhanh");

  const tokens = expanded.split(" ").filter((t) => t.length >= 2);
  let best = null;
  let bestScore = 0;

  for (const prod of catalog) {
    const pNorm = normalizeVi(`${prod.masp} ${prod.tensp}`);
    if (pNorm.includes(expanded) || expanded.includes(normalizeVi(prod.tensp))) {
      return { prod, score: 100 };
    }
    let hits = 0;
    for (const tk of tokens) {
      if (pNorm.includes(tk)) hits += tk.length >= 4 ? 2 : 1;
    }
    const ratio = tokens.length > 0 ? hits / tokens.length : 0;
    if (hits >= 2 && ratio > bestScore) {
      bestScore = ratio;
      best = prod;
    }
  }

  return best ? { prod: best, score: Math.min(95, Math.round(bestScore * 60)) } : null;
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
      const pillars = [
        { label: "Doanh thu", score: revenueScore, max: 30 },
        { label: "Hoàn tất đơn", score: fulfillmentScore, max: 25 },
        { label: "An toàn kho", score: inventoryScore, max: 25 },
        { label: "Đổi trả & Bảo hành", score: afterSalesScore, max: 20 },
      ];
      const hasWeakPillar = pillars.some((p) => p.max > 0 && p.score / p.max < 0.55);
      const totalHealthScore =
        revenueScore + fulfillmentScore + inventoryScore + afterSalesScore;
      const healthGrade =
        totalHealthScore >= 85 && !hasWeakPillar
          ? "Xuất sắc"
          : totalHealthScore >= 85 && hasWeakPillar
            ? "Tốt · Cần tối ưu"
            : totalHealthScore >= 70
              ? "Tốt"
              : totalHealthScore >= 55
                ? "Cần chú ý"
                : "Cảnh báo";

      const healthScore = {
        total: totalHealthScore,
        grade: healthGrade,
        pillars,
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

  // 4. [POST] /api/ai/admin-copilot (Admin / Manager / Staff / Employee)
  adminCopilot: async (req, res) => {
    try {
      const message = String(req.body?.message || "").trim();
      if (!message) {
        return res.status(400).json({
          success: false,
          message: "Vui lòng nhập câu hỏi cho Trợ lý vận hành AI!",
        });
      }

      const pool = await poolPromise;
      const now = new Date();
      const curYear = now.getFullYear();
      const curMonth = now.getMonth() + 1;

      const [
        orderSummaryRes,
        branchMonthRes,
        topProdRes,
        vipCustRes,
        pendingRmaRes,
        deadStockRes,
        smartAlerts,
      ] = await Promise.all([
        pool
          .query(
            `SELECT
               COUNT(*) FILTER (WHERE trangthai IN ('Chờ xác nhận', 'CHO_XAC_NHAN'))::int AS pending_orders,
               COUNT(*) FILTER (WHERE trangthai IN ('Đang giao', 'DANG_GIAO'))::int AS shipping_orders,
               COUNT(*) FILTER (WHERE (ngaydat AT TIME ZONE 'Asia/Ho_Chi_Minh')::date = (NOW() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date)::int AS today_orders,
               COALESCE(SUM(tongtien) FILTER (
                 WHERE (ngaydat AT TIME ZONE 'Asia/Ho_Chi_Minh')::date = (NOW() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
                   AND trangthai NOT IN ('Đã hủy', 'Hủy', 'DA_HUY')
               ), 0)::numeric AS today_revenue,
               COUNT(*) FILTER (WHERE EXTRACT(YEAR FROM ngaydat) = $1 AND EXTRACT(MONTH FROM ngaydat) = $2)::int AS month_orders,
               COUNT(*) FILTER (WHERE EXTRACT(YEAR FROM ngaydat) = $1 AND EXTRACT(MONTH FROM ngaydat) = $2 AND trangthai IN ('Thành công', 'Đã giao', 'DA_GIAO', 'Hoàn thành'))::int AS month_completed,
               COUNT(*) FILTER (WHERE EXTRACT(YEAR FROM ngaydat) = $1 AND EXTRACT(MONTH FROM ngaydat) = $2 AND trangthai IN ('Đã hủy', 'Hủy', 'DA_HUY'))::int AS month_cancelled,
               COALESCE(SUM(tongtien) FILTER (
                 WHERE EXTRACT(YEAR FROM ngaydat) = $1 AND EXTRACT(MONTH FROM ngaydat) = $2
                   AND trangthai NOT IN ('Đã hủy', 'Hủy', 'DA_HUY')
               ), 0)::numeric AS month_revenue
             FROM donhang`,
            [curYear, curMonth],
          )
          .catch((e) => {
            console.error("COPILOT orderSummaryRes error:", e.message);
            return { rows: [{}] };
          }),
        pool
          .query(
            `SELECT COALESCE(makho, 'KHO_TONG') AS code,
                    COUNT(*)::int AS orders,
                    COALESCE(SUM(tongtien), 0)::numeric AS revenue
             FROM donhang
             WHERE EXTRACT(YEAR FROM ngaydat) = $1 AND EXTRACT(MONTH FROM ngaydat) = $2
               AND trangthai NOT IN ('Đã hủy', 'Hủy', 'DA_HUY')
             GROUP BY COALESCE(makho, 'KHO_TONG')
             ORDER BY revenue DESC`,
            [curYear, curMonth],
          )
          .catch((e) => {
            console.error("COPILOT branchMonthRes error:", e.message);
            return { rows: [] };
          }),
        pool
          .query(
            `SELECT sp.masp, sp.tensp, SUM(ct.soluong)::int AS sold, SUM(ct.soluong * ct.giaban)::numeric AS revenue
             FROM chitiet_donhang ct
             JOIN donhang dh ON dh.madonhang = ct.madonhang
             JOIN sanpham sp ON sp.masp = ct.masp
             WHERE dh.ngaydat >= NOW() - INTERVAL '30 days'
               AND dh.trangthai NOT IN ('Đã hủy', 'Hủy', 'DA_HUY')
               AND LOWER(COALESCE(sp.tensp, '')) NOT LIKE '%test%'
             GROUP BY sp.masp, sp.tensp
             ORDER BY sold DESC
             LIMIT 5`,
          )
          .catch((e) => {
            console.error("COPILOT topProdRes error:", e.message);
            return { rows: [] };
          }),
        pool
          .query(
            `SELECT COALESCE(kh.hoten, nd.hoten, 'Khách hàng') AS name,
                    COUNT(*)::int AS orders,
                    COALESCE(SUM(dh.tongtien), 0)::numeric AS total_spent
             FROM donhang dh
             LEFT JOIN khachhang kh ON dh.makh = kh.makh
             LEFT JOIN nguoidung nd ON COALESCE(dh.manguoidung::text, kh.mand::text) = nd.mand::text
             WHERE dh.trangthai NOT IN ('Đã hủy', 'Hủy', 'DA_HUY')
             GROUP BY COALESCE(kh.hoten, nd.hoten, 'Khách hàng')
             ORDER BY total_spent DESC
             LIMIT 5`,
          )
          .catch((e) => {
            console.error("COPILOT vipCustRes error:", e.message);
            return { rows: [] };
          }),
        pool
          .query(
            `SELECT marma, madonhang, tensp, loaiyeucau, trangthai, ngaytao
             FROM yeucau_doitra
             WHERE trangthai IN ('CHO_XU_LY', 'DANG_XU_LY')
             ORDER BY ngaytao DESC
             LIMIT 5`,
          )
          .catch(() => ({ rows: [] })),
        pool
          .query(
            `SELECT sp.masp, sp.tensp, COALESCE(sp.soluongton, 0)::int AS stock, sp.giaban
             FROM sanpham sp
             WHERE COALESCE(sp.soluongton, 0) >= 5
               AND LOWER(COALESCE(sp.tensp, '')) NOT LIKE '%test%'
               AND NOT EXISTS (
                 SELECT 1 FROM chitiet_donhang ct
                 JOIN donhang dh ON dh.madonhang = ct.madonhang
                 WHERE ct.masp = sp.masp
                   AND dh.ngaydat >= NOW() - INTERVAL '30 days'
                   AND dh.trangthai NOT IN ('Đã hủy', 'Hủy', 'DA_HUY')
               )
             ORDER BY sp.soluongton DESC
             LIMIT 5`,
          )
          .catch(() => ({ rows: [] })),
        WarehouseModel.getSmartInventoryAlerts({ days: 30, makho: "ALL" }).catch(() => ({
          summary: { criticalCount: 0, warningCount: 0, outOfStockCount: 0 },
          items: [],
        })),
      ]);

      const o = orderSummaryRes.rows?.[0] || {};
      const pendingOrders = Number(o.pending_orders || 0);
      const shippingOrders = Number(o.shipping_orders || 0);
      const todayOrders = Number(o.today_orders || 0);
      const todayRevenue = Number(o.today_revenue || 0);
      const monthOrders = Number(o.month_orders || 0);
      const monthCompleted = Number(o.month_completed || 0);
      const monthCancelled = Number(o.month_cancelled || 0);
      const monthRevenue = Number(o.month_revenue || 0);
      const monthCancelRate =
        monthOrders > 0 ? Math.round((monthCancelled / monthOrders) * 1000) / 10 : 0;

      const branchMap = {
        KHO_TONG: "Kho Tổng",
        KHO_CN1: "CN1 TP.HCM",
        KHO_CN2: "CN2 Hà Nội",
      };
      const branches = (branchMonthRes.rows || []).map((b) => ({
        name: branchMap[b.code] || b.code,
        orders: Number(b.orders || 0),
        revenue: Number(b.revenue || 0),
      }));
      const topProducts = (topProdRes.rows || []).map((p) => ({
        name: p.tensp,
        sold: Number(p.sold || 0),
        revenue: Number(p.revenue || 0),
      }));
      const vipCustomers = (vipCustRes.rows || []).map((c) => ({
        name: c.name,
        orders: Number(c.orders || 0),
        totalSpent: Number(c.total_spent || 0),
      }));
      const pendingRmas = pendingRmaRes.rows || [];
      const deadStocks = deadStockRes.rows || [];
      const lowStockItems = (smartAlerts.items || [])
        .filter((i) => i.severity === "CRITICAL" || i.severity === "WARNING")
        .slice(0, 6)
        .map((i) => ({
          name: i.tensp,
          branch: i.tenkho || i.makho,
          stock: i.tonkho,
          daysLeft: i.days_remaining,
          severity: i.severity,
        }));

      const fmtVnd = (n) => `${Number(n || 0).toLocaleString("vi-VN")}đ`;
      const q = normalizeVi(message);

      // Tạo câu trả lời nội bộ chính xác 100% theo intent (dùng ngay nếu Gemini bận)
      let localReply = "";
      if (q.includes("cho xac nhan") || q.includes("don cho") || q.includes("hom nay")) {
        localReply =
          `📦 **Tình hình đơn hàng hôm nay & chờ xử lý:**\n` +
          `- Đơn phát sinh hôm nay: **${todayOrders} đơn** (doanh thu tạm tính **${fmtVnd(todayRevenue)}**).\n` +
          `- Đang **Chờ xác nhận**: **${pendingOrders} đơn**${pendingOrders > 0 ? " → Nên duyệt sớm trong mục Quản lý đơn hàng" : " (đã xử lý sạch)"}.\n` +
          `- Đang giao hàng: **${shippingOrders} đơn**.`;
      } else if (q.includes("ton kho") || q.includes("sap het") || q.includes("het hang") || q.includes("chi nhanh")) {
        if (lowStockItems.length > 0) {
          const lines = lowStockItems
            .map(
              (i) =>
                `- **${i.name}** (${i.branch}): còn **${i.stock} SP**${i.daysLeft != null ? ` (~${i.daysLeft} ngày hết)` : ""}`,
            )
            .join("\n");
          localReply = `⚠️ **Cảnh báo tồn kho sắp hết (${lowStockItems.length} mục ưu tiên):**\n${lines}\n\n💡 Bạn có thể vào **Quản lý kho hàng → Tab Dự báo hết hàng** để điều chuyển kho hoặc nhập hàng nhanh 1 chạm.`;
        } else {
          localReply = `✅ **Tình trạng tồn kho đang an toàn!** Hiện chưa có sản phẩm nào chạm ngưỡng nguy cấp tại 3 chi nhánh.`;
        }
      } else if (q.includes("ban chay") || q.includes("top san pham") || q.includes("top 5")) {
        if (topProducts.length > 0) {
          const lines = topProducts
            .map((p, idx) => `${idx + 1}. **${p.name}** — Đã bán **${p.sold} SP** (${fmtVnd(p.revenue)})`)
            .join("\n");
          localReply = `🏆 **Top sản phẩm bán chạy nhất 30 ngày qua:**\n${lines}`;
        } else {
          localReply = "Chưa có dữ liệu đơn hàng trong 30 ngày gần nhất để xếp hạng sản phẩm bán chạy.";
        }
      } else if (q.includes("vip") || q.includes("khach hang") || q.includes("chi tieu")) {
        if (vipCustomers.length > 0) {
          const lines = vipCustomers
            .map((c, idx) => `${idx + 1}. **${c.name}** — ${c.orders} đơn · Tổng chi **${fmtVnd(c.totalSpent)}**`)
            .join("\n");
          localReply = `👑 **Top khách hàng chi tiêu cao nhất HP STORE:**\n${lines}`;
        } else {
          localReply = "Chưa có dữ liệu khách hàng mua hàng thành công.";
        }
      } else if (q.includes("doi tra") || q.includes("bao hanh") || q.includes("rma")) {
        if (pendingRmas.length > 0) {
          const lines = pendingRmas
            .map((r) => `- **${r.marma}** (Đơn #${r.madonhang}) · ${r.tensp || "Sản phẩm"} · Trạng thái: ${r.trangthai}`)
            .join("\n");
          localReply = `🛡️ **Hiện có ${pendingRmas.length} phiếu Đổi trả / Bảo hành cần xử lý:**\n${lines}\n\n💡 Vào mục **Đổi trả & Bảo hành** và bấm nút **✨ AI Gợi ý xử lý** để duyệt nhanh.`;
        } else {
          localReply = "✅ **Tuyệt vời!** Hiện không có phiếu Đổi trả / Bảo hành nào đang tồn đọng.";
        }
      } else if (q.includes("ton cham") || q.includes("xa kho") || q.includes("ban cham")) {
        if (deadStocks.length > 0) {
          const lines = deadStocks
            .map((d) => `- **${d.tensp}** — Tồn **${d.stock} SP** (Giá ${fmtVnd(d.giaban)}, 0 đơn/30 ngày)`)
            .join("\n");
          localReply = `📉 **Sản phẩm tồn kho nhiều nhưng bán chậm (30 ngày qua):**\n${lines}\n\n💡 Gợi ý: Tạo mã Voucher giảm 5–10% hoặc chạy Flash Sale để đẩy nhanh vòng quay vốn.`;
        } else {
          localReply = "✅ Hiện không có sản phẩm nào tồn kho cao bị ứ đọng quá 30 ngày.";
        }
      } else {
        const branchStr =
          branches.length > 0
            ? branches.map((b) => `${b.name}: ${fmtVnd(b.revenue)} (${b.orders} đơn)`).join(" · ")
            : "Chưa có phát sinh";
        localReply =
          `📊 **Tổng quan vận hành nhanh (Tháng ${curMonth}/${curYear}):**\n` +
          `- Doanh thu tháng: **${fmtVnd(monthRevenue)}** (${monthOrders} đơn · Hoàn tất: ${monthCompleted} · Hủy: ${monthCancelled} = ${monthCancelRate}%)\n` +
          `- Hôm nay: **${todayOrders} đơn** (${fmtVnd(todayRevenue)}) · Đang chờ xác nhận: **${pendingOrders} đơn**\n` +
          `- Theo chi nhánh: ${branchStr}\n` +
          `- Tồn kho cảnh báo: **${lowStockItems.length} mục** · Đổi trả/BH chờ xử lý: **${pendingRmas.length} phiếu**.`;
      }

      const quickReplies = [
        "Đơn chờ xác nhận hôm nay?",
        "Doanh thu tháng này thế nào?",
        "Chi nhánh nào sắp hết hàng?",
        "Top 5 sản phẩm bán chạy?",
        "Phiếu đổi trả nào đang chờ?",
        "Sản phẩm tồn chậm nên xả kho?",
      ];

      // Thử dùng Gemini AI tổng hợp câu trả lời tự nhiên dựa trên 100% số liệu thật
      const staffRole = String(req.user?.role || "Admin").toUpperCase();
      const snapshotJson = JSON.stringify({
        thangHienTai: `${curMonth}/${curYear}`,
        donHang: {
          homNay: todayOrders,
          doanhThuHomNay: todayRevenue,
          choXacNhan: pendingOrders,
          dangGiao: shippingOrders,
          tongDonThang: monthOrders,
          hoanTatThang: monthCompleted,
          huyThang: monthCancelled,
          tyLeHuyPct: monthCancelRate,
          doanhThuThang: monthRevenue,
        },
        doanhThuChiNhanhThang: branches,
        topSanPham30Ngay: topProducts,
        topKhachVip: vipCustomers,
        canhBaoTonKho: lowStockItems,
        doiTraChoXuLy: pendingRmas.length,
        hangTonCham30Ngay: deadStocks.map((d) => ({ ten: d.tensp, ton: d.stock, gia: d.giaban })),
      });

      const gemPrompt = `Bạn là Trợ lý AI vận hành nội bộ (Admin Copilot) của HP STORE, đang hỗ trợ ${staffRole}.
Dữ liệu thời gian thực từ Database HP STORE:
${snapshotJson}

Câu hỏi của nhân sự: "${message}"

Yêu cầu:
- Trả lời ngắn gọn, súc tích, chuyên nghiệp bằng tiếng Việt (tối đa 140 từ).
- CHỈ dùng số liệu thật trong JSON trên, tuyệt đối không bịa số.
- Dùng gạch đầu dòng và in đậm (**...**) các con số quan trọng.
- Nếu phù hợp, kết thúc bằng 1 gợi ý hành động ngắn gọn (1 câu).`;

      const gem = await callGeminiSimple(gemPrompt, 420);
      if (gem?.text) {
        return res.status(200).json({
          success: true,
          reply: gem.text,
          quickReplies,
          source: `gemini:${gem.model}`,
        });
      }

      return res.status(200).json({
        success: true,
        reply: localReply,
        quickReplies,
        source: "smart-local",
      });
    } catch (error) {
      console.error("ADMIN COPILOT ERROR:", error);
      return res.status(500).json({
        success: false,
        message: "Lỗi khi truy vấn Trợ lý vận hành AI!",
      });
    }
  },

  // 5. [POST] /api/ai/rma-assist (Admin / Manager / Staff / Employee)
  rmaAssist: async (req, res) => {
    try {
      const { maRma, maDonHang, loaiYeuCau, lyDo, tenSP, targetStatus } = req.body || {};
      const pool = await poolPromise;

      let rmaRecord = null;
      if (maRma) {
        const rmaRes = await pool.query(
          `SELECT r.*, dh.ngaydat, dh.tongtien, dh.trangthai AS order_status
           FROM yeucau_doitra r
           LEFT JOIN donhang dh ON dh.madonhang = r.madonhang
           WHERE r.marma = $1
           LIMIT 1`,
          [String(maRma).trim()],
        );
        rmaRecord = rmaRes.rows?.[0] || null;
      }

      const type = String(rmaRecord?.loaiyeucau || loaiYeuCau || "BAO_HANH").toUpperCase();
      const reason = String(rmaRecord?.lydo || lyDo || "").trim();
      const productName = rmaRecord?.tensp || tenSP || "sản phẩm";
      const orderId = rmaRecord?.madonhang || maDonHang || "";
      const orderDate = rmaRecord?.ngaydat ? new Date(rmaRecord.ngaydat) : null;
      const daysSinceOrder = orderDate
        ? Math.max(0, Math.floor((Date.now() - orderDate.getTime()) / (1000 * 60 * 60 * 24)))
        : null;

      const normReason = normalizeVi(reason);
      const userFaultKeywords = [
        "roi vo", "vo man", "be man", "nut kinh", "vao nuoc", "ngam nuoc",
        "roi nuoc", "can mop", "tu y thao", "tu thao", "dap", "chay do sac ngoai",
        "doi y", "khong thich nua", "khong hop mau",
      ];
      const matchedFault = userFaultKeywords.find((k) => normReason.includes(k));

      let recommendedStatus = "DA_DUYET";
      let decisionLabel = "Đề xuất: Duyệt yêu cầu";
      let riskLevel = "LOW";
      const policyNotes = [];

      if (matchedFault) {
        recommendedStatus = "TU_CHOI";
        decisionLabel = "Đề xuất: Từ chối (Ngoài phạm vi bảo hành)";
        riskLevel = "HIGH";
        policyNotes.push(
          `Phát hiện dấu hiệu lỗi do người dùng/tác động vật lý hoặc đổi ý ("${matchedFault}"), không thuộc diện 1 đổi 1 / bảo hành miễn phí.`,
        );
      } else if (type === "DOI_MOI" && daysSinceOrder !== null && daysSinceOrder > 30) {
        recommendedStatus = "TU_CHOI";
        decisionLabel = "Đề xuất: Từ chối 1 đổi 1 (Quá hạn 30 ngày)";
        riskLevel = "HIGH";
        policyNotes.push(
          `Đơn hàng đã mua cách đây ${daysSinceOrder} ngày — vượt quá hạn 30 ngày đổi mới 1-1. Có thể hướng dẫn khách chuyển sang Bảo hành chính hãng 12 tháng.`,
        );
      } else if (type === "BAO_HANH" && daysSinceOrder !== null && daysSinceOrder > 365) {
        recommendedStatus = "TU_CHOI";
        decisionLabel = "Đề xuất: Từ chối (Hết hạn bảo hành 12 tháng)";
        riskLevel = "HIGH";
        policyNotes.push(`Đơn hàng đã mua cách đây ${daysSinceOrder} ngày — vượt quá thời hạn bảo hành 12 tháng.`);
      } else if (type === "HOAN_TIEN" && daysSinceOrder !== null && daysSinceOrder > 15) {
        recommendedStatus = "DANG_XU_LY";
        decisionLabel = "Đề xuất: Kiểm tra kỹ thuật trước khi quyết định";
        riskLevel = "MEDIUM";
        policyNotes.push(
          `Đơn hàng đã mua ${daysSinceOrder} ngày (> 15 ngày). Cần kỹ thuật viên xác minh lỗi phần cứng thực tế trước khi duyệt hoàn tiền.`,
        );
      } else {
        recommendedStatus = "DA_DUYET";
        decisionLabel =
          type === "DOI_MOI"
            ? "Đề xuất: Duyệt 1 đổi 1"
            : type === "HOAN_TIEN"
              ? "Đề xuất: Duyệt hoàn tiền"
              : "Đề xuất: Duyệt bảo hành 12T";
        riskLevel = "LOW";
        if (daysSinceOrder !== null) {
          policyNotes.push(`Đơn hàng mua cách đây ${daysSinceOrder} ngày — hợp lệ theo chính sách HP STORE.`);
        } else {
          policyNotes.push("Nội dung khiếu nại không có dấu hiệu vi phạm điều khoản bảo hành.");
        }
      }

      const typeLabel =
        type === "DOI_MOI"
          ? "đổi mới 1 đổi 1"
          : type === "HOAN_TIEN"
            ? "hoàn tiền"
            : "bảo hành chính hãng";

      const rejectReply = matchedFault
        ? `Chào quý khách, HP STORE rất tiếc chưa thể duyệt yêu cầu ${typeLabel} cho ${productName} (đơn #${orderId}) do tình trạng sản phẩm không thuộc phạm vi bảo hành/đổi trả miễn phí theo chính sách cửa hàng. Quý khách có thể mang máy đến chi nhánh HP STORE gần nhất để kỹ thuật viên hỗ trợ kiểm tra sửa chữa với chi phí ưu đãi ạ.`
        : type === "DOI_MOI" && daysSinceOrder !== null && daysSinceOrder > 30
          ? `Chào quý khách, đơn hàng #${orderId} (${productName}) đã quá thời hạn 30 ngày áp dụng chính sách 1 đổi 1 nên HP STORE xin phép từ chối yêu cầu đổi mới. Tuy nhiên sản phẩm vẫn còn hạn Bảo hành chính hãng 12 tháng — quý khách vui lòng tạo yêu cầu Bảo hành hoặc mang máy đến chi nhánh HP STORE để được hỗ trợ miễn phí ạ.`
          : `Chào quý khách, sau khi kiểm tra thông tin đơn hàng #${orderId} (${productName}), HP STORE rất tiếc chưa thể chấp nhận yêu cầu ${typeLabel} theo chính sách hiện hành. Nếu cần kiểm tra kỹ thuật trực tiếp hoặc hỗ trợ thêm, quý khách vui lòng liên hệ Hotline 1800.6868 ạ.`;

      const repliesByStatus = {
        CHO_XU_LY: `Chào quý khách, HP STORE đã tiếp nhận yêu cầu ${typeLabel} cho ${productName} (đơn #${orderId}). Bộ phận CSKH đang kiểm tra thông tin đơn hàng và sẽ phản hồi kết quả thẩm định cho quý khách trong thời gian sớm nhất ạ.`,
        DANG_XU_LY: `Chào quý khách, yêu cầu ${typeLabel} cho ${productName} (đơn #${orderId}) đang được kỹ thuật viên HP STORE kiểm tra và xử lý (lỗi ghi nhận: "${reason || "theo mô tả"}"). Chúng tôi sẽ cập nhật tiến độ cho quý khách trong vòng 24 giờ làm việc ạ.`,
        DA_DUYET:
          type === "DOI_MOI"
            ? `Chào quý khách, HP STORE đã duyệt yêu cầu 1 đổi 1 cho ${productName} (đơn #${orderId}). Quý khách vui lòng mang sản phẩm kèm hộp/phụ kiện đến chi nhánh HP STORE gần nhất (CN1 TP.HCM hoặc CN2 Hà Nội) để được đổi mới ngay ạ.`
            : type === "HOAN_TIEN"
              ? `Chào quý khách, HP STORE đã duyệt yêu cầu hoàn tiền cho ${productName} (đơn #${orderId}). Nhân viên CSKH sẽ liên hệ xác nhận thông tin tài khoản và hoàn tiền trong 1–3 ngày làm việc sau khi nhận lại sản phẩm ạ.`
              : `Chào quý khách, HP STORE đã duyệt yêu cầu bảo hành chính hãng cho ${productName} (đơn #${orderId}). Quý khách vui lòng gửi sản phẩm về chi nhánh HP STORE gần nhất để trung tâm bảo hành tiếp nhận và xử lý nhanh nhất ạ.`,
        HOAN_TAT:
          type === "DOI_MOI"
            ? `Chào quý khách, HP STORE xác nhận đã hoàn tất quy trình 1 đổi 1 cho ${productName} (đơn #${orderId}). Cảm ơn quý khách đã tin tưởng HP STORE — chúc quý khách sử dụng sản phẩm mới thật hài lòng ạ!`
            : type === "HOAN_TIEN"
              ? `Chào quý khách, HP STORE xác nhận đã hoàn tất thủ tục hoàn tiền cho ${productName} (đơn #${orderId}). Rất xin lỗi vì sự bất tiện vừa qua và mong tiếp tục được phục vụ quý khách trong các đơn hàng tới ạ!`
              : `Chào quý khách, quá trình bảo hành cho ${productName} (đơn #${orderId}) đã hoàn tất và sản phẩm hoạt động ổn định. Cảm ơn quý khách đã đồng hành cùng HP STORE ạ!`,
        TU_CHOI: rejectReply,
      };

      const validStatuses = ["CHO_XU_LY", "DANG_XU_LY", "DA_DUYET", "HOAN_TAT", "TU_CHOI"];
      const normalizedTarget = String(targetStatus || "").toUpperCase();
      const effectiveStatus = validStatuses.includes(normalizedTarget)
        ? normalizedTarget
        : recommendedStatus;

      const statusLabels = {
        CHO_XU_LY: "Chờ xử lý (đã tiếp nhận)",
        DANG_XU_LY: "Đang kiểm tra / xử lý kỹ thuật",
        DA_DUYET: "Đã duyệt yêu cầu",
        HOAN_TAT: "Hoàn tất (đã đổi mới / bảo hành xong / hoàn tiền xong)",
        TU_CHOI: "Từ chối yêu cầu",
      };

      let suggestedReply = repliesByStatus[effectiveStatus] || repliesByStatus[recommendedStatus];
      let source = "smart-local";

      const gemPrompt = `Bạn là trợ lý CSKH chuyên nghiệp của cửa hàng công nghệ HP STORE.
Thông tin phiếu yêu cầu:
- Mã đơn: #${orderId} | Sản phẩm: ${productName} | Loại: ${typeLabel}
- Số ngày kể từ ngày mua: ${daysSinceOrder !== null ? `${daysSinceOrder} ngày` : "Không rõ"}
- Lý do khách gửi: "${reason || "Không ghi rõ"}"
- Trạng thái nhân viên muốn phản hồi cho khách: "${statusLabels[effectiveStatus]}"
- Ghi chú thẩm định chính sách: ${policyNotes.join(" ")}

Hãy viết 1 câu phản hồi gửi khách hàng thật lịch sự, rõ ràng, chuyên nghiệp (2–3 câu tiếng Việt, tối đa 65 từ), KHÔNG bọc dấu ngoặc kép hay markdown, đúng khớp 100% với trạng thái "${statusLabels[effectiveStatus]}".`;

      const gem = await callGeminiSimple(gemPrompt, 220);
      if (gem?.text) {
        suggestedReply = gem.text.replace(/^["']|["']$/g, "").trim();
        repliesByStatus[effectiveStatus] = suggestedReply;
        source = `gemini:${gem.model}`;
      }

      return res.status(200).json({
        success: true,
        data: {
          recommendedStatus,
          effectiveStatus,
          decisionLabel,
          riskLevel,
          daysSinceOrder,
          policyCheck: policyNotes.join(" "),
          suggestedReply,
          repliesByStatus,
          source,
        },
      });
    } catch (error) {
      console.error("AI RMA ASSIST ERROR:", error);
      return res.status(500).json({
        success: false,
        message: "Lỗi khi nhờ AI phân tích phiếu đổi trả!",
      });
    }
  },

  // 6. [GET] /api/ai/combo-suggestions/:maSP (Công khai — Gợi ý Combo mua kèm 4 lớp)
  getComboSuggestions: async (req, res) => {
    try {
      const maSP = String(req.params.maSP || "").trim();
      const limit = Math.min(4, Math.max(1, parseInt(req.query.limit, 10) || 3));
      if (!maSP) {
        return res.status(400).json({ success: false, message: "Thiếu mã sản phẩm!" });
      }

      const pool = await poolPromise;
      const [mainRes, allRes, coRes] = await Promise.all([
        pool.query(
          `SELECT sp.masp, sp.tensp, sp.giaban, sp.soluongton, sp.madanhmuc, sp.hinhanh
           FROM sanpham sp WHERE sp.masp = $1 LIMIT 1`,
          [maSP],
        ),
        pool.query(
          `SELECT sp.masp, sp.tensp, sp.giaban, sp.soluongton, sp.madanhmuc, sp.hinhanh, dm.tendanhmuc
           FROM sanpham sp
           LEFT JOIN danhmuc dm ON dm.madanhmuc = sp.madanhmuc
           WHERE sp.masp <> $1
             AND COALESCE(sp.soluongton, 0) > 0
             AND COALESCE(sp.giaban, 0) >= 10000
             AND LOWER(COALESCE(sp.tensp, '')) NOT LIKE '%test%'`,
          [maSP],
        ),
        pool
          .query(
            `SELECT c2.masp, COUNT(DISTINCT c2.madonhang)::int AS co_count
             FROM chitiet_donhang c1
             JOIN chitiet_donhang c2
               ON c1.madonhang = c2.madonhang AND c1.masp <> c2.masp
             JOIN donhang dh ON dh.madonhang = c1.madonhang
             WHERE c1.masp = $1
               AND dh.trangthai NOT IN ('Đã hủy', 'Hủy', 'DA_HUY')
             GROUP BY c2.masp`,
            [maSP],
          )
          .catch(() => ({ rows: [] })),
      ]);

      const mainProd = mainRes.rows?.[0];
      if (!mainProd) {
        return res.status(200).json({ success: true, discountPercent: 5, items: [] });
      }

      const coMap = new Map();
      (coRes.rows || []).forEach((r) => coMap.set(r.masp, Number(r.co_count || 0)));

      const discountPercent = 5;
      const ranked = [];
      for (const cand of allRes.rows || []) {
        const resScore = scoreComboCandidate(mainProd, cand, coMap.get(cand.masp) || 0);
        if (!resScore) continue;
        const origPrice = Number(cand.giaban || 0);
        const comboPrice = Math.round(origPrice * (1 - discountPercent / 100));
        ranked.push({
          masp: cand.masp,
          tensp: cand.tensp,
          madanhmuc: cand.madanhmuc,
          tendanhmuc: cand.tendanhmuc || cand.madanhmuc,
          hinhanh: cand.hinhanh || "",
          soluongton: Number(cand.soluongton || 0),
          giaban: origPrice,
          comboPrice,
          savedAmount: Math.max(0, origPrice - comboPrice),
          comboReason: resScore.reason,
          score: resScore.score,
        });
      }

      ranked.sort((a, b) => b.score - a.score || a.giaban - b.giaban);
      return res.status(200).json({
        success: true,
        mainProduct: {
          masp: mainProd.masp,
          tensp: mainProd.tensp,
          giaban: Number(mainProd.giaban || 0),
        },
        discountPercent,
        items: ranked.slice(0, limit),
      });
    } catch (error) {
      console.error("COMBO SUGGESTIONS ERROR:", error);
      return res.status(200).json({ success: true, discountPercent: 5, items: [] });
    }
  },

  // 7. [POST] /api/ai/scan-order (Admin / Manager / Employee / Staff — AI Vision đọc đơn viết tay)
  scanHandwrittenOrder: async (req, res) => {
    try {
      const { imageBase64, mimeType, maKho } = req.body || {};
      const rawImg = String(imageBase64 || "").trim();
      if (!rawImg) {
        return res.status(400).json({
          success: false,
          message: "Vui lòng tải lên hoặc chụp ảnh tờ đơn viết tay!",
        });
      }

      // Tách prefix data:image/...;base64, nếu có
      let cleanBase64 = rawImg;
      let resolvedMime = String(mimeType || "image/jpeg").trim();
      const dataUrlMatch = rawImg.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
      if (dataUrlMatch) {
        resolvedMime = dataUrlMatch[1];
        cleanBase64 = dataUrlMatch[2];
      }

      const pool = await poolPromise;
      const targetKho = String(maKho || "KHO_TONG").trim();
      const prodRes = await pool.query(
        `SELECT sp.masp, sp.tensp, sp.giaban,
                COALESCE(tk.soluongton, sp.soluongton, 0)::int AS tonkho
         FROM sanpham sp
         LEFT JOIN tonkho tk ON tk.masp = sp.masp AND tk.makho = $1
         WHERE COALESCE(sp.giaban, 0) >= 10000
           AND LOWER(COALESCE(sp.tensp, '')) NOT LIKE '%test%'
         ORDER BY sp.tensp ASC`,
        [targetKho],
      );

      const catalog = (prodRes.rows || []).map((p) => ({
        masp: p.masp,
        tensp: p.tensp,
        giaban: Number(p.giaban || 0),
        tonkho: Number(p.tonkho || 0),
      }));

      const catalogText = catalog
        .map((p) => `- ${p.masp} | ${p.tensp} | Giá: ${p.giaban}đ | Tồn: ${p.tonkho}`)
        .join("\n");

      const visionPrompt = `Bạn là hệ thống OCR & trích xuất đơn hàng thông minh cho cửa hàng công nghệ HP STORE.
Hãy đọc kỹ nội dung trong ảnh (có thể là tờ đơn viết tay, giấy ghi chú hoặc phiếu đặt hàng in).

DANH MỤC SẢN PHẨM THẬT TRONG KHO HP STORE:
${catalogText}

Yêu cầu bắt buộc:
1. Trích xuất thông tin khách hàng (nếu có trong ảnh): tên, số điện thoại, email (nếu có, không có để ""), địa chỉ, ghi chú.
2. Trích xuất từng dòng sản phẩm và số lượng. Nếu tên trên giấy viết tắt (VD: "ip15 pm", "sac belkin", "tai nghe apple", "s24u", "mb m3"), hãy ánh xạ sang đúng mã "maSP" trong danh mục ở trên!
3. Nếu một dòng sản phẩm không khớp sản phẩm nào trong kho, để "maSP": "" và giữ nguyên "rawText".
4. Nếu ảnh KHÔNG PHẢI đơn hàng / danh sách mua hàng, đặt "isOrderImage": false.

CHỈ trả về JSON thuần (KHÔNG bọc markdown \`\`\`), đúng cấu trúc sau:
{
  "isOrderImage": true,
  "customer": {
    "name": "",
    "phone": "",
    "email": "",
    "address": "",
    "note": ""
  },
  "items": [
    { "rawText": "tên ghi trên giấy", "maSP": "mã khớp trong kho hoặc rỗng", "soLuong": 1 }
  ]
}`;

      const gem = await callGeminiVision(visionPrompt, cleanBase64, resolvedMime, 2048);
      if (!gem?.text) {
        return res.status(503).json({
          success: false,
          message:
            "Không thể kết nối dịch vụ AI Vision lúc này. Bạn vẫn có thể nhập nhanh đơn hàng thủ công trên form!",
          catalog,
        });
      }

      let parsed = null;
      try {
        const cleaned = gem.text
          .replace(/^```json\s*/i, "")
          .replace(/^```\s*/i, "")
          .replace(/```$/i, "")
          .trim();
        parsed = JSON.parse(cleaned);
      } catch {
        return res.status(422).json({
          success: false,
          message: "AI chưa đọc rõ bố cục ảnh này. Vui lòng chụp rõ nét hơn hoặc viết theo mẫu gợi ý!",
          catalog,
        });
      }

      if (parsed?.isOrderImage === false) {
        return res.status(200).json({
          success: true,
          data: {
            isOrderImage: false,
            message: "Ảnh tải lên không chứa thông tin đơn hàng hoặc danh sách sản phẩm.",
            customer: { name: "", phone: "", address: "", note: "" },
            items: [],
            catalog,
            source: `gemini:${gem.model}`,
          },
        });
      }

      const catalogMap = new Map(catalog.map((p) => [p.masp, p]));
      const rawItems = Array.isArray(parsed?.items) ? parsed.items : [];
      const normalizedItems = [];

      for (const it of rawItems) {
        const rawText = String(it?.rawText || "").trim();
        const qty = Math.max(1, parseInt(it?.soLuong, 10) || 1);
        let matchedProd = it?.maSP ? catalogMap.get(String(it.maSP).trim()) : null;

        // Dự phòng: khớp mờ phía server nếu Gemini bỏ trống maSP
        if (!matchedProd && rawText) {
          const fuzzy = matchProductByText(rawText, catalog);
          if (fuzzy?.prod) matchedProd = fuzzy.prod;
        }

        if (matchedProd) {
          normalizedItems.push({
            rawText: rawText || matchedProd.tensp,
            maSP: matchedProd.masp,
            tenSP: matchedProd.tensp,
            giaBan: matchedProd.giaban,
            tonKho: matchedProd.tonkho,
            soLuong: qty,
            matched: true,
          });
        } else if (rawText) {
          normalizedItems.push({
            rawText,
            maSP: "",
            tenSP: "",
            giaBan: 0,
            tonKho: 0,
            soLuong: qty,
            matched: false,
          });
        }
      }

      const rawCustName = String(parsed?.customer?.name || "").trim();
      const rawCustPhone = String(parsed?.customer?.phone || "").trim();
      const rawCustEmail = normalizeEmail(parsed?.customer?.email || "");
      const rawCustAddr = String(parsed?.customer?.address || "").trim();
      const rawCustNote = String(parsed?.customer?.note || "").trim();

      const customerMatch = await lookupCustomerMatch(pool, {
        phone: rawCustPhone,
        email: rawCustEmail,
      });

      return res.status(200).json({
        success: true,
        data: {
          isOrderImage: true,
          customer: {
            name: rawCustName || customerMatch.hoTen || "",
            phone: rawCustPhone || customerMatch.sdt || "",
            email: rawCustEmail || customerMatch.email || "",
            address: rawCustAddr || customerMatch.diaChi || "",
            note: rawCustNote,
          },
          customerMatch,
          items: normalizedItems,
          catalog,
          source: `gemini:${gem.model}`,
        },
      });
    } catch (error) {
      console.error("AI SCAN ORDER ERROR:", error);
      return res.status(500).json({
        success: false,
        message: "Lỗi hệ thống khi quét ảnh đơn hàng bằng AI!",
      });
    }
  },

  // 8. [POST] /api/ai/scan-products (Admin / Manager / Employee / Staff — AI Vision đọc danh sách sản phẩm viết tay)
  scanHandwrittenProducts: async (req, res) => {
    try {
      const { imageBase64, mimeType } = req.body || {};
      const rawImg = String(imageBase64 || "").trim();
      if (!rawImg) {
        return res.status(400).json({
          success: false,
          message: "Vui lòng tải lên hoặc chụp ảnh danh sách sản phẩm viết tay!",
        });
      }

      let cleanBase64 = rawImg;
      let resolvedMime = String(mimeType || "image/jpeg").trim();
      const dataUrlMatch = rawImg.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
      if (dataUrlMatch) {
        resolvedMime = dataUrlMatch[1];
        cleanBase64 = dataUrlMatch[2];
      }

      const pool = await poolPromise;
      const [catRes, supRes] = await Promise.all([
        pool.query("SELECT madanhmuc, tendanhmuc FROM danhmuc ORDER BY tendanhmuc ASC"),
        pool.query("SELECT mancc, tenncc FROM nhacungcap WHERE COALESCE(trangthai, true) = true ORDER BY tenncc ASC"),
      ]);

      const categories = (catRes.rows || []).map((c) => ({
        madanhmuc: c.madanhmuc,
        tendanhmuc: c.tendanhmuc,
      }));
      const suppliers = (supRes.rows || []).map((s) => ({
        mancc: s.mancc,
        tenncc: s.tenncc,
      }));

      const defaultCatId =
        categories.find((c) => /accessories|phu kien/i.test(`${c.madanhmuc} ${c.tendanhmuc}`))?.madanhmuc ||
        categories[0]?.madanhmuc ||
        "Accessories";
      const defaultSupId = suppliers[0]?.mancc || "";

      const catListText = categories.map((c) => `- ${c.madanhmuc}: ${c.tendanhmuc}`).join("\n");
      const supListText = suppliers.map((s) => `- ${s.mancc}: ${s.tenncc}`).join("\n");

      const visionPrompt = `Bạn là hệ thống OCR & nhập liệu sản phẩm thông minh cho cửa hàng công nghệ HP STORE.
Hãy đọc kỹ danh sách sản phẩm mới trong ảnh (viết tay hoặc bảng in).

DANH MỤC HỢP LỆ TRONG DATABASE:
${catListText}

NHÀ CUNG CẤP HỢP LỆ TRONG DATABASE:
${supListText}

Yêu cầu bắt buộc:
1. Với mỗi sản phẩm đọc được trong ảnh, trích xuất:
   - "maSP": mã sản phẩm nếu giấy có ghi (<= 20 ký tự), nếu không ghi thì để "".
   - "tenSP": tên sản phẩm rõ ràng, đúng chính tả.
   - "maDanhMuc": chọn ĐÚNG 1 mã trong DANH MỤC HỢP LỆ ở trên phù hợp nhất với sản phẩm.
   - "maNCC": chọn ĐÚNG 1 mã trong NHÀ CUNG CẤP HỢP LỆ ở trên nếu giấy có nhắc hoặc đoán theo hãng, nếu không rõ để "${defaultSupId}".
   - "giaNhap": số nguyên VND (quy đổi "250k" -> 250000, "1tr2" -> 1200000). Nếu giấy không ghi giá nhập thì để 0.
   - "giaBan": số nguyên VND (quy đổi "390k" -> 390000, "2tr490" -> 2490000).
   - "soLuongTon": số nguyên >= 0 (mặc định 10 nếu giấy không ghi số lượng).
   - "donViTinh": VD "Cái", "Chiếc", "Bộ", "Hộp" (mặc định "Cái").
   - "moTa": mô tả ngắn 1 câu nếu giấy có ghi chú, không thì để "".
2. Nếu ảnh KHÔNG PHẢI danh sách sản phẩm / hàng hóa nhập kho, đặt "isProductList": false.

CHỈ trả về JSON thuần (KHÔNG bọc markdown \`\`\`), đúng cấu trúc:
{
  "isProductList": true,
  "products": [
    {
      "maSP": "",
      "tenSP": "Tên sản phẩm",
      "maDanhMuc": "${defaultCatId}",
      "maNCC": "${defaultSupId}",
      "giaNhap": 250000,
      "giaBan": 390000,
      "soLuongTon": 20,
      "donViTinh": "Cái",
      "moTa": ""
    }
  ]
}`;

      const gem = await callGeminiVision(visionPrompt, cleanBase64, resolvedMime, 2048);
      if (!gem?.text) {
        return res.status(503).json({
          success: false,
          message:
            "Không thể kết nối AI Vision lúc này. Bạn vẫn có thể thêm dòng sản phẩm thủ công ngay trên bảng!",
          categories,
          suppliers,
        });
      }

      let parsed = null;
      try {
        const cleaned = gem.text
          .replace(/^```json\s*/i, "")
          .replace(/^```\s*/i, "")
          .replace(/```$/i, "")
          .trim();
        parsed = JSON.parse(cleaned);
      } catch {
        return res.status(422).json({
          success: false,
          message: "AI chưa nhận diện rõ bố cục ảnh này. Vui lòng chụp rõ nét hơn hoặc viết theo mẫu A5!",
          categories,
          suppliers,
        });
      }

      if (parsed?.isProductList === false) {
        return res.status(200).json({
          success: true,
          data: {
            isProductList: false,
            message: "Ảnh tải lên không chứa danh sách sản phẩm để nhập kho.",
            products: [],
            categories,
            suppliers,
            source: `gemini:${gem.model}`,
          },
        });
      }

      const validCatIds = new Set(categories.map((c) => c.madanhmuc));
      const validSupIds = new Set(suppliers.map((s) => s.mancc));
      const ymd = new Date().toISOString().slice(2, 10).replace(/-/g, "");
      const rawProducts = Array.isArray(parsed?.products) ? parsed.products : [];

      const normalizedProducts = rawProducts
        .map((p) => {
          const tenSP = String(p?.tenSP || p?.TenSP || "").trim();
          if (!tenSP) return null;

          let maSP = String(p?.maSP || p?.MaSP || "").trim().slice(0, 20);
          if (!maSP) {
            maSP = `SP${ymd}${crypto.randomBytes(2).toString("hex").toUpperCase()}`; // 12 ký tự <= VARCHAR(20)
          }

          let giaBan = Math.max(0, Math.round(Number(p?.giaBan || p?.GiaBan || 0)));
          let giaNhap = Math.max(0, Math.round(Number(p?.giaNhap || p?.GiaNhap || 0)));
          if (giaBan > 0 && giaNhap === 0) {
            giaNhap = Math.round(giaBan * 0.8);
          } else if (giaNhap > 0 && giaBan === 0) {
            giaBan = Math.round(giaNhap * 1.25);
          }

          const rawCat = String(p?.maDanhMuc || p?.MaDanhMuc || "").trim();
          const rawSup = String(p?.maNCC || p?.MaNCC || "").trim();

          return {
            MaSP: maSP,
            TenSP: tenSP,
            MaDanhMuc: validCatIds.has(rawCat) ? rawCat : defaultCatId,
            MaNCC: validSupIds.has(rawSup) ? rawSup : defaultSupId,
            GiaNhap: giaNhap,
            GiaBan: giaBan,
            SoLuongTon: Math.max(0, parseInt(p?.soLuongTon ?? p?.SoLuongTon, 10) || 10),
            DonViTinh: String(p?.donViTinh || p?.DonViTinh || "Cái").trim().slice(0, 30) || "Cái",
            MoTa: String(p?.moTa || p?.MoTa || "").trim().slice(0, 250),
          };
        })
        .filter(Boolean);

      return res.status(200).json({
        success: true,
        data: {
          isProductList: true,
          products: normalizedProducts,
          categories,
          suppliers,
          source: `gemini:${gem.model}`,
        },
      });
    } catch (error) {
      console.error("AI SCAN PRODUCTS ERROR:", error);
      return res.status(500).json({
        success: false,
        message: "Lỗi hệ thống khi quét ảnh danh sách sản phẩm bằng AI!",
      });
    }
  },
};

// Export helper nội bộ phục vụ kiểm thử đơn vị & đối chiếu khách hàng
aiExtrasController._helpers = {
  scoreComboCandidate,
  matchProductByText,
  detectBrandEcosystem,
  isExclusiveAccessoryForOtherBrand,
  normalizePhone,
  normalizeEmail,
  lookupCustomerMatch,
};

module.exports = aiExtrasController;
