const { poolPromise } = require("../config/database");

const Order = {
  // 1. Lấy danh sách đơn hàng kèm theo phân trang bằng LIMIT và OFFSET
  getWithPagination: async (page = 1, limit = 10, trangThaiFilter = null) => {
    try {
      const pool = await poolPromise;
      const offset = (page - 1) * limit;

      // Khởi tạo các biến xây dựng câu lệnh SQL động
      let whereClause = "";
      const dataParams = [limit, offset];

      // Nếu có chọn trạng thái cụ thể (khác "Tất cả" / "Tất cả trạng thái")
      const cleanStatus =
        trangThaiFilter !== null && trangThaiFilter !== undefined
          ? String(trangThaiFilter).trim()
          : "";
      if (
        cleanStatus !== "" &&
        cleanStatus !== "Tất cả" &&
        cleanStatus !== "Tất cả trạng thái"
      ) {
        whereClause = "WHERE dh.trangthai = $3";
        dataParams.push(cleanStatus);
      }

      const dataQuery = `
        SELECT 
          dh.madonhang,
          COALESCE(kh.hoten, pgh.nguoinhan, nd.hoten) AS tenkhachhang,
          COALESCE(kh.email, nd.email) AS emailkhachhang,
          dh.ngaydat,
          dh.tongtien,
          dh.trangthai,
          dh.ghichu,
          dh.makho,
          dh.machinhanh,
          tt.phuongthuc AS phuongthucthanhtoan,
          tt.trangthai AS trangthaithanhtoan,
          tt.magiaodich AS magiaodich,
          (SELECT COUNT(*)::INT FROM chitiet_donhang ct WHERE ct.madonhang = dh.madonhang) AS soluongsanpham
        FROM donhang dh
        LEFT JOIN khachhang kh ON dh.makh = kh.makh
        LEFT JOIN nguoidung nd ON nd.mand = COALESCE(dh.manguoidung, kh.mand)
        LEFT JOIN LATERAL (
          SELECT nguoinhan, sdtnguoinhan, diachi
          FROM phieugiaohang
          WHERE madonhang = dh.madonhang
          LIMIT 1
        ) pgh ON true
        LEFT JOIN LATERAL (
          SELECT phuongthuc, trangthai, magiaodich
          FROM thanhtoan
          WHERE madonhang = dh.madonhang
          ORDER BY ngaythanhtoan DESC NULLS LAST
          LIMIT 1
        ) tt ON true
        ${whereClause}
        ORDER BY dh.ngaydat DESC
        LIMIT $1 OFFSET $2
      `;
      const dataResult = await pool.query(dataQuery, dataParams);

      // Đếm tổng số bản ghi
      let countQuery = "SELECT COUNT(*) FROM donhang dh";
      const countParams = [];

      if (whereClause) {
        countQuery += ` ${whereClause}`;
        countParams.push(trangThaiFilter);
        countQuery = countQuery.replace("$3", "$1");
      }

      const countResult = await pool.query(countQuery, countParams);
      const totalRecords = parseInt(countResult.rows[0].count, 10);

      return {
        orders: dataResult.rows,
        totalRecords: totalRecords,
        totalPages: Math.ceil(totalRecords / limit),
      };
    } catch (error) {
      throw error;
    }
  },

  // 2. Lấy chi tiết một đơn hàng bao gồm các mặt hàng đã mua
  getDetails: async (maDonHang) => {
    try {
      const pool = await poolPromise;
      const query = `
        SELECT 
          dh.madonhang,
          dh.makh,
          dh.makho,
          dh.machinhanh,
          COALESCE(dh.manguoidung, kh.mand) AS mand,
          dh.ngaydat,
          dh.trangthai,
          dh.tongtien,
          dh.ghichu,
          COALESCE(pgh.nguoinhan, kh.hoten, nd.hoten) AS hotenkhachhang,
          COALESCE(pgh.sdtnguoinhan, kh.sdt, nd.sdt) AS sdtkhachhang,
          COALESCE(kh.email, nd.email) AS emailkhachhang,
          COALESCE(pgh.diachi, kh.diachi) AS diachikhachhang,
          nd.tendangnhap AS tendangnhap,
          ct.masp, 
          sp.tensp,
          sp.hinhanh,
          ct.soluong, 
          ct.giaban, 
          ct.giamgia
        FROM donhang dh
        LEFT JOIN khachhang kh ON dh.makh = kh.makh
        LEFT JOIN nguoidung nd ON nd.mand = COALESCE(dh.manguoidung, kh.mand)
        LEFT JOIN LATERAL (
          SELECT nguoinhan, sdtnguoinhan, diachi
          FROM phieugiaohang
          WHERE madonhang = dh.madonhang
          LIMIT 1
        ) pgh ON true
        LEFT JOIN chitiet_donhang ct ON dh.madonhang = ct.madonhang
        LEFT JOIN sanpham sp ON ct.masp = sp.masp
        WHERE dh.madonhang = $1
      `;
      const result = await pool.query(query, [maDonHang]);
      return result.rows;
    } catch (error) {
      throw error;
    }
  },

  // 3. Cập nhật trạng thái đơn hàng (Dành cho Admin/Nhân viên duyệt đơn) kèm Tích điểm (Task 2) & Hoàn tồn kho (Task 3)
  updateStatus: async (maDonHang, trangThai) => {
    const pool = await poolPromise;
    const client = await pool.connect();
    try {
      await client.query("SET search_path TO qlbh, public");
      await client.query("BEGIN");

      // 1. Lấy thông tin đơn hàng hiện tại
      const orderRes = await client.query(
        `SELECT madonhang, makh, makho, trangthai, tongtien FROM donhang WHERE madonhang = $1 FOR UPDATE`,
        [maDonHang]
      );

      if (orderRes.rows.length === 0) {
        await client.query("ROLLBACK");
        return { rowCount: 0 };
      }

      const currentOrder = orderRes.rows[0];
      const oldStatus = currentOrder.trangthai;

      // 1b. Nếu chuyển sang 'Thành công': đồng bộ cột legacy sanpham.soluongton >= SUM(tonkho) + ct.soluong
      // để trigger cũ trên Neon (trừ sanpham.soluongton khi đơn Thành công) không vi phạm ck_sp_soluongton
      if (trangThai === "Thành công" && oldStatus !== "Thành công") {
        await client.query("SAVEPOINT sp_sync_legacy_stock");
        try {
          await client.query(
            `UPDATE sanpham sp
             SET soluongton = GREATEST(
               COALESCE(sp.soluongton, 0),
               ct.soluong,
               COALESCE((SELECT SUM(tk.soluongton) FROM tonkho tk WHERE tk.masp = sp.masp), 0) + ct.soluong
             )
             FROM (
               SELECT masp, SUM(soluong)::INT AS soluong
               FROM chitiet_donhang
               WHERE madonhang = $1
               GROUP BY masp
             ) ct
             WHERE sp.masp = ct.masp`,
            [maDonHang]
          );
          await client.query("RELEASE SAVEPOINT sp_sync_legacy_stock");
        } catch (syncErr) {
          await client.query("ROLLBACK TO SAVEPOINT sp_sync_legacy_stock");
          console.warn("⚠️ Bỏ qua sync legacy sanpham.soluongton:", syncErr.message);
        }
      }

      // 2. Cập nhật trạng thái mới
      await client.query(
        `UPDATE donhang SET trangthai = $1 WHERE madonhang = $2`,
        [trangThai, maDonHang]
      );

      // 3. TASK 2: TÍCH ĐIỂM KHI ĐƠN HÀNG 'Thành công' (1% giá trị, 1000đ = 1 điểm)
      // Dùng SAVEPOINT để lỗi phụ (nếu có) không làm rollback bước cập nhật trạng thái đơn hàng
      if (trangThai === "Thành công" && oldStatus !== "Thành công") {
        if (currentOrder.makh) {
          const tongTien = parseFloat(currentOrder.tongtien) || 0;
          const pointsEarned = Math.floor((tongTien * 0.01) / 1000);
          if (pointsEarned > 0) {
            await client.query("SAVEPOINT sp_points");
            try {
              await client.query(
                `UPDATE khachhang SET diemtichluy = COALESCE(diemtichluy, 0) + $1 WHERE makh = $2`,
                [pointsEarned, currentOrder.makh]
              );
              await client.query("RELEASE SAVEPOINT sp_points");
            } catch (ptErr) {
              await client.query("ROLLBACK TO SAVEPOINT sp_points");
              console.warn("⚠️ Bỏ qua lỗi cộng điểm tích lũy:", ptErr.message);
            }
          }
        }

        // Đồng bộ bảng thanhtoan (cho đơn COD khi hoàn thành)
        await client.query("SAVEPOINT sp_payment_sync");
        try {
          await client.query(
            `UPDATE thanhtoan SET trangthai = 'Đã thanh toán' WHERE madonhang = $1 AND LOWER(COALESCE(trangthai, '')) <> 'đã thanh toán'`,
            [maDonHang]
          );
          await client.query("RELEASE SAVEPOINT sp_payment_sync");
        } catch (payErr) {
          await client.query("ROLLBACK TO SAVEPOINT sp_payment_sync");
          console.warn("⚠️ Bỏ qua lỗi đồng bộ bảng thanhtoan:", payErr.message);
        }
      }

      // 4. TASK 3: HOÀN TỒN KHO KHI ĐƠN HÀNG 'Đã hủy'
      if (trangThai === "Đã hủy" && oldStatus !== "Đã hủy") {
        const makho = currentOrder.makho || "KHO_TONG";
        const itemsRes = await client.query(
          `SELECT masp, soluong FROM chitiet_donhang WHERE madonhang = $1`,
          [maDonHang]
        );

        for (const item of itemsRes.rows) {
          const soLuong = parseInt(item.soluong, 10) || 0;
          if (soLuong > 0) {
            const stockRes = await client.query(
              `SELECT soluongton FROM tonkho WHERE masp = $1 AND makho = $2 FOR UPDATE`,
              [item.masp, makho]
            );
            const tonTruoc = stockRes.rows.length > 0 ? parseFloat(stockRes.rows[0].soluongton) : 0;
            const tonSau = tonTruoc + soLuong;

            await client.query(
              `UPDATE tonkho SET soluongton = soluongton + $1, ngaycapnhat = NOW() WHERE masp = $2 AND makho = $3`,
              [soLuong, item.masp, makho]
            );

            const maGD = "GD_HUY_" + Date.now().toString().slice(-6) + Math.floor(Math.random() * 1000);
            await client.query(
              `INSERT INTO giaodichkho (magd, masp, makho, loaigd, soluong, tontruoc, tonsau, ngaygd)
               VALUES ($1, $2, $3, 1, $4, $5, $6, NOW())`,
              [maGD, item.masp, makho, soLuong, tonTruoc, tonSau]
            );
          }
        }
      }

      await client.query("COMMIT");
      return { rowCount: 1 };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  // 4. Tìm thông tin cơ bản phục vụ check quyền hủy đơn
  getOrderByCode: async (madonhang) => {
    try {
      const pool = await poolPromise;
      const query = `
        SELECT dh.madonhang, dh.makho, COALESCE(dh.manguoidung, kh.mand) AS mand, dh.trangthai, dh.ghichu
        FROM donhang dh
        LEFT JOIN khachhang kh ON dh.makh = kh.makh
        WHERE dh.madonhang = $1
      `;
      const result = await pool.query(query, [madonhang]);
      return result.rows[0];
    } catch (error) {
      throw error;
    }
  },

  // 5. Lấy danh sách sản phẩm phục vụ hoàn kho
  getOrderDetailsForCancel: async (madonhang) => {
    try {
      const pool = await poolPromise;
      const query = `SELECT masp, soluong FROM chitiet_donhang WHERE madonhang = $1`;
      const result = await pool.query(query, [madonhang]);
      return result.rows;
    } catch (error) {
      throw error;
    }
  },

  // 6. TRANSACTION: Hủy đơn + Hoàn kho đa chi nhánh (Phase 4 chuẩn bảng tonkho)
  processCancelAndRestoreStock: async (madonhang, productsList) => {
    const pool = await poolPromise;
    const client = await pool.connect();
    try {
      await client.query("SET search_path TO qlbh, public");
      await client.query("BEGIN");

      // Lấy thông tin kho xuất của đơn hàng
      const orderRes = await client.query(`SELECT makho FROM donhang WHERE madonhang = $1`, [madonhang]);
      const makho = (orderRes.rows.length > 0 && orderRes.rows[0].makho) ? orderRes.rows[0].makho : "KHO_TONG";

      const updateOrderQuery = `UPDATE donhang SET trangthai = 'Đã hủy' WHERE madonhang = $1`;
      await client.query(updateOrderQuery, [madonhang]);

      // Đồng bộ trạng thái hủy sang bảng thanhtoan
      await client.query("SAVEPOINT sp_cancel_payment");
      try {
        await client.query(
          `UPDATE thanhtoan SET trangthai = 'Đã hủy' WHERE madonhang = $1 AND LOWER(COALESCE(trangthai, '')) <> 'đã thanh toán'`,
          [madonhang]
        );
        await client.query("RELEASE SAVEPOINT sp_cancel_payment");
      } catch (payErr) {
        await client.query("ROLLBACK TO SAVEPOINT sp_cancel_payment");
      }

      if (productsList && productsList.length > 0) {
        for (const item of productsList) {
          const soLuong = parseInt(item.soluong, 10) || 0;
          if (soLuong > 0) {
            const stockRes = await client.query(
              `SELECT soluongton FROM tonkho WHERE masp = $1 AND makho = $2 FOR UPDATE`,
              [item.masp, makho]
            );
            const tonTruoc = stockRes.rows.length > 0 ? parseFloat(stockRes.rows[0].soluongton) : 0;
            const tonSau = tonTruoc + soLuong;

            await client.query(
              `UPDATE tonkho SET soluongton = soluongton + $1, ngaycapnhat = NOW() WHERE masp = $2 AND makho = $3`,
              [soLuong, item.masp, makho]
            );

            const maGD = "GD_HUY_" + Date.now().toString().slice(-6) + Math.floor(Math.random() * 1000);
            await client.query(
              `INSERT INTO giaodichkho (magd, masp, makho, loaigd, soluong, tontruoc, tonsau, ngaygd)
               VALUES ($1, $2, $3, 1, $4, $5, $6, NOW())`,
              [maGD, item.masp, makho, soLuong, tonTruoc, tonSau]
            );
          }
        }
      }

      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  // 7. Cập nhật trạng thái hàng loạt (HỦY hoặc DUYỆT)
  processBulkStatusUpdate: async (orderIds, actionType) => {
    const pool = await poolPromise;
    const client = await pool.connect();
    try {
      await client.query("SET search_path TO qlbh, public");
      await client.query("BEGIN");

      for (const id of orderIds) {
        if (actionType === "CANCEL") {
          // Lấy kho hàng của đơn
          const orderRes = await client.query(`SELECT makho FROM donhang WHERE madonhang = $1`, [id]);
          const makho = (orderRes.rows.length > 0 && orderRes.rows[0].makho) ? orderRes.rows[0].makho : "KHO_TONG";

          // Lấy chi tiết sản phẩm của từng đơn để hoàn kho
          const detailsQuery = `SELECT masp, soluong FROM chitiet_donhang WHERE madonhang = $1`;
          const detailsRes = await client.query(detailsQuery, [id]);

          for (const item of detailsRes.rows) {
            const soLuong = parseInt(item.soluong, 10) || 0;
            if (soLuong > 0) {
              const stockRes = await client.query(
                `SELECT soluongton FROM tonkho WHERE masp = $1 AND makho = $2 FOR UPDATE`,
                [item.masp, makho]
              );
              const tonTruoc = stockRes.rows.length > 0 ? parseFloat(stockRes.rows[0].soluongton) : 0;
              const tonSau = tonTruoc + soLuong;

              await client.query(
                `UPDATE tonkho SET soluongton = soluongton + $1, ngaycapnhat = NOW() WHERE masp = $2 AND makho = $3`,
                [soLuong, item.masp, makho]
              );

              const maGD = "GD_HUY_" + Date.now().toString().slice(-6) + Math.floor(Math.random() * 1000);
              await client.query(
                `INSERT INTO giaodichkho (magd, masp, makho, loaigd, soluong, tontruoc, tonsau, ngaygd)
                 VALUES ($1, $2, $3, 1, $4, $5, $6, NOW())`,
                [maGD, item.masp, makho, soLuong, tonTruoc, tonSau]
              );
            }
          }

          // Chuyển trạng thái đơn sang Đã hủy
          await client.query(
            `UPDATE donhang SET trangthai = 'Đã hủy' WHERE madonhang = $1`,
            [id]
          );
        } else if (actionType === "APPROVE") {
          const orderQuery = `SELECT trangthai, makh, tongtien FROM donhang WHERE madonhang = $1`;
          const orderRes = await client.query(orderQuery, [id]);

          if (orderRes.rows.length > 0) {
            const currentStatus = orderRes.rows[0].trangthai;
            let nextStatus = currentStatus;

            switch (currentStatus) {
              case "Chờ xác nhận":
              case "Chờ xử lý":
                nextStatus = "Đang xử lý";
                break;
              case "Đang xử lý":
                nextStatus = "Đang giao";
                break;
              case "Đang giao":
                nextStatus = "Đã giao";
                break;
              case "Đã giao":
                nextStatus = "Thành công";
                break;
            }

            if (nextStatus !== currentStatus) {
              if (nextStatus === "Thành công") {
                await client.query("SAVEPOINT sp_bulk_legacy_stock");
                try {
                  await client.query(
                    `UPDATE sanpham sp
                     SET soluongton = GREATEST(
                       COALESCE(sp.soluongton, 0),
                       ct.soluong,
                       COALESCE((SELECT SUM(tk.soluongton) FROM tonkho tk WHERE tk.masp = sp.masp), 0) + ct.soluong
                     )
                     FROM (
                       SELECT masp, SUM(soluong)::INT AS soluong
                       FROM chitiet_donhang
                       WHERE madonhang = $1
                       GROUP BY masp
                     ) ct
                     WHERE sp.masp = ct.masp`,
                    [id]
                  );
                  await client.query("RELEASE SAVEPOINT sp_bulk_legacy_stock");
                } catch (syncErr) {
                  await client.query("ROLLBACK TO SAVEPOINT sp_bulk_legacy_stock");
                }
              }

              await client.query(
                `UPDATE donhang SET trangthai = $1 WHERE madonhang = $2`,
                [nextStatus, id]
              );

              // Tích điểm nếu đạt 'Thành công'
              if (nextStatus === "Thành công" && orderRes.rows[0].makh) {
                const tongTien = parseFloat(orderRes.rows[0].tongtien) || 0;
                const pointsEarned = Math.floor((tongTien * 0.01) / 1000);
                if (pointsEarned > 0) {
                  await client.query(
                    `UPDATE khachhang SET diemtichluy = COALESCE(diemtichluy, 0) + $1 WHERE makh = $2`,
                    [pointsEarned, orderRes.rows[0].makh]
                  );
                }
              }
            }
          }
        }
      }

      await client.query("COMMIT");
      return true;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },
};

module.exports = Order;
