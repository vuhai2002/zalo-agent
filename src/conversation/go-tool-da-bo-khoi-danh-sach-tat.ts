import type { DatabaseSync } from "node:sqlite";

/** Tool đã xóa khỏi code (cùng model phụ mô tả ảnh) - model chính đọc ảnh thẳng trong lượt */
export const TOOL_DA_BO = ["read_image", "chep_chu_anh"] as const;

/**
 * Gỡ khóa tool đã xóa khỏi danh sách TẮT của agent và account.
 *
 * Vì sao: route sửa agent/account kiểm TỪNG khóa bằng `TOOL_KEYS`, mà trang sửa gửi lại nguyên danh sách
 * đọc từ DB - agent cũ từng tắt `read_image` thì mọi lần lưu (kể cả chỉ sửa persona) bị 400 "Dữ liệu không
 * hợp lệ", tới khi người dùng tình cờ bật/tắt một tool khác. Chỉ đụng dòng có chứa khóa đã bỏ; chạy lại
 * không làm gì. Gọi lúc boot, SAU khi cột `disabled_tools` chắc chắn đã có ở cả hai bảng.
 */
export function goToolDaBoKhoiDanhSachTat(db: DatabaseSync): void {
  const ds = TOOL_DA_BO.map((k) => `'${k}'`).join(", ");
  for (const bang of ["agents", "accounts"]) {
    db.exec(
      `UPDATE ${bang} SET disabled_tools = (SELECT json_group_array(value) FROM json_each(${bang}.disabled_tools) WHERE value NOT IN (${ds}))
       WHERE json_valid(disabled_tools) AND EXISTS (SELECT 1 FROM json_each(${bang}.disabled_tools) WHERE value IN (${ds}))`,
    );
  }
}
