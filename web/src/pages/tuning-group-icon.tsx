import type { ReactNode, SVGProps } from "react";
import {
  IconBolt,
  IconClock,
  IconDatabase,
  IconEye,
  IconFileText,
  IconGear,
  IconGlobe,
  IconImage,
  IconMessage,
  IconMic,
  IconSearch,
  IconSliders,
} from "../shared/dashboard-icons";

type IconFn = (p: SVGProps<SVGSVGElement> & { size?: number }) => ReactNode;

/**
 * Icon cho từng nhóm cấu hình, khớp theo `id` trong `TUNING_GROUPS`
 * (`tuning-definitions.ts`). Map cố định ở FRONTEND thay vì gửi tên icon từ
 * server: server không nên biết bộ icon nào đang tồn tại ở web, và thêm 1
 * icon mới không đáng để đổi shape API.
 */
const ICON_BY_GROUP: Record<string, IconFn> = {
  providers: IconSliders,
  general: IconGear,
  turn: IconMessage,
  context: IconDatabase,
  web: IconGlobe,
  documents: IconFileText,
  // Không dùng chung IconFileText với "documents": nhóm kia là TẠO file
  // Word/Excel, nhóm này là TRA CỨU tài liệu đã nạp - trùng icon làm hai mục
  // trông như cùng một tính năng trên nav trái.
  kb: IconSearch,
  images: IconImage,
  sending: IconMessage,
  logs: IconClock,
  schedule: IconClock,
  // Đọc tệp người dùng gửi - khác "documents" (tạo file) và "kb" (tra cứu đã nạp)
  attachments: IconEye,
  transcribe: IconMic,
};

export function iconForGroup(groupId: string): IconFn {
  return ICON_BY_GROUP[groupId] ?? IconBolt;
}

export function GroupIconBox({ groupId, size = 18 }: { groupId: string; size?: number }) {
  const Icon = iconForGroup(groupId);
  return <Icon size={size} />;
}
