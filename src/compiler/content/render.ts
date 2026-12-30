/**
 * A text as the page shows it, and as a reader without a browser gets it. Both are made of the text as it is written
 * with the places changed that its scan found: Bun's own Markdown reader does the rest of the one, and the other is
 * Markdown still.
 */
import type { TextProblem } from './front-matter.js';
import { highlighted } from './highlight.js';
import { decoded, type ComponentUse, type Scan, type WrittenAddress } from './scan.js';

/** A heading of a text, for a list of its contents */
export interface Heading {
  id: string;
  text: string;
  /** 2 for `##`, down to 6 */
  level: number;
}

/** What the page puts into the document: HTML, with an element for each component of the app in it */
export interface Body {
  html: string;
  /** The components, in the order of their elements: each with its props, and what stands between its tags */
  parts?: Part[];
}
export type Part = [component: string, props: Record<string, unknown>, children?: Body];

export interface Rendered {
  body: Body;
  headings: Heading[];
  /** Every id in it that a link may name */
  ids: Set<string>;
}

/** The size of an image in pixels */
export interface Size {
  width: number;
  height: number;
}

interface Edit {
  start: number;
  end: number;
  text: string;
}

const edited = (text: string, from: number, edits: Edit[]): string => {
  let result = '';
  let at = from;
  for (const { start, end, text: replacement } of edits.sort((a, b) => a.start - b.start || a.end - b.end)) {
    // In what another edit has taken away
    if (start < at) continue;
    result += text.slice(at, start) + replacement;
    at = end;
  }
  return result + text.slice(at);
};

/** HTML as the text a reader sees */
export const textOf = (html: string): string =>
  decoded(html.replace(/<[^>]*>/g, ''))
    .replace(/\s+/g, ' ')
    .trim();

const toHtml = (markdown: string): string => Bun.markdown.html(markdown, { autolinks: true });

/** The `# Title` that a text starts with, and where it is; undefined for a text that starts with anything else */
export const leadingTitle = (
  text: string,
  { visible, fences }: Scan,
  from: number,
): (Edit & { title: string }) | undefined => {
  const lead = from + /^\s*/.exec(visible.slice(from))![0].length;
  if (fences[0] && fences[0].start < lead) return undefined;
  const lineEnd = (at: number): number => (text.indexOf('\n', at) + 1 || text.length + 1) - 1;
  const end = lineEnd(lead);
  const line = text.slice(lead, end);
  const heading = /^#[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/.exec(line);
  if (heading) return { start: lead, end, text: '', title: textOf(toHtml(heading[1]!)) };
  const under = text.slice(end + 1, lineEnd(end + 1));
  if (line.trim() === '' || !/^=+[ \t]*$/.test(under)) return undefined;
  return { start: lead, end: end + 1 + under.length, text: '', title: textOf(toHtml(line.trim())) };
};

/** Signs that no text has, around the number of a component in a line and around the id of a heading */
const OPEN = '\uE000';
const CLOSE = '\uE001';

/** What the scan found, written for Bun's reader: numbers for the components and for the blocks of code */
const forReader = (scan: Scan): Edit[] => [
  ...scan.fences.map(({ start, end }, i) => ({ start, end, text: `thane-${i}` })),
  ...scan.comments.map(({ start, end }) => ({ start, end, text: '' })),
  ...scan.ids.map(({ start, end, id }) => ({ start, end, text: `${OPEN}#${id}${CLOSE}` })),
  ...scan.components.flatMap((use, i) => componentEdits(use, i, scan)),
];

const componentEdits = ({ start, end, closing, block, prefix }: ComponentUse, i: number, { visible }: Scan): Edit[] => {
  // A comment on a line of its own is a block, and ends with that line: what stands below it is Markdown again
  const mark = (name: string): string => (block ? `<!--thane:${name}-->` : `${OPEN}${name}${CLOSE}`);
  if (!closing) return [{ start, end, text: mark(`${i}`) + mark(`/${i}`) }];
  const lineEnd = visible.indexOf('\n', end);
  const goesOn = block && lineEnd !== end;
  const lineStart = visible.lastIndexOf('\n', closing.start - 1) + 1;
  const comesAfter =
    block && /[^\s>]/.test(visible.slice(Math.max(lineStart, end), closing.start) || (lineStart > end ? '' : 'x'));
  return [
    { start, end, text: mark(`${i}`) + (goesOn ? `\n${prefix}` : '') },
    { ...closing, text: (comesAfter ? `\n${prefix}` : '') + mark(`/${i}`) },
  ];
};

const CALLOUTS = new Map([
  ['NOTE', 'Note'],
  ['TIP', 'Tip'],
  ['IMPORTANT', 'Important'],
  ['WARNING', 'Warning'],
  ['CAUTION', 'Caution'],
]);

/** What is wrong with the first line of a quote: `> [!DANGER]` */
export const calloutProblems = (scan: Scan): TextProblem[] =>
  [...scan.visible.matchAll(/^[ \t>]*>[ \t]*\[!([A-Za-z]+)\][ \t]*$/gm)]
    .filter(([, name]) => !CALLOUTS.has(name!.toUpperCase()))
    .map(({ index, 0: line, 1: name }) => ({
      message: `\`[!${name}]\` is no kind of note, and the quote would show it as it is written.`,
      fix: 'Write `[!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]` or `[!CAUTION]`.',
      at: index + line.indexOf('['),
    }));

/** The id of a heading, as GitHub makes it: `What's new?` is `whats-new` */
const slug = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, '')
    .trim()
    .replace(/\s/g, '-');

const TOKEN = /<!--[\s\S]*?-->|<\/?[A-Za-z](?:[^>"']|"[^"]*"|'[^']*')*>|[^<]+|</g;
/** The id a heading is given, as `forReader` writes it */
const HEADING_ID = /\s*\uE000#([^\uE001]*)\uE001/;
const nameOf = (tag: string): string => /^<\/?([^\s/>]+)/.exec(tag)![1]!.toLowerCase();
const attribute = (tag: string, name: string): string | undefined => {
  const found = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag);
  return found ? decoded(found[1] ?? found[2]!) : undefined;
};
const withAttributes = (tag: string, attributes: string): string => tag.replace(/\s*\/?>$/, `${attributes}>`);
const escaped = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

interface RenderOptions {
  /** Edits for the addresses in the text, and for the title that is taken out of it */
  edits: Edit[];
  sizes: ReadonlyMap<string, Size>;
}

/** The text from `from` on as HTML, with a tag of its name for each component in it: `<SalesChart data-thane-part>` */
export const render = (text: string, from: number, scan: Scan, options: RenderOptions): Rendered => {
  const source = edited(text, from, [...forReader(scan), ...options.edits]);
  const html = toHtml(source)
    .replace(/\uE000(\/?\d+)\uE001/g, '<!--thane:$1-->')
    // A component that is all of a paragraph is no part of a line
    .replace(/<p>((?:\s*<!--thane:(\d+)-->\s*<!--thane:\/\2-->)+)\s*<\/p>/g, '$1');

  const headings: Heading[] = [];
  const ids = new Set<string>();
  let images = 0;

  /** The parts that are open: the text's own, and those of the components whose tags are not closed yet */
  const open: { html: string[]; parts: Part[]; component: number }[] = [{ html: [], parts: [], component: -1 }];
  const bodyOf = ({ html, parts }: (typeof open)[number]): Body => {
    const body = { html: html.join('').trim() };
    return parts.length > 0 ? { ...body, parts } : body;
  };
  const put = (piece: string): void => void open.at(-1)!.html.push(piece);

  const tokens = html.match(TOKEN) ?? [];
  /** For each quote that is open, whether it is a note */
  const quotes: boolean[] = [];
  /** The pieces up to the closing tag, which are taken with it */
  const until = (closing: string, from: number): { inner: string[]; end: number } => {
    let end = from;
    while (end < tokens.length && tokens[end]!.toLowerCase() !== closing) end++;
    return { inner: tokens.slice(from, end), end };
  };

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!;
    if (token[0] !== '<' || token === '<') {
      put(token.replace(HEADING_ID, ''));
      continue;
    }
    const component = /^<!--thane:(\/?)(\d+)-->$/.exec(token);
    if (component) {
      const number = Number(component[2]);
      if (!component[1]) {
        open.push({ html: [], parts: [], component: number });
      } else if (open.at(-1)!.component === number) {
        const { name, props } = scan.components[number]!;
        const children = bodyOf(open.pop()!);
        put(`<${name} data-thane-part></${name}>`);
        open.at(-1)!.parts.push(children.html ? [name, props, children] : [name, props]);
      }
      continue;
    }
    if (token.startsWith('<!--')) continue;
    const name = nameOf(token);
    const closes = token[1] === '/';
    const id = closes ? undefined : attribute(token, 'id');
    if (id) ids.add(id);

    const heading = !closes && /^h([1-6])$/.exec(name);
    if (heading) {
      const inner = until(`</${name}>`, i + 1).inner.join('');
      const shown = textOf(inner.replace(HEADING_ID, ''));
      const given = id ?? HEADING_ID.exec(inner)?.[1];
      const base = given ?? (slug(shown) || 'section');
      let own = base;
      for (let n = 1; !given && ids.has(own); n++) own = `${base}-${n}`;
      ids.add(own);
      headings.push({ id: own, text: shown, level: Number(heading[1]) });
      put(id ? token : withAttributes(token, ` id="${escaped(own)}"`));
      continue;
    }

    const fence =
      name === 'code' && !closes
        ? /^thane-(\d+)$/.exec(attribute(token, 'class')?.replace('language-', '') ?? '')
        : null;
    if (fence) {
      const { language, title, marked } = scan.fences[Number(fence[1])]!;
      const { inner, end } = until('</code>', i + 1);
      // The `<pre>` before it, and the one after
      open.at(-1)!.html.pop();
      const code = highlighted(decoded(inner.join('')), language, marked);
      const pre = `<pre tabindex="0"><code${language ? ` class="language-${escaped(language)}"` : ''}>${code}</code></pre>`;
      put(title ? `<figure class="code"><figcaption>${escaped(title)}</figcaption>${pre}</figure>` : pre);
      i = end + 1;
      continue;
    }

    if (name === 'blockquote') {
      if (closes) {
        put(quotes.pop() ? '</div>' : token);
        continue;
      }
      const first = /^\s*$/.test(tokens[i + 1] ?? 'x') ? i + 2 : i + 1;
      const kind = tokens[first] === '<p>' ? /^\[!([A-Za-z]+)\][ \t]*(?:\n|$)/.exec(tokens[first + 1] ?? '') : null;
      const label = kind && CALLOUTS.get(kind[1]!.toUpperCase());
      quotes.push(!!label);
      if (!label) {
        put(token);
        continue;
      }
      put(`<div class="callout callout-${label.toLowerCase()}" role="note">\n<p class="callout-title">${label}</p>\n`);
      const rest = tokens[first + 1]!.slice(kind![0].length);
      // Nothing else in the paragraph: it goes
      if (!rest && tokens[first + 2] === '</p>') i = first + 2;
      else {
        put('<p>');
        put(rest);
        i = first + 1;
      }
      continue;
    }

    if (name === 'img' && !closes) {
      const size = options.sizes.get(attribute(token, 'src') ?? '');
      const has = (attributeName: string): boolean => attribute(token, attributeName) !== undefined;
      const sized = size && !has('width') && !has('height') ? ` width="${size.width}" height="${size.height}"` : '';
      // The first one may be on screen as the page opens
      const lazy = images++ > 0 && !has('loading') ? ' loading="lazy"' : '';
      put(withAttributes(token, sized + lazy));
      continue;
    }
    put(token);
  }
  return { body: bodyOf(open[0]!), headings, ids };
};

const PART = /<([A-Z]\w*) data-thane-part><\/\1>/g;

/** A body as the app gets it, with the element that each component is mounted in */
export const withElements = ({ html, parts }: Body, elementOf: (component: string) => string): Body => ({
  html: html.replace(PART, (_, name: string) => `<${elementOf(name)} data-thane-part></${elementOf(name)}>`),
  ...(parts && {
    parts: parts.map(([name, props, children]): Part =>
      children ? [name, props, withElements(children, elementOf)] : [name, props],
    ),
  }),
});

/** A body as a reader without JavaScript gets it: what stands in a component is there, and the component is not */
export const plainHtml = ({ html, parts = [] }: Body): string => {
  let next = 0;
  return html.replace(PART, () => {
    const children = parts[next++]![2];
    return children ? plainHtml(children) : '';
  });
};

/** Takes the comments out of a text. One that stands between empty lines goes with those below it */
const withoutComments = (text: string, comments: Scan['comments']): Edit[] => {
  /** Where the text goes on after the last one that went with its lines */
  let goesOn = 0;
  return comments.map(({ start, end }) => {
    const line = text.lastIndexOf('\n', start - 1) + 1;
    const above = line === 0 ? 0 : text.lastIndexOf('\n', line - 2) + 1;
    const emptyBelow = /[ \t]*\n(?:[ \t]*\n)*/y;
    emptyBelow.lastIndex = end;
    const stands = text.slice(Math.max(above, goesOn), start).trim() === '' && emptyBelow.test(text);
    if (stands) goesOn = emptyBelow.lastIndex;
    return { start, end: stands ? goesOn : end, text: '' };
  });
};

/** The components of a text that are in no other one */
export const outerComponents = ({ components }: Scan): ComponentUse[] => {
  let end = 0;
  return components.filter((use) => {
    if (use.start < end) return false;
    end = use.closing?.end ?? use.end;
    return true;
  });
};

/**
 * Puts what each component shows in its place, as Markdown. One that shows nothing to read, a game or a form, stays as it
 * is written: its name says that something is there.
 */
export const componentEditsFor = (text: string, scan: Scan, shown: readonly string[]): Edit[] => {
  const outer = outerComponents(scan);
  // The page shows the text another way than once
  if (outer.length !== shown.length) return [];
  return outer.flatMap(({ start, end, closing, block, prefix }, i) => {
    if (!shown[i]) return [];
    if (!block) return [{ start, end: closing?.end ?? end, text: shown[i].replace(/\\?\n+/g, ' ') }];
    const after = closing?.end ?? end;
    // A paragraph right above or below it is no part of it
    const above = /\n[ \t>]*[^\s>][^\n]*\n[ \t>]*$/.test(`\n${text.slice(0, start)}`) ? `\n${prefix}` : '';
    const below = /^[ \t]*\n[ \t>]*[^\s>]/.test(text.slice(after)) ? `\n${prefix}` : '';
    return [{ start, end: after, text: above + shown[i].replace(/\n/g, `\n${prefix}`) + below }];
  });
};

/** The text from `from` on as Markdown, for a reader without a browser: without the author's notes and the ids */
export const markdownOf = (text: string, from: number, scan: Scan, edits: Edit[]): string =>
  edited(text, from, [
    ...withoutComments(text, scan.comments),
    ...scan.ids.map(({ start, end }) => ({ start, end, text: '' })),
    ...edits,
  ]).trim();

/** The edit that writes another address in the place of one in a text */
export const addressEdit = ({ start, end }: WrittenAddress, address: string): Edit => ({
  start,
  end,
  // What ends an address in Markdown, or is an escape in one
  text: address.replace(
    /[\s()<>"'\\]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`,
  ),
});
