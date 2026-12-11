// controllers/aiChatController.js
const jwt = require("jsonwebtoken");
const { poolPromise } = require("../config/database");
const VoucherModel = require("../models/voucherModel");

let lastGeminiStatus = { ok: null, model: null, error: null, at: null };

function findMentionedProductFromHistory(allProducts, history = []) {
  if (!Array.isArray(history) || history.length === 0) return null;
  // Quét từ tin nhắn gần nhất trở về trước để tìm tên sản phẩm bot hoặc khách vừa nhắc
  for (let i = history.length - 1; i >= 0; i--) {
    const textNorm = normalizeVi(history[i]?.text || "");
    if (!textNorm) continue;
    // Ưu tiên tên dài hơn trước để khớp chính xác nhất
    const sorted = [...allProducts].sort(
      (a, b) => String(b.tensp || "").length - String(a.tensp || "").length,
    );
    const match = sorted.find((p) => {
      const nameNorm = normalizeVi(p.tensp || "");
      return nameNorm.length >= 4 && textNorm.includes(nameNorm);
    });
    if (match) return match;
  }
  return null;
}

function isAffirmativeFollowUp(normMsg) {
  return (
    normMsg.length <= 65 &&
    /^(co|vang|ok|oke|duoc|dong y|tu van|noi them|xem them|chi tiet|gioi thieu|tu van giup|mong ban tu van|cho minh xem)/.test(
      normMsg,
    )
  );
}

function getOptionalUserId(req) {
  try {
    const authHeader = req.headers?.authorization || "";
    const token = authHeader.startsWith("Bearer ")
      ? authHeader.slice(7).trim()
      : "";
    if (!token || !process.env.JWT_SECRET) return null;
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const id = decoded?.id || decoded?.mand || decoded?.maND;
    return id ? String(id).trim() : null;
  } catch {
    return null;
  }
}

const STORE_POLICIES = `
- Tên cửa hàng: HP STORE (Hệ thống bán lẻ sản phẩm công nghệ chính hãng: Điện thoại, Laptop, Tablet, Tai nghe, Đồng hồ thông minh, Phụ kiện).
- Chi nhánh: Kho Tổng (Trụ sở Trung Tâm), CN1 TP. Hồ Chí Minh, CN2 Cầu Giấy - Hà Nội.
- Bảo hành: Chính hãng 12 tháng, 1 đổi 1 trong 30 ngày nếu lỗi nhà sản xuất.
- Giao hàng: Giao siêu tốc 2h nội thành TP.HCM & Hà Nội, miễn phí giao hàng cho đơn từ 300.000đ.
- Thanh toán: COD (nhận hàng trả tiền) hoặc Chuyển khoản QR VietQR; hỗ trợ trả góp 0%.
- Ưu đãi: Hỗ trợ mã giảm giá (Voucher) trực tiếp tại trang thanh toán và tích điểm HP Member.
`.trim();

const WEBSITE_USAGE_GUIDE = `
HƯỚNG DẪN SỬ DỤNG WEBSITE HP STORE:
1. Đăng ký & Đăng nhập: Bấm nút "Đăng nhập / Đăng ký" ở góc trên bên phải. Khi đăng ký, hệ thống gửi mã OTP 6 số về email để xác thực tài khoản (nhớ kiểm tra mục Spam nếu chưa thấy).
2. Tìm kiếm & Lọc sản phẩm: Gõ tên sản phẩm (không cần dấu) vào ô tìm kiếm trên Header, bấm Enter hoặc "Xem tất cả kết quả" để mở trang lọc theo Danh mục, Khoảng giá và Sắp xếp (Bán chạy / Giá tăng-giảm).
3. Yêu thích & Giỏ hàng đa thiết bị: Bấm biểu tượng Trái tim (❤️) để lưu sản phẩm yêu thích, bấm "Thêm vào giỏ" để đưa vào giỏ hàng — dữ liệu tự động đồng bộ theo tài khoản trên mọi thiết bị.
4. Áp mã giảm giá (Voucher) & Đặt hàng: Vào Giỏ hàng → chọn sản phẩm cần mua → bấm "Thanh toán". Tại trang Thanh toán, điền địa chỉ 3 cấp, nhập mã Voucher (hoặc bấm chọn các mã gợi ý như HPWELCOME10, HPSTORE200K), chọn hình thức COD hoặc Chuyển khoản QR (có nút Copy nhanh & Tải mã QR), rồi bấm "Xác nhận đặt hàng".
5. Theo dõi đơn hàng, Hủy đơn, Xuất hóa đơn & Mua lại: Bấm mục "Đơn hàng" trên Header để xem trạng thái đơn (hệ thống cũng gửi Email tự động ở 4 mốc: Đặt hàng, Đã xác nhận, Đang giao, Hoàn tất/Hủy). Đơn "Chờ xác nhận" có thể tự Hủy; đơn đã giao có thể bấm "Xuất hóa đơn" hoặc bấm "Mua lại" 1-click.
6. Đánh giá sản phẩm: Mở trang Chi tiết sản phẩm → kéo xuống mục "Đánh giá & Nhận xét" để chấm sao, viết bình luận (khách đã mua sẽ có huy hiệu "Đã mua tại HP STORE", có thể Sửa hoặc Xóa đánh giá của mình).
7. Cập nhật hồ sơ & Đổi/Quên mật khẩu: Vào "Hồ sơ" (bấm vào tên tài khoản trên Header) để sửa thông tin/địa chỉ hoặc đổi mật khẩu (xác thực 2 lớp bằng OTP email). Nếu quên mật khẩu, bấm "Quên mật khẩu" tại trang Đăng nhập.
`.trim();

const CATEGORY_DEFS = [
  {
    label: "Laptop",
    keys: ["laptop", "macbook", "may tinh xach tay", "notebook", "ultrabook", "book"],
    match: ["laptop", "macbook", "book"],
  },
  {
    label: "Điện thoại",
    keys: ["dien thoai", "smartphone", "iphone", "samsung", "galaxy s", "galaxy a", "xiaomi", "oppo"],
    match: ["dien thoai", "smartphone", "iphone", "galaxy s", "galaxy a", "galaxy z"],
  },
  {
    label: "Tai nghe",
    keys: ["tai nghe", "headphone", "airpods", "wh-1000", "earbuds"],
    match: ["tai nghe", "headphone", "airpods", "wh-1000", "sony wh"],
  },
  {
    label: "Đồng hồ thông minh",
    keys: ["dong ho", "smartwatch", "apple watch", "galaxy watch"],
    match: ["dong ho", "watch", "smartwatch"],
  },
  {
    label: "Máy tính bảng",
    keys: ["tablet", "ipad", "may tinh bang"],
    match: ["tablet", "ipad", "may tinh bang"],
  },
  {
    label: "Phụ kiện",
    keys: ["phu kien", "sac du phong", "cap sac", "op lung", "chuot", "ban phim"],
    match: ["phu kien", "accessor", "sac", "cap", "tai nghe"],
  },
];

function normalizeVi(str = "") {
  return String(str)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/\s+/g, " ")
    .trim();
}

function parsePriceIntent(normMsg) {
  let minPrice = null;
  let maxPrice = null;

  const toVnd = (numStr, unit) => {
    const num = parseFloat(String(numStr).replace(",", "."));
    if (Number.isNaN(num)) return null;
    if (!unit || unit.startsWith("tr") || unit === "m") return num * 1_000_000;
    if (unit === "k" || unit.startsWith("ng")) return num * 1_000;
    return num < 500 ? num * 1_000_000 : num;
  };

  const rangeMatch = normMsg.match(
    /tu\s*(\d+(?:[.,]\d+)?)\s*(tr|trieu|m|k|nghin)?\s*(?:den|toi|-)\s*(\d+(?:[.,]\d+)?)\s*(tr|trieu|m|k|nghin)?/,
  );
  if (rangeMatch) {
    minPrice = toVnd(rangeMatch[1], rangeMatch[2] || rangeMatch[4] || "tr");
    maxPrice = toVnd(rangeMatch[3], rangeMatch[4] || "tr");
    return { minPrice, maxPrice };
  }

  const maxMatch = normMsg.match(
    /(?:duoi|toi da|khong qua|nho hon|<)\s*(\d+(?:[.,]\d+)?)\s*(tr|trieu|m|k|nghin)?/,
  );
  if (maxMatch) {
    maxPrice = toVnd(maxMatch[1], maxMatch[2] || "tr");
  }

  const minMatch = normMsg.match(
    /(?:tren|hon|tu|lon hon|>)\s*(\d+(?:[.,]\d+)?)\s*(tr|trieu|m|k|nghin)?/,
  );
  if (minMatch) {
    minPrice = toVnd(minMatch[1], minMatch[2] || "tr");
  }

  if (minPrice === null && maxPrice === null) {
    const approxMatch = normMsg.match(
      /(?:tam|khoang|quanh)\s*(\d+(?:[.,]\d+)?)\s*(tr|trieu|m|k|nghin)?/,
    );
    if (approxMatch) {
      const center = toVnd(approxMatch[1], approxMatch[2] || "tr");
      if (center) {
        minPrice = Math.max(0, center * 0.75);
        maxPrice = center * 1.25;
      }
    }
  }

  return { minPrice, maxPrice };
}

function productMatchesCategory(product, catDef) {
  const catHaystack = normalizeVi(
    `${product.tendanhmuc || ""} ${product.madanhmuc || ""} ${product.tensp || ""}`,
  );
  return catDef.match.some((term) => catHaystack.includes(term));
}

function pickDiverseProducts(products, limit = 4) {
  const seenCats = new Set();
  const picked = [];
  for (const p of products) {
    const cat = String(p.tendanhmuc || p.madanhmuc || "other");
    if (!seenCats.has(cat)) {
      seenCats.add(cat);
      picked.push(p);
      if (picked.length >= limit) break;
    }
  }
  if (picked.length < limit) {
    for (const p of products) {
      if (!picked.includes(p)) {
        picked.push(p);
        if (picked.length >= limit) break;
      }
    }
  }
  return picked;
}

function selectRelevantProducts(allProducts, userMessage) {
  const normMsg = normalizeVi(userMessage);
  const { minPrice, maxPrice } = parsePriceIntent(normMsg);

  // Nhận diện ý định loại trừ / hỏi mở rộng ("ngoài laptop ra còn bán gì", "không phải điện thoại", "trừ tai nghe")
  const isExclusionQuery =
    /(?:ngoai\s+.+\s*ra|ngoai\s+|tru\s+|khong phai\s+|khac\s+|con ban\s+(?:nhung\s+)?gi|ban nhung gi|co nhung (?:loai|danh muc|mat hang) nao)/.test(
      normMsg,
    );

  const matchedCategories = CATEGORY_DEFS.filter((cat) =>
    cat.keys.some((k) => normMsg.includes(k)),
  );

  // Trường hợp 1: Khách hỏi "Ngoài X ra shop còn bán gì?" -> LOẠI TRỪ danh mục X, chọn đại diện các danh mục khác!
  if (isExclusionQuery) {
    let remaining = allProducts;
    if (matchedCategories.length > 0) {
      remaining = allProducts.filter(
        (p) => !matchedCategories.some((cat) => productMatchesCategory(p, cat)),
      );
    }
    if (minPrice !== null || maxPrice !== null) {
      remaining = remaining.filter((p) => {
        const price = Number(p.giaban || 0);
        if (minPrice !== null && price < minPrice) return false;
        if (maxPrice !== null && price > maxPrice) return false;
        return true;
      });
    }
    return {
      suggested: pickDiverseProducts(remaining, 4),
      categoryMatchedAll: remaining,
      matchedCategoryLabels: matchedCategories.map((c) => c.label),
      isExclusionQuery: true,
      relaxedPrice: false,
      priceIntent: { minPrice, maxPrice },
    };
  }

  // Trường hợp 2: Khách hỏi rõ 1 hoặc nhiều danh mục cụ thể (VD: "laptop dưới 30 triệu") -> LỌC CHẶT đúng danh mục đó
  let poolByCategory = allProducts;
  if (matchedCategories.length > 0) {
    poolByCategory = allProducts.filter((p) =>
      matchedCategories.some((cat) => productMatchesCategory(p, cat)),
    );
  }

  // Lọc chặt theo khoảng giá nếu khách nêu tầm giá
  let poolByPrice = poolByCategory;
  let relaxedPrice = false;
  if (minPrice !== null || maxPrice !== null) {
    const strictPriceMatches = poolByCategory.filter((p) => {
      const price = Number(p.giaban || 0);
      if (minPrice !== null && price < minPrice) return false;
      if (maxPrice !== null && price > maxPrice) return false;
      return true;
    });
    poolByPrice = strictPriceMatches;
    if (strictPriceMatches.length === 0) {
      relaxedPrice = true;
    }
  }

  const stopWords = new Set([
    "toi", "minh", "ban", "cho", "hoi", "mua", "can", "tim", "xem", "co",
    "khong", "nao", "gia", "bao", "nhieu", "tu", "van", "giup", "duoi",
    "tren", "trieu", "dong", "vnd", "san", "pham", "may", "loai", "tot",
    "nhat", "va", "voi", "hay", "la", "cua", "tai", "shop", "hp", "store",
    "so", "sanh", "re", "dat", "cao", "thap", "chay", "hot", "moi",
    "nhung", "cac", "cai", "chiec", "tam", "khoang", "da", "nua",
    "hom", "nay", "ngay", "mai", "qua", "the", "sao", "nhu", "thoi", "tiet",
    "troi", "nang", "gio", "lanh", "nong", "lam", "gi", "dau", "khi", "ma",
    "vi", "de", "duoc", "rat", "qua", "nhieu", "it", "nguoi", "biet", "noi",
    "chuyen", "ke", "xem", "thu", "an", "uong", "di", "choi", "phim", "nhac",
  ]);

  const tokens = normMsg
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 2 && !stopWords.has(w));

  const hasWord = (text, word) => {
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`).test(text);
  };

  const GENERIC_CATEGORY_TOKENS = new Set([
    "laptop", "notebook", "ultrabook", "book",
    "dien", "thoai", "smartphone", "phone",
    "tai", "nghe", "headphone", "earbuds",
    "dong", "ho", "smartwatch", "watch",
    "tablet", "bang", "phu", "kien", "accessor",
  ]);

  let anyDirectNameMatch = false;
  let anySpecificNameMatch = false;
  const scored = poolByPrice.map((p) => {
    const nameNorm = normalizeVi(p.tensp || "");
    const catNorm = normalizeVi(`${p.tendanhmuc || ""} ${p.madanhmuc || ""}`);
    const descNorm = normalizeVi(p.mota || "");
    let score = 0;
    let specificNameScore = 0;
    for (const tk of tokens) {
      if (hasWord(nameNorm, tk)) {
        score += 15;
        anyDirectNameMatch = true;
        if (!GENERIC_CATEGORY_TOKENS.has(tk)) {
          specificNameScore += 15;
          anySpecificNameMatch = true;
        }
      } else if (hasWord(catNorm, tk)) {
        score += 8;
        anyDirectNameMatch = true;
      } else if (tk.length >= 4 && hasWord(descNorm, tk)) {
        score += 4;
      }
    }
    if (Number(p.soluongton || 0) > 0) score += 2;
    return { product: p, score, specificNameScore };
  });

  // Nếu khách nêu rõ tên hãng / dòng máy cụ thể (VD: iPhone, Samsung, MacBook, Dell...)
  // và có sản phẩm khớp tên -> lọc chặt chỉ giữ đúng các sản phẩm khớp hãng/dòng đó
  const candidatePool = anySpecificNameMatch
    ? scored.filter((x) => x.specificNameScore > 0)
    : scored;

  const wantsCheapest = /re nhat|gia thap|tiet kiem/.test(normMsg);
  const wantsExpensive = /dat nhat|cao cap|flagship|xin nhat/.test(normMsg);
  const wantsBestSeller = /ban chay|noi bat|hot|pho bien|nhieu nguoi mua/.test(normMsg);

  candidatePool.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (wantsCheapest) return Number(a.product.giaban) - Number(b.product.giaban);
    if (wantsExpensive) return Number(b.product.giaban) - Number(a.product.giaban);
    if (wantsBestSeller) return Number(b.product.tongdaban || 0) - Number(a.product.tongdaban || 0);
    return Number(b.product.tongdaban || 0) - Number(a.product.tongdaban || 0);
  });

  const KNOWN_TECH_BRANDS = [
    { key: "iphone", label: "iPhone" },
    { key: "samsung", label: "Samsung" },
    { key: "xiaomi", label: "Xiaomi" },
    { key: "oppo", label: "OPPO" },
    { key: "vivo", label: "Vivo" },
    { key: "realme", label: "Realme" },
    { key: "nokia", label: "Nokia" },
    { key: "sony", label: "Sony" },
    { key: "macbook", label: "MacBook" },
    { key: "ipad", label: "iPad" },
    { key: "airpods", label: "AirPods" },
    { key: "dell", label: "Dell" },
    { key: "asus", label: "ASUS" },
    { key: "acer", label: "Acer" },
    { key: "lenovo", label: "Lenovo" },
    { key: "msi", label: "MSI" },
    { key: "garmin", label: "Garmin" },
  ];

  const requestedBrand = KNOWN_TECH_BRANDS.find((b) => hasWord(normMsg, b.key)) || null;
  const missingBrand =
    requestedBrand && !anySpecificNameMatch ? requestedBrand.label : null;

  const hasDirectMatch =
    anyDirectNameMatch ||
    matchedCategories.length > 0 ||
    Boolean(minPrice || maxPrice) ||
    Boolean(requestedBrand) ||
    wantsCheapest ||
    wantsExpensive ||
    wantsBestSeller;

  return {
    suggested: candidatePool.slice(0, 4).map((x) => x.product),
    categoryMatchedAll: anySpecificNameMatch
      ? candidatePool.map((x) => x.product)
      : poolByCategory,
    matchedCategoryLabels: matchedCategories.map((c) => c.label),
    isExclusionQuery: false,
    relaxedPrice,
    priceIntent: { minPrice, maxPrice },
    hasDirectMatch,
    anySpecificNameMatch,
    missingBrand,
  };
}

// 🟢 Nhận diện nhu cầu sử dụng (Gaming / Văn phòng - Học tập / Chụp ảnh - Quay phim)
function detectUsageNeed(normMsg) {
  if (
    /\b(gaming|choi game|game|fps|lien minh|valorant|pubg|genshin|card roi|rtx|gtx|do hoa|render|3d|stream)\b/.test(
      normMsg,
    )
  ) {
    return {
      key: "gaming",
      label: "Gaming / Chơi game & Đồ họa",
      adviceSummary:
        "ưu tiên hiệu năng xử lý mạnh, tản nhiệt ổn định và khả năng chạy mượt game/tác vụ nặng",
      boostKeywords: [
        "gaming", "tuf", "rog", "legion", "nitro", "victus", "msi", "rtx", "gtx",
        "hz", "pro max", "ultra", "snapdragon", "a17", "a18", "m3", "m4", "hieu nang",
      ],
      preferCategories: ["laptop", "dien thoai", "phone"],
    };
  }
  if (
    /\b(chup anh|chup hinh|camera|quay phim|vlog|tiktok|selfie|chan dung|zoom|quay video|nhiep anh)\b/.test(
      normMsg,
    )
  ) {
    return {
      key: "chup_anh",
      label: "Chụp ảnh / Quay phim & Sáng tạo nội dung",
      adviceSummary:
        "ưu tiên cụm camera sắc nét, chống rung tốt, màu sắc chân thực và quay video ổn định",
      boostKeywords: [
        "iphone", "pro", "ultra", "samsung", "galaxy", "s24", "s25", "s23",
        "camera", "pixel", "xiaomi", "oppo", "vivo", "chup", "quay",
      ],
      preferCategories: ["dien thoai", "phone", "smartphone"],
    };
  }
  if (
    /\b(van phong|hoc tap|sinh vien|lam viec|word|excel|powerpoint|office|hoc online|lap trinh|code|mong nhe|pin trau|di hoc|cong so)\b/.test(
      normMsg,
    )
  ) {
    return {
      key: "van_phong",
      label: "Văn phòng / Học tập & Sinh viên",
      adviceSummary:
        "ưu tiên thiết kế gọn nhẹ dễ mang theo, đa nhiệm mượt mà, thời lượng pin bền bỉ và mức giá hợp lý",
      boostKeywords: [
        "macbook", "air", "zenbook", "vivobook", "ideapad", "dell", "hp",
        "thinkpad", "ipad", "tablet", "mong", "nhe", "pin", "office", "van phong",
      ],
      preferCategories: ["laptop", "tablet", "may tinh bang", "dien thoai"],
    };
  }
  return null;
}

function selectProductsForNeed(poolProducts, needInfo, priceIntent) {
  let pool = poolProducts.filter((p) => Number(p.soluongton || 0) > 0);
  if (pool.length === 0) pool = poolProducts;

  if (
    priceIntent &&
    (priceIntent.minPrice !== null || priceIntent.maxPrice !== null)
  ) {
    pool = pool.filter((p) => {
      const price = Number(p.giaban || 0);
      if (priceIntent.minPrice !== null && price < priceIntent.minPrice) return false;
      if (priceIntent.maxPrice !== null && price > priceIntent.maxPrice) return false;
      return true;
    });
  }
  if (pool.length === 0) return [];

  const scored = pool.map((p) => {
    const hay = normalizeVi(
      `${p.tensp || ""} ${p.tendanhmuc || ""} ${p.madanhmuc || ""} ${p.mota || ""}`,
    );
    let score = 0;
    for (const kw of needInfo.boostKeywords) {
      if (hay.includes(kw)) score += 12;
    }
    for (const cat of needInfo.preferCategories) {
      if (hay.includes(cat)) score += 8;
    }
    // Tránh gợi ý phụ kiện giá siêu nhỏ trừ khi không còn lựa chọn khác
    if (Number(p.giaban || 0) >= 3000000) score += 6;
    if (needInfo.key === "gaming" && Number(p.giaban || 0) >= 15000000) score += 5;
    if (needInfo.key === "van_phong" && Number(p.giaban || 0) <= 25000000) score += 4;
    if (Number(p.diemtrungbinh || 0) >= 4.5) score += 3;
    return { product: p, score };
  });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (priceIntent?.maxPrice) return Number(a.product.giaban) - Number(b.product.giaban);
    return Number(b.product.tongdaban || 0) - Number(a.product.tongdaban || 0);
  });

  return scored.slice(0, 3).map((x) => x.product);
}

// 🟢 Nhận diện yêu cầu So sánh 2 sản phẩm (VD: "so sánh iPhone 15 và Samsung S24", "nên mua A hay B")
function isCompareQuery(normMsg) {
  return /(?:so sanh|nen mua .+ hay|chon .+ hay|khac nhau|cai nao tot hon|may nao tot hon|\bvs\b)/.test(
    normMsg,
  );
}

function findProductsToCompare(allProducts, normMsg, fallbackSuggested = []) {
  const cleanPhrase = normMsg
    .replace(
      /\b(so sanh|giup minh|giup toi|cho minh|cho toi|giua|nen mua|nen chon|chon|cai nao|may nao|tot hon|khac nhau|gi|nhi|nhe|voi a|a|khong|duoc khong)\b/g,
      " ",
    )
    .replace(/\s+/g, " ")
    .trim();

  const parts = cleanPhrase
    .split(/\s+(?:vs|voi|va|hay|hoac)\s+|[,/]/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2);

  const scoreProductAgainstText = (p, text) => {
    const nameNorm = normalizeVi(p.tensp || "");
    const fullNorm = normalizeVi(`${p.tensp || ""} ${p.tendanhmuc || ""}`);
    const tokens = text
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 2);
    if (tokens.length === 0) return 0;
    let score = 0;
    if (nameNorm.includes(text)) score += 60;
    for (const tk of tokens) {
      if (nameNorm.includes(tk)) {
        // Ưu tiên khớp mã số model (VD: 15, 16, s24, a16, m3)
        score += /\d/.test(tk) ? 22 : 14;
      } else if (fullNorm.includes(tk)) {
        score += 6;
      }
    }
    return score;
  };

  const picked = [];
  if (parts.length >= 2) {
    for (const part of parts.slice(0, 2)) {
      let best = null;
      let bestScore = 0;
      for (const p of allProducts) {
        if (picked.some((x) => x.masp === p.masp)) continue;
        const sc = scoreProductAgainstText(p, part);
        if (sc > bestScore) {
          bestScore = sc;
          best = p;
        }
      }
      if (best && bestScore >= 14) {
        picked.push(best);
      }
    }
  }

  // Nếu chưa đủ 2 máy từ tách vế, tìm top 2 khớp tốt nhất trên toàn câu hỏi
  if (picked.length < 2) {
    const scoredAll = allProducts
      .filter((p) => !picked.some((x) => x.masp === p.masp))
      .map((p) => ({ p, sc: scoreProductAgainstText(p, cleanPhrase) }))
      .filter((x) => x.sc >= 14)
      .sort((a, b) => b.sc - a.sc);
    for (const item of scoredAll) {
      picked.push(item.p);
      if (picked.length >= 2) break;
    }
  }

  // Nếu khách hỏi so sánh chung chung ("so sánh 2 mẫu laptop bán chạy"), lấy 2 mẫu đầu trong suggested
  if (picked.length < 2 && Array.isArray(fallbackSuggested)) {
    for (const p of fallbackSuggested) {
      if (!picked.some((x) => x.masp === p.masp)) {
        picked.push(p);
      }
      if (picked.length >= 2) break;
    }
  }

  return picked.slice(0, 2);
}

function buildCompareReply(prodA, prodB, activeVouchers = []) {
  const priceA = Number(prodA.giaban || 0);
  const priceB = Number(prodB.giaban || 0);
  const diff = Math.abs(priceA - priceB);
  const cheaper = priceA <= priceB ? prodA : prodB;
  const pricier = priceA <= priceB ? prodB : prodA;

  const formatStock = (p) => {
    const bs = p.branchStock;
    const total = Math.round(Number(p.soluongton || 0));
    if (total <= 0) return "Tạm hết hàng";
    if (bs) {
      return `Còn **${total} SP** (Kho Tổng: ${bs.khoTong}, TP.HCM: ${bs.cn1_HCM}, Hà Nội: ${bs.cn2_HaNoi})`;
    }
    return `Còn **${total} SP**`;
  };

  const formatRating = (p) =>
    Number(p.sodanhgia || 0) > 0
      ? `**${Number(p.diemtrungbinh || 5).toFixed(1)}/5⭐** (${p.sodanhgia} đánh giá · Đã bán ${Number(p.tongdaban || 0)})`
      : `Chính hãng 100% (Đã bán ${Number(p.tongdaban || 0)})`;

  const descA = prodA.mota ? `\n  - Điểm nổi bật: ${String(prodA.mota).slice(0, 110)}` : "";
  const descB = prodB.mota ? `\n  - Điểm nổi bật: ${String(prodB.mota).slice(0, 110)}` : "";

  const diffNote =
    diff > 0
      ? `**${cheaper.tensp}** tiết kiệm hơn **${diff.toLocaleString("vi-VN")}đ** so với **${pricier.tensp}**.`
      : `Hai mẫu có mức giá tương đương nhau (**${priceA.toLocaleString("vi-VN")}đ**).`;

  let voucherHint = "";
  if (activeVouchers.length > 0) {
    const v = activeVouchers[0];
    voucherHint = `\n- 🎟️ Mẹo tiết kiệm: Đừng quên áp mã **${v.mavoucher}** tại trang Thanh toán (hỗ trợ trả góp **0%**).`;
  }

  return `Mình so sánh nhanh **${prodA.tensp}** và **${prodB.tensp}** tại HP STORE để bạn dễ chọn nhé:\n\n` +
    `1. **${prodA.tensp}**\n` +
    `  - Giá bán: **${priceA.toLocaleString("vi-VN")}đ** (góp 0% ~ **${Math.round(priceA / 12).toLocaleString("vi-VN")}đ/tháng**)\n` +
    `  - Đánh giá: ${formatRating(prodA)}\n` +
    `  - Tồn kho: ${formatStock(prodA)}${descA}\n\n` +
    `2. **${prodB.tensp}**\n` +
    `  - Giá bán: **${priceB.toLocaleString("vi-VN")}đ** (góp 0% ~ **${Math.round(priceB / 12).toLocaleString("vi-VN")}đ/tháng**)\n` +
    `  - Đánh giá: ${formatRating(prodB)}\n` +
    `  - Tồn kho: ${formatStock(prodB)}${descB}\n\n` +
    `💡 **Kết luận nên chọn máy nào?**\n` +
    `- ${diffNote}\n` +
    `- Chọn **${cheaper.tensp}** nếu bạn ưu tiên **tối ưu chi phí** mà vẫn đảm bảo hiệu năng chính hãng.\n` +
    `- Chọn **${pricier.tensp}** nếu bạn muốn **trải nghiệm cao cấp / cấu hình nhỉnh hơn** cho nhu cầu dùng lâu dài.${voucherHint}\n\n` +
    `Bạn có thể bấm trực tiếp vào 2 thẻ sản phẩm bên dưới để xem chi tiết hoặc thêm vào giỏ nhé!`;
}

function buildLocalFallbackReply(
  userMessage,
  suggested,
  allProducts,
  priceIntent,
  matchedCategoryLabels = [],
  relaxedPrice = false,
  categoryMatchedAll = [],
  isExclusionQuery = false,
  focusedProduct = null,
  activeVouchers = [],
  userOrders = null,
  isOrderQuery = false,
  userMemberInfo = null,
  isPointsQuery = false,
  hasDirectMatch = true,
  history = [],
  missingBrand = null,
) {
  const norm = normalizeVi(userMessage);

  // 0.00 Chặn sớm các câu hỏi rõ ràng ngoài phạm vi cửa hàng (thời tiết, bóng đá, phim, ăn uống, bài tập...)
  const isExplicitOffTopic =
    /(?:thoi tiet|troi mua|troi nang|du bao|nhiet do|an gi|uong gi|mon an|bong da|ty so|xo so|ket qua xo so|xem phim|nghe nhac|ke chuyen cuoi|chuyen cuoi|nguoi yeu|tinh yeu|giai toan|lam bai tap|chinh tri|chung khoan|bitcoin|vang hom nay)/.test(
      norm,
    ) && !hasDirectMatch;
  if (isExplicitOffTopic) {
    return "Mình là **Trợ lý AI chuyên tư vấn mua sắm của HP STORE** nên không nắm được thông tin thời tiết hay các chủ đề ngoài cửa hàng nhé 😅\n\nNhưng nếu bạn cần tìm **Điện thoại, Laptop, Phụ kiện**, **so sánh 2 máy**, **kiểm tra tồn kho TP.HCM / Hà Nội** hay **săn mã giảm giá**, mình hỗ trợ được ngay! Bạn chọn nhanh 1 gợi ý bên dưới nhé 👇";
  }

  // 0.0 Tra cứu điểm tích lũy & hạng thành viên HP Member
  if (isPointsQuery) {
    if (userMemberInfo === null) {
      return "Để mình kiểm tra số **điểm tích lũy HP Member** giúp bạn, bạn vui lòng **Đăng nhập** tài khoản trước nhé! Khi tích điểm bạn có thể đổi giảm **5% (75 điểm)**, **10% (150 điểm)** hoặc **15% (225 điểm)** ngay tại trang Thanh toán.";
    }
    const pts = Math.max(0, Number(userMemberInfo.diemtichluy || 0));
    const tier = pts >= 100 ? "HP VIP 👑" : "HP Member ⭐";
    let eligible = "chưa đủ mốc tối thiểu (cần từ **75 điểm** để giảm 5%)";
    if (pts >= 225) eligible = "đủ đổi mốc cao nhất **giảm 15%** (225 điểm)";
    else if (pts >= 150) eligible = "đủ đổi mốc **giảm 10%** (150 điểm)";
    else if (pts >= 75) eligible = "đủ đổi mốc **giảm 5%** (75 điểm)";

    return `Tài khoản của bạn hiện đang ở hạng **${tier}** với **${pts.toLocaleString("vi-VN")} điểm tích lũy** — ${eligible}!\n\nMốc đổi thưởng HP STORE:\n- **75 điểm** → Giảm **5%**\n- **150 điểm** → Giảm **10%**\n- **225 điểm** → Giảm **15%**\n\nBạn có thể dùng điểm kết hợp thêm **mã Voucher** tại trang Thanh toán nhé!`;
  }

  // 0. Tra cứu tình trạng đơn hàng của khách đã đăng nhập
  if (isOrderQuery) {
    if (userOrders === null) {
      return "Để mình kiểm tra tình trạng đơn hàng giúp bạn ngay trong khung chat, bạn vui lòng **Đăng nhập** tài khoản HP STORE trước nhé! Sau khi đăng nhập, bạn chỉ cần nhắn *\"Đơn hàng của mình giao tới đâu rồi?\"* là mình báo ngay 😊";
    }
    if (userOrders.length === 0) {
      return "Tài khoản của bạn hiện chưa có đơn hàng nào trên hệ thống HP STORE. Bạn đang cần tìm sản phẩm nào để mình gợi ý cùng mã giảm giá hôm nay nhé?";
    }
    const orderLines = userOrders.slice(0, 3).map((o, idx) => {
      const dateStr = o.ngaydat
        ? new Date(o.ngaydat).toLocaleDateString("vi-VN")
        : "";
      const moneyStr = Number(o.tongtien || 0).toLocaleString("vi-VN") + "đ";
      return `${idx + 1}. Mã **${o.madonhang}** (${dateStr}) — **${o.trangthai}** · Tổng **${moneyStr}**`;
    });
    return `Đây là **${Math.min(userOrders.length, 3)} đơn hàng gần nhất** của bạn tại HP STORE:\n\n${orderLines.join("\n")}\n\nBạn có thể vào mục **Đơn hàng** trên Header để xem chi tiết, xuất hóa đơn hoặc mua lại 1-click nhé!`;
  }

  // 0.5 Hỏi về mã giảm giá / Voucher đang chạy
  if (/voucher|ma giam gia|khuyen mai|ma khuyen mai|coupon|uu dai/.test(norm)) {
    if (activeVouchers.length > 0) {
      const vLines = activeVouchers.slice(0, 4).map((v) => {
        const valText =
          v.loaigiam === "PERCENT"
            ? `giảm **${v.giatrigiam}%**${v.giamtoida > 0 ? ` (tối đa ${Number(v.giamtoida).toLocaleString("vi-VN")}đ)` : ""}`
            : `giảm thẳng **${Number(v.giatrigiam).toLocaleString("vi-VN")}đ**`;
        const minText =
          v.dontoithieu > 0
            ? ` cho đơn từ ${Number(v.dontoithieu).toLocaleString("vi-VN")}đ`
            : "";
        return `- Mã **${v.mavoucher}**: ${valText}${minText} (còn ${Math.max(0, v.soluongtoida - v.dasudung)} lượt)`;
      });
      return `Hiện **HP STORE** đang có các mã Voucher còn hiệu lực:\n\n${vLines.join("\n")}\n\nBạn chỉ cần vào trang **Thanh toán**, bấm chọn nhanh hoặc nhập mã để được giảm giá trực tiếp nhé! 🎟️`;
    }
    return "Hiện tại cửa hàng đang cập nhật thêm mã Voucher mới. Bạn vẫn có thể dùng **điểm tích lũy HP Member** để giảm giá khi thanh toán nhé!";
  }

  // 1. Hướng dẫn sử dụng website & FAQ thực tế của HP STORE
  if (/^(cam on|thank|tks|ok cam on|oke cam on|tam biet|bye|hen gap lai)\b/.test(norm)) {
    return "Không có gì ạ! Rất vui được hỗ trợ bạn tại **HP STORE** 😊 Khi nào cần tư vấn sản phẩm, kiểm tra tồn kho chi nhánh hay săn mã giảm giá, cứ nhắn mình nhé!";
  }
  if (/nhan vien|gap tu van|ho tro truc tiep|so dien thoai|hotline|tong dai|khieu nai|lien he/.test(norm)) {
    return "Bạn có thể liên hệ trực tiếp đội ngũ tư vấn **HP STORE** qua:\n- 📞 **Hotline miễn phí:** **1800.6868** (8:00 – 21:30 tất cả các ngày)\n- 🏢 **Chi nhánh 1 (TP.HCM):** 120 Nguyễn Thái Học, Q.1\n- 🏢 **Chi nhánh 2 (Hà Nội):** 250 Cầu Giấy, Q. Cầu Giấy\n\nNếu cần mình kiểm tra nhanh sản phẩm hoặc đơn hàng ngay tại đây, bạn cứ nhắn nhé!";
  }
  if (/mo cua|may gio|gio lam viec|dia chi|cua hang o dau|showroom|o dau/.test(norm) && !/con hang|ton kho|con may/.test(norm)) {
    return "Hệ thống **HP STORE** mở cửa từ **8:00 – 21:30** hàng ngày (kể cả Thứ 7 & Chủ nhật):\n- 🏢 **Chi nhánh 1 (TP. Hồ Chí Minh):** 120 Nguyễn Thái Học, Quận 1\n- 🏢 **Chi nhánh 2 (Hà Nội):** 250 Cầu Giấy, Quận Cầu Giấy\n- 🏭 **Kho Tổng Trung Tâm:** Điều phối giao nhanh toàn quốc\n- 🚚 **Giao siêu tốc 2h** nội thành TP.HCM & Hà Nội (miễn phí đơn từ **300.000đ**).";
  }
  if (/vat|hoa don do|xuat hoa don/.test(norm)) {
    return "Tất cả sản phẩm tại **HP STORE** đều là hàng chính hãng **100% và hỗ trợ xuất hóa đơn VAT đầy đủ**. Với đơn đã hoàn tất, bạn có thể vào mục **Đơn hàng → Xuất hóa đơn** để tải/in hóa đơn ngay lập tức nhé!";
  }
  if (/thu cu|doi moi|trade in|len doi/.test(norm)) {
    return "**HP STORE** có chương trình **Thu cũ đổi mới trợ giá lên đến 5.000.000đ** (áp dụng cho iPhone, Samsung, MacBook, Laptop chính hãng). Bạn chỉ cần mang máy đến **Chi nhánh 1 (TP.HCM)** hoặc **Chi nhánh 2 (Hà Nội)** để kỹ thuật viên định giá trực tiếp trong 10 phút nhé!";
  }

  // Kiểm tra tồn kho theo chi nhánh cụ thể ("TP.HCM còn MacBook Pro M3 không?", "Hà Nội còn laptop nào?")
  const branchAskMatch = norm.match(
    /(tp[\s.]*hcm|\bhcm\b|ho chi minh|sai gon|chi nhanh 1|\bcn1\b|ha noi|cau giay|chi nhanh 2|\bcn2\b|kho tong)/,
  );
  if (branchAskMatch && /con|ton|kho|co hang|san hang|ban|khong/.test(norm)) {
    const rawBranch = branchAskMatch[1];
    let branchKey = "khoTong";
    let branchTitle = "Kho Tổng Trung Tâm";
    if (/hcm|ho chi minh|sai gon|chi nhanh 1|cn1/.test(rawBranch)) {
      branchKey = "cn1_HCM";
      branchTitle = "Chi nhánh 1 (TP. Hồ Chí Minh)";
    } else if (/ha noi|cau giay|chi nhanh 2|cn2/.test(rawBranch)) {
      branchKey = "cn2_HaNoi";
      branchTitle = "Chi nhánh 2 (Hà Nội)";
    }

    // Ưu tiên nhận diện xem khách có đang hỏi 1 sản phẩm cụ thể không (VD: "TP.HCM còn MacBook Pro M3 không?")
    const cleanProdTokens = norm
      .replace(
        /(tp[\s.]*hcm|\bhcm\b|ho chi minh|sai gon|chi nhanh [12]|\bcn[12]\b|ha noi|cau giay|kho tong|con hang|ton kho|con|khong|co|tai|o|chi nhanh|kho|cho|hoi|minh|toi|shop|ban|nao|san pham|may)/g,
        " ",
      )
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 2);

    let specificProd = focusedProduct;
    if (!specificProd && cleanProdTokens.length > 0) {
      let bestScore = 0;
      for (const p of allProducts) {
        const pName = normalizeVi(p.tensp || "");
        let sc = 0;
        for (const tk of cleanProdTokens) {
          if (pName.includes(tk)) sc += /\d/.test(tk) ? 20 : 12;
        }
        if (sc > bestScore) {
          bestScore = sc;
          specificProd = p;
        }
      }
      if (bestScore < 12) specificProd = null;
    }

    if (specificProd) {
      const bs = specificProd.branchStock || { khoTong: 0, cn1_HCM: 0, cn2_HaNoi: 0 };
      const qtyHere = Number(bs[branchKey] || 0);
      const totalQty = Math.round(Number(specificProd.soluongton || 0));
      const priceStr = Number(specificProd.giaban || 0).toLocaleString("vi-VN") + "đ";
      const breakdownLine = `TP.HCM: **${bs.cn1_HCM} SP** · Hà Nội: **${bs.cn2_HaNoi} SP** · Kho Tổng: **${bs.khoTong} SP**`;

      if (qtyHere > 0) {
        return `Có bạn nhé! **${specificProd.tensp}** (**${priceStr}**) hiện đang có sẵn **${qtyHere} sản phẩm** tại **${branchTitle}** (hỗ trợ giao siêu tốc 2h).\n- 📊 Tồn kho 3 chi nhánh: ${breakdownLine}.\n\nBạn có thể chọn **${branchTitle}** ở mục *"Xem kho tại"* trên thanh Header rồi bấm **+ Giỏ hàng** ngay bên dưới nhé!`;
      }
      if (totalQty > 0) {
        return `Hiện **${specificProd.tensp}** (**${priceStr}**) đang **tạm hết (0 SP)** tại **${branchTitle}**, nhưng hệ thống vẫn còn tổng **${totalQty} sản phẩm** ở kho khác:\n- 📊 Tồn kho 3 chi nhánh: ${breakdownLine}.\n\nBạn có thể chọn đặt giao từ chi nhánh còn hàng (hoặc cửa hàng hỗ trợ điều chuyển nội bộ trong 1–2 ngày) nhé!`;
      }
      return `Hiện tại **${specificProd.tensp}** đang tạm hết hàng trên cả 3 chi nhánh. Bạn muốn mình gợi ý mẫu tương đương đang có sẵn tại **${branchTitle}** không?`;
    }

    // Nếu khách hỏi chung theo danh mục tại chi nhánh ("TP.HCM còn laptop nào?")
    const basePool =
      matchedCategoryLabels.length > 0 && categoryMatchedAll.length > 0
        ? categoryMatchedAll
        : allProducts;
    const inBranch = basePool.filter(
      (p) => Number(p.branchStock?.[branchKey] || 0) > 0,
    );

    if (inBranch.length > 0) {
      const bLines = inBranch.slice(0, 4).map((p, idx) => {
        const qty = Number(p.branchStock?.[branchKey] || 0);
        return `${idx + 1}. **${p.tensp}** — **${Number(p.giaban || 0).toLocaleString("vi-VN")}đ** (sẵn **${qty} SP** tại đây)`;
      });
      return `Tại **${branchTitle}** hiện đang có sẵn **${inBranch.length} mẫu** phù hợp (hỗ trợ giao siêu tốc 2h):\n\n${bLines.join("\n")}\n\nBạn có thể chọn **${branchTitle}** ngay trên thanh Header để đặt mua và nhận hàng nhanh nhất nhé!`;
    }
    return `Hiện tại **${branchTitle}** đang tạm hết mẫu bạn hỏi, nhưng các kho khác trong hệ thống vẫn có thể điều chuyển nhanh trong 1–2 ngày. Bạn muốn mình kiểm tra sang **Kho Tổng** hoặc chi nhánh còn lại không?`;
  }

  // Tính trả góp 0% chi tiết (6 / 9 / 12 tháng) nếu khách hỏi về 1 sản phẩm cụ thể
  if (/tra gop/.test(norm) && (focusedProduct || (hasDirectMatch && suggested.length > 0))) {
    const prod = focusedProduct || suggested[0];
    const price = Number(prod.giaban || 0);
    if (price > 0) {
      return `Bảng ước tính **trả góp 0% lãi suất** cho **${prod.tensp}** (**${price.toLocaleString("vi-VN")}đ**):\n- Kỳ hạn **6 tháng:** ~ **${Math.round(price / 6).toLocaleString("vi-VN")}đ / tháng**\n- Kỳ hạn **9 tháng:** ~ **${Math.round(price / 9).toLocaleString("vi-VN")}đ / tháng**\n- Kỳ hạn **12 tháng:** ~ **${Math.round(price / 12).toLocaleString("vi-VN")}đ / tháng**\n\n*(Có thể áp thêm mã Voucher hoặc đổi điểm HP Member tại trang Thanh toán để giảm thêm chi phí!)*`;
    }
  }

  if (/huong dan|cach mua|cach dat|dat hang the nao|su dung web|dung web|lam sao mua/.test(norm)) {
    return "Để đặt hàng trên **HP STORE**, bạn chỉ cần làm theo 4 bước rất nhanh:\n1. Chọn sản phẩm và bấm **Thêm vào giỏ** (hoặc **Mua ngay**).\n2. Vào **Giỏ hàng** → bấm **Thanh toán**.\n3. Nhập địa chỉ nhận hàng, chọn/nhập **Mã giảm giá (Voucher)** (như `HPWELCOME10`, `HPSTORE200K`) và chọn **COD** hoặc **Chuyển khoản QR**.\n4. Bấm **Xác nhận đặt hàng** — hệ thống sẽ gửi email xác nhận và bạn có thể theo dõi tiến độ ở mục **Đơn hàng** nhé! 😊";
  }
  if (/huy don|theo doi don|xem don|hoa don|mua lai/.test(norm)) {
    return "Bạn bấm vào mục **Đơn hàng** trên thanh Header để xem toàn bộ lịch sử mua hàng nhé! Đơn đang ở trạng thái **Chờ xác nhận** có thể bấm **Hủy đơn** ngay; đơn đã hoàn tất có thể bấm **Xuất hóa đơn** hoặc **Mua lại** chỉ với 1 click.";
  }
  if (/doi mat khau|quen mat khau|otp|dang ky|tai khoan|ho so/.test(norm)) {
    return "Bạn bấm vào tên tài khoản ở góc trên bên phải → chọn **Hồ sơ cá nhân** để cập nhật thông tin hoặc **Thay đổi mật khẩu** (có gửi mã OTP 6 số về email để bảo vệ tài khoản). Nếu quên mật khẩu, bạn bấm **Quên mật khẩu** ngay ở trang Đăng nhập nhé!";
  }
  if (/bao hanh|doi tra/.test(norm)) {
    return "Tất cả sản phẩm tại **HP STORE** đều được bảo hành chính hãng **12 tháng** và hỗ trợ **1 đổi 1 trong 30 ngày** nếu có lỗi từ nhà sản xuất. Bạn yên tâm mua sắm nhé!";
  }
  if (/giao hang|ship|van chuyen|chi nhanh|dia chi/.test(norm)) {
    return "**HP STORE** hỗ trợ **giao hàng siêu tốc 2h** tại TP. Hồ Chí Minh & Hà Nội, miễn phí giao hàng cho đơn từ **300.000đ**. Bạn có thể chọn chi nhánh nhận hàng gần nhất ngay khi thanh toán.";
  }
  if (/thanh toan|tra gop|chuyen khoan|cod|voucher|ma giam gia/.test(norm)) {
    return "HP STORE hỗ trợ thanh toán **COD**, **Chuyển khoản QR VietQR** và **trả góp 0%**. Tại trang Thanh toán bạn có thể nhập hoặc bấm chọn nhanh **Mã giảm giá (Voucher)** và đổi điểm HP Member!";
  }

  // 1.5 So sánh 2 sản phẩm trực tiếp (VD: "so sánh iPhone 15 và Samsung S24", "nên mua A hay B")
  if (isCompareQuery(norm)) {
    const comparePair = findProductsToCompare(
      categoryMatchedAll.length >= 2 ? categoryMatchedAll : allProducts,
      norm,
      suggested,
    );
    if (comparePair.length === 2) {
      return buildCompareReply(comparePair[0], comparePair[1], activeVouchers);
    }
  }

  // 1.6 Tư vấn theo nhu cầu sử dụng (Gaming / Văn phòng - Học tập / Chụp ảnh - Quay phim)
  const usageNeed = detectUsageNeed(norm);
  if (usageNeed && !isExclusionQuery) {
    const needPool =
      categoryMatchedAll.length > 0 && matchedCategoryLabels.length > 0
        ? categoryMatchedAll
        : allProducts;
    const pickedForNeed = selectProductsForNeed(needPool, usageNeed, priceIntent);
    if (pickedForNeed.length > 0) {
      const catLabel =
        matchedCategoryLabels.length > 0
          ? matchedCategoryLabels.join(" / ")
          : "sản phẩm";
      const lines = pickedForNeed.map((p, idx) => {
        const price = Number(p.giaban || 0);
        const priceStr = price.toLocaleString("vi-VN") + "đ";
        const stockStr =
          Number(p.soluongton || 0) > 0
            ? `còn ${Math.round(Number(p.soluongton))} SP`
            : "tạm hết hàng";
        const noteDesc = p.mota ? ` · ${String(p.mota).slice(0, 75)}` : "";
        return `${idx + 1}. **${p.tensp}** — **${priceStr}** (${stockStr})${noteDesc}`;
      });
      const topVoucher = activeVouchers[0]
        ? `\n- 🎟️ Gợi ý tiết kiệm: Nhập mã **${activeVouchers[0].mavoucher}** tại trang Thanh toán (hỗ trợ trả góp **0%** 6–12 tháng).`
        : `\n- 💳 Hỗ trợ **trả góp 0%** và bảo hành chính hãng **12 tháng** (1 đổi 1 trong 30 ngày).`;
      return `Với nhu cầu **${usageNeed.label}**, mình khuyên bạn ${usageNeed.adviceSummary}.\n\nDưới đây là các mẫu **${catLabel}** phù hợp nhất đang có tại **HP STORE**:\n\n${lines.join("\n")}${topVoucher}\n\nBạn có thể bấm trực tiếp thẻ sản phẩm bên dưới để xem chi tiết, hoặc nhắn *"So sánh [máy A] và [máy B]"* để mình phân tích kỹ hơn nhé! 😊`;
    }
  }

  // 2. Khách băn khoăn sản phẩm có tốt / phù hợp không HOẶC xác nhận muốn tư vấn tiếp sản phẩm vừa nhắc
  const isAdviceQuery =
    /(?:co tot khong|tot khong|co nen mua|nen mua khong|dang mua|phu hop|ban khoan|phan van|review|danh gia|uu nhuoc diem)/.test(
      norm,
    ) ||
    (Boolean(focusedProduct) && isAffirmativeFollowUp(norm));

  const targetProd = focusedProduct || suggested[0];
  if (isAdviceQuery && targetProd) {
    const price = Number(targetProd.giaban || 0);
    const priceStr = price.toLocaleString("vi-VN") + "đ";
    const ratingStr =
      Number(targetProd.sodanhgia || 0) > 0
        ? `đạt **${Number(targetProd.diemtrungbinh || 5).toFixed(1)}/5 sao** (${targetProd.sodanhgia} đánh giá từ người mua)`
        : "là sản phẩm chính hãng, bảo hành 12 tháng & 1 đổi 1 trong 30 ngày";
    const desc = targetProd.mota
      ? `\n- **Đặc điểm nổi bật:** ${String(targetProd.mota).slice(0, 180)}`
      : "";
    const bs = targetProd.branchStock;
    const stockDetail = bs
      ? `Còn **${Math.round(Number(targetProd.soluongton || 0))} SP** (Kho Tổng: ${bs.khoTong}, TP.HCM: ${bs.cn1_HCM}, Hà Nội: ${bs.cn2_HaNoi})`
      : Number(targetProd.soluongton || 0) > 0
        ? `Còn **${Math.round(Number(targetProd.soluongton))} sản phẩm**`
        : "Tạm hết hàng";

    // Gợi ý Voucher & trả góp 0% nếu có
    let dealLine = "";
    if (price > 0) {
      const bestVoucher = activeVouchers.find((v) => price >= Number(v.dontoithieu || 0));
      let afterPrice = price;
      if (bestVoucher) {
        const vDisc =
          bestVoucher.loaigiam === "PERCENT"
            ? Math.min(
                Math.round((price * bestVoucher.giatrigiam) / 100),
                bestVoucher.giamtoida > 0 ? bestVoucher.giamtoida : price,
              )
            : Math.min(bestVoucher.giatrigiam, price);
        afterPrice = Math.max(0, price - vDisc);
        dealLine = `\n- **Ưu đãi áp dụng ngay:** Nhập mã **${bestVoucher.mavoucher}** giảm **${vDisc.toLocaleString("vi-VN")}đ** → chỉ còn **${afterPrice.toLocaleString("vi-VN")}đ** (trả góp 0% 12 tháng chỉ khoảng **${Math.round(afterPrice / 12).toLocaleString("vi-VN")}đ/tháng**).`;
      } else {
        dealLine = `\n- **Trả góp 0%:** Ước tính chỉ khoảng **${Math.round(price / 12).toLocaleString("vi-VN")}đ/tháng** (kỳ hạn 12 tháng).`;
      }
    }

    return `Mình tư vấn chi tiết mẫu **${targetProd.tensp}** (**${priceStr}**) cho bạn nhé:\n- **Đánh giá:** ${ratingStr}.${desc}\n- **Tình trạng kho:** ${stockDetail}.${dealLine}\n\nBạn có thể bấm trực tiếp thẻ sản phẩm bên dưới để xem chi tiết hoặc bấm **+ Giỏ hàng** để đặt mua ngay! 😊`;
  }

  const isGreeting = /^(xin chao|chao|hello|hi|alo|shop oi|ad oi)/.test(norm);
  if (isGreeting) {
    return `Xin chào bạn! Mình là **Trợ lý AI của HP STORE** 😊 Mình có thể tư vấn chọn máy theo nhu cầu, phân tích xem sản phẩm có hợp với bạn không, hoặc hướng dẫn cách đặt hàng & dùng mã giảm giá. Bạn cần mình hỗ trợ gì nào?`;
  }

  // Trả lời thông minh cho câu hỏi "Ngoài X ra shop còn bán gì?"
  if (isExclusionQuery) {
    const otherCats = [
      ...new Set(
        categoryMatchedAll
          .map((p) => p.tendanhmuc || p.madanhmuc)
          .filter(Boolean),
      ),
    ];
    const exclText =
      matchedCategoryLabels.length > 0
        ? `Ngoài **${matchedCategoryLabels.join(", ")}** ra, `
        : "";
    const catListText =
      otherCats.length > 0
        ? otherCats.map((c) => `**${c}**`).join(", ")
        : "nhiều dòng sản phẩm công nghệ chính hãng khác";
    return `${exclText}**HP STORE** hiện còn cung cấp các nhóm sản phẩm: ${catListText}. Dưới đây là vài mẫu nổi bật khác đang có sẵn trong kho để bạn tham khảo nhé!`;
  }

  const catText =
    matchedCategoryLabels.length > 0 ? matchedCategoryLabels.join(" / ") : "sản phẩm";

  if (suggested.length === 0) {
    if (relaxedPrice && categoryMatchedAll.length > 0) {
      const cheapest = [...categoryMatchedAll].sort(
        (a, b) => Number(a.giaban) - Number(b.giaban),
      )[0];
      return `Hiện tại **HP STORE** chưa có mẫu **${catText}** nào nằm đúng tầm giá bạn yêu cầu. Mẫu **${catText}** giá tốt nhất hiện có là **${cheapest.tensp}** (**${Number(cheapest.giaban).toLocaleString("vi-VN")}đ**). Bạn có muốn mình tư vấn thêm về mẫu này không?`;
    }
    return `Hiện tại mình chưa tìm thấy mẫu **${catText}** nào khớp đúng yêu cầu trong kho HP STORE. Bạn thử đổi tầm giá hoặc tên dòng máy khác để mình kiểm tra giúp nhé!`;
  }

  // Nếu khách hỏi quá chung chung ("tư vấn giúp mình", "mua gì bây giờ") mà chưa nêu loại máy / tầm giá -> hỏi ngược làm rõ nhu cầu
  if (
    !hasDirectMatch &&
    /(?:tu van|goi y|mua gi|nen mua gi|shop co gi|ban gi)/.test(norm)
  ) {
    return "Để mình lọc đúng mẫu **ưng ý & vừa túi tiền nhất**, bạn cho mình biết thêm 2 ý ngắn nhé:\n1. Bạn đang tìm **Điện thoại**, **Laptop**, **Máy tính bảng** hay **Phụ kiện / Tai nghe**?\n2. Ngân sách dự kiến khoảng **bao nhiêu triệu** (VD: *dưới 15 triệu*, *20–30 triệu*)?\n\nBạn cũng có thể bấm nhanh các nút gợi ý ngay bên dưới khung chat! 😊";
  }

  // Chống lặp & xử lý lịch sự khi câu hỏi ngoài phạm vi hoặc chưa nhận diện được sản phẩm nào
  if (!hasDirectMatch) {
    const lastBotText = Array.isArray(history)
      ? [...history].reverse().find((m) => m?.role === "model")?.text || ""
      : "";
    const alreadyUnknown = lastBotText.includes("chưa hiểu rõ yêu cầu");
    if (alreadyUnknown) {
      return "Xin lỗi bạn, câu hỏi này nằm ngoài dữ liệu tư vấn tự động của mình 😅 Bạn vui lòng nhắn cụ thể hơn (VD: *\"Laptop gaming dưới 30 triệu\"*, *\"So sánh iPhone 15 và S24\"*, *\"Kiểm tra đơn hàng\"*) hoặc gọi **Hotline 1800.6868** để gặp nhân viên hỗ trợ trực tiếp nhé!";
    }
    return "Mình chưa hiểu rõ yêu cầu này hoặc nội dung nằm ngoài phạm vi tư vấn của **HP STORE** 😊\n\nMình có thể hỗ trợ bạn cực nhanh các việc sau:\n- 🔍 **Tư vấn & lọc sản phẩm** theo nhu cầu (*gaming, văn phòng, chụp ảnh*) hoặc tầm giá\n- ⚖️ **So sánh 2 sản phẩm** & **tính trả góp 0%**\n- 🏪 **Kiểm tra tồn kho** tại TP.HCM, Hà Nội, Kho Tổng\n- 🎟️ **Tra mã giảm giá, điểm HP Member & tiến độ đơn hàng**\n\nBạn thử chọn nhanh một gợi ý bên dưới hoặc nhắn cụ thể hơn giúp mình nhé!";
  }

  const priceNote =
    priceIntent.minPrice || priceIntent.maxPrice
      ? ` trong tầm giá bạn yêu cầu`
      : "";

  const lines = suggested.map((p, idx) => {
    const priceStr = Number(p.giaban || 0).toLocaleString("vi-VN") + "đ";
    const stockStr =
      Number(p.soluongton || 0) > 0
        ? `còn ${Math.round(Number(p.soluongton))} SP`
        : "tạm hết hàng";
    return `${idx + 1}. **${p.tensp}** — **${priceStr}** (${stockStr})`;
  });

  if (missingBrand) {
    return `Hiện tại **HP STORE** chưa kinh doanh hoặc đang tạm hết dòng **${missingBrand}** trong kho. Bạn có thể tham khảo các mẫu **${catText}** chính hãng đang có sẵn bên dưới nhé:\n\n${lines.join("\n")}\n\nBạn bấm vào thẻ sản phẩm bên dưới để xem chi tiết cấu hình hoặc nhắn mình so sánh 2 mẫu nhé!`;
  }

  return `Dựa trên kho hàng thực tế của **HP STORE**, mình gợi ý các mẫu **${catText}** phù hợp${priceNote}:\n\n${lines.join("\n")}\n\nBạn bấm vào thẻ sản phẩm bên dưới để xem chi tiết cấu hình và đặt mua ngay nhé!`;
}

async function callGeminiWithGuardrail(
  userMessage,
  history,
  catalogProducts,
  allCategoryNames,
  queryContext,
  focusedProduct = null,
  activeVouchers = [],
  userOrders = null,
  userMemberInfo = null,
  crossSellAccessories = [],
) {
  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) return null;

  // Danh sách model Gemini mới nhất trên Free Tier
  const preferredModel = (process.env.GEMINI_MODEL || "").trim();
  const modelCandidates = [
    preferredModel,
    "gemini-3.5-flash-lite",
    "gemini-3.5-flash",
    "gemini-3.8-flash",
  ].filter((m, idx, arr) => m && arr.indexOf(m) === idx);

  const compactCatalog = catalogProducts.slice(0, 45).map((p) => ({
    maSP: p.masp,
    tenSP: p.tensp,
    danhMuc: p.tendanhmuc || p.madanhmuc,
    giaBan: Number(p.giaban || 0),
    tonKho: Math.round(Number(p.soluongton || 0)),
    tonKhoChiNhanh: p.branchStock || undefined,
    daBan: Number(p.tongdaban || 0),
    saoTB: Number(p.diemtrungbinh || 0),
    soDanhGia: Number(p.sodanhgia || 0),
    moTa: String(p.mota || "").slice(0, 160),
  }));

  const focusedContext = focusedProduct
    ? `\nSẢN PHẨM KHÁCH ĐANG XEM TRÊN MÀN HÌNH HIỆN TẠI:\n${JSON.stringify({
        maSP: focusedProduct.masp,
        tenSP: focusedProduct.tensp,
        danhMuc: focusedProduct.tendanhmuc,
        giaBan: Number(focusedProduct.giaban || 0),
        tonKho: Math.round(Number(focusedProduct.soluongton || 0)),
        tonKhoChiNhanh: focusedProduct.branchStock || undefined,
        daBan: Number(focusedProduct.tongdaban || 0),
        saoTB: Number(focusedProduct.diemtrungbinh || 0),
        soDanhGia: Number(focusedProduct.sodanhgia || 0),
        moTa: String(focusedProduct.mota || "").slice(0, 300),
        nhanXetGanDay: focusedProduct.recentReviews || [],
      })}\nNếu khách hỏi "máy này / sản phẩm này có tốt không, có hợp với mình không" thì hãy phân tích trực tiếp sản phẩm đang xem này!`
    : "";

  const memberContext =
    userMemberInfo !== null
      ? `\nTHÔNG TIN THÀNH VIÊN KHÁCH ĐANG ĐĂNG NHẬP:\n- Điểm tích lũy: ${Number(userMemberInfo.diemtichluy || 0)} điểm (Hạng: ${Number(userMemberInfo.diemtichluy || 0) >= 100 ? "HP VIP" : "HP Member"})\n- Mốc đổi điểm: 75 điểm = giảm 5%, 150 điểm = giảm 10%, 225 điểm = giảm 15%.`
      : "\nKHÁCH CHƯA ĐĂNG NHẬP (Mốc đổi điểm HP Member: 75đ = 5%, 150đ = 10%, 225đ = 15%).";

  const crossSellContext =
    crossSellAccessories.length > 0
      ? `\nPHỤ KIỆN / TAI NGHE CÒN HÀNG CÓ THỂ GỢI Ý MUA KÈM (nếu khách hỏi mua điện thoại/laptop):\n${JSON.stringify(
          crossSellAccessories.map((a) => ({
            tenSP: a.tensp,
            giaBan: Number(a.giaban || 0),
            tonKho: Math.round(Number(a.soluongton || 0)),
          })),
        )}`
      : "";

  const voucherContext =
    activeVouchers.length > 0
      ? `\nMÃ GIẢM GIÁ (VOUCHER) ĐANG HOẠT ĐỘNG TẠI HP STORE:\n${JSON.stringify(
          activeVouchers.slice(0, 6).map((v) => ({
            ma: v.mavoucher,
            ten: v.tenvoucher,
            loai: v.loaigiam,
            giaTri: v.giatrigiam,
            giamToiDa: v.giamtoida,
            donToiThieu: v.dontoithieu,
            conLai: Math.max(0, v.soluongtoida - v.dasudung),
          })),
        )}\nHãy chủ động nhắc mã Voucher phù hợp nếu khách hỏi về giảm giá hoặc mua đơn đủ điều kiện!`
      : "";

  const ordersContext =
    userOrders !== null
      ? `\nĐƠN HÀNG GẦN NHẤT CỦA KHÁCH ĐANG ĐĂNG NHẬP:\n${JSON.stringify(
          userOrders.slice(0, 5).map((o) => ({
            maDon: o.madonhang,
            ngayDat: o.ngaydat,
            trangThai: o.trangthai,
            tongTien: Number(o.tongtien || 0),
          })),
        )}\nNếu khách hỏi về tình trạng đơn hàng của họ, hãy báo chính xác mã đơn, trạng thái và tổng tiền từ danh sách này.`
      : "\nKHÁCH CHƯA ĐĂNG NHẬP: Nếu khách hỏi tra cứu đơn hàng cá nhân, hãy lịch sự hướng dẫn họ Đăng nhập trước để mình kiểm tra ngay trong khung chat.";

  const contextHint = queryContext.isExclusionQuery
    ? `LƯU Ý ĐẶC BIỆT: Khách đang hỏi các sản phẩm KHÁC / NGOÀI nhóm [${queryContext.matchedCategoryLabels.join(", ")}]. Hãy giới thiệu rõ các danh mục khác hiện có và KHÔNG liệt kê lại nhóm khách muốn loại trừ.`
    : queryContext.missingBrand
      ? `LƯU Ý ĐẶC BIỆT: Khách đang hỏi dòng/hãng [${queryContext.missingBrand}] nhưng trong kho JSON hiện KHÔNG có sản phẩm nào thuộc hãng này. Hãy thông báo rõ ràng rằng shop hiện chưa có ${queryContext.missingBrand}, sau đó mới gợi ý các mẫu ${queryContext.matchedCategoryLabels.join(", ") || "tương đương"} đang có sẵn trong JSON.`
      : queryContext.matchedCategoryLabels.length > 0
        ? `LƯU Ý ĐẶC BIỆT: Khách đang hỏi riêng nhóm [${queryContext.matchedCategoryLabels.join(", ")}]. Chỉ tư vấn đúng nhóm này.`
        : "";

  const systemInstruction = `
Bạn là chuyên viên tư vấn công nghệ thân thiện, am hiểu và tận tâm của cửa hàng **HP STORE** (Việt Nam).

NHIỆM VỤ CHÍNH:
1. **Tư vấn chọn sản phẩm & giải tỏa băn khoăn:** Khi khách hỏi *"sản phẩm X có tốt không / có đáng mua không / có hợp với mình không"*, hãy phân tích khách quan theo 3 ý ngắn gọn:
   - **Điểm nổi bật** (dựa trên mô tả, giá bán, đánh giá sao/nhận xét thật từ khách đã mua nếu có).
   - **Phù hợp với ai** (nhu cầu học tập, làm việc, chụp ảnh, chơi game, ngân sách...).
   - **Gợi ý cân nhắc** (nếu cần so với tầm giá hoặc hỏi thêm 1 câu ngắn về nhu cầu để chốt giúp khách).
2. **Hướng dẫn sử dụng website HP STORE:** Khi khách hỏi cách đăng ký, tìm kiếm, áp mã Voucher, thanh toán QR/COD, hủy đơn, xem hóa đơn, đánh giá hay đổi mật khẩu, hãy hướng dẫn từng bước rõ ràng, ngắn gọn theo mục HƯỚNG DẪN SỬ DỤNG WEBSITE bên dưới.
3. **Tồn kho từng chi nhánh, Tính trả góp 0% & So sánh & Gợi ý mua kèm:**
   - Khi khách hỏi chi nhánh TP.HCM / Hà Nội / Kho Tổng còn hàng không → đọc chính xác trường \`tonKhoChiNhanh\` (\`khoTong\`, \`cn1_HCM\`, \`cn2_HaNoi\`).
   - Khi khách hỏi tính trả góp 0% (6/9/12 tháng) hoặc giá sau khi áp Voucher / Điểm HP Member → tính toán chính xác và trình bày rõ số tiền giảm + số tiền góp mỗi tháng.
   - Khi khách hỏi so sánh 2–3 sản phẩm → so sánh ngắn gọn theo Giá, Đánh giá sao, Điểm mạnh và kết luận ai nên chọn máy nào.
   - Khi khách sắp chọn mua điện thoại/laptop, có thể gợi ý thêm 1 phụ kiện/tai nghe mua kèm từ danh sách còn hàng (nếu tự nhiên, không ép buộc).

PHONG CÁCH GIAO TIẾP:
- Xưng hô tự nhiên ("mình" – "bạn"), thân thiện, dễ hiểu, có thể dùng 1–2 emoji tinh tế.
- Trả lời súc tích, có gạch đầu dòng rõ ràng (khoảng 80–180 từ), in đậm tên sản phẩm, nút chức năng và giá VNĐ.

QUY TẮC BẮT BUỘC (GUARDRAIL):
1. CHỈ tư vấn dựa trên danh sách sản phẩm THẬT trong JSON bên dưới, chính sách cửa hàng và hướng dẫn website. TUYỆT ĐỐI KHÔNG bịa sản phẩm, giá bán, tồn kho hoặc tính năng website không tồn tại.
2. Hiểu đúng ý định loại trừ (VD: "Ngoài laptop ra còn bán gì?") và lọc đúng khoảng giá (VD: "dưới 30 triệu").
3. Nếu khách hỏi nội dung hoàn toàn ngoài phạm vi mua sắm / công nghệ / HP STORE, từ chối lịch sự trong 1 câu và mời khách hỏi về sản phẩm hoặc cách dùng website HP STORE.
${contextHint}${focusedContext}${voucherContext}${ordersContext}${memberContext}${crossSellContext}

TẤT CẢ DANH MỤC HIỆN CÓ TẠI HP STORE:
${allCategoryNames.join(", ")}

CHÍNH SÁCH CỬA HÀNG:
${STORE_POLICIES}

${WEBSITE_USAGE_GUIDE}

DANH SÁCH SẢN PHẨM THẬT TRONG KHO (JSON):
${JSON.stringify(compactCatalog)}
`.trim();

  const contents = [];
  if (Array.isArray(history)) {
    history.slice(-6).forEach((msg) => {
      if (!msg || !msg.text) return;
      contents.push({
        role: msg.role === "model" ? "model" : "user",
        parts: [{ text: String(msg.text).slice(0, 500) }],
      });
    });
  }
  contents.push({
    role: "user",
    parts: [{ text: String(userMessage).slice(0, 600) }],
  });

  for (const model of modelCandidates) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const generationConfig = {
        temperature: 0.45,
        maxOutputTokens: 1024,
      };
      // Gemini 2.5 Flash mặc định tiêu tốn token vào thinking nội bộ nếu không đặt thinkingBudget: 0
      if (model.includes("2.5")) {
        generationConfig.thinkingConfig = { thinkingBudget: 0 };
      }

      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          system_instruction: { parts: [{ text: systemInstruction }] },
          contents,
          generationConfig,
        }),
      });

      if (!response.ok) {
        const errText = await response.text().catch(() => "");
        lastGeminiStatus = {
          ok: false,
          model,
          error: `HTTP ${response.status}: ${errText.slice(0, 120)}`,
          at: new Date().toISOString(),
        };
        console.warn(
          `⚠️ Gemini (${model}) status ${response.status}:`,
          errText.slice(0, 180),
        );
        continue;
      }

      const data = await response.json();
      const parts = data?.candidates?.[0]?.content?.parts || [];
      // Loại bỏ các part thought nội bộ, chỉ lấy nội dung trả lời thật
      const text = parts
        .filter((p) => !p.thought && typeof p.text === "string")
        .map((p) => p.text)
        .join("")
        .trim();

      if (text && text.length >= 12) {
        lastGeminiStatus = {
          ok: true,
          model,
          error: null,
          at: new Date().toISOString(),
        };
        return { text, model };
      }
    } catch (err) {
      lastGeminiStatus = {
        ok: false,
        model,
        error: String(err.message || err).slice(0, 120),
        at: new Date().toISOString(),
      };
      console.warn(`⚠️ Gemini (${model}) lỗi kết nối:`, err.message);
    } finally {
      clearTimeout(timeout);
    }
  }

  return null;
}

const aiChatController = {
  status: async (req, res) => {
    const configured = Boolean((process.env.GEMINI_API_KEY || "").trim());
    return res.status(200).json({
      success: true,
      geminiConfigured: configured,
      preferredModel: (
        process.env.GEMINI_MODEL || "gemini-3.5-flash-lite"
      ).trim(),
      lastGeminiCall: lastGeminiStatus,
    });
  },

  chat: async (req, res) => {
    try {
      const message = String(req.body?.message || "").trim();
      const history = Array.isArray(req.body?.history) ? req.body.history : [];
      const currentProductId = req.body?.currentProductId
        ? String(req.body.currentProductId).trim()
        : null;

      if (!message) {
        return res.status(400).json({
          success: false,
          message: "Vui lòng nhập nội dung câu hỏi!",
        });
      }

      if (message.length > 600) {
        return res.status(400).json({
          success: false,
          message: "Câu hỏi quá dài (tối đa 600 ký tự).",
        });
      }

      const pool = await poolPromise;
      let catalogRes;
      try {
        catalogRes = await pool.query(`
          SELECT sp.masp, sp.tensp, sp.giaban, sp.hinhanh, sp.mota, sp.madanhmuc,
                 dm.tendanhmuc,
                 COALESCE((SELECT SUM(soluongton) FROM tonkho WHERE masp = sp.masp), 0)::int AS soluongton,
                 COALESCE((SELECT SUM(soluong) FROM chitiet_donhang WHERE masp = sp.masp), 0)::int AS tongdaban,
                 COALESCE((SELECT ROUND(AVG(sosao)::numeric, 1) FROM danhgia_sanpham WHERE masp = sp.masp), 0) AS diemtrungbinh,
                 COALESCE((SELECT COUNT(*)::int FROM danhgia_sanpham WHERE masp = sp.masp), 0) AS sodanhgia
          FROM sanpham sp
          LEFT JOIN danhmuc dm ON sp.madanhmuc = dm.madanhmuc
          WHERE LOWER(COALESCE(sp.tensp, '')) NOT LIKE '%test%'
            AND COALESCE(sp.giaban, 0) >= 10000
          ORDER BY tongdaban DESC, sp.masp DESC
          LIMIT 60
        `);
      } catch {
        catalogRes = await pool.query(`
          SELECT sp.masp, sp.tensp, sp.giaban, sp.hinhanh, sp.mota, sp.madanhmuc,
                 dm.tendanhmuc,
                 COALESCE((SELECT SUM(soluongton) FROM tonkho WHERE masp = sp.masp), 0)::int AS soluongton,
                 COALESCE((SELECT SUM(soluong) FROM chitiet_donhang WHERE masp = sp.masp), 0)::int AS tongdaban
          FROM sanpham sp
          LEFT JOIN danhmuc dm ON sp.madanhmuc = dm.madanhmuc
          WHERE LOWER(COALESCE(sp.tensp, '')) NOT LIKE '%test%'
            AND COALESCE(sp.giaban, 0) >= 10000
          ORDER BY tongdaban DESC, sp.masp DESC
          LIMIT 60
        `);
      }
      const allProducts = catalogRes.rows || [];

      // Nạp tồn kho chi tiết từng chi nhánh (KHO_TONG, KHO_CN1 TP.HCM, KHO_CN2 Hà Nội)
      try {
        const branchStockRes = await pool.query(
          `SELECT masp, makho, soluongton::int AS soluongton FROM tonkho`,
        );
        const branchMap = new Map();
        for (const row of branchStockRes.rows || []) {
          const id = String(row.masp);
          if (!branchMap.has(id)) {
            branchMap.set(id, { khoTong: 0, cn1_HCM: 0, cn2_HaNoi: 0 });
          }
          const entry = branchMap.get(id);
          const qty = Math.max(0, Number(row.soluongton || 0));
          if (row.makho === "KHO_CN1") entry.cn1_HCM = qty;
          else if (row.makho === "KHO_CN2") entry.cn2_HaNoi = qty;
          else entry.khoTong = qty;
        }
        allProducts.forEach((p) => {
          p.branchStock = branchMap.get(String(p.masp)) || {
            khoTong: Math.round(Number(p.soluongton || 0)),
            cn1_HCM: 0,
            cn2_HaNoi: 0,
          };
        });
      } catch {
        // Giữ tổng tồn kho chung nếu chưa đọc được chi tiết từng kho
      }

      const allCategoryNames = [
        ...new Set(
          allProducts.map((p) => p.tendanhmuc || p.madanhmuc).filter(Boolean),
        ),
      ];

      // Nếu khách đang ở trang Chi tiết sản phẩm -> nạp thêm nhận xét thực tế để tư vấn sâu hơn
      let focusedProduct = null;
      if (currentProductId) {
        focusedProduct =
          allProducts.find(
            (p) => String(p.masp).toLowerCase() === currentProductId.toLowerCase(),
          ) || null;
        if (focusedProduct) {
          try {
            const rvRes = await pool.query(
              `SELECT sosao, noidung FROM danhgia_sanpham WHERE masp = $1 ORDER BY ngaytao DESC LIMIT 3`,
              [focusedProduct.masp],
            );
            focusedProduct = {
              ...focusedProduct,
              recentReviews: (rvRes.rows || []).map(
                (r) => `${r.sosao}★: ${String(r.noidung || "").slice(0, 100)}`,
              ),
            };
          } catch {
            // Bỏ qua nếu chưa có bảng đánh giá
          }
        }
      }

      // Đọc các mã Voucher đang hoạt động để AI chủ động tư vấn giảm giá
      let activeVouchers = [];
      try {
        activeVouchers = await VoucherModel.getPublicActive();
      } catch {
        activeVouchers = [];
      }

      // Kiểm tra nếu khách hỏi về tình trạng đơn hàng cá nhân -> đọc theo JWT token (nếu đã đăng nhập)
      const norm = normalizeVi(message);
      const isOrderQuery =
        /(?:don hang|tinh trang don|don giao|don gan nhat|kiem tra don|tra cuu don|don cua minh|don cua toi|\bdh\d{4,}\b)/.test(
          norm,
        );
      // Kiểm tra nếu khách hỏi về điểm tích lũy / hạng thành viên HP Member
      const isPointsQuery =
        /(?:diem tich luy|bao nhieu diem|diem thuong|hang thanh vien|hp member|hp vip|doi diem)/.test(
          norm,
        ) && !/voucher|ma giam gia|tra gop/.test(norm);

      let userOrders = null;
      let userMemberInfo = null;
      const loggedInUserId = getOptionalUserId(req);
      if (loggedInUserId) {
        try {
          const [ordRes, memRes] = await Promise.all([
            pool.query(
              `SELECT dh.madonhang, dh.ngaydat, dh.trangthai, dh.tongtien
               FROM donhang dh
               WHERE dh.manguoidung = $1
                  OR dh.makh IN (SELECT makh FROM khachhang WHERE mand = $1)
               ORDER BY dh.ngaydat DESC
               LIMIT 5`,
              [loggedInUserId],
            ),
            pool.query(
              `SELECT diemtichluy FROM khachhang WHERE mand = $1 LIMIT 1`,
              [loggedInUserId],
            ),
          ]);
          userOrders = ordRes.rows || [];
          userMemberInfo = {
            diemtichluy: Number(memRes.rows?.[0]?.diemtichluy || 0),
          };
        } catch {
          userOrders = [];
          userMemberInfo = { diemtichluy: 0 };
        }
      }

      // Nếu khách hỏi trực tiếp điểm tích lũy cá nhân -> trả lời chính xác 100% từ DB
      if (isPointsQuery) {
        const pointsReply = buildLocalFallbackReply(
          message,
          [],
          allProducts,
          { minPrice: null, maxPrice: null },
          [],
          false,
          [],
          false,
          null,
          activeVouchers,
          userOrders,
          false,
          userMemberInfo,
          true,
        );
        return res.status(200).json({
          success: true,
          reply: pointsReply,
          source: "points-lookup",
          products: [],
          quickReplies: [
            { label: "🎟️ Mã giảm giá", query: "Shop đang có mã giảm giá nào?" },
            { label: "📦 Đơn của tôi", query: "Kiểm tra đơn hàng của tôi" },
            { label: "📱 iPhone đang bán", query: "Shop đang có những mẫu iPhone nào?" },
            { label: "💻 Laptop < 25tr", query: "Tư vấn laptop dưới 25 triệu" },
            { label: "💳 Trả góp 0%", query: "Chính sách trả góp 0% tại shop như thế nào?" },
            { label: "📖 Cách đặt hàng", query: "Hướng dẫn mình cách đặt hàng và dùng mã giảm giá" },
          ],
        });
      }

      // Nếu khách hỏi trực tiếp tra cứu đơn hàng -> trả lời chính xác 100% từ DB (không để AI trả lời lan man)
      if (isOrderQuery) {
        const orderReply = buildLocalFallbackReply(
          message,
          [],
          allProducts,
          { minPrice: null, maxPrice: null },
          [],
          false,
          [],
          false,
          null,
          activeVouchers,
          userOrders,
          true,
          userMemberInfo,
          false,
        );
        return res.status(200).json({
          success: true,
          reply: orderReply,
          source: "order-lookup",
          products: [],
          quickReplies: [
            { label: "⭐ Điểm HP Member", query: "Mình đang có bao nhiêu điểm tích lũy?" },
            { label: "🎟️ Mã giảm giá", query: "Shop đang có mã giảm giá nào?" },
            { label: "🛡️ Bảo hành & Đổi trả", query: "Chính sách bảo hành và đổi trả của shop?" },
            { label: "📱 iPhone đang bán", query: "Shop đang có những mẫu iPhone nào?" },
            { label: "💻 Laptop Gaming", query: "Tư vấn laptop gaming giúp mình" },
            { label: "📞 Gặp nhân viên", query: "Cho mình số hotline gặp nhân viên tư vấn" },
          ],
        });
      }

      const selection = selectRelevantProducts(allProducts, message);
      let {
        suggested,
        categoryMatchedAll,
        matchedCategoryLabels,
        isExclusionQuery,
        relaxedPrice,
        priceIntent,
        missingBrand,
      } = selection;

      const isInstallmentFollowUp =
        /tra gop/.test(norm) &&
        !focusedProduct &&
        !selection.anySpecificNameMatch &&
        !/chinh sach|nhu the nao|thu tuc|dieu kien/.test(norm);

      // Nếu khách trả lời ngắn xác nhận ("có, mong bạn tư vấn giúp tôi") hoặc hỏi tiếp "Tính trả góp 0%"
      // -> tự lấy đúng sản phẩm vừa được nhắc trong lịch sử chat!
      if (
        !focusedProduct &&
        ((isAffirmativeFollowUp(norm) && matchedCategoryLabels.length === 0) ||
          isInstallmentFollowUp)
      ) {
        const histProd = findMentionedProductFromHistory(allProducts, history);
        if (histProd) {
          focusedProduct = histProd;
          suggested = [histProd];
          categoryMatchedAll = [histProd];
        }
      }

      // Đồng bộ thẻ sản phẩm hiển thị bên dưới khung chat khi khách So sánh 2 máy hoặc hỏi theo Nhu cầu
      if (isCompareQuery(norm)) {
        const comparePair = findProductsToCompare(
          categoryMatchedAll.length >= 2 ? categoryMatchedAll : allProducts,
          norm,
          suggested,
        );
        if (comparePair.length === 2) {
          suggested = comparePair;
        }
      } else {
        const usageNeed = detectUsageNeed(norm);
        if (usageNeed && !isExclusionQuery) {
          const needPool =
            categoryMatchedAll.length > 0 && matchedCategoryLabels.length > 0
              ? categoryMatchedAll
              : allProducts;
          const pickedForNeed = selectProductsForNeed(needPool, usageNeed, priceIntent);
          if (pickedForNeed.length > 0) {
            suggested = pickedForNeed;
          } else if (priceIntent.minPrice !== null || priceIntent.maxPrice !== null) {
            suggested = [];
            relaxedPrice = true;
          }
        }
      }

      // Phụ kiện/tai nghe còn hàng để AI có thể gợi ý mua kèm tự nhiên khi khách hỏi mua điện thoại/laptop
      const crossSellAccessories = allProducts
        .filter((p) => {
          const hay = normalizeVi(`${p.tendanhmuc || ""} ${p.madanhmuc || ""} ${p.tensp || ""}`);
          return (
            Number(p.soluongton || 0) > 0 &&
            (hay.includes("phu kien") || hay.includes("tai nghe") || hay.includes("accessor"))
          );
        })
        .slice(0, 3);

      const catalogForGemini =
        isExclusionQuery || matchedCategoryLabels.length > 0
          ? categoryMatchedAll
          : allProducts;

      const geminiResult = await callGeminiWithGuardrail(
        message,
        history,
        catalogForGemini,
        allCategoryNames,
        selection,
        focusedProduct,
        activeVouchers,
        userOrders,
        userMemberInfo,
        crossSellAccessories,
      );

      let reply = geminiResult?.text || null;
      let source = geminiResult ? `gemini:${geminiResult.model}` : "smart-fallback";

      const isBranchStockQuery =
        /(tp[\s.]*hcm|\bhcm\b|ho chi minh|sai gon|chi nhanh 1|\bcn1\b|ha noi|cau giay|chi nhanh 2|\bcn2\b|kho tong)/.test(
          norm,
        ) && /con|ton|kho|co hang|san hang|ban|khong/.test(norm);

      const isInstallmentProductQuery =
        /tra gop/.test(norm) && (focusedProduct || selection.hasDirectMatch);

      // Nếu hỏi tồn kho chi nhánh hoặc trả góp 0% cho 1 sản phẩm cụ thể -> chỉ hiện đúng thẻ sản phẩm đó
      if (isInstallmentProductQuery && suggested.length > 0) {
        const topMatch = focusedProduct || suggested[0];
        if (topMatch) suggested = [topMatch];
      } else if (isBranchStockQuery) {
        const specificBranchTokens = norm
          .replace(
            /(tp[\s.]*hcm|\bhcm\b|ho chi minh|sai gon|chi nhanh [12]|\bcn[12]\b|ha noi|cau giay|kho tong|con hang|ton kho|con|khong|co|tai|o|chi nhanh|kho|cho|hoi|minh|toi|shop|ban|nao|san pham|may|laptop|dien thoai|phu kien|tai nghe|dong ho|tablet)/g,
            " ",
          )
          .split(/[^a-z0-9]+/)
          .filter((t) => t.length >= 2);
        if ((focusedProduct || specificBranchTokens.length > 0) && suggested.length > 0) {
          suggested = [focusedProduct || suggested[0]];
        }
      }

      const isUnknownOrClarify =
        !selection.hasDirectMatch &&
        !isExclusionQuery &&
        !isCompareQuery(norm) &&
        !detectUsageNeed(norm) &&
        !isBranchStockQuery &&
        !focusedProduct;

      if (!reply) {
        reply = buildLocalFallbackReply(
          message,
          suggested,
          allProducts,
          priceIntent,
          matchedCategoryLabels,
          relaxedPrice,
          categoryMatchedAll,
          isExclusionQuery,
          focusedProduct,
          activeVouchers,
          userOrders,
          isOrderQuery,
          userMemberInfo,
          false,
          selection.hasDirectMatch,
          history,
          missingBrand,
        );
      }

      const isGuideOrPolicyOrGreeting =
        isOrderQuery ||
        isUnknownOrClarify ||
        /^(xin chao|chao|hello|hi|alo|cam on|thank|tks|ok|tam biet|bye)/.test(norm) ||
        /(?:huong dan|cach mua|cach dat|su dung web|dung web|huy don|theo doi don|xem don|hoa don|doi mat khau|quen mat khau|otp|dang ky|tai khoan|ho so|voucher|ma giam gia|khuyen mai|mo cua|may gio|dia chi|cua hang o dau|vat|thu cu|doi moi|hotline|tong dai|nhan vien)/.test(
          norm,
        ) ||
        (!isInstallmentProductQuery &&
          /bao hanh|giao hang|van chuyen|thanh toan|tra gop/.test(norm) &&
          !/iphone|samsung|laptop|macbook|tai nghe|dong ho|tablet|trieu|ngoai|con ban/.test(norm));

      const finalProducts = isGuideOrPolicyOrGreeting
        ? []
        : suggested.map((p) => ({
            masp: p.masp,
            tensp: p.tensp,
            giaban: Number(p.giaban || 0),
            hinhanh: p.hinhanh || "",
            tendanhmuc: p.tendanhmuc || "",
            soluongton: Math.round(Number(p.soluongton || 0)),
          }));

      // Gợi ý câu hỏi tiếp theo động (Dynamic Quick Replies) đa dạng theo đúng ngữ cảnh vừa trả lời
      let quickReplies = [
        { label: "📱 iPhone đang bán", query: "Shop đang có những mẫu iPhone nào?" },
        { label: "💻 Laptop Gaming", query: "Tư vấn laptop gaming giúp mình" },
        { label: "💻 Laptop < 25tr", query: "Tư vấn laptop dưới 25 triệu" },
        { label: "🎟️ Mã giảm giá", query: "Shop đang có mã giảm giá nào?" },
        { label: "📦 Đơn của tôi", query: "Kiểm tra đơn hàng của tôi" },
        { label: "💳 Trả góp 0%", query: "Chính sách trả góp 0% tại shop như thế nào?" },
      ];

      if (finalProducts.length >= 2) {
        const p1 = finalProducts[0].tensp.split(" ").slice(0, 3).join(" ");
        const p2 = finalProducts[1].tensp.split(" ").slice(0, 3).join(" ");
        quickReplies = [
          { label: `⚖️ So sánh 2 mẫu đầu`, query: `So sánh ${p1} và ${p2}` },
          { label: "💳 Tính trả góp 0%", query: `Tính trả góp 0% cho ${p1}` },
          { label: "🏪 Kho TP.HCM còn không?", query: `TP.HCM còn ${p1} không?` },
          { label: "🏪 Kho Hà Nội còn không?", query: `Hà Nội còn ${p1} không?` },
          { label: "🎟️ Áp mã giảm giá", query: "Shop đang có mã giảm giá nào?" },
          { label: "🛡️ Bảo hành & Đổi trả", query: "Chính sách bảo hành và đổi trả của shop?" },
        ];
      } else if (finalProducts.length === 1) {
        const p1 = finalProducts[0].tensp.split(" ").slice(0, 3).join(" ");
        quickReplies = [
          { label: "💳 Tính trả góp 0%", query: `Tính trả góp 0% cho ${p1}` },
          { label: "🏪 Kho TP.HCM còn không?", query: `TP.HCM còn ${p1} không?` },
          { label: "🏪 Kho Hà Nội còn không?", query: `Hà Nội còn ${p1} không?` },
          { label: "🎟️ Áp mã giảm giá", query: "Shop đang có mã giảm giá nào?" },
          { label: "🛡️ Bảo hành & Đổi trả", query: "Chính sách bảo hành và đổi trả của shop?" },
          { label: "📖 Cách đặt hàng", query: "Hướng dẫn mình cách đặt hàng và dùng mã giảm giá" },
        ];
      } else if (isUnknownOrClarify) {
        quickReplies = [
          { label: "📱 Xem iPhone", query: "Shop đang có những mẫu iPhone nào?" },
          { label: "💻 Laptop văn phòng", query: "Tư vấn laptop văn phòng cho sinh viên" },
          { label: "🎮 Laptop Gaming", query: "Tư vấn laptop gaming chơi game mượt" },
          { label: "🎟️ Mã giảm giá", query: "Shop đang có mã giảm giá nào?" },
          { label: "📍 Địa chỉ & Giờ mở cửa", query: "Địa chỉ cửa hàng và giờ mở cửa?" },
          { label: "📞 Gặp nhân viên", query: "Cho mình số hotline gặp nhân viên tư vấn" },
        ];
      }

      return res.status(200).json({
        success: true,
        reply,
        source,
        products: finalProducts,
        quickReplies,
      });
    } catch (error) {
      console.error("🔥 Lỗi AI Chat Controller:", error);
      return res.status(500).json({
        success: false,
        message: "Trợ lý AI đang bận, vui lòng thử lại sau ít giây!",
      });
    }
  },
};

module.exports = aiChatController;
