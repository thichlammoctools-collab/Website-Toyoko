/** Đọc link video YouTube, TikTok và lấy thông tin công khai của video. */
export type VideoProvider = 'youtube' | 'tiktok';
export interface VideoLink { provider: VideoProvider; videoId: string; url: string; author: string | null; vertical: boolean }

const TIMEOUT = 6000;
const YOUTUBE = /^(?:(?:www|m|music)\.)?(?:youtube\.com|youtube-nocookie\.com)$/;
const isTikTok = (host: string) => host === 'tiktok.com' || host.endsWith('.tiktok.com');

function toUrl(raw: string): URL | null {
  try {
    const u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    return /^https?:$/.test(u.protocol) ? u : null;
  } catch { return null; }
}

/** Link đầy đủ của YouTube, TikTok. Link lạ hoặc link TikTok rút gọn trả về null. */
export function parseVideoLink(raw: string): VideoLink | null {
  const u = toUrl(raw.trim());
  if (!u) return null;
  const host = u.hostname.toLowerCase();
  if (YOUTUBE.test(host) || host === 'youtu.be') {
    const [a = '', b = ''] = u.pathname.split('/').filter(Boolean);
    const id = host === 'youtu.be' ? a : a === 'watch' ? u.searchParams.get('v') ?? '' : ['shorts', 'embed', 'live', 'v'].includes(a) ? b : '';
    if (!/^[\w-]{11}$/.test(id)) return null;
    const short = a === 'shorts';
    return { provider: 'youtube', videoId: id, url: short ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}`, author: null, vertical: short };
  }
  if (isTikTok(host)) {
    const id = /\/(?:video|photo|v|embed\/v2|player\/v1)\/(\d{6,25})(?:\.html)?(?:\/|$)/.exec(u.pathname)?.[1];
    if (!id) return null;
    const user = /^\/@([\w.]{1,40})\//.exec(u.pathname)?.[1] ?? '';
    return { provider: 'tiktok', videoId: id, url: `https://www.tiktok.com/@${user}/video/${id}`, author: user ? `@${user}` : null, vertical: true };
  }
  return null;
}

/** Như parseVideoLink, thêm link chia sẻ rút gọn của TikTok (vt.tiktok.com, vm.tiktok.com, tiktok.com/t/...). Chỉ đi theo chuyển hướng trong tiktok.com. */
export async function resolveVideoLink(raw: string): Promise<VideoLink | null> {
  let link = parseVideoLink(raw);
  let u = toUrl(raw.trim());
  for (let hop = 0; !link && u && isTikTok(u.hostname.toLowerCase()) && hop < 4; hop++) {
    u.protocol = 'https:';
    const res: Response | null = await fetch(u.href, { redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT) }).catch(() => null);
    const next = res?.headers.get('location');
    await res?.body?.cancel();
    if (!next) return null;
    u = new URL(next, u);
    link = parseVideoLink(u.href);
  }
  return link;
}

export type VideoInfo = { state: 'ok'; title: string | null; author: string | null; vertical: boolean | null } | { state: 'blocked' | 'missing' | 'unknown' };

/** Tên video, tên kênh và chiều khung hình của YouTube. TikTok không cho lấy các thông tin này nên trả về unknown. */
export async function videoInfo(v: VideoLink): Promise<VideoInfo> {
  if (v.provider !== 'youtube') return { state: 'unknown' };
  try {
    const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(v.url)}`, { signal: AbortSignal.timeout(TIMEOUT) });
    if (res.status === 401 || res.status === 403) return { state: 'blocked' };
    if (res.status === 400 || res.status === 404) return { state: 'missing' };
    if (!res.ok) return { state: 'unknown' };
    const j = await res.json<{ title?: unknown; author_name?: unknown; width?: unknown; height?: unknown }>();
    const text = (x: unknown) => (typeof x === 'string' && x.trim() ? x.trim() : null);
    const w = Number(j.width); const h = Number(j.height);
    return { state: 'ok', title: text(j.title), author: text(j.author_name), vertical: w > 0 && h > 0 ? h > w : null };
  } catch { return { state: 'unknown' }; }
}
