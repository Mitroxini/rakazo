import { Trans, useLingui } from "@lingui/react/macro";
import { Input } from "@rakazo/ui-web";
import { useId, useState } from "react";
import { SettingsRow } from "../../components/settings/SettingsRows";
import { useSave } from "../../lib/query/query";

/** The Space's own reference, such as a client code, saved on leaving the field. */
export function SpaceExternalIdRow({ space }: { space: { id: string; externalId?: string } }) {
  const { t } = useLingui();
  const inputId = useId();
  const saved = space.externalId ?? "";
  const [draft, setDraft] = useState(saved);
  // The roster re-reads the Space list once the server signals the change.
  const update = useSave({
    save: (externalId: string, client) =>
      client.spaces.setExternalId({ spaceId: space.id, externalId }),
    onSaved: (result) => setDraft(result.externalId ?? ""),
    failed: t`Could not save ID`,
  });

  function save() {
    const trimmed = draft.trim();
    if (update.pending) return;
    if (trimmed === saved) {
      setDraft(saved);
      update.reset();
      return;
    }
    update.run(trimmed);
  }

  return (
    <SettingsRow
      label={<Trans>ID</Trans>}
      labelFor={inputId}
      control={
        <Input
          id={inputId}
          className="w-56"
          maxLength={40}
          value={draft}
          disabled={update.pending}
          onChange={(event) => {
            setDraft(event.target.value);
            update.reset();
          }}
          onBlur={save}
          onKeyDown={(event) => {
            if (event.key === "Escape") event.stopPropagation();
            // Enter or Escape that ends an IME composition is not a commit or cancel.
            if (event.nativeEvent.isComposing || event.keyCode === 229) return;
            if (event.key === "Enter") event.currentTarget.blur();
            if (event.key === "Escape") {
              setDraft(saved);
              update.reset();
            }
          }}
        />
      }
    />
  );
}
