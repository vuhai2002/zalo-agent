import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { APICallError, InvalidResponseDataError } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { thanhKetQuaStream, type KetQuaGenerate } from "./streaming-model-test-helper.js";
import { chepChuTrang, PROMPT_CHEP_CHU_TRANG, taoGoiModelChinh, type GoiModelDocAnh } from "./vision-ocr-page.js";

// Module không chạm env/DB khi tiêm lời gọi model - import tĩnh được
const ANH = { base64: Buffer.from([0xff, 0xd8, 0xff]).toString("base64"), mediaType: "image/jpeg" };
const P = { maxOutputTokens: 6000, hanMs: 60_000 };

const loiApi = (statusCode: number, headers?: Record<string, string>) =>
  new APICallError({ message: `HTTP ${statusCode}`, url: "https://router.test/v1/chat/completions", requestBodyValues: {}, statusCode, responseHeaders: headers });
const nem = (err: unknown): GoiModelDocAnh => async () => {
  throw err;
};

describe("chepChuTrang - OCR một trang bằng model chính", () => {
  it("gửi ảnh + prompt chép nguyên văn qua streamText thật, trần output riêng của OCR, không tự thử lại", async () => {
    let lenhGoi: { prompt: unknown; maxOutputTokens?: number; abortSignal?: AbortSignal } | undefined;
    const model = new MockLanguageModelV4({
      doStream: async (o) => {
        lenhGoi = o as typeof lenhGoi;
        return thanhKetQuaStream({
          content: [{ type: "text", text: "BIÊN BẢN" }],
          finishReason: "stop",
          usage: { inputTokens: { total: 900, noCache: 900, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 5, text: 5, reasoning: 0 } },
          warnings: [],
        } as unknown as KetQuaGenerate);
      },
    });
    const kq = await chepChuTrang(ANH, P, taoGoiModelChinh(() => model));
    assert.deepEqual(kq, { ok: true, text: "BIÊN BẢN", truncated: false });
    assert.equal(lenhGoi!.maxOutputTokens, 6000);
    assert.ok(lenhGoi!.abortSignal instanceof AbortSignal, "phải có hạn thời gian");
    const noiDung = JSON.stringify(lenhGoi!.prompt);
    assert.ok(noiDung.includes('"type":"file"') && noiDung.includes("image/jpeg"), "ảnh trang phải đi kèm");
    assert.ok(noiDung.includes("NGUYÊN VĂN") && PROMPT_CHEP_CHU_TRANG.includes("KHÔNG dịch"));
    assert.equal(model.doStreamCalls.length, 1, "lỗi thì bộ điều phối OCR thử lại, SDK không tự thử thêm");
  });

  it("lỗi 500 qua SDK thật: KHÔNG tự thử lại (bộ điều phối lo), trả lỗi tạm", async () => {
    const model = new MockLanguageModelV4({
      doStream: async () => {
        throw new APICallError({ message: "upstream", url: "https://router.test", requestBodyValues: {}, statusCode: 500, isRetryable: true });
      },
    });
    const kq = await chepChuTrang(ANH, P, taoGoiModelChinh(() => model));
    assert.deepEqual(kq, { ok: false, tam: true, sietNhip: false });
    assert.equal(model.doStreamCalls.length, 1);
  });

  it("chạm trần output -> truncated true", async () => {
    const kq = await chepChuTrang(ANH, P, async () => ({ text: "dở", truncated: true }));
    assert.deepEqual(kq, { ok: true, text: "dở", truncated: true });
  });

  it("phân loại lỗi: siết nhịp / tạm thời thử lại được; ảnh hỏng, khóa sai thì không", async () => {
    assert.deepEqual(await chepChuTrang(ANH, P, nem(loiApi(429))), { ok: false, tam: true, sietNhip: true });
    assert.deepEqual(await chepChuTrang(ANH, P, nem(loiApi(503, { "retry-after": "5" }))), { ok: false, tam: true, sietNhip: true });
    assert.deepEqual(await chepChuTrang(ANH, P, nem(loiApi(502))), { ok: false, tam: true, sietNhip: false });
    assert.deepEqual(await chepChuTrang(ANH, P, nem(loiApi(400))), { ok: false, tam: false, sietNhip: false });
    assert.deepEqual(await chepChuTrang(ANH, P, nem(loiApi(401))), { ok: false, tam: false, sietNhip: false });
  });

  it("hết giờ và stream đóng không có finish: thử lại được dù không có mã HTTP", async () => {
    const hetGio = new DOMException("The operation was aborted due to timeout", "TimeoutError");
    const kqHetGio = await chepChuTrang(ANH, P, nem(hetGio));
    assert.ok(!kqHetGio.ok && kqHetGio.tam);
    const kqCut = await chepChuTrang(ANH, P, nem(new InvalidResponseDataError({ data: {}, message: "no finish_reason" })));
    assert.ok(!kqCut.ok && kqCut.tam);
  });
});
