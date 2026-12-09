# circuitplan

A bridge to [CircuitPlan](https://circuitplan.com)'s MCP server, for AI clients that start their MCP
servers on your computer and talk to them on standard input and output. With it, an AI chat or coding
agent can find parts, check a circuit, lay it out on an 830-hole breadboard step by step, and import a
KiCad or LTspice schematic.

**Every tool call is sent to `https://circuitplan.com/mcp` and answered there.** This package holds no
catalog, checks or layout of its own: it passes each message on, as it is, and the answer back. It sends
nothing about you beyond the message itself; its User-Agent is `circuitplan-mcp/<version>`. It needs
Node.js 20 or newer.

A client that can reach an MCP server over HTTP needs no bridge: give it `https://circuitplan.com/mcp`
(see [the main README](https://github.com/boraiks/circuitplan.com#use-it-from-an-ai-chat-mcp)).

## Add it

- **Claude Desktop:** Settings, Developer, Edit Config, then add it to `claude_desktop_config.json`:

  ```json
  { "mcpServers": { "circuitplan": { "command": "npx", "args": ["-y", "circuitplan", "mcp"] } } }
  ```

- **Cursor:** the same JSON, in `~/.cursor/mcp.json` or in `.cursor/mcp.json` in a project.
- **Claude Code:** `claude mcp add circuitplan -- npx -y circuitplan mcp`

On Windows, if the client cannot start `npx`, use `"command": "cmd", "args": ["/c", "npx", "-y", "circuitplan", "mcp"]`
(Claude Code: `claude mcp add circuitplan -- cmd /c npx -y circuitplan mcp`).

`CIRCUITPLAN_MCP_URL` sends the messages to another address instead, such as a dev server:
`CIRCUITPLAN_MCP_URL=http://localhost:5173/mcp`.

## Tools

| Tool | What it does |
| --- | --- |
| `find_part` | Looks a part up in the catalog: its pins by number and name, and the datasheet page they come from. |
| `import_schematic` | Turns an LTspice or KiCad file, or the chat's own reading of a photo, into a circuit. |
| `check_circuit` | Runs CircuitPlan's checks: unknown parts and pins, a reversed LED, a chip with no power. |
| `plan_breadboard` | Gives the hole of every leg, the build steps, and a link that opens the 3D build at circuitplan.com. |

## What circuitplan.com keeps

The server calls no AI and keeps no circuit, schematic or part it is sent. Each network can make 500 tool
calls a day: to count them, it keeps a number for the day under a keyed hash of the date and your
network's address, never the address itself, and deletes it a day later. It also logs each call's tool,
how it ended and how long it took.

## Run the whole server yourself

The server itself is open source under the AGPL. To run all of it on your own computer, with nothing sent
anywhere, take it from [the repository](https://github.com/boraiks/circuitplan.com) and start
`node server/mcp-local.ts` from your client (Node.js 22.18 or newer).

## License

AGPL-3.0-only.
