# Privacy

CircuitPlan needs no account. This is everything it keeps, and for how long.

## Files and photos

LTspice, KiCad and netlist files never leave your browser. A photo is sent to Claude (Anthropic) only when you
press Read; our server keeps nothing, and Anthropic normally deletes it within 30 days without training on it.

If you tick "Keep my photo to improve CircuitPlan", we keep that photo and its circuit for a year, with nothing
that says whose it is.

## Shared links and community posts

When you press Share, the circuit (not the photo) is kept on our server under its short link, with the day it
was first shared and nothing that says who shared it. A circuit you post to the community is shown to everyone
with its title and topics, still with nothing that says who posted it; we take off posts that don't belong
there.

Pressing "It works" at the end of a build of a circuit opened from someone's link sends that circuit, so it is
counted if it is a community post.

## Daily limits

To allow at most 50 links a day from one network, the server keeps a count under a keyed hash of the date and
your network's address, never the address itself, and deletes it a day later. "It works" and reports count once
a day per network, kept under the same kind of keyed hash and deleted a day later.

## How much it is used

To know how much CircuitPlan is used, and to show people who might support it, the server counts for each day
and country how many times each thing was done: the app opened, a photo read, a file opened, a build started or
finished, a circuit shared, posted or said to work, a tool of the MCP server called. It also counts how many
networks used the app that day, each once, under the same keyed hash as the daily limits, deleted a day later.
The country comes from Cloudflare. The page tells the server only which thing was done, and for a build what
it was made from (a photo, a file, an example, a shared link or a drawing) and for a file which kind it was;
the counts keep no address, no circuit, no photo and nothing that says who did what.

## The MCP server

The MCP server calls no AI and keeps no circuit, schematic or part it is sent. Each network can make 500 tool
calls a day: to count them, it keeps a number for the day under the same kind of keyed hash, deleted a day
later. It also logs each call's tool, how it ended and how long it took. None of the
[tools](../README.md#use-it-from-an-ai-chat-mcp) change anything: they only look things up and work things out.
