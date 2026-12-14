import path from "node:path";
import { dataDir } from "../config/env.js";

/** Thư mục ảnh đã lưu và quy ước tên tệp - dùng chung cho bên LƯU (`luu-anh-nhan-duoc.ts`) và bên ĐỌC/DỌN (`media-store.ts`) */
export const mediaDir = path.join(dataDir, "media");

export const EXT_BY_MEDIA_TYPE: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};
export const MEDIA_TYPE_BY_EXT: Record<string, string> = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
};

/** Zalo id là số nhưng không tin tưởng: chỉ giữ ký tự an toàn cho tên file */
export function sanitizeSegment(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, "_") || "x";
}
