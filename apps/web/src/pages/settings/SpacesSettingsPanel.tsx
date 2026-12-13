import { Trans, useLingui } from "@lingui/react/macro";
import { useListSearch } from "@rakazo/chat-ui/hooks";
import { Button, ListSearchInput } from "@rakazo/ui-web";
import { ChevronRight, Plus } from "lucide-react";
import { SettingsGroup } from "../../components/settings/SettingsRows";
import { isComposingKey } from "../shell/shell-shortcuts";

/** Every Space this person can open, each by name, even when there is only one. */
export function SpacesSettingsPanel({
  spaces,
  onOpenSpace,
  onNewSpace,
}: {
  spaces: { id: string; name: string; externalId?: string }[];
  onOpenSpace: (spaceId: string) => void;
  onNewSpace?: () => void;
}) {
  const { t } = useLingui();
  // Always show search so a long client roster is filterable from the first visit.
  const { query, setQuery, visible } = useListSearch(spaces, {
    text: (space) => [space.name, space.externalId],
    threshold: 0,
  });
  const noMatches = query.trim().length > 0 && visible.length === 0;

  return (
    <div className="space-y-8" data-testid="settings-spaces">
      <div className="space-y-2.5">
        <ListSearchInput
          query={query}
          setQuery={setQuery}
          label={t`Search spaces`}
          placeholder={t`Search spaces`}
          clearLabel={t`Clear`}
          onKeyDown={(event) => {
            if (event.key !== "Escape" || isComposingKey(event.nativeEvent)) return;
            event.preventDefault();
            setQuery("");
          }}
        />
        <SettingsGroup
          action={
            onNewSpace ? (
              <Button variant="secondary" onClick={onNewSpace}>
                <Plus data-icon="inline-start" />
                {t`New private space`}
              </Button>
            ) : null
          }
        >
          {noMatches ? (
            <p role="status" className="px-4 py-6 text-center text-body-sm text-muted-foreground">
              <Trans>No matching spaces</Trans>
            </p>
          ) : (
            visible.map((option) => (
              <button
                key={option.id}
                type="button"
                aria-label={t`Manage ${option.name}`}
                className="flex min-h-15 w-full items-center justify-between gap-4 px-4 py-3 text-start first:rounded-t-xl last:rounded-b-xl hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
                onClick={() => onOpenSpace(option.id)}
              >
                <span className="min-w-0 break-words text-body text-foreground">{option.name}</span>
                {option.externalId ? (
                  <span className="ms-auto shrink-0 text-body-sm text-muted-foreground">
                    {option.externalId}
                  </span>
                ) : null}
                <ChevronRight
                  aria-hidden="true"
                  className="size-4 shrink-0 text-muted-foreground rtl:rotate-180"
                />
              </button>
            ))
          )}
        </SettingsGroup>
      </div>
    </div>
  );
}
