// src/models/thongKeModel.js
const { poolPromise } = require("../config/database");

/**
 * Chuẩn hóa tham số branch thành { machinhanh, makho } tương ứng
 */
function parseBranchFilter(branch) {
  if (!branch || branch === "ALL") return null;
  const b = String(branch).toUpperCase();
  if (b === "KHO_TONG" || b === "CN_CHINH" || b === "MAIN_BRANCH") {
    return { machinhanh: "CN_CHINH", makho: "KHO_TONG" };
  }
  if (b === "KHO_CN1" || b === "CN_1") {
    return { machinhanh: "CN_1", makho: "KHO_CN1" };
  }
  if (b === "KHO_CN2" || b === "CN_2") {
    return { machinhanh: "CN_2", makho: "KHO_CN2" };
  }
  return null;
}

/**
 * Chuẩn hóa tham số năm / tháng (month = 0 hoặc null nghĩa là xem Cả năm)
 */
function parsePeriodFilter(yearInput, monthInput) {
  const now = new Date();
  const y = parseInt(yearInput, 10);
  const year = !isNaN(y) && y >= 2020 && y <= 2100 ? y : now.getFullYear();
  const m = parseInt(monthInput, 10);
  const hasExplicitMonth =
    monthInput !== undefined && monthInput !== null && String(monthInput).trim() !== "";
  const month = hasExplicitMonth
    ? !isNaN(m) && m >= 1 && m <= 12
      ? m
      : 0 // 0 = Cả năm
    : now.getMonth() + 1;
  return { year, month };
}

function getBranchDisplayName(code) {
  const c = String(code || "").toUpperCase();
  if (c === "KHO_CN1" || c === "CN_1") return "Chi nhánh 1: TP. Hồ Chí Minh";
  if (c === "KHO_CN2" || c === "CN_2") return "Chi nhánh 2: Hà Nội";
  return "Kho Tổng Trung Tâm";
}

function normalizeBranchKey(machinhanh, makho) {
  const mk = String(makho || "").toUpperCase();
  const mc = String(machinhanh || "").toUpperCase();
  if (mk === "KHO_CN1" || mc === "CN_1") return "KHO_CN1";
  if (mk === "KHO_CN2" || mc === "CN_2") return "KHO_CN2";
  return "KHO_TONG";
}

const ThongKeModel = {
  // Lấy số lượng sản phẩm phân bổ theo từng danh mục (có hỗ trợ lọc theo kho/chi nhánh)
  getSanPhamTheoDanhMuc: async (branch) => {
    try {
      const pool = await poolPromise;
      const f = parseBranchFilter(branch);
      let query;
      let params = [];

      if (f) {
        query = `
          SELECT 
              d.tendanhmuc AS label, 
              COUNT(DISTINCT s.masp)::int AS value
          FROM danhmuc d
          LEFT JOIN sanpham s ON d.madanhmuc = s.madanhmuc
          LEFT JOIN tonkho t ON s.masp = t.masp AND t.makho = $1 AND t.soluongton > 0
          WHERE t.masp IS NOT NULL
          GROUP BY d.madanhmuc, d.tendanhmuc
        `;
        params = [f.makho];
      } else {
        query = `
          SELECT 
              d.tendanhmuc AS label, 
              COUNT(s.masp)::int AS value
          FROM danhmuc d
          LEFT JOIN sanpham s ON d.madanhmuc = s.madanhmuc
          GROUP BY d.madanhmuc, d.tendanhmuc
        `;
      }
      const result = await pool.query(query, params);
      return result.rows;
    } catch (error) {
      throw error;
    }
  },

  // Số liệu thẻ tổng quan KPI (Hỗ trợ lọc theo chi nhánh, năm & tháng cụ thể hoặc cả năm)
  getQuickStats: async (branch, yearInput = null, monthInput = null) => {
    try {
      const pool = await poolPromise;
      const f = parseBranchFilter(branch);
      const { year, month } = parsePeriodFilter(yearInput, monthInput);

      // Tính khoảng thời gian kỳ hiện tại & kỳ trước để so sánh % tăng trưởng
      let curStart, curEnd, prevStart, prevEnd;
      if (month === 0) {
        // Xem cả năm -> so sánh với năm trước
        curStart = new Date(Date.UTC(year, 0, 1, 0, 0, 0));
        curEnd = new Date(Date.UTC(year, 11, 31, 23, 59, 59));
        prevStart = new Date(Date.UTC(year - 1, 0, 1, 0, 0, 0));
        prevEnd = new Date(Date.UTC(year - 1, 11, 31, 23, 59, 59));
      } else {
        curStart = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0));
        curEnd = new Date(Date.UTC(year, month, 0, 23, 59, 59));
        const prevDate = new Date(Date.UTC(year, month - 2, 1, 0, 0, 0));
        prevStart = prevDate;
        prevEnd = new Date(
          Date.UTC(prevDate.getUTCFullYear(), prevDate.getUTCMonth() + 1, 0, 23, 59, 59),
        );
      }

      const params = [curStart, curEnd, prevStart, prevEnd];
      let branchCondDh = "";
      let branchCondD = "";
      let branchCondD2 = "";
      let stockSql = "(SELECT COALESCE(SUM(soluongton), 0)::int FROM tonkho) AS tong_tonkho, (SELECT COUNT(DISTINCT masp)::int FROM tonkho WHERE soluongton > 0) AS sosp_conhang";

      if (f) {
        params.push(f.machinhanh, f.makho);
        branchCondDh = " AND (dh.machinhanh = $5 OR dh.makho = $6)";
        branchCondD = " AND (d.machinhanh = $5 OR d.makho = $6)";
        branchCondD2 = " AND (d2.machinhanh = $5 OR d2.makho = $6)";
        stockSql = "(SELECT COALESCE(SUM(soluongton), 0)::int FROM tonkho WHERE makho = $6) AS tong_tonkho, (SELECT COUNT(DISTINCT masp)::int FROM tonkho WHERE makho = $6 AND soluongton > 0) AS sosp_conhang";
      }

      const query = `
        SELECT
          COALESCE(SUM(dh.tongtien) FILTER (WHERE dh.ngaydat BETWEEN $1 AND $2 AND dh.trangthai IN ('Thành công', 'Đã giao')${branchCondDh}), 0)::float AS doanhthu_nay,
          COALESCE(SUM(dh.tongtien) FILTER (WHERE dh.ngaydat BETWEEN $3 AND $4 AND dh.trangthai IN ('Thành công', 'Đã giao')${branchCondDh}), 0)::float AS doanhthu_truoc,
          COALESCE(SUM(dh.tongtien) FILTER (WHERE dh.ngaydat BETWEEN $1 AND $2 AND dh.trangthai IN ('Chờ xử lý', 'Chờ xác nhận', 'Đang xử lý', 'Đang giao')${branchCondDh}), 0)::float AS doanhthu_tamtinh,

          COUNT(dh.madonhang) FILTER (WHERE dh.ngaydat BETWEEN $1 AND $2 AND dh.trangthai != 'Đã hủy'${branchCondDh})::int AS donhang_nay,
          COUNT(dh.madonhang) FILTER (WHERE dh.ngaydat BETWEEN $3 AND $4 AND dh.trangthai != 'Đã hủy'${branchCondDh})::int AS donhang_truoc,
          COUNT(dh.madonhang) FILTER (WHERE dh.ngaydat BETWEEN $1 AND $2 AND dh.trangthai = 'Đã hủy'${branchCondDh})::int AS donhang_huy,

          (SELECT COUNT(DISTINCT COALESCE(d.makh::text, d.manguoidung::text, pg.sdtnguoinhan))::int
           FROM donhang d
           LEFT JOIN phieugiaohang pg ON d.madonhang = pg.madonhang
           WHERE d.ngaydat BETWEEN $1 AND $2 AND d.trangthai != 'Đã hủy'${branchCondD}) AS khachhang_nay,
          (SELECT COUNT(DISTINCT COALESCE(d.makh::text, d.manguoidung::text, pg.sdtnguoinhan))::int
           FROM donhang d
           LEFT JOIN phieugiaohang pg ON d.madonhang = pg.madonhang
           WHERE d.ngaydat BETWEEN $3 AND $4 AND d.trangthai != 'Đã hủy'${branchCondD}) AS khachhang_truoc,

          (SELECT COALESCE(SUM(ct.soluong * (ct.giaban - COALESCE(s.gianhap, 0))), 0)::float
           FROM donhang d2
           JOIN chitiet_donhang ct ON d2.madonhang = ct.madonhang
           JOIN sanpham s ON ct.masp = s.masp
           WHERE d2.ngaydat BETWEEN $1 AND $2 AND d2.trangthai IN ('Thành công', 'Đã giao')${branchCondD2}) AS loinhuangop_nay,
          (SELECT COALESCE(SUM(ct.soluong * (ct.giaban - COALESCE(s.gianhap, 0))), 0)::float
           FROM donhang d2
           JOIN chitiet_donhang ct ON d2.madonhang = ct.madonhang
           JOIN sanpham s ON ct.masp = s.masp
           WHERE d2.ngaydat BETWEEN $3 AND $4 AND d2.trangthai IN ('Thành công', 'Đã giao')${branchCondD2}) AS loinhuangop_truoc,

          ${stockSql}
        FROM donhang dh;
      `;

      const result = await pool.query(query, params);

      // Fallback object nếu cơ sở dữ liệu trống hoàn toàn
      const row = result.rows[0] || {
        doanhthu_nay: 0,
        doanhthu_truoc: 0,
        doanhthu_tamtinh: 0,
        donhang_nay: 0,
        donhang_truoc: 0,
        khachhang_nay: 0,
        khachhang_truoc: 0,
        tong_tonkho: 0,
        sosp_conhang: 0,
      };

      // Hàm nội bộ xử lý tỷ lệ phần trăm an toàn (Tránh lỗi toán học chia cho số 0)
      const tinhPhanTram = (nay, truoc) => {
        const n = parseFloat(nay) || 0;
        const t = parseFloat(truoc) || 0;
        if (!t || t === 0) return n > 0 ? 100 : 0;
        return parseFloat((((n - t) / t) * 100).toFixed(1));
      };

      return {
        DoanhThu: {
          ThangNay: row.doanhthu_nay,
          ThangTruoc: row.doanhthu_truoc,
          TamTinh: row.doanhthu_tamtinh || 0,
          PhanTram: tinhPhanTram(row.doanhthu_nay, row.doanhthu_truoc),
        },
        TongDonHang: {
          ThangNay: row.donhang_nay,
          ThangTruoc: row.donhang_truoc,
          PhanTram: tinhPhanTram(row.donhang_nay, row.donhang_truoc),
        },
        TongKhachHang: {
          ThangNay: row.khachhang_nay,
          ThangTruoc: row.khachhang_truoc,
          PhanTram: tinhPhanTram(row.khachhang_nay, row.khachhang_truoc),
        },
        LoiNhuanGop: {
          ThangNay: row.loinhuangop_nay,
          ThangTruoc: row.loinhuangop_truoc,
          PhanTram: tinhPhanTram(row.loinhuangop_nay, row.loinhuangop_truoc),
        },
        TongTonKho: {
          SoLuongTon: parseInt(row.tong_tonkho, 10) || 0,
          SoSPConHang: parseInt(row.sosp_conhang, 10) || 0,
        },
      };
    } catch (error) {
      throw error;
    }
  },

  // Top sản phẩm bán chạy nhất + phân bổ số lượng bán theo từng chi nhánh (hỗ trợ lọc năm & tháng)
  getTopSellingProducts: async (branch, yearInput = null, monthInput = null) => {
    try {
      const pool = await poolPromise;
      const f = parseBranchFilter(branch);
      const { year, month } = parsePeriodFilter(yearInput, monthInput);

      const conditions = ["dh.trangthai IN ('Thành công', 'Đã giao')"];
      const params = [];

      if (yearInput) {
        params.push(year);
        conditions.push(`EXTRACT(YEAR FROM dh.ngaydat) = $${params.length}`);
        if (month >= 1 && month <= 12) {
          params.push(month);
          conditions.push(`EXTRACT(MONTH FROM dh.ngaydat) = $${params.length}`);
        }
      }

      if (f) {
        params.push(f.machinhanh, f.makho);
        conditions.push(
          `(dh.machinhanh = $${params.length - 1} OR dh.makho = $${params.length})`,
        );
      }

      const query = `
        SELECT
          s.masp,
          s.tensp AS label,
          COALESCE(dm.tendanhmuc, 'Khác') AS category,
          SUM(ct.soluong)::int AS totalqty,
          SUM(ct.soluong * ct.giaban)::float AS totalrevenue,
          COALESCE(SUM(ct.soluong) FILTER (WHERE dh.makho = 'KHO_CN1' OR dh.machinhanh = 'CN_1'), 0)::int AS qty_cn1,
          COALESCE(SUM(ct.soluong) FILTER (WHERE dh.makho = 'KHO_CN2' OR dh.machinhanh = 'CN_2'), 0)::int AS qty_cn2,
          COALESCE(SUM(ct.soluong) FILTER (WHERE (dh.makho IS NULL OR dh.makho = 'KHO_TONG') AND COALESCE(dh.machinhanh, 'CN_CHINH') NOT IN ('CN_1', 'CN_2')), 0)::int AS qty_tong
        FROM chitiet_donhang ct
        JOIN sanpham s ON ct.masp = s.masp
        LEFT JOIN danhmuc dm ON s.madanhmuc = dm.madanhmuc
        JOIN donhang dh ON ct.madonhang = dh.madonhang
        WHERE ${conditions.join(" AND ")}
        GROUP BY s.masp, s.tensp, dm.tendanhmuc
        ORDER BY totalrevenue DESC
        LIMIT 8
      `;

      const result = await pool.query(query, params);
      return result.rows.map((r) => {
        const bCounts = [
          { code: "KHO_CN1", name: "TP. Hồ Chí Minh", qty: r.qty_cn1 || 0 },
          { code: "KHO_CN2", name: "Hà Nội", qty: r.qty_cn2 || 0 },
          { code: "KHO_TONG", name: "Kho Tổng", qty: r.qty_tong || 0 },
        ].sort((a, b) => b.qty - a.qty);
        return {
          ...r,
          branchBreakdown: {
            KHO_TONG: r.qty_tong || 0,
            KHO_CN1: r.qty_cn1 || 0,
            KHO_CN2: r.qty_cn2 || 0,
          },
          topBranch: bCounts[0]?.qty > 0 ? bCounts[0].name : "Kho Tổng",
        };
      });
    } catch (error) {
      throw error;
    }
  },

  // Thống kê cơ cấu đơn hàng theo tháng (12 tháng) hoặc theo từng ngày trong 1 tháng cụ thể
  getOrdersByMonth: async (branch, yearInput = null, monthInput = null) => {
    try {
      const pool = await poolPromise;
      const { year, month } = parsePeriodFilter(
        yearInput,
        monthInput !== undefined && monthInput !== null ? monthInput : 0,
      );
      const f = parseBranchFilter(branch);
      const isDailyMode = month >= 1 && month <= 12;

      const params = [year];
      let where = "WHERE EXTRACT(YEAR FROM ngaydat) = $1";
      if (isDailyMode) {
        params.push(month);
        where += ` AND EXTRACT(MONTH FROM ngaydat) = $${params.length}`;
      }
      if (f) {
        params.push(f.machinhanh, f.makho);
        where += ` AND (machinhanh = $${params.length - 1} OR makho = $${params.length})`;
      }

      const bucketExpr = isDailyMode
        ? "EXTRACT(DAY FROM ngaydat)::int"
        : "EXTRACT(MONTH FROM ngaydat)::int";

      const query = `
        SELECT
          ${bucketExpr} AS bucket,
          COUNT(madonhang) FILTER (WHERE trangthai IN ('Thành công', 'Đã giao'))::int AS completed,
          COUNT(madonhang) FILTER (WHERE trangthai IN ('Chờ xử lý', 'Chờ xác nhận', 'Đang xử lý', 'Đang giao'))::int AS processing,
          COUNT(madonhang) FILTER (WHERE trangthai = 'Đã hủy')::int AS canceled,
          COUNT(madonhang) FILTER (WHERE trangthai != 'Đã hủy')::int AS ordercount
        FROM donhang
        ${where}
        GROUP BY bucket
        ORDER BY bucket ASC
      `;

      const result = await pool.query(query, params);
      const totalBuckets = isDailyMode
        ? new Date(year, month, 0).getDate()
        : 12;

      return Array.from({ length: totalBuckets }, (_, index) => {
        const num = index + 1;
        const matched = result.rows.find((item) => Number(item.bucket) === num);
        const completed = matched ? parseInt(matched.completed, 10) || 0 : 0;
        const processing = matched ? parseInt(matched.processing, 10) || 0 : 0;
        const canceled = matched ? parseInt(matched.canceled, 10) || 0 : 0;
        const ordercount = matched ? parseInt(matched.ordercount, 10) || 0 : 0;
        return {
          month: num,
          label: isDailyMode ? `${num}/${month}` : `T${num}`,
          ordercount,
          value: ordercount,
          completed,
          processing,
          canceled,
        };
      });
    } catch (error) {
      throw error;
    }
  },

  // Thống kê Doanh thu & Lợi nhuận gộp theo tháng (12 tháng) hoặc theo từng ngày trong tháng
  getRevenueByMonth: async (branch, yearInput = null, monthInput = null) => {
    try {
      const pool = await poolPromise;
      const { year, month } = parsePeriodFilter(
        yearInput,
        monthInput !== undefined && monthInput !== null ? monthInput : 0,
      );
      const f = parseBranchFilter(branch);
      const isDailyMode = month >= 1 && month <= 12;

      const params = [year];
      let where =
        "WHERE EXTRACT(YEAR FROM dh.ngaydat) = $1 AND dh.trangthai IN ('Thành công', 'Đã giao')";
      if (isDailyMode) {
        params.push(month);
        where += ` AND EXTRACT(MONTH FROM dh.ngaydat) = $${params.length}`;
      }
      if (f) {
        params.push(f.machinhanh, f.makho);
        where += ` AND (dh.machinhanh = $${params.length - 1} OR dh.makho = $${params.length})`;
      }

      const bucketExpr = isDailyMode
        ? "EXTRACT(DAY FROM dh.ngaydat)::int"
        : "EXTRACT(MONTH FROM dh.ngaydat)::int";

      const query = `
        SELECT
          ${bucketExpr} AS bucket,
          COALESCE(SUM(dh.tongtien), 0)::float AS totalrevenue,
          COALESCE(SUM(p.profit), 0)::float AS totalprofit
        FROM donhang dh
        LEFT JOIN LATERAL (
          SELECT COALESCE(SUM(ct.soluong * (ct.giaban - COALESCE(sp.gianhap, 0))), 0)::float AS profit
          FROM chitiet_donhang ct
          JOIN sanpham sp ON ct.masp = sp.masp
          WHERE ct.madonhang = dh.madonhang
        ) p ON true
        ${where}
        GROUP BY bucket
        ORDER BY bucket ASC
      `;

      const result = await pool.query(query, params);
      const totalBuckets = isDailyMode
        ? new Date(year, month, 0).getDate()
        : 12;

      return Array.from({ length: totalBuckets }, (_, index) => {
        const num = index + 1;
        const matched = result.rows.find((item) => Number(item.bucket) === num);
        const totalrevenue = matched ? parseFloat(matched.totalrevenue) || 0 : 0;
        const totalprofit = matched ? parseFloat(matched.totalprofit) || 0 : 0;
        return {
          month: num,
          label: isDailyMode ? `${num}/${month}` : `T${num}`,
          totalrevenue,
          totalprofit,
          value: totalrevenue,
          profit: totalprofit,
        };
      });
    } catch (error) {
      throw error;
    }
  },

  // MỚI: Hiệu suất & Sản phẩm bán chạy nhất theo từng Chi nhánh (TP.HCM / Hà Nội / Kho Tổng)
  getBranchPerformance: async (yearInput = null, monthInput = null) => {
    try {
      const pool = await poolPromise;
      const { year, month } = parsePeriodFilter(
        yearInput,
        monthInput !== undefined && monthInput !== null ? monthInput : 0,
      );
      const params = [year];
      let dateWhere = "WHERE EXTRACT(YEAR FROM dh.ngaydat) = $1";
      if (month >= 1 && month <= 12) {
        params.push(month);
        dateWhere += ` AND EXTRACT(MONTH FROM dh.ngaydat) = $${params.length}`;
      }

      const revQuery = `
        SELECT
          dh.machinhanh,
          dh.makho,
          COUNT(dh.madonhang) FILTER (WHERE dh.trangthai != 'Đã hủy')::int AS orders,
          COALESCE(SUM(dh.tongtien) FILTER (WHERE dh.trangthai IN ('Thành công', 'Đã giao')), 0)::float AS revenue
        FROM donhang dh
        ${dateWhere}
        GROUP BY dh.machinhanh, dh.makho
      `;

      const topProdQuery = `
        SELECT
          dh.machinhanh,
          dh.makho,
          sp.tensp,
          SUM(ct.soluong)::int AS qty,
          SUM(ct.soluong * ct.giaban)::float AS rev
        FROM donhang dh
        JOIN chitiet_donhang ct ON dh.madonhang = ct.madonhang
        JOIN sanpham sp ON ct.masp = sp.masp
        ${dateWhere} AND dh.trangthai IN ('Thành công', 'Đã giao')
        GROUP BY dh.machinhanh, dh.makho, sp.masp, sp.tensp
        ORDER BY qty DESC, rev DESC
      `;

      const [revRes, topRes] = await Promise.all([
        pool.query(revQuery, params),
        pool.query(topProdQuery, params),
      ]);

      const branches = {
        KHO_CN1: {
          code: "KHO_CN1",
          name: getBranchDisplayName("KHO_CN1"),
          shortName: "TP. Hồ Chí Minh",
          orders: 0,
          revenue: 0,
          topProducts: [],
        },
        KHO_CN2: {
          code: "KHO_CN2",
          name: getBranchDisplayName("KHO_CN2"),
          shortName: "Hà Nội",
          orders: 0,
          revenue: 0,
          topProducts: [],
        },
        KHO_TONG: {
          code: "KHO_TONG",
          name: getBranchDisplayName("KHO_TONG"),
          shortName: "Kho Tổng",
          orders: 0,
          revenue: 0,
          topProducts: [],
        },
      };

      for (const r of revRes.rows) {
        const key = normalizeBranchKey(r.machinhanh, r.makho);
        branches[key].orders += parseInt(r.orders, 10) || 0;
        branches[key].revenue += parseFloat(r.revenue) || 0;
      }

      for (const p of topRes.rows) {
        const key = normalizeBranchKey(p.machinhanh, p.makho);
        const existing = branches[key].topProducts.find((x) => x.tensp === p.tensp);
        if (existing) {
          existing.qty += parseInt(p.qty, 10) || 0;
          existing.rev += parseFloat(p.rev) || 0;
        } else {
          branches[key].topProducts.push({
            tensp: p.tensp,
            qty: parseInt(p.qty, 10) || 0,
            rev: parseFloat(p.rev) || 0,
          });
        }
      }

      return Object.values(branches).map((b) => {
        b.topProducts.sort((a, c) => c.qty - a.qty || c.rev - a.rev);
        return {
          code: b.code,
          name: b.name,
          shortName: b.shortName,
          orders: b.orders,
          revenue: b.revenue,
          topProduct: b.topProducts[0] || null,
          topProducts: b.topProducts.slice(0, 3),
        };
      });
    } catch (error) {
      throw error;
    }
  },

  // 5. Thống kê phân tích khách hàng chuyên sâu (Customer Analytics)
  getCustomerAnalytics: async (branch) => {
    try {
      const pool = await poolPromise;
      const f = parseBranchFilter(branch);

      let query;
      let params = [];

      if (f) {
        query = `
        WITH customer_stats AS (
          SELECT 
            k.makh,
            k.hoten,
            COALESCE(k.diemtichluy, 0) AS diemtichluy,
            COUNT(d.madonhang) FILTER (WHERE d.trangthai = 'Thành công' AND (d.machinhanh = $1 OR d.makho = $2))::int AS so_don_thanhcong,
            COALESCE(SUM(d.tongtien) FILTER (WHERE d.trangthai = 'Thành công' AND (d.machinhanh = $1 OR d.makho = $2)), 0)::float AS tong_chitieu
          FROM khachhang k
          JOIN donhang d ON k.makh = d.makh AND (d.machinhanh = $1 OR d.makho = $2)
          GROUP BY k.makh, k.hoten, k.diemtichluy
        )
        SELECT 
          COUNT(*) FILTER (WHERE so_don_thanhcong >= 2)::int AS khach_quaylai,
          COUNT(*) FILTER (WHERE tong_chitieu >= 50000000 OR diemtichluy >= 200)::int AS khach_vip,
          COUNT(*) FILTER (WHERE tong_chitieu >= 50000000 OR diemtichluy >= 200)::int AS segment_vip,
          COUNT(*) FILTER (WHERE (tong_chitieu < 50000000 AND diemtichluy < 200) AND so_don_thanhcong >= 2)::int AS segment_thanthiet,
          COUNT(*) FILTER (WHERE (tong_chitieu < 50000000 AND diemtichluy < 200) AND so_don_thanhcong < 2)::int AS segment_moi
        FROM customer_stats;
        `;
        params = [f.machinhanh, f.makho];
      } else {
        query = `
        WITH customer_stats AS (
          SELECT 
            k.makh,
            k.hoten,
            COALESCE(k.diemtichluy, 0) AS diemtichluy,
            COUNT(d.madonhang) FILTER (WHERE d.trangthai = 'Thành công')::int AS so_don_thanhcong,
            COALESCE(SUM(d.tongtien) FILTER (WHERE d.trangthai = 'Thành công'), 0)::float AS tong_chitieu
          FROM khachhang k
          LEFT JOIN donhang d ON k.makh = d.makh
          GROUP BY k.makh, k.hoten, k.diemtichluy
        )
        SELECT 
          COUNT(*) FILTER (WHERE so_don_thanhcong >= 2)::int AS khach_quaylai,
          COUNT(*) FILTER (WHERE tong_chitieu >= 50000000 OR diemtichluy >= 200)::int AS khach_vip,
          COUNT(*) FILTER (WHERE tong_chitieu >= 50000000 OR diemtichluy >= 200)::int AS segment_vip,
          COUNT(*) FILTER (WHERE (tong_chitieu < 50000000 AND diemtichluy < 200) AND so_don_thanhcong >= 2)::int AS segment_thanthiet,
          COUNT(*) FILTER (WHERE (tong_chitieu < 50000000 AND diemtichluy < 200) AND so_don_thanhcong < 2)::int AS segment_moi
        FROM customer_stats;
        `;
      }

      const result = await pool.query(query, params);
      const row = result.rows[0] || {};

      return {
        khachQuayLai: row.khach_quaylai || 0,
        khachVIP: row.khach_vip || 0,
        segments: [
          { label: "Khách mới", value: row.segment_moi || 0 },
          { label: "Khách thân thiết", value: row.segment_thanthiet || 0 },
          { label: "Khách VIP", value: row.segment_vip || 0 },
        ],
      };
    } catch (error) {
      throw error;
    }
  },

  // 6. Thống kê phân tích kho hàng chuyên sâu (Inventory Analytics)
  getInventoryAnalytics: async (branch) => {
    try {
      const pool = await poolPromise;
      const f = parseBranchFilter(branch);

      let query;
      let params = [];

      if (f) {
        query = `
        WITH product_stocks AS (
          SELECT 
            s.masp,
            s.tensp,
            COALESCE(SUM(t.soluongton) FILTER (WHERE t.makho = $1), 0)::float AS tong_ton,
            COALESCE(
              (SELECT SUM(ct.soluong)::int 
               FROM chitiet_donhang ct 
               JOIN donhang d ON ct.madonhang = d.madonhang 
               WHERE ct.masp = s.masp 
                 AND d.trangthai = 'Thành công' 
                 AND (d.machinhanh = $2 OR d.makho = $1)
                 AND d.ngaydat >= (NOW() - INTERVAL '30 day')), 
              0
            ) AS ban_30_ngay
          FROM sanpham s
          LEFT JOIN tonkho t ON s.masp = t.masp AND t.makho = $1
          GROUP BY s.masp, s.tensp
        )
        SELECT 
          COUNT(*) FILTER (WHERE tong_ton <= 5)::int AS sap_het,
          COUNT(*) FILTER (WHERE tong_ton > 10 AND ban_30_ngay = 0)::int AS ban_cham,
          COUNT(*) FILTER (WHERE tong_ton >= 50)::int AS ton_nhieu,
          COUNT(*) FILTER (WHERE tong_ton <= 5)::int AS dist_sap_het,
          COUNT(*) FILTER (WHERE tong_ton > 5 AND tong_ton < 50)::int AS dist_an_toan,
          COUNT(*) FILTER (WHERE tong_ton >= 50)::int AS dist_ton_cao
        FROM product_stocks;
        `;
        params = [f.makho, f.machinhanh];
      } else {
        query = `
        WITH product_stocks AS (
          SELECT 
            s.masp,
            s.tensp,
            COALESCE(SUM(t.soluongton), 0)::float AS tong_ton,
            COALESCE(
              (SELECT SUM(ct.soluong)::int 
               FROM chitiet_donhang ct 
               JOIN donhang d ON ct.madonhang = d.madonhang 
               WHERE ct.masp = s.masp 
                 AND d.trangthai = 'Thành công' 
                 AND d.ngaydat >= (NOW() - INTERVAL '30 day')), 
              0
            ) AS ban_30_ngay
          FROM sanpham s
          LEFT JOIN tonkho t ON s.masp = t.masp
          GROUP BY s.masp, s.tensp
        )
        SELECT 
          COUNT(*) FILTER (WHERE tong_ton <= 5)::int AS sap_het,
          COUNT(*) FILTER (WHERE tong_ton > 10 AND ban_30_ngay = 0)::int AS ban_cham,
          COUNT(*) FILTER (WHERE tong_ton >= 50)::int AS ton_nhieu,
          COUNT(*) FILTER (WHERE tong_ton <= 5)::int AS dist_sap_het,
          COUNT(*) FILTER (WHERE tong_ton > 5 AND tong_ton < 50)::int AS dist_an_toan,
          COUNT(*) FILTER (WHERE tong_ton >= 50)::int AS dist_ton_cao
        FROM product_stocks;
        `;
      }

      const result = await pool.query(query, params);
      const row = result.rows[0] || {};

      return {
        sapHet: row.sap_het || 0,
        banCham: row.ban_cham || 0,
        tonNhieu: row.ton_nhieu || 0,
        distribution: [
          { label: "Sắp hết (≤5)", value: row.dist_sap_het || 0 },
          { label: "An toàn (6-49)", value: row.dist_an_toan || 0 },
          { label: "Tồn cao (≥50)", value: row.dist_ton_cao || 0 },
        ],
      };
    } catch (error) {
      throw error;
    }
  },
};

module.exports = ThongKeModel;
