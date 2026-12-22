import { test } from "node:test";
import assert from "node:assert";
import { render } from "../src/markdown.js";
import { findSensitive } from "../src/sensitive.js";

test("escapa HTML", () => assert.ok(!render("<script>alert(1)</script>").includes("<script>")));
test("títulos, listas y código", () => {
  const h = render("# T\n\n- a\n- b\n\n```\n<x>\n```");
  assert.match(h, /<h1>T<\/h1>/); assert.match(h, /<li>b<\/li>/); assert.match(h, /&lt;x&gt;/);
});
test("tablas y enlaces", () => {
  const h = render("| a | b |\n|---|---|\n| 1 | [x](https://e.com) |");
  assert.match(h, /<th>a<\/th>/); assert.match(h, /<a href="https:\/\/e.com">x<\/a>/);
});
test("bloquea javascript: en enlaces", () => assert.match(render("[x](javascript:alert(1))"), /href="#"/));
test("sensible: IP, ruta, secreto", () => {
  assert.ok(findSensitive("servidor 192.168.1.50").length);
  assert.ok(findSensitive("en /home/ogavirt/media").length);
  assert.ok(findSensitive("password: hunter2hunter2").length);
  assert.equal(findSensitive("Una web de scraps de precios, v0.1.0").length, 0);
});
