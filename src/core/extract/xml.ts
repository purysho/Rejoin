/** Minimal strict XML parser for PresentationML: rejects DTD/ENTITY, bounds depth/nodes,
 *  resolves namespaces. Produces a tiny element tree. No HTML execution, no external refs. */

export interface XmlElement {
  tag: string;        // local name
  ns: string;         // namespace URI (resolved)
  prefix: string;
  attrs: Map<string, string>;
  children: XmlElement[];
  text: string;       // concatenated direct text content (decoded entities)
}

export type XmlParseResult = { ok: true; root: XmlElement } | { ok: false; code: string };

const MAX_DEPTH = 64;
const MAX_NODES = 100_000;

function decodeEntities(s: string): string | null {
  let out = '';
  let i = 0;
  while (i < s.length) {
    if (s[i] === '&') {
      const semi = s.indexOf(';', i);
      if (semi === -1) return null;
      const ent = s.slice(i + 1, semi);
      if (ent === 'amp') out += '&';
      else if (ent === 'lt') out += '<';
      else if (ent === 'gt') out += '>';
      else if (ent === 'quot') out += '"';
      else if (ent === 'apos') out += "'";
      else if (ent.startsWith('#x') || ent.startsWith('#X')) {
        const cp = parseInt(ent.slice(2), 16);
        if (!Number.isInteger(cp) || cp < 0 || cp > 0x10ffff) return null;
        out += String.fromCodePoint(cp);
      } else if (ent.startsWith('#')) {
        const cp = parseInt(ent.slice(1), 10);
        if (!Number.isInteger(cp) || cp < 0 || cp > 0x10ffff) return null;
        out += String.fromCodePoint(cp);
      } else return null; // unknown entity -> unsafe
      i = semi + 1;
    } else {
      out += s[i];
      i++;
    }
  }
  return out;
}

export function parseXmlStrict(src: string): XmlParseResult {
  if (/<!DOCTYPE/i.test(src) || /<!ENTITY/i.test(src) || /<\?xml[^>]*\?>[\s\S]*<!/i.test(src)) return { ok: false, code: 'XML_UNSAFE' };
  if (src.includes('<![') && !src.includes('<![CDATA[')) return { ok: false, code: 'XML_UNSAFE' };
  // Reject any <!... except CDATA and comments (comments skipped below).
  if (/<!(?!!|\[CDATA\[)/.test(src)) return { ok: false, code: 'XML_UNSAFE' };

  let pos = 0;
  let nodeCount = 0;
  const len = src.length;
  const err = (code: string): XmlParseResult => ({ ok: false, code });

  interface NsCtx { [prefix: string]: string }
  const parseElement = (depth: number, nsCtx: NsCtx): XmlElement | XmlParseResult => {
    if (depth > MAX_DEPTH) return err('XML_UNSAFE');
    if (++nodeCount > MAX_NODES) return err('XML_UNSAFE');
    // pos at '<'
    if (src[pos] !== '<') return err('XML_UNSAFE');
    pos++;
    if (src[pos] === '/') return err('XML_UNSAFE');
    const nameStart = pos;
    while (pos < len && !/[\s/>]/.test(src[pos]!)) pos++;
    const qname = src.slice(nameStart, pos);
    if (!qname) return err('XML_UNSAFE');
    const colon = qname.indexOf(':');
    const prefix = colon >= 0 ? qname.slice(0, colon) : '';
    const local = colon >= 0 ? qname.slice(colon + 1) : qname;

    const attrs = new Map<string, string>();
    const localNs: NsCtx = { ...nsCtx };
    let selfClosing = false;
    for (;;) {
      while (pos < len && /\s/.test(src[pos]!)) pos++;
      if (pos >= len) return err('XML_UNSAFE');
      if (src[pos] === '>') { pos++; break; }
      if (src[pos] === '/' && src[pos + 1] === '>') { pos += 2; selfClosing = true; break; }
      const aStart = pos;
      while (pos < len && !/[\s=/>]/.test(src[pos]!)) pos++;
      const aName = src.slice(aStart, pos);
      while (pos < len && /\s/.test(src[pos]!)) pos++;
      if (src[pos] !== '=') return err('XML_UNSAFE');
      pos++;
      while (pos < len && /\s/.test(src[pos]!)) pos++;
      const quote = src[pos];
      if (quote !== '"' && quote !== "'") return err('XML_UNSAFE');
      pos++;
      const vStart = pos;
      while (pos < len && src[pos] !== quote) pos++;
      if (pos >= len) return err('XML_UNSAFE');
      const rawVal = src.slice(vStart, pos);
      pos++;
      const val = decodeEntities(rawVal);
      if (val === null) return err('XML_UNSAFE');
      attrs.set(aName, val);
      if (aName === 'xmlns') localNs[''] = val;
      else if (aName.startsWith('xmlns:')) localNs[aName.slice(6)] = val;
    }
    const ns = localNs[prefix] ?? '';
    const el: XmlElement = { tag: local, ns, prefix, attrs, children: [], text: '' };
    if (selfClosing) return el;

    for (;;) {
      if (pos >= len) return err('XML_UNSAFE');
      if (src.startsWith('</', pos)) {
        pos += 2;
        const cStart = pos;
        while (pos < len && src[pos] !== '>') pos++;
        if (pos >= len) return err('XML_UNSAFE');
        const close = src.slice(cStart, pos).trim();
        pos++;
        if (close !== qname) return err('XML_UNSAFE');
        return el;
      }
      if (src.startsWith('<!--', pos)) {
        const end = src.indexOf('-->', pos);
        if (end === -1) return err('XML_UNSAFE');
        pos = end + 3;
        continue;
      }
      if (src.startsWith('<![CDATA[', pos)) {
        const end = src.indexOf(']]>', pos);
        if (end === -1) return err('XML_UNSAFE');
        el.text += src.slice(pos + 9, end);
        pos = end + 3;
        continue;
      }
      if (src[pos] === '<') {
        const childOrErr = parseElement(depth + 1, localNs);
        if ('ok' in childOrErr) return childOrErr;
        el.children.push(childOrErr);
        continue;
      }
      // text run
      const tStart = pos;
      while (pos < len && src[pos] !== '<') pos++;
      const decoded = decodeEntities(src.slice(tStart, pos));
      if (decoded === null) return err('XML_UNSAFE');
      el.text += decoded;
    }
  };

  // Skip prolog, PIs, comments, whitespace.
  for (;;) {
    while (pos < len && /\s/.test(src[pos]!)) pos++;
    if (src.startsWith('<?', pos)) {
      const end = src.indexOf('?>', pos);
      if (end === -1) return err('XML_UNSAFE');
      pos = end + 2;
      continue;
    }
    if (src.startsWith('<!--', pos)) {
      const end = src.indexOf('-->', pos);
      if (end === -1) return err('XML_UNSAFE');
      pos = end + 3;
      continue;
    }
    break;
  }
  const rootOrErr = parseElement(0, {});
  if ('ok' in rootOrErr) return rootOrErr;
  return { ok: true, root: rootOrErr };
}

export function findChildren(el: XmlElement, local: string): XmlElement[] {
  return el.children.filter((c) => c.tag === local);
}

export function findDescendants(el: XmlElement, local: string, out: XmlElement[] = []): XmlElement[] {
  for (const c of el.children) {
    if (c.tag === local) out.push(c);
    findDescendants(c, local, out);
  }
  return out;
}

export function textOf(el: XmlElement): string {
  let s = el.text;
  for (const c of el.children) s += textOf(c);
  return s;
}
