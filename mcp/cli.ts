#!/usr/bin/env node
// `npx circuitplan mcp`: a bridge to CircuitPlan's MCP server at https://circuitplan.com/mcp, for AI
// clients that start their MCP servers on this computer (Claude Desktop, Cursor, Claude Code). Every
// tool call is answered there; see bridge.ts. Built into one plain JavaScript file by build.ts.

import { bridgeStdio, SERVER } from './bridge.ts';
import pkg from './package.json' with { type: 'json' };

const USAGE = `circuitplan ${pkg.version}: a bridge to CircuitPlan's MCP server.

Usage:
  circuitplan mcp    Pass MCP messages from standard input to ${SERVER},
                     and its answers back. Every tool call is answered by circuitplan.com.

Set CIRCUITPLAN_MCP_URL to send them to another address, such as a dev server.
Add it to Claude Code:  claude mcp add circuitplan -- npx -y circuitplan mcp
More: https://github.com/boraiks/circuitplan.com#use-it-from-an-ai-chat-mcp`;

const [command] = process.argv.slice(2);
if (command === 'mcp') {
  const url = process.env.CIRCUITPLAN_MCP_URL || SERVER;
  // The client has gone: so has the reason to run.
  process.stdout.on('error', () => process.exit(0));
  console.error(`circuitplan ${pkg.version}: passing MCP messages to ${url}`);
  await bridgeStdio(process.stdin, process.stdout, url);
} else if (command === '--version' || command === '-v') {
  console.log(pkg.version);
} else {
  console.log(USAGE);
  if (command !== undefined && command !== '--help' && command !== '-h') process.exitCode = 1;
}
