const developers = ['+201119942427'];

export default {
  name: '𝑴𝑶𝑯𝑨𝑩 BOT V2',
  version: '2.0.0',
  prefix: '.',
  sessionDir: './session',
  dataDir: './data',
  developers,
  behaviour: { autoRead: false },
  telegram: {
    token: process.env.TELEGRAM_BOT_TOKEN || '9208148919:AAF73FFfL7Dz31sQ5gzCsuajQ95j4BXGqeg',
    adminId: process.env.TELEGRAM_ADMIN_ID || '8795809557'
  },
  console: { enabled: true },
  database: { saveInterval: 10000 },
  testChannel: 'https://whatsapp.com/channel/0029VbEN8xv4o7qJ10PGQd02',
  headerImage: './data/header.jpg',
  commandSettingsFile: 'command-settings.json'
};
