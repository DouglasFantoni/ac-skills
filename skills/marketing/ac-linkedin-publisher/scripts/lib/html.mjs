// Parser HTML minimo e tolerante (sem dependencias). O HTML e dado: nada aqui e executado.
const VOID = new Set('area base br col embed hr img input link meta source track wbr'.split(' '));
const RAW = new Map(['script', 'style', 'textarea', 'title', 'template', 'noscript'].map((tag) => [tag, new RegExp(`</${tag}[\\s>]`, 'gi')]));
const BLOCK = new Set('address article aside blockquote details div dl fieldset figure footer form h1 h2 h3 h4 h5 h6 header hr main nav ol p pre section table ul'.split(' '));
// abrir a tag da chave fecha a irma ainda aberta
const CLOSES = { li: ['li'], dt: ['dt', 'dd'], dd: ['dt', 'dd'], tr: ['tr', 'td', 'th'], td: ['td', 'th'], th: ['td', 'th'], tbody: ['thead', 'tr', 'td', 'th'] };
const SCOPE = new Set(['ul', 'ol', 'dl', 'table', 'article', 'section', 'div', 'blockquote', 'body']);
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»', copy: '©', reg: '®', trade: '™', deg: '°', times: '×', euro: '€', pound: '£', middot: '·', bull: '•', rarr: '→', larr: '←', ordm: 'º', ordf: 'ª', sect: '§', shy: '', aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', acirc: 'â', ecirc: 'ê', ocirc: 'ô', atilde: 'ã', otilde: 'õ', ccedil: 'ç', agrave: 'à', Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Atilde: 'Ã', Otilde: 'Õ', Ccedil: 'Ç', Agrave: 'À', Acirc: 'Â', Ecirc: 'Ê', Ocirc: 'Ô' };
const MAX_DEPTH = 300;
const MAX_BROKEN_TAGS = 50; // cada tag sem fim relê o resto da página: sem teto, HTML hostil trava o script

export const decode = (s) =>
  s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|([a-z][a-z0-9]{1,31}));/gi, (all, hex, dec, name) => {
    if (name) return ENTITIES[name] ?? all;
    const code = hex ? parseInt(hex, 16) : Number(dec);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });

function parseAttrs(s) {
  const attrs = {};
  for (const m of s.matchAll(/([^\s=/"'<>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) attrs[m[1].toLowerCase()] ??= decode(m[2] ?? m[3] ?? m[4] ?? '');
  return attrs;
}

/** Arvore: {tag, attrs, children}; texto e string. */
export function parseHtml(html) {
  const root = { tag: '#root', attrs: {}, children: [] };
  const stack = [root];
  const top = () => stack[stack.length - 1];
  const tagRe = /<(\/?)([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/y;
  const closeSiblings = (tags) => {
    for (let i = stack.length - 1; i > 0 && !SCOPE.has(stack[i].tag); i--) if (tags.includes(stack[i].tag)) stack.length = i;
  };
  let pos = 0;
  let broken = 0;
  while (pos < html.length) {
    const lt = html.indexOf('<', pos);
    if (lt < 0) { top().children.push(decode(html.slice(pos))); break; }
    if (lt > pos) top().children.push(decode(html.slice(pos, lt)));
    if (html.startsWith('<!--', lt)) {
      const end = html.indexOf('-->', lt + 4);
      pos = end < 0 ? html.length : end + 3;
      continue;
    }
    if (html[lt + 1] === '!' || html[lt + 1] === '?') {
      const end = html.indexOf('>', lt);
      pos = end < 0 ? html.length : end + 1;
      continue;
    }
    tagRe.lastIndex = lt;
    const m = tagRe.exec(html);
    if (!m) {
      if (/[a-zA-Z/]/.test(html[lt + 1] ?? '') && ++broken > MAX_BROKEN_TAGS) throw new Error('HTML malformado: tags demais sem fechamento');
      top().children.push('<');
      pos = lt + 1;
      continue;
    }
    pos = tagRe.lastIndex;
    const tag = m[2].toLowerCase();
    if (m[1]) {
      const at = stack.findLastIndex((n) => n.tag === tag);
      if (at > 0) stack.length = at;
      continue;
    }
    if (BLOCK.has(tag)) closeSiblings(['p']);
    if (CLOSES[tag]) closeSiblings(CLOSES[tag]);
    const node = { tag, attrs: parseAttrs(m[3]), children: [] };
    top().children.push(node);
    if (RAW.has(tag)) {
      const close = RAW.get(tag);
      close.lastIndex = pos;
      const end = close.exec(html)?.index ?? html.length;
      const raw = html.slice(pos, end);
      node.children.push(tag === 'title' || tag === 'textarea' ? decode(raw) : raw);
      pos = html.indexOf('>', end) + 1 || html.length;
    } else if (!VOID.has(tag) && !/\/\s*$/.test(m[3])) {
      if (stack.length >= MAX_DEPTH) throw new Error('HTML aninhado demais');
      stack.push(node);
    }
  }
  return root;
}

export function* walk(node) {
  if (typeof node === 'string') return;
  yield node;
  for (const c of node.children) yield* walk(c);
}
export const findAll = (root, test) => [...walk(root)].filter(test);
export const textOf = (node) => (typeof node === 'string' ? node : node.tag === 'br' ? '\n' : node.children.map(textOf).join(''));
