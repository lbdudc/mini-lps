/* Properties hidden in the QGIS attribute table (hidden) or only carrying data to the map
   (internal, e.g. the computed label text gp_label) stay out of lists, forms and search.
   Run with `npm test`. */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const platform = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src", "platform");
const require = createRequire(import.meta.url);
const modelTransformation = require(path.join(platform, "transformation.js"));

/* spl-js-engine gives the templates normalize and camelToSnake; these stand-ins are enough
   for plain property names */
const extra = () => {
  const context = {
    normalize: (name) => name,
    camelToSnake: (name) => name.replace(/[A-Z]/g, (c) => "_" + c.toLowerCase()),
  };
  vm.runInNewContext(fs.readFileSync(path.join(platform, "extra.js"), "utf-8"), context);
  return context;
};

const entity = () => ({
  name: "Municipios",
  displayString: "$nombre",
  properties: [
    { name: "id", class: "Long (autoinc)", pk: true },
    { name: "nombre", class: "String" },
    { name: "codigo", class: "String", hidden: true },
    { name: "gpLabel", class: "String", hidden: true, internal: true },
    { name: "poblacion", class: "Integer" },
    { name: "geometry", class: "MultiPolygon" },
  ],
});

const product = (entities) => ({
  features: ["GUI_Forms", "GUI_Lists"],
  basicData: { name: "test" },
  data: { dataModel: { entities } },
});

test("lists and forms leave hidden and internal properties out", () => {
  const out = modelTransformation(product([entity()]));
  const listed = out.data.lists[0].properties.map((p) => p.property);
  const formed = out.data.forms[0].properties.map((p) => p.property);
  assert.deepEqual(listed, ["id", "nombre", "poblacion"]);
  assert.deepEqual(formed, ["id", "nombre", "poblacion", "geometry"]);
});

test("a hidden display string does not leave a hole in the list", () => {
  const e = entity();
  e.displayString = "$codigo";
  const out = modelTransformation(product([e]));
  const listed = out.data.lists[0].properties.map((p) => p && p.property);
  assert.deepEqual(listed, ["id", "nombre", "poblacion"]);
});

test("the map's search only looks into public text columns", () => {
  const { searchableColumns, isPublicProperty } = extra();
  assert.deepEqual(Array.from(searchableColumns(entity())), ["nombre"]);
  assert.equal(isPublicProperty({ name: "nombre" }), true);
  assert.equal(isPublicProperty({ name: "codigo", hidden: true }), false);
  assert.equal(isPublicProperty({ name: "gpLabel", internal: true }), false);
});
