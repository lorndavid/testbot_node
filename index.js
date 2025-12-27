require('dotenv').config();
const TelegramBot = require('node-telegram-bot-api');
const express = require('express');
const path = require('path');
const db = require('./database');

// --- CONFIGURATION ---
const TOKEN = process.env.BOT_TOKEN ;
const ADMIN_GROUP_ID = process.env.ADMIN_GROUP_ID;
const PORT = process.env.PORT || 8080;

// --- INITIALIZE BOT ---
const bot = new TelegramBot(TOKEN, { polling: true });

// --- INITIALIZE WEB SERVER ---
const app = express();
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// 1. Dashboard Route
app.get('/', async (req, res) => {
    try {
        const messages = await db.getAllMessages();
        res.render('dashboard', { messages });
    } catch (err) {
        res.status(500).send("Database Error");
    }
});

// Start Server
app.listen(PORT, () => {
    console.log(`🌍 Dashboard running on port ${PORT}`);
});

// --- BOT LOGIC ---

// 1. Handle Messages from Users
bot.on('message', async (msg) => {
    const chatId = msg.chat.id;
    
    // Ignore messages from Admin Group or Commands
    if (chatId.toString() === ADMIN_GROUP_ID || msg.text?.startsWith('/')) return;

    const userName = msg.from.first_name;
    const content = msg.text || "[Media/File]";

    // Forward to Admin Group
    let sentMsg;
    const adminHeader = `👤 <b>From:</b> ${userName}\n────────────────\n`;
    
    try {
        if (msg.text) {
            sentMsg = await bot.sendMessage(ADMIN_GROUP_ID, adminHeader + msg.text, { parse_mode: 'HTML' });
        } else {
            // Forward media (copyMessage is safer/faster than forwarding)
            const copyId = await bot.copyMessage(ADMIN_GROUP_ID, chatId, msg.message_id, {
                caption: adminHeader + (msg.caption || ""),
                parse_mode: 'HTML'
            });
            sentMsg = { message_id: copyId.message_id };
        }

        // Save to DB
        db.saveMessage(sentMsg.message_id, chatId, userName, content);
        
        // React to user message (optional, might fail if privacy settings block it)
        try { await bot.setMessageReaction(chatId, msg.message_id, { reaction: [{ type: 'emoji', emoji: '❤' }] }); } catch (e) {}

    } catch (e) {
        console.error("Relay Error:", e.message);
    }
});

// 2. Handle Replies from Admins
bot.on('message', async (msg) => {
    if (msg.chat.id.toString() !== ADMIN_GROUP_ID || !msg.reply_to_message) return;

    const adminName = msg.from.first_name;
    const originalMsgId = msg.reply_to_message.message_id;

    try {
        // Find who to reply to
        const context = await db.getMessageContext(originalMsgId);
        if (!context) return; // Reply to a message not in DB (or too old)

        const replyHeader = `👨‍💼 <b>IT Support Reply:</b>\n────────────────\n`;
        const replyFooter = `\n\n🙏 Thank you, ${context.user_name}!`;
        
        let sentUserMsg;

        if (msg.text) {
            sentUserMsg = await bot.sendMessage(context.user_id, replyHeader + msg.text + replyFooter, { parse_mode: 'HTML' });
        } else {
             sentUserMsg = await bot.copyMessage(context.user_id, ADMIN_GROUP_ID, msg.message_id, {
                caption: replyHeader + (msg.caption || "") + replyFooter,
                parse_mode: 'HTML'
            });
        }

        // Update DB status
        db.updateAnswer(originalMsgId, msg.text || "[Media Reply]", adminName);
        
        // Track for editing
        if (sentUserMsg) {
            db.trackReply(msg.message_id, context.user_id, sentUserMsg.message_id);
        }

        // React in Admin Group
        await bot.setMessageReaction(ADMIN_GROUP_ID, msg.message_id, { reaction: [{ type: 'emoji', emoji: '⚡' }] });

    } catch (e) {
        console.error("Reply Error:", e.message);
        bot.sendMessage(ADMIN_GROUP_ID, `❌ Failed to send: ${e.message}`);
    }
});

// 3. Handle Edited Messages (Live Sync)
bot.on('edited_message', async (msg) => {
    if (msg.chat.id.toString() !== ADMIN_GROUP_ID) return;

    try {
        const tracking = await db.getReplyTracking(msg.message_id);
        if (!tracking) return;

        const replyHeader = `👨‍💼 <b>IT Support Reply:</b>\n────────────────\n`;
        const newText = replyHeader + (msg.text || msg.caption || "[Media]") + "\n\n(Edited)";

        if (msg.text) {
            await bot.editMessageText(newText, {
                chat_id: tracking.user_chat_id,
                message_id: tracking.sent_msg_id,
                parse_mode: 'HTML'
            });
        } else if (msg.caption) {
            await bot.editMessageCaption(newText, {
                chat_id: tracking.user_chat_id,
                message_id: tracking.sent_msg_id,
                parse_mode: 'HTML'
            });
        }
    } catch (e) {
        console.error("Edit Sync Error:", e.message);
    }
});

// --- COMMANDS ---
bot.onText(/\/start/, (msg) => {
    const welcomeText = `🏢 <b>Support Center</b>\n\nHello <b>${msg.from.first_name}</b>! 👋\nHow can we help you today? Just send a message here.`;
    bot.sendMessage(msg.chat.id, welcomeText, { parse_mode: 'HTML' });
});

bot.onText(/\/clear/, (msg) => {
    bot.sendMessage(msg.chat.id, "♻️ Session Cleared.");
});

// --- AUTO CLEANUP (Run every 1 hour) ---
setInterval(() => {
    db.cleanupOldData();
}, 3600 * 1000);

console.log(`🚀 Node.js Bot + Dashboard Online!`);