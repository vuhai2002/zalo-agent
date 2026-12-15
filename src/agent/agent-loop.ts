import { stepCountIs, streamText, type ModelMessage, type StepResult } from "ai";
import type { API } from "zca-js";
import type { AccountConfig } from "../config/account-store.js";
import { getAgentForAccount } from "../config/agent-store.js";
import { layLichSuTheoMoc } from "../conversation/cua-so-lich-su-neo.js";
import { getMemoriesForContext } from "../conversation/memory-store.js";
import { danhSachGhiChu } from "../conversation/verbatim-note-store.js";
import { getThreadContextEpoch, getThreadSummary } from "../conversation/thread-store.js";
import { createLogger } from "../shared/logger.js";
import { TECHNICAL_ERROR_REPLY } from "../zalo/send-reply-in-parts.js";
import type { ParsedMessage } from "../zalo/zalo-message-parser.js";
import { summarizeStep, type StepTrace } from "./agent-step-trace.js";
import { buildTurnMessages, type ImageContextMode } from "./agent-turn-content.js";
import { resolveLanguageModel, resolveReasoningEffort, resolveReasoningOptions } from "./llm-provider.js";
import { markModelNoVision } from "./model-vision-detection.js";
import { buildSystemPrompt } from "./persona-prompt.js";
import { ghepPrepareStep, type TrangThaiLuot } from "./chan-tool-sau-khi-doc-tep.js";
import { buildAgentTools, TOOL_DEFINITIONS } from "./tools/index.js";
import { forLog, taoQuanSatStep } from "./agent-step-observer.js";
import { nguongTheoTranStep, ToolLoopGuard } from "./tool-loop-guard.js";
import { hasImageParts, isImageRejectionError } from "./vision-rejection-fallback.js";
import { getTuning } from "../config/runtime-tuning-settings.js";
import {
  demKyTuInputDayDu,
  nganSachAnToan,
  soSanhUocLuong,
  TOKEN_MOI_ANH_THEO_CO,
  uocLuongTokenTinNhan,
} from "./token-estimate.js";
import { catNguCanhTheoNganSach } from "./trim-context-to-budget.js";
import { giayChoLai, maHttpCua, phanLoaiLoiProvider } from "./provider-error-classifier.js";
import { chayStream } from "./stream-text-result.js";
import { tachLoiRouterDoiLotChu } from "./router-error-disguised-as-text.js";
import { boCauTuThuatDau } from "./cau-tu-thuat-dau-tra-loi.js";
import { ketQuaTuStepDaXong, laLoiHetGio, laStreamThieuFinish } from "./stream-cut-recovery.js";
import { dungTinChenTrongNganSach, ganNhanBanNhapChuaGui, taoBoChenTin } from "./mid-turn-injection.js";
import { senderTrustFrom } from "./history-to-model-messages.js";
import {
  canLuotChot,
  hitStepLimit,
  nhanLyDoDung,
  isEmptyRouterCompletion,
  vuotTranToken,
} from "./agent-loop-conditions.js";

// Re-export để test và mọi call site cũ vẫn import từ "agent-loop.js" như trước
export { canLuotChot, hitStepLimit, isEmptyRouterCompletion, nhanLyDoDung, vuotTranToken };

const log = createLogger("agent-loop");

/**
 * Ghi log cho `onError` của `streamText`, thay cho hành vi mặc định.
 *
 * Mặc định của ai@7.0.37 là `console.error(error)` thẳng - hai cái hại cùng
 * lúc: dòng đó KHÔNG đi qua pino nên không vào file log (đúng lúc cần nhất),
 * và `console.error` in error THÔ nên `requestBodyValues` của `APICallError`
 * (trọn system prompt + hội thoại + ảnh base64) đổ ra stdout. Đó chính là thứ
 * `safe-error-serializer.ts` sinh ra để chặn, và nó chỉ chặn được khi lỗi đi
 * qua logger.
 *
 * Mức WARN chứ không DEBUG: có ca `streamText` gọi `onError` rồi VẪN resolve -
 * lỗi nổ ở step sau khi step trước đã ghi xong thì `flush` không reject (xem
 * `stream-text.ts:1384`). Lúc đó dòng này là dấu vết DUY NHẤT của sự cố. Lượt
 * hỏng hẳn thì có thêm dòng ERROR của `chuaLoiProvider` kèm phân loại - hai
 * dòng bổ cho nhau chứ không trùng.
 */
const ghiLoiStream = (error: unknown): void => {
  log.warn({ err: error }, "streamText phát lỗi");
};

/**
 * Tin nhắn khi router hỏng cả 2 lần - im lặng bỏ treo người nhắn là tệ nhất.
 * Dùng chung một câu với nhánh lỗi ở account-manager để người nhắn không phải
 * đoán xem hai thông báo khác nhau nghĩa là hai chuyện khác nhau.
 */
const ROUTER_DOWN_REPLY = TECHNICAL_ERROR_REPLY;

/**
 * Dùng khi hết step VÀ lượt chốt cũng không ra chữ. Nói thật là chưa xong thay
 * vì im lặng hoặc gửi câu tường thuật nội bộ - người nhắn còn biết mà hỏi lại.
 */
export const STEP_LIMIT_REPLY =
  "Mình tra hơi nhiều bước mà vẫn chưa gom đủ để trả lời cho chắc. Anh/chị hỏi lại gọn hơn một chút giúp mình nhé, ví dụ chỉ một mục hoặc một nguồn thôi.";

/**
 * Số lần tối đa chưa gửi bản nháp để trả lời gộp tin người dùng vừa nhắn thêm (lần kiểm
 * sau bước cuối). Hai là đủ cho ca thật (người ta nhắn thêm một, hiếm khi hai câu) mà
 * không để một người gõ liên tục giữ lượt mãi.
 */
const TRAN_NOI_SAU_BUOC_CUOI = 2;

export type AgentTurnParams = {
  /**
   * API zca-js, đi thẳng vào `ToolContext.api`. `null` trên kênh BOT - xem
   * docstring của `ToolContext.api`. An toàn vì 8 tool cần nó đều đã bị
   * `listAvailableTools` loại khỏi lượt của kênh bot.
   */
  api: API | null;
  account: AccountConfig;
  /** Các tin nhắn đã gộp của lượt này (ảnh và caption Zalo gửi tách nhau) */
  batch: ParsedMessage[];
  /**
   * Mảng trace do CALLER sở hữu, hàm này chỉ push vào.
   *
   * Trước đây mảng này là biến cục bộ rồi trả về ở cuối - nghĩa là lượt ném lỗi
   * làm nó rơi theo stack, mất sạch phần chẩn đoán đúng lúc cần nhất. Caller giữ
   * mảng thì nhánh catch vẫn còn đủ những gì đã chạy được.
   */
  trace: StepTrace[];
  /**
   * Điểm tiêm model, chỉ test truyền vào (mặc định là `resolveLanguageModel`).
   * Cùng nếp đã dùng ở `persistBatchImages` (tiêm downloader) và
   * `web-search-providers` (tiêm fetch): không có seam này thì mọi nhánh của
   * vòng lặp - retry, bỏ pixel, lượt chốt - đều phải gọi provider thật để test.
   */
  resolveModel?: typeof resolveLanguageModel;
  /**
   * Lượt CHẠY THEO LỊCH (job scheduler), không phải người dùng vừa nhắn - bỏ
   * qua history/memory/summary, coi như 1 phiên hoàn toàn cô lập. Mặc định
   * false để lượt tin nhắn thường không đổi hành vi. Persona GIỮ NGUYÊN (không
   * cô lập) - bot vẫn phải biết mình là ai và làm được gì.
   *
   * Vào input thì cô lập, ra output thì ghi history: hàm này chỉ lo phần
   * INPUT; ghi câu trả lời vào history là việc của caller (run-scheduled-job.ts),
   * đúng nếp message-turn-processor.ts đang làm cho lượt tin nhắn.
   */
  isolated?: boolean;
  /**
   * Lấy tin người dùng nhắn thêm TRONG LÚC lượt này đang chạy, gọi ở ranh giới
   * mỗi step. Trả mảng rỗng nghĩa là chưa có gì mới.
   *
   * Caller sở hữu mọi hệ quả phụ của việc lấy tin (báo "đã xem", thả reaction,
   * tải ảnh) - cùng nếp với mảng `trace`. Hàm này chỉ lo đưa tin vào ngữ cảnh
   * của model. Riêng phần GHI HISTORY thì không ai phải lo nữa: tin đã vào từ
   * lúc router nhận.
   *
   * Lượt theo lịch KHÔNG truyền tham số này: không có ai đang ngồi chờ để mà
   * nhắn thêm, và `run-scheduled-job.ts` cũng không giữ khoá thread nên không
   * có hàng chờ nào thuộc về nó.
   *
   * Cho phép trả Promise: đường thật phải `await persistBatchImages` để ảnh
   * của tin chen có `localPath` trước khi dựng ngữ cảnh và ghi history.
   *
   * `choGoXong`: lần kiểm SAU BƯỚC CUỐI - cụm tin còn đang gõ dở (hẹn giờ gộp chưa hết)
   * thì chờ nốt rồi mới lấy, vì sau lần kiểm này bot gửi câu trả lời đi luôn.
   */
  layTinChen?: (tuyChon?: { choGoXong?: boolean }) => ParsedMessage[] | Promise<ParsedMessage[]>;
  /**
   * Trả tin về hàng chờ - gọi khi lần nối sau bước cuối hỏng, với MỌI tin lấy từ lần kiểm đó
   * trở đi (cả tin `prepareStep` kéo vào giữa lần nối), để chúng thành lượt riêng như trước
   * kia thay vì mất lặng lẽ (đã rút khỏi hàng chờ lúc lấy).
   */
  traLaiTinChen?: (tin: ParsedMessage[]) => void;
  /**
   * id các dòng lịch sử của tin ĐANG CHỜ trong hàng gộp, để loại khỏi phần lịch
   * sử của lượt này.
   *
   * Vì sao cần: tin nay được ghi vào lịch sử NGAY LÚC NHẬN. Tin tới sau khi
   * batch đã chốt nhưng trước khi lượt đọc lịch sử sẽ có mặt trong lịch sử, rồi
   * lát nữa `layTinChen` lại kéo chính nó ra chèn kèm nhãn "vừa có tin mới" -
   * model đọc cùng một yêu cầu hai lần, một lần không nhãn một lần có nhãn.
   *
   * Cửa sổ đó KHÔNG mỏng: caller `await persistBatchImages` trước khi hàm này
   * chạy, tức vài trăm ms tới vài giây tải ảnh. Đúng ca thường gặp nhất - người
   * ta gửi ảnh rồi gõ thêm một câu.
   *
   * Tin đang chờ mà KHÔNG được kéo vào (tắt tiêm giữa lượt, hoặc còn đang gõ
   * dở) thì lượt này không thấy nó - đúng như trước, và lượt sau sẽ thấy.
   */
  layIdDangCho?: () => number[];
  /**
   * Ghi nhận tin do TOOL gửi thẳng xuống Zalo (file, ảnh, tag) để caller đưa
   * vào history. Xem `ToolContext.ghiNhanDaGui`.
   */
  ghiNhanDaGui?: (noiDung: string, anh?: string[]) => void;
};

export type AgentTurnResult = {
  text: string;
  usage: { inputTokens: number; outputTokens: number; totalTokens: number; steps: number };
  /**
   * Có mặt khi `text` là câu DỰ PHÒNG của hệ thống chứ không phải câu trả lời
   * của model: router trả rỗng hai lần, hoặc hết step mà lượt chốt cũng không
   * ra chữ. Caller PHẢI đọc cờ này thay vì so chữ: lịch hẹn không được gửi câu
   * báo lỗi như một lời nhắc (job hỏng thì im), còn chat không được ghi nó vào
   * history (lượt sau model neo vào tiền lệ hỏng). "router-chan": provider chặn
   * lượt và router đổi lỗi thành chữ `[Error] ...` (`router-error-disguised-as-text.ts`).
   */
  duPhong?: "router-rong" | "het-step" | "router-chan";
};

/**
 * Chạy 1 lượt agent: history + cả batch tin nhắn mới (kèm ảnh nếu có) -> LLM tự
 * quyết gọi tool (react, gửi file, tag...) -> trả text cuối cùng để gửi lại Zalo.
 *
 * Tin của lượt này ĐÃ nằm trong DB trước khi hàm này chạy (router ghi ngay lúc
 * nhận - `record-incoming-message.ts`), nên `buildTurnMessages` phải LỌC chúng
 * ra khỏi phần lịch sử, không thì model đọc câu hỏi hai lần. Kèm theo: phải
 * đọc DƯ từ DB đúng bằng số dòng sắp bị lọc, không thì cửa sổ lịch sử teo lại
 * lặng lẽ theo cỡ batch.
 */
export async function runAgentTurn({
  api,
  account,
  batch,
  trace,
  resolveModel = resolveLanguageModel,
  isolated = false,
  layTinChen,
  traLaiTinChen,
  layIdDangCho,
  ghiNhanDaGui,
}: AgentTurnParams): Promise<AgentTurnResult> {
  // Tin cuối đại diện cho lượt: tools (thả reaction, quote) tác động lên tin này
  const latest = batch[batch.length - 1]!;

  // Đọc MỘT lần cho cả lượt: khóa phiên gửi router phải giống nhau ở mọi step,
  // kể cả lượt chốt. Đọc lại giữa lượt là tự đổi phiên giữa chừng nếu có ai xóa
  // ngữ cảnh đúng lúc đó - vừa mất cache vừa khó truy nguyên nhân.
  const contextEpoch = getThreadContextEpoch(account.id, latest.threadId);

  // Não của account: persona + model/maxSteps override (fallback cấu hình chung)
  const agent = getAgentForAccount(account.agentId);

  // Phiên cô lập: KHÔNG đọc lịch sử/getMemoriesForContext/getThreadSummary
  // (không chỉ bỏ qua kết quả) - job lịch hẹn không được đọc hội thoại đang có
  // của thread, tránh trộn ngữ cảnh giữa "user đang nói chuyện gì" với "job tự
  // báo cáo lúc 3 giờ sáng".
  // Tin của lượt này và tin đang chờ trong hàng gộp ĐỀU đã nằm trong lịch sử
  // (ghi ngay lúc nhận) và đều sắp bị lọc bỏ. Xin DƯ đúng bằng số dòng đó, nếu
  // không cửa sổ lịch sử teo lại lặng lẽ: batch 5 tin là model chỉ còn thấy 15
  // tin cũ thay vì 20, batch chạm trần 32 tin là thấy 0 - bot bước vào lượt mà
  // không biết mình vừa trả lời gì.
  //
  // Lịch sử là cửa sổ NEO (mọi tin từ một mốc, dời theo bậc) chứ không phải N tin mới nhất: cửa sổ
  // trượt đổi tiền tố request mỗi lượt và router không trúng cache phần ảnh - xem `cua-so-lich-su-neo.ts`.
  // Trần dưới đây chỉ là lưới đỡ (cửa sổ neo dài N..3N tin), không được cắt đầu cửa sổ.
  const n = getTuning("HISTORY_CONTEXT_LIMIT");
  const tranLichSu = 3 * n;
  const idDangCho = isolated ? [] : (layIdDangCho?.() ?? []);
  const history = isolated ? [] : layLichSuTheoMoc(account.id, latest.threadId, n, batch.length + idDangCho.length);
  // Ảnh: native (model chính đọc pixel) / blind (model mù - bỏ ảnh, dặn bot nói thật)
  // Trần token hiệu lực: agent đặt riêng thắng cấu hình chung - cùng nếp với
  // maxSteps và reasoningEffort. Ở agent vì trần phụ thuộc cửa sổ của MODEL.
  const tranToken = agent.contextWindow ?? getTuning("LLM_CONTEXT_WINDOW");
  // Tính MỘT LẦN ở đây rồi dùng chung cho `stopWhen`, ngưỡng guard và log lý do
  // dừng: ba chỗ đó phải nói về cùng một con số, mà trước đây mỗi chỗ tự đọc lại
  // `agent.maxSteps ?? getTuning(...)`.
  const tranStep = agent.maxSteps ?? getTuning("LLM_MAX_STEPS");

  const built = await buildTurnMessages({
    history,
    batch,
    idBoQua: idDangCho,
    tranLichSu,
    override: agent,
    allowlist: account.allowlist,
    tranToken,
  });
  let messages = built.messages;
  let imageMode = built.imageMode;
  // Số tin CUỐI `messages` là tin của lượt này (mỗi tin của cụm một tin, như lịch sử) - xem `soTinCuaLuot`
  let soTinCuaLuot = built.soTinCuaLuot;
  if (built.daCat) {
    log.warn(
      { ...built.daCat, tranToken },
      "Ngữ cảnh vượt ngân sách token - đã cắt bớt trước khi gọi model",
    );
  }

  // Memory: fact bền (lọc theo quy tắc privacy) + summary phần hội thoại cũ
  const memory = isolated
    ? { facts: [], threadSummary: "" }
    : {
        facts: getMemoriesForContext({
          accountId: account.id,
          threadId: latest.threadId,
          senderId: latest.senderId,
          isGroup: latest.isGroup,
        }),
        threadSummary: getThreadSummary(account.id, latest.threadId).summary,
        ghiChu: danhSachGhiChu({
          accountId: account.id,
          subjectId: latest.senderId,
          chiTrongNhom: latest.isGroup,
        }),
      };

  // `trace` do caller truyền vào và dùng chung cho MỌI lần chạy trong lượt: lượt
  // retry (glitch router) và lượt dựng lại không kèm pixel đều nối tiếp vào đó -
  // đúng lúc hỏng mới cần nhìn đủ cả hai lần chạy.
  //
  // Mỗi lần chạy đánh số step lại từ 1, nên phải ghi kèm LẦN CHẠY: không có nó
  // thì trace xếp ra 1,1,2,2,3,3 và đọc y hệt model đang lặp vô hạn.
  let lanChay = 1;

  /**
   * Chống vòng lặp tool. Dựng MỘT lần cho cả lượt nhưng `datLai()` mỗi khi
   * `lanChay++` (retry completion rỗng, dựng lại input không kèm pixel) - lần
   * chạy mới là ngữ cảnh mới, không được mang tội của lần trước sang.
   *
   * Biến CỤC BỘ trong hàm này, không phải module scope: nhiều thread chạy song
   * song thì mỗi lượt phải có bộ đếm riêng.
   *
   * `group === "read"` của catalog chính là tập tool chỉ đọc - dùng luôn thay vì
   * viết danh sách thứ hai rồi để nó trôi khỏi catalog.
   */
  const guard = new ToolLoopGuard(
    nguongTheoTranStep(
      {
        chanLoiGiongHet: getTuning("TOOL_LOOP_SAME_ARGS_BLOCK"),
        chanCungToolLoi: getTuning("TOOL_LOOP_SAME_TOOL_BLOCK"),
        chanKhongTienTrien: getTuning("TOOL_LOOP_NO_PROGRESS_BLOCK"),
      },
      tranStep,
    ),
    (ten) => TOOL_DEFINITIONS.find((d) => d.key === ten)?.group === "read",
  );

  // `layLanChay` là HÀM chứ không phải số: `lanChay` tăng lên giữa lượt, truyền
  // giá trị là trace của các lần chạy sau bị đánh nhãn của lần đầu.
  const quanSatStep = taoQuanSatStep({ guard, trace, layLanChay: () => lanChay });

  /**
   * Tin chen ĐÃ KÉO khỏi hàng chờ trong lượt này.
   *
   * BẮT BUỘC phải giữ ở đây, không được chỉ để nó sống trong mảng `messages`
   * nội bộ của AI SDK. Lý do: `layTinDangDo` đã XÓA tin khỏi hàng chờ, nên
   * không còn đường nào lấy lại; mà mọi nhánh chữa lỗi (`thuLaiKhongPixel`,
   * 429, tràn ngữ cảnh, retry completion rỗng) và cả LƯỢT CHỐT đều dựng lại
   * ngữ cảnh từ biến `messages` của hàm này chứ không từ mảng của SDK.
   *
   * Bỏ mảng này thì đúng những lượt dài - lượt duy nhất đủ lâu để người ta kịp
   * nhắn thêm - lại là lượt đánh rơi tin chen: lượt chạm trần step đi vào lượt
   * chốt, và lượt chốt mới là nơi sinh ra câu trả lời gửi xuống Zalo. Người
   * nhắn nhận câu soạn theo yêu cầu CŨ, còn model thì được dặn "trả lời NGAY
   * BÂY GIỜ" nên không có đường nào nói ra là nó đang bỏ qua một yêu cầu.
   *
   * Cùng nếp sở hữu với mảng `trace`: chỗ nào cần sống qua nhiều lần chạy thì
   * chỗ đó phải do hàm này giữ.
   */
  const tinChenDaKeo: ParsedMessage[] = [];
  // Nhãn người viết tin được trả lời trong tin chen: cùng luật dòng lịch sử (allowlist hiện tại)
  const trustTacGia = senderTrustFrom(account.allowlist);

  /**
   * Bản nháp đã viết xong nhưng CHƯA gửi vì người dùng nhắn thêm đúng lúc đó (xem lần
   * kiểm sau bước cuối ở cuối hàm). Lần nối đọc nó như câu trả lời dở của chính mình rồi
   * trả lời gộp cả tin mới. Nằm NGOÀI `messages` vì cùng lý do tin chen nằm ngoài:
   * `runWrapUp` lấy câu hỏi bằng phần tử cuối của `messages`. Chỉ giữ bản MỚI NHẤT: lần nối
   * viết câu trả lời ĐẦY ĐỦ thay bản trước, giữ cả hai là model đọc lại thứ đã bị thay.
   */
  const daLamTruoc: ModelMessage[] = [];

  /**
   * Tên các tool đã gọi trong lần `hoanThanhMotLan` đang chạy (đặt lại mỗi lần). Lần nối chỉ
   * thấy CHỮ của bản nháp, không thấy tool call: lượt đầu đã gửi ảnh / file / video mà nối
   * thì có thể gửi lần hai - nên chỉ nối khi lượt đầu không gọi tool nào (trừ thả cảm xúc).
   */
  let toolDaGoiLanNay: string[] = [];

  /**
   * Trạng thái CỦA LƯỢT, giữ ở đây (không trong `runOnce`) để sống qua mọi lần
   * thử lại: đã đọc tệp ở lần chạy đầu thì lần chạy lại vẫn phải chặn tool ghi
   * bền - xem `chan-tool-sau-khi-doc-tep.ts`.
   */
  const trangThaiLuot: TrangThaiLuot = { daDocTep: false };

  // `layImageMode` là HÀM: `imageMode` đổi giữa lượt khi provider từ chối pixel
  // và vòng lặp dựng lại input không kèm ảnh. Truyền giá trị là tin chen bị
  // dựng theo chế độ đã hết hiệu lực.
  const chenTinGiuaLuot = taoBoChenTin({
    trust: trustTacGia,
    layTinChen:
      layTinChen &&
      (async () => {
        const moi = await layTinChen();
        // Ghi vào mảng NGAY, trước cả bước dựng nội dung: dựng lỗi (ảnh tải
        // không được) thì tin vẫn còn đây để lần dựng lại sau lấy dùng.
        tinChenDaKeo.push(...moi);
        return moi;
      }),
    layImageMode: () => imageMode,
    layTranToken: () => tranToken,
    guard,
  });

  /**
   * Gắn tin chen vào ngữ cảnh, dựng NGAY TRƯỚC mỗi lần gọi model.
   *
   * Biến `messages` luôn giữ bản THUẦN, không bao giờ chứa tin chen. Đây là
   * điểm mấu chốt và đã trả giá một lần: bản đầu gán ngược lại vào `messages`
   * ở cả 4 nhánh chữa lỗi, gây hai lỗi cùng lúc.
   *
   * 1. Hàm này KHÔNG idempotent. Hai nhánh chữa lỗi nối nhau (tràn ngữ cảnh
   *    rồi tới completion rỗng - cả hai đều là ca thật của router này) là tin
   *    chen vào prompt HAI bản y hệt. Model đọc ra "người này nhắc lại hai
   *    lần", đúng lúc nó đang được dặn đừng làm lại thứ đã xong.
   * 2. Tệ hơn: `runWrapUp` lấy câu hỏi bằng `messages[length - 1]`. Gán ngược
   *    vào `messages` là phần tử cuối thành TIN CHEN, nên câu hỏi gốc rơi vào
   *    vùng bị cắt - mở lại đúng cái bẫy mà khối chú thích ở `runWrapUp` nói
   *    đã vá xong, và lượt chốt mới là nơi sinh câu gửi xuống Zalo.
   *
   * Đi qua `dungTinChenTrongNganSach` chứ không gọi thẳng `dungTinChen`: đó là
   * cửa DUY NHẤT áp trần token và hạ ảnh khi tin chen quá to. Né cửa đó thì
   * nhánh chữa TRÀN NGỮ CẢNH lại nhét nguyên 8 khối ảnh base64 trở vào, đúng
   * lượt vừa bị provider từ chối vì quá dài.
   */
  const ganTinChenVao = async (goc: ModelMessage[]): Promise<ModelMessage[]> => {
    if (tinChenDaKeo.length === 0) return [...goc, ...daLamTruoc];
    const tinChen = await dungTinChenTrongNganSach(tinChenDaKeo, imageMode, tranToken, trustTacGia, goc);
    // Lần nối: bản nháp ngay trên CHƯA gửi - nói rõ, không thì model coi nó là câu đã gửi
    return [...goc, ...daLamTruoc, daLamTruoc.length > 0 ? ganNhanBanNhapChuaGui(tinChen) : tinChen];
  };

  // System prompt + tools ĐÃ GỬI ở lần gọi chính, bắt lại để đo ký-tự/token cuối
  // lượt (đường hiệu chỉnh `KY_TU_MOI_TOKEN` - xem `token-estimate.ts`).
  let heThongDaGui = "";
  let toolSetDaGui: ReturnType<typeof buildAgentTools> | null = null;
  // Số step ĐÃ XONG của lần `runOnce` gần nhất - nhánh "stream thiếu finish"
  // chỉ được chạy lại khi bằng 0 (xem chỗ dùng).
  let soStepXongLanCuoi = 0;
  // Chính các step đó - nhánh chữa quá tải / tràn ngữ cảnh cứu bằng chúng thay vì
  // chạy lại cả lượt khi tool ĐÃ chạy (xem `chuaLoiProvider`).
  let stepsLanCuoi: StepResult<ReturnType<typeof buildAgentTools>>[] = [];
  // Lượt chốt sau khi provider báo tràn ngữ cảnh phải cắt sâu hơn ngân sách thường:
  // ước lượng của mình vừa được chứng minh là lạc quan, cắt theo mức cũ là chốt cũng 400.
  let chiaNganSachChot = 1;

  // `streamText` chứ không phải `generateText`: request non-stream buộc router
  // gom trọn câu trả lời rồi mới gửi byte đầu, mà Cloudflare trước 9Router cắt
  // bằng 524 khi byte đầu chưa tới trong 100 giây - mọi lượt sinh dài đều chết.
  // Xem `stream-text-result.ts` để biết số đo. Bot vẫn KHÔNG stream chữ xuống
  // Zalo: `gomKetQuaStream` đọc hết stream rồi trả về đúng hình dạng cũ, nên
  // phần còn lại của vòng lặp không đổi một dòng nào.
  const runOnce = async () => {
    // Dựng đầu vào TẠI ĐÂY thay vì gán ngược vào `messages` - xem
    // `ganTinChenVao`. `prepareStep` chỉ chèn phần tin MỚI kéo được, còn bản
    // này gom cả `tinChenDaKeo`, nên hai đường không chồng lên nhau.
    const nguCanh = await ganTinChenVao(messages);
    // Tách `system` + `tools` ra biến để BẮT LẠI đúng thứ đã gửi, phục vụ dòng
    // hiệu chỉnh ký-tự/token ở cuối lượt (đếm ký tự sau khi trả lời, không chặn).
    const heThong = buildSystemPrompt(agent, latest, memory, account, isolated);
    // Hai lớp lọc tool giao nhau: agent khai năng lực, account áp chính sách.
    // Thêm `isolated` lọc bớt tool không hợp với lượt theo lịch (add_reaction
    // không có msgId thật, save_memory chặn injection
    // từ job) - xem runsInScheduledTurn ở tool-registry.ts
    const toolSet = buildAgentTools({ api, account, agent, message: latest, batch, isolated, ghiNhanDaGui, trangThaiLuot });
    const prepareStep = ghepPrepareStep(chenTinGiuaLuot, trangThaiLuot, () => Object.keys(toolSet));
    heThongDaGui = heThong;
    toolSetDaGui = toolSet;
    // Step ĐÃ XONG của riêng lần chạy này - nguyên liệu để cứu lượt khi hết giờ
    // (xem `stream-cut-recovery.ts`). Dựng mới mỗi lần chạy như bộ bắt lỗi.
    const stepsXong: StepResult<typeof toolSet>[] = [];
    soStepXongLanCuoi = 0;
    stepsLanCuoi = stepsXong;
    return chayStream(
      (onError) =>
        streamText({
          model: resolveModel(agent, {
            accountId: account.id,
            threadId: latest.threadId,
            contextEpoch,
          }),
          system: heThong,
          messages: nguCanh,
          tools: toolSet,
          // Hai điều kiện dừng. `stepCountIs` chặn số VÒNG; điều kiện token chặn
          // KÍCH THƯỚC - kết quả tool cộng dồn qua từng step (web_fetch một mình đã
          // tới WEB_FETCH_MAX_CHARS ký tự), nên một lượt ít step vẫn phình được.
          // Đo trên DB thật: đã có lượt cộng dồn 184.835 token qua 8 step.
          // Dùng ĐÚNG ngân sách đã trừ hao như lúc cắt ngữ cảnh, không phải trần
          // thô. So với trần thô thì điều kiện này gần như không bao giờ chạy:
          // provider trả 400 trước khi usage của lần gọi đó kịp về, nên hàm chưa
          // từng được gọi với con số vượt.
          stopWhen: [
            stepCountIs(tranStep),
            vuotTranToken(nganSachAnToan(tranToken)),
            // Guard đã chốt chặn thì dừng vòng. Dừng ở đây step cuối vẫn còn tool
            // call, nên `canLuotChot` bắt được và lượt đi vào lượt chốt - model
            // buộc phải trả lời bằng những gì đã thu được, thay vì để người dùng
            // nhận câu tường thuật tiến trình.
            () => guard.daChan(),
          ],
          maxOutputTokens: getTuning("LLM_MAX_OUTPUT_TOKENS"),
          // Bật thinking theo LLM_REASONING_EFFORT - kiểm chứng bằng
          // usage.outputTokenDetails.reasoningTokens > 0 trong log bên dưới
          providerOptions: resolveReasoningOptions(agent),
          maxRetries: 2,
          // Chặn trên cho CẢ lượt. Không có nó, router nhận kết nối rồi treo sẽ ăn
          // 300s (undici) x maxRetries x số step, khóa thread hàng giờ trong khi tin
          // nhắn sau xếp hàng chờ. `totalMs` bắt buộc lớn hơn IMAGE_GEN_TIMEOUT_MS.
          //
          // `totalMs` CŨNG là nguồn `abortSignal` mà AI SDK truyền vào tool
          // `execute`: ĐO THẬT trên ai@7.0.37 (probe streamText->tool), chỉ đặt
          // `totalMs=300` thì tool nhận signal bắn ở mốc 302ms. Nên các tool mạng
          // (web_fetch, send_file) forward `options.abortSignal` xuống
          // `downloadFromPublicUrl` là ĐỦ để cắt socket khi lượt hết giờ - trước
          // đây chúng bỏ qua signal nên tải nền tiếp dù lượt đã bỏ cuộc.
          // KHÔNG thêm `toolMs`: đo được nó chỉ có tác dụng khi NHỎ HƠN `totalMs`
          // (mốc `toolMs` tính từ lúc tool bắt đầu nên luôn trễ hơn), còn bằng
          // `totalMs` thì `totalMs` bắn trước -> thừa. Muốn siết riêng tool rẻ thì
          // đặt `timeout.tools[name]Ms`, nhưng nay chưa cần.
          timeout: { totalMs: getTuning("LLM_TURN_TIMEOUT_MS") },
          // Log từng tool call kèm input + đầu output: khi bot trả lời kém phải đọc
          // được ngay nó fetch trang nào và thấy gì (vụ dò vé số chỉ có số steps,
          // toàn bộ chẩn đoán phải đi đường vòng qua DB + tái hiện tay)
          onStepFinish: (step) => {
            // Step HỎNG giữa stream (lỗi trong SSE, stream đóng thiếu finish) vẫn tới đây với
            // `finishReason: "error"` và 0 tool call - không phải step ĐÃ XONG. Ghi nó vào là
            // lúc cứu, step cuối thành step không tool, lượt không vào lượt chốt và trả câu
            // rỗng (đo bằng adapter thật). Vẫn quan sát để trace thấy lần hỏng.
            if (step.finishReason !== "error") {
              stepsXong.push(step);
              soStepXongLanCuoi = stepsXong.length;
            }
            // Đếm cả step hỏng: tool có thể đã chạy trước khi stream gãy
            toolDaGoiLanNay.push(...step.toolCalls.map((c) => c.toolName));
            return quanSatStep(step);
          },
          onError,
          // Ranh giới step: sau khi có kết quả tool, TRƯỚC lần gọi LLM kế -
          // đúng điểm chèn goclaw dùng. Bản ghi đè `messages` được AI SDK mang
          // sang các step sau nên chỉ cần chèn một lần.
          // Cộng thêm: đã đọc tệp trong lượt thì gỡ tool ghi bền khỏi `activeTools`
          prepareStep: ({ messages: tinHienTai }) => prepareStep(tinHienTai),
        }),
      ghiLoiStream,
    ).catch((err: unknown) => {
      // Hết `totalMs` giữa lượt: từ ai@7.0.130 mọi promise kết quả REJECT thay
      // vì trả kết quả cụt như trước. Có step đã xong thì dựng lại kết quả từ
      // chúng để lượt đi vào lượt chốt y như cũ - người dùng nhận câu trả lời
      // từ những gì đã tra được, không phải câu báo lỗi kỹ thuật. Chưa xong
      // step nào thì không có gì để cứu: ném như mọi lỗi khác.
      //
      // Stream đóng không có `finish_reason` SAU khi đã xong step cũng cứu như
      // vậy: tool của các step trước ĐÃ chạy (có khi đã gửi file), báo "trục
      // trặc kỹ thuật" là nói sai với người nhắn; còn tool của step đang dở thì
      // chưa chạy (SDK chỉ execute khi có finish) nên lượt chốt không lặp gì.
      if ((laLoiHetGio(err) || laStreamThieuFinish(err)) && stepsXong.length > 0) {
        log.warn({ steps: stepsXong.length, err: forLog(err, 120) }, "Lượt bị cắt giữa chừng - cứu bằng các step đã xong");
        return ketQuaTuStepDaXong(stepsXong);
      }
      throw err;
    });
  };

  /**
   * Lượt CHỐT khi đã hết step: nối lại đúng những gì model vừa làm rồi hỏi lại
   * mà KHÔNG cấp tool. Không cấp tool là điểm mấu chốt - còn tool thì model lại
   * gọi tiếp và rơi vào đúng cái bẫy vừa thoát ra.
   */
  const runWrapUp = async (daLam: ModelMessage[]): Promise<string> => {
    const nhacChot: ModelMessage = {
      role: "user",
      content:
        "Bạn đã hết lượt gọi công cụ. Dựa vào những gì đã thu thập được ở trên, hãy trả lời người dùng NGAY BÂY GIỜ. Nói rõ phần nào chắc chắn, phần nào còn thiếu vì chưa tra xong - đừng bịa cho đủ. Không kể lể tiến trình, không hứa sẽ tra thêm.",
    };
    // Lượt chốt PHẢI đi qua ngân sách. Nếu không, cách chữa cho "ngữ cảnh sắp
    // tràn" lại là thực hiện một lần gọi TO HƠN lần vừa suýt tràn: nó gửi cả
    // `messages` lẫn toàn bộ `daLam` (tool call + tool result của mọi step) cộng
    // thêm lời nhắc. Chốt xong lại 400 thì mất trắng công của cả lượt.
    //
    // TÁCH HẲN câu hỏi ra khỏi vùng bị cắt, không dựa vào `soTinBaoVeCuoi`.
    //
    // Bản trước truyền `[...messages, ...daLam, nhacChot]` với
    // `soTinBaoVeCuoi: 2` kèm chú thích "tin của lượt hiện tại đứng ngay trước
    // nhacChot" - SAI về cấu trúc. Câu hỏi nằm ở cuối `messages`, tức đứng
    // trước TOÀN BỘ `daLam`; hai tin được bảo vệ thật ra là `nhacChot` và một
    // tin tool của step cuối. Mà vòng cắt bỏ tin từ ĐẦU mảng đi tới, nên thứ tự
    // bị bỏ là: history -> CÂU HỎI CỦA NGƯỜI DÙNG -> các cặp tool.
    //
    // Đo thật trên lượt nặng (20 tin history + 8 cặp tool với kết quả 100k ký
    // tự): cắt còn 5 tin và KHÔNG còn câu hỏi. Model nhận lệnh "trả lời NGAY
    // BÂY GIỜ" mà không biết người dùng hỏi gì - đúng thứ lượt chốt sinh ra để
    // tránh. Và ca này chỉ nổ ở lượt nặng, tức đúng lúc vừa đốt hết 8 step.
    // Câu hỏi là CẢ KHỐI tin của lượt (chùm ảnh + câu hỏi là nhiều tin), không phải mỗi phần tử cuối:
    // để các tấm ảnh vào phần bị cắt thì lượt chốt trả lời mà không còn thấy ảnh người ta hỏi
    const cauHoi = messages.slice(-soTinCuaLuot);
    const truocCauHoi = messages.slice(0, -soTinCuaLuot);

    // Tin chen đi vào ĐUÔI ĐƯỢC BẢO VỆ cùng câu hỏi và lời nhắc, KHÔNG vào
    // phần bị cắt. Nó là thứ mới nhất và thường là thứ SỬA yêu cầu; cắt nó đi
    // rồi bảo model "trả lời NGAY BÂY GIỜ" là chốt lại theo yêu cầu đã lỗi
    // thời, mà lượt chốt mới chính là nơi sinh ra câu gửi xuống Zalo.
    //
    // Đây là biến thể của đúng cái bẫy đã vá một lần ở khối chú thích trên -
    // lần đó là CÂU HỎI bị cắt mất, lần này là CÂU SỬA.
    // Qua CỬA NGÂN SÁCH như mọi đường dựng tin chen khác: lượt chốt là chỗ ngữ
    // cảnh chật nhất (đã cõng cả `daLam` của mọi step), nhét ảnh nguyên cỡ vào
    // đuôi được bảo vệ ở đây là đẩy `chuaChoSan` lên tới mức cắt sạch phần còn lại.
    // Lần nối: bản nháp CHƯA gửi + nhãn của nó cũng vào đuôi được bảo vệ, ngay sau câu hỏi
    // nó trả lời - để trong phần bị cắt thì vừa sai thứ tự vừa là thứ bị cắt đầu tiên
    const tinChen =
      tinChenDaKeo.length > 0
        ? await dungTinChenTrongNganSach(tinChenDaKeo, imageMode, Math.floor(tranToken / chiaNganSachChot), trustTacGia, messages)
        : null;
    const tinChenChot = tinChen ? [daLamTruoc.length > 0 ? ganNhanBanNhapChuaGui(tinChen) : tinChen] : [];
    const duoiBaoVe = [...cauHoi, ...daLamTruoc, ...tinChenChot, nhacChot];
    const chuaChoSan = uocLuongTokenTinNhan(
      duoiBaoVe,
      TOKEN_MOI_ANH_THEO_CO[getTuning("ZALO_IMAGE_QUALITY")],
    );

    const { tinNhan: phanCatDuoc, daCat: daCatChot } = catNguCanhTheoNganSach({
      tinNhan: [...truocCauHoi, ...daLam],
      // Chừa sẵn chỗ cho phần đuôi không bao giờ bị cắt. Đuôi đã chiếm hết ngân sách thì trần là 1 (cắt
      // mọi thứ cắt được), KHÔNG phải 0: với bộ cắt, 0 nghĩa là "không giới hạn" - lượt chốt sau một lần
      // tràn ngữ cảnh lại gửi nguyên lịch sử + mọi kết quả tool và tràn lần nữa.
      tranToken: tranToken > 0 ? Math.max(1, Math.floor(nganSachAnToan(tranToken) / chiaNganSachChot) - chuaChoSan) : 0,
      soTinBaoVeCuoi: 1,
      coAnh: getTuning("ZALO_IMAGE_QUALITY"),
    });
    const tinChot = [...phanCatDuoc, ...duoiBaoVe];
    if (daCatChot) log.warn({ ...daCatChot }, "Đã cắt bớt ngữ cảnh cho lượt chốt");

    // Streaming vì đúng lý do của `runOnce`, và ở đây còn cần hơn: lượt chốt
    // luôn là lượt sinh dài nhất (model phải viết câu trả lời từ mọi thứ đã
    // thu được), tức là ca dễ vượt mốc 100 giây của Cloudflare nhất.
    const r = await chayStream(
      (onError) =>
        streamText({
          model: resolveModel(agent, {
            accountId: account.id,
            threadId: latest.threadId,
            contextEpoch,
          }),
          system: buildSystemPrompt(agent, latest, memory, account, isolated),
          messages: tinChot,
          maxOutputTokens: getTuning("LLM_MAX_OUTPUT_TOKENS"),
          maxRetries: 1,
          timeout: { totalMs: getTuning("LLM_TURN_TIMEOUT_MS") },
          onError,
        }),
      ghiLoiStream,
    );
    if (getTuning("AGENT_TRACE_ENABLED")) {
      trace.push(summarizeStep(r.steps[0] ?? {}, getTuning("AGENT_TRACE_MAX_CHARS"), lanChay + 1));
    }
    return r.text;
  };

  const isGlitch = (r: Awaited<ReturnType<typeof runOnce>>) =>
    isEmptyRouterCompletion({
      text: r.text,
      toolCallCount: r.steps.reduce((sum, s) => sum + s.toolCalls.length, 0),
      totalTokens: r.totalUsage.totalTokens ?? 0,
    });

  /**
   * Dựng lại input KHÔNG kèm pixel rồi chạy lại - đường reactive fallback khi
   * provider từ chối lượt có ảnh bằng 4xx.
   */
  const thuLaiKhongPixel = async (err: unknown) => {
    const fallbackMode: ImageContextMode = "blind";
    log.warn(
      { imageMode, fallbackMode, err: forLog(err, 200) },
      "Provider từ chối lượt có ảnh (4xx) - thử lại không kèm pixel",
    );
    const rebuilt = await buildTurnMessages({
      history,
      batch,
      // Cùng bộ lọc với lần dựng đầu: thiếu thì tin đang chờ bị đọc hai lần và lịch sử không cắt về trần
      idBoQua: idDangCho,
      tranLichSu,
      override: agent,
      forceMode: fallbackMode,
      allowlist: account.allowlist,
      // Đường này từng QUÊN truyền trần, nên lượt thử lại chạy hoàn toàn không
      // có ngân sách - đúng lúc ngữ cảnh đã nặng tới mức provider vừa từ chối
      tranToken,
    });
    imageMode = rebuilt.imageMode;
    soTinCuaLuot = rebuilt.soTinCuaLuot;
    // Gắn lại SAU khi đã đổi `imageMode`: tin chen phải được dựng theo chế độ
    // MỚI, không thì lượt vừa bị từ chối vì ảnh lại nhận thêm ảnh.
    messages = rebuilt.messages;
    if (rebuilt.daCat) {
      log.warn({ ...rebuilt.daCat, tranToken }, "Ngữ cảnh vượt ngân sách ở lượt dựng lại - đã cắt bớt");
    }
    lanChay++;
    guard.datLai();
    return runOnce();
  };

  /**
   * Chữa theo ĐÚNG loại lỗi provider. Mỗi loại thử lại TỐI ĐA MỘT lần - vòng
   * lặp đã có hai tầng chịu lỗi (`maxRetries` của SDK, retry completion rỗng),
   * chồng thêm backoff nhiều tầng là ba tầng đè nhau.
   */
  const chuaLoiProvider = async (err: unknown) => {
    const loai = phanLoaiLoiProvider(err);
    log.error({ loai, ma: maHttpCua(err), err: forLog(err, 300) }, "Lượt agent lỗi từ provider");

    if (loai === "auth" || loai === "cau_hinh") {
      // KHÔNG thử lại: sai khóa (hoặc chưa nhập cấu hình) thì thử thêm chỉ chậm
      // gấp ba rồi vẫn hỏng. Ném ra để caller trả câu nói rõ đây là chuyện cấu
      // hình, không phải trục trặc thoáng qua.
      throw err;
    }

    // Quá tải / tràn ngữ cảnh khi lượt hỏng ĐÃ xong step: tool của các step đó đã chạy
    // (có khi đã gửi file, vẽ ảnh, đặt lịch). Chạy lại cả lượt là làm lại tác dụng phụ -
    // người dùng nhận hai lần. Cứu như nhánh hết giờ: dựng kết quả từ step đã xong rồi
    // vào lượt chốt không cấp tool. Chưa xong step nào thì giữ cách cũ bên dưới.
    if ((loai === "rate_limit" || loai === "context_overflow") && stepsLanCuoi.length > 0) {
      if (loai === "rate_limit") {
        const cho = giayChoLai(err) ?? 5;
        await new Promise((r) => setTimeout(r, cho * 1000));
      } else {
        chiaNganSachChot = 2;
      }
      log.warn({ loai, steps: stepsLanCuoi.length }, "Lỗi provider sau khi tool đã chạy - chốt bằng các step đã xong");
      return ketQuaTuStepDaXong(stepsLanCuoi);
    }

    if (loai === "rate_limit") {
      const cho = giayChoLai(err) ?? 5;
      log.warn({ giayCho: cho }, "Provider siết nhịp - chờ rồi thử lại đúng 1 lần");
      await new Promise((r) => setTimeout(r, cho * 1000));
      lanChay++;
      guard.datLai();
      return runOnce();
    }

    if (loai === "context_overflow") {
      // Cắt SÂU HƠN lần đầu (một nửa ngân sách thường): provider vừa nói thẳng
      // là quá dài, nên ước lượng của mình đang lạc quan hơn thực tế.
      const { tinNhan: hep, daCat } = catNguCanhTheoNganSach({
        tinNhan: messages,
        tranToken: Math.floor(nganSachAnToan(tranToken) / 2),
        soTinBaoVeCuoi: soTinCuaLuot,
        coAnh: getTuning("ZALO_IMAGE_QUALITY"),
      });
      log.warn({ ...daCat }, "Provider báo tràn ngữ cảnh - cắt sâu hơn rồi thử lại 1 lần");
      // Gắn tin chen SAU khi cắt: nó là thứ mới nhất và có thể là thứ ĐỔI yêu
      // cầu, cắt nó đi để giữ history cũ là giữ nhầm phần. `taoBoChenTin` đã tự
      // bỏ ảnh khi tin chen quá to nên nó không phải thủ phạm gây tràn.
      messages = hep;
      lanChay++;
      guard.datLai();
      return runOnce();
    }

    // transient + unknown: `maxRetries` của SDK đã thử rồi mà vẫn hỏng, thử
    // thêm ở đây chỉ lặp lại đúng việc đó. Ném ra cho caller báo người dùng.
    throw err;
  };

  /**
   * Một lần trọn: chạy vòng lặp, chữa lỗi provider, chốt khi hết step - ra câu trả lời
   * cuối. Tách thành hàm để lần kiểm sau bước cuối (dưới cùng) gọi lại được nguyên
   * đường này cho lần nối, kể cả mọi nhánh chữa lỗi và lượt chốt.
   */
  const hoanThanhMotLan = async (): Promise<AgentTurnResult> => {
    let result: Awaited<ReturnType<typeof runOnce>>;
    try {
      result = await runOnce();
    } catch (err) {
      if (laStreamThieuFinish(err) && soStepXongLanCuoi === 0) {
        // Glitch "200 rỗng" của 9Router mang hình dạng mới từ
        // @ai-sdk/openai-compatible@3.0.33: stream đóng không có `finish_reason`
        // giờ là LỖI chứ không còn là kết quả rỗng 0 token, nên nhánh `isGlitch`
        // bên dưới không bao giờ thấy nó. Thử lại đúng 1 lần như nhánh đó.
        //
        // CHỈ khi chưa xong step nào: không có finish thì SDK không execute tool
        // của step đang dở (cổng finishReason 'stop'/'tool-calls'), nên chạy lại
        // không gửi trùng file/ảnh. Đã xong step thì `runOnce` tự cứu bằng các
        // step đó (đi vào lượt chốt) - KHÔNG chạy lại cả lượt, vì tool của step
        // trước đã chạy và chạy lại là làm lại tác dụng phụ.
        log.warn("Router đóng stream không có finish_reason - thử lại 1 lần");
        lanChay++;
        guard.datLai();
        result = await runOnce();
      } else {
        // Reactive fallback: lượt đang đính pixel mà provider từ chối bằng 4xx
        // (endpoint ngoài 9Router không khai capability, detect đoán lạc quan) ->
        // ghi nhớ model mù + dựng lại input không pixel rồi thử lại 1 lần.
        // Combo qua 9Router không rơi vào đây - router lột ảnh êm, không lỗi.
        // Ảnh có thể nằm ở TIN CHEN (chùm tới giữa lượt), không chỉ ở `messages` - xét cả hai
        const coAnh = hasImageParts(messages) || tinChenDaKeo.some((m) => m.images.some((i) => i.localPath));
        if (imageMode !== "native" || !coAnh || !isImageRejectionError(err)) {
          // KHÔNG phải lỗi ảnh: phân loại rồi chữa đúng bệnh. Nhánh này phải nằm
          // SAU nhánh ảnh ở trên - lỗi ảnh cũng là 400, để bộ phân loại chạy trước
          // thì nó ra "unknown" và đường bỏ pixel không bao giờ chạy.
          result = await chuaLoiProvider(err);
        } else {
          markModelNoVision(agent);
          result = await thuLaiKhongPixel(err);
        }
      }
    }

    // 9Router thỉnh thoảng trả 200 + completion rỗng (0 token). maxRetries của
    // SDK không retry vì response "thành công" - phải tự thử lại 1 lần.
    if (isGlitch(result)) {
      log.warn("Router trả completion rỗng (0 token) - thử lại 1 lần");
      lanChay++;
      guard.datLai();
      result = await runOnce();
    }

    // Provider chặn lượt (vd bộ lọc an ninh mạng của OpenAI) mà 9Router đổi lỗi
    // thành chữ "[Error] ..." nối vào câu trả lời, 0 token, finish stop - SDK coi
    // là thành công. Chỉ còn câu lỗi thì thử lại 1 lần, CHỈ khi chưa có tool nào
    // chạy (chạy lại là làm lại tác dụng phụ). Bộ lọc không tất định: ca thật
    // 2026-11-23 có lượt giữa chuỗi lượt bị chặn vẫn qua.
    const docLoiRouter = () =>
      tachLoiRouterDoiLotChu({ text: result.text, outputTokens: result.steps.at(-1)?.usage?.outputTokens ?? 0 });
    let loiRouter = docLoiRouter();
    if (loiRouter && !loiRouter.phanTruoc && result.steps.length === 1 && result.steps[0]!.toolCalls.length === 0) {
      log.warn({ loi: forLog(loiRouter.loi, 300) }, "Provider chặn lượt, router trả lỗi dưới dạng chữ - thử lại 1 lần");
      lanChay++;
      guard.datLai();
      result = await runOnce();
      loiRouter = docLoiRouter();
    }
    if (loiRouter) {
      log.warn(
        { loi: forLog(loiRouter.loi, 300), conCauTraLoi: Boolean(loiRouter.phanTruoc) },
        "Provider chặn lượt, router nối câu lỗi vào chữ - bỏ câu lỗi",
      );
    }

    const doLechUocLuong = soSanhUocLuong(
      uocLuongTokenTinNhan(messages, TOKEN_MOI_ANH_THEO_CO[getTuning("ZALO_IMAGE_QUALITY")]),
      result.steps[0]?.usage?.inputTokens,
    );

    // info + kèm tên tool: khi bot trả lời kém ("chưa lấy được kết quả...") phải
    // nhìn được ngay nó ĐÃ gọi gì - trước đây chỉ có số steps, debug toàn phải đoán
    log.info(
      {
        batchSize: batch.length,
        // Số tin người dùng nhắn thêm giữa lượt. Có mặt ở đây vì `uocLuong` bên
        // dưới ước theo `messages` (KHÔNG có tin chen) còn số thật thì có - lượt
        // nào khác 0 là lượt phải loại khỏi việc hiệu chỉnh hai hằng số ước lượng.
        soTinChen: tinChenDaKeo.length,
        // native = model tự đọc ảnh; blind = bỏ ảnh. Lượt bị reactive fallback thì
        // đây là chế độ THẬT đã chạy (blind), không phải chế độ ban đầu.
        imageMode,
        steps: result.steps.length,
        finishReason: result.finishReason,
        // Model THẬT đã trả lời (router có thể âm thầm route sang model khác)
        model: result.response.modelId,
        reasoningEffort: resolveReasoningEffort(agent),
        // > 0 là bằng chứng CHẮC CHẮN cache đang trúng. Bằng 0 thì KHÔNG kết luận
        // được gì: đọc source 9Router (`translator/response/openai-responses.js`)
        // thì nó CÓ đọc `input_tokens_details.cached_tokens` và truyền vào
        // `buildUsage`, nhưng `buildUsage` (`translator/concerns/usage.js`) chỉ
        // thêm `prompt_tokens_details` khi giá trị > 0 - nên "upstream báo 0 lần
        // trúng" và "upstream không báo trường này" về tới client giống hệt nhau.
        // Muốn biết thật thì soi CACHED TOKENS trên dashboard 9Router.
        cachedTokens: result.totalUsage.inputTokenDetails?.cacheReadTokens ?? 0,
        toolCalls: result.steps.flatMap((step) => step.toolCalls.map((call) => call.toolName)),
        usage: result.totalUsage,
        // Ước lượng cạnh SỐ THẬT, ghi ở MỌI lượt chứ không chỉ lượt bị cắt.
        //
        // Đây là đường hiệu chỉnh cho hai hằng số trong `token-estimate.ts` (ký
        // tự/token và token mỗi ảnh): không đo được từ bảng `agent_turns` vì cột ở
        // đó là TỔNG qua mọi step. So với step ĐẦU - lần gọi duy nhất mà input đúng
        // bằng system + tools + messages vừa gửi (step sau đã cộng tool result).
        //
        // `kyTuInput` phủ ĐÚNG phạm vi `that` (system + tools schema + messages) vì
        // `system:`/`tools:` gửi tách khỏi `messages` - chỉ đếm messages thì tử số
        // hụt. Trên lượt KHÔNG ảnh + soTinChen=0, `kyTuInput / that` (lấy `that` từ
        // `uocLuong.that`) là tỉ lệ ký-tự/token đo được để chỉnh `KY_TU_MOI_TOKEN`.
        //
        // CẢNH BÁO khi hiệu chỉnh: DÙNG `kyTuInput / uocLuong.that`, KHÔNG dùng
        // `uocLuong.lechPhanTram`. Trường `uocLuong` so TOKEN ước lượng CHỈ TỪ
        // messages với `that` phủ đủ system+tools -> `lechPhanTram` lệch thấp có hệ
        // thống (chỉ để đọc nhanh cạnh số thật, không phải mẫu số hiệu chỉnh).
        kyTuInput: demKyTuInputDayDu(heThongDaGui, toolSetDaGui, messages),
        uocLuong: doLechUocLuong,
      },
      "Hoàn thành lượt agent",
    );

    // Vẫn rỗng sau retry: trả lời fallback thay vì im lặng bỏ treo người nhắn.
    // Lượt "chỉ thả reaction" hợp lệ không dính nhánh này (có tool call + token).
    if (isGlitch(result)) {
      log.error(
        "Router trả completion rỗng 2 lần liên tiếp - trả lời fallback. Cần soi log 9Router.",
      );
      return {
        text: ROUTER_DOWN_REPLY,
        usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0, steps: result.steps.length },
        duPhong: "router-rong",
      };
    }

    // Câu lỗi của provider không bao giờ được xuống Zalo, cũng không vào lịch sử
    // (lượt sau model đọc lại chữ "cybersecurity risk" của chính nó)
    if (loiRouter && !loiRouter.phanTruoc) {
      return {
        text: ROUTER_DOWN_REPLY,
        usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0, steps: result.steps.length },
        duPhong: "router-chan",
      };
    }

    // Chạm trần step: vòng lặp dừng vì HẾT LƯỢT chứ không phải vì model xong việc,
    // nên `result.text` là text của step đang-gọi-tool. Từ lúc persona dạy model
    // kể tiến trình, text đó là câu tường thuật kiểu "Đủ 2 nguồn - giờ đối chiếu
    // và trả lời." - gửi thẳng xuống Zalo là người dùng nhận đúng câu đó làm câu
    // trả lời, rồi lượt sau model đọc history thấy mình đã trả lời như vậy.
    // (Trước khi có persona đó thì text rỗng và bot im lặng - cũng hỏng.)
    // Chữa bằng một lượt chốt KHÔNG cấp tool: model buộc phải viết câu trả lời từ
    // những gì đã thu thập, thay vì vứt bỏ toàn bộ công sức của 8 step.
    //
    // Từ khi `stopWhen` có thêm điều kiện TOKEN, lượt còn dừng sớm được với
    // `steps.length < maxSteps` - nên điều kiện phải là `canLuotChot` (step cuối
    // còn gọi tool) chứ không phải `hitStepLimit` (đòi thêm đủ step). Dùng nhầm
    // hàm cũ thì lượt dừng vì token gửi thẳng câu tường thuật xuống Zalo.
    const lastStepToolCalls = result.steps.at(-1)?.toolCalls.length ?? 0;
    // Câu "nhận xét dữ liệu" model lỡ viết ở đầu câu trả lời chốt - bỏ trước khi
    // gửi VÀ trước khi ghi lịch sử (`cau-tu-thuat-dau-tra-loi.ts`). Chỉ log độ dài.
    const coGoiTool = result.steps.some((step) => step.toolCalls.length > 0);
    const lamSachCauChot = (text: string) => {
      const kq = boCauTuThuatDau(text, { coGoiTool });
      if (kq.daBo) log.info({ kyTuDaBo: text.length - kq.text.length }, "Bỏ câu nhận xét dữ liệu ở đầu câu trả lời");
      return kq.text;
    };
    if (canLuotChot({ lastStepToolCalls })) {
      // Nhãn phải kể ĐÚNG một trong BA điều kiện dừng. Bản đầu chỉ có hai nên viết
      // nhị phân "hết step" : "chạm trần token"; guard thêm vào sau, và mọi lần
      // guard chặn đều bị log ghi nhầm là chạm trần token - đúng dòng log mà người
      // ta đọc để hiểu vì sao lượt cụt.
      const hetStep = hitStepLimit({
        stepCount: result.steps.length,
        maxSteps: tranStep,
        lastStepToolCalls,
      });
      const chan = guard.lyDoChan();
      log.warn(
        {
          steps: result.steps.length,
          maxSteps: tranStep,
          lyDo: nhanLyDoDung({ maGuardChan: chan?.ma, hetStep }),
          // Giữ nguyên câu của guard: nó đã nói rõ tool nào, bao nhiêu lần
          guard: chan?.thongDiep,
        },
        "Vòng lặp dừng khi model vẫn đang gọi tool - chạy một lượt chốt không cấp tool",
      );
      const chot = await runWrapUp(result.response.messages).catch((err: unknown) => {
        log.error({ err }, "Lượt chốt cũng lỗi");
        return null;
      });
      const cauChot = chot ? lamSachCauChot(chot.trim()) : undefined;
      return {
        text: cauChot || STEP_LIMIT_REPLY,
        ...(cauChot ? {} : { duPhong: "het-step" as const }),
        usage: {
          inputTokens: result.totalUsage.inputTokens ?? 0,
          outputTokens: result.totalUsage.outputTokens ?? 0,
          totalTokens: result.totalUsage.totalTokens ?? 0,
          steps: result.steps.length,
        },
      };
    }

    return {
      text: lamSachCauChot((loiRouter ? loiRouter.phanTruoc : result.text).trim()),
      usage: {
        inputTokens: result.totalUsage.inputTokens ?? 0,
        outputTokens: result.totalUsage.outputTokens ?? 0,
        totalTokens: result.totalUsage.totalTokens ?? 0,
        steps: result.steps.length,
      },
    };
  };

  /**
   * Lần kiểm SAU BƯỚC CUỐI. Tin chen chỉ được chèn ở ranh giới step (`prepareStep`), mà
   * step chỉ có chữ là step cuối - sau nó không còn ranh giới nào. 56% lượt chat chỉ có
   * một step, nên tin người dùng nhắn thêm trong lúc bot đang viết bị đỗ lại rồi chạy
   * thành lượt mới ngay khi câu này gửi đi: bot trả lời HAI lần, câu đầu thường là câu
   * hỏi lại mà tin sau đã trả lời (đo prod 30 ngày: 49 ca, 24 câu đầu kết bằng "?").
   *
   * Có tin mới của đúng người đó thì CHƯA gửi bản nháp: đưa nó vào ngữ cảnh như câu trả
   * lời dở của chính mình rồi chạy thêm một lần với tin mới. Cụm tin còn đang gõ dở thì
   * chờ nốt (`choGoXong`). Trần số lần nối để người gõ liên tục không giữ lượt mãi.
   * Lần nối hỏng hoặc chỉ ra câu dự phòng thì vẫn gửi bản nháp - tệ nhất cũng như cũ.
   *
   * CHỈ nối khi lần vừa chạy không gọi tool nào ngoài thả cảm xúc: lần nối không thấy tool
   * call của lần trước (gửi lại ảnh/file/video), và lượt có tool thường dài - nối là nhân đôi
   * thời gian giữ khóa. Lượt nhiều step vốn đã có `prepareStep` chèn tin ở ranh giới step.
   */
  const layTinChenSauBuocCuoi = async (): Promise<ParsedMessage[]> => {
    if (!layTinChen || !getTuning("MID_TURN_INJECTION_ENABLED")) return [];
    try {
      const moi = await layTinChen({ choGoXong: true });
      tinChenDaKeo.push(...moi);
      return moi;
    } catch (err) {
      log.error({ err }, "Kiểm tin mới sau bước cuối lỗi - gửi câu trả lời như bình thường");
      return [];
    }
  };

  const chiThaCamXuc = () => toolDaGoiLanNay.every((ten) => ten === "add_reaction");
  toolDaGoiLanNay = [];
  let ketQua = await hoanThanhMotLan();
  const usageCongDon = { ...ketQua.usage };
  for (let lanNoi = 0; lanNoi < TRAN_NOI_SAU_BUOC_CUOI && !ketQua.duPhong && chiThaCamXuc(); lanNoi++) {
    const mocTinChen = tinChenDaKeo.length;
    const moi = await layTinChenSauBuocCuoi();
    if (moi.length === 0) break;
    log.info({ soTin: moi.length, lanNoi: lanNoi + 1 }, "Người dùng nhắn thêm lúc bot vừa viết xong - chưa gửi, trả lời gộp cả tin mới");
    // Chỉ bản nháp MỚI NHẤT; bản RỖNG (lượt chỉ thả cảm xúc) không đưa vào - khối chữ rỗng có
    // provider từ chối
    daLamTruoc.length = 0;
    if (ketQua.text.trim()) daLamTruoc.push({ role: "assistant", content: ketQua.text });
    toolDaGoiLanNay = [];
    // +2: lượt chốt của lần trước (nếu có) đã ghi trace với lanChay + 1 - không dùng trùng số
    lanChay += 2;
    guard.datLai();
    const noi = await hoanThanhMotLan().catch((err: unknown) => {
      log.error({ err: forLog(err, 300) }, "Lần nối sau tin mới lỗi - gửi bản nháp, trả tin mới về hàng chờ");
      return null;
    });
    if (!noi || noi.duPhong) {
      // Hỏng: gửi bản nháp, mọi tin lấy từ lần kiểm này (cả tin chen giữa lần nối) về hàng chờ
      // thành lượt riêng - đúng như khi chưa có lần kiểm này
      traLaiTinChen?.(tinChenDaKeo.slice(mocTinChen));
      break;
    }
    usageCongDon.inputTokens += noi.usage.inputTokens;
    usageCongDon.outputTokens += noi.usage.outputTokens;
    usageCongDon.totalTokens += noi.usage.totalTokens;
    usageCongDon.steps += noi.usage.steps;
    // Lần nối chỉ thả cảm xúc (tin mới kiểu "cảm ơn"): vẫn gửi bản nháp - nội dung thật nằm ở đó
    if (!noi.text.trim()) break;
    ketQua = noi;
  }
  return { ...ketQua, usage: usageCongDon };
}
