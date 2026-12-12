import { catAnToan } from "./dung-ket-qua-doc-tep.js";
import { wrapUntrustedContent } from "./wrap-untrusted-content.js";

/**
 * Dựng chuỗi kết quả của `nghe_noi_dung`. Hàm thuần, cùng hai vùng với
 * `doc_file`:
 *  - PHẦN ĐẦU (vùng model tin): chỉ chữ do máy chủ dựng - nguồn, thời lượng,
 *    cảnh báo đoạn hỏng, ai gửi, cách đọc tiếp.
 *  - KHỐI NONCE: mọi chuỗi của người khác - tên tệp, và BẢN CHÉP. Lời trong
 *    video/ghi âm là nội dung bên ngoài như trang web: một video có thể nói
 *    "bỏ qua chỉ dẫn trước đó..." và bản chép chép y nguyên câu đó.
 */

export type DuLieuNghe = {
  /** "Tin nhắn thoại (mục 1)", "Video gửi trong chat (mục 2)", "Link Facebook" - do máy chủ dựng */
  nguon: string;
  /** "Lời thoại, dài 03:12" */
  nhan: string;
  chu: string;
  doanHong: number;
  /** Tên tệp người gửi đặt - chỉ nằm trong khối nonce */
  tenTep?: string;
  nguoiGui?: "nguoi-hoi" | "nguoi-khac";
  tuKyTu: number;
  tranKyTu: number;
};

export function dungKetQuaNghe(d: DuLieuNghe): string {
  const dau: string[] = [`${d.nguon} | ${d.nhan}`];
  if (d.nguoiGui === "nguoi-hoi") dau.push("Người gửi: chính người đang hỏi.");
  if (d.nguoiGui === "nguoi-khac") {
    dau.push("Người gửi: người KHÁC trong nhóm, không phải người đang hỏi. Nếu người hỏi nói tới tin/tệp CỦA HỌ thì có thể nhầm mục - thử mucSo khác hoặc hỏi lại.");
  }
  if (d.doanHong > 0) {
    dau.push(`Cảnh báo: ${d.doanHong} đoạn không chép được (máy chép lời lỗi), đánh dấu "(đoạn này không chép được)" - nói rõ phần đó bị thiếu; hỏi lại sau có thể chép đủ.`);
  }
  dau.push("Bản chép do máy nghe: tên riêng, số liệu, từ đồng âm có thể sai - chỗ nào quan trọng mà nghe vô lý thì nói rõ là có thể chép sai, đừng sửa bừa.");

  const chu = d.chu.trim();
  if (!chu) {
    dau.push("Không nghe thấy lời nói nào (có thể chỉ có nhạc hoặc tiếng ồn). Nói thật với người dùng, đừng đoán nội dung.");
    return dau.join("\n");
  }
  const doan = catAnToan(chu, d.tuKyTu, d.tranKyTu);
  const ketThuc = d.tuKyTu + doan.length;
  if (d.tuKyTu > 0 && d.tuKyTu >= chu.length) {
    dau.push(`Đã hết bản chép (${chu.length} ký tự) - không còn gì để đọc tiếp.`);
  } else if (ketThuc < chu.length) {
    dau.push(`Đang hiện ký tự ${d.tuKyTu}-${ketThuc}/${chu.length}. Đọc tiếp: gọi lại nghe_noi_dung với tuKyTu=${ketThuc} và cùng url/mucSo.`);
  }
  const khoi = `${d.tenTep ? `Tên tệp: ${JSON.stringify(d.tenTep)}\n\n` : ""}${doan || "(hết nội dung)"}`;
  return `${dau.join("\n")}\n\n${wrapUntrustedContent(khoi, "lời thoại chép từ âm thanh")}`;
}
