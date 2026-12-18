import type { ModelBilling, ModelCallObserver } from "@rakazo/adapter-kit";
import type { PrismaClient } from "@rakazo/db";
import { assertWithinWeeklyBudget, memberWeeklyBudgets } from "@rakazo/db";

const PERSONAL_BILLING = new Set<ModelBilling>(["api_key", "subscription", "custom_endpoint"]);
const budgeted = new WeakSet<ModelCallObserver>();

/**
 * With MEMBER_WEEKLY_BUDGETS, refuses each company-paid model call once the member has spent
 * their weekly budget, and otherwise leaves the call to any credit metering already on it. A call
 * already running finishes, so spend can pass the budget by that call.
 */
export function withWeeklyBudget<
  T extends { billing?: ModelBilling; callObserver?: ModelCallObserver },
>(
  prisma: PrismaClient,
  scope: { userId: string; spaceId: string },
  resolved: T,
): Omit<T, "callObserver"> & { callObserver?: ModelCallObserver } {
  const inner = resolved.callObserver;
  if (
    !memberWeeklyBudgets() ||
    (inner && budgeted.has(inner)) ||
    (resolved.billing && PERSONAL_BILLING.has(resolved.billing))
  )
    return resolved;
  const callObserver: ModelCallObserver = {
    beforeCall: async (call) => {
      await assertWithinWeeklyBudget(prisma, scope);
      return inner ? inner.beforeCall(call) : "weekly-budget";
    },
    afterCall: (reservationId, usage) => inner?.afterCall(reservationId, usage),
    ...(inner?.onRequestId
      ? { onRequestId: (reservationId, id) => inner.onRequestId!(reservationId, id) }
      : {}),
  };
  budgeted.add(callObserver);
  return { ...resolved, callObserver };
}
