import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createHourlyRateLimit } from "../shared/hourly-rate-limit.js";
import { taoGioiHanLuotTai } from "../attachments/gioi-han-luot-tai-tep.js";
import { luongAdtsGia } from "./am-thanh-gia-cho-test.js";
import { chepLoiAmThanh, chuanBiChepLoi, type PhuThuocChepLoi } from "./chep-loi-am-thanh.js";
import { mocGio } from "./moc-gio.js";
import type { KetQuaGoiRouter } from "./goi-router-chep-loi.js";
import type { DoanAmThanh } from "./kieu-am-thanh.js";

/**
 * Điều phối chép lời: trần phút mỗi tệp, suất phút mỗi người, giữ suất router
 * theo ĐOẠN, ghép bản chép có mốc giờ, hoàn suất khi hỏng.
 */

const GIAY_MOI_KHUNG = 1024 / 16000;
const adtsDai = (giay: number) => luongAdtsGia(new Array(Math.round(giay / GIAY_MOI_KHUNG)).fill(30));

function giaLap(o: { traLoi?: (d: DoanAmThanh, i: number) => KetQuaGoiRouter; tranPhut?: number; phutMoiGio?: number; coRouter?: boolean } = {}) {
  const daGoi: DoanAmThanh[] = [];
  let dangGiu = 0;
  let giuNhieuNhat = 0;
  const luot = taoGioiHanLuotTai({ toiDa: 2, toiDaMoiKey: 1 });
  const gioiHanPhut = createHourlyRateLimit({ limit: () => o.phutMoiGio ?? 120, buildReason: ({ waitMinutes }) => `chờ ${waitMinutes} phút` });
  const deps: PhuThuocChepLoi = {
    goiRouter: async (d) => {
      daGoi.push(d);
      giuNhieuNhat = Math.max(giuNhieuNhat, dangGiu);
      return o.traLoi ? o.traLoi(d, daGoi.length - 1) : { ok: true, chu: `lời ${daGoi.length}` };
    },
    giuLuotRouter: async (k) => {
      const nha = await luot.giu(k);
      dangGiu++;
      return () => {
        dangGiu--;
        nha();
      };
    },
    gioiHanPhut,
    tranPhutMoiTep: () => o.tranPhut ?? 45,
    coRouter: () => o.coRouter ?? true,
  };
  return { deps, daGoi, gioiHanPhut, luot, giuNhieuNhat: () => giuNhieuNhat };
}

const O = { nguoiGuiKey: "acc:nguoi", viecKey: "viec-1" };

// Trần cả khối: mọi ca ở đây đi qua bộ giữ suất, mà hồi quy ở bộ giữ suất thì
// thường là TREO chứ không phải sai số - phải thành đỏ trong vài giây
describe("chepLoiAmThanh", { timeout: 20_000 }, () => {
  it("tin ngắn một đoạn: trả nguyên lời, không gắn mốc giờ", async () => {
    const { deps } = giaLap({ traLoi: () => ({ ok: true, chu: "  alo em ơi  " }) });
    const kq = await chepLoiAmThanh(adtsDai(10), O, deps);
    assert.ok(kq.ok);
    assert.equal(kq.chu, "alo em ơi");
    assert.equal(kq.soDoan, 1);
  });

  it("tệp dài: nhiều đoạn theo thứ tự, mỗi đoạn có mốc giờ", async () => {
    const { deps, daGoi } = giaLap();
    const kq = await chepLoiAmThanh(adtsDai(250), O, deps);
    assert.ok(kq.ok);
    assert.equal(daGoi.length, 3);
    const dong = kq.chu.split("\n");
    assert.equal(dong.length, 3);
    assert.match(dong[0]!, /^\[00:00 - 0\d:\d\d\] lời 1$/);
    assert.match(dong[2]!, /lời 3$/);
  });

  it("chưa có router: báo cau-hinh ngay, không cắt, không trừ suất, không gọi gì", async () => {
    const { deps, daGoi, gioiHanPhut } = giaLap({ coRouter: false, phutMoiGio: 5 });
    const kq = await chepLoiAmThanh(adtsDai(100), O, deps);
    assert.equal(kq.ok ? null : kq.ma, "cau-hinh");
    assert.equal(daGoi.length, 0);
    assert.equal(gioiHanPhut.check(O.nguoiGuiKey, undefined, 5).ok, true);
  });

  it("trần riêng chặt hơn trần tệp (tin thoại): tệp dài hơn bị chặn dù còn trong 45 phút", () => {
    const { deps } = giaLap();
    const kq = chuanBiChepLoi(adtsDai(400), O.nguoiGuiKey, deps, { tranGiay: 330 });
    assert.equal(kq.ok ? null : kq.ma, "qua-dai-tep");
    assert.ok(chuanBiChepLoi(adtsDai(300), O.nguoiGuiKey, deps, { tranGiay: 330 }).ok);
  });

  it("signal hủy giữa chừng: dừng trước đoạn kế, het-gio, hoàn TOÀN BỘ suất", async () => {
    const ac = new AbortController();
    const { deps, daGoi, gioiHanPhut } = giaLap({
      phutMoiGio: 5,
      traLoi: () => {
        ac.abort();
        return { ok: true, chu: "đoạn đầu" };
      },
    });
    const kq = await chepLoiAmThanh(adtsDai(250), { ...O, signal: ac.signal }, deps);
    assert.equal(kq.ok ? null : kq.ma, "het-gio");
    assert.equal(daGoi.length, 1);
    assert.equal(gioiHanPhut.check(O.nguoiGuiKey, undefined, 5).ok, true, "suất phải hoàn đủ");
  });

  it("đã hủy thì KHÔNG xếp hàng chờ suất router (suất đang bị giữ hết vẫn trả ngay)", async () => {
    const { deps } = giaLap();
    deps.giuLuotRouter = () => new Promise(() => {}); // không bao giờ tới lượt
    const ac = new AbortController();
    ac.abort();
    const kq = await Promise.race([
      chepLoiAmThanh(adtsDai(20), { ...O, signal: ac.signal }, deps),
      new Promise<"treo">((r) => setTimeout(() => r("treo"), 500)),
    ]);
    assert.notEqual(kq, "treo");
    assert.equal(kq !== "treo" && !kq.ok ? kq.ma : null, "het-gio");
  });

  it("router báo het-gio (signal hủy trong lúc gọi): dừng cả việc, không coi là đoạn hỏng", async () => {
    const { deps, daGoi } = giaLap({ traLoi: () => ({ ok: false, ma: "het-gio", chiTiet: "hủy" }) });
    const kq = await chepLoiAmThanh(adtsDai(250), O, deps);
    assert.equal(kq.ok ? null : kq.ma, "het-gio");
    assert.equal(daGoi.length, 1);
  });

  it("quá trần phút mỗi tệp: từ chối TRƯỚC khi gọi router và trước khi trừ suất", async () => {
    const { deps, daGoi, gioiHanPhut } = giaLap({ tranPhut: 3 });
    const kq = await chepLoiAmThanh(adtsDai(200), O, deps);
    assert.equal(kq.ok ? null : kq.ma, "qua-dai-tep");
    assert.equal(daGoi.length, 0);
    assert.equal(gioiHanPhut.check(O.nguoiGuiKey, undefined, 120).ok, true, "không được trừ phút nào");
  });

  it("trừ suất theo PHÚT làm tròn lên; hết suất thì từ chối trước khi gọi router", async () => {
    const { deps, daGoi } = giaLap({ phutMoiGio: 5 });
    assert.ok((await chepLoiAmThanh(adtsDai(150), O, deps)).ok, "150 giây = 3 phút");
    const kq = await chepLoiAmThanh(adtsDai(130), O, deps);
    assert.equal(kq.ok ? null : kq.ma, "het-suat", "còn 2 phút, xin 3");
    assert.equal(daGoi.length, 2);
  });

  it("lỗi cấu hình: dừng ngay ở đoạn đầu, hoàn TOÀN BỘ suất", async () => {
    const { deps, daGoi, gioiHanPhut } = giaLap({ traLoi: () => ({ ok: false, ma: "cau-hinh", chiTiet: "HTTP 403" }), phutMoiGio: 10 });
    const kq = await chepLoiAmThanh(adtsDai(250), O, deps);
    assert.equal(kq.ok ? null : kq.ma, "cau-hinh");
    assert.equal(daGoi.length, 1);
    assert.equal(gioiHanPhut.check(O.nguoiGuiKey, undefined, 10).ok, true);
  });

  it("một đoạn giữa hỏng: vẫn trả bản chép, chỗ trống ghi rõ, hoàn phút của đoạn đó", async () => {
    const { deps, gioiHanPhut } = giaLap({
      traLoi: (_d, i) => (i === 1 ? { ok: false, ma: "qua-tai", chiTiet: "503" } : { ok: true, chu: `phần ${i}` }),
      phutMoiGio: 10,
    });
    const kq = await chepLoiAmThanh(adtsDai(250), O, deps);
    assert.ok(kq.ok);
    assert.equal(kq.doanHong, 1);
    assert.match(kq.chu.split("\n")[1]!, /không chép được/);
    // 250 giây = 5 phút bị trừ; đoạn hỏng dài > 60 giây nên hoàn ít nhất 1
    assert.equal(gioiHanPhut.check(O.nguoiGuiKey, undefined, 6).ok, true);
  });

  it("mọi đoạn hỏng: lỗi router-loi và hoàn toàn bộ suất", async () => {
    const { deps, gioiHanPhut } = giaLap({ traLoi: () => ({ ok: false, ma: "tam-thoi", chiTiet: "HTTP 502" }), phutMoiGio: 10 });
    const kq = await chepLoiAmThanh(adtsDai(250), O, deps);
    assert.equal(kq.ok ? null : kq.ma, "router-loi");
    assert.equal(gioiHanPhut.check(O.nguoiGuiKey, undefined, 10).ok, true);
  });

  it("WAV gửi nguyên mà router báo quá 120 giây: nói đúng bệnh (định dạng không cắt được)", async () => {
    const { deps } = giaLap({ traLoi: () => ({ ok: false, ma: "qua-dai", chiTiet: "HTTP 400" }) });
    const wav = Buffer.concat([Buffer.from("RIFF\0\0\0\0WAVE", "latin1"), Buffer.alloc(200)]);
    const kq = await chepLoiAmThanh(wav, O, deps);
    assert.equal(kq.ok ? null : kq.ma, "khong-ho-tro");
  });

  it("tệp không phải âm thanh: lỗi của bộ cắt, không gọi router", async () => {
    const { deps, daGoi } = giaLap();
    const kq = await chepLoiAmThanh(Buffer.from("%PDF-1.7 không phải âm thanh"), O, deps);
    assert.equal(kq.ok ? null : kq.ma, "khong-ho-tro");
    assert.equal(daGoi.length, 0);
  });

  it("suất router được nhả sau MỖI đoạn, kể cả khi goiRouter ném", async () => {
    const { deps, luot } = giaLap({
      traLoi: (_d, i) => {
        if (i === 0) throw new Error("vỡ");
        return { ok: true, chu: "ok" };
      },
    });
    const kq = await chepLoiAmThanh(adtsDai(250), O, deps);
    assert.ok(kq.ok);
    assert.equal(luot.trangThai().dangChay, 0);
  });

  // Trần thời gian: giữ suất theo TỆP với trần 1 suất mỗi việc là tự khóa chết
  // (đoạn 2 chờ suất mà chính đoạn 1 đang giữ) - hồi quy đó phải ĐỎ, không được treo cả bộ test
  it("tin ngắn tới giữa chừng chen được vào giữa các đoạn của tệp dài (giữ suất theo ĐOẠN, không theo tệp)", { timeout: 5000 }, async () => {
    // Một suất duy nhất để thứ tự quan sát được rõ
    const luot = taoGioiHanLuotTai({ toiDa: 1, toiDaMoiKey: 1 });
    const thuTu: string[] = [];
    let moKhoa!: () => void;
    const doanDauCuaTepDai = new Promise<void>((r) => (moKhoa = r));
    const { deps } = giaLap();
    deps.giuLuotRouter = (k) => luot.giu(k);
    deps.goiRouter = async (d) => {
      thuTu.push(d.ketThucGiay > 20 ? `dai@${Math.round(d.batDauGiay)}` : "ngan");
      if (thuTu.length === 1) await doanDauCuaTepDai;
      return { ok: true, chu: "x" };
    };
    const dai = chepLoiAmThanh(adtsDai(250), { nguoiGuiKey: "a", viecKey: "dai" }, deps);
    await new Promise((r) => setImmediate(r));
    const ngan = chepLoiAmThanh(adtsDai(8), { nguoiGuiKey: "b", viecKey: "ngan" }, deps);
    await new Promise((r) => setImmediate(r));
    moKhoa();
    await Promise.all([dai, ngan]);
    assert.equal(thuTu[0], "dai@0");
    assert.equal(thuTu[1], "ngan", `thứ tự: ${thuTu.join(", ")}`);
  });

  it("hai việc chạy song song: mỗi việc giữ tối đa 1 suất, tổng không quá 2", async () => {
    const { deps, giuNhieuNhat } = giaLap();
    await Promise.all([
      chepLoiAmThanh(adtsDai(250), { nguoiGuiKey: "a", viecKey: "v1" }, deps),
      chepLoiAmThanh(adtsDai(250), { nguoiGuiKey: "b", viecKey: "v2" }, deps),
      chepLoiAmThanh(adtsDai(250), { nguoiGuiKey: "c", viecKey: "v3" }, deps),
    ]);
    assert.ok(giuNhieuNhat() <= 2, `giữ cùng lúc ${giuNhieuNhat()}`);
  });
});

describe("mocGio", () => {
  it("mm:ss dưới 1 giờ, h:mm:ss từ 1 giờ", () => {
    assert.equal(mocGio(0), "00:00");
    assert.equal(mocGio(111.4), "01:51");
    assert.equal(mocGio(3725), "1:02:05");
  });
});
