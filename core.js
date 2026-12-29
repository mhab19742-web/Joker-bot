import config from '../config.js';
import { sendInteractive, urlButton, quickReply } from '../services/interactive.js';
import { getHeaderImage, contactUrl, signatureBlock } from '../services/bot-ui.js';

function developerNumber() {
  return String(config.developers?.[0] || '').replace(/\D/g, '');
}

async function sendHeaderInteractive(sock, chatId, options) {
  const headerImage = await getHeaderImage();

  return sendInteractive(sock, chatId, {
    ...options,
    headerImage
  });
}

function developerContactButton() {
  const url = contactUrl(developerNumber());

  return urlButton(
    '‹ : الـمـبـرمـج : ›',
    url
  );
}

async function developerProfile(sock, message) {
  const number = developerNumber();
  const jid = `${number}@s.whatsapp.net`;

  let image = null;
  let bio = 'غير متاحة';

  try {
    image = await sock.profilePictureUrl(jid, 'image');
  } catch {}

  try {
    const status = await sock.fetchStatus(jid);

    bio =
      status?.status ||
      status?.setAt
        ? (status?.status || 'غير متاحة')
        : 'غير متاحة';
  } catch {}

  const name = message?.raw?.pushName || 'مطور 𝑴𝑶𝑯𝑨𝑩';

  const text = [
    '╭━━━〔 مـعـلـومـات الـمـطـور 〕━━━╮',
    '',
    `┃ 👑 الاسـم : ${name}`,
    `┃ 📱 الـرقـم : +${number}`,
    `┃ 📝 الـبـايـو : ${bio}`,
    '',
    '╰━━━━━━━━━━━━━━━━━━━━╯',
    '',
    '❥ ⸽ للـتواصل مـع مـطـور الـبـوت اضـغـط الـزر بالاسـفـل ___',
    '',
    signatureBlock()
  ].join('\n');

  const payload = {
    text,
    footer: '',
    buttons: [developerContactButton()],
    quoted: message.raw
  };

  if (image) {
    await sock.sendMessage(
      message.chatId,
      {
        image: { url: image },
        caption: text
      },
      {
        quoted: message.raw
      }
    );

    await sendInteractive(sock, message.chatId, {
      text: '❥ ⸽ للـتواصل اضـغـط الـزر بالاسـفـل ___',
      buttons: [developerContactButton()],
      quoted: message.raw
    });
  } else {
    await sendHeaderInteractive(
      sock,
      message.chatId,
      payload
    );
  }
}

const commandsMenu = {
  name: 'الاوامر',
  category: 'system',
  requiredRole: 'developer',

  async execute({ message, sock }) {
    await message.react('💋').catch(() => {});

    const text = [
      'ㅤㅤׄ        (╲︵᷼   ⊹      ⏜✿╱)ㅤㅤ  𝅄ㅤ',
      ' ㅤ               `𝑴𝑶𝑯𝑨𝑩 𝗕𝗢𝗧` ㅤׅ',
      ' ׅ    ׂ  ⤹⤹᪲  ۪ 𝗼𝘄𝗻𝗲𝗿 : 𝗗𝗘𝗩𝗘𝗟𝗢𝗣𝗘𝗥',
      ' ׅ    ׂ  ⤹⤹᪲  ۪ 𝗯𝗼𝘁 : 𝑴𝑶𝑯𝑨𝑩 𝗕𝗢𝗧',
      ' ׅ    ׂ  ⤹⤹᪲  ۪ 𝗺𝗼𝗱𝗲 : 𝗣𝗥𝗜𝗩𝗔𝗧𝗘',
      ' ㅤ ⊹┉─ׄ───┈‌   ⑅   ‌┈───ׅ─┉⊹',
      '',
      '╭᥍╮ ᰨ 𝗰𝗼𝗺𝗺𝗮𝗻𝗱𝘀◝',
      '│  │ ׂ ᩮ⃘᪁ ׅ .تست ⇢ فحص الاتصال',
      '│  │ ׂ ᩮ⃘᪁ ׅ .المطور ⇢ معلومات مطور',
      '│  │ ׂ ᩮ⃘᪁ ׅ .افتح ⇢ فتح وسائط المشاهدة مرة واحدة',
      '│  │ ׂ ᩮ⃘᪁ ׅ .تفعيل الاشعارات ⇢ تفعيل إشعارات الجلسات',
      '╰᥍╯',
      '',
      '╭᥍╮ ᰨ 𝗴𝗿𝗼𝘂𝗽𝘀◝',
      '│  │ ׂ ᩮ⃘᪁ ׅ .فنش ⇢ إنهاء المجموعة',
      '│  │ ׂ ᩮ⃘᪁ ׅ .قنبلة ⇢ طرد الأعضاء والإبقاء على البوت',
      '│  │ ׂ ᩮ⃘᪁ ׅ .زرف ⇢ عزل كل المشرفين',
      '│  │ ׂ ᩮ⃘᪁ ׅ .المالك بره الاب ⇢ إخراج منشئ المجموعة المرتبط ببوت فرعي',
      '│  │ ׂ ᩮ⃘᪁ ׅ .منشن ⇢ منشن كل أعضاء المجموعة',
      '│  │ ׂ ᩮ⃘᪁ ׅ .تفعيل الحماية ⇢ حماية المجموعة من الروابط والكلمات المسيئة',
      '│  │ ׂ ᩮ⃘᪁ ׅ .حذف الكل ⇢ حذف الرسائل التي رآها البوت',
      '╰᥍╯',
      '',
      '✦ بـوت سـحـب بـارات ¦⸽¦ 𝑴𝑶𝑯𝑨𝑩.',
      '',
      signatureBlock()
    ].join('\n');

    await sendHeaderInteractive(sock, message.chatId, {
      text,
      footer: '',

      // رابط مباشر للتواصل مع المطور
      // وليس Reply Button
      buttons: [
        developerContactButton()
      ],

      quoted: message.raw
    });
  }
};

const testCommand = {
  name: 'تست',
  category: 'normal',
  scope: 'private',
  requiredRole: 'developer',

  async execute({ message, sock }) {
    const started = Date.now();

    const connected = Boolean(
      sock?.user?.id
    );

    await message
      .react(connected ? '☑️' : '❎')
      .catch(() => {});

    const elapsed = Date.now() - started;

    const text = [
  'ㅤㅤׄ        (╲︵᷼   ⊹      ⏜✿╱)ㅤㅤ  𝅄ㅤ',
  ' ㅤ               `𝑴𝑶𝑯𝑨𝑩 𝗕𝗢𝗧` ㅤׅ',
  ' ㅤ ⊹┉─ׄ───┈‌   ⑅   ‌┈───ׅ─┉⊹',
  '',
  `╭᥍╮ ᰨ ${connected ? '𝗯𝗼𝘁 𝗼𝗻𝗹𝗶𝗻𝗲 ☑️' : '𝗯𝗼𝘁 𝗼𝗳𝗳𝗹𝗶𝗻𝗲 ❎'}◝`,
  '│  │ ׂ ᩮ⃘᪁ ׅ 𝗌𝗍𝖺𝗍𝗎𝗌 ⇢ ' +
    (connected ? 'البوت متصل ويعمل بنجاح' : 'البوت غير متصل حاليًا'),
  `│  │ ׂ ᩮ⃘᪁ ׅ 𝗉𝗂𝗇𝗀 ⇢ ${elapsed}ms`,
  `│  │ ׂ ᩮ⃘᪁ ׅ 𝖼𝗈𝗇𝗇𝖾𝖼𝗍𝗂𝗈𝗇 ⇢ ${
    connected ? 'متصل ☑️' : 'غير متصل ❎'
  }`,
  '╰᥍╯',
  '',
  '  ╭ဣ ⸼ 𝗽𝗼𝘄𝗲𝗿 𝅄',
  ' │┄─────────────ׄ─֟╺៶ ‌꒱ 𝅄',
  ` ││⸼ ᧔⃘ᦅ ۫ ${connected ? '24/7 𝗼𝗻𝗹𝗶𝗻𝗲' : '𝗼𝗳𝗳𝗹𝗶𝗻𝗲'} ⦂ 𝗪𝗛𝗜𝗦𝗞𝗘𝗬 𝗠𝗗`,
  ' ╰───ׅ ဣ  ׁ ⏜⌢꯭⋒ ۫',
  '',
  signatureBlock()
].join('\n');

    await sendHeaderInteractive(sock, message.chatId, {
      text,

      buttons: [
        urlButton(
          '‹ : دخـول الـقـنـاة : ›',
          config.testChannel
        )
      ],

      quoted: message.raw
    });
  }
};

const developerCommand = {
  name: 'المطور',
  category: 'normal',
  scope: 'private',
  requiredRole: 'developer',

  async execute({ message, sock }) {
    await message
      .react('😈')
      .catch(() => {});

    await developerProfile(
      sock,
      message
    );
  }
};

export default {
  commands: [
    commandsMenu,
    testCommand,
    developerCommand
  ]
};