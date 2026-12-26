import { DEFAULT_SHIPPING, type ShippingConfig } from '@toyoko/shared';
import { LOGO_512 } from './brand';
import type { ProductCard, ProductDetail, Variant } from '../data/catalog';
import { RETURN_DAYS } from './policy-pages';
import { DEFAULT_PHONE, mediaUrl, SITE_NAME } from './format';
import { productLead } from './product-text';

/** Loại bỏ thẻ HTML và thu gọn khoảng trắng để dùng cho meta tag / JSON-LD. */
export function cleanText(s?: string | null): string {
  return String(s ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Cắt chuỗi SEO theo ranh giới từ sao cho <= max ký tự và không còn dấu câu treo cuối. */
export function truncateSeo(text: string, max: number): string {
  const cleaned = cleanText(text);
  if (cleaned.length <= max) return cleaned;
  const slice = cleaned.slice(0, max);
  const lastSpace = slice.lastIndexOf(' ');
  const cut = lastSpace > Math.floor(max * 0.6) ? slice.slice(0, lastSpace) : slice;
  return cut.replace(/[,;:\-–—\s]+$/, '');
}

/** Thoát ký tự đặc biệt cho XML sitemap. */
export function xmlEsc(s: string): string {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildProductTitle(p: ProductDetail): string {
  const custom = cleanText(p.meta_title);
  if (custom) return custom;
  const sku = p.variants[0]?.sku?.trim();
  const hasSku = sku && p.name.toLowerCase().includes(sku.toLowerCase());
  return sku && !hasSku ? `${p.name} (${sku}) | ${SITE_NAME}` : `${p.name} | ${SITE_NAME}`;
}

/** Mô tả khi admin không nhập ô mô tả tìm kiếm: phần giới thiệu trong ô mô tả sản phẩm, không có thì theo mẫu tên, bảo hành, hotline. */
export function autoDescription(p: Pick<ProductDetail, 'name' | 'short_description' | 'warranty_months'>, phone: string, max = 160): string {
  const lead = truncateSeo(productLead(p.short_description), max);
  if (lead) return lead;
  const tail = `. ${p.warranty_months > 0 ? `Bảo hành ${p.warranty_months} tháng, giao` : 'Giao'} hàng toàn quốc. Hotline ${phone}`;
  // Tên quá dài thì cắt tên, giữ nguyên hotline.
  return truncateSeo(p.name, max - tail.length) + tail;
}

export function buildProductDescription(p: ProductDetail, phone: string): string {
  return truncateSeo(cleanText(p.meta_description), 160) || autoDescription(p, phone);
}

/** Có tồn kho thật mới là còn hàng; hết hoặc chưa theo dõi tồn mà vẫn nhận đặt là hàng đặt. */
export type StockState = 'in stock' | 'backorder' | 'out of stock';
export const stockState = (v: Pick<Variant, 'available' | 'allow_backorder'> | undefined): StockState =>
  !v ? 'out of stock' : v.available > 0 ? 'in stock' : v.allow_backorder ? 'backorder' : 'out of stock';
const SCHEMA_STOCK: Record<StockState, string> = { 'in stock': 'https://schema.org/InStock', backorder: 'https://schema.org/BackOrder', 'out of stock': 'https://schema.org/OutOfStock' };

export function productJsonLd(origin: string, p: ProductDetail, now = Date.now(), sku?: string, shipping: ShippingConfig = DEFAULT_SHIPPING, phone = DEFAULT_PHONE) {
  const url = `${origin}/san-pham/${p.slug}`;
  const v = (sku ? p.variants.find((x) => x.sku === sku) : undefined) ?? p.variants[0];
  const priceValidUntil = new Date(now + 365 * 86_400_000).toISOString().slice(0, 10);
  const makeOffer = (vr: Variant) => ({
    '@type': 'Offer',
    url: p.variants.length > 1 ? `${url}?sku=${encodeURIComponent(vr.sku)}` : url,
    sku: vr.sku,
    priceCurrency: 'VND',
    price: vr.price_retail,
    priceValidUntil,
    availability: SCHEMA_STOCK[stockState(vr)],
    itemCondition: 'https://schema.org/NewCondition',
    seller: { '@type': 'Organization', name: 'Công ty TNHH Phát triển Quang Phú', url: origin },
    shippingDetails: {
      '@type': 'OfferShippingDetails',
      shippingRate: {
        '@type': 'MonetaryAmount',
        value: shipping.freeThreshold > 0 && vr.price_retail >= shipping.freeThreshold ? 0 : shipping.otherFee,
        currency: 'VND',
      },
      shippingDestination: { '@type': 'DefinedRegion', addressCountry: 'VN' },
      deliveryTime: {
        '@type': 'ShippingDeliveryTime',
        handlingTime: { '@type': 'QuantitativeValue', minValue: 0, maxValue: 1, unitCode: 'DAY' },
        transitTime: { '@type': 'QuantitativeValue', minValue: 1, maxValue: 4, unitCode: 'DAY' },
      },
    },
    hasMerchantReturnPolicy: {
      '@type': 'MerchantReturnPolicy',
      applicableCountry: 'VN',
      returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
      merchantReturnDays: RETURN_DAYS,
      merchantReturnLink: `${origin}/chinh-sach/doi-tra`,
      returnMethod: 'https://schema.org/ReturnByMail',
      returnFees: 'https://schema.org/ReturnFeesCustomerResponsibility',
      itemDefectReturnFees: 'https://schema.org/FreeReturn',
    },
  });

  const priced = p.variants.filter((x) => x.price_retail > 0);
  const offers = priced.length === 1
    ? makeOffer(priced[0]!)
    : priced.length > 1
      ? {
          '@type': 'AggregateOffer',
          url,
          priceCurrency: 'VND',
          lowPrice: Math.min(...priced.map((x) => x.price_retail)),
          highPrice: Math.max(...priced.map((x) => x.price_retail)),
          offerCount: priced.length,
          offers: priced.map(makeOffer),
        }
      : undefined;

  const description = truncateSeo(cleanText(p.meta_description) || productLead(p.short_description) || cleanText(p.description_html), 500) || autoDescription(p, phone);
  const gtin = v?.barcode && /^\d{8,14}$/.test(v.barcode) ? v.barcode : undefined;

  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    '@id': `${url}#product`,
    url,
    name: p.name,
    sku: v?.sku,
    mpn: v?.sku,
    gtin,
    brand: { '@type': 'Brand', name: p.brand },
    image: p.images.length ? p.images.map((i) => origin + mediaUrl(i.r2_key)) : [origin + LOGO_512],
    description,
    category: p.category_name || undefined,
    additionalProperty: p.specs.length ? p.specs.map((s) => ({ '@type': 'PropertyValue', name: s.name, value: s.value })) : undefined,
    offers,
  };
}

export function itemListJsonLd(origin: string, name: string, url: string, products: ProductCard[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name,
    url,
    mainEntity: {
      '@type': 'ItemList',
      numberOfItems: products.length,
      itemListElement: products.map((p, i) => ({
        '@type': 'ListItem',
        position: i + 1,
        url: `${origin}/san-pham/${p.slug}`,
        name: p.name,
      })),
    },
  };
}

export function websiteJsonLd(origin: string) {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: SITE_NAME,
    url: origin,
    potentialAction: {
      '@type': 'SearchAction',
      target: {
        '@type': 'EntryPoint',
        urlTemplate: `${origin}/tim-kiem?q={search_term_string}`,
      },
      'query-input': 'required name=search_term_string',
    },
  };
}
