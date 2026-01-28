class MusicTinder {
    constructor() {
        this.token = localStorage.getItem('token');
        this.currentTrack = null;
        this.audio = new Audio();
        this.audio.preload = 'auto';
        this.audio.loop = true;
        
        this.nextAudio = new Audio();
        this.nextAudio.preload = 'auto';

        this.startTime = 0;
        
        const timeLimitCheck = (player) => {
            if (player.currentTime >= this.startTime + 30) {
                player.currentTime = this.startTime;
            }
        };
        this.audio.addEventListener('timeupdate', () => timeLimitCheck(this.audio));
        this.nextAudio.addEventListener('timeupdate', () => timeLimitCheck(this.nextAudio));
        
        this.isPlaying = false;
        this.tracks = [];
        this.currentTrackIndex = 0;
        this.hasUserGesture = false;
        this.isTelegramUser = false;
        
        this.card = null;
        this.isDragging = false;
        this.startX = 0;
        this.currentX = 0;
        this.SWIPE_THRESHOLD = 100;

        this.init();
    }

    async init() {
        this.card = document.getElementById('track-card');
        this.cardOverlay = document.getElementById('track-card')?.querySelector('.card-overlay') || document.getElementById('card-overlay');
        this.sheet = document.getElementById('bottom-sheet');
        this.overlay = document.getElementById('sheet-overlay');
        
        // Определяем, являемся ли мы пользователем Telegram
        this.isTelegramUser = window.Telegram && window.Telegram.WebApp && window.Telegram.WebApp.platform !== 'unknown';

        if (this.isTelegramUser) {
            document.body.classList.add('tg-app');
            window.Telegram.WebApp.ready();
            window.Telegram.WebApp.expand();
            
            window.Telegram.WebApp.setHeaderColor('secondary_bg_color');
            window.Telegram.WebApp.setBackgroundColor('secondary_bg_color');

            if (window.Telegram.WebApp.disableVerticalSwipes) {
                window.Telegram.WebApp.disableVerticalSwipes();
            }
        }

        this.setupEventListeners();
        this.setupGestures();
        this.setupBottomSheet();

        if (this.isTelegramUser && window.Telegram.WebApp.initDataUnsafe.user) {
            const tgUser = window.Telegram.WebApp.initDataUnsafe.user;
            await this.loginViaTelegram(tgUser);
        } else {
            if (this.token) {
                this.loadState();
                this.showWelcomeScreen();
            }
            else this.showAuth();
        }
    }

    saveState() {
        if (!this.token) return;
        const state = {
            tracks: this.tracks,
            currentTrackIndex: this.currentTrackIndex,
            timestamp: Date.now()
        };
        localStorage.setItem(`music_tinder_state_${this.token}`, JSON.stringify(state));
    }

    loadState() {
        if (!this.token) return;
        const saved = localStorage.getItem(`music_tinder_state_${this.token}`);
        if (saved) {
            try {
                const state = JSON.parse(saved);
                // Если состояние старше 24 часов, не загружаем его
                if (Date.now() - state.timestamp < 24 * 60 * 60 * 1000) {
                    this.tracks = state.tracks;
                    this.currentTrackIndex = state.currentTrackIndex;
                    return true;
                }
            } catch (e) {
                console.error('Error loading state');
            }
        }
        return false;
    }

    async loginViaTelegram(tgUser) {
        try {
            const res = await fetch('/api/auth/telegram', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    telegram_id: tgUser.id,
                    username: tgUser.username,
                    first_name: tgUser.first_name
                })
            });
            const data = await res.json();
            if (res.ok) {
                this.token = data.token;
                this.isTelegramUser = true;
                localStorage.setItem('token', this.token);
                this.showWelcomeScreen();
            } else {
                console.error('TG Auth error:', data.error);
                this.showAuth();
            }
        } catch (e) {
            console.error('TG Auth network error');
            this.showAuth();
        }
    }

    setupBottomSheet() {
        const hammer = new window.Hammer(this.sheet);
        hammer.get('pan').set({ direction: window.Hammer.DIRECTION_VERTICAL });
        hammer.on('panup', () => this.openBottomSheet());
        hammer.on('pandown', () => this.closeBottomSheet());
        document.querySelector('.sheet-handle').onclick = () => this.toggleBottomSheet();
        this.overlay.onclick = () => this.closeBottomSheet();
    }

    toggleBottomSheet() {
        if (this.sheet.classList.contains('open')) this.closeBottomSheet();
        else this.openBottomSheet();
    }

    openBottomSheet() {
        this.sheet.classList.add('open');
        this.overlay.classList.remove('hidden');
    }

    closeBottomSheet() {
        this.sheet.classList.remove('open');
        this.overlay.classList.add('hidden');
    }

    setupEventListeners() {
        document.getElementById('login-tab').addEventListener('click', () => this.switchAuthTab('login'));
        document.getElementById('register-tab').addEventListener('click', () => this.switchAuthTab('register'));
        document.getElementById('auth-form').addEventListener('submit', (e) => this.handleAuth(e));
        document.getElementById('logout-btn').addEventListener('click', () => this.logout());
        document.getElementById('preferences-btn').addEventListener('click', () => this.showPreferences());
        document.querySelector('.close').addEventListener('click', () => this.hidePreferences());
        document.getElementById('play-pause-btn').addEventListener('click', () => this.togglePlayPause());
        document.getElementById('start-btn').addEventListener('click', () => {
            this.hasUserGesture = true;
            this.hideWelcomeScreen();
            this.showMain();
            this.loadTracks();
        });
    }

    switchAuthTab(tab) {
        const isLogin = tab === 'login';
        document.getElementById('login-tab').classList.toggle('active', isLogin);
        document.getElementById('register-tab').classList.toggle('active', !isLogin);
        const slider = document.getElementById('tab-slider');
        if (slider) slider.style.transform = isLogin ? 'translateX(0)' : 'translateX(100%)';
        const emailInput = document.getElementById('email');
        emailInput.style.display = isLogin ? 'none' : 'block';
        emailInput.required = !isLogin;
        document.querySelector('#auth-form button').textContent = isLogin ? 'Войти' : 'Создать аккаунт';
        const msg = document.getElementById('auth-message');
        if (msg) msg.classList.add('hidden');
    }

    showAuthError(text) {
        const msg = document.getElementById('auth-message');
        if (msg) {
            msg.textContent = text;
            msg.classList.remove('hidden');
        }
    }

    setupGestures() {
        const hammer = new window.Hammer(this.card);
        hammer.get('pan').set({ direction: window.Hammer.DIRECTION_HORIZONTAL, threshold: 5 });
        hammer.on('doubletap', (e) => e.preventDefault());

        hammer.on('panstart', (e) => {
            this.isDragging = true;
            this.card.style.transition = 'none';
            if (e.srcEvent) e.srcEvent.preventDefault();
        });

        hammer.on('panmove', (e) => {
            if (!this.isDragging) return;
            if (e.srcEvent) e.srcEvent.preventDefault();
            
            this.currentX = e.deltaX;
            const rotation = this.currentX / 20;
            this.card.style.transform = `translateX(${this.currentX}px) rotate(${rotation}deg)`;
            
            // Настройка прозрачности оверлея (лайк/дизлайк)
            const opacity = Math.min(Math.abs(this.currentX) / 100, 0.6);
            if (this.currentX > 0) {
                this.cardOverlay.style.backgroundColor = 'rgba(0, 210, 255, 0.4)';
            } else {
                this.cardOverlay.style.backgroundColor = 'rgba(255, 71, 87, 0.4)';
            }
            this.cardOverlay.style.opacity = opacity;
        });

        hammer.on('panend', (e) => {
            if (!this.isDragging) return;
            this.isDragging = false;
            
            if (Math.abs(this.currentX) > this.SWIPE_THRESHOLD) {
                const direction = this.currentX > 0 ? 1 : -1;
                this.card.style.transition = 'transform 0.4s cubic-bezier(0.32, 0.72, 0, 1), opacity 0.3s ease';
                this.card.style.transform = `translateX(${direction * 1000}px) rotate(${direction * 45}deg)`;
                this.card.style.opacity = '0';
                
                if (direction > 0) this.likeTrack();
                else this.dislikeTrack();
            } else {
                // Возвращаем карточку в центр, если свайп был коротким
                this.card.style.transition = 'transform 0.4s cubic-bezier(0.175, 0.885, 0.32, 1.275)';
                this.card.style.transform = 'translateX(0) rotate(0)';
                this.cardOverlay.style.opacity = 0;
            }
            this.currentX = 0;
        });
    }

    async handleAuth(e) {
        e.preventDefault();
        const username = document.getElementById('username').value;
        const email = document.getElementById('email').value;
        const password = document.getElementById('password').value;
        const isLogin = document.getElementById('login-tab').classList.contains('active');
        if (!isLogin) {
            if (password.length < 8) return this.showAuthError('Пароль должен содержать минимум 8 символов');
            const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
            if (!emailRegex.test(email)) return this.showAuthError('Введите корректный email (например: example@mail.ru)');
        }
        const endpoint = isLogin ? '/api/login' : '/api/register';
        const body = isLogin ? { username, password } : { username, email, password };
        try {
            const res = await fetch(endpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body)
            });
            const data = await res.json();
            if (res.ok) {
                this.token = data.token;
                localStorage.setItem('token', this.token);
                this.showWelcomeScreen();
            } else this.showAuthError(data.error);
        } catch (err) { this.showAuthError('Ошибка сети'); }
    }

    showAuth() {
        document.getElementById('auth').style.display = 'block';
        document.getElementById('auth').classList.add('show-auth');
        document.getElementById('auth').classList.remove('hidden');
        document.getElementById('welcome-screen').classList.add('hidden');
        document.getElementById('main').classList.add('hidden');
        this.switchAuthTab('login');
    }

    showWelcomeScreen() {
        document.getElementById('auth').classList.add('hidden');
        document.getElementById('main').classList.add('hidden');
        document.getElementById('welcome-screen').classList.remove('hidden');
    }

    hideWelcomeScreen() { document.getElementById('welcome-screen').classList.add('hidden'); }
    showMain() { document.getElementById('main').classList.remove('hidden'); }

    logout() {
        const oldToken = this.token;
        this.token = null;
        localStorage.removeItem('token');
        if (oldToken) {
            localStorage.removeItem(`music_tinder_state_${oldToken}`);
        }
        
        // Полная остановка всей музыки
        this.audio.pause();
        this.audio.src = "";
        this.nextAudio.pause();
        this.nextAudio.src = "";
        this.isPlaying = false;
        this.updatePlayPauseButton();
        
        if (this.isTelegramUser && window.Telegram && window.Telegram.WebApp) {
            window.Telegram.WebApp.close();
        } else {
            this.showAuth();
        }
    }

    async loadTracks(forceAll = false) {
        try {
            if (!forceAll && this.tracks.length > 0 && this.currentTrackIndex < this.tracks.length) {
                this.showNextTrack();
                this.preloadAssets(this.currentTrackIndex, 10);
                return;
            }

            const url = forceAll ? '/api/tracks?all=true' : '/api/tracks';
            const res = await fetch(url, { headers: { 'Authorization': `Bearer ${this.token}` } });
            const data = await res.json();
            if (res.ok) {
                this.tracks = data.results;
                this.currentTrackIndex = 0;
                this.saveState();
                this.showNextTrack();
                this.preloadAssets(0, 10);
            }
        } catch (err) { console.error(err); }
    }

    preloadAssets(startIndex, count) {
        for (let i = startIndex; i < startIndex + count && i < this.tracks.length; i++) {
            const img = new Image();
            img.src = this.tracks[i].image;
        }
    }

    showNextTrack() {
        this.card.style.transition = 'none';
        this.card.style.transform = 'translateY(-50px) scale(0.9)';
        this.card.style.opacity = '0';

        if (!this.tracks.length || this.currentTrackIndex >= this.tracks.length) {
            this.card.innerHTML = `
                <div id="offline-message" class="track-card-content" style="display: flex; flex-direction: column; align-items: center;">
                    <div class="album-cover" style="background: rgba(255,255,255,0.03); display: flex; justify-content: center; align-items: center;">
                        <svg viewBox="0 0 24 24" style="width: 80px; height: 80px; fill: #ffffff; opacity: 0.8;">
                            <path d="M6 2v6h.01L6 8.01 10 12l-4 4 .01.01H6V22h12v-5.99h-.01L18 16l-4-4 4-3.99-.01-.01H18V2h-12zM16 16.5V20H8v-3.5l4-4 4 4zM12 11.5l-4-4V4h8v3.5l-4 4z"/>
                        </svg>
                    </div>
                    <div class="track-info">
                        <h2 style="color: #ffffff; font-weight: 800; font-size: 1.6em; margin-bottom: 8px;">Проект в разработке</h2>
                        <p style="color: #94a3b8; font-size: 0.95em; font-weight: 500; line-height: 1.5;">Подбор треков может работать некорректно.<br>Обновите подбор треков!</p>
                    </div>
                    <div class="controls" style="margin-top: 25px;">
                        <button id="reload-offline-btn" style="width: 70px; height: 70px; background: #ffffff; color: #0f172a; border: none; border-radius: 24px; cursor: pointer; display: flex; justify-content: center; align-items: center; margin: 0 auto; box-shadow: 0 10px 20px rgba(0, 0, 0, 0.2); transition: all 0.3s cubic-bezier(0.32, 0.72, 0, 1);">
                            <svg viewBox="0 0 24 24" style="width: 30px; height: 30px; fill: currentColor;"><path d="M17.65 6.35C16.2 4.9 14.21 4 12 4c-4.42 0-7.99 3.58-7.99 8s3.57 8 7.99 8c3.73 0 6.84-2.55 7.73-6h-2.08c-.82 2.33-3.07 4-5.65 4-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z"/></svg>
                        </button>
                    </div>
                </div>
            `;
            const reloadBtn = document.getElementById('reload-offline-btn');
            if (reloadBtn) {
                reloadBtn.onmouseenter = (e) => e.target.style.transform = 'scale(1.1) rotate(-3deg)';
                reloadBtn.onmouseleave = (e) => e.target.style.transform = 'scale(1) rotate(0)';
                reloadBtn.onclick = (e) => { e.stopPropagation(); this.loadTracks(true); };
            }
            this.audio.pause();
            setTimeout(() => {
                this.card.style.transition = 'transform 0.4s cubic-bezier(0.175, 0.885, 0.32, 1.275), opacity 0.3s ease';
                this.card.style.transform = 'translateY(0) scale(1)';
                this.card.style.opacity = '1';
            }, 50);            
            return;
        }

        if (document.getElementById('offline-message')) {
            this.card.innerHTML = `
                <div id="card-overlay" class="card-overlay"></div>
                <div class="album-cover"><img id="album-image" src="" alt="Album Cover" draggable="false"></div>
                <div class="track-info"><h2 id="track-name">Track Name</h2><p id="artist-name">Artist Name</p></div>
                <div class="controls"><button id="play-pause-btn"><svg viewBox="0 0 24 24"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg></button></div>
            `;
            this.cardOverlay = document.getElementById('card-overlay');
            document.getElementById('play-pause-btn').onclick = () => this.togglePlayPause();
        }
        
        if (this.cardOverlay) {
            this.cardOverlay.style.opacity = 0;
            this.cardOverlay.style.backgroundColor = 'transparent';
        }
        this.card.style.boxShadow = '0 25px 50px -12px rgba(0, 0, 0, 0.5)';
        this.currentTrack = this.tracks[this.currentTrackIndex++];
        this.saveState();
        
        const decodeHTMLEntities = (text) => {
            const textArea = document.createElement('textarea');
            textArea.innerHTML = text;
            return textArea.value;
        };

        document.getElementById('track-name').textContent = decodeHTMLEntities(this.currentTrack.name);
        document.getElementById('artist-name').textContent = decodeHTMLEntities(this.currentTrack.artist_name);
        document.getElementById('album-image').src = this.currentTrack.image;

        setTimeout(() => {
            this.card.style.transition = 'transform 0.4s cubic-bezier(0.175, 0.885, 0.32, 1.275), opacity 0.3s ease';
            this.card.style.transform = 'translateY(0) scale(1)';
            this.card.style.opacity = '1';
        }, 50);

        this.audio.pause();
        if (this.nextAudio.src === this.currentTrack.audio && this.nextAudio.readyState >= 2) {
            const oldAudio = this.audio;
            this.audio = this.nextAudio;
            this.nextAudio = oldAudio;
            this.audio.loop = true;
            this.startTime = this.audio.duration > 40 ? 30 : 0;
            if (this.hasUserGesture) {
                this.audio.play().catch(e => console.warn(e));
                this.isPlaying = true;
                this.updatePlayPauseButton();
            }
        } else {
            this.audio.src = this.currentTrack.audio;
            const onLoaded = () => {
                this.startTime = this.audio.duration > 40 ? 30 : 0;
                this.audio.currentTime = this.startTime;
                if (this.hasUserGesture) {
                    this.audio.play().catch(e => console.warn(e));
                    this.isPlaying = true;
                    this.updatePlayPauseButton();
                }
                this.audio.removeEventListener('loadedmetadata', onLoaded);
            };
            this.audio.addEventListener('loadedmetadata', onLoaded);
        }
        this.prepareNextBatch();
    }

    prepareNextBatch() {
        if (this.currentTrackIndex < this.tracks.length) {
            this.nextAudio.src = this.tracks[this.currentTrackIndex].audio;
            this.nextAudio.load();
        }
        this.preloadAssets(this.currentTrackIndex, 10);
    }

    likeTrack() { this.savePreference('/api/preferences'); this.showNextTrack(); }
    dislikeTrack() { this.savePreference('/api/dislike'); this.showNextTrack(); }

    async savePreference(url) {
        if (!this.currentTrack) return;
        await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${this.token}` },
            body: JSON.stringify({
                track_id: this.currentTrack.id,
                track_name: this.currentTrack.name,
                artist_name: this.currentTrack.artist_name,
                album_image: this.currentTrack.image,
                shareurl: this.currentTrack.shareurl
            })
        });
    }

    togglePlayPause() {
        if (this.isPlaying) this.audio.pause();
        else { this.hasUserGesture = true; this.audio.play().catch(e => console.error(e)); }
        this.isPlaying = !this.isPlaying;
        this.updatePlayPauseButton();
    }

    updatePlayPauseButton() {
        const btn = document.getElementById('play-pause-btn');
        if (this.isPlaying) btn.innerHTML = `<svg viewBox="0 0 24 24"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg>`;
        else btn.innerHTML = `<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>`;
    }

    async showPreferences() {
        try {
            const res = await fetch('/api/preferences', { headers: { 'Authorization': `Bearer ${this.token}` } });
            if (res.ok) {
                const data = await res.json();
                const list = document.getElementById('preferences-list');
                if (data.length === 0) list.innerHTML = '<p style="text-align: center; padding: 20px;">Список пуст</p>';
                else {
                    list.innerHTML = data.map(p => `
                        <div class="preference-item">
                            <div style="flex: 1;">
                                <strong>${p.track_name || 'Unknown Track'}</strong> by ${p.artist_name || 'Unknown Artist'}
                                <br><a href="${p.shareurl || p.youtube_url || '#'}" target="_blank" rel="noopener noreferrer">Слушать в ВК</a>
                            </div>
                            <button onclick="app.removePreference(${p.id})">Удалить</button>
                        </div>
                    `).join('');
                }
                document.getElementById('preferences-modal').classList.remove('hidden');
            }
        } catch (err) { console.error(err); }
    }

    hidePreferences() { document.getElementById('preferences-modal').classList.add('hidden'); }

    async removePreference(id) {
        await fetch(`/api/preferences/${id}`, { method: 'DELETE', headers: { 'Authorization': `Bearer ${this.token}` } });
        this.showPreferences();
    }
}

const app = new MusicTinder();
