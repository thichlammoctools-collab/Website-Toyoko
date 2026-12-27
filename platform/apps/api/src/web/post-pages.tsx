import type { ProductCard } from '../data/catalog';
import type { PostCard, PostCategory, PostDetail } from '../data/posts';
import { postText } from '../lib/post-html';
import { fmtVnDate } from '../lib/vn-time';
import { LOGO_512 } from './brand';
import { Breadcrumbs, Grid, Pagination } from './components';
import { mediaUrl, SITE_NAME } from './format';
import { Icon } from './icons';
import { cleanText, truncateSeo } from './seo';
import { raw } from 'hono/html';

export const POSTS_TITLE = 'Tin tức';
export const postPath = (slug: string) => `/tin-tuc/${slug}`;
export const postCategoryPath = (slug: string) => `/tin-tuc/danh-muc/${slug}`;

/** Tóm tắt nhập tay, không có thì lấy phần đầu của bài. */
const summary = (p: Pick<PostCard, 'excerpt' | 'content_html'>, max: number) => p.excerpt || truncateSeo(postText(p.content_html).slice(0, 1000), max);
export const postTitle = (p: PostDetail) => cleanText(p.meta_title) || `${p.title} | ${SITE_NAME}`;
export const postDescription = (p: PostDetail) => truncateSeo(p.meta_description || summary(p, 160), 160);
export const postCrumbs = (p: PostDetail) => [
  { name: 'Trang chủ', href: '/' }, { name: POSTS_TITLE, href: '/tin-tuc' },
  ...(p.category_slug ? [{ name: p.category_name ?? '', href: postCategoryPath(p.category_slug) }] : []), { name: p.title },
];

/** Bài hẹn giờ được sửa trước lúc đăng: ngày sửa không được sớm hơn ngày đăng. */
export const postModified = (p: PostCard) => Math.max(p.updated_at, p.published_at ?? 0);

export function articleJsonLd(origin: string, p: PostDetail, publisher: string) {
  const firstImage = /<img src="([^"]+)"/.exec(p.content_html)?.[1];
  const image = p.cover_r2_key ? mediaUrl(p.cover_r2_key) : firstImage;
  const org = { '@type': 'Organization', name: publisher, url: origin, logo: { '@type': 'ImageObject', url: origin + LOGO_512 } };
  return {
    '@context': 'https://schema.org', '@type': 'Article', '@id': `${origin}${postPath(p.slug)}#article`,
    mainEntityOfPage: origin + postPath(p.slug), headline: p.title, description: postDescription(p),
    image: image ? [origin + image] : undefined, articleSection: p.category_name || undefined, inLanguage: 'vi',
    datePublished: p.published_at ? new Date(p.published_at).toISOString() : undefined, dateModified: new Date(postModified(p)).toISOString(),
    author: org, publisher: org,
  };
}

const PostMeta = ({ p }: { p: PostCard }) => <p class="post-meta">{p.category_name && <span>{p.category_name}</span>}{p.published_at && <time datetime={new Date(p.published_at).toISOString()}>{fmtVnDate(p.published_at)}</time>}</p>;

export const PostGrid = ({ posts, eager = 0, heading: H }: { posts: PostCard[]; eager?: number; heading: 'h2' | 'h3' }) => (
  <div class="posts">
    {posts.map((p, i) => (
      <article class="post-card">
        <span class={p.cover_r2_key ? 'post-pic' : 'post-pic none'}><img src={mediaUrl(p.cover_r2_key, LOGO_512)} alt={p.cover_r2_key ? p.cover_alt || p.title : ''} width="640" height="360" loading={i < eager ? 'eager' : 'lazy'} decoding="async" /></span>
        <div>
          <PostMeta p={p} />
          <H><a href={postPath(p.slug)}>{p.title}</a></H>
          <p class="post-sum">{summary(p, 150)}</p>
        </div>
      </article>
    ))}
  </div>
);

export function PostListPage({ posts, categories, current, page, pages }: { posts: PostCard[]; categories: PostCategory[]; current?: PostCategory; page: number; pages: number }) {
  const base = current ? postCategoryPath(current.slug) : '/tin-tuc';
  return (
    <div class="wrap sec list">
      <Breadcrumbs items={[{ name: 'Trang chủ', href: '/' }, ...(current ? [{ name: POSTS_TITLE, href: '/tin-tuc' }, { name: current.name }] : [{ name: POSTS_TITLE }])]} />
      <h1 class="page-title">{current?.name ?? POSTS_TITLE}</h1>
      <p class="page-lead">{current ? current.description : 'Kinh nghiệm chọn máy, cách dùng và bảo quản dụng cụ cầm tay, tin từ Toyoko Quang Phú.'}</p>
      {categories.length > 0 && (
        <nav class="sorts post-cats" aria-label="Danh mục bài">
          {current ? <a href="/tin-tuc">Tất cả</a> : <span aria-current="page">Tất cả</span>}
          {categories.map((c) => (c.slug === current?.slug ? <span aria-current="page">{c.name}</span> : <a href={postCategoryPath(c.slug)}>{c.name}</a>))}
        </nav>
      )}
      {posts.length ? <PostGrid posts={posts} eager={3} heading="h2" /> : <div class="empty"><p>Chưa có bài viết nào.</p><a class="btn btn-primary" href="/san-pham">Xem sản phẩm</a></div>}
      <Pagination page={page} pages={pages} base={(n) => (n > 1 ? `${base}?page=${n}` : base)} />
    </div>
  );
}

/** Facebook là liên kết thường. Nút Zalo mở bảng chia sẻ của điện thoại; máy tính thì chép link rồi mở Zalo (app.js). */
const Share = ({ url, title }: { url: string; title: string }) => (
  <div class="post-share" data-share-url={url} data-share-title={title}>
    <strong>Chia sẻ</strong>
    <button type="button" class="btn sh-zalo" data-share="zalo">Zalo</button>
    <a class="btn sh-fb" href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`} target="_blank" rel="noopener nofollow">Facebook</a>
    <button type="button" class="btn btn-ghost" data-share="copy">Chép link</button>
    <span class="post-shared" role="status" data-share-note></span>
  </div>
);

export function PostPage({ post, products, more, origin, preview }: { post: PostDetail; products: ProductCard[]; more: PostCard[]; origin: string; /** Lời nhắc khi xem trước trong quản trị. */ preview?: string }) {
  return (
    <div class="wrap sec post">
      {preview && <p class="post-preview" role="status">{preview}</p>}
      <Breadcrumbs items={postCrumbs(post)} />
      <article class="post-main">
        <header>
          <PostMeta p={post} />
          <h1>{post.title}</h1>
          {post.excerpt && <p class="post-lead">{post.excerpt}</p>}
        </header>
        {post.cover_r2_key && <img class="post-cover" src={mediaUrl(post.cover_r2_key)} alt={post.cover_alt || post.title} width="1200" height="675" fetchpriority="high" />}
        <div class="post-body">{raw(post.content_html)}</div>
        <Share url={origin + postPath(post.slug)} title={post.title} />
      </article>
      {products.length > 0 && <section class="post-rel"><h2>Sản phẩm liên quan</h2><Grid products={products} /></section>}
      {more.length > 0 && <section class="post-rel"><div class="sec-head"><h2>Tin khác</h2><a href="/tin-tuc">Xem tất cả<Icon name="arrow" size={16} /></a></div><PostGrid posts={more} heading="h3" /></section>}
    </div>
  );
}
