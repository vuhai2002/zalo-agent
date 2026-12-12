/**
 * Đọc cây hộp (box) ISO BMFF / MP4 - phần dùng chung của bộ rút âm thanh.
 *
 * Mọi số đọc ra là dữ liệu người lạ: kích thước hộp phải nằm gọn trong hộp
 * cha, và số phần tử khai trong bảng phải vừa với số byte thật của bảng - KHÔNG
 * cấp phát theo số khai. Hộp sai biên thì dừng duyệt cấp đó, không ném.
 */

export type HopMp4 = { loai: string; batDau: number; noiDung: number; ket: number };

/** Giới hạn độ sâu và số hộp mỗi cấp - tệp độc lồng vô tận cũng không treo được */
const TOI_DA_HOP_MOI_CAP = 100_000;

export function cacHopCon(buf: Buffer, tu: number, den: number): HopMp4[] {
  const ra: HopMp4[] = [];
  let p = tu;
  const ket = Math.min(den, buf.length);
  while (p + 8 <= ket && ra.length < TOI_DA_HOP_MOI_CAP) {
    let co = buf.readUInt32BE(p);
    const loai = buf.toString("latin1", p + 4, p + 8);
    let dau = 8;
    if (co === 1) {
      if (p + 16 > ket) break;
      const lon = buf.readBigUInt64BE(p + 8);
      if (lon > BigInt(Number.MAX_SAFE_INTEGER)) break;
      co = Number(lon);
      dau = 16;
    } else if (co === 0) {
      co = ket - p;
    }
    if (co < dau || p + co > ket) break;
    ra.push({ loai, batDau: p, noiDung: p + dau, ket: p + co });
    p += co;
  }
  return ra;
}

export function timHop(buf: Buffer, cha: HopMp4 | { noiDung: number; ket: number }, loai: string): HopMp4 | undefined {
  return cacHopCon(buf, cha.noiDung, cha.ket).find((h) => h.loai === loai);
}

/** Đi theo đường `["moov","trak"]`... trả hộp đầu tiên khớp */
export function timTheoDuong(buf: Buffer, cha: HopMp4 | { noiDung: number; ket: number }, duong: string[]): HopMp4 | undefined {
  let hien: HopMp4 | { noiDung: number; ket: number } | undefined = cha;
  for (const loai of duong) {
    hien = timHop(buf, hien!, loai);
    if (!hien) return undefined;
  }
  return hien as HopMp4;
}

/** Hộp "full box": 1 byte version + 3 byte flags ở đầu nội dung */
export function docVersionFlags(buf: Buffer, h: HopMp4): { version: number; flags: number } | null {
  if (h.noiDung + 4 > h.ket) return null;
  return { version: buf[h.noiDung]!, flags: buf.readUInt32BE(h.noiDung) & 0xffffff };
}

/**
 * Bộ đọc tuần tự có kiểm biên: đọc vượt `ket` trả `null` thay vì đọc sang hộp
 * bên cạnh hay ném RangeError.
 */
export class BoDoc {
  constructor(
    private readonly buf: Buffer,
    public p: number,
    private readonly ket: number,
  ) {}

  con(n: number): boolean {
    return this.p + n <= this.ket;
  }

  u8(): number | null {
    if (!this.con(1)) return null;
    return this.buf[this.p++]!;
  }

  u32(): number | null {
    if (!this.con(4)) return null;
    const v = this.buf.readUInt32BE(this.p);
    this.p += 4;
    return v;
  }

  i32(): number | null {
    if (!this.con(4)) return null;
    const v = this.buf.readInt32BE(this.p);
    this.p += 4;
    return v;
  }

  u64(): number | null {
    if (!this.con(8)) return null;
    const v = this.buf.readBigUInt64BE(this.p);
    this.p += 8;
    return v > BigInt(Number.MAX_SAFE_INTEGER) ? null : Number(v);
  }

  boQua(n: number): boolean {
    if (!this.con(n)) return false;
    this.p += n;
    return true;
  }

  /** Số byte còn lại tới biên */
  conLai(): number {
    return Math.max(0, this.ket - this.p);
  }
}
