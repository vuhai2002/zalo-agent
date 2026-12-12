# Nghe lời thoại: tin nhắn thoại, ghi âm, video gửi kèm, link video

**Mục tiêu:** bot "nghe" được lời nói: tin nhắn thoại Zalo tự chép lời thành chữ trong lượt; tool `nghe_noi_dung` chép lời video/ghi âm gửi trong chat và link TikTok/Facebook/Instagram. Trần 45 phút mỗi tệp (user chốt 2026-12-12).

**Vì sao:** prod bỏ lặng 241 tin thoại/sticker/video (không trả lời gì). Người dùng xin "viết caption theo lời video" ít nhất 4 lần, "bắt lỗi bài nói trong clip" - bot đều không làm được.

## Số đo nền (đã kiểm, 2026-12-12)

- Endpoint: `POST <router>/v1/audio/transcriptions`, model `cx/transcribe` (dạng `provider/model`, KHÔNG nhận tên combo - đo: combo "transcribe" trả 400 "Invalid model format").
- Router tự giải mã bằng ffmpeg (whitelist `wav,mp3,mov,matroska,webm,ogg,flac,aac`), trần 120 giây + 25 MiB mỗi lần gọi, 2 việc cùng lúc (503 "Transcription capacity reached"), 60 giây mỗi request.
- Tin thoại Zalo = AAC-LC ADTS mono 16/44,1 kHz (321/321 file trong kho lưu trữ), dài tối đa 300 giây; URL đuôi `.amr` vẫn chở AAC. Host `zdn.vn`. Link KHÔNG xin lại được - phải tải sớm.
- Ghi âm gửi dạng tệp: m4a/3gp/mp42 (AAC trong MP4), không thấy fragmented trong kho. Video chat: `dlmd.me`, `zdn.vn`, `cscvdl.com`.
- Image bot KHÔNG có ffmpeg (cố ý) -> tệp dài hơn 120 giây phải tự cắt bằng JS thuần, ở ranh giới khung, không giải mã.

## Thiết kế chốt

- Cắt: ADTS (tách khung), MP3 (tách khung MPEG), MP4/M4A (rút mẫu AAC từ `stbl` hoặc `moof/trun`, gắn header ADTS). Đoạn <= 110 giây, cắt ở chỗ khung nhỏ nhất (gần im lặng) trong cửa sổ 80-110 giây. Định dạng khác: gửi nguyên nếu <= 25 MB, router tự báo nếu quá 120 giây.
- Gọi router: một hàng đợi 2 suất cả tiến trình, mỗi việc tối đa 1 suất (việc dài không chặn tin thoại). 503/429 chờ rồi thử lại, 5xx thử 1 lần.
- Suất: phút âm thanh mỗi người mỗi giờ (`check` có trọng số). Hỏng thì hoàn.
- Tin thoại: chép lời đầu lượt (cả tin chen), ghi vào dòng lịch sử của chính tin đó - là lời người dùng NÓI, cùng mức tin cậy với chữ họ gõ.
- Video/ghi âm/tin thoại cũ: dòng `tep_dinh_kem` (cột `loai` mới), cache bản chép theo vòng đời sẵn có của bảng. Kết quả tool bọc nonce.
- Link: whitelist sẵn có, đọc metadata trước (chặn quá 45 phút TRƯỚC khi tải), yt-dlp ưu tiên luồng chỉ-âm-thanh.
- Một công tắc: tắt tool `nghe_noi_dung` (agent/account) là tắt luôn tự chép tin thoại.

## Phases

| # | Phase | Trạng thái |
|---|---|---|
| 01 | [Bộ cắt âm thanh thuần JS](phase-01-bo-cat-am-thanh.md) | Xong |
| 02 | [Client router + điều phối + cấu hình](phase-02-client-router-dieu-phoi.md) | Xong |
| 03 | [Nhận tin thoại/video và chép lời trong lượt](phase-03-tin-thoai-trong-luot.md) | Xong |
| 04 | [Tool nghe_noi_dung + luật persona](phase-04-tool-nghe-noi-dung.md) | Xong |
| 05 | [Đo thật, tài liệu, CHANGELOG, rà soát](phase-05-do-that-tai-lieu.md) | Xong trừ đo qua router (khóa chưa có `cx/transcribe`) |

Lệch so với kế hoạch: bỏ `TRANSCRIBE_AUTO_VOICE` (công tắc là tool) và `TRANSCRIBE_MAX_MB`
(dùng chung `VIDEO_MAX_SIZE_MB` + hàng đợi tải video để phép tính RAM giữ đúng).

## Ngoài phạm vi

- YouTube (yt-dlp trên VPS bị chặn chống bot; whitelist hiện chỉ TikTok/Facebook/Instagram).
- Gửi tin thoại trả lời (`sendVoice`), phụ đề SRT, tóm tắt cuộc họp chuyên biệt.
- Tin thoại trong nhóm không @bot (không chép lời, chỉ ghi thẻ).

## Câu hỏi treo

- Khóa `zalo-agent` trên router phải được thêm MODEL `cx/transcribe` (không phải combo) thì mới gọi được.
