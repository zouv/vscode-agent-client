import { marked } from 'marked';

marked.setOptions({
  gfm: true,
  breaks: true,
});

const ALLOWED_TAGS = new Set([
  'a', 'blockquote', 'br', 'code', 'del', 'em', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'hr', 'li', 'ol', 'p', 'pre', 'strong', 'table', 'tbody', 'td', 'th', 'thead', 'tr', 'ul',
  'span', 'div', 'button', 'input',
]);

const SAFE_URL = /^(https?:|mailto:|#)/i;

/** Render Markdown to sanitized HTML safe for dangerouslySetInnerHTML. */
export function renderSafeMarkdown(source: string): string {
  const rawHtml = marked.parse(source || '', { async: false });
  if (typeof DOMParser === 'undefined') { return ''; }

  const doc = new DOMParser().parseFromString(rawHtml, 'text/html');
  sanitizeNode(doc.body);

  // Enhance fenced code blocks with language label + copy button
  const pres = Array.from(doc.body.querySelectorAll('pre'));
  for (const pre of pres) {
    const code = pre.querySelector('code');
    if (!code) { continue; }
    const langMatch = /language-([a-zA-Z0-9_+-]+)/.exec(code.className);
    const lang = langMatch?.[1] || 'code';
    const wrapper = doc.createElement('div');
    wrapper.className = 'md-code-wrap';

    const header = doc.createElement('div');
    header.className = 'md-code-head';
    const label = doc.createElement('span');
    label.textContent = lang;
    const copyBtn = doc.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'md-copy-btn';
    copyBtn.dataset.copyCode = '1';
    copyBtn.textContent = 'Copy';
    header.append(label, copyBtn);

    pre.replaceWith(wrapper);
    wrapper.append(header, pre);
  }

  return doc.body.innerHTML;
}

function sanitizeNode(root: Element): void {
  const children = Array.from(root.childNodes);
  for (const node of children) {
    if (node.nodeType === Node.COMMENT_NODE) {
      node.remove();
      continue;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) { continue; }
    const el = node as Element;
    const tag = el.tagName.toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) {
      if (tag === 'script' || tag === 'style' || tag === 'iframe' || tag === 'object' || tag === 'embed') {
        el.remove();
      } else {
        const text = el.ownerDocument.createTextNode(el.textContent || '');
        el.replaceWith(text);
      }
      continue;
    }

    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      if (name.startsWith('on') || name === 'style') {
        el.removeAttribute(attr.name);
        continue;
      }
      if (tag === 'a' && name === 'href') {
        if (!SAFE_URL.test(attr.value.trim())) {
          el.removeAttribute('href');
        } else {
          el.setAttribute('target', '_blank');
          el.setAttribute('rel', 'noopener noreferrer');
        }
        continue;
      }
      if (tag === 'code' && name === 'class' && /^language-[a-zA-Z0-9_+-]+$/.test(attr.value)) {
        continue;
      }
      if (tag === 'input' && (name === 'type' || name === 'checked' || name === 'disabled')) {
        if (name === 'type' && attr.value !== 'checkbox') {
          el.removeAttribute(attr.name);
        }
        continue;
      }
      if (name !== 'href' && name !== 'target' && name !== 'rel') {
        el.removeAttribute(attr.name);
      }
    }
    sanitizeNode(el);
  }
}
