import axios from "axios";

const WIDGET_ID = "hp-ai-chat-widget";
const STYLE_ID = "hp-ai-chat-style";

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
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*(.+?)\*/g, "<em>$1</em>")
    .replace(/\n/g, "<br>");
}

function resolveImg(hinhanh) {
  if (!hinhanh || hinhanh === "null" || hinhanh === "NULL") {
    return "/img/default.jpg";
  }
  if (/^https?:\/\//i.test(hinhanh)) return hinhanh;
  return `${getApiBase().replace("/api", "")}/uploads/products/${hinhanh}`;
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
      width: 380px;
      max-width: calc(100vw - 24px);
      height: 530px;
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
      padding: 14px 16px;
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
      max-width: 86%;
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
    .hp-ai-prod-card {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 8px;
      border-radius: 11px;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      text-decoration: none;
      color: inherit;
      transition: border-color 0.16s ease, background-color 0.16s ease;
    }
    .hp-ai-prod-card:hover {
      border-color: #2563eb;
      background: #eff6ff;
    }
    .hp-ai-prod-card img {
      width: 48px;
      height: 48px;
      object-fit: contain;
      border-radius: 8px;
      background: #ffffff;
      border: 1px solid #e2e8f0;
      flex-shrink: 0;
    }
    .hp-ai-quick-chips {
      padding: 8px 12px;
      background: #ffffff;
      border-top: 1px solid #f1f5f9;
      display: flex;
      flex-wrap: nowrap;
      overflow-x: auto;
      gap: 6px;
      scrollbar-width: none;
    }
    .hp-ai-quick-chips::-webkit-scrollbar { display: none; }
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

  // Không hiện widget tư vấn khách hàng trên các trang quản trị
  const path = window.location.pathname || "";
  if (/dashboard|employeeManager/i.test(path)) return;

  const mount = () => {
    if (document.getElementById(WIDGET_ID)) return;
    injectStyles();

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
              <div style="font-size:11px;color:#cbd5e1;">Tư vấn theo kho hàng thực tế 24/7</div>
            </div>
          </div>
          <button type="button" id="hpAiCloseBtn" class="btn btn-sm text-white p-1" aria-label="Đóng khung chat">
            <i class="fa-solid fa-xmark fs-5"></i>
          </button>
        </div>

        <div class="hp-ai-messages" id="hpAiMessages">
          <div class="hp-ai-bubble bot">
            Xin chào! Mình là <strong>Trợ lý AI của HP STORE</strong> 👋<br>
            Mình có thể gợi ý sản phẩm theo tầm giá, kiểm tra tồn kho hoặc giải đáp bảo hành &amp; giao hàng. Bạn đang tìm máy gì?
          </div>
        </div>

        <div class="hp-ai-quick-chips" id="hpAiQuickChips">
          <button type="button" class="hp-ai-chip" data-q="Tư vấn laptop dưới 25 triệu">💻 Laptop &lt; 25tr</button>
          <button type="button" class="hp-ai-chip" data-q="Điện thoại bán chạy nhất hiện tại">📱 ĐT bán chạy</button>
          <button type="button" class="hp-ai-chip" data-q="Tai nghe hoặc phụ kiện giá tốt">🎧 Phụ kiện hot</button>
          <button type="button" class="hp-ai-chip" data-q="Chính sách bảo hành và giao hàng của HP STORE">🛡️ Bảo hành &amp; Ship</button>
        </div>

        <form class="hp-ai-footer" id="hpAiForm">
          <input
            type="text"
            class="hp-ai-input"
            id="hpAiInput"
            placeholder="Hỏi về sản phẩm, tầm giá..."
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

    // Tự động đẩy nút AI lên trên nếu trang có nút Hotline nổi ở góc phải dưới
    if (document.querySelector(".hp-floating-hotline")) {
      fab.classList.add("has-hotline");
      panel.classList.add("has-hotline");
    }
    const form = document.getElementById("hpAiForm");
    const input = document.getElementById("hpAiInput");
    const sendBtn = document.getElementById("hpAiSendBtn");
    const msgBox = document.getElementById("hpAiMessages");
    const quickChips = document.getElementById("hpAiQuickChips");

    const history = [];
    let isBusy = false;

    const scrollBottom = () => {
      msgBox.scrollTop = msgBox.scrollHeight;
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
                const price = Number(p.giaban || 0).toLocaleString("vi-VN");
                const stock = Math.round(Number(p.soluongton || 0));
                const stockBadge =
                  stock > 0
                    ? `<span class="text-success fw-semibold" style="font-size:11px;">Còn ${stock} SP</span>`
                    : `<span class="text-danger fw-semibold" style="font-size:11px;">Hết hàng</span>`;
                return `
                  <a class="hp-ai-prod-card" href="/src/pages/product-detail.html?id=${encodeURIComponent(p.masp)}">
                    <img src="${resolveImg(p.hinhanh)}" alt="${escapeHtml(p.tensp)}" onerror="this.src='/img/default.jpg'" />
                    <div class="flex-grow-1 overflow-hidden">
                      <div class="fw-bold text-dark text-truncate" style="font-size:12.5px;">${escapeHtml(p.tensp)}</div>
                      <div class="d-flex align-items-center justify-content-between mt-1">
                        <span class="fw-bold text-primary" style="font-size:12.5px;">${price}đ</span>
                        ${stockBadge}
                      </div>
                    </div>
                  </a>`;
              })
              .join("")}</div>`
          : "";

      div.innerHTML = `<div>${formatBotText(replyText)}</div>${cardsHtml}`;
      msgBox.appendChild(div);
      scrollBottom();
    };

    const sendMessage = async (text) => {
      const clean = String(text || "").trim();
      if (!clean || isBusy) return;
      isBusy = true;
      sendBtn.disabled = true;
      input.value = "";

      appendUserBubble(clean);

      const typingEl = document.createElement("div");
      typingEl.className = "hp-ai-bubble bot text-muted";
      typingEl.innerHTML = `<i class="fa-solid fa-spinner fa-spin me-1 text-primary"></i> Đang kiểm tra kho HP STORE...`;
      msgBox.appendChild(typingEl);
      scrollBottom();

      try {
        const res = await axios.post(
          `${getApiBase()}/ai/chat`,
          { message: clean, history: history.slice(-6) },
          { timeout: 18000 },
        );
        typingEl.remove();

        const reply =
          res.data?.reply || "Mình chưa có thông tin phù hợp, bạn thử hỏi lại nhé!";
        const products = res.data?.products || [];
        appendBotBubble(reply, products);

        history.push({ role: "user", text: clean });
        history.push({ role: "model", text: reply });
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
        setTimeout(() => input.focus(), 180);
      }
    });

    closeBtn.addEventListener("click", () => {
      panel.classList.remove("open");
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
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mount);
  } else {
    mount();
  }
}
