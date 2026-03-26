import { config } from './config.js';
import { connectDatabase, disconnectDatabase } from './database/client.js';
import { createDiscordClient } from './discord/client.js';
import { syncAllUsers } from './services/sync.js';
import {
  generateReminders,
  sendDueReminders,
  notifyGradeChanges,
} from './services/notifications.js';
import { createChildLogger } from './utils/logger.js';
import cron from 'node-cron';

const logger = createChildLogger('main');

async function main() {
  logger.info('Starting Canvas Discord Bot v2.0.0');

  // Connect to database
  await connectDatabase();

  // Start Discord bot
  const discordClient = await createDiscordClient(config.DISCORD_TOKEN);

  // Schedule Canvas data sync
  const syncExpression = `*/${config.SYNC_INTERVAL_MINUTES} * * * *`;
  cron.schedule(syncExpression, async () => {
    try {
      await syncAllUsers();
      await generateReminders();
      await notifyGradeChanges(discordClient);
    } catch (error) {
      logger.error({ error }, 'Scheduled sync failed');
    }
  });

  logger.info(
    { intervalMinutes: config.SYNC_INTERVAL_MINUTES },
    'Sync scheduler started',
  );

  // Send reminders every minute
  cron.schedule('* * * * *', async () => {
    try {
      await sendDueReminders(discordClient);
    } catch (error) {
      logger.error({ error }, 'Reminder delivery failed');
    }
  });

  logger.info('Reminder scheduler started');

  // Graceful shutdown
  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutting down');
    discordClient.destroy();
    await disconnectDatabase();
    process.exit(0);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((error) => {
  logger.fatal({ error }, 'Fatal error during startup');
  process.exit(1);
});
