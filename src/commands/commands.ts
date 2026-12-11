import { creationCommandDefinitions } from "./creationCommandDefinitions";
import { commandLineCommandDefinitions } from "./commandLineCommandDefinitions";
import { pickCommandDefinitions } from "./pickCommandDefinitions";
import { selectionCommandDefinitions } from "./selectionCommandDefinitions";
import { viewModeCommandDefinitions } from "./viewModeCommandDefinitions";
import { duplicateAsSnapshotCommandDefinitions } from "./duplicateAsSnapshot";
import type { Command, CommandContext, CommandId } from "./commandTypes";
import { sourceEditSession } from "../editor/sourceEditSession";
import { useCadUiStore } from "../state/cadUiStore";
export type { BezierHandleRole, Command, CommandContext, CommandId } from "./commandTypes";

// The shared registry contains host-neutral executable commands. VS Code owns
// user-facing Palette entries and keybindings.
export const commands = {
  ...viewModeCommandDefinitions,
  ...selectionCommandDefinitions,
  ...pickCommandDefinitions,
  ...creationCommandDefinitions,
  ...commandLineCommandDefinitions,
  ...duplicateAsSnapshotCommandDefinitions
} as Record<CommandId, Command>;

export const dispatchCommand = (commandId: CommandId, context?: CommandContext) => {
  const command = commands[commandId];
  if (!command) return false;
  if (command.flushPolicy !== "editor-owned" &&
    context?.commitMode !== "preview" && sourceEditSession.flush("command") === "blocked-composition") {
    useCadUiStore.getState().setCommandErrorMessage(
      "日本語入力の確定中はコマンドを実行できません。入力を確定してから再操作してください。"
    );
    return false;
  }
  return command.run(context);
};
