import type {
  EnvironmentId,
  OrchestrationProjectShell,
  OrchestrationV2ThreadProjection,
  ProviderInstanceId,
  ThreadId,
} from "@t3tools/contracts";
import { backgroundWorkHoldsCompletion } from "@t3tools/shared/orchestrationV2PendingBackgroundWork";

import type { EnvironmentThreadShell } from "./models.ts";

export type SessionStatus = "approval" | "input" | "working" | "error";

export type SessionThreadDetail = Pick<
  OrchestrationV2ThreadProjection,
  | "thread"
  | "attempts"
  | "providerThreads"
  | "providerTurns"
  | "contextTransfers"
  | "visibleTurnItems"
>;

export interface SessionListEnvironment {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly projects: ReadonlyArray<Pick<OrchestrationProjectShell, "id" | "title">>;
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  /** Thread detail for listed threads, keyed by thread id; absent while it loads. */
  readonly details: ReadonlyMap<ThreadId, SessionThreadDetail>;
}

export interface SessionRow {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly projectTitle: string | null;
  readonly title: string;
  readonly worktreePath: string | null;
  readonly providerInstanceId: ProviderInstanceId;
  readonly model: string;
  readonly status: SessionStatus;
  readonly lastActivityAt: string;
}

export interface SessionGroup {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly rows: ReadonlyArray<SessionRow>;
}

const WORKING_RUNTIME_STATUSES = new Set(["preparing", "queued", "starting", "running", "waiting"]);

/** The status a thread is listed with, or null when the sessions view leaves it out. */
function sessionStatusOf(thread: EnvironmentThreadShell): SessionStatus | null {
  if (thread.archivedAt !== null) return null;
  if (thread.hasPendingApprovals || thread.pendingSubagentRequest === "approval") {
    return "approval";
  }
  if (thread.hasPendingUserInput || thread.pendingSubagentRequest === "user_input") {
    return "input";
  }
  const runtimeStatus = thread.runtime?.status;
  if (runtimeStatus === undefined) return null;
  if (WORKING_RUNTIME_STATUSES.has(runtimeStatus)) return "working";
  if (runtimeStatus === "idle" && backgroundWorkHoldsCompletion(thread.pendingBackgroundTasks)) {
    return "working";
  }
  if (runtimeStatus === "failed") return "error";
  return null;
}

export function deriveSessionGroups(
  environments: ReadonlyArray<SessionListEnvironment>,
): ReadonlyArray<SessionGroup> {
  const groups: SessionGroup[] = [];
  for (const environment of environments) {
    const projectTitles = new Map(
      environment.projects.map((project) => [project.id, project.title] as const),
    );
    const rows: SessionRow[] = [];
    for (const thread of environment.threads) {
      const status = sessionStatusOf(thread);
      if (status === null) continue;
      rows.push({
        environmentId: environment.environmentId,
        threadId: thread.id,
        projectTitle: projectTitles.get(thread.projectId) ?? null,
        title: thread.title,
        worktreePath: thread.worktreePath,
        providerInstanceId: thread.providerInstanceId,
        model: thread.modelSelection.model,
        status,
        lastActivityAt: thread.updatedAt,
      });
    }
    if (rows.length === 0) continue;
    rows.sort((left, right) => right.lastActivityAt.localeCompare(left.lastActivityAt));
    groups.push({ environmentId: environment.environmentId, label: environment.label, rows });
  }
  return groups;
}
