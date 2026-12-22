/** Ảnh đại diện sản phẩm trong danh sách; chưa có ảnh thì dùng ảnh thay thế. */
export const Thumb = ({ image }: { image: string | null }) => <img class="lt-img" src={image ? `/media/${image}` : '/assets/placeholder.svg'} alt="" loading="lazy" width="56" height="56" />;
