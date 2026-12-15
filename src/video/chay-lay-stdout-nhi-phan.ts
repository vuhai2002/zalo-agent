import { spawn } from "node:child_process";
import { taoBoGomByte } from "../shared/gom-byte-co-tran.js";

/**
 * Chạy một tiến trình và lấy stdout NHỊ PHÂN thẳng vào vùng nhớ cấp sẵn đúng
 * bằng trần (`gom-byte-co-tran.ts`).
 *
 * Vì sao không dùng `execFile` với `encoding: "buffer"`: nó gom từng mảnh rồi
 * `Buffer.concat` lúc tiến trình thoát, nên đúng lúc đó RAM giữ HAI bản video.
 * Đo: 100 MB stdout làm tiến trình cha tăng 204 MB. Video nằm trong RAM của
 * container 768 MB, nên đỉnh gấp đôi là thứ quyết định trần dung lượng video.
 *
 * Module chỉ chạy lệnh ĐÃ DỰNG sẵn (`dungLoiGoi` của `chay-yt-dlp.ts` - nơi giữ
 * các lớp siết bảo mật). Không ném: mọi nhánh hỏng trả lý do có kiểu.
 */

export type LenhDaDung = { file: string; doiSo: string[]; env: NodeJS.ProcessEnv };

export type KetQuaNhiPhan =
  | { ok: true; byte: Buffer }
  | { ok: false; lyDo: "het-gio"; stderr: string }
  | { ok: false; lyDo: "qua-tran"; stderr: string }
  | { ok: false; lyDo: "thoat"; ma: number | null; tinHieu: NodeJS.Signals | null; stderr: string }
  | { ok: false; lyDo: "khong-chay-duoc"; loi: NodeJS.ErrnoException; stderr: string };

/** Chỉ cần đoạn cuối stderr: dòng `ERROR:` của yt-dlp nằm ở cuối */
const TRAN_STDERR = 64 * 1024;

export function chayLayStdoutNhiPhan(
  lenh: LenhDaDung,
  tranMs: number,
  tranByte: number,
  spawnImpl: typeof spawn = spawn,
): Promise<KetQuaNhiPhan> {
  return new Promise((resolve) => {
    const gom = taoBoGomByte(tranByte);
    let stderr = "";
    let daXong = false;
    let lyDoGiet: "het-gio" | "qua-tran" | null = null;

    const con = spawnImpl(lenh.file, lenh.doiSo, { env: lenh.env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    const giet = (lyDo: "het-gio" | "qua-tran") => {
      if (lyDoGiet) return;
      lyDoGiet = lyDo;
      con.kill("SIGTERM");
    };
    const hen = setTimeout(() => giet("het-gio"), tranMs);
    const xong = (kq: KetQuaNhiPhan) => {
      if (daXong) return;
      daXong = true;
      clearTimeout(hen);
      resolve(kq);
    };

    con.stdout?.on("data", (manh: Buffer) => {
      if (lyDoGiet) return;
      if (!gom.them(manh)) giet("qua-tran");
    });
    con.stderr?.setEncoding("utf8");
    con.stderr?.on("data", (d: string) => {
      stderr = (stderr + d).slice(-TRAN_STDERR);
    });
    con.on("error", (loi: NodeJS.ErrnoException) => xong({ ok: false, lyDo: "khong-chay-duoc", loi, stderr }));
    con.on("close", (ma: number | null, tinHieu: NodeJS.Signals | null) => {
      if (lyDoGiet === "het-gio") return xong({ ok: false, lyDo: "het-gio", stderr });
      if (lyDoGiet === "qua-tran") return xong({ ok: false, lyDo: "qua-tran", stderr });
      if (ma !== 0) return xong({ ok: false, lyDo: "thoat", ma, tinHieu, stderr });
      xong({ ok: true, byte: gom.ket() });
    });
  });
}
