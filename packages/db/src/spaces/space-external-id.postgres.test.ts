import { afterAll, describe, expect, it } from "vitest";
import type { PrismaClient } from "../database/client.js";
import { createDb } from "../database/client.js";
import { asSystem } from "../database/row-security.js";
import { setSpaceExternalIdForMember } from "./set-space-external-id.js";
import { SpaceExternalIdTakenError } from "./space-external-id.js";
import { createSpaceForMember } from "./spaces.js";

const databaseUrl = process.env.DATABASE_URL;
const describePostgres = process.env.VERIFY_DATABASE && databaseUrl ? describe : describe.skip;

describePostgres("Space IDs (PostgreSQL)", () => {
  const suffix = `${process.pid}-${Date.now()}`;
  const userId = `external-id-user-${suffix}`;
  const organizationId = `external-id-organization-${suffix}`;
  const homeSpaceId = `external-id-space-${suffix}`;
  let system: PrismaClient;
  let close: () => Promise<void>;

  afterAll(async () => {
    if (!system) return;
    await system.organization.deleteMany({ where: { id: organizationId } });
    await system.user.deleteMany({ where: { id: userId } });
    await close();
  });

  it("keeps each ID to one Space of the organization, ignoring case", async () => {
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

    const first = await createSpaceForMember(system, {
      currentSpaceId: homeSpaceId,
      userId,
      name: "Acme",
      externalId: " C-1042 ",
    });
    expect(first.externalId).toBe("C-1042");
    await expect(
      createSpaceForMember(system, {
        currentSpaceId: homeSpaceId,
        userId,
        name: "Acme again",
        externalId: "c-1042",
      }),
    ).rejects.toBeInstanceOf(SpaceExternalIdTakenError);
    // The refused create left no Space behind.
    expect(await system.space.count({ where: { organizationId } })).toBe(2);

    await expect(
      setSpaceExternalIdForMember(system, { userId, spaceId: homeSpaceId, externalId: "C-1042" }),
    ).rejects.toBeInstanceOf(SpaceExternalIdTakenError);
    // Saving a Space's own ID again, or clearing it, frees nothing up wrongly.
    await setSpaceExternalIdForMember(system, { userId, spaceId: first.id, externalId: "c-1042" });
    await setSpaceExternalIdForMember(system, { userId, spaceId: first.id, externalId: "" });
    expect(
      await setSpaceExternalIdForMember(system, {
        userId,
        spaceId: homeSpaceId,
        externalId: "C-1042",
      }),
    ).toEqual({ id: homeSpaceId, externalId: "C-1042" });
  });
});
