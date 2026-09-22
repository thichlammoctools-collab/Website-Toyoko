/**
 * update_ae_products.js
 * 
 * Công cụ cập nhật danh sách sản phẩm thương hiệu AE từ bảng giá 09.2025/09.2026
 * vào cấu trúc dữ liệu của website Toyoko - Quang Phú.
 * 
 * Cách sử dụng:
 *   node update_ae_products.js                  # Cập nhật với giá niêm yết bán lẻ (+40% theo chuẩn web)
 *   node update_ae_products.js --markup 1.0     # Cập nhật với giá đại lý gốc
 *   node update_ae_products.js --markup 1.3     # Tùy chỉnh tỷ lệ markup (+30%)
 *   node update_ae_products.js --dry-run        # Chạy thử kiểm tra, không ghi file
 *   node update_ae_products.js --clean          # Xóa các sản phẩm AE đã thêm
 */

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const PRODUCTS_DIR = path.join(__dirname, '_data', 'products');
const INDEX_FILE = path.join(__dirname, '_data', 'products.json');
const IMAGES_DIR = path.join(__dirname, 'images', 'products');

// ── Cấu hình tham số dòng lệnh ───────────────────────────────────────
const args = process.argv.slice(2);
const isDryRun = args.includes('--dry-run');
const isClean = args.includes('--clean');
const extractImagesFlag = args.includes('--extract-images');

let markup = 1.4; // Mặc định +40% giống toàn bộ sản phẩm hiện hành trên web
const markupIdx = args.indexOf('--markup');
if (markupIdx !== -1 && args[markupIdx + 1]) {
  const val = parseFloat(args[markupIdx + 1]);
  if (!isNaN(val) && val > 0) markup = val;
}

// ── Danh mục 11 sản phẩm AE từ bảng giá ──────────────────────────────
const AE_PRODUCTS = [
  {
    sku: "AE1500-LR",
    name: "Sạc pin 21V 1.5A AE AE1500-LR",
    category: "Khác",
    unit: "cục",
    dealerPrice: 90000,
    slug: "sac-pin-21v-1-5a-ae-ae1500-lr",
    images: ["/images/products/ae-sac-pin-1-5a-ae1500-lr.png"],
    description: [
      "Xuất xứ\tTrung Quốc",
      "Thương hiệu\tAE",
      "Loại phụ kiện\tBộ sạc pin Lithium-ion",
      "Dòng sạc\t1.5A",
      "Điện áp đầu ra\t21V",
      "Quy cách đóng gói\t50 cục/thùng",
      "Bảo hành\t06 tháng chính hãng"
    ].join('\n')
  },
  {
    sku: "AE1500PIN",
    name: "Pin Lithium-ion 21V 1.5A AE AE1500PIN (5 cells)",
    category: "Khác",
    unit: "cục",
    dealerPrice: 200000,
    slug: "pin-lithium-ion-21v-1-5a-ae-ae1500pin",
    images: ["/images/products/ae-pin-1-5a-ae1500pin.png"],
    description: [
      "Xuất xứ\tTrung Quốc",
      "Thương hiệu\tAE",
      "Loại pin\tLithium-ion 5 cells",
      "Điện áp\t21V",
      "Dung lượng\t1.5Ah",
      "Trọng lượng\t395 gram",
      "Quy cách đóng gói\t20 cục/thùng",
      "Bảo hành\t06 tháng chính hãng"
    ].join('\n')
  },
  {
    sku: "AE3000PIN",
    name: "Pin Lithium-ion 21V 3.0A AE AE3000PIN (10 cells)",
    category: "Khác",
    unit: "cục",
    dealerPrice: 300000,
    slug: "pin-lithium-ion-21v-3-0a-ae-ae3000pin",
    images: ["/images/products/ae-pin-3-0a-ae3000pin.png"],
    description: [
      "Xuất xứ\tTrung Quốc",
      "Thương hiệu\tAE",
      "Loại pin\tLithium-ion 10 cells",
      "Điện áp\t21V",
      "Dung lượng\t3.0Ah",
      "Trọng lượng\t641 gram",
      "Quy cách đóng gói\t12 cục/thùng",
      "Bảo hành\t06 tháng chính hãng"
    ].join('\n')
  },
  {
    sku: "AE4500PIN",
    name: "Pin Lithium-ion 21V 4.5A AE AE4500PIN (15 cells)",
    category: "Khác",
    unit: "cục",
    dealerPrice: 410000,
    slug: "pin-lithium-ion-21v-4-5a-ae-ae4500pin",
    images: ["/images/products/ae-pin-4-5a-ae4500pin.png"],
    description: [
      "Xuất xứ\tTrung Quốc",
      "Thương hiệu\tAE",
      "Loại pin\tLithium-ion 15 cells",
      "Điện áp\t21V",
      "Dung lượng\t4.5Ah",
      "Trọng lượng\t888 gram",
      "Quy cách đóng gói\t8 cục/thùng",
      "Bảo hành\t06 tháng chính hãng"
    ].join('\n')
  },
  {
    sku: "AE6010-LR",
    name: "Thân máy khoan pin 55Nm AE AE6010-LR (Kèm hộp nhựa)",
    category: "Máy khoan",
    unit: "thân máy",
    dealerPrice: 500000,
    slug: "than-may-khoan-pin-55nm-ae-ae6010-lr",
    images: ["/images/products/ae-than-may-khoan-55nm-ae6010-lr.png"],
    description: [
      "Động cơ\tMotor không chổi than (Brushless)",
      "Lực xoắn\t30 - 55 N.m",
      "Tốc độ không tải\tCấp I: 0 - 950 vòng/phút, Cấp II: 0 - 2300 vòng/phút",
      "Chức năng\tBắn vít + Khoan sắt + Tường",
      "Cấp độ trượt\t23 cấp độ trượt",
      "Đầu kẹp\tĐầu kẹp sắt Autolock 10mm",
      "Phụ kiện kèm theo\tKèm hộp nhựa bảo vệ",
      "Quy cách đóng gói\t5 thân/thùng",
      "Bảo hành\t06 tháng chính hãng"
    ].join('\n')
  },
  {
    sku: "AE10013-LR",
    name: "Thân máy khoan pin 90Nm AE AE10013-LR (Kèm hộp nhựa)",
    category: "Máy khoan",
    unit: "thân máy",
    dealerPrice: 850000,
    slug: "than-may-khoan-pin-90nm-ae-ae10013-lr",
    images: ["/images/products/ae-than-may-khoan-90nm-ae10013-lr.png"],
    description: [
      "Động cơ\tMotor không chổi than (Brushless)",
      "Lực xoắn\t90 N.m",
      "Tốc độ không tải\tCấp I: 0 - 950 vòng/phút, Cấp II: 0 - 2200 vòng/phút",
      "Chức năng\tBắn vít + Khoan sắt + Tường",
      "Cấp độ trượt\t20 cấp độ trượt",
      "Đầu kẹp\tĐầu kẹp sắt Autolock 13mm",
      "Phụ kiện kèm theo\tKèm hộp nhựa bảo vệ",
      "Quy cách đóng gói\t6 thân/thùng",
      "Bảo hành\t06 tháng chính hãng"
    ].join('\n')
  },
  {
    sku: "AE35012-LR",
    name: "Thân máy siết bu lông 350Nm AE AE35012-LR (Kèm hộp nhựa)",
    category: "Máy bắn bu lông",
    unit: "thân máy",
    dealerPrice: 550000,
    slug: "than-may-siet-bu-long-350nm-ae-ae35012-lr",
    images: ["/images/products/ae-than-bulon-350nm-ae35012-lr.png"],
    description: [
      "Động cơ\tMotor không chổi than (Brushless)",
      "Lực siết\t350 N.m",
      "Tốc độ không tải\tCấp I: 0 - 1.800 vòng/phút, Cấp II: 0 - 2.200 vòng/phút",
      "Kiểu đầu cốt\tĐầu 2 trong 1 1/2 inch",
      "Chức năng đầu cốt\tĐa năng mở bulon + bắn vít",
      "Phụ kiện kèm theo\tKèm hộp nhựa bảo vệ",
      "Quy cách đóng gói\t5 thân/thùng",
      "Bảo hành\t06 tháng chính hãng"
    ].join('\n')
  },
  {
    sku: "AG6010G5",
    name: "Bộ máy khoan pin 21V 55Nm AE AG6010G5 (2 pin 5 cells + 1 sạc)",
    category: "Máy khoan",
    unit: "bộ",
    dealerPrice: 900000,
    slug: "bo-may-khoan-pin-21v-55nm-ae-ag6010g5",
    images: ["/images/products/ae-bo-khoan-pin-21v-55nm-ag6010g5.png"],
    description: [
      "Động cơ\tMotor không chổi than (Brushless)",
      "Lực xoắn\t30 - 55 N.m",
      "Tốc độ không tải\tCấp I: 0 - 950 vòng/phút, Cấp II: 0 - 2300 vòng/phút",
      "Chức năng\tBắn vít + Khoan sắt + Tường",
      "Cấp độ trượt\t23 cấp độ trượt",
      "Đầu kẹp\tĐầu kẹp sắt Autolock 10mm",
      "Phụ kiện đi kèm\t2 pin 5 cells 21V 1.5A + 1 sạc 1.5A + Hộp đựng",
      "Quy cách đóng gói\t5 bộ/thùng",
      "Bảo hành\t06 tháng trọn bộ thân, pin và sạc"
    ].join('\n')
  },
  {
    sku: "AG6010G10",
    name: "Bộ máy khoan pin 21V 55Nm AE AG6010G10 (2 pin 10 cells + 1 sạc)",
    category: "Máy khoan",
    unit: "bộ",
    dealerPrice: 1100000,
    slug: "bo-may-khoan-pin-21v-55nm-ae-ag6010g10",
    images: ["/images/products/ae-bo-khoan-pin-21v-55nm-ag6010g10.png"],
    description: [
      "Động cơ\tMotor không chổi than (Brushless)",
      "Lực xoắn\t30 - 55 N.m",
      "Tốc độ không tải\tCấp I: 0 - 950 vòng/phút, Cấp II: 0 - 2300 vòng/phút",
      "Chức năng\tBắn vít + Khoan sắt + Tường",
      "Cấp độ trượt\t23 cấp độ trượt",
      "Đầu kẹp\tĐầu kẹp sắt Autolock 10mm",
      "Phụ kiện đi kèm\t2 pin 10 cells 21V 3.0A + 1 sạc 1.5A + Hộp đựng",
      "Quy cách đóng gói\t5 bộ/thùng",
      "Bảo hành\t06 tháng trọn bộ thân, pin và sạc"
    ].join('\n')
  },
  {
    sku: "AE10013G10",
    name: "Bộ máy khoan pin 21V 90Nm AE AE10013G10 (2 pin 10 cells + 1 sạc)",
    category: "Máy khoan",
    unit: "bộ",
    dealerPrice: 1450000,
    slug: "bo-may-khoan-pin-21v-90nm-ae-ae10013g10",
    images: ["/images/products/ae-bo-khoan-pin-21v-90nm-ae10013g10.png"],
    description: [
      "Động cơ\tMotor không chổi than (Brushless)",
      "Lực xoắn\t90 N.m",
      "Tốc độ không tải\tCấp I: 0 - 950 vòng/phút, Cấp II: 0 - 2200 vòng/phút",
      "Chức năng\tBắn vít + Khoan sắt + Tường",
      "Cấp độ trượt\t20 cấp độ trượt",
      "Đầu kẹp\tĐầu kẹp sắt Autolock 13mm",
      "Phụ kiện đi kèm\t2 pin 10 cells 21V 3.0A + 1 sạc 1.5A + Hộp đựng",
      "Quy cách đóng gói\t5 bộ/thùng",
      "Bảo hành\t06 tháng trọn bộ thân, pin và sạc"
    ].join('\n')
  },
  {
    sku: "AE35012G10",
    name: "Bộ máy siết bu lông pin 21V 380Nm AE AE35012G10 (2 pin 10 cells + 1 sạc)",
    category: "Máy bắn bu lông",
    unit: "bộ",
    dealerPrice: 1150000,
    slug: "bo-may-siet-bu-long-pin-21v-380nm-ae-ae35012g10",
    images: ["/images/products/ae-bo-bulon-380nm-ae35012g10.png"],
    description: [
      "Động cơ\tMotor không chổi than (Brushless)",
      "Lực siết\t380 N.m",
      "Tốc độ không tải\tCấp I: 0 - 1.800 vòng/phút, Cấp II: 0 - 2.200 vòng/phút",
      "Kiểu đầu cốt\tĐầu 2 trong 1 1/2 inch",
      "Chức năng đầu cốt\tĐa năng mở bulon + bắn vít",
      "Phụ kiện đi kèm\t2 pin 10 cells 21V 3.0A + 1 sạc 1.5A + Hộp đựng",
      "Quy cách đóng gói\t5 bộ/thùng",
      "Bảo hành\t06 tháng trọn bộ thân, pin và sạc"
    ].join('\n')
  }
];

function calcPrice(dealerPrice, rate) {
  if (rate === 1.0) return dealerPrice;
  return Math.round((dealerPrice * rate) / 1000) * 1000;
}

// ── Kiểm tra và trích xuất hình ảnh nếu cần ──────────────────────────
function ensureImages() {
  const missing = AE_PRODUCTS.filter(p => {
    const rel = p.images[0].replace('/images/products/', '');
    return !fs.existsSync(path.join(IMAGES_DIR, rel));
  });

  if (missing.length > 0 || extractImagesFlag) {
    console.log(`[Ảnh] Đang tiến hành trích xuất hình ảnh từ PDF...`);
    try {
      execSync('python extract_ae_images.py', { stdio: 'inherit' });
    } catch (err) {
      console.warn(`[Cảnh báo] Không thể chạy python extract_ae_images.py: ${err.message}`);
    }
  } else {
    console.log(`[Ảnh] Toàn bộ ${AE_PRODUCTS.length} ảnh sản phẩm AE đã có sẵn trong images/products/.`);
  }
}

// ── Đọc sản phẩm hiện có từ file index ───────────────────────────────
function loadCurrentIndex() {
  if (!fs.existsSync(INDEX_FILE)) return [];
  try {
    const raw = fs.readFileSync(INDEX_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : (Array.isArray(parsed.data) ? parsed.data : []);
  } catch (err) {
    console.error(`Lỗi đọc ${INDEX_FILE}:`, err.message);
    return [];
  }
}

// ── Thực thi thao tác Clean / Xóa ────────────────────────────────────
function runClean() {
  console.log('=== CHẾ ĐỘ XÓA SẢN PHẨM AE ===');
  const aeSlugs = new Set(AE_PRODUCTS.map(p => p.slug));
  const aeSkus = new Set(AE_PRODUCTS.map(p => p.sku));

  let currentIndex = loadCurrentIndex();
  const remaining = currentIndex.filter(p => !aeSlugs.has(p.slug) && !aeSkus.has(p.sku));
  const removedCount = currentIndex.length - remaining.length;

  if (isDryRun) {
    console.log(`[DRY-RUN] Sẽ xóa ${removedCount} sản phẩm AE khỏi ${INDEX_FILE}`);
    AE_PRODUCTS.forEach(p => {
      const fp = path.join(PRODUCTS_DIR, `${p.slug}.json`);
      if (fs.existsSync(fp)) console.log(`[DRY-RUN] Sẽ xóa file: ${fp}`);
    });
    return;
  }

  // Xóa các file .json trong _data/products/
  AE_PRODUCTS.forEach(p => {
    const fp = path.join(PRODUCTS_DIR, `${p.slug}.json`);
    if (fs.existsSync(fp)) {
      fs.unlinkSync(fp);
      console.log(`Đã xóa file: ${p.slug}.json`);
    }
  });

  // Ghi lại index
  remaining.sort((a, b) => Number(a.id) - Number(b.id));
  fs.writeFileSync(INDEX_FILE, JSON.stringify({ data: remaining }, null, 2), 'utf8');
  console.log(`Đã cập nhật ${INDEX_FILE}: Còn lại ${remaining.length} sản phẩm (đã xóa ${removedCount}).`);
}

// ── Thực thi cập nhật sản phẩm ───────────────────────────────────────
function runUpdate() {
  console.log('===============================================================');
  console.log(`  CÔNG CỤ CẬP NHẬT SẢN PHẨM AE (BẢNG GIÁ 09.2025 / 09.2026)   `);
  console.log('===============================================================');
  console.log(`Hệ số Markup giá : ${markup} (Giá bán = Giá đại lý * ${markup})`);
  console.log(`Chế độ Dry-Run   : ${isDryRun ? 'BẬT (không ghi đè file)' : 'TẮT (thực hiện ghi file)'}`);
  console.log('---------------------------------------------------------------');

  ensureImages();

  if (!fs.existsSync(PRODUCTS_DIR)) {
    if (!isDryRun) fs.mkdirSync(PRODUCTS_DIR, { recursive: true });
  }

  const currentIndex = loadCurrentIndex();
  const existingMap = new Map();
  currentIndex.forEach(p => {
    if (p.slug) existingMap.set(p.slug, p);
    if (p.sku) existingMap.set(p.sku, p);
  });

  // Tìm ID lớn nhất hiện tại để sinh ID tiếp theo nếu cần
  let maxId = 0;
  currentIndex.forEach(p => {
    const n = Number(p.id);
    if (!isNaN(n) && n > maxId && n < 1000000000) maxId = n;
  });

  const updatedProducts = [];
  const reportRows = [];

  AE_PRODUCTS.forEach(item => {
    const finalPrice = calcPrice(item.dealerPrice, markup);
    const existing = existingMap.get(item.slug) || existingMap.get(item.sku);

    // Xác định ID: Giữ nguyên nếu đã tồn tại, hoặc sinh mới
    let id;
    if (existing && existing.id) {
      id = String(existing.id);
    } else {
      maxId++;
      id = String(maxId);
    }

    const productRecord = {
      id: id,
      slug: item.slug,
      name: item.name,
      category: item.category,
      price: finalPrice,
      unit: item.unit,
      description: item.description,
      images: item.images,
      visible: true,
      sku: item.sku
    };

    updatedProducts.push(productRecord);

    reportRows.push({
      SKU: item.sku,
      Tên: item.name.length > 38 ? item.name.substring(0, 35) + '...' : item.name,
      'Danh mục': item.category,
      'Đơn vị': item.unit,
      'Giá gốc': item.dealerPrice.toLocaleString('vi-VN') + ' đ',
      'Giá bán': finalPrice.toLocaleString('vi-VN') + ' đ',
      Slug: item.slug
    });

    if (!isDryRun) {
      const filePath = path.join(PRODUCTS_DIR, `${item.slug}.json`);
      fs.writeFileSync(filePath, JSON.stringify(productRecord, null, 2), 'utf8');
    }
  });

  console.table(reportRows);

  if (!isDryRun) {
    // Hợp nhất vào _data/products.json
    const mergedMap = new Map();
    // Đưa sản phẩm hiện có vào map
    currentIndex.forEach(p => {
      mergedMap.set(p.slug, p);
    });
    // Ghi đè hoặc thêm mới các sản phẩm AE
    updatedProducts.forEach(p => {
      mergedMap.set(p.slug, p);
    });

    const finalProducts = Array.from(mergedMap.values());
    finalProducts.sort((a, b) => Number(a.id) - Number(b.id));

    fs.writeFileSync(INDEX_FILE, JSON.stringify({ data: finalProducts }, null, 2), 'utf8');

    console.log(`[Thành công] Đã ghi 11 file vào ${PRODUCTS_DIR}/`);
    console.log(`[Thành công] Đã cập nhật ${INDEX_FILE}: Tổng số ${finalProducts.length} sản phẩm.`);
  } else {
    console.log(`[DRY-RUN] Hoàn tất kiểm tra logic. Không có file nào bị thay đổi.`);
  }
}

// ── Điểm khởi chạy ───────────────────────────────────────────────────
if (isClean) {
  runClean();
} else {
  runUpdate();
}
