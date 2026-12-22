import { QRCodeDecoderErrorCorrectionLevel as Level, QRCodeEncoder } from '@zxing/library';

/** Lề trắng quanh mã, tính bằng ô; chuẩn QR yêu cầu 4 ô để máy quét nhận ra mã. */
const QUIET = 4;

/** Đổi nội dung thành hình vẽ QR dạng vector để in nét ở mọi khổ giấy: cạnh khung và nét vẽ các ô đen. */
export function qrPath(text: string): { size: number; d: string } {
  const m = QRCodeEncoder.encode(text, Level.M).getMatrix();
  const n = m.getWidth();
  let d = '';
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (m.get(x, y) !== 1) continue;
      const start = x;
      while (x + 1 < n && m.get(x + 1, y) === 1) x++;
      d += `M${start + QUIET} ${y + QUIET}h${x - start + 1}v1H${start + QUIET}z`;
    }
  }
  return { size: n + QUIET * 2, d };
}
