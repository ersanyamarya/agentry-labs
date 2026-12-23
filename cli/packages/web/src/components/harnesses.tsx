// The coding agents found on the machine and how much of the Claude setup each one gets, below Doctor's findings. The ones
// that left only settings behind are named in one line.

import { harnessSummary } from "@agentry/core/harness-summary";
import { messages } from "@agentry/core/messages";
import type { LoadData } from "../contract/index.js";

const t = messages().harness;

export const Harnesses = ({ data }: { data?: LoadData }) => {
  const items = data?.harnesses.items ?? [];
  if (!data || items.length === 0) {
    return null;
  }
  const installed = items.filter((item) => item.state === "installed");
  const settings = items.filter((item) => item.state === "settings");
  // otherAgents says "copilot" for the entry the harness table calls "github-copilot".
  const differ = (id: string) =>
    data.otherAgents.find(({ name }) => id.endsWith(name))?.differ ?? 0;
  return (
    <section
      aria-labelledby="harnesses"
      className="border-row-border flex flex-col gap-3 border-t py-5"
    >
      <h2 className="text-base font-semibold" id="harnesses">
        {t.heading}
      </h2>
      <dl className="grid grid-cols-1 gap-x-8 gap-y-2 text-sm md:grid-cols-[max-content_1fr]">
        {installed.map((item) => (
          <div className="contents" key={item.id}>
            <dt className="font-medium" title={item.evidence.join(", ")}>
              {item.name}
            </dt>
            <dd className="text-muted-text max-md:mb-2">
              {harnessSummary(item)}
              {differ(item.id) ? `. ${t.differ(differ(item.id))}` : ""}
            </dd>
          </div>
        ))}
        {settings.length > 0 ? (
          <div className="contents">
            <dt className="text-muted-foreground">{t.state.settings}</dt>
            <dd className="text-muted-foreground">
              {settings.map((item) => item.name).join(", ")}
            </dd>
          </div>
        ) : null}
      </dl>
      <p className="text-muted-foreground text-xs">{t.hint}</p>
    </section>
  );
};
