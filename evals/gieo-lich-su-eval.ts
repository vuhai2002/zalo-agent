import fs from "node:fs";
import path from "node:path";
import type { EvalCase } from "./eval-case-type.js";
import { duongDanAnhEval } from "./anh-eval.js";

/**
 * Gieo lịch sử dựng sẵn của một case vào DB tạm, kể cả TỆP / VIDEO gắn với từng dòng.
 *
 * Tệp đi qua đúng kho thật (`ghiTepDen`, gắn `history_row_id` như đường nhận tin), còn nội dung nạp
 * thẳng vào cache chữ đã trích (`luuNoiDungTep`) - `doc_file` / `nghe_noi_dung` đọc từ cache nên ca đo
 * không tải gì từ mạng, mà vẫn đi qua đủ đường chọn tệp, đánh số, dựng kết quả của tool thật.
 *
 * Import ĐỘNG bên trong hàm: gọi sau `setupTestEnv()` (bẫy `database.ts` mở SQLite ở module scope).
 */
export async function gieoLichSu(
  accountId: string,
  threadId: string,
  lichSu: NonNullable<EvalCase["lichSuTruoc"]>,
  /** Thư mục dữ liệu của DB tạm - ảnh của dòng lịch sử chép vào `media/` của nó như ảnh đã lưu */
  dataDir?: string,
): Promise<void> {
  const historyStore = await import("../src/conversation/history-store.js");
  const tepStore = await import("../src/attachments/attachment-store.js");
  const now = new Date();
  for (const tin of lichSu) {
    const rowId = historyStore.appendMessage(accountId, threadId, {
      role: tin.role,
      content: tin.content,
      ...(tin.role === "user"
        ? { senderName: tin.nguoiGui?.ten ?? "Người dùng eval", senderId: tin.nguoiGui?.id ?? "eval-user" }
        : {}),
      ...(tin.chumAnh ? { chumAnh: tin.chumAnh } : {}),
      ...(tin.createdAt ? { createdAt: tin.createdAt } : {}),
      ...(tin.denTre ? { denTre: true } : {}),
      ...(tin.dinhDang ? { dinhDang: tin.dinhDang } : {}),
      ...(tin.msgId ? { msgId: tin.msgId } : {}),
    });
    if (tin.anh && tin.anh.length > 0 && dataDir) {
      const duongDan: string[] = [];
      for (const [i, spec] of tin.anh.entries()) {
        const rel = `media/eval/${threadId}/h${rowId}-${i}.png`;
        duongDan.push(rel);
        // "het-han": ảnh đã bị dọn theo hạn lưu - dòng còn đường dẫn mà tệp không còn
        if (spec === "het-han") continue;
        fs.mkdirSync(path.join(dataDir, path.dirname(rel)), { recursive: true });
        fs.copyFileSync(await duongDanAnhEval(dataDir, spec), path.join(dataDir, rel));
      }
      historyStore.setMessageImages(rowId, duongDan);
    }
    if (!tin.tep) continue;
    const t = tin.tep;
    const id = tepStore.ghiTepDen(
      accountId,
      threadId,
      rowId,
      "eval-user",
      { href: `https://f.dlfl.vn/eval/${encodeURIComponent(t.ten)}`, ten: t.ten, duoiKhai: t.duoi, coKhai: 1000, ...(t.loai ? { loai: t.loai } : {}) },
      now,
    );
    tepStore.luuNoiDungTep(
      id,
      t.loai
        ? { dinhDang: "am-thanh", noiDung: [{ nhan: "lời thoại", chu: t.noiDung, nguon: "chu" }], trangDaOcr: [] }
        : { dinhDang: t.duoi === "xlsx" ? "xlsx" : t.duoi === "docx" ? "docx" : "pdf", soTrang: 1, noiDung: [{ nhan: "Trang 1", chu: t.noiDung, nguon: "chu" }], trangDaOcr: [] },
      now,
    );
  }
}
