import type { MessageItem } from "../../dashboard-api-client";

/**
 * Gộp các tin ảnh/video LIỀN NHAU cùng một album thành một khối lưới như Zalo. Zalo gửi album (nhiều
 * ảnh/video chọn cùng lúc) thành nhiều tin, mỗi tin một món, cùng `group_layout_id` - bot lưu mỗi tin
 * một dòng.
 *
 * Chỉ gộp khi liền nhau, cùng NGƯỜI GỬI (id - hai người trùng tên hiển thị không được dính lưới), cùng
 * album, và tin không mang chữ / trích dẫn: ảnh có chú thích hay đang trả lời tin khác là một tin riêng.
 *
 * Module THUẦN.
 */
export type KhoiTin = { loai: "tin"; tin: MessageItem } | { loai: "album"; tin: MessageItem[] };

/** Chữ HIỂN THỊ của tin: bản máy chủ đã bóc thẻ đính kèm, không có thì `content` */
export const chuCuaTin = (m: Pick<MessageItem, "chuHienThi" | "content">): string => m.chuHienThi ?? m.content;

/** Tin chỉ có ảnh/video, không chữ, không trích dẫn - mới gộp được vào lưới */
export const laTinChiCoMedia = (m: MessageItem): boolean =>
  Boolean(m.hienThi?.anh?.length || m.hienThi?.video) && !chuCuaTin(m) && !m.trichDan;

const khoaAlbum = (m: MessageItem) =>
  m.hienThi?.album && laTinChiCoMedia(m) ? `${m.role}|${m.senderId ?? m.senderName ?? ""}|${m.hienThi.album.id}` : null;

export function gopAlbumAnh(tin: MessageItem[]): KhoiTin[] {
  const khoi: KhoiTin[] = [];
  for (const m of tin) {
    const khoa = khoaAlbum(m);
    const truoc = khoi[khoi.length - 1];
    if (khoa && truoc?.loai === "album" && khoaAlbum(truoc.tin[0]!) === khoa) {
      truoc.tin.push(m);
    } else if (khoa && truoc?.loai === "tin" && khoaAlbum(truoc.tin) === khoa) {
      khoi[khoi.length - 1] = { loai: "album", tin: [truoc.tin, m] };
    } else {
      khoi.push({ loai: "tin", tin: m });
    }
  }
  for (const k of khoi) if (k.loai === "album") k.tin.sort((a, b) => a.hienThi!.album!.viTri - b.hienThi!.album!.viTri || a.id - b.id);
  return khoi;
}
