import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { TextStyle, type API, type Style, type ThreadType } from "zca-js";
import { cleanupTestEnv, setupTestEnv } from "../shared/test-env-setup.js";
import type { ReplyTarget } from "./send-reply-in-parts.js";

/**
 * `deliveredStyles`: định dạng THẬT SỰ đã tới Zalo, offset trên `deliveredText`.
 *
 * Đây là thứ được ghi vào lịch sử để lượt sau model biết mình đã tô gì. Sai offset
 * (quên cộng độ dài đoạn trước + dấu nối) là lượt sau model thấy màu nằm lệch chữ;
 * ghi cả span của đoạn bị gửi lại dạng trơn là dạy model rằng chữ đó có màu trong
 * khi người dùng thấy đen.
 */

let dataDir: string;
let sender: typeof import("./send-reply-in-parts.js");

before(async () => {
  dataDir = setupTestEnv();
  sender = await import("./send-reply-in-parts.js");
});

after(async () => {
  (await import("../conversation/database.js")).closeDatabase();
  cleanupTestEnv(dataDir);
});

type LanGui = { msg: string; styles?: Style[] };
let daGui: LanGui[] = [];
beforeEach(() => {
  daGui = [];
});

function taoDich(phanUng: (lan: number, co: LanGui) => void, tranKyTu?: number): ReplyTarget {
  const api = {
    sendMessage: async (payload: LanGui) => {
      daGui.push({ msg: payload.msg, styles: payload.styles });
      phanUng(daGui.length, payload);
      return { msgId: `m-${daGui.length}` };
    },
  } as unknown as API;
  return {
    guiMotDoan: sender.duongGuiZcaJs(api, "thread", 0 as ThreadType),
    threadKey: "acc:thread",
    threadId: "thread",
    threadType: 0 as ThreadType,
    ...(tranKyTu ? { tranKyTuMotTin: tranKyTu } : {}),
  };
}

/** Chữ nằm dưới mỗi span - so theo CHỮ để không phụ thuộc cách bộ cắt chia span */
const chuCuaSpan = (text: string, styles: Style[]) => styles.map((s) => `${s.st}:${text.slice(s.start, s.start + s.len)}`).sort();

const DONG_1 = "Tiêu đề màu đỏ ở đây";
const DONG_2 = "Hạn chót in đậm nhé";
const TEXT = `${DONG_1}\n${DONG_2}`;
const STYLES: Style[] = [
  { start: 0, len: DONG_1.length, st: TextStyle.Red },
  { start: DONG_1.length + 1, len: 8, st: TextStyle.Bold },
];

describe("sendReplyInParts - deliveredStyles", () => {
  it("một tin: trả đúng các span đã gửi", async () => {
    const kq = await sender.sendReplyInParts(taoDich(() => {}), TEXT, STYLES);
    assert.equal(kq.deliveredText, TEXT);
    assert.deepEqual(chuCuaSpan(kq.deliveredText, kq.deliveredStyles), chuCuaSpan(TEXT, STYLES));
  });

  it("cắt thành nhiều tin: span của đoạn sau cộng đúng offset trong deliveredText", async () => {
    const kq = await sender.sendReplyInParts(taoDich(() => {}, DONG_1.length + 2), TEXT, STYLES);
    assert.ok(daGui.length >= 2, `phải cắt thành nhiều tin (đã gửi ${daGui.length})`);
    assert.deepEqual(chuCuaSpan(kq.deliveredText, kq.deliveredStyles), [
      `${TextStyle.Bold}:Hạn chót`,
      `${TextStyle.Red}:${DONG_1}`,
    ]);
  });

  it("đoạn sau hỏng (đứt mạng): chỉ còn span của đoạn đã tới", async () => {
    const kq = await sender.sendReplyInParts(
      taoDich((lan) => {
        if (lan === 2) throw new Error("socket hang up");
      }, DONG_1.length + 2),
      TEXT,
      STYLES,
    );
    assert.ok(kq.error);
    assert.deepEqual(chuCuaSpan(kq.deliveredText, kq.deliveredStyles), [`${TextStyle.Red}:${DONG_1}`]);
  });

  it("Zalo từ chối định dạng, gửi lại dạng trơn: đoạn đó KHÔNG có span (người dùng thấy chữ đen)", async () => {
    const kq = await sender.sendReplyInParts(
      taoDich((lan, co) => {
        if (lan === 1 && co.styles) throw Object.assign(new Error("từ chối"), { code: 112 });
      }),
      TEXT,
      STYLES,
    );
    assert.equal(kq.error, undefined);
    assert.equal(kq.deliveredText, TEXT);
    assert.deepEqual(kq.deliveredStyles, []);
  });

  it("kênh không mang định dạng: không span nào", async () => {
    const dich = { ...taoDich(() => {}), mangDinhDang: false };
    const kq = await sender.sendReplyInParts(dich, TEXT, STYLES);
    assert.deepEqual(kq.deliveredStyles, []);
  });
});
