// The load sheet: what a session holds before the first prompt, as one full-width bar split by source, with a legend
// that links to the section where each part can be taken off.

import {
  contextLoad,
  type LoadPart,
  type LoadSource,
} from "@agentry/core/context-load";
import { messages } from "@agentry/core/messages";
import { Link } from "@tanstack/react-router";
import type { LoadData } from "../contract/index.js";
import { useProject } from "../lib/app-data.js";

const t = messages().core.load;

const FILL: Record<LoadSource, string> = {
  agents: "bg-source-agents",
  mcp: "bg-source-mcp",
  rules: "bg-source-rules",
  skills: "bg-source-skills",
};

export const LoadBar = ({ data }: { data?: LoadData }) => {
  const { name } = useProject();
  // The same height as the loaded sheet, so the list does not jump when the numbers arrive.
  if (!data) {
    return (
      <section
        aria-hidden="true"
        className="app:pt-3 app:grid-cols-[auto_1fr] app:items-center app:gap-y-2 grid gap-x-8 gap-y-2.5 px-4 pt-5 md:px-8"
      >
        <span className="bg-muted h-8 w-72 max-w-full rounded-sm" />
        <span className="app:order-last app:col-span-2 app:h-5 bg-muted h-7 rounded-sm" />
        <span className="h-7" />
      </section>
    );
  }
  const load = contextLoad({
    agents: data.agents.items,
    rules: data.rules.items,
    servers: data.status.mcp.servers,
    skills: data.status.skills.items,
  });
  // Neighbouring MCP servers share a colour; every second one is a shade darker, in the bar and in the legend.
  const servers = load.parts.filter((part) => part.source === "mcp");
  const fill = (part: LoadPart) =>
    `${FILL[part.source]} ${servers.indexOf(part) % 2 === 1 ? "opacity-65" : ""}`;
  return (
    <section
      aria-label={t.aria}
      className="app:pt-3 app:grid-cols-[auto_1fr] app:items-center app:gap-y-2 grid gap-x-8 gap-y-2.5 px-4 pt-5 md:px-8"
    >
      <p className="text-2xl font-bold tracking-tight">
        {load.total > 0 ? t.total(load.total) : t.nothing}{" "}
        <span className="text-muted-text text-base font-medium tracking-normal whitespace-nowrap">
          {t.inProject(name)}
        </span>
      </p>
      <div
        aria-hidden="true"
        className="app:order-last app:col-span-2 app:h-5 flex h-7 gap-0.5 overflow-hidden rounded-sm"
      >
        {load.parts.map((part) => (
          <span
            className={`${fill(part)} min-w-1 basis-0 transition-[flex-grow] duration-300 ease-out motion-reduce:transition-none`}
            key={part.name ?? part.source}
            style={{ flexGrow: part.tokens }}
          />
        ))}
      </div>
      <ul className="app:justify-end flex flex-wrap gap-x-5 gap-y-1 text-sm">
        {load.parts.map((part) => (
          <li key={part.name ?? part.source}>
            <Link
              className="text-muted-text hover:text-foreground flex items-center gap-2 py-1 underline-offset-4 hover:underline"
              to={`/${part.source}`}
            >
              <span aria-hidden="true" className={`size-2.5 ${fill(part)}`} />
              {`${part.name ?? t.sources[part.source]} ${part.tokens.toLocaleString("en-US")}`}
            </Link>
          </li>
        ))}
        {load.unmeasured > 0 ? (
          <li className="text-project py-1">{t.unmeasured(load.unmeasured)}</li>
        ) : null}
      </ul>
    </section>
  );
};
