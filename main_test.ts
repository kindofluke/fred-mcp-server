import { assert } from "@std/assert";

Deno.test("openapi.yaml is readable", async () => {
  const yaml = await Deno.readTextFile(
    new URL("./openapi.yaml", import.meta.url),
  );
  assert(yaml.includes("api.stlouisfed.org"), "spec should reference FRED API server");
  assert(yaml.includes("series"), "spec should include series endpoints");
});
