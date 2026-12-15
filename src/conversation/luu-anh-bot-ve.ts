import fs from "node:fs";
import path from "node:path";
import { dataDir } from "../config/env.js";
import { createLogger } from "../shared/logger.js";
import { sanitizeSegment } from "./media-duong-dan.js";

const log = createLogger("media-store");

/**
 * Lưu ảnh BOT tự vẽ vào kho ảnh của cuộc trò chuyện, cạnh ảnh người dùng gửi.
 *
 * Vì sao: người dùng hay nhờ "chỉnh lại" ảnh vừa vẽ. Không lưu thì lượt sau bot
 * không có ảnh đó để gửi lại cho model sửa - chỉ còn cách vẽ lại từ đầu, ra một
 * ảnh khác hẳn. Cùng thư mục với ảnh nhận được nên hưởng chung hạn lưu
 * (`cleanupExpiredMedia`) và lệnh xóa ngữ cảnh thread (`xoaMediaCuaThread`).
 *
 * Trả `null` khi ghi hỏng: ảnh đã gửi tới người dùng rồi, hỏng ở đây không được
 * làm hỏng lượt - chỉ mất khả năng chỉnh lại tấm này.
 */
export function luuAnhBotVe(accountId: string, threadId: string, data: Buffer, ext: string, now = Date.now()): string | null {
  const relPath = ["media", sanitizeSegment(accountId), sanitizeSegment(threadId), `bot-${now}.${sanitizeSegment(ext)}`].join("/");
  try {
    const absPath = path.join(dataDir, relPath);
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    fs.writeFileSync(absPath, data);
    return relPath;
  } catch (err) {
    log.warn({ err, accountId, threadId }, "Không lưu được ảnh bot vẽ - lần sau không chỉnh lại được tấm này");
    return null;
  }
}
