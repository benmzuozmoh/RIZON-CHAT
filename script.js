// --- STATE ---
let socket = null;
let currentUser = null;
let currentRoomId = 'global';
let pendingImage = null;
let authPendingImage = null; // Step 1 avatar
let authCropper = null;
let onlineUsers = []; // Stores real-time online users from server
const PALETTE = ['#000000', '#FFFFFF', '#FF3B30', '#FF9500', '#FFCC00', '#4CD964', '#5AC8FA', '#007AFF', '#5856D6', '#FF2D55'];

// --- HELPERS (Toast) ---
function showToast(message, icon) {
    const container = document.getElementById('toast-container');
    if (!container) {
        console.error("Toast container not found!");
        return;
    }

    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.innerHTML = `
        <i data-lucide="${icon}"></i>
        <span>${message}</span>
    `;
    container.appendChild(toast);

    setTimeout(() => {
        toast.style.opacity = '0';
        setTimeout(() => toast.remove(), 300);
    }, 3000);

    lucide.createIcons();

    // Play sound
    const audio = document.getElementById('notify-sound');
    if (audio) {
        audio.play().catch(e => console.log('Sound blocked until interaction'));
    }
}

function init() {
    console.log("Initializing App...");

    // 1. Splash Screen & Logo Animation
    const splash = document.getElementById('premium-splash');
    const letters = document.querySelectorAll('.letter');
    if (splash) {
        letters.forEach((l, i) => {
            setTimeout(() => l.classList.add('reveal'), i * 150);
        });
        setTimeout(() => {
            splash.style.opacity = '0';
            splash.style.visibility = 'hidden';
            setTimeout(() => splash.remove(), 1000);
        }, 3500);
    }

    // 2. 3D Tilt for Developer Card
    const devCard = document.getElementById('dev-tilt-card');
    if (devCard) {
        devCard.addEventListener('mousemove', (e) => applyTilt(e, devCard));
        devCard.addEventListener('mouseleave', () => {
            devCard.style.transform = `rotateX(0deg) rotateY(0deg)`;
        });
    }

    try {
        if (typeof lucide !== 'undefined') lucide.createIcons();
    } catch (e) {
        console.warn("Lucide failed to load icons initially.");
    }

    const dbVersion = localStorage.getItem('chatdz_db_v');
    if (dbVersion !== '2.1') {
        localStorage.clear();
        localStorage.setItem('chatdz_db_v', '2.1');
        localStorage.setItem('chatdz_serial', 'SN-' + Math.random().toString(36).substr(2, 9).toUpperCase());
    }

    let savedUser = localStorage.getItem('chatdz_user');
    if (!savedUser) {
        document.getElementById('view-auth').style.display = 'flex';
        playSound('welcome');
        return;
    } else {
        completeStartup();
    }
}

function playSound(type) {
    const sounds = {
        'welcome': 'https://assets.mixkit.co/active_storage/sfx/2568/2568-preview.mp3',
        'pop': 'https://assets.mixkit.co/active_storage/sfx/2571/2571-preview.mp3',
        'success': 'https://assets.mixkit.co/active_storage/sfx/2013/2013-preview.mp3'
    };
    if (sounds[type]) {
        const audio = new Audio(sounds[type]);
        audio.volume = 0.5;
        audio.play().catch(() => { });
    }
}

function completeStartup() {
    let savedUser = localStorage.getItem('chatdz_user');
    if (savedUser) {
        try {
            currentUser = JSON.parse(savedUser);
            if (currentUser.customBg) {
                document.body.style.backgroundImage = `url(${currentUser.customBg})`;
                document.body.style.backgroundSize = 'cover';
            }
            if (currentUser.blurMode) {
                document.body.classList.add('blur-mode');
                setTimeout(() => {
                    const blurToggle = document.getElementById('blur-toggle');
                    if (blurToggle) blurToggle.checked = true;
                }, 100);
            }
        } catch (e) { }
    }

    currentRoomId = 'global';
    showChat();

    // Attach Listeners
    const btnSend = document.getElementById('btn-send');
    if (btnSend) btnSend.onclick = send;

    setTimeout(() => {
        canvas = document.getElementById('draw-canvas');
        if (canvas) {
            ctx = canvas.getContext('2d');
            initDrawCanvas();
        }
        initStickers();
        if (typeof lucide !== 'undefined') lucide.createIcons();
    }, 500);

    const msgInput = document.getElementById('msg-input');
    if (msgInput) {
        msgInput.oninput = () => {
            msgInput.style.height = 'auto';
            msgInput.style.height = (msgInput.scrollHeight) + 'px';
        };
    }

    // SOCKET INIT
    if (typeof io !== 'undefined' && !socket) {
        try {
            socket = io();
            socket.on('connect', () => {
                console.log("Connected to server!");
                const statusDot = document.querySelector('.online-dot-mini');
                if (statusDot) statusDot.style.background = '#4cd964';

                // Always join global
                socket.emit('joinRoom', { roomId: 'global', user: currentUser });
            });

            socket.on('message', (data) => {
                renderMsg(data);
                if (data.senderId !== currentUser?.id) playSound('pop');
            });

            socket.on('userUpdated', (updatedUser) => {
                const messages = document.querySelectorAll(`.message[data-sender-id="${updatedUser.id}"]`);
                messages.forEach(msg => {
                    const avatar = msg.querySelector('.msg-avatar');
                    if (avatar) avatar.src = updatedUser.avatar;
                    const name = msg.querySelector('.msg-meta');
                    if (name) name.innerText = updatedUser.name;
                });
            });

            socket.on('userTyping', (uname) => {
                const el = document.getElementById('typing-indicator');
                if (el) {
                    el.innerText = `${uname} يكتب الآن...`;
                    el.classList.remove('hidden');
                }
            });

            socket.on('userStopTyping', () => {
                const el = document.getElementById('typing-indicator');
                if (el) el.classList.add('hidden');
            });

            socket.on('updateOnlineCount', (count) => {
                const el = document.getElementById('online-count');
                if (el) el.innerText = count;
            });

            socket.on('deleteMessage', (msgId) => {
                const el = document.getElementById(msgId);
                if (el) el.remove();
            });

            socket.on('onlineUsersList', (list) => {
                onlineUsers = list;
                console.log("Online users sync:", list.length);
            });

            socket.on('disconnect', () => {
                const statusDot = document.querySelector('.online-dot-mini');
                if (statusDot) statusDot.style.background = '#ff3b30';
            });
        } catch (e) {
            console.warn("Socket connection failed:", e);
        }
    }
}

function initAuthTilt() {
    const card = document.getElementById('auth-card-main');
    const container = document.querySelector('.auth-container-premium');
    if (!card || !container) return;

    container.addEventListener('mousemove', (e) => {
        const rect = card.getBoundingClientRect();
        const x = e.clientX - rect.left - rect.width / 2;
        const y = e.clientY - rect.top - rect.height / 2;

        const rotateX = -y / 20;
        const rotateY = x / 20;

        card.style.transform = `rotateX(${rotateX}deg) rotateY(${rotateY}deg)`;
    });

    container.addEventListener('mouseleave', () => {
        card.style.transform = `rotateX(0deg) rotateY(0deg)`;
    });
}


// --- NAVIGATION ---
window.toggleSidebar = () => {
    const sidebar = document.getElementById('sidebar-left');
    if (sidebar) sidebar.classList.toggle('collapsed');
};



function updateProfileUI() {
    if (!currentUser) return;

    // Update Sidebar Avatar
    const sideAvatar = document.getElementById('side-avatar');
    if (sideAvatar) sideAvatar.src = currentUser.avatar || './Image/815.png';

    // Update Main Profile View
    const mainAvatar = document.getElementById('profile-avatar-main');
    if (mainAvatar) mainAvatar.src = currentUser.avatar || './Image/815.png';

    const mainName = document.getElementById('profile-display-name-main');
    if (mainName) mainName.innerText = currentUser.name || 'مستخدم';

    const mainUser = document.getElementById('profile-display-username-main');
    const nickname = currentUser.nickname || 'عضو';
    if (mainUser) mainUser.innerText = `@${currentUser.username || 'user'} (${nickname})`;

    const mainBio = document.getElementById('profile-bio-display-main');
    if (mainBio) mainBio.innerText = currentUser.bio || `اللقب: ${nickname} | العمر: ${currentUser.age || 'غير محدد'}`;

    // Update Traits
    const badgeLeft = document.getElementById('badge-left');
    const badgeRight = document.getElementById('badge-right');
    const userTraits = currentUser.traits || [];

    if (badgeLeft) {
        badgeLeft.innerText = userTraits[0] || '';
        badgeLeft.classList.toggle('hidden', !userTraits[0]);
    }
    if (badgeRight) {
        badgeRight.innerText = userTraits[1] || '';
        badgeRight.classList.toggle('hidden', !userTraits[1]);
    }

    // Update Music Area
    const musicContainer = document.getElementById('profile-music-container');
    if (musicContainer) {
        musicContainer.classList.toggle('hidden', !currentUser.profileMusic);
    }
}

window.switchNav = (viewName, el) => {
    // Hide all panels
    const panels = ['modal-draw', 'modal-stickers', 'modal-game'];
    panels.forEach(p => {
        const m = document.getElementById(p);
        if (m) m.classList.remove('active');
    });

    const viewIdMap = {
        'chat': 'view-chat',
        'developer': 'view-developer',
        'profile': 'view-profile'
    };

    const targetId = viewIdMap[viewName];
    if (!targetId) return;

    // Toggle Views
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    const target = document.getElementById(targetId);
    if (target) target.classList.add('active');

    // Update Sidebar Navigation
    document.querySelectorAll('.nav-item').forEach(item => item.classList.remove('active'));

    const sidebarItem = document.getElementById(`nav-${viewName}`);
    if (sidebarItem) sidebarItem.classList.add('active');
    if (el) el.classList.add('active');

    // Specific logic
    if (viewName === 'chat') {
        const area = document.getElementById('messages-container');
        if (area) area.scrollTop = area.scrollHeight;
    }

    if (viewName === 'profile') {
        updateProfileUI();
        resetMusicPlayer(); // Use the new player reset logic

        // Modern Trait selection limit logic
        const checkboxes = document.querySelectorAll('.trait-opt-modern input');
        checkboxes.forEach(cb => {
            cb.onchange = () => {
                const checked = document.querySelectorAll('.trait-opt-modern input:checked');
                if (checked.length > 2) {
                    cb.checked = false;
                    showToast("يمكنك اختيار صفتين فقط!", "alert-circle");
                }
            };
        });
    }

    if (typeof lucide !== 'undefined') lucide.createIcons();
};

window.openSettingsTab = (tabName) => {
    document.querySelectorAll('.settings-tab-content').forEach(t => t.classList.add('hidden'));
    document.querySelectorAll('.settings-tab-btn').forEach(b => b.classList.remove('active'));

    document.getElementById(`settings-tab-${tabName}`).classList.remove('hidden');
    const btn = document.querySelector(`[onclick="openSettingsTab('${tabName}')"]`);
    if (btn) btn.classList.add('active');
};

function saveUser() {
    localStorage.setItem('chatdz_user', JSON.stringify(currentUser));
    if (currentUser && currentUser.username) {
        let users = JSON.parse(localStorage.getItem('chatdz_all_users') || '{}');
        users[currentUser.id] = currentUser; // Use ID as key for stability
        localStorage.setItem('chatdz_all_users', JSON.stringify(users));

        // Update side avatar
        const sideAvatar = document.getElementById('side-avatar');
        if (sideAvatar) sideAvatar.src = currentUser.avatar;
    }
}

// --- UI TRANSITIONS ---
function showChat() {
    currentRoomId = 'global';

    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    document.getElementById('view-chat').classList.add('active');

    const roomDisplay = document.getElementById('current-chat-target');
    if (roomDisplay) roomDisplay.innerText = 'الدردشة العامة';

    if (socket && socket.connected) {
        socket.emit('joinRoom', { roomId: 'global', user: currentUser });
    }
}

// --- MESSAGING & SENDING ---
function send() {
    try {
        const inputEl = document.getElementById('msg-input');
        const text = inputEl.value.trim();
        const img = pendingImage;

        if (!text && !img) return;
        if (!currentUser) {
            showToast("جاري تهيئة الحساب...", "loader");
            return;
        }

        const payload = {
            id: 'msg_' + Date.now(),
            roomId: currentRoomId,
            senderId: currentUser.id,
            text,
            image: img,
            sender: {
                id: currentUser.id,
                name: currentUser.name,
                nickname: currentUser.nickname,
                age: currentUser.age,
                avatar: currentUser.avatar,
                bio: currentUser.bio,
                rank: currentUser.rank || 'user'
            },
            createdAt: new Date().toISOString()
        };

        // If DM room, save history only when sending the first message
        if (socket && socket.connected) {
            socket.emit('chatMessage', payload);
        } else {
            renderMsg(payload);
        }

        // Reset
        inputEl.value = '';
        inputEl.style.height = 'auto';
        cancelImage();
    } catch (e) {
        console.error("Send failed:", e);
    }
}

// Typing Event (NEW)
let typingTimer;

// --- RENDER MESSAGE ---
function renderMsg(data) {
    const area = document.getElementById('messages-container');
    if (!area) return;

    const isSelf = currentUser && data.senderId === currentUser.id;
    const msgId = data.id || 'msg_' + Date.now();

    const msgDiv = document.createElement('div');
    msgDiv.id = msgId;
    msgDiv.className = `message ${isSelf ? 'self' : 'other'} ${data.type === 'sticker' ? 'sticker-msg' : ''}`;
    msgDiv.setAttribute('data-sender-id', data.senderId);

    // Identity data for the popup
    const identity = {
        id: data.sender.id,
        name: data.sender.name,
        nickname: data.sender.nickname || 'عضو',
        age: data.sender.age || '??',
        avatar: data.sender.avatar,
        rank: data.sender.rank || 'user',
        bio: data.sender.bio
    };

    let content = `
        <img src="${data.sender.avatar}" class="msg-avatar" onclick="viewUserProfile(${JSON.stringify(identity).replace(/"/g, '&quot;')})">
        <div class="msg-bubble">
            <div class="msg-meta" style="cursor:pointer" onclick="viewUserProfile(${JSON.stringify(identity).replace(/"/g, '&quot;')})">
                ${data.sender.name} ${data.sender.nickname ? `[${data.sender.nickname}]` : ''}
            </div>
    `;

    if (data.type === 'sticker') {
        content += `<img src="${data.image}" class="chat-sticker">`;
    } else {
        if (data.image) content += `<img src="${data.image}" class="msg-image" onclick="window.open('${data.image}')">`;
        if (data.text) content += `<div class="msg-text">${data.text}</div>`;
    }

    content += `
            <div class="msg-actions">
                 ${isSelf ? `<button onclick="deleteMsg('${msgId}')" class="msg-action-btn delete"><i data-lucide="trash-2"></i></button>` : ''}
            </div>
        </div>
    `;

    msgDiv.innerHTML = content;
    area.appendChild(msgDiv);

    // Auto-scroll
    setTimeout(() => {
        area.scrollTop = area.scrollHeight;
    }, 50);

    if (typeof lucide !== 'undefined') lucide.createIcons({ parentElement: msgDiv });
}

// --- IMAGE HANDLING & COMPRESSION ---
async function compressImage(base64, maxWidth = 800, quality = 0.7) {
    return new Promise((resolve) => {
        const img = new Image();
        img.src = base64;
        img.onload = () => {
            const canvas = document.createElement('canvas');
            let width = img.width;
            let height = img.height;
            if (width > maxWidth) {
                height = (maxWidth / width) * height;
                width = maxWidth;
            }
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0, width, height);
            resolve(canvas.toDataURL('image/jpeg', quality));
        };
    });
}

const chatFileInput = document.getElementById('file-input');
if (chatFileInput) {
    chatFileInput.onchange = (e) => {
        if (e.target.files && e.target.files[0]) {
            const reader = new FileReader();
            reader.onload = (event) => {
                const imgEl = document.getElementById('auth-crop-img');
                if (imgEl) {
                    imgEl.src = event.target.result;
                    openModal('modal-auth-crop');
                    window.imageTarget = 'chat';
                    if (authCropper) authCropper.destroy();
                    setTimeout(() => {
                        authCropper = new Cropper(imgEl, { viewMode: 1, background: false });
                    }, 200);
                }
            };
            reader.readAsDataURL(e.target.files[0]);
        }
    };
}

window.cancelImage = () => {
    pendingImage = null;
    const previewBar = document.getElementById('image-preview-bar');
    if (previewBar) previewBar.classList.add('hidden');
    const input = document.getElementById('file-input');
    if (input) input.value = '';
};

// --- PROFILE ---
window.openProfile = () => {
    if (!currentUser) return;
    document.getElementById('profile-avatar').src = currentUser.avatar || './Image/815.png';
    document.getElementById('profile-display-name').innerText = currentUser.name || 'مستخدم';
    document.getElementById('profile-display-username').innerText = `@${currentUser.username}`;
    document.getElementById('profile-bio-display').innerText = currentUser.bio || 'لا توجد نبذة شخصية...';

    // Populate edit fields
    if (document.getElementById('edit-name')) document.getElementById('edit-name').value = currentUser.name || '';
    if (document.getElementById('edit-bio')) document.getElementById('edit-bio').value = currentUser.bio || '';
    if (document.getElementById('edit-username')) document.getElementById('edit-username').value = currentUser.username || '';
    if (document.getElementById('edit-avatar-preview')) document.getElementById('edit-avatar-preview').src = currentUser.avatar || './Image/815.png';

    const posts = JSON.parse(localStorage.getItem(`posts_${currentUser.username}`) || '[]');
    document.getElementById('count-posts').innerText = posts.length;
    renderProfilePosts('profile-posts-grid', currentUser.username);
};

window.saveProfileChanges = () => {
    if (!currentUser) return;
    const nameEl = document.getElementById('edit-name');
    const bioEl = document.getElementById('edit-bio');
    const userEl = document.getElementById('edit-username');

    if (nameEl) currentUser.name = nameEl.value.trim();
    if (bioEl) currentUser.bio = bioEl.value.trim();
    if (userEl) currentUser.username = userEl.value.trim().toLowerCase().replace(/\s/g, '_');

    // Get traits from modern grid
    const selectedTraits = Array.from(document.querySelectorAll('.trait-opt-modern input:checked'))
        .map(cb => cb.value)
        .slice(0, 2);
    currentUser.traits = selectedTraits;

    saveUser();

    // Save Music URL
    const musicUrl = document.getElementById('edit-music-url');
    if (musicUrl) currentUser.profileMusic = musicUrl.value.trim();


    if (socket && socket.connected) {
        socket.emit('updateUser', { roomId: 'global', user: currentUser });
    }

    showToast("تم تحديث الملف الشخصي بنجاح ✨", "check");
    closeOverlay('overlay-edit-profile');
    updateProfileUI();
};

const saveProfileBtn = document.getElementById('save-profile-btn');
if (saveProfileBtn) saveProfileBtn.onclick = window.saveProfileChanges;

const avatarUpload = document.getElementById('avatar-upload');
if (avatarUpload) {
    avatarUpload.onchange = (e) => {
        const file = e.target.files[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = (event) => {
            const img = new Image();
            img.onload = () => {
                const canvas = document.createElement('canvas');
                const MAX_WIDTH = 200;
                const MAX_HEIGHT = 200;
                let width = img.width;
                let height = img.height;

                if (width > height) {
                    if (width > MAX_WIDTH) { height *= MAX_WIDTH / width; width = MAX_WIDTH; }
                } else {
                    if (height > MAX_HEIGHT) { width *= MAX_HEIGHT / height; height = MAX_HEIGHT; }
                }
                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0, width, height);

                const compressedBase64 = canvas.toDataURL('image/jpeg', 0.7);
                if (currentUser) {
                    currentUser.avatar = compressedBase64;
                    saveUser();
                }
                const preview = document.getElementById('edit-avatar-preview');
                if (preview) preview.src = compressedBase64;
                showToast("تم تحديث الصورة الشخصية", "camera");
            };
            img.src = event.target.result;
        };
        reader.readAsDataURL(file);
    };
}

// --- DIRECT MESSAGING ---
function searchUsers(query) {
    // Search is removed with DM logic
}

function renderDirectChats() {
    // History is removed with DM logic
}

function addToChatHistory(user) {
    // History is removed with DM logic
}

// --- 3D Tilt Effect Helper ---
function applyTilt(e, card) {
    const rect = card.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const centerX = rect.width / 2;
    const centerY = rect.height / 2;
    const rotateX = (y - centerY) / 10;
    const rotateY = (centerX - x) / 10;
    card.style.transform = `rotateX(${rotateX}deg) rotateY(${rotateY}deg)`;
}

// --- Profile Edit Tabs ---
function openProfileEditTab(tabName) {
    document.querySelectorAll('.profile-edit-content').forEach(c => c.classList.add('hidden'));
    document.querySelectorAll('#overlay-edit-profile .settings-tab-btn').forEach(b => b.classList.remove('active'));
    const target = document.getElementById(`profile-tab-${tabName}`);
    if (target) target.classList.remove('hidden');
    const btn = document.getElementById(`btn-edit-tab-${tabName}`);
    if (btn) btn.classList.add('active');
}

window.openOverlay = (id) => {
    const m = document.getElementById(id);
    if (m) m.classList.add('active');

    if (id === 'overlay-edit-profile') {
        openProfileEditTab('info');
        if (currentUser) {
            document.getElementById('edit-username').value = currentUser.username || '';
            document.getElementById('edit-name').value = currentUser.name || '';
            document.getElementById('edit-bio').value = currentUser.bio || '';
            const musicInp = document.getElementById('edit-music-url');
            if (musicInp) musicInp.value = currentUser.profileMusic || '';
            document.getElementById('edit-avatar-preview').src = currentUser.avatar || './Image/815.png';

            const traits = currentUser.traits || [];
            document.querySelectorAll('.trait-opt-modern input').forEach(cb => {
                cb.checked = traits.includes(cb.value);
            });
        }
    }

    // Hide save buttons initially
    const saveBtn = m?.querySelector('.mini-save-btn');
    if (saveBtn) saveBtn.style.display = 'none';

    // Track changes
    const inputs = m?.querySelectorAll('input, textarea');
    inputs?.forEach(inp => {
        const onModify = () => {
            if (saveBtn) {
                saveBtn.style.display = 'flex';
                saveBtn.classList.add('animate-pulse');
                if (window.innerWidth <= 768) {
                    saveBtn.classList.add('floating');
                }
            }
        };
        inp.oninput = onModify;
        inp.onchange = onModify;
    });
};

let isMusicPlaying = false;
let ytPlayer = null;
let ytProgressTimer = null;

window.onYouTubeIframeAPIReady = () => {
    console.log("YouTube API Ready");
};

function toggleProfileMusic() {
    const btn = document.getElementById('btn-play-profile-music');
    const panel = document.querySelector('.music-premium-panel');
    const playerContainer = document.getElementById('yt-player-container');

    // We use either currentUser or if we are viewing someone else (logic for viewedUser can be expanded)
    const musicUrl = currentUser.profileMusic;
    if (!musicUrl) return;

    if (isMusicPlaying) {
        // Stop Playback
        if (ytPlayer && ytPlayer.pauseVideo) ytPlayer.pauseVideo();
        clearInterval(ytProgressTimer);
        panel.classList.remove('playing');
        btn.querySelector('i').setAttribute('data-lucide', 'play');
        isMusicPlaying = false;
    } else {
        // Start or Resume Playback
        const vidId = getYoutubeID(musicUrl);
        if (!vidId) {
            showToast("رابط يوتيوب غير صالح", "alert-circle");
            return;
        }

        if (!ytPlayer) {
            playerContainer.innerHTML = '<div id="yt-actual-player"></div>';
            ytPlayer = new YT.Player('yt-actual-player', {
                height: '0',
                width: '0',
                videoId: vidId,
                playerVars: { 'autoplay': 1, 'controls': 0, 'disablekb': 1, 'modestbranding': 1 },
                events: {
                    'onReady': (e) => {
                        e.target.playVideo();
                        startMusicTimer();
                    },
                    'onStateChange': (e) => {
                        if (e.data === YT.PlayerState.ENDED) {
                            resetMusicPlayer();
                        }
                    }
                }
            });
        } else {
            ytPlayer.playVideo();
            startMusicTimer();
        }

        panel.classList.add('playing');
        btn.querySelector('i').setAttribute('data-lucide', 'pause');
        isMusicPlaying = true;
    }
    if (typeof lucide !== 'undefined') lucide.createIcons({ parentElement: btn });
}

function startMusicTimer() {
    clearInterval(ytProgressTimer);
    ytProgressTimer = setInterval(() => {
        if (ytPlayer && ytPlayer.getCurrentTime) {
            const current = ytPlayer.getCurrentTime();
            const duration = ytPlayer.getDuration();
            const percent = (current / duration) * 100;

            document.getElementById('music-progress-bar').style.width = percent + '%';
            document.getElementById('music-time-current').innerText = formatTime(current);
            document.getElementById('music-time-duration').innerText = formatTime(duration);
        }
    }, 500);
}

function resetMusicPlayer() {
    clearInterval(ytProgressTimer);
    if (ytPlayer && ytPlayer.destroy) ytPlayer.destroy();
    ytPlayer = null;
    isMusicPlaying = false;

    const panel = document.querySelector('.music-premium-panel');
    const btn = document.getElementById('btn-play-profile-music');
    const bar = document.getElementById('music-progress-bar');
    const timeCur = document.getElementById('music-time-current');

    if (panel) panel.classList.remove('playing');
    if (bar) bar.style.width = '0%';
    if (timeCur) timeCur.innerText = '0:00';
    if (btn) {
        btn.querySelector('i').setAttribute('data-lucide', 'play');
        if (typeof lucide !== 'undefined') lucide.createIcons({ parentElement: btn });
    }
}

function formatTime(seconds) {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

function getYoutubeID(url) {
    const regExp = /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|\&v=)([^#\&\?]*).*/;
    const match = url.match(regExp);
    return (match && match[2].length === 11) ? match[2] : null;
}

window.closeOverlay = (id) => { const m = document.getElementById(id); if (m) m.classList.remove('active'); };
window.openModal = (id) => { const m = document.getElementById(id); if (m) m.classList.add('active'); };
window.closeModal = (id) => { const m = document.getElementById(id); if (m) m.classList.remove('active'); };

window.viewUserProfile = (userData) => {
    // If it's me
    if (userData.id === currentUser.id) {
        switchNav('profile');
        return;
    }

    document.getElementById('view-avatar').src = userData.avatar;
    document.getElementById('view-name').innerText = userData.name || 'مستخدم';

    // Add Age and Title
    const extraInfo = document.getElementById('view-extra-info');
    if (extraInfo) {
        extraInfo.innerText = `اللقب: ${userData.nickname || 'مجهول'} | العمر: ${userData.age || '??'}`;
    }

    const tagsCon = document.getElementById('view-tags');
    tagsCon.innerHTML = `
        <span class="rank-badge rank-${userData.rank || 'user'}">${userData.rank === 'dev' ? 'مطور' : 'عضو'}</span>
    `;

    document.getElementById('view-bio').innerText = userData.bio || 'لا توجد نبذة...';

    // Handle Profile music in external view
    const externalMusicCon = document.getElementById('external-music-container');
    if (userData.profileMusic) {
        externalMusicCon.classList.remove('hidden');
        window.externalMusicUrl = userData.profileMusic;
        resetExternalMusicUI();
    } else {
        externalMusicCon.classList.add('hidden');
    }

    openOverlay('modal-user-info');
    if (typeof lucide !== 'undefined') lucide.createIcons({ parentElement: tagsCon });
};

window.copyProfileLink = (uid) => {
    const userId = uid || (currentUser ? currentUser.id : null);
    if (!userId) return;
    const url = window.location.origin + window.location.pathname + "#profile=" + userId;
    navigator.clipboard.writeText(url).then(() => {
        showToast("تم نسخ رابط البروفايل! 🔗", "copy");
    });
};

// --- EXTERNAL MUSIC LOGIC ---
let isExternalMusicPlaying = false;
let externalYtPlayer = null;
let externalYtTimer = null;

window.toggleExternalMusic = () => {
    const btn = document.getElementById('btn-play-external-music');
    if (!window.externalMusicUrl) return;

    if (isExternalMusicPlaying) {
        if (externalYtPlayer && externalYtPlayer.pauseVideo) externalYtPlayer.pauseVideo();
        clearInterval(externalYtTimer);
        btn.querySelector('i').setAttribute('data-lucide', 'play');
        isExternalMusicPlaying = false;
    } else {
        const vidId = getYoutubeID(window.externalMusicUrl);
        if (!vidId) return;

        if (!externalYtPlayer) {
            // We need a place to put the iframe
            const container = document.getElementById('yt-player-container'); // Reuse hidden container
            container.innerHTML += '<div id="yt-external-actual-player"></div>';
            externalYtPlayer = new YT.Player('yt-external-actual-player', {
                height: '0', width: '0', videoId: vidId,
                playerVars: { 'autoplay': 1, 'controls': 0 },
                events: {
                    'onReady': (e) => { e.target.playVideo(); startExternalTimer(); },
                    'onStateChange': (e) => { if (e.data === YT.PlayerState.ENDED) resetExternalMusicUI(); }
                }
            });
        } else {
            externalYtPlayer.loadVideoById(vidId);
            startExternalTimer();
        }
        btn.querySelector('i').setAttribute('data-lucide', 'pause');
        isExternalMusicPlaying = true;
    }
    lucide.createIcons({ parentElement: btn });
};

function startExternalTimer() {
    clearInterval(externalYtTimer);
    externalYtTimer = setInterval(() => {
        if (externalYtPlayer && externalYtPlayer.getCurrentTime) {
            const p = (externalYtPlayer.getCurrentTime() / externalYtPlayer.getDuration()) * 100;
            const bar = document.getElementById('external-progress-bar');
            if (bar) bar.style.width = p + '%';
        }
    }, 500);
}

function resetExternalMusicUI() {
    isExternalMusicPlaying = false;
    clearInterval(externalYtTimer);
    const bar = document.getElementById('external-progress-bar');
    if (bar) bar.style.width = '0%';
    const btn = document.getElementById('btn-play-external-music');
    if (btn) {
        btn.querySelector('i').setAttribute('data-lucide', 'play');
        lucide.createIcons({ parentElement: btn });
    }
}

window.deleteMsg = (id) => {
    if (socket) socket.emit('deleteMessage', { roomId: currentRoomId, msgId: id });
    const el = document.getElementById(id); if (el) el.remove();
};

window.goToAuthStep = (step) => {
    // Strict Validation for Step 1 -> Step 2
    if (step === 2) {
        const name = document.getElementById('reg-name').value.trim();
        const nickname = document.getElementById('reg-nickname').value.trim();
        const age = document.getElementById('reg-age').value.trim();
        if (!name || !nickname || !age) {
            showToast("يرجى إكمال البيانات أولاً! 📝", "alert-circle");
            return;
        }
        if (!authPendingImage) {
            showToast("يجب رفع صورة شخصية للمتابعة! 📸", "image");
            return;
        }
    }

    // Strict Validation for Step 2 -> Step 3
    // (Assume user watched or just proceeding)

    document.querySelectorAll('.auth-step').forEach(s => s.classList.remove('active'));
    const target = document.getElementById(`auth-step-${step}`);
    if (target) target.classList.add('active');

    // Handle Video in Step 2
    const video = document.getElementById('auth-welcome-video');
    if (video) {
        if (step === 2) {
            video.currentTime = 0;
            video.play().catch(e => console.warn("Video play failed:", e));
        } else {
            video.pause();
        }
    }

    // Refresh icons
    if (typeof lucide !== 'undefined') lucide.createIcons();
};

window.handleAuthAvatarSelect = (input) => {
    if (input.files && input.files[0]) {
        const reader = new FileReader();
        reader.onload = (e) => {
            const imgEl = document.getElementById('auth-crop-img');
            imgEl.src = e.target.result;
            openModal('modal-auth-crop');

            window.imageTarget = 'auth';
            if (authCropper) authCropper.destroy();
            setTimeout(() => {
                authCropper = new Cropper(imgEl, {
                    aspectRatio: 1,
                    viewMode: 1,
                    background: false,
                    autoCropArea: 1
                });
            }, 200);
        };
        reader.readAsDataURL(input.files[0]);
    }
};

const saveAuthCropBtn = document.getElementById('btn-auth-crop-save');
if (saveAuthCropBtn) {
    saveAuthCropBtn.onclick = async () => {
        if (authCropper) {
            if (window.imageTarget === 'auth') {
                const canvas = authCropper.getCroppedCanvas({ width: 256, height: 256 });
                authPendingImage = canvas.toDataURL('image/jpeg', 0.8);
                document.getElementById('auth-avatar-preview').src = authPendingImage;
            } else {
                const canvas = authCropper.getCroppedCanvas({ maxWidth: 1000 });
                pendingImage = await compressImage(canvas.toDataURL('image/jpeg', 0.8), 800, 0.7);
                document.getElementById('pending-img-preview').src = pendingImage;
                document.getElementById('image-preview-bar').classList.remove('hidden');
            }
            closeModal('modal-auth-crop');
            showToast("تم معالجة الصورة بنجاح! 🎨", "check");
            if (typeof lucide !== 'undefined') lucide.createIcons();
        }
    };
}

window.registerUser = () => {
    const name = document.getElementById('reg-name').value.trim();
    const nickname = document.getElementById('reg-nickname').value.trim();
    const age = document.getElementById('reg-age').value.trim();
    const agreed = document.getElementById('reg-agree').checked;

    if (!name || !nickname || !age) {
        showToast("يرجى ملء كافة الحقول في الخطوة الأولى!", "alert-circle");
        goToAuthStep(1);
        return;
    }

    if (!authPendingImage) {
        showToast("الصورة الشخصية مفقودة! (إجباري)", "image");
        goToAuthStep(1);
        return;
    }

    if (!agreed) {
        showToast("يجب الموافقة على القوانين للمتابعة!", "shield");
        goToAuthStep(3);
        return;
    }

    let nextId = parseInt(localStorage.getItem('chatdz_next_uid') || '1');
    currentUser = {
        id: String(nextId),
        username: `user${nextId}`,
        name: name,
        nickname: nickname,
        age: age,
        rank: 'user',
        balance: 100,
        bio: `أنا ${nickname}، عمري ${age} سنة. محب للدردشة!`,
        avatar: authPendingImage,
        followers: 0,
        following: 0,
        customBg: null,
        blurMode: false,
        theme: 'dark'
    };

    localStorage.setItem('chatdz_next_uid', nextId + 1);
    saveUser();

    document.getElementById('view-auth').style.display = 'none';
    completeStartup(); // No refresh needed now!
    playSound('success');
    showToast(`أهلاً بك يا ${name} في عائلتنا!`, "heart");
};

// --- SETTINGS ACTIONS ---
window.changeTheme = (val) => {
    // Remove all theme classes carefully
    const themes = ['light', 'theme-pink', 'theme-blue', 'theme-glass'];
    themes.forEach(t => document.body.classList.remove(t));

    if (val !== 'dark') {
        if (val === 'light') document.body.classList.add('light');
        else document.body.classList.add(`theme-${val}`);
    }

    if (currentUser) {
        currentUser.theme = val;
        saveUser();
    }
    showToast(`تم تغيير مظهر الموقع: ${val}`, "palette");
};

window.toggleBlur = (enabled) => {
    if (enabled) {
        document.body.classList.add('blur-mode');
    } else {
        document.body.classList.remove('blur-mode');
    }
    if (currentUser) {
        currentUser.blurMode = enabled;
        saveUser();
    }
};

window.updatePassword = () => {
    const newPass = document.getElementById('new-password').value.trim();
    if (!newPass) {
        alert("يرجى إدخال كلمة مرور جديدة");
        return;
    }

    currentUser.password = newPass;
    saveUser();

    // Update global users list too
    let users = JSON.parse(localStorage.getItem('chatdz_all_users') || '{}');
    if (users[currentUser.username]) {
        users[currentUser.username].password = newPass;
        localStorage.setItem('chatdz_all_users', JSON.stringify(users));
    }

    document.getElementById('new-password').value = '';
    showToast("تم تحديث كلمة المرور", "lock");
};

window.changeBackground = (input) => {
    if (input.files && input.files[0]) {
        const reader = new FileReader();
        reader.onload = (e) => {
            const bgUrl = e.target.result;
            document.body.style.backgroundImage = `url(${bgUrl})`;
            document.body.style.backgroundSize = 'cover';
            document.body.style.backgroundAttachment = 'fixed';
            if (currentUser) {
                currentUser.customBg = bgUrl;
                saveUser();
            }
            showToast("تم تحديث خلفية الموقع بنجاح 🖼️", "image");
        };
        reader.readAsDataURL(input.files[0]);
    }
};

window.resetBackground = () => {
    if (currentUser) {
        currentUser.customBg = null;
        saveUser();
    }
    document.body.style.backgroundImage = 'none';
    showToast("تمت استعادة الخلفية الافتراضية", "refresh-cw");
};

// --- HELPERS (UI) ---
window.generateNewRoom = () => {
    const result = Math.random().toString(36).substring(2, 8).toUpperCase();
    const input = document.getElementById('switch-room-input');
    if (input) input.value = result;
};

window.copyRoomCode = () => {
    navigator.clipboard.writeText(currentRoomId).then(() => {
        showToast("تم نسخ كود الغرفة", "copy");
    });
};

// --- DRAWING & STICKERS ---
let canvas, ctx, isDrawing = false, strokes = [], zoomScale = 1;
function initDrawCanvas() {
    canvas = document.getElementById('draw-canvas');
    if (!canvas) return;
    ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Clear any existing listeners to prevent duplicates
    canvas.replaceWith(canvas.cloneNode(true));
    canvas = document.getElementById('draw-canvas');
    ctx = canvas.getContext('2d');

    canvas.addEventListener('mousedown', startDrawing);
    canvas.addEventListener('mousemove', draw);
    canvas.addEventListener('mouseup', stopDrawing);
    canvas.addEventListener('mouseleave', stopDrawing);

    const palette = document.getElementById('draw-palette');
    if (palette) {
        palette.innerHTML = '';
        ['#ffffff', '#ff3b30', '#4cd964', '#007aff', '#ffcc00', '#ff2d55', '#5856d6', '#af52de', '#000000'].forEach(color => {
            const dot = document.createElement('div');
            dot.className = 'palette-dot';
            dot.style.background = color;
            dot.onclick = () => { document.getElementById('draw-color').value = color; };
            palette.appendChild(dot);
        });
    }
}
function startDrawing(e) { isDrawing = true; const rect = canvas.getBoundingClientRect(); ctx.beginPath(); ctx.moveTo((e.clientX || e.touches[0].clientX) - rect.left, (e.clientY || e.touches[0].clientY) - rect.top); strokes.push(ctx.getImageData(0, 0, canvas.width, canvas.height)); }
function draw(e) { if (!isDrawing) return; const rect = canvas.getBoundingClientRect(); ctx.lineTo((e.clientX || e.touches[0].clientX) - rect.left, (e.clientY || e.touches[0].clientY) - rect.top); ctx.strokeStyle = document.getElementById('draw-color').value; ctx.lineWidth = document.getElementById('draw-size').value; ctx.stroke(); }
function stopDrawing() { isDrawing = false; ctx.closePath(); }
window.clearCanvas = () => {
    if (!ctx || !canvas) {
        canvas = document.getElementById('draw-canvas');
        if (canvas) ctx = canvas.getContext('2d');
    }
    if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
};

window.sendDrawing = () => {
    if (!canvas) canvas = document.getElementById('draw-canvas');
    if (!canvas) return showToast("فشل في الوصول للوحة الرسم", "alert-circle");

    pendingImage = canvas.toDataURL();
    const imgPreview = document.getElementById('pending-img-preview');
    if (imgPreview) imgPreview.src = pendingImage;
    const previewBar = document.getElementById('image-preview-bar');
    if (previewBar) previewBar.classList.remove('hidden');
    closeModal('modal-draw');
    showToast("جاهز للإرسال", "image");
};

// --- STICKER SYSTEM (WhatsApp Style) ---
function initStickers() {
    const grid = document.getElementById('sticker-grid');
    if (!grid) return;
    grid.innerHTML = '';

    // Full List of Stickers + Apple Emojis
    const stickerFiles = [
        '200.gif',
        '469101545_551916364275547_2805367335511171070_n.png',
        '473159867_1160073945642611_1894150402474007913_n.png',
        '481147060_17900074824136810_4999368767656964443_n.png',
        '481826226_17880747351248768_4253103309281604349_n.png',
        '485457331_18058334711080944_5350888017325281355_n.png',
        '487783079_18100368652518718_2762955500675560372_n.png',
        '498326708_17973184889853767_6600085312130147553_n.png',
        '499889468_17880569307300021_6153573105063495453_n.png',
        '503641000_17874320742362528_7522255102559115473_n.png',
        '515010160_18066822983511729_689113674786376234_n.png',
        '518720222_17870499252401131_8647552420352557915_n.png',
        '518777087_18510533158058960_6230494416271365266_n.png',
        '522663551_18311693695241515_6423238536724420197_n.png',
        '523564971_17905516773206756_456535158255480781_n.png',
        '542562082_17871871776420230_7403410634351956331_n.png',
        '550731588_17967124670955536_7207997915191626892_n.png',
        '556777063_17893815384336484_5151617516180098721_n.png',
        '570064693_17852369286568847_3391578505225292687_n.png',
        '571605553_17890803783367861_1101639572720722993_n.png',
        '572122831_17852117613584343_8809815135014312511_n.png',
        '572169106_17914171668221578_8946615093939621287_n.png',
        '572271446_17860446858531830_5857094222666273663_n.png',
        '579885616_17907376821267964_7312649630825433096_n.png',
        '582104383_17842221906665296_5045607319842112659_n.png',
        '589106377_17922639216197127_6969180704471105952_n.png',
        '599542626_17842239492665296_8307018571995807767_n.png',
        'AQM3m153-rgNW3KucNN4itYTVetNwLwJUQPFbRckXdbmoMmwbBiIm1jyF6FhQg.webp',
        'AQNE0vtLL-EV6qpQ_StX540Ct8Ukb2KaTaZ0Zr1X-aZAKBHzqnFKITtqtUkD.webp',
        'AQNzrPdpTn6H0wx4kSH8nWYVudcQNMuormV7GwVyk7gJmgEOexEGCC0wYMC0ow.webp',
        'AQOqYRdqK1K5KnZllprgPUGAdA6CospaHL1oeodr0DuFb_EKNNv8dRSqrOOY3g.webp',
        'AQOwMM40er72W4guUOCHmVvftljFtr4fEsCJVFo-PxddWUjpJ8dLHOU2IRTjAw.webp'
    ];

    const appleEmojis = ['😀', '😍', '😂', '🔥', '🦁', '💯', '❤️', '👑', '🎉', '🍎', '💻', '🎮'];

    // Add file-based stickers
    stickerFiles.forEach(f => {
        const img = document.createElement('img');
        img.src = `./Image_stikr/${f}`;
        img.className = 'menu-sticker';
        img.onclick = () => sendSticker(img.src);
        grid.appendChild(img);
    });

    // Add Apple Emojis
    appleEmojis.forEach(em => {
        const item = document.createElement('div');
        item.className = 'menu-sticker emoji-item';
        item.innerText = em;
        item.style.fontSize = '30px';
        item.style.display = 'flex';
        item.style.alignItems = 'center';
        item.style.justifyContent = 'center';
        item.onclick = () => {
            const canvas = document.createElement('canvas');
            canvas.width = 120; canvas.height = 120;
            const ctx = canvas.getContext('2d');
            ctx.font = '80px Apple Color Emoji, Segoe UI Emoji';
            ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            ctx.fillText(em, 60, 60);
            sendSticker(canvas.toDataURL());
        };
        grid.appendChild(item);
    });
}

function sendSticker(url) {
    if (!currentUser) return;
    const payload = {
        id: 'msg_' + Date.now(),
        roomId: currentRoomId,
        senderId: currentUser.id,
        type: 'sticker',
        image: url,
        sender: {
            id: currentUser.id,
            name: currentUser.name,
            avatar: currentUser.avatar
        },
        createdAt: new Date().toISOString()
    };
    if (socket && socket.connected) {
        socket.emit('chatMessage', payload);
    } else {
        renderMsg(payload);
    }
    closeModal('modal-stickers');
}

// Removed floating sticker logic as stickers are now sent as messages

// Combined functionality for drawing
window.sendFloatingDrawing = () => {
    const url = canvas.toDataURL();
    sendSticker(url);
    closeModal('modal-draw');
};

// --- MINI GAMES LOGIC ---
window.playGame = (choice) => {
    if (!currentUser) return;
    const choices = { rock: '✊', paper: '✋', scissors: '✌️' };
    const payload = {
        type: 'rps',
        roomId: currentRoomId,
        senderName: currentUser.name,
        choice: choices[choice]
    };
    if (socket) socket.emit('gameAction', payload);

    const statusEl = document.getElementById('game-status');
    if (statusEl) statusEl.innerText = `لقد لعبت ${choices[choice]}! بانتظار الخصم...`;

    setTimeout(() => {
        closeModal('modal-game');
        if (statusEl) statusEl.innerText = '';
    }, 2000);
};

// --- FRIENDS SYSTEM LOGIC (NEW) ---
window.toggleFriendsTab = (tab, el) => {
    document.querySelectorAll('.btn-text').forEach(b => b.classList.remove('active-tab'));
    if (el) el.classList.add('active-tab');

    if (tab === 'list') {
        document.getElementById('friends-list-container').classList.remove('hidden');
        document.getElementById('requests-list-container').classList.add('hidden');
    } else {
        document.getElementById('friends-list-container').classList.add('hidden');
        document.getElementById('requests-list-container').classList.remove('hidden');
    }
};

window.sendFriendRequest = () => {
    const targetUname = document.getElementById('add-friend-input').value.trim();
    if (!targetUname) return;

    let users = JSON.parse(localStorage.getItem('chatdz_all_users') || '{}');
    if (!users[targetUname]) {
        showToast("المستخدم غير موجود!", "x-circle");
        return;
    }

    // Logic: Save to local user's logic (Mocking real-time for now with localStorage)
    let requests = JSON.parse(localStorage.getItem(`requests_${targetUname}`) || '[]');
    if (!requests.includes(currentUser.username)) {
        requests.push(currentUser.username);
        localStorage.setItem(`requests_${targetUname}`, JSON.stringify(requests));
        showToast("تم إرسال طلب الصداقة بنجاح", "user-plus");
    } else {
        showToast("لقد أرسلت طلباً بالفعل", "info");
    }
    document.getElementById('add-friend-input').value = '';
};

window.loadFriends = () => {
    const friendsCon = document.getElementById('friends-list-container');
    const requestsCon = document.getElementById('requests-list-container');
    const reqCount = document.getElementById('req-count');

    const friends = JSON.parse(localStorage.getItem(`friends_${currentUser.username}`) || '[]');
    const requests = JSON.parse(localStorage.getItem(`requests_${currentUser.username}`) || '[]');
    const allUsers = JSON.parse(localStorage.getItem('chatdz_all_users') || '{}');

    friendsCon.innerHTML = friends.length ? '' : '<p style="text-align:center; opacity:0.5;">أنت لا تتابع أحداً بعد</p>';
    friends.forEach(f => {
        const u = allUsers[f] || { username: f, name: f, avatar: '' };
        const div = document.createElement('div');
        div.className = 'friend-item';
        div.style.cursor = 'pointer';
        div.onclick = () => viewUserProfile(u);
        div.innerHTML = `
            <img src="${u.avatar}" onerror="this.src='https://api.dicebear.com/7.x/initials/svg?seed=${f}'">
            <div class="friend-info">
                <div class="friend-name">${u.name}</div>
                <div style="font-size:11px; opacity:0.6;">@${u.username}</div>
            </div>
            <i data-lucide="chevron-left" style="opacity:0.3; width:16px;"></i>
        `;
        friendsCon.appendChild(div);
    });

    requestsCon.innerHTML = requests.length ? '' : '<p style="text-align:center; opacity:0.5;">لا يوجد طلبات جديدة</p>';
    requests.forEach(r => {
        requestsCon.innerHTML += `
            <div class="friend-item">
                <div class="friend-info"><div class="friend-name">@${r}</div></div>
                <button class="btn-primary mini" onclick="acceptFriend('${r}')">قبول</button>
            </div>
        `;
    });

    reqCount.innerText = requests.length;
    lucide.createIcons();
};

window.acceptFriend = (uname) => {
    let friends = JSON.parse(localStorage.getItem(`friends_${currentUser.username}`) || '[]');
    let requests = JSON.parse(localStorage.getItem(`requests_${currentUser.username}`) || '[]');

    if (!friends.includes(uname)) friends.push(uname);
    requests = requests.filter(r => r !== uname);

    localStorage.setItem(`friends_${currentUser.username}`, JSON.stringify(friends));
    localStorage.setItem(`requests_${currentUser.username}`, JSON.stringify(requests));

    // Also add reciprocating friend (Mocked)
    let otherFriends = JSON.parse(localStorage.getItem(`friends_${uname}`) || '[]');
    if (!otherFriends.includes(currentUser.username)) {
        otherFriends.push(currentUser.username);
        localStorage.setItem(`friends_${uname}`, JSON.stringify(otherFriends));
    }

    showToast("تم قبول طلب الصداقة!", "user-check");
    loadFriends();
};

window.publishPost = () => {
    const caption = document.getElementById('post-caption-input').value.trim();
    if (!window.pendingPostImage) return;

    const posts = JSON.parse(localStorage.getItem(`posts_${currentUser.username}`) || '[]');
    const newPost = {
        id: 'post_' + Date.now(),
        image: window.pendingPostImage,
        caption: caption,
        likes: 0,
        liked: false,
        date: new Date().toISOString()
    };

    posts.push(newPost);
    localStorage.setItem(`posts_${currentUser.username}`, JSON.stringify(posts));

    // Reset and close
    window.pendingPostImage = null;
    document.getElementById('post-caption-input').value = '';
    closeModal('modal-add-post');
    showToast("تم النشر بنجاح!", "check");

    // Refresh views
    if (document.getElementById('view-profile').classList.contains('active')) openProfile();
    if (document.getElementById('view-posts').classList.contains('active')) renderExplorePosts();
};

// --- DATA PURGE SYSTEM ---
window.executeDataPurge = () => {
    const codeEl = document.getElementById('reset-security-code');
    const code = codeEl ? codeEl.value.trim() : "";
    if (code !== '1234') {
        showToast("الرمز الأمني غير صحيح!", "alert-circle");
        return;
    }

    if (confirm("هل أنت متأكد تماماً؟ سيتم حذف حسابك وكل بياناتك نهائياً من هذا الجهاز!")) {
        localStorage.clear();
        showToast("جاري تصفير البيانات...", "trash-2");
        setTimeout(() => {
            window.location.reload();
        }, 1500);
    }
};

window.logout = () => {
    localStorage.removeItem('chatdz_user');
    window.location.reload();
};

// --- CRITICAL INITIALIZATION ---
document.addEventListener('DOMContentLoaded', init);

