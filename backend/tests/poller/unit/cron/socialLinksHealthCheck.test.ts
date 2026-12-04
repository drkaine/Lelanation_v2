import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkGenericLink } from "../../../../src/cron/socialLinksHealthCheck.js";

let server: Server;
let base = "";

beforeAll(async () => {
  server = createServer((req, res) => {
    // YouTube : ~17 Ko d'en-têtes, au-delà des 16 Ko par défaut de fetch (UND_ERR_HEADERS_OVERFLOW).
    if (req.url === "/big") res.setHeader("x-big", "a".repeat(30_000));
    res.statusCode = req.url === "/missing" ? 404 : 200;
    res.end("ok");
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

describe("checkGenericLink", () => {
  it("accepte une réponse aux en-têtes volumineux", async () => {
    const r = await checkGenericLink({ name: "YouTube", url: `${base}/big`, type: "generic" });
    expect(r).toMatchObject({ ok: true, statusCode: 200 });
  });
  it("signale un lien en 404", async () => {
    const r = await checkGenericLink({ name: "X", url: `${base}/missing`, type: "generic" });
    expect(r).toMatchObject({ ok: false, reason: "http 404" });
  });
});
