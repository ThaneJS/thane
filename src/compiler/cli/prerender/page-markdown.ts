/**
 * What a page shows, as Markdown: for a page of a site with texts (`thane/content`) that is made of components, and has
 * no text that its Markdown could be taken from. With `ofParts` it gives what each component in the page's text shows. It
 * runs in the page that the build has opened (prerender.ts), where the browser says what is shown and what stands in a
 * line, and it uses nothing from outside itself.
 *
 * What is about the site and not about the page is left out: the navigation, and the header and the footer around the
 * content, or all that is outside `<main>` where there is one. So is what a reader cannot use: fields and buttons. A
 * panel of tabs is there under its name, whether its tab is the chosen one or not.
 */
export const pageMarkdown = (origin: string, ofParts = false): string | string[] => {
  const SKIPPED =
    'script,style,noscript,template,svg,math,canvas,iframe,object,embed,video,audio,button,input,select,textarea,' +
    'progress,meter,nav,[role=navigation],[role=banner],[role=contentinfo],[role=tablist],[hidden],[aria-hidden=true]';
  const PANEL = '[role=tabpanel]';
  const main = document.querySelector('main,[role=main]');
  const root = main ?? document.body;

  const isSkipped = (element: Element): boolean =>
    !element.matches(PANEL) &&
    (element.matches(SKIPPED) ||
      // The header and the footer of an article are part of it
      (element.matches('header,footer') && !element.parentElement?.closest('main,article,section')) ||
      getComputedStyle(element).display === 'none');
  /** The name of a panel: that of its tab, or one of its own */
  const nameOf = (panel: Element): string => {
    const tabs = (panel.getAttribute('aria-labelledby') ?? '')
      .split(/\s+/)
      .map((id) => id && document.getElementById(id));
    const name = tabs.map((tab) => (tab ? tab.textContent : '')).join(' ') || panel.getAttribute('aria-label') || '';
    return name.replace(/\s+/g, ' ').trim();
  };

  const blocks = new Map<Element, boolean>();
  /** Whether an element is a part of its own, and no part of a line. The element of a component is what it holds */
  const isBlock = (element: Element): boolean => {
    let block = blocks.get(element);
    if (block === undefined) {
      block =
        element.matches(PANEL) ||
        !/^(inline|contents|ruby|none)/.test(getComputedStyle(element).display) ||
        [...element.children].some(isBlock);
      blocks.set(element, block);
    }
    return block;
  };

  const addressOf = (element: Element, name: string): string => {
    const address = element.getAttribute(name) ?? '';
    // From the root of the app, which may be a folder of its host
    const from = /^\/(?!\/)/.test(address) ? origin + address : address;
    const base = origin + location.pathname;
    const signs: Record<string, string> = { '(': '%28', ')': '%29' };
    return (URL.canParse(from, base) ? new URL(from, base).href : from).replace(/[()]/g, (sign) => signs[sign]!);
  };
  const isLink = (element: Element): boolean =>
    element.tagName === 'A' && /^(?!javascript:|#)./i.test(element.getAttribute('href') ?? '');

  /** A mark goes beside the letters: `** bold **` is not bold */
  const marked = (mark: string, text: string): string =>
    text.replace(/^(\s*)(\S[\s\S]*?)(\s*)$/, `$1${mark}$2${mark}$3`);
  const codeOf = (text: string): string => {
    const longest = Math.max(0, ...[...text.matchAll(/`+/g)].map((run) => run[0].length));
    const fence = '`'.repeat(longest + 1);
    return longest > 0 ? `${fence} ${text} ${fence}` : fence + text + fence;
  };

  const inlineOf = (node: Node): string => {
    if (node instanceof Text) return node.data.replace(/\s+/g, ' ').replace(/[\\`*[\]<]/g, '\\$&');
    if (!(node instanceof Element) || isSkipped(node)) return '';
    const text = (): string => [...node.childNodes].map(inlineOf).join('');
    switch (node.tagName) {
      case 'BR':
        return '\\\n';
      case 'IMG': {
        const alt = (node.getAttribute('alt') ?? '').replace(/\s+/g, ' ').trim();
        return alt ? `![${alt.replace(/[[\]]/g, '\\$&')}](${addressOf(node, 'src')})` : '';
      }
      case 'A': {
        const inside = text();
        return inside.trim() && isLink(node)
          ? inside.replace(/^(\s*)([\s\S]*?)(\s*)$/, (_, a, b, c) => `${a}[${b}](${addressOf(node, 'href')})${c}`)
          : inside;
      }
      case 'STRONG':
      case 'B':
        return marked('**', text());
      case 'EM':
      case 'I':
        return marked('*', text());
      case 'DEL':
      case 'S':
        return marked('~~', text());
      case 'CODE':
      case 'KBD':
      case 'SAMP': {
        const code = (node.textContent ?? '').replace(/\s+/g, ' ').trim();
        return code && codeOf(code);
      }
      default:
        return text();
    }
  };
  /** The nodes of one line as a paragraph; what would make something else of its first word is escaped */
  const paragraph = (nodes: Node[]): string[] => {
    const text = nodes
      .map(inlineOf)
      .join('')
      .replace(/ *(\\\n) */g, '$1')
      .replace(/ {2,}/g, ' ')
      .replace(/^(?:\\\n|\s)+|(?:\\\n|\s)+$/g, '');
    return text
      ? [
          text.replace(/^(#{1,6}|[-+>]|\d+(?=[.)]))(?=[\s.)]|$)/, (first) =>
            /\d/.test(first) ? `${first}\\` : `\\${first}`,
          ),
        ]
      : [];
  };
  const lineOf = (element: Element): string =>
    paragraph([...element.childNodes])
      .join('')
      .replace(/\\?\n/g, ' ');
  const indented = (text: string, by: string): string => text.replace(/\n(?=[^\n])/g, `\n${by}`);

  const tableOf = (table: Element): string[] => {
    const rows = [...table.querySelectorAll('tr')]
      .filter((row) => row.closest('table') === table && !isSkipped(row))
      .map((row) =>
        [...row.children].map((cell) =>
          blocksOf(cell)
            .join(' ')
            .replace(/\\?\n+/g, ' ')
            .replace(/\|/g, '\\|'),
        ),
      );
    const width = Math.max(0, ...rows.map((row) => row.length));
    if (width === 0) return [];
    const line = (cells: string[]): string =>
      `| ${Array.from({ length: width }, (_, i) => cells[i] ?? '').join(' | ')} |`;
    const caption = table.querySelector('caption');
    return [
      ...(caption ? blocksOf(caption) : []),
      [line(rows[0]!), line(Array.from({ length: width }, () => '---')), ...rows.slice(1).map(line)].join('\n'),
    ];
  };

  const listOf = (list: Element): string[] => {
    let number = Number(list.getAttribute('start') ?? 1);
    const items = [...list.children].flatMap((item) => {
      if (isSkipped(item)) return [];
      const inside = blocksOf(item);
      if (inside.length === 0) return [];
      const sign = list.tagName === 'OL' ? `${number++}. ` : '- ';
      // A list below a line is part of its item, and not a part of its own
      const text = inside.reduce((all, one) => `${all}${/^(- |\d+\. )/.test(one) ? '\n' : '\n\n'}${one}`);
      return [sign + indented(text, ' '.repeat(sign.length))];
    });
    return items.length > 0 ? [items.join(items.some((item) => item.includes('\n\n')) ? '\n\n' : '\n')] : [];
  };

  const blockOf = (element: Element): string[] => {
    const { tagName } = element;
    if (/^H[1-6]$/.test(tagName)) {
      const text = lineOf(element);
      return text ? [`${'#'.repeat(Number(tagName[1]))} ${text}`] : [];
    }
    if (tagName === 'PRE') {
      const code = (element.textContent ?? '').replace(/\n$/, '');
      const language = /(?:^|\s)language-(\S+)/.exec(
        `${element.className} ${element.querySelector('code')?.className}`,
      )?.[1];
      const longest = Math.max(2, ...[...code.matchAll(/^\s*(`{3,})/gm)].map((run) => run[1]!.length));
      const fence = '`'.repeat(longest + 1);
      return code.trim() ? [`${fence}${language ?? ''}\n${code}\n${fence}`] : [];
    }
    if (tagName === 'HR') return ['---'];
    if (tagName === 'TABLE') return tableOf(element);
    if (tagName === 'UL' || tagName === 'OL' || tagName === 'MENU') return listOf(element);
    const inside = blocksOf(element);
    if (element.matches(PANEL) && inside.length > 0) {
      const name = nameOf(element).replace(/[\\`*[\]<]/g, '\\$&');
      return name ? [`**${name}**`, ...inside] : inside;
    }
    if (tagName === 'BLOCKQUOTE') {
      return inside.length > 0
        ? [
            inside
              .join('\n\n')
              .replace(/^(?=.)/gm, '> ')
              .replace(/^$/gm, '>'),
          ]
        : [];
    }
    if (tagName === 'DT' || tagName === 'SUMMARY')
      return inside.map((text, i) => (i === 0 ? marked('**', text) : text));
    // A card that is one link: its first line is the link
    if (isLink(element) && inside.length > 0 && !/[[\]]|^```/.test(inside[0]!)) {
      const [, sign, text] = /^(#+ )?([\s\S]*)$/.exec(inside[0]!)!;
      return [`${sign ?? ''}[${text}](${addressOf(element, 'href')})`, ...inside.slice(1)];
    }
    return inside;
  };

  /** The parts of an element: its blocks, and a paragraph for what stands in lines between them */
  function blocksOf(element: Element): string[] {
    const parts: string[] = [];
    let line: Node[] = [];
    for (const node of element.childNodes) {
      const isElement = node instanceof Element;
      if (isElement && isSkipped(node)) continue;
      if (!isElement || !isBlock(node)) {
        line.push(node);
        continue;
      }
      parts.push(...paragraph(line), ...blockOf(node));
      line = [];
    }
    return [...parts, ...paragraph(line)];
  }

  if (!ofParts) return blocksOf(root).join('\n\n');
  return [...document.querySelectorAll('[data-thane-part]')]
    .filter((part) => !part.parentElement?.closest('[data-thane-part]'))
    .map((part) => blocksOf(part).join('\n\n'));
};
