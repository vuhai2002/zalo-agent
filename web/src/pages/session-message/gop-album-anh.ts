import type { MessageItem } from "../../dashboard-api-client";

/**
 * Gộp các tin ảnh LIỀN NHAU cùng một album thành một khối lưới như Zalo. Zalo gửi album (nhiều ảnh
 * chọn cùng lúc) thành nhiều tin, mỗi tin một ảnh, cùng `group_layout_id` - bot lưu mỗi tin một dòng.
 *
 * Chỉ gộp khi liền nhau, cùng người gửi, cùng album, không mang chữ/trích dẫn: ảnh có chú thích hay
 * đang trả lời tin khác là một tin riêng, gộp vào lưới là mất phần đó.
 *
 * Module THUẦN.
 */
export type KhoiTin = { loai: "tin"; tin: MessageItem } | { loai: "album"; tin: MessageItem[] };

const albumCua = (m: MessageItem) =>
  m.hienThi?.album && m.hienThi.anh?.length && !m.trichDan ? `${m.role}|${m.senderName ?? ""}|${m.hienThi.album.id}` : null;

export function gopAlbumAnh(tin: MessageItem[], laTinChiCoAnh: (m: MessageItem) => boolean): KhoiTin[] {
  const khoi: KhoiTin[] = [];
  for (const m of tin) {
    const khoa = laTinChiCoAnh(m) ? albumCua(m) : null;
    const truoc = khoi[khoi.length - 1];
    if (khoa && truoc?.loai === "album" && albumCua(truoc.tin[0]!) === khoa) {
      truoc.tin.push(m);
    } else if (khoa && truoc?.loai === "tin" && laTinChiCoAnh(truoc.tin) && albumCua(truoc.tin) === khoa) {
      khoi[khoi.length - 1] = { loai: "album", tin: [truoc.tin, m] };
    } else {
      khoi.push({ loai: "tin", tin: m });
    }
  }
  for (const k of khoi) if (k.loai === "album") k.tin.sort((a, b) => (a.hienThi!.album!.viTri - b.hienThi!.album!.viTri) || a.id - b.id);
  return khoi;
}
