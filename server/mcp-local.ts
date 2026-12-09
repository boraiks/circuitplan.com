// The whole MCP server on this computer, from the repository: the same four tools as
// circuitplan.com/mcp, with the catalog read from catalog/ and nothing sent anywhere. For an AI client
// to start: `node server/mcp-local.ts` (or `npm run -s mcp:local`, -s so that npm prints nothing on
// standard output). Not published: the npm package is only a bridge to circuitplan.com (mcp/).

import { readCatalogFiles } from './catalog-files.ts';
import { serveStdio } from './stdio.ts';
import { libraryFrom } from './tools.ts';
import type { Library } from './tools.ts';

let library: Library | undefined;
await serveStdio(process.stdin, process.stdout, async () => (library ??= libraryFrom(readCatalogFiles())));
