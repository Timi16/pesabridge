import assert from "node:assert/strict";
import { test } from "node:test";
import { retryDropped } from "./db.ts";

test("a dropped connection is tried again, other errors are not", async () => {
  let n = 0;
  const flaky = async () => {
    if (++n < 3) throw Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" });
    return "ok";
  };
  assert.equal(await retryDropped(flaky, [1, 1]), "ok");
  assert.equal(n, 3);

  n = 0;
  await assert.rejects(retryDropped(async () => { n++; throw new Error("Connection terminated unexpectedly"); }, [1, 1]));
  assert.equal(n, 3);

  n = 0;
  await assert.rejects(retryDropped(async () => { n++; throw Object.assign(new Error("duplicate key"), { code: "23505" }); }, [1, 1]));
  assert.equal(n, 1);
});
