// Doctor: what is wrong with this setup, one finding at a time, with the fix core offers. Fixing previews first; the last
// fix set can be undone. Findings are flat blocks with a hairline between them (no cards).

import { messages } from "@agentry/core/messages";
import { UndoIcon } from "lucide-react";
import type { LoadData } from "../contract/index.js";
import { useShortcuts } from "../hooks/use-shortcuts.js";
import { useAppData, useProject } from "../lib/app-data.js";
import { whileLoading } from "../lib/format.js";
import { client } from "../lib/orpc.js";
import { Harnesses } from "./harnesses.js";
import { Pill, type Tone } from "./pill.js";
import { usePreviewFlow } from "./preview-flow.js";
import { Button } from "./ui/button.js";
import { Kbd } from "./ui/kbd.js";

const m = messages();
const t = m.web.doctor;

type Finding = LoadData["doctor"]["findings"][number];

const SEVERITY: Record<Finding["severity"], { label: string; tone: Tone }> = {
  error: { label: t.severity.error, tone: "error" },
  warning: { label: t.severity.warning, tone: "project" },
  info: { label: t.severity.info, tone: "muted" },
};

const STAT_COLOUR = {
  error: "text-error",
  warning: "text-project",
  info: "text-muted-text",
} as const;

export const DoctorScreen = () => {
  const { data, dir, loading } = useAppData();
  const { named } = useProject();
  const flow = usePreviewFlow();
  const findings = data?.doctor.findings ?? [];
  const summary = data?.doctor.summary ?? { error: 0, warning: 0, info: 0 };

  const fix = (finding: Finding) =>
    flow.start({
      title: t.fixTitle(finding.message.slice(0, 60)),
      preview: () => client.doctor.previewFix({ dir, finding }),
      apply: () => client.doctor.applyFix({ dir, finding }),
      note: t.fixNote,
    });
  const undo = () =>
    flow.start({
      title: t.undoTitle,
      preview: () => client.doctor.previewUndo({ dir }),
      apply: () => client.doctor.applyUndo({ dir }),
    });

  const turn = ({ id, name, on }: LoadData["harnesses"]["items"][number]) =>
    flow.start({
      title: m.harness.turnName(name, !on),
      preview: () => client.doctor.previewHarness({ dir, id, on: !on }),
      apply: () => client.doctor.applyHarness({ dir, id, on: !on }),
    });

  useShortcuts({ u: undo });

  return (
    <section className="app:min-h-0 app:flex-1 app:pt-4 app:pb-0 flex flex-col gap-5 px-4 py-6 md:px-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-baseline gap-x-3">
          <h1 className="text-2xl font-semibold tracking-tight">{t.heading}</h1>
          <p className="text-muted-text text-sm">
            {whileLoading(
              loading,
              findings.length === 0
                ? t.noProblems
                : named(t.findings(findings.length))
            )}
          </p>
        </div>
        <Button className="h-11 px-4" onClick={undo} variant="outline">
          <UndoIcon aria-hidden="true" className="size-4" /> {t.undo}{" "}
          <Kbd>u</Kbd>
        </Button>
      </div>
      <dl className="flex flex-wrap gap-x-6 gap-y-1">
        {(["error", "warning", "info"] as const).map((severity) => (
          <div className="flex items-baseline gap-2" key={severity}>
            <dt className="text-muted-foreground text-sm">
              {t.plural(SEVERITY[severity].label)}
            </dt>
            <dd
              className={`order-first font-mono text-base font-semibold ${STAT_COLOUR[severity]}`}
            >
              {summary[severity]}
            </dd>
          </div>
        ))}
      </dl>
      <div className="app:min-h-0 app:flex-1 app:overflow-y-auto app:pb-4">
        <ul className="flex flex-col">
          {findings.map((finding) => (
            <li
              className="border-row-border flex flex-col gap-3 border-t py-5"
              key={`${finding.id}:${finding.file}:${finding.line ?? 0}:${finding.message}`}
            >
              <div className="flex flex-wrap items-center gap-3">
                <Pill tone={SEVERITY[finding.severity].tone}>
                  {SEVERITY[finding.severity].label}
                </Pill>
                <h2 className="min-w-0 flex-1 basis-60 text-base font-medium wrap-anywhere">
                  {finding.message}
                </h2>
                <span className="text-muted-foreground font-mono text-xs">
                  {finding.id}
                </span>
              </div>
              <p className="text-muted-text font-mono text-xs break-all">
                {finding.file}
                {finding.line ? `:${finding.line}` : ""}
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <code className="bg-muted text-body min-w-0 flex-1 basis-72 rounded-md px-3 py-2 font-mono text-xs wrap-anywhere">
                  {finding.fix ?? t.noFix}
                </code>
                <Button
                  className="h-11 px-4"
                  disabled={!finding.fix}
                  onClick={() => fix(finding)}
                >
                  {t.fixIt}
                </Button>
              </div>
            </li>
          ))}
        </ul>
        <Harnesses data={data} onTurn={turn} />
      </div>
      {flow.dialog}
    </section>
  );
};
