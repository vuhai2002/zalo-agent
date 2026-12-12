import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { khungMp3Gia, luongAdtsGia, mp4Gia } from "./am-thanh-gia-cho-test.js";
import { catAmThanhThanhDoan, TUY_CHON_CAT_MAC_DINH } from "./cat-am-thanh-thanh-doan.js";
import { chiaDoanTheoKhung } from "./chia-doan-theo-khung.js";
import { DayKhung } from "./day-khung.js";
import { tachKhungAdts } from "./tach-khung-tuan-tu.js";

/**
 * Cắt thành đoạn <= 110 giây cho router (trần 120 giây mỗi lần gọi).
 *
 * Khung ADTS 16 kHz dài 0,064 giây nên 250 giây = 3907 khung - dựng bằng code,
 * khỏi commit tệp vài trăm KB.
 */

const fixture = (ten: string) => readFileSync(new URL(`./fixtures/${ten}`, import.meta.url));
const GIAY_MOI_KHUNG = 1024 / 16000;
const soKhung = (giay: number) => Math.round(giay / GIAY_MOI_KHUNG);
/** Tách ADTS rồi chia - đúng đường bộ cắt đi */
function tachVaChia(buf: Buffer, o = { toiDaGiay: 110, cuaSoTimGiay: 30 }) {
  const day = new DayKhung();
  tachKhungAdts(buf, day);
  return { day, doan: chiaDoanTheoKhung(day.giay, day.co, day.so, o) };
}
const demKhungAdts = (buf: Buffer) => {
  const d = new DayKhung();
  tachKhungAdts(buf, d);
  return d.so;
};

describe("chiaDoanTheoKhung", () => {
  it("không đoạn nào vượt trần; các đoạn nối liền, phủ đủ mọi khung", () => {
    const { day, doan } = tachVaChia(luongAdtsGia(new Array(soKhung(250)).fill(40)));
    assert.ok(doan.length >= 3);
    for (const d of doan) assert.ok(d.ketThucGiay - d.batDauGiay <= 110 + 1e-6, `đoạn dài ${d.ketThucGiay - d.batDauGiay}`);
    assert.equal(doan[0]!.tuKhung, 0);
    assert.equal(doan[doan.length - 1]!.denKhung, day.so);
    for (let i = 1; i < doan.length; i++) assert.equal(doan[i]!.tuKhung, doan[i - 1]!.denKhung);
  });

  it("cắt đúng vào quãng khung nhỏ (giả im lặng) nằm trong cửa sổ tìm", () => {
    const co = new Array(soKhung(200)).fill(60);
    const imLangTu = soKhung(95);
    for (let i = imLangTu; i < imLangTu + 10; i++) co[i] = 3;
    const { doan } = tachVaChia(luongAdtsGia(co));
    assert.ok(doan[0]!.denKhung >= imLangTu && doan[0]!.denKhung <= imLangTu + 10, `cắt ở khung ${doan[0]!.denKhung}`);
  });

  it("quãng im lặng NGOÀI cửa sổ (quá sớm) không kéo chỗ cắt về đó", () => {
    const co = new Array(soKhung(200)).fill(60);
    for (let i = soKhung(30); i < soKhung(31); i++) co[i] = 3;
    const { doan } = tachVaChia(luongAdtsGia(co));
    assert.ok(doan[0]!.ketThucGiay >= 80 - 1e-6);
  });

  it("ngắn hơn trần: đúng một đoạn; rỗng: không đoạn nào", () => {
    assert.equal(tachVaChia(luongAdtsGia([10, 10])).doan.length, 1);
    assert.equal(chiaDoanTheoKhung([], [], 0, { toiDaGiay: 110, cuaSoTimGiay: 30 }).length, 0);
  });

  it("khung dài hơn cả trần vẫn tiến lên, không lặp vô hạn", () => {
    assert.equal(chiaDoanTheoKhung([200, 200, 200], [5, 5, 5], 3, { toiDaGiay: 110, cuaSoTimGiay: 30 }).length, 3);
  });
});

describe("catAmThanhThanhDoan", () => {
  it("ADTS 250 giây: nhiều đoạn, mỗi đoạn là ADTS hợp lệ, tổng giây khớp", () => {
    const n = soKhung(250);
    const kq = catAmThanhThanhDoan(luongAdtsGia(new Array(n).fill(40)));
    assert.ok(kq.ok);
    assert.ok(kq.doan.length >= 3);
    assert.ok(Math.abs(kq.tongGiay! - n * GIAY_MOI_KHUNG) < 1e-6);
    let tongKhung = 0;
    for (const d of kq.doan) {
      assert.equal(d.mime, "audio/aac");
      tongKhung += demKhungAdts(d.byte);
    }
    assert.equal(tongKhung, n);
  });

  it("MP4 dài: đoạn ra là ADTS (đổi container), không phải MP4 cắt nham nhở", () => {
    const mau = new Array(soKhung(130)).fill(0).map(() => Buffer.alloc(30, 5));
    const kq = catAmThanhThanhDoan(mp4Gia({ mau }));
    assert.ok(kq.ok);
    assert.equal(kq.doan.length, 2);
    assert.ok(kq.doan.every((d) => d.mime === "audio/aac" && d.tenTep.endsWith(".aac")));
  });

  it("MP3: đoạn ra là MP3", () => {
    const kq = catAmThanhThanhDoan(Buffer.concat(new Array(50).fill(0).map(() => khungMp3Gia())));
    assert.ok(kq.ok);
    assert.equal(kq.doan[0]!.mime, "audio/mpeg");
  });

  it("tệp thật ngắn: một đoạn, đúng thời lượng", () => {
    for (const ten of ["am-thanh-3-giay.aac", "am-thanh-3-giay.m4a", "am-thanh-3-giay-phan-manh.m4a", "am-thanh-3-giay.mp3"]) {
      const kq = catAmThanhThanhDoan(fixture(ten));
      assert.ok(kq.ok, ten);
      assert.equal(kq.doan.length, 1, ten);
      assert.ok(Math.abs(kq.tongGiay! - 3) < 0.15, `${ten}: ${kq.tongGiay}`);
    }
  });

  it("WAV/OGG gửi nguyên, thời lượng không biết trước", () => {
    const wav = Buffer.concat([Buffer.from("RIFF\0\0\0\0WAVE", "latin1"), Buffer.alloc(100)]);
    const kq = catAmThanhThanhDoan(wav);
    assert.ok(kq.ok);
    assert.equal(kq.tongGiay, null);
    assert.equal(kq.doan[0]!.byte, wav);
  });

  it("dài hơn trần tổng: qua-dai, dừng lúc tách - không dựng đoạn nào", () => {
    const kq = catAmThanhThanhDoan(luongAdtsGia(new Array(soKhung(250)).fill(40)), { ...TUY_CHON_CAT_MAC_DINH, tranTongGiay: 200 });
    assert.deepEqual(kq.ok ? null : kq.ma, "qua-dai");
  });

  it("đoạn MP4 ra đọc lại bằng bộ tách ADTS đủ từng mẫu (header 7 byte ghi đúng chỗ)", () => {
    const mau = new Array(soKhung(130)).fill(0).map((_, i) => Buffer.alloc(20 + (i % 7), 5));
    const kq = catAmThanhThanhDoan(mp4Gia({ mau }));
    assert.ok(kq.ok);
    assert.equal(kq.doan.reduce((s, d) => s + demKhungAdts(d.byte), 0), mau.length);
  });

  it("AMR, rác -> khong-ho-tro; ADTS không có khung nào -> khong-ho-tro hoặc hong, không ném", () => {
    const amr = catAmThanhThanhDoan(Buffer.concat([Buffer.from("#!AMR\n", "latin1"), Buffer.alloc(100)]));
    assert.deepEqual(amr.ok ? null : amr.ma, "khong-ho-tro");
    const rac = catAmThanhThanhDoan(Buffer.from("chỉ là chữ, không phải âm thanh gì cả"));
    assert.equal(rac.ok, false);
  });

  it("FUZZ: tệp thật bị lật byte ngẫu nhiên / cắt cụt - không ném, không treo", () => {
    const goc = ["am-thanh-3-giay.aac", "am-thanh-3-giay.m4a", "am-thanh-3-giay-phan-manh.m4a", "am-thanh-3-giay.mp3"].map(fixture);
    let hat = 12345;
    const ngauNhien = () => (hat = (hat * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    const t0 = Date.now();
    for (let lan = 0; lan < 400; lan++) {
      const b = Buffer.from(goc[lan % goc.length]!);
      const soLat = 1 + Math.floor(ngauNhien() * 20);
      for (let k = 0; k < soLat; k++) b[Math.floor(ngauNhien() * b.length)] = Math.floor(ngauNhien() * 256);
      const cat = lan % 3 === 0 ? b.subarray(0, Math.floor(ngauNhien() * b.length)) : b;
      const kq = catAmThanhThanhDoan(cat);
      assert.equal(typeof kq.ok, "boolean");
    }
    assert.ok(Date.now() - t0 < 10_000, `chạy ${Date.now() - t0} ms`);
  });
});
