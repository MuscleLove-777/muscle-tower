// ===== Muscle Tower - Game Logic =====
(() => {
    'use strict';

    // ===== Constants =====
    const IMAGE_COUNT = 10;
    const BLOCK_HEIGHT = 50;
    const PERFECT_THRESHOLD = 5; // px tolerance for perfect
    const BASE_SPEED = 2.5;
    const SPEED_INCREMENT = 0.15;
    const MAX_SPEED = 8;
    const GRAVITY = 0.5;
    const COLLAPSE_DURATION = 2000;
    const GROUND_HEIGHT_RATIO = 0.15;

    // ===== DOM =====
    const screens = {
        title: document.getElementById('title-screen'),
        game: document.getElementById('game-screen'),
        result: document.getElementById('result-screen'),
    };
    const canvas = document.getElementById('game-canvas');
    const ctx = canvas.getContext('2d');
    const hud = {
        floor: document.getElementById('floor-count'),
        perfect: document.getElementById('perfect-count'),
        streak: document.getElementById('streak-count'),
    };
    const resultEls = {
        floor: document.getElementById('result-floor'),
        perfect: document.getElementById('result-perfect'),
        streak: document.getElementById('result-streak'),
        rank: document.getElementById('result-rank'),
    };
    const perfectPopup = document.getElementById('perfect-popup');
    const tapHint = document.getElementById('tap-hint');
    const shareBtn = document.getElementById('share-btn');

    // ===== Audio =====
    let audioCtx = null;
    function getAudioCtx() {
        if (!audioCtx) {
            audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        }
        return audioCtx;
    }

    function playTone(freq, duration, type = 'square', volume = 0.15) {
        try {
            const ctx = getAudioCtx();
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = type;
            osc.frequency.value = freq;
            gain.gain.setValueAtTime(volume, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start();
            osc.stop(ctx.currentTime + duration);
        } catch (e) { /* audio not available */ }
    }

    function playPlace() {
        playTone(440, 0.1, 'square', 0.1);
        playTone(550, 0.1, 'square', 0.08);
    }

    function playPerfect() {
        playTone(660, 0.15, 'sine', 0.15);
        setTimeout(() => playTone(880, 0.15, 'sine', 0.15), 80);
        setTimeout(() => playTone(1100, 0.2, 'sine', 0.12), 160);
    }

    function playFall() {
        playTone(200, 0.3, 'sawtooth', 0.1);
        setTimeout(() => playTone(150, 0.3, 'sawtooth', 0.08), 100);
    }

    function playCollapse() {
        for (let i = 0; i < 5; i++) {
            setTimeout(() => playTone(100 + Math.random() * 100, 0.2, 'sawtooth', 0.08), i * 120);
        }
    }

    function playMiss() {
        playTone(150, 0.4, 'sawtooth', 0.12);
        setTimeout(() => playTone(100, 0.5, 'sawtooth', 0.1), 150);
    }

    // ===== Images =====
    const images = [];
    let imagesLoaded = 0;

    function loadImages() {
        for (let i = 1; i <= IMAGE_COUNT; i++) {
            const img = new Image();
            img.src = `images/img${i}.png`;
            img.onload = () => { imagesLoaded++; };
            img.onerror = () => { imagesLoaded++; };
            images.push(img);
        }
    }

    function getImage(index) {
        return images[index % IMAGE_COUNT];
    }

    // ===== Game State =====
    let game = null;

    function createGame() {
        const w = canvas.width;
        const groundY = canvas.height * (1 - GROUND_HEIGHT_RATIO);
        const startWidth = Math.min(w * 0.4, 200);
        return {
            running: false,
            phase: 'moving', // moving, dropping, collapsing, done
            stack: [], // placed blocks: {x, y, width}
            currentBlock: {
                x: 0,
                y: 0,
                width: startWidth,
                direction: 1,
                speed: BASE_SPEED,
            },
            fallingPieces: [], // {x, y, width, vy, rotation, rotSpeed}
            collapsingBlocks: [], // {x, y, width, vx, vy, rotation, rotSpeed}
            cameraY: 0,
            targetCameraY: 0,
            floor: 0,
            perfects: 0,
            streak: 0,
            bestStreak: 0,
            groundY: groundY,
            startWidth: startWidth,
            collapseTimer: 0,
            firstDrop: true,
        };
    }

    // ===== Screen Management =====
    function showScreen(name) {
        Object.values(screens).forEach(s => s.classList.remove('active'));
        screens[name].classList.add('active');
    }

    // ===== Canvas Resize =====
    function resizeCanvas() {
        canvas.width = window.innerWidth;
        canvas.height = window.innerHeight;
    }

    // ===== Game Start =====
    function startGame() {
        resizeCanvas();
        game = createGame();
        game.running = true;
        game.phase = 'moving';

        // Position first block
        resetCurrentBlock();

        // Show hint briefly
        tapHint.classList.remove('hidden');
        setTimeout(() => tapHint.classList.add('hidden'), 2000);

        updateHUD();
        showScreen('game');
        requestAnimationFrame(gameLoop);
    }

    function resetCurrentBlock() {
        const g = game;
        const blockY = g.stack.length === 0
            ? g.groundY - BLOCK_HEIGHT
            : g.groundY - (g.stack.length + 1) * BLOCK_HEIGHT;

        g.currentBlock.y = blockY;
        g.currentBlock.x = 0;
        g.currentBlock.direction = 1;
        g.currentBlock.speed = Math.min(BASE_SPEED + g.floor * SPEED_INCREMENT, MAX_SPEED);
    }

    // ===== Drop Block =====
    function dropBlock() {
        const g = game;
        if (g.phase !== 'moving') return;

        tapHint.classList.add('hidden');

        const cur = g.currentBlock;
        const canvasW = canvas.width;

        if (g.stack.length === 0) {
            // First block - just place it
            const centerX = (canvasW - cur.width) / 2;
            // Check if block overlaps center area
            const overlapLeft = Math.max(cur.x, centerX - cur.width * 0.5);
            const overlapRight = Math.min(cur.x + cur.width, centerX + cur.width * 1.5);

            // For first block, be lenient - place where they drop
            g.stack.push({ x: cur.x, y: cur.y, width: cur.width });
            g.floor = 1;
            playPlace();
        } else {
            const prev = g.stack[g.stack.length - 1];

            // Calculate overlap
            const overlapLeft = Math.max(cur.x, prev.x);
            const overlapRight = Math.min(cur.x + cur.width, prev.x + prev.width);
            const overlapWidth = overlapRight - overlapLeft;

            if (overlapWidth <= 0) {
                // Complete miss!
                playMiss();
                g.fallingPieces.push({
                    x: cur.x,
                    y: cur.y,
                    width: cur.width,
                    vy: 0,
                    rotation: 0,
                    rotSpeed: (Math.random() - 0.5) * 0.1,
                    imgIndex: g.floor % IMAGE_COUNT,
                });
                gameOver();
                return;
            }

            // Check for perfect
            const isPerfect = Math.abs(cur.x - prev.x) <= PERFECT_THRESHOLD && Math.abs(cur.width - prev.width) <= PERFECT_THRESHOLD;

            if (isPerfect) {
                // Perfect! Keep full previous width
                g.stack.push({ x: prev.x, y: cur.y, width: prev.width });
                cur.width = prev.width; // next block inherits full width
                g.perfects++;
                g.streak++;
                if (g.streak > g.bestStreak) g.bestStreak = g.streak;
                showPerfectPopup();
                playPerfect();
            } else {
                // Partial overlap
                g.stack.push({ x: overlapLeft, y: cur.y, width: overlapWidth });

                // Create falling piece for the overhanging part
                if (cur.x < prev.x) {
                    // Overhang on left
                    g.fallingPieces.push({
                        x: cur.x,
                        y: cur.y,
                        width: prev.x - cur.x,
                        vy: 0,
                        rotation: 0,
                        rotSpeed: -0.05,
                        imgIndex: g.floor % IMAGE_COUNT,
                    });
                }
                if (cur.x + cur.width > prev.x + prev.width) {
                    // Overhang on right
                    const rightX = prev.x + prev.width;
                    g.fallingPieces.push({
                        x: rightX,
                        y: cur.y,
                        width: (cur.x + cur.width) - rightX,
                        vy: 0,
                        rotation: 0,
                        rotSpeed: 0.05,
                        imgIndex: g.floor % IMAGE_COUNT,
                    });
                }

                cur.width = overlapWidth;
                g.streak = 0;
                playPlace();
                playFall();
            }

            g.floor++;
        }

        // Scroll camera up
        const newBlockY = g.groundY - (g.stack.length + 1) * BLOCK_HEIGHT;
        const visibleTop = canvas.height * 0.35;
        if (g.groundY - newBlockY - g.cameraY > canvas.height - visibleTop) {
            g.targetCameraY = (g.groundY - newBlockY) - canvas.height + visibleTop;
        }

        // Prepare next block
        resetCurrentBlock();
        updateHUD();
    }

    // ===== Game Over =====
    function gameOver() {
        game.phase = 'collapsing';
        game.collapseTimer = 0;

        playCollapse();

        // Convert stack to collapsing blocks
        game.stack.forEach((block, i) => {
            setTimeout(() => {
                game.collapsingBlocks.push({
                    x: block.x,
                    y: block.y,
                    width: block.width,
                    vx: (Math.random() - 0.5) * 5,
                    vy: -Math.random() * 5 - 2,
                    rotation: 0,
                    rotSpeed: (Math.random() - 0.5) * 0.15,
                    imgIndex: i % IMAGE_COUNT,
                });
            }, i * 60);
        });

        setTimeout(() => {
            game.phase = 'done';
            showResult();
        }, COLLAPSE_DURATION + game.stack.length * 60);
    }

    // ===== Show Result =====
    function showResult() {
        game.running = false;
        resultEls.floor.textContent = game.floor;
        resultEls.perfect.textContent = game.perfects;
        resultEls.streak.textContent = game.bestStreak;

        // Rank
        let rank = '';
        if (game.floor >= 50) rank = '🏆 伝説の筋肉ビルダー / Legendary Builder!';
        else if (game.floor >= 30) rank = '💎 筋肉マスター / Muscle Master!';
        else if (game.floor >= 20) rank = '🔥 筋肉職人 / Muscle Craftsman!';
        else if (game.floor >= 10) rank = '💪 筋肉見習い / Muscle Apprentice!';
        else rank = '🌱 筋肉ルーキー / Muscle Rookie';
        resultEls.rank.textContent = rank;

        // Share button
        const text = `【筋肉タワー】${game.floor}階到達！💪 パーフェクト${game.perfects}回！ #MuscleLove #筋肉タワー`;
        const url = 'https://www.patreon.com/cw/MuscleLove';
        shareBtn.href = `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;

        showScreen('result');
    }

    // ===== HUD =====
    function updateHUD() {
        hud.floor.textContent = game.floor;
        hud.perfect.textContent = game.perfects;
        hud.streak.textContent = game.streak;
    }

    function showPerfectPopup() {
        const popup = perfectPopup;
        popup.classList.remove('hidden');
        popup.style.animation = 'none';
        popup.offsetHeight; // force reflow
        popup.style.animation = '';
        setTimeout(() => popup.classList.add('hidden'), 800);
    }

    // ===== Drawing =====
    function drawBlock(x, y, width, imgIndex, alpha = 1, rotation = 0) {
        ctx.save();
        if (rotation !== 0) {
            ctx.translate(x + width / 2, y + BLOCK_HEIGHT / 2);
            ctx.rotate(rotation);
            ctx.translate(-(x + width / 2), -(y + BLOCK_HEIGHT / 2));
        }
        ctx.globalAlpha = alpha;

        // Draw image clipped to block
        const img = getImage(imgIndex);
        if (img && img.complete && img.naturalWidth > 0) {
            ctx.save();
            // Rounded rect clip
            const r = 4;
            ctx.beginPath();
            ctx.moveTo(x + r, y);
            ctx.lineTo(x + width - r, y);
            ctx.arcTo(x + width, y, x + width, y + r, r);
            ctx.lineTo(x + width, y + BLOCK_HEIGHT - r);
            ctx.arcTo(x + width, y + BLOCK_HEIGHT, x + width - r, y + BLOCK_HEIGHT, r);
            ctx.lineTo(x + r, y + BLOCK_HEIGHT);
            ctx.arcTo(x, y + BLOCK_HEIGHT, x, y + BLOCK_HEIGHT - r, r);
            ctx.lineTo(x, y + r);
            ctx.arcTo(x, y, x + r, y, r);
            ctx.closePath();
            ctx.clip();

            // Draw image to fill block, cover-style
            const imgAspect = img.naturalWidth / img.naturalHeight;
            const blockAspect = width / BLOCK_HEIGHT;
            let sw, sh, sx, sy;
            if (imgAspect > blockAspect) {
                sh = img.naturalHeight;
                sw = sh * blockAspect;
                sx = (img.naturalWidth - sw) / 2;
                sy = 0;
            } else {
                sw = img.naturalWidth;
                sh = sw / blockAspect;
                sx = 0;
                sy = (img.naturalHeight - sh) / 3; // bias toward top (faces)
            }
            ctx.drawImage(img, sx, sy, sw, sh, x, y, width, BLOCK_HEIGHT);

            // Overlay with semi-transparent color based on index for variety
            const hue = (imgIndex * 36) % 360;
            ctx.fillStyle = `hsla(${hue}, 80%, 50%, 0.15)`;
            ctx.fillRect(x, y, width, BLOCK_HEIGHT);

            ctx.restore();
        } else {
            // Fallback solid block
            const hue = (imgIndex * 36) % 360;
            ctx.fillStyle = `hsl(${hue}, 70%, 45%)`;
            ctx.fillRect(x, y, width, BLOCK_HEIGHT);
        }

        // Border with neon glow
        ctx.strokeStyle = 'rgba(0, 255, 255, 0.5)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(x, y, width, BLOCK_HEIGHT);

        ctx.globalAlpha = 1;
        ctx.restore();
    }

    function drawGround(camY) {
        const gy = game.groundY - camY;
        // Ground line
        ctx.fillStyle = '#1a1a3e';
        ctx.fillRect(0, gy, canvas.width, canvas.height - gy + camY);
        // Neon line
        const grad = ctx.createLinearGradient(0, gy, canvas.width, gy);
        grad.addColorStop(0, 'rgba(255, 110, 199, 0)');
        grad.addColorStop(0.3, 'rgba(255, 110, 199, 0.8)');
        grad.addColorStop(0.7, 'rgba(0, 255, 255, 0.8)');
        grad.addColorStop(1, 'rgba(0, 255, 255, 0)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, gy - 2, canvas.width, 4);
    }

    function drawBackground(camY) {
        // Starfield / grid lines
        ctx.fillStyle = '#0a0a1a';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        // Subtle grid
        ctx.strokeStyle = 'rgba(255, 110, 199, 0.03)';
        ctx.lineWidth = 1;
        const gridSize = 60;
        const offsetY = camY % gridSize;
        for (let y = -offsetY; y < canvas.height; y += gridSize) {
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(canvas.width, y);
            ctx.stroke();
        }
        for (let x = 0; x < canvas.width; x += gridSize) {
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, canvas.height);
            ctx.stroke();
        }
    }

    function drawFloorLabels(camY) {
        ctx.font = 'bold 11px sans-serif';
        ctx.fillStyle = 'rgba(255, 255, 255, 0.2)';
        ctx.textAlign = 'left';
        for (let i = 0; i < game.stack.length; i++) {
            const block = game.stack[i];
            const drawY = block.y - camY + BLOCK_HEIGHT / 2 + 4;
            if (drawY > 0 && drawY < canvas.height) {
                ctx.fillText(`${i + 1}F`, 8, drawY);
            }
        }
    }

    // ===== Game Loop =====
    let lastTime = 0;
    function gameLoop(timestamp) {
        if (!game || !game.running) return;

        const dt = Math.min((timestamp - lastTime) / 16.67, 3); // normalize to ~60fps
        lastTime = timestamp;

        update(dt);
        render();

        requestAnimationFrame(gameLoop);
    }

    function update(dt) {
        const g = game;

        // Smooth camera
        g.cameraY += (g.targetCameraY - g.cameraY) * 0.08 * dt;

        if (g.phase === 'moving') {
            // Move current block
            const cur = g.currentBlock;
            cur.x += cur.speed * cur.direction * dt;

            // Bounce off walls
            if (cur.x + cur.width > canvas.width) {
                cur.x = canvas.width - cur.width;
                cur.direction = -1;
            } else if (cur.x < 0) {
                cur.x = 0;
                cur.direction = 1;
            }
        }

        // Update falling pieces
        g.fallingPieces.forEach(p => {
            p.vy += GRAVITY * dt;
            p.y += p.vy * dt;
            p.rotation += p.rotSpeed * dt;
        });
        g.fallingPieces = g.fallingPieces.filter(p => p.y - g.cameraY < canvas.height + 100);

        // Update collapsing blocks
        if (g.phase === 'collapsing') {
            g.collapsingBlocks.forEach(b => {
                b.vy += GRAVITY * dt;
                b.x += b.vx * dt;
                b.y += b.vy * dt;
                b.rotation += b.rotSpeed * dt;
            });
        }
    }

    function render() {
        const g = game;
        const camY = g.cameraY;

        drawBackground(camY);
        drawGround(camY);

        // Draw stack
        if (g.phase !== 'collapsing' || g.collapsingBlocks.length < g.stack.length) {
            const drawn = g.phase === 'collapsing' ? g.stack.length - g.collapsingBlocks.length : g.stack.length;
            for (let i = 0; i < drawn; i++) {
                const block = g.stack[i];
                const drawY = block.y - camY;
                if (drawY > -BLOCK_HEIGHT && drawY < canvas.height) {
                    drawBlock(block.x, drawY, block.width, i % IMAGE_COUNT);
                }
            }
        }

        // Draw current moving block
        if (g.phase === 'moving') {
            const cur = g.currentBlock;
            drawBlock(cur.x, cur.y - camY, cur.width, g.floor % IMAGE_COUNT);

            // Guide line from current block down
            if (g.stack.length > 0) {
                const prev = g.stack[g.stack.length - 1];
                ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
                ctx.lineWidth = 1;
                ctx.setLineDash([4, 4]);
                ctx.beginPath();
                ctx.moveTo(cur.x, cur.y - camY + BLOCK_HEIGHT);
                ctx.lineTo(cur.x, prev.y - camY);
                ctx.moveTo(cur.x + cur.width, cur.y - camY + BLOCK_HEIGHT);
                ctx.lineTo(cur.x + cur.width, prev.y - camY);
                ctx.stroke();
                ctx.setLineDash([]);
            }
        }

        // Draw falling pieces
        g.fallingPieces.forEach(p => {
            drawBlock(p.x, p.y - camY, p.width, p.imgIndex, 0.6, p.rotation);
        });

        // Draw collapsing blocks
        g.collapsingBlocks.forEach(b => {
            drawBlock(b.x, b.y - camY, b.width, b.imgIndex, 0.7, b.rotation);
        });

        // Floor labels
        drawFloorLabels(camY);
    }

    // ===== Input =====
    function handleInput(e) {
        e.preventDefault();
        if (game && game.running && game.phase === 'moving') {
            dropBlock();
        }
    }

    canvas.addEventListener('pointerdown', handleInput);
    document.addEventListener('keydown', (e) => {
        if (e.code === 'Space' || e.key === ' ') {
            e.preventDefault();
            if (game && game.running && game.phase === 'moving') {
                dropBlock();
            }
        }
    });

    // ===== Button Handlers =====
    document.getElementById('start-btn').addEventListener('click', () => {
        getAudioCtx(); // unlock audio
        startGame();
    });

    document.getElementById('retry-btn').addEventListener('click', () => {
        startGame();
    });

    // ===== Window Resize =====
    window.addEventListener('resize', () => {
        resizeCanvas();
        if (game) {
            game.groundY = canvas.height * (1 - GROUND_HEIGHT_RATIO);
        }
    });

    // ===== Init =====
    loadImages();
    resizeCanvas();
    showScreen('title');

})();
