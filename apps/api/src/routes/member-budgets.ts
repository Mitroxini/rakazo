import { listWeeklyBudgets, memberWeeklyBudgets, setWeeklyBudget } from "@rakazo/db";
import type { RouterContext } from "./context.js";

export function memberBudgetsRoutes({ deps, authed }: RouterContext) {
  const budgets = authed.organizations.budgets;
  return {
    list: budgets.list.handler(({ context, input }) =>
      memberWeeklyBudgets()
        ? listWeeklyBudgets(deps.prisma, {
            organizationId: input.organizationId,
            userId: context.actor.userId,
          })
        : null,
    ),
    set: budgets.set.handler(async ({ context, input }) => {
      await setWeeklyBudget(deps.prisma, {
        organizationId: input.organizationId,
        userId: context.actor.userId,
        ...(input.userId ? { memberUserId: input.userId } : {}),
        amountUsd: input.amountUsd,
      });
      void deps.events?.publishOrganizationChange?.(input.organizationId);
      return { ok: true as const };
    }),
  };
}
