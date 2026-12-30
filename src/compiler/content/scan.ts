/**
 * A text as it is written, read for what Markdown does not know or does not tell the place of: its blocks of code
 * with what stands after their language, the components in it, the ids given to headings, its links, and what a
 * reader would not see. Every place is an offset in the text, which is where an error points.
 */
import { snippet } from '../errors.js';
import type { TextProblem } from './front-matter.js';

/** A block of code between two fences */
export interface Fence {
  language: string;
  /** What stands above the code: ```ts title="src/main.ts" */
  title: string | undefined;
  /** The numbers of the lines that are marked: ```ts {2,4-6} */
  marked: ReadonlySet<number>;
  /** Of the words after the opening fence */
  start: number;
  end: number;
}

/** The tag of a component in a text */
export interface ComponentTag {
  name: string;
  start: number;
  end: number;
  /** Written `<Chart />`, with nothing in it */
  closed: boolean;
  props: Record<string, unknown>;
  /** Where each prop is written */
  places: Record<string, number>;
}

/** A component in a text, from its opening tag to its closing one */
export interface ComponentUse extends ComponentTag {
  /** The closing tag: undefined for `<Chart />` */
  closing: { start: number; end: number } | undefined;
  /** It is a block of its own, and no part of a line */
  block: boolean;
  /** What stands before its opening tag in the line, as the lines after it have it: a quote's `>`, a list's indent */
  prefix: string;
}

/** Where a link or an image names its address */
export interface WrittenAddress {
  /** As Markdown means it, without its escapes */
  address: string;
  image: boolean;
  start: number;
  end: number;
}

export interface Scan {
  /** The text with a space for every character of code and of a comment */
  visible: string;
  fences: Fence[];
  comments: { start: number; end: number }[];
  components: ComponentUse[];
  addresses: WrittenAddress[];
  /** An id that a heading is given, `## Install {#setup}`, with the space before it */
  ids: { id: string; start: number; end: number }[];
  problems: TextProblem[];
}

/** What a line of a list or a quote starts with, before its text */
const CONTAINER = /^(?:[ \t]|>|[-*+](?=[ \t])|\d{1,9}[.)](?=[ \t]))*/;
const FENCE = /^(`{3,}|~{3,})(.*)$/;

const blank = (text: string): string => text.replace(/[^\n]/g, ' ');

/** The numbers of `{2,4-6}` */
const linesOf = (list: string): Set<number> => {
  const lines = new Set<number>();
  for (const [, from, to = from] of list.matchAll(/(\d+)(?:-(\d+))?/g)) {
    for (let line = Number(from); line <= Number(to) && lines.size < 10_000; line++) lines.add(line);
  }
  return lines;
};

/** The text without its code, and its fences */
const readCode = (text: string, from: number, problems: TextProblem[]): { visible: string; fences: Fence[] } => {
  const fences: Fence[] = [];
  const kept = [...blank(text.slice(0, from))];
  let open: { mark: string; length: number; quoted: boolean; start: number } | undefined;
  /** The lines of one paragraph, in which a piece of code may go on from one line to the next */
  let paragraph = '';
  let afterBlank = true;
  let inList = false;

  const endParagraph = (): void => {
    kept.push(withoutInlineCode(paragraph));
    paragraph = '';
  };
  const unclosed = (start: number): void => {
    problems.push({
      message: 'This block of code has no end, and everything below it is shown as code.',
      fix: 'Close it with a line of its own that holds the same signs as the one it starts with.',
      at: start,
    });
  };

  for (let at = from; at < text.length;) {
    const newline = text.indexOf('\n', at);
    const next = newline === -1 ? text.length : newline + 1;
    const line = text.slice(at, next);
    const start = at;
    at = next;
    const lead = CONTAINER.exec(line)![0];
    const rest = line.slice(lead.length).trimEnd();

    // A quote ends with its last line, and so does a block of code in it
    if (open?.quoted && !/^\s*>/.test(line)) {
      unclosed(open.start);
      open = undefined;
    }
    if (open) {
      const closing = FENCE.exec(rest);
      if (closing && closing[1]![0] === open.mark && closing[1]!.length >= open.length && !closing[2]!.trim()) {
        open = undefined;
      }
      kept.push(blank(line));
      continue;
    }
    const fence = FENCE.exec(rest);
    if (fence && !(fence[1]![0] === '`' && fence[2]!.includes('`'))) {
      endParagraph();
      const info = fence[2]!;
      const infoStart = start + lead.length + fence[1]!.length;
      fences.push({
        language: /^\s*([^\s{]*)/.exec(info)![1]!.toLowerCase(),
        title: /\btitle=(?:"([^"]*)"|'([^']*)')/
          .exec(info)
          ?.slice(1)
          .find((title) => title !== undefined),
        marked: linesOf(/\{([\d,\s-]+)\}/.exec(info)?.[1] ?? ''),
        start: infoStart,
        end: infoStart + info.length,
      });
      open = { mark: fence[1]![0]!, length: fence[1]!.length, quoted: lead.includes('>'), start: start + lead.length };
      kept.push(blank(line));
      afterBlank = false;
      continue;
    }
    if (rest === '') {
      endParagraph();
      kept.push(line);
      afterBlank = true;
      continue;
    }
    if (/[-*+\d]/.test(lead)) inList = true;
    else if (!/^[ \t]/.test(line)) inList = false;
    // Code by its indent, which no list has
    if (afterBlank && !inList && /^(?: {4}|\t)/.test(line)) {
      endParagraph();
      kept.push(blank(line));
      continue;
    }
    paragraph += line;
    afterBlank = false;
    // A heading is one line
    if (/^#{1,6}(?:\s|$)/.test(rest)) endParagraph();
  }
  endParagraph();
  if (open) unclosed(open.start);
  return { visible: kept.join(''), fences };
};

/** A paragraph with a space for each character of its code: between a run of backticks and the next of its length */
const withoutInlineCode = (paragraph: string): string => {
  let result = '';
  let at = 0;
  for (const run of paragraph.matchAll(/`+/g)) {
    if (run.index < at) continue;
    if (/(?:^|[^\\])(?:\\\\)*\\$/.test(paragraph.slice(at, run.index))) continue;
    const start = run.index + run[0].length;
    const close = [...paragraph.slice(start).matchAll(/`+/g)].find((other) => other[0].length === run[0].length);
    if (!close) continue;
    const end = start + close.index + close[0].length;
    result += paragraph.slice(at, run.index) + blank(paragraph.slice(run.index, end));
    at = end;
  }
  return result + paragraph.slice(at);
};

const ENTITIES: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\xa0' };

/** Text with its entities read: `&amp;` is `&` */
export const decoded = (text: string): string =>
  text.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (whole, hex?: string, decimal?: string, name?: string) => {
    if (name) return ENTITIES[name] ?? whole;
    const code = hex ? parseInt(hex, 16) : Number(decimal);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });

/** Where the braces end that open at `from`, with the texts in them read whole; -1 when they do not */
const endOfBraces = (text: string, from: number): number => {
  let depth = 0;
  for (let i = from; i < text.length; i++) {
    const char = text[i];
    if (char === '"') {
      for (i++; i < text.length && text[i] !== '"'; i++) if (text[i] === '\\') i++;
    } else if (char === '{' || char === '[') depth++;
    else if ((char === '}' || char === ']') && --depth === 0) return i + 1;
  }
  return -1;
};

/** The tag of a component that starts at `start`, or null when it has no end */
const tagAt = (text: string, start: number, problems: TextProblem[]): ComponentTag | null => {
  const name = /^<([A-Z]\w*)/.exec(text.slice(start, start + 100))![1]!;
  const props: Record<string, unknown> = {};
  const places: Record<string, number> = {};
  let i = start + 1 + name.length;
  const shown = `<${snippet(name, 30)}>`;
  while (i < text.length) {
    const rest = /^\s*/.exec(text.slice(i))![0].length;
    i += rest;
    if (text.startsWith('/>', i)) return { name, start, end: i + 2, closed: true, props, places };
    if (text[i] === '>') return { name, start, end: i + 1, closed: false, props, places };
    const prop = /^[A-Za-z_][\w-]*/.exec(text.slice(i, i + 200))?.[0];
    if (!prop || rest === 0) break;
    places[prop] = i;
    const at = i;
    i += prop.length;
    if (text[i] !== '=') {
      props[prop] = true;
      continue;
    }
    i++;
    const quote = text[i];
    if (quote === '"' || quote === "'") {
      const close = text.indexOf(quote, i + 1);
      if (close === -1) break;
      props[prop] = decoded(text.slice(i + 1, close));
      i = close + 1;
      continue;
    }
    const close = quote === '{' ? endOfBraces(text, i) : -1;
    if (close === -1) {
      problems.push({
        message: `The prop \`${snippet(prop, 24)}\` of \`${shown}\` has a value in neither quotes nor braces.`,
        fix: `Write a text in quotes, \`${snippet(prop, 24)}="…"\`, and anything else in braces: \`${snippet(prop, 24)}={3}\`.`,
        at,
      });
      return null;
    }
    const value = text.slice(i + 1, close - 1);
    try {
      props[prop] = JSON.parse(value);
    } catch {
      problems.push({
        message: `The prop \`${snippet(prop, 24)}\` of \`${shown}\` is \`{${snippet(value, 40)}}\`, and no code runs in a text.`,
        fix: 'Braces hold a number, `true`, `false`, a text in double quotes, or a list or an object of these, written as JSON.',
        at,
      });
      return null;
    }
    i = close;
  }
  problems.push({
    message: `The tag \`${shown}\` cannot be read to its end.`,
    fix: `Write it with its props and a slash, \`<${snippet(name, 30)} year={2026} />\`; code goes between backticks.`,
    at: start,
  });
  return null;
};

const readComponents = (text: string, visible: string, problems: TextProblem[]): ComponentUse[] => {
  const uses: ComponentUse[] = [];
  const open: ComponentTag[] = [];
  let after = 0;

  const add = (tag: ComponentTag, closing: ComponentUse['closing']): void => {
    const lineStart = text.lastIndexOf('\n', tag.start - 1) + 1;
    const before = text.slice(lineStart, tag.start);
    const end = closing?.end ?? tag.end;
    const lineEnd = text.indexOf('\n', end);
    const alone =
      CONTAINER.exec(before)![0] === before && !text.slice(end, lineEnd === -1 ? undefined : lineEnd).trim();
    if (!alone && closing && /\n[ \t>]*\n/.test(text.slice(tag.end, closing.start))) {
      problems.push({
        message: `\`<${snippet(tag.name, 30)}>\` holds more than one paragraph, and a line has other text beside one of its tags.`,
        fix: 'Give the opening and the closing tag a line each.',
        at: tag.start,
      });
    }
    uses.push({ ...tag, closing, block: alone, prefix: before.replace(/[^\s>]/g, ' ') });
  };

  for (const found of visible.matchAll(/(\\?)<(\/?)([A-Z]\w*)/g)) {
    const start = found.index + found[1]!.length;
    // In a tag that was read already, or written with a backslash: text
    if (start < after || found[1]) continue;
    if (found[2]) {
      const name = found[3]!;
      const end = text.indexOf('>', start) + 1;
      const opening = open.pop();
      if (opening?.name === name && end > 0) {
        add(opening, { start, end });
      } else {
        problems.push({
          message: `\`</${snippet(name, 30)}>\` closes no tag${opening ? `: \`<${snippet(opening.name, 30)}>\` is open here` : ''}.`,
          fix: 'Close each component where it ends, the last one that was opened first.',
          at: start,
        });
        return uses;
      }
      after = end;
      continue;
    }
    const tag = tagAt(text, start, problems);
    if (!tag) return uses;
    after = tag.end;
    if (tag.closed) add(tag, undefined);
    else open.push(tag);
  }
  const left = open.pop();
  if (left) {
    problems.push({
      message: `\`<${snippet(left.name, 30)}>\` is never closed.`,
      fix: `End the tag with a slash, \`<${snippet(left.name, 30)} />\`, or write \`</${snippet(left.name, 30)}>\` where it ends; code goes between backticks.`,
      at: left.start,
    });
  }
  return uses.sort((a, b) => a.start - b.start);
};

/** An address without what Markdown escapes in one */
const unescaped = (address: string): string =>
  decoded(address.replace(/^<([\s\S]*)>$/, '$1').replace(/\\([!-/:-@[-`{-~])/g, '$1'));

/** `](address`, `[name]: address`, and the attributes of a tag that name one */
const INLINE = /\]\([ \t]*\n?[ \t]*(<[^<>\n]*>|(?:\\.|[^\s()\\]|\((?:\\.|[^\s()\\])*\))+|(?=\)))/g;
const DEFINITION = /^[ \t>]{0,8}\[(?!\^)[^\]\n]+\]:[ \t]*\n?[ \t]*(<[^<>\n]*>|\S+)/gm;
const TAGS = /<(a|img|source|video|audio)\s(?:[^>"']|"[^"]*"|'[^']*')*>/gi;

/** Whether the `]` at `at` closes a bracket that starts a link, and whether that is an image's */
const bracketOf = (text: string, at: number): 'link' | 'image' | undefined => {
  let depth = 0;
  for (let i = at; i >= 0; i--) {
    const escapes = /\\*$/.exec(text.slice(Math.max(0, i - 8), i))![0].length;
    if (escapes % 2 === 1) continue;
    if (text[i] === ']') depth++;
    else if (text[i] === '[' && --depth === 0) return text[i - 1] === '!' ? 'image' : 'link';
  }
  return undefined;
};

const readAddresses = (visible: string): WrittenAddress[] => {
  const found: WrittenAddress[] = [];
  const add = (written: string, end: number, image: boolean): void =>
    void found.push({ address: unescaped(written), image, start: end - written.length, end });
  for (const match of visible.matchAll(INLINE)) {
    const kind = bracketOf(visible, match.index);
    if (kind) add(match[1]!, match.index + match[0].length, kind === 'image');
  }
  for (const match of visible.matchAll(DEFINITION)) add(match[1]!, match.index + match[0].length, false);
  for (const tag of visible.matchAll(TAGS)) {
    const image = tag[1]!.toLowerCase() !== 'a';
    for (const attribute of tag[0].matchAll(/\s(href|src|poster)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
      const value = attribute[2] ?? attribute[3]!;
      const end = tag.index + attribute.index + attribute[0].length - 1;
      found.push({ address: decoded(value), image, start: end - value.length, end });
    }
  }
  return found.sort((a, b) => a.start - b.start);
};

/** What a reader of the page would not see, or not as it was meant */
const readUnsupported = (visible: string, problems: TextProblem[]): void => {
  const footnote = /\[\^[^\]\s]+\]/.exec(visible);
  if (footnote) {
    problems.push({
      message: `\`${snippet(footnote[0], 30)}\` is a footnote, which Thane's Markdown does not have: it would be shown as a link.`,
      fix: 'Write the note where it belongs, in brackets or as a paragraph of its own.',
      at: footnote.index,
    });
  }
  const script = /<script[\s>]/i.exec(visible);
  if (script) {
    problems.push({
      message: 'A `<script>` in a text never runs: the text is put into a page that is open.',
      fix: 'Make a component of what it does, and write that in the text: `<SalesChart year={2026} />`.',
      at: script.index,
    });
  }
};

/** Reads the text from `from` on, where its front matter ends */
export const scan = (text: string, from: number): Scan => {
  const problems: TextProblem[] = [];
  const { visible: withComments, fences } = readCode(text, from, problems);
  const comments = [...withComments.matchAll(/<!--[\s\S]*?-->/g)].map(({ index, 0: comment }) => ({
    start: index,
    end: index + comment.length,
  }));
  const visible = withComments.replace(/<!--[\s\S]*?-->/g, blank);
  const components = readComponents(text, visible, problems);
  // What stands in the tag of a component is its props', and no link or heading of the text
  let prose = visible;
  for (const { start, end } of components)
    prose = prose.slice(0, start) + blank(prose.slice(start, end)) + prose.slice(end);
  readUnsupported(prose, problems);
  const ids = [...prose.matchAll(/^([ \t>]*#{1,6}[ \t][^\n]*?)([ \t]*\{#([^\s{}]+)\})[ \t]*#*[ \t]*$/gm)].map(
    (match) => {
      const start = match.index + match[1]!.length;
      return { id: match[3]!, start, end: start + match[2]!.length };
    },
  );
  return { visible: prose, fences, comments, components, addresses: readAddresses(prose), ids, problems };
};
