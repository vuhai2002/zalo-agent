import { getTuning } from "../config/runtime-tuning-settings.js";
import { db } from "../conversation/database.js";
import type { IncomingFile } from "../zalo/zalo-message-parser.js";
import type { LoaiTepNghe } from "../zalo/zalo-media-attachment.js";
import type { DinhDangTep, MaLoiTep, PhanNoiDung } from "./attachment-extract-types.js";

/**
 * Kho tệp đính kèm - xem `attachment-schema.ts` cho ba lớp tuổi thọ.
 *
 * Mọi hàm nhận `now` TƯỜNG MINH (không `= new Date()` mặc định) - cùng luật
 * `proactive-send-guard.ts`: một lượt dùng chung một mốc, và trình biên dịch
 * canh hộ chỗ quên truyền.
 */

/** Lỗi được GHI LẠI vì vĩnh viễn với tệp này (link không bao giờ đổi). Lỗi vượt trần dung lượng KHÔNG ghi: người vận hành có thể nâng trần. */
export type MaLoiLuu = MaLoiTep | "het-han" | "host-la";

export type TepDinhKem = {
  id: number;
  accountId: string;
  threadId: string;
  senderId: string;
  ten: string;
  duoiKhai: string;
  coKhai: number | null;
  href: string;
  createdAt: string;
  xoaLuc: string;
  dinhDang: DinhDangTep | null;
  soTrang: number | null;
  /** null = chưa trích hoặc cache đã hết hạn */
  noiDung: PhanNoiDung[] | null;
  trangDaOcr: number[];
  /** PDF: trang không có lớp chữ, cần OCR (cả những trang chưa làm) */
  trangCanOcr: number[];
  canhBao: string[];
  maLoi: MaLoiLuu | null;
  cacheHetHan: string | null;
  /** null = tài liệu (`doc_file`); có = thứ để nghe (`nghe_noi_dung`) */
  loai: LoaiTepNghe | null;
  /** `messages.id` của tin mang tệp - tool chọn đúng tệp của tin người dùng đang trả lời */
  historyRowId: number | null;
};

/** Danh sách nào: tài liệu cho `doc_file`, hay tin thoại/video/ghi âm cho `nghe_noi_dung` */
export type NhomTep = "tai-lieu" | "nghe";

type Dong = Record<string, string | number | null>;

const MOT_GIO = 3_600_000;

function sangTep(d: Dong): TepDinhKem {
  return {
    id: Number(d.id),
    accountId: String(d.account_id),
    threadId: String(d.thread_id),
    senderId: String(d.sender_id),
    ten: String(d.ten),
    duoiKhai: String(d.duoi_khai),
    coKhai: d.co_khai === null ? null : Number(d.co_khai),
    href: String(d.href),
    createdAt: String(d.created_at),
    xoaLuc: String(d.xoa_luc),
    dinhDang: (d.dinh_dang as DinhDangTep | null) ?? null,
    soTrang: d.so_trang === null ? null : Number(d.so_trang),
    noiDung: d.noi_dung_json ? (JSON.parse(String(d.noi_dung_json)) as PhanNoiDung[]) : null,
    trangDaOcr: d.trang_ocr_json ? (JSON.parse(String(d.trang_ocr_json)) as number[]) : [],
    trangCanOcr: d.trang_can_ocr_json ? (JSON.parse(String(d.trang_can_ocr_json)) as number[]) : [],
    canhBao: d.canh_bao_json ? (JSON.parse(String(d.canh_bao_json)) as string[]) : [],
    maLoi: (d.ma_loi as MaLoiLuu | null) ?? null,
    cacheHetHan: (d.cache_het_han as string | null) ?? null,
    loai: (d.loai as LoaiTepNghe | null) ?? null,
    historyRowId: d.history_row_id === null || d.history_row_id === undefined ? null : Number(d.history_row_id),
  };
}

const chen = db.prepare(
  `INSERT INTO tep_dinh_kem (account_id, thread_id, history_row_id, sender_id, ten, duoi_khai, co_khai, href, created_at, xoa_luc, loai)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
);
const docMot = db.prepare("SELECT * FROM tep_dinh_kem WHERE id = ?");
const ganDayTheoNhom: Record<NhomTep, ReturnType<typeof db.prepare>> = {
  "tai-lieu": db.prepare(
    "SELECT * FROM tep_dinh_kem WHERE account_id = ? AND thread_id = ? AND xoa_luc > ? AND loai IS NULL ORDER BY id DESC LIMIT ?",
  ),
  nghe: db.prepare(
    "SELECT * FROM tep_dinh_kem WHERE account_id = ? AND thread_id = ? AND xoa_luc > ? AND loai IS NOT NULL ORDER BY id DESC LIMIT ?",
  ),
};
const luuNoiDung = db.prepare(
  `UPDATE tep_dinh_kem SET dinh_dang = ?, so_trang = ?, noi_dung_json = ?, trang_ocr_json = ?, trang_can_ocr_json = ?,
     canh_bao_json = ?, ma_loi = NULL, cache_het_han = MIN(?, xoa_luc) WHERE id = ?`,
);
const luuLoi = db.prepare("UPDATE tep_dinh_kem SET ma_loi = ? WHERE id = ?");
const cham = db.prepare("UPDATE tep_dinh_kem SET cache_het_han = MIN(?, xoa_luc) WHERE id = ? AND noi_dung_json IS NOT NULL");
const boCache = db.prepare(
  "UPDATE tep_dinh_kem SET noi_dung_json = NULL, trang_ocr_json = NULL, trang_can_ocr_json = NULL, canh_bao_json = NULL, cache_het_han = NULL WHERE cache_het_han <= ?",
);
const xoaHetHan = db.prepare("DELETE FROM tep_dinh_kem WHERE xoa_luc <= ?");
const xoaThread = db.prepare("DELETE FROM tep_dinh_kem WHERE account_id = ? AND thread_id = ?");
const xoaAccount = db.prepare("DELETE FROM tep_dinh_kem WHERE account_id = ?");

const hanTruot = (now: Date) => new Date(now.getTime() + getTuning("ATTACHMENT_CACHE_IDLE_HOURS") * MOT_GIO).toISOString();

export function ghiTepDen(
  accountId: string,
  threadId: string,
  historyRowId: number,
  senderId: string,
  file: IncomingFile,
  now: Date,
): number {
  const xoaLuc = new Date(now.getTime() + getTuning("ATTACHMENT_RETENTION_DAYS") * 24 * MOT_GIO).toISOString();
  const kq = chen.run(accountId, threadId, historyRowId, senderId, file.ten, file.duoiKhai, file.coKhai, file.href, now.toISOString(), xoaLuc, file.loai ?? null);
  return Number(kq.lastInsertRowid);
}

export function layTep(id: number): TepDinhKem | undefined {
  const d = docMot.get(id) as Dong | undefined;
  return d ? sangTep(d) : undefined;
}

/**
 * Tệp còn hạn của thread trong MỘT nhóm, MỚI NHẤT trước (`tepSo` 1 = phần tử
 * đầu). Mặc định nhóm tài liệu - đúng danh sách `doc_file` đánh số.
 */
export function layTepGanDay(accountId: string, threadId: string, now: Date, gioiHan = 10, nhom: NhomTep = "tai-lieu"): TepDinhKem[] {
  return (ganDayTheoNhom[nhom].all(accountId, threadId, now.toISOString(), gioiHan) as Dong[]).map(sangTep);
}

export function luuNoiDungTep(
  id: number,
  kq: {
    dinhDang: DinhDangTep;
    soTrang?: number;
    noiDung: PhanNoiDung[];
    trangDaOcr: number[];
    trangCanOcr?: number[];
    canhBao?: string[];
  },
  now: Date,
): void {
  luuNoiDung.run(
    kq.dinhDang,
    kq.soTrang ?? null,
    JSON.stringify(kq.noiDung),
    JSON.stringify(kq.trangDaOcr),
    JSON.stringify(kq.trangCanOcr ?? []),
    JSON.stringify(kq.canhBao ?? []),
    hanTruot(now),
    id,
  );
}

export function ghiLoiTep(id: number, ma: MaLoiLuu): void {
  luuLoi.run(ma, id);
}

/** Gia hạn cache chữ sau một lần đọc - không vượt `xoa_luc` */
export function chamDocTep(id: number, now: Date): void {
  cham.run(hanTruot(now), id);
}

export function xoaCacheHetHan(now: Date): number {
  return Number(boCache.run(now.toISOString()).changes);
}

export function xoaTepHetHan(now: Date): number {
  return Number(xoaHetHan.run(now.toISOString()).changes);
}

export function xoaTepCuaThread(accountId: string, threadId: string): number {
  return Number(xoaThread.run(accountId, threadId).changes);
}

export function xoaTepCuaAccount(accountId: string): number {
  return Number(xoaAccount.run(accountId).changes);
}

const cuaTinTheoNhom: Record<NhomTep, ReturnType<typeof db.prepare>> = {
  "tai-lieu": db.prepare(
    "SELECT * FROM tep_dinh_kem WHERE account_id = ? AND thread_id = ? AND history_row_id = ? AND xoa_luc > ? AND loai IS NULL ORDER BY id",
  ),
  nghe: db.prepare(
    "SELECT * FROM tep_dinh_kem WHERE account_id = ? AND thread_id = ? AND history_row_id = ? AND xoa_luc > ? AND loai IS NOT NULL ORDER BY id",
  ),
};

/**
 * Tệp còn hạn gắn với MỘT dòng tin (`messages.id`) - tool chọn đúng tệp của tin người dùng đang bấm
 * Trả lời, kể cả khi nó đã lùi ra ngoài danh sách gần đây mà tool đánh số.
 */
export function layTepCuaTin(accountId: string, threadId: string, historyRowId: number, now: Date, nhom: NhomTep = "tai-lieu"): TepDinhKem[] {
  return (cuaTinTheoNhom[nhom].all(accountId, threadId, historyRowId, now.toISOString()) as Dong[]).map(sangTep);
}
