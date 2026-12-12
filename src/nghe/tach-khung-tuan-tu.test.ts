import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { khungAdtsGia, khungMp3Gia, luongAdtsGia } from "./am-thanh-gia-cho-test.js";
import { DayKhung } from "./day-khung.js";
import { tachKhungAdts, tachKhungMp3 } from "./tach-khung-tuan-tu.js";

/**
 * Tách khung ADTS và MP3 vào dãy khung gọn. Cùng một vòng lặp dò lại sau rác
 * (header sau quãng rác chỉ được nhận khi header kế tiếp cũng hợp lệ) nên test
 * chung file.
 */

const fixture = (ten: string) => readFileSync(new URL(`./fixtures/${ten}`, import.meta.url));

function adts(buf: Buffer, day = new DayKhung()): DayKhung {
  tachKhungAdts(buf, day);
  return day;
}
function mp3(buf: Buffer, day = new DayKhung()): DayKhung {
  tachKhungMp3(buf, day);
  return day;
}

describe("tachKhungAdts", () => {
  it("tệp ffmpeg sinh 3 giây: tổng thời lượng khớp, mọi byte thuộc về một khung", () => {
    const buf = fixture("am-thanh-3-giay.aac");
    const d = adts(buf);
    assert.ok(Math.abs(d.tongGiay - 3) < 0.1, `tổng ${d.tongGiay}`);
    let tong = 0;
    for (let i = 0; i < d.so; i++) tong += d.co[i]!;
    assert.equal(tong, buf.length);
  });

  it("khung 16 kHz dài đúng 1024/16000 giây; vị trí + cỡ trỏ đúng từng khung", () => {
    const d = adts(luongAdtsGia([10, 20, 30]));
    assert.equal(d.so, 3);
    assert.equal(d.giay[0], 1024 / 16000);
    assert.deepEqual([d.viTri[1], d.co[1]], [17, 27]);
  });

  it("rác giữa dòng: bỏ rác, nhận tiếp khi hai header liền nhau hợp lệ", () => {
    const buf = Buffer.concat([khungAdtsGia(20), Buffer.from("rác rác rác"), khungAdtsGia(20), khungAdtsGia(20)]);
    assert.equal(adts(buf).so, 3);
  });

  it("chuỗi 0xFFF1 lạc trong rác không mở lại dòng khi header kế tiếp không khớp", () => {
    const giaMao = Buffer.from([0xff, 0xf1, 0x60, 0x40, 0x02, 0x1f, 0xfc, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9]);
    const buf = Buffer.concat([khungAdtsGia(20), Buffer.from([1, 2, 3]), giaMao, Buffer.alloc(40, 7)]);
    assert.equal(adts(buf).so, 1);
  });

  it("quãng rác dài hơn 64 KB: dừng dò (luồng thật không có), không quét từng byte qua cả tệp", () => {
    const buf = Buffer.concat([khungAdtsGia(20), Buffer.alloc(70 * 1024, 7), khungAdtsGia(20), khungAdtsGia(20)]);
    assert.equal(adts(buf).so, 1);
  });

  it("khung cụt ở đuôi bị bỏ, không làm hỏng các khung trước", () => {
    const du = luongAdtsGia([20, 20, 20]);
    assert.equal(adts(du.subarray(0, du.length - 5)).so, 2);
  });

  it("header khai độ dài nhỏ hơn chính header -> không nhận (tránh vòng lặp đứng yên)", () => {
    const b = khungAdtsGia(20);
    b[3] = b[3]! & 0xfc;
    b[4] = 0;
    b[5] = 0x1f;
    assert.equal(adts(b).so, 0);
  });

  it("chạm trần thời lượng: dừng NGAY, đánh dấu qua-dai, không đọc phần sau", () => {
    const d = adts(luongAdtsGia(new Array(1000).fill(20)), DayKhung.theoTranGiay(10));
    assert.equal(d.vuot, "qua-dai");
    assert.ok(d.tongGiay <= 10);
    assert.equal(d.so, Math.floor(10 / (1024 / 16000)));
  });

  it("luồng ác ý toàn khung 7 byte (10 MB) với trần tin thoại: dừng sau vài nghìn khung, không phình RAM", () => {
    // Ghi thẳng header vào MỘT buffer: dựng 1,5 triệu Buffer nhỏ rồi nối là tự
    // tạo đúng thứ tải RAM/GC mà test này đang canh
    const mot = khungAdtsGia(0);
    const n = Math.floor((10 * 1024 * 1024) / 7);
    const buf = Buffer.allocUnsafe(n * 7);
    for (let i = 0; i < n; i++) mot.copy(buf, i * 7);
    const t0 = Date.now();
    const d = adts(buf, DayKhung.theoTranGiay(330));
    assert.equal(d.vuot, "qua-dai");
    assert.ok(d.so < 6000, `đọc ${d.so} khung`);
    assert.ok(Date.now() - t0 < 1000);
  });
});

describe("tachKhungMp3", () => {
  it("tệp ffmpeg sinh 3 giây: tổng thời lượng khớp", () => {
    const d = mp3(fixture("am-thanh-3-giay.mp3"));
    assert.ok(Math.abs(d.tongGiay - 3) < 0.15, `tổng ${d.tongGiay}`);
  });

  it("khung MPEG-1 L3 128 kbps 44,1 kHz: 417 byte, 1152 mẫu", () => {
    const d = mp3(Buffer.concat([khungMp3Gia(), khungMp3Gia()]));
    assert.equal(d.so, 2);
    assert.equal(d.co[0], 417);
    assert.equal(d.giay[0], 1152 / 44100);
  });

  it("có padding: khung dài thêm 1 byte", () => {
    const k = khungMp3Gia();
    k[2] = 0x92;
    const d = mp3(Buffer.concat([k, Buffer.alloc(1), khungMp3Gia()]));
    assert.equal(d.co[0], 418);
    assert.equal(d.so, 2);
  });

  it("MPEG-2 Layer III: 576 mẫu mỗi khung", () => {
    // MPEG2 (10), L3 (01), không CRC -> FF F3; 64 kbps (chỉ số 8), 22050 Hz (00)
    // Độ dài = floor(72 * 64000 / 22050) = 208 byte
    const k = Buffer.alloc(208, 0);
    k[0] = 0xff;
    k[1] = 0xf3;
    k[2] = 0x80;
    const d = mp3(Buffer.concat([k, k]));
    assert.equal(d.so, 2);
    assert.equal(d.giay[0], 576 / 22050);
    assert.equal(d.co[0], 208);
  });

  it("rác giữa dòng: header lạc trong rác không mở lại dòng, hai header liền nhau thì có", () => {
    const giaMao = khungMp3Gia().subarray(0, 4);
    const buf = Buffer.concat([khungMp3Gia(), Buffer.from([1, 2, 3]), giaMao, Buffer.alloc(500, 7), khungMp3Gia(), khungMp3Gia()]);
    assert.equal(mp3(buf).so, 3);
  });

  it("bitrate tự do (chỉ số 0) không nhận", () => {
    const k = khungMp3Gia();
    k[2] = 0x00;
    assert.equal(mp3(Buffer.concat([k, k])).so, 0);
  });

  it("thẻ ID3v1 'TAG' ở cuối tệp không bị tính là khung", () => {
    const tag = Buffer.concat([Buffer.from("TAG", "latin1"), Buffer.alloc(125)]);
    assert.equal(mp3(Buffer.concat([khungMp3Gia(), khungMp3Gia(), tag])).so, 2);
  });
});
