require('dotenv').config();
const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const cors = require('cors');
const path = require('path');
const axios = require('axios');
const TelegramBot = require('node-telegram-bot-api');

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET;
const JAMENDO_CLIENT_ID = process.env.JAMENDO_CLIENT_ID;
const TELEGRAM_TOKEN = process.env.TELEGRAM_TOKEN;
const WEBAPP_URL = process.env.WEBAPP_URL;

if (!TELEGRAM_TOKEN) {
    console.error('ОШИБКА: TELEGRAM_TOKEN не задан в .env файле!');
}

const bot = new TelegramBot(TELEGRAM_TOKEN || 'dummy_token', { polling: !!TELEGRAM_TOKEN });

let tracksCache = null;
let lastCacheTime = 0;
const CACHE_DURATION = 10 * 60 * 1000;

const dbPath = process.env.DATABASE_PATH || path.join(__dirname, 'music_tinder.db');
const db = new sqlite3.Database(dbPath);

app.use(cors());
app.use(express.json());
app.use(express.static('public'));

db.serialize(() => {
    db.run(`CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT, 
        username TEXT UNIQUE, 
        email TEXT UNIQUE, 
        password TEXT,
        telegram_id TEXT UNIQUE
    )`);
    db.run(`CREATE TABLE IF NOT EXISTS preferences (
        id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, track_id TEXT, 
        track_name TEXT, artist_name TEXT, album_image TEXT, youtube_url TEXT, liked INTEGER DEFAULT 1)`);
});

const mainMenuKeyboard = {
    reply_markup: {
        keyboard: [
            [{ text: "❤️ Мои лайки" }, { text: "📖 Руководство" }],
            [{ text: "🆘 Поддержка" }]
        ],
        resize_keyboard: true
    }
};

bot.onText(/\/start/, (msg) => {
    const chatId = msg.chat.id;
    bot.sendMessage(chatId, "Добро пожаловать в Music Tinder!🎧\nНаходи новую музыку простыми свайпами!\nТы можешь войти в приложение через кнопку внизу экрана или воспользоваться меню)", mainMenuKeyboard);
});

bot.on('message', (msg) => {
    const chatId = msg.chat.id;
    const text = msg.text;

    if (text === "/start") return; 

    if (text === "❤️ Мои лайки") {
        db.get('SELECT id FROM users WHERE telegram_id = ?', [String(chatId)], (err, user) => {
            if (!user) {
                return bot.sendMessage(chatId, "Сначала зайди в приложение через Telegram, чтобы я мог найти твои лайки!");
            }
            db.all('SELECT track_name, artist_name, youtube_url FROM preferences WHERE user_id = ? AND liked = 1', [user.id], (err, rows) => {
                if (!rows || rows.length === 0) {
                    return bot.sendMessage(chatId, "У тебя пока нет лайкнутых треков. Время что-нибудь послушать!");
                }
                let response = "🌟 *Твои любимые треки:*\n\n";
                rows.slice(0, 15).forEach(row => {
                    const vkUrl = `https://vk.com/audio?q=${encodeURIComponent(row.artist_name + ' ' + row.track_name)}`;
                    response += `• [${row.artist_name} - ${row.track_name}](${vkUrl})\n`;
                });
                if (rows.length > 15) response += `\n...и еще ${rows.length - 15} треков.`;
                bot.sendMessage(chatId, response, { parse_mode: 'Markdown', disable_web_page_preview: true });
            });
        });
    } else if (text === "📖 Руководство") {
        const guide = "📝 *Руководство пользователя:*\n\n" +
            "1. Запусти приложение через кнопку Mini App в меню.\n" +
            "2. Авторизуйся через Telegram (это произойдет автоматически).\n" +
            "3. Слушай 30-секундные превью треков.\n" +
            "4. *Свайп вправо:* добавить в 'Мне нравится'.\n" +
            "5. *Свайп влево:* больше не показывать этот трек.\n" +
            "6. Кнопка 'Пауза' остановит музыку.\n" +
            "7. Все лайки сохраняются в твоем профиле!";
        bot.sendMessage(chatId, guide, { parse_mode: 'Markdown' });
    } else if (text === "🆘 Поддержка") {
        bot.sendMessage(chatId, "Случилась проблема? Напиши нашему администратору: @ReWTab 👨‍💻\nМы обязательно поможем!");
    } else if (text) {
        bot.sendMessage(chatId, "Извини, я понимаю только команды из меню ниже. Воспользуйся кнопками для навигации! 👇");
    }
});



const authenticateToken = (req, res, next) => {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];
    if (!token) return res.sendStatus(401);
    jwt.verify(token, JWT_SECRET, (err, user) => {
        if (err) return res.sendStatus(403);
        req.user = user;
        next();
    });
};

app.post('/api/auth/telegram', async (req, res) => {
    const { telegram_id, username, first_name } = req.body;
    if (!telegram_id) return res.status(400).json({ error: 'No Telegram ID' });

    db.get('SELECT * FROM users WHERE telegram_id = ?', [String(telegram_id)], async (err, user) => {
        if (user) {
            const token = jwt.sign({ id: user.id, username: user.username }, JWT_SECRET);
            return res.json({ token });
        } else {
            const finalUsername = username || first_name || `user_${telegram_id}`;
            db.run('INSERT INTO users (username, telegram_id) VALUES (?, ?)', [finalUsername, String(telegram_id)], function(err) {
                if (err) return res.status(400).json({ error: 'Fail to create user' });
                const token = jwt.sign({ id: this.lastID, username: finalUsername }, JWT_SECRET);
                res.status(201).json({ token });
            });
        }
    });
});

app.post('/api/register', async (req, res) => {
    const { username, email, password } = req.body;
    if (!username || !email || !password) return res.status(400).json({ error: 'Все поля обязательны' });
    if (password.length < 8) return res.status(400).json({ error: 'Пароль должен быть не менее 8 символов' });
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
    if (!emailRegex.test(email)) return res.status(400).json({ error: 'Некорректный формат почты' });
    try {
        const hash = await bcrypt.hash(password, 10);
        db.run('INSERT INTO users (username, email, password) VALUES (?, ?, ?)', [username, email, hash], function(err) {
            if (err) return res.status(400).json({ error: 'Пользователь уже существует' });
            const token = jwt.sign({ id: this.lastID, username: username }, JWT_SECRET);
            res.status(201).json({ token });
        });
    } catch (e) { res.status(500).json({ error: 'Ошибка сервера' }); }
});

app.post('/api/login', (req, res) => {
    const { username, password } = req.body;
    db.get('SELECT * FROM users WHERE username = ? OR email = ?', [username, username], async (err, user) => {
        if (user && user.password && await bcrypt.compare(password, user.password)) {
            const token = jwt.sign({ id: user.id, username: user.username }, JWT_SECRET);
            res.json({ token });
        } else res.status(400).json({ error: 'Неверные данные' });
    });
});

const emergencyTracks = [
    { id: 'em-1', title: 'Chill Night', artist: 'Lofi Vibes', image: 'https://images.unsplash.com/photo-1459749411177-042180ce673c?w=300&h=300&fit=crop', audio: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3' },
    { id: 'em-2', title: 'Neon City', artist: 'Synthwave Boy', image: 'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?w=300&h=300&fit=crop', audio: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-2.mp3' },
    { id: 'em-3', title: 'Deep Ocean', artist: 'Nature Sounds', image: 'https://images.unsplash.com/photo-1518837695005-2083093ee35b?w=300&h=300&fit=crop', audio: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-3.mp3' },
    { id: 'em-4', title: 'Forest Walk', artist: 'Nature Sounds', image: 'https://images.unsplash.com/photo-1441974231531-c6227db76b6e?w=300&h=300&fit=crop', audio: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-4.mp3' },
    { id: 'em-5', title: 'Street Lights', artist: 'Urban Beats', image: 'https://images.unsplash.com/photo-1477959858617-67f85cf4f1df?w=300&h=300&fit=crop', audio: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-8.mp3' },
    { id: 'em-6', title: 'Mountain Peak', artist: 'Ambient Chill', image: 'https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?w=300&h=300&fit=crop', audio: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-10.mp3' },
    { id: 'em-7', title: 'Rainy Cafe', artist: 'Jazz Focus', image: 'https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?w=300&h=300&fit=crop', audio: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-12.mp3' },
    { id: 'em-8', title: 'Summer Breeze', artist: 'Tropical House', image: 'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?w=300&h=300&fit=crop', audio: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-13.mp3' },
    { id: 'em-9', title: 'Morning Dew', artist: 'Acoustic Soul', image: 'https://images.unsplash.com/photo-1500382017468-9049fed747ef?w=300&h=300&fit=crop', audio: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-14.mp3' },
    { id: 'em-10', title: 'Night Drive', artist: 'Midnight Ride', image: 'https://images.unsplash.com/photo-1492144534655-ae79c964c9d7?w=300&h=300&fit=crop', audio: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-16.mp3' }
];

app.get('/api/tracks', authenticateToken, async (req, res) => {
    const showAll = req.query.all === 'true';
    try {
        const preferred = await new Promise(r => db.all('SELECT track_id FROM preferences WHERE user_id = ?', [req.user.id], (e, rows) => r(rows ? rows.map(i => String(i.track_id)) : [])));
        let results = [];
        const now = Date.now();
        if (tracksCache && (now - lastCacheTime < CACHE_DURATION)) {
            results = tracksCache;
        } else {
            try {
                const response = await axios.get(`https://api.jamendo.com/v3.0/tracks/?client_id=${JAMENDO_CLIENT_ID}&format=json&limit=50&speed=high&vocalinstrumental=vocal&include=musicinfo&order=popularity_week`, { timeout: 8000 });
                results = response.data.results.map(t => formatTrack(t));
                results.sort(() => Math.random() - 0.5);
                tracksCache = results;
                lastCacheTime = now;
            } catch (e) {
                results = emergencyTracks.map(t => ({
                    id: String(t.id), name: t.title, artist_name: t.artist,
                    image: `/api/image-proxy?url=${encodeURIComponent(t.image)}`,
                    audio: `/api/audio?url=${encodeURIComponent(t.audio)}&id=${t.id}`,
                    shareurl: `https://vk.com/audio?q=${encodeURIComponent(t.artist + ' - ' + t.title)}`
                }));
            }
        }
        const filtered = showAll ? results : results.filter(t => !preferred.includes(t.id));
        res.json({ results: filtered });
    } catch (e) { res.status(500).send('Error'); }
});

function formatTrack(t) {
    return {
        id: String(t.id), 
        name: t.name, 
        artist_name: t.artist_name,
        image: `/api/image-proxy?url=${encodeURIComponent(t.album_image || t.image || '')}`,
        audio: `/api/audio?url=${encodeURIComponent(t.audio)}`,
        shareurl: `https://vk.com/audio?q=${encodeURIComponent(t.artist_name + ' - ' + t.name)}`
    };
}

app.get('/api/audio', async (req, res) => {
    const audioUrl = req.query.url;
    if (!audioUrl) return res.status(400).send('No URL');
    try {
        const response = await axios({ method: 'get', url: audioUrl, responseType: 'stream', timeout: 20000 });
        res.setHeader('Content-Type', 'audio/mpeg');
        res.setHeader('Cache-Control', 'public, max-age=3600');
        response.data.pipe(res);
    } catch (e) { res.status(500).send('Audio error'); }
});

const cache = new Map();
app.get('/api/image-proxy', async (req, res) => {
    const url = req.query.url;
    if (!url) return res.sendStatus(400);
    if (cache.has(url)) {
        res.setHeader('Content-Type', 'image/jpeg');
        res.setHeader('Cache-Control', 'public, max-age=86400');
        return res.send(cache.get(url));
    }
    try {
        const response = await axios({ method: 'get', url, responseType: 'arraybuffer', timeout: 5000 });
        const buffer = Buffer.from(response.data, 'binary');
        if (cache.size > 500) cache.clear();
        cache.set(url, buffer);
        res.setHeader('Content-Type', 'image/jpeg');
        res.setHeader('Cache-Control', 'public, max-age=86400');
        res.send(buffer);
    } catch (e) { res.redirect('https://img.freepik.com/free-vector/music-note-icon-vector-gradient-remix-style_53876-161438.jpg'); }
});

app.post('/api/preferences', authenticateToken, (req, res) => {
    const { track_id, track_name, artist_name, album_image, shareurl } = req.body;
    db.get('SELECT id, liked FROM preferences WHERE user_id = ? AND track_id = ?', [req.user.id, track_id], (err, row) => {
        if (row) {
            if (row.liked === 1) return res.status(200).json({ message: 'OK' });
            db.run('UPDATE preferences SET liked = 1 WHERE id = ?', [row.id], () => res.sendStatus(200));
        } else {
            db.run('INSERT INTO preferences (user_id, track_id, track_name, artist_name, album_image, youtube_url, liked) VALUES (?, ?, ?, ?, ?, ?, 1)',
                [req.user.id, track_id, track_name, artist_name, album_image, shareurl], () => res.sendStatus(201));
        }
    });
});

app.post('/api/dislike', authenticateToken, (req, res) => {
    const { track_id, track_name, artist_name, album_image, shareurl } = req.body;
    db.get('SELECT id FROM preferences WHERE user_id = ? AND track_id = ?', [req.user.id, track_id], (err, row) => {
        if (row) db.run('UPDATE preferences SET liked = 0 WHERE id = ?', [row.id], () => res.sendStatus(200));
        else db.run('INSERT INTO preferences (user_id, track_id, track_name, artist_name, album_image, youtube_url, liked) VALUES (?, ?, ?, ?, ?, ?, 0)',
                [req.user.id, track_id, track_name, artist_name, album_image, shareurl], () => res.sendStatus(201));
    });
});

app.get('/api/preferences', authenticateToken, (req, res) => {
    db.all('SELECT * FROM preferences WHERE user_id = ? AND liked = 1 GROUP BY track_id ORDER BY id DESC', [req.user.id], (err, rows) => {
        if (err) return res.status(500).json({ error: 'DB error' });
        res.json(rows || []);
    });
});

app.delete('/api/preferences/:id', authenticateToken, (req, res) => {
    db.run('DELETE FROM preferences WHERE id = ? AND user_id = ?', [req.params.id, req.user.id], () => res.sendStatus(200));
});

app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
