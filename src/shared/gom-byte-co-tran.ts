/**
 * Gom byte của một luồng tải vào MỘT vùng nhớ cấp sẵn đúng bằng trần, thay vì
 * mảng các mảnh rồi `Buffer.concat` ở cuối.
 *
 * Vì sao: cách gom mảnh rồi nối giữ HAI bản của toàn bộ nội dung đúng lúc nối
 * (các mảnh + bản nối). Đo: `execFile` gom 100 MB stdout làm tiến trình tăng
 * 204 MB RSS. Byte video, tệp người dùng gửi đều nằm trong RAM của container
 * 768 MB, nên đỉnh gấp đôi là thứ quyết định chọn trần dung lượng bao nhiêu.
 *
 * Cấp sẵn bằng `Buffer.allocUnsafe(tran)`: vùng nhớ lớn do hệ điều hành cấp
 * theo trang khi ghi tới, nên phần chưa ghi không tính vào RSS (đo trên image
 * prod, Alpine). Kết quả là một view (`subarray`) trên vùng đó - không sao chép
 * lần nào. `allocUnsafe` không xóa trắng nhưng chỉ phần ĐÃ GHI được trả ra.
 */

export type BoGomByte = {
  /** Thêm một mảnh; `false` nếu vượt trần (mảnh không được ghi) */
  them(manh: Uint8Array): boolean;
  /** Tổng số byte đã ghi */
  readonly daGhi: number;
  /** View trên phần đã ghi */
  ket(): Buffer;
};

export function taoBoGomByte(tranByte: number): BoGomByte {
  if (!Number.isSafeInteger(tranByte) || tranByte < 0) throw new RangeError(`Trần byte không hợp lệ: ${tranByte}`);
  const vung = Buffer.allocUnsafe(tranByte);
  let daGhi = 0;
  return {
    them(manh) {
      if (daGhi + manh.byteLength > tranByte) return false;
      vung.set(manh, daGhi);
      daGhi += manh.byteLength;
      return true;
    },
    get daGhi() {
      return daGhi;
    },
    ket: () => vung.subarray(0, daGhi),
  };
}
