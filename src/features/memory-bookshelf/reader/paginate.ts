/**
 * 책 조판 (순수 함수)
 *
 * 구성: [속표지(오른쪽)] [판권·헌사(왼쪽)] [차례…] [본문…] [마지막 쪽] — 앞·뒤 면지는 표지 안쪽에 붙어 있다.
 * - 짝수 index = 오른쪽 쪽(recto), 홀수 = 왼쪽 쪽(verso). 본문은 오른쪽 쪽에서 시작한다.
 * - 원문은 줄바꿈 위치만 정하고 글자를 바꾸지 않는다 (각 줄에 원래 연결 문자를 기록 → 검증 시 복원 가능).
 * - 기록마다 새 쪽에서 시작하고, 이어지는 쪽에는 날짜·작성자 머리글을 단다.
 */
import type { BookContent, ContentBlock, FontRole, PageItem, PaginatedBook, ReaderPage, ReaderPhoto, ReaderRecord, TocEntry, AuthorKey, InkTone, TextHighlight } from './types';
import { ROLE_SPECS, PAGE_MARGIN } from './fonts';
import type { ReaderCopy } from './readerCopy';

export type Measurer = (text: string, role: FontRole) => number;

export interface PaginateOptions {
  /** 논리 쪽 크기 (폭 1000 권장) */
  pageW: number;
  pageH: number;
  measure: Measurer;
  copy: ReaderCopy;
}

export interface WrappedLine {
  text: string;
  /** 앞 줄과 이어 붙일 때 사이에 있던 원문 문자 (공백 또는 '') */
  join: string;
}

const SPACE_RE = /^\s+$/;

/**
 * 한 문단을 폭에 맞춰 줄로 나눈다.
 * 띄어쓰기 단위로 끊고, 한 단어가 줄보다 길면(긴 URL·붙여 쓴 한글) 글자 단위로 끊는다.
 */
export function wrapText(text: string, maxW: number, role: FontRole, measure: Measurer, breakAll = false): WrappedLine[] {
  if (text === '') return [{ text: '', join: '' }];
  const tokens = breakAll ? Array.from(text) : (text.match(/\s+|\S+/g) ?? [text]);
  const lines: WrappedLine[] = [];
  let cur = '';
  let curJoin = '';
  let ws = '';
  const fits = (s: string) => measure(s, role) <= maxW;
  const pushLine = (nextJoin: string) => {
    lines.push({ text: cur, join: curJoin });
    curJoin = nextJoin;
    cur = '';
  };
  const charBreak = (word: string) => {
    for (const ch of Array.from(word)) {
      if (cur === '' || fits(cur + ch)) cur += ch;
      else {
        pushLine('');
        cur = ch;
      }
    }
  };
  for (const tok of tokens) {
    if (!breakAll && SPACE_RE.test(tok)) {
      // 문단 맨 앞 공백은 그대로 첫 줄에 둔다
      if (lines.length === 0 && cur === '') cur += tok;
      else ws += tok;
      continue;
    }
    const cand = cur + ws + tok;
    if (fits(cand)) {
      cur = cand;
      ws = '';
      continue;
    }
    if (cur.trim() === '') {
      // 줄이 비어 있는데도 안 들어가는 긴 단어
      cur += ws;
      ws = '';
      charBreak(tok);
      continue;
    }
    pushLine(ws);
    ws = '';
    if (fits(tok)) cur = tok;
    else charBreak(tok);
  }
  cur += ws;
  lines.push({ text: cur, join: curJoin });
  return lines;
}

/** 폭을 넘으면 말줄임 (차례 전용 — 본문에는 쓰지 않는다) */
export function ellipsize(text: string, maxW: number, role: FontRole, measure: Measurer): string {
  if (measure(text, role) <= maxW) return text;
  const chars = Array.from(text);
  let lo = 0;
  let hi = chars.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (measure(chars.slice(0, mid).join('') + '…', role) <= maxW) lo = mid;
    else hi = mid - 1;
  }
  return chars.slice(0, lo).join('').trimEnd() + '…';
}

function hash01(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 10000;
}

const tone = (a: AuthorKey | null | undefined): InkTone => (a === 'me' ? 'me' : a === 'partner' ? 'partner' : 'ink');

export function paginateBook(book: BookContent, o: PaginateOptions): PaginatedBook {
  const { pageW: W, pageH: H, measure, copy: c } = o;
  const M = PAGE_MARGIN;
  const cw = W - M.inner - M.outer;
  const bottomY = H - M.bottom;
  const pages: ReaderPage[] = [];
  const LH = (r: FontRole) => ROLE_SPECS[r].lh;

  const makePage = (role: ReaderPage['role']): ReaderPage => {
    const index = pages.length;
    const p: ReaderPage = { index, side: index % 2 === 0 ? 'recto' : 'verso', role, folio: null, items: [], hits: [], recordIds: [], plain: '' };
    pages.push(p);
    return p;
  };
  const x0Of = (p: ReaderPage) => (p.side === 'recto' ? M.inner : M.outer);

  // ── 1) 속표지 · 판권 ──
  {
    const p = makePage('title');
    const x = x0Of(p);
    p.items.push({ t: 'mark', x: x + cw / 2, y: H * 0.2, style: 'kind', size: 70 });
    let y = H * 0.3;
    for (const l of wrapText(book.title, cw, 'titleBig', measure)) {
      p.items.push({ t: 'text', x, y, w: cw, text: l.text, role: 'titleBig', align: 'center', tone: 'ink' });
      y += LH('titleBig');
    }
    p.items.push({ t: 'rule', x: x + cw * 0.3, y: y + 22, w: cw * 0.4, style: 'ornament' });
    y += 70;
    p.items.push({ t: 'text', x, y, w: cw, text: book.monthTitle, role: 'titleSub', align: 'center', tone: 'accent' });
    y += LH('titleSub') + 8;
    p.items.push({ t: 'text', x, y, w: cw, text: c.subtitle(book.kind), role: 'meta', align: 'center', tone: 'muted' });
    p.items.push({ t: 'text', x, y: H * 0.72, w: cw, text: c.names(book.names.me, book.names.partner), role: 'titleSub', align: 'center', tone: 'ink' });
    p.items.push({ t: 'text', x, y: H * 0.72 + LH('titleSub') + 6, w: cw, text: c.onlyOne, role: 'meta', align: 'center', tone: 'faint' });
    p.plain = [book.title, book.monthTitle, c.subtitle(book.kind), c.names(book.names.me, book.names.partner)].join('\n');
  }
  {
    const p = makePage('colophon');
    const x = x0Of(p);
    const text = book.records.length ? c.colophon(book.records.length, book.names.me, book.names.partner) : c.colophonEmpty;
    let y = H * 0.62;
    const lines = text.split('\n').flatMap((para) => wrapText(para, cw, 'meta', measure));
    for (const l of lines) {
      p.items.push({ t: 'text', x, y, w: cw, text: l.text, role: 'meta', align: 'center', tone: 'muted' });
      y += LH('meta');
    }
    p.items.push({ t: 'rule', x: x + cw * 0.42, y: y + 24, w: cw * 0.16, style: 'short' });
    p.plain = text;
  }

  // ── 2) 차례 자리 확보 (쪽 수는 항목 수로 정해진다) ──
  const tocHeadH = 150;
  const tocRowH = LH('toc');
  const tocCap0 = Math.floor((bottomY - M.top - tocHeadH) / tocRowH);
  const tocCap = Math.floor((bottomY - M.top) / tocRowH);
  const nEntries = Math.max(1, book.records.length);
  const tocPages = nEntries <= tocCap0 ? 1 : 1 + Math.ceil((nEntries - tocCap0) / tocCap);
  const tocStart = pages.length;
  for (let i = 0; i < tocPages; i++) makePage('toc');
  if (pages.length % 2 === 1) makePage('blank');
  const bodyStart = pages.length;

  // ── 3) 본문 ──
  let page: ReaderPage = null as unknown as ReaderPage;
  let y = 0;
  let running = '';
  let curRec: ReaderRecord | null = null;
  const fits = (h: number) => y + h <= bottomY + 0.5;
  const newPage = (cont: boolean, role: ReaderPage['role'] = 'body') => {
    page = makePage(role);
    y = M.top;
    if (cont && running) {
      page.items.push({ t: 'text', x: x0Of(page), y: M.top - 62, w: cw, text: running, role: 'running', align: 'left', tone: 'faint' });
    }
    if (curRec) page.recordIds.push(curRec.id);
  };
  const add = (it: PageItem) => {
    page.items.push(it);
    if (curRec && !page.recordIds.includes(curRec.id)) page.recordIds.push(curRec.id);
  };
  const plain: Map<number, string[]> = new Map();
  const say = (s: string) => {
    const arr = plain.get(page.index) ?? [];
    arr.push(s);
    plain.set(page.index, arr);
  };

  /** 여러 줄 글 (본문·항목·메모). 줄마다 쪽 넘김 */
  const flowText = (text: string, role: FontRole, t: InkTone, indent: number, blk: number, src: boolean, highlights?: TextHighlight[]) => {
    const paras = text.split('\n');
    let offset = 0;
    const lh = LH(role);
    paras.forEach((para, pi) => {
      const lines = wrapText(para, cw - indent, role, measure);
      // 빈 줄(문단 사이)은 반 줄 높이로 — 원문의 빈 줄은 그대로 두되 지나치게 벌어지지 않게
      const h = para === '' ? lh * 0.55 : lh;
      lines.forEach((l, li) => {
        if (!fits(h)) newPage(true);
        offset += l.join.length;
        const lineMarks = highlights?.flatMap(({ start, end, color }) => {
          const left = Math.max(0, start - offset);
          const right = Math.min(l.text.length, end - offset);
          return left < right ? [{ start: left, end: right, color }] : [];
        });
        const start = offset;
        offset += l.text.length;
        add({ t: 'text', highlights: lineMarks?.length ? lineMarks : undefined, x: x0Of(page) + indent, y, w: cw - indent, text: l.text, role, align: 'left', tone: t, src: src && curRec ? { rec: curRec.id, blk, para: pi, join: li === 0 ? '' : l.join, start } : undefined });
        if (l.text.trim()) say(l.text);
        y += h;
      });
      offset += 1;
      if (pi < paras.length - 1) y += lh * 0.12;
    });
  };

  const photoBox = (ph: ReaderPhoto, maxW: number, maxH: number) => {
    const a = ph.aspect && ph.aspect > 0.05 ? ph.aspect : 4 / 3;
    let w = maxW;
    let h = w / a;
    if (h > maxH) {
      h = maxH;
      w = h * a;
    }
    return { w, h };
  };
  const captionLines = (ph: ReaderPhoto, w: number) => (ph.caption ? wrapText(ph.caption, w, 'caption', measure) : []);
  const placePhoto = (ph: ReaderPhoto, w: number, h: number) => {
    const x = x0Of(page) + (cw - w) / 2;
    const tilt = (hash01(ph.id) - 0.5) * 0.035;
    add({ t: 'photo', x, y, w, h, photo: ph, tilt, rec: curRec?.id ?? '' });
    page.hits.push({ kind: 'photo', x, y, w, h, photo: ph });
    say(`[${c.photos}${ph.caption ? `: ${ph.caption}` : ''}]`);
    y += h + 18;
    for (const l of captionLines(ph, cw * 0.86)) {
      add({ t: 'text', x: x0Of(page), y, w: cw, text: l.text, role: 'caption', align: 'center', tone: 'muted' });
      say(l.text);
      y += LH('caption');
    }
    y += 34;
  };

  const block = (b: ContentBlock, bi: number) => {
    switch (b.t) {
      case 'header': {
        const x = x0Of(page);
        add({ t: 'text', x, y, w: cw, text: b.date, role: 'meta', align: 'left', tone: 'muted' });
        if (b.stamp) add({ t: 'text', x, y, w: cw, text: b.stamp, role: 'meta', align: 'right', tone: 'muted' });
        say(b.date);
        y += LH('meta') + 4;
        if (b.authorName && b.author) {
          add({ t: 'mark', x: x + 11, y: y + 21, style: b.author, size: 11 });
          add({ t: 'text', x: x + 32, y, w: cw - 32, text: b.authorName, role: 'author', align: 'left', tone: tone(b.author) });
          say(b.authorName);
          y += LH('author') + 8;
        }
        if (b.title) {
          y += 8;
          for (const l of wrapText(b.title, cw, 'heading', measure)) {
            if (!fits(LH('heading'))) newPage(true);
            add({ t: 'text', x, y, w: cw, text: l.text, role: 'heading', align: 'left', tone: 'ink' });
            say(l.text);
            y += LH('heading');
          }
        }
        add({ t: 'rule', x, y: y + 14, w: cw * 0.24, style: 'ornament' });
        y += 58;
        return;
      }
      case 'question': {
        const pad = 34;
        const lines = wrapText(b.text, cw - pad * 2 - 40, 'question', measure);
        const h = lines.length * LH('question') + pad * 2;
        if (!fits(Math.min(h, LH('question') * 3 + pad * 2))) newPage(true);
        const top = y;
        const x = x0Of(page);
        add({ t: 'box', x, y: top, w: cw, h: Math.min(h, bottomY - top), style: 'question' });
        add({ t: 'text', x: x + pad, y: top + pad, w: 40, text: 'Q.', role: 'question', align: 'left', tone: 'accent' });
        y = top + pad;
        for (const l of lines) {
          if (!fits(LH('question'))) newPage(true);
          add({ t: 'text', x: x0Of(page) + pad + 40, y, w: cw - pad * 2 - 40, text: l.text, role: 'question', align: 'left', tone: 'ink' });
          say(l.text);
          y += LH('question');
        }
        y += pad + 36;
        return;
      }
      case 'section': {
        // 제목만 쪽 끝에 남지 않도록 본문 두 줄과 함께
        if (!fits(LH('section') + 24 + LH('body') * 2)) newPage(true);
        const x = x0Of(page);
        y += 10;
        add({ t: 'mark', x: x + 11, y: y + 24, style: b.author, size: 12 });
        add({ t: 'text', x: x + 34, y, w: cw - 34, text: b.label, role: 'section', align: 'left', tone: tone(b.author) });
        say(b.label);
        y += LH('section');
        add({ t: 'rule', x, y: y + 2, w: cw, style: 'line' });
        y += 26;
        return;
      }
      case 'para':
        flowText(b.text, 'body', 'ink', 0, bi, true, b.highlights);
        y += LH('body') * 0.4;
        return;
      case 'item': {
        if (!fits(LH('item'))) newPage(true);
        add({ t: 'mark', x: x0Of(page) + 12, y: y + 36, style: b.author, size: 7 });
        flowText(b.text, 'item', 'ink', 38, bi, true);
        y += LH('item') * 0.32;
        return;
      }
      case 'note': {
        if (!fits(LH('meta') + LH('note') * 2)) newPage(true);
        const segStart = { page, y };
        add({ t: 'text', x: x0Of(page) + 30, y, w: cw - 30, text: b.label, role: 'meta', align: 'left', tone: 'accent' });
        say(b.label);
        y += LH('meta') + 6;
        flowText(b.text, 'note', 'ink', 30, bi, true);
        // 쪽마다 왼쪽 세로 줄
        const startIdx = pages.indexOf(segStart.page);
        for (let i = startIdx; i <= pages.indexOf(page); i++) {
          const pg = pages[i];
          const sy = i === startIdx ? segStart.y : M.top;
          const ey = pg === page ? y : bottomY;
          pg.items.push({ t: 'box', x: x0Of(pg), y: sy, w: 6, h: ey - sy, style: 'note' });
        }
        y += 30;
        return;
      }
      case 'reaction': {
        const w = cw * 0.64;
        const lines = b.text ? wrapText(`${b.emoji}  ${b.text}`, w - 60, 'note', measure) : [{ text: b.emoji, join: '' }];
        const h = lines.length * LH('note') + LH('author') + 60;
        if (!fits(h)) newPage(true);
        const x = x0Of(page) + cw - w - 10;
        add({ t: 'box', x, y, w, h, style: 'reaction' });
        let yy = y + 30;
        for (const l of lines) {
          add({ t: 'text', x: x + 30, y: yy, w: w - 60, text: l.text, role: 'note', align: 'left', tone: 'ink' });
          say(l.text);
          yy += LH('note');
        }
        add({ t: 'text', x: x + 30, y: yy, w: w - 60, text: c.reactionBy(b.name), role: 'author', align: 'right', tone: 'muted' });
        y += h + 30;
        return;
      }
      case 'link': {
        const lines = wrapText(b.url, cw - 44, 'link', measure, true);
        const h = lines.length * LH('link');
        if (!fits(h)) newPage(true);
        const x = x0Of(page);
        add({ t: 'text', x, y, w: 40, text: '↗', role: 'link', align: 'left', tone: 'link' });
        const top = y;
        for (const l of lines) {
          add({ t: 'text', x: x + 44, y, w: cw - 44, text: l.text, role: 'link', align: 'left', tone: 'link' });
          y += LH('link');
        }
        page.hits.push({ kind: 'link', x, y: top - 6, w: cw, h: y - top + 12, url: b.url });
        say(b.url);
        y += 24;
        return;
      }
      case 'photos': {
        const list = b.photos;
        if (list.length >= 3) {
          // 사진이 많으면 사진 쪽: 한 쪽에 두 장씩, 비율 유지
          let i = 0;
          while (i < list.length) {
            const usedTop = y > M.top + 4;
            if (usedTop) newPage(true, 'photos');
            else if (page.role === 'body' && page.items.length === 0) page.role = 'photos';
            const availH = bottomY - y;
            const slots = Math.min(2, list.length - i);
            const slotH = (availH - (slots - 1) * 30) / slots;
            for (let k = 0; k < slots; k++) {
              const ph = list[i + k];
              const capH = captionLines(ph, cw * 0.86).length * LH('caption');
              const { w, h } = photoBox(ph, cw * 0.92, slotH - capH - 52);
              placePhoto(ph, w, h);
            }
            i += slots;
            if (i < list.length) y = bottomY + 1; // 다음 사진 쪽으로
          }
          return;
        }
        for (const ph of list) {
          const capH = captionLines(ph, cw * 0.86).length * LH('caption');
          let { w, h } = photoBox(ph, cw * 0.86, (bottomY - M.top) * 0.52);
          const need = h + capH + 52;
          if (!fits(need)) {
            const room = bottomY - y - capH - 52;
            const minH = (bottomY - M.top) * 0.3;
            if (room >= minH) {
              ({ w, h } = photoBox(ph, cw * 0.86, room));
            } else {
              newPage(true);
            }
          }
          placePhoto(ph, w, h);
        }
        return;
      }
      case 'sealed': {
        const lines = wrapText(b.body, cw * 0.72, 'sealedBody', measure);
        const h = 150 + LH('sealedTitle') + lines.length * LH('sealedBody') + 50;
        if (!fits(h)) newPage(true);
        const x = x0Of(page);
        add({ t: 'box', x: x + cw * 0.06, y, w: cw * 0.88, h, style: 'sealed' });
        add({ t: 'mark', x: x + cw / 2, y: y + 82, style: 'seal', size: 46 });
        let yy = y + 148;
        add({ t: 'text', x, y: yy, w: cw, text: b.title, role: 'sealedTitle', align: 'center', tone: 'ink' });
        say(b.title);
        yy += LH('sealedTitle');
        for (const l of lines) {
          add({ t: 'text', x: x + cw * 0.14, y: yy, w: cw * 0.72, text: l.text, role: 'sealedBody', align: 'center', tone: 'muted' });
          say(l.text);
          yy += LH('sealedBody');
        }
        y += h + 30;
        return;
      }
    }
  };

  const startOf = new Map<string, number>();
  for (const rec of book.records) {
    curRec = null;
    newPage(false);
    curRec = rec;
    page.recordIds.push(rec.id);
    startOf.set(rec.id, page.index);
    const head = rec.blocks.find((b) => b.t === 'header') as Extract<ContentBlock, { t: 'header' }> | undefined;
    running = [rec.tocDate, head?.authorName ?? head?.title ?? rec.tocTitle, c.continued].filter(Boolean).join(' · ');
    rec.blocks.forEach((b, bi) => block(b, bi));
  }
  curRec = null;
  running = '';

  // ── 4) 마지막 쪽 ──
  {
    const p = makePage('end');
    const x = x0Of(p);
    p.items.push({ t: 'rule', x: x + cw * 0.3, y: H * 0.36, w: cw * 0.4, style: 'ornament' });
    p.items.push({ t: 'text', x, y: H * 0.4, w: cw, text: c.end, role: 'end', align: 'center', tone: 'accent' });
    let yy = H * 0.4 + LH('end') + 24;
    const msg = book.status === 'IN_PROGRESS' ? c.endInProgress : c.endDone;
    for (const para of msg.split('\n')) {
      for (const l of wrapText(para, cw, 'meta', measure)) {
        p.items.push({ t: 'text', x, y: yy, w: cw, text: l.text, role: 'meta', align: 'center', tone: 'muted' });
        yy += LH('meta');
      }
    }
    p.plain = `${c.end}\n${msg}`;
  }
  if (pages.length % 2 === 1) makePage('blank');

  // ── 5) 쪽 번호 · 차례 ──
  let lastFolio = 0;
  for (const p of pages) {
    if (p.index >= bodyStart && p.role !== 'blank') {
      p.folio = p.index - bodyStart + 1;
      lastFolio = p.folio;
      p.items.push({ t: 'text', x: x0Of(p), y: H - M.bottom + 58, w: cw, text: String(p.folio), role: 'folio', align: 'center', tone: 'muted' });
    }
    const said = plain.get(p.index);
    if (said) p.plain = said.join('\n');
  }

  const toc: TocEntry[] = book.records.map((r) => {
    const pg = startOf.get(r.id)!;
    return { recordId: r.id, date: r.tocDate, title: r.tocTitle, sealed: r.sealed, page: pg, folio: pg - bodyStart + 1 };
  });
  {
    let pi = tocStart;
    let p = pages[pi];
    let yy = M.top;
    const x = x0Of(p);
    p.items.push({ t: 'text', x, y: yy, w: cw, text: c.toc, role: 'heading', align: 'center', tone: 'ink' });
    p.items.push({ t: 'rule', x: x + cw * 0.38, y: yy + LH('heading') + 12, w: cw * 0.24, style: 'ornament' });
    yy += tocHeadH;
    const lines: string[] = [c.toc];
    if (!toc.length) {
      p.items.push({ t: 'text', x, y: yy, w: cw, text: c.colophonEmpty, role: 'meta', align: 'center', tone: 'muted' });
      lines.push(c.colophonEmpty);
    }
    const dateW = 150;
    const folioW = 70;
    for (const e of toc) {
      if (yy + tocRowH > bottomY + 0.5) {
        p.plain = lines.join('\n');
        lines.length = 0;
        pi++;
        p = pages[pi];
        yy = M.top;
      }
      const px = x0Of(p);
      const title = ellipsize(e.title, cw - dateW - folioW - 30, 'toc', measure);
      p.items.push({ t: 'text', x: px, y: yy, w: dateW, text: e.date, role: 'tocDate', align: 'left', tone: 'muted' });
      p.items.push({ t: 'text', x: px + dateW, y: yy, w: cw - dateW - folioW - 30, text: title, role: 'toc', align: 'left', tone: e.sealed ? 'muted' : 'ink' });
      p.items.push({ t: 'rule', x: px + dateW + Math.min(measure(title, 'toc'), cw - dateW - folioW - 30) + 14, y: yy + 42, w: Math.max(0, cw - dateW - folioW - Math.min(measure(title, 'toc'), cw - dateW - folioW - 30) - 30), style: 'dots' });
      p.items.push({ t: 'text', x: px + cw - folioW, y: yy, w: folioW, text: String(e.folio), role: 'toc', align: 'right', tone: 'ink' });
      p.hits.push({ kind: 'toc', x: px, y: yy, w: cw, h: tocRowH, page: e.page, recordId: e.recordId });
      lines.push(`${e.date} ${title} ${e.folio}`);
      yy += tocRowH;
    }
    p.plain = lines.join('\n');
  }

  return { pages, toc, bodyStart, lastFolio, pageW: W, pageH: H };
}

/** 쪽 → 그 쪽이 보이는 펼침면 번호 (펼침면 0 = [앞 면지 | 0쪽]) */
export const spreadOfPage = (pageIndex: number) => Math.floor((pageIndex + 1) / 2);
/** 펼침면 수 = (쪽 수 + 면지 2) / 2 */
export const spreadCount = (pages: number) => (pages + 2) / 2;
/** 펼침면의 왼쪽·오른쪽 쪽 index (-1 = 앞 면지, pages = 뒤 면지) */
export const spreadPages = (spread: number) => ({ left: spread * 2 - 1, right: spread * 2 });
