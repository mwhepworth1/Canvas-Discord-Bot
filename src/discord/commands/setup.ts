import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChatInputCommandInteraction,
  ComponentType,
  ModalBuilder,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';
import { prisma } from '../../database/client.js';
import { encryptApiKey } from '../../services/encryption.js';
import { CanvasClient } from '../../canvas/client.js';
import { createChildLogger } from '../../utils/logger.js';
import type { Command } from '../types.js';

const logger = createChildLogger('cmd:setup');

const command: Command = {
  data: new SlashCommandBuilder()
    .setName('setup')
    .setDescription('Configure your Canvas instance and API key (DM only)')
    .setDMPermission(true),

  async execute(interaction: ChatInputCommandInteraction) {
    // Ensure ephemeral — never leak API key info
    const user = await prisma.user.findUnique({
      where: { discordId: interaction.user.id },
    });

    const hasKey = !!user?.canvasApiKey;
    const hasUrl = !!user?.canvasUrl;

    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId('setup_canvas_url')
        .setLabel(hasUrl ? 'Change Canvas URL' : 'Set Canvas URL')
        .setStyle(hasUrl ? ButtonStyle.Secondary : ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId('setup_api_key')
        .setLabel(hasKey ? 'Change API Key' : 'Set API Key')
        .setStyle(hasKey ? ButtonStyle.Secondary : ButtonStyle.Primary),
    );

    const statusLines = [
      `**Canvas URL:** ${hasUrl ? `\`${user!.canvasUrl}\`` : 'Not set'}`,
      `**API Key:** ${hasKey ? 'Configured (encrypted)' : 'Not set'}`,
    ];

    const reply = await interaction.reply({
      content: `**Canvas Setup**\n\n${statusLines.join('\n')}\n\nUse the buttons below to configure your connection.`,
      components: [row],
      ephemeral: true,
    });

    const collector = reply.createMessageComponentCollector({
      componentType: ComponentType.Button,
      time: 300_000, // 5 minutes
    });

    collector.on('collect', async (btnInteraction) => {
      if (btnInteraction.customId === 'setup_canvas_url') {
        const modal = new ModalBuilder()
          .setCustomId('modal_canvas_url')
          .setTitle('Set Canvas URL')
          .addComponents(
            new ActionRowBuilder<TextInputBuilder>().addComponents(
              new TextInputBuilder()
                .setCustomId('canvas_url_input')
                .setLabel('Canvas Instance URL')
                .setPlaceholder('https://your-school.instructure.com')
                .setStyle(TextInputStyle.Short)
                .setRequired(true),
            ),
          );

        await btnInteraction.showModal(modal);

        try {
          const modalSubmit = await btnInteraction.awaitModalSubmit({
            time: 120_000,
          });

          let url = modalSubmit.fields.getTextInputValue('canvas_url_input').trim();
          // Normalize URL
          url = url.replace(/\/+$/, '');
          if (!url.startsWith('http')) {
            url = `https://${url}`;
          }

          await modalSubmit.deferReply({ ephemeral: true });

          const isValid = await CanvasClient.validateCanvasUrl(url);
          if (!isValid) {
            await modalSubmit.editReply({
              content: `Could not reach a Canvas API at \`${url}\`. Please double-check the URL.`,
            });
            return;
          }

          await prisma.user.upsert({
            where: { discordId: interaction.user.id },
            update: { canvasUrl: url },
            create: { discordId: interaction.user.id, canvasUrl: url },
          });

          await modalSubmit.editReply({
            content: `Canvas URL set to \`${url}\`.`,
          });

          logger.info({ discordId: interaction.user.id }, 'Canvas URL updated');
        } catch {
          // Modal timed out — ignore
        }
      }

      if (btnInteraction.customId === 'setup_api_key') {
        const modal = new ModalBuilder()
          .setCustomId('modal_api_key')
          .setTitle('Set Canvas API Key')
          .addComponents(
            new ActionRowBuilder<TextInputBuilder>().addComponents(
              new TextInputBuilder()
                .setCustomId('api_key_input')
                .setLabel('Canvas API Access Token')
                .setPlaceholder('Paste your token here — it will be encrypted')
                .setStyle(TextInputStyle.Short)
                .setRequired(true),
            ),
          );

        await btnInteraction.showModal(modal);

        try {
          const modalSubmit = await btnInteraction.awaitModalSubmit({
            time: 120_000,
          });

          const apiKey = modalSubmit.fields.getTextInputValue('api_key_input').trim();

          await modalSubmit.deferReply({ ephemeral: true });

          // Check if we have a Canvas URL first
          const existingUser = await prisma.user.findUnique({
            where: { discordId: interaction.user.id },
          });

          if (!existingUser?.canvasUrl) {
            await modalSubmit.editReply({
              content: 'Please set your Canvas URL first before adding an API key.',
            });
            return;
          }

          // Verify the token works
          const client = new CanvasClient({
            baseUrl: existingUser.canvasUrl,
            accessToken: apiKey,
          });

          try {
            const profile = await client.verifyToken();
            const encrypted = encryptApiKey(apiKey);

            await prisma.user.update({
              where: { discordId: interaction.user.id },
              data: encrypted,
            });

            await modalSubmit.editReply({
              content: `API key verified and encrypted. Welcome, **${profile.name}**! Use \`/grades\` or \`/upcoming\` to get started.`,
            });

            logger.info({ discordId: interaction.user.id }, 'API key set and verified');
          } catch {
            await modalSubmit.editReply({
              content: 'That API key could not be verified against your Canvas instance. Please check it and try again.',
            });
          }
        } catch {
          // Modal timed out — ignore
        }
      }
    });
  },
};

export default command;
