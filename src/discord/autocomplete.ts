import type { AutocompleteInteraction } from 'discord.js';
import { prisma } from '../database/client.js';

/**
 * Handle autocomplete interactions for course-based commands.
 * Provides matching course codes/names from the user's synced courses.
 */
export async function handleAutocomplete(interaction: AutocompleteInteraction): Promise<void> {
  const focused = interaction.options.getFocused(true);

  // Only handle 'course' option autocomplete
  if (focused.name !== 'course') {
    await interaction.respond([]);
    return;
  }

  const query = focused.value.toLowerCase();

  const user = await prisma.user.findUnique({
    where: { discordId: interaction.user.id },
    include: {
      courses: {
        orderBy: { courseCode: 'asc' },
      },
    },
  });

  if (!user) {
    await interaction.respond([]);
    return;
  }

  const matching = user.courses
    .filter(
      (c) =>
        c.courseCode.toLowerCase().includes(query) ||
        c.name.toLowerCase().includes(query),
    )
    .slice(0, 25)
    .map((c) => ({
      name: `${c.courseCode} — ${c.name}`.substring(0, 100),
      value: c.courseCode,
    }));

  await interaction.respond(matching);
}
