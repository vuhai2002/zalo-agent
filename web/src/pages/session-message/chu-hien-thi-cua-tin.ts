import type { MessageItem } from "../../dashboard-api-client";

/**
 * Chữ HIỂN THỊ của một tin trên trang Sessions. `content` là chữ cho MODEL nên đuôi tin mang thẻ
 * mô tả đính kèm (" [gửi kèm 2 ảnh]", " [tệp đính kèm "a.pdf"]", " [video gửi kèm, dài 0:33]",
 * " [tin nhắn thoại 0:07, máy chép lời] lời..."). Tin có dữ liệu hiển thị thì thẻ thật (ảnh, thẻ tệp,
 * ô video, tin thoại) đã vẽ nên bóc thẻ chữ trùng đi - giống Zalo chỉ hiện chú thích dưới ảnh.
 *
 * Chỉ bóc ở CUỐI chữ (thẻ luôn được nối vào sau chữ người gửi gõ) nên vị trí định dạng của phần đầu
 * giữ nguyên. Tin cũ không có `hienThi` thì giữ nguyên chữ - vẫn đọc được như trước.
 *
 * Module THUẦN.
 */
export type ChuHienThi = { chu: string; loiChepThoai: string | null };

const THE_ANH = / ?\[gửi kèm \d+ ảnh\]$/;
const THE_TEP = / ?\[(?:tệp đính kèm|tệp âm thanh\/video) "(?:[^"\\]|\\.)*"\]$/;
const THE_VIDEO = / ?\[video gửi kèm(?:, dài [^\]]*)?\]$/;
const THE_THOAI = / ?\[tin nhắn thoại(?:[^\]]*)\]( [\s\S]*)?$/;

export function chuHienThiCuaTin(m: Pick<MessageItem, "content" | "hienThi">): ChuHienThi {
  const h = m.hienThi;
  let chu = m.content;
  let loiChepThoai: string | null = null;
  if (!h) return { chu, loiChepThoai };

  if (h.thoai) {
    const k = THE_THOAI.exec(chu);
    if (k) {
      loiChepThoai = k[1]?.trim() || null;
      chu = chu.slice(0, k.index);
    }
  }
  // Nhiều tệp trong một tin: bóc lần lượt từ cuối
  for (let i = 0; i < 20 && h.tep?.length && THE_TEP.test(chu); i++) chu = chu.replace(THE_TEP, "");
  if (h.video) chu = chu.replace(THE_VIDEO, "");
  if (h.anh?.length) chu = chu === "[ảnh]" ? "" : chu.replace(THE_ANH, "");
  // Danh thiếp: chữ cho model là "[danh thiếp "Tên" ...]" - thẻ danh thiếp đã nói đủ
  if (h.danhThiep && /^\[danh thiếp "/.test(chu)) chu = "";
  return { chu: chu.trimEnd(), loiChepThoai };
}
