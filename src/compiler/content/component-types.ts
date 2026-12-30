/**
 * The components in the texts as calls that the type check reads, so that a prop with a wrong name or a wrong value is
 * found there as it is in a template: `<SalesChart year={2026} />` is checked as `SalesChart({ year: 2026 })`.
 */
import path from 'node:path';
import { flattenDiagnosticMessage, type Diagnostic as TypeDiagnostic } from 'typescript/sync';
import type { Diagnostic } from '../types.js';
import { ErrorCode, snippet } from '../errors.js';
import { problemAt, type Content, type ContentArticle } from './content.js';

/** A module for the type check alone, which is not on disk */
export interface ComponentCalls {
  file: string;
  text: string;
  /** A diagnostic of the module, as one about the text that the call was made of */
  toProblem: (diagnostic: TypeDiagnostic) => Diagnostic | undefined;
}

export const componentCalls = (content: Content, folder: string): ComponentCalls | undefined => {
  if (content.components.size === 0) return undefined;
  const lines = ["import type { Fragment } from 'thane';", 'declare const children: Fragment;'];
  /** What each line was made of */
  const places = new Map<number, { article: ContentArticle; name: string; prop?: string; at: number }>();
  for (const [name, { filePath }] of content.components) {
    const from = path.relative(folder, filePath).replaceAll('\\', '/').replace(/\.ts$/, '.js');
    lines.push(`import { ${name} } from ${JSON.stringify(from.startsWith('.') ? from : `./${from}`)};`);
  }
  for (const article of content.articles) {
    for (const { name, props, places: written, start, closing, end } of article.scan.components) {
      if (!content.components.has(name)) continue;
      places.set(lines.length, { article, name, at: start });
      lines.push(`${name}({`);
      for (const [prop, value] of Object.entries(props)) {
        places.set(lines.length, { article, name, prop, at: written[prop]! });
        lines.push(`${JSON.stringify(prop)}: ${JSON.stringify(value)},`);
      }
      if (closing && article.text.slice(end, closing.start).trim()) {
        places.set(lines.length, { article, name, prop: 'children', at: end });
        lines.push('children,');
      }
      lines.push('});');
    }
  }
  const told = new Set<string>();
  return {
    file: path.join(folder, 'content-components.ts').replaceAll('\\', '/'),
    text: lines.join('\n'),
    toProblem: (diagnostic) => {
      const place = places.get(diagnostic.startPosition?.line ?? -1);
      if (!place) return undefined;
      const { article, name, prop, at } = place;
      const key = `${article.file}:${at}`;
      if (told.has(key)) return undefined;
      told.add(key);
      const tag = `<${snippet(name, 24)}>`;
      const said = snippet(flattenDiagnosticMessage(diagnostic, ' ').replace(/'([^'`]*)'/g, '`$1`'), 90).replace(
        /\.$/,
        '',
      );
      if (prop === 'children') {
        return problemAt(article, ErrorCode.CONTENT_COMPONENT, {
          message: `\`${tag}\` has a text between its tags, and the component takes none.`,
          fix: 'Give it a prop `children: Fragment` and show it with `${props.children}`, or write the tag as `<Name />`.',
          at,
        });
      }
      return problemAt(article, ErrorCode.CONTENT_COMPONENT, {
        message: prop ? `The prop \`${snippet(prop, 20)}\` of \`${tag}\`: ${said}.` : `\`${tag}\`: ${said}.`,
        fix: 'Give it the props its component declares: a text in quotes, `size="large"`, anything else in braces, `year={2026}`.',
        at,
      });
    },
  };
};
