const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const cors = require('cors');
const axios = require('axios');

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiYWRtaW4iOnRydWUsImlhdCI6MTUxNjIzOTAyMn0.KMUFsIDTnFmyG3nMiGM6H9FNFUROf3wh7SmqJp-QV30'; // Use environment variable

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static('public'));

// Database setup
const db = new sqlite3.Database('./music_tinder.db');

// Initialize database tables
db.serialize(() => {
  db.run(`CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE,
    email TEXT UNIQUE,
    password TEXT
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS preferences (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    track_id TEXT,
    track_name TEXT,
    artist_name TEXT,
    album_image TEXT,
    jamendo_url TEXT,
    FOREIGN KEY (user_id) REFERENCES users (id)
  )`);
});

// Jamendo API configuration
const JAMENDO_API_KEY = process.env.JAMENDO_API_KEY || '749d3bd9';

// Middleware to verify JWT token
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

// Routes

// User registration
app.post('/api/register', async (req, res) => {
  const { username, email, password } = req.body;

  try {
    // Check if user already exists
    db.get('SELECT * FROM users WHERE username = ? OR email = ?', [username, email], async (err, row) => {
      if (err) return res.status(500).json({ error: 'Database error' });
      if (row) return res.status(400).json({ error: 'User already exists' });

      // Hash password
      const hashedPassword = await bcrypt.hash(password, 10);

      // Insert new user
      db.run('INSERT INTO users (username, email, password) VALUES (?, ?, ?)', [username, email, hashedPassword], function(err) {
        if (err) return res.status(500).json({ error: 'Failed to create user' });
        res.status(201).json({ message: 'User created successfully' });
      });
    });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// User login
app.post('/api/login', (req, res) => {
  const { username, email, password } = req.body;

  const query = email ? 'SELECT * FROM users WHERE email = ?' : 'SELECT * FROM users WHERE username = ?';
  const param = email || username;

  db.get(query, [param], async (err, user) => {
    if (err) return res.status(500).json({ error: 'Database error' });
    if (!user) return res.status(400).json({ error: 'User not found' });

    const validPassword = await bcrypt.compare(password, user.password);
    if (!validPassword) return res.status(400).json({ error: 'Invalid password' });

    const token = jwt.sign({ id: user.id, username: user.username }, JWT_SECRET);
    res.json({ token, user: { id: user.id, username: user.username, email: user.email } });
  });
});

// Get random tracks from Jamendo
app.get('/api/tracks', authenticateToken, async (req, res) => {
  try {
    const response = await axios.get(`https://api.jamendo.com/v3.0/tracks/?client_id=${JAMENDO_API_KEY}&format=json&limit=10&include=musicinfo&audioformat=mp32`);
    res.json(response.data.results);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch tracks' });
  }
});

// Add track to preferences
app.post('/api/preferences', authenticateToken, (req, res) => {
  const { track_id, track_name, artist_name, album_image, jamendo_url } = req.body;
  const user_id = req.user.id;

  db.run('INSERT INTO preferences (user_id, track_id, track_name, artist_name, album_image, jamendo_url) VALUES (?, ?, ?, ?, ?, ?)',
    [user_id, track_id, track_name, artist_name, album_image, jamendo_url], function(err) {
      if (err) return res.status(500).json({ error: 'Failed to save preference' });
      res.status(201).json({ message: 'Preference saved' });
    });
});

// Get user preferences
app.get('/api/preferences', authenticateToken, (req, res) => {
  const user_id = req.user.id;

  db.all('SELECT * FROM preferences WHERE user_id = ?', [user_id], (err, rows) => {
    if (err) return res.status(500).json({ error: 'Failed to fetch preferences' });
    res.json(rows);
  });
});

// Remove preference
app.delete('/api/preferences/:id', authenticateToken, (req, res) => {
  const preference_id = req.params.id;
  const user_id = req.user.id;

  db.run('DELETE FROM preferences WHERE id = ? AND user_id = ?', [preference_id, user_id], function(err) {
    if (err) return res.status(500).json({ error: 'Failed to remove preference' });
    res.json({ message: 'Preference removed' });
  });
});

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
