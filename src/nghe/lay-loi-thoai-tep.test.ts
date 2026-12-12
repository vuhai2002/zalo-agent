import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { cleanupTestEnv, setupTestEnv } from "../shared/test-env-setup.js";
import { taoGioiHanLuotTai } from "../attachments/gioi-han-luot-tai-tep.js";
import { createHourlyRateLimit } from "../shared/hourly-rate-limit.js";
import type { KetQuaTaiTep } from "../attachments/tai-tep-zalo.js";
import { luongAdtsGia } from "./am-thanh-gia-cho-test.js";
import type { KetQuaGoiRouter } from "./goi-router-chep-loi.js";
import type { PhuThuocLoiThoaiTep } from "./lay-loi-thoai-tep.js";

/**
 * Lời thoại theo dòng `tep_dinh_kem`: cache, khóa theo tệp, lỗi vĩnh viễn được
 * ghi, video nặng đi hàng đợi tải còn tin thoại thì không.
 */

let dataDir: string;
let store: typeof import("../attachments/attachment-store.js");
let mod: typeof import("./lay-loi-thoai-tep.js");
let database: typeof import("../conversation/database.js");

before(async () => {
  dataDir = setupTestEnv({ ATTACHMENT_RETENTION_DAYS: "7", ATTACHMENT_CACHE_IDLE_HOURS: "24" });
  store = await import("../attachments/attachment-store.js");
  mod = await import("./lay-loi-thoai-tep.js");
  database = await import("../conversation/database.js");
});

after(() => {
  database.closeDatabase();
  cleanupTestEnv(dataDir);
});

beforeEach(() => {
  database.db.exec("DELETE FROM tep_dinh_kem");
  mod.xoaBoNhoTamTep();
});

const T0 = new Date("2026-12-12T09:00:00.000Z");
const GIAY = 1024 / 16000;
const adts = (giay: number) => luongAdtsGia(new Array(Math.round(giay / GIAY)).fill(30));
const O = { nguoiGuiKey: "acc:u1", now: T0 };

function ghi(loai: "thoai" | "video" | "tep-nghe") {
  return store.ghiTepDen("acc", "t1", 1, "u1", { href: "https://voice.zdn.vn/x", ten: "x", duoiKhai: "aac", coKhai: null, loai }, T0);
}

function giaLap(o: { tai?: () => Promise<KetQuaTaiTep>; router?: (i: number) => KetQuaGoiRouter; coRouter?: boolean; phutMoiGio?: number } = {}) {
  const dem = { tai: 0, router: 0, xepHang: 0, xepHangThoai: 0 };
  const luot = taoGioiHanLuotTai({ toiDa: 2, toiDaMoiKey: 1 });
  const deps: PhuThuocLoiThoaiTep = {
    taiTep: async () => {
      dem.tai++;
      return o.tai ? o.tai() : { ok: true, buf: adts(20) };
    },
    xepHangTai: async (viec) => {
      dem.xepHang++;
      return viec();
    },
    xepHangTaiThoai: async (_key, viec) => {
      dem.xepHangThoai++;
      return viec();
    },
    coRouter: () => o.coRouter ?? true,
    tranByte: () => 10 * 1024 * 1024,
    goiRouter: async () => {
      const i = dem.router++;
      return o.router ? o.router(i) : { ok: true, chu: "alo alo" };
    },
    giuLuotRouter: (k) => luot.giu(k),
    gioiHanPhut: createHourlyRateLimit({ limit: () => o.phutMoiGio ?? 120, buildReason: () => "hết" }),
    tranPhutMoiTep: () => 45,
  };
  return { deps, dem };
}

describe("layLoiThoaiTep", () => {
  it("lần đầu tải + chép rồi CACHE; lần sau trả cache, không tải không gọi router", async () => {
    const id = ghi("thoai");
    const { deps, dem } = giaLap();
    const a = await mod.layLoiThoaiTep(id, O, deps);
    assert.ok(a.ok);
    assert.equal(a.chu, "alo alo");
    assert.equal(a.nhan, "Lời thoại, dài 00:20");
    const b = await mod.layLoiThoaiTep(id, O, deps);
    assert.ok(b.ok);
    assert.equal(b.chu, "alo alo");
    assert.deepEqual(dem, { tai: 1, router: 1, xepHang: 0, xepHangThoai: 1 });
    assert.equal(store.layTep(id)!.dinhDang, "am-thanh");
  });

  it("hai lời gọi CÙNG LÚC cho một tệp (lượt + tool) chỉ chép một lần", async () => {
    const id = ghi("thoai");
    const { deps, dem } = giaLap();
    const [a, b] = await Promise.all([mod.layLoiThoaiTep(id, O, deps), mod.layLoiThoaiTep(id, O, deps)]);
    assert.ok(a.ok && b.ok);
    assert.equal(dem.router, 1);
  });

  it("tin thoại đi hàng RIÊNG (không xếp sau video 100 MB); video và tệp âm thanh đi hàng tải video", async () => {
    for (const [loai, video, thoai] of [["thoai", 0, 1], ["video", 1, 0], ["tep-nghe", 1, 0]] as const) {
      const { deps, dem } = giaLap();
      await mod.layLoiThoaiTep(ghi(loai), O, deps);
      assert.deepEqual([dem.xepHang, dem.xepHangThoai], [video, thoai], loai);
    }
  });

  it("tin thoại dài hơn 330 giây (dựng tay, Zalo chỉ cho 5 phút): từ chối, không gọi router", async () => {
    const { deps, dem } = giaLap({ tai: async () => ({ ok: true, buf: adts(400) }) });
    const kq = await mod.layLoiThoaiTep(ghi("thoai"), O, deps);
    assert.equal(kq.ok ? null : kq.ma, "qua-dai-tep");
    assert.equal(dem.router, 0);
  });

  it("chưa có router / hết suất: báo ngay, KHÔNG tải tệp", async () => {
    const a = giaLap({ coRouter: false });
    const ka = await mod.layLoiThoaiTep(ghi("video"), O, a.deps);
    assert.equal(ka.ok ? null : ka.ma, "cau-hinh");
    assert.equal(a.dem.tai, 0);
    const b = giaLap({ phutMoiGio: 5 });
    b.deps.gioiHanPhut.check(O.nguoiGuiKey, undefined, 5);
    const kq = await mod.layLoiThoaiTep(ghi("video"), O, b.deps);
    assert.equal(kq.ok ? null : kq.ma, "het-suat");
    assert.equal(b.dem.tai, 0);
  });

  it("signal đã hủy: không tải, het-gio", async () => {
    const { deps, dem } = giaLap();
    const ac = new AbortController();
    ac.abort();
    const kq = await mod.layLoiThoaiTep(ghi("thoai"), { ...O, signal: ac.signal }, deps);
    assert.equal(kq.ok ? null : kq.ma, "het-gio");
    assert.equal(dem.tai, 0);
  });

  it("link chết: ghi lỗi vĩnh viễn, lần sau báo ngay không tải lại", async () => {
    const id = ghi("thoai");
    const { deps, dem } = giaLap({ tai: async () => ({ ok: false, ma: "het-han" }) });
    const a = await mod.layLoiThoaiTep(id, O, deps);
    assert.equal(a.ok ? null : a.ma, "het-han");
    const b = await mod.layLoiThoaiTep(id, O, deps);
    assert.equal(b.ok ? null : b.ma, "het-han");
    assert.equal(dem.tai, 1);
  });

  it("lỗi mạng KHÔNG ghi lại - lần sau thử tải lại", async () => {
    const id = ghi("thoai");
    const { deps, dem } = giaLap({ tai: async () => ({ ok: false, ma: "mang" }) });
    await mod.layLoiThoaiTep(id, O, deps);
    await mod.layLoiThoaiTep(id, O, deps);
    assert.equal(dem.tai, 2);
    assert.equal(store.layTep(id)!.maLoi, null);
  });

  it("định dạng không nghe được: báo khong-ho-tro, KHÔNG ghi vĩnh viễn (trang lỗi CDN lớn cũng ra 'lạ')", async () => {
    const id = ghi("tep-nghe");
    const { deps, dem } = giaLap({ tai: async () => ({ ok: true, buf: Buffer.concat([Buffer.from("<html>"), Buffer.alloc(3000, 32)]) }) });
    const kq = await mod.layLoiThoaiTep(id, O, deps);
    assert.equal(kq.ok ? null : kq.ma, "khong-ho-tro");
    assert.equal(store.layTep(id)!.maLoi, null);
    assert.equal(dem.router, 0);
  });

  it("bản THIẾU đoạn: không vào cache bền, nhưng đọc tiếp NGAY thì trả đúng bản cũ (không chép lại); quá 10 phút thì chép lại", async () => {
    const id = ghi("tep-nghe");
    const { deps, dem } = giaLap({
      tai: async () => ({ ok: true, buf: adts(250) }),
      router: (i) => (i === 1 ? { ok: false, ma: "qua-tai", chiTiet: "503" } : { ok: true, chu: `p${i}` }),
    });
    const a = await mod.layLoiThoaiTep(id, O, deps);
    assert.ok(a.ok);
    assert.equal(a.doanHong, 1);
    assert.equal(store.layTep(id)!.noiDung, null);
    const b = await mod.layLoiThoaiTep(id, { ...O, now: new Date(T0.getTime() + 60_000) }, deps);
    assert.deepEqual(b, a);
    assert.equal(dem.tai, 1);
    await mod.layLoiThoaiTep(id, { ...O, now: new Date(T0.getTime() + 11 * 60_000) }, deps);
    assert.equal(dem.tai, 2);
  });

  it("tệp quá hạn giữ / không tồn tại -> het-han", async () => {
    const id = ghi("thoai");
    const { deps } = giaLap();
    const sau8Ngay = new Date(T0.getTime() + 8 * 86_400_000);
    assert.equal((await mod.layLoiThoaiTep(id, { ...O, now: sau8Ngay }, deps)).ok, false);
    assert.equal((await mod.layLoiThoaiTep(999_999, O, deps)).ok, false);
  });
});
