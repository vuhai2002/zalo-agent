import { markdownSangStyleZalo } from "./markdown-to-zalo-styles.js";

/**
 * Dựng lại chữ CÓ ĐỊNH DẠNG cho model đọc, bằng ĐÚNG cú pháp bot đang viết ra
 * (`markdown-inline-styles.ts`): `**đậm**`, `*nghiêng*`, `~~gạch~~`, `<gach>`,
 * `<do> <cam> <vang> <xanh>`, dòng to cả dòng -> `# `, mục danh sách -> "- " / "1. ".
 *
 * Vì sao cùng cú pháp: model đọc lại chính tin nó vừa tô (lịch sử) hay thư mẫu
 * người dùng gửi, rồi chép lại đúng thẻ là ra đúng màu. Ca thật: được bảo "thêm xanh
 * lá cho đoạn thơ, giữ nguyên màu gốc" mà lịch sử chỉ có chữ trơn -> mất hết đỏ, cam.
 *
 * TỰ KIỂM TỪNG DÒNG: chạy lại `markdownSangStyleZalo` trên dòng vừa dựng, phải ra
 * đúng chữ và đúng tập kiểu trên từng ký tự. Lệch (chữ sẵn có `**`, `<do>`, dấu `*`
 * giữa từ, khoảng trắng cuối dòng...) thì dòng đó trả chữ trơn - đúng hành vi trước
 * đây. Không bao giờ đưa model một bản mà chép lại sẽ ra định dạng khác. Theo cách
 * `zalo-archive-mcp` (`zalo-styles-to-markup.ts`) tự kiểm bằng đổi ngược; kiểm theo
 * dòng chứ không cả tin để một dòng lạ không làm mất định dạng của cả bức thư.
 *
 * Bỏ thứ cú pháp bot không có: cỡ chữ một phần dòng, chữ nhỏ, màu ngoài 4 màu, thụt
 * lề. Đậm + nghiêng cùng một ký tự thì giữ đậm (`***x***` của bot cũng chỉ ra đậm).
 * Dòng to cả dòng thành tiêu đề `# ` - tiêu đề của bot luôn kèm đậm.
 *
 * Module THUẦN.
 */

/** Span một mã - `KieuChu` đọc từ DB hoặc `Style` của Zalo đều khớp hình dạng này */
type KieuDong = { start: number; len: number; st: string };

type The = "gach" | "nghieng" | "do" | "cam" | "vang" | "xanh" | "gachNgang" | "dam";

/**
 * Thứ tự lồng NGOÀI -> TRONG. Khớp thứ tự pass của `markdown-inline-styles.ts`
 * (đậm, gạch ngang, nghiêng, màu, gạch chân): pass chạy TRƯỚC thì thẻ của nó phải nằm
 * TRONG, vì nội dung `<gach>`/thẻ màu cấm `<`, nội dung `*` nghiêng cấm `*`. Màu ngoài
 * nghiêng/đậm cho khớp ví dụ của persona (`<cam>**Thời gian:**</cam>`,
 * `<xanh>*câu thơ*</xanh>`). Sai thứ tự thì bước tự kiểm bắt được, dòng về chữ trơn.
 */
const THU_TU: readonly The[] = ["gach", "do", "cam", "vang", "xanh", "nghieng", "gachNgang", "dam"];
const DAU: Record<The, [string, string]> = {
  gach: ["<gach>", "</gach>"],
  nghieng: ["*", "*"],
  do: ["<do>", "</do>"],
  cam: ["<cam>", "</cam>"],
  vang: ["<vang>", "</vang>"],
  xanh: ["<xanh>", "</xanh>"],
  gachNgang: ["~~", "~~"],
  dam: ["**", "**"],
};
const THE_CUA_MA: Record<string, The | "to"> = {
  b: "dam",
  i: "nghieng",
  u: "gach",
  s: "gachNgang",
  c_db342e: "do",
  c_f27806: "cam",
  c_f7b503: "vang",
  c_15a85f: "xanh",
  f_18: "to",
  f_20: "to",
};
const MAU = new Set<The>(["do", "cam", "vang", "xanh"]);

type KyTu = { the: Set<The>; to: boolean };

/** Tập kiểu trên từng ký tự từ danh sách span (màu: span sau đè span trước) */
function kieuTungKyTu(doDai: number, kieu: readonly { start: number; len: number; st: string }[]): KyTu[] {
  const ra: KyTu[] = Array.from({ length: doDai }, () => ({ the: new Set<The>(), to: false }));
  for (const k of kieu) {
    const the = THE_CUA_MA[k.st];
    if (!the) continue;
    for (let i = Math.max(0, k.start); i < Math.min(doDai, k.start + k.len); i++) {
      if (the === "to") ra[i]!.to = true;
      else {
        if (MAU.has(the)) for (const m of MAU) ra[i]!.the.delete(m);
        ra[i]!.the.add(the);
      }
    }
  }
  return ra;
}

function dungDong(dong: string, kyTu: KyTu[]): string {
  let ra = "";
  const ngan: The[] = [];
  for (let i = 0; i <= dong.length; i++) {
    const muon = i < dong.length ? THU_TU.filter((t) => kyTu[i]!.the.has(t)) : [];
    let giu = 0;
    while (giu < ngan.length && ngan[giu] === muon[giu]) giu++;
    for (let j = ngan.length - 1; j >= giu; j--) ra += DAU[ngan[j]!][1];
    ngan.length = giu;
    if (i === dong.length) break;
    for (const t of muon.slice(giu)) {
      ra += DAU[t][0];
      ngan.push(t);
    }
    ra += dong[i];
  }
  return ra;
}

/**
 * Nửa cặp surrogate đứng lẻ - KHÔNG cờ `u` để nhìn từng code unit. Span chẻ đôi một
 * emoji (tin rtf soạn tay qua API không chính thức, client Zalo thật không sinh) làm
 * thẻ chen vào giữa cặp; bước đổi ngược vẫn khớp vì bỏ thẻ ra hai nửa lại liền nhau,
 * nhưng chuỗi gửi provider thành UTF-16 hỏng - và nằm lại trong lịch sử mọi lượt sau.
 */
const NUA_CAP_LE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

const khoa = (k: KyTu) => `${[...k.the].sort().join(",")}|${k.to ? "to" : ""}`;

/** `markdownSangStyleZalo(markup)` có ra ĐÚNG chữ và ĐÚNG kiểu từng ký tự không */
function doiNguocKhop(markup: string, chuMongDoi: string, mongDoi: KyTu[]): boolean {
  const nguoc = markdownSangStyleZalo(markup);
  if (nguoc.text !== chuMongDoi) return false;
  const thuc = kieuTungKyTu(chuMongDoi.length, nguoc.styles);
  return mongDoi.every((k, i) => khoa(k) === khoa(thuc[i]!));
}

export function chuCoDinhDang(text: string, kieu: readonly KieuDong[] | undefined): string {
  if (!kieu || kieu.length === 0) return text;
  const kyTu = kieuTungKyTu(text.length, kieu);
  const dongs = text.split("\n");
  let batDau = 0;
  let soThuTu = 0;

  return dongs
    .map((dong) => {
      const goc = batDau;
      batDau += dong.length + 1;
      const danhSach = kieu.find((k) => (k.st === "lst_1" || k.st === "lst_2") && k.start === goc)?.st;
      soThuTu = danhSach === "lst_2" ? soThuTu + 1 : 0;
      const tienTo = danhSach === "lst_1" ? "- " : danhSach === "lst_2" ? `${soThuTu}. ` : "";

      const cuaDong = kyTu.slice(goc, goc + dong.length).map((k) => ({ the: new Set(k.the), to: k.to }));
      const tieuDe = !tienTo && dong.trim() !== "" && cuaDong.every((k, i) => k.to || /\s/.test(dong[i]!));
      for (const k of cuaDong) {
        // Tiêu đề của bot = to + đậm cả dòng; dòng không phải tiêu đề thì bỏ cỡ chữ
        if (tieuDe) k.the.delete("dam");
        else k.to = false;
        if (k.the.has("dam")) k.the.delete("nghieng");
      }
      if (!tieuDe && cuaDong.every((k) => k.the.size === 0)) return `${tienTo}${dong}`;

      const markup = `${tieuDe ? "# " : tienTo}${dungDong(dong, cuaDong)}`;
      const chuMongDoi = `${tienTo}${dong}`;
      const mongDoi: KyTu[] = [
        ...Array.from(tienTo, () => ({ the: new Set<The>(), to: false })),
        ...cuaDong.map((k) => (tieuDe ? { the: new Set<The>([...k.the, "dam"]), to: true } : k)),
      ];
      return !NUA_CAP_LE.test(markup) && doiNguocKhop(markup, chuMongDoi, mongDoi) ? markup : chuMongDoi;
    })
    .join("\n");
}
