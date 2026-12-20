// Dùng: node --experimental-strip-types src/legacy-cli.ts <thư mục dump KV> <file SQL ra>
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { toSql, transform } from './legacy.ts';

const [dir, out] = process.argv.slice(2);
if (!dir || !out) { console.error('Dùng: legacy-cli <dumpDir> <out.sql>'); process.exit(1); }
const read = (f: string) => JSON.parse(readFileSync(join(dir, f), 'utf8'));
const t = transform({ products: read('products.json'), posts: read('posts.json'), site: read('site.json') });
writeFileSync(out, toSql(t));
writeFileSync(out.replace(/\.sql$/, '') + '.images.json', JSON.stringify(t.imageKeys, null, 2));
console.log(`Danh mục ${t.categories.length}, sản phẩm ${t.products.length} (đang bán ${t.products.filter((p) => p.status === 'active').length}), thông số ${t.specs.length}, ảnh ${t.imageKeys.length}, chuyển hướng ${t.redirects.length}, bài viết ${t.posts.length}`);
