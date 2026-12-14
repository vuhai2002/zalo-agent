import type { ModelMessage, UserContent } from "ai";
import { docTinTheoId, type StoredMessage } from "../conversation/history-store.js";
import { imagePathsOf, loadStoredImage, tokenAnhDaLuu } from "../conversation/media-store.js";
import { describeForHistory, type ParsedMessage } from "../zalo/zalo-message-parser.js";
import { kieuChoChuDaCat } from "../zalo/kieu-chu-zalo.js";
import { xepChumTheoViTri } from "../zalo/chum-anh-zalo.js";
import { historyToModelMessages, senderTrustFrom } from "./history-to-model-messages.js";
import { phanCuaTinNguoiDung, type DongCanDung } from "./phan-cua-tin-nguoi-dung.js";
import { lapKeHoachAnh, type TraAnhTinGoc, type TrangThaiAnh } from "./ke-hoach-anh-cua-luot.js";
import type { ModelOverride } from "./llm-provider.js";
import type { TinCayTacGia } from "./reply-quote-line.js";
import { classifyModelVision } from "./model-vision-detection.js";
import { nganSachAnToan } from "./token-estimate.js";
import { catNguCanhTheoNganSach, type KetQuaCat } from "./trim-context-to-budget.js";
import { botTimeZone, getTuning } from "../config/runtime-tuning-settings.js";
import { loiNhacSauGianDoan, loiNhacTraLoiTre } from "./loi-nhac-tra-loi-tre.js";
import { ghiChuLuotNhieuTin } from "./ghi-chu-luot-nhieu-tin.js";

/**
 * Dựng input cho 1 lượt agent. Ảnh chỉ còn HAI chế độ (người dùng chốt 2026-12-14: bỏ hẳn model phụ
 * mô tả ảnh, model chính đọc được ảnh thì chỉ gửi ảnh + prompt):
 *
 * - native: model chính đọc pixel.
 * - blind:  model chính KHÔNG đọc được ảnh (router khai vision=false, hoặc provider vừa từ chối ảnh) -
 *           bỏ ảnh, chèn ghi chú để bot nói thật thay vì im lặng hoặc bịa.
 *
 * Bỏ chế độ mô tả vì đo trên ảnh thật (ca 12/12): model phụ mô tả tốn 12-17s TRƯỚC mỗi lượt có ảnh
 * mới, và bản mô tả đọc sai tên riêng còn dắt model chính chép theo. Router khai mọi model GPT đọc
 * được ảnh, prod 18/18 lượt do một model vision trả lời.
 */
export type ImageContextMode = "native" | "blind";

export async function resolveImageContextMode(override?: ModelOverride): Promise<ImageContextMode> {
  // vision / combo / unknown: lạc quan, đính pixel (provider từ chối thì agent-loop lùi về blind)
  return (await classifyModelVision(override)) === "no-vision" ? "blind" : "native";
}

const blindImageNote = (count: number): string =>
  `[Người dùng gửi kèm ${count} ảnh nhưng bạn KHÔNG xem được ảnh trực tiếp - ` +
  "nói thật điều đó và nhờ họ mô tả bằng chữ nếu cần nội dung ảnh để trả lời.]";

/**
 * Tin của lượt -> ĐÚNG hình dạng dòng lịch sử mà chính tin này sẽ có ở lượt sau: nội dung như
 * `ghiTinDenVaoHistory` ghi (và như chép lời tin thoại ghi lại - cùng `describeForHistory`), ảnh là
 * các đường dẫn đã lưu, định dạng cắt theo chữ như lúc ghi. Lệch một byte là tiền tố request của lượt
 * sau khác lượt này và router trượt cache đúng phần đắt nhất (chùm ảnh vừa gửi).
 */
export function dongTuTinLuot(m: ParsedMessage): DongCanDung {
  const anhHong = m.images.flatMap((i) => (!i.localPath && i.loi ? [i.loi] : []));
  return {
    ...(m.historyRowId !== undefined ? { id: m.historyRowId } : {}),
    role: "user",
    content: describeForHistory(m),
    senderName: m.senderName,
    senderId: m.senderId,
    images: imagePathsOf(m.images),
    createdAt: m.sentAt,
    ...(m.denTre === true ? { denTre: true } : {}),
    ...(m.dinhDang ? { dinhDang: kieuChoChuDaCat(m.dinhDang, m.text) } : {}),
    ...(m.trichDan ? { trichDan: m.trichDan } : {}),
    ...(m.chumAnh ? { chumAnh: m.chumAnh } : {}),
    ...(anhHong.length > 0 ? { anhHong } : {}),
  };
}

/** Ảnh đã lưu của tin GỐC mà một tin trả lời trỏ tới - tra thẳng dòng tin gốc, kể cả ngoài cửa sổ lịch sử */
function taoTraAnhTinGoc(accountId: string, threadId: string): TraAnhTinGoc {
  return (td) => (td.idTinGoc !== undefined ? (docTinTheoId(accountId, threadId, td.idTinGoc)?.images ?? []) : []);
}

/**
 * Ngân sách TOKEN dành cho ảnh của một request: một phần ngân sách an toàn của cửa sổ model. 0 = không
 * giới hạn (caller truyền trần 0 tường minh), khi đó chỉ còn trần số tấm lịch sử.
 */
export function nganSachAnhCua(tranToken: number): number {
  return tranToken > 0 ? Math.floor((nganSachAnToan(tranToken) * getTuning("IMAGE_CONTEXT_BUDGET_PERCENT")) / 100) : 0;
}

/**
 * @param forceMode ép chế độ thay vì tự phát hiện - đường reactive fallback: lượt native bị provider
 * từ chối ảnh (4xx) thì agent-loop dựng lại input ở blind rồi thử lại, không đợi cache detect hết hạn.
 */
export async function buildTurnMessages(params: {
  history: StoredMessage[];
  batch: ParsedMessage[];
  /** id các dòng lịch sử KHÔNG thuộc lượt này - tin đang chờ trong hàng gộp. Xem `AgentTurnParams.layIdDangCho`. */
  idBoQua?: number[];
  /**
   * Trần SỐ TIN lịch sử SAU KHI lọc. Caller phải đọc dư từ DB (dư đúng bằng số dòng sắp bị lọc) rồi
   * truyền trần thật vào đây; bỏ trống hoặc 0 = không cắt.
   */
  tranLichSu?: number;
  override?: ModelOverride;
  forceMode?: ImageContextMode;
  /** Có thì tin của người ngoài danh sách bị gắn nhãn chưa xác minh trong history */
  allowlist?: { mode: "all" | "list"; userIds: string[] };
  /**
   * Trần token phần input - CỬA SỔ của model, không phải ngân sách đã trừ hao (hàm tự trừ qua
   * `nganSachAnToan`). BẮT BUỘC: để optional với mặc định 0 thì quên truyền là tắt ngân sách âm thầm -
   * đúng lỗi đã dính ở đường dựng lại input sau khi provider từ chối ảnh. Không giới hạn thì truyền 0.
   */
  tranToken: number;
}): Promise<{
  messages: ModelMessage[];
  imageMode: ImageContextMode;
  /** null = không phải cắt gì. Có giá trị thì agent-loop ghi log cảnh báo. */
  daCat: KetQuaCat["daCat"];
  /**
   * Số tin user CUỐI mảng là tin của lượt này (mỗi tin của cụm một tin, như lịch sử). Mọi chỗ cần
   * "câu hỏi" (vùng bảo vệ khỏi cắt, lượt chốt) lấy cả khối này, không lấy mỗi phần tử cuối.
   */
  soTinCuaLuot: number;
}> {
  const imageMode = params.forceMode ?? (await resolveImageContextMode(params.override));
  const timeZone = botTimeZone();
  const trust = params.allowlist ? senderTrustFrom(params.allowlist) : undefined;
  const dau = params.batch[0];
  const anhTinGoc = dau ? taoTraAnhTinGoc(dau.accountId, dau.threadId) : undefined;

  // Chùm ảnh xếp theo vị trí người gửi sắp (57% chùm tới lệch thứ tự) - CÙNG hàm cho lịch sử và
  // lượt, để lượt sau dựng lại đúng thứ tự lượt này đã dựng
  const lichSu = xepChumTheoViTri(locLichSuChoLuot(params));
  const luot = xepChumTheoViTri(params.batch.map(dongTuTinLuot));

  const keHoach =
    imageMode === "blind"
      ? new Map<string, TrangThaiAnh>()
      : lapKeHoachAnh({
          luot,
          lichSu,
          anhTinGoc,
          nganSachToken: nganSachAnhCua(params.tranToken),
          tranAnhLichSu: getTuning("HISTORY_IMAGE_CONTEXT_LIMIT"),
          tokenCua: tokenAnhDaLuu,
        });

  // Một tập "ảnh đã kèm" cho CẢ request: ảnh của tin được trả lời còn trong lịch sử chỉ kèm một lần
  const daKem = new Set<string>();
  const ghiChuAnh: string[] = [];
  const messages = historyToModelMessages(lichSu, 0, loadStoredImage, timeZone, { keHoach, anhTinGoc, daKem }, trust);
  const trangThai = (p: string): TrangThaiAnh => keHoach.get(p) ?? "ngoai-ngan-sach";
  const tinLuot: ModelMessage[] = luot.map((dong) => ({
    role: "user",
    content: phanCuaTinNguoiDung(dong, {
      timeZone,
      senderTrust: trust,
      loadImage: loadStoredImage,
      trangThai,
      anhTinGoc,
      laLuotHienTai: true,
      daKem,
      ghiChuCuoi: ghiChuAnh,
    }),
  }));

  // Ghi chú đuôi lượt (mù ảnh, trả lời trễ, sau gián đoạn) nối vào CUỐI tin cuối: chỉ tin cuối lệch
  // hình dạng với lịch sử lượt sau, các tin trước (và ảnh của chúng) vẫn trùng tiền tố
  const duoi: string[] = [];
  const nhieuTin = ghiChuLuotNhieuTin(luot, timeZone);
  if (nhieuTin) duoi.push(nhieuTin);
  if (ghiChuAnh.length > 0) {
    duoi.push(`(Ảnh trong lượt này không tới được bạn - các dòng tương ứng ở trên không kèm hình:\n${ghiChuAnh.join("\n")})`);
  }
  const soAnh = params.batch.reduce((n, m) => n + m.images.length, 0);
  if (imageMode === "blind" && soAnh > 0) duoi.push(blindImageNote(soAnh));
  const loiNhac = loiNhacTraLoiTre(params.batch, new Date(), getTuning("LAY_BU_NGUONG_XIN_LOI_PHUT"), timeZone);
  if (loiNhac) duoi.push(loiNhac);
  // Lượt có tin lấy bù đã mang `loiNhacTraLoiTre` (cùng luật); các lượt sau thì nhắc riêng nếu lịch
  // sử còn tin tới lúc gián đoạn - không có thì model xin lỗi oan
  const nhacSau = params.batch.some((m) => m.layBu) ? null : loiNhacSauGianDoan(lichSu);
  if (nhacSau) duoi.push(nhacSau);
  const cuoi = tinLuot.at(-1);
  if (cuoi && duoi.length > 0) cuoi.content = noiThemChu(cuoi.content as UserContent, duoi);
  messages.push(...tinLuot);

  // Ngân sách suy từ trần bằng `nganSachAnToan` - MỘT hàm dùng chung với điều kiện dừng trong lượt
  // (`vuotTranToken`) và với lượt chốt.
  const soTinCuaLuot = Math.max(1, tinLuot.length);
  const { tinNhan, daCat } = catNguCanhTheoNganSach({
    tinNhan: messages,
    tranToken: nganSachAnToan(params.tranToken),
    soTinBaoVeCuoi: soTinCuaLuot,
    coAnh: getTuning("ZALO_IMAGE_QUALITY"),
  });
  return { messages: tinNhan, imageMode, daCat, soTinCuaLuot };
}

function noiThemChu(c: UserContent, them: string[]): UserContent {
  const phan = typeof c === "string" ? [{ type: "text" as const, text: c }] : [...c];
  return [...phan, ...them.map((text) => ({ type: "text" as const, text }))];
}

/**
 * Phần lịch sử THẬT của lượt: bỏ những dòng không thuộc về nó, rồi cắt lại đúng trần số tin.
 *
 * Bỏ hai nhóm:
 *   1. Tin của CHÍNH batch này. Tin người dùng ghi NGAY LÚC NHẬN (`record-incoming-message.ts`), nên
 *      lúc lượt đọc lịch sử thì câu hỏi của nó đã nằm sẵn trong đó; không lọc là model đọc hai lần.
 *   2. Tin ĐANG CHỜ trong hàng gộp (`idBoQua`): sẽ được `layTinChen` kéo vào giữa lượt kèm nhãn, hoặc
 *      thuộc lượt sau - đều không phải lịch sử của lượt này.
 *
 * Lọc theo id DÒNG chứ không theo nội dung: hai người nhắn y hệt nhau là chuyện thường. CẮT LẠI sau
 * khi lọc là phần dễ quên nhất: `getRecentMessages` trả N tin MỚI NHẤT, mà mấy dòng vừa lọc nằm ngay
 * trong số đó - caller phải xin dư rồi để hàm này cắt về đúng trần.
 */
function locLichSuChoLuot(params: {
  history: StoredMessage[];
  batch: ParsedMessage[];
  idBoQua?: number[];
  tranLichSu?: number;
}): StoredMessage[] {
  const boQua = new Set<number>(params.idBoQua ?? []);
  for (const m of params.batch) if (m.historyRowId !== undefined) boQua.add(m.historyRowId);
  const conLai = boQua.size === 0 ? params.history : params.history.filter((h) => h.id === undefined || !boQua.has(h.id));
  const tran = params.tranLichSu ?? 0;
  return tran > 0 ? conLai.slice(-tran) : conLai;
}

/**
 * Gộp các tin (tin chen giữa lượt) thành nội dung của MỘT tin user: mỗi tin ảnh trước rồi dòng chữ,
 * cùng hàm dựng với lịch sử. Ảnh theo ngân sách token riêng (`nganSachAnh`, 0 = không giới hạn): tin
 * chen là chùm 50 ảnh thì lấy tới hết ngân sách, tấm thừa có ghi chú - không bỏ sạch ảnh như bản cũ.
 */
export async function buildCurrentTurnContent(
  batch: ParsedMessage[],
  imageMode: ImageContextMode,
  /** Phân biệt người lạ cho nhãn người viết tin được trả lời - cùng luật dòng lịch sử */
  trust?: TinCayTacGia,
  nganSachAnh = 0,
): Promise<UserContent> {
  const timeZone = botTimeZone();
  const dau = batch[0];
  const anhTinGoc = dau ? taoTraAnhTinGoc(dau.accountId, dau.threadId) : undefined;
  const dong = xepChumTheoViTri(batch.map(dongTuTinLuot));
  const keHoach =
    imageMode === "blind"
      ? new Map<string, TrangThaiAnh>()
      : lapKeHoachAnh({ luot: dong, lichSu: [], anhTinGoc, nganSachToken: nganSachAnh, tranAnhLichSu: 0, tokenCua: tokenAnhDaLuu });
  const trangThai = (p: string): TrangThaiAnh => keHoach.get(p) ?? "ngoai-ngan-sach";

  const parts: Exclude<UserContent, string> = [];
  for (const d of dong) {
    const c = phanCuaTinNguoiDung(d, { timeZone, senderTrust: trust, loadImage: loadStoredImage, trangThai, anhTinGoc, laLuotHienTai: true });
    parts.push(...(typeof c === "string" ? [{ type: "text" as const, text: c }] : c));
  }
  const soAnh = batch.reduce((n, m) => n + m.images.length, 0);
  if (imageMode === "blind" && soAnh > 0) parts.push({ type: "text", text: blindImageNote(soAnh) });
  // Tin lấy bù trễ (bot không nghe lúc người ta gửi) kéo vào như tin chen cũng được nhắc
  const loiNhac = loiNhacTraLoiTre(batch, new Date(), getTuning("LAY_BU_NGUONG_XIN_LOI_PHUT"), timeZone);
  if (loiNhac) parts.push({ type: "text", text: loiNhac });
  return parts;
}
