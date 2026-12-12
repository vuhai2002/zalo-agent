import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

import { taoGioiHanLuotTai } from "../attachments/gioi-han-luot-tai-tep.js";
import { createHourlyRateLimit } from "../shared/hourly-rate-limit.js";
import { LOI_CAN_DANG_NHAP_CHO_MODEL, LOI_TAM_THOI, LOI_THIEU_CONG_CU } from "../video/cau-loi-lay-video.js";
import type { ThongTinVideo } from "../video/thong-tin-video.js";
import { luongAdtsGia } from "./am-thanh-gia-cho-test.js";
import { layLoiThoaiLink, xoaCacheLoiThoaiLink, type PhuThuocLoiThoaiLink } from "./lay-loi-thoai-link.js";

/**
 * Nghe link video: chặn rẻ trước đắt sau, chọn đường lấy byte theo nền tảng
 * (TikTok KHÔNG dùng luồng tiếng - đó là nhạc nền), cache theo URL.
 */

const TIKTOK = "https://www.tiktok.com/@a/video/7123456789012345678";
const FB = "https://www.facebook.com/reel/1234567890";
const GIAY = 1024 / 16000;
const adts = (giay: number) => luongAdtsGia(new Array(Math.round(giay / GIAY)).fill(30));
const O = { nguoiGuiKey: "acc:u1", now: 1_000_000 };

const video = (o: Partial<ThongTinVideo> = {}): ThongTinVideo => ({
  videoUrl: "https://cdn.example/v.mp4",
  thumbnailUrl: "",
  durationMs: 20_000,
  width: 720,
  height: 1280,
  fileSize: null,
  tacGia: null,
  nguon: "tikwm",
  nenTang: "tiktok",
  ...o,
} as ThongTinVideo);

function giaLap(o: Partial<PhuThuocLoiThoaiLink> = {}, phutMoiGio = 120) {
  const goi: string[] = [];
  const luot = taoGioiHanLuotTai({ toiDa: 2, toiDaMoiKey: 1 });
  const deps: PhuThuocLoiThoaiLink = {
    layVideo: async () => {
      goi.push("layVideo");
      return { ok: true, video: video() };
    },
    kiemUrl: async (u) => {
      goi.push("kiemUrl");
      return { ok: true, soByte: 1000, kieuNoiDung: "video/mp4", urlCuoi: u };
    },
    taiUrl: async () => {
      goi.push("taiUrl");
      return { ok: true, byte: adts(20), duong: "url" };
    },
    taiVideoYtDlp: async () => {
      goi.push("taiVideoYtDlp");
      return { ok: true, byte: adts(20), duong: "yt-dlp" };
    },
    taiTiengYtDlp: async () => {
      goi.push("taiTiengYtDlp");
      return { ok: true, byte: adts(20), duong: "yt-dlp" };
    },
    xepHangTai: async (viec) => {
      goi.push("xepHang");
      return viec();
    },
    tranByte: () => 100 * 1024 * 1024,
    cauHinhNguon: () => ({ soLanThu: 1, nghiMs: 0 }),
    goiRouter: async () => {
      goi.push("router");
      return { ok: true, chu: "xin chào mọi người" };
    },
    giuLuotRouter: (k) => luot.giu(k),
    gioiHanPhut: createHourlyRateLimit({ limit: () => phutMoiGio, buildReason: () => "hết" }),
    tranPhutMoiTep: () => 45,
    coRouter: () => true,
    ...o,
  };
  return { deps, goi };
}

beforeEach(() => xoaCacheLoiThoaiLink());

describe("layLoiThoaiLink", () => {
  it("link ngoài whitelist: từ chối, không chạm mạng", async () => {
    const { deps, goi } = giaLap();
    const kq = await layLoiThoaiLink("https://evil.example/x.mp4", O, deps);
    assert.equal(kq.ok ? null : kq.ma, "lay-video");
    assert.deepEqual(goi, []);
  });

  it("TikTok: URL nguồn trước, KHÔNG BAO GIỜ tải luồng tiếng (là nhạc nền)", async () => {
    const { deps, goi } = giaLap();
    deps.taiUrl = async () => {
      goi.push("taiUrl");
      return { ok: false, loi: "403" };
    };
    const kq = await layLoiThoaiLink(`xem cái này ${TIKTOK} nhé`, O, deps);
    assert.ok(kq.ok);
    assert.ok(!goi.includes("taiTiengYtDlp"), goi.join(","));
    assert.deepEqual(goi.slice(0, 5), ["xepHang", "layVideo", "kiemUrl", "taiUrl", "taiVideoYtDlp"]);
  });

  it("Facebook: luồng tiếng qua yt-dlp TRƯỚC, không đụng URL video khi đã có tiếng", async () => {
    const { deps, goi } = giaLap({ layVideo: async () => ({ ok: true, video: video({ nenTang: "facebook", nguon: "yt-dlp" }) }) });
    const kq = await layLoiThoaiLink(FB, O, deps);
    assert.ok(kq.ok);
    assert.equal(kq.chu, "xin chào mọi người");
    assert.ok(goi.includes("taiTiengYtDlp"));
    assert.ok(!goi.includes("kiemUrl") && !goi.includes("taiVideoYtDlp"));
  });

  it("Facebook: luồng tiếng hỏng thì lùi về URL video", async () => {
    const { deps, goi } = giaLap({ taiTiengYtDlp: async () => ({ ok: false, loi: "x" }) });
    assert.ok((await layLoiThoaiLink(FB, O, deps)).ok);
    assert.ok(goi.indexOf("taiUrl") > goi.indexOf("kiemUrl"));
  });

  it("video dài quá trần: chặn TRƯỚC khi tải byte nào", async () => {
    const { deps, goi } = giaLap({ layVideo: async () => ({ ok: true, video: video({ durationMs: 46 * 60_000 }) }) });
    const kq = await layLoiThoaiLink(TIKTOK, O, deps);
    assert.equal(kq.ok ? null : kq.ma, "qua-dai-tep");
    assert.ok(!goi.includes("kiemUrl") && !goi.includes("taiUrl") && !goi.includes("router"));
  });

  it("hết suất phút: chặn trước cả hàng đợi và metadata", async () => {
    const { deps, goi } = giaLap({}, 5);
    deps.gioiHanPhut.check(O.nguoiGuiKey, O.now, 5);
    const kq = await layLoiThoaiLink(TIKTOK, O, deps);
    assert.equal(kq.ok ? null : kq.ma, "het-suat");
    assert.deepEqual(goi, []);
  });

  it("metadata hỏng: câu chọn theo CỜ (thiếu công cụ / cần đăng nhập / tạm thời)", async () => {
    const ca = [
      [{ loiCauHinh: true }, LOI_THIEU_CONG_CU],
      [{ canDangNhap: true }, LOI_CAN_DANG_NHAP_CHO_MODEL],
      [{ tamThoi: true }, LOI_TAM_THOI],
    ] as const;
    for (const [co, cau] of ca) {
      const { deps } = giaLap({ layVideo: async () => ({ ok: false, loiChoLog: "stderr bên thứ ba", daThu: [], ...co }) as never });
      const kq = await layLoiThoaiLink(TIKTOK, O, deps);
      assert.equal(kq.ok ? null : kq.chiTiet, cau);
    }
  });

  it("tải byte hỏng hết vì thiếu yt-dlp -> câu thiếu công cụ; vì quá nặng -> qua-lon", async () => {
    const thieu = giaLap({
      layVideo: async () => ({ ok: true, video: video({ nenTang: "facebook" }) }),
      taiTiengYtDlp: async () => ({ ok: false, loi: "No module named yt_dlp", loiCauHinh: true }),
      kiemUrl: async () => ({ ok: false, ly: "403" }) as never,
    });
    const a = await layLoiThoaiLink(FB, O, thieu.deps);
    assert.equal(a.ok ? null : a.chiTiet, LOI_THIEU_CONG_CU);

    const nang = giaLap({
      kiemUrl: async (u) => ({ ok: true, soByte: 999 * 1024 * 1024, kieuNoiDung: "video/mp4", urlCuoi: u }),
      taiVideoYtDlp: async () => ({ ok: false, loi: "vượt" }),
    });
    const b = await layLoiThoaiLink(TIKTOK, O, nang.deps);
    assert.equal(b.ok ? null : b.ma, "qua-lon");
    assert.ok(!nang.goi.includes("taiUrl"), "đã biết quá nặng thì không tải");
  });

  it("chưa có router: báo cau-hinh, không hàng đợi, không metadata", async () => {
    const { deps, goi } = giaLap({ coRouter: () => false });
    const kq = await layLoiThoaiLink(TIKTOK, O, deps);
    assert.equal(kq.ok ? null : kq.ma, "cau-hinh");
    assert.deepEqual(goi, []);
  });

  it("hai lời gọi CÙNG LÚC cho một link (nhóm cùng hỏi / model gọi song song): chép đúng một lần", async () => {
    const { deps, goi } = giaLap();
    const [a, b] = await Promise.all([layLoiThoaiLink(TIKTOK, O, deps), layLoiThoaiLink(TIKTOK, { ...O, nguoiGuiKey: "acc:u2" }, deps)]);
    assert.ok(a.ok && b.ok);
    assert.equal(goi.filter((g) => g === "layVideo").length, 1);
    assert.equal(goi.filter((g) => g === "router").length, 1);
  });

  it("signal đã hủy: không tải, het-gio", async () => {
    const { deps, goi } = giaLap();
    const ac = new AbortController();
    ac.abort();
    const kq = await layLoiThoaiLink(TIKTOK, { ...O, signal: ac.signal }, deps);
    assert.equal(kq.ok ? null : kq.ma, "het-gio");
    assert.ok(!goi.includes("layVideo"));
  });

  it("cache theo URL: hỏi lại cùng link không tải, không gọi router, không trừ suất", async () => {
    const { deps, goi } = giaLap();
    await layLoiThoaiLink(TIKTOK, O, deps);
    const truoc = goi.length;
    const kq = await layLoiThoaiLink(`${TIKTOK}?is_from_webapp=1`.replace("?is_from_webapp=1", ""), { ...O, now: O.now + 60_000 }, deps);
    assert.ok(kq.ok);
    assert.equal(goi.length, truoc);
    // Hết 1 giờ thì chép lại
    await layLoiThoaiLink(TIKTOK, { ...O, now: O.now + 61 * 60_000 }, deps);
    assert.ok(goi.length > truoc);
  });

  it("bản thiếu đoạn: đọc tiếp NGAY trả bản cũ, quá 10 phút thì chép lại", async () => {
    let i = 0;
    const { deps, goi } = giaLap({
      taiUrl: async () => ({ ok: true, byte: adts(250), duong: "url" }),
      goiRouter: async () => (i++ === 1 ? { ok: false, ma: "qua-tai", chiTiet: "503" } : { ok: true, chu: "x" }),
    });
    const a = await layLoiThoaiLink(TIKTOK, O, deps);
    assert.ok(a.ok && a.doanHong === 1);
    const truoc = goi.filter((g) => g === "layVideo").length;
    assert.deepEqual(await layLoiThoaiLink(TIKTOK, { ...O, now: O.now + 60_000 }, deps), a);
    assert.equal(goi.filter((g) => g === "layVideo").length, truoc);
    await layLoiThoaiLink(TIKTOK, { ...O, now: O.now + 11 * 60_000 }, deps);
    assert.equal(goi.filter((g) => g === "layVideo").length, truoc + 1);
  });
});
