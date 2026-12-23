/** Các hàm nhỏ đọc yêu cầu, dùng chung cho mọi trang quản trị. */
import type { Context } from 'hono';
import type { AppEnv } from '../env';
import type { Flash } from './views';
import { siteOrigin } from '../lib/site-origin';

export const flashOf = (c: Context<AppEnv>): Flash | undefined => (c.req.query('ok') ? { ok: c.req.query('ok')! } : c.req.query('err') ? { err: c.req.query('err')! } : undefined);
export const media = (c: Context<AppEnv>) => ({ bucket: c.env.MEDIA, images: c.env.IMAGES });

/** Quyền chỉ chủ cửa hàng có. */
export const OWNER = '*';
export const str = (v: unknown) => (typeof v === 'string' ? v : '');
export const strs = (v: unknown) => (Array.isArray(v) ? v.map(str) : v ? [str(v)] : []);

export const pageNo = (c: Context<AppEnv>) => Math.max(1, Math.min(1000, Number(c.req.query('page')) || 1));
export const qOf = (c: Context<AppEnv>) => (c.req.query('q') ?? '').trim().slice(0, 60) || undefined;
export const siteOriginOf = (c: Context<AppEnv>) => siteOrigin(c.req.url, c.env);
