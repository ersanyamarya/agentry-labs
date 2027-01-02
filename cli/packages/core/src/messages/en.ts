// The English text of the terminal UI, the web UI and the core text they show. Every user-facing word comes from `terms`
// (the glossary), so renaming a word is one edit here. A message with a value is a function. Sections are filled in as
// each area moves over from its component.
const terms = {
  // Skills kept on this machine (<config dir>/skill-shelf), not loaded until switched on. Say "your library": "the library"
  // was read as the catalog, which is the published agentry-labs repo that items are copied from.
  library: "library",
  // A named group of skills, in the catalog and in the library.
  bundle: "bundle",
  thisProject: "this project",
  allProjects: "all projects",
  // Skills only: a skill is loaded or not loaded.
  loaded: "loaded",
  notLoaded: "not loaded",
  // Catalog items: added or not added.
  added: "added",
  notAdded: "not added",
  // MCP servers, hooks and plugins are really on or off.
  on: "on",
  off: "off",
  // Claude user items given to GitHub Copilot: shared or not shared (always for all projects).
  shared: "shared",
  notShared: "not shared",
};
// Claude Code plugins are really installed, unlike catalog items.
const installed = "installed";
const notInstalled = "not installed";
// Said after most changes; the preview already told the user what is written.
const appliesUndo = "Applies to new sessions; undo with agentry fix --undo";
// "1 skill", "2 skills".
const howMany = (n: number, noun: string): string =>
  `${n} ${noun}${n === 1 ? "" : "s"}`;
// A glossary word with a capital ("Bundles:"), so the glossary word still drives it.
const capital = (word: string): string =>
  `${word.charAt(0).toUpperCase()}${word.slice(1)}`;
const appliesNewSessions = "Applies to sessions started after this.";
const {
  library,
  bundle,
  thisProject,
  allProjects,
  loaded,
  notLoaded,
  added,
  notAdded,
  on,
  off,
  shared,
  notShared,
} = terms;
const skillsForAll = `Skills for ${allProjects}`;
const skillsForProject = `Skills for ${thisProject} only`;

// Text only the web UI shows; what it shares with the terminal UI is read from the sections above in the components.
const OPEN_FILE: [string, string] = [
  "e",
  "open the file in your editor ($VISUAL, $EDITOR or the default)",
];
const web = {
  common: {
    cancel: "Cancel",
    openInEditor: "Open in editor",
    remove: "Remove",
    delete: "Delete",
    deleteNoCopy: "Delete (no copy)",
    clear: "Clear",
    done: "Done.",
    failed: "Failed.",
    all: "All",
    scope: "Scope",
    cost: "Cost",
    path: "Path",
    model: "Model",
    on: "On",
    off: "Off",
    state: "State",
    turnOn: `Turn ${on}`,
    turnOff: `Turn ${off}`,
    scopeGlobal: capital(allProjects),
    scopeProject: capital(thisProject),
    // The state of an MCP server or hook, in the words of its switch where it has one.
    states: {
      active: capital(on),
      disabled: capital(off),
      off: capital(off),
      "pending-approval": "Waiting for approval",
      rejected: "Rejected",
      shadowed: "Replaced by another",
      untrusted: "Folder not trusted",
      "not-here": "Other projects only",
      "not-installed": "Plugin not installed",
      broken: "Broken",
    } as Record<string, string>,
    noSelection: (what: string) => `Select ${what} to see its details.`,
  },
  skills: {
    scope: {
      plugin: "Plugin",
      globalAndProject: `${capital(loaded)} in ${allProjects} and ${thisProject}`,
      global: `${capital(loaded)} in ${allProjects}`,
      project: `${capital(loaded)} in ${thisProject}`,
      library: capital(notLoaded),
    },
    tokensNotMeasured: "tokens not measured",
    tokens: (n: number) => `~${n} tokens`,
    installedAlwaysOn: (name: string) =>
      `${name} always loads from where it is. To unload it, press m and keep it in your ${library}.`,
    bulkFailed: (label: string, ok: number, failed: number, names: string) =>
      `${label}: ${ok} done, ${failed} failed (${names})`,
    bulkDone: (label: string, ok: number) => `${label}: ${ok} done`,
    turnOn: "Load",
    turnOff: "Unload",
    turnedOn: "Loaded",
    turnedOff: "Unloaded",
    shelved: `Moved to your ${library}`,
    moved: "Moved",
    removed: "Removed",
    path: "Path",
    cost: "Cost",
    frontmatter: "Frontmatter",
    group: capital(bundle),
    state: "State",
    brokenLink: "broken link",
    shelve: "Unload and keep",
    unshelve: `Move out of your ${library}`,
    allProjects: capital(allProjects),
    note: (configDir: string | undefined, backupsDir: string | undefined) =>
      `Changes apply to ${configDir ?? "~/.claude"} or ${thisProject}. Every removal keeps a copy under ${backupsDir ?? "the backups folder"} that Backups can restore.`,
    addFromCatalog: "Add from catalog",
    columns: {
      on: capital(loaded),
      name: "Name",
      group: capital(bundle),
      scope: "Status",
    },
    turnAria: (name: string, currentlyOn: boolean) =>
      `${currentlyOn ? "Unload" : "Load"} ${name}`,
    turnGroupAria: (name: string, currentlyOn: boolean) =>
      `${currentlyOn ? "Unload" : "Load"} ${bundle} ${name}`,
    // A bundle whose switch is off although some of its skills load here.
    groupPartial: (count: number, active: number, elsewhere: number) =>
      `${active} of ${count} ${loaded}${elsewhere > 0 ? ` (${elsewhere} for ${allProjects})` : ""}`,
    detailsLabel: "Skill details",
    selectOne: "a skill",
    emptyNone: "No skills yet. Add one from the catalog.",
    emptyNoMatch: "No skills match.",
    filters: { all: "All", on: capital(loaded) },
    hint: `↑↓ move · space ${loaded}/${notLoaded} · g ${allProjects} · * mark · m move · e open in editor · x remove (copy kept) · X delete (no copy) · / search`,
    nowPressStar:
      "Marking all rows now uses the checkbox in the header; * marks one row.",
    move: "Move",
    moveDialogDescription: `Pick where it goes. Your ${library} keeps skills on this machine without loading them.`,
    moveNone: "Nothing to move here: plugin skills move with their plugin.",
    deleteTitle: (what: string) => `Delete ${what}?`,
    deleteDescription: (what: string) =>
      `This deletes ${what} and keeps no copy. It cannot be restored from Backups.`,
    searchPlaceholder: "Search skills",
    summary: (all: number, loadedCount: number, inLibrary: number) =>
      `${howMany(all, "skill")} · ${loadedCount} ${loaded} · ${inLibrary} in your ${library}`,
    title: "Skills",
    groupsAria: `${capital(library)} ${bundle}s`,
    groups: `${capital(bundle)}s`,
    bulkAria: "Bulk actions",
    selected: (n: number) => `${n} selected`,
    count: (n: number) => howMany(n, "skill"),
    shelveTitle: (what: string) => `Unload ${what} and keep in your ${library}`,
    shelveDescription: `It stays on this machine, in ~/.claude/skill-shelf, and stops loading. Nothing is published. Pick a ${bundle} or type a new name.`,
    shelveGroupAria: `${capital(library)} ${bundle}`,
    groupPlaceholder: `${capital(bundle)} name`,
    removeTitle: (what: string) => `Remove ${what}?`,
    removeDescription: (
      what: string,
      single: boolean,
      backupsDir: string | undefined
    ) =>
      `This removes ${what}. A copy${single ? "" : " of each"} is kept under ${backupsDir ?? ""}, and Backups can restore it.`,
    folders: (n: number) => howMany(n, "skill folder"),
  },
  catalog: {
    all: "All",
    update: "Update",
    add: "Add",
    install: "Add",
    installed: capital(added),
    addedIn: (where: string) => `${capital(added)} in ${where}`,
    title: (action: string, name: string) => `${action} ${name}`,
    note: `Skills go to your ${library}, ${notLoaded}. An update keeps a copy of the old one in the backups.`,
    removeAgentTitle: (name: string) => `Remove agent ${name}`,
    deleteAgentTitle: (name: string) => `Delete agent ${name} (no copy)`,
    addChoiceDescription: `Where should it go? ${capital(allProjects)}, or ${thisProject} only.`,
    heading: "Catalog",
    summary: (n: number) =>
      `${howMany(n, "item")} published in agentry-labs. Adding one copies it to this machine.`,
    notFetched: "Not fetched yet.",
    refresh: "Refresh",
    fetch: "Fetch the catalog",
    search: "Search the catalog",
    bundleAria: "Bundle",
    tokens: (n: number) => ` · ~${n} tokens`,
    nothing: "Nothing matches.",
  },
  agents: {
    agent: "Agent",
    description: "Description",
    tools: "Tools",
    listingCost: "Listing cost",
    tokens: (n: number) => `~${n} tokens`,
    note: "Cost is the name and description Claude lists; the body loads when the agent runs. Add or remove agents from Catalog.",
    selectOne: "an agent",
    detailsLabel: "Agent details",
    empty: "No agents.",
    hint: "↑↓ move · e open in editor · / search",
    searchPlaceholder: "Search agents",
    summary: (n: number) => howMany(n, "agent"),
    title: "Agents",
  },
  rules: {
    file: "File",
    kind: "Kind",
    size: "Size",
    title: "Title",
    removeTitle: (label: string) => `Remove ${label}`,
    copyKept: (backupsDir: string | undefined) =>
      `A copy is kept under ${backupsDir ?? "the backups folder"}, and Backups can restore it.`,
    note: "Removing keeps a copy in the backups.",
    selectOne: "a file",
    detailsLabel: "Rule details",
    empty: "No CLAUDE.md or rule files.",
    hint: "↑↓ move · e open in editor · x remove (copy kept) · X delete (no copy) · / search",
    deleteTitle: (label: string) => `Delete ${label} (no copy)`,
    searchPlaceholder: "Search rules",
    summary: (n: number) => howMany(n, "file"),
    heading: "Rules",
  },
  hooks: {
    pluginHook: (source: string) =>
      `This hook comes from ${source}. It belongs to its plugin: change it there.`,
    nothingToApply: "Nothing to apply.",
    title: (action: string, id: string, event: string) =>
      `${action} hook ${id}: ${event}`,
    note: "A backup is made first. To undo, use Undo last fix in Doctor.",
    turnAria: (event: string, currentlyOn: boolean) =>
      `Turn hook ${event} ${currentlyOn ? off : on}`,
    hook: "Hook",
    event: "Event",
    matcher: "Matcher",
    allMatchers: "(all)",
    command: "Command",
    source: "Source",
    detailsNote: "Tokens and keys in commands are masked.",
    heading: (id: string) => `hook ${id}`,
    selectOne: "a hook",
    detailsLabel: "Hook details",
    empty: "No hooks.",
    hint: `↑↓ move · space ${off}/${on} · e open in editor · x remove (undo in Doctor) · / search`,
    searchPlaceholder: "Search hooks",
    summary: (n: number, onCount: number) =>
      `${howMany(n, "hook")} · ${onCount} ${on}`,
    pageTitle: "Hooks",
  },
  backups: {
    fixBackup:
      "Fix backups are undone from Doctor (Undo last fix), not restored here.",
    note: "Deleted backups cannot be restored.",
    deleteTitle: (name: string) => `Delete backup ${name}`,
    pruneLabel: (days: number) => `Delete ${days}+ days old`,
    backup: "Backup",
    kind: "Kind",
    size: "Size",
    age: "Age",
    delete: "Delete",
    item: "Item",
    taken: "Taken",
    takenValue: (date: string, age: string) => `${date} (${age})`,
    from: "From",
    copy: "Copy",
    selectOne: "a backup",
    detailsLabel: "Backup details",
    empty: (backupsDir: string | undefined) =>
      `Nothing is kept under ${backupsDir ?? "the backups folder"} yet.`,
    filters: { removed: "Removed", updated: "Updated", fix: "Fixes" },
    hint: "↑↓ move · u restore · X delete (no copy) · d delete 30+ days old · / search",
    searchPlaceholder: "Search backups",
    summary: (n: number) => howMany(n, "backup"),
    title: "Backups",
  },
  doctor: {
    severity: { error: "Error", warning: "Warning", info: "Info" },
    plural: (label: string) => (label === "Info" ? "Info notes" : `${label}s`),
    fixTitle: (message: string) => `Fix: ${message}`,
    fixNote: "A backup is made first, and Undo last fix restores it.",
    undoTitle: "Undo the last fix set",
    heading: "Doctor",
    noProblems: "No problems found.",
    findings: (n: number) =>
      `${howMany(n, "finding")} in ~/.claude and ${thisProject}`,
    undo: "Undo last fix",
    hint: "u undo last fix",
    noFix: "No automatic fix. Change it by hand.",
    fixIt: "Fix it",
  },
  mcp: {
    // Where a server comes from: only "user" is for all projects, and Claude Desktop's own never load in a session here.
    scopes: {
      user: capital(allProjects),
      project: capital(thisProject),
      local: capital(thisProject),
      plugin: "Plugin",
      "desktop-config": "Claude Desktop",
      "desktop-extension": "Claude Desktop",
    },
    parkedSource: "turned off; agentry keeps its config",
    managedElsewhere: (name: string, source: string) =>
      `${name} is managed in ${source}. Only servers for ${allProjects} can be turned off here.`,
    turnTitle: (enable: boolean, name: string) =>
      `${enable ? "Turn on" : "Turn off"} ${name}`,
    removeTitle: (name: string) => `Remove ${name}`,
    removeNote: "A backup is made first. To undo, use Undo last fix in Doctor.",
    addTitle: (name: string) => `Add ${name}`,
    editTitle: (name: string) => `Edit ${name}`,
    addServer: "Add server",
    turnAria: (name: string, currentlyOn: boolean) =>
      `Turn ${name} ${currentlyOn ? off : on}`,
    server: "Server",
    addBack: "Turn on",
    edit: "Edit env and args",
    transport: "Transport",
    command: "Command",
    env: "Env",
    source: "Source",
    note: "Secrets stay masked here. Turning a server off keeps its config under agentry's folder, so it can be turned on again.",
    selectOne: "a server",
    detailsLabel: "Server details",
    empty: "No MCP servers.",
    hint: `↑↓ move · space ${off}/${on} · a add server · s edit env/args · e open in editor · x remove (undo in Doctor) · / search`,
    searchPlaceholder: "Search servers",
    summary: (n: number, onCount: number) =>
      `${howMany(n, "server")} · ${onCount} ${on}`,
    title: "MCP",
    dialogAddTitle: "Add an MCP server",
    dialogAddDescription:
      "A command server (command, args, env) or a URL server. You will see a preview with secrets masked.",
    dialogEditDescription:
      "Env lines are K=V pairs to add or change. Args replace the current ones when filled in.",
    fieldName: "Name",
    fieldCommand: "Command",
    fieldUrl: "or URL",
    fieldArgs: "Args",
    fieldEnv: "Env (one K=V per line)",
    fieldHeaders: "Headers (one K: V per line, for a URL server)",
    placeholderName: "my-server",
    placeholderCommand: "npx",
    placeholderUrl: "https://…",
    placeholderArgs: "-y my-package",
    placeholderEnv: "API_KEY=…",
    preview: "Preview",
  },
  sidebar: {
    label: "Sections",
    groups: { library: "Setup", discover: "Discover", health: "Health" },
    sections: {
      skills: "Skills",
      mcp: "MCP",
      hooks: "Hooks",
      rules: "Rules",
      agents: "Agents",
      catalog: "Catalog",
      doctor: "Doctor",
      backups: "Backups",
    },
    scope: "Scope",
    scopeAria: "Scope for toggles",
    scopeGlobal: capital(allProjects),
    scopeProject: capital(thisProject),
    shortcutsAria: "Keyboard shortcuts",
    project: "Project",
    scopeGlobalTitle: `Skills that load in ${allProjects} on this machine (~/.claude)`,
    scopeProjectTitle: (dir: string) =>
      `Skills that load only when Claude Code runs in ${dir}`,
    projectTitle: (dir: string) => `agentry was started in ${dir}`,
  },
  list: {
    filterAria: "Filter",
    selectAllAria: "Select all shown",
    selectAria: (label: string) => `Select ${label}`,
    sortBy: (column: string) => `Sort by ${column}`,
  },
  help: {
    // Keys that work the same on every screen.
    shared: [
      ["↑ ↓", "move between rows"],
      ["/", "search the rows"],
      ["y / n", "apply or cancel a previewed change"],
      ["?", "this help"],
    ] as [string, string][],
    // Keys that only work on one screen, by section id (the route name).
    screens: {
      skills: [
        OPEN_FILE,
        [
          "space",
          `${loaded}/${notLoaded} the selected skill, in the scope chosen at the top`,
        ],
        ["g", `${loaded}/${notLoaded} for ${allProjects}`],
        ["*", "mark a row; the next key then applies to all marked rows"],
        ["esc", "clear the marks"],
        ["m", `move: ${allProjects}, ${thisProject} only, or your ${library}`],
        ["x", "remove (a copy is kept in the backups)"],
        ["X", "delete (no copy kept)"],
      ],
      mcp: [
        OPEN_FILE,
        ["a", "add a server"],
        ["space", `turn a server ${off} (saved) or ${on} again`],
        ["s", `edit env/args of a server for ${allProjects}`],
        ["x", "remove a server (undo in Doctor)"],
      ],
      hooks: [
        OPEN_FILE,
        ["space", `turn a hook ${off} (saved) or ${on} again`],
        ["x", "remove a hook (undo in Doctor)"],
      ],
      rules: [
        OPEN_FILE,
        ["x", "remove the file (a copy is kept in the backups)"],
        ["X", "delete the file (no copy kept)"],
      ],
      agents: [OPEN_FILE],
      catalog: [
        [
          "a",
          `add the item; agents and MCP ask ${allProjects} or ${thisProject}`,
        ],
        ["u", "update an outdated item"],
        ["x", `remove an ${added} agent (a copy is kept in the backups)`],
        ["X", `delete an ${added} agent (no copy kept)`],
        ["f", "fetch the latest catalog"],
      ],
      doctor: [["u", "undo the last fix"]],
      backups: [
        ["u", "restore a removed skill or an updated copy"],
        ["X", "delete a backup (no copy kept)"],
        ["d", "delete the backups 30+ days old"],
      ],
    } as Record<string, [string, string][]>,
    forScreen: (name: string) =>
      `Keys for ${name}, then the keys every screen shares.`,
    title: "Keyboard shortcuts",
    description:
      "The same keys as the terminal UI. They are text while you type in a field.",
  },
  preview: {
    title: (title: string | undefined) => `${title} (preview)`,
    description: "Nothing is written until you apply.",
    loading: "Loading the preview...",
    cancel: "Cancel",
    apply: "Apply",
  },
  // WEB-INSERT
};

export const en = {
  terms,
  web,
  // Footer key hints: `<name>` is the text, `<name>Short` the short form shown when the footer is tight.
  keys: {
    openFile: "open file",
    openFileShort: "edit",
    // x and X have no short form: the footer drops keys before it drops these words.
    removeCopyKept: "remove (copy kept)",
    removeNoCopy: "delete (no copy)",
    remove: "remove",
    update: "update",
    footer: { sidebar: "sidebar", help: "help" },
    skills: {
      projectToggle: `${thisProject} ${loaded}/${notLoaded}`,
      projectToggleShort: thisProject,
      globalToggle: `${allProjects} ${loaded}/${notLoaded}`,
      globalToggleShort: allProjects,
      expand: "expand",
      move: "move",
      pluginToggle: `turn plugin ${on}/${off}`,
      pluginToggleShort: `${on}/${off}`,
    },
    catalog: {
      fetch: "fetch catalog",
      fetchShort: "fetch",
      addToLibrary: `add to your ${library}`,
      addMenu: `add (${allProjects} or ${thisProject})`,
      addRule: `add to ${allProjects} (~/.claude/rules)`,
      addClaudeMd: `add as ${thisProject}'s CLAUDE.md`,
      add: "add",
      updateCatalog: "fetch latest catalog",
    },
    backups: {
      prune: "delete 30+ days old",
      pruneShort: "delete old",
      restore: "restore",
    },
    mcp: {
      add: "add server",
      addShort: "add",
      edit: "edit env/args",
      turnOnHere: "turn on here",
      addBack: "turn on",
      turnOffHere: "turn off here",
      turnOffSaved: "turn off (saved)",
      on,
      off,
    },
    hooks: {
      turnOn: "turn on",
      turnOffSaved: "turn off (saved)",
      on,
      off,
    },
    plugins: {
      toggle: `turn ${on}/${off}`,
      toggleShort: `${on}/${off}`,
      install: "install plugin",
      installShort: "install",
      uninstall: "uninstall",
    },
    doctor: {
      previewFix: "preview fix",
      previewFixShort: "preview",
      undo: "undo last fix",
      undoShort: "undo",
    },
  },
  help: {
    title: "Keys (? or esc to close)",
    // Keys that work the same on every tab.
    shared: [
      ["tab", "switch between the sidebar and the list"],
      ["← / →, 1-9", "switch section"],
      ["↑ / ↓", "move between rows"],
      ["/", "search the rows (enter keeps it)"],
      ["o", "sort the rows: by name, by cost or by use where the tab has them"],
      ["*", "mark a row; the next key then applies to all marked rows"],
      ["esc", "clear the search or the marks"],
      ["e", "open the selected row's file in $EDITOR"],
      ["y / n", "confirm or cancel a previewed change (c copies it)"],
      ["r", "refresh"],
      ["p", "switch project"],
      ["?", "this help"],
      ["q", "quit"],
    ] as [string, string][],
    // Keys that only work on one tab, by tab name.
    tabs: {
      Skills: [
        [
          "space",
          `${loaded}/${notLoaded} for ${thisProject}; plugin: ${on}/${off}`,
        ],
        ["g", `${loaded}/${notLoaded} for ${allProjects}`],
        ["m", `move: ${allProjects}, ${thisProject} only, or your ${library}`],
        ["x", "remove (a copy is kept in the backups)"],
        ["X", "delete (no copy kept)"],
        ["enter", `expand a ${bundle}, show details`],
      ],
      MCP: [
        ["a", "add a server"],
        ["space", `turn a server ${off} (saved) or ${on} again`],
        ["s", `edit env/args of a server for ${allProjects}`],
        ["x", "remove a server (undo: agentry fix --undo)"],
      ],
      Hooks: [
        ["space", `turn a hook ${off} (saved) or ${on} again`],
        ["x", "remove a hook (undo: agentry fix --undo)"],
      ],
      Rules: [
        ["x", "remove the file (a copy is kept in the backups)"],
        ["X", "delete the file (no copy kept)"],
      ],
      Agents: [["enter", "show details (read only; e opens the file)"]],
      Catalog: [
        [
          "a",
          `add the item; agents and MCP ask ${allProjects} or ${thisProject}`,
        ],
        ["u", "update an outdated item"],
        ["x", `remove an ${added} item (a copy is kept in the backups)`],
        ["X", `delete an ${added} item (no copy kept)`],
        ["f", "fetch the latest catalog"],
      ],
      Doctor: [
        ["enter", "preview a fix"],
        ["u", "undo the last fix"],
      ],
      Backups: [
        ["u", "restore a removed skill or an updated copy"],
        ["X", "delete a backup (no copy kept)"],
        ["d", "delete the backups 30+ days old"],
      ],
    } as Record<string, [string, string][]>,
    legend: [
      `● ${loaded} / active green, ○ ${notLoaded} / disabled gray, ◐ partial yellow.`,
      "Cost: dim < 100, yellow < 500, red 500+. No colour: set NO_COLOR.",
      "Plugin changes apply to new sessions (undo: agentry fix --undo).",
    ] as string[],
  },
  // The dim status line under a list.
  listStatus: {
    marked: (n: number) => `${n} marked (space/x apply to all, esc clears)`,
    filter: (query: string, shown: number, total: number) =>
      `filter "${query}": ${shown} of ${total} (/ edit, esc clear)`,
    // The order `o` put the rows in; "largest" and "smallest" fit tokens and backup sizes alike.
    sort: {
      nameAsc: "sorted by name (o changes)",
      nameDesc: "sorted by name, reversed (o changes)",
      costDesc: "sorted, largest first (o changes)",
      costAsc: "sorted, smallest first (o changes)",
      usedDesc: "sorted, most used first (o changes)",
      usedAsc: "sorted, least used first (o changes)",
    },
  },
  skills: {
    notices: {
      badGroupName: (name: string) =>
        `Not a usable ${bundle} name: "${name}" (no slash, no leading dot, not "agents")`,
      shelvePreviewTitle: `Move to your ${library}: preview (dry run)`,
      shelved: (skill: string, name: string) =>
        `Moved ${skill} into the ${library} ${bundle} ${name}; it is ${notLoaded}, toggle it with space.`,
      newGroupTitle: (skill: string) =>
        `Move ${skill} to your ${library}: new ${bundle}`,
      newGroupLabel: `${capital(bundle)} name`,
      newGroupIntro: `Type the name of the new ${library} ${bundle}.`,
      chooseTitle: (skill: string) =>
        `Move ${skill} to your ${library}: choose a ${bundle}`,
      chooseIntro: (skill: string) =>
        `Move ${skill} to your ${library}, in which ${bundle}?`,
      unshelvePreviewTitle: `Move out of your ${library}: preview (dry run)`,
      unshelved: (target: string) =>
        `Moved ${target} out of your ${library} into ~/.claude/skills.`,
      agentsSwitch: `Agents switch with their ${bundle}: toggle the ${bundle} row.`,
      markedNotSwitchable: `Marked rows are not ${library} ${bundle}s or skills: nothing to switch.`,
      whereGlobal: `for ${allProjects}`,
      whereProject: `for ${thisProject}`,
      turnTitle: (isOn: boolean, where: string) =>
        `${isOn ? "Load" : "Unload"} ${where}`,
      link: (isOn: boolean, target: string | undefined, where: string) =>
        `${isOn ? "Link" : "Unlink"} ${target} ${where}.`,
      turned: (isOn: boolean, where: string) =>
        `${isOn ? "Loaded" : "Unloaded"} ${where}`,
      markedNotRemovable: `Marked rows cannot be removed here (only skills in your ${library}, for ${allProjects} or for ${thisProject} only).`,
      moveHint: `m moves a skill between ${allProjects}, ${thisProject} only and your ${library}: select a skill or a skill folder.`,
      nowPressM: "Moves now live under m: press m to move this skill.",
      moveTitle: (skill: string) => `Move ${skill}`,
      moveIntro: (skill: string) => `Where should ${skill} go?`,
      moveToLibrary: `Unload and keep in your ${library}`,
      moveOutOfLibrary: `Move out of your ${library} (to ${allProjects})`,
      moveToAll: `Move to ${allProjects} (~/.claude/skills)`,
      moveToProject: `Move to ${thisProject} only`,
      removeHint: `x removes a skill folder from your ${library}, ${allProjects} or ${thisProject} only (X keeps no copy): select one.`,
      projectLabel: (skill: string | undefined) => `${skill} (${thisProject})`,
      globalLabel: (skill: string | undefined) => `${skill} (${allProjects})`,
    },
    headers: {
      shelf: capital(library),
      skills: "Skills",
      cost: "Cost",
      project: capital(thisProject),
      global: capital(allProjects),
    },
    noGroups: `  (no ${library} ${bundle}s)`,
    noGroupsDetail: `${capital(library)} skills live in <config dir>/skill-shelf/<${bundle}>/<skill>.`,
    count: (n: number) => howMany(n, "skill"),
    agentWord: "agent",
    agentSuffix: " (agent)",
    group: {
      title: (name: string) => `${library} ${bundle}: ${name} (opt-in)`,
      thisProject: (state: string) => `${thisProject}: ${state}`,
      allProjects: (state: string) => `${allProjects}: ${state}`,
      contains: (skills: number, agents: number) =>
        `contains: ${howMany(skills, "skill")}${agents > 0 ? `, ${howMany(agents, "agent")}` : ""}`,
      cost: (tokens: string) => `cost when ${loaded}: ${tokens} tokens`,
      toggle: `space = ${thisProject}, g = ${allProjects}; enter expands`,
    },
    item: {
      title: (isSkill: boolean, name: string) =>
        `${isSkill ? "skill" : "agent"}: ${name}`,
      bundle: (name: string) => `${bundle}: ${name}`,
      toggleSkill: `${library} skill (opt-in): space = ${thisProject}, g = ${allProjects}; m moves it out of your ${library}`,
      toggleAgent: `agents switch with their ${bundle}`,
    },
    detail: {
      skill: (name: string) => `skill: ${name}`,
      scope: (scope: string, plugin?: string) =>
        `scope: ${scope}${plugin ? ` (${plugin})` : ""}`,
      tokensDescription: (tokens: string) => `tokens: ${tokens} (description)`,
      linksTo: (target: string) => `links to: ${target}`,
      frontmatter: "frontmatter:",
    },
    whyFixed: {
      project: `skill for ${thisProject} (this repo's .claude/skills): e opens it, m moves it to your ${library} or ${allProjects}`,
      global: `Folder in ~/.claude/skills, loaded in ${allProjects}. m moves it to your ${library} or ${thisProject} only.`,
      broken: "broken skill: see the Doctor tab",
      symlink: `skill for ${allProjects} is a symlink, not a folder: only folders move to your ${library}`,
    },
    sections: {
      global: skillsForAll,
      project: skillsForProject,
      plugins: "Plugin skills",
    },
    plugin: {
      skills: (list: string) => `skills: ${list}`,
      toggle: "plugin skill (comes with a plugin): space toggles the plugin",
    },
    total: {
      label: "  Skills total (every session)",
      total: (n: number) =>
        `total: ~${n} tokens of skill descriptions loaded in every session`,
      global: (n: number) => `in ${allProjects}: ~${n}`,
      project: (n: number) => `in ${thisProject}: ~${n}`,
      plugins: (n: number) => `from plugins: ~${n}`,
      note: `counts skills that are ${loaded} (${library} skills under the scope they are linked in); ${notLoaded} skills, MCP, hooks and rule files cost 0 here (rule files: Rules tab).`,
    },
  },
  catalog: {
    notices: {
      added: {
        skill: `to your ${library}, ${notLoaded}. Load it from the Skills tab`,
        agent: "as an agent",
        rule: "to ~/.claude/rules",
        claudeMd: `as ${thisProject}'s CLAUDE.md`,
        mcp: "as an MCP server. It applies to sessions started after this",
      },
      outdatedCount: (n: number) => `${n} outdated (u updates)`,
      fetching: "Fetching the catalog...",
      addSkillTitle: (name: string) =>
        `Add ${name} to your ${library} (preview)`,
      addTitle: (item: string | undefined, project: boolean) =>
        `Add ${item}${project ? ` to ${thisProject}` : ""} (preview)`,
      addDone: (name: string, where: string | undefined) =>
        `Added ${name} ${where}.`,
      updateTitle: (item: string | undefined) => `Update ${item} (preview)`,
      updateDone: (item: string | undefined) =>
        `Updated ${item}; the old copy is in ~/.claude/backups/agentry/updated/.`,
      bulkTitle: (title: string, n: number) => `${title} ${n} (preview)`,
      bulkAdd: "Add",
      bulkUpdate: "Update",
      bulkAddDone: `Added the marked items (agents and MCP servers to ${allProjects}).`,
      bulkUpdateDone:
        "Updated the marked items; the old copies are in ~/.claude/backups/agentry/updated/.",
      removeUnsupported:
        "x removes a skill, agent or rule here; remove an MCP server from the MCP tab, CLAUDE.md from the Rules tab.",
      notInstalled: (item: string | undefined) => `${item} is ${notAdded}.`,
      alreadyInstalled: (item: string | undefined, where: string) =>
        `${item} is already ${added} (${where}).`,
      nowPressA:
        "Adding now uses a (agents and MCP servers ask all projects or this project): press a to add this item.",
      addTitleMenu: (item: string | undefined) => `Add ${item}`,
      addIntro: (item: string | undefined) => `Where should ${item} go?`,
      addAllProjects: `Add to ${allProjects}`,
      addThisProject: `Add to ${thisProject}`,
      upToDate: (item: string | undefined) => `${item} is up to date.`,
    },
    toggle: {
      skillInstalled: "x removes it (a copy is kept in the backups)",
      skill: `a copies it into your ${library}, ${notLoaded}; load it from the Skills tab`,
      agent: `a copies it to ~/.claude/agents (${allProjects}) or ${thisProject}'s .claude/agents; never overwrites`,
      rule: `a copies it to ~/.claude/rules (${allProjects}); never overwrites`,
      claudeMd: `a copies it to ${thisProject} as CLAUDE.md, only when ${thisProject} has none`,
      mcp: `a adds it to your config for ${allProjects} (claude mcp add-json) or to ${thisProject}'s .mcp.json; the preview masks secrets`,
      removeSuffix: "; x removes it (a copy is kept in the backups)",
      outdatedMcp:
        "; u sets the catalog's args and any env key you lack (masked preview, backed up, undoable)",
      outdated: `; u overwrites the ${added} copy with the catalog's (previewed, the old copy is saved first)`,
    },
    sections: {
      agent: "Agents",
      rule: "Rules",
      claudeMd: "CLAUDE.md files",
      mcp: "MCP servers",
    },
    outdatedPlain: "◐ outdated",
    notInstalledPlain: `○ ${notAdded}`,
    item: {
      bundle: (name: string) => `bundle: ${name}`,
      // Where an added item lives: the catalog's install labels (shelf/<bundle>, project, global) in the glossary words.
      where: (label: string) =>
        label
          .split(", ")
          .map((one) =>
            one.startsWith("shelf/")
              ? `${library}/${one.slice(6)}`
              : one === "project"
                ? thisProject
                : one === "global"
                  ? allProjects
                  : one
          )
          .join(", "),
      installed: (outdated: boolean, where: string) =>
        `${added}: ${outdated ? "◐" : "●"} ${where}${outdated ? ", outdated" : ""}`,
      notInstalled: `${added}: ○ ${notAdded}`,
      outdated: "status: outdated (a file differs from the catalog copy)",
      tokens: (count: string, description: boolean) =>
        `${count} (${description ? "description" : "whole file"})`,
      noDescription: "(no description)",
    },
    notFetched: "  (catalog not fetched)",
    notFetchedDetail: "The agentry-labs catalog is not on this machine yet.",
    notFetchedToggle:
      "press f to fetch it (a shallow git clone of github.com/ersanyamarya/agentry-labs, cached; needs network).",
    bundleHeader: (name: string) => `${name} bundle`,
  },
  mcp: {
    why: {
      plugin: "plugin server: managed by the plugin, switch the plugin instead",
      project:
        "project server (.mcp.json): managed by the repo, approval is in Claude Code",
      local: `local-scope server: this tool only handles servers for ${allProjects}`,
      desktopConfig: "desktop server: managed by Claude Desktop",
      desktopExtension: "desktop extension: managed by Claude Desktop",
    },
    columns: { server: "SERVER", transport: "TRANSPORT" },
    detail: {
      server: (name: string) => `server: ${name}`,
      transport: (transport: string) => `transport: ${transport}`,
      target: (isUrl: boolean, target: string) =>
        `${isUrl ? "url" : "command"}: ${target}`,
      env: (key: string, value: string) => `env ${key}=${value}`,
      header: (key: string, value: string) => `header ${key}: ${value}`,
      toggleUser: `space turns it ${off} (removes it from ${allProjects}, config saved), s edits env and args; undo with agentry fix --undo`,
      toggleOther: `space turns it ${off} for ${thisProject} only (disabledMcpServers in ~/.claude.json); space again turns it ${on}`,
      notManaged: "not managed here",
      parkedState: (badge: string) => `state: ${badge} (config saved)`,
      config: (summary: string) => `config: ${summary}`,
      turnedOff: (when: string) => `turned ${off}: ${when}`,
      parkedToggle: `space turns it ${on} again for ${allProjects} (claude mcp add-json from the saved copy)`,
    },
  },
  hooks: {
    why: "plugin hook: the plugin manages it; turn the plugin off with agentry plugin disable <name>",
    columns: { eventMatcher: "EVENT  MATCHER" },
    detail: {
      id: (id: string) => `id: ${id}`,
      event: (event: string) => `event: ${event}`,
      matcher: (matcher: string) => `matcher: ${matcher}`,
      type: (type: string) => `type: ${type}`,
      command: (command: string) => `command: ${command}`,
      output: "output: not measured",
      toggle: `space turns it ${off} (moved to ~/.claude/agentry/parked-hooks.json), x removes it; undo with agentry fix --undo`,
      parkedState: (badge: string) => `state: ${badge} (saved copy)`,
      turnedOff: (when: string) => `turned ${off}: ${when}`,
      wasIn: (source: string) => `was in: ${source}`,
      parkedToggle:
        "space puts it back in that settings file, x deletes the saved copy",
    },
  },
  plugins: {
    note: "applies to new sessions",
    columns: { plugin: "PLUGIN", version: "VERSION" },
    detail: {
      plugin: (id: string) => `plugin: ${id}`,
      version: (version: string | undefined) =>
        `version: ${version ?? "unknown"}`,
      skillTokens: (tokens: string) => `skill tokens: ${tokens}`,
      install: (
        scope: string,
        projectPath: string | undefined,
        here: boolean
      ) =>
        `install: ${scope}${projectPath ? ` ${projectPath}` : ""}${here ? "" : " (another project)"}`,
      enabledBy: (source: string) => `turned ${on} by: ${source}`,
      notInstalled,
      toggle: (active: boolean) =>
        `space turns it ${active ? off : on}; x uninstalls it, a installs another`,
    },
  },
  rules: {
    notices: {
      removeFiles: "Remove files",
      selectFile: "Select a file first.",
    },
    empty: "  (no CLAUDE.md or rule files)",
    emptyDetail:
      "No ~/.claude/CLAUDE.md, ~/.claude/rules/*.md, CLAUDE.md or .claude/rules/*.md was found.",
    emptyNote:
      "the Catalog tab can add a rule (~/.claude/rules) or a CLAUDE.md file.",
    headers: { files: "Files", cost: "Cost", kind: "Kind" },
    kindRule: "rule",
    kindClaudeMd: "CLAUDE.md",
    detail: {
      file: (label: string) => `file: ${label}`,
      kind: (kind: string) => `kind: ${kind}`,
      tokens: (tokens: string) => `${tokens} (whole file)`,
      note: "loaded into every session of this scope; a rule with a paths: header loads only for matching files, which this estimate does not account for.",
      toggle: "x removes it (a copy is kept in the backups)",
    },
  },
  agents: {
    empty: "  (no agents)",
    emptyDetail: "No ~/.claude/agents/*.md or .claude/agents/*.md was found.",
    emptyNote: `the Catalog tab can add an agent for ${allProjects} or ${thisProject}.`,
    headers: { agents: "Agents", cost: "Cost", model: "Model" },
    detail: {
      agent: (name: string) => `agent: ${name}`,
      description: (text: string) => `description: ${text}`,
      model: (model: string) => `model: ${model}`,
      tools: (tools: string) => `tools: ${tools}`,
      tokens: "(name and description; the body loads when the agent runs)",
      note: "add or remove agents from the Catalog tab; e opens the file.",
    },
  },
  backups: {
    notices: {
      restoreTitle: (label: string | undefined) => `Restore ${label}`,
      restored: "Restored; it is back in its original folder.",
      restore: "Restore",
      restoredMany: "Restored; they are back in their original folders",
      deleteMany: (n: number) => `Delete ${n} backup${n === 1 ? "" : "s"}`,
      deletedMany: "Deleted those backups.",
      restoreHint:
        "u restores a removed skill: select one that has a known original folder.",
      deleteOne: (label: string) => `Delete ${label}`,
      deletedOne: "Deleted that backup.",
      selectBackup: "Select a backup first.",
      nowPressX: "Deleting a backup now uses X: press X to delete this backup.",
      pruneTitle: (days: number) => `Delete backups ${days}+ days old`,
      pruned: (days: number) => `Deleted the backups ${days}+ days old.`,
    },
    empty: "  (no backups)",
    emptyDetail: "Nothing is kept under ~/.claude/backups/agentry yet.",
    emptyNote:
      "fixes (agentry fix) and skill removals leave a copy here; this tab restores or deletes them.",
    headers: { backup: "BACKUP", kind: "KIND", size: "SIZE", age: "AGE" },
    fixSet: "fix set",
    removed: "removed",
    detail: {
      backup: (id: string) => `backup: ${id}`,
      kind: (kind: string) => `kind: ${kind}`,
      made: (date: string) => `made: ${date}`,
      size: (size: string) => `size: ${size}`,
      from: (from: string) => `from: ${from}`,
      toggleFix: "X deletes it for good",
      toggleFixNotUndone: " (fix --undo can then no longer restore it)",
      toggleRemoved: (restorable: boolean) =>
        `${restorable ? "u moves it back (never overwrites), " : ""}X deletes it for good`,
    },
  },
  doctor: {
    flow: {
      undone: "Undone.",
      fixApplied: "Fix applied and verified.",
      cancelled: "Cancelled; nothing written.",
      undoFailed: "Undo",
      fixFailed: (id: string) => `Fix [${id}]`,
      undoTitle: "Undo preview",
      fixTitle: "Fix preview (dry run)",
      details: "Details",
      errors: (n: number) => howMany(n, "error"),
      warnings: (n: number) => howMany(n, "warning"),
      info: (n: number) => `${n} info`,
    },
    headings: { error: "Errors", warning: "Warnings", info: "Info" },
    detail: {
      finding: (severity: string, id: string) => `${severity}: [${id}]`,
      file: (file: string, line: number | undefined) =>
        `file: ${file}${line ? `:${line}` : ""}`,
      advice: (fix: string) => `advice: ${fix}`,
      noAdvice: "advice: none from doctor",
    },
  },
  usage: {
    columns: ["Name", "Kind", "Tokens", "Used", "Last use", "Note"],
    kinds: { skill: "skill", mcp: "MCP server" },
    here: (name: string) => `${name} (this project)`,
    none: "no use found",
    times: (n: number) => `${n}x`,
    ago: (days: number) =>
      days <= 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`,
    added: (date: string) => `new, added ${date}`,
    elsewhere: (names: string, more: number) =>
      `Also used, but not loaded here now (built in, removed or from another project): ${names}${more > 0 ? ` and ${more} more` : ""}.`,
    period: (from: string, to: string, logs: number, sessions: number | null) =>
      `Period: ${from} to ${to}, all projects. Read: ${howMany(logs, "Claude Code log")}${sessions === null ? "" : ` and ${howMany(sessions, "OpenCode session")}`}.`,
    short: (from: string) =>
      `The logs are complete only from ${from}, so earlier use can be missing. Claude Code deletes old logs (cleanupPeriodDays) or was not used before.`,
    noLogs: (days: number, folder: string) =>
      `No logs from the last ${howMany(days, "day")} in ${folder}, so use cannot be told.`,
    notMeasured: (names: string) => `Not measured: ${names}.`,
    daysShort: (days: number) => (days <= 0 ? "today" : `${days}d`),
    since: (from: string, agents: string) => `since ${from}, ${agents}`,
    column: "Used",
    detail: {
      used: (used: string) => `used: ${used}`,
      period: (period: string) => `period: ${period}`,
    },
    labels: { used: "Used", period: "Period" },
    costly: {
      skill: (name: string, tokens: number, agents: string) =>
        `skill "${name}" adds ~${tokens} tokens to every session, and no use was found in the last 30 days of ${agents}`,
      mcp: (name: string, tokens: number, agents: string) =>
        `MCP server "${name}" adds ~${tokens} tokens to every session, and no use was found in the last 30 days of ${agents} (ignore this if you added it recently)`,
      plugin: (name: string, tokens: number, agents: string) =>
        `plugin "${name}" adds ~${tokens} tokens to every session, and no use of its skills or MCP servers was found in the last 30 days of ${agents}`,
    },
    unreadable: (n: number) =>
      `warning: ${howMany(n, "log")} could not be read.`,
  },
  harness: {
    heading: "Coding agents",
    headings: {
      installed: "Installed",
      settings: "Settings found, but no app or command",
    },
    state: { installed: "Installed", settings: "Settings only" },
    turned: (turnOn: boolean) => (turnOn ? "on" : "off"),
    left: (n: number) => `${howMany(n, "item")} left alone`,
    toggle: {
      unknown: (name: string) =>
        `No coding agent called "${name}". agentry harness lists the ones found here.`,
      notFound: (name: string) =>
        `${name} was not found on this machine; nothing written.`,
      source: (name: string) =>
        `${name} is where the shared setup comes from; it cannot be turned on or off.`,
      readsClaude: (name: string) =>
        `${name} reads your Claude setup by itself, so there is nothing to turn on or off.`,
      alwaysOn: (name: string) =>
        `${name} is always on: agentry sync keeps it in step.`,
      noneToTurn: (turnOn: boolean) =>
        turnOn
          ? "No installed coding agent needs turning on."
          : "No coding agent is turned on.",
      already: (names: string, turnOn: boolean) =>
        `Already ${turnOn ? "on" : "off"}: ${names}.`,
      turn: (names: string, turnOn: boolean, count: number) =>
        `Turn ${turnOn ? "on" : "off"} ${names}: ${count === 0 ? "no files to change" : howMany(count, "change")}.`,
      isClaudes: (names: string) =>
        `${names}: its skill folder is a link to Claude's, so it has every skill already.`,
      stillNeeded: (names: string) =>
        `${names}: the links stay, because another agent that is on reads the same folder.`,
      override: (name: string, file: string) =>
        `Note: ${name} reads ${file} instead while that file has text, so it will not see these instructions.`,
      editsSkills: (name: string) =>
        `Note: ${name} can rewrite skills by itself. Through these links it would change your Claude skills.`,
      confirm: (names: string, turnOn: boolean) =>
        `\nTurn ${turnOn ? "on" : "off"} ${names}? [y/N] `,
      done: (names: string, turnOn: boolean, count: number) =>
        `${names} ${names.includes(",") ? "are" : "is"} ${turnOn ? "on" : "off"}${count > 0 ? `; ${howMany(count, "change")} made` : ""}.`,
    },
    turnTo: (turnOn: boolean) => (turnOn ? "Turn on" : "Turn off"),
    turnName: (name: string, turnOn: boolean) =>
      `Turn ${turnOn ? "on" : "off"} ${name}`,
    turnHint: "Give one your setup: agentry harness on <name>",
    kinds: {
      skills: "skills",
      instructions: "instructions",
      mcp: "MCP servers",
    },
    share: (kind: string, part: { shared: number; total: number } | null) =>
      part ? `${kind} ${part.shared} of ${part.total}` : `${kind} not shared`,
    readsClaudeSkills: "reads Claude's skills",
    readsClaudeInstructions: "reads Claude's CLAUDE.md",
    byHand: "MCP servers are added by hand",
    inSettings: "instructions are set in its own settings",
    differ: (n: number) =>
      n === 1 ? "1 item differs from Claude" : `${n} items differ from Claude`,
    source: "your setup comes from here",
    none: "No coding agents found.",
    hint: "The numbers say how much of your Claude Code setup for all projects each one gets.",
    detail: {
      state: (state: string) => `state: ${state}`,
      gets: (summary: string) => `gets: ${summary}`,
      found: (evidence: string) => `found: ${evidence}`,
      turn: (turnOn: boolean) =>
        `${turnOn ? "on: enter turns it off" : "off: enter gives it your setup"}`,
      settingsNote:
        "note: Only its settings were found, so it may have been removed.",
      unknownNote:
        "note: agentry has no way yet to tell whether this one is installed.",
    },
  },
  sidebar: {
    project: "PROJECT",
    groups: { library: "SETUP", discover: "DISCOVER", health: "HEALTH" },
    tokens: (compact: string) => `${compact} tokens`,
    problems: (n: number) => `${n} problem${n === 1 ? "" : "s"}`,
    noProblems: "no problems",
    helpWide: "? help  tab focus",
    helpNarrow: "? help",
    err: " err",
    // One line per present agent: "Copilot: in sync", "OpenCode: 2 differ".
    agentInSync: (agent: string) => `${agent}: in sync`,
    agentDiffer: (agent: string, count: number) => `${agent}: ${count} differ`,
  },
  flows: {
    previewNote: "Preview only; nothing is written until you press y.",
    cancelled: "Cancelled; nothing changed.",
    working: "Working...",
    finishedWithErrors: "Finished with errors; see the output on the right.",
    failed: (title: string) => `✖ ${title} failed`,
    preview: (title: string) => `${title} (preview)`,
    resultTitle: "Result (c = copy)",
    resultErrorsTitle: "Result (errors, c = copy)",
    pickKeysNew: `↑/↓ choose, enter select, n new ${bundle}, esc cancel`,
    pickKeys: "↑/↓ choose, enter select, esc cancel",
    nameKeys: "enter confirm, esc cancel",
    applyPrompt: "Apply?  y yes   n no   c copy",
    restorePrompt: "Restore?  y yes   n no   c copy",
    nothingToApply: "Nothing can be applied here. n = close, c = copy",
    refreshed: "Refreshed.",
    loading: "Loading...",
    warning: (message: string | undefined) => `warning: ${message}`,
    pickerTitle: "Project (enter select, esc close)",
    removeSkills: "Remove skills",
    removedMany: (backup: boolean) =>
      backup
        ? "Removed; copies are in ~/.claude/backups/agentry/removed/"
        : "Removed; no copies were kept",
    bulk: {
      title: (title: string, todo: number, total: number) =>
        `${title}: ${todo} of ${total} (preview)`,
      nothing: "(nothing to do)",
      skipped: "\n(skipped: cannot be applied)",
      done: (done: string, n: number) =>
        `${done} (${n} item${n === 1 ? "" : "s"}).`,
    },
    move: {
      title: (promote: boolean, skill: string) =>
        `${promote ? "Move to all projects" : `Move to ${thisProject} only`}: ${skill} (preview)`,
      done: (promote: boolean, skill: string) =>
        promote
          ? `${skill} now lives in ~/.claude/skills and loads in every project.`
          : `${skill} now lives in ${thisProject}'s .claude/skills only.`,
    },
    remove: {
      title: (label: string | undefined) => `Remove ${label} (preview)`,
      done: (label: string | undefined, backup: boolean) =>
        backup
          ? `Removed ${label}; a copy is in ~/.claude/backups/agentry/removed/ (Backups tab restores it).`
          : `Removed ${label}; no copy was kept.`,
    },
    hook: {
      toggleTitle: (isOff: boolean, hook: string | undefined) =>
        `Turn ${isOff ? on : off} hook ${hook}`,
      toggled: (hook: string | undefined, isOff: boolean) =>
        `Hook ${hook} is ${isOff ? `back ${on}` : `${off} (saved)`}. ${appliesUndo}.`,
      removeTitle: (hook: string | undefined) => `Remove hook ${hook}`,
      removed: (hook: string | undefined) =>
        `Hook ${hook} is removed. ${appliesUndo}.`,
    },
    plugin: {
      toggleTitle: (enable: boolean, plugin: string) =>
        `Turn ${enable ? on : off} ${plugin} (preview)`,
      toggled: (plugin: string, enable: boolean) =>
        `${plugin} is ${enable ? on : off}. ${appliesUndo}.`,
      installTitle: (install: boolean, name: string, scope: string) =>
        `${install ? "Install" : "Uninstall"} ${name} at ${scope} scope (preview)`,
      installDone: (name: string, install: boolean, scope: string) =>
        `${name} is ${install ? "installed" : "uninstalled"} at ${scope} scope. Applies to new sessions.`,
      formTitle: "Install plugin",
      formLabel: "Plugin (name@marketplace)",
      formIntro:
        "The marketplace must already be added to claude (claude plugin marketplace add).",
      badId: "Type it as name@marketplace, e.g. demo@market.",
      scopeTitle: (name: string) => `Install ${name}: scope`,
      scopeIntro: "Where should it be installed?",
      uninstallScopeTitle: (name: string) => `Uninstall ${name}: scope`,
      uninstallScopeIntro: "Installed at several scopes here; which one?",
    },
    mcp: {
      toggleTitle: (enable: boolean, name: string) =>
        `${enable ? "Turn on" : "Turn off"} ${name} (preview)`,
      toggled: (name: string, enable: boolean) =>
        `${name} ${enable ? `is ${on} for ${allProjects}` : `is turned ${off}`}. ${appliesUndo}.`,
      removeTitle: (name: string) => `Remove ${name} (preview)`,
      removed: (name: string) => `${name} is removed. ${appliesUndo}.`,
      add: {
        nameTitle: "Add MCP server",
        nameLabel: "Server name",
        nameIntro: "Letters, digits, . _ : - only.",
        badName: "Not a valid name: use letters, digits and . _ : - only.",
        typeTitle: (name: string) => `Add ${name}: type`,
        typeIntro: "How does the server run?",
        typeOptions: ["command (stdio)", "url (http)"],
        commandTitle: (name: string) => `Add ${name}: command`,
        commandLabel: "Command and args",
        commandIntro: "Space separated, e.g. npx -y @scope/server",
        envTitle: (name: string) => `Add ${name}: env`,
        envLabel: "Env (KEY=VALUE ...)",
        envIntro:
          "Space separated; values are hidden as you type. Blank for none.",
        needCommand: "A command is needed.",
        urlTitle: (name: string) => `Add ${name}: url`,
        urlLabel: "URL",
        urlIntro: "https://...",
        headersTitle: (name: string) => `Add ${name}: headers`,
        headersLabel: "Headers (Name: value; ...)",
        headersIntro:
          "Separated by ';'; values are hidden as you type. Blank for none.",
        badUrl: "The URL must start with http:// or https://.",
        scopeTitle: (name: string) => `Add ${name}: scope`,
        scopeIntro: "Where should the server live?",
        scopeOptions: [
          `${allProjects} (claude mcp add-json)`,
          `${thisProject} (this repo's .mcp.json)`,
        ],
        previewTitle: (name: string) => `Add ${name} (preview)`,
        done: (name: string) => `${name} is added. ${appliesUndo}.`,
      },
      set: {
        envTitle: (name: string) => `Edit ${name}: env`,
        envLabel: "Env changes",
        envIntro:
          "KEY=VALUE sets, -KEY removes; space separated; values hidden as you type. Blank keeps env.",
        argsTitle: (name: string) => `Edit ${name}: args`,
        argsLabel: "New args",
        argsIntro:
          "Replaces the whole args list, space separated. Blank keeps args.",
        previewTitle: (name: string) => `Edit ${name} (preview)`,
        done: (name: string) => `${name} is updated. ${appliesUndo}.`,
      },
    },
    inventory: {
      nothing: "Nothing to switch or remove on this row.",
      notOneScope: `${capital(notInstalled)} at exactly one scope here: uninstall it on its own.`,
      removeOrUninstall: "Remove or uninstall",
      switch: "Switch",
      removedDone: `Removed. ${appliesUndo}`,
      switchedDone: `Switched. ${appliesUndo}`,
      notInstalledHere: `Not installed for ${thisProject}: nothing to uninstall here.`,
      nowPressA: "Installing a plugin now uses a: press a to install one.",
    },
  },
  core: {
    scopeNames: { user: allProjects, desktop: "desktop" },
    scopeTitle: { user: capital(allProjects), project: capital(thisProject) },
    columns: { state: "STATE", scope: "SCOPE" },
    // Detail-line labels whose value is drawn in its state colour.
    stateLabels: ["state", `${thisProject}`, allProjects],
    detail: {
      scope: (scope: string) => `scope: ${scope}`,
      state: (state: string) => `state: ${state}`,
      tokens: (tokens: string) => `tokens: ${tokens}`,
      source: (source: string) => `source: ${source}`,
      path: (path: string) => `path: ${path}`,
      note: (text: string) => `note: ${text}`,
      toggle: (text: string) => `toggle: ${text}`,
    },
    refused: (reason: string) => `refused: ${reason}`,
    scopeOneOf: (scopes: string) => `--scope must be one of ${scopes}`,
    pluginMatchesSeveral: (name: string, ids: string) =>
      `"${name}" matches several plugins: ${ids}. Use name@marketplace.`,
    appliesNote: appliesNewSessions,
    shelf: {
      skipTaken: (name: string, link: string) =>
        `skip ${name}: ${link} already exists and is not a ${library} link`,
      noGroup: (target: string, dir: string, groups: string) =>
        `No ${bundle} "${target}" in ${dir}. ${capital(bundle)}s: ${groups || "none"}`,
      noSkillInGroup: (skill: string, group: string, dir: string) =>
        `No skill "${skill}" in ${bundle} "${group}" of ${dir}`,
      severalGroups: (skill: string, groups: string) =>
        `"${skill}" is in several ${bundle}s: ${groups}. Use ${bundle}/skill.`,
      agentCount: (count: number) => `, ${count} agent${count > 1 ? "s" : ""}`,
      listLine: (
        name: string,
        skills: number,
        agentNote: string,
        tokens: number,
        state: string
      ) =>
        `${name.padEnd(16)} ${String(skills).padStart(3)} skills${agentNote}  ~${tokens} tokens  ${state}`,
      linkLine: (link: string, source: string) => `link ${link} -> ${source}`,
      unlinkLine: (link: string) => `unlink ${link}`,
      excludeLine: (sign: string, entry: string) => `exclude ${sign} ${entry}`,
      changed: (
        label: string,
        command: string,
        base: string,
        count: number,
        total: number,
        dryRun: boolean
      ) =>
        `${label} ${command} in ${base}: ${count} of ${total} ${dryRun ? "would change" : "changed"}.`,
      allOff: (base: string, count: number, total: number, dryRun: boolean) =>
        `all unloaded in ${base}: ${count} of ${total} ${dryRun ? "would change" : "changed"}.`,
      statusLine: (name: string, state: string) =>
        `${name.padEnd(16)} ${state}`,
      scopeHeading: (scope: string, base: string) => `\n${scope} (${base})`,
      nothingFromShelf: `  nothing from your ${library}`,
      itemLine: (group: string, name: string, agent: boolean) =>
        `  ${group}/${name}${agent ? " (agent)" : ""}`,
      brokenLine: (kind: string, name: string, target: string) =>
        `  BROKEN ${kind}/${name} -> ${target} (missing)`,
      noProjectScope: (dir: string) =>
        `This folder's .claude is the config folder for ${allProjects} (${dir}), so there is no separate scope for ${thisProject}.`,
      noProjectScopeToMove: (dir: string) =>
        `This folder's .claude is the config folder for ${allProjects} (${dir}), so there is no separate scope for ${thisProject} to move between.`,
      notSkillFolder: (from: string) =>
        `${from} is not a skill folder (symlinks are not moved)`,
      cannotShelve: (skill: string, group: string) =>
        `Cannot move "${skill}" into the ${library} ${bundle} "${group}"`,
      alreadyExists: (to: string) => `${to} already exists; not overwriting`,
      linkNamed: (skill: string, links: string) =>
        `A ${library} link named ${skill} exists: ${links}. Unload it first.`,
      wouldShelve: (skill: string, group: string, from: string, to: string) =>
        `would move ${skill} into the ${library} ${bundle} ${group}: ${from} -> ${to}`,
      shelved: (skill: string, group: string) =>
        `moved ${skill} into the ${library} ${bundle} ${group}`,
      unshelveNeedsSkill: (target: string) =>
        `"${target}" is a ${bundle}; moving a skill out of your ${library} takes a skill name or ${bundle}/skill`,
      stillLinked: (label: string, links: string) =>
        `${label} is still linked: ${links}. Unload it first.`,
      wouldUnshelve: (label: string, dir: string, from: string, to: string) =>
        `would move ${label} out of your ${library} into ${dir}: ${from} -> ${to}`,
      unshelved: (label: string, dir: string) =>
        `moved ${label} out of your ${library} into ${dir}`,
      badSkillName: (skill: string) => `Not a usable skill name: "${skill}"`,
      isLink: (from: string, scopeName: string) =>
        `${from} is a link, not a ${scopeName} skill folder (links belong to your ${library}; unload it instead)`,
      noScopeFolder: (scopeName: string, skill: string, dir: string) =>
        `No ${scopeName} skill folder "${skill}" in ${dir}`,
      wouldMove: (direction: string, skill: string, from: string, to: string) =>
        `would ${direction} ${skill}: ${from} -> ${to} (a move, no copy kept)`,
      moved: (
        direction: string,
        skill: string,
        scopeName: string,
        to: string
      ) => `${direction}d ${skill} to ${scopeName} scope: ${to}`,
      noSkillFolder: (target: string, dir: string) =>
        `No skill folder "${target}" in ${dir}`,
      isShelfLink: (target: string) =>
        `${target} is a link into your ${library}, not a skill folder for ${thisProject}. Unload it instead.`,
      removeNeedsSkill: (target: string) =>
        `"${target}" is a ${bundle}; remove takes a skill name or ${bundle}/skill`,
      wouldRemove: (label: string, from: string, backup: boolean, to: string) =>
        `would remove ${label}: ${from} (${backup ? `copy kept in ${to}` : "no copy kept"})`,
      removed: (label: string, backup: boolean, to: string) =>
        `removed ${label}; ${backup ? `a copy is in ${to}` : "no copy kept"}`,
    },
    catalog: {
      fetchFailed: (repo: string, detail: string) =>
        `Could not fetch the catalog from ${repo}: ${detail}`,
      upToDate: (count: number) => `catalog up to date (${count} items)`,
      notFetched: "The catalog is not fetched yet: run agentry catalog refresh",
      notInstalled: notAdded,
      listLine: (
        bundleName: string,
        label: string,
        tokens: string,
        where: string,
        outdated: boolean
      ) =>
        `${bundleName.padEnd(8)} ${String(label).padEnd(30)} ${tokens}  ${where}${outdated ? "  outdated" : ""}`,
      noKindItem: (kind: string, name: string) =>
        `No ${kind} "${name}" in the catalog. See agentry catalog list`,
      noItem: (ref: string) =>
        `No item "${ref}" in the catalog. See agentry catalog list`,
      ambiguous: (ref: string, ids: string) =>
        `"${ref}" matches ${ids}; name one as kind/name`,
      refusedExists: (path: string, updateId: string | undefined) =>
        `refused: ${path} already exists; not overwriting it${updateId === undefined ? "" : ` (agentry catalog update ${updateId} refreshes an ${added} copy)`}.`,
      wouldAdd: (id: string, where: string, source: string, to: string) =>
        `would add ${id} to ${where}: ${source} -> ${to}`,
      added: (id: string, where: string, to: string) =>
        `added ${id} to ${where}: ${to}`,
      badGroupName: (group: string) =>
        `Not a usable ${bundle} name: "${group}"`,
      alreadyInstalled: (name: string, where: string) =>
        `${name} is already ${added} (${where}); not overwriting`,
      wouldAddSkill: (
        name: string,
        group: string,
        source: string,
        to: string
      ) =>
        `would add ${name} to ${library} ${bundle} ${group}: ${source} -> ${to}`,
      addedSkill: (name: string, group: string) =>
        `added ${name} to ${library} ${bundle} ${group} (${notLoaded}); load it with agentry shelf on ${group}/${name}`,
      whereProjectAgents: `${thisProject}'s .claude/agents`,
      whereClaudeMd: `${thisProject} as CLAUDE.md`,
      refusedClaudeMd: (existing: string, source: string) =>
        `refused: ${thisProject} already has ${existing}; not overwriting it. Merge ${source} into it by hand.`,
      isNotInstalled: (id: string) =>
        `${id} is ${notAdded}; agentry catalog add ${id}`,
      itemUpToDate: (id: string) => `${id} is up to date`,
      allUpToDate: `Everything ${added} is up to date.`,
      updateHeader: (id: string, path: string) => `update ${id} at ${path}:`,
      overwriteFile: (name: string) =>
        `  overwrite ${name}  (differs from the catalog copy: a local edit in it is replaced)`,
      addFile: (name: string) => `  add ${name}`,
      keepFile: (name: string) =>
        `  keep ${name}  (only in your copy; not touched)`,
      savedUnder: (path: string) =>
        `The current copy of each is saved under ${path} first.`,
      updateServer: (id: string) =>
        `update ${id} in your user config (args replaced, missing env keys added; existing env values stay):`,
      dryRun: "Dry run: nothing changed.",
      needYes: "Nothing changed; run again with --yes to apply.",
      overwritePrompt: "\nOverwrite these? [y/N] ",
      cancelled: "Cancelled; nothing changed.",
      updated: (id: string, label: string) => `updated ${id} (${label})`,
      removeAgentsOnly: (id: string, command: string) =>
        `refused: catalog remove takes agents; remove ${id} with ${command}.`,
      agentNotInstalled: (id: string, project: boolean) =>
        `${id} is ${notAdded} ${project ? `in ${thisProject}` : "in ~/.claude/agents"}${project ? "" : `; --project removes the copy for ${thisProject}`}.`,
      wouldRemove: (id: string, to: string, backup: boolean, saved: string) =>
        `remove ${id}: ${to} (${backup ? `a copy is kept under ${saved}` : "no copy kept"})`,
      removePrompt: "\nRemove these? [y/N] ",
      removed: (id: string) => `removed ${id}`,
    },
    mcpEdit: {
      pairNeeds: (what: string, format: string, got: string) =>
        `${what} needs ${format}, got "${got}"`,
      managedBy: {
        plugin: "managed by its plugin",
        project: "a project server (.mcp.json)",
        local: "a local-scope server",
        "desktop-config": "managed by Claude Desktop",
        "desktop-extension": "managed by Claude Desktop",
      } as Record<string, string>,
      aServer: (scope: string) => `a ${scope} server`,
      exactlyOne: "Give exactly one of --command and --url.",
      headerWithUrl: "--header goes with --url.",
      commandEmpty: "--command is empty.",
      argEnvWithCommand: "--arg and --env go with --command.",
      urlInvalid: "--url must be an http(s) URL.",
      addUsage:
        "Usage: agentry mcp add <name> (--command <cmd> [--arg A]... [--env K=V]... | --url <url> [--header K:V]...) [--scope user|project]",
      scopeInvalid: "--scope must be user or project",
      refusedExists: (scope: string, name: string) =>
        `refused: a ${scope}-scope server named ${name} already exists; not overwriting it (agentry mcp remove ${name} first, or agentry mcp set to change env and args).`,
      refusedNoDir: (dir: string) => `refused: ${dir} does not exist.`,
      describeAdd: (scope: string, name: string, summary: string) =>
        `Add ${scope} MCP server ${name} (${summary})`,
      added: (name: string, scope: string) =>
        `${name} is added to ${scope} scope.${scope === "project" ? " Claude Code asks you to approve a project server the first time it loads." : ""} ${appliesNewSessions}`,
      setUsage:
        "Usage: agentry mcp set <name> [--env K=V]... [--unset-env K]... [--arg A]...",
      notEditable: (name: string, who: string) =>
        `refused: ${name} is ${who}, which this tool does not edit.`,
      noUserServer: (name: string) =>
        `refused: No user-scope MCP server "${name}".`,
      urlServer: (name: string) =>
        `refused: ${name} is a url server; env and args only exist on command servers.`,
      nothingToChange: (name: string) =>
        `${name} already has that env and args; nothing to change.`,
      setEnv: (keys: string) => `set env ${keys}`,
      unsetEnv: (keys: string) => `unset env ${keys}`,
      replaceArgs: (count: number) => `replace args (${count})`,
      describeSet: (name: string, parts: string) =>
        `Edit user MCP server ${name}: ${parts}`,
      updated: (name: string) => `${name} is updated. ${appliesNewSessions}`,
    },
    openFile: {
      opened: (name: string) => `Opened ${name} in your editor.`,
      notListed: (file: string) =>
        `${file} is not a file agentry shows here; not opening it.`,
      missing: (file: string) => `${file} does not exist or is not a file.`,
      failed: (command: string, error: string) =>
        `${command} could not start (${error}). Set $VISUAL or $EDITOR to an editor with its own window (for example: export EDITOR=code) and start agentry again.`,
    },
    load: {
      aria: "What loads at session start",
      // Names of the sources that are one part each; MCP parts are named after their server.
      sources: {
        agents: "agents",
        mcp: "MCP",
        rules: "rules",
        skills: "skills",
      },
      total: (n: number) =>
        `~${n.toLocaleString("en-US")} tokens at session start`,
      inProject: (name: string) => `in ${name}`,
      unmeasured: (n: number) =>
        `${n} MCP ${n === 1 ? "server" : "servers"} not measured; run agentry mcp cost`,
      more: (n: number) => `+${n} more`,
      unmeasuredShort: (n: number) => `${n} not measured`,
      nothing: "Nothing measured loads at session start.",
    },
    mcpCost: {
      atStart: "At start",
      upfront: "If loaded upfront",
      measured: "Measured",
      tokens: (n: number) => `~${n.toLocaleString("en-US")} tokens`,
      when: (date: string, tools: number, stale: boolean) =>
        `${date}, ${tools} ${tools === 1 ? "tool" : "tools"}${stale ? "; the config changed since, run agentry mcp cost" : ""}`,
      // The terminal UI's one line, so a short details pane still shows both numbers.
      line: (atStart: number, upfront: number, date: string, stale: boolean) =>
        `cost: ~${atStart.toLocaleString("en-US")} tokens at start, ~${upfront.toLocaleString("en-US")} if loaded upfront (${stale ? "config changed since " : ""}${date})`,
      none: "not measured; run agentry mcp cost",
    },
    mcpToggle: {
      managedBy: {
        "desktop-config": "managed by Claude Desktop",
        "desktop-extension": "managed by Claude Desktop",
      } as Record<string, string>,
      alreadyOffHere: (name: string) =>
        `${name} is already turned ${off} in ${thisProject}.`,
      managed: (name: string, who: string) => `${name} is ${who}.`,
      doesNotManage: (scope: string) =>
        `a ${scope} server this tool does not manage`,
      noUserServer: (name: string) => `No user-scope MCP server "${name}".`,
      alreadyParked: (name: string, file: string) =>
        `${name} is already ${off}, with a different saved config; turn it ${on} first or remove the saved entry by hand (${file}).`,
      notParked: (name: string, parked: string) =>
        `${name} is not turned ${off}. Turned ${off}: ${parked || "none"}`,
      alreadyExists: (name: string) =>
        `A user-scope server named ${name} already exists; not overwriting it.`,
      describeProject: (enable: boolean, name: string, key: string) =>
        `${enable ? "Turn on" : "Turn off"} MCP server ${name} for ${key} (disabledMcpServers in ~/.claude.json)`,
      projectState: (name: string, enable: boolean, key: string) =>
        `${name} is ${enable ? on : off} for ${key}. ${appliesNewSessions}`,
      describePark: (enable: boolean, name: string, summary: string) =>
        `${enable ? "Turn on" : "Turn off"} user MCP server ${name} (${summary})`,
      saveFailed: "could not save the config, so nothing was removed",
      backInUserScope: (name: string) =>
        `${name} is ${on} for ${allProjects} again; its saved copy is deleted. ${appliesNewSessions}`,
      parked: (name: string, file: string) =>
        `${name} is ${off} (saved in ${file}, mode 0600, secrets included). Turn it ${on} again with agentry mcp enable ${name}. ${appliesNewSessions}`,
      wouldDeleteParked: (name: string, summary: string, file: string) =>
        `would delete the saved copy of ${name} (${summary}) from ${file}`,
      addYes: "Add --yes to delete the saved copy.",
      parkedDeleted: (name: string) => `${name}: saved copy deleted.`,
      noServer: (name: string) => `refused: No MCP server "${name}".`,
      refusedManaged: (name: string, who: string, plugin: boolean) =>
        `refused: ${name} is ${who}${plugin ? " (remove the plugin, or turn the server off with agentry mcp disable)" : ""}.`,
      describeRemove: (what: string) => `Remove ${what}`,
      removed: (name: string, scope: string) =>
        `${name} is removed from ${scope} scope. ${appliesNewSessions}`,
    },
    hookToggle: {
      selectorHelp:
        "The selector is the id column of agentry hook list (4 to 8 hex characters).",
      matchesSeveral: (selector: string, ids: string) =>
        `"${selector}" matches several hooks (${ids}); use more characters.`,
      pluginManages: (selector: string, plugin: string) =>
        `${selector} is a hook of plugin ${plugin}, which manages it; turn the plugin ${off} with agentry plugin disable ${plugin}.`,
      alreadyOff: (selector: string, described: string) =>
        `${selector} is already ${off} (${described}).`,
      alreadyOn: (selector: string, scope: string) =>
        `${selector} is already ${on} (${scope} settings).`,
      noHook: (action: string, selector: string, scope: string | undefined) =>
        `No ${action === "enable" ? "turned-off " : ""}hook "${selector}"${scope ? ` in ${scope} settings` : ""}. See agentry hook list.`,
      existsIn: (selector: string, scopes: string) =>
        `${selector} exists in ${scopes} settings; pick one with --scope.`,
      wouldDeleteParked: (described: string, file: string) =>
        `would delete the saved copy of ${described} from ${file}`,
      addYes: "Add --yes to delete the saved copy.",
      parkedDeleted: (selector: string) => `${selector}: saved copy deleted.`,
      notInFile: (selector: string, file: string) =>
        `refused: ${selector} is not in ${file} any more; run agentry hook list.`,
      alreadyInFile: (selector: string, file: string, scope: string) =>
        `${selector} is already in ${file}; the saved copy stays (agentry hook remove ${selector} --scope ${scope} deletes it).`,
      noDirToPutBack: (dir: string) =>
        `refused: ${dir} does not exist, so the hook cannot be put back there.`,
      verbs: {
        disable: "Turn off",
        enable: "Turn on",
        remove: "Remove",
      } as Record<string, string>,
      describe: (verb: string, id: string, label: string, scope: string) =>
        `${verb} hook ${id}: ${label} (${scope} settings)`,
      isOff: (id: string, file: string) =>
        `hook ${id} is ${off} (saved in ${file}, mode 0600). Turn it ${on} again with agentry hook enable ${id}. ${appliesNewSessions}`,
      backIn: (id: string, scope: string) =>
        `hook ${id} is back in ${scope} settings; its saved copy is deleted. ${appliesNewSessions}`,
      removedFrom: (id: string, scope: string) =>
        `hook ${id} is removed from ${scope} settings. ${appliesNewSessions}`,
      saveFailed:
        "The settings file changed, but the saved copy could not be updated; agentry fix --undo restores the file.",
    },
    pluginToggle: {
      appliesNote:
        "Applies to sessions started after this; a running session keeps its plugins until restarted.",
      noPlugin: (name: string, ids: string) =>
        `No plugin "${name}". Plugins: ${ids || "none"}`,
      notInstalledHere: (id: string, otherProjects: boolean) =>
        `${id} is ${otherProjects ? `${installed} only for other projects, so it does not load in this folder` : notInstalled}; install it with claude plugin install first.`,
      mdm: (id: string, domain: string) =>
        `${id} is set by macOS MDM managed settings (${domain}), which this tool cannot change.`,
      managedFile: (id: string, file: string) =>
        `${id} is set by managed settings (${file}), which this tool cannot change.`,
      overridden: (top: string, source: string, id: string, chosen: string) =>
        `${top} settings (${source}) also set ${id} and win over ${chosen}; use --scope ${top}.`,
      noDir: (dir: string, scope: string) =>
        `${dir} does not exist, so ${scope} settings cannot be created there.`,
      already: (id: string, enable: boolean, by: string) =>
        `${id} is already ${enable ? on : off}${by === "default" ? " (by default)" : ` (${by} settings)`}.`,
      describe: (enable: boolean, id: string, scope: string) =>
        `Turn ${enable ? on : off} ${id} in ${scope} settings`,
    },
    pluginInstall: {
      usage:
        "Usage: agentry plugin install <name>@<marketplace> [--scope user|project|local]",
      noInstalled: (name: string, ids: string) =>
        `No ${installed} plugin "${name}". ${capital(installed)}: ${ids || "none"}`,
      onlyOtherProjects: (id: string) =>
        `${id} is ${installed} only for other projects; run this in one of them.`,
      severalScopes: (id: string, scopes: string) =>
        `${id} is ${installed} at several scopes here (${scopes}); pick one with --scope.`,
      alreadyInstalled: (id: string, scope: string) =>
        `refused: ${id} is already ${installed} at ${scope} scope.`,
      notInstalledAt: (id: string, scope: string) =>
        `refused: ${id} is ${notInstalled} at ${scope} scope.`,
      noDir: (dir: string, scope: string) =>
        `refused: ${dir} does not exist, so ${scope} scope cannot be used here.`,
      describe: (install: boolean, id: string, scope: string) =>
        `${install ? "Install" : "Uninstall"} plugin ${id} at ${scope} scope`,
      done: (install: boolean, id: string, scope: string, note: string) =>
        `${id} is ${install ? "installed" : "uninstalled"} at ${scope} scope. ${note}`,
    },
    backups: {
      setAside: (from: string, to: string, dryRun: boolean) =>
        `${dryRun ? "would move" : "moved"} ${from} to ${to}`,
      fixSet: (files: number, state: string, agents = false) =>
        `fix set, ${files} file${files === 1 ? "" : "s"}, ${state}${agents ? ", agents" : ""}`,
      fixSetUnreadable: "fix set (manifest unreadable)",
      itemDetail: (kind: string, what: string, from: string | undefined) =>
        `${kind} ${what}${from ? `, from ${from}` : ", original folder unknown (copy it back by hand)"}`,
      none: (dir: string) => `No backups in ${dir}.`,
      heading: (dir: string) => `Backups in ${dir} (newest first):`,
      total: (count: number, size: string) =>
        `${count} backup${count === 1 ? "" : "s"}, ${size}.`,
      noBackup: (id: string) =>
        `No backup "${id}". Run agentry backups list to see the ids.`,
      isFixSet: (id: string, name: string) =>
        `${id} is a fix set; restore it with agentry fix --undo ${name}.`,
      noOrigin: (id: string, path: string) =>
        `${id} has no recorded original folder (made by an older agentry). Copy ${path} back by hand.`,
      exists: (from: string) => `${from} already exists; not overwriting.`,
      wouldRestore: (name: string, from: string, to: string) =>
        `would restore ${name}: ${from} -> ${to}`,
      keptCurrent: (path: string) => `kept the current copy as ${path}`,
      restored: (name: string, to: string) => `restored ${name} to ${to}`,
      kindWithIds: "--kind goes with --older-than or --all, not with ids.",
      kindOneOf: (kinds: string) => `--kind must be one of ${kinds}.`,
      sayWhat: "Say what to delete: --older-than <days> or --all.",
      nothingToDelete: "Nothing to delete.",
      wouldDelete: (count: number, size: string) =>
        `Would delete ${count} backup${count === 1 ? "" : "s"} (${size}) for good:`,
      liveFixSets: (count: number) =>
        `${count} fix set${count === 1 ? "" : "s"} not undone yet: agentry fix --undo can no longer restore ${count === 1 ? "it" : "them"}.`,
      dryRun: "Dry run: nothing deleted.",
      needYes: "Nothing deleted; run again with --yes to apply.",
      deletePrompt: "\nDelete these? [y/N] ",
      cancelled: "Cancelled; nothing deleted.",
      deleted: (count: number) =>
        `deleted ${count} backup${count === 1 ? "" : "s"}`,
    },
  },
  // Sharing Claude user items with GitHub Copilot (copilot-share.ts). Sharing is global: it applies to all projects.
  copilot: {
    states: {
      shared: capital(shared),
      notShared: capital(notShared),
      other: "Something else is there",
      setup: "Added by setup",
      repoWins: "This repo's own wins",
    },
    kinds: { skill: "skill", agent: "agent", rule: "rule", mcp: "MCP server" },
    signedOut: "Not signed in to Copilot",
    whyNot: {
      projectOnly:
        "A project item: Copilot already loads this repo's own folder.",
      plugin: "A plugin item: plugin items are not shared.",
      libraryOnly: "In the library only: turn it on first.",
      setup: "Added by setup: remove it with setup.sh uninstall --only config.",
      other: "Something else is already there; agentry will not touch it.",
      repoWins:
        "This repo has its own item of that name; Copilot uses it here.",
    },
    forAllProjects: `${capital(shared)} with Copilot for ${allProjects}`,
    describeShare: (kind: string, name: string, path: string) =>
      `share the ${kind} ${name} with Copilot for ${allProjects}: ${path}`,
    describeUnshare: (kind: string, name: string, path: string) =>
      `stop sharing the ${kind} ${name} with Copilot: ${path}`,
    describeRecord: (file: string) => `record what agentry shared in ${file}`,
    sharedDone: (kind: string, name: string) =>
      `${capital(shared)} the ${kind} ${name} with Copilot for ${allProjects}. Undo with agentry fix --undo.`,
    unsharedDone: (kind: string, name: string) =>
      `The ${kind} ${name} is no longer ${shared} with Copilot. Undo with agentry fix --undo.`,
    alreadyShared: (kind: string, name: string) =>
      `The ${kind} ${name} is already ${shared} with Copilot; nothing to do.`,
    alreadyNotShared: (kind: string, name: string) =>
      `The ${kind} ${name} is ${notShared} with Copilot; nothing to do.`,
    noCopilot: (dir: string) =>
      `Copilot not found (${dir} does not exist); nothing written.`,
    badName: (name: string) => `"${name}" is not a valid name.`,
    noUserSkill: (name: string, dir: string) =>
      `No skill ${name} in ${dir} (or its link is broken).`,
    kindNotYet: (kind: string) =>
      `Sharing a ${kind} with Copilot is not available yet.`,
    taken: (path: string) =>
      `${path} already exists and agentry did not create it; not touching it.`,
    sharedElsewhere: (path: string, target: string) =>
      `${path} is agentry's link to ${target}; unshare it first.`,
    changed: (path: string) =>
      `${path} changed since agentry shared it; not touching it.`,
    setupOwned: (path: string) =>
      `${path} was added by setup; remove it with setup.sh uninstall --only config.`,
    insideClaude: (path: string) =>
      `${path} resolves into Claude's own folder; not touching it.`,
    outsideCopilot: (path: string) =>
      `${path} is outside Copilot's folder; not touching it.`,
    missingSource: (path: string) =>
      `${path} does not exist; nothing to share.`,
    repoWins: (kind: string, name: string) =>
      `This repo has its own ${kind} ${name}; Copilot uses that one in this repo.`,
    noUserAgent: (name: string, dir: string) => `No agent ${name} in ${dir}.`,
    noUserRule: (name: string, dir: string) => `No rule ${name} in ${dir}.`,
    // A plugin or project item is not user-level: Copilot loads the repo's own folder already.
    notUserSkill: (name: string) =>
      `The skill ${name} is not a user skill. Copilot already loads this repo's .claude/skills; plugin skills are not shared.`,
    notUserAgent: (name: string) =>
      `The agent ${name} is not a user agent. Copilot already loads this repo's .claude/agents; plugin agents are not shared.`,
    repoAgent: (name: string) =>
      `This repo has its own agent ${name}; not sharing a user agent of the same name.`,
    // MCP servers (copilot-mcp.ts). Values are never quoted: only names of servers, keys, headers and variables.
    mcp: {
      noUserServer: (name: string, file: string) =>
        `No MCP server ${name} in the user servers (mcpServers) of ${file}.`,
      notUserServer: (name: string) =>
        `The MCP server ${name} is not a user server. Copilot already loads this repo's .mcp.json; project and plugin servers are not shared.`,
      notObject: (name: string) =>
        `The MCP server ${name} is not an object; nothing to share.`,
      badType: (name: string, type: string) =>
        `The MCP server ${name} has type ${type}; Copilot takes stdio (local), http and sse.`,
      noCommand: (name: string) =>
        `The MCP server ${name} has no command; nothing to share.`,
      noUrl: (name: string) =>
        `The MCP server ${name} has no url; nothing to share.`,
      badField: (name: string, field: string) =>
        `The ${field} of the MCP server ${name} is not in a shape Copilot takes; not sharing it.`,
      badKey: (name: string, key: string) =>
        `The env key ${key} of the MCP server ${name} is not a variable name, so it cannot become \${${key}}; not sharing it.`,
      withDefault: (name: string, field: string) =>
        `The ${field} of the MCP server ${name} uses \${VAR:-default}, which Copilot is not known to expand; use a plain \${VAR} first.`,
      refNotExpanded: (name: string, field: string) =>
        `The ${field} of the MCP server ${name} uses \${VAR}, which Copilot is not known to expand there; not sharing it.`,
      secretInCommand: (name: string) =>
        `The command of the MCP server ${name} looks like it holds a secret; move it to env or an argument first.`,
      secretInUrl: (name: string, part: string) =>
        `The url of the MCP server ${name} holds a secret in its ${part}; Copilot does not expand \${VAR} in a url, so it would be written as is. Move it to a header first.`,
      urlUserinfo: "user info (user:password@)",
      urlQuery: (key: string) => `query value (${key})`,
      urlPath: "path",
      urlOther: "text",
      notRegular: (file: string) =>
        `${file} is not a regular file (a link?); not touching it.`,
      notJson: (file: string) =>
        `${file} is not strict JSON with an mcpServers object; not touching it.`,
      taken: (name: string, file: string) =>
        `The MCP server ${name} already exists in ${file} and agentry did not add it; not touching it.`,
      sharedDiffers: (name: string) =>
        `agentry already shared the MCP server ${name} with other settings; unshare it first.`,
      changed: (name: string, file: string) =>
        `The MCP server ${name} in ${file} changed since agentry shared it; not touching it.`,
      setupOwned: (name: string) =>
        `The MCP server ${name} was added by setup; remove it with setup.sh uninstall --only config.`,
      dropped: (keys: string) =>
        `Not copied (Copilot does not take them): ${keys}.`,
      exportTitle:
        "Copilot reads these variables from its own environment; export them before you start it:",
      exportVar: (variable: string, what: string) => `  ${variable}  (${what})`,
      noVars: "No variables to export: the entry holds no values.",
      guiNote:
        "VS Code started from the Dock or Finder does not read shell rc files (~/.zshrc, ~/.bashrc); set the variables where it sees them (launchctl setenv on macOS) or start it from a terminal.",
      whatEnv: (key: string) => `env ${key}`,
      whatHeader: (header: string) => `header ${header}`,
      whatArg: (index: number, masked: string) =>
        `argument ${index}: ${masked}`,
    },
    // The Copilot lines of `agentry status`.
    cli: {
      noItem: (name: string) =>
        `No skill, agent, rule or MCP server named ${name} among your Claude user items.`,
      ambiguous: (name: string, kinds: string) =>
        `${name} is more than one kind of item (${kinds}); add --kind <kind>.`,
      badKind: (kind: string) =>
        `--kind takes skill, agent, rule or mcp, not ${kind}.`,
      notFolder: (dir: string) => `Not a folder: ${dir}`,
      jsonNeedsYes: "--json needs --yes or --dry-run with this subcommand.",
      yesAndDryRun: "--yes and --dry-run cannot be used together",
      home: (dir: string, signedIn: boolean) =>
        `Copilot: ${dir} (${signedIn ? "signed in" : "not signed in"})`,
      sharedLine: (counts: {
        agents: number;
        mcp: number;
        rules: number;
        skills: number;
      }) =>
        `Shared with Copilot: ${counts.skills} skill${counts.skills === 1 ? "" : "s"}, ${counts.agents} agent${counts.agents === 1 ? "" : "s"}, ${counts.rules} rule${counts.rules === 1 ? "" : "s"}, ${counts.mcp} MCP server${counts.mcp === 1 ? "" : "s"}`,
      noItems: "No Claude user skills, agents, rules or MCP servers found.",
    },
    // Agents translated to Copilot format (copilot-agents.ts): noDescription, blockDescription, modelAlias, modelUnknown, modelProvider, badMaxTurns, toolsAllowlist, droppedField, droppedColor.
    noDescription:
      "The agent has no description in its frontmatter; Claude skips such a file and so does agentry.",
    blockDescription:
      "The description is a multi-line YAML block; write it on one line, then share again.",
    modelAlias: (model: string) =>
      `The model "${model}" is an alias with no safe Copilot ID. Set a full model ID or inherit in the Claude file, then share again.`,
    modelUnknown: (model: string) =>
      `The model "${model}" cannot be mapped to a Copilot model; agentry will not guess a provider. Set a full Claude model ID or inherit, then share again.`,
    modelProvider: (id: string) =>
      `The model is written as ${id}, which Copilot will infer from the provider prefix.`,
    badMaxTurns: (value: string) =>
      `maxTurns "${value}" is not a positive integer.`,
    toolsAllowlist:
      "Copilot may not support all tools; unsupported tools are left out.",
    droppedField: (key: string) =>
      `The field ${key} has no Copilot equivalent and is left out.`,
    droppedColor:
      "The field color is left out: Claude uses names, Copilot does not take it.",
  },
  // What OpenCode loads and what it gets from Claude (inventory/opencode.ts, opencode-mcp.ts, opencode-share.ts).
  opencode: {
    states: {
      native: "Loaded by OpenCode",
      shared: capital(shared),
      notShared: capital(notShared),
      other: "Something else is there",
    },
    kinds: { skill: "skill", agent: "agent", rule: "rule", mcp: "MCP server" },
    whyNot: {
      other: "Something is already there; agentry will not touch it.",
      unreadable: "The OpenCode config could not be read; not touching it.",
      loaded:
        "An instructions entry you wrote already loads this rule; agentry will not add a duplicate.",
      repoAgent:
        "A repo agent of the same name wins in this folder; agentry will not shadow it.",
      setupRule:
        "Added by setup; remove it with setup uninstall --only config.",
    },
    // Translating a Claude agent file into an OpenCode one (opencode-agents.ts): why-nots refuse the share, warnings
    // say what the OpenCode file does not carry.
    agents: {
      badName: (name: string) =>
        `The agent name "${name}" is not usable: it must not be empty or contain / or \\.`,
      noDescription:
        "The agent has no description in its frontmatter; Claude skips such a file and so does agentry.",
      blockDescription:
        "The description is a multi-line YAML block; write it on one line, then share again.",
      modelAlias: (model: string) =>
        `The model "${model}" is an alias with no safe OpenCode ID. Set a full model ID or inherit in the Claude file, then share again.`,
      modelUnknown: (model: string) =>
        `The model "${model}" cannot be mapped to an OpenCode model; agentry will not guess a provider. Set a full Claude model ID or inherit, then share again.`,
      modelProvider: (id: string) =>
        `The model is written as ${id}, which assumes the anthropic provider in OpenCode.`,
      badMaxTurns: (value: string) =>
        `maxTurns "${value}" is not a positive integer.`,
      toolSpecifier: (entry: string) =>
        `The tool "${entry}" has a specifier; Claude removes the whole tool, which an OpenCode rule cannot match. Use the plain tool name.`,
      disallowedUnmapped: (entry: string) =>
        `disallowedTools lists "${entry}", which has no OpenCode action; dropping it would grant access.`,
      toolUnmapped: (entry: string) =>
        `The tool "${entry}" has no OpenCode equivalent and is left out.`,
      toolQuestion:
        "AskUserQuestion is never given to a Claude subagent; it is ignored.",
      toolEdit:
        "OpenCode has one edit action for edit, write and patch, so listing only some of them still allows all of them.",
      toolMcp: (entry: string) =>
        `The MCP tool "${entry}" works only when the server is in OpenCode under the same name.`,
      toolSubagentList: (entry: string) =>
        `"${entry}": Claude ignores the agent list in a subagent; the whole subagent action is used.`,
      toolsAllowlist:
        "OpenCode has no allowlist: tools not listed are denied, but MCP tools, question, generate_image and execute stay available.",
      droppedField: (key: string) =>
        `The field ${key} has no OpenCode equivalent and is left out.`,
      droppedColor:
        "The field color is left out: Claude uses names, OpenCode wants a hex value.",
    },
    badName: (name: string) => `"${name}" is not a valid name.`,
    // The terminal UI: preview titles, the done lines, and the note that the service caches its config.
    preview: {
      share: (kind: string, name: string) =>
        `Share the ${kind} ${name} with OpenCode for ${allProjects}`,
      unshare: (kind: string, name: string) =>
        `Stop sharing the ${kind} ${name} with OpenCode`,
    },
    describeShare: (kind: string, name: string, path: string) =>
      `share the ${kind} ${name} with OpenCode for ${allProjects}: ${path}`,
    describeUnshare: (kind: string, name: string, path: string) =>
      `stop sharing the ${kind} ${name} with OpenCode: ${path}`,
    describeRecord: (file: string) => `record what agentry shared in ${file}`,
    sharedDone: (kind: string, name: string) =>
      `${capital(shared)} the ${kind} ${name} with OpenCode for ${allProjects}. Undo with agentry fix --undo.`,
    unsharedDone: (kind: string, name: string) =>
      `The ${kind} ${name} is no longer ${shared} with OpenCode. Undo with agentry fix --undo.`,
    alreadyShared: (kind: string, name: string) =>
      `The ${kind} ${name} is already ${shared} with OpenCode; nothing to do.`,
    alreadyNotShared: (kind: string, name: string) =>
      `The ${kind} ${name} is ${notShared} with OpenCode; nothing to do.`,
    restartNote:
      "Restart the OpenCode service (opencode service restart) so it reads the new config.",
    // MCP servers (opencode-mcp.ts). Values are never quoted: only names of servers, keys, headers and variables.
    mcp: {
      noUserServer: (name: string, file: string) =>
        `No MCP server ${name} in the user servers (mcpServers) of ${file}.`,
      repoServer: (name: string) =>
        `This repo's OpenCode config already defines the MCP server ${name}; it would hide the user entry here.`,
      notObject: (name: string) =>
        `The MCP server ${name} is not an object; nothing to share.`,
      badType: (name: string, type: string) =>
        `The MCP server ${name} has type ${type}; OpenCode takes stdio (local), http, streamable-http and sse.`,
      noCommand: (name: string) =>
        `The MCP server ${name} has no command; nothing to share.`,
      noUrl: (name: string) =>
        `The MCP server ${name} has no url; nothing to share.`,
      badField: (name: string, field: string) =>
        `The ${field} of the MCP server ${name} is not in a shape OpenCode takes; not sharing it.`,
      badKey: (name: string, key: string) =>
        `The env key ${key} of the MCP server ${name} is not a variable name, so it cannot become {env:${key}}; not sharing it.`,
      withDefault: (name: string, field: string) =>
        `The ${field} of the MCP server ${name} uses \${VAR:-default}, which OpenCode does not expand; use a plain \${VAR} first.`,
      refNotExpanded: (name: string, field: string) =>
        `The ${field} of the MCP server ${name} uses \${VAR}, which OpenCode does not expand there; not sharing it.`,
      secretInCommand: (name: string) =>
        `The command of the MCP server ${name} looks like it holds a secret; move it to env or an argument first.`,
      secretInUrl: (name: string) =>
        `The url of the MCP server ${name} holds a secret; OpenCode does not expand a reference there, so it would be written as is. Move it to a header first.`,
      notRegular: (file: string) =>
        `${file} is not a regular file (a link?); not touching it.`,
      notJson: (file: string) =>
        `${file} is not JSONC with an object at the root; not touching it.`,
      taken: (name: string, file: string) =>
        `The MCP server ${name} already exists in ${file} and agentry did not add it; not touching it.`,
      sharedDiffers: (name: string) =>
        `agentry already shared the MCP server ${name} with other settings; unshare it first.`,
      changed: (name: string, file: string) =>
        `The MCP server ${name} in ${file} changed since agentry shared it; not touching it.`,
      setupOwned: (name: string) =>
        `The MCP server ${name} was added by setup; remove it with setup.sh uninstall --only config.`,
      dropped: (keys: string) =>
        `Not copied (OpenCode does not take them): ${keys}.`,
      exportTitle:
        "OpenCode reads these variables from its own environment; set them before it starts:",
      exportVar: (variable: string, what: string) => `  ${variable}  (${what})`,
      noVars: "No variables to set: the entry holds no values.",
      serviceNote:
        "Set them with `opencode service set env NAME=value`, or export them in the service environment.",
      whatEnv: (key: string) => `env ${key}`,
      whatHeader: (header: string) => `header ${header}`,
      whatArg: (index: number, masked: string) =>
        `argument ${index}: ${masked}`,
    },
    // Rules (opencode-share.ts): one literal entry in the instructions of the OpenCode config.
    rule: {
      noUserRule: (name: string, dir: string) => `No rule ${name} in ${dir}.`,
      badInstructions: (file: string) =>
        `The instructions in ${file} are not a list; not touching it.`,
      taken: (name: string, file: string) =>
        `The instructions in ${file} already list the rule ${name} and agentry did not add it; not touching it.`,
      loaded: (name: string, pattern: string, file: string) =>
        `The instructions in ${file} already load the rule ${name} through "${pattern}"; sharing it would load it twice.`,
      setupOwned: (name: string) =>
        `The rule ${name} was added by setup; remove it with setup.sh uninstall --only config.`,
    },
    // Agents (opencode-share.ts): a generated file <oc>/agents/<name>.md that agentry owns by its sha256.
    agent: {
      noUserAgent: (name: string, dir: string) => `No agent ${name} in ${dir}.`,
      repoAgent: (name: string) =>
        `This repo's .opencode/agents already has an agent ${name}; it would hide the user agent here.`,
      taken: (file: string) =>
        `${file} already exists and agentry did not write it; not touching it.`,
      changed: (name: string, file: string) =>
        `The agent ${name} in ${file} changed since agentry shared it; not touching it.`,
      setupOwned: (name: string) =>
        `The agent ${name} was added by setup; remove it with setup.sh uninstall --only config.`,
    },
    cli: {
      noOpenCode: (dir: string) =>
        `OpenCode not found (${dir} does not exist); nothing read or written.`,
      badKind: (kind: string) =>
        `--kind takes skill, agent, rule or mcp, not ${kind}.`,
      noItem: (name: string) =>
        `No skill, agent, rule or MCP server named ${name} among your Claude user items.`,
      ambiguous: (name: string, kinds: string) =>
        `${name} is more than one kind of item (${kinds}); add --kind <kind>.`,
      nativeSkill: (name: string) =>
        `The skill ${name} is loaded by OpenCode already (it reads ~/.claude/skills); nothing to share or unshare.`,
      jsonNeedsYes: "--json needs --yes or --dry-run with this subcommand.",
      yesAndDryRun: "--yes and --dry-run cannot be used together",
      home: (dir: string, config: string, shape: string) =>
        `OpenCode: ${dir} (config ${config}, MCP shape ${shape})`,
      noConfig: "none",
      repo: (dir: string) => `Repo: ${dir}`,
      instructions: (count: number) => `Instructions (${count}):`,
      instruction: (scope: string, source: string, file: string) =>
        `  ${scope} ${source} ${file}`,
      noInstructions: "No instruction files or entries found.",
      mcp: (count: number) => `MCP servers in OpenCode (${count}):`,
      mcpServer: (name: string, transport: string, disabled: boolean) =>
        `  ${name} ${transport}${disabled ? " disabled" : ""}`,
      noMcp: "No MCP servers in OpenCode.",
      items: "Claude user items:",
      item: (kind: string, name: string, state: string, why?: string) =>
        `  ${kind} ${name} ${state}${why ? ` (${why})` : ""}`,
      noItems: "No Claude user skills, agents, rules or MCP servers found.",
    },
  },
  // Making Copilot and OpenCode match Claude's user items (agents-reconcile.ts): one line per step or note.
  // The per-agent lines of `agentry status`.
  agentStatus: {
    inSync: (agent: string) => `${agent}: in sync`,
    differ: (agent: string, count: number) =>
      `${agent}: ${count} item${count === 1 ? "" : "s"} differ (agentry sync)`,
    left: (count: number) =>
      `, ${count} left alone (agentry sync --dry-run says why)`,
  },
  // Skill links for the coding agents turned on with `agentry harness on` (harness-skills.ts).
  // The section with Claude's instructions in an agent's own file (harness-instructions.ts).
  instructions: {
    describe: (adding: boolean, agent: string, file: string) =>
      adding
        ? `write your Claude instructions as a marked section in ${file} (${agent})`
        : `take the section with your Claude instructions out of ${file} (${agent})`,
    onlyFor: (globs: string) => `Only for files matching ${globs}:`,
    already: (agent: string) => `${agent} already has your instructions.`,
    alreadyNot: (agent: string) =>
      `${agent} has no section with your instructions; nothing to do.`,
    nothing: "There is no CLAUDE.md or rule for all projects to share.",
    hasMarkers:
      "Your Claude instructions contain agentry's own section markers; remove those first.",
    edited:
      "The section agentry wrote was edited there; agentry leaves it alone.",
    broken: (file: string) =>
      `A section marker in ${file} is missing or doubled; fix or remove the agentry:start and agentry:end lines by hand.`,
  },
  // Claude's MCP servers in an agent's own file (harness-mcp.ts).
  harnessMcp: {
    refusals: {
      notObject: (_agent: string, name: string) =>
        `The MCP server ${name} is not an object; nothing to share.`,
      badType: (agent: string, name: string, type: string) =>
        `The MCP server ${name} has type ${type}, which agentry cannot share with ${agent}.`,
      noCommand: (_agent: string, name: string) =>
        `The MCP server ${name} has no command; nothing to share.`,
      noUrl: (_agent: string, name: string) =>
        `The MCP server ${name} has no url; nothing to share.`,
      badField: (agent: string, name: string, field: string) =>
        `The ${field} of the MCP server ${name} is not in a shape ${agent} takes.`,
      badKey: (_agent: string, name: string, key: string) =>
        `The env key ${key} of the MCP server ${name} is not a variable name.`,
      withDefault: (agent: string, name: string, field: string) =>
        `The ${field} of the MCP server ${name} uses \${VAR:-default}, which ${agent} does not expand; use a plain \${VAR} first.`,
      refNotExpanded: (agent: string, name: string, field: string) =>
        `The ${field} of the MCP server ${name} uses \${VAR}, which agentry cannot carry over to ${agent}.`,
      secretInCommand: (_agent: string, name: string) =>
        `The command of the MCP server ${name} looks like it holds a secret; move it to env first.`,
      secretInUrl: (_agent: string, name: string) =>
        `The url of the MCP server ${name} holds a secret and would be written as is; move it to a header first.`,
    },
    badName: (name: string, agent: string) =>
      `The name of the MCP server ${name} has characters ${agent} may not take; use letters, digits, - and _.`,
    noSse: (name: string, agent: string) =>
      `The MCP server ${name} uses SSE, which ${agent} does not connect to.`,
    noVariables: (name: string, agent: string, variables: string) =>
      `${name} needs ${variables}, and ${agent} has no documented way to read a variable, so the value would be saved as plain text. Add this one there by hand.`,
    codex: {
      argument: (name: string) =>
        `An argument of the MCP server ${name} needs a variable, which Codex does not expand; pass it through env first.`,
      renamed: (name: string, key: string) =>
        `The MCP server ${name} fills env ${key} from a variable with another name; Codex only passes one on under its own name.`,
      header: (name: string, header: string) =>
        `The header ${header} of the MCP server ${name} mixes text and a variable; Codex takes a whole variable, or "Bearer" and one.`,
    },
    setVariables: (agent: string, variables: string) =>
      `${agent} reads these from its own environment, so set them before it starts: ${variables}`,
    dropped: (agent: string, keys: string) =>
      `Not copied to ${agent}: ${keys}.`,
    describe: (adding: boolean, name: string, agent: string, file: string) =>
      adding
        ? `add the MCP server ${name} to ${file} (${agent})`
        : `remove the MCP server ${name} from ${file} (${agent})`,
    already: (name: string, agent: string) =>
      `${agent} already has the MCP server ${name}.`,
    alreadyNot: (name: string, agent: string) =>
      `${agent} does not have the MCP server ${name}; nothing to do.`,
    other: "Another MCP server with this name is already there.",
    changed: (name: string, file: string) =>
      `The MCP server ${name} in ${file} changed since agentry added it; not touching it.`,
    notRegular: (file: string) =>
      `${file} is not a regular file (a link?); not touching it.`,
    unreadable: (file: string) => `${file} could not be read; not touching it.`,
    cannotEdit: (name: string, file: string) =>
      `${file} is written in a way that agentry cannot change for ${name} without touching the rest; change it by hand.`,
  },
  skillLinks: {
    describe: (adding: boolean, name: string, agent: string, path: string) =>
      adding
        ? `link the skill ${name} for ${agent}: ${path}`
        : `remove the link to the skill ${name} for ${agent}: ${path}`,
    already: (name: string, agent: string) =>
      `The skill ${name} is already there for ${agent}; nothing to do.`,
    alreadyNot: (name: string, agent: string) =>
      `The skill ${name} is not linked for ${agent}; nothing to do.`,
  },
  reconcile: {
    agents: { copilot: "Copilot", opencode: "OpenCode" },
    verbs: {
      link: "link",
      unlink: "unlink",
      write: "write",
      add: "add",
      remove: "remove",
      refresh: "refresh",
    },
    kinds: {
      skill: "skill",
      agent: "agent",
      rule: "rule",
      mcp: "MCP server",
      instructions: "instructions",
    },
    step: (agent: string, verb: string, kind: string, name: string) =>
      `${agent}: ${verb} ${kind} ${name}`,
    left: (agent: string, item: string, why: string) =>
      `${agent}: left ${item} alone: ${why}`,
    skipped: (agent: string, item: string, why: string) =>
      `${agent}: skipped ${item}: ${why}`,
    failed: (agent: string, item: string) => `${agent}: ${item} failed`,
    stillOn: (item: string) =>
      `Off in Claude, but this entry was written or changed outside agentry, so it still loads there. Remove it (backed up): agentry sync --replace ${item}`,
    noSuchLeft: (item: string) =>
      `${item} is not something sync leaves alone. agentry sync --dry-run lists what is.`,
    kept: (agent: string, item: string) =>
      `${agent}: ${item} stays as it is, and sync no longer mentions it. To take Claude's instead: agentry sync --replace ${item}`,
    replacing: (agent: string, item: string, claude: boolean) =>
      claude
        ? `${agent}: replace ${item} with Claude's; what is there now is backed up`
        : `${agent}: remove ${item} (Claude no longer has it); it is backed up`,
    replaced: (agent: string, item: string) =>
      `${agent}: ${item} now matches Claude. The old one is in agentry backups list.`,
    refusedUnknown: "the share engine would not do it.",
    rerun: "Re-run with --yes to apply.",
    confirm: (count: number) =>
      `\nApply ${count} agent step${count === 1 ? "" : "s"}? [y/N] `,
    declined: "Nothing written.",
  },
  // agentry sync: make Copilot and OpenCode match Claude's user items (agents-reconcile.ts; drift texts: share-drift.ts).
  sync: {
    // The command line (sync-command.ts); the step, note and confirm lines are `reconcile`.
    cli: {
      jsonNeedsYes: "--json needs --yes or --dry-run with this command.",
      yesAndDryRun: "--yes and --dry-run cannot be used together",
      quietAndJson: "--quiet and --json cannot be used together",
      nothing: "Nothing to sync.",
      alone:
        "--keep works on its own, and --replace takes only --dry-run or --yes",
      decide:
        "Left alone on purpose? agentry sync --keep <item>. Want Claude's version? agentry sync --replace <item>.",
      quietDone: (count: number, notes: number) =>
        `agentry sync: ${count} item${count === 1 ? "" : "s"} synced${notes > 0 ? `, ${notes} left alone` : ""}.`,
      done: (count: number) => `Synced ${count} item${count === 1 ? "" : "s"}.`,
    },
    // Why a share is left alone (changed) or why sync cannot act on it (gone, outdated).
    drift: {
      missing:
        "agentry's copy is no longer there; nothing to refresh. Share it again to bring it back.",
      changed:
        "Changed outside agentry since it was shared; agentry leaves it alone.",
      unreadable: (file: string) =>
        `${file} could not be read safely; agentry leaves this share alone.`,
      claudeUnreadable: (file: string) =>
        `${file} could not be read, so agentry cannot tell whether this share is current; nothing changed.`,
      goneChanged:
        "The Claude original is gone, but the copy was changed outside agentry; agentry will not remove it. Remove it by hand if you want it gone.",
      entryMoved: (old: string, entry: string, file: string) =>
        `The instructions entry ${old} is not the rule's path ${entry} any more, and agentry sync cannot remove it. Remove ${old} from instructions in ${file} by hand, then run agentry sync.`,
    },
  },
};
