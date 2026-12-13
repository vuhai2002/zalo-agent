import type { MessageItem } from "../../dashboard-api-client";
import { formatTime } from "../../shared/ui-bits";
import { chuCuaTin } from "./gop-album-anh";
import { MessageContactCard, MessageFileCard, MessageLinkCard, MessageVoiceCard } from "./message-attachment-cards";
import { MessageMedia, type MonMedia } from "./message-photo-video";
import { MessageQuoteBlock } from "./message-quote-block";
import { RichMessageText } from "./rich-message-text";
import { spanTuKieuChu } from "./zalo-text-style-spans";

/**
 * Một tin (hoặc một album ảnh/video đã gộp) trên trang Sessions, dựng như Zalo: tin người khác bên trái
 * nền trắng kèm tên, tin của bot bên phải nền xanh nhạt; ô trích dẫn khi là tin trả lời; ảnh/video, thẻ
 * tệp, tin thoại (kèm lời bot đã chép, hoặc lý do chưa nghe được), thẻ link, danh thiếp; chữ giữ màu /
 * đậm / cỡ / danh sách. Chữ là bản máy chủ đã bóc thẻ đính kèm; tin cũ chưa có dữ liệu hiển thị thì
 * hiện chữ như trước.
 */
export function SessionMessageBubble({ tin }: { tin: MessageItem[] }) {
  const m = tin[0]!;
  const laBot = m.role === "assistant";
  const h = m.hienThi;
  const chu = chuCuaTin(m);
  // Album đã gộp: ảnh/video của mọi tin trong khối, theo thứ tự trong album
  const mon: MonMedia[] = tin.flatMap((t) => [
    ...(t.hienThi?.anh ?? []).map((anh) => ({ loai: "anh" as const, anh })),
    ...(t.hienThi?.video ? [{ loai: "video" as const, video: t.hienThi.video }] : []),
  ]);
  // Giờ của khối là mốc MỚI NHẤT (ISO so được như chuỗi), không phải món cuối theo vị trí album
  const gio = tin.reduce((max, t) => (t.createdAt > max ? t.createdAt : max), m.createdAt);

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
          {(mon.length > 0 || h?.tep?.length || h?.thoai || h?.danhThiep) && (
            <div className={`space-y-1.5 ${chu ? "mb-1.5" : ""}`}>
              {mon.length > 0 && <MessageMedia mon={mon} />}
              {h?.tep?.map((t, i) => <MessageFileCard key={i} tep={t} />)}
              {h?.thoai && <MessageVoiceCard thoai={h.thoai} loiChep={m.loiChepThoai ?? null} chuaNghe={m.thoaiChuaNghe ?? null} />}
              {h?.danhThiep && <MessageContactCard the={h.danhThiep} />}
            </div>
          )}
          {chu && <RichMessageText text={chu} styles={spanTuKieuChu(m.dinhDang, chu.length)} />}
          {h?.link && <MessageLinkCard link={h.link} />}
          <div className="mt-1 text-[11px] tabular-nums text-chat-time">{formatTime(gio)}</div>
        </div>
      </div>
    </div>
  );
}
