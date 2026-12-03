// controllers/aiChatController.js
const { poolPromise } = require("../config/database");

const STORE_POLICIES = `
- Tên cửa hàng: HP STORE (Hệ thống bán lẻ sản phẩm công nghệ chính hãng: Điện thoại, Laptop, Tablet, Tai nghe, Đồng hồ thông minh, Phụ kiện).
- Chi nhánh: Kho Tổng (Trụ sở Trung Tâm), CN1 TP. Hồ Chí Minh, CN2 Cầu Giấy - Hà Nội.
- Bảo hành: Chính hãng 12 tháng, 1 đổi 1 trong 30 ngày nếu lỗi nhà sản xuất.
- Giao hàng: Giao siêu tốc 2h nội thành TP.HCM & Hà Nội, miễn phí giao hàng cho đơn từ 300.000đ.
- Thanh toán: COD (nhận hàng trả tiền) hoặc Chuyển khoản QR VietQR; hỗ trợ trả góp 0%.
- Thành viên HP Member: Tích điểm đổi ưu đãi, giảm thêm khi thanh toán và áp dụng mã Voucher khuyến mãi.
`.trim();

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

  // "tu X den Y trieu"
  const rangeMatch = normMsg.match(
    /tu\s*(\d+(?:[.,]\d+)?)\s*(tr|trieu|m|k|nghin)?\s*(?:den|toi|-)\s*(\d+(?:[.,]\d+)?)\s*(tr|trieu|m|k|nghin)?/,
  );
  if (rangeMatch) {
    minPrice = toVnd(rangeMatch[1], rangeMatch[2] || rangeMatch[4] || "tr");
    maxPrice = toVnd(rangeMatch[3], rangeMatch[4] || "tr");
    return { minPrice, maxPrice };
  }

  // "duoi X trieu" / "toi da X trieu" / "< X trieu"
  const maxMatch = normMsg.match(
    /(?:duoi|toi da|khong qua|nho hon|<)\s*(\d+(?:[.,]\d+)?)\s*(tr|trieu|m|k|nghin)?/,
  );
  if (maxMatch) {
    maxPrice = toVnd(maxMatch[1], maxMatch[2] || "tr");
  }

  // "tren X trieu" / "tu X trieu" / "> X trieu"
  const minMatch = normMsg.match(
    /(?:tren|hon|tu|lon hon|>)\s*(\d+(?:[.,]\d+)?)\s*(tr|trieu|m|k|nghin)?/,
  );
  if (minMatch) {
    minPrice = toVnd(minMatch[1], minMatch[2] || "tr");
  }

  // "tam X trieu" / "khoang X trieu" -> +/- 20%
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

function selectRelevantProducts(allProducts, userMessage) {
  const normMsg = normalizeVi(userMessage);
  const { minPrice, maxPrice } = parsePriceIntent(normMsg);

  const stopWords = new Set([
    "toi", "minh", "ban", "cho", "hoi", "mua", "can", "tim", "xem", "co",
    "khong", "nao", "gia", "bao", "nhieu", "tu", "van", "giup", "duoi",
    "tren", "trieu", "dong", "vnd", "san", "pham", "may", "loai", "tot",
    "nhat", "va", "voi", "hay", "la", "cua", "tai", "shop", "hp", "store",
    "so", "sanh", "re", "dat", "cao", "thap", "ban", "chay", "hot", "moi",
  ]);

  const tokens = normMsg
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 2 && !stopWords.has(w));

  const categoryHints = [
    { keys: ["dien thoai", "smartphone", "iphone", "samsung", "galaxy", "xiaomi", "oppo"], match: ["dien thoai", "smartphone", "iphone", "samsung", "galaxy"] },
    { keys: ["laptop", "macbook", "may tinh", "notebook", "gaming", "hoc tap", "lap trinh"], match: ["laptop", "macbook", "book"] },
    { keys: ["tai nghe", "headphone", "airpods", "sony", "am thanh", "loa"], match: ["tai nghe", "headphone", "sony", "airpods", "phu kien"] },
    { keys: ["dong ho", "watch", "smartwatch"], match: ["dong ho", "watch"] },
    { keys: ["tablet", "ipad", "may tinh bang"], match: ["tablet", "ipad", "may tinh bang"] },
    { keys: ["phu kien", "sac", "cap", "op lung"], match: ["phu kien", "accessor"] },
  ];

  const activeCategoryTerms = [];
  for (const hint of categoryHints) {
    if (hint.keys.some((k) => normMsg.includes(k))) {
      activeCategoryTerms.push(...hint.match);
    }
  }

  const scored = allProducts.map((p) => {
    const haystack = normalizeVi(
      `${p.tensp || ""} ${p.tendanhmuc || ""} ${p.madanhmuc || ""} ${p.mota || ""}`,
    );
    let score = 0;

    for (const tk of tokens) {
      if (haystack.includes(tk)) score += 10;
    }
    for (const ct of activeCategoryTerms) {
      if (haystack.includes(ct)) score += 6;
    }

    const price = Number(p.giaban || 0);
    if (minPrice !== null && price >= minPrice) score += 4;
    if (maxPrice !== null && price <= maxPrice) score += 4;
    if (minPrice !== null && price < minPrice) score -= 12;
    if (maxPrice !== null && price > maxPrice) score -= 12;

    if (Number(p.soluongton || 0) > 0) score += 2;
    return { product: p, score };
  });

  const wantsCheapest = /re nhat|gia thap|tiet kiem/.test(normMsg);
  const wantsExpensive = /dat nhat|cao cap|flagship|xin nhat/.test(normMsg);
  const wantsBestSeller = /ban chay|noi bat|hot|pho bien|nhieu nguoi mua/.test(normMsg);

  let filtered = scored.filter((x) => {
    const price = Number(x.product.giaban || 0);
    if (minPrice !== null && price < minPrice) return false;
    if (maxPrice !== null && price > maxPrice) return false;
    return true;
  });

  if (filtered.length === 0) filtered = scored;

  filtered.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (wantsCheapest) return Number(a.product.giaban) - Number(b.product.giaban);
    if (wantsExpensive) return Number(b.product.giaban) - Number(a.product.giaban);
    if (wantsBestSeller) return Number(b.product.tongdaban || 0) - Number(a.product.tongdaban || 0);
    return Number(b.product.tongdaban || 0) - Number(a.product.tongdaban || 0);
  });

  return {
    suggested: filtered.slice(0, 4).map((x) => x.product),
    priceIntent: { minPrice, maxPrice },
  };
}

function buildLocalFallbackReply(userMessage, suggested, allProducts, priceIntent) {
  const norm = normalizeVi(userMessage);

  // Hỏi về chính sách giao hàng / bảo hành / thanh toán / chi nhánh
  if (/bao hanh|doi tra/.test(norm)) {
    return "Tất cả sản phẩm tại **HP STORE** đều được bảo hành chính hãng **12 tháng** và hỗ trợ **1 đổi 1 trong 30 ngày** nếu có lỗi từ nhà sản xuất. Bạn có thể bảo hành tại bất kỳ chi nhánh nào của hệ thống nhé!";
  }
  if (/giao hang|ship|van chuyen|chi nhanh|dia chi/.test(norm)) {
    return "**HP STORE** hỗ trợ **giao hàng siêu tốc 2h** tại TP. Hồ Chí Minh & Hà Nội, miễn phí giao hàng cho đơn từ **300.000đ**. Bạn cũng có thể chọn chi nhánh nhận hàng gần nhất ngay tại bước thanh toán.";
  }
  if (/thanh toan|tra gop|chuyen khoan|cod|voucher|ma giam gia/.test(norm)) {
    return "HP STORE hỗ trợ thanh toán **COD (nhận hàng trả tiền)**, **Chuyển khoản mã QR VietQR** và **trả góp 0%**. Khi thanh toán bạn còn có thể áp dụng **mã giảm giá (Voucher)** và đổi điểm tích lũy HP Member!";
  }

  // Kiểm tra câu hỏi hoàn toàn ngoài phạm vi mua sắm
  const isGreeting = /^(xin chao|chao|hello|hi|alo|shop oi|ad oi)/.test(norm);
  if (isGreeting) {
    return `Xin chào bạn! Mình là **Trợ lý AI của HP STORE**. Hiện cửa hàng đang có **${allProducts.length} sản phẩm công nghệ chính hãng**. Bạn đang cần tìm **Điện thoại, Laptop, Tai nghe** hay tầm giá khoảng bao nhiêu triệu để mình gợi ý nhanh nhé?`;
  }

  if (suggested.length === 0) {
    return "Hiện tại mình chưa tìm thấy sản phẩm khớp đúng yêu cầu này trong kho HP STORE. Bạn thử mở rộng tầm giá hoặc nhắn tên dòng máy (VD: *iPhone, Samsung, MacBook, Sony*) để mình kiểm tra giúp nhé!";
  }

  const priceNote =
    priceIntent.minPrice || priceIntent.maxPrice
      ? ` trong tầm giá bạn quan tâm`
      : "";

  const lines = suggested.slice(0, 3).map((p, idx) => {
    const priceStr = Number(p.giaban || 0).toLocaleString("vi-VN") + "đ";
    const stockStr =
      Number(p.soluongton || 0) > 0
        ? `còn ${Math.round(Number(p.soluongton))} SP`
        : "tạm hết hàng";
    return `${idx + 1}. **${p.tensp}** — **${priceStr}** (${stockStr})`;
  });

  return `Dựa trên kho hàng thực tế của **HP STORE**${priceNote}, mình gợi ý cho bạn các lựa chọn nổi bật sau:\n\n${lines.join("\n")}\n\nBạn có thể bấm trực tiếp vào thẻ sản phẩm bên dưới để xem chi tiết cấu hình, đánh giá và đặt mua ngay!`;
}

async function callGeminiWithGuardrail(userMessage, history, catalogProducts) {
  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) return null;

  const model = (process.env.GEMINI_MODEL || "gemini-2.5-flash").trim();
  const compactCatalog = catalogProducts.slice(0, 40).map((p) => ({
    maSP: p.masp,
    tenSP: p.tensp,
    danhMuc: p.tendanhmuc || p.madanhmuc,
    giaBan: Number(p.giaban || 0),
    tonKho: Math.round(Number(p.soluongton || 0)),
    daBan: Number(p.tongdaban || 0),
    moTa: String(p.mota || "").slice(0, 140),
  }));

  const systemInstruction = `
Bạn là Trợ lý AI tư vấn bán hàng chính thức của cửa hàng công nghệ HP STORE (Việt Nam).
QUY TẮC BẮT BUỘC (GUARDRAIL):
1. CHỈ tư vấn dựa trên danh sách sản phẩm THẬT trong JSON bên dưới và chính sách cửa hàng. TUYỆT ĐỐI KHÔNG bịa thêm sản phẩm, giá bán hoặc tồn kho không có trong dữ liệu.
2. Nếu khách hỏi nội dung không liên quan đến mua sắm / công nghệ / HP STORE (ví dụ: giải bài tập, chính trị, y tế, thời tiết...), hãy từ chối lịch sự trong 1 câu và mời khách hỏi về sản phẩm tại HP STORE.
3. Trả lời bằng tiếng Việt tự nhiên, thân thiện, ngắn gọn (tối đa 120–160 từ), định dạng rõ ràng (in đậm tên sản phẩm và giá VNĐ).
4. Khi gợi ý sản phẩm, nhắc khách có thể bấm vào thẻ sản phẩm ngay bên dưới để xem chi tiết.

CHÍNH SÁCH CỬA HÀNG:
${STORE_POLICIES}

DANH SÁCH SẢN PHẨM THẬT TRONG KHO HP STORE (JSON):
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

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);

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
          temperature: 0.35,
          maxOutputTokens: 420,
        },
      }),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => "");
      console.warn(`⚠️ Gemini API status ${response.status}:`, errText.slice(0, 200));
      return null;
    }

    const data = await response.json();
    const text = data?.candidates?.[0]?.content?.parts
      ?.map((p) => p.text || "")
      .join("")
      .trim();
    return text || null;
  } catch (err) {
    console.warn("⚠️ Gemini API fallback kích hoạt:", err.message);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

const aiChatController = {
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

      const { suggested, priceIntent } = selectRelevantProducts(
        allProducts,
        message,
      );

      // Ưu tiên gọi Gemini API với RAG + Guardrail; nếu chưa có key hoặc hết quota thì fallback thông minh
      let reply = await callGeminiWithGuardrail(message, history, allProducts);
      let source = "gemini";

      if (!reply) {
        reply = buildLocalFallbackReply(
          message,
          suggested,
          allProducts,
          priceIntent,
        );
        source = "smart-fallback";
      }

      // Kiểm tra xem câu hỏi có liên quan đến chính sách thuần túy không (đỡ gắn card thừa nếu chỉ hỏi chào)
      const norm = normalizeVi(message);
      const isPurePolicyOrGreeting =
        /^(xin chao|chao|hello|hi|alo|cam on|thank)/.test(norm) ||
        (/bao hanh|giao hang|van chuyen|thanh toan|tra gop/.test(norm) &&
          !/iphone|samsung|laptop|macbook|tai nghe|dong ho|tablet|trieu/.test(norm));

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
