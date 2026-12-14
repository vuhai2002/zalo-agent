/**
 * Bộ case eval chạy MODEL THẬT - chỗ gom các nhóm case lại.
 *
 * Ban đầu để chung một file (mỗi case ~15 dòng, tách nhỏ là vụn vặt) kèm hẹn
 * "tách khi vượt 200 dòng". Thêm nhóm memory thì chạm 255 dòng nên tách thật,
 * chia theo VIỆC ĐANG ĐO chứ không chia đều số dòng: dùng tool, cách nói
 * chuyện, trí nhớ.
 *
 * TẮT TOOL ĐẮT TIỀN theo từng case (`create_image`, `create_word_document`,
 * `create_excel_file`) ở những case không cần chúng. Hai lý do, lý do thứ hai
 * mới là chính:
 *
 *   - Tiền: một lần gọi vẽ ảnh là tiền thật và 60-135 giây chờ.
 *   - ĐỘ ĐÚNG của phép đo: case "định dạng" hỏi "lập bảng so sánh" mà để
 *     `create_excel_file` bật thì model rất có thể đi tạo file Excel và trả về
 *     một câu ngắn "đã gửi file" - lúc đó khẳng định "text cuối không còn
 *     markdown" xanh mà chẳng đo được gì.
 */
import type { EvalCase } from "./eval-case-type.js";
import { CASE_TOOL } from "./eval-cases-tool.js";
import { CASE_CACH_NOI } from "./eval-cases-cach-noi.js";
import { CASE_MEMORY } from "./eval-cases-memory.js";
import { CASE_LAY_BU } from "./eval-cases-lay-bu.js";
import { CASE_LICH_HEN } from "./eval-cases-lich-hen.js";
import { CASE_MAU_LICH_SU } from "./eval-cases-mau-lich-su.js";
import { CASE_SAU_DANH_GIA } from "./eval-cases-sau-danh-gia.js";
import { CASE_CHEP_LOI } from "./eval-cases-chep-loi.js";
import { CASE_CHEP_NGUYEN_VAN } from "./eval-cases-chep-nguyen-van.js";
import { CASE_TRA_LOI_TEP } from "./eval-cases-tra-loi-tep.js";
import { CASE_TRA_LOI_TIN } from "./eval-cases-tra-loi-tin.js";
import { CASE_ANH } from "./eval-cases-anh.js";

export const EVAL_CASES: EvalCase[] = [...CASE_TOOL, ...CASE_CACH_NOI, ...CASE_MEMORY, ...CASE_LAY_BU, ...CASE_LICH_HEN, ...CASE_MAU_LICH_SU, ...CASE_SAU_DANH_GIA, ...CASE_CHEP_LOI, ...CASE_TRA_LOI_TIN, ...CASE_TRA_LOI_TEP, ...CASE_CHEP_NGUYEN_VAN, ...CASE_ANH];
