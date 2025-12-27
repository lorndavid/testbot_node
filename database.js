const sqlite3 = require('sqlite3').verbose();
const path = require('path');

// បង្កើតឬភ្ជាប់ទៅ Database
const dbPath = path.resolve(__dirname, 'relay_bot.db');
const db = new sqlite3.Database(dbPath);

// ប្រើ WAL Mode ដើម្បីឱ្យលឿន
db.run("PRAGMA journal_mode = WAL;");

db.serialize(() => {
    // តារាងសារ
    db.run(`CREATE TABLE IF NOT EXISTS messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        admin_msg_id INTEGER,
        user_id INTEGER,
        user_name TEXT,
        question TEXT,
        status TEXT DEFAULT 'PENDING',
        answer TEXT,
        admin_responder TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);

    // តារាងតាមដានការឆ្លើយតប (សម្រាប់ Edit)
    db.run(`CREATE TABLE IF NOT EXISTS reply_tracking (
        admin_msg_id INTEGER PRIMARY KEY,
        user_chat_id INTEGER,
        sent_msg_id INTEGER
    )`);
});

module.exports = {
    saveMessage: (adminMsgId, userId, userName, text) => {
        const stmt = db.prepare("INSERT INTO messages (admin_msg_id, user_id, user_name, question) VALUES (?, ?, ?, ?)");
        stmt.run(adminMsgId, userId, userName, text);
        stmt.finalize();
    },

    updateAnswer: (adminMsgId, answer, adminName) => {
        const stmt = db.prepare("UPDATE messages SET status='SOLVED', answer=?, admin_responder=? WHERE admin_msg_id=?");
        stmt.run(answer, adminName, adminMsgId);
        stmt.finalize();
    },

    trackReply: (adminMsgId, userChatId, sentMsgId) => {
        const stmt = db.prepare("INSERT OR REPLACE INTO reply_tracking (admin_msg_id, user_chat_id, sent_msg_id) VALUES (?, ?, ?)");
        stmt.run(adminMsgId, userChatId, sentMsgId);
        stmt.finalize();
    },

    getReplyTracking: (adminMsgId) => {
        return new Promise((resolve, reject) => {
            db.get("SELECT * FROM reply_tracking WHERE admin_msg_id = ?", [adminMsgId], (err, row) => {
                if (err) reject(err);
                resolve(row);
            });
        });
    },

    getMessageContext: (adminMsgId) => {
        return new Promise((resolve, reject) => {
            db.get("SELECT user_id, user_name FROM messages WHERE admin_msg_id = ?", [adminMsgId], (err, row) => {
                if (err) reject(err);
                resolve(row);
            });
        });
    },

    getAllMessages: () => {
        return new Promise((resolve, reject) => {
            db.all("SELECT * FROM messages ORDER BY created_at DESC LIMIT 50", [], (err, rows) => {
                if (err) reject(err);
                resolve(rows);
            });
        });
    },

    cleanupOldData: () => {
        // លុបសារដែលចាស់ជាង 24 ម៉ោង
        db.run("DELETE FROM messages WHERE created_at <= datetime('now', '-1 day')");
        db.run("VACUUM"); // សម្អាតទំហំផ្ទុក
        console.log("♻️ Auto-Cleanup: Deleted old data.");
    }
};