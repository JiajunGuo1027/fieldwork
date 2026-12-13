import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";
import {
  endpoint,
  pairing,
  seal,
  unpack,
} from "../plugins/fieldwork-qa/scripts/channel.mjs";

test("Live loopback • browser isolation, expiry, replay and denied operations", async () => {
  const key = pairing();
  const call = async (body, headers = {}) =>
    fetch("http://" + endpoint + "/v1/assistant", {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream", ...headers },
      body,
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
  const frame = {
    time: Date.now(),
    nonce: randomUUID(),
    input: { action: "read", search: "__transport_test__" },
  };
  const payload = seal(key, "qa:request", frame);
  assert.equal(
    (await call(payload, { Origin: "http://localhost" })).status,
    403,
  );
  assert.equal(
    (await call(seal(randomBytes(32), "qa:request", frame))).status,
    403,
  );
  assert.equal(
    (
      await call(
        seal(key, "qa:request", { ...frame, time: frame.time - 60000 }),
      )
    ).status,
    403,
  );
  const first = await call(payload);
  assert.equal(first.status, 200);
  const data = await first.text();
  assert.throws(() => unpack(key, "qa:response:" + randomUUID(), data));
  const r = unpack(key, "qa:response:" + frame.nonce, data);
  assert.ok(r.environment === "fieldwork-qa" || r.error === "assistant_off");
  assert.equal((await call(payload)).status, 403);
  for (const action of [
    "approve",
    "auto",
    "undo",
    "delete",
    "sql",
    "disconnect",
  ]) {
    const nonce = randomUUID();
    const x = await call(
      seal(key, "qa:request", { time: Date.now(), nonce, input: { action } }),
    );
    assert.equal(
      unpack(key, "qa:response:" + nonce, await x.text()).error,
      "invalid_action",
    );
  }
});
