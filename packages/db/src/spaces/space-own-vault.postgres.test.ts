import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PrismaClient } from "../database/client.js";
import { createDb } from "../database/client.js";
import { asSystem } from "../database/row-security.js";
import {
  OwnVaultRequiredError,
  setSpaceSettingOverride,
  settingsTarget,
  spaceSettingOverrides,
} from "./space-settings.js";
import { createSpaceForMember } from "./spaces.js";

const databaseUrl = process.env.DATABASE_URL;
const describePostgres = process.env.VERIFY_DATABASE && databaseUrl ? describe : describe.skip;

describePostgres("Own vault in every Space (PostgreSQL)", () => {
  const suffix = `${process.pid}-${Date.now()}`;
  const userId = `own-vault-user-${suffix}`;
  const organizationId = `own-vault-organization-${suffix}`;
  const homeSpaceId = `own-vault-space-${suffix}`;
  let system: PrismaClient;
  let close: () => Promise<void>;

  const previous = process.env.SPACE_OWN_VAULTS;
  beforeAll(() => {
    process.env.SPACE_OWN_VAULTS = "true";
  });

  afterAll(async () => {
    if (previous === undefined) delete process.env.SPACE_OWN_VAULTS;
    else process.env.SPACE_OWN_VAULTS = previous;
    if (!system) return;
    await system.organization.deleteMany({ where: { id: organizationId } });
    await system.user.deleteMany({ where: { id: userId } });
    await close();
  });

  it("gives every Space its own vault when the deployment asks, and keeps it", async () => {
    const db = createDb(databaseUrl!);
    system = asSystem(db.prisma);
    close = async () => {
      await db.prisma.$disconnect();
      await db.pool.end();
    };
    const createdAt = new Date();
    await system.user.create({
      data: { id: userId, name: userId, email: `${userId}@rakazo.test`, emailVerified: false },
    });
    await system.organization.create({
      data: { id: organizationId, name: "Clients", slug: organizationId, createdAt },
    });
    await system.member.create({
      data: { id: `${userId}-member`, organizationId, userId, role: "owner", createdAt },
    });
    await system.space.create({
      data: { id: homeSpaceId, organizationId, name: "Home", isDefault: true },
    });
    await system.spaceMember.create({
      data: {
        id: `${userId}-home`,
        spaceId: homeSpaceId,
        organizationId,
        userId,
        role: "owner",
        createdAt,
      },
    });
    const client = await createSpaceForMember(system, {
      currentSpaceId: homeSpaceId,
      userId,
      name: "Acme",
    });

    for (const spaceId of [homeSpaceId, client.id]) {
      expect(await settingsTarget(system, { userId, spaceId }, "credentials")).toBe("space");
      expect(await spaceSettingOverrides(system, { userId, spaceId })).toEqual(["credentials"]);
      await expect(
        setSpaceSettingOverride(system, { userId, spaceId }, "credentials", false),
      ).rejects.toBeInstanceOf(OwnVaultRequiredError);
    }
  });
});
