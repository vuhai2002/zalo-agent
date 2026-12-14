import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { cleanupTestEnv, setupTestEnv } from "../shared/test-env-setup.js";
import type { AnhDaChuanHoa } from "../images/chuan-hoa-anh-den.js";
import type { IncomingImage } from "../zalo/zalo-message-parser.js";

// Bước lưu ảnh: tải theo trần (ảnh dạng tệp riêng), chuẩn hóa theo nhóm, ghi rõ lý do khi hỏng.
let dataDir: string;
let store: typeof import("./media-store.js");

before(async () => {
  dataDir = setupTestEnv({ IMAGE_FILE_MAX_MB: "20" });
  store = await import("./media-store.js");
});
after(async () => {
  (await import("./database.js")).closeDatabase();
  cleanupTestEnv(dataDir);
});

const tin = (msgId: string, images: IncomingImage[]) => ({ threadId: "t", msgId, images });
const okChuanHoa = async (bufs: Buffer[]): Promise<AnhDaChuanHoa[]> => bufs.map((b) => ({ ok: true, data: b, mediaType: "image/jpeg", rong: 10, cao: 10 }));

describe("lưu ảnh - tải theo trần, chuẩn hóa, lý do hỏng", () => {
  it("ảnh dạng tệp tải theo IMAGE_FILE_MAX_MB, tin ảnh thường theo 8 MB", async () => {
    const tran: number[] = [];
    const download = async (_url: string, maxBytes: number) => {
      tran.push(maxBytes);
      return { data: Buffer.from("x"), mediaType: "image/jpeg" };
    };
    await store.persistBatchImages("acc", [tin("a", [{ url: "u1" }, { url: "u2", laTep: true }])], download, okChuanHoa);
    assert.deepEqual(tran, [8 * 1024 * 1024, 20 * 1024 * 1024]);
  });

  it("quá nặng / tải hỏng / chuẩn hóa từ chối -> gắn đúng lý do, không gắn đường dẫn", async () => {
    const m = tin("b", [{ url: "nang", laTep: true }, { url: "chet" }, { url: "tif" }, { url: "tot" }]);
    const download = async (url: string) => (url === "nang" ? ("qua-nang" as const) : url === "chet" ? null : { data: Buffer.from(url), mediaType: "image/jpeg" });
    const chuanHoa = async (bufs: Buffer[]): Promise<AnhDaChuanHoa[]> =>
      bufs.map((b) => (b.toString() === "tif" ? { ok: false, lyDo: "dinh-dang-chua-ho-tro" } : { ok: true, data: b, mediaType: "image/jpeg", rong: 1, cao: 1 }));
    await store.persistBatchImages("acc", [m], download, chuanHoa);
    assert.deepEqual(
      m.images.map((i) => i.loi ?? i.localPath),
      ["qua-nang", "tai-hong", "dinh-dang-chua-ho-tro", "media/acc/t/b-3.jpg"],
    );
  });

  it("chuẩn hóa ném cả nhóm -> mọi tấm của nhóm 'không đọc được', không reject", async () => {
    const m = tin("c", [{ url: "1" }, { url: "2" }]);
    await store.persistBatchImages("acc", [m], async () => ({ data: Buffer.from("x"), mediaType: "image/jpeg" }), async () => {
      throw new Error("con chết");
    });
    assert.deepEqual(m.images.map((i) => i.loi), ["khong-doc-duoc", "khong-doc-duoc"]);
  });

  it("chùm 30 tấm: tải tối đa 4 tấm một lúc, chuẩn hóa theo nhóm 25 + 5, giữ đúng thứ tự", async () => {
    let dangTai = 0;
    let dinh = 0;
    const download = async (url: string) => {
      dangTai++;
      dinh = Math.max(dinh, dangTai);
      await new Promise((r) => setTimeout(r, 5));
      dangTai--;
      return { data: Buffer.from(url), mediaType: "image/jpeg" };
    };
    const nhom: number[] = [];
    const chuanHoa = async (bufs: Buffer[]) => {
      nhom.push(bufs.length);
      return okChuanHoa(bufs);
    };
    const ds = Array.from({ length: 30 }, (_, i) => tin(`d${i}`, [{ url: `u${i}` }]));
    await store.persistBatchImages("acc", ds, download, chuanHoa);
    assert.equal(dinh, 4, "song song đúng 4 tấm");
    assert.deepEqual(nhom, [25, 5]);
    assert.deepEqual(ds.map((d) => d.images[0]!.localPath), ds.map((_, i) => `media/acc/t/d${i}-0.jpg`));
  });

  it("ảnh dạng tệp tải TỪNG TẤM, không song song với ảnh khác", async () => {
    // Đo CHỒNG LẤN suốt quãng tải tệp, không chỉ lúc nó bắt đầu: tệp đang tải mà có tấm khác bắt đầu
    // (hoặc ngược lại) là vi phạm
    let dangTai = 0;
    let tepDangTai = 0;
    let chongLan = 0;
    const download = async (url: string) => {
      const laTep = url.startsWith("tep");
      if (tepDangTai > 0 || (laTep && dangTai > 0)) chongLan++;
      dangTai++;
      if (laTep) tepDangTai++;
      await new Promise((r) => setTimeout(r, 5));
      dangTai--;
      if (laTep) tepDangTai--;
      return { data: Buffer.from(url), mediaType: "image/jpeg" };
    };
    const ds = [tin("e", [{ url: "a" }, { url: "tep1", laTep: true }, { url: "b" }, { url: "tep2", laTep: true }, { url: "c" }])];
    await store.persistBatchImages("acc", ds, download, okChuanHoa);
    assert.equal(chongLan, 0);
    // Không bỏ sót, không tải trùng: đủ 5 tấm, mỗi tấm đúng đường dẫn của nó
    assert.deepEqual(ds[0]!.images.map((i) => i.localPath), [0, 1, 2, 3, 4].map((k) => `media/acc/t/e-${k}.jpg`));
  });
});
