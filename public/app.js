class MusicTinder {
    constructor() {
        this.token = localStorage.getItem('token');
        this.currentTrack = null;
        this.audio = new Audio();
        this.volume = 0.5;
        this.isPlaying = false;
        this.tracks = [];
        this.currentTrackIndex = 0;

        this.init();
    }

    init() {
        if (this.token) {
            this.showMain();
            this.loadTracks();
        } else {
            this.showAuth();
        }

        this.setupEventListeners();
        this.setupGestures();
    }

    setupEventListeners() {
        // Auth tabs
        document.getElementById('login-tab').addEventListener('click', () => this.switchAuthTab('login'));
        document.getElementById('register-tab').addEventListener('click', () => this.switchAuthTab('register'));

        // Auth form
        document.getElementById('auth-form').addEventListener('submit', (e) => this.handleAuth(e));

        // Main buttons
        document.getElementById('logout-btn').addEventListener('click', () => this.logout());
        document.getElementById('preferences-btn').addEventListener('click', () => this.showPreferences());

        // Preferences modal
        document.querySelector('.close').addEventListener('click', () => this.hidePreferences());

        // Play/pause button
        document.getElementById('play-pause-btn').addEventListener('click', () => this.togglePlayPause());
    }

    setupGestures() {
        const card = document.getElementById('track-card');
        const hammer = new Hammer(card);

        // Swipe gestures
        hammer.on('swipeleft', () => this.dislikeTrack());
        hammer.on('swiperight', () => this.likeTrack());
        hammer.on('swipeup', () => this.increaseVolume());
        hammer.on('swipedown', () => this.decreaseVolume());

        // Double tap
        hammer.on('doubletap', () => this.togglePlayPause());
    }

    switchAuthTab(tab) {
        const loginTab = document.getElementById('login-tab');
        const registerTab = document.getElementById('register-tab');
        const emailInput = document.getElementById('email');
        const submitBtn = document.querySelector('#auth-form button');

        if (tab === 'login') {
            loginTab.classList.add('active');
            registerTab.classList.remove('active');
            emailInput.style.display = 'block';
            submitBtn.textContent = 'Login';
        } else {
            registerTab.classList.add('active');
            loginTab.classList.remove('active');
            emailInput.style.display = 'block';
            submitBtn.textContent = 'Register';
        }
    }

    async handleAuth(e) {
        e.preventDefault();

        const username = document.getElementById('username').value;
        const email = document.getElementById('email').value;
        const password = document.getElementById('password').value;
        const isLogin = document.getElementById('login-tab').classList.contains('active');

        const endpoint = isLogin ? '/api/login' : '/api/register';
        const body = isLogin ? { username: username || email, password } : { username, email, password };

        try {
            const response = await fetch(endpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body)
            });

            const data = await response.json();

            if (response.ok) {
                this.token = data.token;
                localStorage.setItem('token', this.token);
                this.showMain();
                this.loadTracks();
            } else {
                this.showAuthMessage(data.error);
            }
        } catch (error) {
            this.showAuthMessage('Network error');
        }
    }

    showAuthMessage(message) {
        const messageEl = document.getElementById('auth-message');
        messageEl.textContent = message;
        setTimeout(() => messageEl.textContent = '', 3000);
    }

    showAuth() {
        document.getElementById('auth').classList.remove('hidden');
        document.getElementById('main').classList.add('hidden');
    }

    showMain() {
        document.getElementById('auth').classList.add('hidden');
        document.getElementById('main').classList.remove('hidden');
    }

    logout() {
        this.token = null;
        localStorage.removeItem('token');
        this.audio.pause();
        this.showAuth();
    }

    async loadTracks() {
        try {
            const response = await fetch('/api/tracks', {
                headers: { 'Authorization': `Bearer ${this.token}` }
            });

            if (response.ok) {
                this.tracks = await response.json();
                this.showNextTrack();
            } else if (response.status === 401) {
                this.logout();
            }
        } catch (error) {
            console.error('Failed to load tracks:', error);
        }
    }

    showNextTrack() {
        if (this.currentTrackIndex >= this.tracks.length) {
            this.currentTrackIndex = 0;
            this.loadTracks();
            return;
        }

        this.currentTrack = this.tracks[this.currentTrackIndex];
        this.currentTrackIndex++;

        document.getElementById('track-name').textContent = this.currentTrack.name;
        document.getElementById('artist-name').textContent = this.currentTrack.artist_name;
        document.getElementById('album-image').src = this.currentTrack.image || 'https://via.placeholder.com/200x200?text=No+Image';

        this.audio.src = this.currentTrack.audio;
        this.audio.volume = this.volume;
        this.audio.loop = true; // Loop the 30-second snippet
        this.audio.addEventListener('loadedmetadata', () => {
            const startTime = this.currentTrack.duration ? Math.max(0, this.currentTrack.duration - 30) : 0;
            this.audio.currentTime = startTime;
            this.audio.play();
            this.isPlaying = true;
            this.updatePlayPauseButton();
        });

        // Auto-advance after 30 seconds regardless of user action
        this.autoAdvanceTimeout = setTimeout(() => {
            this.showNextTrack();
        }, 30000);
    }

    likeTrack() {
        clearTimeout(this.autoAdvanceTimeout);
        this.savePreference();
        this.animateCard('right');
        setTimeout(() => this.showNextTrack(), 300);
    }

    dislikeTrack() {
        clearTimeout(this.autoAdvanceTimeout);
        this.animateCard('left');
        setTimeout(() => this.showNextTrack(), 300);
    }

    async savePreference() {
        if (!this.currentTrack) return;

        try {
            await fetch('/api/preferences', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${this.token}`
                },
        body: JSON.stringify({
                    track_id: this.currentTrack.id,
                    track_name: this.currentTrack.name,
                    artist_name: this.currentTrack.artist_name,
                    album_image: this.currentTrack.image
                })
            });
        } catch (error) {
            console.error('Failed to save preference:', error);
        }
    }

    animateCard(direction) {
        const card = document.getElementById('track-card');
        card.classList.add(direction === 'left' ? 'swipe-left' : 'swipe-right');
        setTimeout(() => {
            card.classList.remove('swipe-left', 'swipe-right');
        }, 300);
    }

    increaseVolume() {
        this.volume = Math.min(1, this.volume + 0.1);
        this.audio.volume = this.volume;
        this.updateVolumeDisplay();
    }

    decreaseVolume() {
        this.volume = Math.max(0, this.volume - 0.1);
        this.audio.volume = this.volume;
        this.updateVolumeDisplay();
    }

    updateVolumeDisplay() {
        const volumePercent = Math.round(this.volume * 100);
        document.getElementById('volume-level').textContent = `🔊 ${volumePercent}%`;
    }

    togglePlayPause() {
        if (this.isPlaying) {
            this.audio.pause();
        } else {
            this.audio.play();
        }
        this.isPlaying = !this.isPlaying;
        this.updatePlayPauseButton();
    }

    updatePlayPauseButton() {
        const btn = document.getElementById('play-pause-btn');
        btn.textContent = this.isPlaying ? '⏸️' : '▶️';
    }

    async showPreferences() {
        const modal = document.getElementById('preferences-modal');
        const list = document.getElementById('preferences-list');

        try {
            const response = await fetch('/api/preferences', {
                headers: { 'Authorization': `Bearer ${this.token}` }
            });

            if (response.ok) {
                const preferences = await response.json();
                list.innerHTML = preferences.map(pref => `
                    <div class="preference-item">
                        <div>
                            <strong>${pref.track_name}</strong> by ${pref.artist_name}
                            <br>
                            <a href="${pref.hitmotop_url}" target="_blank">Listen on Hitmotop</a>
                        </div>
                        <button onclick="app.removePreference(${pref.id})">Remove</button>
                    </div>
                `).join('');
            }
        } catch (error) {
            console.error('Failed to load preferences:', error);
        }

        modal.classList.remove('hidden');
    }

    hidePreferences() {
        document.getElementById('preferences-modal').classList.add('hidden');
    }

    async removePreference(id) {
        try {
            await fetch(`/api/preferences/${id}`, {
                method: 'DELETE',
                headers: { 'Authorization': `Bearer ${this.token}` }
            });
            this.showPreferences(); // Refresh the list
        } catch (error) {
            console.error('Failed to remove preference:', error);
        }
    }
}

// Initialize the app
const app = new MusicTinder();
