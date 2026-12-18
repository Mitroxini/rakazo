import type { BotSecretDestination } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { asSystem, createDb, runAsSystem, runAsTenant } from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listBotSecretMetadata, revealBotSecret, storeBotSecret } from "../bot-secrets.js";
import { EncryptedSecretStore } from "../secrets.js";
import { freeName, shareSpaceVaultItems } from "./vault-share.js";

// DATABASE_URL as the runtime login, so row security applies, and DATABASE_MIGRATION_URL as the
// owner for the fixtures, as `pnpm test:integration` provides.
const runtimeUrl = process.env.DATABASE_URL;
const migrationUrl = process.env.DATABASE_MIGRATION_URL;
const describePostgres =
  process.env.VERIFY_DATABASE && runtimeUrl && migrationUrl && runtimeUrl !== migrationUrl
    ? describe
    : describe.skip;

describe("freeName", () => {
  it("keeps a free name and otherwise avoids names and exported variables already taken", () => {
    expect(freeName("bank", ["card"])).toBe("bank");
    expect(freeName("bank", ["bank", "bank-2"])).toBe("bank-3");
    expect(freeName("bank-key", ["BANK_KEY"])).toBe("bank-key-2");
    expect(freeName("a".repeat(64), ["a".repeat(64)])).toBe(`${"a".repeat(62)}-2`);
  });
});

describePostgres("One vault per Space for all its members (PostgreSQL)", () => {
  const suffix = `${process.pid}-${Date.now()}`;
  const organizationId = `shared-vault-org-${suffix}`;
  const owner = `shared-vault-owner-${suffix}`;
  const member = `shared-vault-member-${suffix}`;
  const clientSpace = `shared-vault-client-${suffix}`;
  const otherSpace = `shared-vault-other-${suffix}`;
  const secretStore = new EncryptedSecretStore("test-only-encryption-key");
  let runtime: ReturnType<typeof createDb>;
  let fixtures: ReturnType<typeof createDb>;
  let system: PrismaClient;
  const previous = {
    own: process.env.SPACE_OWN_VAULTS,
    shared: process.env.SHARED_SPACE_VAULTS,
  };

  const setShared = (on: boolean) => {
    if (on) process.env.SHARED_SPACE_VAULTS = "true";
    else delete process.env.SHARED_SPACE_VAULTS;
  };

  beforeAll(async () => {
    process.env.SPACE_OWN_VAULTS = "true";
    runtime = createDb(runtimeUrl!);
    fixtures = createDb(migrationUrl!);
    system = asSystem(fixtures.prisma);
    const createdAt = new Date();
    await system.organization.create({
      data: { id: organizationId, name: "Firm", slug: organizationId, createdAt },
    });
    for (const [userId, role] of [
      [owner, "owner"],
      [member, "member"],
    ] as const) {
      await system.user.create({
        data: { id: userId, name: userId, email: `${userId}@rakazo.test`, emailVerified: true },
      });
      await system.member.create({
        data: { id: `${userId}-m`, organizationId, userId, role, createdAt },
      });
    }
    await system.space.createMany({
      data: [
        { id: clientSpace, organizationId, name: "Acme" },
        { id: otherSpace, organizationId, name: "Globex" },
      ],
    });
    // The member joined first, so the keeper is the owner because of their role.
    const memberships = [
      [clientSpace, member, "member", 1],
      [clientSpace, owner, "owner", 2],
      [otherSpace, owner, "owner", 3],
      [otherSpace, member, "member", 4],
    ] as const;
    for (const [spaceId, userId, role, second] of memberships) {
      await system.spaceMember.create({
        data: {
          id: `${spaceId}-${userId}`,
          spaceId,
          organizationId,
          userId,
          role,
          createdAt: new Date(createdAt.getTime() + second * 1000),
        },
      });
    }
  });

  afterAll(async () => {
    if (previous.own === undefined) delete process.env.SPACE_OWN_VAULTS;
    else process.env.SPACE_OWN_VAULTS = previous.own;
    if (previous.shared === undefined) delete process.env.SHARED_SPACE_VAULTS;
    else process.env.SHARED_SPACE_VAULTS = previous.shared;
    if (system) {
      await system.organization.deleteMany({ where: { id: organizationId } });
      await system.user.deleteMany({ where: { id: { in: [owner, member] } } });
    }
    for (const db of [runtime, fixtures]) {
      if (!db) continue;
      await db.prisma.$disconnect();
      await db.pool.end();
    }
  });

  const scope = (userId: string, spaceId: string) => ({ userId, spaceId });
  const save = (userId: string, spaceId: string, name: string, password: string) =>
    runAsTenant(scope(userId, spaceId), () =>
      storeBotSecret({
        prisma: runtime.prisma,
        secretStore,
        scope: scope(userId, spaceId),
        destination: {
          name,
          origin: "https://bank.example.test",
          auth: { type: "login" },
        } as BotSecretDestination,
        plaintext: JSON.stringify({
          fields: [{ label: "Password", value: password, hidden: true }],
        }),
      }),
    );
  const names = (userId: string, spaceId: string) =>
    runAsTenant(scope(userId, spaceId), async () =>
      (await listBotSecretMetadata(runtime.prisma, scope(userId, spaceId))).map((row) => row.name),
    );
  const password = (userId: string, spaceId: string, name: string) =>
    runAsTenant(scope(userId, spaceId), async () => {
      const value = await revealBotSecret({
        prisma: runtime.prisma,
        secretStore,
        scope: scope(userId, spaceId),
        name,
      });
      return value && "fields" in value ? value.fields[0]?.value : undefined;
    });

  it("moves what members saved alone into the Space's one vault, which every member uses", async () => {
    // Before sharing, each member keeps their own copy of the Space's vault.
    setShared(false);
    await save(member, clientSpace, "bank", "fake-member-bank");
    await save(owner, clientSpace, "bank", "fake-owner-bank");
    await save(member, otherSpace, "globex-bank", "fake-globex");
    expect(await names(owner, clientSpace)).toEqual(["bank"]);

    setShared(true);
    const moved = await runAsSystem("share space vaults in a test", () =>
      shareSpaceVaultItems(fixtures.prisma, secretStore),
    );
    expect(moved.renamed).toContainEqual({ spaceId: clientSpace, from: "bank", to: "bank-2" });
    expect(
      await system.space.findMany({
        where: { id: { in: [clientSpace, otherSpace] } },
        select: { id: true, vaultKeeperId: true },
        orderBy: { name: "asc" },
      }),
    ).toEqual([
      { id: clientSpace, vaultKeeperId: owner },
      { id: otherSpace, vaultKeeperId: owner },
    ]);

    for (const userId of [owner, member]) {
      expect(await names(userId, clientSpace)).toEqual(["bank", "bank-2"]);
      expect(await password(userId, clientSpace, "bank")).toBe("fake-owner-bank");
      expect(await password(userId, clientSpace, "bank-2")).toBe("fake-member-bank");
      expect(await names(userId, otherSpace)).toEqual(["globex-bank"]);
    }

    // A save by any member lands in the one vault, and never in another Space's.
    await save(member, clientSpace, "card", "fake-card");
    expect(await names(owner, clientSpace)).toEqual(["bank", "bank-2", "card"]);
    expect(await password(owner, clientSpace, "card")).toBe("fake-card");
    expect(await names(owner, otherSpace)).toEqual(["globex-bank"]);

    // Someone outside the Space reads nothing of it, even with its id.
    await system.spaceMember.delete({ where: { id: `${otherSpace}-${member}` } });
    expect(await names(member, otherSpace)).toEqual([]);
  });
});
