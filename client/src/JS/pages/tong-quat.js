import axios from "axios";
import Chart from "chart.js/auto";
import { BASE_URL } from "/src/JS/common/header";

let cachedTopProducts = [];
let cachedOverviewStats = null;
let cachedRevenueSeries = [];
let cachedOrderSeries = [];
let cachedBranchPerf = [];
let periodFilterInitialized = false;

function getAuthHeaders() {
  let token = localStorage.getItem("token");
  if (!token) {
    try {
      const user = JSON.parse(
        localStorage.getItem("user") ||
          localStorage.getItem("hpstore_user") ||
          "{}",
      );
      token = user?.token;
    } catch (e) {}
  }
  return token ? { headers: { Authorization: `Bearer ${token}` } } : {};
}

function getEnterpriseColors() {
  return [
    "#2563eb", // Blue Tech
    "#10b981", // Emerald
    "#8b5cf6", // Purple
    "#f59e0b", // Amber
    "#0ea5e9", // Sky
    "#14b8a6", // Teal
    "#6366f1", // Indigo
    "#f43f5e", // Rose
  ];
}

function formatVnd(val) {
  return new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
  }).format(Number(val) || 0);
}

function formatShortVnd(val) {
  const n = Number(val) || 0;
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(1)} tỷ`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)} tr`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}K`;
  return `${n}đ`;
}

function setInsight(id, html) {
  const el = document.getElementById(id);
  if (el) el.innerHTML = html;
}

function getSelectedPeriod() {
  const now = new Date();
  const yearEl = document.getElementById("statsYearFilter");
  const monthEl = document.getElementById("statsMonthFilter");

  if (!periodFilterInitialized && yearEl && monthEl) {
    const curYear = now.getFullYear();
    if (!Array.from(yearEl.options).some((o) => Number(o.value) === curYear)) {
      const opt = document.createElement("option");
      opt.value = String(curYear);
      opt.text = `Năm ${curYear}`;
      yearEl.prepend(opt);
    }
    yearEl.value = String(curYear);
    monthEl.value = "0"; // Mặc định xem Cả năm (12 tháng) để thấy xu hướng tổng thể ngay, dễ bấm chọn từng tháng
    periodFilterInitialized = true;
  }

  const year = parseInt(yearEl?.value || now.getFullYear(), 10);
  const month = parseInt(monthEl?.value ?? "0", 10);
  return { year, month };
}

function getBranchLabel(branch) {
  const b = String(branch || "ALL").toUpperCase();
  if (b === "KHO_CN1" || b === "CN_1") return "Chi nhánh 1: TP. Hồ Chí Minh";
  if (b === "KHO_CN2" || b === "CN_2") return "Chi nhánh 2: Hà Nội";
  if (b === "KHO_TONG" || b === "CN_CHINH") return "Kho Tổng Trung Tâm";
  return "Toàn bộ 3 chi nhánh";
}

function updatePeriodSummaryBanner(branch, year, month) {
  const summaryEl = document.getElementById("dashboardPeriodSummary");
  const modeBadge = document.getElementById("revenueChartModeBadge");
  const revTitle = document.getElementById("revenueChartTitle");
  const ordTitle = document.getElementById("ordersChartTitle");

  const periodText = month > 0 ? `Tháng ${month}/${year}` : `Cả năm ${year} (12 tháng)`;
  if (summaryEl) {
    summaryEl.innerHTML = `Đang xem: <strong class="text-primary">${periodText}</strong> · Phạm vi: <strong class="text-dark">${getBranchLabel(branch)}</strong>`;
  }
  if (modeBadge) {
    modeBadge.innerText = month > 0 ? `Chi tiết từng ngày · T${month}/${year}` : `12 tháng · Năm ${year}`;
  }
  if (revTitle) {
    revTitle.innerText =
      month > 0
        ? `Doanh thu & Lợi nhuận gộp theo ngày (Tháng ${month}/${year})`
        : `Doanh thu & Lợi nhuận gộp theo từng tháng (Năm ${year})`;
  }
  if (ordTitle) {
    ordTitle.innerText =
      month > 0
        ? `Cơ cấu đơn hàng theo ngày (Tháng ${month}/${year})`
        : `Cơ cấu đơn hàng theo tháng (Năm ${year})`;
  }
}

// 1. Biểu đồ Cơ cấu sản phẩm theo danh mục + Mô tả động
async function renderCategoryChart(branch = "ALL") {
  try {
    const response = await axios.get(`${BASE_URL}/thongke/san-pham-danh-muc`, {
      params: { branch },
      ...getAuthHeaders(),
    });
    const stats = response.data?.data || [];
    const sorted = [...stats].sort((a, b) => (parseInt(b.value) || 0) - (parseInt(a.value) || 0));

    const labels = sorted.map((item) => item.label || item.tendanhmuc);
    const dataValues = sorted.map((item) => parseInt(item.value) || 0);
    const totalModels = dataValues.reduce((a, b) => a + b, 0);

    const enterpriseColors = getEnterpriseColors();
    const dynamicColors = sorted.map((_, i) => enterpriseColors[i % enterpriseColors.length]);
    const canvasElement = document.getElementById("categoryPieChart");
    if (!canvasElement) return;

    const ctx = canvasElement.getContext("2d");
    const existingChart = Chart.getChart(canvasElement);
    if (existingChart) existingChart.destroy();

    new Chart(ctx, {
      type: "bar",
      data: {
        labels,
        datasets: [
          {
            label: "Số mẫu sản phẩm",
            data: dataValues,
            backgroundColor: dynamicColors,
            borderRadius: 6,
            barThickness: 22,
          },
        ],
      },
      options: {
        indexAxis: "y",
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: "rgba(15, 23, 42, 0.94)",
            padding: 12,
            cornerRadius: 8,
            callbacks: {
              label: (context) => {
                const val = context.parsed.x || 0;
                const pct = totalModels > 0 ? ((val / totalModels) * 100).toFixed(1) : 0;
                return ` ${val} mẫu sản phẩm (${pct}% danh mục)`;
              },
            },
          },
        },
        scales: {
          x: {
            beginAtZero: true,
            ticks: { precision: 0, color: "#64748b" },
            grid: { color: "#eef0f3", borderDash: [5, 5] },
          },
          y: { grid: { display: false }, ticks: { color: "#334155", font: { weight: "500" } } },
        },
      },
    });

    if (sorted.length > 0 && totalModels > 0) {
      const topCat = sorted[0];
      const topPct = (((parseInt(topCat.value) || 0) / totalModels) * 100).toFixed(1);
      setInsight(
        "insightCategory",
        `<i class="fa-solid fa-circle-info text-primary me-1"></i><strong>Nhận xét:</strong> Hệ thống hiện có <strong>${totalModels} mẫu sản phẩm</strong> thuộc <strong>${sorted.length} danh mục</strong>. Nhóm chủ lực là <strong>${topCat.label}</strong> với <strong>${topCat.value} mẫu</strong> (chiếm <strong>${topPct}%</strong> cơ cấu sản phẩm).`,
      );
    } else {
      setInsight(
        "insightCategory",
        `<i class="fa-solid fa-circle-info text-muted me-1"></i>Chưa có dữ liệu phân bổ danh mục tại phạm vi đang chọn.`,
      );
    }
  } catch (err) {
    console.error("Lỗi khi vẽ biểu đồ danh mục:", err);
  }
}

// 2. Biểu đồ & Bảng Top Sản phẩm bán chạy + Chi nhánh tiêu thụ
function drawTopProductsFromCache() {
  const mode = document.getElementById("topProductsFilter")?.value || "revenue";
  const sorted = [...cachedTopProducts].sort((a, b) =>
    mode === "quantity"
      ? (Number(b.totalQty) || 0) - (Number(a.totalQty) || 0)
      : (Number(b.totalRevenue) || 0) - (Number(a.totalRevenue) || 0),
  );
  const top5 = sorted.slice(0, 5);

  const labels = top5.map((item) => {
    const raw = item.label || "Sản phẩm";
    return raw.length > 26 ? raw.substring(0, 26) + "..." : raw;
  });
  const dataValues = top5.map((item) =>
    mode === "quantity"
      ? Number(item.totalQty || 0)
      : parseFloat(item.totalRevenue || 0),
  );

  const canvasElement = document.getElementById("topProductsChart");
  if (canvasElement) {
    const ctx = canvasElement.getContext("2d");
    const existingChart = Chart.getChart(canvasElement);
    if (existingChart) existingChart.destroy();

    new Chart(ctx, {
      type: "bar",
      data: {
        labels,
        datasets: [
          {
            label: mode === "quantity" ? "Số lượng đã bán" : "Doanh thu",
            data: dataValues,
            backgroundColor: mode === "quantity" ? "#10b981" : "#2563eb",
            borderRadius: 6,
            barThickness: 22,
          },
        ],
      },
      options: {
        indexAxis: "y",
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: "rgba(15, 23, 42, 0.94)",
            padding: 12,
            cornerRadius: 8,
            callbacks: {
              label: (context) => {
                const item = top5[context.dataIndex];
                if (!item) return "";
                const revStr = formatVnd(item.totalRevenue);
                return [
                  ` Doanh thu: ${revStr}`,
                  ` Đã bán: ${item.totalQty} sản phẩm`,
                  ` Bán chạy nhất tại: ${item.topBranch || "Kho Tổng"}`,
                ];
              },
            },
          },
        },
        scales: {
          x: {
            beginAtZero: true,
            grid: { color: "#eef0f3", borderDash: [5, 5] },
            ticks: {
              color: "#64748b",
              callback: (value) =>
                mode === "quantity" ? `${value} SP` : formatShortVnd(value),
            },
          },
          y: { grid: { display: false }, ticks: { color: "#334155", font: { weight: "500" } } },
        },
      },
    });
  }

  // Render bảng chi tiết phân bổ bán chạy theo chi nhánh
  const tbody = document.getElementById("topProductsBranchTableBody");
  if (tbody) {
    if (sorted.length === 0) {
      tbody.innerHTML = `<tr><td colspan="4" class="text-center text-muted py-3">Chưa có đơn hàng hoàn tất trong kỳ đã chọn.</td></tr>`;
    } else {
      tbody.innerHTML = sorted
        .slice(0, 6)
        .map((item, idx) => {
          const b = item.branchBreakdown || {};
          const pills = [];
          if ((b.KHO_CN1 || 0) > 0)
            pills.push(
              `<span class="badge bg-primary-subtle text-primary border border-primary-subtle me-1">TP.HCM: ${b.KHO_CN1}</span>`,
            );
          if ((b.KHO_CN2 || 0) > 0)
            pills.push(
              `<span class="badge bg-info-subtle text-info-emphasis border border-info-subtle me-1">Hà Nội: ${b.KHO_CN2}</span>`,
            );
          if ((b.KHO_TONG || 0) > 0)
            pills.push(
              `<span class="badge bg-secondary-subtle text-dark border me-1">Kho Tổng: ${b.KHO_TONG}</span>`,
            );
          return `
            <tr>
              <td>
                <div class="fw-semibold text-dark">${idx + 1}. ${item.label}</div>
                <div class="text-muted" style="font-size: 11px;">${item.category || ""} · Mạnh nhất: <b class="text-primary">${item.topBranch || "Kho Tổng"}</b></div>
              </td>
              <td class="text-center fw-bold">${item.totalQty}</td>
              <td class="text-end fw-semibold text-dark">${formatShortVnd(item.totalRevenue)}</td>
              <td>${pills.join("") || '<span class="text-muted">—</span>'}</td>
            </tr>
          `;
        })
        .join("");
    }
  }

  if (sorted.length > 0) {
    const leader = sorted[0];
    setInsight(
      "insightTopProducts",
      `<i class="fa-solid fa-trophy text-warning me-1"></i><strong>Nhận xét:</strong> Sản phẩm dẫn đầu là <strong>${leader.label}</strong> với <strong>${leader.totalQty} sản phẩm</strong> đã bán (doanh thu <strong>${formatVnd(leader.totalRevenue)}</strong>), tiêu thụ mạnh nhất tại <strong>${leader.topBranch || "Kho Tổng"}</strong>.`,
    );
  } else {
    setInsight(
      "insightTopProducts",
      `<i class="fa-solid fa-circle-info text-muted me-1"></i>Chưa phát sinh sản phẩm bán hoàn tất trong kỳ này. Hãy thử chọn <strong>Cả năm</strong> hoặc tháng khác để xem dữ liệu.`,
    );
  }
}

async function renderTopProductsChart(branch = "ALL", year, month) {
  try {
    const response = await axios.get(`${BASE_URL}/thongke/top-products`, {
      params: { branch, year, month },
      ...getAuthHeaders(),
    });
    cachedTopProducts = response.data?.data || [];
    drawTopProductsFromCache();
  } catch (err) {
    console.error("Lỗi vẽ biểu đồ Top Products:", err);
  }
}

// 3. Biểu đồ KẾT HỢP (Cột Doanh thu + Đường Lợi nhuận gộp) theo Tháng hoặc Ngày
async function renderMonthlyRevenueChart(branch = "ALL", year, month) {
  try {
    const response = await axios.get(`${BASE_URL}/thongke/monthly-revenue`, {
      params: { branch, year, month },
      ...getAuthHeaders(),
    });
    const stats = response.data?.data || [];
    cachedRevenueSeries = stats;

    const labels = stats.map((item) => item.label);
    const revValues = stats.map((item) => parseFloat(item.value || item.totalrevenue) || 0);
    const profitValues = stats.map((item) => parseFloat(item.profit || item.totalprofit) || 0);

    const canvasElement = document.getElementById("monthlyRevenueChart");
    if (!canvasElement) return;

    const ctx = canvasElement.getContext("2d");
    const existingChart = Chart.getChart(canvasElement);
    if (existingChart) existingChart.destroy();

    new Chart(ctx, {
      type: "bar",
      data: {
        labels,
        datasets: [
          {
            type: "bar",
            label: "Doanh thu thực",
            data: revValues,
            backgroundColor: "rgba(37, 99, 235, 0.82)",
            hoverBackgroundColor: "#1d4ed8",
            borderRadius: 6,
            maxBarThickness: 28,
            order: 2,
          },
          {
            type: "line",
            label: "Lợi nhuận gộp",
            data: profitValues,
            borderColor: "#10b981",
            backgroundColor: "rgba(16, 185, 129, 0.12)",
            borderWidth: 2.5,
            tension: 0.35,
            pointBackgroundColor: "#ffffff",
            pointBorderColor: "#10b981",
            pointBorderWidth: 2,
            pointRadius: 4,
            pointHoverRadius: 6,
            fill: true,
            order: 1,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: "index", intersect: false },
        scales: {
          y: {
            beginAtZero: true,
            grid: { color: "#eef0f3", drawBorder: false, borderDash: [5, 5] },
            ticks: {
              font: { size: 11.5 },
              color: "#64748b",
              callback: (value) => (value === 0 ? "0" : formatShortVnd(value)),
            },
          },
          x: {
            grid: { display: false },
            ticks: { font: { size: 11.5, weight: "500" }, color: "#64748b" },
          },
        },
        plugins: {
          legend: {
            position: "bottom",
            labels: { usePointStyle: true, pointStyle: "circle", padding: 18 },
          },
          tooltip: {
            backgroundColor: "rgba(15, 23, 42, 0.94)",
            padding: 12,
            cornerRadius: 8,
            callbacks: {
              label: (ctxItem) =>
                ` ${ctxItem.dataset.label}: ${formatVnd(ctxItem.parsed.y)}`,
              afterBody: (items) => {
                const rev = items[0]?.parsed?.y || 0;
                const prof = items[1]?.parsed?.y || 0;
                if (rev > 0) {
                  return ` Biên lợi nhuận gộp: ${((prof / rev) * 100).toFixed(1)}%`;
                }
                return "";
              },
            },
          },
        },
      },
    });

    const totalRev = revValues.reduce((a, b) => a + b, 0);
    const totalProf = profitValues.reduce((a, b) => a + b, 0);
    let peakIdx = 0;
    revValues.forEach((v, idx) => {
      if (v > revValues[peakIdx]) peakIdx = idx;
    });

    if (totalRev > 0) {
      const margin = ((totalProf / totalRev) * 100).toFixed(1);
      const timeUnit = month > 0 ? "Ngày" : "Tháng";
      setInsight(
        "insightRevenue",
        `<i class="fa-solid fa-lightbulb text-primary me-1"></i><strong>Phân tích:</strong> Tổng doanh thu kỳ chọn đạt <strong>${formatVnd(totalRev)}</strong>, lợi nhuận gộp <strong>${formatVnd(totalProf)}</strong> (biên lợi nhuận <strong>${margin}%</strong>). Đỉnh doanh thu rơi vào <strong>${timeUnit} ${labels[peakIdx]}</strong> đạt <strong>${formatVnd(revValues[peakIdx])}</strong>.`,
      );
    } else {
      setInsight(
        "insightRevenue",
        `<i class="fa-solid fa-circle-info text-muted me-1"></i>Chưa có đơn hàng hoàn tất (Đã giao / Thành công) trong kỳ <strong>${month > 0 ? `Tháng ${month}/${year}` : `Năm ${year}`}</strong>.`,
      );
    }

    const skeleton = document.getElementById("skeletonRev");
    if (skeleton) skeleton.classList.add("d-none");
  } catch (err) {
    console.error("Lỗi vẽ biểu đồ doanh thu:", err);
  }
}

// 4. Biểu đồ CỘT CHỒNG (Stacked Bar) — Cơ cấu đơn hàng theo trạng thái
async function renderMonthlyOrdersChart(branch = "ALL", year, month) {
  try {
    const response = await axios.get(`${BASE_URL}/thongke/monthly-orders`, {
      params: { branch, year, month },
      ...getAuthHeaders(),
    });
    const stats = response.data?.data || [];
    cachedOrderSeries = stats;

    const labels = stats.map((item) => item.label);
    const completedVals = stats.map((item) => parseInt(item.completed, 10) || 0);
    const processingVals = stats.map((item) => parseInt(item.processing, 10) || 0);
    const canceledVals = stats.map((item) => parseInt(item.canceled, 10) || 0);

    const canvasElement = document.getElementById("monthlyOrdersChart");
    if (!canvasElement) return;

    const ctx = canvasElement.getContext("2d");
    const existingChart = Chart.getChart(canvasElement);
    if (existingChart) existingChart.destroy();

    new Chart(ctx, {
      type: "bar",
      data: {
        labels,
        datasets: [
          {
            label: "Hoàn thành",
            data: completedVals,
            backgroundColor: "#10b981",
            borderRadius: 4,
            maxBarThickness: 24,
          },
          {
            label: "Đang xử lý / Giao",
            data: processingVals,
            backgroundColor: "#3b82f6",
            borderRadius: 4,
            maxBarThickness: 24,
          },
          {
            label: "Đã hủy",
            data: canceledVals,
            backgroundColor: "#ef4444",
            borderRadius: 4,
            maxBarThickness: 24,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          y: {
            stacked: true,
            beginAtZero: true,
            ticks: { precision: 0, color: "#64748b" },
            grid: { drawBorder: false, color: "#f0f0f0" },
          },
          x: {
            stacked: true,
            grid: { display: false },
            ticks: { color: "#64748b", font: { size: 11 } },
          },
        },
        plugins: {
          legend: {
            position: "bottom",
            labels: { usePointStyle: true, padding: 14, font: { size: 11.5 } },
          },
          tooltip: {
            backgroundColor: "rgba(15, 23, 42, 0.94)",
            padding: 10,
            cornerRadius: 8,
          },
        },
      },
    });

    const sumComp = completedVals.reduce((a, b) => a + b, 0);
    const sumProc = processingVals.reduce((a, b) => a + b, 0);
    const sumCanc = canceledVals.reduce((a, b) => a + b, 0);
    const sumAll = sumComp + sumProc + sumCanc;

    if (sumAll > 0) {
      const compPct = ((sumComp / sumAll) * 100).toFixed(1);
      const cancPct = ((sumCanc / sumAll) * 100).toFixed(1);
      setInsight(
        "insightOrders",
        `<i class="fa-solid fa-clipboard-check text-success me-1"></i><strong>Phân tích:</strong> Tổng <strong>${sumAll} đơn</strong> — <strong>${sumComp}</strong> hoàn thành (<strong>${compPct}%</strong>), <strong>${sumProc}</strong> đang xử lý, <strong>${sumCanc}</strong> đơn hủy (<strong>${cancPct}%</strong>).`,
      );
    } else {
      setInsight(
        "insightOrders",
        `<i class="fa-solid fa-circle-info text-muted me-1"></i>Chưa có đơn hàng phát sinh trong kỳ đang xem.`,
      );
    }

    const skeleton = document.getElementById("skeletonOrd");
    if (skeleton) skeleton.classList.add("d-none");
  } catch (err) {
    console.error("Lỗi vẽ biểu đồ cột số đơn:", err);
  }
}

// 5. MỚI: Hiệu suất & Sản phẩm bán chạy theo từng Chi nhánh
async function renderBranchPerformance(year, month) {
  try {
    const response = await axios.get(`${BASE_URL}/thongke/branch-performance`, {
      params: { year, month },
      ...getAuthHeaders(),
    });
    const branches = response.data?.data || [];
    cachedBranchPerf = branches;

    const canvasElement = document.getElementById("branchComparisonChart");
    if (canvasElement) {
      const ctx = canvasElement.getContext("2d");
      const existingChart = Chart.getChart(canvasElement);
      if (existingChart) existingChart.destroy();

      new Chart(ctx, {
        type: "bar",
        data: {
          labels: branches.map((b) => b.shortName),
          datasets: [
            {
              label: "Doanh thu",
              data: branches.map((b) => Number(b.revenue || 0)),
              backgroundColor: ["#2563eb", "#0ea5e9", "#64748b"],
              borderRadius: 8,
              barThickness: 32,
            },
          ],
        },
        options: {
          indexAxis: "y",
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: {
              backgroundColor: "rgba(15, 23, 42, 0.94)",
              padding: 12,
              cornerRadius: 8,
              callbacks: {
                label: (ctxItem) => {
                  const b = branches[ctxItem.dataIndex];
                  return [
                    ` Doanh thu: ${formatVnd(b?.revenue)}`,
                    ` Tổng đơn: ${b?.orders || 0} đơn`,
                  ];
                },
              },
            },
          },
          scales: {
            x: {
              beginAtZero: true,
              grid: { color: "#eef0f3", borderDash: [5, 5] },
              ticks: {
                color: "#64748b",
                callback: (v) => (v === 0 ? "0" : formatShortVnd(v)),
              },
            },
            y: { grid: { display: false }, ticks: { color: "#0f172a", font: { weight: "600" } } },
          },
        },
      });
    }

    const totalAllRev = branches.reduce((s, b) => s + (Number(b.revenue) || 0), 0);
    const cardsEl = document.getElementById("branchPerfCards");
    if (cardsEl) {
      const iconMap = {
        KHO_CN1: { icon: "fa-building", color: "text-primary", bg: "bg-primary-subtle" },
        KHO_CN2: { icon: "fa-landmark", color: "text-info", bg: "bg-info-subtle" },
        KHO_TONG: { icon: "fa-warehouse", color: "text-secondary", bg: "bg-light" },
      };
      cardsEl.innerHTML = branches
        .map((b) => {
          const st = iconMap[b.code] || iconMap.KHO_TONG;
          const share = totalAllRev > 0 ? ((b.revenue / totalAllRev) * 100).toFixed(1) : "0.0";
          const topListHtml =
            Array.isArray(b.topProducts) && b.topProducts.length > 0
              ? b.topProducts
                  .slice(0, 2)
                  .map(
                    (p, idx) =>
                      `<div class="d-flex justify-content-between align-items-center text-truncate" style="font-size: 11.5px;">
                         <span class="text-truncate me-1" title="${p.tensp}">${idx + 1}. ${p.tensp}</span>
                         <span class="badge bg-success-subtle text-success rounded-pill flex-shrink-0">${p.qty} SP</span>
                       </div>`,
                  )
                  .join("")
              : `<div class="text-muted" style="font-size: 11.5px;">Chưa có đơn hoàn tất</div>`;

          return `
            <div class="col-md-4">
              <div class="p-3 rounded-4 border h-100 d-flex flex-column justify-content-between" style="background: #f8fafc;">
                <div>
                  <div class="d-flex align-items-center justify-content-between mb-2">
                    <span class="fw-bold text-dark" style="font-size: 13px;">
                      <i class="fa-solid ${st.icon} ${st.color} me-1"></i>${b.shortName}
                    </span>
                    <span class="badge bg-white text-primary border rounded-pill" style="font-size: 11px;">${share}%</span>
                  </div>
                  <div class="fs-5 fw-bold text-dark mb-1">${formatShortVnd(b.revenue)}</div>
                  <div class="text-muted mb-2" style="font-size: 11.5px;">${b.orders} đơn hàng</div>
                </div>
                <div class="pt-2 border-top">
                  <div class="text-muted fw-semibold mb-1" style="font-size: 11px;">BÁN CHẠY NHẤT TẠI ĐÂY:</div>
                  ${topListHtml}
                </div>
              </div>
            </div>
          `;
        })
        .join("");
    }

    const sortedBranches = [...branches].sort((a, b) => (b.revenue || 0) - (a.revenue || 0));
    const best = sortedBranches[0];
    if (best && totalAllRev > 0) {
      const share = ((best.revenue / totalAllRev) * 100).toFixed(1);
      const topProdNote = best.topProduct
        ? ` Sản phẩm bán chạy nhất tại đây là <strong>${best.topProduct.tensp}</strong> (${best.topProduct.qty} chiếc).`
        : "";
      setInsight(
        "insightBranches",
        `<i class="fa-solid fa-ranking-star text-primary me-1"></i><strong>Nhận xét đa chi nhánh:</strong> <strong>${best.name}</strong> đang dẫn đầu với doanh thu <strong>${formatVnd(best.revenue)}</strong> (chiếm <strong>${share}%</strong> toàn hệ thống, ${best.orders} đơn).${topProdNote}`,
      );
    } else {
      setInsight(
        "insightBranches",
        `<i class="fa-solid fa-circle-info text-muted me-1"></i>Chưa có doanh thu hoàn tất giữa các chi nhánh trong kỳ này. Hãy thử chọn <strong>Cả năm</strong> để xem tổng hợp.`,
      );
    }
  } catch (err) {
    console.error("Lỗi tải hiệu suất chi nhánh:", err);
  }
}

// 6. Phân tích Khách hàng + Mô tả động
async function renderCustomerAnalytics(branch = "ALL") {
  try {
    const response = await axios.get(`${BASE_URL}/thongke/customer-analytics`, {
      params: { branch },
      ...getAuthHeaders(),
    });
    const data = response.data?.data;
    if (!data) return;

    const retEl = document.getElementById("returningCustomers");
    const vipEl = document.getElementById("vipCustomers");
    if (retEl) retEl.innerText = (data.khachQuayLai || 0).toLocaleString("vi-VN");
    if (vipEl) vipEl.innerText = (data.khachVIP || 0).toLocaleString("vi-VN");

    const canvasElement = document.getElementById("customerChart");
    if (!canvasElement) return;

    const ctx = canvasElement.getContext("2d");
    const existingChart = Chart.getChart(canvasElement);
    if (existingChart) existingChart.destroy();

    const segments = data.segments || [];
    const labels = segments.map((s) => s.label);
    const dataValues = segments.map((s) => s.value);
    const total = dataValues.reduce((a, b) => a + b, 0);

    new Chart(ctx, {
      type: "doughnut",
      data: {
        labels,
        datasets: [
          {
            data: total === 0 ? [1] : dataValues,
            backgroundColor: total === 0 ? ["#e2e8f0"] : ["#2563eb", "#10b981", "#8b5cf6"],
            borderWidth: 3,
            borderColor: "#ffffff",
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            position: "right",
            labels: { boxWidth: 12, padding: 14, font: { size: 12, weight: "500" } },
          },
          tooltip: {
            backgroundColor: "rgba(15, 23, 42, 0.94)",
            padding: 10,
            cornerRadius: 8,
            callbacks: {
              label: (c) => {
                if (total === 0) return " Chưa có dữ liệu";
                const pct = ((c.parsed / total) * 100).toFixed(1);
                return ` ${c.label}: ${c.parsed} khách (${pct}%)`;
              },
            },
          },
        },
        cutout: "64%",
      },
    });

    const retRate =
      total > 0 ? (((data.khachQuayLai || 0) / total) * 100).toFixed(1) : "0.0";
    setInsight(
      "insightCustomer",
      `<i class="fa-solid fa-user-check text-primary me-1"></i><strong>Nhận xét:</strong> Tỷ lệ khách quay lại đạt <strong>${retRate}%</strong> với <strong>${data.khachVIP || 0} khách VIP</strong>. Gợi ý: tung mã Voucher ưu đãi cho nhóm khách mua 1 lần để tăng tỷ lệ mua lại.`,
    );
  } catch (err) {
    console.error("Lỗi vẽ biểu đồ Customer Analytics:", err);
  }
}

// 7. Phân tích Tồn kho + Mô tả cảnh báo hành động
async function renderInventoryAnalytics(branch = "ALL") {
  try {
    const response = await axios.get(`${BASE_URL}/thongke/inventory-analytics`, {
      params: { branch },
      ...getAuthHeaders(),
    });
    const data = response.data?.data;
    if (!data) return;

    const lowEl = document.getElementById("lowStockCount");
    const slowEl = document.getElementById("slowStockCount");
    const highEl = document.getElementById("highStockCount");
    if (lowEl) lowEl.innerText = (data.sapHet || 0).toLocaleString("vi-VN");
    if (slowEl) slowEl.innerText = (data.banCham || 0).toLocaleString("vi-VN");
    if (highEl) highEl.innerText = (data.tonNhieu || 0).toLocaleString("vi-VN");

    const canvasElement = document.getElementById("inventoryChart");
    if (!canvasElement) return;

    const ctx = canvasElement.getContext("2d");
    const existingChart = Chart.getChart(canvasElement);
    if (existingChart) existingChart.destroy();

    const dist = data.distribution || [];
    const labels = dist.map((d) => d.label);
    const dataValues = dist.map((d) => d.value);
    const total = dataValues.reduce((a, b) => a + b, 0);

    new Chart(ctx, {
      type: "doughnut",
      data: {
        labels,
        datasets: [
          {
            data: total === 0 ? [1] : dataValues,
            backgroundColor: total === 0 ? ["#e2e8f0"] : ["#ef4444", "#10b981", "#f59e0b"],
            borderWidth: 3,
            borderColor: "#ffffff",
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            position: "right",
            labels: { boxWidth: 12, padding: 14, font: { size: 12, weight: "500" } },
          },
          tooltip: {
            backgroundColor: "rgba(15, 23, 42, 0.94)",
            padding: 10,
            cornerRadius: 8,
            callbacks: {
              label: (c) => {
                if (total === 0) return " Chưa có dữ liệu";
                const pct = ((c.parsed / total) * 100).toFixed(1);
                return ` ${c.label}: ${c.parsed} mặt hàng (${pct}%)`;
              },
            },
          },
        },
        cutout: "64%",
      },
    });

    const sapHet = Number(data.sapHet || 0);
    const banCham = Number(data.banCham || 0);
    const actionMsg =
      sapHet > 0
        ? `Cần ưu tiên nhập bổ sung hoặc điều chuyển kho cho <strong>${sapHet} mặt hàng sắp hết</strong>.`
        : `Tồn kho đang ở mức ổn định, không có sản phẩm báo động hết hàng.`;
    setInsight(
      "insightInventory",
      `<i class="fa-solid fa-triangle-exclamation text-warning me-1"></i><strong>Cảnh báo vận hành:</strong> ${actionMsg} Hiện có <strong>${banCham} sản phẩm bán chậm</strong> có thể chạy chương trình Voucher đẩy hàng.`,
    );
  } catch (err) {
    console.error("Lỗi vẽ biểu đồ Inventory Analytics:", err);
  }
}

function updateBadgeTrend(badgeEl, trendTextEl, percentage) {
  if (!badgeEl || !trendTextEl) return;

  if (percentage >= 0) {
    badgeEl.className = "badge bg-success-subtle text-success rounded-pill px-2 py-1";
    trendTextEl.innerHTML = `<i class="fa-solid fa-arrow-up me-1"></i>+${percentage}%`;
  } else {
    badgeEl.className = "badge bg-danger-subtle text-danger rounded-pill px-2 py-1";
    trendTextEl.innerHTML = `<i class="fa-solid fa-arrow-down me-1"></i>${percentage}%`;
  }
}

// Áp dụng quyền hạn chi nhánh lên thanh Topbar Filter
export function applyBranchPermissions() {
  let user = null;
  try {
    const userStr = localStorage.getItem("user") || localStorage.getItem("hpstore_user");
    if (userStr) user = JSON.parse(userStr);
  } catch (e) {}
  if (!user) return;

  try {
    const role = String(user.role || "").toUpperCase();
    const branch = user.machinhanh;
    const branchSelect = document.getElementById("branchFilter");
    if (!branchSelect) return;

    if (role === "MANAGER" && branch) {
      const branchValue =
        branch === "CN_CHINH" ? "KHO_TONG" : branch === "CN_1" ? "KHO_CN1" : "KHO_CN2";
      branchSelect.value = branchValue;
      branchSelect.disabled = true;
      branchSelect.title = "Bạn chỉ có quyền xem dữ liệu tại chi nhánh được phân công";
    } else if (role === "ADMIN") {
      branchSelect.disabled = false;
      branchSelect.title = "Quản lý Tổng: Xem toàn bộ chi nhánh";
    }
  } catch (e) {
    console.error("Lỗi áp dụng quyền chi nhánh:", e);
  }
}

// Hàm khởi tạo tổng hợp toàn bộ Dashboard Admin & Staff
export async function initTongQuan() {
  applyBranchPermissions();

  const skelRev = document.getElementById("skeletonRev");
  const skelOrd = document.getElementById("skeletonOrd");
  if (skelRev) skelRev.classList.remove("d-none");
  if (skelOrd) skelOrd.classList.remove("d-none");

  const branchFilter = document.getElementById("branchFilter")?.value || "ALL";
  const { year, month } = getSelectedPeriod();
  updatePeriodSummaryBanner(branchFilter, year, month);

  const params = { branch: branchFilter, year, month };

  try {
    const resStats = await axios.get(`${BASE_URL}/thongke/overview`, {
      params,
      ...getAuthHeaders(),
    });
    const stats = resStats.data.data;
    cachedOverviewStats = stats;

    const doanhThuObj = stats.DoanhThu || { ThangNay: 0, PhanTram: 0 };
    const donHangObj = stats.TongDonHang || { ThangNay: 0, PhanTram: 0 };
    const khachHangObj = stats.TongKhachHang || { ThangNay: 0, PhanTram: 0 };
    const loiNhuanObj = stats.LoiNhuanGop || { ThangNay: 0, PhanTram: 0 };

    const revenueEl = document.getElementById("totalRevenue");
    const ordersEl = document.getElementById("totalOrders");
    const customersEl = document.getElementById("totalCustomers");
    const profitEl = document.getElementById("totalProfit");

    if (revenueEl) revenueEl.innerText = formatVnd(doanhThuObj.ThangNay);

    const revSubEl = document.getElementById("revenueSub");
    if (revSubEl) {
      const tamTinh = parseFloat(doanhThuObj.TamTinh) || 0;
      if (tamTinh > 0) {
        revSubEl.innerHTML = `<span class="text-primary fw-medium"><i class="fa-solid fa-clock-rotate-left me-1"></i>+${formatShortVnd(tamTinh)} đang chờ</span>`;
      } else {
        revSubEl.innerText = "";
      }
    }
    if (ordersEl) ordersEl.innerText = (donHangObj.ThangNay || 0).toLocaleString("vi-VN");
    if (customersEl) customersEl.innerText = (khachHangObj.ThangNay || 0).toLocaleString("vi-VN");
    if (profitEl) profitEl.innerText = formatVnd(loiNhuanObj.ThangNay);

    const aovEl = document.getElementById("totalAOV");
    if (aovEl) {
      const rev = parseFloat(doanhThuObj.ThangNay) || 0;
      const ord = parseInt(donHangObj.ThangNay) || 0;
      aovEl.innerText = formatVnd(ord > 0 ? rev / ord : 0);
    }

    const inventoryEl = document.getElementById("totalInventory");
    if (inventoryEl) {
      const tonKhoObj = stats.TongTonKho;
      const totalStock = typeof tonKhoObj === "object" ? tonKhoObj.SoLuongTon : tonKhoObj;
      const countSp = tonKhoObj?.SoSPConHang;
      inventoryEl.innerText = `${(parseInt(totalStock, 10) || 0).toLocaleString("vi-VN")} SP`;

      const subEl = document.getElementById("inventorySub");
      if (subEl) {
        subEl.innerText =
          countSp !== undefined
            ? `${countSp} mặt hàng · ${getBranchLabel(branchFilter)}`
            : getBranchLabel(branchFilter);
      }
    }

    updateBadgeTrend(
      document.getElementById("revenueBadge"),
      document.getElementById("revenueTrend"),
      doanhThuObj.PhanTram,
    );
    updateBadgeTrend(
      document.getElementById("ordersBadge"),
      document.getElementById("ordersTrend"),
      donHangObj.PhanTram,
    );
    updateBadgeTrend(
      document.getElementById("customersBadge"),
      document.getElementById("customersTrend"),
      khachHangObj.PhanTram,
    );
    updateBadgeTrend(
      document.getElementById("profitBadge"),
      document.getElementById("profitTrend"),
      loiNhuanObj.PhanTram,
    );

    await Promise.all([
      renderCategoryChart(branchFilter),
      renderTopProductsChart(branchFilter, year, month),
      renderMonthlyRevenueChart(branchFilter, year, month),
      renderMonthlyOrdersChart(branchFilter, year, month),
      renderBranchPerformance(year, month),
      renderCustomerAnalytics(branchFilter),
      renderInventoryAnalytics(branchFilter),
    ]);
  } catch (err) {
    console.error("Lỗi cập nhật Dashboard tổng quan:", err);
  }
}

// Lắng nghe click nút Cập nhật & các nút chọn nhanh kỳ báo cáo
document.addEventListener("click", async function (e) {
  const btn = e.target.closest("#btnUpdateDashboard");
  if (btn) {
    e.preventDefault();
    const originalHtml = btn.innerHTML;
    btn.innerHTML = `<span class="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span> Đang tải...`;
    btn.disabled = true;
    try {
      await initTongQuan();
    } finally {
      btn.innerHTML = originalHtml;
      btn.disabled = false;
    }
    return;
  }

  const now = new Date();
  const yearEl = document.getElementById("statsYearFilter");
  const monthEl = document.getElementById("statsMonthFilter");
  if (e.target.closest("#btnExportDashboardExcel")) {
    e.preventDefault();
    await exportDashboardExcel();
    return;
  }
  if (e.target.closest("#btnAiBusinessInsights")) {
    await runAiBusinessInsights();
    return;
  }
  if (e.target.closest("#btnCloseAiInsights")) {
    document.getElementById("aiBusinessInsightsCard")?.classList.add("d-none");
    return;
  }
  if (e.target.closest("#btnQuickThisMonth") && yearEl && monthEl) {
    yearEl.value = String(now.getFullYear());
    monthEl.value = String(now.getMonth() + 1);
    await initTongQuan();
  } else if (e.target.closest("#btnQuickPrevMonth") && yearEl && monthEl) {
    const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    yearEl.value = String(prev.getFullYear());
    monthEl.value = String(prev.getMonth() + 1);
    await initTongQuan();
  } else if (e.target.closest("#btnQuickFullYear") && yearEl && monthEl) {
    yearEl.value = String(now.getFullYear());
    monthEl.value = "0";
    await initTongQuan();
  }
});

// Lắng nghe thay đổi bộ lọc chi nhánh, tháng, năm & chế độ Top sản phẩm
document.addEventListener("change", async function (e) {
  const id = e.target?.id;
  if (!id) return;
  if (id === "topProductsFilter") {
    drawTopProductsFromCache();
    return;
  }
  if (
    id === "branchFilter" ||
    id === "channelFilter" ||
    id === "startDate" ||
    id === "endDate" ||
    id === "statsMonthFilter" ||
    id === "statsYearFilter"
  ) {
    await initTongQuan();
  }
});

// Click trên các thẻ KPI liên kết sang trang chi tiết
document.addEventListener("click", function (e) {
  const kpiCard = e.target.closest(".kpi-card-interactive");
  if (!kpiCard) return;

  const targetPage = kpiCard.dataset.kpiPage;
  const action = kpiCard.dataset.kpiAction;

  if (targetPage) {
    const topMenuLink = document.querySelector(
      `.menu-page-link[data-page="${targetPage}"]`,
    );
    if (topMenuLink) {
      topMenuLink.click();
    } else if (typeof window.switchPage === "function") {
      window.switchPage(targetPage);
    }
  } else if (action === "scroll-revenue") {
    const chartSection =
      document.getElementById("monthlyRevenueChart") ||
      document.getElementById("categoryPieChart");
    if (chartSection) {
      chartSection.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }
});

// 🟢 XUẤT BÁO CÁO KINH DOANH EXCEL (.XLSX) 4 SHEET CHUYÊN NGHIỆP
async function exportDashboardExcel() {
  const btn = document.getElementById("btnExportDashboardExcel");
  const origHtml = btn ? btn.innerHTML : "";
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = `<span class="spinner-border spinner-border-sm me-1"></span>Đang xuất...`;
  }

  try {
    const ExcelJSModule = await import("exceljs/dist/exceljs.min.js");
    const ExcelJS = ExcelJSModule.default || ExcelJSModule;
    const workbook = new ExcelJS.Workbook();
    workbook.creator = "HP STORE Analytics";
    workbook.created = new Date();

    const branchFilter = document.getElementById("branchFilter")?.value || "ALL";
    const { year, month } = getSelectedPeriod();
    const periodLabel = month > 0 ? `Tháng ${month}/${year}` : `Cả năm ${year}`;
    const branchLabel = getBranchLabel(branchFilter);

    const styleHeaderRow = (sheet) => {
      const headerRow = sheet.getRow(1);
      headerRow.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 11 };
      headerRow.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FF0F172A" },
      };
      headerRow.alignment = { vertical: "middle", horizontal: "center" };
      headerRow.height = 24;
    };

    // SHEET 1: TỔNG QUAN KPI
    const s1 = workbook.addWorksheet("TongQuan_KPI");
    s1.columns = [
      { header: "Chỉ tiêu", key: "metric", width: 32 },
      { header: "Giá trị kỳ này", key: "current", width: 24 },
      { header: "Kỳ trước", key: "prev", width: 22 },
      { header: "Tăng trưởng (%)", key: "growth", width: 18 },
      { header: "Ghi chú", key: "note", width: 34 },
    ];
    styleHeaderRow(s1);

    const st = cachedOverviewStats || {};
    const dt = st.DoanhThu || {};
    const dh = st.TongDonHang || {};
    const kh = st.TongKhachHang || {};
    const ln = st.LoiNhuanGop || {};
    const tk = st.TongTonKho || {};
    const aov =
      Number(dh.ThangNay || 0) > 0
        ? Math.round(Number(dt.ThangNay || 0) / Number(dh.ThangNay || 1))
        : 0;

    s1.addRows([
      { metric: "Kỳ báo cáo", current: periodLabel, prev: "-", growth: "-", note: `Phạm vi: ${branchLabel}` },
      { metric: "Doanh thu thực tế (VNĐ)", current: Number(dt.ThangNay || 0), prev: Number(dt.ThangTruoc || 0), growth: `${dt.PhanTram ?? 0}%`, note: `Tạm tính đang chờ: ${formatVnd(dt.TamTinh || 0)}` },
      { metric: "Lợi nhuận gộp (VNĐ)", current: Number(ln.ThangNay || 0), prev: Number(ln.ThangTruoc || 0), growth: `${ln.PhanTram ?? 0}%`, note: Number(dt.ThangNay) > 0 ? `Biên LN: ${((Number(ln.ThangNay || 0) / Number(dt.ThangNay)) * 100).toFixed(1)}%` : "-" },
      { metric: "Tổng đơn hàng", current: Number(dh.ThangNay || 0), prev: Number(dh.ThangTruoc || 0), growth: `${dh.PhanTram ?? 0}%`, note: "Không tính đơn đã hủy" },
      { metric: "Khách hàng phát sinh", current: Number(kh.ThangNay || 0), prev: Number(kh.ThangTruoc || 0), growth: `${kh.PhanTram ?? 0}%`, note: "Khách đặt đơn trong kỳ" },
      { metric: "Giá trị TB / Đơn (AOV)", current: aov, prev: "-", growth: "-", note: "Doanh thu / Tổng đơn" },
      { metric: "Tổng tồn kho thực tế (SP)", current: Number(tk.SoLuongTon || 0), prev: "-", growth: "-", note: `${tk.SoSPConHang || 0} mặt hàng còn hàng` },
    ]);

    // SHEET 2: DOANH THU, LỢI NHUẬN & ĐƠN HÀNG THEO THỜI GIAN
    const s2 = workbook.addWorksheet("DoanhThu_LoiNhuan");
    s2.columns = [
      { header: month > 0 ? "Ngày" : "Tháng", key: "label", width: 14 },
      { header: "Doanh thu (VNĐ)", key: "revenue", width: 22 },
      { header: "Lợi nhuận gộp (VNĐ)", key: "profit", width: 22 },
      { header: "Biên LN (%)", key: "margin", width: 14 },
      { header: "Đơn hoàn thành", key: "completed", width: 16 },
      { header: "Đơn đang xử lý", key: "processing", width: 16 },
      { header: "Đơn đã hủy", key: "canceled", width: 14 },
    ];
    styleHeaderRow(s2);

    cachedRevenueSeries.forEach((item, idx) => {
      const ord = cachedOrderSeries[idx] || {};
      const rev = Number(item.value || item.totalrevenue || 0);
      const prof = Number(item.profit || item.totalprofit || 0);
      s2.addRow({
        label: item.label,
        revenue: rev,
        profit: prof,
        margin: rev > 0 ? `${((prof / rev) * 100).toFixed(1)}%` : "0%",
        completed: Number(ord.completed || 0),
        processing: Number(ord.processing || 0),
        canceled: Number(ord.canceled || 0),
      });
    });

    // SHEET 3: HIỆU SUẤT 3 CHI NHÁNH
    const s3 = workbook.addWorksheet("HieuSuat_ChiNhanh");
    s3.columns = [
      { header: "Mã kho", key: "code", width: 14 },
      { header: "Tên chi nhánh", key: "name", width: 30 },
      { header: "Số đơn hàng", key: "orders", width: 16 },
      { header: "Doanh thu (VNĐ)", key: "revenue", width: 22 },
      { header: "Sản phẩm bán chạy #1", key: "topProd", width: 34 },
      { header: "SL bán SP #1", key: "topQty", width: 16 },
    ];
    styleHeaderRow(s3);

    cachedBranchPerf.forEach((b) => {
      s3.addRow({
        code: b.code,
        name: b.name,
        orders: Number(b.orders || 0),
        revenue: Number(b.revenue || 0),
        topProd: b.topProduct?.tensp || "Chưa có",
        topQty: Number(b.topProduct?.qty || 0),
      });
    });

    // SHEET 4: TOP SẢN PHẨM BÁN CHẠY THEO CHI NHÁNH
    const s4 = workbook.addWorksheet("Top_SanPham");
    s4.columns = [
      { header: "STT", key: "stt", width: 8 },
      { header: "Tên sản phẩm", key: "name", width: 34 },
      { header: "Danh mục", key: "cat", width: 20 },
      { header: "Tổng đã bán", key: "qty", width: 14 },
      { header: "Doanh thu (VNĐ)", key: "rev", width: 22 },
      { header: "Bán tại TP.HCM", key: "cn1", width: 16 },
      { header: "Bán tại Hà Nội", key: "cn2", width: 16 },
      { header: "Bán tại Kho Tổng", key: "tong", width: 18 },
      { header: "Chi nhánh mạnh nhất", key: "topBranch", width: 22 },
    ];
    styleHeaderRow(s4);

    cachedTopProducts.forEach((p, idx) => {
      const bb = p.branchBreakdown || {};
      s4.addRow({
        stt: idx + 1,
        name: p.label,
        cat: p.category || "",
        qty: Number(p.totalQty || 0),
        rev: Number(p.totalRevenue || 0),
        cn1: Number(bb.KHO_CN1 || 0),
        cn2: Number(bb.KHO_CN2 || 0),
        tong: Number(bb.KHO_TONG || 0),
        topBranch: p.topBranch || "Kho Tổng",
      });
    });

    const buffer = await workbook.xlsx.writeBuffer();
    const blob = new Blob([buffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const suffix = month > 0 ? `T${String(month).padStart(2, "0")}_${year}` : `Nam_${year}`;
    a.href = url;
    a.download = `BaoCao_HPSTORE_${suffix}.xlsx`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  } catch (err) {
    console.error("Lỗi xuất báo cáo Excel Dashboard:", err);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = origHtml;
    }
  }
}

// 🟢 AI CỐ VẤN KINH DOANH TRÊN DASHBOARD (HEALTH SCORE + DỰ BÁO DOANH THU + KHUYẾN NGHỊ)
let latestAiInsightsPlainText = "";

async function runAiBusinessInsights() {
  const btn = document.getElementById("btnAiBusinessInsights");
  const card = document.getElementById("aiBusinessInsightsCard");
  const titleEl = document.getElementById("aiBusinessInsightsTitle");
  const sourceEl = document.getElementById("aiBusinessInsightsSource");
  const copyBtn = document.getElementById("btnCopyAiInsights");
  const bodyEl = document.getElementById("aiBusinessInsightsBody");
  if (!card || !bodyEl) return;

  const { year, month } = getSelectedPeriod();
  const origHtml = btn ? btn.innerHTML : "";
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = `<span class="spinner-border spinner-border-sm me-1"></span>AI đang phân tích...`;
  }

  card.classList.remove("d-none");
  if (copyBtn) copyBtn.classList.add("d-none");
  if (sourceEl) sourceEl.classList.add("d-none");
  bodyEl.innerHTML = `<div class="text-muted py-2"><span class="spinner-border spinner-border-sm text-primary me-2"></span>Đang tổng hợp doanh thu, hiệu suất 3 chi nhánh, tồn kho và dự báo xu hướng...</div>`;

  const esc = (v) =>
    String(v ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");

  try {
    const res = await axios.get(`${BASE_URL}/ai/business-insights`, {
      params: { year, month },
      ...getAuthHeaders(),
    });
    if (!res.data?.success || !res.data?.data) {
      throw new Error(res.data?.message || "Không nhận được dữ liệu phân tích.");
    }
    const d = res.data.data;
    const hs = d.healthScore || { total: 0, grade: "Đang tính", pillars: [] };
    const fc = d.forecast || { nextMonthRevenue: 0, growthPct: 0, basedOnMonths: 0 };

    if (titleEl) {
      titleEl.innerText = `AI Cố vấn kinh doanh · ${d.periodLabel || ""}`;
    }
    if (sourceEl) {
      const isGemini = String(d.source || "").startsWith("gemini");
      sourceEl.innerHTML = isGemini ? "✨ Powered by Gemini AI" : "⚡ Smart Analytics Engine";
      sourceEl.classList.remove("d-none");
    }

    const scoreColor =
      hs.grade === "Xuất sắc"
        ? "#059669"
        : hs.total >= 70
          ? "#2563eb"
          : hs.total >= 55
            ? "#d97706"
            : "#dc2626";
    const pillarsList = hs.pillars || [];
    const pillarsHtml = pillarsList
      .map((p) => {
        const pct = p.max > 0 ? Math.round((p.score / p.max) * 100) : 0;
        const barColor = pct >= 80 ? "bg-success" : pct >= 55 ? "bg-primary" : "bg-warning";
        return `
          <div class="mb-2">
            <div class="d-flex justify-content-between" style="font-size: 11.5px;">
              <span class="text-muted fw-medium">${esc(p.label)}</span>
              <span class="fw-bold text-dark">${p.score}/${p.max}</span>
            </div>
            <div class="progress" style="height: 6px; background: #e2e8f0;">
              <div class="progress-bar ${barColor}" style="width: ${pct}%;"></div>
            </div>
          </div>
        `;
      })
      .join("");

    const weakestPillar = pillarsList.reduce((min, p) => {
      if (!p || !p.max) return min;
      const ratio = p.score / p.max;
      if (!min || ratio < min.ratio) return { ...p, ratio };
      return min;
    }, null);

    const healthFooterHtml =
      weakestPillar && weakestPillar.ratio < 0.8
        ? `<div class="mt-3 pt-2 border-top d-flex align-items-center gap-2 rounded-2 px-2 py-1" style="background: #fffbeb; font-size: 11.5px; color: #92400e;">
             <i class="fa-solid fa-triangle-exclamation text-warning"></i>
             <span>Ưu tiên cải thiện: <strong>${esc(weakestPillar.label)} (${weakestPillar.score}/${weakestPillar.max})</strong></span>
           </div>`
        : `<div class="mt-3 pt-2 border-top d-flex align-items-center gap-2 rounded-2 px-2 py-1" style="background: #ecfdf5; font-size: 11.5px; color: #065f46;">
             <i class="fa-solid fa-circle-check text-success"></i>
             <span>Cả 4 trụ cột vận hành đều đạt mức tốt</span>
           </div>`;

    const forecastSign = fc.growthPct >= 0 ? "+" : "";
    const forecastBadgeClass =
      fc.growthPct >= 0
        ? "bg-success-subtle text-success border-success-subtle"
        : "bg-danger-subtle text-danger border-danger-subtle";
    const forecastText =
      fc.nextMonthRevenue > 0
        ? `${Number(fc.nextMonthRevenue).toLocaleString("vi-VN")}đ`
        : "Chưa đủ dữ liệu";

    const recsHtml = (d.recommendations || [])
      .map(
        (rec) =>
          `<li class="mb-2 d-flex align-items-start gap-2"><i class="fa-solid fa-circle-check text-primary mt-1"></i><span>${esc(rec)}</span></li>`,
      )
      .join("");

    bodyEl.innerHTML = `
      <div class="row g-3 mb-3">
        <!-- Cột 1: Điểm sức khỏe cửa hàng -->
        <div class="col-md-5 col-lg-4">
          <div class="bg-white rounded-3 border p-3 h-100 d-flex flex-column justify-content-between">
            <div>
              <div class="d-flex align-items-center justify-content-between mb-2">
                <span class="text-muted fw-semibold text-uppercase" style="font-size: 11px;">Điểm sức khỏe cửa hàng</span>
                <span class="badge rounded-pill px-2 py-1" style="background: ${scoreColor}1a; color: ${scoreColor}; font-size: 11px;">${esc(hs.grade)}</span>
              </div>
              <div class="d-flex align-items-baseline gap-1 mb-2">
                <span class="fs-2 fw-bold lh-1" style="color: ${scoreColor};">${hs.total}</span>
                <span class="text-muted small fw-semibold">/ 100 điểm</span>
              </div>
              ${pillarsHtml}
            </div>
            ${healthFooterHtml}
          </div>
        </div>

        <!-- Cột 2: Nhận định + Dự báo doanh thu tháng tới + Đề xuất -->
        <div class="col-md-7 col-lg-8 d-flex flex-column gap-3">
          <div class="bg-white rounded-3 border p-3 d-flex flex-wrap align-items-center justify-content-between gap-2">
            <div>
              <div class="text-muted fw-semibold text-uppercase" style="font-size: 11px;">
                <i class="fa-solid fa-arrow-trend-up text-primary me-1"></i>Dự báo doanh thu tháng kế tiếp (AI Forecast)
              </div>
              <div class="fs-4 fw-bold text-primary mt-1 lh-1">${forecastText}</div>
              <div class="text-muted mt-1" style="font-size: 11.5px;">
                Tính theo xu hướng ${fc.basedOnMonths || 0} tháng phát sinh doanh thu gần nhất
              </div>
            </div>
            ${
              fc.nextMonthRevenue > 0
                ? `<span class="badge rounded-pill border px-3 py-2 ${forecastBadgeClass}" style="font-size: 12px;">
                    Xu hướng dự kiến: ${forecastSign}${fc.growthPct}%
                  </span>`
                : ""
            }
          </div>

          <div class="bg-white rounded-3 border p-3 flex-grow-1">
            <p class="fw-semibold text-dark mb-2" style="line-height: 1.55;">${esc(d.overview || "")}</p>
            <div class="fw-bold text-primary mb-2" style="font-size: 0.84rem;">Đề xuất hành động ưu tiên:</div>
            <ul class="list-unstyled mb-0" style="line-height: 1.55;">${recsHtml}</ul>
          </div>
        </div>
      </div>
    `;

    latestAiInsightsPlainText = [
      `BÁO CÁO AI CỐ VẤN KINH DOANH HP STORE (${d.periodLabel || ""})`,
      `- Điểm sức khỏe cửa hàng: ${hs.total}/100 (${hs.grade})`,
      `- Dự báo doanh thu tháng kế tiếp: ${forecastText} (${forecastSign}${fc.growthPct}%)`,
      `- Nhận định: ${d.overview || ""}`,
      `- Đề xuất hành động:`,
      ...(d.recommendations || []).map((r, i) => `  ${i + 1}. ${r}`),
    ].join("\n");

    if (copyBtn) {
      copyBtn.classList.remove("d-none");
      copyBtn.onclick = async () => {
        try {
          await navigator.clipboard.writeText(latestAiInsightsPlainText);
          const orig = copyBtn.innerHTML;
          copyBtn.innerHTML = `<i class="fa-solid fa-check text-success me-1"></i>Đã chép`;
          setTimeout(() => {
            copyBtn.innerHTML = orig;
          }, 1500);
        } catch {}
      };
    }
  } catch (err) {
    bodyEl.innerHTML = `<div class="text-danger"><i class="fa-solid fa-triangle-exclamation me-1"></i>${esc(err.response?.data?.message || err.message || "Không thể phân tích lúc này.")}</div>`;
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = origHtml;
    }
  }
}
