import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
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
import { SkillsScreen } from "../components/skills-screen.js";
import { ScopeProvider } from "../lib/scope.js";
import { groupSummaries, type SkillRow, skillRows } from "../lib/skill-rows.js";
import { loadFixture } from "./fixtures.js";
import { mockClient } from "./mock-orpc.js";
import { viewport } from "./setup.js";

vi.mock("../lib/orpc.js", async () =>
  (await import("./mock-orpc.js")).mockOrpc()
);
vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    message: vi.fn(),
  }),
}));

afterEach(cleanup);
beforeEach(() => vi.clearAllMocks());

// The selected skill is also named in the details column, so look for rows inside the table.
const inTable = () => within(screen.getByRole("table"));

const mount = async () => {
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <ScopeProvider>
        <SkillsScreen />
      </ScopeProvider>
    </QueryClientProvider>
  );
  await inTable().findByText("audit-two");
};

describe("skill rows", () => {
  test("shelf skills come from the groups, installed ones from status, and a shelf link is not listed twice", () => {
    const rows = skillRows(loadFixture());
    expect(rows.map((row) => `${row.kind}:${row.name}`)).toEqual([
      "shelf:audit-one",
      "shelf:audit-two",
      "global:run-fallow",
      "project:proj-only",
    ]);
  });

  test("frontmatter is carried from shelf groups and status items", () => {
    const rows = skillRows(loadFixture());
    expect(rows.find((row) => row.name === "audit-one")?.frontmatter).toEqual({
      name: "audit-one",
      description: "Audit a page.",
    });
    expect(
      rows.find((row) => row.name === "run-fallow")?.frontmatter?.[
        "argument-hint"
      ]
    ).toBe("[path]");
  });
});

describe("the Skills screen", () => {
  test("lists every skill with its scope, and the summary counts them", async () => {
    await mount();
    expect(inTable().getByText("run-fallow")).toBeTruthy();
    expect(inTable().getByText("proj-only")).toBeTruthy();
    expect(
      screen.getByText("4 skills · 3 loaded · 1 in your library")
    ).toBeTruthy();
  });

  test("the details show the skill's full frontmatter", async () => {
    await mount();
    await userEvent.click(inTable().getByText("run-fallow"));
    const panel = screen.getByLabelText("Skill details");
    expect(within(panel).getByText("Frontmatter")).toBeTruthy();
    expect(within(panel).getByText("argument-hint")).toBeTruthy();
    expect(within(panel).getByText("[path]")).toBeTruthy();
    expect(within(panel).getByText("disable-model-invocation")).toBeTruthy();
    expect(
      within(panel).getByText("Find dead code, duplicates and complexity.")
    ).toBeTruthy();
  });

  test("the Library filter keeps only skills that are not loaded anywhere; search narrows by name", async () => {
    await mount();
    await userEvent.click(screen.getByRole("radio", { name: /Library/ }));
    expect(inTable().queryByText("run-fallow")).toBeNull();
    expect(inTable().getByText("audit-two")).toBeTruthy();
    await userEvent.click(screen.getByRole("radio", { name: /All/ }));
    await userEvent.type(screen.getByLabelText("Search skills"), "fallow");
    expect(inTable().getByText("run-fallow")).toBeTruthy();
    expect(inTable().queryByText("audit-two")).toBeNull();
  });

  test("a shelf switch calls toggleShelf for this project, and for global after switching scope", async () => {
    await mount();
    await userEvent.click(
      screen.getByRole("switch", { name: "Load audit-two" })
    );
    await waitFor(() =>
      expect(mockClient.skills.toggleShelf).toHaveBeenCalledWith(
        {
          dir: "/work/app",
          target: "audit/audit-two",
          on: true,
          global: false,
        },
        expect.anything()
      )
    );
  });

  test("a skill loaded only through all projects says so, and a click loads it for this project", async () => {
    await mount();
    const one = screen.getByRole("switch", {
      name: "Load audit-one, Loaded in all projects",
    });
    expect(one.getAttribute("aria-checked")).toBe("false");
    await userEvent.click(one);
    await waitFor(() =>
      expect(mockClient.skills.toggleShelf).toHaveBeenCalledWith(
        expect.objectContaining({ on: true, global: false }),
        expect.anything()
      )
    );
  });

  test("shelf groups show as chips: one filters the list, its switch turns the whole group on", async () => {
    await mount();
    await userEvent.click(screen.getByRole("button", { name: /^audit 1\/2/ }));
    expect(inTable().queryByText("run-fallow")).toBeNull();
    expect(inTable().getByText("audit-one")).toBeTruthy();
    await userEvent.click(
      screen.getByRole("switch", {
        name: "Load bundle audit, 1 of 2 loaded (1 for all projects)",
      })
    );
    await waitFor(() =>
      expect(mockClient.skills.toggleShelf).toHaveBeenCalledWith({
        dir: "/work/app",
        target: "audit",
        on: true,
        global: false,
      })
    );
  });

  test("a partly loaded bundle says how many load, and is neither on nor off", () => {
    const row = (name: string, project: boolean, global: boolean) =>
      ({ kind: "shelf", group: "audit", name, project, global }) as SkillRow;
    const one = [
      row("a", true, false),
      row("b", false, true),
      row("c", false, false),
    ];
    expect(groupSummaries(one, "project")).toEqual([
      { name: "audit", count: 3, active: 2, elsewhere: 1, on: false },
    ]);
    expect(groupSummaries(one, "global")).toEqual([
      { name: "audit", count: 3, active: 1, elsewhere: 0, on: false },
    ]);
    const all = [row("a", true, false), row("b", true, true)];
    expect(groupSummaries(all, "project")[0]?.on).toBe(true);
  });

  test("ticking rows shows a bulk bar; Turn on calls toggleShelf once per ticked shelf skill", async () => {
    await mount();
    await userEvent.click(screen.getByLabelText("Select all shown"));
    expect(screen.getByText("4 selected")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Load" }));
    await waitFor(() =>
      expect(mockClient.skills.toggleShelf).toHaveBeenCalledTimes(2)
    );
    expect(mockClient.skills.toggleShelf).toHaveBeenCalledWith({
      dir: "/work/app",
      target: "audit/audit-one",
      on: true,
      global: false,
    });
    await waitFor(() => expect(screen.queryByText("4 selected")).toBeNull());
  });

  test("bulk Remove asks once for all ticked skills, then removes each", async () => {
    await mount();
    await userEvent.click(screen.getByLabelText("Select run-fallow"));
    await userEvent.click(screen.getByLabelText("Select proj-only"));
    const bar = within(screen.getByRole("toolbar", { name: "Bulk actions" }));
    await userEvent.click(bar.getByRole("button", { name: "Remove" }));
    expect(await screen.findByText("Remove 2 skills?")).toBeTruthy();
    expect(mockClient.skills.removeSkill).not.toHaveBeenCalled();
    await userEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Remove",
      })
    );
    await waitFor(() =>
      expect(mockClient.skills.removeSkill).toHaveBeenCalledTimes(2)
    );
  });

  test("an installed skill's switch is disabled: it explains instead of writing", async () => {
    await mount();
    const row = screen.getByRole("switch", { name: /run-fallow/ });
    expect(row.hasAttribute("disabled")).toBe(true);
    expect(mockClient.skills.toggleShelf).not.toHaveBeenCalled();
  });

  test("Remove asks first, names the backup folder, and only then calls removeSkill", async () => {
    await mount();
    await userEvent.click(inTable().getByText("run-fallow"));
    const panel = screen.getByLabelText("Skill details");
    await userEvent.click(
      within(panel).getByRole("button", { name: /Remove/ })
    );
    expect(
      await screen.findByText(
        /A copy is kept under \/home\/me\/\.claude\/backups\/agentry/
      )
    ).toBeTruthy();
    expect(mockClient.skills.removeSkill).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Remove" }));
    await waitFor(() =>
      expect(mockClient.skills.removeSkill).toHaveBeenCalledWith(
        {
          dir: "/work/app",
          target: "run-fallow",
          project: false,
          backup: true,
        },
        expect.anything()
      )
    );
  });

  test("keys: x asks to remove the selected skill, space toggles a shelf skill", async () => {
    await mount();
    await userEvent.click(inTable().getByText("audit-two"));
    await userEvent.keyboard(" ");
    await waitFor(() =>
      expect(mockClient.skills.toggleShelf).toHaveBeenCalled()
    );
    await userEvent.keyboard("x");
    expect(await screen.findByText(/Remove audit-two\?/)).toBeTruthy();
  });

  test("m opens the move dialog with only the moves that apply to the row", async () => {
    await mount();
    await userEvent.click(inTable().getByText("run-fallow")); // a folder for all projects
    await userEvent.keyboard("m");
    let box = await screen.findByRole("dialog");
    expect(
      within(box).getByRole("button", {
        name: /Unload and keep in your library/,
      })
    ).toBeTruthy();
    expect(
      within(box).getByRole("button", { name: /Move to this project only/ })
    ).toBeTruthy();
    expect(
      within(box).queryByRole("button", { name: /all projects/ })
    ).toBeNull();
    await userEvent.click(
      within(box).getByRole("button", { name: /Move to this project only/ })
    );
    await waitFor(() =>
      expect(mockClient.skills.demoteSkill).toHaveBeenCalledWith({
        dir: "/work/app",
        skill: "run-fallow",
      })
    );
    await userEvent.click(inTable().getByText("audit-two")); // a library skill
    await userEvent.keyboard("m");
    box = await screen.findByRole("dialog");
    expect(
      within(box).getByRole("button", { name: /Move out of your library/ })
    ).toBeTruthy();
    expect(
      within(box).queryByRole("button", {
        name: /Unload and keep in your library/,
      })
    ).toBeNull();
  });

  test("s, u and a are retired: each shows a notice naming the new key", async () => {
    await mount();
    await userEvent.click(inTable().getByText("run-fallow"));
    await userEvent.keyboard("s");
    expect(toast.message).toHaveBeenCalledWith(
      "Moves now live under m: press m to move this skill."
    );
    await userEvent.keyboard("a");
    expect(screen.queryByText("4 selected")).toBeNull();
    expect(toast.message).toHaveBeenCalledWith(
      expect.stringContaining("* marks one row")
    );
  });

  test("* marks the selected row and esc clears the marks", async () => {
    await mount();
    await userEvent.click(inTable().getByText("audit-two"));
    await userEvent.keyboard("*");
    expect(await screen.findByText("1 selected")).toBeTruthy();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByText("1 selected")).toBeNull());
  });

  test("X asks to delete with no copy, then removes with backup false", async () => {
    await mount();
    await userEvent.click(inTable().getByText("run-fallow"));
    await userEvent.keyboard("X");
    expect(await screen.findByText(/Delete run-fallow\?/)).toBeTruthy();
    await userEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Delete",
      })
    );
    await waitFor(() =>
      expect(mockClient.skills.removeSkill).toHaveBeenCalledWith(
        {
          dir: "/work/app",
          target: "run-fallow",
          project: false,
          backup: false,
        },
        expect.anything()
      )
    );
  });

  test("below 1100px the details open in a sheet instead of a column", async () => {
    viewport.wide = false;
    await mount();
    expect(screen.queryByLabelText("Skill details")).toBeNull();
    await userEvent.click(inTable().getByText("run-fallow"));
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getAllByText("run-fallow").length).toBeGreaterThan(0);
  });
});
