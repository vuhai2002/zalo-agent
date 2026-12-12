# Phase 01 - Bộ cắt âm thanh thuần JS

## Overview
- Ưu tiên: cao (mọi phần sau cần). Trạng thái: đang làm.
- Router chỉ nhận <= 120 giây mỗi lần; bot không có ffmpeg. Cắt ở ranh giới khung nén, không giải mã.

## Key insights
- AAC-LC khung độc lập (1024 mẫu); cắt ở ranh giới khung ADTS là hợp lệ, ffmpeg đọc được.
- Khung AAC/MP3 VBR nhỏ khi im lặng -> dùng cỡ khung làm thước đo im lặng thay cho giải mã.
- MP4: mẫu AAC thô trong `mdat`, cấu hình ở `esds` (AudioSpecificConfig) -> tự dựng header ADTS 7 byte. Có thể fragmented (`moof/traf/trun`).
- Dữ liệu người lạ: mọi số đọc từ tệp (số mẫu, offset, kích thước hộp) phải kiểm biên; không cấp phát theo số tệp khai.

## Requirements
- `nhanDienDinhDangAmThanh(buf)`: adts | mp3 | mp4 | wav | ogg | matroska | flac | amr | khong-ro - theo byte.
- `catThanhDoan(buf, {toiDaGiay})`: trả đoạn (byte, mime, đuôi, giây bắt đầu/kết thúc) hoặc lỗi có kiểu (`khong-ho-tro`, `hong`, `khong-co-am-thanh`) + tổng thời lượng.
- Mỗi đoạn <= 110 giây; tổng thời lượng biết TRƯỚC khi gửi đi để chặn trần 45 phút.

## Related files
- Tạo: `src/nghe/nhan-dien-dinh-dang-am-thanh.ts`, `src/nghe/khung-adts.ts`, `src/nghe/khung-mp3.ts`, `src/nghe/trich-aac-tu-mp4.ts`, `src/nghe/chia-doan-theo-khung.ts`, `src/nghe/cat-am-thanh-thanh-doan.ts` + test từng file.

## Todo
- [ ] Nhận diện định dạng + test
- [ ] Khung ADTS + test (khung tổng hợp, rác giữa dòng, khung cụt)
- [ ] Khung MP3 + test (ID3v2, MPEG1/2, padding)
- [ ] Rút AAC từ MP4 (stbl + fragmented) + test với tệp ffmpeg sinh
- [ ] Chia đoạn theo khung (chọn chỗ im lặng) + test
- [ ] Hàm tổng + kiểm bằng ffprobe trên đoạn ra (đo thật, không vào test tự động)

## Success criteria
- Đoạn ra từ ADTS/MP3/M4A/MP4 thật đều <= 110 giây, ffprobe đọc được, tổng thời lượng lệch < 0,1 giây so với ffprobe.
- Tệp hỏng/ngẫu nhiên: trả lỗi có kiểu, không ném, không treo (test fuzz).

## Risk
- Cắt giữa một từ -> sai một hai từ ở ranh giới. Giảm bằng chọn khung nhỏ nhất; chấp nhận.
- MP3 bit reservoir làm khung đầu đoạn hơi rè - ffmpeg tự bỏ qua, chấp nhận.
