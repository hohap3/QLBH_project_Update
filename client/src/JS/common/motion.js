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
  ".hp-card",
  ".hp-flashsale-card",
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
    { threshold: 0.04, rootMargin: "0px 0px -16px 0px" },
  );
  return io;
}

function registerRevealElements(root = document) {
  if (typeof window === "undefined") return;

  const observer = ensureObserver();
  const nodes = root.querySelectorAll(REVEAL_SELECTORS);

  nodes.forEach((el, index) => {
    if (el.dataset.hpRevealBound === "1") return;
    if (el.closest(".modal")) return;

    el.dataset.hpRevealBound = "1";
    const delay = Math.min((index % 8) * 55, 340);
    el.style.transitionDelay = `${delay}ms`;
    el.classList.add("hp-reveal");

    // Đảm bảo trình duyệt đã paint trạng thái ẩn trước khi bắt đầu observe
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (observer) {
          observer.observe(el);
        } else {
          el.classList.add("hp-revealed");
        }
      });
    });
  });
}

export function initModernMotion() {
  if (typeof document === "undefined" || window.__hpMotionInitialized) return;
  window.__hpMotionInitialized = true;

  const start = () => {
    registerRevealElements(document);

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
          registerRevealElements(document);
        }
      });

      DYNAMIC_CONTAINERS.forEach((sel) => {
        const container = document.querySelector(sel);
        if (container) {
          mo.observe(container, { childList: true });
        }
      });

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
