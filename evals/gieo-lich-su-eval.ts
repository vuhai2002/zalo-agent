import fs from "node:fs";
import path from "node:path";
import type { EvalCase } from "./eval-case-type.js";

/**
 * Gieo lịch sử dựng sẵn của một case vào DB tạm, kể cả TỆP / VIDEO gắn với từng dòng.
 *
 * Tệp đi qua đúng kho thật (`ghiTepDen`, gắn `history_row_id` như đường nhận tin), còn nội dung nạp
 * thẳng vào cache chữ đã trích (`luuNoiDungTep`) - `doc_file` / `nghe_noi_dung` đọc từ cache nên ca đo
 * không tải gì từ mạng, mà vẫn đi qua đủ đường chọn tệp, đánh số, dựng kết quả của tool thật.
 *
 * Import ĐỘNG bên trong hàm: gọi sau `setupTestEnv()` (bẫy `database.ts` mở SQLite ở module scope).
 */
export async function gieoLichSu(accountId: string, threadId: string, lichSu: NonNullable<EvalCase["lichSuTruoc"]>): Promise<void> {
  const historyStore = await import("../src/conversation/history-store.js");
  const tepStore = await import("../src/attachments/attachment-store.js");
  const now = new Date();
  for (const tin of lichSu) {
    const rowId = historyStore.appendMessage(accountId, threadId, {
      role: tin.role,
      content: tin.content,
      ...(tin.role === "user" ? { senderName: "Người dùng eval", senderId: "eval-user" } : {}),
      ...(tin.createdAt ? { createdAt: tin.createdAt } : {}),
      ...(tin.denTre ? { denTre: true } : {}),
      ...(tin.dinhDang ? { dinhDang: tin.dinhDang } : {}),
      ...(tin.msgId ? { msgId: tin.msgId } : {}),
    });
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

/**
 * Thay `persistBatchImages` trong eval: chép ảnh fixture vào thư mục media của DB tạm và gắn `localPath`,
 * thay vì tải từ CDN Zalo. Ảnh được ghi vào lịch sử y như lượt thật (`ganAnhVaoHistory` chạy sau đó).
 */
export function chepAnhGuiKem(
  dataDir: string,
  c: Pick<EvalCase, "ten" | "anhGuiKem">,
  msgs: { images: { url: string; localPath?: string }[] }[],
  /** `EVAL_ANH_THAY`: đo ẢNH THẬT trên máy mà không đưa nó vào repo - thay mọi ảnh của ca bằng tệp này */
  anhThay?: string,
): void {
  const ds = anhThay ? (c.anhGuiKem ?? []).map(() => anhThay) : (c.anhGuiKem ?? []);
  for (const m of msgs) {
    m.images.forEach((anh, i) => {
      const nguon = ds[i];
      if (!nguon) return;
      const rel = `media/eval/${c.ten}-${i}${path.extname(nguon)}`;
      fs.mkdirSync(path.join(dataDir, "media/eval"), { recursive: true });
      fs.copyFileSync(path.resolve(nguon), path.join(dataDir, rel));
      anh.localPath = rel;
    });
  }
}
