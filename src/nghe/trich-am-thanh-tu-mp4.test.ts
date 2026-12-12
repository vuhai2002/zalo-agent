import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { hop, mp4Gia } from "./am-thanh-gia-cho-test.js";
import { DayKhung } from "./day-khung.js";
import { LoiCatAmThanh } from "./kieu-am-thanh.js";
import { tachKhungAdts } from "./tach-khung-tuan-tu.js";
import { dauAdts, docAudioSpecificConfig, trichAmThanhTuMp4 } from "./trich-am-thanh-tu-mp4.js";

/**
 * Rút AAC/MP3 khỏi MP4 không giải mã. Đo đúng bằng hai cách: tệp ffmpeg sinh
 * thật (cả bản phân mảnh), và MP4 dựng bằng code để ép các nhánh hỏng/ác ý.
 *
 * Phép kiểm cốt lõi: khung rút ra + header ADTS tự dựng phải đọc lại được bằng
 * CHÍNH bộ tách ADTS - tức router (ffmpeg) sẽ thấy một luồng ADTS liền mạch.
 */

const fixture = (ten: string) => readFileSync(new URL(`./fixtures/${ten}`, import.meta.url));

function trich(buf: Buffer, day = new DayKhung()) {
  const luong = trichAmThanhTuMp4(buf, day);
  const than = Array.from({ length: day.so }, (_, i) => buf.subarray(day.viTri[i]!, day.viTri[i]! + day.co[i]!));
  return { luong, day, than };
}

/** Ghép lại thành ADTS như bộ cắt làm */
function noiLaiAdts(r: ReturnType<typeof trich>): Buffer {
  return Buffer.concat(r.than.flatMap((t) => [dauAdts(r.luong.adts!, t.length), t]));
}

function bat(fn: () => unknown): LoiCatAmThanh {
  try {
    fn();
  } catch (e) {
    if (e instanceof LoiCatAmThanh) return e;
    throw e;
  }
  throw new Error("không ném");
}

describe("trichAmThanhTuMp4 - tệp thật", () => {
  for (const ten of ["am-thanh-3-giay.m4a", "am-thanh-3-giay-phan-manh.m4a"]) {
    it(`${ten}: 3 giây, ghép lại thành ADTS hợp lệ đủ từng khung`, () => {
      const r = trich(fixture(ten));
      assert.equal(r.luong.loai, "aac");
      assert.ok(Math.abs(r.day.tongGiay - 3) < 0.1, `tổng ${r.day.tongGiay}`);
      const lai = new DayKhung();
      tachKhungAdts(noiLaiAdts(r), lai);
      assert.equal(lai.so, r.day.so);
    });
  }

  it("bản phân mảnh và bản thường của cùng âm thanh cho cùng số khung", () => {
    assert.equal(trich(fixture("am-thanh-3-giay.m4a")).day.so, trich(fixture("am-thanh-3-giay-phan-manh.m4a")).day.so);
  });
});

describe("trichAmThanhTuMp4 - MP4 dựng bằng code", () => {
  const mau = [Buffer.alloc(30, 1), Buffer.alloc(40, 2), Buffer.alloc(50, 3)];

  it("bảng stbl: đúng thứ tự, đúng byte, thời lượng theo stts/timescale, cấu hình ADTS từ esds", () => {
    const r = trich(mp4Gia({ mau }));
    assert.deepEqual(r.than, mau);
    assert.equal(r.day.giay[0], 1024 / 16000);
    assert.deepEqual(r.luong.adts, { profile: 1, chiSoTanSo: 8, kenh: 1 });
  });

  it("phân mảnh moof/trun: đọc đúng mẫu, thời lượng lấy từ trex", () => {
    const r = trich(mp4Gia({ mau, phanManh: true }));
    assert.deepEqual(r.than, mau);
    assert.equal(r.day.giay[2], 1024 / 16000);
  });

  it("MP3 bọc trong MP4 (OTI 0x6B): khung lấy nguyên, không gắn header ADTS", () => {
    const r = trich(mp4Gia({ mau, oti: 0x6b }));
    assert.equal(r.luong.loai, "mp3");
    assert.equal(r.luong.adts, null);
  });

  it("không có track âm thanh (video câm) -> khong-co-am-thanh", () => {
    assert.equal(bat(() => trich(mp4Gia({ mau, handler: "vide" }))).ma, "khong-co-am-thanh");
  });

  it("AMR trong 3GP (samr) -> khong-ho-tro", () => {
    assert.equal(bat(() => trich(mp4Gia({ mau, loaiMau: "samr" }))).ma, "khong-ho-tro");
  });

  it("AAC có PCE (kênh 0) -> khong-ho-tro, vì ADTS không chở được", () => {
    assert.equal(bat(() => trich(mp4Gia({ mau, asc: Buffer.from([0x14, 0x00]) }))).ma, "khong-ho-tro");
  });

  it("không có moov -> hong", () => {
    assert.equal(bat(() => trich(Buffer.from("\0\0\0\x10ftypisom\0\0\0\0", "latin1"))).ma, "hong");
  });

  it("stco trỏ ra ngoài tệp (tệp cụt): giữ phần đọc được, không đọc vượt biên", () => {
    const du = mp4Gia({ mau });
    // mdat chở 30 + 40 + 50 byte; bỏ 40 byte cuối thì mẫu thứ ba hụt 10 byte
    assert.equal(trich(du.subarray(0, du.length - 40)).day.so, 2);
  });
});

/**
 * Tệp ÁC Ý: bảng cỡ-mẫu-chung khai hàng triệu mẫu mà tệp chỉ vài MB. Bản đầu
 * dựng một object + Buffer view mỗi mẫu - đo: tệp 1,91 MB đẩy RSS lên 946 MB.
 * Giờ trần thời lượng dừng việc đọc ngay khi chạm, và trần số khung chặn mẹo
 * khai thời lượng mẫu bằng 0.
 */
describe("trichAmThanhTuMp4 - tệp khai số mẫu khổng lồ", () => {
  function tepKhaiNhieuMau(soMau: number, delta: number): Buffer {
    const goc = mp4Gia({ mau: [Buffer.alloc(1)], delta });
    const tep = Buffer.concat([goc, hop("free", Buffer.alloc(soMau + 16))]);
    const vtStsz = tep.indexOf(Buffer.from("stsz", "latin1"));
    tep.writeUInt32BE(1, vtStsz + 8); // cỡ chung 1 byte
    tep.writeUInt32BE(soMau, vtStsz + 12);
    const vtStts = tep.indexOf(Buffer.from("stts", "latin1"));
    tep.writeUInt32BE(soMau, vtStts + 12);
    const vtStsc = tep.indexOf(Buffer.from("stsc", "latin1"));
    tep.writeUInt32BE(soMau, vtStsc + 16);
    return tep;
  }

  it("2 triệu mẫu hợp lệ về cấu trúc: trần 45 phút dừng đọc ở ~42 nghìn khung, nhanh", () => {
    const t0 = Date.now();
    const r = trich(tepKhaiNhieuMau(2_000_000, 1024), DayKhung.theoTranGiay(45 * 60));
    assert.equal(r.day.vuot, "qua-dai");
    assert.ok(r.day.so <= Math.ceil((45 * 60) / (1024 / 16000)) + 1, `đọc ${r.day.so} khung`);
    assert.ok(Date.now() - t0 < 2000, `chạy ${Date.now() - t0} ms`);
  });

  it("thời lượng mẫu bằng 0 để lách trần thời lượng: trần SỐ KHUNG chặn", () => {
    const r = trich(tepKhaiNhieuMau(2_000_000, 0), DayKhung.theoTranGiay(45 * 60));
    assert.equal(r.day.vuot, "qua-nhieu");
    assert.ok(r.day.so <= 45 * 60 * 130 + 100);
  });
});

describe("docAudioSpecificConfig", () => {
  it("AAC-LC 16 kHz mono", () => {
    assert.deepEqual(docAudioSpecificConfig(Buffer.from([0x14, 0x08])), { profile: 1, chiSoTanSo: 8, kenh: 1 });
  });

  it("HE-AAC khai tường minh (AOT 5): header ADTS theo lõi LC + tần số lõi", () => {
    // AOT 5, tần số lõi 22050 (7), stereo, tần số mở rộng 44100 (4), lõi AOT 2
    const bit = "00101" + "0111" + "0010" + "0100" + "00010";
    const byte = Buffer.from(bit.padEnd(24, "0").match(/.{8}/g)!.map((b) => parseInt(b, 2)));
    assert.deepEqual(docAudioSpecificConfig(byte), { profile: 1, chiSoTanSo: 7, kenh: 2 });
  });

  it("tần số tường minh 24 bit khớp bảng thì đổi về chỉ số", () => {
    const bit = "00010" + "1111" + (44100).toString(2).padStart(24, "0") + "0001";
    const byte = Buffer.from(bit.padEnd(40, "0").match(/.{8}/g)!.map((b) => parseInt(b, 2)));
    assert.deepEqual(docAudioSpecificConfig(byte), { profile: 1, chiSoTanSo: 4, kenh: 1 });
  });

  it("ASC cụt -> null", () => {
    assert.equal(docAudioSpecificConfig(Buffer.from([0x14])), null);
  });
});
