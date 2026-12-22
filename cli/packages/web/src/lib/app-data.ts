// What every screen reads: the folder agentry ui runs in (`info`) and everything about it (`load`). Writes refetch `load`.

import { projectName, withProject } from "@agentry/core/messages";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { orpc } from "./orpc.js";

export const useAppData = () => {
  const info = useQuery(orpc.info.queryOptions());
  const dir = info.data?.dir ?? "";
  const load = useQuery({
    ...orpc.load.queryOptions({ input: { dir } }),
    enabled: dir !== "",
  });
  return {
    dir,
    version: info.data?.version,
    data: load.data,
    error: info.error ? info.error : load.error,
    loading: info.data === undefined || load.data === undefined,
  };
};

export const useReload = () => {
  const client = useQueryClient();
  return () => client.invalidateQueries({ queryKey: orpc.load.key() });
};

// The project's name, and `named` to say it in a text that has the words "this project".
export const useProject = () => {
  // Read from the cache, not subscribed: every badge uses this, and a query observer in each would refetch on mount. What
  // shows it renders again anyway once `info` answers, through useAppData.
  const dir =
    useQueryClient().getQueryData(orpc.info.queryOptions().queryKey)?.dir ?? "";
  const name = projectName(dir);
  return { dir, name, named: (text: string) => withProject(text, name) };
};
