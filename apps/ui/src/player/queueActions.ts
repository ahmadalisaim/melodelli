import type { Track } from "@melodelli/core";
import { createContext, useContext } from "react";
import type { Notify } from "./usePlayer";

export type QueueActions = {
  playNext: (track: Track) => void;
  addToQueue: (track: Track) => void;
  notify: Notify;
};

/** Lets any song's menu anywhere in the tree queue tracks or show a toast without prop drilling. */
export const QueueActionsContext = createContext<QueueActions | null>(null);

export const useQueueActions = () => useContext(QueueActionsContext);
