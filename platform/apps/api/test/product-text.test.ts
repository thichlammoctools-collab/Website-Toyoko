import { describe, expect, it } from 'vitest';
import { parseProductText } from '../src/web/product-text';

describe('parseProductText', () => {
  it('tách giới thiệu, thông số và các danh sách', () => {
    const t = parseProductText('Kéo cắt cành mạnh mẽ, đỡ tốn sức.\r\nThông số kỹ thuật\r\nCông suất: 350W\r\n- Pin: 2 pin 10 cells, 21V\r\nĐiểm nổi bật\r\nDùng pin: tiện lợi\r\nỨng dụng:\r\n- Dọn cành khô');
    expect(t.intro).toEqual(['Kéo cắt cành mạnh mẽ, đỡ tốn sức.']);
    expect(t.specs).toEqual([{ name: 'Công suất', value: '350W' }, { name: 'Pin', value: '2 pin 10 cells, 21V' }]);
    expect(t.lists).toEqual([{ title: 'Điểm nổi bật', items: ['Dùng pin: tiện lợi'] }, { title: 'Ứng dụng', items: ['Dọn cành khô'] }]);
  });

  it('lưu ý nằm trong phần giới thiệu, không thành thông số', () => {
    const t = parseProductText('Thông số sản phẩm:\n- Kích thước: 7 inch\nLưu ý: chưa kèm pin và sạc.');
    expect(t.specs).toEqual([{ name: 'Kích thước', value: '7 inch' }]);
    expect(t.intro).toEqual(['Lưu ý: chưa kèm pin và sạc.']);
  });

  it('bỏ tiêu đề trống và mảnh chữ sót từ dữ liệu cũ', () => {
    for (const s of [null, '', 'Thông số sản phẩm:', 'Thông số kĩ thuật:', 'Chế độ', 'Ứng dụng']) {
      expect(parseProductText(s)).toEqual({ intro: [], specs: [], lists: [] });
    }
  });
});
