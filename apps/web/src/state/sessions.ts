import { RegistryContext, useAtomValue } from "@effect/atom-react";
import {
  countRunningSessions,
  deriveSessionGroups,
  sessionStatusOf,
  type SessionGroup,
  type SessionRow,
  type SessionThreadDetail,
} from "@t3tools/client-runtime/state/session-list";
import { arrayElementsEqual } from "@t3tools/client-runtime/state/entities";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  AuthOrchestrationOperateScope,
  type EnvironmentId,
  type ThreadId,
} from "@t3tools/contracts";
import * as Option from "effect/Option";
import { AsyncResult, Atom } from "effect/reactivity";
import { useContext } from "react";

import { environmentPresentations, environmentSummaries } from "./presentation";
import { environmentProjects } from "./projects";
import { serverEnvironment } from "./server";
import { environmentSession, sessionHasScope } from "./session";
import { environmentShell } from "./shell";
import { environmentThreadShells, environmentThreadStateAtom } from "./threads";

const listedThreadsAtom = Atom.make((get) => {
  const listed = get(environmentThreadShells.threadShellsAtom).filter(
    (thread) => sessionStatusOf(thread) !== null,
  );
  const previous = Option.getOrUndefined(get.self<ReadonlyArray<EnvironmentThreadShell>>());
  return previous !== undefined && arrayElementsEqual(previous, listed) ? previous : listed;
}).pipe(Atom.withLabel("web-session-list-threads"));

const isReachable = (get: Atom.AtomContext, environmentId: EnvironmentId) =>
  get(environmentPresentations.connectionPhaseAtom(environmentId)) === "connected" &&
  get(environmentShell.statusAtom(environmentId)) === "live";

const runningSessionCountAtom = Atom.make((get) => {
  const threads = get(listedThreadsAtom);
  return countRunningSessions(
    get(environmentSummaries.identitiesAtom).map(({ environmentId }) => ({
      reachable: isReachable(get, environmentId),
      threads: threads.filter((thread) => thread.environmentId === environmentId),
    })),
  );
}).pipe(Atom.withLabel("web-running-session-count"));

// Detail atoms are shared: on desktop the running-thread keep-alive already holds working rows'
// streams, so only approval, input and error rows (every row on web) add a subscription, and
// only while this view is mounted.
const sessionGroupsAtom = Atom.make((get) => {
  const threads = get(listedThreadsAtom);
  const projects = get(environmentProjects.projectsAtom);
  return deriveSessionGroups(
    get(environmentSummaries.identitiesAtom).map(({ environmentId, label }) => {
      const environmentThreads = threads.filter((thread) => thread.environmentId === environmentId);
      const details = new Map<ThreadId, SessionThreadDetail>();
      for (const thread of environmentThreads) {
        const state = get(environmentThreadStateAtom(environmentId, thread.id));
        if (!AsyncResult.isSuccess(state)) continue;
        const detail = Option.getOrUndefined(state.value.data);
        if (detail !== undefined) details.set(thread.id, detail);
      }
      return {
        environmentId,
        label,
        reachable: isReachable(get, environmentId),
        projects: projects.filter((project) => project.environmentId === environmentId),
        threads: environmentThreads,
        details,
        canStop: sessionHasScope(
          get(environmentSession.sessionStateAtom(environmentId)),
          AuthOrchestrationOperateScope,
        ),
      };
    }),
    Option.getOrUndefined(get.self<ReadonlyArray<SessionGroup>>()),
  );
}).pipe(Atom.withLabel("web-session-groups"));

export function useRunningSessionCount() {
  return useAtomValue(runningSessionCountAtom);
}

export function useSessionGroups() {
  return useAtomValue(sessionGroupsAtom);
}

const worktreeSizeAtom = (row: Pick<SessionRow, "environmentId" | "threadId">) =>
  serverEnvironment.threadWorktreeSizes({
    environmentId: row.environmentId,
    input: { threadIds: [row.threadId] },
  });

/** A worktree row's bytes on disk, `null` when they could not be measured. */
export function useSessionDiskSize(row: SessionRow): number | null | "loading" {
  const result = useAtomValue(worktreeSizeAtom(row));
  const sizes = Option.getOrUndefined(AsyncResult.value(result));
  if (sizes !== undefined) return sizes[0]?.bytes ?? null;
  return AsyncResult.isFailure(result) ? null : "loading";
}

export function useRefreshSessionDiskSizes() {
  const registry = useContext(RegistryContext);
  const groups = useSessionGroups();
  return () => {
    for (const row of groups.flatMap((group) => group.rows)) {
      if (row.worktreePath !== null) registry.refresh(worktreeSizeAtom(row));
    }
  };
}
