/**
 * Kiểu cho `heic-decode` (gói không kèm .d.ts). Chỉ khai phần đang dùng, đọc từ
 * `node_modules/heic-decode/lib.js`: `decode({buffer})` trả ảnh đầu tiên đã giải mã RGBA;
 * `decode.all({buffer})` trả từng ảnh với rộng/cao đọc được TRƯỚC khi giải mã điểm ảnh.
 */
declare module "heic-decode" {
  type AnhHeic = { width: number; height: number; data: Uint8ClampedArray };
  type AnhHeicChuaGiai = { width: number; height: number; decode: () => Promise<AnhHeic> };
  function decode(input: { buffer: Uint8Array }): Promise<AnhHeic>;
  namespace decode {
    function all(input: { buffer: Uint8Array }): Promise<AnhHeicChuaGiai[] & { dispose: () => void }>;
  }
  export default decode;
}
