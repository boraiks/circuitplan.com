# mcp

Not published. CircuitPlan's MCP server is at `https://circuitplan.com/mcp`; see
[the main README](../README.md#use-it-from-an-ai-chat-mcp) for how to add it to an AI chat.

This folder runs the same five tools on standard input and output instead, for an AI client that starts
its MCP servers itself, with the catalog read from disk and nothing sent anywhere. It is the server's code
under the AGPL, for anyone who wants to run it on their own computer from this repository:

- From the source, with Node.js 22.18 or newer: `node mcp/cli.ts mcp`, for example
  `claude mcp add circuitplan-local -- node /path/to/circuitplan.com/mcp/cli.ts mcp`.
- Built as one plain JavaScript file with the catalog beside it: `npm run build:mcp`, then
  `node mcp/dist/circuitplan.js mcp` (Node.js 20 or newer).

`package.json` is marked private, so it can't be published by accident.

| Tool | What it does |
| --- | --- |
| `find_part` | Looks a part up in the catalog: its pins by number and name, and the datasheet page they come from. For a module, the labels printed on it. |
| `import_schematic` | Turns an LTspice or KiCad file, a SPICE netlist, or the chat's own reading of a photo, into a circuit. |
| `check_circuit` | Runs CircuitPlan's checks: unknown parts and pins, a reversed LED, a chip with no power. |
| `plan_breadboard` | Gives the hole of every leg, the build steps, and a link that opens the 3D build at circuitplan.com. |
| `connect_parts` | Works out the wires between a microcontroller board and modules, without a schematic. |
