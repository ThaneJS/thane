/**
 * The texts of an app as a step of its build: what is wrong with them is reported like what is wrong with its code, and
 * the components they use are bundled with the app, each in a file of its own that a page loads when its text needs it.
 */
import type { OnStartResult, Plugin } from '../bundler.js';
import type { BuildContext } from '../types.js';
import { toBuildMessage } from '../errors.js';
import { logger } from '../utils/index.js';
import type { Content, ContentSource } from './content.js';

/** The module of the package that a build of an app with components in its texts replaces */
const COMPONENTS_MODULE = /[\\/]runtime[\\/]content-components\.[jt]s$/;

const componentsModule = (content: Content): string => {
  const entries = [...content.components].map(
    ([name, { filePath }]) =>
      `  ${JSON.stringify(name)}: () => import(${JSON.stringify(filePath.replaceAll('\\', '/'))}).then((m) => m.${name}),\n`,
  );
  return `export const components = {\n${entries.join('')}};\n`;
};

export const ContentPlugin = (source: ContentSource, options: { context: BuildContext }): Plugin => ({
  name: 'content',
  setup(build) {
    let isFirst = true;
    build.onStart(async (): Promise<OnStartResult | undefined> => {
      // Before the first wait, and before every other plugin: they all read the one of this build. The first build has
      // been prepared with what is read already
      if (!isFirst) source.reset();
      isFirst = false;
      const content = await source.read();
      if (!content) return undefined;
      logger.diagnostics(content.problems);
      // A check shows them with the rest, and goes on to the files of the app
      if (options.context.keepGoing) return undefined;
      const { failure, problems } = content;
      return { errors: [...(failure ? [{ text: failure.message }] : []), ...problems.map(toBuildMessage)] };
    });
    build.onLoad({ filter: COMPONENTS_MODULE }, async () => {
      const content = await source.read();
      return content && content.components.size > 0
        ? { contents: componentsModule(content), loader: 'js' as const }
        : undefined;
    });
  },
});
