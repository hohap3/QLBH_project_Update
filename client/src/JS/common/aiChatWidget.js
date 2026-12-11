import axios from "axios";
import { getActiveCartKey, syncAddCartItem } from "./cartSync";

const WIDGET_ID = "hp-ai-chat-widget";
const STYLE_ID = "hp-ai-chat-style";
const SESSION_KEY = "hpstore_ai_chat_history_v1";

function getApiBase() {
  return (
    import.meta.env.VITE_API_URL ||
    (typeof window !== "undefined" &&
    (window.location.hostname === "localhost" ||
      window.location.hostname === "127.0.0.1")
      ? "http://localhost:5000/api"
      : "https://qlbh-project.onrender.com/api")
  );
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatBotText(raw) {
  const safe = escapeHtml(raw);
  return safe
    .replace(/(^|\n)[ \t]*[\*\-][ \t]+/g, "$1• ")
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^\*])\*([^\s\*][^\*\n]*?)\*(?!\*)/g, "$1<em>$2</em>")
    .replace(/`(.+?)`/g, '<code class="px-1 rounded bg-light text-primary">$1</code>')
    .replace(/\n/g, "<br>");
}

function resolveImg(hinhanh) {
  if (!hinhanh || hinhanh === "null" || hinhanh === "NULL") {
    return "/img/default.jpg";
  }
  if (/^https?:\/\//i.test(hinhanh)) return hinhanh;
  return `${getApiBase().replace("/api", "")}/uploads/products/${hinhanh}`;
}

function loadSavedMessages() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.slice(-20) : [];
  } catch {
    return [];
  }
}

function saveMessages(list) {
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(list.slice(-20)));
  } catch {
    // Bỏ qua nếu sessionStorage đầy
  }
}

async function quickAddProductFromChat(prod) {
  const maSP = String(prod.masp || "").trim();
  if (!maSP) return false;

  const synced = await syncAddCartItem(maSP, 1);
  if (!synced) {
    const cartKey = getActiveCartKey();
    let cart = [];
    try {
      cart = JSON.parse(localStorage.getItem(cartKey) || "[]");
    } catch {
      cart = [];
    }
    const existing = cart.find((c) => String(c.MaSP || c.masp) === maSP);
    if (existing) {
      existing.SoLuong = (parseInt(existing.SoLuong || existing.soluong, 10) || 0) + 1;
    } else {
      cart.push({
        MaSP: maSP,
        TenSP: prod.tensp || "Sản phẩm",
        GiaBan: Number(prod.giaban || 0),
        HinhAnh: prod.hinhanh || "",
        SoLuong: 1,
        SoLuongTon: Number(prod.soluongton || 99),
      });
    }
    localStorage.setItem(cartKey, JSON.stringify(cart));
    const total = cart.reduce(
      (sum, item) => sum + (parseInt(item.SoLuong || item.soluong, 10) || 0),
      0,
    );
    const badge = document.getElementById("cart-count");
    if (badge) {
      badge.innerText = total;
      badge.classList.remove("hp-badge-pop");
      void badge.offsetWidth;
      badge.classList.add("hp-badge-pop");
    }
    const mBadge = document.getElementById("mobile-cart-count");
    if (mBadge) {
      mBadge.innerText = total;
      mBadge.style.display = total > 0 ? "flex" : "none";
    }
  }
  return true;
}

function injectStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = `
    .hp-ai-fab {
      position: fixed;
      right: 22px;
      bottom: 24px;
      z-index: 1055;
      background: linear-gradient(135deg, #0f172a 0%, #2563eb 100%);
      color: #ffffff;
      border: 1.5px solid rgba(255, 255, 255, 0.22);
      border-radius: 999px;
      padding: 11px 18px;
      display: inline-flex;
      align-items: center;
      gap: 9px;
      font-weight: 700;
      font-size: 13.5px;
      box-shadow: 0 12px 28px rgba(15, 23, 42, 0.28);
      cursor: pointer;
      transition: transform 0.2s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.2s ease;
    }
    .hp-ai-fab:hover {
      transform: translateY(-3px);
      box-shadow: 0 16px 34px rgba(37, 99, 235, 0.36);
    }
    .hp-ai-fab-dot {
      width: 9px;
      height: 9px;
      border-radius: 50%;
      background: #4ade80;
      box-shadow: 0 0 0 3px rgba(74, 222, 128, 0.28);
    }
    .hp-ai-panel {
      position: fixed;
      right: 22px;
      bottom: 84px;
      width: 390px;
      max-width: calc(100vw - 24px);
      height: 540px;
      max-height: calc(100vh - 120px);
      background: #ffffff;
      border-radius: 18px;
      border: 1px solid #e2e8f0;
      box-shadow: 0 24px 60px rgba(15, 23, 42, 0.26);
      z-index: 1056;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      opacity: 0;
      transform: translateY(14px) scale(0.97);
      pointer-events: none;
      transition: opacity 0.22s ease, transform 0.24s cubic-bezier(0.22, 1, 0.36, 1);
    }
    .hp-ai-panel.open {
      opacity: 1;
      transform: none;
      pointer-events: auto;
    }
    .hp-ai-header {
      background: linear-gradient(135deg, #0f172a 0%, #1e293b 65%, #1d4ed8 100%);
      color: #ffffff;
      padding: 13px 15px;
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .hp-ai-messages {
      flex: 1;
      overflow-y: auto;
      padding: 14px;
      background: #f8fafc;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .hp-ai-bubble {
      max-width: 88%;
      padding: 10px 13px;
      border-radius: 14px;
      font-size: 13.2px;
      line-height: 1.5;
      word-break: break-word;
    }
    .hp-ai-bubble.bot {
      align-self: flex-start;
      background: #ffffff;
      color: #0f172a;
      border: 1px solid #e2e8f0;
      border-bottom-left-radius: 4px;
    }
    .hp-ai-bubble.user {
      align-self: flex-end;
      background: linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%);
      color: #ffffff;
      border-bottom-right-radius: 4px;
    }
    .hp-ai-prod-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
      margin-top: 8px;
    }
    .hp-ai-prod-row {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 8px;
      border-radius: 11px;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      transition: border-color 0.16s ease, background-color 0.16s ease;
    }
    .hp-ai-prod-row:hover {
      border-color: #2563eb;
      background: #eff6ff;
    }
    .hp-ai-prod-link {
      display: flex;
      align-items: center;
      gap: 9px;
      flex: 1;
      min-width: 0;
      text-decoration: none;
      color: inherit;
    }
    .hp-ai-prod-link img {
      width: 46px;
      height: 46px;
      object-fit: contain;
      border-radius: 8px;
      background: #ffffff;
      border: 1px solid #e2e8f0;
      flex-shrink: 0;
    }
    .hp-ai-add-cart-btn {
      flex-shrink: 0;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 700;
      padding: 5px 9px;
      border: 1px solid #2563eb;
      background: #eff6ff;
      color: #2563eb;
      cursor: pointer;
      transition: all 0.15s ease;
    }
    .hp-ai-add-cart-btn:hover:not(:disabled) {
      background: #2563eb;
      color: #ffffff;
    }
    .hp-ai-add-cart-btn:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }
    .hp-ai-msg-actions {
      display: flex;
      align-items: center;
      gap: 6px;
      margin-top: 8px;
      padding-top: 6px;
      border-top: 1px dashed #e2e8f0;
    }
    .hp-ai-fb-btn {
      border: 1px solid #e2e8f0;
      background: #f8fafc;
      color: #64748b;
      font-size: 11px;
      border-radius: 999px;
      padding: 2px 8px;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      transition: all 0.15s ease;
    }
    .hp-ai-fb-btn:hover {
      border-color: #2563eb;
      color: #2563eb;
      background: #eff6ff;
    }
    .hp-ai-fb-btn.is-up {
      border-color: #16a34a;
      background: #ecfdf5;
      color: #15803d;
    }
    .hp-ai-fb-btn.is-down {
      border-color: #f59e0b;
      background: #fffbeb;
      color: #b45309;
    }
    .hp-ai-fb-note {
      font-size: 11px;
      color: #64748b;
      margin-left: auto;
    }
    .hp-ai-quick-chips {
      padding: 8px 12px;
      background: #ffffff;
      border-top: 1px solid #f1f5f9;
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      max-height: 90px;
      overflow-y: auto;
      scrollbar-width: thin;
      scrollbar-color: #cbd5e1 transparent;
    }
    .hp-ai-chip {
      border: 1px solid #cbd5e1;
      background: #f8fafc;
      color: #1e293b;
      font-size: 11.5px;
      font-weight: 600;
      border-radius: 999px;
      padding: 4px 10px;
      white-space: nowrap;
      cursor: pointer;
    }
    .hp-ai-chip:hover {
      border-color: #2563eb;
      color: #2563eb;
      background: #eff6ff;
    }
    .hp-ai-footer {
      padding: 10px 12px;
      background: #ffffff;
      border-top: 1px solid #e2e8f0;
      display: flex;
      gap: 8px;
      align-items: center;
    }
    .hp-ai-input {
      flex: 1;
      border: 1px solid #cbd5e1;
      border-radius: 999px;
      padding: 8px 14px;
      font-size: 13.5px;
      outline: none;
    }
    .hp-ai-input:focus {
      border-color: #2563eb;
      box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.14);
    }
    .hp-ai-send {
      width: 38px;
      height: 38px;
      border-radius: 50%;
      border: none;
      background: linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%);
      color: #ffffff;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      flex-shrink: 0;
    }
    .hp-ai-send:disabled { opacity: 0.6; cursor: not-allowed; }
    .hp-ai-fab.has-hotline {
      bottom: 84px;
      right: 24px;
    }
    .hp-ai-panel.has-hotline {
      bottom: 142px;
      right: 24px;
    }
    @media (max-width: 767.98px) {
      .hp-ai-fab {
        right: 14px;
        bottom: 78px;
        padding: 10px 14px;
        font-size: 12.5px;
      }
      .hp-ai-fab.has-hotline {
        bottom: 136px;
        right: 14px;
      }
      .hp-ai-panel {
        right: 12px;
        bottom: 130px;
        width: calc(100vw - 24px);
        height: 430px;
      }
      .hp-ai-panel.has-hotline {
        bottom: 186px;
        max-height: calc(100vh - 210px);
      }
    }
  `;
  document.head.appendChild(style);
}

export function initAiChatWidget() {
  if (typeof document === "undefined" || document.getElementById(WIDGET_ID)) {
    return;
  }

  const path = window.location.pathname || "";
  if (/dashboard|employeeManager/i.test(path)) return;

  const mount = () => {
    if (document.getElementById(WIDGET_ID)) return;
    injectStyles();

    const currentProductId = /product-detail/i.test(
      window.location.pathname || "",
    )
      ? new URLSearchParams(window.location.search).get("id")
      : null;

    const contextualChipHtml = currentProductId
      ? `<button type="button" class="hp-ai-chip" data-q="Sản phẩm này có tốt không? Phù hợp với nhu cầu nào?">⭐ Máy này có tốt không?</button>`
      : "";

    const defaultChipsHtml = `
      ${contextualChipHtml}
      <button type="button" class="hp-ai-chip" data-q="Hiện shop có mã giảm giá Voucher nào không?">🎟️ Mã giảm giá</button>
      <button type="button" class="hp-ai-chip" data-q="Đơn hàng gần nhất của mình giao tới đâu rồi?">📦 Đơn của tôi</button>
      <button type="button" class="hp-ai-chip" data-q="Shop đang có những mẫu iPhone nào?">📱 iPhone đang bán</button>
      <button type="button" class="hp-ai-chip" data-q="Tư vấn laptop dưới 25 triệu">💻 Laptop &lt; 25tr</button>
      <button type="button" class="hp-ai-chip" data-q="Tư vấn laptop gaming chơi game mượt">🎮 Laptop Gaming</button>
      <button type="button" class="hp-ai-chip" data-q="Chính sách trả góp 0% tại shop như thế nào?">💳 Trả góp 0%</button>
      <button type="button" class="hp-ai-chip" data-q="Kiểm tra tồn kho tại chi nhánh TP.HCM">🏪 Kho TP.HCM</button>
      <button type="button" class="hp-ai-chip" data-q="Chính sách bảo hành và đổi trả của shop?">🛡️ Bảo hành</button>
      <button type="button" class="hp-ai-chip" data-q="Địa chỉ cửa hàng và giờ mở cửa?">📍 Địa chỉ &amp; Giờ mở cửa</button>
      <button type="button" class="hp-ai-chip" data-q="Hướng dẫn mình cách đặt hàng và dùng mã giảm giá">📖 Cách đặt hàng</button>
    `;

    const wrapper = document.createElement("div");
    wrapper.id = WIDGET_ID;
    wrapper.innerHTML = `
      <button type="button" class="hp-ai-fab" id="hpAiFabBtn" aria-label="Mở Trợ lý AI HP STORE">
        <span class="hp-ai-fab-dot"></span>
        <i class="fa-solid fa-robot"></i>
        <span>Trợ lý AI</span>
      </button>

      <div class="hp-ai-panel" id="hpAiPanel" role="dialog" aria-label="Trợ lý tư vấn HP STORE">
        <div class="hp-ai-header">
          <div class="d-flex align-items-center gap-2">
            <div class="rounded-circle d-flex align-items-center justify-content-center" style="width:34px;height:34px;background:rgba(255,255,255,0.16);">
              <i class="fa-solid fa-robot"></i>
            </div>
            <div class="lh-sm">
              <div class="fw-bold" style="font-size:14px;">Trợ lý AI HP STORE</div>
              <div style="font-size:11px;color:#cbd5e1;">Tư vấn · Voucher · Tra cứu đơn 24/7</div>
            </div>
          </div>
          <div class="d-flex align-items-center gap-1">
            <button type="button" id="hpAiClearBtn" class="btn btn-sm text-white-50 p-1" title="Làm mới cuộc trò chuyện" aria-label="Xóa lịch sử chat">
              <i class="fa-solid fa-rotate-right"></i>
            </button>
            <button type="button" id="hpAiCloseBtn" class="btn btn-sm text-white p-1" aria-label="Đóng khung chat">
              <i class="fa-solid fa-xmark fs-5"></i>
            </button>
          </div>
        </div>

        <div class="hp-ai-messages" id="hpAiMessages"></div>

        <div class="hp-ai-quick-chips" id="hpAiQuickChips">
          ${defaultChipsHtml}
        </div>

        <form class="hp-ai-footer" id="hpAiForm">
          <input
            type="text"
            class="hp-ai-input"
            id="hpAiInput"
            placeholder="Hỏi sản phẩm, Voucher, đơn hàng..."
            maxlength="400"
            autocomplete="off"
          />
          <button type="submit" class="hp-ai-send" id="hpAiSendBtn" aria-label="Gửi tin nhắn">
            <i class="fa-solid fa-paper-plane"></i>
          </button>
        </form>
      </div>
    `;
    document.body.appendChild(wrapper);

    const fab = document.getElementById("hpAiFabBtn");
    const panel = document.getElementById("hpAiPanel");
    const closeBtn = document.getElementById("hpAiCloseBtn");
    const clearBtn = document.getElementById("hpAiClearBtn");
    const form = document.getElementById("hpAiForm");
    const input = document.getElementById("hpAiInput");
    const sendBtn = document.getElementById("hpAiSendBtn");
    const msgBox = document.getElementById("hpAiMessages");
    const quickChips = document.getElementById("hpAiQuickChips");

    if (document.querySelector(".hp-floating-hotline")) {
      fab.classList.add("has-hotline");
      panel.classList.add("has-hotline");
    }

    const WELCOME_HTML =
      "Xin chào! Mình là <strong>Trợ lý AI của HP STORE</strong> 👋<br>Mình có thể tư vấn chọn máy, gợi ý mã Voucher đang chạy, tra cứu đơn hàng của bạn hoặc hướng dẫn đặt hàng nhanh!";

    let savedMessages = loadSavedMessages();
    const productCache = new Map();
    let isBusy = false;

    const scrollBottom = () => {
      msgBox.scrollTop = msgBox.scrollHeight;
    };

    const renderWelcome = () => {
      const div = document.createElement("div");
      div.className = "hp-ai-bubble bot";
      div.innerHTML = WELCOME_HTML;
      msgBox.appendChild(div);
    };

    const appendUserBubble = (text) => {
      const div = document.createElement("div");
      div.className = "hp-ai-bubble user";
      div.textContent = text;
      msgBox.appendChild(div);
      scrollBottom();
    };

    const appendBotBubble = (replyText, products = []) => {
      const div = document.createElement("div");
      div.className = "hp-ai-bubble bot";

      const cardsHtml =
        Array.isArray(products) && products.length > 0
          ? `<div class="hp-ai-prod-list">${products
              .map((p) => {
                productCache.set(String(p.masp), p);
                const price = Number(p.giaban || 0).toLocaleString("vi-VN");
                const stock = Math.round(Number(p.soluongton || 0));
                const stockBadge =
                  stock > 0
                    ? `<span class="text-success fw-semibold" style="font-size:11px;">Còn ${stock} SP</span>`
                    : `<span class="text-danger fw-semibold" style="font-size:11px;">Hết hàng</span>`;
                return `
                  <div class="hp-ai-prod-row">
                    <a class="hp-ai-prod-link" href="/src/pages/product-detail.html?id=${encodeURIComponent(p.masp)}">
                      <img src="${resolveImg(p.hinhanh)}" alt="${escapeHtml(p.tensp)}" onerror="this.src='/img/default.jpg'" />
                      <div class="flex-grow-1 overflow-hidden">
                        <div class="fw-bold text-dark text-truncate" style="font-size:12.2px;">${escapeHtml(p.tensp)}</div>
                        <div class="d-flex align-items-center gap-2 mt-1">
                          <span class="fw-bold text-primary" style="font-size:12px;">${price}đ</span>
                          ${stockBadge}
                        </div>
                      </div>
                    </a>
                    <button
                      type="button"
                      class="hp-ai-add-cart-btn"
                      data-add-cart-id="${escapeHtml(p.masp)}"
                      ${stock <= 0 ? "disabled" : ""}
                      title="Thêm nhanh vào giỏ hàng"
                    >
                      <i class="fa-solid fa-cart-plus"></i>
                    </button>
                  </div>`;
              })
              .join("")}</div>`
          : "";

      const actionsHtml = `
        <div class="hp-ai-msg-actions" data-raw-text="${escapeHtml(replyText)}">
          <button type="button" class="hp-ai-fb-btn" data-fb="up" title="Câu trả lời hữu ích">
            <i class="fa-regular fa-thumbs-up"></i>
          </button>
          <button type="button" class="hp-ai-fb-btn" data-fb="down" title="Chưa đúng ý tôi">
            <i class="fa-regular fa-thumbs-down"></i>
          </button>
          <button type="button" class="hp-ai-fb-btn" data-fb="copy" title="Sao chép nội dung">
            <i class="fa-regular fa-copy"></i> Copy
          </button>
          <span class="hp-ai-fb-note"></span>
        </div>`;

      div.innerHTML = `<div>${formatBotText(replyText)}</div>${cardsHtml}${actionsHtml}`;
      msgBox.appendChild(div);
      scrollBottom();
    };

    // Khôi phục lịch sử chat theo phiên khi chuyển trang
    renderWelcome();
    savedMessages.forEach((m) => {
      if (m.role === "user") {
        appendUserBubble(m.text);
      } else {
        appendBotBubble(m.text, m.products || []);
      }
    });

    // Event delegation cho nút "+ Giỏ hàng" và nút đánh giá 👍 / 👎 / Copy trong khung chat
    msgBox.addEventListener("click", async (e) => {
      const fbBtn = e.target.closest(".hp-ai-fb-btn[data-fb]");
      if (fbBtn) {
        const type = fbBtn.getAttribute("data-fb");
        const bar = fbBtn.closest(".hp-ai-msg-actions");
        const noteEl = bar?.querySelector(".hp-ai-fb-note");
        if (type === "copy") {
          const rawText = bar?.getAttribute("data-raw-text") || "";
          try {
            await navigator.clipboard.writeText(rawText);
            const orig = fbBtn.innerHTML;
            fbBtn.innerHTML = '<i class="fa-solid fa-check text-success"></i> Đã chép';
            setTimeout(() => {
              fbBtn.innerHTML = orig;
            }, 1400);
          } catch {}
          return;
        }
        const upBtn = bar?.querySelector('[data-fb="up"]');
        const downBtn = bar?.querySelector('[data-fb="down"]');
        if (type === "up") {
          upBtn?.classList.add("is-up");
          downBtn?.classList.remove("is-down");
          if (noteEl) noteEl.textContent = "Cảm ơn đánh giá của bạn!";
        } else if (type === "down") {
          downBtn?.classList.add("is-down");
          upBtn?.classList.remove("is-up");
          if (noteEl) {
            noteEl.textContent = "Thử hỏi rõ tên máy hoặc gọi 1800.6868 nhé!";
          }
        }
        return;
      }

      const btn = e.target.closest(".hp-ai-add-cart-btn[data-add-cart-id]");
      if (!btn || btn.disabled) return;
      const maSP = btn.getAttribute("data-add-cart-id");
      const prod = productCache.get(String(maSP));
      if (!prod) return;

      btn.disabled = true;
      const origHtml = btn.innerHTML;
      btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>';
      try {
        await quickAddProductFromChat(prod);
        btn.innerHTML = '<i class="fa-solid fa-check"></i>';
        btn.style.background = "#16a34a";
        btn.style.borderColor = "#16a34a";
        btn.style.color = "#ffffff";
        setTimeout(() => {
          btn.innerHTML = origHtml;
          btn.style.background = "";
          btn.style.borderColor = "";
          btn.style.color = "";
          btn.disabled = false;
        }, 1400);
      } catch {
        btn.innerHTML = origHtml;
        btn.disabled = false;
      }
    });

    const sendMessage = async (text) => {
      const clean = String(text || "").trim();
      if (!clean || isBusy) return;
      isBusy = true;
      sendBtn.disabled = true;
      input.value = "";

      appendUserBubble(clean);

      const typingEl = document.createElement("div");
      typingEl.className = "hp-ai-bubble bot text-muted";
      typingEl.innerHTML = `<i class="fa-solid fa-spinner fa-spin me-1 text-primary"></i> Đang kiểm tra dữ liệu HP STORE...`;
      msgBox.appendChild(typingEl);
      scrollBottom();

      const historyPayload = savedMessages
        .slice(-6)
        .map((m) => ({ role: m.role === "user" ? "user" : "model", text: m.text }));

      try {
        let authToken = localStorage.getItem("token") || "";
        if (!authToken) {
          try {
            const u = JSON.parse(
              localStorage.getItem("hpstore_user") ||
                localStorage.getItem("user") ||
                "null",
            );
            authToken = u?.token || "";
          } catch {
            authToken = "";
          }
        }
        const headers = authToken ? { Authorization: `Bearer ${authToken}` } : {};

        const res = await axios.post(
          `${getApiBase()}/ai/chat`,
          {
            message: clean,
            history: historyPayload,
            currentProductId,
          },
          { headers, timeout: 18000 },
        );
        typingEl.remove();

        const reply =
          res.data?.reply || "Mình chưa có thông tin phù hợp, bạn thử hỏi lại nhé!";
        const products = res.data?.products || [];
        appendBotBubble(reply, products);

        // Cập nhật các nút gợi ý câu hỏi tiếp theo động theo ngữ cảnh
        const nextChips = res.data?.quickReplies;
        if (Array.isArray(nextChips) && nextChips.length > 0 && quickChips) {
          quickChips.innerHTML = nextChips
            .slice(0, 8)
            .map(
              (c) =>
                `<button type="button" class="hp-ai-chip" data-q="${escapeHtml(c.query || c.label)}">${escapeHtml(c.label)}</button>`,
            )
            .join("");
        }

        savedMessages.push({ role: "user", text: clean });
        savedMessages.push({ role: "model", text: reply, products });
        savedMessages = savedMessages.slice(-20);
        saveMessages(savedMessages);
      } catch (err) {
        typingEl.remove();
        const errMsg =
          err.response?.data?.message ||
          "Kết nối trợ lý AI tạm gián đoạn, bạn thử lại sau vài giây nhé!";
        appendBotBubble(errMsg);
      } finally {
        isBusy = false;
        sendBtn.disabled = false;
        input.focus();
      }
    };

    fab.addEventListener("click", () => {
      panel.classList.toggle("open");
      if (panel.classList.contains("open")) {
        scrollBottom();
        setTimeout(() => input.focus(), 180);
      }
    });

    closeBtn.addEventListener("click", () => {
      panel.classList.remove("open");
    });

    clearBtn.addEventListener("click", () => {
      savedMessages = [];
      sessionStorage.removeItem(SESSION_KEY);
      msgBox.innerHTML = "";
      if (quickChips) quickChips.innerHTML = defaultChipsHtml;
      renderWelcome();
    });

    quickChips.addEventListener("click", (e) => {
      const chip = e.target.closest(".hp-ai-chip");
      if (!chip) return;
      const q = chip.getAttribute("data-q");
      if (q) sendMessage(q);
    });

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      sendMessage(input.value);
    });

    // Cho phép các tính năng khác (như Bảng so sánh sản phẩm) mở khung chat và gửi câu hỏi tự động
    window.hpOpenAiWithQuery = (queryText) => {
      panel.classList.add("open");
      scrollBottom();
      if (queryText) sendMessage(queryText);
    };
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mount);
  } else {
    mount();
  }
}
