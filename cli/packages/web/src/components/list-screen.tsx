// The layout every list section shares (docs/web-ui-design.md "Layout → List screens"): a title and summary, an action,
// search and a segmented filter, the table, a key hint line, and a details column on the right. Below 1100px the details
// open in a Sheet instead. Content sits flat on the page and uses the whole width: no cards, no max width.

import { messages } from "@agentry/core/messages";
import { SearchIcon } from "lucide-react";
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useMediaQuery } from "../hooks/use-media-query.js";
import { useAppData } from "../lib/app-data.js";
import { whileLoading } from "../lib/format.js";
import { Input } from "./ui/input.js";
import { Kbd } from "./ui/kbd.js";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "./ui/sheet.js";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "./ui/table.js";
import { ToggleGroup, ToggleGroupItem } from "./ui/toggle-group.js";

const t = messages().web.list;

export interface Column<T> {
  cell: (row: T) => ReactNode;
  className?: string;
  header: string;
  // Clicking the header sorts the rows by this value; a column without one is not sortable. Rows where it is
  // undefined (nothing known) come last either way.
  sortValue?: (row: T) => number | string | undefined;
}

export interface Selection {
  allChecked: boolean;
  checked: ReadonlySet<string>;
  label: (id: string) => string;
  onToggle: (id: string) => void;
  onToggleAll: () => void;
}

export interface ListScreenProps<T> {
  action?: ReactNode;
  columns: Column<T>[];
  details: ReactNode;
  detailsLabel: string;
  empty: string;
  filter: {
    onChange: (value: string) => void;
    options: { count: number; label: string; value: string }[];
    value: string;
  };
  hint: string;
  onSelect: (id: string) => void;
  rowId: (row: T) => string;
  rows: T[];
  search: {
    inputRef: RefObject<HTMLInputElement | null>;
    onChange: (value: string) => void;
    placeholder: string;
    value: string;
  };
  selectedId?: string;
  // Adds a checkbox column for bulk actions.
  selection?: Selection;
  setSheetOpen: (open: boolean) => void;
  sheetOpen: boolean;
  summary: string;
  title: string;
  // Extra controls under the filter row (groups, the bulk bar).
  toolbar?: ReactNode;
}

export const ListScreen = <T,>({
  action,
  columns,
  details,
  detailsLabel,
  empty,
  filter,
  hint,
  onSelect,
  rowId,
  rows,
  search,
  selectedId,
  selection,
  sheetOpen,
  setSheetOpen,
  summary,
  title,
  toolbar,
}: ListScreenProps<T>) => {
  const wide = useMediaQuery("(min-width: 1100px)");
  const [sort, setSort] = useState<{
    desc: boolean;
    header: string;
  } | null>(null);
  // One click sorts ascending, the second descending, the third returns to the screen's own order.
  const ordered = useMemo(() => {
    const column = sort
      ? columns.find((one) => one.header === sort.header)
      : undefined;
    const value = column?.sortValue;
    if (!(sort && value)) {
      return rows;
    }
    return [...rows].sort((a, b) => {
      const left = value(a);
      const right = value(b);
      if (left === undefined || right === undefined) {
        return Number(left === undefined) - Number(right === undefined);
      }
      const result =
        typeof left === "number" && typeof right === "number"
          ? left - right
          : String(left).localeCompare(String(right));
      return sort.desc ? -result : result;
    });
  }, [rows, columns, sort]);
  const cycle = (header: string) =>
    setSort((old) =>
      old?.header === header
        ? old.desc
          ? null
          : { header, desc: true }
        : { header, desc: false }
    );
  // The keys move the selection; keep its row in view. Not on the first selection, which would scroll the page on load.
  const listRef = useRef<HTMLDivElement | null>(null);
  const last = useRef(selectedId);
  useEffect(() => {
    if (last.current !== undefined && last.current !== selectedId) {
      listRef.current
        ?.querySelector('tr[data-state="selected"]')
        ?.scrollIntoView?.({ block: "nearest" });
    }
    last.current = selectedId;
  }, [selectedId]);
  // Until `load` answers every list would read "0 rows"; say it is loading instead.
  const { loading } = useAppData();
  return (
    <section className="app:min-h-0 app:flex-1 app:gap-3 app:pt-4 app:pb-3 flex flex-col gap-4 px-4 py-6 md:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <div className="mr-auto flex flex-wrap items-baseline gap-x-3">
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          <p className="text-muted-text text-sm">
            {whileLoading(loading, summary)}
          </p>
        </div>
        {action ? <div className="app:order-last">{action}</div> : null}
        <label className="border-input bg-card app:max-w-72 flex min-h-11 max-w-sm flex-1 basis-64 items-center gap-2.5 rounded-lg border px-3">
          <SearchIcon
            aria-hidden="true"
            className="text-muted-foreground size-4"
          />
          <Input
            aria-label={search.placeholder}
            className="h-auto border-0 bg-transparent p-0 shadow-none focus-visible:ring-0 dark:bg-transparent"
            onChange={(event) => search.onChange(event.target.value)}
            placeholder={search.placeholder}
            ref={search.inputRef}
            value={search.value}
          />
          <Kbd>/</Kbd>
        </label>
        <ToggleGroup
          aria-label={t.filterAria}
          className="max-w-full overflow-x-auto"
          onValueChange={(value) => value && filter.onChange(value)}
          type="single"
          value={filter.value}
          variant="outline"
        >
          {filter.options.map((option) => (
            <ToggleGroupItem
              className="h-11 shrink-0 px-3"
              key={option.value}
              value={option.value}
            >
              {option.label} {option.count}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      {toolbar}
      <div className="app:min-h-0 app:flex-1 app:items-stretch flex items-start gap-8">
        <div
          className="app:min-h-0 app:[&>[data-slot=table-container]]:min-h-0 app:[&>[data-slot=table-container]]:flex-1 app:[&>[data-slot=table-container]]:overflow-y-auto app:[&>[data-slot=table-container]]:overscroll-contain app:[&>[data-slot=table-container]]:[scrollbar-gutter:stable] flex min-w-0 flex-1 flex-col gap-3"
          ref={listRef}
        >
          <Table className="table-fixed">
            <TableHeader className="bg-background sticky top-0 z-10 shadow-[inset_0_-1px_0_var(--border)]">
              <TableRow className="hover:bg-transparent">
                {selection ? (
                  <TableHead className="w-10">
                    <input
                      aria-label={t.selectAllAria}
                      checked={selection.allChecked}
                      className="accent-primary size-4"
                      onChange={selection.onToggleAll}
                      type="checkbox"
                    />
                  </TableHead>
                ) : null}
                {columns.map((column) => {
                  const active = sort?.header === column.header;
                  const className = `text-muted-foreground text-[12px] tracking-[0.06em] uppercase ${column.className ?? ""}`;
                  if (!column.sortValue) {
                    return (
                      <TableHead className={className} key={column.header}>
                        {column.header}
                      </TableHead>
                    );
                  }
                  return (
                    <TableHead
                      aria-sort={
                        active
                          ? sort.desc
                            ? "descending"
                            : "ascending"
                          : "none"
                      }
                      className={className}
                      key={column.header}
                    >
                      <button
                        aria-label={t.sortBy(column.header)}
                        className="flex w-full items-center gap-1 uppercase"
                        onClick={() => cycle(column.header)}
                        type="button"
                      >
                        {column.header}
                        <span aria-hidden="true">
                          {active ? (sort.desc ? "↓" : "↑") : ""}
                        </span>
                      </button>
                    </TableHead>
                  );
                })}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 ? (
                <TableRow className="hover:bg-transparent">
                  <TableCell
                    className="text-muted-text py-8"
                    colSpan={columns.length + (selection ? 1 : 0)}
                  >
                    {whileLoading(loading, empty)}
                  </TableCell>
                </TableRow>
              ) : (
                ordered.map((row) => {
                  const id = rowId(row);
                  return (
                    <TableRow
                      aria-selected={id === selectedId}
                      className="border-row-border data-[state=selected]:bg-selected h-14 cursor-pointer scroll-mt-11"
                      data-state={id === selectedId ? "selected" : undefined}
                      key={id}
                      onClick={() => {
                        onSelect(id);
                        setSheetOpen(true);
                      }}
                    >
                      {selection ? (
                        <TableCell className="w-10">
                          <input
                            aria-label={t.selectAria(selection.label(id))}
                            checked={selection.checked.has(id)}
                            className="accent-primary size-4"
                            onChange={() => selection.onToggle(id)}
                            onClick={(event) => event.stopPropagation()}
                            type="checkbox"
                          />
                        </TableCell>
                      ) : null}
                      {columns.map((column) => (
                        <TableCell
                          className={column.className}
                          key={column.header}
                        >
                          {column.cell(row)}
                        </TableCell>
                      ))}
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
          <p
            className="app:truncate text-muted-foreground font-mono text-xs"
            title={hint}
          >
            {hint}
          </p>
        </div>
        {wide ? (
          <aside
            aria-label={detailsLabel}
            className="app:static app:overflow-y-auto app:pr-1 sticky top-20 hidden w-[22rem] shrink-0 border-l pl-8 min-[1100px]:block"
          >
            {details}
          </aside>
        ) : null}
      </div>
      {wide ? null : (
        <Sheet
          onOpenChange={setSheetOpen}
          open={sheetOpen && selectedId !== undefined}
        >
          <SheetContent
            aria-label={detailsLabel}
            className="w-[22rem] gap-0 p-6"
          >
            <SheetHeader className="p-0">
              <SheetTitle className="sr-only">{detailsLabel}</SheetTitle>
              <SheetDescription className="sr-only">
                {detailsLabel}
              </SheetDescription>
            </SheetHeader>
            {details}
          </SheetContent>
        </Sheet>
      )}
    </section>
  );
};
