/** Where in the output what a build file names goes, and what is wrong with a name that can go nowhere */
import { existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { displayPath } from '../errors.js';
import { isInside } from '../utils/index.js';

/** What a file name cannot hold on every system a build runs on */
export const NO_FILE_NAME = /[\\*?"<>|\x00-\x1f]/;

/** Why a part of an address cannot be the name of a folder or a file on every system, or null */
const nameProblem = (name: string): string | null => {
  if (name === '') return 'is empty';
  if (name === '.' || name === '..') return 'is a step in a path';
  if (name.includes('/')) return 'holds a "/"';
  // Windows leaves them out, and "a." would be "a"
  if (/[. ]$/.test(name)) return 'ends in a dot or a space, which a file name cannot';
  const wrong = /[:]/.exec(name) ?? NO_FILE_NAME.exec(name);
  return wrong ? `holds ${JSON.stringify(wrong[0])}, which a file name cannot` : null;
};

/** One page of a route: the address it is opened at, and its folder in the output (`docs/first steps`) */
export interface PageAddress {
  address: string;
  folder: string;
}

const PARAMETER = /:([^/]+)|\*$/g;

/**
 * The page of a pattern with these values: the address is encoded as `href()` does it, and the folder has the name a
 * host decodes it to.
 *
 * @throws when a parameter has no value, one that is no name of a folder, or there is a value for no parameter
 */
export const pageAddress = (pattern: string, params: Readonly<Record<string, string>>): PageAddress => {
  const shown = `pages['${pattern}'] has the page ${JSON.stringify(params)}, `;
  const names = [...pattern.matchAll(PARAMETER)].map(([, name = '*']) => name);
  const unknown = Object.keys(params).find((name) => !names.includes(name));
  if (unknown !== undefined) throw new Error(`${shown}and the route has no parameter "${unknown}".`);
  for (const name of names) {
    const value = params[name];
    if (value === undefined) throw new Error(`${shown}and no value for "${name}".`);
    // The one of `/docs/*` is a path, and nothing for the folder's own page
    const parts = name === '*' ? (value === '' ? [] : value.split('/')) : [value];
    const problem = parts.map(nameProblem).find((one) => one !== null);
    if (problem) throw new Error(`${shown}whose "${name}" ${problem}: each page is a folder of the output.`);
  }
  const filled = (write: (value: string) => string): string =>
    pattern
      .replace(PARAMETER, (_, name = '*') =>
        name === '*' ? params[name]!.split('/').map(write).join('/') : write(params[name]!),
      )
      .replace(/\/$/, '');
  // `/*` has the first page of the site too
  return { address: filled(encodeURIComponent) || '/', folder: filled((value) => value).slice(1) };
};

/**
 * Who writes each file of the output. Two for one file, and a file where another one needs a folder, are a build whose
 * result depends on their order: it fails, and says which two.
 */
const createClaims = (): ((file: string, owner: string) => void) => {
  // Windows and macOS name one file in either case
  const files = new Map<string, string>();
  const folders = new Map<string, string>();
  return (file, owner) => {
    const key = file.toLowerCase();
    const other = files.get(key);
    if (other !== undefined) throw new Error(`${file} is written twice: ${other}, and ${owner}.`);
    const inside = folders.get(key);
    if (inside !== undefined) throw new Error(`${file} is a file, ${owner}, and a folder, for ${inside}.`);
    files.set(key, owner);
    for (let at = key.lastIndexOf('/'); at > 0; at = key.lastIndexOf('/', at - 1)) {
      const folder = key.slice(0, at);
      const above = files.get(folder);
      if (above !== undefined) throw new Error(`${folder} is a file, ${above}, and a folder, for ${owner}.`);
      if (!folders.has(folder)) folders.set(folder, owner);
    }
  };
};

/**
 * The files of a build file by their names in the output folder, each with its content. `taken` names what the build
 * writes there itself, with who writes it, and `copies` the folders that are copied into the output.
 *
 * @throws when an address is no file's, or something else of the build is written or copied there
 */
export const namedFiles = (
  files: Readonly<Record<string, string | Uint8Array>>,
  taken: readonly (readonly [file: string, owner: string])[],
  outDir: string,
  copies: readonly (readonly [from: string | undefined, to: string | undefined])[],
): Map<string, string | Uint8Array> => {
  const claim = createClaims();
  for (const [file, owner] of taken) claim(file, owner);
  const names = new Map<string, string | Uint8Array>();
  for (const [address, content] of Object.entries(files)) {
    const shown = `files['${address}']`;
    if (!address.startsWith('/')) throw new Error(`${shown} is no address of the site: start it with "/".`);
    const name = address.slice(1);
    for (const part of name.split('/')) {
      const problem = nameProblem(part);
      if (problem) throw new Error(`${shown} has a part that ${problem}.`);
    }
    claim(name, shown);
    for (const [from, to] of copies) {
      if (!from || !to || !isInside(to, join(outDir, name))) continue;
      const copied = join(from, relative(to, join(outDir, name)));
      if (existsSync(copied)) throw new Error(`${shown} is there already: the build copies ${displayPath(copied)}.`);
    }
    names.set(name, content);
  }
  return names;
};
