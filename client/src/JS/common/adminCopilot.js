// client/src/JS/common/adminCopilot.js
// Trợ lý AI vận hành nội bộ dành riêng cho Admin & Nhân viên (JWT protected)

const API_BASE =
  import.meta.env.VITE_API_URL ||
  (typeof window !== "undefined" &&
  (window.location.hostname === "localhost" ||
    window.location.hostname === "127.0.0.1")
    ? "http://localhost:5000/api"
    : "https://qlbh-project.onrender.com/api");

function getToken() {
  let token = localStorage.getItem("token") || "";
  if (!token) {
    try {
      const u = JSON.parse(
        localStorage.getItem("hpstore_user") || localStorage.getItem("user") || "{}",
      );
      token = u?.token || "";
    } catch {}
  }
  return token;
}

function getStaffDisplayName() {
  try {
    const u = JSON.parse(
      localStorage.getItem("hpstore_user") || localStorage.getItem("user") || "{}",
    );
    return u?.fullName || u?.name || u?.HoTen || u?.username || "Quản trị viên";
  } catch {
    return "Quản trị viên";
  }
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatCopilotText(raw) {
  return escapeHtml(raw)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/^[-*]\s+/gm, "• ")
    .replace(/\n/g, "<br/>");
}

function injectStyles() {
  if (document.getElementById("hp-admin-copilot-style")) return;
  const style = document.createElement("style");
  style.id = "hp-admin-copilot-style";
  style.textContent = `
    .hp-copilot-fab {
      position: fixed;
      right: 22px;
      bottom: 22px;
      z-index: 1080;
      display: inline-flex;
      align-items: center;
      gap: 9px;
      padding: 11px 18px;
      border: 1px solid rgba(255,255,255,0.16);
      border-radius: 999px;
      background: linear-gradient(135deg, #0f172a 0%, #1e3a8a 60%, #2563eb 100%);
      color: #ffffff;
      font-size: 13.5px;
      font-weight: 700;
      box-shadow: 0 12px 30px rgba(15, 23, 42, 0.28);
      cursor: pointer;
      transition: transform 0.18s ease, box-shadow 0.18s ease;
    }
    .hp-copilot-fab:hover {
      transform: translateY(-2px);
      box-shadow: 0 16px 34px rgba(37, 99, 235, 0.34);
    }
    .hp-copilot-dot {
      width: 9px;
      height: 9px;
      border-radius: 50%;
      background: #22c55e;
      box-shadow: 0 0 0 3px rgba(34, 197, 94, 0.25);
    }
    .hp-copilot-panel {
      position: fixed;
      right: 22px;
      bottom: 82px;
      z-index: 1085;
      width: 400px;
      max-width: calc(100vw - 24px);
      height: 540px;
      max-height: calc(100vh - 110px);
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 18px;
      box-shadow: 0 22px 55px rgba(15, 23, 42, 0.24);
      display: none;
      flex-direction: column;
      overflow: hidden;
      font-family: inherit;
    }
    .hp-copilot-panel.open {
      display: flex;
    }
    .hp-copilot-head {
      background: linear-gradient(135deg, #0f172a 0%, #1e293b 55%, #1d4ed8 100%);
      color: #ffffff;
      padding: 13px 16px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    .hp-copilot-head-title {
      font-size: 14px;
      font-weight: 700;
      line-height: 1.2;
    }
    .hp-copilot-head-sub {
      font-size: 11px;
      color: #cbd5e1;
      margin-top: 2px;
    }
    .hp-copilot-close {
      background: rgba(255,255,255,0.12);
      border: 0;
      color: #ffffff;
      width: 30px;
      height: 30px;
      border-radius: 8px;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .hp-copilot-close:hover {
      background: rgba(255,255,255,0.24);
    }
    .hp-copilot-msgs {
      flex: 1;
      overflow-y: auto;
      padding: 14px;
      background: #f8fafc;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .hp-copilot-bubble {
      max-width: 88%;
      padding: 10px 13px;
      border-radius: 14px;
      font-size: 13px;
      line-height: 1.5;
      word-break: break-word;
    }
    .hp-copilot-bubble.bot {
      align-self: flex-start;
      background: #ffffff;
      color: #0f172a;
      border: 1px solid #e2e8f0;
      border-bottom-left-radius: 4px;
    }
    .hp-copilot-bubble.user {
      align-self: flex-end;
      background: #2563eb;
      color: #ffffff;
      border-bottom-right-radius: 4px;
    }
    .hp-copilot-source {
      font-size: 10.5px;
      color: #64748b;
      margin-top: 6px;
      display: flex;
      align-items: center;
      gap: 5px;
    }
    .hp-copilot-chips {
      padding: 8px 12px;
      background: #ffffff;
      border-top: 1px solid #e2e8f0;
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      max-height: 88px;
      overflow-y: auto;
    }
    .hp-copilot-chip {
      border: 1px solid #cbd5e1;
      background: #f8fafc;
      color: #1e293b;
      font-size: 11.5px;
      font-weight: 600;
      padding: 4px 10px;
      border-radius: 999px;
      cursor: pointer;
      transition: all 0.15s ease;
    }
    .hp-copilot-chip:hover {
      border-color: #2563eb;
      background: #eff6ff;
      color: #1d4ed8;
    }
    .hp-copilot-form {
      padding: 10px 12px;
      background: #ffffff;
      border-top: 1px solid #e2e8f0;
      display: flex;
      gap: 8px;
    }
    .hp-copilot-input {
      flex: 1;
      border: 1px solid #cbd5e1;
      border-radius: 10px;
      padding: 8px 12px;
      font-size: 13px;
      outline: none;
    }
    .hp-copilot-input:focus {
      border-color: #2563eb;
      box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.12);
    }
    .hp-copilot-send {
      background: #2563eb;
      color: #ffffff;
      border: 0;
      border-radius: 10px;
      padding: 0 14px;
      font-weight: 600;
      font-size: 13px;
      cursor: pointer;
    }
    .hp-copilot-send:disabled {
      opacity: 0.55;
      cursor: not-allowed;
    }
  `;
  document.head.appendChild(style);
}

const DEFAULT_CHIPS = [
  "Đơn chờ xác nhận hôm nay?",
  "Doanh thu tháng này thế nào?",
  "Chi nhánh nào sắp hết hàng?",
  "Top 5 sản phẩm bán chạy?",
  "Phiếu đổi trả nào đang chờ?",
  "Sản phẩm tồn chậm nên xả kho?",
];

export function initAdminCopilot() {
  if (document.getElementById("hpAdminCopilotRoot")) return;
  injectStyles();

  const root = document.createElement("div");
  root.id = "hpAdminCopilotRoot";
  root.innerHTML = `
    <button type="button" class="hp-copilot-fab" id="hpCopilotToggle" title="Trợ lý AI vận hành nội bộ">
      <span class="hp-copilot-dot"></span>
      <i class="fa-solid fa-robot"></i>
      <span>AI Copilot Nội Bộ</span>
    </button>

    <div class="hp-copilot-panel" id="hpCopilotPanel" aria-label="AI Copilot vận hành nội bộ">
      <div class="hp-copilot-head">
        <div class="d-flex align-items-center gap-2">
          <span class="rounded-circle bg-primary bg-opacity-25 d-inline-flex align-items-center justify-content-center" style="width: 34px; height: 34px;">
            <i class="fa-solid fa-wand-magic-sparkles text-info"></i>
          </span>
          <div>
            <div class="hp-copilot-head-title">HP STORE · AI Copilot Nội Bộ</div>
            <div class="hp-copilot-head-sub">Hỏi đáp số liệu vận hành theo thời gian thực</div>
          </div>
        </div>
        <button type="button" class="hp-copilot-close" id="hpCopilotClose" title="Thu gọn">
          <i class="fa-solid fa-xmark"></i>
        </button>
      </div>

      <div class="hp-copilot-msgs" id="hpCopilotMsgs"></div>
      <div class="hp-copilot-chips" id="hpCopilotChips"></div>

      <form class="hp-copilot-form" id="hpCopilotForm">
        <input
          type="text"
          class="hp-copilot-input"
          id="hpCopilotInput"
          placeholder="Hỏi nhanh doanh thu, đơn chờ, tồn kho..."
          autocomplete="off"
        />
        <button type="submit" class="hp-copilot-send" id="hpCopilotSend">
          <i class="fa-solid fa-paper-plane"></i>
        </button>
      </form>
    </div>
  `;

  document.body.appendChild(root);

  const toggleBtn = document.getElementById("hpCopilotToggle");
  const panel = document.getElementById("hpCopilotPanel");
  const closeBtn = document.getElementById("hpCopilotClose");
  const msgsEl = document.getElementById("hpCopilotMsgs");
  const chipsEl = document.getElementById("hpCopilotChips");
  const form = document.getElementById("hpCopilotForm");
  const input = document.getElementById("hpCopilotInput");
  const sendBtn = document.getElementById("hpCopilotSend");

  let isBusy = false;

  const appendMessage = (role, text, source = "") => {
    const div = document.createElement("div");
    div.className = `hp-copilot-bubble ${role}`;
    if (role === "bot") {
      const sourceBadge = source
        ? `<div class="hp-copilot-source"><i class="fa-solid fa-microchip"></i>${
            String(source).startsWith("gemini:") ? "Powered by Gemini AI · Dữ liệu thật" : "Dữ liệu trực tiếp từ hệ thống"
          }</div>`
        : "";
      div.innerHTML = `${formatCopilotText(text)}${sourceBadge}`;
    } else {
      div.textContent = text;
    }
    msgsEl.appendChild(div);
    msgsEl.scrollTop = msgsEl.scrollHeight;
    return div;
  };

  const renderChips = (list) => {
    const items = Array.isArray(list) && list.length ? list : DEFAULT_CHIPS;
    chipsEl.innerHTML = items
      .map(
        (q) =>
          `<button type="button" class="hp-copilot-chip" data-q="${escapeHtml(q)}">${escapeHtml(q)}</button>`,
      )
      .join("");
  };

  const sendQuestion = async (questionText) => {
    const q = String(questionText || "").trim();
    if (!q || isBusy) return;

    const token = getToken();
    if (!token) {
      appendMessage("bot", "Phiên đăng nhập quản trị đã hết hạn. Vui lòng đăng nhập lại để sử dụng AI Copilot.");
      return;
    }

    isBusy = true;
    sendBtn.disabled = true;
    input.value = "";
    appendMessage("user", q);
    const loadingEl = appendMessage("bot", "⏳ Đang truy vấn số liệu trực tiếp từ cơ sở dữ liệu...");

    try {
      const res = await fetch(`${API_BASE}/ai/admin-copilot`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ message: q }),
      });
      const rawText = await res.text();
      let data = null;
      try {
        data = JSON.parse(rawText);
      } catch {
        data = null;
      }
      loadingEl.remove();

      if (res.ok && data?.success) {
        appendMessage("bot", data.reply || "Đã xử lý xong.", data.source || "");
        if (Array.isArray(data.quickReplies)) renderChips(data.quickReplies);
      } else if (res.status === 404) {
        appendMessage(
          "bot",
          "Máy chủ đang cập nhật phiên bản mới (404). Vui lòng đợi Render deploy xong khoảng 1–2 phút rồi thử lại nhé!",
        );
      } else {
        appendMessage("bot", data?.message || `Không thể truy vấn AI Copilot lúc này (Mã ${res.status}).`);
      }
    } catch (err) {
      loadingEl.remove();
      appendMessage("bot", "Không thể kết nối máy chủ AI Copilot. Vui lòng thử lại sau ít giây.");
    } finally {
      isBusy = false;
      sendBtn.disabled = false;
      input.focus();
    }
  };

  toggleBtn.onclick = () => {
    panel.classList.toggle("open");
    if (panel.classList.contains("open")) input.focus();
  };
  closeBtn.onclick = () => panel.classList.remove("open");

  chipsEl.onclick = (e) => {
    const btn = e.target.closest(".hp-copilot-chip");
    if (!btn) return;
    sendQuestion(btn.getAttribute("data-q") || btn.textContent);
  };

  form.onsubmit = (e) => {
    e.preventDefault();
    sendQuestion(input.value);
  };

  // Lời chào mở đầu
  appendMessage(
    "bot",
    `Xin chào **${getStaffDisplayName()}**! Tôi là **AI Copilot nội bộ** của HP STORE.\nBạn có thể bấm các gợi ý bên dưới hoặc hỏi trực tiếp về **đơn hàng, doanh thu, tồn kho 3 chi nhánh, khách VIP và phiếu đổi trả**.`,
  );
  renderChips(DEFAULT_CHIPS);
}
