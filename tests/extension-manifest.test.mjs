// The popup and the site show the extension's version_name: it must name the same version as "version".
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("extension manifest: version_name starts with version", () => {
  const m = JSON.parse(readFileSync(new URL("../extension/manifest.json", import.meta.url), "utf8"));
  if (m.version_name) assert.ok(m.version_name.startsWith(`${m.version} `) || m.version_name === m.version, `version ${m.version}, version_name ${m.version_name}`);
});
