import type { MessageItem } from "../../dashboard-api-client";

/**
 * Ô trích dẫn của tin trả lời, như Zalo: tên người viết tin gốc + nội dung gộp một dòng (dài thì cắt
 * "..."). Rê chuột xem đủ. Người viết ngoài danh sách cho phép mang nhãn "chưa xác minh" - đúng nhãn
 * model thấy.
 */
export function MessageQuoteBlock({ trichDan }: { trichDan: NonNullable<MessageItem["trichDan"]> }) {
  const ten = trichDan.laBot ? "Bot" : trichDan.ten || "Tin nhắn";
  const chu = trichDan.chu.replace(/\s+/g, " ").trim() || "(tin không có chữ)";
  return (
    <div
      title={chu}
      className="mb-1.5 block w-full rounded-md border-l-2 border-zalo-500 bg-black/[0.04] px-2 py-1 text-left text-[12.5px] dark:bg-white/5"
    >
      <div className="flex items-center gap-1.5 font-semibold text-chat-ink">
        <span className="truncate">{ten}</span>
        {trichDan.chuaXacMinh && (
          <span className="shrink-0 rounded bg-amber-100 px-1 text-[10px] font-medium text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
            chưa xác minh
          </span>
        )}
      </div>
      <div className="truncate text-chat-time">{chu}</div>
    </div>
  );
}
