import { Breadcrumbs } from './components';

export function faqJsonLd(faqs: { question: string; answer: string }[]) {
  return faqs.length ? { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faqs.map((f) => ({ '@type': 'Question', name: f.question, acceptedAnswer: { '@type': 'Answer', text: f.answer } })) } : null;
}

/** Đầu trang dùng chung cho các trang ngoài danh sách và chi tiết sản phẩm: đường dẫn, tiêu đề, câu mô tả. */
export const PageTop = ({ title, lead, parent }: { title: string; lead?: unknown; parent?: { name: string; href: string } }) => (
  <>
    <Breadcrumbs items={[{ name: 'Trang chủ', href: '/' }, ...(parent ? [parent] : []), { name: title }]} />
    <h1 class="page-title">{title}</h1>
    {lead && <p class="page-lead">{lead as never}</p>}
  </>
);

/** Khung xám theo hình nội dung trong lúc chờ. Trình đọc màn hình đọc dòng chữ. */
export const Skeleton = ({ label, kind }: { label: string; kind?: 'cart' }) => (
  <div class="sk-wrap" role="status">
    {[0, 1, 2].slice(0, kind === 'cart' ? 3 : 2).map(() => (kind === 'cart'
      ? <div class="sk-card sk-item" aria-hidden="true"><i class="sk sk-img"></i><span><i class="sk sk-t"></i><i class="sk sk-s"></i></span></div>
      : <div class="sk-card" aria-hidden="true"><i class="sk sk-t"></i><i class="sk"></i><i class="sk sk-s"></i></div>))}
    <p class="muted">{label}</p>
  </div>
);

export function SimplePage({ title, lead, children }: { title: string; lead?: string; children?: unknown }) {
  return <div class="wrap sec page narrow"><PageTop title={title} lead={lead} />{children as never}</div>;
}
