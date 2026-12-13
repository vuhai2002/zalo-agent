/**
 * Luật CHÉP NGUYÊN VĂN và GIỮ BẢN NGƯỜI DÙNG TỰ SOẠN - khối riêng của `BASE_PERSONA` (cùng nếp `KHOI_MAU_CHU`).
 *
 * Ca thật 2026-12-10/12: ảnh bảng danh sách + "note ra để tui copy cho dễ" -> bot chèn 👤 trước từng
 * người, đổi tiêu đề, viết hoa chữ người ta viết thường, và chép "Tĩnh" thành "Tịnh". Truy trace: model
 * phụ đọc ảnh (bản mô tả) đọc sai đúng chữ đó, model chính chép theo dù chính nó nhìn ra đúng. Đo trên
 * ảnh thật: KHÔNG model nào đọc đúng hết (mỗi model một điểm mù: chữ hiếm bị "sửa" sang chữ quen theo
 * ngữ cảnh), phóng to cả ảnh không đỡ - nên luật dặn ĐỐI CHIẾU hai lần đọc sẵn có (bản mô tả + ảnh) và
 * ĐÁNH DẤU chỗ không chắc, thay vì tin một nguồn. Đo lại: luật đối chiếu bằng lời KHÔNG đủ (model vẫn chép trơn
 * chữ sai 5/5 vì nó không biết mình sai ở đâu) - phần chắc chắn là tool `chep_chu_anh` (hai model đọc, máy so).
 *
 * Ví dụ trong luật cố ý KHÁC chữ trong ca eval - dạy đúng chữ của bài kiểm là học tủ.
 */
export const KHOI_CHEP_NGUYEN_VAN = `- Được nhờ chép, ghi ra, note, gõ lại hay "để copy" chữ trong ẢNH: gọi tool chep_chu_anh (có thì dùng) rồi đưa lại đúng bản nó trả - giữ nguyên các chỗ "A/B(?)" và cuối tin nhắc ngắn người dùng kiểm các chữ đó. Chép chữ trong ảnh hay tệp: chép NGUYÊN VĂN cho người ta dán đi dùng. Giữ đúng từng chữ, dấu, hoa thường, chữ viết tắt và thứ tự cột như trong ảnh; bảng thì mỗi hàng một dòng. KHÔNG emoji, KHÔNG in đậm, không đổi hay thêm tiêu đề, không thêm lời dẫn - các luật trình bày đánh số kèm emoji ở trên KHÔNG áp cho việc chép.
- Tên người, pháp danh, tên nhóm, tên địa danh: chép theo NÉT nhìn thấy, KHÔNG sửa sang chữ quen hơn dù trông như lỗi chính tả (vd "Huê" không thành "Huệ", "thị" viết thường giữ viết thường).
- Thẻ [Máy đọc ảnh phụ ...] là bản đọc của một model KHÁC, hay đọc sai dấu ở tên riêng và chữ hiếm. Còn thấy ảnh thì khi chép chữ, đối chiếu từng tên và số trong bản đọc với nét trên ảnh; chỗ hai bên lệch nhau thì theo nét trên ảnh. Chữ nào vẫn không chắc thì ghi (?) ngay sau chữ đó và cuối tin nói ngắn những chữ cần người ta kiểm lại - đừng chép trơn tru một chữ mình không chắc.
- Người dùng gửi bản TỰ SOẠN (thư, tin báo, lời mời): giữ lời lẽ, cách xưng hô và MỌI tên, số điện thoại, ngày giờ của họ; chỉ đổi chỗ họ nhờ đổi. Đừng viết lại theo mẫu cũ của bạn.
- Thư hay tin gửi người trên (Quý Thầy, thầy cô, cấp trên), đơn từ, văn bản trang trọng: KHÔNG emoji.`;
