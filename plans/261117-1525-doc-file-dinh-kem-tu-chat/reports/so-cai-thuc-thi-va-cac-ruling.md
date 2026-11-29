# SDD ledger - plan: plans/261117-1525-doc-file-dinh-kem-tu-chat/plan.md
Branch: feat/doc-tep-dinh-kem from main 4346f29
Pre-flight: P01 TranTienTrinhCon/chayTienTrinhCon/xepHangTrichXuat -> P02 trichXuatTep (ok); P02 KetQuaDocPdf -> P03 extends thongTin (ruled in plan); P02/P03 -> P04 layNoiDungTep (ok); P04 -> P05 (ok)
Ruling: commit per phase on feat branch after review - user chose via question
Task P01.1: complete (unpdf 2.2.1, engines >=24, extract-pdf-text.test 3/3, typecheck ok)
Task P01.2: complete (chay-tien-trinh-con-co-tran.test 7/7)
Task P01.3: complete (hang-doi-trich-xuat.test 1/1)
Task P01.4: complete (extract-pdf-text 6/6, chay-trich-xuat-tach-luong 6/6, kb-ingest+tuning 122/122, typecheck ok)
Task P01.4: Ruling: fixture gop vao src/knowledge/fixtures/tao-pdf-thu-nghiem.ts (taoPdfNhieuTrang + taoPdfBomFlate) thay vi tao-pdf-bom-flate.ts - can ca PDF nhieu trang cho test docTrangPdf - cost: none
Task P01.4: Ruling: docTrangPdf viet truoc test (lech TDD); bu bang 3 test tran trang/ky tu - cost: test co the yeu hon neu chua tung do
Task P01.4: Ruling: them LoiDocPdf {ma: mat-khau|hong} + moPdf ngay o phase 01 (plan de phase 02) vi docTrangPdf can duong mo PDF chung - cost: none
Task P01.2: Ruling: bo chay lay dong FATAL/Error trong stderr thay vi 2 dong cuoi - V8 OOM in stack frame sau dong ly do - cost: none
Task P01.4: Ruling: test quá hạn KB dung hanMs 300 (cat luc con khoi dong); giet con dang quay CPU da canh o chay-tien-trinh-con-co-tran.test - cost: test KB khong tu chung minh kill CPU-spin
P01 review: fixed #1 EXTRACT_MAX_RSS_MB max 400; #2 tsconfig.build exclude src/**/fixtures/**; #3 KB PDF cat bot -> ghi chu cuoi noi dung; #4 loi pdf.js giua chung -> LoiDocPdf hong; #5 baoKhongDoDuocRss + log warn 1 lan o kb-ingest; #6 comment cu; split runner < 200 dong
P01 review: Ruling: #8 isEvalSupported khong ton tai trong pdf.js 6.x (typecheck bao) - glyph da la path data - cost: none
P01 review: Ruling: #7 core dump khi con SIGABRT vi OOM heap -> de phase 06 (ulimits core:0 trong compose + kiem core_pattern VPS) - cost: core file tren host neu bi doi bom heap
Task P02.1: complete (nhan-dien-dinh-dang-tep 11/11)
Task P02.2: complete (kiem-cau-truc-cfb 10/10, extract-doc-text 5/5)
Task P02.2: Ruling: Word COM tren may dev hong (TYPE_E_CANTLOADLIBRARY) -> .doc test dung ban dung tay toi thieu theo MS-DOC (taoDocToiThieu); .doc that do o phase 06 - cost: word-extractor chua thu tren .doc that co bang/format phuc tap
Task P02.2: Ruling: validator them kiem cay thu muc (left/right/child vong) - word-extractor de quy khong danh dau da tham - cost: none
Task P02.3: complete (extract-docx-text 24/24); Ruling: docx-sax-paragraph-builder 203 dong (state machine mot khoi) - cost: none
Task P02.4: complete (extract-xlsx-sheets+thong-ke+xlsx-text 27/27); Ruling: extractXlsxSheets dat o src/knowledge (KB dung chung, tranh knowledge->attachments) - cost: none; Ruling: xlsx-sax-sheet-builder 222 dong sau khi tach 2 helper - cost: none
Task P02.5: complete (trich-xuat-tep 8/8, typecheck ok); Ruling: them nhom tuning 'attachments' + icon IconEye ngay phase 02 - cost: none; Ruling: trang PDF < 30 ky tu khong khoang trang -> trangCanOcr (phase 03 tinh lai bang inspectPages) - cost: none
P02 review: fixed #1 (Important) stream co 0 + chuoi mini vong -> doc tron miniFAT, duyet chuoi rong bang bitmap rieng (test PoC); #2 vanish trong rPrChange; #3 thu tu nhan dien (magic truoc %PDF-); #4 CSV ANSI cp1258 + UTF-16 BOM + bo BOM UTF-8; #5 dong tieu de = dong chu cuoi truoc dong so dau; #6 rels path.posix.normalize + khu trung rId; #7 Word97 fEncrypted -> mat-khau; #8 comment; #9 bo 'ma-hoa', bo kiem CFB lan 2, tran ten sheet 100
P02 review: Ruling: #4 byte khong phai UTF-8 & khong NUL -> doc theo cp1258 (dao test cu 'UTF-8 hong -> khong-ro') - cost: tep nhi phan khong NUL dat ten .txt ra chu rac
P02 review: Ruling: #5 cot NGAY (serial so) van co 'tong' - khong doan theo khoang 30000-60000; tool output (phase 05) noi ro quy tac cong - cost: model co the doc nham tong cot ngay
P02 review: Ruling: #6 khong resolve duoc sheet nao -> van lui ve thu tu file (doc ca veryHidden) - hiem, giu hanh vi cu cua KB - cost: sheet an han co the lo trong ca tep di dang
Task P03.1: complete (@napi-rs/canvas 1.1.1, khong co script cai); Ruling: chua them pdfjs-dist cho CMap - may dev khong tao duoc PDF Han thieu ToUnicode; giay to Han that la ban quet di duong OCR; do o phase 06 - cost: PDF chu Han/Trung/Nhat thieu ToUnicode trich ra rong roi bi coi la ban quet (van OCR duoc, ton vision)
Task P03.1: Ruling: fixture CCITT G4 dung bang Pillow (src/attachments/fixtures/mau-quet-ccitt.pdf 2,5 KB) - cost: none
Task P03.2: complete (phan-loai-trang 1/1)
Task P03.3: complete (render-trang-pdf 3/3, trich-xuat-tep 8/8); Ruling: khong dung inspectPages tren proxy (khong nha trang -> 50 trang quet giu anh giai ma); tu xet: chu >=30 (gom lop OCR an) -> chu, it chu thi getOperatorList xem co lenh ve anh -> ocr, khong thi trong - cost: trang anh nho (logo) + it chu bi coi la can OCR
Task P03.3: Ruling: render tach script con rieng pdf-render-child.ts (chi no nap canvas) thay vi them lenh vao attachment child - cost: none
Task P03.4: complete (vision-ocr-page 4/4, vision-sidecar xanh); SidecarCaller them tham so maxOutputTokens, export defaultCaller
Task P03.5: complete (ocr-cac-trang 6/6, luat cheo PREFETCH <= MAX_PAGES_PER_FILE); Ruling: ocrCacTrang nhan du PhuThuocOcr (thuan), noi cau hinh that o phase 04 - cost: none; Ruling: tran OCR dem theo GIO (createHourlyRateLimit) thay vi theo ngay - cost: none; Ruling: trang sap theo so truoc khi tru suat -> trang dau duoc uu tien - cost: none
P03 review: fixed #1+#2 bo xet lenh ve anh (pdf.js bo anh > maxImageSize truoc khi phat lenh -> trang quet 600dpi bi coi trong; getOperatorList giai ma anh 49s/300 trang) -> trang < 30 ky tu di thang OCR; #3 view thay vi sao chep PDF trong con + moPdf, maxImageSize render 64 MP; #4 render theo cum 5 trang; minor: Number.isInteger so trang, bo nhanh chuoi chet, renderTrangCanOcr chuyen baoKhongDoDuocRss, chepChuTrang co AbortSignal.timeout (ATTACHMENT_OCR_PAGE_TIMEOUT_MS 120000), comment phan-loai khop code
P03 review: Ruling: trang trang that cung di OCR (model tra "[trang trong]") - cost: 1 luot vision moi trang trang trong 5 trang chep san
P03 review: Ruling: trang quet kem dong chu >= 30 ky tu (dau Bates) bi coi trang chu - ghi han che trong comment - cost: than trang quet khong duoc OCR
P03 review: Ruling: cong tep > ~35 MB render vuot RSS -> phase 04 chan tai o ATTACHMENT_MAX_MB 20 - cost: none
Task P04.1: complete (parser share.file + lamSachTenTep, 23/23); Ruling: loc them ky tu dieu khien + bidi trong ten tep - cost: none
Task P04.2: complete (allowlist host moi hop + hanTongMs + LoiTaiVe co ma; taiTepZalo 5/5); Ruling: khong gui referer (GET tron nhu goclaw/OpenClaw) - cost: neu CDN doi hoi referer thi tai hong, do o phase 06; Ruling: test redirect-hop dua tren ham thuan kiemHostDuocPhep (server test 127.0.0.1 bi chan IP noi bo) - cost: chua test hop chuyen huong tren mang that
Task P04.3: complete (bang tep_dinh_kem + store + quet don moi gio + don khi xoa thread/account, 5/5); Ruling: them cot trang_can_ocr_json, canh_bao_json (luot sau can biet trang nao con phai OCR) - cost: none
Task P04.4: complete (layNoiDungTep 7/7, router 2 ca moi); Ruling: khoa theo tung tep bang chuoi promise (thay Map promise dang chay) - cost: none; Ruling: tep la anh (dinhDang anh) -> chua-ho-tro - cost: anh gui dang tep khong co duoi anh se khong doc duoc
P04: FOUND+FIXED bug that: allowlist-filter bo moi tin khong chu khong anh -> tin chi gui tep bi lo hoan toan (test router bat duoc); FOUND+FIXED: dong luot hien tai (batch-to-user-lines) bo tin chi co tep -> dung chung ghiChuTep voi dong lich su
P04 review: fixed #1 (Important) tai lai ca tep moi luot khi cache am ma OCR khong chay duoc -> lyDoKhongOcr kiem TRUOC khi tai (sidecar + conSuat), tai lai de OCR tinh suat, trang OCR rong = da chep, khong luu khi khong co gi moi (giu ma loi het-han), loi da ghi khong chan cache con han; #2 (Important) tep chu nho co 'expired' bi ghi het-han -> bo phep doan voi duoi chu; #3 qua-lon khong ghi vinh vien; #4 host-la hoan suat + ghi; #5 napSan sau khi tin vao hang cho; them HourlyRateLimit.conSuat
P04 review: Ruling: #6 anh gui dang tep di downloadImage (khong allowlist, tran 8 MB) - cung muc tin cay voi chat.photo hien co - cost: anh goc > 8 MB bi bo, model chi thay chu
Task P05.1: complete (dung-ket-qua-doc-tep 6/6)
Task P05.2: complete (doc-file-tool 6/6, tool-registry 18/18 - doc_file loai khoi luot theo lich, danh sach 12 tool); Ruling: suat tinh theo nguoi HOI (account:senderId cua tin cuoi) - cost: none
Task P05.3: complete (chan-tool 3/3 + run-agent-turn-chan-tool 2/2 tich hop that voi MockLanguageModel); Ruling: test tich hop o file rieng run-agent-turn-chan-tool.test.ts thay vi agent-loop.test.ts (file do chi test ham thuan) - cost: none
Task P05.4: complete (tool-ket-qua-nhay-cam 4/4, trace/observer xanh); ket qua hong (ketQuaLoi) giu nguyen
Task P05.5: complete (persona 39/39)
P05 review: fixed #1 (Important) trang= OCR dung trang nhung cua so doc van tu dau tep -> co daiTrang thi chi hien cac trang trong dai (test PDF tron 100 trang); #2 bo lui ve duoiKhai (chuoi nguoi gui) o phan dau tin cay -> "khong ro"; #3 cat khong xe doi surrogate + bao "het noi dung" khi tuKyTu vuot cuoi; #4 test rieng cho lop chan thu hai (execute tu choi)
P05 review: Ruling: #5 doi activeTools giua luot pha prompt cache cua cac step sau doc_file - chap nhan, ghi vao docs o phase 06 - cost: token uncached trong luot doc tep
P05 review: Ruling: cau hoi mo - noi dung tep model chep vao cau tra loi / tham so tool khac (vd create_word_document) van vao trace/log; khong an o dot nay, hoi user o bao cao cuoi - cost: du lieu nhay cam co the nam trong trace 7 ngay
