import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { ThreadType } from "zca-js";
import { createCanvas } from "@napi-rs/canvas";
import type { ModelMessage } from "ai";
import type { ParsedMessage } from "../zalo/zalo-message-parser.js";
import { cleanupTestEnv, setupTestEnv } from "../shared/test-env-setup.js";

// Ảnh trong lượt: chỉ model chính, mỗi tin một tin (ảnh ngay trước dòng chữ của nó), ngân sách theo token.
let dataDir: string;
let content: typeof import("./agent-turn-content.js");
let store: typeof import("../conversation/history-store.js");
let ghi: typeof import("../zalo/record-incoming-message.js");
let database: typeof import("../conversation/database.js");

before(async () => {
  dataDir = setupTestEnv({ IMAGE_CONTEXT_BUDGET_PERCENT: "50", HISTORY_IMAGE_CONTEXT_LIMIT: "60" });
  content = await import("./agent-turn-content.js");
  store = await import("../conversation/history-store.js");
  ghi = await import("../zalo/record-incoming-message.js");
  database = await import("../conversation/database.js");
  // Model không khai vision (không có router trong test) -> ép "on" cho chắc chắn native
  (await import("../config/runtime-vision-settings.js")).updateVisionSettings({ mode: "on" });
});
after(() => {
  database.closeDatabase();
  cleanupTestEnv(dataDir);
});

/** Ảnh PNG thật cỡ cho trước trong data dir tạm; 1000x850 = 1.000 token theo công thức ~850 điểm ảnh/token */
function anh(relPath: string, w = 1000, h = 850): string {
  const abs = path.join(dataDir, relPath);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, createCanvas(w, h).toBuffer("image/png"));
  return relPath;
}

let dem = 0;
function tin(text: string, o: Partial<ParsedMessage> = {}): ParsedMessage {
  dem++;
  return {
    accountId: "acc",
    threadId: o.threadId ?? "t",
    threadType: ThreadType.User,
    isGroup: false,
    senderId: "u",
    senderName: "Hải",
    text,
    images: [],
    msgId: `m${dem}`,
    cliMsgId: `c${dem}`,
    isSelf: false,
    mentionsMe: false,
    sentAt: new Date(Date.UTC(2026, 11, 13, 1, 0, dem)).toISOString(),
    rawData: {},
    ...o,
  };
}

type Phan = { type: string; text?: string; data?: unknown };
const phan = (m: ModelMessage): Phan[] => (typeof m.content === "string" ? [{ type: "text", text: m.content }] : (m.content as Phan[]));
const soAnh = (ms: ModelMessage[]) => ms.flatMap(phan).filter((p) => p.type === "file").length;

/** Ghi tin như router thật làm lúc NHẬN, gắn ảnh đã lưu như sau bước lưu ảnh */
function ghiNhu(m: ParsedMessage): ParsedMessage {
  ghi.ghiTinDenVaoHistory("acc", m, { luuAnhNgay: false });
  const duongDan = m.images.flatMap((i) => (i.localPath ? [i.localPath] : []));
  if (duongDan.length > 0) store.setMessageImages(m.historyRowId!, duongDan);
  return m;
}

describe("ảnh trong lượt - mỗi tin một tin", () => {
  it("2 ảnh + 2 yêu cầu: hai tin user, mỗi tin ảnh của nó rồi dòng chữ của nó", async () => {
    const a = anh("media/acc/t/a.png");
    const b = anh("media/acc/t/b.png");
    const { messages, soTinCuaLuot } = await content.buildTurnMessages({
      history: [],
      batch: [tin("chép bảng này", { images: [{ url: "u", localPath: a }] }), tin("ảnh này mấy người", { images: [{ url: "u", localPath: b }] })],
      tranToken: 0,
    });
    assert.equal(soTinCuaLuot, 2);
    // Tin cuối mang thêm dòng đuôi "lượt này gồm 2 tin" (đo model thật: thiếu nó thì chỉ đáp tin cuối)
    assert.deepEqual(messages.map((m) => phan(m).map((p) => p.type)), [["file", "text"], ["file", "text", "text"]]);
    assert.match(phan(messages[0]!)[1]!.text!, /chép bảng này/);
    assert.match(phan(messages[1]!)[1]!.text!, /ảnh này mấy người/);
    assert.match(phan(messages[1]!)[2]!.text!, /Lượt này gồm 2 tin/);
  });

  it("BẤT BIẾN TIỀN TỐ: lượt sau bắt đầu ĐÚNG bằng những gì lượt này đã gửi (cả chùm ảnh tới lệch thứ tự)", async () => {
    const t = "t-tien-to";
    ghiNhu(tin("chào bot", { threadId: t }));
    store.appendMessage("acc", t, { role: "assistant", content: "Chào bạn!" });
    // Chùm 3 ảnh tới lệch thứ tự 2,0,1 kèm câu hỏi
    const chum = [2, 0, 1].map((v) =>
      ghiNhu(tin("", { threadId: t, images: [{ url: "u", localPath: anh(`media/acc/${t}/c${v}.png`) }], chumAnh: { id: "G777", viTri: v, tong: 3 } })),
    );
    // Tin vừa chữ vừa ảnh: chỗ dễ lệch nhất (dòng lịch sử có thêm thẻ "[gửi kèm 1 ảnh]")
    const kemChu = ghiNhu(tin("thêm ảnh này nữa", { threadId: t, images: [{ url: "u", localPath: anh(`media/acc/${t}/kem.png`) }] }));
    const hoi = ghiNhu(tin("chép giúp 3 ảnh", { threadId: t }));
    const luotNay = await content.buildTurnMessages({ history: store.getRecentMessages("acc", t, 50), batch: [...chum, kemChu, hoi], tranToken: 0 });

    store.appendMessage("acc", t, { role: "assistant", content: "Đây là chữ trong 3 ảnh..." });
    const tiep = ghiNhu(tin("ảnh thứ 2 ghi gì", { threadId: t }));
    const luotSau = await content.buildTurnMessages({ history: store.getRecentMessages("acc", t, 50), batch: [tiep], tranToken: 0 });

    assert.ok(luotSau.messages.length > luotNay.messages.length);
    // Mọi tin trước tin cuối trùng khít; tin cuối của lượt này chỉ khác ở dòng ĐUÔI nối thêm (lời nhắc của
    // lượt) - bỏ đuôi đi thì phần còn lại (cả ảnh của nó) trùng dòng lịch sử của nó ở lượt sau
    const n = luotNay.messages.length;
    assert.deepEqual(luotSau.messages.slice(0, n - 1), luotNay.messages.slice(0, n - 1));
    const cuoiNay = phan(luotNay.messages[n - 1]!);
    assert.match(cuoiNay.at(-1)!.text!, /^\(Lượt này gồm 5 tin/, "tin cuối mang đuôi nhiều tin");
    assert.deepEqual(phan(luotSau.messages[n - 1]!), cuoiNay.slice(0, -1));
    assert.equal(soAnh(luotSau.messages), 4, "lượt hỏi tiếp vẫn thấy đủ 4 ảnh");
  });

  it("chùm ảnh xếp theo vị trí và mang nhãn 'ảnh i/n của chùm'", async () => {
    const ds = [1, 0].map((v) => tin("", { images: [{ url: "u", localPath: anh(`media/acc/t/x${v}.png`) }], chumAnh: { id: "AB12CD", viTri: v, tong: 2 } }));
    const { messages } = await content.buildTurnMessages({ history: [], batch: ds, tranToken: 0 });
    assert.match(phan(messages[0]!).at(-1)!.text!, /\(ảnh 1\/2 của chùm #12CD\)/);
    // Phần tử 1 (ngay sau ảnh): phần tử cuối của tin cuối là dòng đuôi "lượt này gồm 2 tin"
    assert.match(phan(messages[1]!)[1]!.text!, /\(ảnh 2\/2 của chùm #12CD\)/);
  });

  it("ảnh lưu hỏng: dòng tin nói rõ lý do, không mất âm thầm", async () => {
    const { messages } = await content.buildTurnMessages({
      history: [],
      batch: [tin("", { images: [{ url: "u", laTep: true, loi: "qua-nang" }] })],
      tranToken: 0,
    });
    assert.ok(phan(messages[0]!).some((p) => /không xem được: tệp quá nặng/.test(p.text ?? "")));
  });
});

describe("ảnh của tin được trả lời", () => {
  it("trả lời một ảnh cũ: gắn đúng ảnh gốc ngay trước dòng tin, kể cả khi ngoài cửa sổ lịch sử", async () => {
    const t = "t-tra-loi";
    const goc = ghiNhu(tin("", { threadId: t, images: [{ url: "u", localPath: anh(`media/acc/${t}/goc.png`) }] }));
    const traLoi = tin("chép giúp ảnh này", {
      threadId: t,
      trichDan: { msgIdGoc: goc.msgId, nguoiId: "u", ten: "Hải", chu: "", ts: null, laBot: false, idTinGoc: goc.historyRowId },
    });
    const { messages } = await content.buildTurnMessages({ history: [], batch: [traLoi], tranToken: 0 });
    const p = phan(messages[0]!);
    assert.deepEqual(p.map((x) => x.type), ["text", "file", "text"]);
    assert.match(p[0]!.text!, /ảnh của tin đang được trả lời/);
  });

  it("ảnh gốc đã quá hạn lưu: nói rõ, không có pixel", async () => {
    const t = "t-tra-loi-het-han";
    const duongDan = anh(`media/acc/${t}/goc.png`);
    const goc = ghiNhu(tin("", { threadId: t, images: [{ url: "u", localPath: duongDan }] }));
    fs.rmSync(path.join(dataDir, duongDan));
    const traLoi = tin("ảnh này là gì", {
      threadId: t,
      trichDan: { msgIdGoc: goc.msgId, nguoiId: "u", ten: "Hải", chu: "", ts: null, laBot: false, idTinGoc: goc.historyRowId },
    });
    const { messages } = await content.buildTurnMessages({ history: [], batch: [traLoi], tranToken: 0 });
    assert.equal(soAnh(messages), 0);
    assert.ok(phan(messages[0]!).some((p) => /đã quá hạn lưu/.test(p.text ?? "")));
  });
});

describe("ngân sách ảnh theo token", () => {
  // Trần 20.000 -> an toàn 14.000 -> 50% = 7.000 token ảnh = 7 tấm 1.000 token
  const TRAN = 20_000;

  it("ảnh của lượt lấy trước; tấm không vừa có ghi chú 'quá nhiều ảnh'", async () => {
    const ds = Array.from({ length: 9 }, (_, i) => tin("", { images: [{ url: "u", localPath: anh(`media/acc/t/n${i}.png`) }] }));
    const { messages } = await content.buildTurnMessages({ history: [], batch: ds, tranToken: TRAN });
    assert.equal(soAnh(messages), 7);
    // Chọn từ MỚI về cũ (cùng chiều lịch sử): 2 tấm cũ nhất không có hình
    assert.deepEqual(messages.map((m) => phan(m).some((p) => p.type === "file")), [false, false, true, true, true, true, true, true, true]);
    // Ghi chú gom ở ĐUÔI lượt (tin cuối), không chèn giữa khối
    const duoi = phan(messages.at(-1)!).at(-1)!.text!;
    assert.equal(duoi.match(/chưa xem được: lượt có quá nhiều ảnh/g)?.length, 2);
    assert.ok(messages.slice(0, -1).every((m) => !JSON.stringify(m.content).includes("chưa xem được")));
  });

  it("ảnh lịch sử lấy từ MỚI về cũ phần còn lại, tấm cũ ngoài ngân sách chỉ còn thẻ chữ", async () => {
    const t = "t-ngan-sach";
    for (let i = 0; i < 6; i++) ghiNhu(tin("", { threadId: t, images: [{ url: "u", localPath: anh(`media/acc/${t}/h${i}.png`) }] }));
    const ds = Array.from({ length: 3 }, (_, i) => ghiNhu(tin("", { threadId: t, images: [{ url: "u", localPath: anh(`media/acc/${t}/l${i}.png`) }] })));
    const { messages } = await content.buildTurnMessages({ history: store.getRecentMessages("acc", t, 50), batch: ds, tranToken: TRAN });
    assert.equal(soAnh(messages), 7, "3 ảnh của lượt + 4 ảnh lịch sử mới nhất");
    // Hai tin lịch sử cũ nhất: không pixel, chỉ còn dòng chữ có thẻ "[gửi kèm 1 ảnh]"
    assert.equal(typeof messages[0]!.content, "string");
    assert.equal(typeof messages[1]!.content, "string");
    assert.notEqual(typeof messages[2]!.content, "string");
  });
});

describe("tin chen giữa lượt", () => {
  it("đường thật (dungTinChenTrongNganSach): ảnh dùng PHẦN CÒN LẠI của ngân sách ảnh, không bị trần 25% của tin chen", async () => {
    const { dungTinChenTrongNganSach } = await import("./mid-turn-injection.js");
    const ds = Array.from({ length: 6 }, (_, i) => tin("", { images: [{ url: "u", localPath: anh(`media/acc/t/tm${i}.png`) }] }));
    const soTam = (m: ModelMessage) => phan(m).filter((p) => p.type === "file").length;
    // Trần 20.000 -> an toàn 14.000 -> ngân sách ảnh 50% = 7.000 token: cả 6 tấm 1.000 token đều vừa
    // (trần 25% cho tin chen chỉ có 3.500 - bản cũ bỏ sạch ảnh thành mù)
    assert.equal(soTam(await dungTinChenTrongNganSach(ds, "native", 20_000)), 6);
    // Request đã mang 4.000 token ảnh (lịch sử + tin của lượt) -> còn 3.000 -> 3 tấm, 3 tấm có ghi chú
    const daCo = [{ role: "user" as const, content: (await content.buildCurrentTurnContent(ds.slice(0, 4), "native")) }];
    const m = await dungTinChenTrongNganSach(ds, "native", 20_000, undefined, daCo);
    assert.equal(soTam(m), 3);
    assert.equal(phan(m).filter((p) => /chưa xem được: lượt có quá nhiều ảnh/.test(p.text ?? "")).length, 3, "mỗi tin thừa một ghi chú");
  });

  it("request đã đầy CHỮ: ảnh tin chen chỉ lấy phần còn trống của cả cửa sổ, tổng không vượt ngân sách an toàn", async () => {
    const { dungTinChenTrongNganSach } = await import("./mid-turn-injection.js");
    const { uocLuongTokenTinNhan, nganSachAnToan } = await import("./token-estimate.js");
    const ds = Array.from({ length: 6 }, (_, i) => tin("", { images: [{ url: "u", localPath: anh(`media/acc/t/td${i}.png`) }] }));
    // Chữ chiếm ~8.000 token của ngân sách an toàn 14.000 (đo tỉ lệ ký tự/token của chính bộ ước lượng)
    const moiKyTu = uocLuongTokenTinNhan([{ role: "user", content: "x".repeat(10_000) }], 1000) / 10_000;
    const daCo = [{ role: "user" as const, content: "x".repeat(Math.ceil(8_000 / moiKyTu)) }];
    const m = await dungTinChenTrongNganSach(ds, "native", 20_000, undefined, daCo);
    assert.ok(phan(m).filter((p) => p.type === "file").length < 6, "không được lấy đủ 6 tấm như khi request trống");
    assert.ok(uocLuongTokenTinNhan([...daCo, m], 1000) <= nganSachAnToan(20_000), "tổng request phải nằm trong ngân sách an toàn");
  });

  it("chùm ảnh tới giữa lượt vượt ngân sách: lấy tới hết ngân sách, KHÔNG bỏ sạch ảnh", async () => {
    const ds = Array.from({ length: 5 }, (_, i) => tin("", { images: [{ url: "u", localPath: anh(`media/acc/t/tc${i}.png`) }] }));
    const parts = (await content.buildCurrentTurnContent(ds, "native", undefined, 3_000)) as Phan[];
    assert.equal(parts.filter((p) => p.type === "file").length, 3);
  });
});
