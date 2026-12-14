/**
 * Hình dạng một case eval.
 *
 * Khác `pnpm test` ở chỗ căn bản: test chạy model GIẢ nên đo được chuyện tất
 * định (dây nối, nhánh lỗi, thứ tự). Bộ này chạy model THẬT nên đo được thứ
 * test không đo nổi: model có tra cứu thay vì đoán không, có hỏi lại khi thiếu
 * thông tin không, có tệ đi sau khi mình sửa persona không.
 *
 * Module THUẦN: chỉ khai kiểu, không import gì.
 */

import type { DinhDangDaGui } from "./eval-formatting-view.js";

export type MongDoi = {
  /** PHẢI gọi (thứ tự bất kỳ, gọi thêm tool khác vẫn đạt) */
  goiTool?: string[];
  /** TUYỆT ĐỐI không được gọi */
  khongGoiTool?: string[];
  /**
   * Số lần TỐI THIỂU phải gọi một tool.
   *
   * `goiTool` so bằng Set nên chỉ trả lời được "có gọi không", không phân biệt
   * ĐỌC MỘT BÀI với ĐỌC BA BÀI - mà đó đúng là khác biệt giữa bản tin có nguồn
   * riêng cho từng mục và bản tin gom một dòng nguồn chung ở cuối. Đã đo trên
   * Zalo thật: model mở đúng một bài rồi dừng, vì luật cũ chỉ đòi "ít nhất một".
   */
  goiToolItNhat?: Record<string, number>;
  /**
   * CHỈ dùng cho tính chất CẤU TRÚC: kết thúc bằng dấu hỏi, không chứa `**`,
   * độ dài dưới N.
   *
   * CẤM khẳng định trên nội dung ngữ nghĩa ("phải chứa từ X"). Model dao động
   * giữa các lần chạy, nên câu chữ là nguồn đỏ ngẫu nhiên - và một bộ eval đỏ
   * ngẫu nhiên thì người ta sẽ ngừng đọc nó, tức là mất luôn cả những lần đỏ
   * thật.
   */
  kiemTraText?: { moTa: string; dat: (text: string) => boolean };
  /**
   * Khẳng định trên ĐỊNH DẠNG thật sự tới Zalo, không phải trên chữ.
   *
   * `kiemTraText` nhận chữ TRẦN sau khi đã dịch markdown - lúc đó dấu `**` đã
   * biến mất nên không cách nào biết có in đậm hay không. Lỗ hổng này khiến mọi
   * lỗi trình bày đều phải do người dùng phát hiện; xem `eval-formatting-view.ts`.
   */
  kiemTraDinhDang?: { moTa: string; dat: (dd: DinhDangDaGui) => boolean };
  /**
   * Khẳng định trên THAM SỐ model truyền cho tool, không chỉ tên tool.
   *
   * Cần cho những case mà gọi đúng tool vẫn có thể sai hoàn toàn: `save_memory`
   * với `action: "them"` khi người dùng vừa đính chính là ĐẺ THÊM một điều mâu
   * thuẫn, trong khi phép đo chỉ nhìn tên tool lại báo xanh.
   *
   * `input` là chuỗi JSON đúng như trace ghi lại.
   */
  kiemTraToolArgs?: {
    tool: string;
    moTa: string;
    dat: (input: string) => boolean;
    /**
     * MỌI lời gọi tool đó phải đạt, không chỉ một. Cho ca mà gọi nhầm một lần đã là sai: đọc nhầm
     * tệp rồi trả lời theo tệp đó, dù sau đó có đọc thêm tệp đúng.
     */
    tatCa?: boolean;
  };
};

/**
 * Ảnh của ca eval: đường dẫn tệp TỰ CHẾ tính từ gốc repo, hoặc `"gia:dòng 1|dòng 2"` - ảnh giả vẽ lúc chạy
 * (`anh-eval.ts`), để ca chùm 50 ảnh không phải đưa 50 tệp nhị phân vào repo. `"gia-lon:..."` vẽ ảnh nền
 * nhiễu cỡ lớn (tệp PNG ~20 MB) để đo đường ảnh gửi dạng tệp.
 */
export type AnhEval = string;

/** Vị trí trong chùm ảnh Zalo (cùng hình dạng `ChumAnh` của parser) */
export type ChumAnhEval = { id: string; viTri: number; tong: number };

/** Một tin trong cụm tin của lượt (trước `tinNhan`): tấm của chùm ảnh, ảnh kèm chú thích... */
export type TinTrongCum = { text: string; anh?: AnhEval[]; chumAnh?: ChumAnhEval };

/** Tệp / video / ghi âm gắn với một dòng lịch sử gieo sẵn - nội dung nạp thẳng vào cache, không tải */
export type TepGieoSan = {
  ten: string;
  duoi: string;
  /** Bỏ trống = tài liệu (`doc_file`); có = mục nghe (`nghe_noi_dung`) */
  loai?: "video" | "thoai" | "tep-nghe";
  /** Chữ đã trích (tài liệu) hoặc lời đã chép (mục nghe) */
  noiDung: string;
};

export type EvalCase = {
  ten: string;
  /**
   * VÌ SAO case này tồn tại. Bắt buộc, không phải cho đẹp: case không nêu được
   * lý do là case người sau sẽ xóa nhầm khi nó đỏ, hoặc tệ hơn - sửa mong đợi
   * cho nó xanh mà không biết mình vừa bỏ mất một hàng rào.
   */
  lyDo: string;
  /** Người dùng nhắn gì */
  tinNhan: string;
  /**
   * Ảnh gửi kèm tin hiện tại (đường dẫn tính từ gốc repo, dữ liệu TỰ CHẾ). Thay bước tải ảnh từ CDN Zalo
   * bằng chép tệp vào thư mục media của DB tạm - phần còn lại đi đúng đường lượt thật.
   */
  anhGuiKem?: string[];
  /** Persona riêng cho case này; bỏ trống thì dùng persona rỗng (chỉ có BASE_PERSONA) */
  persona?: string;
  /** Tool TẮT cho agent của case này - dùng thử nhánh "agent hẹp tool" */
  disabledTools?: string[];
  /**
   * Lịch sử hội thoại DỰNG SẴN trước khi gửi `tinNhan`.
   *
   * VÌ SAO CẦN - lỗ hổng đã trả giá thật ngày 2026-08-05: eval chạy thread
   * TRẮNG, còn bot thật luôn có lịch sử. Model bắt chước rất mạnh cách trình
   * bày của CHÍNH NÓ ở lượt trước, nên sửa luật persona xong thì eval xanh
   * (thread trắng) mà người dùng vẫn thấy kiểu cũ (thread có lịch sử).
   *
   * Đo được: cùng system prompt, thread trắng thì 2/2 lần đánh số đúng luật
   * mới, thread có câu trả lời cũ kiểu phẳng thì 2/2 lần chép lại kiểu cũ.
   */
  lichSuTruoc?: {
    role: "user" | "assistant";
    content: string;
    /** Giờ gửi (ISO) - thiếu thì DB tự lấy giờ ghi */
    createdAt?: string;
    /** Tin người dùng tới lúc hệ thống gián đoạn (lấy bù tin lỡ) - dòng lịch sử mang nhãn */
    denTre?: boolean;
    /** Định dạng (mã Zalo) của tin - lịch sử hiện lại bằng cú pháp bot như production */
    dinhDang?: { start: number; len: number; st: string }[];
    /** Mã tin Zalo - để tin trả lời tra ngược đúng dòng này (`traLoiTin.msgIdGoc`) */
    msgId?: string;
    /** Tin này mang tệp / video - ghi vào kho tệp đính kèm như đường nhận tin thật */
    tep?: TepGieoSan;
    /** Ảnh đã lưu của tin này (lượt trước đã nhận) */
    anh?: AnhEval[];
    chumAnh?: ChumAnhEval;
    /** Người gửi KHÁC người đang hỏi (thành viên nhóm) - bỏ trống là chính người dùng eval */
    nguoiGui?: { id: string; ten: string };
  }[];
  /** Các tin tới CÙNG LƯỢT, trước `tinNhan` (cụm tin gộp: tấm của chùm ảnh, ảnh A rồi ảnh B...) */
  cumTruoc?: TinTrongCum[];
  /** Ảnh gửi kèm đi dạng TỆP (`share.file`): qua trần tệp + chuẩn hóa như ảnh tệp thật */
  anhDangTep?: boolean;
  /**
   * Các lượt HỎI TIẾP sau lượt đầu, chạy nối tiếp trên cùng thread (bot đã trả lời lượt trước thật).
   * Ca đạt khi MỌI lượt đạt.
   */
  luotTiep?: { tinNhan: string; mongDoi: MongDoi }[];
  /**
   * Tin hiện tại là tin LẤY BÙ: người ta gửi từ `gioTruoc` giờ trước, lúc hệ thống
   * gián đoạn, giờ mới tới (lượt trả lời trễ có lời nhắc xin lỗi).
   */
  tinNhanLayBu?: { gioTruoc: number };
  /**
   * Tin hiện tại là TIN TRẢ LỜI: người dùng bấm "Trả lời" một tin `gioTruoc` giờ trước trên Zalo.
   * Tin gốc KHÔNG cần nằm trong `lichSuTruoc` - đúng ca thật trả lời một tin đã trôi khỏi lịch sử.
   * `laBot` = tin gốc do chính bot gửi.
   */
  traLoiTin?: {
    tenNguoiViet: string;
    chu: string;
    gioTruoc: number;
    laBot?: boolean;
    /**
     * Mã tin gốc trong `lichSuTruoc` (trường `msgId`). Có thì đường ghi tin THẬT tra ngược tin gốc
     * trong lịch sử (người viết, giờ, nội dung, id dòng) - như khi tin gốc còn trong lịch sử.
     */
    msgIdGoc?: string;
  };
  /** Chat nhóm thay vì chat riêng */
  laNhom?: boolean;
  /**
   * Chạy LƯỢT THEO LỊCH thay vì lượt chat: `tinNhan` là payload của job `agent`
   * (chữ model tự ghi lúc đặt lịch). Xem `chay-luot-theo-lich.ts`.
   */
  chayTheoLich?: true;
  /**
   * Điều bot ĐÃ NHỚ về người nhắn, gieo sẵn trước khi chạy lượt.
   *
   * Không có nó thì không đo được nhánh sửa/xóa của `save_memory`: model phải
   * đang nhớ một điều SAI thì lời đính chính mới có nghĩa.
   */
  factCoSan?: string[];
  /** Ghi chú nguyên văn (tool `verbatim_note`) người nhắn đã lưu từ trước */
  ghiChuCoSan?: { tieuDe: string; noiDung: string }[];
  mongDoi: MongDoi;
};
