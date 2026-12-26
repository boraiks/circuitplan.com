// Few words on every screen: a button is one or two, and what a screen says of itself is short.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';

const SRC = new URL('../src/', import.meta.url);
// The catalog's own review page is ours, and the scene and the drawings say nothing.
const files = (readdirSync(SRC, { recursive: true }) as string[]).map((f) => f.replaceAll('\\', '/')).filter((f) => f.endsWith('.tsx') && !/^(ReviewScreen|DebugScreen|scene)/.test(f));

const words = (text: string): number => text.trim().split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
// Those with more, each for a reason: a sentence with a link in it, a list, or a name that comes after.
const LONGER = new Set(['Who reads it?', 'choose a picture', 'How it works', 'Use my AI']);

// What a button reads: its texts, and each side of a choice between two. A value put in counts for nothing.
function texts(node: ts.Node, out: string[] = []): string[] {
  if (ts.isJsxText(node)) out.push(node.text);
  else if (ts.isStringLiteral(node) && !ts.isJsxAttribute(node.parent) && !ts.isBinaryExpression(node.parent) && !ts.isCallExpression(node.parent)) out.push(node.text);
  if (ts.isJsxAttributes(node)) return out;
  ts.forEachChild(node, (n) => void texts(n, out));
  return out;
}

test('a button is one or two words', () => {
  let seen = 0;
  const long: string[] = [];
  for (const file of files) {
    const source = ts.createSourceFile(file, readFileSync(new URL(file, SRC), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const walk = (node: ts.Node): void => {
      const tag = ts.isJsxElement(node) ? node.openingElement.tagName.getText() : '';
      const looks = ts.isJsxElement(node) ? node.openingElement.attributes.getText() : '';
      if (tag === 'button' || (tag === 'a' && /className="btn/.test(looks))) {
        for (const t of texts(node).map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean)) {
          seen++;
          if (words(t) > 2 && !LONGER.has(t)) long.push(`${file}: "${t}"`);
        }
      }
      ts.forEachChild(node, walk);
    };
    walk(source);
  }
  assert.deepEqual(long, []);
  assert.ok(seen > 80, String(seen));
});

test('no line a screen says of itself is a paragraph', () => {
  // The privacy lines say all they have to.
  const wrong: string[] = [];
  const WHOLE = /deleted within 30 days|goes to the chat you pick/;
  for (const file of files) {
    const source = ts.createSourceFile(file, readFileSync(new URL(file, SRC), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const walk = (node: ts.Node): void => {
      const attribute = ts.isJsxAttribute(node.parent ?? node) ? (node.parent as ts.JsxAttribute).name.getText() : '';
      if ((ts.isJsxText(node) || ts.isStringLiteral(node)) && !attribute && /^[A-Z"][^<>{}]*[a-z] [a-z]/.test(node.text.trim())) {
        const t = node.text.replace(/\s+/g, ' ').trim();
        const long = file === 'Footer.tsx' ? 110 : 90;
        if (!WHOLE.test(t) && (t.length > long || t.split(/(?<=[.?!]) (?=[A-Z])/).length > 2 || /;|\u2014|\u2013/.test(t))) wrong.push(`${file}: ${t.length}: ${t}`);
      }
      ts.forEachChild(node, walk);
    };
    walk(source);
  }
  assert.deepEqual(wrong, []);
});
