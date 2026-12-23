// The UI shell: project, tabs, overlays (help, picker) and the key map. Tabs get data and actions as props, so the
// whole tree runs on injected data in tests. Every action goes through the api (src/tui/data.ts), i.e. through lib/.

import { contextLoad } from "@agentry/core/context-load";
import { messages, projectName, withProject } from "@agentry/core/messages";
import { Box, useApp, useInput, useStdin, useStdout } from "ink";
import React from "react";
import type { CopyOptions } from "./clipboard.js";
import { copyText } from "./clipboard.js";
import { AgentsTab } from "./components/agents-tab.js";
import { BackupsTab } from "./components/backups-tab.js";
import { Busy } from "./components/busy.js";
import { CatalogTab } from "./components/catalog-tab.js";
import { DoctorTab } from "./components/doctor-tab.js";
import { Footer } from "./components/footer.js";
import { Help } from "./components/help.js";
import { InventoryTab } from "./components/inventory-tab.js";
import { LOAD_LINES, LoadBar } from "./components/load-bar.js";
import type { PickerRow } from "./components/picker.js";
import { Picker, pickerRows } from "./components/picker.js";
import { RulesTab } from "./components/rules-tab.js";
import {
  SectionLine,
  Sidebar,
  sidebarWidth,
  TAB_NAMES,
} from "./components/sidebar.js";
import { SkillsTab } from "./components/skills-tab.js";
import { Text } from "./components/text.js";
import type { EditorOptions } from "./editor.js";
import { openInEditor } from "./editor.js";
import { iconMode, iconsFor } from "./icons.js";
import { layoutFor, middle, STACKED_DETAILS_LINES } from "./layout.js";
import type { createRecents } from "./recents.js";
import {
  BACKUPS_KEYS,
  DOCTOR_KEYS,
  hookKeys,
  hookRows,
  mcpKeys,
  mcpRows,
} from "./rows.js";
import { colorEnabled, ProjectContext, ThemeContext } from "./theme.js";
import type { Api, Data, KeyHint, Lock } from "./types.js";

// Skills and MCP report the keys of their selected row (setKeys); the others use a fixed list.
const TAB_KEYS: KeyHint[][] = [
  [],
  [],
  [],
  [],
  [],
  [],
  DOCTOR_KEYS,
  BACKUPS_KEYS,
];

// `size` ({ cols, rows }) overrides the terminal size, for tests.
export interface AppProps {
  api: Api;
  clipboard?: CopyOptions;
  discover: (roots: string[]) => { path: string }[];
  env?: NodeJS.ProcessEnv;
  recents: ReturnType<typeof createRecents>;
  size?: { cols?: number; rows?: number };
  spawn?: EditorOptions["spawn"];
  startDir: string;
}

export const App = ({
  api,
  startDir,
  recents,
  discover,
  env = process.env,
  spawn,
  size,
  clipboard,
}: AppProps) => {
  const { exit } = useApp();
  const { setRawMode } = useStdin();
  const stdout = useStdout().stdout as NodeJS.WriteStream | undefined;
  const [dir, setDir] = React.useState(startDir);
  const [data, setData] = React.useState<Data | null>(null);
  const [tab, setTab] = React.useState(0);
  // Which side has the keyboard: `tab` toggles. On the rail, up and down change the section.
  const [focus, setFocus] = React.useState<"list" | "rail">("list");
  const [overlay, setOverlay] = React.useState<"help" | "picker" | null>(null);
  const [, setLocked] = React.useState<Lock>(false);
  // Read by the key handler, which can run before a render after lock() has re-subscribed it.
  const lockedRef = React.useRef<Lock>(false);
  const lock = React.useCallback((value: Lock) => {
    lockedRef.current = value;
    setLocked(value);
  }, []);
  const [message, setMessage] = React.useState("");
  const [rowKeys, setRowKeys] = React.useState<{
    tab: number;
    keys: KeyHint[];
  }>({ tab: -1, keys: [] });
  const [picker, setPicker] = React.useState<PickerRow[]>([]);
  // Redraw with the new layout when the terminal is resized.
  const [dims, setDims] = React.useState({
    cols: stdout?.columns,
    rows: stdout?.rows,
  });
  React.useEffect(() => {
    const onResize = () =>
      setDims({ cols: stdout?.columns, rows: stdout?.rows });
    stdout?.on?.("resize", onResize);
    return () => {
      stdout?.off?.("resize", onResize);
    };
  }, [stdout]);

  const reload = React.useCallback(
    () =>
      new Promise<void>((resolve) => {
        // One tick later, so "Loading..." can paint before the synchronous lib reads run.
        setTimeout(() => {
          setData(api.load(dir));
          resolve();
        }, 0);
      }),
    [api, dir]
  );
  React.useEffect(() => {
    setData(null);
    reload();
  }, [reload]);

  // What was used comes from the logs, which can take seconds to read, so the lists show first and get it afterwards.
  React.useEffect(() => {
    const leaving = new AbortController();
    api
      .refreshUsage({ dir, signal: leaving.signal })
      .then(() => (leaving.signal.aborted ? undefined : reload()))
      // Without it the Used column stays as it was.
      .catch(() => undefined);
    return () => leaving.abort();
  }, [api, dir, reload]);

  const openFile = (file: string | undefined) => {
    const result = openInEditor(file, { env, spawn, setRawMode });
    setMessage(result.message);
    if (result.ok) {
      reload();
    }
  };

  const copy = (text: string) => setMessage(copyText(text, clipboard).message);

  const openPicker = () => {
    const saved = recents.read();
    const roots =
      saved.roots.length > 0
        ? saved.roots
        : [startDir.split("/").slice(0, -1).join("/") || "/"];
    setPicker(
      pickerRows({
        current: startDir,
        recents: saved.recents,
        found: discover(roots).map(({ path }) => path),
      })
    );
    setOverlay("picker");
  };

  const pick = (path: string) => {
    recents.add(path);
    setOverlay(null);
    setMessage(`Project: ${path}`);
    setDir(path);
  };

  useInput((input, key) => {
    const locked = lockedRef.current;
    if (input === "q" && !locked) {
      exit();
    } else if (locked === "typing") {
      // a name is being typed: only the open prompt reads keys
    } else if (overlay === "help") {
      if (input === "?" || key.escape || key.return) {
        setOverlay(null);
      }
    } else if (!(overlay || locked)) {
      if (key.tab) {
        setFocus(focus === "rail" ? "list" : "rail");
      } else if (focus === "rail" && key.return) {
        setFocus("list");
      } else if (focus === "rail" && (key.upArrow || key.downArrow)) {
        setTab(
          (tab + TAB_NAMES.length + (key.downArrow ? 1 : -1)) % TAB_NAMES.length
        );
        setMessage("");
      } else if (key.leftArrow) {
        setTab((tab + TAB_NAMES.length - 1) % TAB_NAMES.length);
        setMessage("");
      } else if (key.rightArrow) {
        setTab((tab + 1) % TAB_NAMES.length);
        setMessage("");
      } else if (/^[1-9]$/.test(input)) {
        setTab(Number(input) - 1);
        setMessage("");
      } else if (input === "r") {
        setMessage(messages().flows.refreshed);
        reload();
      } else if (input === "p") {
        openPicker();
      } else if (input === "?") {
        setOverlay("help");
      }
    }
  });

  const totalCols = size?.cols ?? dims.cols ?? 100;
  const railWidth = sidebarWidth(totalCols);
  // The tabs lay out in what the rail leaves.
  const layout = layoutFor(totalCols - railWidth);
  // Chrome takes about 9 lines beside the rail (10 with the one-line section header); stacked, the details block under the list takes about 10 more.
  const totalRows = size?.rows ?? dims.rows ?? 30;
  // The load sheet needs room above the list; a short terminal keeps its rows for the list.
  const showLoad = totalRows >= 28;
  const height = Math.max(
    6,
    totalRows -
      (railWidth > 0 ? 9 : 10) -
      (showLoad ? LOAD_LINES : 0) -
      (layout.stacked ? STACKED_DETAILS_LINES + 2 : 0)
  );
  const counts = data
    ? {
        Skills: data.status.skills.items.length,
        MCP: data.status.mcp.servers.length,
        Hooks: data.status.hooks.items.length,
        Rules: data.rules.length,
        Agents: data.agents.length,
        ...(data.catalog.fetched && { Catalog: data.catalog.entries.length }),
        // Errors and warnings, the same number as the problems line; info notes are only in the list.
        Doctor: data.doctor.summary.error + data.doctor.summary.warning,
        Backups: data.backups.length,
      }
    : {};
  const shared = data && {
    data,
    api,
    dir,
    height,
    layout,
    notify: setMessage,
    reload,
    lock,
    openFile,
    copy,
  };
  const keysFor = (index: number) => (keys: KeyHint[]) =>
    setRowKeys((old) =>
      old.tab === index && old.keys.join() === keys.join()
        ? old
        : { tab: index, keys }
    );
  // Input goes to the list only while the list has the focus.
  const isActive = (index: number) =>
    tab === index && !overlay && focus === "list";
  const tabs = shared
    ? [
        // biome-ignore lint/correctness/useJsxKeyInIterable: fixed-length tuple of tabs, not a dynamic list
        <SkillsTab {...shared} active={isActive(0)} setKeys={keysFor(0)} />,
        // biome-ignore lint/correctness/useJsxKeyInIterable: fixed-length tuple of tabs, not a dynamic list
        <InventoryTab
          {...shared}
          active={isActive(1)}
          canAdd={true}
          makeRows={mcpRows}
          rowKeys={mcpKeys}
          setKeys={keysFor(1)}
        />,
        // biome-ignore lint/correctness/useJsxKeyInIterable: fixed-length tuple of tabs, not a dynamic list
        <InventoryTab
          {...shared}
          active={isActive(2)}
          makeRows={hookRows}
          rowKeys={hookKeys}
          setKeys={keysFor(2)}
        />,
        // biome-ignore lint/correctness/useJsxKeyInIterable: fixed-length tuple of tabs, not a dynamic list
        <RulesTab {...shared} active={isActive(3)} setKeys={keysFor(3)} />,
        // biome-ignore lint/correctness/useJsxKeyInIterable: fixed-length tuple of tabs, not a dynamic list
        <AgentsTab {...shared} active={isActive(4)} setKeys={keysFor(4)} />,
        // biome-ignore lint/correctness/useJsxKeyInIterable: fixed-length tuple of tabs, not a dynamic list
        <CatalogTab {...shared} active={isActive(5)} setKeys={keysFor(5)} />,
        // biome-ignore lint/correctness/useJsxKeyInIterable: fixed-length tuple of tabs, not a dynamic list
        <DoctorTab {...shared} active={isActive(6)} />,
        // biome-ignore lint/correctness/useJsxKeyInIterable: fixed-length tuple of tabs, not a dynamic list
        <BackupsTab {...shared} active={isActive(7)} setKeys={keysFor(7)} />,
      ]
    : [];

  const errors = data ? [...data.status.errors, ...data.doctor.errors] : [];
  const summary = data
    ? { tokens: data.status.tokens.measured, ...data.doctor.summary }
    : undefined;
  const theme = React.useMemo(
    () => ({
      ascii: iconMode(env) === "ascii",
      color: colorEnabled(env),
      icons: iconsFor(env),
    }),
    [env]
  );

  return (
    <ThemeContext.Provider value={theme}>
      <ProjectContext.Provider value={middle(projectName(dir), 24)}>
        <Box>
          {railWidth > 0 ? (
            <Sidebar
              agents={data?.otherAgents}
              counts={counts}
              focused={focus === "rail"}
              project={dir}
              // The load sheet has the whole total; the rail's skills-only number shows when the sheet does not fit.
              showTokens={!showLoad}
              summary={summary}
              tab={tab}
              width={railWidth}
            />
          ) : null}
          <Box flexDirection="column" width={layout.cols}>
            {railWidth === 0 ? (
              <SectionLine
                counts={counts}
                project={dir}
                summary={summary}
                tab={tab}
              />
            ) : null}
            {overlay === "help" ? <Help tab={tab} /> : null}
            {overlay === "picker" ? (
              <Picker
                // biome-ignore lint/performance/noJsxPropsBind: a one-line handler on a rarely re-rendered overlay
                onClose={() => setOverlay(null)}
                onPick={pick}
                rows={picker}
              />
            ) : null}
            {data ? (
              <Box display={overlay ? "none" : "flex"} flexDirection="column">
                {showLoad ? (
                  <LoadBar
                    load={contextLoad({
                      agents: data.agents,
                      rules: data.rules,
                      servers: data.status.mcp.servers,
                      skills: data.status.skills.items,
                    })}
                    width={layout.cols}
                  />
                ) : null}
                {tabs.map((content, index) => (
                  <Box
                    display={index === tab ? "flex" : "none"}
                    flexDirection="column"
                    key={TAB_NAMES[index]}
                  >
                    {content}
                  </Box>
                ))}
              </Box>
            ) : (
              <Busy text={messages().flows.loading} />
            )}
            {errors.length > 0 ? (
              <Text
                color={theme.color ? "yellow" : undefined}
                wrap="truncate-end"
              >
                {messages().flows.warning(errors[0]?.message)}
              </Text>
            ) : null}
            {message?.endsWith("...") ? <Busy text={message} /> : null}
            {message && !message.endsWith("...") ? (
              <Text
                color={
                  theme.color
                    ? message.startsWith(messages().flows.finishedWithErrors)
                      ? "red"
                      : "green"
                    : undefined
                }
                wrap="truncate-middle"
              >
                {withProject(message, projectName(dir))}
              </Text>
            ) : null}
            <Footer
              cols={layout.cols}
              keys={rowKeys.tab === tab ? rowKeys.keys : TAB_KEYS[tab]}
            />
          </Box>
        </Box>
      </ProjectContext.Provider>
    </ThemeContext.Provider>
  );
};
