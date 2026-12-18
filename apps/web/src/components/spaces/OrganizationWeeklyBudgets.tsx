import { Trans, useLingui } from "@lingui/react/macro";
import { accountDisplay, formatMinorAmount, parseLimitInput } from "@rakazo/core";
import { Button, FormActions, Input } from "@rakazo/ui-web";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import type { ReactNode } from "react";
import { useState } from "react";
import { useQueryUserId, useSave } from "../../lib/query/query";
import { rpc } from "../../lib/query/rpc";
import { organizationsQuery } from "../../lib/spaces/organizations";
import { SettingsGroup, SettingsRow } from "../settings/SettingsRows";

/** Under the organization's key, so an organization change signal re-reads it. */
function weeklyBudgetsQuery(userId: string | null, organizationId: string) {
  return queryOptions({
    queryKey: [...organizationsQuery(userId).queryKey, organizationId, "budgets"],
    queryFn: () => rpc.organizations.budgets.list({ organizationId }),
  });
}

/**
 * What each member may spend on AI each week, on deployments that limit it. The owner and admins
 * set a default and any member's own budget; a member sees their own.
 */
export function OrganizationWeeklyBudgets({ organizationId }: { organizationId: string }) {
  const { t, i18n } = useLingui();
  const userId = useQueryUserId();
  const query = weeklyBudgetsQuery(userId, organizationId);
  const budgets = useQuery(query).data;
  const [editing, setEditing] = useState<string | null>(null);
  const save = useSave({
    failed: t`Could not save weekly budget`,
    save: (ask: { userId?: string; amountUsd: number | null }, client) =>
      client.organizations.budgets.set({ organizationId, ...ask }),
    stale: [query.queryKey],
    onSaved: () => setEditing(null),
  });
  if (!budgets) return null;
  const money = (usd: number) =>
    formatMinorAmount(Math.round(usd * 100), "usd", i18n.locale, { wholeWithoutCents: true });
  const perWeek = (usd: number | null) => (usd === null ? t`No limit` : t`${money(usd)} a week`);

  function row(key: string, ask: { userId?: string }, current: number | null, label: ReactNode) {
    return {
      editing: editing === key,
      onEdit: budgets?.canManage
        ? () => {
            save.reset();
            setEditing(key);
          }
        : undefined,
      onCancel: () => setEditing(null),
      onSave: (amountUsd: number | null) => save.run({ ...ask, amountUsd }),
      saving: save.pending,
      current,
      label,
    };
  }

  return (
    <SettingsGroup title={<Trans>Weekly AI budget</Trans>} data-testid="weekly-budgets">
      {budgets.canManage ? (
        <MemberBudgetRow
          {...row("default", {}, budgets.defaultBudgetUsd, <Trans>Everyone</Trans>)}
          summary={perWeek(budgets.defaultBudgetUsd)}
          removeLabel={<Trans>Remove</Trans>}
        />
      ) : null}
      {budgets.members.map((member) => (
        <MemberBudgetRow
          key={member.userId}
          {...row(
            member.userId,
            { userId: member.userId },
            member.budgetUsd,
            accountDisplay(member, member.email).label,
          )}
          description={t`${money(member.spentUsd)} spent this week`}
          summary={
            member.budgetUsd === null && member.effectiveBudgetUsd !== null
              ? t`${perWeek(member.effectiveBudgetUsd)} (default)`
              : perWeek(member.effectiveBudgetUsd)
          }
          removeLabel={<Trans>Use default</Trans>}
        />
      ))}
    </SettingsGroup>
  );
}

function MemberBudgetRow({
  label,
  description,
  summary,
  current,
  editing,
  saving,
  removeLabel,
  onEdit,
  onCancel,
  onSave,
}: {
  label: ReactNode;
  description?: string;
  summary: string;
  current: number | null;
  editing: boolean;
  saving: boolean;
  removeLabel: ReactNode;
  onEdit?: () => void;
  onCancel: () => void;
  onSave: (amountUsd: number | null) => void;
}) {
  const { t } = useLingui();
  const [amountText, setAmountText] = useState("");
  const cents = parseLimitInput(amountText);
  return (
    <SettingsRow
      label={label}
      description={description}
      control={
        editing ? null : (
          <>
            <span className="text-body-sm text-muted-foreground">{summary}</span>
            {onEdit ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setAmountText(current === null ? "" : String(current));
                  onEdit();
                }}
              >
                <Trans>Edit</Trans>
              </Button>
            ) : null}
          </>
        )
      }
    >
      {editing ? (
        <form
          className="mt-2 flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (cents !== null) onSave(cents / 100);
          }}
        >
          <Input
            aria-label={t`Amount in USD per week`}
            inputMode="decimal"
            className="w-28"
            value={amountText}
            disabled={saving}
            autoFocus
            onChange={(event) => setAmountText(event.target.value)}
          />
          <FormActions
            destructive={
              current !== null ? (
                <Button
                  type="button"
                  variant="destructive-secondary"
                  size="sm"
                  disabled={saving}
                  onClick={() => onSave(null)}
                >
                  <Trash2 data-icon="inline-start" />
                  {removeLabel}
                </Button>
              ) : null
            }
          >
            <Button type="button" variant="ghost" size="sm" disabled={saving} onClick={onCancel}>
              <Trans>Cancel</Trans>
            </Button>
            <Button type="submit" size="sm" disabled={saving || cents === null}>
              <Trans>Save</Trans>
            </Button>
          </FormActions>
        </form>
      ) : null}
    </SettingsRow>
  );
}
