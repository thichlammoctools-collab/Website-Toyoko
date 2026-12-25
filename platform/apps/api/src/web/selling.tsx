import { createContext, useContext } from 'hono/jsx';
import { SELLING_OPEN } from '../data/storefront-config';
import { DEFAULT_PHONE, telHref, zaloHref } from './format';

/** Nút mua và nút đặt trước đang bật hay tắt; render() đặt giá trị cho cả trang. */
export const SellingContext = createContext(SELLING_OPEN);
export const useSelling = () => useContext(SellingContext);

/** Báo ở giỏ hàng và trang thanh toán khi web tạm ngừng nhận đơn của khách lẻ. */
export const BuyingPaused = ({ phone = DEFAULT_PHONE }: { phone?: string }) => (useSelling().cart ? null : (
  <p class="cart-warn" role="status" data-buying-paused>Website đang tạm ngừng nhận đơn đặt trực tuyến. Để đặt hàng, anh chị gọi <a href={telHref(phone)}>{phone}</a> hoặc <a href={zaloHref(phone)} target="_blank" rel="noopener">nhắn Zalo</a>.</p>
));
