import { spendingPeriodStart, WEEKLY_BUDGET_REACHED_ERROR } from "@rakazo/core";
import type { PrismaClient } from "../database/client.js";
import { runAsSystem } from "../database/row-security.js";
import { IsolationError } from "../database/scope.js";
import {
  OrganizationAdminRequiredError,
  OrganizationMemberNotFoundError,
  organizationRole,
} from "../spaces/organization-members.js";
import { GUEST_ROLE } from "./billing.js";

/**
 * Set on deployments where an organization's owner and admins cap what each member may spend on
 * company-paid model calls per week, from Monday 00:00 in the member's own time zone.
 */
export function memberWeeklyBudgets(source: NodeJS.ProcessEnv = process.env): boolean {
  return source.MEMBER_WEEKLY_BUDGETS?.trim() === "true";
}

/** A call on the member's own connection is theirs to pay; everything else is the company's. */
const PERSONAL_BILLING = ["api_key", "subscription", "custom_endpoint"];

export class WeeklyBudgetReachedError extends Error {
  constructor() {
    super(WEEKLY_BUDGET_REACHED_ERROR);
    this.name = "WeeklyBudgetReachedError";
  }
}

type BudgetClient = Pick<
  PrismaClient,
  "member" | "space" | "user" | "organizationWeeklyBudget" | "memberWeeklyBudget" | "$queryRaw"
>;

const toMicros = (usd: number) => BigInt(Math.round(usd * 1_000_000));
const toUsd = (micros: bigint) => Number(micros) / 1_000_000;

async function weekStart(prisma: BudgetClient, userId: string, now: Date) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { timezone: true } });
  return spendingPeriodStart("week", now, user?.timezone, now);
}

async function spentMicros(
  prisma: BudgetClient,
  organizationId: string,
  userId: string,
  since: Date,
): Promise<bigint> {
  const [row] = await prisma.$queryRaw<{ usd: number | null }[]>`
    SELECT SUM(u."costUsd")::float8 AS usd
    FROM usage_records u JOIN spaces s ON s.id = u."spaceId"
    WHERE s."organizationId" = ${organizationId} AND u."userId" = ${userId}
      AND u."createdAt" >= ${since}
      AND (u.billing IS NULL OR u.billing <> ALL(${PERSONAL_BILLING}))`;
  return toMicros(row?.usd ?? 0);
}

/** Refuses a model call once the member's spend this week has reached their budget. */
export function assertWithinWeeklyBudget(
  prisma: BudgetClient,
  scope: { userId: string; spaceId: string },
  now = new Date(),
): Promise<void> {
  return runAsSystem("check a member's weekly model budget", async () => {
    const space = await prisma.space.findUnique({
      where: { id: scope.spaceId },
      select: { organizationId: true },
    });
    if (!space) return;
    const member = await prisma.member.findFirst({
      where: { organizationId: space.organizationId, userId: scope.userId },
      select: {
        weeklyBudget: { select: { amountMicros: true } },
        organization: { select: { weeklyBudget: { select: { amountMicros: true } } } },
      },
    });
    const budget =
      member?.weeklyBudget?.amountMicros ?? member?.organization.weeklyBudget?.amountMicros;
    if (budget == null) return;
    const since = await weekStart(prisma, scope.userId, now);
    if ((await spentMicros(prisma, space.organizationId, scope.userId, since)) >= budget)
      throw new WeeklyBudgetReachedError();
  });
}

async function callerRole(prisma: BudgetClient, organizationId: string, userId: string) {
  const member = await prisma.member.findFirst({
    where: { organizationId, userId, role: { not: GUEST_ROLE } },
    select: { role: true },
  });
  if (!member) throw new IsolationError();
  return organizationRole(member.role);
}

/**
 * The organization's default and each member's budget and spend this week. Owner and admins see
 * everyone; a member sees only their own row.
 */
export function listWeeklyBudgets(
  prisma: BudgetClient,
  input: { organizationId: string; userId: string },
  now = new Date(),
) {
  return runAsSystem("list an organization's weekly model budgets", async () => {
    const canManage = (await callerRole(prisma, input.organizationId, input.userId)) !== "member";
    const [organization, rows] = await Promise.all([
      prisma.organizationWeeklyBudget.findUnique({
        where: { organizationId: input.organizationId },
        select: { amountMicros: true },
      }),
      prisma.member.findMany({
        where: {
          organizationId: input.organizationId,
          role: { not: GUEST_ROLE },
          ...(canManage ? {} : { userId: input.userId }),
        },
        select: {
          userId: true,
          user: { select: { name: true, email: true, image: true } },
          weeklyBudget: { select: { amountMicros: true } },
        },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      }),
    ]);
    const members = await Promise.all(
      rows.map(async (row) => {
        const since = await weekStart(prisma, row.userId, now);
        const spent = await spentMicros(prisma, input.organizationId, row.userId, since);
        const own = row.weeklyBudget?.amountMicros;
        const budget = own ?? organization?.amountMicros;
        return {
          userId: row.userId,
          ...row.user,
          budgetUsd: own == null ? null : toUsd(own),
          effectiveBudgetUsd: budget == null ? null : toUsd(budget),
          spentUsd: toUsd(spent),
        };
      }),
    );
    return {
      canManage,
      defaultBudgetUsd: organization ? toUsd(organization.amountMicros) : null,
      members,
    };
  });
}

/**
 * Owner and admins. Sets the default for everyone, or one member's own budget when `memberUserId`
 * is given. Null removes it: no default limit, or the member goes back to the default.
 */
export function setWeeklyBudget(
  prisma: BudgetClient,
  input: {
    organizationId: string;
    userId: string;
    memberUserId?: string;
    amountUsd: number | null;
  },
) {
  return runAsSystem("set a weekly model budget", async () => {
    if ((await callerRole(prisma, input.organizationId, input.userId)) === "member")
      throw new OrganizationAdminRequiredError();
    const amountMicros = input.amountUsd === null ? null : toMicros(input.amountUsd);
    if (input.memberUserId === undefined) {
      const where = { organizationId: input.organizationId };
      if (amountMicros === null) await prisma.organizationWeeklyBudget.deleteMany({ where });
      else
        await prisma.organizationWeeklyBudget.upsert({
          where,
          create: { ...where, amountMicros },
          update: { amountMicros },
        });
      return;
    }
    const member = await prisma.member.findFirst({
      where: {
        organizationId: input.organizationId,
        userId: input.memberUserId,
        role: { not: GUEST_ROLE },
      },
      select: { id: true },
    });
    if (!member) throw new OrganizationMemberNotFoundError();
    const where = { memberId: member.id };
    if (amountMicros === null) await prisma.memberWeeklyBudget.deleteMany({ where });
    else
      await prisma.memberWeeklyBudget.upsert({
        where,
        create: { ...where, amountMicros },
        update: { amountMicros },
      });
  });
}
