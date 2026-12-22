import { describe, expect, it } from 'vitest';
import { ZaloButton } from '../src/admin/zalo';

describe('nút Zalo', () => {
  it('đổi số về dạng 0xxxxxxxxx và ẩn khi không có số di động', () => {
    expect(String(ZaloButton({ phone: '+84 901.234.567', name: 'A' }))).toContain('href="https://zalo.me/0901234567"');
    for (const phone of [null, '', '02838123456', 'abc']) expect(ZaloButton({ phone, name: 'A' })).toBeNull();
  });
});
