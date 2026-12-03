const { pool } = require("../config/database");

let auditTableInitPromise = null;

/**
 * Bảng Nhật ký hoạt động hệ thống (Audit Log) — độc lập, không khóa ngoại cứng
 * để bảo toàn lịch sử kiểm toán ngay cả khi sản phẩm/voucher/tài khoản bị xóa.
 */
const AuditLogModel = {
  ensureTable: async () => {
    if (!auditTableInitPromise) {
      auditTableInitPromise = (async () => {
        await pool.query(`
          CREATE TABLE IF NOT EXISTS nhatky_hethong (
            id BIGSERIAL PRIMARY KEY,
            mand_thuchien VARCHAR(80),
            ten_thuchien VARCHAR(160) NOT NULL DEFAULT 'Hệ thống',
            vaitro VARCHAR(40) NOT NULL DEFAULT 'System',
            phanhe VARCHAR(40) NOT NULL DEFAULT 'HE_THONG',
            hanhdong VARCHAR(60) NOT NULL,
            doi_tuong VARCHAR(120),
            mota TEXT NOT NULL,
            ip_address VARCHAR(80),
            thoigian TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE INDEX IF NOT EXISTS idx_nhatky_thoigian ON nhatky_hethong (thoigian DESC);
          CREATE INDEX IF NOT EXISTS idx_nhatky_phanhe ON nhatky_hethong (phanhe);
        `);
      })().catch((err) => {
        auditTableInitPromise = null;
        console.error("⚠️ Không thể khởi tạo bảng nhatky_hethong:", err.message);
      });
    }
    return auditTableInitPromise;
  },

  /**
   * Ghi log chạy nền siêu an toàn — KHÔNG BAO GIỜ ném lỗi làm ảnh hưởng nghiệp vụ chính
   */
  logAction: async ({
    req = null,
    phanHe = "HE_THONG",
    hanhDong = "THAO_TAC",
    doiTuong = null,
    moTa = "",
    nguoiThucHien = null,
  }) => {
    try {
      await AuditLogModel.ensureTable();
      const user = req?.user || {};
      const mand = user.id || user.mand || null;
      const ten =
        nguoiThucHien ||
        user.hoten ||
        user.name ||
        user.username ||
        user.tendangnhap ||
        user.email ||
        (mand ? `User #${String(mand).slice(0, 8)}` : "Hệ thống");
      const vaitro = user.role || user.mavaitro || "System";
      const ip =
        req?.headers?.["x-forwarded-for"]?.split(",")[0]?.trim() ||
        req?.ip ||
        req?.socket?.remoteAddress ||
        null;

      await pool.query(
        `INSERT INTO nhatky_hethong
          (mand_thuchien, ten_thuchien, vaitro, phanhe, hanhdong, doi_tuong, mota, ip_address)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          mand ? String(mand).slice(0, 80) : null,
          String(ten).slice(0, 160),
          String(vaitro).slice(0, 40),
          String(phanHe).toUpperCase().slice(0, 40),
          String(hanhDong).toUpperCase().slice(0, 60),
          doiTuong ? String(doiTuong).slice(0, 120) : null,
          String(moTa || hanhDong).slice(0, 1000),
          ip ? String(ip).slice(0, 80) : null,
        ],
      );
    } catch (err) {
      console.warn("⚠️ AuditLogModel.logAction warning:", err.message);
    }
  },

  getLogs: async ({ page = 1, limit = 15, phanHe = "ALL", search = "" } = {}) => {
    await AuditLogModel.ensureTable();
    const safePage = Math.max(1, parseInt(page, 10) || 1);
    const safeLimit = Math.min(100, Math.max(5, parseInt(limit, 10) || 15));
    const offset = (safePage - 1) * safeLimit;

    const conditions = [];
    const params = [];

    if (phanHe && phanHe !== "ALL") {
      params.push(String(phanHe).toUpperCase());
      conditions.push(`phanhe = $${params.length}`);
    }

    if (search && search.trim() !== "") {
      params.push(`%${search.trim().toLowerCase()}%`);
      const idx = params.length;
      conditions.push(
        `(LOWER(ten_thuchien) LIKE $${idx} OR LOWER(hanhdong) LIKE $${idx} OR LOWER(COALESCE(doi_tuong, '')) LIKE $${idx} OR LOWER(mota) LIKE $${idx})`,
      );
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

    const countRes = await pool.query(
      `SELECT COUNT(*)::int AS total FROM nhatky_hethong ${whereClause}`,
      params,
    );
    const totalRecords = countRes.rows[0]?.total || 0;

    const dataParams = [...params, safeLimit, offset];
    const dataRes = await pool.query(
      `SELECT id, mand_thuchien, ten_thuchien, vaitro, phanhe, hanhdong, doi_tuong, mota, ip_address, thoigian
       FROM nhatky_hethong
       ${whereClause}
       ORDER BY thoigian DESC, id DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      dataParams,
    );

    return {
      logs: dataRes.rows,
      totalRecords,
      currentPage: safePage,
      totalPages: Math.max(1, Math.ceil(totalRecords / safeLimit)),
    };
  },

  cleanupOldLogs: async (retentionDays = 90) => {
    await AuditLogModel.ensureTable();
    const days = Math.max(7, Math.min(3650, parseInt(retentionDays, 10) || 90));
    const res = await pool.query(
      `DELETE FROM nhatky_hethong WHERE thoigian < NOW() - ($1::int * INTERVAL '1 day')`,
      [days],
    );
    return { deletedCount: res.rowCount || 0, retentionDays: days };
  },
};

module.exports = AuditLogModel;
