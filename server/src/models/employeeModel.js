// src/models/employeeModel.js
const { poolPromise } = require("../config/database");
const crypto = require("crypto");

/**
 * Tự động ánh xạ mã vai trò (ADMIN / MANAGER / STAFF / CLIENT) khớp chính xác
 * với giá trị đang lưu trong bảng vaitro trên Database (kể cả viết hoa hay thường như Admin / Manager / Employee / Client)
 */
async function resolveDbRoleCode(pool, requestedRole) {
  const upper = String(requestedRole || "STAFF").trim().toUpperCase();
  const candidatesByRole = {
    ADMIN: ["ADMIN", "Admin"],
    MANAGER: ["MANAGER", "Manager"],
    STAFF: ["Employee", "STAFF", "Staff", "EMPLOYEE"],
    EMPLOYEE: ["Employee", "STAFF", "Staff", "EMPLOYEE"],
    CLIENT: ["Client", "CLIENT"],
  };
  const candidates = candidatesByRole[upper] || [requestedRole];

  try {
    const res = await pool.query("SELECT mavaitro FROM vaitro");
    const existing = (res.rows || []).map((r) => String(r.mavaitro));
    for (const cand of candidates) {
      const exact = existing.find((e) => e === cand);
      if (exact) return exact;
    }
    for (const cand of candidates) {
      const ci = existing.find((e) => e.toUpperCase() === cand.toUpperCase());
      if (ci) return ci;
    }

    // Nếu bảng vaitro chưa có vai trò này -> tự bổ sung an toàn để không bao giờ lỗi khóa ngoại
    const fallbackCode = candidates[0];
    const fallbackName =
      upper === "ADMIN"
        ? "Quản trị viên"
        : upper === "MANAGER"
          ? "Quản lý chi nhánh"
          : upper === "CLIENT"
            ? "Khách hàng"
            : "Nhân viên";
    await pool.query(
      `INSERT INTO vaitro (mavaitro, tenvaitro) VALUES ($1, $2) ON CONFLICT (mavaitro) DO NOTHING`,
      [fallbackCode, fallbackName],
    );
    return fallbackCode;
  } catch {
    return candidates[0];
  }
}

async function ensureBranchesExist(pool) {
  try {
    await pool.query(`
      INSERT INTO chinhanh (machinhanh, tenchinhanh, diachi, trangthai)
      VALUES
        ('CN_CHINH', 'Kho Tổng Trung Tâm', 'Trụ sở chính HP STORE', 'HOAT_DONG'),
        ('CN_1', 'Chi nhánh 1: TP. Hồ Chí Minh', 'Quận 1, TP. Hồ Chí Minh', 'HOAT_DONG'),
        ('CN_2', 'Chi nhánh 2: Hà Nội (Cầu Giấy)', 'Quận Cầu Giấy, Hà Nội', 'HOAT_DONG')
      ON CONFLICT (machinhanh) DO NOTHING
    `);
  } catch {
    // Bỏ qua nếu bảng chinhanh đã có đủ hoặc schema khác cột trangthai
  }
}

function buildEmployeeWhere({
  search = "",
  status = "",
  role = "",
  branch = "",
  userRole = "ADMIN",
  userBranch = null,
}) {
  // Chỉ hiển thị nhân sự nội bộ (Quản lý chi nhánh & Nhân viên), ẩn hoàn toàn ADMIN và tài khoản khách hàng (CLIENT/CUSTOMER/...)
  let where = " WHERE UPPER(COALESCE(u.mavaitro, '')) IN ('MANAGER', 'STAFF', 'EMPLOYEE')";
  const values = [];
  let idx = 1;

  if (userRole === "MANAGER" && userBranch) {
    where += ` AND UPPER(COALESCE(u.mavaitro, '')) IN ('STAFF', 'EMPLOYEE') AND u.machinhanh = $${idx}`;
    values.push(userBranch);
    idx++;
  }

  if (search) {
    where += ` AND (u.mand::text ILIKE $${idx} OR u.hoten ILIKE $${idx} OR u.sdt ILIKE $${idx} OR u.email ILIKE $${idx} OR u.tendangnhap ILIKE $${idx})`;
    values.push(`%${search}%`);
    idx++;
  }

  if (status !== "" && status !== "ALL") {
    const wantActive = status === "1" || status === "true" || status === "HOAT_DONG";
    where += ` AND (u.trangthai::text IN (${wantActive ? "'true', 't', '1', 'HOAT_DONG'" : "'false', 'f', '0', 'KHOA'"}))`;
  }

  const rUpper = String(role || "").toUpperCase();
  if (rUpper && rUpper !== "ALL") {
    if (rUpper === "STAFF" || rUpper === "EMPLOYEE") {
      where += ` AND UPPER(COALESCE(u.mavaitro, '')) IN ('STAFF', 'EMPLOYEE')`;
    } else {
      where += ` AND UPPER(COALESCE(u.mavaitro, '')) = $${idx}`;
      values.push(rUpper);
      idx++;
    }
  }

  const bUpper = String(branch || "").toUpperCase();
  if (bUpper && bUpper !== "ALL") {
    if (bUpper === "CN_CHINH") {
      where += ` AND (u.machinhanh IS NULL OR u.machinhanh = 'CN_CHINH')`;
    } else {
      where += ` AND u.machinhanh = $${idx}`;
      values.push(bUpper);
      idx++;
    }
  }

  return { where, values, nextIdx: idx };
}

class EmployeeModel {
  // 1. Lấy danh sách nhân viên có phân trang (Ưu tiên sắp xếp Admin -> Manager -> Staff lên đầu Trang 1)
  static async getAllEmployees(
    page = 1,
    limit = 10,
    search = "",
    status = "",
    userRole = "ADMIN",
    userBranch = null,
    role = "",
    branch = "",
  ) {
    try {
      const pool = await poolPromise;
      const offset = (page - 1) * limit;

      const { where, values, nextIdx } = buildEmployeeWhere({
        search,
        status,
        role,
        branch,
        userRole,
        userBranch,
      });

      const query = `
        SELECT 
          u.mand, u.tendangnhap, u.hoten, u.email, u.sdt, u.ngaytao, u.trangthai, u.mavaitro, u.machinhanh,
          COALESCE(c.tenchinhanh, 'Toàn hệ thống (Hội sở)') AS tenchinhanh
        FROM nguoidung u
        LEFT JOIN chinhanh c ON u.machinhanh = c.machinhanh
        ${where}
        ORDER BY
          CASE UPPER(COALESCE(u.mavaitro, ''))
            WHEN 'ADMIN' THEN 1
            WHEN 'MANAGER' THEN 2
            WHEN 'EMPLOYEE' THEN 3
            WHEN 'STAFF' THEN 3
            ELSE 4
          END ASC,
          u.ngaytao DESC
        LIMIT $${nextIdx} OFFSET $${nextIdx + 1}
      `;
      values.push(limit, offset);

      const result = await pool.query(query, values);
      return result.rows;
    } catch (error) {
      throw error;
    }
  }

  // 1b. Đếm tổng số lượng nhân viên thỏa mãn điều kiện lọc
  static async countEmployees(
    search = "",
    status = "",
    userRole = "ADMIN",
    userBranch = null,
    role = "",
    branch = "",
  ) {
    try {
      const pool = await poolPromise;
      const { where, values } = buildEmployeeWhere({
        search,
        status,
        role,
        branch,
        userRole,
        userBranch,
      });

      const query = `SELECT COUNT(*)::int AS total FROM nguoidung u ${where}`;
      const result = await pool.query(query, values);
      return parseInt(result.rows[0]?.total || 0, 10);
    } catch (error) {
      throw error;
    }
  }

  // 1c. Thống kê tổng quan 4 thẻ KPI trên toàn bộ danh sách (không chỉ 10 dòng của trang hiện tại)
  static async getEmployeeSummary(userRole = "ADMIN", userBranch = null) {
    try {
      const pool = await poolPromise;
      const { where, values } = buildEmployeeWhere({ userRole, userBranch });
      const query = `
        SELECT
          COUNT(*)::int AS total_all,
          COUNT(*) FILTER (WHERE u.trangthai::text IN ('true', 't', '1', 'HOAT_DONG'))::int AS total_active,
          COUNT(*) FILTER (WHERE u.trangthai::text IN ('false', 'f', '0', 'KHOA'))::int AS total_locked,
          COUNT(*) FILTER (WHERE UPPER(COALESCE(u.mavaitro, '')) = 'MANAGER')::int AS total_managers
        FROM nguoidung u
        ${where}
      `;
      const result = await pool.query(query, values);
      const r = result.rows[0] || {};
      return {
        totalAll: r.total_all || 0,
        totalActive: r.total_active || 0,
        totalLocked: r.total_locked || 0,
        totalManagers: r.total_managers || 0,
      };
    } catch (error) {
      return { totalAll: 0, totalActive: 0, totalLocked: 0, totalManagers: 0 };
    }
  }

  // 2. Lấy thông tin chi tiết một nhân viên theo Mã
  static async getEmployeeById(id) {
    try {
      const pool = await poolPromise;
      const query = `
        SELECT 
          u.mand, u.tendangnhap, u.hoten, u.email, u.sdt, u.ngaytao, u.trangthai, u.mavaitro, u.machinhanh,
          COALESCE(c.tenchinhanh, 'Toàn hệ thống (Hội sở)') AS tenchinhanh
        FROM nguoidung u
        LEFT JOIN chinhanh c ON u.machinhanh = c.machinhanh
        WHERE u.mand::text = $1
      `;
      const result = await pool.query(query, [id]);
      return result.rows[0];
    } catch (error) {
      throw error;
    }
  }

  // 3. Thêm mới một nhân sự kèm vai trò và chi nhánh làm việc
  static async createEmployee(employeeData) {
    try {
      const pool = await poolPromise;
      await ensureBranchesExist(pool);

      // Tự nhận diện kiểu cột mand (UUID hay VARCHAR(20)) & trangthai (BOOLEAN hay VARCHAR)
      let isUuidCol = false;
      let activeValue = true;
      try {
        const colInfo = await pool.query(
          `SELECT column_name, data_type
           FROM information_schema.columns
           WHERE table_name = 'nguoidung' AND column_name IN ('mand', 'trangthai')`,
        );
        for (const col of colInfo.rows || []) {
          if (col.column_name === "mand" && col.data_type === "uuid") {
            isUuidCol = true;
          }
          if (col.column_name === "trangthai" && col.data_type !== "boolean") {
            activeValue = "HOAT_DONG";
          }
        }
      } catch {}

      const mand = isUuidCol
        ? employeeData.MaND &&
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
            employeeData.MaND,
          )
          ? employeeData.MaND
          : crypto.randomUUID()
        : employeeData.MaND && String(employeeData.MaND).length <= 20
          ? String(employeeData.MaND)
          : `NV${crypto.randomBytes(4).toString("hex").toUpperCase()}`;

      const vaiTro = await resolveDbRoleCode(pool, employeeData.MaVaiTro || "STAFF");
      const chiNhanh =
        String(vaiTro).toUpperCase() === "ADMIN" ? null : employeeData.MaChiNhanh || null;

      const query = `
        INSERT INTO nguoidung (mand, tendangnhap, matkhauhash, hoten, email, sdt, mavaitro, machinhanh, trangthai)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      `;
      const values = [
        mand,
        employeeData.TenDangNhap,
        employeeData.MatKhauHash,
        employeeData.HoTen,
        employeeData.Email,
        employeeData.SDT,
        vaiTro,
        chiNhanh,
        activeValue,
      ];
      await pool.query(query, values);
      return {
        mand,
        TenDangNhap: employeeData.TenDangNhap,
        MaVaiTro: vaiTro,
        MaChiNhanh: chiNhanh,
      };
    } catch (error) {
      throw error;
    }
  }

  // 4. Cập nhật thông tin cơ bản của nhân viên
  static async updateEmployee(id, employeeData) {
    try {
      const pool = await poolPromise;
      await ensureBranchesExist(pool);
      const query = `
        UPDATE nguoidung 
        SET hoten = $1, email = $2, sdt = $3, machinhanh = COALESCE($4, machinhanh)
        WHERE mand::text = $5
      `;
      const values = [
        employeeData.HoTen,
        employeeData.Email,
        employeeData.SDT,
        employeeData.MaChiNhanh || null,
        id,
      ];
      const result = await pool.query(query, values);
      return result.rowCount > 0;
    } catch (error) {
      throw error;
    }
  }

  // 5. Cấp quyền Admin/Manager/Staff và phân bổ Chi nhánh (tương thích 100% FK bảng vaitro & chinhanh)
  static async updateRoleAndBranch(id, { newRole, newBranch }) {
    try {
      const pool = await poolPromise;
      await ensureBranchesExist(pool);

      const resolvedRole = await resolveDbRoleCode(pool, newRole);
      const targetBranch =
        String(newRole).toUpperCase() === "ADMIN" ? null : newBranch || null;

      const query = `
        UPDATE nguoidung 
        SET mavaitro = $1, machinhanh = $2
        WHERE mand::text = $3
      `;
      const result = await pool.query(query, [resolvedRole, targetBranch, id]);
      return result.rowCount > 0;
    } catch (error) {
      throw error;
    }
  }

  // 6. Thay đổi trạng thái Hoạt động / Khóa tài khoản (Tự tương thích BOOLEAN & VARCHAR)
  static async toggleStatus(id, status) {
    try {
      const pool = await poolPromise;
      const isActivating =
        status === true || status === "true" || status === "1" || status === "HOAT_DONG";

      let isBooleanCol = true;
      try {
        const colInfo = await pool.query(
          `SELECT data_type FROM information_schema.columns WHERE table_name = 'nguoidung' AND column_name = 'trangthai' LIMIT 1`,
        );
        if (colInfo.rows[0] && colInfo.rows[0].data_type !== "boolean") {
          isBooleanCol = false;
        }
      } catch {}

      const newStatus = isBooleanCol
        ? isActivating
        : isActivating
          ? "HOAT_DONG"
          : "KHOA";

      const query = `
        UPDATE nguoidung 
        SET trangthai = $1 
        WHERE mand::text = $2
      `;
      const result = await pool.query(query, [newStatus, id]);
      return result.rowCount > 0;
    } catch (error) {
      throw error;
    }
  }
}

module.exports = EmployeeModel;
