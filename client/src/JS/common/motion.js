/**
 * HP STORE — Safe Scroll Reveal & Dynamic Stagger Motion Engine
 * Chỉ áp dụng trên card & section hiển thị (không bao giờ gắn lên container chứa Modal/Dropdown)
 */

const REVEAL_SELECTORS = [
  ".hp-strip-banner",
  ".hp-flashsale-section",
  ".hp-sub-banner-item",
  ".hp-widget-box",
  ".hp-product-card",
  ".product-card",
  ".order-container-card",
  ".category-card",
].join(",");

const DYNAMIC_CONTAINERS = [
  "#product-list",
  "#flashsale-list",
  "#search-results-grid",
  "#wishlist-grid",
  "#order-history-list",
  "#categoryGrid",
];

let io = null;

function ensureObserver() {
  if (io || typeof IntersectionObserver === "undefined") return io;
  io = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("hp-revealed");
          io.unobserve(entry.target);
        }
      });
    },
    { threshold: 0.06, rootMargin: "0px 0px -24px 0px" },
  );
  return io;
}

function registerRevealElements(root = document) {
  if (typeof window === "undefined") return;
  const prefersReduced =
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (prefersReduced) return;

  const observer = ensureObserver();
  const nodes = root.querySelectorAll(REVEAL_SELECTORS);

  nodes.forEach((el, index) => {
    if (el.dataset.hpRevealBound === "1") return;
    // Bỏ qua phần tử nằm bên trong Modal để không ảnh hưởng hiển thị Modal
    if (el.closest(".modal")) return;

    el.dataset.hpRevealBound = "1";
    const delay = Math.min((index % 8) * 45, 280);
    el.style.transitionDelay = `${delay}ms`;
    el.classList.add("hp-reveal");

    if (observer) {
      observer.observe(el);
    } else {
      el.classList.add("hp-revealed");
    }
  });
}

export function initModernMotion() {
  if (typeof document === "undefined" || window.__hpMotionInitialized) return;
  window.__hpMotionInitialized = true;

  const start = () => {
    registerRevealElements(document);

    // Tự động bắt các thẻ mới khi danh sách sản phẩm / đơn hàng / danh mục được render qua API
    if (typeof MutationObserver !== "undefined") {
      const mo = new MutationObserver((mutations) => {
        let shouldScan = false;
        for (const m of mutations) {
          if (m.addedNodes && m.addedNodes.length > 0) {
            shouldScan = true;
            break;
          }
        }
        if (shouldScan) {
          requestAnimationFrame(() => registerRevealElements(document));
        }
      });

      DYNAMIC_CONTAINERS.forEach((sel) => {
        const container = document.querySelector(sel);
        if (container) {
          mo.observe(container, { childList: true });
        }
      });

      // Hỗ trợ SPA trang quản trị khi chuyển phân hệ (nhưng chỉ observe bên trong sau khi render)
      const adminDynamic = document.getElementById("dynamic-content");
      if (adminDynamic) {
        mo.observe(adminDynamic, { childList: true, subtree: true });
      }
    }
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
}
