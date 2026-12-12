import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { khungAdtsGia, khungMp3Gia, mp4Gia } from "./am-thanh-gia-cho-test.js";
import { doDaiId3v2 } from "./dau-khung-am-thanh.js";
import { nhanDienDinhDangAmThanh } from "./nhan-dien-dinh-dang-am-thanh.js";

const fixture = (ten: string) => readFileSync(new URL(`./fixtures/${ten}`, import.meta.url));

function id3(soByteThan: number): Buffer {
  const b = Buffer.alloc(10 + soByteThan);
  b.write("ID3", 0, "latin1");
  b[3] = 4;
  // kích thước syncsafe: 7 bit mỗi byte
  b[6] = (soByteThan >> 21) & 0x7f;
  b[7] = (soByteThan >> 14) & 0x7f;
  b[8] = (soByteThan >> 7) & 0x7f;
  b[9] = soByteThan & 0x7f;
  return b;
}

describe("nhanDienDinhDangAmThanh", () => {
  it("nhận đúng các tệp ffmpeg sinh, theo byte chứ không theo đuôi", () => {
    assert.equal(nhanDienDinhDangAmThanh(fixture("am-thanh-3-giay.aac")), "adts");
    assert.equal(nhanDienDinhDangAmThanh(fixture("am-thanh-3-giay.mp3")), "mp3");
    assert.equal(nhanDienDinhDangAmThanh(fixture("am-thanh-3-giay.m4a")), "mp4");
    assert.equal(nhanDienDinhDangAmThanh(fixture("am-thanh-3-giay-phan-manh.m4a")), "mp4");
  });

  it("ADTS và MP3 phân biệt bằng 2 bit layer, kể cả khi có ID3v2 đứng trước", () => {
    const adts = Buffer.concat([khungAdtsGia(40), khungAdtsGia(40)]);
    const mp3 = Buffer.concat([khungMp3Gia(), khungMp3Gia()]);
    assert.equal(nhanDienDinhDangAmThanh(adts), "adts");
    assert.equal(nhanDienDinhDangAmThanh(mp3), "mp3");
    assert.equal(nhanDienDinhDangAmThanh(Buffer.concat([id3(30), adts])), "adts");
    assert.equal(nhanDienDinhDangAmThanh(Buffer.concat([id3(30), mp3])), "mp3");
  });

  it("thẻ ID3v2 + đệm/rác trước khung đầu (MP3 thật hay có) vẫn nhận ra", () => {
    const mp3 = Buffer.concat([khungMp3Gia(), khungMp3Gia()]);
    assert.equal(nhanDienDinhDangAmThanh(Buffer.concat([id3(30), Buffer.alloc(500, 0), mp3])), "mp3");
    assert.equal(nhanDienDinhDangAmThanh(Buffer.concat([Buffer.from("rac"), khungAdtsGia(40), khungAdtsGia(40)])), "adts");
  });

  it("0xFFF1 lạc mà header kế tiếp không đúng chỗ -> không coi là âm thanh", () => {
    const b = Buffer.concat([Buffer.from("tệp lạ "), khungAdtsGia(40), Buffer.alloc(100, 7)]);
    assert.equal(nhanDienDinhDangAmThanh(b), "khong-ro");
  });

  it("MP4 có hộp đầu dùng cỡ 64 bit (size = 1) hoặc tới hết tệp (size = 0) vẫn là mp4", () => {
    for (const co of [1, 0]) {
      const b = Buffer.alloc(32);
      b.writeUInt32BE(co, 0);
      b.write("ftyp", 4, "latin1");
      assert.equal(nhanDienDinhDangAmThanh(b), "mp4", `size=${co}`);
    }
  });

  it("nhận các container chỉ gửi nguyên được", () => {
    const pad = Buffer.alloc(32);
    assert.equal(nhanDienDinhDangAmThanh(Buffer.concat([Buffer.from("RIFF\0\0\0\0WAVE", "latin1"), pad])), "wav");
    assert.equal(nhanDienDinhDangAmThanh(Buffer.concat([Buffer.from("OggS", "latin1"), pad])), "ogg");
    assert.equal(nhanDienDinhDangAmThanh(Buffer.concat([Buffer.from("fLaC", "latin1"), pad])), "flac");
    assert.equal(nhanDienDinhDangAmThanh(Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), pad])), "matroska");
    assert.equal(nhanDienDinhDangAmThanh(Buffer.concat([Buffer.from("#!AMR\n", "latin1"), pad])), "amr");
  });

  it("MP4 thiếu ftyp (QuickTime cũ mở bằng moov) vẫn nhận ra", () => {
    const mp4 = mp4Gia({ mau: [Buffer.alloc(10)] });
    const boFtyp = mp4.subarray(mp4.readUInt32BE(0));
    assert.equal(nhanDienDinhDangAmThanh(boFtyp), "mp4");
  });

  it("rác, chữ, ảnh, tệp ngắn -> khong-ro", () => {
    assert.equal(nhanDienDinhDangAmThanh(Buffer.from("xin chào, đây là chữ thường thôi", "utf-8")), "khong-ro");
    assert.equal(nhanDienDinhDangAmThanh(Buffer.from("%PDF-1.7\n%....", "latin1")), "khong-ro");
    assert.equal(nhanDienDinhDangAmThanh(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1])), "khong-ro");
    assert.equal(nhanDienDinhDangAmThanh(Buffer.from([0xff, 0xf1])), "khong-ro");
    assert.equal(nhanDienDinhDangAmThanh(Buffer.alloc(0)), "khong-ro");
  });

  it("doDaiId3v2 bỏ qua thẻ có byte kích thước sai luật syncsafe", () => {
    assert.equal(doDaiId3v2(id3(300)), 310);
    const hong = id3(10);
    hong[7] = 0x80;
    assert.equal(doDaiId3v2(hong), 0);
  });
});
