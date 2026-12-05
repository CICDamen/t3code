import { useAtomValue } from "@effect/atom-react";
import {
  dedupeProviderSkillsByName,
  getProviderSlashCommandsForSlashMenu,
  isProviderSkillUserInvocable,
  resolveProviderSkillsForCwd,
  resolveProviderSlashCommandsForCwd,
} from "@t3tools/client-runtime/providerSkills";
import { resolveProviderInstanceDisplayName } from "@t3tools/client-runtime/state/provider-instance-display";
import type { ProviderInstanceId, ServerProvider } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { useState } from "react";

import type { SidebarProjectGroupMember } from "../../sidebarProjectGrouping";
import { serverEnvironment } from "../../state/server";
import { useProviderWorkspaceSnapshotRefresh } from "../chat/useProviderWorkspaceSnapshotRefresh";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { SettingsRow, SettingsSection } from "./settingsLayout";

type CommandsMember = Pick<
  SidebarProjectGroupMember,
  "physicalProjectKey" | "environmentId" | "environmentLabel" | "workspaceRoot" | "isScratch"
>;

interface CommandRow {
  readonly key: string;
  readonly label: string;
  readonly description: string | undefined;
  readonly hint: string | undefined;
}

const NO_PROVIDERS: ReadonlyArray<ServerProvider> = [];

/** The slash commands and skills each checkout's provider instances offer, as the composer's slash menu lists them. */
export function ProjectCommandsSettings({ members }: { members: ReadonlyArray<CommandsMember> }) {
  const checkouts = members.filter((member) => !member.isScratch);
  return checkouts.map((member) => (
    <CheckoutCommands
      key={member.physicalProjectKey}
      member={member}
      showCheckout={checkouts.length > 1}
    />
  ));
}

function commandRows(provider: ServerProvider, cwd: string): ReadonlyArray<CommandRow> {
  const skills = dedupeProviderSkillsByName(
    resolveProviderSkillsForCwd(provider, cwd).filter(isProviderSkillUserInvocable),
  );
  const commands = getProviderSlashCommandsForSlashMenu(
    resolveProviderSlashCommandsForCwd(provider, cwd),
    skills,
  );
  return [
    ...commands.map((command) => ({
      key: `command:${command.name}`,
      label: `/${command.name}`,
      description: command.description,
      hint: command.input?.hint,
    })),
    ...skills.map((skill) => ({
      key: `skill:${skill.name}`,
      label: `/skill:${skill.name}`,
      description: skill.shortDescription ?? skill.description,
      hint: undefined,
    })),
  ];
}

function CheckoutCommands({
  member,
  showCheckout,
}: {
  member: CommandsMember;
  showCheckout: boolean;
}) {
  const gt = useGT();
  const providers = (
    useAtomValue(serverEnvironment.providersValueAtom(member.environmentId)) ?? NO_PROVIDERS
  ).filter((provider) => provider.enabled);
  const [pickedId, setPickedId] = useState<ProviderInstanceId | null>(null);
  const selected =
    providers.find((provider) => provider.instanceId === pickedId) ?? providers[0] ?? null;
  const { scanning } = useProviderWorkspaceSnapshotRefresh({
    environmentId: member.environmentId,
    gitCwd: member.workspaceRoot,
    instanceId: selected?.instanceId,
  });
  if (selected === null) return null;
  const rows = commandRows(selected, member.workspaceRoot);

  return (
    <SettingsSection
      id="project-commands"
      title={gt`Commands`}
      headerAction={
        <Select
          value={selected.instanceId}
          onValueChange={(value) => setPickedId(value as ProviderInstanceId)}
        >
          <SelectTrigger size="sm" aria-label={gt`Provider instance`}>
            <SelectValue>{resolveProviderInstanceDisplayName(selected)}</SelectValue>
          </SelectTrigger>
          <SelectPopup>
            {providers.map((provider) => (
              <SelectItem key={provider.instanceId} value={provider.instanceId}>
                {resolveProviderInstanceDisplayName(provider)}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      }
    >
      {showCheckout ? (
        <p className="truncate px-3 py-2.5 text-xs text-muted-foreground sm:px-4">
          {member.environmentLabel ?? gt`Environment`} · {member.workspaceRoot}
        </p>
      ) : null}
      {scanning ? (
        <p role="status" className="px-3 py-2.5 text-xs text-muted-foreground sm:px-4">
          <T>Loading commands…</T>
        </p>
      ) : rows.length === 0 ? (
        <p className="px-3 py-2.5 text-xs text-muted-foreground sm:px-4">
          <T>No commands</T>
        </p>
      ) : (
        rows.map((row) => (
          <SettingsRow
            key={row.key}
            title={
              <span className="flex min-w-0 items-baseline gap-2">
                <code className="truncate font-mono">{row.label}</code>
                {row.hint ? (
                  <code className="truncate font-mono text-xs text-muted-foreground">
                    {row.hint}
                  </code>
                ) : null}
              </span>
            }
            description={row.description}
          />
        ))
      )}
    </SettingsSection>
  );
}
