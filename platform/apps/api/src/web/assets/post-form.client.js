/* Soạn bài viết: khung soạn thảo có định dạng, chèn link và ảnh, dán từ Word, ảnh đại diện, xem trước Google.
   Nội dung gửi đi là HTML; máy chủ lọc lại lần nữa (lib/post-html.ts) nên ở đây chỉ cần dọn cho gọn. */
(function () {
  'use strict';
  var form = document.getElementById('post-form');
  if (!form) return;
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return [].slice.call((root || document).querySelectorAll(sel)); };
  document.documentElement.classList.add('js');
  var body = $('[data-body]'), content = $('[data-content]'), bar = $('.pe-bar'), f = form.elements;

  function toast(msg, bad) {
    $$('.ad-toast').forEach(function (x) { x.remove(); });
    var t = document.createElement('div'); t.className = 'ad-toast' + (bad ? ' bad' : ''); t.setAttribute('role', bad ? 'alert' : 'status'); t.textContent = msg;
    document.body.appendChild(t); setTimeout(function () { t.remove(); }, bad ? 6000 : 2500);
  }
  function slugify(s) { return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 100).replace(/-+$/, ''); }

  /* ── Tải ảnh ── */
  var uploading = 0;
  function upload(file) {
    uploading++; $('[data-upload-state]').textContent = 'Đang tải ảnh…';
    return window.adminToWebp(file, 1600).then(function (img) {
      var data = new FormData(); data.append('_csrf', f._csrf.value); data.append('image', img);
      return fetch('/quan-tri/bai-viet/anh', { method: 'POST', body: data, credentials: 'same-origin' });
    }).then(function (r) {
      return r.json().catch(function () { throw new Error(r.redirected ? 'Phiên đăng nhập đã hết. Bạn mở thẻ mới để đăng nhập lại rồi thử lại, bài đang viết vẫn còn ở đây.' : 'Chưa tải được ảnh, bạn thử lại nhé.'); });
    }).then(function (d) {
      if (d.error) throw new Error(d.error);
      return new Promise(function (ok) { var i = new Image(); i.onload = i.onerror = function () { ok({ key: d.key, url: d.url, w: i.naturalWidth, h: i.naturalHeight }); }; i.src = d.url; });
    }).finally(function () { uploading--; if (!uploading) $('[data-upload-state]').textContent = ''; });
  }

  /* ── Khung soạn thảo ── */
  var range = null; // chỗ con trỏ đứng trước khi mở pop up
  function inBody(n) { return n && body.contains(n); }
  function keep() { var s = getSelection(); if (s.rangeCount && inBody(s.anchorNode)) range = s.getRangeAt(0).cloneRange(); }
  function restore() {
    body.focus();
    var s = getSelection();
    if (range && inBody(range.startContainer)) { s.removeAllRanges(); s.addRange(range); }
    else { var r = document.createRange(); r.selectNodeContents(body); r.collapse(false); s.removeAllRanges(); s.addRange(r); }
  }
  function up(sel) { var s = getSelection(), n = s.rangeCount ? s.anchorNode : null; if (!inBody(n)) return null; n = n.nodeType === 1 ? n : n.parentElement; n = n.closest(sel); return n && n !== body && inBody(n) ? n : null; }
  var exec = function (cmd, v) { document.execCommand(cmd, false, v); };
  try { exec('defaultParagraphSeparator', 'p'); exec('styleWithCSS', false); } catch (e) { /* trình duyệt cũ */ }
  function blank() { return !body.textContent.trim() && !$('img,table', body); }
  function sync() {
    var none = blank(), lists = $('li', body);
    body.classList.toggle('empty', none && !lists);
    content.value = none ? '' : body.innerHTML;
    var t = body.innerText.trim(), n = t ? t.split(/\s+/).length : 0;
    $('[data-words]').textContent = n ? n + ' từ' : '';
  }
  function marks() {
    var on = { bold: false, italic: false };
    if (inBody(getSelection().anchorNode)) { on.bold = document.queryCommandState('bold') && !up('h2,h3,h4'); on.italic = document.queryCommandState('italic'); }
    $$('[data-cmd]', bar).forEach(function (b) {
      var c = b.getAttribute('data-cmd'), hit = c in on ? on[c] : /^(h2|h3|ul|ol|blockquote)$/.test(c) ? !!up(c) : c === 'link' ? !!up('a') : null;
      if (hit !== null) b.setAttribute('aria-pressed', String(hit));
    });
  }
  /* Chrome tạo danh sách nằm trong thẻ p, chữ gõ tiếp cũng kẹt trong đó: đưa hết ra ngoài, giữ chỗ con trỏ */
  function lift() {
    var s = getSelection(), n = s.anchorNode, o = s.anchorOffset, n2 = s.focusNode, o2 = s.focusOffset, moved = false;
    for (var x; (x = $('p > ul, p > ol, p > p, p > h2, p > h3, p > blockquote', body));) {
      var p = x.parentNode, after = p.cloneNode(false);
      while (x.nextSibling) after.appendChild(x.nextSibling);
      p.after(x, after); moved = true;
      [p, after].forEach(function (e) { if (!e.childNodes.length || (!e.textContent.trim() && !$('img,br', e))) e.remove(); });
    }
    if (moved && inBody(n) && inBody(n2)) s.setBaseAndExtent(n, o, n2, o2);
  }
  function run(c) {
    if (c === 'link') return openLink();
    if (c === 'image') return openImage(null);
    if (!inBody(getSelection().anchorNode)) restore();
    if (c === 'bold' || c === 'italic' || c === 'undo' || c === 'redo') exec(c);
    else if (c === 'ul') exec('insertUnorderedList');
    else if (c === 'ol') exec('insertOrderedList');
    else if (c === 'clear') { exec('removeFormat'); exec('unlink'); }
    else if (c === 'blockquote' && up('blockquote')) exec('outdent');
    else exec('formatBlock', '<' + (up(c) ? 'p' : c) + '>');
    if (!/^(undo|redo)$/.test(c)) lift();
    changed(); marks();
  }
  // Giữ vùng chọn trong bài khi bấm nút
  bar.addEventListener('mousedown', function (e) { e.preventDefault(); });
  bar.addEventListener('click', function (e) { var b = e.target.closest('[data-cmd]'); if (b) run(b.getAttribute('data-cmd')); });
  body.addEventListener('keydown', function (e) { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openLink(); } });
  body.addEventListener('focus', function () { if (!body.firstChild) { body.innerHTML = '<p><br></p>'; var r = document.createRange(); r.setStart(body.firstChild, 0); r.collapse(true); var s = getSelection(); s.removeAllRanges(); s.addRange(r); } });
  document.addEventListener('selectionchange', function () { if (inBody(getSelection().anchorNode)) { keep(); marks(); } });

  /* ── Dán: giữ đề mục, đậm, nghiêng, danh sách, bảng, link; bỏ màu, cỡ chữ và mã của Word, Google Docs ── */
  var KEEP = { P: 'p', H1: 'h2', H2: 'h2', H3: 'h3', H4: 'h4', H5: 'h4', H6: 'h4', UL: 'ul', OL: 'ol', LI: 'li', BLOCKQUOTE: 'blockquote', TABLE: 'table', THEAD: 'thead', TBODY: 'tbody', TR: 'tr', TD: 'td', TH: 'th', BR: 'br', U: 'u' };
  function esc(s) { var d = document.createElement('i'); d.textContent = s; return d.innerHTML.replace(/"/g, '&quot;'); }
  var lost = 0;
  function clean(node, inList) {
    var out = '';
    [].forEach.call(node.childNodes, function (n) {
      if (n.nodeType === 3) { out += esc(n.nodeValue.replace(/\s+/g, ' ')); return; }
      if (n.nodeType !== 1 || /^(STYLE|SCRIPT|META|LINK|TITLE|HEAD|O:P)$/.test(n.nodeName)) return;
      if (n.nodeName === 'IMG') {
        var own = /^(https?:\/\/[^/]+)?(\/media\/(posts|products|categories|site)\/[\w.%-]+)$/.exec(n.getAttribute('src') || '');
        if (own) out += '<img src="' + own[2] + '" alt="' + esc(n.alt || '') + '">'; else lost++;
        return;
      }
      var tag = KEEP[n.nodeName], inner = clean(n, inList || tag === 'li'), st = n.style || {};
      if (n.nodeName === 'DIV') tag = $('p,div,h1,h2,h3,ul,ol,table', n) ? null : 'p';
      if (tag === 'p' && inList) tag = null; // Google Docs bọc đoạn văn trong từng dòng danh sách
      if (tag === 'br') { out += '<br>'; return; }
      if (!inner.trim()) { out += tag ? '' : inner; return; }
      var heading = /^h/.test(tag || '') || !!n.closest('h1,h2,h3,h4,h5,h6');
      var bold = /^(B|STRONG)$/.test(n.nodeName) ? st.fontWeight !== 'normal' && st.fontWeight !== '400' : Number(st.fontWeight) >= 600 || st.fontWeight === 'bold';
      if (!tag && bold && !heading) inner = '<strong>' + inner + '</strong>';
      if (!tag && (/^(I|EM)$/.test(n.nodeName) || st.fontStyle === 'italic')) inner = '<em>' + inner + '</em>';
      if (n.nodeName === 'A' && /^(https?:|mailto:|tel:|\/)/i.test(n.getAttribute('href') || '')) inner = '<a href="' + esc(n.getAttribute('href')) + '">' + inner + '</a>';
      out += tag ? '<' + tag + '>' + inner + '</' + tag + '>' : inner;
    });
    return out;
  }
  // Word gửi danh sách thành các đoạn văn rời kèm dấu đầu dòng: gom lại thành danh sách thật
  function wordLists(root) {
    var list = null;
    $$('p', root).forEach(function (p) {
      if (!/mso-list:\s*l\d/i.test(p.getAttribute('style') || '')) return;
      var mark = $$('span', p).filter(function (x) { return /mso-list:\s*ignore/i.test(x.getAttribute('style') || ''); })[0];
      var kind = mark && /^\s*(\d+|[a-z])[.)]/i.test(mark.textContent) ? 'OL' : 'UL', li = document.createElement('li');
      if (mark) mark.remove();
      while (p.firstChild) li.appendChild(p.firstChild);
      if (!list || p.previousElementSibling !== list || list.nodeName !== kind) { list = document.createElement(kind); p.parentNode.insertBefore(list, p); }
      list.appendChild(li); p.remove();
    });
    return root;
  }
  function insertHtml(html) { exec('insertHTML', html); changed(); }
  body.addEventListener('paste', function (e) {
    var d = e.clipboardData; if (!d) return;
    var files = [].filter.call(d.files, function (x) { return /^image\//.test(x.type); }), html = d.getData('text/html');
    e.preventDefault();
    if (files.length && !/<(p|h\d|li|td)\b/i.test(html)) { keep(); return addImages(files, ''); }
    if (!html) return insertHtml(d.getData('text/plain').split(/\r?\n\s*\r?\n/).map(function (x) { return x.trim(); }).filter(Boolean).map(function (x, i, all) { var t = esc(x).replace(/\r?\n/g, '<br>'); return all.length > 1 ? '<p>' + t + '</p>' : t; }).join(''));
    lost = 0;
    insertHtml(clean(wordLists(new DOMParser().parseFromString(html, 'text/html').body), false));
    if (lost) toast('Đã dán chữ. ' + lost + ' ảnh không dán theo được, bạn bấm Chèn ảnh để tải lên.', true);
  });
  body.addEventListener('drop', function (e) {
    var files = [].filter.call(e.dataTransfer.files, function (x) { return /^image\//.test(x.type); });
    if (e.dataTransfer.files.length) e.preventDefault();
    if (files.length) addImages(files, '');
  });

  /* ── Link ── */
  var linkBox = $('#pe-link'), linkForm = $('[data-link-form]'), link = null;
  function openLink() {
    keep(); link = up('a');
    linkForm.elements.text.value = link ? link.textContent : range ? range.toString() : '';
    linkForm.elements.href.value = link ? link.getAttribute('href') : '';
    $('[data-link-err]').textContent = ''; $('[data-link-remove]').hidden = !link;
    linkBox.showModal(); linkForm.elements.href.focus();
  }
  function fixHref(s) {
    s = s.trim();
    if (/^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(s)) return 'mailto:' + s;
    if (/^(https?:\/\/[^\s/]|mailto:|tel:|\/(?!\/))\S*$/i.test(s)) return s;
    return /^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(s) ? 'https://' + s : '';
  }
  linkForm.addEventListener('submit', function (e) {
    e.preventDefault();
    var href = fixHref(linkForm.elements.href.value), text = linkForm.elements.text.value.trim();
    if (!href) { $('[data-link-err]').textContent = 'Link chưa đúng. Link ngoài bắt đầu bằng https://, link trong website bắt đầu bằng dấu /'; return; }
    linkBox.close(); 
    if (link) { link.setAttribute('href', href); if (text && text !== link.textContent) link.textContent = text; return changed(); }
    restore();
    if (range && !range.collapsed && text === range.toString().trim()) { exec('createLink', href); changed(); }
    else insertHtml('<a href="' + esc(href) + '">' + esc(text || href) + '</a>&nbsp;');
  });
  $('[data-link-remove]').addEventListener('click', function () { linkBox.close(); var t = document.createDocumentFragment(); while (link.firstChild) t.appendChild(link.firstChild); link.replaceWith(t); changed(); });

  /* ── Ảnh trong bài ── */
  var imgBox = $('#pe-image'), imgForm = $('[data-image-form]'), image = null;
  function openImage(img) {
    if (!img) keep();
    image = img; imgForm.reset(); imgForm.elements.alt.value = img ? img.alt : '';
    $('[data-image-pick]').hidden = !!img; $('[data-image-remove]').hidden = !img;
    $('[data-image-ok]').textContent = img ? 'Lưu mô tả' : 'Chèn ảnh'; $('[data-image-err]').textContent = '';
    imgBox.showModal();
  }
  /* Ảnh luôn là một đoạn riêng, đặt sau đoạn đang đứng */
  function putImage(r, alt) {
    var p = document.createElement('p'), i = document.createElement('img');
    i.setAttribute('src', r.url); i.alt = alt; if (r.w) { i.setAttribute('width', r.w); i.setAttribute('height', r.h); }
    p.appendChild(i);
    var at = range && inBody(range.endContainer) ? range.endContainer : null;
    while (at && at !== body && at.parentNode !== body) at = at.parentNode;
    if (at && at !== body) { body.insertBefore(p, at.nextSibling); if (at.nodeType === 1 && !at.textContent.trim() && !$('img', at)) at.remove(); }
    else body.appendChild(p);
    if (!p.nextSibling) { var e = document.createElement('p'); e.innerHTML = '<br>'; body.appendChild(e); }
    var x = document.createRange(); x.setStart(p.nextSibling, 0); x.collapse(true); range = x;
    changed();
  }
  function addImages(files, alt) {
    return files.reduce(function (q, file) { return q.then(function () { return upload(file).then(function (r) { putImage(r, alt); }); }); }, Promise.resolve())
      .catch(function (x) { toast(x.message, true); throw x; }).catch(function () {});
  }
  imgForm.addEventListener('submit', function (e) {
    e.preventDefault();
    var alt = imgForm.elements.alt.value.trim(), file = imgForm.elements.image.files[0], ok = $('[data-image-ok]');
    if (image) { image.alt = alt; imgBox.close(); return changed(); }
    if (!file) { $('[data-image-err]').textContent = 'Bạn chưa chọn ảnh'; return; }
    ok.disabled = true; ok.textContent = 'Đang tải…';
    upload(file).then(function (r) { imgBox.close(); putImage(r, alt); body.focus(); restore(); }, function (x) { $('[data-image-err]').textContent = x.message; })
      .then(function () { ok.disabled = false; ok.textContent = 'Chèn ảnh'; });
  });
  $('[data-image-remove]').addEventListener('click', function () { imgBox.close(); var p = image.parentElement; image.remove(); if (p !== body && !p.textContent.trim() && !$('img', p)) p.remove(); changed(); });
  body.addEventListener('click', function (e) {
    if (e.target.nodeName === 'IMG') return openImage(e.target);
    if (e.target.closest('a')) e.preventDefault();
  });

  /* ── Ảnh đại diện ── */
  function cover(key, url) {
    f.cover_key.value = key;
    var v = $('[data-cover-view]'); v.textContent = '';
    if (url) { var i = document.createElement('img'); i.src = url; i.alt = ''; v.appendChild(i); }
    $('[data-cover-label]').textContent = key ? 'Đổi ảnh' : 'Chọn ảnh'; $('[data-cover-clear]').hidden = !key; changed();
  }
  $('[data-cover-file]').addEventListener('change', function (e) {
    var input = e.target, file = input.files[0]; if (!file) return;
    $('[data-cover-label]').textContent = 'Đang tải…';
    upload(file).then(function (r) { cover(r.key, r.url); }, function (x) { toast(x.message, true); $('[data-cover-label]').textContent = f.cover_key.value ? 'Đổi ảnh' : 'Chọn ảnh'; }).then(function () { input.value = ''; });
  });
  $('[data-cover-clear]').addEventListener('click', function () { cover('', ''); });

  /* ── Xem trước Google, đếm ký tự ── */
  function cut(s, n) { return s.length > n ? s.slice(0, n - 1) + '…' : s; }
  function seo() {
    var t = f.title.value.trim();
    $('[data-g-title]').textContent = cut(f.meta_title.value.trim() || (t || 'Tiêu đề bài viết') + ' | Toyoko Quang Phú', 60);
    $('[data-g-url]').textContent = '/tin-tuc/' + (f.slug.value || slugify(t));
    $('[data-g-desc]').textContent = cut(f.meta_description.value.trim() || f.excerpt.value.trim() || body.innerText.replace(/\s+/g, ' ').trim() || 'Mô tả bài viết hiện ở đây.', 160);
    $$('[data-count]').forEach(function (el) {
      var n = f[el.getAttribute('data-count')].value.trim().length, max = Number(el.getAttribute('data-max'));
      el.textContent = n ? n + '/' + max + ' ký tự' + (n > max ? ', Google sẽ cắt bớt' : '') : 'Nên khoảng ' + max + ' ký tự'; el.classList.toggle('warn', n > max);
    });
  }

  /* ── Lưu ── */
  var auto = form.hasAttribute('data-new') && !f.slug.value, leaving = false, start = null;
  var state = function () { return new URLSearchParams(new FormData(form)).toString(); };
  function changed() { sync(); seo(); if (start !== null) $('[data-savebar]').classList.toggle('dirty', state() !== start); }
  form.addEventListener('input', function (e) {
    var t = e.target;
    if (t.name === 'title') { if (/\n/.test(t.value)) t.value = t.value.replace(/\s*\n\s*/g, ' '); if (auto) f.slug.value = slugify(t.value); }
    if (t.name === 'slug') auto = !t.value;
    changed();
  });
  form.addEventListener('change', function (e) {
    if (e.target.name === 'product' && $$('[name=product]:checked', form).length > 8) { e.target.checked = false; e.target.dispatchEvent(new Event('change', { bubbles: true })); return toast('Mỗi bài chọn tối đa 8 sản phẩm liên quan', true); }
    changed();
  });
  form.addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.target.nodeName === 'INPUT') e.preventDefault(); });
  form.addEventListener('submit', function (e) {
    sync();
    if (uploading) { e.preventDefault(); return toast('Ảnh đang tải lên, bạn chờ vài giây rồi lưu nhé', true); }
    leaving = true;
  });
  window.addEventListener('pageshow', function (e) { if (e.persisted) leaving = false; });
  window.addEventListener('beforeunload', function (e) { if (!leaving && start !== null && state() !== start) { e.preventDefault(); e.returnValue = ''; } });
  changed();
  // Trang mở lại sau khi lưu bị lỗi: nội dung đang gõ chưa được lưu
  start = $('.ad-main > .err') ? '' : state();
  changed();
})();
