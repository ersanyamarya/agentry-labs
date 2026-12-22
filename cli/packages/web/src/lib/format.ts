// Small display helpers shared by screens.

export const formatBytes = (bytes: number) => {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  return bytes < 1024 * 1024
    ? `${(bytes / 1024).toFixed(1)} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
};

export const formatAge = (days: number) => {
  if (days < 1) {
    return "today";
  }
  return days === 1 ? "1 day" : `${Math.floor(days)} days`;
};

// Until `load` answers a screen would read "0 rows" or "no problems"; say it is loading instead.
export const whileLoading = (loading: boolean, text: string) =>
  loading ? "Loading..." : text;

// Heaviest first, unknown weights last; equal weights keep the order they came in.
export const heaviest = <T>(
  rows: T[],
  weight: (row: T) => number | null | undefined
): T[] => [...rows].sort((a, b) => (weight(b) ?? -1) - (weight(a) ?? -1));

export const maxWeight = <T>(
  rows: T[],
  weight: (row: T) => number | null | undefined
): number => rows.reduce((max, row) => Math.max(max, weight(row) ?? 0), 0);

// Loaded rows on top: what weighs on a session now comes before what could.
export const loadedFirst = <T>(rows: T[], loaded: (row: T) => boolean): T[] => [
  ...rows.filter(loaded),
  ...rows.filter((row) => !loaded(row)),
];
