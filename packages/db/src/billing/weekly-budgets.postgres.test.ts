import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PrismaClient } from "../database/client.js";
import { createDb } from "../database/client.js";
import { asSystem } from "../database/row-security.js";
import {
  assertWithinWeeklyBudget,
  listWeeklyBudgets,
  setWeeklyBudget,
  WeeklyBudgetReachedError,
} from "./weekly-budgets.js";

const databaseUrl = process.env.DATABASE_URL;
const describePostgres = process.env.VERIFY_DATABASE && databaseUrl ? describe : describe.skip;

// A Wednesday. In Tbilisi (UTC+4) the week began on Monday 2026-12-14 00:00, 2026-12-13T20:00Z.
const now = new Date("2026-12-16T12:00:00.000Z");

describePostgres("weekly model budgets (PostgreSQL)", () => {
  const suffix = `${process.pid}-${Date.now()}`;
  const ownerId = `budget-owner-${suffix}`;
  const memberId = `budget-member-${suffix}`;
  const organizationId = `budget-organization-${suffix}`;
  const spaceId = `budget-space-${suffix}`;
  const scope = { userId: memberId, spaceId };
  let prisma: PrismaClient;
  let close: () => Promise<void>;

  async function spend(costUsd: number, createdAt: string, billing: string | null = "deployment") {
    await asSystem(prisma).usageRecord.create({
      data: {
        spaceId,
        userId: memberId,
        provider: "openrouter",
        model: "openrouter/auto",
        costUsd,
        billing,
        createdAt: new Date(createdAt),
      },
    });
  }

  beforeAll(async () => {
    const db = createDb(databaseUrl!);
    prisma = db.prisma;
    close = async () => {
      await db.prisma.$disconnect();
      await db.pool.end();
    };
    const createdAt = new Date();
    for (const id of [ownerId, memberId]) {
      await prisma.user.create({
        data: {
          id,
          name: id,
          email: `${id}@rakazo.test`,
          emailVerified: false,
          timezone: "Asia/Tbilisi",
        },
      });
    }
    await prisma.organization.create({
      data: { id: organizationId, name: "Budget Org", slug: organizationId, createdAt },
    });
    await prisma.space.create({
      data: { id: spaceId, organizationId, name: "General", isDefault: true },
    });
    await prisma.member.createMany({
      data: [
        { id: `m-${ownerId}`, organizationId, userId: ownerId, role: "owner", createdAt },
        { id: `m-${memberId}`, organizationId, userId: memberId, role: "member", createdAt },
      ],
    });
  });

  afterAll(async () => {
    if (!prisma) return;
    await asSystem(prisma).usageRecord.deleteMany({ where: { spaceId } });
    await prisma.organization.deleteMany({ where: { id: organizationId } });
    await prisma.user.deleteMany({ where: { id: { in: [ownerId, memberId] } } });
    await close();
  });

  it("counts company-paid spend since Monday in the member's time zone against their budget", async () => {
    await assertWithinWeeklyBudget(prisma, scope, now);

    await setWeeklyBudget(prisma, { organizationId, userId: ownerId, amountUsd: 5 });
    await spend(3, "2026-12-13T21:00:00.000Z");
    // Sunday evening in Tbilisi, so last week; and a call on the member's own key.
    await spend(10, "2026-12-13T19:00:00.000Z");
    await spend(10, "2026-12-15T10:00:00.000Z", "api_key");
    await assertWithinWeeklyBudget(prisma, scope, now);

    await spend(2, "2026-12-15T11:00:00.000Z", null);
    await expect(assertWithinWeeklyBudget(prisma, scope, now)).rejects.toBeInstanceOf(
      WeeklyBudgetReachedError,
    );

    // A member's own budget replaces the default, and removing it brings the default back.
    await setWeeklyBudget(prisma, {
      organizationId,
      userId: ownerId,
      memberUserId: memberId,
      amountUsd: 20,
    });
    await assertWithinWeeklyBudget(prisma, scope, now);
    await setWeeklyBudget(prisma, {
      organizationId,
      userId: ownerId,
      memberUserId: memberId,
      amountUsd: null,
    });
    await expect(assertWithinWeeklyBudget(prisma, scope, now)).rejects.toBeInstanceOf(
      WeeklyBudgetReachedError,
    );
  });

  it("lets only the owner and admins set budgets, and shows a member only their own", async () => {
    await expect(
      setWeeklyBudget(prisma, { organizationId, userId: memberId, amountUsd: 100 }),
    ).rejects.toThrow("Only the organization's owner and admins can do that");

    const own = await listWeeklyBudgets(prisma, { organizationId, userId: memberId }, now);
    expect(own).toMatchObject({
      canManage: false,
      defaultBudgetUsd: 5,
      members: [{ userId: memberId, budgetUsd: null, effectiveBudgetUsd: 5, spentUsd: 5 }],
    });

    const all = await listWeeklyBudgets(prisma, { organizationId, userId: ownerId }, now);
    expect(all.canManage).toBe(true);
    expect(new Set(all.members.map((member) => member.userId))).toEqual(
      new Set([ownerId, memberId]),
    );
  });
});
