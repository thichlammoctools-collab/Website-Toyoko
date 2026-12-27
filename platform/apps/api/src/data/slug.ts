import { ApiError } from '../lib/errors';

export function slugify(s: string) {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 100);
}

export function parseSlug(raw: unknown, fallbackName: string, label: string) {
  const s = String(raw ?? '').trim().toLowerCase() || slugify(fallbackName);
  if (s.length < 2 || s.length > 100 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s)) throw new ApiError(422, 'bad_slug', `${label} chỉ gồm chữ thường, số và dấu gạch ngang (2–100 ký tự)`);
  return s;
}
