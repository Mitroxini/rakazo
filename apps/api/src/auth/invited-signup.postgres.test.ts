import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TransactionalEmailProvider } from "@rakazo/adapter-kit";
import { FakeSandboxProvider } from "@rakazo/adapters";
import type { PrismaClient } from "@rakazo/db";
import { asSystem, bootstrapUserSpace } from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AppHandles } from "../app.js";
import { createApp } from "../app.js";

const databaseUrl = process.env.VERIFY_DATABASE === "1" ? process.env.DATABASE_URL : undefined;
const describePostgres = databaseUrl ? describe : describe.skip;
const webOrigin = "http://127.0.0.1:5173";

describePostgres("sign-up by invitation while sign-up is closed (PostgreSQL)", () => {
  let handles: AppHandles;
  let system: PrismaClient;
  let dataDir: string;
  let organizationId: string;
  let inviterId: string;
  const sent: Array<{ to: string; text: string }> = [];
  const email: TransactionalEmailProvider = {
    describe: () => ({
      id: "offline-email",
      contractVersion: "1",
      adapterVersion: "1",
      capabilities: { transactional: true },
    }),
    send: async (message) => {
      sent.push({ to: String(message.to), text: message.text });
    },
  };

  const previous = process.env.SIGNUP_BY_INVITATION;

  beforeAll(async () => {
    process.env.SIGNUP_BY_INVITATION = "true";
    dataDir = await mkdtemp(join(tmpdir(), "rakazo-invited-signup-"));
    handles = await createApp({
      databaseUrl: databaseUrl!,
      dataDir,
      sandboxProvider: "docker",
      sandbox: new FakeSandboxProvider(),
      agentRuntime: "scripted",
      wakeupDriver: "memory",
      signupsEnabled: "false",
      signupAllowlist: "@company.test",
      webOrigin,
      authUrl: webOrigin,
      authSecret: "invited-signup-secret-with-32-characters",
      email,
    });
    system = asSystem(handles.prisma);
    const inviter = await system.user.create({
      data: { id: randomUUID(), name: "Owner", email: "owner@company.test", emailVerified: true },
    });
    inviterId = inviter.id;
    const personal = await bootstrapUserSpace(system, inviter);
    ({ organizationId } = await system.space.findUniqueOrThrow({
      where: { id: personal.spaceId },
    }));
  });
  afterAll(async () => {
    if (previous === undefined) delete process.env.SIGNUP_BY_INVITATION;
    else process.env.SIGNUP_BY_INVITATION = previous;
    await handles?.stop();
    if (dataDir) await rm(dataDir, { recursive: true, force: true });
  });

  function auth(path: string, body: object) {
    return handles.app.request(`/api/auth${path}`, {
      method: "POST",
      headers: { origin: webOrigin, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  }
  async function signInWithCode(address: string) {
    const requested = await auth("/email-otp/send-verification-otp", {
      email: address,
      type: "sign-in",
    });
    expect(requested.status).toBe(200);
    // Delivery is not awaited, so give a code that is coming a moment to arrive.
    await new Promise((resolve) => setTimeout(resolve, 200));
    const otp = sent.findLast((message) => message.to.includes(address))?.text.match(/\b\d{6}\b/);
    return otp ? auth("/sign-in/email-otp", { email: address, otp: otp[0] }) : undefined;
  }
  const invite = (address: string, status = "pending", expiresAt = new Date(Date.now() + 60_000)) =>
    system.invitation.create({
      data: {
        id: randomUUID(),
        organizationId,
        email: address,
        role: "member",
        status,
        expiresAt,
        inviterId,
      },
    });
  const account = (address: string) => system.user.findUnique({ where: { email: address } });

  it("lets an invited address create an account with an emailed code", async () => {
    await invite("client@elsewhere.test");
    const response = await signInWithCode("client@elsewhere.test");
    expect(response?.status).toBe(200);
    expect(await account("client@elsewhere.test")).toMatchObject({ emailVerified: true });
  });

  it("refuses addresses without a pending invitation", async () => {
    await invite("cancelled@elsewhere.test", "canceled");
    await invite("expired@elsewhere.test", "pending", new Date(Date.now() - 60_000));
    for (const address of [
      "stranger@elsewhere.test",
      "colleague@company.test",
      "cancelled@elsewhere.test",
      "expired@elsewhere.test",
    ]) {
      expect(await signInWithCode(address), address).toBeUndefined();
      expect(await account(address), address).toBeNull();
    }
  });

  it("keeps password sign-up closed, so an invited address must prove its mailbox", async () => {
    await invite("unproven@elsewhere.test");
    const response = await auth("/sign-up/email", {
      email: "unproven@elsewhere.test",
      password: "a-long-test-password-123",
      name: "Unproven",
    });
    expect(response.status).toBe(400);
    expect(await account("unproven@elsewhere.test")).toBeNull();
  });
});
