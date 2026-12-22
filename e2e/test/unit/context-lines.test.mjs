import assert from "node:assert/strict";
import {test} from "node:test";
import {build} from "esbuild";
import {Text} from "@codemirror/state";
import {Chunk} from "@codemirror/merge";

const result = await build({entryPoints: ["src/foldUnchanged.ts"], bundle: true, write: false, format: "esm"});
const {computeUnchangedRanges} = await import("data:text/javascript;base64," + Buffer.from(result.outputFiles[0].text).toString("base64"));

function gaps(before, after, context) {
  const a = Text.of(before), b = Text.of(after);
  const chunks = Chunk.build(a, b);
  const hidden = (doc, side) => computeUnchangedRanges(doc, chunks, side, context)
    .map(range => doc.sliceString(range.from, range.to));
  const result = hidden(a, "a");
  assert.deepEqual(result, hidden(b, "b"));
  return result;
}

test("hide exactly the lines outside the context on both sides of each change", () => {
  const a = ["0","1","2","3","4","5","6","7","8"];
  const b = [...a];
  b[2] = "changed";
  b[6] = "modified";
  assert.deepEqual(gaps(a,b,0), ["0\n1", "3\n4\n5", "7\n8"]);
  assert.deepEqual(gaps(a,b,1), ["0","4","8"]);
  assert.deepEqual(gaps(a,b,2), []);
  assert.deepEqual(gaps(a,b,100), []);
});

test("insertion and removal gaps match, including one blank line", () => {
  const a = ["a","b","","d","e"];
  const b = ["a","b","new","","d","e"];
  assert.deepEqual(gaps(a,b,0), ["a\nb","\nd\ne"]);
  assert.deepEqual(gaps(b,a,1), ["a","d\ne"]);
  assert.deepEqual(gaps(["","b","c"],["","x","c"],0), ["","c"]);
});

test("keep changed first and last lines and leave unchanged reviews readable", () => {
  assert.deepEqual(gaps(["a","b","c"],["x","b","z"],0), ["b"]);
  assert.deepEqual(gaps(["a","b"],["a","b"],0), []);
});
