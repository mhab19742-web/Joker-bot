import fs from 'fs/promises';
import config from './config.js';
import { init as dbInit, read } from './database/index.js';
import { loadCommands, get, list, dispatch } from './heart/index.js';
import { connect } from './whatsapp/connection.js';
import { normalize } from './whatsapp/message.js';
import { resolve, roleOf, register } from './security/index.js';
import { hasRole } from './security/roles.js';
import { setGroupMetadata } from './services/group-cache.js';
import { processProtectionMessage } from './services/group-protection.js';
import { trackMessage } from './services/message-tracker.js';
import { handlePending } from './commands/settings.js';
import { handleInstall, restoreSubs } from './services/sub-bots.js';
import { system, loaded, incoming, command, error, setEnabled } from './console/index.js';

const seenMessages = new Map();
const SEEN_TTL = 120_000;
const MAX_MESSAGE_CONCURRENCY = 8;
let activeMessages = 0;
const pendingMessages = [];

async function withMessageSlot(task) {
  if (activeMessages >= MAX_MESSAGE_CONCURRENCY) {
    await new Promise(resolve => pendingMessages.push(resolve));
  }
  activeMessages += 1;
  try {
    return await task();
  } finally {
    activeMessages -= 1;
    const next = pendingMessages.shift();
    if (next) next();
  }
}

function cleanCommandText(value) {
  return String(value || '').replace(/[\u200B-\u200D\uFEFF]/g, '').trimStart();
}

function tokenize(value) {
  const tokens = [];
  const re = /"([^"\\]*(?:\\.[^"\\]*)*)"|'([^'\\]*(?:\\.[^'\\]*)*)'|(\S+)/gu;
  let match;
  while ((match = re.exec(value))) {
    tokens.push(match[1] ?? match[2] ?? match[3]);
  }
  return tokens;
}

function normalizeCommandName(value) {
  return String(value || '').trim().toLowerCase().replace(/[-_]+/g, ' ').replace(/\s+/g, ' ');
}

function parseCommand(text) {
  const normalized = cleanCommandText(text);
  if (!normalized.startsWith(config.prefix)) return null;

  const body = normalized.slice(config.prefix.length).trim();
  if (!body) return null;

  const commandNames = list()
    .filter(Boolean)
    .sort((a, b) => String(b).length - String(a).length);
  const normalizedBody = normalizeCommandName(body);

  for (const commandName of commandNames) {
    const normalizedName = normalizeCommandName(commandName);
    if (!normalizedName) continue;

    if (normalizedBody === normalizedName) {
      return { name: commandName, args: [] };
    }

    if (normalizedBody.startsWith(normalizedName + ' ')) {
      const length = String(commandName).length;
      if (normalizeCommandName(body.slice(0, length)) !== normalizedName) continue;
      const remaining = body.slice(length).trim();
      return { name: commandName, args: remaining ? tokenize(remaining) : [] };
    }
  }

  const tokens = tokenize(body);
  if (!tokens.length) return null;
  return { name: tokens[0], args: tokens.slice(1) };
}

function cleanupSeen() {
  const now = Date.now();
  for (const [id, time] of seenMessages) {
    if (now - time > SEEN_TTL) seenMessages.delete(id);
  }
}

setInterval(cleanupSeen, SEEN_TTL).unref?.();

async function boot() {
  await fs.mkdir('./data/archives', { recursive: true });
  await dbInit();

  const settings = await read('settings.json', { console: true, mode: 'public', bot: 'user' });
  setEnabled(settings.console !== false);

  const names = await loadCommands();
  loaded(names);

  system({
    loaded: names.length,
    status: 'ready',
    mode: settings.mode === 'private' ? 'الوضع الخاص' : 'الوضع العام',
    bot: settings.bot === 'developer' ? 'البوت مطور' : 'البوت ليس مطور',
    permissions: 'working',
    connection: 'connecting'
  });

  await connect(onSocket);
  await restoreSubs(); // تشغيل الأرقام المتنصبة
}

async function processIncomingMessage(raw, sock) {
  try {
    const remoteJid = String(raw.key?.remoteJid || '');
    const isGroup = remoteJid.endsWith('@g.us');

    if (raw.key?.id) {
      const botIdentity = String(
        sock.user?.id || sock.user?.phoneNumber || sock.user?.lid || 'unknown-bot'
      );
      const seenKey = `${botIdentity}:${raw.key.remoteJid || ''}:${raw.key.id}`;
      if (seenMessages.has(seenKey)) return;
      seenMessages.set(seenKey, Date.now());
    }

    if (isGroup) {
      trackMessage(raw);
      const protectedMessage = await processProtectionMessage(raw, sock);
      if (protectedMessage) return;
    }

    if (raw.key?.participant && raw.key?.participantAlt) {
      register(raw.key.participant, raw.key.participantAlt);
    }
    if (raw.key?.remoteJid && raw.key?.remoteJidAlt) {
      register(raw.key.remoteJidAlt, raw.key.remoteJid);
    }

    const m = normalize(raw, sock);

    // أمر التنصيب للكل، عشان كده قبل شرط المطور
    if (await handleInstall(m, raw, sock)) return;

    const developerNumbers = (config.developers || [])
      .map(x => String(x).replace(/\D/g, ''))
      .filter(Boolean);
    const senderNumber = String(resolve(m.sender) || m.sender || '')
      .split('@')[0].split(':')[0].replace(/\D/g, '');
    const botNumbers = [sock.user?.id, sock.user?.phoneNumber, sock.user?.lid]
      .filter(Boolean)
      .map(x => String(x).split('@')[0].split(':')[0].replace(/\D/g, ''))
      .filter(Boolean);

    if (!developerNumbers.includes(senderNumber) && !botNumbers.includes(senderNumber)) {
      return;
    }

    const handledPending = await handlePending(m, sock);
    if (handledPending) return;

    incoming({ sender: m.sender, group: m.chatId, type: m.type, content: m.text });

    const parsed = parseCommand(cleanCommandText(m.text));
    if (!parsed) return;

    let { name, args } = parsed;

    if (name.startsWith('ارشيف-')) {
      args = [name.slice('ارشيف-'.length), ...args];
      name = 'ارشيف';
    } else if (name.startsWith('اضف-')) {
      args = [name.slice('اضف-'.length), ...args];
      name = 'اضف';
    }

    const cmd = get(name);
    if (!cmd) return;

    const role = await roleOf(m.sender);
    const runtimeSettings = await read('settings.json', { console: true, mode: 'public', bot: 'user' });

    if (
      runtimeSettings.mode === 'private' &&
      role !== 'developer' &&
      !botNumbers.includes(senderNumber)
    ) {
      return;
    }

    const commandScope = cmd.scope || (cmd.category === 'groups' ? 'group' : 'private');
    if (
      commandScope !== 'any' &&
      ((commandScope === 'private' && m.isGroup) || (commandScope === 'group' && !m.isGroup))
    ) {
      return;
    }

    const requiredRole = cmd.requiredRole || 'user';

    if (!hasRole(role, requiredRole)) {
      const message =
        requiredRole === 'developer'
          ? 'معنـدكش صلاحـية الأمر ده يكسمك عشان يخصـني.'
          : requiredRole === 'elite'
            ? 'انطر يكسمك.'
            : 'متقعدش تبعبص في البوت يعرص.';
      await m.reply(message);
      return;
    }

    command({
      role,
      number: String(resolve(m.sender) || '').split('@')[0],
      group: m.isGroup ? m.chatId : 'private',
      command: name
    });

    await dispatch({ message: m, sock, args, text: args.join(' '), role }, cmd);
  } catch (e) {
    error('MESSAGE', e);
    try {
      if (raw?.key?.remoteJid && !raw.key.fromMe) {
        await sock.sendMessage(
          raw.key.remoteJid,
          { text: `❌ تعذر تنفيذ الأمر.\nالسبب: ${e?.message || e}` },
          { quoted: raw }
        );
      }
    } catch {}
  }
}

function onSocket(sock) {
  sock.ev.on('groups.upsert', groups => {
    for (const group of groups || []) setGroupMetadata(group);
  });

  sock.ev.on('contacts.update', updates => {
    for (const item of updates || []) {
      if (item.id && item.lid) register(item.id, item.lid);
    }
  });

  sock.ev.on('messages.upsert', async up => {
    if (up.type !== 'notify') return;
    const messages = (up.messages || []).filter(raw => raw?.message);
    await Promise.allSettled(
      messages.map(raw => withMessageSlot(() => processIncomingMessage(raw, sock)))
    );
  });
}

boot().catch(e => {
  error('BOOT', e);
  process.exitCode = 1;
});
