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
  /** Promise đã xong chưa, sau vài vòng event loop (không đợi nó) */
  async function daXong(p: Promise<unknown>): Promise<boolean> {
    let xong = false;
    void p.then(() => (xong = true));
    for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
    return xong;
  }

  it("lượt KHÔNG kèm ảnh vẫn đợi ảnh ghi thụ động của CHÍNH cuộc chat đang xếp hàng (\"@bot đọc mấy ảnh trên\")", async () => {
    const d = downloaderCoCua();
    const chan = luu.persistBatchImages("acc", [tin("t-khac", "chan", [{ url: "chan" }])], d.download, okChuanHoa);
    const tam = tin("tg1", "tam", [{ url: "tam" }]);
    const nen = luu.persistBatchImages("acc", [tam], d.download, okChuanHoa, { nen: true });
    const luot = luu.persistBatchImages("acc", [tin("tg1", "hoi", [])], d.download, okChuanHoa);
    // Đo cờ trước, mở cửa trong finally: assert hỏng giữa chừng mà cửa còn đóng thì hàng đợi CHUNG kẹt
    // và mọi test sau trong file treo theo
    let xongSom = true;
    try {
      xongSom = await daXong(luot);
    } finally {
      await d.moHet();
    }
    await Promise.all([chan, nen, luot]);
    assert.equal(xongSom, false, "ảnh nền cùng cuộc chat chưa lưu thì lượt chưa được đi tiếp");
    assert.ok(tam.images[0]!.localPath, "lượt đi tiếp lúc ảnh ghi thụ động đã có đường dẫn");
  });

  it("lượt không ảnh đợi cả việc nền cùng cuộc chat ĐANG CHẠY dở", async () => {
    const d = downloaderCoCua();
    const tam = tin("tg2", "tam", [{ url: "tam2" }]);
    const nen = luu.persistBatchImages("acc", [tam], d.download, okChuanHoa, { nen: true });
    for (let i = 0; i < 5 && d.soCho() === 0; i++) await new Promise((r) => setImmediate(r));
    const daBatDau = d.soCho() === 1;
    if (!daBatDau) await d.moHet();
    assert.ok(daBatDau, "việc nền đã bắt đầu tải");
    const luot = luu.persistBatchImages("acc", [tin("tg2", "hoi", [])], d.download, okChuanHoa);
    let xongSom = true;
    try {
      xongSom = await daXong(luot);
    } finally {
      await d.moHet();
    }
    await Promise.all([nen, luot]);
    assert.equal(xongSom, false, "việc cùng cuộc chat đang chạy dở thì lượt chưa được đi tiếp");
    assert.ok(tam.images[0]!.localPath);
  });

  it("xóa ngữ cảnh cuộc chat: việc đang chạy dở thôi ghi ảnh, việc xếp hàng bị bỏ; cuộc chat khác vẫn lưu", async () => {
    const d = downloaderCoCua();
    const a = tin("tx", "a", [{ url: "xa" }]);
    const b = tin("tx", "b", [{ url: "xb" }]);
    const k = tin("ty", "k", [{ url: "yk" }]);
    const dang = luu.persistBatchImages("acc", [a], d.download, okChuanHoa);
    for (let i = 0; i < 5 && d.soCho() === 0; i++) await new Promise((r) => setImmediate(r));
    const xep = luu.persistBatchImages("acc", [b], d.download, okChuanHoa, { nen: true });
    const khac = luu.persistBatchImages("acc", [k], d.download, okChuanHoa);
    luu.huyLuuAnhCuaThread("acc", "tx");
    // Việc xếp hàng của cuộc chat vừa xóa xong NGAY (lượt nào đang chờ nó không phải đợi việc đang kẹt)
    let xepXongNgay = false;
    try {
      xepXongNgay = await daXong(xep);
    } finally {
      await d.moHet();
    }
    await Promise.all([dang, xep, khac]);
    assert.equal(a.images[0]!.localPath, undefined, "việc đang chạy dở không ghi ảnh của cuộc chat vừa xóa");
    assert.equal(b.images[0]!.localPath, undefined);
    assert.ok(!d.thuTu.includes("xb"), "việc xếp hàng bị bỏ, không tải");
    assert.ok(k.images[0]!.localPath, "cuộc chat khác không bị ảnh hưởng");
    assert.equal(xepXongNgay, true);
  });

  it("lượt không ảnh của cuộc chat KHÁC không phải đợi việc nền đang kẹt", async () => {
    const d = downloaderCoCua();
    const nen = luu.persistBatchImages("acc", [tin("tg3", "tam", [{ url: "tam3" }])], d.download, okChuanHoa, { nen: true });
    const luot = luu.persistBatchImages("acc", [tin("tg4", "hoi", [])], d.download, okChuanHoa);
    let xongNgay = false;
    try {
      xongNgay = await daXong(luot);
    } finally {
      await d.moHet();
    }
    await Promise.all([nen, luot]);
    assert.equal(xongNgay, true, "không bị việc của cuộc chat khác giữ lại");
  });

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

describe("hàng đợi - ưu tiên và chia việc", () => {
  it("lượt xếp việc: ảnh ghi THỤ ĐỘNG của cùng cuộc chat được kéo lên lưu TRƯỚC (tấm chùm không có @)", async () => {
    const d = downloaderCoCua();
    const chan = luu.persistBatchImages("acc", [tin("t-x", "chan3", [{ url: "chan3" }])], d.download, okChuanHoa);
    const nenKhac = luu.persistBatchImages("acc", [tin("t-khac2", "nk", [{ url: "nen-khac" }])], d.download, okChuanHoa, { nen: true });
    const nenCung = luu.persistBatchImages("acc", [tin("t-cung", "nc", [{ url: "nen-cung" }])], d.download, okChuanHoa, { nen: true });
    const luot = luu.persistBatchImages("acc", [tin("t-cung", "l", [{ url: "luot-cung" }])], d.download, okChuanHoa);
    await d.moHet();
    await Promise.all([chan, nenKhac, nenCung, luot]);
    assert.deepEqual(d.thuTu, ["chan3", "nen-cung", "luot-cung", "nen-khac"]);
  });

  it("lời gọi nền lớn (trang lấy bù 30 ảnh) chia thành việc <= 12 ảnh: lượt chen vào sau việc ĐANG chạy, không đợi cả 30", async () => {
    const d = downloaderCoCua();
    const lon = Array.from({ length: 30 }, (_, i) => tin("t-lay-bu", `lb${i}`, [{ url: `lb${i}` }]));
    // Việc nền chạy NGAY (hàng đợi trống) và kẹt ở lượt tải đầu - lượt tới đúng lúc đó
    const pLon = luu.persistBatchImages("acc", lon, d.download, okChuanHoa, { nen: true });
    await new Promise((r) => setImmediate(r));
    assert.ok(d.thuTu.length > 0, "việc nền phải đang chạy");
    const luot = luu.persistBatchImages("acc", [tin("t-z", "lz", [{ url: "luot-z" }])], d.download, okChuanHoa);
    await d.moHet();
    await Promise.all([pLon, luot]);
    const viTriLuot = d.thuTu.indexOf("luot-z");
    assert.equal(viTriLuot, 12, `lượt phải chạy ngay sau việc nền đầu (12 ảnh), nhận vị trí ${viTriLuot}`);
    assert.equal(d.thuTu.length, 31);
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
    }) as unknown as Parameters<typeof taiAnh.taiAnhCoTran>[4];
    await taiAnh.taiAnhCoTran("https://f1.zdn.vn/a.jpg", 1024, 30_000, false, fetcher);
    const { HOST_TEP_ZALO } = await import("../zalo/zalo-cdn-hosts.js");
    assert.deepEqual(tuyChon, { maxBytes: 1024, hostDuocPhep: HOST_TEP_ZALO, chiHttps: true, hanTongMs: 30_000 });
    // Kênh bot: link do máy chủ Zalo đặt -> không bó host (vẫn chặn IP nội bộ trong bộ tải), có hạn chót
    await taiAnh.taiAnhCoTran("https://anh-bot.example/a.jpg", 1024, 30_000, true, fetcher);
    assert.deepEqual(tuyChon, { maxBytes: 1024, hanTongMs: 30_000 });
  });

  it("ảnh kênh bot mang cờ link-của-máy-chủ-Zalo xuống tới bộ tải", async () => {
    const co: (boolean | undefined)[] = [];
    const download = async (_u: string, _m: number, _h?: number, tuMayChuZalo?: boolean) => {
      co.push(tuMayChuZalo);
      return { data: Buffer.from("x"), mediaType: "image/jpeg" };
    };
    await luu.persistBatchImages("acc", [tin("t", "bot", [{ url: "b", tuMayChuZalo: true }, { url: "c" }])], download, okChuanHoa);
    assert.deepEqual(co, [true, undefined]);
    const { doiUpdateSangParsedMessage } = await import("../zalo-bot/zalo-bot-update-parser.js");
    const m = doiUpdateSangParsedMessage("acc", {
      event_name: "message.image.received",
      message: { message_id: "x", date: Date.now(), photo: "https://p.example/a.jpg", from: { id: "u" }, chat: { id: "u", chat_type: "PRIVATE" } },
    } as never);
    assert.equal(m?.images[0]?.tuMayChuZalo, true);
  });

  it("link ảnh ngoài CDN Zalo hoặc không https bị từ chối trước khi chạm mạng", async () => {
    assert.equal(await taiAnh.taiAnhCoTran("https://may-chu-la.example/anh.jpg", 1024), null);
    assert.equal(await taiAnh.taiAnhCoTran("http://f1.zdn.vn/anh.jpg", 1024), null);
  });
});
