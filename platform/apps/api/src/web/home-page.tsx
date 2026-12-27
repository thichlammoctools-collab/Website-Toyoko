import { emojiIcon, Icon, type IconName } from './icons';
import type { Category, CategoryCover, ProductCard, SiteConfig } from '../data/catalog';
import { legacyImage, mediaUrl } from './format';
import { Grid } from './components';
import type { PostCard } from '../data/posts';
import { PostGrid } from './post-pages';
import { raw } from 'hono/html';

const COMMITMENTS: { icon: IconName; title: string; note: string }[] = [
  { icon: 'shield', title: 'Hàng Toyoko chính hãng', note: 'Nhập khẩu trực tiếp' },
  { icon: 'truck', title: 'Giao hàng toàn quốc', note: 'TP.HCM giao trong ngày' },
  { icon: 'box', title: 'Bảo hành 6 tháng', note: 'Hỗ trợ kỹ thuật qua Zalo và điện thoại' },
  { icon: 'phone', title: 'Hơn 400 đại lý', note: 'Có mặt trên toàn quốc' },
];
const FIGURES = [['10+', 'năm kinh nghiệm'], ['400+', 'đại lý toàn quốc'], ['50+', 'dòng sản phẩm'], ['6 tháng', 'bảo hành']];

export function HomePage({ site, categories, covers, newest, rows, posts, total }: { site: SiteConfig; categories: Category[]; covers: Record<string, CategoryCover>; newest: ProductCard[]; rows: { category: Category; products: ProductCard[] }[]; posts: PostCard[]; total: number }) {
  const h = site.hero ?? {};
  const about = site.about;
  const cats = categories.filter((c) => (c.product_count ?? 0) > 0);
  // Số cột trên máy tính sao cho hàng cuối (kể cả ô "Tất cả sản phẩm") ít bị trống nhất.
  const gap = (cols: number) => (cols - ((cats.length + 1) % cols)) % cols;
  const catCols = [7, 8, 6].reduce((best, n) => (gap(n) < gap(best) ? n : best));
  // Điện thoại 3 cột, máy tính bảng 4 cột: ô "Tất cả sản phẩm" lấp hết phần còn lại của hàng cuối.
  const fill = (cols: number) => cols - (cats.length % cols);
  const why = site.why?.cards ?? [
    { icon: '🏆', title: 'Chính hãng 100%', description: 'Nhập khẩu và phân phối trực tiếp thương hiệu Toyoko.' },
    { icon: '🚚', title: 'Giao hàng toàn quốc', description: 'Hơn 400 đại lý, giao nhanh, theo dõi đơn trực tuyến.' },
    { icon: '🔧', title: 'Bảo hành điện tử', description: 'Kích hoạt và tra cứu bảo hành bằng số điện thoại.' },
    { icon: '💰', title: 'Giá tốt cho thợ', description: 'Giá niêm yết rõ ràng, ưu đãi cho đại lý.' },
  ];
  return (
    <>
      <section class="hero">
        <div class="wrap hero-row">
          <div class="hero-text">
            {h.badge && <span class="hero-tag">{h.badge}</span>}
            <h1><span class="sr">{h.titlePrefix || 'TOYOKO'} </span>{h.titleRest || <>Máy cầm tay<br />chính hãng <br class="d-only" />cho thợ Việt</>}</h1>
            {h.description && <p>{h.description}</p>}
            <div class="hero-cta">
              <a href="/san-pham" class="btn btn-primary">Xem sản phẩm<Icon name="arrow" /></a>
              <a href="/bao-hanh/kich-hoat" class="btn btn-line">Kích hoạt bảo hành</a>
            </div>
          </div>
          {h.image && <img class="hero-img" src={legacyImage(h.image)} alt={h.imageAlt || 'Máy cầm tay Toyoko'} width="728" height="453" fetchpriority="high" />}
        </div>
      </section>

      {/* Máy tính: cam kết nằm trên danh mục. Điện thoại: danh mục lên trước (đảo thứ tự bằng CSS). */}
      <div class="home-top">
        <section class="commit" aria-label="Cam kết mua hàng">
          <div class="wrap commit-row">
            {COMMITMENTS.map((x) => <div class="commit-item"><span class="ico-box"><Icon name={x.icon} /></span><div><strong>{x.title}</strong><small>{x.note}</small></div></div>)}
          </div>
        </section>
        <section class="wrap sec sec-cats">
          <div class="sec-head"><h2 class="sec-title">Danh mục sản phẩm</h2><span class="sec-count">{total} sản phẩm</span></div>
          <div class="cat-grid" style={`--cols:${catCols};--fill3:${fill(3)};--fill4:${fill(4)}`}>
            {cats.map((c) => (
              <a href={`/danh-muc/${c.slug}`} class="cat-tile">
                <img src={mediaUrl(c.image_key || covers[c.id]?.r2_key)} alt={c.image_key ? c.name : covers[c.id]?.name ?? c.name} loading="lazy" decoding="async" width="91" height="72" />
                <span>{c.name}</span><small>{c.product_count} sản phẩm</small>
              </a>
            ))}
            <a href="/san-pham" class="cat-tile cat-all"><Icon name="grid" /><span>Tất cả sản phẩm</span><small>Xem danh mục <Icon name="arrow" size={12} /></small></a>
          </div>
        </section>
      </div>

      {/* pwa.js chèn lời mời cài ứng dụng vào đây, không che nội dung */}
      <div class="wrap" data-pwa-slot hidden></div>

      <section class="wrap sec sec-new">
        <div class="sec-head"><h2 class="sec-title">Sản phẩm mới</h2><a href="/san-pham" class="sec-more">Xem tất cả<Icon name="arrow" size={14} /></a></div>
        <Grid products={newest} />
      </section>

      {rows.map(({ category, products }) => (
        <section class="wrap sec home-row">
          <div class="sec-head"><h2 class="sec-title">{category.name}</h2><a href={`/danh-muc/${category.slug}`} class="sec-more">Xem tất cả {category.product_count} sản phẩm<Icon name="arrow" size={14} /></a></div>
          <Grid products={products} />
        </section>
      ))}

      {posts.length > 0 && (
        <section class="wrap sec sec-news">
          <div class="sec-head"><h2 class="sec-title">Tin tức</h2><a href="/tin-tuc" class="sec-more">Xem tất cả<Icon name="arrow" size={14} /></a></div>
          <PostGrid posts={posts} heading="h3" />
        </section>
      )}

      <section class="wrap sec panels">
        <div class="panel panel-dealer">
          <div class="panel-tag"><Icon name="store" />Hợp tác</div>
          <h2>Trở thành đại lý Toyoko</h2>
          <p>Chính sách đại lý hấp dẫn, hỗ trợ trưng bày và marketing.</p>
          <div class="panel-cta"><a href="/dai-ly" class="btn">Đăng ký đại lý</a></div>
        </div>
        <div class="panel">
          <div class="panel-tag"><Icon name="shield" size={18} />Hậu mãi</div>
          <h2>Bảo hành điện tử</h2>
          <p>Kích hoạt và tra cứu bảo hành bằng số điện thoại.</p>
          <div class="panel-cta"><a href="/bao-hanh/kich-hoat" class="btn">Kích hoạt bảo hành</a><a href="/bao-hanh" class="btn btn-line">Tra cứu bảo hành</a></div>
        </div>
      </section>

      {about?.title && (
        <section class="about">
          <div class="wrap">
            <div class="about-row">
              {/* Ảnh kho hiện tại là áp phích vuông có sẵn chữ: chỉ lấy phần ảnh chụp như thiết kế. Ảnh khác thì cắt giữa. */}
              {about.image && <div class={about.image.includes('kho-toyoko-quang-phu-pro') ? 'about-img about-kho' : 'about-img'}><img src={legacyImage(about.image)} alt={about.imageAlt || about.title} loading="lazy" decoding="async" width="508" height="318" /></div>}
              <div>
                <div class="about-tag">Về Toyoko Quang Phú</div>
                {/* Nhãn phía trên đã có tên thương hiệu nên bỏ phần "Toyoko –" ở đầu tiêu đề */}
                <h2>{about.title.replace(/^toyoko\s*[–-]\s*/i, '')}</h2>
                {/* Nội dung do admin nhập, cho phép HTML cơ bản như phần chân trang */}
                {about.description1 && <p>{raw(about.description1)}</p>}
                {about.description2 && <p>{raw(about.description2)}</p>}
                <a href="/lien-he" class="about-more">Liên hệ Quang Phú<Icon name="arrow" size={14} /></a>
              </div>
            </div>
            <div class="figures">{FIGURES.map(([n, label]) => <div><strong>{n}</strong><span>{label}</span></div>)}</div>
          </div>
        </section>
      )}

      <section class="why">
        <div class="wrap">
          <h2 class="sec-title">{site.why?.title || 'Vì sao chọn Toyoko Quang Phú'}</h2>
          <div class="why-grid">
            {why.slice(0, 6).map((w) => {
              const icon = emojiIcon(w.icon);
              return <div class="why-card"><span class="ico-box">{icon ? <Icon name={icon} size={20} /> : w.icon}</span><div><h3>{w.title}</h3><p>{w.description}</p></div></div>;
            })}
          </div>
        </div>
      </section>
    </>
  );
}
