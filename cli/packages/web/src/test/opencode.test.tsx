// OpenCode in the web UI: a column of checkboxes on MCP, Agents and Rules and a native note on Skills, only when OpenCode's
// folder exists. Every write opens the usual preview first. Copilot's column must stay as it is.

import { messages } from "@agentry/core/messages";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { AgentsScreen } from "../components/agents-screen.js";
import { AppShell } from "../components/app-shell.js";
import { keysFor } from "../components/help-dialog.js";
import { McpScreen } from "../components/mcp-screen.js";
import { RulesScreen } from "../components/rules-screen.js";
import { SkillsScreen } from "../components/skills-screen.js";
import type { LoadData } from "../contract/index.js";
import { loadFixture } from "./fixtures.js";
import { mockClient } from "./mock-orpc.js";

vi.mock("../lib/orpc.js", async () =>
  (await import("./mock-orpc.js")).mockOrpc()
);
vi.mock("sonner", () => ({
  Toaster: () => null,
  toast: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    message: vi.fn(),
  }),
}));

afterEach(cleanup);
beforeEach(() => vi.clearAllMocks());

const { copilot: CP, opencode: OC, web } = messages();
const OCU = OC.ui;
const dir = "/work/app";

type Items = NonNullable<LoadData["opencode"]>["items"];
const items: Items = [
  {
    kind: "skill",
    name: "run-fallow",
    state: "native",
    why: OCU.whyNot.native,
  },
  { kind: "mcp", name: "demo", state: "notShared" },
  { kind: "agent", name: "reviewer", state: "notShared" },
  { kind: "agent", name: "taken", state: "other", why: OC.whyNot.other },
  { kind: "rule", name: "commit-attribution", state: "notShared" },
  { kind: "rule", name: "context7", state: "shared" },
  { kind: "rule", name: "trail", state: "other", why: OC.whyNot.setupRule },
];

// The shared fixture with the real id shapes core uses for user rules; opencode / copilot = that block, none = absent.
const serve = (
  opencode?: Partial<NonNullable<LoadData["opencode"]>>,
  withCopilot = false
) => {
  const load = loadFixture();
  load.rules.items[0].id = "user:rules/commit-attribution.md";
  load.rules.items[2].id = "user:rules/context7.md";
  load.rules.items[3].id = "user:rules/trail.md";
  mockClient.load.mockImplementation(async () => ({
    ...load,
    ...(opencode
      ? { opencode: { present: true, home: "/oc", items, ...opencode } }
      : {}),
    ...(withCopilot
      ? {
          copilot: {
            signedIn: true,
            trusted: false,
            items: [
              {
                kind: "mcp",
                name: "demo",
                state: "notShared",
                repoWins: false,
              },
            ],
          },
        }
      : {}),
  }));
};

const mount = async (path: string) => {
  const root = createRootRoute({
    component: () => (
      <AppShell>
        <Outlet />
      </AppShell>
    ),
  });
  const pages = [
    ["skills", <SkillsScreen key="s" />],
    ["mcp", <McpScreen key="m" />],
    ["agents", <AgentsScreen key="a" />],
    ["rules", <RulesScreen key="r" />],
    ["doctor", <p key="d">doctor page</p>],
  ].map(([name, page]) =>
    createRoute({
      getParentRoute: () => root,
      path: `/${name as string}`,
      component: () => page,
    })
  );
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <RouterProvider
        router={createRouter({
          routeTree: root.addChildren(pages),
          history: createMemoryHistory({ initialEntries: [path] }),
        })}
      />
    </QueryClientProvider>
  );
  await screen.findByText("Setup");
  await waitFor(() => expect(mockClient.load).toHaveBeenCalled());
};

const box = (name: string) => screen.findByRole("checkbox", { name });
const apply = async () => {
  const dialog = await screen.findByRole("dialog");
  await within(dialog).findByText("Would change a file");
  await userEvent.click(within(dialog).getByRole("button", { name: /Apply/ }));
};

describe("hidden without OpenCode", () => {
  for (const [label, opencode] of [
    ["no OpenCode folder", undefined],
    ["a state that is not present", { present: false }],
  ] as const) {
    for (const path of ["/skills", "/mcp", "/agents", "/rules"]) {
      test(`${label} on ${path}: no column, no checkbox, no hint, no help key, no note`, async () => {
        serve(opencode);
        await mount(path);
        await screen.findAllByRole("row");
        expect(
          screen.queryByRole("columnheader", { name: OCU.column })
        ).toBeNull();
        expect(
          screen.queryAllByRole("checkbox", { name: /with OpenCode/ })
        ).toEqual([]);
        expect(
          screen.queryByText(web.opencode.hint, { exact: false })
        ).toBeNull();
        await userEvent.keyboard("O");
        expect(mockClient.opencode.previewOpenCode).not.toHaveBeenCalled();
        await userEvent.keyboard("?");
        const help = await screen.findByRole("dialog");
        expect(within(help).queryByText(OCU.help[0][1])).toBeNull();
        await userEvent.keyboard("{Escape}");
      });
    }
  }

  test("help keys include O only on MCP, Agents and Rules and only with OpenCode", () => {
    expect(keysFor("mcp")).not.toContainEqual(OCU.help[0]);
    for (const screenName of ["mcp", "agents", "rules"]) {
      expect(keysFor(screenName, false, true)).toContainEqual(OCU.help[0]);
    }
    expect(keysFor("skills", false, true)).not.toContainEqual(OCU.help[0]);
    expect(keysFor("doctor", false, true)).not.toContainEqual(OCU.help[0]);
  });
});

describe("Skills", () => {
  test("no column; the details say the skill is native", async () => {
    serve({});
    await mount("/skills");
    await screen.findAllByRole("row");
    expect(screen.queryByRole("columnheader", { name: OCU.column })).toBeNull();
    await userEvent.click(await screen.findByText("audit-one"));
    expect(
      (await screen.findAllByText(OCU.detail(OCU.detailNative))).length
    ).toBeGreaterThan(0);
    await userEvent.keyboard("O");
    expect(mockClient.opencode.previewOpenCode).not.toHaveBeenCalled();
  });

  test("without OpenCode the details have no native line", async () => {
    serve();
    await mount("/skills");
    await userEvent.click(await screen.findByText("audit-one"));
    expect(screen.queryByText(OCU.detail(OCU.detailNative))).toBeNull();
  });
});

describe("MCP, Agents and Rules", () => {
  test("MCP: the column shows, ticking previews for all projects and Apply calls applyOpenCode", async () => {
    serve({});
    await mount("/mcp");
    expect(
      await screen.findByRole("columnheader", { name: OCU.column })
    ).toBeTruthy();
    expect(
      await screen.findByText(web.opencode.hint, { exact: false })
    ).toBeTruthy();
    await userEvent.click(await box("Share the MCP server demo with OpenCode"));
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText(
        web.preview.title(OC.preview.share("MCP server", "demo"))
      )
    ).toBeTruthy();
    expect(OC.preview.share("MCP server", "demo")).toContain("all projects");
    const input = { dir, action: "share", kind: "mcp", name: "demo" };
    expect(mockClient.opencode.previewOpenCode).toHaveBeenCalledWith(input);
    expect(mockClient.opencode.applyOpenCode).not.toHaveBeenCalled();
    await apply();
    await waitFor(() =>
      expect(mockClient.opencode.applyOpenCode).toHaveBeenCalledWith(input)
    );
  });

  test("MCP: a project server is disabled with its why as the cell title", async () => {
    serve({});
    await mount("/mcp");
    await screen.findByRole("columnheader", { name: OCU.column });
    const why = within(await screen.findByTitle(OCU.whyNot.projectOnly));
    expect(why.getByRole("checkbox").hasAttribute("disabled")).toBe(true);
  });

  test("O on the selected row opens the preview; on a project row it says why and writes nothing", async () => {
    serve({});
    await mount("/mcp");
    await screen.findByRole("columnheader", { name: OCU.column });
    await userEvent.keyboard("O");
    await screen.findByRole("dialog");
    expect(mockClient.opencode.previewOpenCode).toHaveBeenCalledTimes(1);
    await userEvent.keyboard("n");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(mockClient.opencode.applyOpenCode).not.toHaveBeenCalled();
  });

  test("Agents: a user agent shares, an agent that is something else is disabled with its why", async () => {
    serve({});
    await mount("/agents");
    await userEvent.click(await box("Share the agent reviewer with OpenCode"));
    await screen.findByRole("dialog");
    expect(mockClient.opencode.previewOpenCode).toHaveBeenCalledWith({
      dir,
      action: "share",
      kind: "agent",
      name: "reviewer",
    });
    await userEvent.keyboard("n");
    const project = within(await screen.findByTitle(OCU.whyNot.projectOnly));
    expect(project.getByRole("checkbox").hasAttribute("disabled")).toBe(true);
  });

  test("Rules: a shared rule unshares; a rule added by setup is disabled with its why and says Other", async () => {
    serve({});
    await mount("/rules");
    const shared = await box("Stop sharing the rule context7 with OpenCode");
    expect((shared as HTMLInputElement).checked).toBe(true);
    await userEvent.click(shared);
    await screen.findByRole("dialog");
    expect(mockClient.opencode.previewOpenCode).toHaveBeenCalledWith({
      dir,
      action: "unshare",
      kind: "rule",
      name: "context7",
    });
    await userEvent.keyboard("n");
    const setup = within(await screen.findByTitle(OC.whyNot.setupRule));
    expect(setup.getByRole("checkbox").hasAttribute("disabled")).toBe(true);
    expect(setup.getByText(OCU.cell.other)).toBeDefined();
  });

  test("O on a row that cannot be shared toasts its why", async () => {
    serve({});
    await mount("/rules");
    await screen.findByRole("columnheader", { name: OCU.column });
    await userEvent.click(await screen.findByText("trail"));
    await userEvent.keyboard("O");
    expect(toast.message).toHaveBeenCalledWith(OC.whyNot.setupRule);
    expect(mockClient.opencode.previewOpenCode).not.toHaveBeenCalled();
  });

  test("with Copilot too: both columns show and each key opens its own preview", async () => {
    serve({}, true);
    await mount("/mcp");
    expect(
      await screen.findByRole("columnheader", { name: CP.column })
    ).toBeTruthy();
    expect(
      await screen.findByRole("columnheader", { name: OCU.column })
    ).toBeTruthy();
    await userEvent.keyboard("C");
    await screen.findByRole("dialog");
    expect(mockClient.copilot.previewCopilot).toHaveBeenCalledTimes(1);
    expect(mockClient.opencode.previewOpenCode).not.toHaveBeenCalled();
    await userEvent.keyboard("n");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await userEvent.keyboard("O");
    await screen.findByRole("dialog");
    expect(mockClient.opencode.previewOpenCode).toHaveBeenCalledTimes(1);
  });

  test("Copilot alone: no OpenCode column", async () => {
    serve(undefined, true);
    await mount("/mcp");
    await screen.findByRole("columnheader", { name: CP.column });
    expect(screen.queryByRole("columnheader", { name: OCU.column })).toBeNull();
  });
});

describe("help dialog", () => {
  for (const path of ["/mcp", "/agents", "/rules"]) {
    test(`${path}: ? lists O`, async () => {
      serve({});
      await mount(path);
      await screen.findByRole("columnheader", { name: OCU.column });
      await userEvent.keyboard("?");
      const help = await screen.findByRole("dialog");
      for (const [, what] of OCU.help) {
        expect(within(help).getByText(what)).toBeTruthy();
      }
    });
  }
});
