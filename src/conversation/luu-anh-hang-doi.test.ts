import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { cleanupTestEnv, setupTestEnv } from "../shared/test-env-setup.js";
import type { AnhDaChuanHoa } from "../images/chuan-hoa-anh-den.js";
import type { IncomingImage } from "../zalo/zalo-message-parser.js";

// Hàng đợi lưu ảnh chung cả máy: tuần tự, việc của lượt đi trước việc ghi thụ động, việc nền cùng
// cuộc chat gộp lại, tồn đọng nền có trần; chặn sớm ảnh dạng tệp biết chắc không đọc được.
let dataDir: string;
let luu: typeof import("./luu-anh-nhan-duoc.js");
let taiAnh: typeof import("../shared/download-image.js");

before(async () => {
  dataDir = setupTestEnv({ IMAGE_FILE_MAX_MB: "20" });
  luu = await import("./luu-anh-nhan-duoc.js");
  taiAnh = await import("../shared/download-image.js");
});
after(async () => {
  (await import("./database.js")).closeDatabase();
  cleanupTestEnv(dataDir);
});

const tin = (threadId: string, msgId: string, images: IncomingImage[]) => ({ threadId, msgId, images });
const okChuanHoa = async (bufs: Buffer[]): Promise<AnhDaChuanHoa[]> => bufs.map((b) => ({ ok: true, data: b, mediaType: "image/jpeg", rong: 10, cao: 10 }));

/** Downloader chờ được mở khóa bằng tay: đo thứ tự và việc chạy chồng nhau */
function downloaderCoCua() {
  const thuTu: string[] = [];
  let dangChay = 0;
  let chongNhau = 0;
  const cho: (() => void)[] = [];
  const download = async (url: string) => {
    thuTu.push(url);
    dangChay++;
    if (dangChay > 1) chongNhau++;
    await new Promise<void>((r) => cho.push(r));
    dangChay--;
    return { data: Buffer.from(url), mediaType: "image/jpeg" };
  };
  const moHet = async () => {
    for (let i = 0; i < 200 && (cho.length > 0 || dangChay > 0); i++) {
      cho.splice(0).forEach((r) => r());
      await new Promise((r) => setImmediate(r));
    }
  };
  return { download, thuTu, moHet, chongNhau: () => chongNhau, soCho: () => cho.length };
}

describe("hàng đợi lưu ảnh chung", () => {
  it("hai việc của hai cuộc chat KHÔNG chạy chồng nhau (đỉnh RAM chỉ là một việc)", async () => {
    const d = downloaderCoCua();
    const p1 = luu.persistBatchImages("acc", [tin("t1", "a", [{ url: "a" }])], d.download, okChuanHoa);
    const p2 = luu.persistBatchImages("acc", [tin("t2", "b", [{ url: "b" }])], d.download, okChuanHoa);
    await d.moHet();
    await Promise.all([p1, p2]);
    assert.deepEqual(d.thuTu, ["a", "b"]);
    assert.equal(d.chongNhau(), 0);
  });

  it("việc của LƯỢT đang chờ trả lời chen lên trước việc ghi thụ động đang xếp hàng", async () => {
    const d = downloaderCoCua();
    const dau = luu.persistBatchImages("acc", [tin("t1", "dau", [{ url: "dau" }])], d.download, okChuanHoa);
    const nen = luu.persistBatchImages("acc", [tin("t2", "nen", [{ url: "nen" }])], d.download, okChuanHoa, { nen: true });
    const luot = luu.persistBatchImages("acc", [tin("t3", "luot", [{ url: "luot" }])], d.download, okChuanHoa);
    await d.moHet();
    await Promise.all([dau, nen, luot]);
    assert.deepEqual(d.thuTu, ["dau", "luot", "nen"]);
  });

  it("việc nền cùng cuộc chat GỘP thành một (chùm ghi thụ động không thành N lần chuẩn hóa)", async () => {
    const d = downloaderCoCua();
    let lanChuanHoa = 0;
    const demChuanHoa = async (bufs: Buffer[]) => {
      lanChuanHoa++;
      return okChuanHoa(bufs);
    };
    const chan = luu.persistBatchImages("acc", [tin("t0", "chan", [{ url: "chan" }])], d.download, demChuanHoa);
    const cacTam = ["x0", "x1", "x2"].map((u) => tin("t9", u, [{ url: u }]));
    const ps = cacTam.map((m) => luu.persistBatchImages("acc", [m], d.download, demChuanHoa, { nen: true }));
    await d.moHet();
    await Promise.all([chan, ...ps]);
    assert.equal(lanChuanHoa, 2, "một lần cho việc chặn + một lần cho cả 3 tấm nền");
    assert.ok(cacTam.every((m) => m.images[0]!.localPath));
  });

  it("tồn đọng nền vượt trần thì bỏ ảnh ghi thụ động (ghi lý do), không giữ hàng đợi vô hạn", async () => {
    const d = downloaderCoCua();
    const chan = luu.persistBatchImages("acc", [tin("t0", "chan2", [{ url: "chan2" }])], d.download, okChuanHoa);
    const nhieu = tin("t-spam", "s", Array.from({ length: 300 }, (_, i) => ({ url: `s${i}` })));
    const pNhieu = luu.persistBatchImages("acc", [nhieu], d.download, okChuanHoa, { nen: true });
    const thua = tin("t-khac", "thua", [{ url: "thua" }]);
    // Bị bỏ thì lý do gắn NGAY (không xếp hàng) - kiểm trước khi mở hàng đợi
    const pThua = luu.persistBatchImages("acc", [thua], d.download, okChuanHoa, { nen: true });
    assert.equal(thua.images[0]!.loi, "tai-hong");
    await d.moHet();
    await Promise.all([chan, pNhieu, pThua]);
    assert.ok(!d.thuTu.includes("thua"));
  });
});

describe("chặn sớm và đường tải", () => {
  it("ảnh dạng tệp đuôi tif hoặc khai nặng hơn trần: báo lý do, KHÔNG tải", async () => {
    const daTai: string[] = [];
    const download = async (url: string) => {
      daTai.push(url);
      return { data: Buffer.from("x"), mediaType: "image/jpeg" };
    };
    const m = tin("t", "c", [
      { url: "tif", laTep: true, duoiKhai: "tif" },
      { url: "nang", laTep: true, coKhai: 21 * 1024 * 1024 },
      { url: "ok", laTep: true, coKhai: 1024 },
    ]);
    await luu.persistBatchImages("acc", [m], download, okChuanHoa);
    assert.deepEqual(daTai, ["ok"]);
    assert.equal(m.images[0]!.loi, "dinh-dang-chua-ho-tro");
    assert.equal(m.images[1]!.loi, "qua-nang");
  });

  it("ảnh đã lưu rồi thì không tải lại; lưu được thì xóa lý do hỏng cũ", async () => {
    const daTai: string[] = [];
    const download = async (url: string) => {
      daTai.push(url);
      return { data: Buffer.from("x"), mediaType: "image/jpeg" };
    };
    const m = tin("t", "d", [{ url: "cu", localPath: "media/acc/t/cu.jpg" }, { url: "moi", loi: "tai-hong" }]);
    await luu.persistBatchImages("acc", [m], download, okChuanHoa);
    assert.deepEqual(daTai, ["moi"]);
    assert.equal(m.images[1]!.loi, undefined);
  });

  it("hạn chót tổng: tin ảnh 30 giây, ảnh dạng tệp 60 giây", async () => {
    const han: (number | undefined)[] = [];
    const download = async (_u: string, _m: number, hanTongMs?: number) => {
      han.push(hanTongMs);
      return { data: Buffer.from("x"), mediaType: "image/jpeg" };
    };
    await luu.persistBatchImages("acc", [tin("t", "e", [{ url: "a" }, { url: "b", laTep: true }])], download, okChuanHoa);
    assert.deepEqual(han, [30_000, 60_000]);
  });

  it("bộ tải ảnh đi đúng các lớp chặn của bộ tải tệp: chỉ CDN Zalo, chỉ https, hạn chót tổng", async () => {
    let tuyChon: Record<string, unknown> = {};
    const fetcher = (async (_url: string, o: Record<string, unknown>) => {
      tuyChon = o;
      return { data: Buffer.from("x"), mediaType: "image/jpeg" };
    }) as unknown as Parameters<typeof taiAnh.taiAnhCoTran>[3];
    await taiAnh.taiAnhCoTran("https://f1.zdn.vn/a.jpg", 1024, 30_000, fetcher);
    const { HOST_TEP_ZALO } = await import("../zalo/zalo-cdn-hosts.js");
    assert.deepEqual(tuyChon, { maxBytes: 1024, hostDuocPhep: HOST_TEP_ZALO, chiHttps: true, hanTongMs: 30_000 });
  });

  it("link ảnh ngoài CDN Zalo hoặc không https bị từ chối trước khi chạm mạng", async () => {
    assert.equal(await taiAnh.taiAnhCoTran("https://may-chu-la.example/anh.jpg", 1024), null);
    assert.equal(await taiAnh.taiAnhCoTran("http://f1.zdn.vn/anh.jpg", 1024), null);
  });
});
