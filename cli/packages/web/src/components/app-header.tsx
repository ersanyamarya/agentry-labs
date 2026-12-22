// The top bar (DESIGN.md): name, the eight sections with their counts, the scope switcher and the problems line.
// The current section has aria-current="page"; Doctor's count is its errors and warnings, like the problems line.

import { messages } from "@agentry/core/messages";
import { Link, useRouterState } from "@tanstack/react-router";
import {
  ActivityIcon,
  ArchiveIcon,
  BotIcon,
  FolderIcon,
  GitBranchIcon,
  LayersIcon,
  ListIcon,
  PlugIcon,
  SearchIcon,
} from "lucide-react";
import type { ComponentType } from "react";
import type { LoadData } from "../contract/index.js";
import { useProject } from "../lib/app-data.js";
import { type Scope, useScope } from "../lib/scope.js";
import { Kbd } from "./ui/kbd.js";
import { ToggleGroup, ToggleGroupItem } from "./ui/toggle-group.js";

const m = messages();
const t = m.web.sidebar;

interface Section {
  icon: ComponentType<{ className?: string }>;
  key: string;
  name: string;
  to: string;
}

export const SIDEBAR_GROUPS: { label: string; items: Section[] }[] = [
  {
    label: t.groups.library,
    items: [
      {
        key: "skills",
        name: t.sections.skills,
        to: "/skills",
        icon: LayersIcon,
      },
      { key: "mcp", name: t.sections.mcp, to: "/mcp", icon: PlugIcon },
      {
        key: "hooks",
        name: t.sections.hooks,
        to: "/hooks",
        icon: GitBranchIcon,
      },
      { key: "rules", name: t.sections.rules, to: "/rules", icon: ListIcon },
      { key: "agents", name: t.sections.agents, to: "/agents", icon: BotIcon },
    ],
  },
  {
    label: t.groups.discover,
    items: [
      {
        key: "catalog",
        name: t.sections.catalog,
        to: "/catalog",
        icon: SearchIcon,
      },
    ],
  },
  {
    label: t.groups.health,
    items: [
      {
        key: "doctor",
        name: t.sections.doctor,
        to: "/doctor",
        icon: ActivityIcon,
      },
      {
        key: "backups",
        name: t.sections.backups,
        to: "/backups",
        icon: ArchiveIcon,
      },
    ],
  },
];

// Section counts, as the terminal UI shows them. Catalog counts only once it has been fetched.
export const sectionCounts = (
  data?: LoadData
): Record<string, number | undefined> => ({
  skills: data?.status.skills.items.length,
  mcp: data?.status.mcp.servers.length,
  hooks: data?.status.hooks.items.length,
  rules: data?.rules.items.length,
  agents: data?.agents.items.length,
  catalog: data?.catalog.fetched ? data.catalog.entries.length : undefined,
  doctor: data && data.doctor.summary.error + data.doctor.summary.warning,
  backups: data?.backups.items.length,
});

// "Copilot: in sync": in the top bar of a wide window, and always on Doctor.
export const AgentsLine = ({
  agents = [],
  className = "",
}: {
  agents?: LoadData["otherAgents"];
  className?: string;
}) =>
  agents.map((agent) => (
    <span
      className={`text-muted-foreground text-sm whitespace-nowrap ${className}`}
      key={agent.name}
    >
      {agent.differ === 0
        ? m.sidebar.agentInSync(m.sidebar.agentNames[agent.name])
        : m.sidebar.agentDiffer(m.sidebar.agentNames[agent.name], agent.differ)}
    </span>
  ));

export const AppHeader = ({
  data,
  version,
  onHelp,
}: {
  data?: LoadData;
  version?: string;
  onHelp: () => void;
}) => {
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });
  const project = useProject();
  const { scope, setScope } = useScope();
  const onSkills = pathname === "/" || pathname.startsWith("/skills");
  const counts = sectionCounts(data);
  const errors = data?.doctor.summary.error ?? 0;
  const problems = errors + (data?.doctor.summary.warning ?? 0);

  return (
    <header className="bg-background z-20 border-b md:sticky md:top-0">
      <nav
        aria-label={t.label}
        className="app:pt-0 flex flex-wrap items-center gap-x-4 px-4 pt-2 md:px-8"
      >
        <span className="flex items-center gap-2">
          <span className="text-lg font-extrabold tracking-tight">agentry</span>
          <span className="text-muted-foreground font-mono text-xs min-[1100px]:max-[1360px]:hidden">
            {version}
          </span>
          {project.dir ? (
            <span
              className="bg-muted ml-1 flex items-center gap-1.5 rounded-md px-2 py-1 text-sm font-medium"
              title={t.projectTitle(project.dir)}
            >
              <FolderIcon
                aria-hidden="true"
                className="text-muted-foreground size-3.5"
              />
              <span className="sr-only">{t.project}</span>
              <span className="max-w-48 truncate">{project.name}</span>
            </span>
          ) : null}
        </span>
        <div className="relative order-last flex w-full items-center gap-x-2 overflow-x-auto xl:order-none xl:w-auto">
          {SIDEBAR_GROUPS.map((group) => (
            <div className="flex items-center gap-x-1" key={group.label}>
              <span className="sr-only">{group.label}</span>
              <ul className="flex items-center gap-x-1">
                {group.items.map((item) => {
                  const active = pathname === item.to;
                  const count = counts[item.key];
                  const red = item.key === "doctor" && errors > 0;
                  return (
                    <li key={item.key}>
                      <Link
                        aria-current={active ? "page" : undefined}
                        className={`flex h-12 items-center gap-1.5 border-b-2 px-2 text-sm font-medium whitespace-nowrap -outline-offset-2 ${active ? "border-source-mcp text-foreground" : "text-muted-foreground hover:text-foreground border-transparent"}`}
                        to={item.to}
                      >
                        {item.name}
                        {count === undefined ? null : (
                          <span
                            className={`font-mono text-xs ${red ? "bg-error-bg text-error rounded-sm px-1.5" : "text-muted-foreground"}`}
                          >
                            {String(red ? errors : count)}
                          </span>
                        )}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-3">
          <AgentsLine
            agents={data?.otherAgents}
            className="hidden min-[1600px]:inline"
          />
          {data ? (
            <span className="text-muted-foreground flex items-center gap-2 text-sm whitespace-nowrap">
              <span
                aria-hidden="true"
                className={`size-2 rounded-full ${problems > 0 ? (errors > 0 ? "bg-error" : "bg-project") : "bg-on"}`}
              />
              <span>
                {problems > 0
                  ? m.sidebar.problems(problems)
                  : m.sidebar.noProblems}
              </span>
            </span>
          ) : null}
          {onSkills ? (
            <ToggleGroup
              aria-label={t.scopeAria}
              onValueChange={(value) => value && setScope(value as Scope)}
              type="single"
              value={scope}
              variant="outline"
            >
              <ToggleGroupItem
                className="h-10 px-3"
                title={t.scopeGlobalTitle}
                value="global"
              >
                {t.scopeGlobal}
              </ToggleGroupItem>
              <ToggleGroupItem
                className="h-10 px-3"
                title={t.scopeProjectTitle(project.dir)}
                value="project"
              >
                <span className="max-w-40 truncate">
                  {project.named(t.scopeProject)}
                </span>
              </ToggleGroupItem>
            </ToggleGroup>
          ) : null}
          <button
            aria-label={t.shortcutsAria}
            className="flex size-11 items-center justify-center rounded-md"
            onClick={onHelp}
            type="button"
          >
            <Kbd>?</Kbd>
          </button>
        </div>
      </nav>
    </header>
  );
};
