import type { ProductVideo } from '../data/product-videos';
import { VIDEO_SOURCES } from '../data/product-videos';

const NAME = { youtube: 'YouTube', tiktok: 'TikTok' } as const;
export const providerName = (v: ProductVideo) => NAME[v.provider];
/** Trình phát chính thức, mở trong khung nổi khi khách bấm vào video. */
export const playerUrl = (v: ProductVideo) => (v.provider === 'youtube'
  ? `https://www.youtube-nocookie.com/embed/${v.video_id}?autoplay=1&playsinline=1&rel=0`
  : `https://www.tiktok.com/player/v1/${v.video_id}?autoplay=1&rel=0&description=1`);

/** Ảnh bìa. TikTok không cho lấy ảnh bìa, nên dùng chính trình phát đang dừng ở khung đầu, chỉ tải khi cuộn tới. */
export function VideoCover({ v }: { v: ProductVideo }) {
  return v.provider === 'youtube'
    ? <img src={`https://i.ytimg.com/vi/${v.video_id}/hqdefault.jpg`} alt="" width="480" height="360" loading="lazy" />
    : <iframe src={`https://www.tiktok.com/player/v1/${v.video_id}?controls=0&play_button=0&rel=0`} title="Ảnh bìa video TikTok" loading="lazy" tabindex={-1} aria-hidden="true"></iframe>;
}

/** Video của khách hàng, đối tác. Video ngang và video dọc xếp thành hai hàng riêng để không bị cắt hình. */
export function ProductVideos({ videos, name }: { videos: ProductVideo[]; name: string }) {
  if (!videos.length) return null;
  const rows = [videos.filter((v) => !v.is_vertical), videos.filter((v) => v.is_vertical)].filter((r) => r.length);
  if (videos[0]!.is_vertical) rows.reverse();
  return (
    <section class="pd-box pd-sec pd-videos">
      <h2>Video thực tế</h2>
      {rows.map((row) => (
        <ul class={row[0]!.is_vertical ? 'pd-vrow tall' : 'pd-vrow'}>
          {row.map((v) => {
            const title = v.title || `Video ${name}`;
            return (
              <li>
                <a href={v.url} target="_blank" rel="noopener" data-video={playerUrl(v)} data-video-title={title} data-video-site={providerName(v)}>
                  <span class="pd-vcover"><VideoCover v={v} /><i aria-hidden="true"></i><b>{VIDEO_SOURCES[v.source]}</b></span>
                  <strong>{title}</strong>
                  <small>{[v.author, providerName(v)].filter(Boolean).join(' · ')}</small>
                </a>
              </li>
            );
          })}
        </ul>
      ))}
    </section>
  );
}
