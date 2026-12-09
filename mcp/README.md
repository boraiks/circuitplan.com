# circuitplan

[CircuitPlan](https://circuitplan.com)'s MCP server, on your own computer. An AI chat or coding agent
can then find parts, check a circuit, lay it out on an 830-hole breadboard step by step, and import a
KiCad or LTspice schematic. The tools are the same as at `https://circuitplan.com/mcp`.

Everything runs on your computer: the parts catalog comes with the package, and the server sends
nothing over the network. It calls no AI and stores nothing. It needs Node.js 20 or newer.

## Add it

- **Claude Desktop:** Settings, Developer, Edit Config, then add it to `claude_desktop_config.json`:

  ```json
  { "mcpServers": { "circuitplan": { "command": "npx", "args": ["-y", "circuitplan", "mcp"] } } }
  ```

- **Claude Code:** `claude mcp add circuitplan -- npx -y circuitplan mcp`
- **Cursor:** the same JSON as for Claude Desktop, in `~/.cursor/mcp.json` or in `.cursor/mcp.json` in a project.

On Windows, if the client cannot start `npx`, use `"command": "cmd", "args": ["/c", "npx", "-y", "circuitplan", "mcp"]`
(Claude Code: `claude mcp add circuitplan -- cmd /c npx -y circuitplan mcp`).

## Tools

| Tool | What it does |
| --- | --- |
| `find_part` | Looks a part up in the catalog: its pins by number and name, and the datasheet page they come from. |
| `import_schematic` | Turns an LTspice or KiCad file, or the chat's own reading of a photo, into a circuit. |
| `check_circuit` | Runs CircuitPlan's checks: unknown parts and pins, a reversed LED, a chip with no power. |
| `plan_breadboard` | Gives the hole of every leg, the build steps, and a link that opens the 3D build at circuitplan.com. |

## License

AGPL-3.0-only. The source is at [github.com/boraiks/circuitplan.com](https://github.com/boraiks/circuitplan.com).
