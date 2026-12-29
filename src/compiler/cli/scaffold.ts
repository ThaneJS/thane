/**
 * `thane init` and `thane generate component`: the files of a new project, and of a new component. A file has the
 * name of what it holds, in PascalCase, and its folder says what kind of thing that is: `components/UserCard.ts`
 * with `components/UserCard.css` beside it, `stores/Counter.ts`. Neither command writes over a file that exists.
 *
 * A new project has one of each thing an app is made of, so that the next one has a place: a component with its
 * styles, a store that holds its state, the `check` script, and the guide for agents (AGENTS.md) at its root,
 * where an agent that works on the app reads it before it looks anywhere else.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { bunVersion, packageRoot, thaneVersion } from './own-package.js';

/** A component's name: its file's, and that of its export, from which its selector is derived */
const COMPONENT_NAME = /^[A-Z][A-Za-z0-9]*$/;

/** `user-card` → `UserCard`, for the message about a name that is written another way */
const pascalCase = (name: string): string =>
  name
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((part) => part[0]!.toUpperCase() + part.slice(1))
    .join('');

/** The folder of components */
const COMPONENTS = 'components';

/**
 * The guide for agents as the new project gets it: the package's AGENTS.md under a first line that names the
 * version it was written from, since the copy stays as it is when the app moves to a later thane.
 */
export const projectGuide = (): string => {
  const path = join(packageRoot(), 'AGENTS.md');
  if (!existsSync(path)) {
    throw new Error(`[thane] The guide a new project gets, AGENTS.md, is missing from the installed package: ${path}`);
  }
  const version = thaneVersion();
  return (
    `This guide is for Thane ${version}, the version \`thane init\` wrote it from; if the app uses a later one, ` +
    '`node_modules/thane/AGENTS.md` is its guide.\n\n' +
    readFileSync(path, 'utf8').replace(/\r\n/g, '\n')
  );
};

/**
 * Writes `files` under `root`: none may exist yet. Returns the paths written, relative to `root` and with `/`
 * between their parts on every system, as they are printed
 */
const writeNew = (root: string, files: Record<string, string>): string[] => {
  const shown = (file: string): string => file.replaceAll('\\', '/');
  const existing = Object.keys(files).filter((file) => existsSync(join(root, file)));
  if (existing.length > 0) {
    throw new Error(`[thane] These files exist already, and are left as they are: ${existing.map(shown).join(', ')}`);
  }
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  }
  return Object.keys(files).map(shown);
};

/** A component's two files, in `dir`: `Name.ts` and `Name.css` */
export const componentFiles = (dir: string, name: string): Record<string, string> => {
  if (!COMPONENT_NAME.test(name)) {
    const meant = pascalCase(name);
    const like = COMPONENT_NAME.test(meant) ? meant : 'UserCard';
    throw new Error(`[thane] A component's name is written as its export is, ${like}: '${name}'`);
  }
  return {
    [join(dir, `${name}.ts`)]: [
      "import { defineComponent, html } from 'thane';",
      `import styles from './${name}.css';`,
      '',
      `export const ${name} = defineComponent(() => ({`,
      `  template: html\`<p>${name} works</p>\`,`,
      '  styles,',
      '}));',
      '',
    ].join('\n'),
    [join(dir, `${name}.css`)]: 'p {\n  margin: 0;\n}\n',
  };
};

/**
 * `thane generate component <path>`: a component in the `components` folder of the folder that is named, under the
 * current directory. `src/app/UserCard` writes `src/app/components/UserCard.ts` and `.css`, and so does
 * `src/app/components/UserCard`.
 */
export const generateComponent = (path: string, cwd: string): string[] => {
  const folder = dirname(path);
  const inComponents = basename(resolve(cwd, folder)) === COMPONENTS;
  return writeNew(cwd, componentFiles(inComponents ? folder : join(folder, COMPONENTS), basename(path)));
};

/** `thane init [dir]`: a new project in `dir` (the current directory by default), ready for `bun install` */
export const initProject = (dir: string): string[] => {
  const root = resolve(dir);
  const name =
    basename(root)
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-') || 'thane-app';
  return writeNew(root, {
    'package.json':
      JSON.stringify(
        {
          name,
          private: true,
          type: 'module',
          scripts: {
            dev: 'thane dev',
            build: 'thane build --prod',
            serve: 'thane serve --prod',
            check: 'thane check',
          },
          devDependencies: { thane: `^${thaneVersion()}` },
          // What a build server installs: the Bun this Thane builds with
          engines: { bun: bunVersion() },
        },
        null,
        2,
      ) + '\n',
    'tsconfig.json': JSON.stringify({ extends: 'thane/tsconfig.json' }, null, 2) + '\n',
    '.gitignore': 'node_modules\ndist\n.thane\n',
    'index.html': [
      '<!DOCTYPE html>',
      '<html lang="en">',
      '  <head>',
      '    <meta charset="UTF-8" />',
      '    <meta name="viewport" content="width=device-width, initial-scale=1.0" />',
      `    <title>${name}</title>`,
      '  </head>',
      '  <body></body>',
      '</html>',
      '',
    ].join('\n'),
    'src/main.ts': "import { mount } from 'thane';\nimport { App } from './app/components/App.js';\n\nmount(App);\n",
    // The app component counts its clicks: the store holds the count, and the template shows and changes it
    [join('src/app', COMPONENTS, 'App.ts')]: [
      "import { defineComponent, html } from 'thane';",
      "import { count, doubled, increment } from '../stores/Counter.js';",
      "import styles from './App.css';",
      '',
      'export const App = defineComponent(() => ({',
      '  template: html`<main>',
      `    <h1>${name}</h1>`,
      '    <button @click=${increment}>Clicked ${count()} times</button>',
      '    <p>Twice that is ${doubled()}</p>',
      '  </main>`,',
      '  styles,',
      '}));',
      '',
    ].join('\n'),
    [join('src/app', COMPONENTS, 'App.css')]: 'main {\n  font-family: system-ui, sans-serif;\n  padding: 2rem;\n}\n',
    [join('src/app', 'stores', 'Counter.ts')]: [
      "import { computed, signal } from 'thane';",
      '',
      '// A store is a module of signals. Every component that imports one follows it, and the functions that',
      '// change the state are here with it.',
      'export const count = signal(0);',
      'export const doubled = computed(() => count() * 2);',
      'export const increment = () => count(count() + 1);',
      '',
    ].join('\n'),
    'AGENTS.md': projectGuide(),
  });
};
