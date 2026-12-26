import { MAX_VIDEOS, type ProductVideo, VIDEO_SOURCES, type VideoSource } from '../data/product-videos';
import { providerName, VideoCover } from '../web/video';

const SourceSelect = ({ value }: { value?: VideoSource }) => (
  <label>Nguồn<select name="source">{Object.entries(VIDEO_SOURCES).map(([k, label]) => <option value={k} selected={k === value}>{label}</option>)}</select></label>
);

/** Video YouTube, TikTok trong trang sửa sản phẩm. Lưu ngay từng thao tác, không chờ nút Lưu thay đổi. */
export function VideoCard({ base, csrf, videos }: { base: string; csrf: string; videos: ProductVideo[] }) {
  const Csrf = () => <input type="hidden" name="_csrf" value={csrf} />;
  return (
    <section class="ad-card" id="video">
      <h2>Video sản phẩm <small>{videos.length}/{MAX_VIDEOS}</small></h2>
      {videos.length > 0 && (
        <ul class="vids">
          {videos.map((v, i) => (
            <li>
              <a class={v.is_vertical ? 'vid-cover tall' : 'vid-cover'} href={v.url} target="_blank" rel="noopener" aria-label={`Mở video ${i + 1} trên ${providerName(v)}`}><VideoCover v={v} /></a>
              <div class="vid-main">
                <p class="hint">{[providerName(v), v.author].filter(Boolean).join(' · ')}</p>
                <form method="post" action={`${base}/video/${v.id}`} id={`video-${v.id}`} data-partial="Đã lưu video"><Csrf />
                  <label>Tiêu đề<input name="title" value={v.title ?? ''} maxlength={200} placeholder="Để trống sẽ lấy tên sản phẩm" /></label>
                  <SourceSelect value={v.source} />
                </form>
                <div class="vid-acts">
                  <form method="post" action={`${base}/video/${v.id}/xoa`} data-partial="Đã xoá video" data-confirm="Xoá video này khỏi sản phẩm? Video gốc không bị ảnh hưởng."><Csrf /><button class="btn sm danger">Xoá</button></form>
                  {i > 0 && <form method="post" action={`${base}/video/${v.id}/dau`} data-partial="Đã đưa video lên đầu"><Csrf /><button class="btn sm">Lên đầu</button></form>}
                  <button class="btn sm" form={`video-${v.id}`}>Lưu</button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      {videos.length < MAX_VIDEOS && (
        <form method="post" action={`${base}/video`} class="vid-add" data-partial="Đã thêm video"><Csrf />
          <label>Link YouTube hoặc TikTok<textarea name="links" rows={3} required maxlength={4000} autocapitalize="none" spellcheck={false} placeholder={'https://www.youtube.com/watch?v=...\nhttps://vt.tiktok.com/...'}></textarea></label>
          <SourceSelect />
          <button class="btn primary">Thêm video</button>
        </form>
      )}
      <p class="hint">Mỗi link một dòng, thêm được nhiều video một lần. Chỉ dùng video đang để công khai.</p>
    </section>
  );
}
