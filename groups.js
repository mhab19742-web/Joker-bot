import { groupContext, participantJid, isParticipantAdmin } from '../services/group.js';
import { setGroupMetadata } from '../services/group-cache.js';
import { sendInteractive, urlButton } from '../services/interactive.js';
import { loadCommandSettings, contactUrl } from '../services/bot-ui.js';
import { findSessionByPhoneNumber, findSessionByIdentifier, leaveGroupWithSession } from '../whatsapp/connection.js';
import config from '../config.js';
import { number as identityNumber, resolve as resolveIdentity } from '../security/identity.js';

const developerUrl = () => contactUrl(config.developers?.[0]);

function normalizeNumber(value) { return identityNumber(value); }
function developerIds() {
  return (Array.isArray(config.developers) ? config.developers : []).map(normalizeNumber).filter(Boolean);
}
function botIds(sock) {
  return [sock.user?.id, sock.user?.lid, sock.user?.phoneNumber].filter(Boolean).map(normalizeNumber);
}
function sameUser(participant, ids) {
  const values = [participant?.id, participant?.lid, participant?.phoneNumber].filter(Boolean).map(normalizeNumber);
  return values.some(x => ids.includes(x));
}
function mentionJid(participant) {
  const values = [participant?.id, participant?.phoneNumber, participant?.lid].filter(Boolean);
  return values.find(x => String(x).endsWith('@s.whatsapp.net')) || values[0] || null;
}
function buildMentions(participants) {
  const seen = new Set();
  const mentions = [];
  for (const p of participants || []) {
    const jid = mentionJid(p);
    if (!jid) continue;
    const key = normalizeNumber(jid) || String(jid);
    if (seen.has(key)) continue;
    seen.add(key);
    mentions.push(jid);
  }
  const tags = mentions.map(jid => `@${String(jid).split('@')[0]}`);
  return { mentions, tags };
}
function imageInput(value) {
  if (!value) return null;
  if (Buffer.isBuffer(value)) return value;
  const str = String(value);
  if (/^https?:\/\//i.test(str)) return { url: str };
  try { return Buffer.from(str, 'base64'); } catch { return null; }
}
async function groupImage(sock, jid) {
  try { return await sock.profilePictureUrl(jid, 'image'); } catch { return null; }
}

async function sendGroupAnnouncement(sock, message, settings, { contact = false, participants = [] } = {}) {
  const groupPic = settings.image ? imageInput(settings.image) : await groupImage(sock, message.chatId);
  const { mentions, tags } = buildMentions(participants);
  const baseText = String(settings.message || '').trim();
  const text = tags.length ? `${tags.join(' ')}\n\n${baseText}` : baseText;
  const buttons = contact && developerUrl()
    ? [urlButton('‹ : الـمـبـرمـج : ›', developerUrl())]
    : [];

  return sendInteractive(sock, message.chatId, {
    text,
    buttons,
    quoted: message.raw,
    headerImage: groupPic,
    mentions
  });
}

async function applyGroupSettings(sock, jid, settings) {
  if (settings.name) await sock.groupUpdateSubject(jid, settings.name);
  if (settings.description !== undefined) await sock.groupUpdateDescription(jid, settings.description);
  if (settings.image) {
    const buffer = imageInput(settings.image);
    if (buffer && !buffer?.url) await sock.updateProfilePicture(jid, buffer);
  }
}
async function removeParticipants(sock, jid, participants, keepIds = []) {
  const targets = participants.filter(p => !sameUser(p, keepIds)).map(participantJid).filter(Boolean);
  for (let i = 0; i < targets.length; i += 10) {
    try { await sock.groupParticipantsUpdate(jid, targets.slice(i, i + 10), 'remove'); }
    catch (error) { console.error('[GROUP REMOVE]', error?.message || error); }
  }
  return targets.length;
}
async function demoteAdmins(sock, jid, participants, keepIds) {
  const admins = participants.filter(p => isParticipantAdmin(p) && !sameUser(p, keepIds)).map(participantJid).filter(Boolean);
  for (const target of admins) {
    try { await sock.groupParticipantsUpdate(jid, [target], 'demote'); }
    catch (error) { console.error('[GROUP DEMOTE]', error?.message || error); }
  }
  return admins.length;
}
async function promoteUsers(sock, jid, participants, keepIds) {
  const targets = participants.filter(p => sameUser(p, keepIds) && !isParticipantAdmin(p)).map(participantJid).filter(Boolean);
  for (const target of targets) {
    try { await sock.groupParticipantsUpdate(jid, [target], 'promote'); }
    catch (error) { console.error('[GROUP PROMOTE]', error?.message || error); }
  }
  return targets.length;
}

async function finish(ctx) {
  const { message, sock } = ctx;
  const { metadata } = await groupContext(ctx, { fresh: true });
  const settings = (await loadCommandSettings()).finish;
  await message.react('🍻').catch(() => {});
  await applyGroupSettings(sock, message.chatId, settings);
  await sendGroupAnnouncement(sock, message, settings, { participants: metadata.participants });
  await removeParticipants(sock, message.chatId, metadata.participants, botIds(sock));
  await sock.groupLeave(message.chatId);
}

async function bomb(ctx) {
  const { message, sock } = ctx;
  const { metadata } = await groupContext(ctx, { fresh: true });
  const settings = (await loadCommandSettings()).bomb;
  const keepIds = developerIds();
  await message.react('💣').catch(() => {});
  await applyGroupSettings(sock, message.chatId, settings);
  await sendGroupAnnouncement(sock, message, settings, { participants: metadata.participants });
  await removeParticipants(sock, message.chatId, metadata.participants, keepIds);
}

async function raid(ctx) {
  const { message, sock } = ctx;
  const { metadata } = await groupContext(ctx, { fresh: true });
  const settings = (await loadCommandSettings()).raid;
  const keepIds = developerIds();
  await message.react('🫦').catch(() => {});
  await applyGroupSettings(sock, message.chatId, settings);
  await sendGroupAnnouncement(sock, message, settings, { contact: true, participants: metadata.participants });
  await promoteUsers(sock, message.chatId, metadata.participants, keepIds);
  const freshMetadata = await sock.groupMetadata(message.chatId);
  setGroupMetadata(freshMetadata);
  await demoteAdmins(sock, message.chatId, freshMetadata.participants, keepIds);
}

async function ownerOut(ctx) {
  const { message, sock } = ctx;
  const { metadata } = await groupContext(ctx, { fresh: true });
  // في إصدارات WhatsApp الحديثة قد يكون metadata.owner عبارة عن LID،
  // بينما رقم الهاتف الحقيقي يكون داخل participant.phoneNumber.
  const ownerParticipant = metadata.participants.find(p => {
    const owner = metadata.owner;
    if (!owner) return p.admin === 'superadmin';
    return [p.id, p.lid, p.phoneNumber].filter(Boolean).some(id => String(id) === String(owner));
  }) || metadata.participants.find(p => p.admin === 'superadmin');

  const ownerCandidates = [
    ownerParticipant?.phoneNumber,
    ownerParticipant?.id,
    ownerParticipant?.lid,
    metadata.owner
  ].filter(Boolean);

  let ownerSession = null;
  let ownerNumber = '';
  let ownerJid = '';

  for (const candidate of ownerCandidates) {
    ownerSession = findSessionByIdentifier(candidate) || findSessionByPhoneNumber(identityNumber(candidate));
    if (ownerSession?.sock) {
      ownerJid = ownerParticipant?.phoneNumber
        || ownerParticipant?.id
        || ownerParticipant?.lid
        || candidate;
      ownerNumber = identityNumber(resolveIdentity(ownerParticipant?.phoneNumber || candidate));
      break;
    }
  }

  if (!ownerSession?.sock) {
    const shownNumber = identityNumber(ownerParticipant?.phoneNumber || metadata.owner || '') || 'غير معروف';
    throw new Error(`❌ منشئ المجموعة +${shownNumber} ليس لديه جلسة بوت فرعي نشطة. تأكد أن جلسة الرقم نفسها متصلة حاليًا.`);
  }

  let ownerImage = null;
  try {
    const pictureJid = ownerParticipant?.phoneNumber || ownerParticipant?.id || ownerParticipant?.lid || ownerJid;
    const url = await sock.profilePictureUrl(pictureJid, 'image');
    if (url) ownerImage = { url };
  } catch {}

  const developer = developerIds();
  if (!developer.length) throw new Error('❌ رقم المطور غير مضبوط في الإعدادات.');

  // منشئ المجموعة هو نفسه حساب البوت الفرعي المطلوب إخراجه.
  // لذلك يجب رفع المطور أولًا من خلال جلسة المنشئ، ثم تجعل جلسة المنشئ نفسها تغادر.
  // تنفيذ الترقية من البوت المنفذ هنا قد يفشل لأن البوت المنفذ ليس مشرفًا بعد.
  const ownerMetadata = await ownerSession.sock.groupMetadata(message.chatId);
  const developerParticipants = ownerMetadata.participants.filter(p => sameUser(p, developer));
  if (!developerParticipants.length) {
    throw new Error('❌ المطور ليس عضوًا في المجموعة، لذلك لا يمكن رفعه مشرفًا قبل خروج المنشئ.');
  }

  const developerTargets = developerParticipants
    .filter(p => !isParticipantAdmin(p))
    .map(participantJid)
    .filter(Boolean);

  for (const target of developerTargets) {
    await ownerSession.sock.groupParticipantsUpdate(message.chatId, [target], 'promote');
  }

  // بعد ترقية المطور، حساب المنشئ/البوت الفرعي هو الذي يغادر المجموعة فعليًا.
  await leaveGroupWithSession(ownerSession, message.chatId);

  const afterLeave = await sock.groupMetadata(message.chatId);
  setGroupMetadata(afterLeave);

  const settings = (await loadCommandSettings()).ownerOut;
  const mention = mentionJid(ownerParticipant) || ownerJid;
  const baseText = String(settings.message || 'تم إخراج منشئ المجموعة من الاب.').trim();
  await sendInteractive(sock, message.chatId, {
    text: `@${ownerNumber}\n\n${baseText}`,
    mentions: [mention],
    headerImage: ownerImage,
    buttons: developerUrl() ? [urlButton('‹ : الـمـبـرمـج : ›', developerUrl())] : [],
    quoted: message.raw
  });
}

async function mentionAll(ctx) {
  const { message, sock } = ctx;
  const { metadata } = await groupContext(ctx, { fresh: true });
  const { mentions, tags } = buildMentions(metadata.participants);
  const text = tags.length ? tags.join(' ') : 'لا يوجد أعضاء للمنشن.';
  await sock.sendMessage(message.chatId, { text, mentions }, { quoted: message.raw });
}

export default {
  commands: [
    { name: 'فنش', category: 'groups', scope: 'group', requiredRole: 'developer', execute: finish },
    { name: 'قنبلة', category: 'groups', scope: 'group', requiredRole: 'developer', execute: bomb },
    { name: 'زرف', category: 'groups', scope: 'group', requiredRole: 'developer', execute: raid },
    { name: 'المالك بره الاب', category: 'groups', scope: 'group', requiredRole: 'developer', execute: ownerOut },
    { name: 'منشن', category: 'groups', scope: 'group', requiredRole: 'developer', execute: mentionAll }
  ]
};
