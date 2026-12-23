// The page frame: the top bar, the load sheet, then the section, all using the whole width.

import { useRouterState } from "@tanstack/react-router";
import { useState } from "react";
import { useShortcuts } from "../hooks/use-shortcuts.js";
import { useAppData, useUsageRefresh } from "../lib/app-data.js";
import { ScopeProvider } from "../lib/scope.js";
import { AppHeader } from "./app-header.js";
import { HelpDialog } from "./help-dialog.js";
import { LoadBar } from "./load-bar.js";
import { Toaster } from "./ui/sonner.js";
import { TooltipProvider } from "./ui/tooltip.js";

// The sections whose items load into a session; Catalog, Doctor and Backups have no load to weigh.
const LOADS = new Set(["", "skills", "mcp", "hooks", "rules", "agents"]);

export const AppShell = ({ children }: { children: React.ReactNode }) => {
  const { data, dir, version } = useAppData();
  useUsageRefresh(dir);
  const [help, setHelp] = useState(false);
  const screen = useRouterState({
    select: (state) => state.location.pathname.split("/")[1],
  });
  useShortcuts({ "?": () => setHelp(true) });
  return (
    <ScopeProvider>
      <TooltipProvider>
        {/* On a desktop window (`app`, globals.css) the frame fills it and only the list scrolls. */}
        <div className="app:flex app:h-dvh app:flex-col app:overflow-hidden">
          <AppHeader
            data={data}
            onHelp={() => setHelp(true)}
            version={version}
          />
          <main className="app:flex app:min-h-0 app:flex-1 app:flex-col min-w-0">
            {LOADS.has(screen ?? "") ? <LoadBar data={data} /> : null}
            {children}
          </main>
        </div>
        <HelpDialog onOpenChange={setHelp} open={help} screen={screen} />
        <Toaster />
      </TooltipProvider>
    </ScopeProvider>
  );
};
