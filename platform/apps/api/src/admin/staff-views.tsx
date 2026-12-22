import type { RoleRow, StaffRow } from '../data/admin-staff';
import { DEFAULT_LEVEL, levelLabel, STAFF_LEVELS } from '../data/staff-level';
import type { Staff } from './auth';
import { NEEDS, PERMISSION_GROUPS } from './permissions';
import { PageHead, AdminLayout, Avatar, FlashMsg, fmtTime, type Flash } from './views';

/** Chọn cấp và người quản lý; admin.js khoá những người không ở cấp cao hơn cấp đang chọn. */
const LevelFields = ({ rows, self }: { rows: StaffRow[]; self?: StaffRow }) => (
  <>
    <label>Cấp bậc<select name="level" data-level>{STAFF_LEVELS.map((l) => <option value={l.level} selected={l.level === (self?.level ?? DEFAULT_LEVEL)}>{l.level}. {l.label}</option>)}</select></label>
    <label>Quản lý trực tiếp<select name="managerId" data-manager>
      <option value="">Không có</option>
      {rows.filter((m) => m.id !== self?.id && m.level < STAFF_LEVELS.length && (m.is_active || m.id === self?.manager_id))
        .map((m) => <option value={m.id} data-level={m.level} selected={m.id === self?.manager_id}>{m.name} ({levelLabel(m.level)}){m.is_active ? '' : ', đã khoá'}</option>)}
    </select></label>
  </>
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

export function RolesPage({ staff, roles, people, flash }: { staff: Staff; roles: RoleRow[]; people: StaffRow[]; flash?: Flash }) {
  const csrf = <input type="hidden" name="_csrf" value={staff.csrf} />;
  const editable = roles.filter((r) => !r.is_owner);
  return (
    <AdminLayout title="Phân quyền" staff={staff} nav="roles">
      <link rel="stylesheet" href="/assets/admin-staff.css?v=3" />
      <PageHead title="Vai trò và phân quyền" count={`${roles.length} vai trò`} sub="Mỗi nhân viên có một vai trò. Đổi quyền của vai trò thì mọi người đang giữ vai trò đó đổi theo ngay." />
      <PeopleTabs on="roles" />
      <FlashMsg f={flash} />
      <details class="ad-card fold" open={!!flash?.err}>
        <summary><h2>Tạo vai trò mới</h2></summary>
        <form method="post" action="/quan-tri/phan-quyen" class="rl-form" data-perms>{csrf}
          <label>Tên vai trò<input name="name" required /></label>
          <label class="rl-copy">Sao chép quyền từ<select data-copy>
            <option value="">Không sao chép</option>
            {editable.map((r) => <option value={r.permissions.join(' ')}>{r.name}</option>)}
          </select></label>
          <PermFields checked={[]} />
          <div class="right"><button class="btn primary">Tạo vai trò</button></div>
        </form>
      </details>
      <div class="rl-list">
      {roles.map((r) => {
        const who = people.filter((p) => p.role_id === r.id).map((p) => p.name);
        const count = r.is_owner ? TOTAL : r.permissions.length;
        const head = (
          <div class="rl-head">
            <h2>{r.name}</h2>
            <span>{count}/{TOTAL} quyền · {who.length ? who.join(', ') : 'chưa có ai'}</span>
          </div>
        );
        if (r.is_owner) return <section class="ad-card rl-owner">{head}<p class="hint">Luôn có mọi quyền, không sửa hay xoá được.</p></section>;
        const base = `/quan-tri/phan-quyen/${r.id}`;
        return (
          <details class="ad-card fold rl-role">
            <summary>{head}</summary>
            <form id={`luu-${r.id}`} method="post" action={base} class="rl-form" data-perms>{csrf}
              <label>Tên vai trò<input name="name" value={r.name} required /></label>
              <PermFields checked={r.permissions} />
            </form>
            {who.length > 0 && <p class="hint">Muốn xoá vai trò này, hãy chuyển {who.length} người đang dùng sang vai trò khác trước.</p>}
            <div class="right">
              {who.length === 0 && <form method="post" action={`${base}/xoa`} class="inline" data-confirm={`Xoá vai trò "${r.name}"? Hành động này không hoàn tác được.`}>{csrf}<button class="btn danger">Xoá vai trò</button></form>}
              <button class="btn primary" form={`luu-${r.id}`}>Lưu vai trò</button>
            </div>
          </details>
        );
      })}
      </div>
    </AdminLayout>
  );
}

export function StaffPage({ staff, rows, roles, flash }: { staff: Staff; rows: StaffRow[]; roles: RoleRow[]; flash?: Flash }) {
  const csrf = <input type="hidden" name="_csrf" value={staff.csrf} />;
  const activeOwnerCount = rows.filter((r) => r.is_owner && r.is_active).length;
  const isSoleOwner = (r: StaffRow) => !!r.is_owner && !!r.is_active && activeOwnerCount <= 1;
  const defaultRole = roles.find((ro) => !ro.is_owner && ro.id === 'role_sales')
    ?? roles.find((ro) => !ro.is_owner && ro.name === 'Nhân viên bán hàng');
  const names = new Map(rows.map((r) => [r.id, r.name]));
  const card = (r: StaffRow) => {
    const soleOwner = isSoleOwner(r);
    const reports = rows.filter((x) => x.manager_id === r.id);
    const base = `/quan-tri/nhan-vien/${r.id}`;
    return (
      <li class={r.is_active ? 'sf-item' : 'sf-item locked'}>
        <div class="sf-head">
          <Avatar name={r.name} avatar={r.avatar_key} />
          <div class="sf-who">
            <strong>{r.name}</strong>
            <span>{r.email}</span>
            <span class="sf-tags"><span class="st">{r.role_name}</span>{soleOwner && <span class="st">Chủ duy nhất</span>}{!r.is_active && <span class="st st-cancelled">Đã khoá</span>}</span>
          </div>
        </div>
        <p class="sf-line">
          {r.manager_id && <>Quản lý trực tiếp: <b>{names.get(r.manager_id)}</b><br /></>}
          {reports.length > 0 && <>Cấp dưới: {reports.map((x) => x.name).join(', ')}<br /></>}
          {r.last_login_at ? `Đăng nhập gần nhất ${fmtTime(r.last_login_at)}` : 'Chưa đăng nhập'}
        </p>
        <details class="sf-edit">
          <summary>Sửa</summary>
          <form method="post" action={`${base}/cap-bac`} class="sf-form" data-levels>{csrf}<LevelFields rows={rows} self={r} /><button class="btn">Lưu cấp bậc</button></form>
          {!soleOwner && (
            <form method="post" action={`${base}/vai-tro`} class="sf-form">{csrf}
              <label>Vai trò (quyền thao tác)<select name="roleId">{roles.map((ro) => <option value={ro.id} selected={ro.id === r.role_id}>{ro.name}</option>)}</select></label>
              <button class="btn">Lưu vai trò</button>
            </form>
          )}
          <form method="post" action={`${base}/mat-khau`} class="sf-form">{csrf}
            <label>Mật khẩu mới (tối thiểu 12 ký tự)<input name="password" type="password" minlength={12} autocomplete="new-password" required /></label>
            <button class="btn">Đặt lại</button>
          </form>
          <div class="right">
            <a class="btn" href={r.id === staff.id ? '/quan-tri/tai-khoan' : `${base}/anh`}>{r.avatar_key ? 'Đổi ảnh' : 'Thêm ảnh'}</a>
            {!soleOwner && <form method="post" action={`${base}/${r.is_active ? 'khoa' : 'mo-khoa'}`} class="inline" data-confirm={r.is_active ? `Khoá tài khoản ${r.name}?` : undefined}>{csrf}<button class={r.is_active ? 'btn danger' : 'btn'}>{r.is_active ? 'Khoá tài khoản' : 'Mở khoá'}</button></form>}
          </div>
        </details>
      </li>
    );
  };
  return (
    <AdminLayout title="Nhân viên" staff={staff} nav="staff">
      <link rel="stylesheet" href="/assets/admin-staff.css?v=3" />
      <PageHead title="Nhân viên" count={`${rows.length} người`} sub="Tài khoản đăng nhập trang quản trị, xếp theo cấp bậc." />
      <PeopleTabs on="staff" />
      <FlashMsg f={flash} />
      {STAFF_LEVELS.map((l) => {
        const group = rows.filter((r) => r.level === l.level);
        return group.length > 0 && (
          <section class="ad-card sf-level">
            <h2><span class="sf-n">Cấp {l.level}</span>{l.label} <small>{group.length} người</small></h2>
            <ul>{group.map(card)}</ul>
          </section>
        );
      })}
      <p class="hint">Cấp bậc cho biết ai quản lý ai. Quyền xem và thao tác vẫn theo vai trò, đặt ở trang <a href="/quan-tri/phan-quyen">Phân quyền</a>.</p>
      <details class="ad-card fold" open={!!flash?.err}>
        <summary><h2>Thêm nhân viên</h2></summary>
        <form method="post" action="/quan-tri/nhan-vien" class="stack sf-new" data-levels>{csrf}
          <label>Họ tên<input name="name" required /></label>
          <label>Email đăng nhập<input name="email" type="email" required /></label>
          <label>Mật khẩu ban đầu (tối thiểu 12 ký tự)<input name="password" type="password" minlength={12} autocomplete="new-password" required /></label>
          <label>Vai trò (quyền thao tác)<select name="roleId" required>
            {!defaultRole && <option value="" selected>Chọn vai trò</option>}
            {roles.map((ro) => <option value={ro.id} selected={defaultRole?.id === ro.id}>{ro.name}{ro.is_owner ? ' (mọi quyền)' : ''}</option>)}
          </select></label>
          <LevelFields rows={rows} />
          <div class="right"><button class="btn primary">Tạo tài khoản</button></div>
        </form>
        <p class="hint">Mật khẩu do anh chị đặt và đưa trực tiếp cho nhân viên. Đổi vai trò, khoá hoặc đặt lại mật khẩu đều buộc nhân viên đăng nhập lại.</p>
      </details>
    </AdminLayout>
  );
}
