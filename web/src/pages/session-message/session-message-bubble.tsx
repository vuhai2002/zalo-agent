import type { MessageItem } from "../../dashboard-api-client";
import { formatTime } from "../../shared/ui-bits";
import { MessageContactCard, MessageFileCard, MessageLinkCard, MessageVoiceCard } from "./message-attachment-cards";
import { MessagePhotos, MessageVideoTile } from "./message-photo-video";
import { MessageQuoteBlock } from "./message-quote-block";
import { RichMessageText } from "./rich-message-text";
import { chuHienThiCuaTin } from "./chu-hien-thi-cua-tin";
import { spanTuKieuChu } from "./zalo-text-style-spans";

/**
 * Một tin (hoặc một album ảnh đã gộp) trên trang Sessions, dựng như Zalo: tin người khác bên trái nền
 * trắng kèm tên, tin của bot bên phải nền xanh nhạt; ô trích dẫn khi là tin trả lời; ảnh, thẻ tệp, ô
 * video, tin thoại (kèm lời bot đã chép), thẻ link, danh thiếp; chữ giữ màu/đậm/cỡ/danh sách.
 * Tin cũ ghi trước khi có dữ liệu hiển thị thì hiện chữ như trước.
 */
export function SessionMessageBubble({ tin }: { tin: MessageItem[] }) {
  const m = tin[0]!;
  const laBot = m.role === "assistant";
  const h = m.hienThi;
  const { chu, loiChepThoai } = chuHienThiCuaTin(m);
  // Album đã gộp: ảnh của mọi tin trong khối; chú thích (nếu có) của tin đầu
  const anh = tin.flatMap((t) => t.hienThi?.anh ?? []);
  const cuoi = tin[tin.length - 1]!;

  return (
    <div className={`flex ${laBot ? "justify-end" : "justify-start"}`}>
      <div className={`flex min-w-0 max-w-[85%] flex-col ${laBot ? "items-end" : "items-start"}`}>
        <div
          className={`min-w-0 max-w-full rounded-lg px-3 py-2 text-[14.5px] leading-[1.5] text-chat-ink ${
            laBot
              ? "border border-bubble-self-line bg-bubble-self"
              : "border border-black/5 bg-bubble shadow-[0_1px_1px_rgba(0,0,0,0.05)] dark:border-white/5"
          }`}
        >
          {!laBot && (m.senderName || m.denTre) && (
            <div className="mb-1 flex items-center gap-1.5 text-[12px] text-chat-time">
              {m.senderName && <span className="truncate">{m.senderName}</span>}
              {m.denTre && (
                <span
                  title="Tin tới lúc hệ thống bot bị gián đoạn - bot nhận trễ"
                  className="shrink-0 rounded bg-amber-100 px-1 text-[10px] font-medium text-amber-800 dark:bg-amber-900/40 dark:text-amber-300"
                >
                  đến trễ
                </span>
              )}
            </div>
          )}
          {m.trichDan && <MessageQuoteBlock trichDan={m.trichDan} />}
          {(anh.length > 0 || h?.video || h?.tep?.length || h?.thoai || h?.danhThiep) && (
            <div className={`space-y-1.5 ${chu ? "mb-1.5" : ""}`}>
              {anh.length > 0 && <MessagePhotos anh={anh} />}
              {h?.video && <MessageVideoTile video={h.video} />}
              {h?.tep?.map((t, i) => <MessageFileCard key={i} tep={t} />)}
              {h?.thoai && <MessageVoiceCard thoai={h.thoai} loiChep={loiChepThoai} />}
              {h?.danhThiep && <MessageContactCard the={h.danhThiep} />}
            </div>
          )}
          {chu && <RichMessageText text={chu} styles={spanTuKieuChu(m.dinhDang, chu.length)} />}
          {h?.link && <MessageLinkCard link={h.link} />}
          <div className="mt-1 text-[11px] tabular-nums text-chat-time">{formatTime(cuoi.createdAt)}</div>
        </div>
      </div>
    </div>
  );
}
