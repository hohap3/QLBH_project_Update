// controllers/aiChatController.js
const { poolPromise } = require("../config/database");

const STORE_POLICIES = `
- Tên cửa hàng: HP STORE (Hệ thống bán lẻ sản phẩm công nghệ chính hãng: Điện thoại, Laptop, Tablet, Tai nghe, Đồng hồ thông minh, Phụ kiện).
- Chi nhánh: Kho Tổng (Trụ sở Trung Tâm), CN1 TP. Hồ Chí Minh, CN2 Cầu Giấy - Hà Nội.
- Bảo hành: Chính hãng 12 tháng, 1 đổi 1 trong 30 ngày nếu lỗi nhà sản xuất.
- Giao hàng: Giao siêu tốc 2h nội thành TP.HCM & Hà Nội, miễn phí giao hàng cho đơn từ 300.000đ.
- Thanh toán: COD (nhận hàng trả tiền) hoặc Chuyển khoản QR VietQR; hỗ trợ trả góp 0%.
- Ưu đãi: Hỗ trợ mã giảm giá (Voucher) trực tiếp tại trang thanh toán và tích điểm HP Member.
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
    "so", "sanh", "re", "dat", "cao", "thap", "ban", "chay", "hot", "moi",
    "nhung", "cac", "cai", "chiec", "tam", "khoang", "toi", "da", "nua",
  ]);

  const tokens = normMsg
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 2 && !stopWords.has(w));

  const scored = poolByPrice.map((p) => {
    const haystack = normalizeVi(
      `${p.tensp || ""} ${p.tendanhmuc || ""} ${p.madanhmuc || ""} ${p.mota || ""}`,
    );
    let score = 0;
    for (const tk of tokens) {
      if (haystack.includes(tk)) score += 10;
    }
    if (Number(p.soluongton || 0) > 0) score += 2;
    return { product: p, score };
  });

  const wantsCheapest = /re nhat|gia thap|tiet kiem/.test(normMsg);
  const wantsExpensive = /dat nhat|cao cap|flagship|xin nhat/.test(normMsg);
  const wantsBestSeller = /ban chay|noi bat|hot|pho bien|nhieu nguoi mua/.test(normMsg);

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (wantsCheapest) return Number(a.product.giaban) - Number(b.product.giaban);
    if (wantsExpensive) return Number(b.product.giaban) - Number(a.product.giaban);
    if (wantsBestSeller) return Number(b.product.tongdaban || 0) - Number(a.product.tongdaban || 0);
    return Number(b.product.tongdaban || 0) - Number(a.product.tongdaban || 0);
  });

  return {
    suggested: scored.slice(0, 4).map((x) => x.product),
    categoryMatchedAll: poolByCategory,
    matchedCategoryLabels: matchedCategories.map((c) => c.label),
    isExclusionQuery: false,
    relaxedPrice,
    priceIntent: { minPrice, maxPrice },
  };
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
) {
  const norm = normalizeVi(userMessage);

  if (/bao hanh|doi tra/.test(norm)) {
    return "Tất cả sản phẩm tại **HP STORE** đều được bảo hành chính hãng **12 tháng** và hỗ trợ **1 đổi 1 trong 30 ngày** nếu có lỗi từ nhà sản xuất. Bạn yên tâm mua sắm nhé!";
  }
  if (/giao hang|ship|van chuyen|chi nhanh|dia chi/.test(norm)) {
    return "**HP STORE** hỗ trợ **giao hàng siêu tốc 2h** tại TP. Hồ Chí Minh & Hà Nội, miễn phí giao hàng cho đơn từ **300.000đ**. Bạn có thể chọn chi nhánh nhận hàng gần nhất ngay khi thanh toán.";
  }
  if (/thanh toan|tra gop|chuyen khoan|cod|voucher|ma giam gia/.test(norm)) {
    return "HP STORE hỗ trợ thanh toán **COD**, **Chuyển khoản QR VietQR** và **trả góp 0%**. Khi thanh toán bạn còn có thể áp dụng **mã giảm giá (Voucher)** và đổi điểm HP Member nữa đó!";
  }

  const isGreeting = /^(xin chao|chao|hello|hi|alo|shop oi|ad oi)/.test(norm);
  if (isGreeting) {
    return `Xin chào bạn! Mình là **Trợ lý AI của HP STORE** 😊 Hiện cửa hàng đang có **${allProducts.length} sản phẩm công nghệ chính hãng**. Bạn đang quan tâm đến **Điện thoại, Laptop, Tai nghe hay Phụ kiện** để mình tư vấn chi tiết hơn nhé?`;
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

  return `Dựa trên kho hàng thực tế của **HP STORE**, mình gợi ý các mẫu **${catText}** phù hợp${priceNote}:\n\n${lines.join("\n")}\n\nBạn bấm vào thẻ sản phẩm bên dưới để xem chi tiết cấu hình và đặt mua ngay nhé!`;
}

async function callGeminiWithGuardrail(
  userMessage,
  history,
  catalogProducts,
  allCategoryNames,
  queryContext,
) {
  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) return null;

  // Thử lần lượt các model Gemini ổn định nhất trên Free Tier để đảm bảo độ ổn định cao trên Render
  const preferredModel = (process.env.GEMINI_MODEL || "").trim();
  const modelCandidates = [
    preferredModel,
    "gemini-2.5-flash",
    "gemini-2.0-flash",
  ].filter((m, idx, arr) => m && arr.indexOf(m) === idx);

  const compactCatalog = catalogProducts.slice(0, 45).map((p) => ({
    maSP: p.masp,
    tenSP: p.tensp,
    danhMuc: p.tendanhmuc || p.madanhmuc,
    giaBan: Number(p.giaban || 0),
    tonKho: Math.round(Number(p.soluongton || 0)),
    daBan: Number(p.tongdaban || 0),
    moTa: String(p.mota || "").slice(0, 140),
  }));

  const contextHint = queryContext.isExclusionQuery
    ? `LƯU Ý ĐẶC BIỆT: Khách đang hỏi các sản phẩm KHÁC / NGOÀI nhóm [${queryContext.matchedCategoryLabels.join(", ")}]. Hãy giới thiệu rõ các danh mục khác hiện có và KHÔNG liệt kê lại nhóm khách muốn loại trừ.`
    : queryContext.matchedCategoryLabels.length > 0
      ? `LƯU Ý ĐẶC BIỆT: Khách đang hỏi riêng nhóm [${queryContext.matchedCategoryLabels.join(", ")}]. Chỉ tư vấn đúng nhóm này.`
      : "";

  const systemInstruction = `
Bạn là chuyên viên tư vấn công nghệ thân thiện, am hiểu và nhiệt tình của cửa hàng **HP STORE** (Việt Nam).

PHONG CÁCH GIAO TIẾP:
- Xưng hô tự nhiên ("mình" – "bạn"), giọng điệu gần gũi, dễ hiểu, có thể dùng 1–2 emoji tinh tế.
- Chủ động tư vấn theo nhu cầu thực tế (học tập, lập trình, chụp ảnh, giải trí, ngân sách...) và kết thúc bằng 1 câu hỏi gợi mở ngắn nếu phù hợp.
- Trả lời súc tích, rõ ràng (khoảng 70–150 từ), in đậm tên sản phẩm và giá VNĐ.

QUY TẮC BẮT BUỘC (GUARDRAIL):
1. CHỈ tư vấn dựa trên danh sách sản phẩm THẬT trong JSON bên dưới và chính sách cửa hàng. TUYỆT ĐỐI KHÔNG bịa sản phẩm, giá bán hay tồn kho không có trong dữ liệu.
2. Hiểu đúng ý định loại trừ (VD: "Ngoài laptop ra còn bán gì?" → chỉ giới thiệu các danh mục khác, không nhắc lại laptop) và lọc đúng khoảng giá (VD: "dưới 30 triệu" → chỉ gợi ý máy <= 30.000.000đ; nếu không có thì nói thật và gợi ý mẫu gần tầm giá nhất).
3. Nếu khách hỏi ngoài phạm vi mua sắm / công nghệ / HP STORE, từ chối lịch sự trong 1 câu và mời khách hỏi về sản phẩm HP STORE.
${contextHint}

TẤT CẢ DANH MỤC HIỆN CÓ TẠI HP STORE:
${allCategoryNames.join(", ")}

CHÍNH SÁCH CỬA HÀNG:
${STORE_POLICIES}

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
    const timeout = setTimeout(() => controller.abort(), 14000);
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          system_instruction: { parts: [{ text: systemInstruction }] },
          contents,
          generationConfig: {
            temperature: 0.45,
            maxOutputTokens: 450,
          },
        }),
      });

      if (!response.ok) {
        const errText = await response.text().catch(() => "");
        console.warn(
          `⚠️ Gemini (${model}) status ${response.status}:`,
          errText.slice(0, 180),
        );
        continue;
      }

      const data = await response.json();
      const text = data?.candidates?.[0]?.content?.parts
        ?.map((p) => p.text || "")
        .join("")
        .trim();
      if (text) {
        return { text, model };
      }
    } catch (err) {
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
      preferredModel: (process.env.GEMINI_MODEL || "gemini-2.5-flash").trim(),
    });
  },

  chat: async (req, res) => {
    try {
      const message = String(req.body?.message || "").trim();
      const history = Array.isArray(req.body?.history) ? req.body.history : [];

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
      const catalogRes = await pool.query(`
        SELECT sp.masp, sp.tensp, sp.giaban, sp.hinhanh, sp.mota, sp.madanhmuc,
               dm.tendanhmuc,
               COALESCE((SELECT SUM(soluongton) FROM tonkho WHERE masp = sp.masp), 0)::int AS soluongton,
               COALESCE((SELECT SUM(soluong) FROM chitiet_donhang WHERE masp = sp.masp), 0)::int AS tongdaban
        FROM sanpham sp
        LEFT JOIN danhmuc dm ON sp.madanhmuc = dm.madanhmuc
        ORDER BY tongdaban DESC, sp.masp DESC
        LIMIT 60
      `);
      const allProducts = catalogRes.rows || [];
      const allCategoryNames = [
        ...new Set(
          allProducts.map((p) => p.tendanhmuc || p.madanhmuc).filter(Boolean),
        ),
      ];

      const selection = selectRelevantProducts(allProducts, message);
      const {
        suggested,
        categoryMatchedAll,
        matchedCategoryLabels,
        isExclusionQuery,
        relaxedPrice,
        priceIntent,
      } = selection;

      // Ngữ cảnh sản phẩm gửi cho Gemini:
      // - Nếu hỏi loại trừ ("ngoài laptop ra") -> gửi toàn bộ các nhóm còn lại
      // - Nếu hỏi riêng 1 nhóm ("laptop dưới 30tr") -> chỉ gửi đúng nhóm đó
      // - Nếu hỏi chung -> gửi toàn bộ danh mục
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
      );

      let reply = geminiResult?.text || null;
      let source = geminiResult ? `gemini:${geminiResult.model}` : "smart-fallback";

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
        );
      }

      const norm = normalizeVi(message);
      const isPurePolicyOrGreeting =
        /^(xin chao|chao|hello|hi|alo|cam on|thank)/.test(norm) ||
        (/bao hanh|giao hang|van chuyen|thanh toan|tra gop/.test(norm) &&
          !/iphone|samsung|laptop|macbook|tai nghe|dong ho|tablet|trieu|ngoai|con ban/.test(norm));

      return res.status(200).json({
        success: true,
        reply,
        source,
        products: isPurePolicyOrGreeting
          ? []
          : suggested.map((p) => ({
              masp: p.masp,
              tensp: p.tensp,
              giaban: Number(p.giaban || 0),
              hinhanh: p.hinhanh || "",
              tendanhmuc: p.tendanhmuc || "",
              soluongton: Math.round(Number(p.soluongton || 0)),
            })),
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
