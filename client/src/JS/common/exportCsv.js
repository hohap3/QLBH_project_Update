/**
 * Tiện ích xuất dữ liệu sang file CSV chuẩn UTF-8 (có BOM)
 * Mở trực tiếp bằng Microsoft Excel không bị lỗi font tiếng Việt.
 */

function escapeCsvCell(value) {
  if (value === null || value === undefined) return "";
  const str = String(value).replace(/\r?\n/g, " ").trim();
  if (/[",]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportToExcelCsv({ filename = "bao-cao", headers = [], rows = [] }) {
  if (!Array.isArray(rows) || rows.length === 0) {
    return false;
  }

  const lines = [];
  if (Array.isArray(headers) && headers.length > 0) {
    lines.push(headers.map(escapeCsvCell).join(","));
  }
  rows.forEach((row) => {
    lines.push((Array.isArray(row) ? row : []).map(escapeCsvCell).join(","));
  });

  // Thêm UTF-8 BOM để Excel nhận diện đúng tiếng Việt
  const csvContent = "\uFEFF" + lines.join("\r\n");
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);

  const today = new Date().toISOString().slice(0, 10);
  const safeName = filename.endsWith(".csv") ? filename : `${filename}_${today}.csv`;

  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", safeName);
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  return true;
}
