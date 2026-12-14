import type { AnhEval, EvalCase, TinTrongCum } from "./eval-case-type.js";
import type { FakeZaloApi } from "./fake-zalo-api.js";
import { taoBoTaiAnhEval } from "./anh-eval.js";
import { dungGocNhinDinhDang, type DinhDangDaGui } from "./eval-formatting-view.js";

/**
 * Chạy MỘT lượt chat của ca eval qua đúng đường production: ghi tin vào lịch sử lúc nhận (như router), rồi
 * `processBatch` với model THẬT. Lượt có thể gồm NHIỀU tin (cụm tin gộp: tấm của chùm ảnh rồi câu hỏi).
 *
 * Ảnh đi qua HÀNG ĐỢI LƯU ẢNH THẬT (`persistBatchImages`: chuẩn hóa trong tiến trình con, ghi data/media) -
 * chỉ bước tải từ CDN Zalo được thay bằng đọc tệp cục bộ (`anh-eval.ts`).
 *
 * Module dùng chung cho lượt đầu và các lượt hỏi tiếp (`luotTiep`); các module của bot truyền vào (đã
 * import động sau `setupTestEnv`), module này không tự import gì chạm DB.
 */

export type BoEval = {
  acc: string;
  dataDir: string;
  config: unknown;
  fake: FakeZaloApi;
  threadType: { User: number; Group: number };
  processBatch: (config: never, kenh: never, batch: never, opts: never) => Promise<void>;
  kenh: unknown;
  ghiTinDen: (acc: string, msg: never, o: { luuAnhNgay: boolean }) => void;
  luuAnh: (acc: string, msgs: never, download: never) => Promise<void>;
  turnGanNhat: (threadId: string) => { id: number; totalTokens: number } | undefined;
  traceCua: (turnId: number) => { toolCalls: { name: string; input: string }[] }[];
};

export type QuanSatLuot = {
  toolDaGoiKemArgs: { name: string; input: string }[];
  traLoi: string;
  dinhDang: DinhDangDaGui;
  tokens: number;
  giay: number;
  loiChay: string | null;
};

export async function chayLuotChat(
  bo: BoEval,
  c: EvalCase,
  threadId: string,
  luot: { soThuTu: number; tinNhan: string; anh?: AnhEval[]; cumTruoc?: TinTrongCum[] },
): Promise<QuanSatLuot> {
  const bang = new Map<string, AnhEval>();
  const cum: TinTrongCum[] = [...(luot.cumTruoc ?? []), ...(luot.tinNhan || luot.anh?.length ? [{ text: luot.tinNhan, anh: luot.anh }] : [])];
  const goc = Date.now() - (luot.soThuTu === 0 ? (c.tinNhanLayBu?.gioTruoc ?? 0) * 3_600_000 : 0) - cum.length * 1000;
  const batch = cum.map((t, k) => {
    const laCuoi = k === cum.length - 1;
    return {
      accountId: bo.acc,
      threadId,
      threadType: c.laNhom ? bo.threadType.Group : bo.threadType.User,
      isGroup: Boolean(c.laNhom),
      senderId: "eval-user",
      senderName: "Người dùng eval",
      text: t.text,
      images: (t.anh ?? []).map((spec, i) => {
        const url = `https://f.zdn.vn/eval/${c.ten}/${luot.soThuTu}-${k}-${i}`;
        bang.set(url, spec);
        return { url, ...(c.anhDangTep && laCuoi ? { laTep: true, duoiKhai: "png" } : {}) };
      }),
      msgId: `m-${c.ten}-${luot.soThuTu}-${k}`,
      cliMsgId: `c-${c.ten}-${luot.soThuTu}-${k}`,
      isSelf: false,
      mentionsMe: true,
      sentAt: new Date(goc + k * 1000).toISOString(),
      rawData: {},
      ...(t.chumAnh ? { chumAnh: t.chumAnh } : {}),
      ...(laCuoi && luot.soThuTu === 0 && c.tinNhanLayBu ? { layBu: true } : {}),
      ...(laCuoi && luot.soThuTu === 0 && c.traLoiTin
        ? {
            trichDan: {
              msgIdGoc: c.traLoiTin.msgIdGoc ?? "",
              nguoiId: c.traLoiTin.laBot ? "eval-bot" : "eval-nguoi-viet",
              ten: c.traLoiTin.tenNguoiViet,
              chu: c.traLoiTin.chu,
              ts: Date.now() - c.traLoiTin.gioTruoc * 3_600_000,
              laBot: Boolean(c.traLoiTin.laBot),
            },
          }
        : {}),
    };
  });

  // Đường thật: router ghi tin vào lịch sử NGAY LÚC NHẬN rồi mới xếp hàng (`record-incoming-message.ts`)
  for (const msg of batch) bo.ghiTinDen(bo.acc, msg as never, { luuAnhNgay: false });

  const turnTruoc = bo.turnGanNhat(threadId)?.id;
  const truocGui = bo.fake.tinDaGui.length;
  const truocDinhDang = bo.fake.tinKemDinhDang.length;
  const taiAnh = taoBoTaiAnhEval(bo.dataDir, bang);
  const batDau = Date.now();
  let loiChay: string | null = null;
  try {
    // KHÔNG truyền `resolveModel` -> dùng model THẬT
    await bo.processBatch(bo.config as never, bo.kenh as never, batch as never, {
      persistImages: (acc: string, msgs: never) => bo.luuAnh(acc, msgs, taiAnh as never),
    } as never);
  } catch (err) {
    loiChay = err instanceof Error ? err.message : String(err);
  }
  // Lượt hỏng trước khi kịp ghi trace thì không được lấy nhầm trace của lượt trước
  const moi = bo.turnGanNhat(threadId);
  const turn = moi && moi.id !== turnTruoc ? moi : undefined;
  return {
    toolDaGoiKemArgs: turn ? bo.traceCua(turn.id).flatMap((s) => s.toolCalls) : [],
    traLoi: bo.fake.tinDaGui.slice(truocGui).join("\n"),
    dinhDang: dungGocNhinDinhDang(bo.fake.tinKemDinhDang.slice(truocDinhDang)),
    tokens: turn?.totalTokens ?? 0,
    giay: (Date.now() - batDau) / 1000,
    loiChay,
  };
}
