import type { Child } from 'hono/jsx';
import type { RoleRow, StaffRow } from '../data/admin-staff';
import { DEFAULT_LEVEL, levelLabel, STAFF_LEVELS } from '../data/staff-level';
import type { Staff } from './auth';
import { NEEDS, PERMISSION_GROUPS } from './permissions';
import { finder } from '../lib/find-text';
import { PageHead, AdminLayout, Avatar, EmptyList, FindBox, FlashMsg, fmtTime, type Flash } from './views';

/** Pop up cần mở lại sau khi máy chủ từ chối: `new` là form tạo, còn lại là id đang sửa. */
export interface OpenForm { id: string; values: Record<string, unknown> }

/** Chọn cấp và người quản lý; admin.js khoá những người không ở cấp cao hơn cấp đang chọn. */
const LevelFields = ({ rows, self, level = self?.level ?? DEFAULT_LEVEL, manager = self?.manager_id ?? '' }: { rows: StaffRow[]; self?: StaffRow; level?: number; manager?: string }) => (
  <>
    <label>Cấp bậc<select name="level" data-level>{STAFF_LEVELS.map((l) => <option value={l.level} selected={l.level === level}>{l.level}. {l.label}</option>)}</select></label>
    <label>Quản lý trực tiếp<select name="managerId" data-manager>
      <option value="">Không có</option>
      {rows.filter((m) => m.id !== self?.id && m.level < STAFF_LEVELS.length && (m.is_active || m.id === self?.manager_id))
        .map((m) => <option value={m.id} data-level={m.level} selected={m.id === manager}>{m.name} ({levelLabel(m.level)}){m.is_active ? '' : ', đã khoá'}</option>)}
    </select></label>
  </>
);

const Dialog = ({ id, title, open, flash, wide, children }: { id: string; title: string; open: boolean; flash?: Flash; wide?: boolean; children?: Child }) => (
  <dialog id={id} class={wide ? 'ad-dialog pp-dialog wide' : 'ad-dialog pp-dialog'} aria-label={title} open={open}>
    <div class="ad-dialog-head"><h2>{title}</h2><button type="button" class="btn sm" data-dialog-close aria-label="Đóng">✕</button></div>
    {open && <FlashMsg f={flash} />}
    {children}
  </dialog>
);

/** Hai trang đi cùng nhau: ai làm gì (Nhân viên) và mỗi vai trò được làm gì (Vai trò). */
const PeopleTabs = ({ on }: { on: 'staff' | 'roles' }) => (
  <nav class="tabs" aria-label="Nhân viên và phân quyền">
    <a href="/quan-tri/nhan-vien" class={on === 'staff' ? 'on' : ''} aria-current={on === 'staff' ? 'page' : undefined}>Nhân viên</a>
    <a href="/quan-tri/phan-quyen" class={on === 'roles' ? 'on' : ''} aria-current={on === 'roles' ? 'page' : undefined}>Vai trò và quyền</a>
  </nav>
);

const TOTAL = PERMISSION_GROUPS.reduce((n, g) => n + g.items.length, 0);
const PermFields = ({ checked }: { checked: string[] }) => (
  <div class="perms">
    {PERMISSION_GROUPS.map((g) => (
      <fieldset class="perm"><legend>{g.title}</legend>
        {g.items.map((i) => <label class="radio"><input type="checkbox" name="perm" value={i.key} data-needs={NEEDS[i.key]} checked={checked.includes(i.key)} /> {i.label}</label>)}
      </fieldset>
    ))}
  </div>
);

export function RolesPage({ staff, roles, people, flash, open }: { staff: Staff; roles: RoleRow[]; people: StaffRow[]; flash?: Flash; open?: OpenForm }) {
  const csrf = <input type="hidden" name="_csrf" value={staff.csrf} />;
  const editable = roles.filter((r) => !r.is_owner);
  // Lỗi hiện trong pop up đang mở; vai trò không còn trên trang thì hiện đầu trang.
  const inDialog = !!open && (open.id === 'new' || editable.some((r) => r.id === open.id));
  const picked = (values: Record<string, unknown>) => ([] as unknown[]).concat(values.perm ?? []).map(String);
  const form = (id: string, action: string, r?: RoleRow) => {
    const typed = open?.id === id ? open.values : undefined;
    return (
      <form id={`vt-${id}`} method="post" action={action} class="rl-form" data-perms>{csrf}
        <div class="rl-two">
          <label>Tên vai trò *<input name="name" value={typed ? String(typed.name ?? '') : r?.name ?? ''} required /></label>
          <label>Sao chép quyền từ<select data-copy>
            <option value="">Không sao chép</option>
            {editable.filter((o) => o.id !== r?.id).map((o) => <option value={o.permissions.join(' ')}>{o.name}</option>)}
          </select></label>
        </div>
        <PermFields checked={typed ? picked(typed) : r?.permissions ?? []} />
      </form>
    );
  };
  return (
    <AdminLayout title="Phân quyền" staff={staff} nav="roles">
      <link rel="stylesheet" href="/assets/admin-staff.css?v=6" />
      <PageHead title="Vai trò và phân quyền" count={`${roles.length} vai trò`} sub="Đổi quyền của vai trò thì mọi người đang giữ vai trò đó đổi theo ngay.">
        <button type="button" class="btn primary" data-dialog="role-new">+ Tạo vai trò</button>
      </PageHead>
      <PeopleTabs on="roles" />
      {!inDialog && <FlashMsg f={flash} />}
      <Dialog id="role-new" title="Tạo vai trò" wide open={open?.id === 'new'} flash={flash}>
        {form('new', '/quan-tri/phan-quyen')}
        <div class="pp-foot"><span class="grow" /><button type="button" class="btn" data-dialog-close>Huỷ</button><button class="btn primary" form="vt-new">Tạo vai trò</button></div>
      </Dialog>
      <div class="rl-list">
        {roles.map((r) => {
          const who = people.filter((p) => p.role_id === r.id).map((p) => p.name);
          const count = r.is_owner ? TOTAL : r.permissions.length;
          const areas = r.is_owner ? ['Mọi quyền'] : PERMISSION_GROUPS.filter((g) => g.items.some((i) => r.permissions.includes(i.key))).map((g) => g.title);
          const base = `/quan-tri/phan-quyen/${r.id}`;
          return (
            <section class="ad-card rl-card">
              <h2>{r.name}</h2>
              <strong class="rl-count">{count}/{TOTAL} quyền</strong>
              <p class="rl-who">{who.length ? `Người dùng: ${who.join(', ')}` : 'Chưa có ai dùng'}</p>
              <p class="rl-areas">{areas.map((a) => <span class="st">{a}</span>)}</p>
              {r.is_owner ? <p class="hint">Luôn có mọi quyền, không sửa hay xoá được.</p> : (
                <>
                  <button type="button" class="btn rl-edit" data-dialog={`role-${r.id}`}>Sửa quyền</button>
                  <Dialog id={`role-${r.id}`} title="Sửa vai trò" wide open={open?.id === r.id} flash={flash}>
                    {form(r.id, base, r)}
                    {who.length > 0 && <p class="hint">Muốn xoá vai trò này, hãy chuyển {who.length} người đang dùng sang vai trò khác trước.</p>}
                    <div class="pp-foot">
                      {who.length === 0 && <form method="post" action={`${base}/xoa`} data-confirm={`Xoá vai trò "${r.name}"? Hành động này không hoàn tác được.`}>{csrf}<button class="btn danger">Xoá vai trò</button></form>}
                      <span class="grow" />
                      <button type="button" class="btn" data-dialog-close>Huỷ</button>
                      <button class="btn primary" form={`vt-${r.id}`}>Lưu vai trò</button>
                    </div>
                  </Dialog>
                </>
              )}
            </section>
          );
        })}
      </div>
    </AdminLayout>
  );
}

const STAFF_VIEWS: { key: string; label: string; has: (r: StaffRow) => boolean }[] = [
  { key: '', label: 'Tất cả', has: () => true },
  { key: 'dang-dung', label: 'Đang dùng', has: (r) => !!r.is_active },
  { key: 'chua-vao', label: 'Chưa đăng nhập', has: (r) => !!r.is_active && !r.last_login_at },
  { key: 'da-khoa', label: 'Đã khoá', has: (r) => !r.is_active },
];
export function StaffPage({ staff, rows, roles, flash, open, f = {} }: { staff: Staff; rows: StaffRow[]; roles: RoleRow[]; flash?: Flash; open?: OpenForm; f?: { q?: string; role?: string; state?: string } }) {
  const view = STAFF_VIEWS.find((v) => v.key === f.state) ?? STAFF_VIEWS[0]!;
  const role = roles.find((r) => r.id === f.role);
  const match = finder(f.q);
  const found = rows.filter((r) => match(r.name, r.email) && (!role || r.role_id === role.id));
  const shown = found.filter(view.has);
  const href = (key: string) => { const u = new URLSearchParams({ ...(key ? { loc: key } : {}), ...(role ? { 'vai-tro': role.id } : {}), ...(f.q ? { q: f.q } : {}) }).toString(); return `/quan-tri/nhan-vien${u ? '?' + u : ''}`; };
  const csrf = <input type="hidden" name="_csrf" value={staff.csrf} />;
  const activeOwnerCount = rows.filter((r) => r.is_owner && r.is_active).length;
  const isSoleOwner = (r: StaffRow) => !!r.is_owner && !!r.is_active && activeOwnerCount <= 1;
  const defaultRole = roles.find((ro) => !ro.is_owner && ro.id === 'role_sales')
    ?? roles.find((ro) => !ro.is_owner && ro.name === 'Nhân viên bán hàng');
  const names = new Map(rows.map((r) => [r.id, r.name]));
  const inDialog = !!open && (open.id === 'new' || rows.some((r) => r.id === open.id));
  const typed = open?.id === 'new' ? open.values : undefined;
  const val = (k: string) => String(typed?.[k] ?? '');
  const newRole = typed ? val('roleId') : defaultRole?.id;
  const card = (r: StaffRow) => {
    const soleOwner = isSoleOwner(r);
    const reports = rows.filter((x) => x.manager_id === r.id);
    const base = `/quan-tri/nhan-vien/${r.id}`;
    return (
      <li class={r.is_active ? 'sf-item' : 'sf-item locked'}>
        <Avatar name={r.name} avatar={r.avatar_key} />
        <div class="sf-who">
          <strong>{r.name}</strong>
          <span>{r.email}</span>
        </div>
        <span class="sf-tags"><span class="st">{r.role_name}</span>{soleOwner && <span class="st">Chủ duy nhất</span>}{!!r.totp_on_at && <span class="st st-completed">Hai lớp</span>}{!r.is_active && <span class="st st-cancelled">Đã khoá</span>}</span>
        <p class="sf-line">
          {r.manager_id && <>Quản lý trực tiếp: <b>{names.get(r.manager_id)}</b><br /></>}
          {reports.length > 0 && <>Cấp dưới: {reports.map((x) => x.name).join(', ')}<br /></>}
          {r.last_login_at ? `Đăng nhập gần nhất ${fmtTime(r.last_login_at)}` : 'Chưa đăng nhập'}
        </p>
        <button type="button" class="btn sf-btn" data-dialog={`staff-${r.id}`} aria-label={`Sửa ${r.name}`}>Sửa</button>
        <Dialog id={`staff-${r.id}`} title={`Sửa ${r.name}`} open={open?.id === r.id} flash={flash}>
          <form method="post" action={base} class="sf-form" data-levels>{csrf}
            <h3>Vị trí và quyền</h3>
            {!soleOwner && <label class="span">Vai trò<select name="roleId">{roles.map((ro) => <option value={ro.id} selected={ro.id === r.role_id} data-owner={ro.is_owner !== !!r.is_owner ? '1' : undefined}>{ro.name}</option>)}</select></label>}
            {!soleOwner && <label class="span sf-confirm">Mật khẩu của bạn, vì đang đổi quyền Chủ cửa hàng<input name="confirm" type="password" autocomplete="off" /></label>}
            <LevelFields rows={rows} self={r} />
            <div class="span end"><button class="btn primary">Lưu thay đổi</button></div>
          </form>
          <form method="post" action={`${base}/mat-khau`} class="sf-form">{csrf}
            <h3>Đặt lại mật khẩu</h3>
            <label class="span">Mật khẩu mới (tối thiểu 12 ký tự)<input name="password" type="password" minlength={12} autocomplete="new-password" required /></label>
            {!!r.is_owner && <label class="span">Mật khẩu hiện tại của bạn, vì đây là tài khoản Chủ cửa hàng<input name="confirm" type="password" autocomplete="off" required /></label>}
            <div class="span end"><button class="btn">Đặt lại mật khẩu</button></div>
          </form>
          {r.totp_on_at && r.id !== staff.id && (
            <form method="post" action={`${base}/tat-hai-lop`} class="sf-form">{csrf}
              <h3>Xác thực hai lớp đang bật</h3>
              <label class="span">Nhân viên mất điện thoại thì tắt giúp. Mật khẩu của bạn<input name="confirm" type="password" autocomplete="off" required /></label>
              <div class="span end"><button class="btn danger">Tắt xác thực hai lớp</button></div>
            </form>
          )}
          <p class="hint">Đổi vai trò, khoá hoặc đặt lại mật khẩu đều buộc nhân viên đăng nhập lại.</p>
          <div class="pp-foot">
            {!soleOwner && <form method="post" action={`${base}/${r.is_active ? 'khoa' : 'mo-khoa'}`} data-confirm={r.is_active ? `Khoá tài khoản ${r.name}?` : undefined}>{csrf}<button class={r.is_active ? 'btn danger' : 'btn'}>{r.is_active ? 'Khoá tài khoản' : 'Mở khoá'}</button></form>}
            <span class="grow" />
            <a class="btn" href={r.id === staff.id ? '/quan-tri/tai-khoan' : `${base}/anh`}>{r.avatar_key ? 'Đổi ảnh' : 'Thêm ảnh'}</a>
            <button type="button" class="btn" data-dialog-close>Đóng</button>
          </div>
        </Dialog>
      </li>
    );
  };
  return (
    <AdminLayout title="Nhân viên" staff={staff} nav="staff">
      <link rel="stylesheet" href="/assets/admin-staff.css?v=6" />
      <PageHead title="Nhân viên" count={`${rows.length} người`} sub="Tài khoản đăng nhập trang quản trị, xếp theo cấp bậc.">
        <button type="button" class="btn primary" data-dialog="staff-new">+ Thêm nhân viên</button>
      </PageHead>
      <PeopleTabs on="staff" />
      {!inDialog && <FlashMsg f={flash} />}
      <Dialog id="staff-new" title="Thêm nhân viên" open={open?.id === 'new'} flash={flash}>
        <form method="post" action="/quan-tri/nhan-vien" enctype="multipart/form-data" class="sf-form" data-levels data-new-staff>{csrf}
          <div class="span sf-photo">
            <span class="ad-ava" data-photo-preview aria-hidden="true">{val('name').trim().slice(0, 1).toUpperCase() || '?'}</span>
            <div>
              <span class="sf-photo-btns">
                <label class="btn sm sf-pick"><span data-photo-label>Chọn ảnh đại diện</span><input type="file" name="image" accept="image/png,image/jpeg,image/webp" /></label>
                <button type="button" class="btn sm danger" data-photo-clear hidden>Bỏ ảnh</button>
              </span>
              <span class="hint">Không bắt buộc. PNG, JPG hoặc WebP, tối đa 5 MB, cắt vuông ở giữa.</span>
            </div>
          </div>
          <label class="span">Họ tên<input name="name" value={val('name')} required /></label>
          <label class="span">Email đăng nhập<input name="email" type="email" value={val('email')} required /></label>
          <label class="span">Mật khẩu ban đầu (tối thiểu 12 ký tự)<input name="password" type="password" minlength={12} autocomplete="new-password" required /></label>
          <label class="span">Vai trò<select name="roleId" required>
            {!newRole && <option value="" selected>Chọn vai trò</option>}
            {roles.map((ro) => <option value={ro.id} selected={newRole === ro.id} data-owner={ro.is_owner ? '1' : undefined}>{ro.name}{ro.is_owner ? ' (mọi quyền)' : ''}</option>)}
          </select></label>
          <label class="span sf-confirm">Mật khẩu của bạn, để xác nhận trao quyền Chủ cửa hàng<input name="confirm" type="password" autocomplete="off" /></label>
          <LevelFields rows={rows} level={typed ? Number(val('level')) : undefined} manager={val('managerId')} />
          <p class="hint span">Mật khẩu do anh chị đặt và đưa trực tiếp cho nhân viên.</p>
          <div class="span end"><button type="button" class="btn" data-dialog-close>Huỷ</button><button class="btn primary">Tạo tài khoản</button></div>
        </form>
      </Dialog>
      <section class="ad-card toolbar">
        <form class="ad-search list-find" method="get" action="/quan-tri/nhan-vien">
          {view.key && <input type="hidden" name="loc" value={view.key} />}
          <select name="vai-tro" aria-label="Vai trò"><option value="">Mọi vai trò</option>{roles.map((r) => <option value={r.id} selected={r === role}>{r.name}</option>)}</select>
          <FindBox q={f.q} placeholder="Tên hoặc email nhân viên" />
        </form>
        <div class="tabs">{STAFF_VIEWS.map((v) => <a href={href(v.key)} class={v === view ? 'on' : ''} aria-current={v === view ? 'page' : undefined}>{v.label} <b>{found.filter(v.has).length}</b></a>)}</div>
      </section>
      {shown.length === 0 && <EmptyList title="Không có nhân viên phù hợp" text="Thử từ khác hoặc bỏ bộ lọc."><a class="btn" href="/quan-tri/nhan-vien">Xem tất cả</a></EmptyList>}
      {STAFF_LEVELS.map((l) => {
        const group = shown.filter((r) => r.level === l.level);
        return group.length > 0 && (
          <section class="ad-card sf-level">
            <h2><span class="sf-n">Cấp {l.level}</span>{l.label} <small>{group.length} người</small></h2>
            <ul>{group.map(card)}</ul>
          </section>
        );
      })}
      <p class="hint">Cấp bậc cho biết ai quản lý ai. Quyền xem và thao tác vẫn theo vai trò, đặt ở trang <a href="/quan-tri/phan-quyen">Phân quyền</a>.</p>
    </AdminLayout>
  );
}
