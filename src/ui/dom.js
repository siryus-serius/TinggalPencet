import { suggestUsername } from '../lib/codes.js';
/** Pembuat elemen kecil: h('button', {class:'btn', onClick}, 'Teks') */
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k === 'style') el.style.cssText = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  append(el, children);
  return el;
}

export function append(el, children) {
  children.flat(Infinity).forEach((c) => {
    if (c == null || c === false) return;
    el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  });
  return el;
}

export function mount(container, ...children) {
  container.replaceChildren();
  append(container, children);
  return container;
}

export function flash(node, cls = 'flash') {
  node.classList.remove('flash', 'flash-minus');
  void node.offsetWidth;
  node.classList.add(cls);
  clearTimeout(node._ft);
  node._ft = setTimeout(() => node.classList.remove(cls), 220);
}

let toastEl;
export function toast(message, kind = 'ok', ms = 2800) {
  toastEl?.remove();
  toastEl = h('div', { class: 'toast' + (kind === 'err' ? ' err' : ''), role: 'status' }, message);
  document.body.appendChild(toastEl);
  const el = toastEl;
  setTimeout(() => el.remove(), ms);
}

export function modal(content) {
  const back = h('div', { class: 'modal-back' }, h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' }, content));
  document.body.appendChild(back);
  return () => back.remove();
}

/** Konfirmasi dengan tombol besar (pengganti confirm() bawaan yang hurufnya kecil). */
export function confirmBig({ title, message = '', yes = 'YA', no = 'BATAL', danger = false }) {
  return new Promise((resolve) => {
    let close;
    const done = (v) => {
      close();
      resolve(v);
    };
    close = modal([
      h('div', { class: 't' }, title),
      message && h('div', { class: 'm' }, message),
      h('div', { class: 'stack' },
        h('button', { class: 'btn btn-xl ' + (danger ? 'btn-red' : 'btn-green'), onClick: () => done(true) }, yes),
        h('button', { class: 'btn btn-gray', onClick: () => done(false) }, no),
      ),
    ]);
  });
}

export function alertBig({ title, message = '', ok = 'MENGERTI' }) {
  return new Promise((resolve) => {
    const close = modal([
      h('div', { class: 't' }, title),
      message && h('div', { class: 'm' }, message),
      h('button', { class: 'btn btn-xl btn-green', onClick: () => (close(), resolve()) }, ok),
    ]);
  });
}

export function backButton(label, onClick) {
  return h('button', { class: 'btn-back', type: 'button', onClick }, `⬅️ ${label}`);
}

export function pageHead(title, label) {
  return h('div', { class: 'page-head' }, label && h('div', { class: 'lbl' }, label), h('div', { class: 'title' }, title));
}

export function field({ label, hint, ...inputProps }) {
  const input = h(inputProps.multiline ? 'textarea' : 'input', { ...inputProps, multiline: null });
  return { el: h('div', { class: 'field' }, h('label', {}, label), input, hint && h('div', { class: 'hint' }, hint)), input };
}

/**
 * Kolom USERNAME. Kalau nickField diberikan, isinya mengikuti nama panggilan
 * sampai pengguna mengubahnya sendiri.
 */
export function usernameField(nickField, value = '') {
  const f = field({
    label: 'USERNAME (untuk masuk)',
    value,
    placeholder: 'mis. fulan / fulanah',
    autocapitalize: 'none',
    autocomplete: 'off',
    spellcheck: 'false',
    maxlength: '20',
    hint: 'Huruf kecil/angka, tanpa spasi, 3–20 huruf. Boleh titik (.) atau garis bawah (_).',
  });
  let touched = !!value;
  f.input.addEventListener('input', () => {
    touched = true;
    const pos = f.input.selectionStart;
    f.input.value = f.input.value.toLowerCase().replace(/s+/g, '');
    f.input.setSelectionRange(pos, pos);
  });
  nickField?.input.addEventListener('input', () => {
    if (!touched) f.input.value = nickField.input.value.trim() ? suggestUsername(nickField.input.value) : '';
  });
  return f;
}

export function downloadFile(name, content, type) {
  const blob = new Blob([content], { type });
  const a = h('a', { href: URL.createObjectURL(blob), download: name });
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 1000);
}

/** Jalankan aksi async dengan tombol "sibuk" + pesan error besar. */
export async function busy(btn, fn) {
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Mohon tunggu…';
  try {
    return await fn();
  } catch (e) {
    toast(e.message || 'Terjadi kesalahan.', 'err', 5000);
    return undefined;
  } finally {
    btn.disabled = false;
    btn.textContent = label;
  }
}
