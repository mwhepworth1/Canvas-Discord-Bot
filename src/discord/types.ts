import type {
  ChatInputCommandInteraction,
  RESTPostAPIChatInputApplicationCommandsJSONBody,
} from 'discord.js';

export interface Command {
  data: { toJSON(): RESTPostAPIChatInputApplicationCommandsJSONBody; name: string };
  execute(interaction: ChatInputCommandInteraction): Promise<void>;
}
