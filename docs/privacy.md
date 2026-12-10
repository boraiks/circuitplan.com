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

## The MCP server

The MCP server calls no AI and keeps no circuit or schematic it is sent; for its daily limit it counts tool calls
per network (see [Use it from an AI chat](../README.md#use-it-from-an-ai-chat-mcp)).
