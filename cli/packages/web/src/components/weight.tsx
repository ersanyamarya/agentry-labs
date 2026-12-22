// The weight cell every list shares: a bar against the heaviest row, then the estimated tokens.
import type { LoadSource } from "@agentry/core/context-load";

const FILL: Record<LoadSource, string> = {
  agents: "bg-source-agents",
  mcp: "bg-source-mcp",
  rules: "bg-source-rules",
  skills: "bg-source-skills",
};

export const Weight = ({
  dim = false,
  max,
  source,
  tokens,
}: {
  // Not loaded: the weight it would add, drawn quietly.
  dim?: boolean;
  max: number;
  source: LoadSource;
  tokens: number | null | undefined;
}) =>
  tokens === null || tokens === undefined ? (
    <span className="text-muted-foreground font-mono text-xs">-</span>
  ) : (
    <span className="flex items-center gap-3">
      <span aria-hidden="true" className="hidden h-2.5 flex-1 md:block">
        <span
          className={`block h-full ${FILL[source]} ${dim ? "opacity-30" : ""}`}
          style={{
            width: `${max > 0 ? Math.max((tokens / max) * 100, 1) : 0}%`,
          }}
        />
      </span>
      <span
        className={`w-16 shrink-0 text-right font-mono text-sm ${dim ? "text-muted-foreground" : ""}`}
      >
        {`~${tokens.toLocaleString("en-US")}`}
      </span>
    </span>
  );
