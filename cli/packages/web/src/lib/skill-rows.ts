// The Skills screen's rows, built from `load`: one row per shelved skill (from the shelf groups), per skill installed in
// ~/.claude or this project, and per plugin skill. Pure, so it is tested without a server.

import { messages } from "@agentry/core/messages";
import type { ItemUsage } from "@agentry/core/types";
import type { LoadData } from "../contract/index.js";
import type { Scope } from "./scope.js";

export type SkillKind = "shelf" | "global" | "project" | "plugin";

export interface SkillRow {
  broken: boolean;
  frontmatter?: Record<string, string>;
  global: boolean;
  group?: string;
  id: string;
  kind: SkillKind;
  name: string;
  project: boolean;
  source: string;
  // The shelf target core resolves ("group/skill"), or the folder name for an installed skill.
  target: string;
  tokens: number | null;
  usage?: ItemUsage | undefined;
}

export const skillRows = (load: LoadData): SkillRow[] => {
  const rows: SkillRow[] = [];
  const usageIn = (group: string, name: string) =>
    load.status.skills.items.find(
      (item) => item.shelfGroup === group && item.name === name && item.usage
    )?.usage;
  for (const group of load.groups.items) {
    for (const item of group.items) {
      if (item.kind === "skills") {
        rows.push({
          id: `shelf:${group.name}/${item.name}`,
          kind: "shelf",
          name: item.name,
          group: group.name,
          target: `${group.name}/${item.name}`,
          project: item.project,
          global: item.global,
          source: item.source,
          tokens: item.tokens,
          usage: usageIn(group.name, item.name),
          ...(item.frontmatter ? { frontmatter: item.frontmatter } : {}),
          broken: false,
        });
      }
    }
  }
  for (const item of load.status.skills.items) {
    // A shelf link also shows up here; it already has its row under its group.
    if (item.shelfGroup) {
      continue;
    }
    const kind: SkillKind =
      item.scope === "user"
        ? "global"
        : item.scope === "project"
          ? "project"
          : "plugin";
    rows.push({
      id: `${kind}:${item.plugin ?? ""}:${item.name}`,
      kind,
      name: item.name,
      target: item.name,
      project: kind === "project",
      global: kind === "global",
      source: item.source,
      tokens: item.tokens,
      usage: item.usage,
      ...(item.frontmatter ? { frontmatter: item.frontmatter } : {}),
      broken: item.state === "broken" || item.kind === "broken",
    });
  }
  return rows;
};

// Whether the row is on in the scope the switch acts on. Installed skills are always on where they live.
export const isOn = (row: SkillRow, scope: Scope) =>
  row.kind === "shelf" ? (scope === "global" ? row.global : row.project) : true;

const m = messages();

export const scopeLabel = (row: SkillRow) => {
  const t = m.web.skills.scope;
  if (row.kind === "plugin") {
    return t.plugin;
  }
  if (row.global && row.project) {
    return t.globalAndProject;
  }
  if (row.global) {
    return t.global;
  }
  return row.project ? t.project : t.library;
};

// "group:<name>" shows one shelf group.
export type Filter = "all" | "on" | "project" | "shelf" | `group:${string}`;

export const matchesFilter = (row: SkillRow, filter: Filter) => {
  if (filter.startsWith("group:")) {
    return row.group === filter.slice("group:".length);
  }
  switch (filter) {
    case "on":
      return row.global || row.project || row.kind === "plugin";
    case "project":
      return row.project;
    case "shelf":
      return row.kind === "shelf" && !row.global && !row.project;
    default:
      return true;
  }
};

export const filterRows = (rows: SkillRow[], filter: Filter, query: string) => {
  const needle = query.trim().toLowerCase();
  return rows.filter(
    (row) =>
      matchesFilter(row, filter) &&
      (needle === "" ||
        `${row.group ?? ""}/${row.name}`.toLowerCase().includes(needle))
  );
};

export const filterCounts = (rows: SkillRow[]) => ({
  all: rows.length,
  on: rows.filter((row) => matchesFilter(row, "on")).length,
  project: rows.filter((row) => matchesFilter(row, "project")).length,
  shelf: rows.filter((row) => matchesFilter(row, "shelf")).length,
});

export interface GroupSummary {
  // How many of its skills load in this scope; for this project that includes the ones loaded for all projects.
  active: number;
  count: number;
  // How many of the active ones load only because they are on for all projects.
  elsewhere: number;
  name: string;
  // On in the scope the switch acts on, for every skill in the group.
  on: boolean;
}

export const groupSummaries = (
  rows: SkillRow[],
  scope: Scope
): GroupSummary[] => {
  const byName = new Map<string, SkillRow[]>();
  for (const row of rows) {
    if (row.group) {
      byName.set(row.group, [...(byName.get(row.group) ?? []), row]);
    }
  }
  return [...byName.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, items]) => {
      const own = items.filter((row) => isOn(row, scope)).length;
      const active = items.filter(
        (row) => isOn(row, scope) || isOn(row, "global")
      ).length;
      return {
        name,
        count: items.length,
        active,
        elsewhere: active - own,
        on: own === items.length,
      };
    });
};
