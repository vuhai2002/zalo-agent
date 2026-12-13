import assert from "node:assert/strict";
import { loiCuaTool } from "./tool-failure-result-test-helper.js";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import type { ParsedMessage } from "../../zalo/zalo-message-parser.js";
import { fakeAgentProfile } from "../../shared/fake-agent-profile.js";
import { cleanupTestEnv, setupTestEnv } from "../../shared/test-env-setup.js";

let dataDir: string;
let toolModule: typeof import("./read-image-tool.js");
let historyStore: typeof import("../../conversation/history-store.js");
let database: typeof import("../../conversation/database.js");
type ToolContext = import("./tool-registry.js").ToolContext;

const PNG_BYTES = Buffer.from(
  "iVBORw0KGgoAAAABAAAAAQCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

before(async () => {
  dataDir = setupTestEnv();
  toolModule = await import("./read-image-tool.js");
  historyStore = await import("../../conversation/history-store.js");
  database = await import("../../conversation/database.js");
});

after(() => {
  database.closeDatabase();
  cleanupTestEnv(dataDir);
});

function writeMediaFile(relPath: string): string {
  const abs = path.join(dataDir, relPath);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, PNG_BYTES);
  return relPath;
}

function batchMsg(threadId: string, images: { url: string; localPath?: string }[]): ParsedMessage {
  return {
    accountId: "acc-ri",
    threadId,
    threadType: 0,
    isGroup: false,
    senderId: "u1",
    senderName: "Hải",
    text: "hỏi ảnh",
    images,
    msgId: "m1",
    cliMsgId: "c1",
    isSelf: false,
    mentionsMe: false,
    sentAt: new Date().toISOString(),
    rawData: {},
  };
}

function makeContext(threadId: string, batch: ParsedMessage[]): ToolContext {
  return {
    api: {} as never,
    account: { id: "acc-ri", disabledTools: [] } as never,
    agent: fakeAgentProfile(),
    message: batch[batch.length - 1] ?? batchMsg(threadId, []),
    batch,
  };
}

/** Gọi execute của tool (kiểu Tool của AI SDK không lộ execute gọn) */
async function run(
  toolInstance: ReturnType<typeof toolModule.createReadImageTool>,
  input: { question: string; imageIndex?: number },
): Promise<string> {
  /* eslint-disable-next-line @typescript-eslint/no-explicit-any */
  return (toolInstance as any).execute({ imageIndex: 1, ...input }, {});
}

describe("collectRecentImagePaths", () => {
  it("ảnh batch hiện tại (chưa vào DB) đứng TRƯỚC ảnh history, mới nhất trước", () => {
    const t = "t-thu-tu";
    // History: tin cũ có ảnh
    historyStore.appendMessage("acc-ri", t, {
      role: "user",
      content: "cũ [gửi kèm 1 ảnh]",
      images: ["media/acc-ri/t/cu-0.png"],
    });
    const batch = [batchMsg(t, [{ url: "http://x/a.png", localPath: "media/acc-ri/t/moi-0.png" }])];

    const paths = toolModule.collectRecentImagePaths(makeContext(t, batch));
    assert.deepEqual(paths, ["media/acc-ri/t/moi-0.png", "media/acc-ri/t/cu-0.png"]);
  });

  it("ảnh batch persist lỗi (không localPath) bị bỏ qua, không làm lệch index", () => {
    const paths = toolModule.collectRecentImagePaths(
      makeContext("t-trong", [batchMsg("t-trong", [{ url: "http://x/fail.png" }])]),
    );
    assert.deepEqual(paths, []);
  });

  it("ảnh của batch nằm ở CẢ hai nguồn chỉ được đếm MỘT lần", () => {
    // Từ khi tin người dùng được ghi ngay lúc nhận, dòng lịch sử của batch đang
    // chạy đã có sẵn đường dẫn ảnh - nên cùng một tấm nằm ở cả `ctx.batch` lẫn
    // history. Không bỏ trùng thì "ảnh thứ 2" lại chính là ảnh thứ nhất, và mọi
    // ảnh cũ bị đẩy lùi một bậc: model chọn số nào cũng trượt.
    const t = "t-trung-lap";
    const duong = "media/acc-ri/t/dang-chay-0.png";
    historyStore.appendMessage("acc-ri", t, {
      role: "user",
      content: "cũ [gửi kèm 1 ảnh]",
      images: ["media/acc-ri/t/cu-0.png"],
    });
    historyStore.appendMessage("acc-ri", t, {
      role: "user",
      content: "đang chạy [gửi kèm 1 ảnh]",
      images: [duong],
    });

    const paths = toolModule.collectRecentImagePaths(
      makeContext(t, [batchMsg(t, [{ url: "http://x/a.png", localPath: duong }])]),
    );
    assert.deepEqual(paths, [duong, "media/acc-ri/t/cu-0.png"]);
  });
});

describe("read_image tool", () => {
  it("trả lời câu hỏi bằng đúng ảnh mới nhất, câu hỏi đi nguyên vẹn tới sidecar", async () => {
    const t = "t-hoi";
    const relPath = writeMediaFile(`media/acc-ri/${t}/ca-0.png`);
    const batch = [batchMsg(t, [{ url: "http://x/ca.png", localPath: relPath }])];

    let receivedQuestion = "";
    let receivedBase64 = "";
    const instance = toolModule.createReadImageTool(makeContext(t, batch), async (image, question) => {
      receivedQuestion = question;
      receivedBase64 = image.base64;
      return "Có đúng 1 con cá màu vàng, nằm mé phải bể.";
    });

    const answer = await run(instance, { question: "Đếm số cá màu vàng" });
    assert.equal(answer, "Có đúng 1 con cá màu vàng, nằm mé phải bể.");
    assert.equal(receivedQuestion, "Đếm số cá màu vàng");
    assert.equal(receivedBase64, PNG_BYTES.toString("base64"), "phải gửi đúng ảnh đã lưu");
  });

  it("imageIndex chọn được ảnh cũ hơn trong history", async () => {
    const t = "t-index";
    const oldPath = writeMediaFile(`media/acc-ri/${t}/hd-cu-0.png`);
    historyStore.appendMessage("acc-ri", t, {
      role: "user",
      content: "hóa đơn cũ [gửi kèm 1 ảnh]",
      images: [oldPath],
    });
    const newPath = writeMediaFile(`media/acc-ri/${t}/hd-moi-0.png`);
    const batch = [batchMsg(t, [{ url: "http://x/n.png", localPath: newPath }])];

    const seen: string[] = [];
    const instance = toolModule.createReadImageTool(makeContext(t, batch), async () => {
      seen.push("called");
      return "ok";
    });

    await run(instance, { question: "đọc số hóa đơn", imageIndex: 2 });
    assert.equal(seen.length, 1, "index 2 = ảnh history cũ hơn vẫn gọi được sidecar");
  });

  it("bỏ trống imageIndex + người dùng bấm Trả lời một ảnh cũ -> xem ĐÚNG ảnh đó, không phải ảnh mới nhất", async () => {
    const t = "t-tra-loi-anh";
    const cuPath = `media/acc-ri/${t}/cu-0.png`;
    fs.mkdirSync(path.join(dataDir, path.dirname(cuPath)), { recursive: true });
    fs.writeFileSync(path.join(dataDir, cuPath), Buffer.concat([PNG_BYTES, Buffer.from([1])]));
    const idCu = historyStore.appendMessage("acc-ri", t, { role: "user", content: "[gửi kèm 1 ảnh]", images: [cuPath] });
    const moiPath = writeMediaFile(`media/acc-ri/${t}/moi-0.png`);
    historyStore.appendMessage("acc-ri", t, { role: "user", content: "[gửi kèm 1 ảnh]", images: [moiPath] });
    const traLoi: ParsedMessage = {
      ...batchMsg(t, []),
      trichDan: { msgIdGoc: "g", nguoiId: "u1", ten: "Hải", chu: "[gửi kèm 1 ảnh]", ts: null, laBot: false, idTinGoc: idCu },
    };

    let base64 = "";
    const instance = toolModule.createReadImageTool(makeContext(t, [traLoi]), async (image) => {
      base64 = image.base64;
      return "ok";
    });
    /* eslint-disable-next-line @typescript-eslint/no-explicit-any */
    await (instance as any).execute({ question: "ảnh này giá bao nhiêu" }, {});
    assert.equal(base64, Buffer.concat([PNG_BYTES, Buffer.from([1])]).toString("base64"), "ảnh của tin được trả lời");
    /* eslint-disable-next-line @typescript-eslint/no-explicit-any */
    await (instance as any).execute({ question: "ảnh mới nhất", imageIndex: 1 }, {});
    assert.equal(base64, PNG_BYTES.toString("base64"), "model truyền số thì theo số");
    // imageIndex=0: model thật luôn điền đủ trường, 0 là cách nó chọn "ảnh của tin đang trả lời"
    /* eslint-disable-next-line @typescript-eslint/no-explicit-any */
    await (instance as any).execute({ question: "ảnh này giá bao nhiêu", imageIndex: 0 }, {});
    assert.equal(base64, Buffer.concat([PNG_BYTES, Buffer.from([1])]).toString("base64"), "imageIndex=0 = ảnh của tin được trả lời");
  });

  it("ảnh của tin được trả lời đã bị dọn -> báo hết hạn, KHÔNG xem ảnh mới nhất thay vào (ca rà soát tái hiện)", async () => {
    const t = "t-anh-het-han";
    // Dòng tin gốc còn nhưng ảnh đã dọn (cột images rỗng) - chữ lịch sử vẫn ghi đã từng có ảnh
    const idCu = historyStore.appendMessage("acc-ri", t, { role: "user", content: "[gửi kèm 1 ảnh]" });
    const moiPath = writeMediaFile(`media/acc-ri/${t}/moi-0.png`);
    historyStore.appendMessage("acc-ri", t, { role: "user", content: "[gửi kèm 1 ảnh]", images: [moiPath] });
    const traLoi: ParsedMessage = {
      ...batchMsg(t, []),
      trichDan: { msgIdGoc: "g", nguoiId: "u1", ten: "Hải", chu: "[gửi kèm 1 ảnh]", ts: null, laBot: false, idTinGoc: idCu },
    };
    let goi = 0;
    const instance = toolModule.createReadImageTool(makeContext(t, [traLoi]), async () => {
      goi++;
      return "ok";
    });
    /* eslint-disable-next-line @typescript-eslint/no-explicit-any */
    const kq = await (instance as any).execute({ question: "ảnh này giá bao nhiêu" }, {});
    assert.match(loiCuaTool(kq), /quá hạn lưu/);
    assert.equal(goi, 0);
  });

  it("không có ảnh nào -> nói thẳng, không gọi sidecar", async () => {
    let calls = 0;
    const instance = toolModule.createReadImageTool(makeContext("t-khong-anh", []), async () => {
      calls++;
      return "x";
    });
    const answer = await run(instance, { question: "ảnh gì đây" });
    assert.match(loiCuaTool(answer), /Không có ảnh nào/);
    assert.equal(calls, 0);
  });

  it("imageIndex vượt số ảnh -> báo số lượng thật", async () => {
    const t = "t-vuot";
    const relPath = writeMediaFile(`media/acc-ri/${t}/mot-0.png`);
    const batch = [batchMsg(t, [{ url: "http://x/1.png", localPath: relPath }])];
    const instance = toolModule.createReadImageTool(makeContext(t, batch), async () => "x");

    const answer = await run(instance, { question: "xem ảnh 5", imageIndex: 5 });
    assert.match(loiCuaTool(answer), /chỉ còn 1 ảnh/);
  });

  it("file đã bị dọn -> báo hết hạn lưu trữ", async () => {
    const t = "t-don";
    const batch = [
      batchMsg(t, [{ url: "http://x/x.png", localPath: `media/acc-ri/${t}/da-xoa-0.png` }]),
    ];
    const instance = toolModule.createReadImageTool(makeContext(t, batch), async () => "x");
    const answer = await run(instance, { question: "xem lại" });
    assert.match(loiCuaTool(answer), /đã bị dọn/);
  });

  it("sidecar lỗi (hết quota) -> thông báo trung thực cho model, không throw", async () => {
    const t = "t-loi";
    const relPath = writeMediaFile(`media/acc-ri/${t}/err-0.png`);
    const batch = [batchMsg(t, [{ url: "http://x/e.png", localPath: relPath }])];
    const instance = toolModule.createReadImageTool(makeContext(t, batch), async () => {
      throw new Error("429 quota exceeded");
    });

    const answer = await run(instance, { question: "đếm cá" });
    const loi = loiCuaTool(answer);
    assert.match(loi, /Hệ thống đọc ảnh đang lỗi/);
    assert.match(loi, /429 quota exceeded/);
    assert.match(loi, /đừng đoán/);
  });
});
