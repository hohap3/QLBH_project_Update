// server/src/models/rmaModel.js
const { pool } = require("../config/database");
const crypto = require("crypto");

let rmaTableInitPromise = null;

class RmaModel {
  static async ensureTable() {
    if (!rmaTableInitPromise) {
      rmaTableInitPromise = (async () => {
        await pool.query(`
          CREATE TABLE IF NOT EXISTS yeucau_doitra (
            marma          VARCHAR(24) PRIMARY KEY,
            madonhang      VARCHAR(50) NOT NULL,
            mand           VARCHAR(64),
            tenkhachhang   VARCHAR(150),
            sdt            VARCHAR(30),
            email          VARCHAR(150),
            masp           VARCHAR(50),
            tensp          VARCHAR(255),
            loaiyeucau     VARCHAR(20) NOT NULL
                             CHECK (loaiyeucau IN ('BAO_HANH', 'DOI_MOI', 'HOAN_TIEN')),
            lydo           TEXT NOT NULL,
            trangthai      VARCHAR(20) NOT NULL DEFAULT 'CHO_XU_LY'
                             CHECK (trangthai IN ('CHO_XU_LY', 'DANG_XU_LY', 'DA_DUYET', 'HOAN_TAT', 'TU_CHOI')),
            phanhoi_admin  TEXT,
            nguoixuly      VARCHAR(64),
            tennguoixuly   VARCHAR(120),
            ngaytao        TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT NOW(),
            ngaycapnhat    TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT NOW()
          );
        `);
        await pool.query(`
          CREATE INDEX IF NOT EXISTS idx_yeucau_doitra_status_date
            ON yeucau_doitra (trangthai, ngaytao DESC);
        `);
        await pool.query(`
          CREATE INDEX IF NOT EXISTS idx_yeucau_doitra_order
            ON yeucau_doitra (madonhang);
        `);
        await pool.query(`
          CREATE INDEX IF NOT EXISTS idx_yeucau_doitra_user
            ON yeucau_doitra (mand);
        `);
      })().catch((err) => {
        rmaTableInitPromise = null;
        throw err;
      });
    }
    return rmaTableInitPromise;
  }

  static generateCode() {
    const datePart = new Date().toISOString().slice(2, 10).replace(/-/g, "");
    const randPart = crypto.randomBytes(3).toString("hex").toUpperCase();
    return `RMA${datePart}${randPart}`;
  }

  // Kiểm tra đơn hàng có thuộc về user và đủ điều kiện đổi trả / bảo hành không
  static async getOrderForRma(maDonHang, userId) {
    const res = await pool.query(
      `SELECT dh.madonhang, dh.ngaydat, dh.trangthai, dh.tongtien,
              COALESCE(dh.manguoidung::text, kh.mand::text) AS owner_id,
              COALESCE(pgh.nguoinhan, kh.hoten, nd.hoten) AS tenkhachhang,
              COALESCE(pgh.sdtnguoinhan, kh.sdt, nd.sdt) AS sdt,
              COALESCE(kh.email, nd.email) AS email
       FROM donhang dh
       LEFT JOIN khachhang kh ON dh.makh = kh.makh
       LEFT JOIN nguoidung nd ON COALESCE(dh.manguoidung::text, kh.mand::text) = nd.mand::text
       LEFT JOIN LATERAL (
         SELECT nguoinhan, sdtnguoinhan
         FROM phieugiaohang
         WHERE madonhang = dh.madonhang
         LIMIT 1
       ) pgh ON true
       WHERE dh.madonhang = $1
       LIMIT 1`,
      [maDonHang],
    );
    if (res.rows.length === 0) return null;
    const order = res.rows[0];
    if (userId && String(order.owner_id || "") !== String(userId)) {
      return { forbidden: true };
    }
    return order;
  }

  static async findActiveDuplicate(maDonHang, maSP = null) {
    await this.ensureTable();
    const res = await pool.query(
      `SELECT marma, trangthai FROM yeucau_doitra
       WHERE madonhang = $1
         AND COALESCE(masp, '') = COALESCE($2, '')
         AND trangthai IN ('CHO_XU_LY', 'DANG_XU_LY', 'DA_DUYET')
       LIMIT 1`,
      [maDonHang, maSP || null],
    );
    return res.rows[0] || null;
  }

  static async countRejected(maDonHang, maSP = null) {
    await this.ensureTable();
    const res = await pool.query(
      `SELECT COUNT(*)::int AS cnt FROM yeucau_doitra
       WHERE madonhang = $1
         AND COALESCE(masp, '') = COALESCE($2, '')
         AND trangthai = 'TU_CHOI'`,
      [maDonHang, maSP || null],
    );
    return parseInt(res.rows[0]?.cnt || 0, 10);
  }

  static async create({
    maDonHang,
    maND,
    tenKhachHang,
    sdt,
    email,
    maSP,
    tenSP,
    loaiYeuCau,
    lyDo,
  }) {
    await this.ensureTable();
    const maRma = this.generateCode();
    const res = await pool.query(
      `INSERT INTO yeucau_doitra (
        marma, madonhang, mand, tenkhachhang, sdt, email,
        masp, tensp, loaiyeucau, lydo, trangthai, ngaytao, ngaycapnhat
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'CHO_XU_LY', NOW(), NOW())
      RETURNING *`,
      [
        maRma,
        maDonHang,
        maND || null,
        tenKhachHang || "Khách hàng",
        sdt || null,
        email || null,
        maSP || null,
        tenSP || "Toàn bộ đơn hàng",
        loaiYeuCau,
        lyDo,
      ],
    );
    return res.rows[0];
  }

  static async getByUser(userId) {
    await this.ensureTable();
    const res = await pool.query(
      `SELECT * FROM yeucau_doitra
       WHERE mand = $1
       ORDER BY ngaytao DESC`,
      [String(userId)],
    );
    return res.rows;
  }

  static async getAll({
    page = 1,
    limit = 10,
    status = "",
    type = "",
    search = "",
  } = {}) {
    await this.ensureTable();
    const offset = (page - 1) * limit;
    const conditions = [];
    const params = [];

    if (
      status &&
      ["CHO_XU_LY", "DANG_XU_LY", "DA_DUYET", "HOAN_TAT", "TU_CHOI"].includes(
        status,
      )
    ) {
      params.push(status);
      conditions.push(`trangthai = $${params.length}`);
    }

    if (type && ["BAO_HANH", "DOI_MOI", "HOAN_TIEN"].includes(type)) {
      params.push(type);
      conditions.push(`loaiyeucau = $${params.length}`);
    }

    if (search && search.trim()) {
      params.push(`%${search.trim()}%`);
      const idx = params.length;
      conditions.push(
        `(marma ILIKE $${idx} OR madonhang ILIKE $${idx} OR COALESCE(tenkhachhang, '') ILIKE $${idx} OR COALESCE(sdt, '') ILIKE $${idx} OR COALESCE(tensp, '') ILIKE $${idx} OR lydo ILIKE $${idx})`,
      );
    }

    const whereClause =
      conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

    const dataQuery = `
      SELECT * FROM yeucau_doitra
      ${whereClause}
      ORDER BY
        CASE trangthai
          WHEN 'CHO_XU_LY' THEN 0
          WHEN 'DANG_XU_LY' THEN 1
          WHEN 'DA_DUYET' THEN 2
          ELSE 3
        END ASC,
        ngaytao DESC
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}
    `;

    const countQuery = `SELECT COUNT(*)::int AS total FROM yeucau_doitra ${whereClause}`;

    const summaryQuery = `
      SELECT
        COUNT(*)::int AS total_all,
        COUNT(*) FILTER (WHERE trangthai = 'CHO_XU_LY')::int AS total_pending,
        COUNT(*) FILTER (WHERE trangthai IN ('DANG_XU_LY', 'DA_DUYET'))::int AS total_processing,
        COUNT(*) FILTER (WHERE trangthai = 'HOAN_TAT')::int AS total_completed,
        COUNT(*) FILTER (WHERE trangthai = 'TU_CHOI')::int AS total_rejected
      FROM yeucau_doitra
    `;

    const [dataRes, countRes, sumRes] = await Promise.all([
      pool.query(dataQuery, [...params, limit, offset]),
      pool.query(countQuery, params),
      pool.query(summaryQuery),
    ]);

    const totalRecords = parseInt(countRes.rows[0]?.total || 0, 10);
    const s = sumRes.rows[0] || {};

    return {
      items: dataRes.rows,
      totalRecords,
      totalPages: Math.max(1, Math.ceil(totalRecords / limit)),
      summary: {
        totalAll: s.total_all || 0,
        totalPending: s.total_pending || 0,
        totalProcessing: s.total_processing || 0,
        totalCompleted: s.total_completed || 0,
        totalRejected: s.total_rejected || 0,
      },
    };
  }

  static async updateStatus({
    maRma,
    trangThai,
    phanHoiAdmin,
    nguoiXuLy,
    tenNguoiXuLy,
  }) {
    await this.ensureTable();
    const res = await pool.query(
      `UPDATE yeucau_doitra
       SET trangthai = $1,
           phanhoi_admin = $2,
           nguoixuly = $3,
           tennguoixuly = $4,
           ngaycapnhat = NOW()
       WHERE marma = $5
       RETURNING *`,
      [
        trangThai,
        phanHoiAdmin || null,
        nguoiXuLy || null,
        tenNguoiXuLy || "Quản trị viên",
        maRma,
      ],
    );
    return res.rows[0] || null;
  }
}

module.exports = RmaModel;
