// Khoá kết nối GHN và PayOS chủ cửa hàng nhập ở trang quản trị. Lưu dạng mã hoá trong bảng settings, không bao giờ gửi lại ra trình duyệt.
import type { Env } from '../env';
import { ApiError } from '../lib/errors';
import { checkGhn, ghnEnvConfig, type CheckResult, type GhnConfig } from '../lib/ghn';
import { checkPayos, payosEnvConfig, type PayosConfig } from '../lib/payos';
import { seal, secretReady, unseal, type Sealed } from '../lib/secret-box';
import { auditStmt, getShopSettings, putSetting } from './shop-config';

export type Provider = 'ghn' | 'payos';
/** Các ô chủ cửa hàng nhập. Khoá webhook GHN do hệ thống tự tạo nên không nằm ở đây. */
export const KEY_FIELDS: Record<Provider, { name: string; label: string }[]> = {
  ghn: [{ name: 'token', label: 'Token API' }, { name: 'shopId', label: 'Mã shop (ShopID)' }],
  payos: [{ name: 'clientId', label: 'Client ID' }, { name: 'apiKey', label: 'API Key' }, { name: 'checksumKey', label: 'Checksum Key' }],
};
export const PROVIDER_LABEL: Record<Provider, string> = { ghn: 'GHN', payos: 'PayOS' };

interface Check { at: number; ok: boolean; message: string }
interface StoredField extends Sealed { /** Vài ký tự cuối để chủ cửa hàng nhận ra khoá đang dùng. */ tail: string }
interface Stored { fields: Record<string, StoredField>; check: Check | null }

const rowKey = (p: Provider) => `secret.${p}`;
const label = (p: Provider, field: string) => `${rowKey(p)}.${field}`;

async function readRow(db: D1Database, p: Provider): Promise<Stored | null> {
  const r = await db.prepare('SELECT value FROM settings WHERE key = ?').bind(rowKey(p)).first<{ value: string }>();
  return r ? (JSON.parse(r.value) as Stored) : null;
}

/** Giải mã cả bộ khoá. Trả null nếu khoá chính đã đổi hoặc bản mã bị sửa: khi đó phải nhập lại. */
async function openRow(env: Env, p: Provider, row: Stored): Promise<Record<string, string> | null> {
  try {
    return Object.fromEntries(await Promise.all(Object.entries(row.fields).map(async ([k, s]) => [k, await unseal(env.SETTINGS_KEY, label(p, k), s)] as const)));
  } catch {
    console.error('integration keys unreadable', p);
    return null;
  }
}

const ghnOf = (v: Record<string, string> | null): GhnConfig | null => (v?.token && v.shopId && v.webhookKey ? { token: v.token, shopId: v.shopId, webhookKey: v.webhookKey } : null);
const payosOf = (v: Record<string, string> | null): PayosConfig | null => (v?.clientId && v.apiKey && v.checksumKey ? { clientId: v.clientId, apiKey: v.apiKey, checksumKey: v.checksumKey } : null);

/** Khoá đang dùng: ưu tiên bộ nhập ở trang quản trị, chưa nhập thì dùng Worker secrets. Không trộn hai nguồn. */
export async function loadGhn(env: Env): Promise<GhnConfig | null> {
  const row = await readRow(env.DB, 'ghn');
  return row ? ghnOf(await openRow(env, 'ghn', row)) : ghnEnvConfig(env);
}
export async function loadPayos(env: Env): Promise<PayosConfig | null> {
  const row = await readRow(env.DB, 'payos');
  return row ? payosOf(await openRow(env, 'payos', row)) : payosEnvConfig(env);
}

/** Dùng khi tạo việc mới: phải có khoá và chủ cửa hàng đang bật. Webhook thì không xét nút bật, để đơn cũ vẫn được cập nhật. */
export const activeGhn = async (env: Env) => ((await getShopSettings(env.DB)).shipping.ghn ? loadGhn(env) : null);
export const activePayos = async (env: Env) => ((await getShopSettings(env.DB)).payment.payos ? loadPayos(env) : null);

export interface ProviderStatus {
  /** none: chưa có khoá; unreadable: có nhưng không giải mã được; unchecked: chưa kiểm tra; failed: hãng từ chối; ok: dùng được. */
  state: 'none' | 'unreadable' | 'unchecked' | 'failed' | 'ok';
  fields: { name: string; label: string; saved: boolean; tail: string }[];
  check: Check | null;
  /** Khoá đang lấy từ Worker secrets, không sửa được ở trang quản trị. */
  fromEnv: boolean;
  canSave: boolean;
  webhookUrl: string | null;
}

export async function providerStatus(env: Env, p: Provider, origin: string): Promise<ProviderStatus> {
  const row = await readRow(env.DB, p);
  const cfg = row ? await openRow(env, p, row) : null;
  const envCfg = row ? null : p === 'ghn' ? ghnEnvConfig(env) : payosEnvConfig(env);
  const hookKey = cfg?.webhookKey ?? (envCfg && 'webhookKey' in envCfg ? envCfg.webhookKey : null);
  return {
    state: row ? (!cfg ? 'unreadable' : !row.check ? 'unchecked' : row.check.ok ? 'ok' : 'failed') : envCfg ? 'ok' : 'none',
    fields: KEY_FIELDS[p].map((f) => ({ ...f, saved: !!cfg?.[f.name], tail: cfg ? row!.fields[f.name]?.tail ?? '' : '' })),
    check: row?.check ?? null, fromEnv: !!envCfg, canSave: secretReady(env.SETTINGS_KEY),
    webhookUrl: p === 'payos' ? `${origin}/api/v1/webhooks/payos` : hookKey ? `${origin}/api/v1/webhooks/ghn?key=${encodeURIComponent(hookKey)}` : null,
  };
}

const tailOf = (v: string) => (v.length >= 12 ? v.slice(-4) : v.length >= 5 ? v.slice(-2) : '');
const randomKey = () => [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, '0')).join('');

/** Lưu khoá mới. Ô để trống nghĩa là giữ khoá cũ. Nhật ký chỉ ghi tên ô đã đổi, không ghi giá trị. */
export async function saveKeys(env: Env, actor: string, p: Provider, form: Record<string, unknown>, now = Date.now()): Promise<void> {
  if (!secretReady(env.SETTINGS_KEY)) throw new ApiError(503, 'settings_key_missing', 'Máy chủ chưa có khoá mã hoá nên chưa lưu được khoá kết nối');
  const row = await readRow(env.DB, p);
  const old = row ? await openRow(env, p, row) : null;
  const next: Record<string, string> = { ...(old ?? {}) }; const changed: string[] = [];
  for (const f of KEY_FIELDS[p]) {
    const v = typeof form[f.name] === 'string' ? (form[f.name] as string).trim() : '';
    if (!v) { if (!next[f.name]) throw new ApiError(422, 'key_missing', `Nhập ${f.label}`); continue; }
    const ok = f.name === 'shopId' ? /^\d{1,12}$/.test(v) : /^[\x21-\x7e]{8,300}$/.test(v);
    if (!ok) throw new ApiError(422, 'key_invalid', f.name === 'shopId' ? 'Mã shop chỉ gồm chữ số' : `${f.label} không hợp lệ. Hãy chép lại đủ, không có khoảng trắng`);
    if (next[f.name] !== v) { next[f.name] = v; changed.push(f.label); }
  }
  if (!changed.length) throw new ApiError(422, 'no_change', 'Chưa nhập khoá mới nào');
  if (p === 'ghn') next.webhookKey ??= randomKey();
  const fields = Object.fromEntries(await Promise.all(Object.entries(next).map(async ([k, v]) => [k, { ...(await seal(env.SETTINGS_KEY, label(p, k), v)), tail: k === 'webhookKey' ? '' : tailOf(v) }] as const)));
  await env.DB.batch([
    putSetting(env.DB, rowKey(p), { fields, check: null } satisfies Stored, now),
    auditStmt(env.DB, actor, 'settings.keys', rowKey(p), null, { provider: PROVIDER_LABEL[p], changed_keys: changed }, now),
  ]);
}

/** Gọi thử hãng bằng khoá đang lưu và ghi lại kết quả. Mất mạng thì giữ kết quả cũ, vì chưa biết khoá đúng hay sai. */
export async function checkKeys(env: Env, p: Provider, origin: string, now = Date.now()): Promise<CheckResult> {
  const before = await env.DB.prepare('SELECT value FROM settings WHERE key = ?').bind(rowKey(p)).first<{ value: string }>();
  let r: CheckResult;
  if (p === 'ghn') { const cfg = await loadGhn(env); if (!cfg) throw new ApiError(422, 'not_connected', 'Hãy nhập và lưu khoá GHN trước'); r = await checkGhn(cfg); }
  else { const cfg = await loadPayos(env); if (!cfg) throw new ApiError(422, 'not_connected', 'Hãy nhập và lưu khoá PayOS trước'); r = await checkPayos(cfg, `${origin}/api/v1/webhooks/payos`); }
  if (before && !r.unreachable) {
    const value = JSON.stringify({ ...(JSON.parse(before.value) as Stored), check: { at: now, ok: r.ok, message: r.message } } satisfies Stored);
    // Khoá vừa bị đổi trong lúc chờ hãng trả lời thì kết quả này không còn đúng, bỏ qua
    await env.DB.prepare('UPDATE settings SET value = ?, updated_at = ? WHERE key = ? AND value = ?').bind(value, now, rowKey(p), before.value).run();
  }
  return r;
}

/** Xoá khoá. Chặn khi đang bật, để khách và nhân viên không gặp một lựa chọn không dùng được. */
export async function deleteKeys(env: Env, actor: string, p: Provider, now = Date.now()): Promise<void> {
  const s = await getShopSettings(env.DB);
  if (p === 'ghn' ? s.shipping.ghn : s.payment.payos) throw new ApiError(409, 'in_use', `Hãy tắt ${PROVIDER_LABEL[p]} và lưu thay đổi trước khi xoá khoá`);
  const r = await env.DB.prepare('DELETE FROM settings WHERE key = ?').bind(rowKey(p)).run();
  if (r.meta.changes) await auditStmt(env.DB, actor, 'settings.keys_delete', rowKey(p), { provider: PROVIDER_LABEL[p] }, null, now).run();
}
