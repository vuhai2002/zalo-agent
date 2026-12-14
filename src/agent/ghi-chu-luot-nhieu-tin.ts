import { formatTimestamp } from "./user-message-line.js";

/**
 * Dòng đuôi cho lượt gồm NHIỀU tin: "lượt này là N tin cuối ở trên, trả lời đủ cả N".
 *
 * Vì sao cần: tin của lượt dựng thành TỪNG message `user` y hệt dòng lịch sử (để lượt sau trúng cache tiền
 * tố, kể cả ảnh của chúng). Cái giá là model không còn phân biệt được tin nào đang chờ trả lời: đo trên
 * model thật, cụm "ảnh A + cho mình mã phiếu" rồi "ảnh B + tên chủ thẻ là gì" thì bot chỉ đáp câu cuối.
 * Bản cũ dồn cả lượt vào một message nên không dính.
 *
 * Nằm ở ĐUÔI tin cuối (cùng chỗ các lời nhắc khác): chỉ phần đuôi lệch với lượt sau, các tin trước và ảnh
 * của chúng vẫn trùng tiền tố. Không có tên người gửi: một lượt chỉ có một người gửi (hàng chờ khóa theo
 * thread + người gửi), mốc giờ của tin đầu là đủ chỉ đúng chỗ, và tên là chuỗi người ngoài tự đặt.
 *
 * Lượt một tin thì không có dòng này - đó là ca thường, không đổi gì so với trước.
 */
export function ghiChuLuotNhieuTin(luot: { createdAt?: string }[], timeZone: string): string | null {
  if (luot.length < 2) return null;
  const moc = luot[0]?.createdAt ? formatTimestamp(luot[0].createdAt, timeZone) : "";
  const tu = moc ? `, bắt đầu từ tin ${moc}` : "";
  return `(Lượt này gồm ${luot.length} tin liền nhau ở cuối${tu}: trả lời ĐỦ mọi yêu cầu trong cả ${luot.length} tin, không chỉ tin cuối.)`;
}
