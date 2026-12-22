// "Open in editor" for a details panel (key e). The server opens the file on this machine, and only one it lists.

import { messages } from "@agentry/core/messages";
import { toast } from "sonner";
import { useAppData } from "../lib/app-data.js";
import { client } from "../lib/orpc.js";
import { ActionButton } from "./action-button.js";

const t = messages().web.common;

export const useOpenFile = () => {
  const { dir } = useAppData();
  return (file: string | undefined) => {
    if (!file) {
      return;
    }
    client.openFile({ dir, file }).then(
      ({ ok, text }) => (ok ? toast.success(text) : toast.error(text)),
      (error: Error) => toast.error(error.message)
    );
  };
};

export const OpenInEditor = ({ file }: { file: string | undefined }) => {
  const openFile = useOpenFile();
  return file ? (
    <ActionButton keyHint="e" onClick={() => openFile(file)}>
      {t.openInEditor}
    </ActionButton>
  ) : null;
};
