const sqlite3 = require('sqlite3').verbose();

const db = new sqlite3.Database('./tracks.db');

const tracks = [
  {
    title: 'luther (Feat. SZA)',
    artist: 'Kendrick Lamar',
    cover_url: '/tracks/covers/Kendrick Lamar - luther (Feat. SZA).jpg',
    preview_url: '/tracks/Kendrick Lamar - luther (Feat. SZA).mp3',
    full_url: '/tracks/Kendrick Lamar - luther (Feat. SZA).mp3',
    duration: 180
  },
  {
    title: 'Endless Fashion (Feat. Nicki Minaj)',
    artist: 'Lil Uzi Vert',
    cover_url: '/tracks/covers/Lil Uzi Vert - Endless Fashion (Feat. Nicki Minaj).jpg',
    preview_url: '/tracks/Lil Uzi Vert - Endless Fashion (Feat. Nicki Minaj).mp3',
    full_url: '/tracks/Lil Uzi Vert - Endless Fashion (Feat. Nicki Minaj).mp3',
    duration: 180
  },
  {
    title: 'Sorry Bout That',
    artist: 'Yeat',
    cover_url: '/tracks/covers/Yeat - Sorry Bout That.jpg',
    preview_url: '/tracks/Yeat - Sorry Bout That.mp3',
    full_url: '/tracks/Yeat - Sorry Bout That.mp3',
    duration: 180
  }
];

db.serialize(() => {
  tracks.forEach(track => {
    db.run(`INSERT INTO tracks (title, artist, cover_url, preview_url, full_url, duration) VALUES (?, ?, ?, ?, ?, ?)`,
      [track.title, track.artist, track.cover_url, track.preview_url, track.full_url, track.duration]);
  });
  console.log('Tracks populated successfully!');
  db.close();
});
