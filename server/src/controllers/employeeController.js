// src/controllers/employeeController.js
const EmployeeModel = require("../models/employeeModel");
const AuditLogModel = require("../models/auditLogModel");
const bcrypt = require("bcrypt");
const crypto = require("crypto");

class EmployeeController {
  // [GET] /api/employees?page=1&limit=10
  async getAll(req, res) {
    try {
      const page = parseInt(req.query.page, 10) || 1;
      const limit = parseInt(req.query.limit, 10) || 10;
      const search = req.query.search || "";
      const status = req.query.status !== undefined ? req.query.status : "";
      const role = req.query.role || "";
      const branch = req.query.branch || "";

      // Xác định quyền hạn của người gọi API
      const userRole = (req.user?.role || "ADMIN").toUpperCase();
      const userBranch = req.user?.machinhanh || null;

      // Truyền bộ lọc vào cả hàm lấy dữ liệu, đếm tổng số lượng và tổng quan 4 KPI
      const [employees, totalItems, summary] = await Promise.all([
        EmployeeModel.getAllEmployees(page, limit, search, status, userRole, userBranch, role, branch),
        EmployeeModel.countEmployees(search, status, userRole, userBranch, role, branch),
        EmployeeModel.getEmployeeSummary(userRole, userBranch),
      ]);

      const totalPages = Math.max(1, Math.ceil(totalItems / limit));

      return res.status(200).json({
        success: true,
        data: employees,
        summary,
        pagination: {
          totalItems,
          totalPages,
          currentPage: page,
          limit,
        },
      });
    } catch (error) {
      return res.status(500).json({
        success: false,
        message: "Lỗi lấy danh sách nhân viên.",
        error: error.message,
      });
    }
  }

  // [GET] /api/employees/:id
  async getById(req, res) {
    try {
      const employee = await EmployeeModel.getEmployeeById(req.params.id);
      if (!employee) {
        return res.status(404).json({
          success: false,
          message:
            "Không tìm thấy nhân viên hoặc tài khoản không tồn tại.",
        });
      }
      return res.status(200).json({ success: true, data: employee });
    } catch (error) {
      return res.status(500).json({
        success: false,
        message: "Lỗi lấy thông tin chi tiết nhân viên.",
        error: error.message,
      });
    }
  }

  // [POST] /api/employees
  async create(req, res) {
    try {
      const { TenDangNhap, MatKhau, HoTen, Email, SDT, MaVaiTro, MaChiNhanh } = req.body;

      if (!TenDangNhap || !MatKhau) {
        return res.status(400).json({
          success: false,
          message: "Tên đăng nhập và mật khẩu không được để trống.",
        });
      }

      const MaND = `NV${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
      const salt = await bcrypt.genSalt(10);
      const MatKhauHash = await bcrypt.hash(MatKhau, salt);

      const newEmployee = await EmployeeModel.createEmployee({
        MaND,
        TenDangNhap: String(TenDangNhap).trim(),
        MatKhauHash,
        HoTen: HoTen ? String(HoTen).trim() : "",
        Email: Email ? String(Email).trim() : "",
        SDT: SDT ? String(SDT).trim() : "",
        MaVaiTro: MaVaiTro || "STAFF",
        MaChiNhanh: MaChiNhanh || null,
      });

      void AuditLogModel.logAction({
        req,
        phanHe: "NHAN_VIEN",
        hanhDong: "THEM_NHAN_VIEN",
        doiTuong: newEmployee.mand,
        moTa: `Tạo mới tài khoản nhân viên "${newEmployee.TenDangNhap}" (${HoTen || ""}) — Vai trò: ${newEmployee.MaVaiTro}, Chi nhánh: ${newEmployee.MaChiNhanh || "Hội sở"}.`,
      });

      return res.status(201).json({
        success: true,
        message: "Thêm mới tài khoản nhân viên thành công!",
        data: newEmployee,
      });
    } catch (error) {
      console.error("CREATE EMPLOYEE ERROR:", error);
      if (error.code === "23505") {
        return res.status(400).json({
          success: false,
          message:
            "Tên đăng nhập, Email hoặc Số điện thoại này đã tồn tại trên hệ thống.",
        });
      }
      return res.status(500).json({
        success: false,
        message: "Lỗi máy chủ khi tạo tài khoản nhân viên.",
        error: error.message,
      });
    }
  }

  // [PUT] /api/employees/:id
  async update(req, res) {
    try {
      const { HoTen, Email, SDT, MaChiNhanh } = req.body;

      const employee = await EmployeeModel.getEmployeeById(req.params.id);
      if (!employee) {
        return res.status(404).json({
          success: false,
          message: "Không tìm thấy tài khoản nhân viên cần chỉnh sửa.",
        });
      }

      await EmployeeModel.updateEmployee(req.params.id, { HoTen, Email, SDT, MaChiNhanh });
      return res.status(200).json({
        success: true,
        message: "Cập nhật thông tin nhân viên thành công.",
      });
    } catch (error) {
      if (error.code === "23505") {
        return res.status(400).json({
          success: false,
          message:
            "Email hoặc Số điện thoại cập nhật bị trùng với tài khoản khác.",
        });
      }
      return res.status(500).json({
        success: false,
        message: "Lỗi khi cập nhật thông tin nhân viên.",
        error: error.message,
      });
    }
  }

  // [PUT] /api/employees/:id/role - Ủy quyền Admin hoặc gán Quản lý Chi nhánh
  async updateRole(req, res) {
    try {
      const targetId = req.params.id;
      const { newRole, newBranch } = req.body;

      if (!newRole) {
        return res.status(400).json({
          success: false,
          message: "Vui lòng chỉ định vai trò mới (ADMIN, MANAGER, STAFF).",
        });
      }

      const roleUpper = String(newRole).toUpperCase();
      if (!["ADMIN", "MANAGER", "STAFF"].includes(roleUpper)) {
        return res.status(400).json({
          success: false,
          message: "Vai trò không hợp lệ. Chỉ chấp nhận: ADMIN, MANAGER, STAFF.",
        });
      }

      // Nếu là Quản lý hoặc Nhân viên chi nhánh, bắt buộc phải chọn chi nhánh
      if (roleUpper === "MANAGER" && !newBranch) {
        return res.status(400).json({
          success: false,
          message: "Quản lý Chi nhánh bắt buộc phải được gán vào một Chi nhánh cụ thể!",
        });
      }

      // Chặn Admin tự tước quyền của chính mình
      const currentUserId = req.user?.id || req.user?.mand || req.user?.maND;
      if (currentUserId === targetId && roleUpper !== "ADMIN") {
        return res.status(400).json({
          success: false,
          message: "Bạn không thể tự hạ quyền Admin của chính mình!",
        });
      }

      const employee = await EmployeeModel.getEmployeeById(targetId);
      if (!employee) {
        return res.status(404).json({
          success: false,
          message: "Không tìm thấy người dùng cần phân quyền.",
        });
      }

      if (
        String(employee.mavaitro || "").toUpperCase() === "ADMIN" &&
        roleUpper !== "ADMIN"
      ) {
        return res.status(403).json({
          success: false,
          message:
            "Không thể hạ quyền tài khoản Quản trị viên (Admin) để bảo vệ quyền truy cập hệ thống!",
        });
      }

      await EmployeeModel.updateRoleAndBranch(targetId, {
        newRole: roleUpper,
        newBranch: newBranch || null,
      });

      void AuditLogModel.logAction({
        req,
        phanHe: "HE_THONG",
        hanhDong: "PHAN_QUYEN",
        doiTuong: employee.tendangnhap || targetId,
        moTa: `Cập nhật vai trò của ${employee.hoten || employee.tendangnhap} sang ${roleUpper}${newBranch ? ` (${newBranch})` : ""}.`,
      });

      return res.status(200).json({
        success: true,
        message: `Phân quyền thành công! Tài khoản ${employee.tendangnhap} đã được cập nhật vai trò ${roleUpper}.`,
      });
    } catch (error) {
      console.error("Lỗi phân quyền nhân sự:", error);
      return res.status(500).json({
        success: false,
        message: error.message
          ? `Lỗi cập nhật quyền hạn: ${error.message}`
          : "Lỗi hệ thống khi cập nhật quyền hạn.",
        error: error.message,
      });
    }
  }

  // [PATCH] /api/employees/:id/toggle-status
  async toggleStatus(req, res) {
    try {
      const { TrangThai } = req.body;

      if (TrangThai === undefined || typeof TrangThai !== "boolean") {
        return res.status(400).json({
          success: false,
          message:
            "Trạng thái truyền lên không hợp lệ (phải là true hoặc false).",
        });
      }

      const employee = await EmployeeModel.getEmployeeById(req.params.id);
      if (!employee) {
        return res.status(404).json({
          success: false,
          message: "Không tìm thấy tài khoản nhân viên cần đổi trạng thái.",
        });
      }

      const currentUserId = req.user?.id || req.user?.mand || req.user?.maND;
      if (
        String(employee.mavaitro || "").toUpperCase() === "ADMIN" ||
        String(currentUserId || "") === String(req.params.id || "")
      ) {
        return res.status(403).json({
          success: false,
          message:
            "Không thể khóa tài khoản Quản trị viên (Admin) hoặc tài khoản đang đăng nhập!",
        });
      }

      await EmployeeModel.toggleStatus(req.params.id, TrangThai);

      void AuditLogModel.logAction({
        req,
        phanHe: "HE_THONG",
        hanhDong: TrangThai ? "MO_KHOA_NHAN_SU" : "KHOA_NHAN_SU",
        doiTuong: employee.tendangnhap || req.params.id,
        moTa: `${TrangThai ? "Kích hoạt" : "Khóa"} tài khoản nhân sự ${employee.hoten || employee.tendangnhap}.`,
      });

      return res.status(200).json({
        success: true,
        message: TrangThai
          ? "Kích hoạt tài khoản nhân viên thành công."
          : "Khóa tài khoản nhân viên thành công.",
      });
    } catch (error) {
      console.error("Lỗi đổi trạng thái nhân sự:", error);
      return res.status(500).json({
        success: false,
        message: error.message
          ? `Lỗi đổi trạng thái: ${error.message}`
          : "Lỗi thực thi đổi trạng thái tài khoản.",
        error: error.message,
      });
    }
  }
}

module.exports = new EmployeeController();
