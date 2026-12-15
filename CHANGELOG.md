# Changelog

Các thay đổi đáng kể của zalo-agent. Định dạng theo
[Keep a Changelog](https://keepachangelog.com/vi/1.1.0/), đánh số theo
[Semantic Versioning](https://semver.org/lang/vi/).

Bản `0.x` nghĩa là API và cấu hình còn có thể đổi giữa các bản minor.

## [Chưa phát hành]

### Thêm

- **Ghép ảnh, vẽ theo ảnh mẫu, chỉnh lại ảnh vừa vẽ**: `create_image` gửi kèm tới 5 ảnh có sẵn trong hội thoại
  (`anhGoc`, đúng thứ tự model chọn - là "ảnh 1, ảnh 2" trong prompt) thay vì 1, nên "ghép ảnh mình vào khung
  thiệp mẫu", "nối hai mảnh thành một tấm" giờ gửi đủ ảnh cho model vẽ. Ảnh bot tự vẽ được lưu vào kho ảnh của
  cuộc chat, nhờ vậy "chỉnh lại ảnh lúc nãy" (`kemAnhVuaVe`) gửi lại đúng tấm đó thay vì vẽ mới từ đầu. Ảnh bot
  vẽ không làm lệch số thứ tự ảnh người dùng gửi. Mode `sua_anh_da_gui` đổi tên thành `dung_anh_co_san`.
- **Đọc trọn chùm ảnh**: chọn nhiều ảnh gửi một lần (Zalo cho tới 50 ảnh, gửi thành từng tin rải vài
  giây tới vài chục giây, lệch thứ tự) thì bot đợi đủ cả chùm rồi mới đọc trong một lượt. Trước đây tấm
  thứ 33 trở đi bị bỏ khỏi lượt, và khoảng 10% chùm bị cắt làm hai lượt.
- **Ảnh gửi dạng tệp** (giữ nét gốc): nhận tới 30 MB (chỉnh được, tối đa 50), đọc cả HEIC của iPhone; tệp
  quá nặng hoặc định dạng chưa đọc được (tif) thì bot nói rõ mà không tải về. Trước đây ảnh dạng tệp trên
  8 MB mất âm thầm, còn HEIC/tif rơi nhầm sang đường đọc tài liệu. Mọi ảnh (cả tin ảnh ghi thụ động trong
  nhóm) đi qua MỘT hàng đợi lưu ảnh chung cả máy: tải tuần tự, chỉ từ CDN Zalo, chỉ https, có hạn chót tổng;
  việc của lượt đang chờ trả lời đi trước. Không có nó, một thành viên nhóm thả chục ảnh dạng tệp cỡ lớn
  là đủ vượt bộ nhớ container. Lượt chỉ có chữ ("@bot đọc mấy ảnh trên" sau một chùm chưa tag bot, bấm Trả lời
  một ảnh vừa gửi) cũng đợi ảnh của chính cuộc chat lưu xong; xóa ngữ cảnh cuộc chat thì việc lưu ảnh còn dở
  của nó dừng, không ghi lại ảnh. Nhóm bắt @mention mà tấm có @ tới trước các tấm khác thì không còn chờ oan
  30 giây khi chùm đã đủ.
- **Đọc ảnh chỉ bằng model chính**: bỏ bước model phụ mô tả ảnh trước mỗi lượt (12-17 giây mỗi ảnh mới, và
  bản mô tả đọc sai tên riêng còn dắt model chính chép theo). Mỗi ảnh đi ngay trước dòng chữ của chính tin
  đó, tấm trong chùm mang nhãn "ảnh 3/12 của chùm"; bấm Trả lời một ảnh cũ thì bot thấy đúng ảnh đó. Bot
  xem lại được nhiều ảnh cũ theo ngân sách token (trước đây chỉ 1 ảnh), và hình dạng tin của lượt khớp
  từng byte với lịch sử ở lượt sau để router trúng cache phần ảnh. Lượt gồm nhiều tin (ảnh A kèm một
  yêu cầu, ảnh B kèm yêu cầu khác) có dòng nhắc trả lời đủ mọi tin ở cuối lượt: thiếu nó model chỉ đáp tin
  cuối (đo model thật 0/2, có dòng nhắc 3/3).
- **Lịch sử gửi model là cửa sổ NEO**: mọi tin từ một mốc tới nay, mốc dời theo bậc (quá 2N tin thì về
  còn N, ngay trước bước tóm tắt), thay vì N tin mới nhất. Cửa sổ trượt đổi đầu request mỗi lượt nên router
  không trúng cache phần lịch sử (đo: nối thêm trúng 85% cả ảnh, trượt còn 2.688 token); giờ chỉ trượt
  một lần mỗi bậc. Mốc không cắt đôi chùm ảnh (chùm 50 ảnh rồi hỏi "ảnh số 5" vẫn thấy đủ); `verbatim_note`
  dò đúng phần model đang thấy; trang Cấu hình chặn mức giữ lịch sử nhỏ hơn cửa sổ đọc lại. Dòng bối cảnh nhóm trong system prompt không còn tên người vừa tag bot (tên đổi là mất
  cache cả lịch sử phía sau).
- Ảnh nhận được thu nhỏ về cạnh dài 1536px (chỉnh được) và lưu một bản JPEG do bot nén lại trước khi
  đọc: ảnh điện thoại cỡ lớn tốn 3.700-8.300 token mỗi tấm, giờ khoảng 2.000. Ảnh đã nhỏ cũng nén lại -
  byte rác mang đầu ảnh hợp lệ mà gửi thẳng cho model thì provider từ chối và bot tự đánh dấu model
  "không đọc được ảnh" 10 phút cho mọi account.

- **Dashboard: ô "Model chính đọc ảnh" (Tự dò / Bật / Tắt) chuyển về trang Providers**, cạnh model, kèm
  badge "Đọc ảnh trực tiếp" / "Không đọc được ảnh". Bỏ toàn bộ mục model phụ mô tả ảnh (base URL, model, key,
  nút thử, nút xóa) và 3 biến môi trường `VISION_SIDECAR_*`. Lúc khởi động sau khi nâng cấp, bot tự xóa bảng
  `image_descriptions` và 3 dòng cấu hình model phụ trong DB (gồm cả API key - không để khóa mồ côi).
- **PDF quét chép bằng model chính, song song có thử lại**: ảnh từng trang gửi cho model chính (bỏ model
  phụ), 8 trang cùng lúc (chỉnh được, tối đa 16) theo đường ống - render trang sau trong lúc đọc trang trước
  (đo 5 trang A4: tuần tự 118 giây, song song 24 giây; 20 trang có 3 trang lỗi tạm: đủ 20/20 trong 35 giây). Trang lỗi tạm (siết nhịp, 5xx, hết giờ, mạng) thử
  lại tối đa 2 lần, bị siết nhịp thì tự giảm song song; bản bị cắt đọc lại với trần gấp đôi; trang vẫn hỏng
  thì không lưu, lần hỏi sau đọc lại đúng trang đó. Bỏ hai tool `read_image` và `chep_chu_anh`: model chính
  đã thấy ảnh trong lượt; luật chép nguyên văn (theo nét, đánh dấu (?) chữ không chắc) giữ nguyên.
  Lỗi tràn ngữ cảnh ở lượt có ảnh không còn bị coi là "model không đọc được ảnh" (trước đây làm mù mọi
  account 10 phút và tắt luôn OCR). `create_image` đánh số ảnh đúng thứ tự trong chùm và chọn được tới 60 ảnh.
  Agent/account cũ từng tắt `read_image` không còn bị lỗi "Dữ liệu không hợp lệ" khi lưu.

- **Bot hiểu tin TRẢ LỜI**: người dùng bấm "Trả lời" một tin trên Zalo (kể cả tin từ nhiều ngày
  trước, đã trôi khỏi lịch sử) thì bot thấy tin gốc: ai viết, lúc nào, nội dung (ảnh/video/tệp có
  nhãn riêng). Trước đây bot bỏ qua khối trích dẫn và chỉ thấy câu cụt, nên "nhắc mình trước 30
  phút" trả lời một thông báo cũ bị đặt nhắc cho chuyện đang bàn gần nhất (đo model thật: cũ 0/6,
  mới 6/6). Tin gốc chốt lúc nhận và lưu cột riêng `messages.trich_dan`; thẻ trích dẫn có cả
  trong bản tóm tắt hội thoại. Người viết tin gốc ngoài danh sách cho phép được ghi rõ "chưa xác
  minh" (tính theo allowlist hiện tại). Trả lời một tệp/ảnh/video cũ rồi nhờ "tóm tắt cái này"
  thì `doc_file`, `nghe_noi_dung` mặc định chọn đúng mục của tin được trả lời thay vì
  mục mới nhất; `verbatim_note` lưu được nguyên văn cả tin đang được trả lời (`tin_duoc_tra_loi`).
  Mọi trường của khối trích dẫn do client người trả lời tự khai, nên tin gốc có trong lịch sử thì
  người viết, giờ, nội dung lấy từ lịch sử; giờ khai vô lý bị bỏ. Tool đọc tệp / nghe chọn
  mục của tin được trả lời bằng số 0 (model luôn điền số nên phải có giá trị tường minh), tra THẲNG tệp/ảnh của tin
  được trả lời (kể cả ngoài danh sách gần đây); tệp đó đã hết hạn lưu thì báo hết hạn chứ không đọc tệp
  mới nhất thay vào. `verbatim_note` bóc thẻ đính kèm khi lưu tin được trả lời, lưu được cả tin của
  chính bot (đối chiếu nguyên văn với lịch sử).

- **Trang Sessions hiện hội thoại như Zalo**: tin người khác bên trái nền trắng kèm tên, tin bot
  bên phải nền xanh nhạt; ô trích dẫn cho tin trả lời (kèm nhãn chưa xác minh); ảnh giữ tỉ lệ, album
  gộp lưới; thẻ tệp theo màu loại (PDF, Word, Excel...) kèm cỡ; ô video có ảnh bìa và thời lượng;
  tin thoại kèm lời bot đã chép; thẻ link, danh thiếp; chữ giữ màu, đậm, cỡ, danh sách. Link ảnh hết
  hạn hiện "Ảnh đã hết hạn" như Zalo. Tin cũ ghi trước bản này vẫn hiện chữ như trước.
- **Lưu dữ liệu hiển thị của từng tin** (cột mới `messages.hien_thi`): ảnh kèm cỡ khung và album,
  thẻ tệp (tên, cỡ), video (thời lượng, khung, ảnh bìa), tin thoại, thẻ link (tên trang, mô tả,
  ảnh xem trước), danh thiếp. Chỉ trang Sessions đọc, model không thấy cột này. Link ảnh chỉ giữ khi
  trỏ CDN Zalo, để mở dashboard không tải ảnh từ máy chủ lạ. Không lưu thêm byte nào ra đĩa.

- **Cấu hình chép lời trên dashboard** (trang Tools > "Nghe lời thoại" > Settings). Mặc định
  dùng chung base URL + khóa của LLM chính, chỉ chọn model; bỏ tích thì nhập router + khóa
  riêng cho chép lời - dùng khi khóa chat bị giới hạn model trên router. Nút "Thử chép lời"
  gửi 0,5 giây im lặng và nói rõ lỗi router kèm cách sửa (khóa thiếu quyền, nhập tên combo,
  sai base URL). Trước đây model chỉ đổi được bằng biến môi trường và lỗi quyền khóa chỉ lộ ra
  khi người dùng thật nhờ chép lời.

- **Bot nghe được tin nhắn thoại**: tin thoại được chép lời ngay trong lượt (cả tin nhắn
  thêm giữa lúc bot đang làm) và bot trả lời theo lời nói như tin gõ; lời chép nằm lại
  trong lịch sử cho các lượt sau. Trước đây tin thoại, video gửi trong chat bị bỏ lặng -
  người gửi không nhận được gì (đếm trên prod: 241 tin).
- **Tool `nghe_noi_dung`**: chép lời video, ghi âm (m4a, mp3, aac, mp4, mov, 3gp...) gửi
  trong chat và link video TikTok/Facebook/Instagram - để tóm tắt, viết caption theo lời
  video, bắt lỗi bài nói. Tệp dài được tự cắt thành đoạn dưới 2 phút ngay trong bộ nhớ
  (không cần ffmpeg trong image), trần 45 phút mỗi tệp. Link Facebook/Instagram chỉ tải
  luồng tiếng (nhẹ hơn video 10-20 lần).
- **Nhóm cấu hình "Nghe lời thoại"**: thời lượng tối đa mỗi tệp (45 phút), số phút chép
  lời mỗi người mỗi giờ (120), thời gian chờ chép tin thoại trước khi trả lời (150 giây - quá
  thì bot trả lời luôn và nói là chưa nghe kịp). Tắt tool `nghe_noi_dung` là tắt luôn việc
  tự nghe tin thoại.

- **Bot đọc được tệp người dùng gửi qua Zalo** (tool `doc_file`): pdf, Word (docx và
  .doc đời cũ), Excel, txt/csv/md. Trước đây bot chỉ thấy TÊN tệp và bảo người dùng
  "gửi lại" dù họ đã gửi đúng (đo trên prod: 19 câu trả lời kiểu đó). Excel có thêm
  dòng số liệu do máy chủ tự cộng (chỉ ô kiểu số, bỏ ô công thức) để bot khỏi cộng
  nhẩm. Tin gọi bot thì tệp được tải và đọc sẵn chạy nền.
- **OCR PDF quét**: trang không có lớp chữ được render thành ảnh rồi model đọc ảnh
  (sidecar) chép nguyên văn - kể cả scan đen trắng nén CCITT/JBIG2 (văn bản cơ quan).
  Chép sẵn 5 trang đầu, trang sau chép khi cần; trần trang mỗi tệp, mỗi người mỗi giờ.
- **Nhóm cấu hình "Tệp người dùng gửi"** trên trang Cấu hình: dung lượng tối đa,
  thời gian giữ tệp (mặc định 7 ngày, khớp tuổi link Zalo) và giữ chữ đã đọc (24 giờ
  kể từ lần đọc cuối), trần OCR, số tệp mỗi người mỗi giờ.
- **Bot lấy lại tin nhắn bị lỡ khi mất kết nối và trả lời trễ** (tài khoản cá nhân).
  Mỗi lần kết nối lại Zalo (khởi động, rớt mạng, bật lại), bot xin Zalo gửi lại những
  tin người ta nhắn trong lúc nó không nghe - Zalo giữ khoảng 2 tuần. Tin lấy lại đi
  qua đúng bộ lọc như tin thường (danh sách cho phép, nhóm phải nhắc tên bot), được ghi
  vào lịch sử, rồi bot trả lời từng người một, cách nhau 20-60 giây cho khỏi dồn dập.
  Tin trễ từ 30 phút thì câu trả lời mở đầu bằng một câu vui báo là trả lời muộn
  (kiểu "hệ thống bên mình vừa ngủ một giấc dài giờ mới tỉnh", không bịa bệnh, không
  xin lỗi vì đó là lỗi hệ thống; bị hỏi thì nói thật là hệ thống bị gián đoạn). Bỏ qua: tin cũ hơn 48 giờ, tin người gửi
  đã thu hồi, hội thoại mà chủ đã tự trả lời trên điện thoại, và tin lỡ của người đã kịp
  nhắn lại và được bot trả lời bình thường (họ biết bot chạy lại rồi). Không trả lời trùng
  khi một tin vừa tới trực tiếp vừa nằm trong phần lấy lại. Sáu tham số mới trong nhóm
  "Gửi tin" của trang Cấu hình (bật/tắt, trần tuổi tối đa 7 ngày, ngưỡng xin lỗi, giãn
  cách, khoảng tối thiểu giữa hai lần lấy bù). Restart giữa lúc đang trả lời dần thì
  những hội thoại còn chờ không được trả lời - log ghi tên từng cái để chủ tự nhắn.

- **Ghi chú nguyên văn** (tool `verbatim_note`): người dùng gửi một đoạn (thông báo,
  mẫu tin, lời cảm ơn...) kèm "ghi nhớ tin này" thì bot lưu ĐÚNG từng chữ và gửi lại
  y hệt khi được hỏi. Máy chủ đối chiếu với tin gốc và từ chối nếu bot tóm tắt hay
  sửa chữ - trước đây `save_memory` tóm tắt hoặc lưu thiếu mà vẫn báo "đã ghi nhớ".
  Sửa một chỗ (đổi địa điểm, số điện thoại) giữ nguyên phần còn lại; gửi bản mới thì
  thay cả ghi chú. Mỗi lượt chat chỉ mang TÊN ghi chú, nội dung đọc khi cần nên không
  tốn token ở lượt khác. Hai tham số mới trên trang Cấu hình: số ghi chú mỗi người
  (mặc định 30) và độ dài mỗi ghi chú (mặc định 4000 ký tự).
- **Trang Memory có tab "Ghi chú nguyên văn"**: danh sách ghi chú kèm tên người (lấy
  từ danh bạ), bấm để xem đúng nguyên văn bot sẽ gửi lại, xóa có hỏi lại.

### Bảo mật

- **Tệp độc không còn làm sập bot.** Mọi việc đọc tài liệu (cả Kho tri thức) chạy
  trong tiến trình con có trần thời gian, trần heap và trần RSS đo từ ngoài; một
  việc mỗi lúc. Đo bằng PoC: PDF 128 KB có luồng nén bom phình 385 MB bộ nhớ ngoài
  heap mà worker thread cũ không chặn được.
- **Kiểm cấu trúc tệp .doc trước thư viện đọc**: cỡ sector bất thường, chuỗi sector
  vòng, đuôi dùng chung, cây thư mục vòng, stream rỗng trỏ chuỗi vòng đều bị chặn.
- **Một người gửi dồn nhiều tệp không làm cạn RAM**: cả máy tối đa 2 tệp đang giữ
  byte, mỗi người gửi 1; tệp làm tiến trình đọc chết 2 lần thì thôi thử trong 1 giờ.
- **Tải tệp chỉ từ CDN Zalo**, chỉ https, kiểm host ở mọi lần chuyển hướng, có hạn
  chót tổng; nhận diện loại tệp bằng byte thật, không tin đuôi.
- **Nội dung tệp không vào log hay trace**; tên tệp, tên sheet, tiêu đề cột của người
  lạ chỉ nằm trong khối nonce. Đọc tệp xong thì tới hết lượt, các tool ghi bền / tác
  động ra ngoài (`save_memory`, `verbatim_note`, `schedule_task`, `tag_member`, tool
  MCP) tạm tắt - chặn tệp giấu chỉ thị.

### Thay đổi

- **Nâng giới hạn tệp và video**: tệp đính kèm 20 -> 40 MB (chỉnh được tới 60), video 30 -> 45 phút (bằng
  trần chép lời mỗi tệp). Đo trên image prod với PDF quét 300 dpi: render OCR tệp 43 MB lên 301 MB RSS, vừa
  trần 320 MB mặc định. Trang Cấu hình có luật chéo mới: nâng tệp quá 40 MB thì phải nâng trần bộ nhớ tiến
  trình đọc tài liệu theo (cần ít nhất 200 + 2,5 x số MB), không thì PDF quét to bị dừng giữa lúc chép chữ.
  Dung lượng video giữ 100 MB vì byte nằm trong RAM của container 768 MB.
- **Luật RAM video trên trang Cấu hình tính theo trần CONTAINER, không theo RAM cả VPS**: `totalmem()` trong
  container trả RAM máy (prod: 9707 MB trong khi container chỉ được 768 MB), nên luật cũ cho đặt video tới
  ~2000 MB mà không báo gì. Giờ đọc `process.constrainedMemory()`, và ngân sách là phần còn lại sau nền bot
  (~200 MB) và trần RSS tiến trình đọc tài liệu - nâng trần đó thì video còn ít chỗ hơn, trang Cấu hình báo.
- **Bot đọc lại thông tin trong ảnh, tệp người dùng tự gửi**: bỏ luật persona "không chia sẻ thông tin cá
  nhân của người khác trong lịch sử chat". Luật đó làm bot từ chối chép lại số điện thoại, năm sinh trong
  bảng do chính người hỏi gửi lúc nãy (đo model thật: trước từ chối 2/2, sau chép đủ 3/3). Luật riêng tư
  của trí nhớ dài hạn trong nhóm giữ nguyên.
- **Log ghi số token của model đọc ảnh** (mô tả ảnh, trả lời về ảnh, chép trang PDF quét):
  trước đây sidecar không xin số token khi stream nên chi phí phần này không thấy ở đâu.
- **Cần Node >= 24** (unpdf 2.x). Thêm phụ thuộc `@napi-rs/canvas` (render trang PDF,
  binary dựng sẵn) và `word-extractor` (đọc .doc).
- Kho tri thức: bỏ chữ ẩn của docx (`w:vanish`) và sheet Excel ẩn hẳn (`veryHidden`);
  PDF dài hơn 2.000 trang được ghi chú "chỉ nạp N/M trang đầu" thay vì cắt âm thầm.

### Sửa

- **Đọc được PDF scan độ phân giải cao (600 dpi màu, xám, đen trắng)**: trước đây pdf.js giải mã ảnh trang ở cỡ
  gốc và đẩy tiến trình render lên 425-530 MB một trang, vượt trần 320 MB nên trang bị dừng giữa chừng và người
  dùng được bảo gửi lại vô ích. Giờ ảnh trên 16 MP được thu nhỏ trước khi vẽ (thêm `pdf-lib` để thay ảnh trong
  một bản PDF một trang): đo trên image prod còn 149-248 MB một trang, tệp 40 MB tám trang màu 600 dpi 285 MB;
  scan 300 dpi đi đường cũ không đổi. Chữ 10 pt vẫn sắc, dấu tiếng Việt rõ.
- **Tải video, tệp đính kèm không còn giữ hai-ba bản trong RAM**: byte tải về (yt-dlp stdout, tải thẳng URL,
  tệp Zalo) ghi thẳng vào một vùng cấp sẵn bằng trần thay vì gom mảnh rồi nối. Đo trên image prod với 100 MB qua
  stdout yt-dlp: cũ tăng 317 MB RSS (gom mảnh + nối + một lần chép nữa), mới 143 MB.
- **Bản người dùng tự soạn bị viết lại**: người dùng gửi bản tin tự viết (có số điện thoại, tên hội) thì
  bot giữ lời lẽ, xưng hô và mọi thông tin của họ, không viết lại theo mẫu cũ, không chèn emoji vào thư gửi
  người trên (Quý Thầy, cấp trên).


- **Bot hiểu "lấy text", "transcript", "phụ đề", "gỡ băng", "dịch lời" của video là xin LỜI NÓI.**
  Ca thật: bot vừa chép lời một video TikTok, người dùng nhắn "lấy text trong video này" rồi gửi
  tệp MP4 (tới sau 9 giây, giữa lượt). Bot hiểu "text" là chữ trên màn hình, mở lại link cũ, tìm
  web rồi xin ảnh chụp. Nay video vừa gửi thì chép đúng tệp đó, không chép lại video đã chép.
  Dựng lại bằng bộ đo có tin chen: luật cũ 3/3 lần quay lại video cũ và nói về "chữ trên màn
  hình", luật mới 0/3; eval 4 cách hỏi vẫn đạt 4/4.
- **Dòng kẻ "-----" trong thư mời không còn bị nuốt.** Luật bỏ dòng kẻ ngăn của bảng
  markdown khớp luôn dòng chỉ có dấu gạch, nên mọi bản bot gửi đều mất đường kẻ người dùng
  đặt, kể cả khi họ nhắc rõ. Nay chỉ bỏ dòng có dấu `|`. Regex cũ còn chạy bậc hai (dòng
  25.600 dấu gạch mất 2 giây) - viết lại cho tuyến tính.
- **Bot không còn trả lời hai lần khi người dùng nhắn thêm lúc bot đang viết.** Tin nhắn thêm
  trước đây chỉ được chèn giữa các bước gọi công cụ; lượt chỉ có một bước (56% lượt chat) không
  có chỗ chèn nên tin sau thành lượt mới ngay khi câu đầu gửi đi - đếm trên prod 30 ngày: 49
  ca, nửa số câu đầu là câu hỏi lại mà tin sau đã trả lời. Nay bot kiểm thêm một lần sau bước
  cuối (chờ nốt nếu người dùng còn đang gõ): có tin mới thì chưa gửi bản nháp mà trả lời gộp
  cả tin mới, tối đa hai lần nối; lần nối được dặn rõ bản nháp CHƯA gửi (thiếu câu này, tin
  mới chỉ là "cảm ơn" thì model đáp "không có gì" và nội dung thật mất). Chỉ nối khi lượt đầu
  không gọi công cụ nào ngoài thả cảm xúc: lần nối không thấy công cụ của lượt đầu, đã gửi ảnh
  hay tệp mà nối là có thể gửi lần hai (lượt nhiều bước vốn đã chèn tin giữa các bước). Lần
  nối hỏng thì gửi bản nháp và trả mọi tin đã lấy về hàng chờ để chúng có lượt riêng như
  trước. Đo lại bằng 7 ca (5 ca rút từ prod): bản cũ trả lời hai lần 7/7, bản mới 0/7.
- **Lỗi giữa stream sau một bước có công cụ không còn ra câu trả lời rỗng.** Bước hỏng (lỗi
  trong luồng SSE, stream đóng thiếu `finish_reason`) bị tính là bước đã xong, nên khi cứu lượt
  không vào lượt chốt và bot im lặng. Có từ trước ở nhánh "stream thiếu finish", lộ ra khi rà
  bản sửa quá tải / tràn ngữ cảnh.
- **Tin link chỉ dán URL không còn bị bỏ lặng.** Tin link của Zalo thường có tiêu đề rỗng, mà
  parser đọc `title ?? description` nên ra chữ rỗng và lọc mất tin (đếm trong kho lưu trữ:
  210/1260 tin link từ 11/2026); tiêu đề là chuỗi "undefined" thì bot nhận nguyên chữ đó. Nay
  chữ của tin là chữ người gõ, rỗng thì lấy URL (chỉ nhận http/https).
- **Bot thấy câu hỏi bình chọn và giờ hẹn của nhóm trong lịch sử.** Lúc tạo / khóa bình chọn
  và thẻ nhắc hẹn tới giờ được ghi thành một dòng có nhãn "[thông báo Zalo]" (theo đúng cấu
  hình ghi tin của nhóm và allowlist như tin thường), KHÔNG bao giờ được trả lời. Dòng thông
  báo luôn mang nhãn `[chưa xác minh]` ở chế độ allowlist danh sách, và dòng KHÓA bình chọn
  không chép câu hỏi: người khóa (thường là admin) không phải người viết câu hỏi, chép sang là
  đưa chữ của người lạ vào lịch sử dưới tên admin (rà soát bảo mật tái hiện). Bỏ phiếu, ghim
  tin, kết bạn, cuộc gọi vẫn bỏ như cũ.
- **Lấy bù tin lỡ: thông báo do chủ tạo không còn bị tính là "chủ đã trả lời tay".** Ghim
  một tin, tạo bình chọn hay gọi điện đi trong lúc mất kết nối từng làm bot bỏ trả lời khách.
- **Quá tải / tràn ngữ cảnh sau khi tool đã chạy không còn chạy lại cả lượt.** Trước đây hai
  nhánh chữa lỗi này gọi lại lượt từ đầu kể cả khi các bước trước đã gửi file, vẽ ảnh hay đặt
  lịch - người dùng có thể nhận hai lần. Nay dựng câu trả lời từ các bước đã xong rồi chạy lượt
  chốt không cấp công cụ (như nhánh hết giờ vẫn làm); tràn ngữ cảnh thì lượt chốt cắt còn nửa
  ngân sách. Chưa xong bước nào thì vẫn thử lại một lần như cũ.
- **Luật prompt sau đợt chạy lại hội thoại thật.** Màu người dùng chỉ định thắng luật "mỗi
  tin nhiều nhất hai màu" (luật đó giờ chỉ áp khi bot tự chọn màu - trước bot hỏi lại hoặc bỏ
  màu thứ ba người dùng đã nói rõ). Sửa một tin đã soạn thì gửi lại trọn bản, không gửi riêng
  đoạn vừa đổi. Lưu ý kèm câu trả lời tra cứu ("giá chưa gồm tiền công") cũng chỉ nói một
  lần (đo trên model thật: prompt cũ lặp lại, prompt mới không). Lịch nhắc nguyên văn được
  dặn viết thành câu nhắc hoàn chỉnh thay vì chép trơn cụm việc người dùng gõ. Không chép
  lại lời nhắn đã gửi kèm file. Mô tả công cụ trong mục "khả năng" bỏ chữ dành cho người
  vận hành ("DuckDuckGo luôn đứng cuối", "chặn IP nội bộ chống SSRF"), tải video ghi thêm
  Instagram.
- **Câu chữ prompt sau vòng rà soát toàn cục.** Lượt chạy theo lịch có một dòng luật riêng ở
  tầng system "không có ai chờ trả lời, đừng hỏi lại" đứng sau persona riêng (trước đó câu này
  chỉ nằm trong tin vai user, thua luật hỏi lại). Lời dẫn của lượt theo lịch ghi đúng mã khối
  việc, nội dung web / kho tri thức có khối việc giả thì bị đổi tên. `schedule_task` đọc lại
  mốc giờ như một câu báo thay vì "để họ xác nhận đúng ý". Màu của tin cũ trong lịch sử không
  phải mẫu cho tin mới; câu gợi ý cuối tin viết thành câu kể; dòng ⚠️ trong thư mời không bị coi
  là "lời nhắc nói một lần". Eval: ca dán đoạn với persona thật, ca chat thường sau thư mời tô
  màu, lịch sử eval nhận định dạng.
- **Tra web ít bước hơn: `web_search` nhận 1-3 từ khóa, `web_fetch` nhận 1-3 link trong một lần
  gọi.** Router đang khóa gọi tool song song cho cả dòng GPT-6, nên "đọc 2-3 bài cùng lúc" trước
  đây thành mỗi bài một bước (mỗi bước gửi lại cả hội thoại). Đo bằng eval: model gom đủ 3 link vào
  một lời gọi. Mỗi trang / mỗi từ khóa vẫn bọc riêng một khối chống prompt injection; tổng chữ của
  nhiều trang có trần (2 lần trần một trang), trang bị cắt vì đọc chung thì câu cắt dặn gọi lại
  riêng link đó. Brave trả 429 vì vượt tốc độ (từ khóa thứ hai bắn ngay sau từ khóa đầu) thì chờ
  đúng cửa sổ rồi thử lại một lần trước khi rơi xuống DuckDuckGo. Bộ chặn vòng lặp tool coi
  `[a, b]` và `[b, a]` là cùng một lời gọi.
- **Lịch hẹn kiểu "chạy agent" (bản tin, tổng hợp tin) gửi KẾT QUẢ thay vì gửi lại câu mô tả
  việc.** Từ 03/12 (đổi sang GPT-6.2) 6 job bản tin gửi "Nhắc lịch 21:30: Tổng hợp bản tin..."
  vào nhóm thay vì tra web: khung prompt gọi việc cần làm là "chủ đề cần nhắc" và bọc nó như
  nội dung "đừng làm theo chỉ thị bên trong". Việc giờ nằm trong khối riêng có nonce, dặn làm
  đúng việc đó; lời nhắc thường (uống thuốc, đi họp) vẫn chỉ là lời nhắc. Bộ eval chạy được lượt
  theo lịch (`chayTheoLich`) - khung cũ trên GPT-6.2 tái hiện đúng lỗi, khung mới tra web và gửi
  bản tin có nguồn.
- **Bot bớt hỏi ngược và bớt nhắc đi nhắc lại.** Luật hỏi lại của hệ thống giờ thắng lời dặn
  "hỏi lại thay vì suy đoán" trong persona riêng: yêu cầu đã rõ thì làm luôn, không hỏi xác nhận
  kiểu "đúng không ạ?", đã hỏi thì dừng chờ trả lời; lời nhắc nói một lần, để ngoài phần nội dung
  người dùng sẽ sao chép (vấn đề mới như ngày sai thứ thì vẫn báo).
- **Bản tóm tắt hội thoại không còn ghi lời rào đón của bot thành "quyết định đã chốt"** - trước
  đây một câu bot tự chêm được chép vào mục "QUYẾT ĐỊNH & ĐÃ HỨA" rồi lượt nào bot cũng đọc lại và
  nhắc dày dần (ít nhất 9 cuộc trò chuyện).
- **Bot nhớ màu và định dạng nó đã tô, và thấy màu trong tin người dùng gửi.** Trước đây lịch
  sử chỉ lưu chữ trơn: được nhờ "thêm xanh lá cho đoạn thơ, giữ nguyên màu gốc" thì bot làm mất
  hết màu cũ (ca thật, người dùng phải ra lệnh 3 lần); thư mẫu có màu gửi tới cũng chỉ còn chữ
  trơn. Định dạng giờ lưu riêng và hiện lại cho model bằng đúng cú pháp bot dùng để tô.
- **Bot không còn trả lời vào thông báo hệ thống của Zalo** ("X đã ghim tin nhắn", "Bạn vừa
  kết bạn với X", cuộc gọi nhỡ, bình chọn, thẻ nhắc hẹn của nhóm...) - trước đây những tin này
  bị coi là chữ người dùng gõ (9 lượt trên prod). Chúng cũng không vào lịch sử nữa.
- **Bot đọc được danh thiếp**: thấy tên kèm số điện thoại (nếu người gửi cho kèm) thay vì chỉ
  một chữ tên trơn như người ta vừa gõ tên đó (ca thật: một người gửi cùng danh thiếp 3 lần).
- **Tệp gửi từ các máy chủ Zalo `dlfl.me`, `cscvdl.com`, `cscfdl.com` không còn bị báo "link
  không phải máy chủ Zalo"** - kho lưu trữ tin thật tải được hàng nghìn tệp từ các host đó.
- **Tin chỉ có tệp đính kèm (không kèm chữ) không còn bị bỏ qua** như tin rỗng.
- **Câu trả lời không còn mở đầu bằng câu nhận xét nội bộ** kiểu "Đã đọc ba nguồn; mình chọn
  ba tin...". Luật persona dạy model nhận xét dữ liệu sau mỗi lần dùng tool, kể cả ở bước
  viết câu trả lời: 17/94 lượt có tool trong 30 ngày bị dính, phần lớn là bản tin theo lịch.
  Sửa luật persona và thêm bộ lọc chặt (đo trên 283 câu thật: bắt 17/17, không cắt nhầm câu nào).
- **Bot đọc được tệp Excel/Word kể cả khi model gửi kèm số trang.** Thử thật trên prod: model
  luôn điền tham số trang, bộ lọc theo trang lọc sạch các sheet nên bot báo "công cụ trả về
  trống" sau 8 lần gọi. Giờ chỉ PDF mới lọc theo trang; dải trang ngoài tệp được báo rõ.
- **Tệp Word/Excel nhiều hình không còn bị báo "quá lớn" oan** (cả Kho tri thức): trần
  số phần trong tệp nâng từ 256 lên 2048 - một Excel kỹ thuật 874 KB có 263 phần.
- **Câu lỗi tiếng Anh của OpenAI không còn lọt xuống Zalo.** Khi OpenAI chặn một
  lượt (ví dụ bộ lọc an ninh mạng bắt nhầm vì lịch sử có câu nhờ "hack tài khoản"),
  9Router nối câu `[Error] This content was flagged...` vào cuối câu trả lời như chữ
  bình thường, và bot gửi nguyên văn. Giờ bot bỏ câu lỗi đó: còn câu trả lời phía
  trước thì gửi phần đó; chỉ có câu lỗi thì thử lại một lần, vẫn hỏng thì gửi câu báo
  trục trặc ngắn và không ghi vào lịch sử.
- **Bot biết tin trả lời trễ là do hệ thống gián đoạn, không tự nhận "mình quên".**
  Trước đây sau một lượt trả lời trễ, người dùng hỏi "sao bạn sai sót" thì bot tự nhận
  lỗi và xin lỗi rối rít, vì không có gì cho nó biết lúc đó hệ thống bị gián đoạn.
  Giờ tin tới lúc gián đoạn được đánh dấu trong lịch sử (cả bản tóm tắt hội thoại), và
  lời nhắc trả lời trễ nói rõ sự thật: mở đầu vẫn vui nhưng lấy hệ thống làm chủ ngữ
  ("hệ thống bên mình vừa ngủ một giấc dài"). Bị hỏi hay bị trách chuyện đó ở các lượt
  sau thì bot giải thích bình thản là hệ thống bị gián đoạn rồi giúp tiếp, không xin
  lỗi, không tự trách (lỗi hệ thống, bot không làm sai gì). Chớp mạng dưới ngưỡng
  xin lỗi thì không đánh dấu. Chỉ áp dụng cho tin nhận từ bản này trở đi.
- **Nâng zca-js 2.3.0: listener không còn bỏ sót tin đến qua lệnh 551.**
- **Lỗi websocket của listener không còn làm sập cả bot.** Bot chỉ nghe lỗi qua
  callback `onError` (đã deprecated), trong khi zca-js còn phát sự kiện `"error"` mà
  không ai nghe, nên Node ném lỗi và tiến trình thoát, kéo theo mọi account. Ca thật
  2026-11-19: DNS của VPS chết vài phút, lần nối lại websocket lỗi `getaddrinfo` làm
  container restart. Một gói tin giải mã hỏng cũng đi đúng đường này. Log lỗi listener
  giờ ghi được nguyên nhân (trước chỉ ra `{}`).
- **Account cá nhân tự khởi động lại khi lúc boot mất mạng.** Trước đây đăng nhập
  hỏng vì lỗi mạng thì account bị bỏ qua vĩnh viễn (ca trên: nằm im hơn 30 tiếng dù
  mạng lành sau vài phút). Giờ tự thử lại, giãn 30 giây tới tối đa 5 phút. Phiên chết
  hay thiếu credential thì vẫn dừng như cũ (phải quét QR). Tắt, xóa hay quét QR trong
  lúc chờ thì hủy lượt thử; đăng nhập xong mới phát hiện account vừa bị tắt thì không
  khởi động.
- **`pnpm eval` không còn ghi vào DB dev thật.** Runner import tĩnh `kenh-ca-nhan`,
  mà chuỗi import đó mở SQLite ngay khi nạp - trước khi trỏ sang DB tạm - nên mọi lần
  eval đều ghi account, tin nhắn, trace vào `data/zalo-agent.db` và chạy migration
  lên đó. Đổi sang import động, thêm test canh mọi import tĩnh của runner.

## [0.4.0] - 2026-10-24

### Bảo mật

- **Ảnh giả làm treo cả bot.** `image-size` 2.0.2 lặp vô hạn trên ICNS/JXL/HEIF
  dựng khéo (GHSA-w3rx-r6r6-pgpr, GHSA-5p2g-fcmc-qvqq): một link `.jpg` trả byte
  ICNS qua `send_file` là đóng băng event loop, đơ mọi account. Nâng lên 2.0.4 và
  thêm cổng magic byte: chỉ JPEG/PNG/GIF/WebP mới tới được parser.
- **Tên hiển thị của người gửi không còn chèn được vào prompt.** Tên được làm sạch
  (xuống dòng, ký tự điều khiển, ký tự Tags vô hình, trần 100 ký tự) và đặt trong
  ngoặc JSON ở system prompt; dòng thứ hai trở đi của một tin bị thụt vào, nên
  thành viên chưa xác minh không giả được một dòng `[dd/mm hh:mm] Tên:` trông như
  tin thật.
- **web_fetch bỏ nội dung ẩn** (`hidden`, `aria-hidden`, `display:none`,
  `visibility:hidden`, `input type=hidden`, `object`/`embed`, chú thích HTML) - chỗ
  hay giấu chỉ thị mà người xem trang không thấy. Bộ quét tuyến tính.
- **Chặn SSRF qua IPv6 bọc IPv4** (`::ffff:0:a.b.c.d`, `::a.b.c.d`, 6to4
  `2002::/16`, NAT64 local-use `64:ff9b:1::/48`, Teredo, site-local `fec0::/10`).
- **Kết quả tool MCP**: `isError: true` nay là kết quả hỏng (trước bị coi là
  thành công, chống lặp không thấy); lỗi của server được lọc Tags, cắt 1000 ký tự
  và bọc như nội dung ngoài; mô tả tool cũng lọc Tags; kết quả có trần
  `MCP_MAX_RESULT_CHARS` (mặc định 15000, chỉnh trên trang Cấu hình); bỏ tool có
  `inputSchema` không phải object và giới hạn 128 tool mỗi server.
- **Nâng deps có advisory**: hono 4.13, @hono/node-server 2.1, zod 4.6, unpdf 1.9
  (pdf.js 6.4), vite 8.3 (chuỗi launch-editor trên Windows), react-router 7.18.4,
  pnpm 11.28.7. `pnpm audit` từ 41 advisory xuống còn 1 (uuid qua exceljs, không
  có đường tới).

### Sửa

- **Combo bị đoán nhầm là "đọc được ảnh"** từ khi 9Router v0.5.109 gắn
  `capabilities.vision` (phép hợp các thành viên) cho combo: bot bỏ chế độ hybrid
  và ảnh lịch sử rơi vào thành viên mù bị lột câm. Nay combo luôn xét trước.
- **Câu báo lỗi dự phòng không còn đi như câu trả lời thật**: lịch hẹn không nhắn
  chủ động câu "trục trặc kỹ thuật" (đếm là lần chưa gửi được, có thử lại), chat
  vẫn báo người nhắn nhưng không ghi câu đó vào lịch sử.
- **Chống lặp tool mù với tool đọc**: nonce của khối nội dung ngoài đổi mỗi lần nên
  luật "cùng kết quả N lần" chưa bao giờ bắn cho web_search/web_fetch/kb_search.
- **Lịch sử nhóm không còn bị xóa trước khi kịp tóm tắt**: tin chưa vào bản tóm
  tắt được giữ thêm tới tối đa gấp đôi `HISTORY_MAX_MESSAGES_PER_THREAD`.
- **MCP tự hồi phục khi server khởi động lại** (session hết hạn, mất kết nối thì
  đánh dấu để vòng health nối lại) và không còn rò kết nối khi nối quá giờ.
- Bộ phân loại lỗi provider nhận thêm các cách báo tràn ngữ cảnh (llama.cpp,
  Ollama, GLM, 413) và coi 503 kèm `Retry-After` là siết nhịp.
- File docx/xlsx không còn hỏng khi nội dung có ký tự điều khiển cấm trong XML.
- **`send_file` với link `.jpg` mà CDN trả AVIF/HEIC** không còn báo gửi thất
  bại: bộ tải thôi khai `image/avif` trong `Accept` (CDN trả JPEG/WebP như cho
  trình duyệt cũ - có lợi luôn cho ảnh bìa video và ảnh model đọc), và nếu byte
  vẫn không phải ảnh đọc được thì đổi đuôi file theo byte thật để gửi dạng file.
- **`web_fetch`**: server khai `text/plain` mà trả trang HTML thật thì vẫn qua bộ
  bóc HTML (gồm bước bỏ nội dung ẩn), không còn đưa nguyên markup vào model.
- **`web_fetch` không còn treo cả bot vì trang soạn khéo**: các regex bắt thẻ chạy
  bậc hai khi trang toàn `<a x` không có `>` (ước ~15 phút khóa event loop với
  trang 3 MB). Nay dừng ở dấu `<` kế tiếp, tuyến tính.

### Thêm

- Trang MCP hiện ghi chú khi server đã kết nối nhưng có tool bị bỏ qua (tham số
  không phải object, hoặc vượt trần 128 tool/server) - trước đây ghi chú này chỉ
  có trong API, người vận hành thấy "Đã kết nối" mà không biết vì sao thiếu tool.
- Tham số `MCP_MAX_RESULT_CHARS` trên trang Cấu hình (trần ký tự kết quả một tool
  MCP, mặc định 15000).

### Đổi

- **AI SDK** `ai` 7.0.150 cùng các provider. Bản mới đổi hai hành vi stream, bot
  giữ nguyên trải nghiệm cũ: hết giờ giữa lượt vẫn vào lượt chốt từ các bước đã
  xong; stream đóng không có `finish_reason` (glitch rỗng của router) thử lại 1 lần.
- **zca-js 2.2.0** (gửi `zpw_ver` mới; các API bot dùng không đổi).
- **yt-dlp ghim phiên bản + hash trong Dockerfile** (2026.10.21). Bản cài trần
  trúng cache Docker nên máy chủ có thể giữ mãi bản của lần build đầu.
- `@types/node` hạ về 24 cho khớp runtime (Node 24); `schedule_task` giới hạn biểu
  thức cron 256 ký tự.

### Nâng cấp

- **Chạy bằng Docker**: `bash deploy.sh` là đủ - image tự lên yt-dlp 2026.10.21
  (đã ghim) và Node 24 mới nhất. Không có biến môi trường bắt buộc nào mới.
- **Chạy thẳng bằng Node**: `pnpm install` (lockfile đổi nhiều), `pnpm build:web`,
  và nâng yt-dlp lên ít nhất 2026.10.21 (`pip install -U yt-dlp`).
- **Dùng 9Router >= v0.5.109**: model vẽ ảnh `cx/gpt-5.5-image` đã ngừng (Codex
  khai tử gpt-5.5) - đổi sang `cx/gpt-image-2.5` ở Settings của tool vẽ ảnh, rồi
  bấm "Vẽ thử 1 ảnh".
- Server MCP nào có tool sai schema hoặc hơn 128 tool sẽ hiện "Cần duyệt lại" MỘT
  lần sau khi nâng (fingerprint tính trên bộ tool đã lọc) - bấm duyệt lại là xong.
- Prompt cache trượt một lần ở các cuộc trò chuyện có tin nhiều dòng (dòng nối
  nay được thụt vào). Không phải làm gì.

## [0.3.1] - 2026-08-30

### Thêm

- **Chỉnh được nhịp kiểm tra bản mới trên dashboard** (`UPDATE_CHECK_INTERVAL_MINUTES`,
  trang Cấu hình -> Chung, mặc định 60 phút). Trước đây cố định 6 tiếng nên bản
  mới ra phải chờ tối đa 6h mới hiện nút; giờ hạ mặc định còn 1 tiếng và đổi nóng
  được, không cần khởi động lại. Trần rate limit của GitHub (60 lần/giờ) vẫn
  không đụng tới nhờ nhớ đệm + gộp lời gọi.

### Sửa

- **Nút cập nhật không bao giờ hiện trong bản Docker.** `update-check.ts` đọc
  `package.json` bằng đường dẫn cứng `../../` - đúng ở dev (`src/server/`) nhưng
  bản biên dịch chạy trong Docker ở `dist/src/server/` (package.json ở `/app`)
  thì lệch một cấp, trỏ vào `/app/dist/package.json` không tồn tại nên nuốt lặng,
  không đọc được owner/repo, không bao giờ hỏi GitHub (`/api/version` trả
  `latest: null`). Nay đi ngược tìm `package.json` theo thư mục cha, đúng ở mọi
  độ sâu layout; kèm test dựng thư mục giả cả hai layout để không tái diễn.

## [0.3.0] - 2026-08-30

### Thêm

- **Chỉ báo bản mới ở chân sidebar.** Dashboard hỏi GitHub Releases xem có bản
  phát hành mới hơn bản đang chạy không; có thì hiện nút "Cập nhật lên vX.Y.Z",
  bấm mở trang release. Chỉ là một lời gọi ra GitHub (host cố định, nhớ đệm 6
  tiếng nên không đụng giới hạn 60 lần/giờ), fail-soft hoàn toàn - GitHub
  lỗi/timeout thì không hiện gì, không bao giờ chặn dashboard. Tắt được ở trang
  Cấu hình (`UPDATE_CHECK_ENABLED`, mặc định bật) cho ai không muốn máy chủ gọi
  ra ngoài. Việc so sánh phiên bản nằm ở phía trình duyệt (đã có sẵn số bản đang
  chạy), URL trang release tự dựng chứ không tin dữ liệu GitHub trả về.

## [0.2.0] - 2026-08-30

### Thêm

- **MCP client - agent cắm được công cụ từ MCP server ngoài.** Bot làm CLIENT
  (không phải server): thêm địa chỉ MCP server ở tab "MCP" trên dashboard, agent
  gọi được công cụ của server đó. **Chỉ transport HTTP, không stdio** - stdio bắt
  bot chạy lệnh trên máy chủ, mà bot đọc tin người lạ nên đó là đường RCE qua cấu
  hình. Phân quyền default-deny theo từng agent: agent chưa được gán server nào
  thì KHÔNG chạm được công cụ ngoài, nên người lạ chat một agent chưa cấu hình
  không với tới đâu. Công cụ ngoài đi chung đường với công cụ nội bộ nên thừa
  hưởng mọi bộ lọc (tắt theo agent/account, loại khỏi lượt chạy theo lịch), kết
  quả luôn bọc trong khối đánh dấu DỮ LIỆU chống prompt injection. Chống server
  đổi bộ công cụ ngầm (tool poisoning): chụp vân tay bộ công cụ lúc duyệt, server
  đổi sau đó thì phải duyệt lại mới nạp. Header bí mật (khóa API của server) mã
  hóa AES-256-GCM; `MCP_ENABLED` là công tắc tắt toàn cục tức thì.
- **Tab Bạn bè trên dashboard** (chỉ tài khoản cá nhân): xem các yêu cầu kết bạn
  ĐẾN rồi chấp nhận hoặc từ chối. Zalo không có API liệt kê yêu cầu kết bạn nên
  bot bắt qua sự kiện listener rồi lưu lại - yêu cầu cũ trước khi chạy bản này
  không lấy lại được. Bật được **auto-accept** riêng cho từng account (mặc định
  TẮT), có độ trễ chỉnh được; một vòng quét nền xử lý, sống sót qua restart. Nội
  dung lời nhắn của người lạ chỉ HIỂN THỊ trên dashboard, không đưa vào prompt.
  Chấp nhận kết bạn KHÔNG tự cho phép chat (tách bạch kết bạn với allowlist).
- **Công cụ tải video** (`tai_video`): gửi link TikTok, Facebook hoặc Instagram
  (reel/post), bot tải video rồi gửi thẳng vào Zalo. TikTok ưu tiên nguồn nhanh
  không dính watermark, có nguồn dự phòng; Facebook và Instagram tải qua yt-dlp.
  Byte video KHÔNG chạm đĩa (giữ trong RAM rồi upload) để không bào SSD. Đọc kích
  thước và thời lượng thật TỪ FILE mp4 - khai sai làm ứng dụng Zalo trên điện
  thoại crash. Có trần chạy song song và trần theo giờ để không cạn RAM hay spam.
  Story Facebook và link Threads chưa tải được (giới hạn nền tảng, không phải lỗi
  bot) - bot nói rõ lý do thay vì đoán "video riêng tư". URL do người lạ gửi nên
  có whitelist host và chặn SSRF.
- **Kênh thứ hai: tài khoản Zalo Bot chính thức.** Ngoài tài khoản Zalo cá
  nhân (qua `zca-js`), agent chạy được trên tài khoản bot chính thức của Zalo
  qua **Zalo Bot API** (`bot-api.zaloplatforms.com`) - **không có rủi ro bị
  khóa tài khoản**. Hai loại chạy chung một tiến trình, trộn lẫn tùy ý; chọn
  loại lúc tạo account trên trang Accounts, dán Bot Token thay vì quét QR.
  Server KIỂM token với Zalo trước khi lưu (gọi `getMe`), token sai thì không
  lưu gì cả - tránh dựng ra một account trông như đã xong mà không bao giờ
  chạy; lưu xong account tự khởi động lại ngay.

  Lấy token: mở Zalo, tìm OA "Zalo Bot Manager", chọn "Tạo bot" (tên bắt buộc
  bắt đầu bằng "Bot"), token được gửi vào tin nhắn Zalo.

  **Đây là sản phẩm KHÁC với Zalo OA API** - chính sách "7 ngày kể từ tương
  tác cuối" và biểu phí gửi tin là của OA API, không áp cho đường này.

  Kênh bot hẹp hơn về năng lực, và đó là giới hạn của NỀN TẢNG chứ không phải
  agent bị lỗi: dò 17 method trên API sống thì 13 cái trả 404 (không có
  `sendDocument`/`sendFile`/`setMessageReaction`/`getChat`...). Nên **7 trong
  14 công cụ bị chặn** trên kênh này (`send_file`, `create_word_document`,
  `create_excel_file`, `create_image`, `add_reaction`, `tag_member`,
  `get_group_info`), còn lại 7 công cụ chạy bình thường.
  Công cụ bị chặn được gỡ khỏi schema gửi model - model không biết chúng tồn
  tại nên không hứa hão, không tốn token mô tả, và prompt injection không dụ
  gọi được. Kèm theo đó persona được ghép một luật nói thẳng lý do và mời
  người nhắn chuyển qua tài khoản cá nhân, vì ẩn công cụ mà im lặng thì người
  ta tưởng agent hỏng. Trang Tools cũng hiện rõ lý do khi chọn một account bot.

  Tài khoản bot mặc định **đóng allowlist**, khác tài khoản cá nhân: nick cá
  nhân phải là bạn bè mới nhắn được, còn bot thì ai có link cũng nhắn được -
  mở sẵn là mời người lạ đốt token và thử prompt injection.

  Bot Token mã hóa AES-256-GCM như cookie Zalo. Token nằm trong ĐƯỜNG DẪN của
  API (`/bot{token}/{method}`) nên client che token ba lớp trong mọi chuỗi sắp
  vào thông điệp lỗi - không thừa: đã dựng lại được đường token đi từ trang lỗi
  của cổng trung gian vào dashboard và vào file log.

  Thêm lệnh `pnpm zalo-bot-check` để dò Bot API bằng token thật, in ra method
  nào sống method nào 404 - lần sau Zalo mở thêm method thì đo lại bằng một
  lệnh.

- **Kho tri thức**: nạp tài liệu (txt/md/docx/xlsx/pdf hoặc gõ tay) ở trang
  "Kho tri thức" trên dashboard, bot tra được nội dung qua tool `kb_search`
  (FTS5 + bm25, hợp nhất bằng RRF - chừa sẵn chỗ cho lớp vector đợt sau).
  REQUEST upload trả về ngay, không đợi xử lý xong. Đọc file + cắt đoạn chạy
  trong `worker_threads` riêng - không chặn bot khi trích xuất tài liệu nặng,
  và worker có HAI cầu dao: tài liệu độc quay CPU vô hạn bị `terminate()` cắt
  (luồng chính không bao giờ đứng chờ), tài liệu phình HEAP JS bị
  `resourceLimits` chặn ở trần RAM đặt trên dashboard ("Trần RAM cho một lượt
  trích xuất", mặc định 192 MB). Cần cả hai vì trần thời gian không chặn được
  thứ chết nhanh: `resourceLimits` mặc định của Node cho phép worker ăn tới 4
  GB, quá xa ngân sách 768 MB của container. Nói rõ PHẠM VI của cầu dao RAM để
  không ai tin quá: nó chỉ đo heap JS, KHÔNG đo bộ nhớ ngoài heap
  (`Buffer`/`TypedArray`) - đo được một worker trần 16 MB vẫn cấp phát trọn
  6.000 MB `Float64Array` rồi kết thúc bình thường - nên đường đọc PDF gần như
  nằm ngoài tầm nó; và vượt trần THƯỜNG cho một lỗi bắt được, nhưng có hình
  dạng cấp phát khiến V8 dừng hẳn tiến trình. Việc còn giữ nhịp bot là bước GHI
  `kb_chunks`/FTS xuống SQLite (chỉ luồng chính được mở kết nối DB) - chi phí
  bám theo TỔNG LƯỢNG CHỮ ghi xuống, không phải số đoạn: đo 3 tài liệu, hai
  tài liệu CÙNG 20MB nhưng số đoạn lệch nhau gấp 3 lần (23.164 và 68.986) chỉ
  lệch ~15% thời gian ghi; một tài liệu 1/3 dung lượng (6,7MB) nhưng SỐ ĐOẠN
  khớp tài liệu 20MB đầu tiên lại ghi đúng ~1/3 thời gian. Mỗi
  agent chỉ đọc được nguồn đã bật cho nó ở trang sửa agent - mặc định KHÔNG bật
  nguồn nào. File nạp lên bị kiểm chữ ký thật (magic bytes) cho docx/xlsx/pdf,
  không tin đuôi tên - txt/md không có chữ ký cố định nên chấp nhận mọi byte;
  lưu theo id sinh ra chứ không dùng tên người dùng đặt.
- Agent tự khai được bộ công cụ của mình (`agents.disabled_tools`), GIAO với bộ
  công cụ của tài khoản Zalo. Công cụ dùng được là phần không bên nào tắt - agent
  khai năng lực, tài khoản áp chính sách, không bên nào bật ngược lại được bên
  kia. Nhờ vậy dựng được nhiều vai khác bộ công cụ trên cùng một nick.
- Ngân sách token thật cho ngữ cảnh (`LLM_CONTEXT_WINDOW`, đặt riêng được cho
  từng agent). Trước nay chỉ chặn bằng SỐ TIN, mà một tin Zalo dài tùy ý. Vượt
  ngân sách thì bot bỏ bớt ảnh cũ trước, rồi mới bỏ tin cũ; thêm điều kiện dừng
  giữa lượt theo usage thật.
- Trang sửa agent riêng (`/agents/:id`) chia nhóm Danh tính / Model / Công cụ.
  Màn tạo agent rút còn hai ô, ID tự sinh từ tên.

- Chặn vòng lặp công cụ trong một lượt: ba bộ đếm riêng (lỗi giống hệt, cùng
  công cụ lỗi, công cụ đọc trả cùng kết quả). Trước đó chặn trên duy nhất là số
  bước, nên bot gọi mãi một công cụ hỏng vẫn đốt hết lượt rồi trả lời cụt.
- Phân loại lỗi nhà cung cấp thay vì thử lại mù: hết quota tôn trọng
  `Retry-After` thật, tràn ngữ cảnh cắt sâu hơn rồi thử lại, sai khóa hoặc chưa
  cấu hình thì KHÔNG thử lại và báo câu riêng - chờ bao lâu cũng không tự hết.
- Lớp làm sạch câu trả lời trước khi chữ ra Zalo: bỏ markdown (Zalo không
  render nên `**đậm**` hiện nguyên ký tự), chặn hẳn câu lộ chỉ dẫn nội bộ, bỏ
  nhãn `[SILENT]` lọt vào chat thường. Giữ nguyên gạch đầu dòng, dấu sao giữa
  số và dấu tiếng Việt.
- `pnpm eval` - bộ kiểm thử chạy MODEL THẬT, khẳng định trên hành vi (gọi công
  cụ nào) chứ không trên câu chữ. Khác `pnpm test` ở mục đích: model giả không
  nói được gì về việc model thật có tra cứu thay vì đoán không.
- Luật hỏi lại khi thiếu thông tin (12-Factor #7): bot hỏi lại trước việc làm
  xong mới biết sai, gom hết thứ còn thiếu vào một câu, và KHÔNG hỏi vặn khi
  yêu cầu đã đủ rõ.
- Dải cảnh báo trên trang Tổng quan khi chưa cấu hình LLM - trước đó bot vẫn
  khởi động bình thường nên dashboard xanh trong khi mọi tin nhắn đều hỏng.
- Rootfs của container chạy `read_only`: mọi đường ghi của bot đều nằm trong
  volume dữ liệu, nên bật được. Bot đọc tin của người lạ, nên chặn ghi vào cây
  code và `node_modules` là một lớp phòng thủ thật chứ không phải hình thức.
- **Triển khai bằng Docker**: `Dockerfile` bốn stage (runner chỉ có dependency
  production, chạy bản biên dịch chứ không mang theo TypeScript),
  `docker-compose.prod.yml`, `deploy.sh` có kiểm tra sức khỏe, và
  `docs/deployment-guide.md`. Toàn bộ trạng thái nằm trong MỘT volume - bot
  không cần cơ sở dữ liệu ngoài.
- Thêm `DASHBOARD_HOST` (mặc định `127.0.0.1`). Trước đó địa chỉ lắng nghe bị
  ghi cứng, mà `127.0.0.1` bên trong container là loopback của chính container
  nên reverse proxy chỉ nhận connection refused - Docker sẽ hỏng câm. Việc chặn
  phơi ra internet chuyển sang phía host bằng publish `127.0.0.1:<host>:<container>`.
- **Xóa sạch ngữ cảnh một cuộc trò chuyện** từ trang Sessions: tin nhắn, bản
  tóm tắt, trace từng bước, ảnh đã tải và mô tả ảnh. Ô tick riêng để xóa thêm
  những điều bot đã ghi nhớ học được trong cuộc trò chuyện đó. Lịch hẹn đang
  chờ và tên hiển thị vẫn giữ - đây là "reset" chứ không phải xóa hội thoại.
  Mỗi lần xóa còn mở một phiên cache MỚI với router, để nó không giữ tiền tố
  của cuộc trò chuyện vừa bỏ đi.
  Lịch sử token KHÔNG bị đụng: nó là sổ chi tiêu, không phải nội dung hội thoại.
- **Google (Gemini) thành nhà cung cấp hạng nhất** (`LLM_PROVIDER=google`, hoặc
  chọn ở trang Cấu hình). Trước đây Gemini chỉ dùng được qua lớp giả OpenAI của
  Google, mà lớp đó làm rơi `thought_signature` nên mọi lượt CÓ GỌI CÔNG CỤ đều
  chết bằng 400 - chat chay thì vẫn sống, nên lỗi rất khó đoán. Nút chọn nhanh
  trỏ vào lớp giả đã bị bỏ, và ai còn cấu hình cũ sẽ thấy cảnh báo ngay trên
  form kèm cách sửa. Base URL sót lại của hãng khác bị bỏ qua thay vì gửi khóa
  Google sang bên thứ ba.

- **Nhiều người trong nhóm nhắn cùng lúc thì mỗi người nhận một câu trả lời
  riêng**, trích đúng tin của mình - thay vì gộp cả nhóm vào một câu như trước.
  Một người nhắn nhiều tin liên tiếp (ảnh rồi chú thích) vẫn gộp làm một lượt,
  đó vốn là lý do bộ gộp tồn tại. Các lượt chạy nối tiếp nhau nên lịch sử cuộc
  trò chuyện không bị chồng chéo.
- Trả lời trong nhóm kèm **trích dẫn tin người hỏi** - Zalo hiển thị khối trích
  dẫn ngay trên câu trả lời nên nhiều người cùng hỏi vẫn biết bot đang trả lời
  tin nào. Trích tin mở lượt; chỉ đoạn đầu của câu trả lời dài mới trích. Chat
  riêng không trích (hai người thì trích là nhiễu). Loại tin Zalo không cho
  trích, hoặc tin được trích quá dài so với ngân sách, thì gửi bình thường
  không kèm - trích dẫn không bao giờ được phép làm mất chữ.
- **Lịch hẹn chạy được trên tài khoản Zalo Bot.** `schedule_task` và trang Lịch
  hẹn giờ dùng được cho cả hai loại kênh. Trước đây nó nằm trong bảng chặn của
  kênh bot và là mục DUY NHẤT ở đó không dẫn được một số đo 404 nào: Bot API
  gửi chủ động tốt (đo thật 10 tin trong 416ms), chỉ là bộ hẹn lịch khóa cứng
  vào `zca-js` nên tài khoản bot không bao giờ có đường gửi. Scheduler giờ dựng
  đường gửi theo KÊNH, nên hai loại tài khoản đi chung đúng một đường.

  Sửa kèm hai lỗi cùng gốc: (1) thông báo "đã chạm trần tin chủ động hôm nay"
  trước đây KHÔNG BAO GIỜ tới được tài khoản bot - hỏng câm, vì đường gửi thông
  báo đó cũng dựng bằng tay theo zca-js; (2) trên kênh bot, `styles` bị tính
  vào ngân sách byte của bộ cắt tin rồi lại bị đường gửi vứt đi, làm câu trả
  lời dài bị chẻ thừa tin.

  Job của tài khoản bot lúc tạm dừng giờ GIỮ NGUYÊN suất chạy và thử lại ở tick
  sau, thay vì bị tắt hẳn như trước.

  **Nếu bạn đã chạy bản trước và có job lịch hẹn của tài khoản bot bị tắt hẳn**
  (chỉ ảnh hưởng job tạo trong ngày 2026-08-11):

  Cách nhận ra chúng - hai loại lịch hiện HAI nhãn khác nhau, đừng chỉ tìm một:
  job `every`/`cron` hiện **"Đã tắt"**, còn job **một lần** hiện
  **"Đã xong (chạy đủ 1 lần)"**. Nhãn thứ hai NÓI DỐI: job đó chưa gửi gì cả -
  bản cũ vừa tắt job vừa cộng số lần chạy, nên giao diện tưởng nó đã hoàn thành.
  Dấu hiệu đúng nằm ở badge trạng thái bên cạnh: **"Bị bỏ lượt"**.

  Rồi làm ĐÚNG BA BƯỚC theo thứ tự:

  1. Mở **Sửa** của job đó và **ĐỔI mốc thời gian** - đổi thật, sang một
     mốc khác. Lưu mà giữ nguyên lịch cũ thì không có tác dụng gì: giao diện
     chỉ gửi phần lịch khi nó thực sự đổi.
  2. **Lưu.**
  3. **Bật công tắc** của job. Bước này bắt buộc và phải làm SAU bước 2 - bản cũ
     xóa cả mốc hẹn lẫn cờ bật, mà sửa lịch chỉ trả lại mốc chứ không bật lại
     job. Trước bước 2 thì công tắc còn đang bị vô hiệu hóa.

  Với job loại `once` thì mốc gốc đã nằm trong quá khứ nên hệ thống từ chối -
  phải chọn một mốc mới, không khôi phục lại đúng lời hẹn cũ được.


- **Bot không còn đặt trùng lịch khi người dùng cảm ơn.** Ca thật: sau khi bot
  đặt lịch xong và báo lại, người dùng nhắn "okay cảm ơn bạn" - bot tạo thêm
  một lịch y hệt, tới giờ người dùng nhận hai tin. Nguyên nhân: lịch sử hội
  thoại chỉ lưu CHỮ, không lưu lời gọi công cụ, nên sang lượt sau model không
  có bằng chứng nào là nó đã đặt lịch; trace cho thấy nó định "kiểm tra" mà
  công cụ duy nhất trong tầm với là "đặt lịch" - thế là đặt lại.

  Giờ `schedule_task` nhận ra lịch trùng (cùng cuộc trò chuyện, cùng loại,
  cùng mốc giờ, cùng tên) và trả về lịch đã có thay vì tạo thêm. Hai việc KHÁC
  nhau vào cùng một giờ vẫn đặt được bình thường, và bot được nhắc để nói cho
  bạn biết là đã có lịch khác cùng mốc. Mô tả công cụ cũng dạy model dùng
  "xem danh sách" để kiểm tra thay vì đặt lại cho chắc.

### Sửa

- **Dashboard trên màn hình thấp**: ba lỗi cùng một họ, chỉ lộ ra khi cửa sổ
  thấp hơn ~770px (laptop 1080p ở zoom 125% là chạm ngưỡng này).
  - Sidebar không có trần chiều cao nên đẩy cả trang cuộn theo: cuộn xuống là
    sidebar trôi lên mất logo, và có hai thanh cuộn dọc chồng nhau. Sau khi
    sửa: trang không tự cuộn nữa, sidebar đứng yên, danh sách mục cuộn riêng.
  - Bốn hộp thoại (Thêm nguồn tri thức, Tạo agent, Login QR, hộp xác nhận)
    tràn khỏi màn mà KHÔNG cuộn được - lớp phủ là `fixed` nên cuộn trang cũng
    không kéo vào. Ở cửa sổ thấp thì không thêm được nguồn tri thức và không
    tạo được agent vì nút bấm nằm ngoài màn hình. Nay cả bốn có trần chiều cao
    và vùng cuộn nội bộ.
  - Cột danh mục trang Cấu hình nay GHIM lại khi cuộn nội dung bên phải, thay
    vì cuộn đi mất để lại một khoảng trống lớn. Mốc ghim tính theo chiều cao
    thật của danh mục nên màn cao thì ghim ở đỉnh, màn thấp thì danh mục trôi
    lên tiếp cùng nội dung cho tới khi hết danh sách mới dừng - không sinh
    thêm thanh cuộn nào.
- Tin nhắn của người dùng vào lịch sử **ngay lúc nhận** thay vì cuối lượt. Nhờ
  vậy thứ tự trong dữ liệu luôn là thứ tự tin tới, và lượt hỏng giữa chừng
  không còn đánh rơi câu người ta vừa nói. Tin do bot gửi kèm file/ảnh cũng ghi
  ngay lúc gửi. Đây là nền cho việc cho bot trả lời nhiều người song song trong
  nhóm.
- Bot hiểu sai giờ của câu vừa hỏi: tin trong lịch sử có nhãn `[ngày/tháng
  giờ:phút]` còn tin của lượt đang chạy thì không, nên mốc giờ mới nhất model
  thấy luôn là của tin TRƯỚC ĐÓ. Vắt qua nửa đêm là nó tin câu hỏi lúc 00:12
  được gửi từ hôm trước. Nay mỗi tin mang đúng giờ NGƯỜI TA GỬI (đọc từ payload
  Zalo), dùng chung cho cả nhãn model đọc lẫn `created_at` lưu xuống - một
  nguồn nên hai chỗ không lệch được. Sửa luôn chuyện `created_at` trước nay là
  giờ KẾT THÚC lượt, lệch vài phút với lượt dài.
- Nhãn giờ trong lịch sử đọc giờ của MÁY chạy bot thay vì "Múi giờ của bot" trên
  dashboard - nơi duy nhất trong mã nguồn qua mặt được setting đó. Trên máy dev
  (múi Việt Nam) đúng do trùng hợp; trong container Docker (chạy UTC) thì lệch 7
  tiếng so với dòng "Hôm nay là..." trong cùng một prompt.
- Nhiều người cùng nhắn trong một nhịp gộp thì lời của người trước bị gán cho
  người sau: bộ gộp gom theo cuộc trò chuyện chứ không theo người gửi, mà phần
  chữ lại nối phẳng rồi dán một cái tên. Nay mỗi tin một dòng, mỗi dòng mang tên
  người viết chính dòng đó.
- Đổi sang DeepSeek là bot câm mọi tin nhắn: schema của `schedule_task` đặt
  `z.discriminatedUnion` ở nút GỐC, dịch ra `oneOf` không kèm khóa `type`, mà
  DeepSeek đòi `parameters.type` phải là `"object"` nên chối cả request. Đi vòng
  qua 9router không cứu được - đường openai-compatible chuyển tiếp schema nguyên
  xi. Nay schema gửi ra là object phẳng, ràng buộc theo action ép lại trong
  `execute` để model đọc được câu lỗi và tự gọi lại thay vì chết cả lượt. Bẫy
  thứ ba cùng họ với `z.tuple()` và enum số; bộ quét schema nay có thêm luật gốc
  phải là `type: "object"`.
- Bộ eval đo một stack tra cứu KHÁC bot thật: nó chạy DB tạm nên mất cấu hình
  tìm kiếm của dashboard và rơi về DuckDuckGo, trong khi bot chạy Brave. Ngày
  DuckDuckGo trả 0 kết quả, case nghiên cứu đỏ với lý do "không gọi web_fetch" -
  chẩn đoán sai hoàn toàn. Nay eval chép cấu hình tra cứu từ DB thật, và DỪNG
  HẲN kèm câu chỉ đúng bệnh nếu dịch vụ tìm kiếm trả 0 kết quả.
- Tóm tắt tin tức ra toàn ý chung chung không số liệu: bot tìm kiếm xong là
  viết luôn từ đoạn trích, chưa mở bài nào. Thêm luật buộc `web_fetch` ít nhất
  một bài trước khi tóm tắt, mỗi ý phải neo được vào bài đã đọc. Đo A/B trên
  model thật: có luật 3/3 lần mở bài, bỏ luật 3/3 lần không mở.
- Số bước tối đa mỗi lượt mặc định lên **10** (trước là 8): một lượt nghiên cứu
  tiêu 6-8 bước chỉ để tìm là hết bước, chưa kịp đọc. Kèm hệ quả tốt - ngưỡng
  chặn vòng lặp `TOOL_LOOP_SAME_TOOL_BLOCK=8` nay nằm dưới trần nên tự nổ được,
  trước đó nó đứng đúng bằng trần và không bao giờ tới lượt.
- Cấp tiêu đề của tool tạo file Word khai bằng union literal SỐ, dịch ra
  `const: 1` rồi được provider Google gộp thành `enum: [1]` - mà `Schema.enum`
  của Google chỉ nhận chuỗi, nên chối cả request bằng 400. Cùng họ với lỗi
  `z.tuple()` ở ô công thức Excel. Đổi sang khoảng số; bộ quét schema nay kiểm
  cả `const` lẫn `enum` chứ không riêng `items`.
- Đổi ô "Kiểu kết nối" ở trang Cấu hình không dọn Model và Base URL của nhà
  cung cấp cũ, nên lưu được tổ hợp vô nghĩa (Anthropic + tên model của Gemini)
  và bot chết ở lượt kế tiếp. Nay đổi nhà cung cấp là dọn cả hai ô; quay VỀ nhà
  đang lưu thì khôi phục nguyên giá trị đã lưu.
- Base URL của nhà cung cấp cũ nằm lại trong DB vĩnh viễn khi chuyển sang
  Anthropic hoặc Google, rồi hiện lại lúc quay về - đọc ra như dashboard hỏng.
  Lớp cấu hình nay phân biệt "giữ nguyên" (bỏ trường) với "xóa hẳn" (null).
- Một lỗi 4xx bất kỳ trên cuộc trò chuyện TỪNG có ảnh bị quy cho ảnh, khiến bot
  ghi nhớ nhầm "model không đọc được ảnh" rồi bỏ pixel suốt 10 phút sau đó. Nay
  đường gọi thẳng hãng (Anthropic, Google) không bao giờ bị đánh dấu - Claude và
  Gemini đều đọc được ảnh, nên 4xx ở đó chắc chắn là chuyện khác.
- Chọn Google Gemini làm nhà cung cấp LLM thì bot CÂM HOÀN TOÀN: mọi tin nhắn
  chết bằng HTTP 400 trước khi model kịp nghĩ gì. Căn nguyên là `z.tuple()`
  trong schema của `create_excel_file` - nó dịch ra JSON Schema draft-07 với
  `items` là một MẢNG, trong khi lớp OpenAI-compatible của Google chỉ nhận
  2020-12 (`items` phải là object hoặc boolean) nên chối cả request. Vì bộ tool
  đi kèm mọi lượt nên lỗi không giới hạn ở lượt nào nhờ làm Excel. Đổi sang
  `z.array().length(2)`: ràng buộc lúc chạy y hệt, JSON Schema thì mọi nhà cung
  cấp đều nhận. Thêm test quét cấu trúc schema của cả 13 tool để lỗi cùng lớp
  đỏ ngay tại chỗ thay vì nằm im tới lúc ai đó đổi nhà cung cấp.
- Vẽ ảnh hụt thì bỏ cuộc ngay, dù gọi lại là gần như chắc được. Nhà cung cấp
  chạy xong mà không đẻ ra ảnh nào là hành vi KHÔNG XÁC ĐỊNH (model upstream tự
  quyết có gọi tool vẽ hay không), khác hẳn sai khóa hay hết quota. Nay lớp lỗi
  đó được phân loại riêng và vẽ lại đúng một lần, có nhắn cho người dùng biết
  là đang vẽ lại - lần hụt đo được đã ngốn 130 giây, thử lại âm thầm là bắt họ
  ngồi im gần 4 phút sau một lời hứa 3 phút. Lần vẽ lại KHÔNG trừ thêm suất
  trong trần ảnh mỗi giờ. Quá hạn, mất tín hiệu, sai khóa, hết quota vẫn không
  thử lại: gọi lại chỉ tốn thêm thời gian chứ không đổi kết cục.
- Ô chọn nhà cung cấp của agent gửi API key của router thẳng sang endpoint của
  bên khác: `resolveLanguageModel` chỉ đổi provider và model, còn key luôn lấy
  từ cấu hình chung. Vừa lộ khóa sang bên thứ ba vừa làm bot câm vì 401. Nay
  override nhà cung cấp lệch bị bỏ qua ngay tại chỗ dựng client.
- Trang Tools hiện trạng thái ngược với bộ công cụ model thật nhận (công tắc ở
  đó chỉ nói lớp tài khoản).
- Rời trang sửa agent khi còn thay đổi chưa lưu thì mất trắng, không hỏi.
- Gõ nhầm một chữ vào ô số bước làm mất âm thầm giới hạn bước của agent.

- Kết quả HỎNG của công cụ nay có đánh dấu máy đọc được nên bộ chặn vòng lặp
  đếm được chúng; trước đó hai trong ba bộ đếm là code chết vì không công cụ
  nào ném lỗi. Trang Trace cũng tô đỏ nhánh hỏng thay vì hiện như kết quả thường.
- Lưu trang Providers với ô Model để trống làm mất luôn API key vừa nhập.
### Đổi

- **Trần 8 MB chữ trích ra từ một file Word/Excel nay tính cho CẢ FILE, trước
  đó tính cho MỖI SHEET.** Một workbook nhiều sheet mà tổng chữ vượt 8 MB giờ bị
  từ chối với câu "Chữ trích ra từ file vượt quá giới hạn 8 MB - hãy tách thành
  nhiều file nhỏ hơn", dù trước đây nạp được. Đây là sửa lỗi an toàn, không phải
  siết cho vui: đo được một file .xlsx chỉ 3,9 KB (12 sheet, 996 ô, lọt mọi trần
  khác) trích ra 95 MB chữ vì mỗi sheet đều dưới trần khi tính riêng. Cách xử lý
  cho file thật chạm trần: tách bớt sheet sang file khác rồi nạp thành nhiều nguồn.
- `pnpm test` quét cả `web/src` - cây này trước đó không có test nào.
- `.env.example` từ 68 biến còn 13. Gần như mọi tham số đã có trên dashboard và
  dashboard ĐÈ `.env`, nên danh sách dài kia vừa thừa vừa gây hiểu nhầm: giá trị
  cũ nằm lại trong `.env` trong khi DB đang gánh. `LLM_MODEL` và `LLM_BASE_URL`
  hết bắt buộc - cài mới giờ chỉ cần điền `CREDENTIALS_ENCRYPTION_KEY`, phần còn
  lại nhập trên dashboard. **Nâng cấp không cần làm gì**: `.env` cũ vẫn chạy y hệt.

## [0.1.0] - 2026-08-02

Bản đầu tiên được đánh số. Gom toàn bộ những gì đã làm từ đầu dự án.

### Tính năng

- **Bot Zalo đa tài khoản**: nhiều account chạy chung một process, mỗi account
  một "não" (agent) riêng - persona, model, số bước tối đa đặt độc lập
- **Agent loop tự viết** trên Vercel AI SDK, LLM gọi qua router proxy nên đổi
  nhà cung cấp bằng biến môi trường, không sửa code
- **13 công cụ**: tra ngày giờ, tìm kiếm web (DuckDuckGo miễn phí, Brave nếu có
  key), đọc trang web, thả cảm xúc, gửi file, tag thành viên, xem thông tin
  nhóm, đọc ảnh, vẽ ảnh, ghi nhớ lâu dài, tạo file Word/Excel, đặt lịch hẹn
- **Trí nhớ 3 lớp**: lịch sử gần, tóm tắt phần đã trôi, và fact bền do bot tự
  ghi - bật/tắt từng công cụ theo account
- **Lịch hẹn**: bot tự nhắn theo lịch `once`/`every`/`cron`, đặt qua chat hoặc
  dashboard. Hai lớp chống spam độc lập vì đây là tính năng rủi ro khóa nick
  cao nhất: chặn lịch lặp quá dày lúc TẠO, và trần tin chủ động mỗi ngày lúc GỬI
- **Dashboard web**: xem hội thoại, contacts, trí nhớ, trace từng bước của agent,
  log hệ thống, bật/tắt bot theo cuộc trò chuyện, đổi nhà cung cấp LLM
- **Trang Cấu hình**: 46 tham số trước đây chỉ sửa được trong `.env` rồi khởi
  động lại, giờ chỉnh trực tiếp và có hiệu lực ngay
- **Đổi mật khẩu dashboard** từ web, lưu dạng hash; đổi xong thu hồi mọi phiên
  đăng nhập khác
- **Chế độ tối** kèm ảnh nền riêng, nhớ lựa chọn giữa các lần mở

### Bảo mật

- Cookie Zalo mã hóa AES-256-GCM trên đĩa
- Chặn IDOR ở tầng lưu trữ cho lịch hẹn: đọc/sửa/xóa đều bắt buộc khớp cả
  account lẫn cuộc trò chuyện
- Chỉ tải được URL trỏ tới IP công cộng - chặn loopback, mạng nội bộ và
  endpoint metadata của cloud (phòng prompt injection lừa bot đọc dịch vụ nội bộ)
- Nội dung lấy từ web được bọc trong khối đánh dấu rõ là DỮ LIỆU, không phải
  mệnh lệnh; tin của người ngoài danh sách cho phép có nhãn riêng
- Rate limit đăng nhập dashboard, phiên lưu trong DB nên đăng xuất thu hồi được thật

[Chưa phát hành]: https://github.com/vuhai2002/zalo-agent/compare/v0.4.0...HEAD
[0.4.0]: https://github.com/vuhai2002/zalo-agent/compare/v0.3.1...v0.4.0
[0.3.1]: https://github.com/vuhai2002/zalo-agent/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/vuhai2002/zalo-agent/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/vuhai2002/zalo-agent/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/vuhai2002/zalo-agent/releases/tag/v0.1.0
