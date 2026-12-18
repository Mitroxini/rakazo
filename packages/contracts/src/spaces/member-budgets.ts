import { oc } from "@orpc/contract";
import * as z from "zod";
import { Id } from "../ids.js";
import { PersonSchema } from "./person.js";

/** Up to $100,000 a week. Null removes the budget. */
const weeklyUsd = z.number().min(0).max(100_000).nullable();

const WeeklyBudgetsSchema = z.object({
  /** Whether the viewer is the owner or an admin, who see and set everyone's budget. */
  canManage: z.boolean(),
  /** What a member without their own budget may spend each week; null means no limit. */
  defaultBudgetUsd: z.number().nullable(),
  members: z.array(
    PersonSchema.extend({
      /** Their own budget in place of the default. */
      budgetUsd: z.number().nullable(),
      /** The budget that applies to them, their own or the default. */
      effectiveBudgetUsd: z.number().nullable(),
      /** Company-paid model spend since Monday 00:00 in their time zone. */
      spentUsd: z.number(),
    }),
  ),
});

/** Weekly model budgets, on deployments with MEMBER_WEEKLY_BUDGETS. */
export const memberBudgetsRpc = {
  /** Null when the deployment does not limit spend. */
  list: oc.input(z.object({ organizationId: Id })).output(WeeklyBudgetsSchema.nullable()),
  /** Owner and admins. Without `userId`, the default for everyone. */
  set: oc
    .input(z.object({ organizationId: Id, userId: Id.optional(), amountUsd: weeklyUsd }))
    .output(z.object({ ok: z.literal(true) })),
};
