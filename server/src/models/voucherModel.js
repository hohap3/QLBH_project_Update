// models/voucherModel.js
const { poolPromise } = require("../config/database");

let tableEnsured = false;

async function ensureVoucherTable(pool) {
  if (tableEnsured) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS khuyenmai_voucher (
      mavoucher     VARCHAR(30) PRIMARY KEY,
      tenvoucher    VARCHAR(150) NOT NULL,
      loaigiam      VARCHAR(15) NOT NULL DEFAULT 'PERCENT' CHECK (loaigiam IN ('PERCENT', 'FIXED')),
      giatrigiam    NUMERIC(15, 2) NOT NULL CHECK (giatrigiam > 0),
      giamtoida     NUMERIC(15, 2) DEFAULT 0,
      dontoithieu   NUMERIC(15, 2) DEFAULT 0,
      soluongtoida  INTEGER NOT NULL DEFAULT 100 CHECK (soluongtoida > 0),
      dasudung      INTEGER NOT NULL DEFAULT 0 CHECK (dasudung >= 0),
      ngaybatdau    TIMESTAMP NOT NULL DEFAULT NOW(),
      ngayketthuc   TIMESTAMP NOT NULL,
      trangthai     BOOLEAN NOT NULL DEFAULT TRUE,
      ngaytao       TIMESTAMP NOT NULL DEFAULT NOW()
    );
  `);

  // Tạo sẵn 2 voucher mẫu nếu bảng mới trống để dễ test và demo ngay
  const cntRes = await pool.query(
    `SELECT COUNT(*)::int AS cnt FROM khuyenmai_voucher`,
  );
  if (Number(cntRes.rows[0]?.cnt || 0) === 0) {
    await pool.query(`
      INSERT INTO khuyenmai_voucher
        (mavoucher, tenvoucher, loaigiam, giatrigiam, giamtoida, dontoithieu, soluongtoida, dasudung, ngaybatdau, ngayketthuc, trangthai)
      VALUES
        ('HPWELCOME10', 'Giảm 10% chào mừng khách hàng mới (tối đa 500K)', 'PERCENT', 10, 500000, 2000000, 100, 0, NOW() - INTERVAL '1 day', NOW() + INTERVAL '90 days', TRUE),
        ('HPSTORE200K', 'Giảm trực tiếp 200.000đ cho đơn từ 5 triệu', 'FIXED', 200000, 200000, 5000000, 50, 0, NOW() - INTERVAL '1 day', NOW() + INTERVAL '90 days', TRUE)
      ON CONFLICT (mavoucher) DO NOTHING;
    `);
  }
  tableEnsured = true;
}

function normalizeRow(r) {
  if (!r) return null;
  return {
    mavoucher: r.mavoucher,
    tenvoucher: r.tenvoucher,
    loaigiam: r.loaigiam,
    giatrigiam: Number(r.giatrigiam || 0),
    giamtoida: Number(r.giamtoida || 0),
    dontoithieu: Number(r.dontoithieu || 0),
    soluongtoida: Number(r.soluongtoida || 0),
    dasudung: Number(r.dasudung || 0),
    ngaybatdau: r.ngaybatdau,
    ngayketthuc: r.ngayketthuc,
    trangthai: Boolean(r.trangthai),
    ngaytao: r.ngaytao,
  };
}

function evaluateVoucher(voucher, orderSubtotal) {
  const now = new Date();
  const subtotal = Math.max(0, Number(orderSubtotal || 0));

  if (!voucher) {
    return { valid: false, message: "Mã giảm giá không tồn tại!" };
  }
  if (!voucher.trangthai) {
    return { valid: false, message: "Mã giảm giá này hiện đang tạm ngưng!" };
  }
  if (new Date(voucher.ngaybatdau) > now) {
    return { valid: false, message: "Mã giảm giá chưa đến thời gian áp dụng!" };
  }
  if (new Date(voucher.ngayketthuc) < now) {
    return { valid: false, message: "Mã giảm giá đã hết hạn sử dụng!" };
  }
  if (voucher.dasudung >= voucher.soluongtoida) {
    return { valid: false, message: "Mã giảm giá đã hết lượt sử dụng!" };
  }
  if (subtotal < voucher.dontoithieu) {
    return {
      valid: false,
      message: `Mã ${voucher.mavoucher} chỉ áp dụng cho đơn từ ${voucher.dontoithieu.toLocaleString("vi-VN")}đ trở lên!`,
    };
  }

  let discount = 0;
  if (voucher.loaigiam === "PERCENT") {
    discount = Math.round((subtotal * voucher.giatrigiam) / 100);
    if (voucher.giamtoida > 0) {
      discount = Math.min(discount, voucher.giamtoida);
    }
  } else {
    discount = Math.round(voucher.giatrigiam);
  }
  discount = Math.min(discount, subtotal);

  return {
    valid: true,
    discount,
    voucher,
    message: `Áp dụng mã ${voucher.mavoucher} thành công (-${discount.toLocaleString("vi-VN")}đ)!`,
  };
}

const VoucherModel = {
  ensureTable: async () => {
    const pool = await poolPromise;
    await ensureVoucherTable(pool);
  },

  getAll: async () => {
    const pool = await poolPromise;
    await ensureVoucherTable(pool);
    const res = await pool.query(
      `SELECT * FROM khuyenmai_voucher ORDER BY ngaytao DESC`,
    );
    return res.rows.map(normalizeRow);
  },

  getPublicActive: async () => {
    const pool = await poolPromise;
    await ensureVoucherTable(pool);
    const res = await pool.query(`
      SELECT * FROM khuyenmai_voucher
      WHERE trangthai = TRUE
        AND ngaybatdau <= NOW()
        AND ngayketthuc >= NOW()
        AND dasudung < soluongtoida
      ORDER BY dontoithieu ASC, giatrigiam DESC
    `);
    return res.rows.map(normalizeRow);
  },

  validateCode: async (code, orderSubtotal) => {
    const pool = await poolPromise;
    await ensureVoucherTable(pool);
    const cleanCode = String(code || "").trim().toUpperCase();
    if (!cleanCode) {
      return { valid: false, message: "Vui lòng nhập mã giảm giá!" };
    }
    const res = await pool.query(
      `SELECT * FROM khuyenmai_voucher WHERE UPPER(mavoucher) = $1 LIMIT 1`,
      [cleanCode],
    );
    return evaluateVoucher(normalizeRow(res.rows[0]), orderSubtotal);
  },

  // Dùng bên trong Transaction của Checkout để khóa dòng (FOR UPDATE) chống vượt quá lượt sử dụng
  consumeVoucherInTx: async (client, code, orderSubtotal) => {
    const cleanCode = String(code || "").trim().toUpperCase();
    if (!cleanCode) return { applied: false, discount: 0, code: null };

    await ensureVoucherTable(client);
    const res = await client.query(
      `SELECT * FROM khuyenmai_voucher WHERE UPPER(mavoucher) = $1 FOR UPDATE`,
      [cleanCode],
    );
    const evalResult = evaluateVoucher(normalizeRow(res.rows[0]), orderSubtotal);
    if (!evalResult.valid) {
      throw new Error(evalResult.message);
    }

    await client.query(
      `UPDATE khuyenmai_voucher
       SET dasudung = dasudung + 1
       WHERE UPPER(mavoucher) = $1`,
      [cleanCode],
    );

    return {
      applied: true,
      discount: evalResult.discount,
      code: evalResult.voucher.mavoucher,
    };
  },

  create: async (payload) => {
    const pool = await poolPromise;
    await ensureVoucherTable(pool);
    const code = String(payload.MaVoucher || payload.mavoucher || "")
      .trim()
      .toUpperCase()
      .replace(/\s+/g, "");
    if (!code || code.length < 3 || code.length > 30) {
      throw new Error("Mã voucher phải từ 3 đến 30 ký tự (không có khoảng trắng)!");
    }

    const loaiGiam =
      String(payload.LoaiGiam || payload.loaigiam || "PERCENT").toUpperCase() ===
      "FIXED"
        ? "FIXED"
        : "PERCENT";
    const giaTriGiam = Number(payload.GiaTriGiam ?? payload.giatrigiam ?? 0);
    if (Number.isNaN(giaTriGiam) || giaTriGiam <= 0) {
      throw new Error("Giá trị giảm phải lớn hơn 0!");
    }
    if (loaiGiam === "PERCENT" && giaTriGiam > 90) {
      throw new Error("Mức giảm phần trăm không được vượt quá 90%!");
    }

    const giamToiDa = Math.max(
      0,
      Number(payload.GiamToiDa ?? payload.giamtoida ?? (loaiGiam === "FIXED" ? giaTriGiam : 0)),
    );
    const donToiThieu = Math.max(
      0,
      Number(payload.DonToiThieu ?? payload.dontoithieu ?? 0),
    );
    const soLuongToiDa = Math.max(
      1,
      parseInt(payload.SoLuongToiDa ?? payload.soluongtoida ?? 50, 10) || 50,
    );
    const ngayBatDau = payload.NgayBatDau || payload.ngaybatdau || new Date();
    const ngayKetThuc = payload.NgayKetThuc || payload.ngayketthuc;
    if (!ngayKetThuc || new Date(ngayKetThuc) <= new Date(ngayBatDau)) {
      throw new Error("Ngày kết thúc phải lớn hơn ngày bắt đầu!");
    }

    const res = await pool.query(
      `INSERT INTO khuyenmai_voucher
        (mavoucher, tenvoucher, loaigiam, giatrigiam, giamtoida, dontoithieu, soluongtoida, ngaybatdau, ngayketthuc, trangthai)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING *`,
      [
        code,
        String(payload.TenVoucher || payload.tenvoucher || code).trim(),
        loaiGiam,
        giaTriGiam,
        giamToiDa,
        donToiThieu,
        soLuongToiDa,
        new Date(ngayBatDau),
        new Date(ngayKetThuc),
        payload.TrangThai !== undefined ? Boolean(payload.TrangThai) : true,
      ],
    );
    return normalizeRow(res.rows[0]);
  },

  update: async (codeParam, payload) => {
    const pool = await poolPromise;
    await ensureVoucherTable(pool);
    const code = String(codeParam || "").trim().toUpperCase();

    const exist = await pool.query(
      `SELECT * FROM khuyenmai_voucher WHERE UPPER(mavoucher) = $1`,
      [code],
    );
    if (exist.rows.length === 0) {
      throw new Error("Không tìm thấy mã voucher!");
    }
    const cur = normalizeRow(exist.rows[0]);

    const loaiGiam =
      payload.LoaiGiam || payload.loaigiam
        ? String(payload.LoaiGiam || payload.loaigiam).toUpperCase() === "FIXED"
          ? "FIXED"
          : "PERCENT"
        : cur.loaigiam;
    const giaTriGiam =
      payload.GiaTriGiam !== undefined || payload.giatrigiam !== undefined
        ? Number(payload.GiaTriGiam ?? payload.giatrigiam)
        : cur.giatrigiam;
    const giamToiDa =
      payload.GiamToiDa !== undefined || payload.giamtoida !== undefined
        ? Math.max(0, Number(payload.GiamToiDa ?? payload.giamtoida))
        : cur.giamtoida;
    const donToiThieu =
      payload.DonToiThieu !== undefined || payload.dontoithieu !== undefined
        ? Math.max(0, Number(payload.DonToiThieu ?? payload.dontoithieu))
        : cur.dontoithieu;
    const soLuongToiDa =
      payload.SoLuongToiDa !== undefined || payload.soluongtoida !== undefined
        ? Math.max(1, parseInt(payload.SoLuongToiDa ?? payload.soluongtoida, 10))
        : cur.soluongtoida;
    const ngayBatDau =
      payload.NgayBatDau || payload.ngaybatdau || cur.ngaybatdau;
    const ngayKetThuc =
      payload.NgayKetThuc || payload.ngayketthuc || cur.ngayketthuc;
    const trangThai =
      payload.TrangThai !== undefined
        ? Boolean(payload.TrangThai)
        : payload.trangthai !== undefined
          ? Boolean(payload.trangthai)
          : cur.trangthai;
    const tenVoucher = String(
      payload.TenVoucher ?? payload.tenvoucher ?? cur.tenvoucher,
    ).trim();

    const res = await pool.query(
      `UPDATE khuyenmai_voucher
       SET tenvoucher = $1, loaigiam = $2, giatrigiam = $3, giamtoida = $4,
           dontoithieu = $5, soluongtoida = $6, ngaybatdau = $7, ngayketthuc = $8, trangthai = $9
       WHERE UPPER(mavoucher) = $10
       RETURNING *`,
      [
        tenVoucher,
        loaiGiam,
        giaTriGiam,
        giamToiDa,
        donToiThieu,
        soLuongToiDa,
        new Date(ngayBatDau),
        new Date(ngayKetThuc),
        trangThai,
        code,
      ],
    );
    return normalizeRow(res.rows[0]);
  },

  remove: async (codeParam) => {
    const pool = await poolPromise;
    await ensureVoucherTable(pool);
    const code = String(codeParam || "").trim().toUpperCase();
    const res = await pool.query(
      `DELETE FROM khuyenmai_voucher WHERE UPPER(mavoucher) = $1 RETURNING mavoucher`,
      [code],
    );
    return res.rowCount > 0;
  },
};

module.exports = VoucherModel;
