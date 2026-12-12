import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ThreadType } from "zca-js";

import type { ParsedMessage } from "../zalo/zalo-message-parser.js";
import { chepLoiTinThoaiTrongLuot, type PhuThuocChepThoaiTrongLuot } from "./chep-loi-tin-thoai-trong-luot.js";
import type { KetQuaLoiThoai } from "./lay-loi-thoai-tep.js";

/**
 * Chép tin thoại trong lượt: gắn lời lên chính tin, viết lại dòng lịch sử,
 * hỏng thì thẻ nói rõ, không bao giờ ném.
 */

function tinThoai(o: { tepIds?: number[]; historyRowId?: number; text?: string } = {}): ParsedMessage {
  return {
    accountId: "acc",
    threadId: "t1",
    threadType: ThreadType.User,
    isGroup: false,
    senderId: "u1",
    senderName: "Hải",
    text: o.text ?? "",
    images: [],
    files: [{ href: "https://voice.zdn.vn/x", ten: "tin-nhan-thoai.aac", duoiKhai: "aac", coKhai: null, loai: "thoai" }],
    msgId: "m1",
    cliMsgId: "c1",
    isSelf: false,
    mentionsMe: false,
    sentAt: "2026-12-12T09:00:00.000Z",
    ...("tepIds" in o ? { tepIds: o.tepIds } : { tepIds: [7] }),
    historyRowId: o.historyRowId ?? 42,
    rawData: {},
  };
}

function giaLap(o: { duocNghe?: boolean; kq?: KetQuaLoiThoai | Error; hanMs?: number; cham?: number } = {}) {
  const goi: { tepId: number; key: string }[] = [];
  const lichSu: { id: number; content: string }[] = [];
  const deps: PhuThuocChepThoaiTrongLuot = {
    duocNghe: () => o.duocNghe ?? true,
    hanMs: () => o.hanMs ?? 60_000,
    layLoi: async (tepId, key, signal) => {
      goi.push({ tepId, key });
      assert.ok(signal instanceof AbortSignal, "phải nhận signal ngân sách");
      if (o.cham) await new Promise((r) => setTimeout(r, o.cham));
      if (o.kq instanceof Error) throw o.kq;
      return o.kq ?? { ok: true, chu: "mai 8 giờ họp nhé", nhan: "Lời thoại, dài 00:04", tongGiay: 4, doanHong: 0 };
    },
    capNhatLichSu: (id, content) => lichSu.push({ id, content }),
  };
  return { deps, goi, lichSu };
}

describe("chepLoiTinThoaiTrongLuot", () => {
  it("chép xong: lời gắn lên tin, dòng lịch sử viết lại đúng dòng, suất tính theo người gửi", async () => {
    const msg = tinThoai();
    const { deps, goi, lichSu } = giaLap();
    await chepLoiTinThoaiTrongLuot("acc", [msg], deps);
    assert.deepEqual(goi, [{ tepId: 7, key: "acc:u1" }]);
    assert.deepEqual(msg.files![0]!.loiChep, { ok: true, chu: "mai 8 giờ họp nhé", giay: 4 });
    assert.deepEqual(lichSu, [{ id: 42, content: "[tin nhắn thoại 00:04, máy chép lời] mai 8 giờ họp nhé" }]);
  });

  it("tool nghe_noi_dung tắt: không gọi gì, thẻ nói rõ tính năng đang tắt", async () => {
    const msg = tinThoai();
    const { deps, goi, lichSu } = giaLap({ duocNghe: false });
    await chepLoiTinThoaiTrongLuot("acc", [msg], deps);
    assert.equal(goi.length, 0);
    assert.match(lichSu[0]!.content, /bot chưa nghe được: tính năng nghe tin thoại đang tắt/);
  });

  it("hỏng (hết suất) -> lý do ngắn do máy chủ dựng, KHÔNG phải chữ lỗi của router", async () => {
    const msg = tinThoai();
    const { deps, lichSu } = giaLap({ kq: { ok: false, ma: "het-suat", chiTiet: "Đã chép 120/120 phút ... HTTP 503 Transcription capacity" } });
    await chepLoiTinThoaiTrongLuot("acc", [msg], deps);
    assert.equal(lichSu[0]!.content, "[tin nhắn thoại - bot chưa nghe được: hết suất nghe trong giờ này]");
  });

  it("layLoi NÉM: không lan ra, tin vẫn có thẻ hỏng", async () => {
    const msg = tinThoai();
    const { deps } = giaLap({ kq: new Error("vỡ") });
    await chepLoiTinThoaiTrongLuot("acc", [msg], deps);
    assert.deepEqual(msg.files![0]!.loiChep, { ok: false, lyDo: "máy chép lời đang lỗi" });
  });

  it("thiếu id dòng tệp (ghi DB hỏng lúc nhận) -> thẻ hỏng, không gọi layLoi", async () => {
    const msg = tinThoai({ tepIds: undefined });
    const { deps, goi } = giaLap();
    await chepLoiTinThoaiTrongLuot("acc", [msg], deps);
    assert.equal(goi.length, 0);
    assert.equal(msg.files![0]!.loiChep?.ok, false);
  });

  it("đã chép rồi (tin chen chạy lại) thì không chép lần hai; tin không có thoại thì không đụng lịch sử", async () => {
    const msg = tinThoai();
    const thuong = { ...tinThoai({ text: "chào" }), files: [] };
    const { deps, goi, lichSu } = giaLap();
    await chepLoiTinThoaiTrongLuot("acc", [msg, thuong], deps);
    await chepLoiTinThoaiTrongLuot("acc", [msg], deps);
    assert.equal(goi.length, 1);
    assert.equal(lichSu.length, 1);
  });

  it("hết ngân sách thời gian: tin thoại còn lại KHÔNG gọi nữa, mang thẻ 'đang chậm'", async () => {
    const a = tinThoai({ tepIds: [1], historyRowId: 1 });
    const b = { ...tinThoai({ tepIds: [2], historyRowId: 2 }), files: [{ ...tinThoai().files![0]! }] };
    const { deps, goi } = giaLap({ hanMs: 30, cham: 80 });
    await chepLoiTinThoaiTrongLuot("acc", [a, b], deps);
    assert.equal(goi.length, 1, "tin thứ hai phải bị bỏ qua khi ngân sách đã hết");
    assert.deepEqual(b.files[0]!.loiChep, { ok: false, lyDo: "máy chép lời đang chậm, chưa kịp nghe" });
  });

  it("batch không có tin thoại: không dựng gì, không đụng gì", async () => {
    const { deps, goi, lichSu } = giaLap();
    await chepLoiTinThoaiTrongLuot("acc", [{ ...tinThoai({ text: "chào" }), files: [] }], deps);
    assert.deepEqual([goi.length, lichSu.length], [0, 0]);
  });

  it("capNhatLichSu ném: nuốt, lượt vẫn có lời", async () => {
    const msg = tinThoai();
    const { deps } = giaLap();
    deps.capNhatLichSu = () => {
      throw new Error("db khóa");
    };
    await chepLoiTinThoaiTrongLuot("acc", [msg], deps);
    assert.equal(msg.files![0]!.loiChep?.ok, true);
  });
});
