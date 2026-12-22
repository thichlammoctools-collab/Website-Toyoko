import { describe, expect, it } from 'vitest';
import { splitAddress } from '../src/lib/address';

describe('tách địa chỉ viết một dòng', () => {
  it.each([
    ['234 Bình Thới, Phường 10, Quận 11, TP. Hồ Chí Minh', 'hcm', 'Phường 10', '234 Bình Thới, Quận 11'],
    ['12 Xã Đàn, phường Kim Liên, Hà Nội, Việt Nam', 'ha-noi', 'phường Kim Liên', '12 Xã Đàn'],
    ['Ấp 3, Xã Bến Lức, Tỉnh Long An', 'tay-ninh', 'Xã Bến Lức', 'Ấp 3, Tỉnh Long An'],
    ['5 Nguyễn Huệ, P. Bến Nghé, Q.1, TPHCM', 'hcm', 'Phường Bến Nghé', '5 Nguyễn Huệ, Q.1'],
    ['8 Hùng Vương - Thị trấn Phú Mỹ - Bà Rịa - Vũng Tàu', 'hcm', 'Thị trấn Phú Mỹ', '8 Hùng Vương, Bà Rịa, Vũng Tàu'],
    ['20 Trần Phú, Phường 1, Thị xã Tân Uyên, Bình Dương', 'hcm', 'Phường 1', '20 Trần Phú, Thị xã Tân Uyên, Bình Dương'],
    ['3 Lê Duẩn, Phường Tân An, Đắk Lắk', 'dak-lak', 'Phường Tân An', '3 Lê Duẩn'],
  ])('%s', (text, provinceCode, ward, street) => expect(splitAddress(text)).toEqual({ provinceCode, ward, street }));
  it.each([
    ['12 đường Hà Nội', '', '', '12 đường Hà Nội'],
    ['Quang Phú', '', '', 'Quang Phú'],
    ['45 Lê Lợi, Quận 1, TP.HCM', 'hcm', '', '45 Lê Lợi, Quận 1'],
    ['Phường 5, Cần Thơ', 'can-tho', '', 'Phường 5'],
  ])('thiếu phần nào thì để trống phần đó: %s', (text, provinceCode, ward, street) => expect(splitAddress(text)).toEqual({ provinceCode, ward, street }));
});
