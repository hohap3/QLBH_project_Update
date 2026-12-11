const { pool } = require("../config/database");
const crypto = require("crypto");

let transferTableInitPromise = null;

class WarehouseModel {
  // Đảm bảo bảng yeucauchuyenkho tồn tại (chạy tự động 1 lần, không ảnh hưởng bảng cũ)
  static async ensureTransferTable() {
    if (!transferTableInitPromise) {
      transferTableInitPromise = (async () => {
        await pool.query(`
          CREATE TABLE IF NOT EXISTS yeucauchuyenkho (
            mayeucau      VARCHAR(24) PRIMARY KEY,
            masp          VARCHAR(20) NOT NULL REFERENCES sanpham(masp) ON UPDATE CASCADE,
            khonguon      VARCHAR(50) NOT NULL,
            khodich       VARCHAR(50) NOT NULL,
            soluong       INTEGER NOT NULL CHECK (soluong > 0),
            lydo          TEXT,
            trangthai     VARCHAR(20) NOT NULL DEFAULT 'CHO_DUYET'
                            CHECK (trangthai IN ('CHO_DUYET', 'DA_DUYET', 'TU_CHOI')),
            nguoitao      VARCHAR(64) REFERENCES nguoidung(mand) ON DELETE SET NULL,
            tennguoitao   VARCHAR(100),
            nguoiduyet    VARCHAR(64) REFERENCES nguoidung(mand) ON DELETE SET NULL,
            tennguoiduyet VARCHAR(100),
            ghichuduyet   TEXT,
            ngaytao       TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT NOW(),
            ngayduyet     TIMESTAMP WITHOUT TIME ZONE,
            CHECK (khonguon <> khodich)
          );
        `);
        await pool.query(`
          ALTER TABLE yeucauchuyenkho
            ALTER COLUMN nguoitao TYPE VARCHAR(64),
            ALTER COLUMN nguoiduyet TYPE VARCHAR(64);
        `).catch(() => {});
        await pool.query(`
          CREATE INDEX IF NOT EXISTS idx_yeucauchuyenkho_trangthai_ngaytao
            ON yeucauchuyenkho (trangthai, ngaytao DESC);
        `);
      })().catch((err) => {
        transferTableInitPromise = null;
        throw err;
      });
    }
    return transferTableInitPromise;
  }

  // Lấy tên người dùng từ bảng nguoidung theo mand
  static async getUserDisplayName(maND) {
    if (!maND) return null;
    try {
      const res = await pool.query(
        "SELECT hoten, tendangnhap FROM nguoidung WHERE mand = $1 LIMIT 1",
        [String(maND)],
      );
      if (res.rows.length > 0) {
        return res.rows[0].hoten || res.rows[0].tendangnhap || String(maND);
      }
      return String(maND);
    } catch {
      return String(maND);
    }
  }

  // Lấy tồn kho của 1 sản phẩm tại 1 kho cụ thể
  static async getStockByWarehouse(maSP, makho = "KHO_TONG") {
    const res = await pool.query(
      `SELECT soluongton, soluongtamgiu, soluongkha_dung
       FROM tonkho
       WHERE masp = $1 AND makho = $2
       LIMIT 1`,
      [maSP, makho],
    );
    if (res.rows.length === 0) {
      return { soluongton: 0, soluongtamgiu: 0, soluongkha_dung: 0 };
    }
    return {
      soluongton: Number(res.rows[0].soluongton) || 0,
      soluongtamgiu: Number(res.rows[0].soluongtamgiu) || 0,
      soluongkha_dung: Number(res.rows[0].soluongkha_dung) || 0,
    };
  }
  // 1. Lấy danh sách lịch sử giao dịch kho theo kho hàng (makho) có phân trang
  static async getAllTransactions(page = 1, limit = 10, loaiGD = null, makho = 'KHO_TONG') {
    try {
      const offset = (page - 1) * limit;
      let whereClause = "WHERE gdk.makho = $3";
      const params = [limit, offset, makho];

      if (loaiGD !== null && loaiGD !== undefined && loaiGD !== "") {
        whereClause += " AND gdk.loaigd = $4";
        params.push(parseInt(loaiGD, 10));
      }

      const dataQuery = `
        SELECT gdk.*,
               gdk.soluong::int AS soluong,
               gdk.tontruoc::int AS tontruoc,
               gdk.tonsau::int AS tonsau,
               sp.tensp, sp.donvitinh 
        FROM giaodichkho gdk
        JOIN sanpham sp ON gdk.masp = sp.masp
        ${whereClause}
        ORDER BY gdk.ngaygd DESC
        LIMIT $1 OFFSET $2
      `;
      const dataResult = await pool.query(dataQuery, params);

      let countQuery = "SELECT COUNT(*) FROM giaodichkho gdk";
      const countParams = [makho];

      if (loaiGD !== null && loaiGD !== undefined && loaiGD !== "") {
        countQuery += " WHERE gdk.makho = $1 AND gdk.loaigd = $2";
        countParams.push(parseInt(loaiGD, 10));
      } else {
        countQuery += " WHERE gdk.makho = $1";
      }

      const countResult = await pool.query(countQuery, countParams);
      const totalRecords = parseInt(countResult.rows[0].count, 10);

      return {
        transactions: dataResult.rows,
        totalRecords: totalRecords,
        totalPages: Math.ceil(totalRecords / limit),
      };
    } catch (error) {
      throw error;
    }
  }

  // 2. Lấy lịch sử giao dịch của riêng một sản phẩm cụ thể tại 1 kho
  static async getTransactionsByProduct(maSP, makho = 'KHO_TONG') {
    try {
      const query = `
        SELECT gdk.*,
               gdk.soluong::int AS soluong,
               gdk.tontruoc::int AS tontruoc,
               gdk.tonsau::int AS tonsau,
               sp.tensp 
        FROM giaodichkho gdk
        JOIN sanpham sp ON gdk.masp = sp.masp
        WHERE gdk.masp = $1 AND gdk.makho = $2
        ORDER BY gdk.ngaygd DESC
      `;
      const result = await pool.query(query, [maSP, makho]);
      return result.rows;
    } catch (error) {
      throw error;
    }
  }

  // 3. Xử lý tạo giao dịch kho với Transaction an toàn (Lock dòng để tránh Race Condition)
  static async createTransaction({ maGD, maSP, makho = 'KHO_TONG', loaiGD, soLuong }) {
    const client = await pool.connect();

    try {
      await client.query("BEGIN");

      // 1. Kiểm tra sản phẩm có tồn tại trong hệ thống hay không
      const spCheck = await client.query("SELECT masp, tensp FROM sanpham WHERE masp = $1", [maSP]);
      if (spCheck.rows.length === 0) {
        throw new Error(`Sản phẩm với mã '${maSP}' không tồn tại trong hệ thống!`);
      }

      // 2. Đảm bảo dòng tồn kho tồn tại trước khi khóa (tránh lỗi khi chi nhánh mới nhập hàng lần đầu)
      await client.query(
        `INSERT INTO tonkho (makho, masp, soluongton, soluongtamgiu)
         VALUES ($1, $2, 0, 0)
         ON CONFLICT (makho, masp) DO NOTHING`,
        [makho, maSP]
      );

      // 3. Khóa dòng tồn kho cụ thể của sản phẩm tại kho đang thao tác (FOR UPDATE)
      const productQuery = `SELECT soluongton FROM tonkho WHERE masp = $1 AND makho = $2 FOR UPDATE`;
      const productRes = await client.query(productQuery, [maSP, makho]);

      const tonTruoc = parseFloat(productRes.rows[0]?.soluongton) || 0;
      let tonSau = tonTruoc;
      const soLuongNum = parseFloat(soLuong);

      if (loaiGD === 1) { // Nhập kho
        tonSau = tonTruoc + soLuongNum;
      } else if (loaiGD === 2) { // Xuất kho
        if (tonTruoc < soLuongNum) {
          throw new Error(
            `Kho hàng '${makho}' không đủ số lượng xuất! (Hiện tồn: ${tonTruoc}, yêu cầu xuất: ${soLuongNum})`
          );
        }
        tonSau = tonTruoc - soLuongNum;
      } else {
        throw new Error("Loại giao dịch không hợp lệ (1: Nhập, 2: Xuất)!");
      }

      // 4. Ghi lại lịch sử giao dịch (Sổ cái - Ledger)
      const insertGDQuery = `
        INSERT INTO giaodichkho (magd, masp, makho, loaigd, soluong, tontruoc, tonsau, ngaygd)
        VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
      `;
      await client.query(insertGDQuery, [
        maGD, maSP, makho, loaiGD, soLuongNum, tonTruoc, tonSau
      ]);

      // 5. Cập nhật lại số lượng tồn kho mới vào bảng tonkho
      const updateStockQuery = `
        UPDATE tonkho 
        SET soluongton = $1, ngaycapnhat = NOW()
        WHERE masp = $2 AND makho = $3
      `;
      await client.query(updateStockQuery, [tonSau, maSP, makho]);

      await client.query("COMMIT");

      return {
        maGD, maSP, makho, loaiGD, soLuong: soLuongNum, tonTruoc, tonSau, ngayGD: new Date()
      };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  // Hàm nội bộ: Thực thi điều chuyển liên kho nguyên tử trong cùng 1 Transaction
  static async _executeStockTransferTx(client, { maSP, khoNguon, khoDich, soLuong }) {
    const soLuongInt = parseInt(soLuong, 10);
    if (isNaN(soLuongInt) || soLuongInt <= 0) {
      throw new Error("Số lượng điều chuyển phải là số nguyên lớn hơn 0!");
    }
    if (khoNguon === khoDich) {
      throw new Error("Kho nguồn và kho đích không được trùng nhau!");
    }

    // 1. Kiểm tra sản phẩm tồn tại
    const spCheck = await client.query(
      "SELECT masp, tensp FROM sanpham WHERE masp = $1",
      [maSP],
    );
    if (spCheck.rows.length === 0) {
      throw new Error(`Sản phẩm với mã '${maSP}' không tồn tại trong hệ thống!`);
    }

    // 2. Đảm bảo cả 2 dòng tồn kho (kho nguồn & kho đích) đều tồn tại
    await client.query(
      `INSERT INTO tonkho (makho, masp, soluongton, soluongtamgiu)
       VALUES ($1, $2, 0, 0), ($3, $2, 0, 0)
       ON CONFLICT (makho, masp) DO NOTHING`,
      [khoNguon, maSP, khoDich],
    );

    // 3. Khóa cả 2 dòng theo thứ tự makho tăng dần để chống Deadlock
    const lockedRows = await client.query(
      `SELECT makho, soluongton
       FROM tonkho
       WHERE masp = $1 AND makho IN ($2, $3)
       ORDER BY makho ASC
       FOR UPDATE`,
      [maSP, khoNguon, khoDich],
    );

    const stockMap = {};
    for (const r of lockedRows.rows) {
      stockMap[r.makho] = Math.trunc(Number(r.soluongton) || 0);
    }

    const tonTruocNguon = stockMap[khoNguon] ?? 0;
    const tonTruocDich = stockMap[khoDich] ?? 0;

    if (tonTruocNguon < soLuongInt) {
      throw new Error(
        `Kho nguồn '${khoNguon}' không đủ tồn kho để điều chuyển! (Hiện tồn: ${tonTruocNguon}, yêu cầu: ${soLuongInt})`,
      );
    }

    const tonSauNguon = tonTruocNguon - soLuongInt;
    const tonSauDich = tonTruocDich + soLuongInt;

    // 4. Cập nhật tồn kho ở Kho nguồn (-) và Kho đích (+)
    await client.query(
      `UPDATE tonkho SET soluongton = $1, ngaycapnhat = NOW() WHERE masp = $2 AND makho = $3`,
      [tonSauNguon, maSP, khoNguon],
    );
    await client.query(
      `UPDATE tonkho SET soluongton = $1, ngaycapnhat = NOW() WHERE masp = $2 AND makho = $3`,
      [tonSauDich, maSP, khoDich],
    );

    // 5. Ghi 2 dòng sổ cái vào giaodichkho (magd <= 20 ký tự, loaigd: 2=Xuất, 1=Nhập)
    const maGDXuat = `XK${crypto.randomBytes(9).toString("hex").toUpperCase()}`;
    const maGDNhap = `NK${crypto.randomBytes(9).toString("hex").toUpperCase()}`;

    await client.query(
      `INSERT INTO giaodichkho (magd, masp, makho, loaigd, soluong, tontruoc, tonsau, ngaygd)
       VALUES ($1, $2, $3, 2, $4, $5, $6, NOW())`,
      [maGDXuat, maSP, khoNguon, soLuongInt, tonTruocNguon, tonSauNguon],
    );

    await client.query(
      `INSERT INTO giaodichkho (magd, masp, makho, loaigd, soluong, tontruoc, tonsau, ngaygd)
       VALUES ($1, $2, $3, 1, $4, $5, $6, NOW())`,
      [maGDNhap, maSP, khoDich, soLuongInt, tonTruocDich, tonSauDich],
    );

    return {
      maGDXuat,
      maGDNhap,
      tonTruocNguon,
      tonSauNguon,
      tonTruocDich,
      tonSauDich,
    };
  }

  // 4. Lấy danh sách phiếu yêu cầu / điều chuyển liên kho (có phân trang + đếm Chờ duyệt)
  static async getTransferRequests({
    page = 1,
    limit = 10,
    status = "",
    search = "",
    onlyUserId = null,
  } = {}) {
    await this.ensureTransferTable();

    const offset = (page - 1) * limit;
    const conditions = [];
    const params = [];

    if (onlyUserId) {
      params.push(String(onlyUserId));
      conditions.push(`yc.nguoitao = $${params.length}`);
    }

    if (status && ["CHO_DUYET", "DA_DUYET", "TU_CHOI"].includes(status)) {
      params.push(status);
      conditions.push(`yc.trangthai = $${params.length}`);
    }

    if (search && search.trim()) {
      params.push(`%${search.trim()}%`);
      const idx = params.length;
      conditions.push(
        `(yc.mayeucau ILIKE $${idx} OR yc.masp ILIKE $${idx} OR sp.tensp ILIKE $${idx} OR COALESCE(yc.tennguoitao, '') ILIKE $${idx} OR COALESCE(yc.lydo, '') ILIKE $${idx})`,
      );
    }

    const whereClause =
      conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

    const dataQuery = `
      SELECT yc.*, sp.tensp, sp.donvitinh
      FROM yeucauchuyenkho yc
      JOIN sanpham sp ON yc.masp = sp.masp
      ${whereClause}
      ORDER BY
        CASE WHEN yc.trangthai = 'CHO_DUYET' THEN 0 ELSE 1 END ASC,
        yc.ngaytao DESC
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}
    `;

    const countQuery = `
      SELECT COUNT(*) AS total
      FROM yeucauchuyenkho yc
      JOIN sanpham sp ON yc.masp = sp.masp
      ${whereClause}
    `;

    const pendingParams = [];
    let pendingWhere = "WHERE trangthai = 'CHO_DUYET'";
    if (onlyUserId) {
      pendingParams.push(String(onlyUserId));
      pendingWhere += " AND nguoitao = $1";
    }
    const pendingQuery = `SELECT COUNT(*) AS pending FROM yeucauchuyenkho ${pendingWhere}`;

    const [dataRes, countRes, pendingRes] = await Promise.all([
      pool.query(dataQuery, [...params, limit, offset]),
      pool.query(countQuery, params),
      pool.query(pendingQuery, pendingParams),
    ]);

    const totalRecords = parseInt(countRes.rows[0]?.total || 0, 10);
    const pendingCount = parseInt(pendingRes.rows[0]?.pending || 0, 10);

    return {
      transfers: dataRes.rows,
      totalRecords,
      totalPages: Math.max(1, Math.ceil(totalRecords / limit)),
      pendingCount,
    };
  }

  // 5. Nhân viên / Quản lý lập yêu cầu chuyển kho (trạng thái CHO_DUYET)
  static async createTransferRequest({
    maYeuCau,
    maSP,
    khoNguon,
    khoDich,
    soLuong,
    lyDo,
    nguoiTao,
    tenNguoiTao,
  }) {
    await this.ensureTransferTable();

    const spCheck = await pool.query(
      "SELECT masp FROM sanpham WHERE masp = $1",
      [maSP],
    );
    if (spCheck.rows.length === 0) {
      throw new Error(`Sản phẩm với mã '${maSP}' không tồn tại trong hệ thống!`);
    }

    const result = await pool.query(
      `INSERT INTO yeucauchuyenkho (
        mayeucau, masp, khonguon, khodich, soluong, lydo, trangthai, nguoitao, tennguoitao, ngaytao
      )
      VALUES ($1, $2, $3, $4, $5, $6, 'CHO_DUYET', $7, $8, NOW())
      RETURNING *`,
      [
        maYeuCau,
        maSP,
        khoNguon,
        khoDich,
        parseInt(soLuong, 10),
        lyDo || null,
        nguoiTao || null,
        tenNguoiTao || null,
      ],
    );

    return result.rows[0];
  }

  // 6. Quản lý (ADMIN / MANAGER) điều chuyển liên kho trực tiếp (duyệt & chuyển ngay)
  static async directTransfer({
    maYeuCau,
    maSP,
    khoNguon,
    khoDich,
    soLuong,
    lyDo,
    nguoiTao,
    tenNguoiTao,
  }) {
    await this.ensureTransferTable();
    const client = await pool.connect();

    try {
      await client.query("BEGIN");

      const txDetail = await this._executeStockTransferTx(client, {
        maSP,
        khoNguon,
        khoDich,
        soLuong,
      });

      const insertRes = await client.query(
        `INSERT INTO yeucauchuyenkho (
          mayeucau, masp, khonguon, khodich, soluong, lydo,
          trangthai, nguoitao, tennguoitao, nguoiduyet, tennguoiduyet, ghichuduyet, ngaytao, ngayduyet
        )
        VALUES ($1, $2, $3, $4, $5, $6, 'DA_DUYET', $7, $8, $7, $8, $9, NOW(), NOW())
        RETURNING *`,
        [
          maYeuCau,
          maSP,
          khoNguon,
          khoDich,
          parseInt(soLuong, 10),
          lyDo || "Điều chuyển hàng liên kho trực tiếp",
          nguoiTao || null,
          tenNguoiTao || null,
          "Thực thi trực tiếp bởi Quản lý",
        ],
      );

      await client.query("COMMIT");
      return { request: insertRes.rows[0], stockChange: txDetail };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  // 7. Quản lý duyệt yêu cầu chuyển kho của nhân viên
  static async approveTransferRequest({
    maYeuCau,
    nguoiDuyet,
    tenNguoiDuyet,
    ghiChuDuyet,
  }) {
    await this.ensureTransferTable();
    const client = await pool.connect();

    try {
      await client.query("BEGIN");

      const reqRes = await client.query(
        "SELECT * FROM yeucauchuyenkho WHERE mayeucau = $1 FOR UPDATE",
        [maYeuCau],
      );
      if (reqRes.rows.length === 0) {
        throw new Error(`Không tìm thấy phiếu yêu cầu chuyển kho '${maYeuCau}'!`);
      }

      const transferReq = reqRes.rows[0];
      if (transferReq.trangthai !== "CHO_DUYET") {
        throw new Error(
          `Phiếu '${maYeuCau}' đã được xử lý trước đó (${transferReq.trangthai})!`,
        );
      }

      const txDetail = await this._executeStockTransferTx(client, {
        maSP: transferReq.masp,
        khoNguon: transferReq.khonguon,
        khoDich: transferReq.khodich,
        soLuong: transferReq.soluong,
      });

      const updated = await client.query(
        `UPDATE yeucauchuyenkho
         SET trangthai = 'DA_DUYET',
             nguoiduyet = $1,
             tennguoiduyet = $2,
             ghichuduyet = $3,
             ngayduyet = NOW()
         WHERE mayeucau = $4
         RETURNING *`,
        [
          nguoiDuyet || null,
          tenNguoiDuyet || null,
          ghiChuDuyet || "Đã duyệt và hoàn tất điều chuyển",
          maYeuCau,
        ],
      );

      await client.query("COMMIT");
      return { request: updated.rows[0], stockChange: txDetail };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  // 8. Quản lý từ chối yêu cầu chuyển kho
  static async rejectTransferRequest({
    maYeuCau,
    nguoiDuyet,
    tenNguoiDuyet,
    ghiChuDuyet,
  }) {
    await this.ensureTransferTable();
    const client = await pool.connect();

    try {
      await client.query("BEGIN");

      const reqRes = await client.query(
        "SELECT * FROM yeucauchuyenkho WHERE mayeucau = $1 FOR UPDATE",
        [maYeuCau],
      );
      if (reqRes.rows.length === 0) {
        throw new Error(`Không tìm thấy phiếu yêu cầu chuyển kho '${maYeuCau}'!`);
      }

      if (reqRes.rows[0].trangthai !== "CHO_DUYET") {
        throw new Error(
          `Phiếu '${maYeuCau}' đã được xử lý trước đó (${reqRes.rows[0].trangthai})!`,
        );
      }

      const updated = await client.query(
        `UPDATE yeucauchuyenkho
         SET trangthai = 'TU_CHOI',
             nguoiduyet = $1,
             tennguoiduyet = $2,
             ghichuduyet = $3,
             ngayduyet = NOW()
         WHERE mayeucau = $4
         RETURNING *`,
        [
          nguoiDuyet || null,
          tenNguoiDuyet || null,
          ghiChuDuyet || "Quản lý từ chối yêu cầu",
          maYeuCau,
        ],
      );

      await client.query("COMMIT");
      return updated.rows[0];
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  // 9. Phân bổ nhanh tồn kho từ Kho Tổng ra 3 chi nhánh (Kho Tổng 40% · TP.HCM 35% · Hà Nội 25%)
  // Đảm bảo tổng tồn kho không đổi và khớp 100% mã chi nhánh/kho với giao diện Header
  static async autoDistributeToBranches(forceRebalance = false) {
    const client = await pool.connect();
    try {
      await client.query("SET search_path TO qlbh, public");
      await client.query("BEGIN");

      // 1. Đảm bảo 3 chi nhánh và 3 kho khớp đúng tên & mã với giao diện Header
      await client.query(`
        INSERT INTO chinhanh (machinhanh, tenchinhanh, diachi, trangthai)
        VALUES
          ('CN_CHINH', 'Kho Tổng Trung Tâm', 'Trụ sở chính HP STORE', 'HOAT_DONG'),
          ('CN_1', 'Chi nhánh 1: TP. Hồ Chí Minh', 'Quận 1, TP. Hồ Chí Minh', 'HOAT_DONG'),
          ('CN_2', 'Chi nhánh 2: Hà Nội (Cầu Giấy)', 'Quận Cầu Giấy, Hà Nội', 'HOAT_DONG')
        ON CONFLICT (machinhanh) DO NOTHING
      `);

      await client.query(`
        INSERT INTO khohang (makho, machinhanh, tenkho, loaikho, trangthai)
        VALUES
          ('KHO_TONG', 'CN_CHINH', 'Kho Tổng Trung Tâm', 'TONG', 'HOAT_DONG'),
          ('KHO_CN1', 'CN_1', 'Kho Chi nhánh 1 - TP. Hồ Chí Minh', 'CHINHANH', 'HOAT_DONG'),
          ('KHO_CN2', 'CN_2', 'Kho Chi nhánh 2 - Hà Nội (Cầu Giấy)', 'CHINHANH', 'HOAT_DONG')
        ON CONFLICT (makho) DO NOTHING
      `);

      // 2. Lấy toàn bộ tồn kho hiện tại theo từng sản phẩm
      const stockRows = await client.query(`
        SELECT
          sp.masp,
          sp.tensp,
          COALESCE(SUM(CASE WHEN tk.makho = 'KHO_TONG' THEN tk.soluongton ELSE 0 END), 0)::INT AS kho_tong,
          COALESCE(SUM(CASE WHEN tk.makho = 'KHO_CN1' THEN tk.soluongton ELSE 0 END), 0)::INT AS kho_cn1,
          COALESCE(SUM(CASE WHEN tk.makho = 'KHO_CN2' THEN tk.soluongton ELSE 0 END), 0)::INT AS kho_cn2
        FROM sanpham sp
        LEFT JOIN tonkho tk ON sp.masp = tk.masp
        GROUP BY sp.masp, sp.tensp
        ORDER BY sp.masp ASC
      `);

      let distributedCount = 0;
      let skippedCount = 0;
      const totals = { KHO_TONG: 0, KHO_CN1: 0, KHO_CN2: 0 };

      for (const row of stockRows.rows) {
        const curTong = Math.max(0, parseInt(row.kho_tong, 10) || 0);
        const curCn1 = Math.max(0, parseInt(row.kho_cn1, 10) || 0);
        const curCn2 = Math.max(0, parseInt(row.kho_cn2, 10) || 0);
        const total = curTong + curCn1 + curCn2;

        // Chỉ chia các sản phẩm có hàng >= 2; nếu chưa bật forceRebalance thì bỏ qua SP đã có hàng ở chi nhánh
        if (total < 2 || (!forceRebalance && (curCn1 > 0 || curCn2 > 0))) {
          skippedCount += 1;
          totals.KHO_TONG += curTong;
          totals.KHO_CN1 += curCn1;
          totals.KHO_CN2 += curCn2;
          continue;
        }

        let newTong = 0;
        let newCn1 = 0;
        let newCn2 = 0;

        if (total === 2) {
          newTong = 1;
          newCn1 = 1;
          newCn2 = 0;
        } else {
          newCn1 = Math.max(1, Math.round(total * 0.35));
          newCn2 = Math.max(1, Math.round(total * 0.25));
          newTong = total - newCn1 - newCn2;
          if (newTong < 1) {
            newTong = 1;
            const rem = total - 1;
            newCn1 = Math.ceil(rem / 2);
            newCn2 = rem - newCn1;
          }
        }

        const targets = [
          { makho: "KHO_TONG", oldVal: curTong, newVal: newTong },
          { makho: "KHO_CN1", oldVal: curCn1, newVal: newCn1 },
          { makho: "KHO_CN2", oldVal: curCn2, newVal: newCn2 },
        ];

        for (const t of targets) {
          await client.query(
            `INSERT INTO tonkho (makho, masp, soluongton, soluongtamgiu, ngaycapnhat)
             VALUES ($1, $2, $3, 0, NOW())
             ON CONFLICT (makho, masp)
             DO UPDATE SET soluongton = EXCLUDED.soluongton, ngaycapnhat = NOW()`,
            [t.makho, row.masp, t.newVal],
          );

          const diff = t.newVal - t.oldVal;
          if (diff !== 0) {
            const loaiGD = diff > 0 ? 1 : 2;
            const maGD = `PB${crypto.randomBytes(8).toString("hex").toUpperCase()}`;
            await client.query(
              `INSERT INTO giaodichkho (magd, masp, makho, loaigd, soluong, tontruoc, tonsau, ngaygd)
               VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
              [maGD, row.masp, t.makho, loaiGD, Math.abs(diff), t.oldVal, t.newVal],
            );
          }
        }

        distributedCount += 1;
        totals.KHO_TONG += newTong;
        totals.KHO_CN1 += newCn1;
        totals.KHO_CN2 += newCn2;
      }

      await client.query("COMMIT");
      return {
        distributedCount,
        skippedCount,
        totalProducts: stockRows.rows.length,
        totals,
      };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  // 10. Cảnh báo Tồn kho thông minh & Dự báo hết hàng (Smart Inventory Alert)
  // Tính tốc độ bán thực tế N ngày gần nhất -> ước tính số ngày còn đủ bán + đề xuất nhập hàng / điều chuyển liên kho
  static async getSmartInventoryAlerts({ days = 30, makho = "ALL" } = {}) {
    const safeDays = Math.min(90, Math.max(7, parseInt(days, 10) || 30));
    const safeKho = ["KHO_TONG", "KHO_CN1", "KHO_CN2"].includes(makho)
      ? makho
      : "ALL";

    const query = `
      WITH stock_by_branch AS (
        SELECT
          sp.masp,
          sp.tensp,
          sp.giaban,
          sp.donvitinh,
          COALESCE(dm.tendanhmuc, sp.madanhmuc, 'Khác') AS tendanhmuc,
          COALESCE(SUM(CASE WHEN tk.makho = 'KHO_TONG' THEN tk.soluongton ELSE 0 END), 0)::int AS kho_tong,
          COALESCE(SUM(CASE WHEN tk.makho = 'KHO_CN1' THEN tk.soluongton ELSE 0 END), 0)::int AS kho_cn1,
          COALESCE(SUM(CASE WHEN tk.makho = 'KHO_CN2' THEN tk.soluongton ELSE 0 END), 0)::int AS kho_cn2,
          COALESCE(SUM(tk.soluongton), 0)::int AS tong_ton
        FROM sanpham sp
        LEFT JOIN danhmuc dm ON sp.madanhmuc = dm.madanhmuc
        LEFT JOIN tonkho tk ON sp.masp = tk.masp
        WHERE LOWER(COALESCE(sp.tensp, '')) NOT LIKE '%test%'
          AND COALESCE(sp.giaban, 0) >= 10000
        GROUP BY sp.masp, sp.tensp, sp.giaban, sp.donvitinh, dm.tendanhmuc, sp.madanhmuc
      ),
      sales_period AS (
        SELECT
          ct.masp,
          COALESCE(SUM(ct.soluong), 0)::int AS sold_all,
          COALESCE(SUM(CASE WHEN COALESCE(dh.makho, 'KHO_TONG') = 'KHO_TONG' THEN ct.soluong ELSE 0 END), 0)::int AS sold_tong,
          COALESCE(SUM(CASE WHEN dh.makho = 'KHO_CN1' THEN ct.soluong ELSE 0 END), 0)::int AS sold_cn1,
          COALESCE(SUM(CASE WHEN dh.makho = 'KHO_CN2' THEN ct.soluong ELSE 0 END), 0)::int AS sold_cn2
        FROM chitiet_donhang ct
        JOIN donhang dh ON ct.madonhang = dh.madonhang
        WHERE dh.ngaydat >= NOW() - ($1::text || ' days')::interval
          AND COALESCE(dh.trangthai, '') NOT IN ('Đã hủy', 'Hủy')
        GROUP BY ct.masp
      )
      SELECT
        sb.*,
        COALESCE(sp.sold_all, 0)::int AS sold_all,
        COALESCE(sp.sold_tong, 0)::int AS sold_tong,
        COALESCE(sp.sold_cn1, 0)::int AS sold_cn1,
        COALESCE(sp.sold_cn2, 0)::int AS sold_cn2
      FROM stock_by_branch sb
      LEFT JOIN sales_period sp ON sb.masp = sp.masp
      ORDER BY sb.tong_ton ASC, sb.tensp ASC
    `;

    const res = await pool.query(query, [safeDays]);
    const rows = res.rows || [];

    const branchStockKey = {
      KHO_TONG: "kho_tong",
      KHO_CN1: "kho_cn1",
      KHO_CN2: "kho_cn2",
    };
    const branchSoldKey = {
      KHO_TONG: "sold_tong",
      KHO_CN1: "sold_cn1",
      KHO_CN2: "sold_cn2",
    };

    const items = rows.map((r) => {
      const stockMap = {
        KHO_TONG: Math.max(0, Number(r.kho_tong || 0)),
        KHO_CN1: Math.max(0, Number(r.kho_cn1 || 0)),
        KHO_CN2: Math.max(0, Number(r.kho_cn2 || 0)),
      };
      const currentStock =
        safeKho === "ALL"
          ? Math.max(0, Number(r.tong_ton || 0))
          : stockMap[safeKho];

      const rawBranchSold =
        safeKho === "ALL"
          ? Number(r.sold_all || 0)
          : Number(r[branchSoldKey[safeKho]] || 0);
      // Nếu chi nhánh chưa có đơn riêng nhưng toàn hệ thống đang bán chạy -> ước lượng theo tỷ lệ 1/3 tốc độ hệ thống
      const effectiveSold =
        rawBranchSold > 0
          ? rawBranchSold
          : safeKho !== "ALL" && Number(r.sold_all || 0) > 0
            ? Number(r.sold_all || 0) / 3
            : 0;

      const dailyVelocity = Math.round((effectiveSold / safeDays) * 100) / 100;
      let daysRemaining = null;
      if (currentStock <= 0) {
        daysRemaining = 0;
      } else if (dailyVelocity > 0) {
        daysRemaining = Math.round((currentStock / dailyVelocity) * 10) / 10;
      }

      let severity = "SAFE";
      if (
        currentStock <= 0 ||
        (daysRemaining !== null && daysRemaining <= 7) ||
        currentStock <= 3
      ) {
        severity = "CRITICAL";
      } else if (
        (daysRemaining !== null && daysRemaining <= 14) ||
        currentStock <= 8
      ) {
        severity = "WARNING";
      }

      const target30Days = Math.max(
        safeKho === "ALL" ? 15 : 8,
        Math.ceil(dailyVelocity * 30),
      );
      const recommendedRestock =
        severity === "SAFE" ? 0 : Math.max(0, target30Days - currentStock);

      // Gợi ý điều chuyển liên kho nếu kho hiện tại thiếu nhưng kho khác đang dư
      let transferSuggestion = null;
      if (severity !== "SAFE") {
        const targetKho =
          safeKho !== "ALL"
            ? safeKho
            : Object.entries(stockMap).sort((a, b) => a[1] - b[1])[0][0];
        const donorCandidates = Object.entries(stockMap)
          .filter(([k, qty]) => k !== targetKho && qty >= 6)
          .sort((a, b) => b[1] - a[1]);

        if (donorCandidates.length > 0 && stockMap[targetKho] < donorCandidates[0][1] - 4) {
          const [donorKho, donorQty] = donorCandidates[0];
          const movable = Math.max(
            1,
            Math.min(
              recommendedRestock || 5,
              Math.floor((donorQty - 4) / 2),
            ),
          );
          if (movable >= 1) {
            transferSuggestion = {
              fromWarehouse: donorKho,
              toWarehouse: targetKho,
              qty: movable,
            };
          }
        }
      }

      return {
        masp: r.masp,
        tensp: r.tensp,
        tendanhmuc: r.tendanhmuc,
        giaban: Number(r.giaban || 0),
        donvitinh: r.donvitinh || "Cái",
        currentStock,
        stockByBranch: stockMap,
        soldInPeriod: Math.round(effectiveSold * 10) / 10,
        soldSystemTotal: Number(r.sold_all || 0),
        dailyVelocity,
        daysRemaining,
        severity,
        recommendedRestock,
        transferSuggestion,
      };
    });

    const severityRank = { CRITICAL: 0, WARNING: 1, SAFE: 2 };
    items.sort((a, b) => {
      if (severityRank[a.severity] !== severityRank[b.severity]) {
        return severityRank[a.severity] - severityRank[b.severity];
      }
      const dA = a.daysRemaining === null ? 9999 : a.daysRemaining;
      const dB = b.daysRemaining === null ? 9999 : b.daysRemaining;
      if (dA !== dB) return dA - dB;
      return a.currentStock - b.currentStock;
    });

    const summary = {
      totalProducts: items.length,
      criticalCount: items.filter((i) => i.severity === "CRITICAL").length,
      warningCount: items.filter((i) => i.severity === "WARNING").length,
      safeCount: items.filter((i) => i.severity === "SAFE").length,
      outOfStockCount: items.filter((i) => i.currentStock <= 0).length,
      totalRecommendedRestock: items.reduce((s, i) => s + i.recommendedRestock, 0),
    };

    return {
      days: safeDays,
      makho: safeKho,
      summary,
      items,
    };
  }
}

module.exports = WarehouseModel;
