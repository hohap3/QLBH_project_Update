// server/src/controllers/rmaController.js
const RmaModel = require("../models/rmaModel");
const AuditLogModel = require("../models/auditLogModel");
const transporter = require("../config/mailer");

const TYPE_LABELS = {
  BAO_HANH: "Bảo hành chính hãng",
  DOI_MOI: "1 đổi 1 lỗi NSX",
  HOAN_TIEN: "Yêu cầu hoàn tiền",
};

const STATUS_LABELS = {
  CHO_XU_LY: "Chờ xử lý",
  DANG_XU_LY: "Đang kiểm tra / xử lý",
  DA_DUYET: "Đã duyệt yêu cầu",
  HOAN_TAT: "Hoàn tất",
  TU_CHOI: "Từ chối",
};

function sendRmaEmailNonBlocking({ to, subject, html }) {
  if (!to || !transporter) return;
  transporter.sendMail({ to, subject, html }).catch((err) => {
    console.warn("⚠️ Không thể gửi email thông báo RMA:", err.message);
  });
}

class RmaController {
  // [POST] /api/rma — Khách hàng gửi yêu cầu Đổi trả / Bảo hành
  static async createRequest(req, res) {
    try {
      const userId = req.user?.id || req.user?.mand;
      const { maDonHang, maSP, tenSP, loaiYeuCau, lyDo } = req.body || {};

      if (!maDonHang || !loaiYeuCau || !lyDo || String(lyDo).trim().length < 8) {
        return res.status(400).json({
          success: false,
          message:
            "Vui lòng chọn loại yêu cầu và mô tả rõ tình trạng sản phẩm (tối thiểu 8 ký tự)!",
        });
      }

      const cleanType = String(loaiYeuCau).trim().toUpperCase();
      if (!["BAO_HANH", "DOI_MOI", "HOAN_TIEN"].includes(cleanType)) {
        return res.status(400).json({
          success: false,
          message: "Loại yêu cầu không hợp lệ!",
        });
      }

      const order = await RmaModel.getOrderForRma(String(maDonHang).trim(), userId);
      if (!order) {
        return res.status(404).json({
          success: false,
          message: "Không tìm thấy đơn hàng tương ứng!",
        });
      }
      if (order.forbidden) {
        return res.status(403).json({
          success: false,
          message: "Bạn không có quyền gửi yêu cầu cho đơn hàng này!",
        });
      }

      const orderStatus = String(order.trangthai || "").trim();
      if (!["Đã giao", "Thành công"].includes(orderStatus)) {
        return res.status(400).json({
          success: false,
          message:
            "Chỉ có thể gửi yêu cầu Đổi trả / Bảo hành cho đơn hàng Đã giao hoặc Thành công!",
        });
      }

      // Kiểm tra thời hạn chính sách: 30 ngày cho 1 đổi 1 / Hoàn tiền, 365 ngày cho Bảo hành
      if (order.ngaydat) {
        const daysSinceOrder =
          (Date.now() - new Date(order.ngaydat).getTime()) / (1000 * 60 * 60 * 24);
        if (["DOI_MOI", "HOAN_TIEN"].includes(cleanType) && daysSinceOrder > 30) {
          return res.status(400).json({
            success: false,
            message:
              "Đơn hàng đã quá hạn 30 ngày đổi mới / hoàn tiền. Bạn vẫn có thể chọn hình thức Bảo hành chính hãng (12 tháng)!",
          });
        }
        if (cleanType === "BAO_HANH" && daysSinceOrder > 365) {
          return res.status(400).json({
            success: false,
            message: "Đơn hàng đã quá thời hạn bảo hành chính hãng 12 tháng!",
          });
        }
      }

      const dup = await RmaModel.findActiveDuplicate(
        String(maDonHang).trim(),
        maSP ? String(maSP).trim() : null,
      );
      if (dup) {
        return res.status(400).json({
          success: false,
          message: `Đơn hàng này đã có yêu cầu đang xử lý (${dup.marma}). Vui lòng chờ bộ phận CSKH phản hồi!`,
        });
      }

      const rejectedCount = await RmaModel.countRejected(
        String(maDonHang).trim(),
        maSP ? String(maSP).trim() : null,
      );
      if (rejectedCount >= 2) {
        return res.status(400).json({
          success: false,
          message:
            "Yêu cầu đổi trả / bảo hành cho sản phẩm này đã bị từ chối tối đa 2 lần. Vui lòng liên hệ Hotline CSKH 1800.6868 để được kiểm tra trực tiếp!",
        });
      }

      const created = await RmaModel.create({
        maDonHang: String(maDonHang).trim(),
        maND: userId ? String(userId) : null,
        tenKhachHang: order.tenkhachhang || req.user?.name || "Khách hàng",
        sdt: order.sdt || null,
        email: order.email || null,
        maSP: maSP ? String(maSP).trim() : null,
        tenSP: tenSP ? String(tenSP).trim() : "Toàn bộ đơn hàng",
        loaiYeuCau: cleanType,
        lyDo: String(lyDo).trim().slice(0, 1000),
      });

      void AuditLogModel.logAction({
        req,
        phanHe: "DOI_TRA",
        hanhDong: "TAO_YEU_CAU_RMA",
        doiTuong: created.marma,
        moTa: `Khách gửi yêu cầu ${TYPE_LABELS[cleanType]} cho đơn ${created.madonhang} (${created.tensp}).`,
      });

      if (created.email) {
        sendRmaEmailNonBlocking({
          to: created.email,
          subject: `[HP STORE] Đã tiếp nhận yêu cầu ${TYPE_LABELS[cleanType]} (#${created.marma})`,
          html: `
            <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 12px;">
              <h2 style="color: #2563eb; margin-top: 0;">HP STORE — Tiếp nhận yêu cầu Hậu mãi</h2>
              <p>Chào <b>${created.tenkhachhang}</b>,</p>
              <p>Hệ thống đã tiếp nhận yêu cầu <b>${TYPE_LABELS[cleanType]}</b> của bạn:</p>
              <ul>
                <li><b>Mã yêu cầu:</b> ${created.marma}</li>
                <li><b>Mã đơn hàng:</b> #${created.madonhang}</li>
                <li><b>Sản phẩm:</b> ${created.tensp}</li>
                <li><b>Nội dung:</b> ${created.lydo}</li>
              </ul>
              <p style="color: #475569;">Đội ngũ kỹ thuật & CSKH HP STORE sẽ kiểm tra và phản hồi qua Email / SĐT trong vòng 24 giờ làm việc.</p>
            </div>
          `,
        });
      }

      return res.status(201).json({
        success: true,
        message: `Đã gửi yêu cầu ${TYPE_LABELS[cleanType]} thành công (Mã: ${created.marma})!`,
        data: created,
      });
    } catch (error) {
      console.error("CREATE RMA ERROR:", error);
      return res.status(500).json({
        success: false,
        message: "Lỗi hệ thống khi gửi yêu cầu đổi trả / bảo hành!",
      });
    }
  }

  // [GET] /api/rma/my — Khách hàng xem danh sách yêu cầu của chính mình
  static async getMyRequests(req, res) {
    try {
      const userId = req.user?.id || req.user?.mand;
      if (!userId) {
        return res.status(401).json({ success: false, message: "Chưa đăng nhập!" });
      }
      const items = await RmaModel.getByUser(userId);
      return res.status(200).json({ success: true, data: items });
    } catch (error) {
      console.error("GET MY RMA ERROR:", error);
      return res.status(500).json({
        success: false,
        message: "Lỗi khi tải danh sách yêu cầu đổi trả / bảo hành!",
      });
    }
  }

  // [GET] /api/rma — Admin / Manager / Staff xem toàn bộ danh sách yêu cầu
  static async getAllRequests(req, res) {
    try {
      const page = parseInt(req.query.page, 10) || 1;
      const limit = parseInt(req.query.limit, 10) || 10;
      const status = String(req.query.status || "").trim().toUpperCase();
      const type = String(req.query.type || "").trim().toUpperCase();
      const search = String(req.query.search || "").trim();

      const result = await RmaModel.getAll({ page, limit, status, type, search });
      return res.status(200).json({
        success: true,
        data: result.items,
        summary: result.summary,
        pagination: {
          currentPage: page,
          limitPerPage: limit,
          totalItems: result.totalRecords,
          totalPages: result.totalPages,
        },
      });
    } catch (error) {
      console.error("GET ALL RMA ERROR:", error);
      return res.status(500).json({
        success: false,
        message: "Lỗi server khi tải danh sách đổi trả / bảo hành!",
      });
    }
  }

  // [PUT] /api/rma/:maRma/status — Admin / Manager duyệt, xử lý hoặc từ chối
  static async updateStatus(req, res) {
    try {
      const { maRma } = req.params;
      const { trangThai, phanHoiAdmin } = req.body || {};
      const cleanStatus = String(trangThai || "").trim().toUpperCase();

      if (
        !["CHO_XU_LY", "DANG_XU_LY", "DA_DUYET", "HOAN_TAT", "TU_CHOI"].includes(
          cleanStatus,
        )
      ) {
        return res.status(400).json({
          success: false,
          message: "Trạng thái cập nhật không hợp lệ!",
        });
      }

      if (cleanStatus === "TU_CHOI" && String(phanHoiAdmin || "").trim().length < 8) {
        return res.status(400).json({
          success: false,
          message:
            "Khi từ chối yêu cầu, quản trị viên bắt buộc phải nhập lý do rõ ràng (tối thiểu 8 ký tự) để thông báo cho khách hàng!",
        });
      }

      const updated = await RmaModel.updateStatus({
        maRma,
        trangThai: cleanStatus,
        phanHoiAdmin: (phanHoiAdmin || "").trim().slice(0, 1000),
        nguoiXuLy: req.user?.id || null,
        tenNguoiXuLy:
          req.user?.fullName || req.user?.name || req.user?.username || "Quản trị viên",
      });

      if (!updated) {
        return res.status(404).json({
          success: false,
          message: `Không tìm thấy yêu cầu mã ${maRma}!`,
        });
      }

      void AuditLogModel.logAction({
        req,
        phanHe: "DOI_TRA",
        hanhDong: `CAP_NHAT_RMA_${cleanStatus}`,
        doiTuong: updated.marma,
        moTa: `Cập nhật phiếu ${updated.marma} (Đơn #${updated.madonhang}) → ${STATUS_LABELS[cleanStatus]}. Ghi chú: ${updated.phanhoi_admin || "Không có"}.`,
      });

      if (updated.email) {
        sendRmaEmailNonBlocking({
          to: updated.email,
          subject: `[HP STORE] Cập nhật yêu cầu #${updated.marma}: ${STATUS_LABELS[cleanStatus]}`,
          html: `
            <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 12px;">
              <h2 style="color: #2563eb; margin-top: 0;">HP STORE — Cập nhật Đổi trả & Bảo hành</h2>
              <p>Chào <b>${updated.tenkhachhang}</b>,</p>
              <p>Yêu cầu <b>${TYPE_LABELS[updated.loaiyeucau] || updated.loaiyeucau}</b> (Mã: <b>${updated.marma}</b>, Đơn hàng: <b>#${updated.madonhang}</b>) vừa được cập nhật trạng thái:</p>
              <div style="background: #eff6ff; color: #1d4ed8; font-weight: bold; padding: 12px 16px; border-radius: 8px; margin: 14px 0;">
                Trạng thái mới: ${STATUS_LABELS[cleanStatus]}
              </div>
              ${updated.phanhoi_admin ? `<p><b>Phản hồi từ HP STORE:</b> ${updated.phanhoi_admin}</p>` : ""}
              <p style="color: #64748b; font-size: 13px;">Nếu cần hỗ trợ thêm, vui lòng gọi Hotline miễn phí 1800.6868.</p>
            </div>
          `,
        });
      }

      return res.status(200).json({
        success: true,
        message: `Đã cập nhật yêu cầu ${updated.marma} sang "${STATUS_LABELS[cleanStatus]}"!`,
        data: updated,
      });
    } catch (error) {
      console.error("UPDATE RMA STATUS ERROR:", error);
      return res.status(500).json({
        success: false,
        message: "Lỗi khi cập nhật trạng thái yêu cầu đổi trả / bảo hành!",
      });
    }
  }
}

module.exports = RmaController;
