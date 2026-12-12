import { Search, X } from "lucide-react";
import type { KeyboardEventHandler, Ref } from "react";
import { CommandInput } from "./command";
import { InputGroup, InputGroupAddon, InputGroupButton } from "./input-group";

export function ListSearchInput({
  query,
  setQuery,
  label,
  placeholder,
  inputRef,
  command = false,
  type = "text",
  clearLabel,
  onKeyDown,
}: {
  query: string;
  setQuery: (query: string) => void;
  label: string;
  placeholder: string;
  inputRef?: Ref<HTMLInputElement>;
  command?: boolean;
  type?: "text" | "search";
  /** When set, a clear control appears while the query is non-empty. */
  clearLabel?: string;
  onKeyDown?: KeyboardEventHandler<HTMLInputElement>;
}) {
  const shared = {
    ref: inputRef,
    value: query,
    "aria-label": label,
    placeholder,
    autoComplete: "off",
    onKeyDown,
  };

  if (command) return <CommandInput {...shared} onValueChange={setQuery} />;

  return (
    <InputGroup className="shrink-0 rounded-lg! border-input/30 bg-input/30 shadow-none! *:data-[slot=input-group-addon]:pl-2!">
      <InputGroupAddon>
        <Search className="size-4 shrink-0 opacity-50" aria-hidden="true" />
      </InputGroupAddon>
      <input
        {...shared}
        type={type}
        data-slot="input-group-control"
        className="min-w-0 flex-1 bg-transparent py-1 pr-2 text-body outline-none disabled:cursor-not-allowed disabled:opacity-50"
        onChange={(event) => setQuery(event.target.value)}
      />
      {clearLabel && query ? (
        <InputGroupAddon align="inline-end" className="pl-0!">
          <InputGroupButton size="icon-xs" aria-label={clearLabel} onClick={() => setQuery("")}>
            <X className="size-3.5" aria-hidden="true" />
          </InputGroupButton>
        </InputGroupAddon>
      ) : null}
    </InputGroup>
  );
}
