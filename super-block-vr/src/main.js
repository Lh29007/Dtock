import * as THREE from 'three';
import { VRButton } from 'three/examples/jsm/webxr/VRButton.js';

// ============================================================
// Constantes de gameplay
// ============================================================
const ARENA_RADIUS = 17;          // distance d'apparition des ennemis
const PLAYER_BULLET_SPEED = 45;   // m/s (temps de jeu)
const ENEMY_BULLET_SPEED = 3.2;   // m/s (temps de jeu) : lentes, esquivables
const ENEMY_SPEED = 1.1;          // m/s (temps de jeu)
const ENEMY_STOP_DISTANCE = 7;    // distance à laquelle l'ennemi s'arrête
const ENEMY_FIRE_RANGE = 22;
const ENEMY_HIT_RADIUS = 0.75;
const PLAYER_HIT_RADIUS = 0.3;
const MIN_TIME_SCALE = 0.05;      // temps quasi figé quand le joueur ne bouge pas
const MAX_TIME_SCALE = 1.0;       // temps normal quand le joueur bouge vite
const SPEED_LOW = 0.05;           // m/s : en dessous -> temps figé
const SPEED_HIGH = 0.8;           // m/s : au-dessus -> temps normal
const WAVE_BREAK = 2.5;           // secondes réelles entre deux vagues

// ============================================================
// Renderer / scène / caméra
// ============================================================
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');
document.getElementById('app').appendChild(renderer.domElement);
document.body.appendChild(VRButton.createButton(renderer));

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xe9e9ee);
scene.fog = new THREE.Fog(0xe9e9ee, 30, 70);

// Le "rig" représente le sol sous le joueur ; la caméra (casque) est son enfant.
const rig = new THREE.Group();
scene.add(rig);
const camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.05, 150);
rig.add(camera);

// ============================================================
// Éclairage avec ombres directionnelles
// ============================================================
scene.add(new THREE.HemisphereLight(0xffffff, 0xb0b0b8, 1.1));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(8, 16, 6);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -25, right: 25, top: 25, bottom: -25, near: 1, far: 60 });
sun.shadow.camera.updateProjectionMatrix();
sun.shadow.bias = -0.0005;
scene.add(sun);

// ============================================================
// Matériaux et géométries partagés (évite les fuites mémoire)
// ============================================================
const matFloor = new THREE.MeshStandardMaterial({ color: 0xf5f5f7, roughness: 0.95 });
const matPillar = new THREE.MeshStandardMaterial({ color: 0xd4d6dc, roughness: 0.6 });
const matRed = new THREE.MeshStandardMaterial({ color: 0xff1f2d, roughness: 0.4, emissive: 0x330000 });
const matBlack = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.5, metalness: 0.3 });
const matLaser = new THREE.LineBasicMaterial({ color: 0xff2020 });
const matEnemyBall = new THREE.MeshBasicMaterial({ color: 0xff1f2d });
const matEnemyTrail = new THREE.MeshBasicMaterial({ color: 0xff5050, transparent: true, opacity: 0.45 });
const matPlayerBall = new THREE.MeshBasicMaterial({ color: 0x111111 });
const matPlayerTrail = new THREE.MeshBasicMaterial({ color: 0x555555, transparent: true, opacity: 0.5 });

const geoBall = new THREE.SphereGeometry(1, 10, 8);
const geoTrail = new THREE.CylinderGeometry(0.5, 0.2, 1, 6);
const geoEnemyBody = new THREE.BoxGeometry(0.7, 0.7, 0.7);
const geoEnemyHead = new THREE.SphereGeometry(0.28, 16, 12);
const geoDebris = new THREE.BoxGeometry(0.14, 0.14, 0.14);

// ============================================================
// Arène : sol + piliers géométriques
// ============================================================
const floor = new THREE.Mesh(new THREE.CircleGeometry(40, 64), matFloor);
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);

const PILLAR_COUNT = 12;
for (let i = 0; i < PILLAR_COUNT; i++) {
  const a = (i / PILLAR_COUNT) * Math.PI * 2 + 0.2;
  const r = 9 + (i % 3) * 2.5;
  const h = 2.2 + (i % 4) * 0.7;
  const pillar = new THREE.Mesh(new THREE.BoxGeometry(1.2, h, 1.2), matPillar);
  pillar.position.set(Math.cos(a) * r, h / 2, Math.sin(a) * r);
  pillar.castShadow = true;
  pillar.receiveShadow = true;
  scene.add(pillar);
}

// ============================================================
// Pistolet + rayon laser (attaché à la manette droite)
// ============================================================
const GUN_MUZZLE = new THREE.Vector3(0, 0.02, -0.29);

function makeGun() {
  const gun = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.1, 0.22), matBlack);
  body.position.set(0, 0, -0.05);
  const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.035, 0.16), matBlack);
  barrel.position.set(0, 0.02, -0.2);
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.1, 0.05), matBlack);
  grip.position.set(0, -0.08, 0.02);
  grip.rotation.x = 0.25;
  gun.add(body, barrel, grip);

  const laserGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 0.02, -0.29),
    new THREE.Vector3(0, 0.02, -40),
  ]);
  gun.add(new THREE.Line(laserGeo, matLaser));
  gun.visible = false;
  return gun;
}

// ============================================================
// Contrôleurs VR
// ============================================================
const controllers = [renderer.xr.getController(0), renderer.xr.getController(1)];
const guns = [makeGun(), makeGun()];
let gunIndex = 0;

function updateGunHand() {
  let idx = controllers.findIndex((c) => c.userData.hand === 'right');
  if (idx < 0) idx = controllers.findIndex((c) => c.userData.hand);
  if (idx < 0) idx = 0;
  gunIndex = idx;
  guns.forEach((g, i) => (g.visible = i === gunIndex));
}

controllers.forEach((c, i) => {
  rig.add(c);
  c.add(guns[i]);
  c.addEventListener('connected', (e) => {
    c.userData.hand = e.data.handedness;
    updateGunHand();
  });
  c.addEventListener('disconnected', () => {
    c.userData.hand = null;
    updateGunHand();
  });
  c.addEventListener('selectstart', () => {
    ensureAudio();
    if (i === gunIndex) shoot(i);
  });
});

// ============================================================
// Overlay rouge quand le joueur est touché
// ============================================================
const flash = new THREE.Mesh(
  new THREE.PlaneGeometry(2.4, 2.4),
  new THREE.MeshBasicMaterial({ color: 0xff0000, transparent: true, opacity: 0, depthTest: false, depthWrite: false })
);
flash.position.set(0, 0, -0.3);
flash.renderOrder = 999;
camera.add(flash);
let flashT = 0;

// ============================================================
// HUD 3D : CanvasTexture affiché dans l'arène
// ============================================================
const hudCanvas = document.createElement('canvas');
hudCanvas.width = 512;
hudCanvas.height = 256;
const hudCtx = hudCanvas.getContext('2d');
const hudTex = new THREE.CanvasTexture(hudCanvas);
const hud = new THREE.Mesh(
  new THREE.PlaneGeometry(3.2, 1.6),
  new THREE.MeshBasicMaterial({ map: hudTex, transparent: true, side: THREE.DoubleSide })
);
hud.position.set(0, 2.6, -9);
scene.add(hud);
let hudTimer = 0;

function drawHUD() {
  const g = hudCtx;
  g.fillStyle = 'rgba(20, 20, 24, 0.85)';
  g.fillRect(0, 0, 512, 256);
  g.fillStyle = '#ffffff';
  g.font = 'bold 56px sans-serif';
  g.textAlign = 'left';
  g.fillText(`VAGUE ${wave}`, 24, 80);
  g.fillText(`SCORE ${score}`, 24, 160);
  g.fillStyle = timeScale < 0.3 ? '#ff5050' : '#9be89b';
  g.font = 'bold 40px sans-serif';
  g.fillText(`TEMPS x${timeScale.toFixed(2)}   MORTS ${deaths}`, 24, 225);
  hudTex.needsUpdate = true;
}

// ============================================================
// Audio procédural (Web Audio API, aucun fichier)
// ============================================================
let audioCtx = null;
let noiseBuffer = null;

function ensureAudio() {
  if (!audioCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    audioCtx = new AC();
  }
  if (audioCtx.state === 'suspended') audioCtx.resume();
}

function playTone(f0, f1, dur, vol, type) {
  if (!audioCtx) return;
  const t = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(f0, t);
  osc.frequency.exponentialRampToValueAtTime(Math.max(f1, 1), t + dur);
  gain.gain.setValueAtTime(vol, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(gain).connect(audioCtx.destination);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

function playNoise(dur, freq, vol, filterType) {
  if (!audioCtx) return;
  const t = audioCtx.currentTime;
  if (!noiseBuffer) {
    noiseBuffer = audioCtx.createBuffer(1, audioCtx.sampleRate, audioCtx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  const src = audioCtx.createBufferSource();
  src.buffer = noiseBuffer;
  const filter = audioCtx.createBiquadFilter();
  filter.type = filterType;
  filter.frequency.value = freq;
  const gain = audioCtx.createGain();
  gain.gain.setValueAtTime(vol, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(filter).connect(gain).connect(audioCtx.destination);
  src.start(t);
  src.stop(t + dur + 0.02);
}

const sfx = {
  shoot: () => {
    playNoise(0.12, 3000, 0.5, 'highpass');
    playTone(900, 120, 0.15, 0.25, 'square');
  },
  enemyShot: () => playTone(420, 220, 0.14, 0.12, 'sine'),
  hit: () => {
    playTone(1300, 260, 0.22, 0.3, 'triangle');
    playNoise(0.1, 4000, 0.3, 'highpass');
  },
  explode: () => {
    playNoise(0.7, 500, 0.9, 'lowpass');
    playTone(160, 28, 0.55, 0.45, 'sine');
  },
  hurt: () => {
    playTone(320, 40, 0.7, 0.5, 'sawtooth');
    playNoise(0.3, 300, 0.6, 'lowpass');
  },
};

// ============================================================
// Entités
// ============================================================
const enemies = [];        // { group, pos, shootT }
const enemyBullets = [];   // { group, pos, vel, life }
const playerBullets = [];  // { group, pos, vel, life }
const debris = [];         // { mesh, vel, spin, life, resting }
const pendingSpawns = [];  // { delay }

let wave = 0;
let score = 0;
let deaths = 0;
let waveCooldown = 0;
let timeScale = 1;

const tmp = new THREE.Vector3();
const tmpC = new THREE.Vector3();
const headPos = new THREE.Vector3();

function makeBullet(kind) {
  const isEnemy = kind === 'enemy';
  const ballRadius = isEnemy ? 0.09 : 0.04;
  const trailLen = isEnemy ? 1.0 : 0.5;
  const group = new THREE.Group();

  const ball = new THREE.Mesh(geoBall, isEnemy ? matEnemyBall : matPlayerBall);
  ball.scale.setScalar(ballRadius);

  const trail = new THREE.Mesh(geoTrail, isEnemy ? matEnemyTrail : matPlayerTrail);
  trail.scale.set(ballRadius, trailLen, ballRadius);
  trail.rotation.x = Math.PI / 2;
  trail.position.z = -trailLen / 2; // traînée derrière la balle (la balle regarde +Z)

  group.add(ball, trail);
  return group;
}

function createEnemy(x, z) {
  const group = new THREE.Group();
  const body = new THREE.Mesh(geoEnemyBody, matRed);
  body.castShadow = true;
  const head = new THREE.Mesh(geoEnemyHead, matRed);
  head.position.y = 0.6;
  head.castShadow = true;
  group.add(body, head);
  group.position.set(x, 1.1, z);
  scene.add(group);
  return { group, pos: group.position, shootT: 1.2 + Math.random() * 1.5 };
}

function spawnEnemy() {
  const a = Math.random() * Math.PI * 2;
  enemies.push(createEnemy(Math.cos(a) * ARENA_RADIUS, Math.sin(a) * ARENA_RADIUS));
}

function startWave() {
  wave++;
  const count = 2 + wave * 2;
  for (let i = 0; i < count; i++) pendingSpawns.push({ delay: i * 0.35 });
  waveCooldown = WAVE_BREAK;
}

function clearAll() {
  enemies.forEach((e) => scene.remove(e.group));
  enemies.length = 0;
  enemyBullets.forEach((b) => scene.remove(b.group));
  enemyBullets.length = 0;
  playerBullets.forEach((b) => scene.remove(b.group));
  playerBullets.length = 0;
  debris.forEach((d) => scene.remove(d.mesh));
  debris.length = 0;
  pendingSpawns.length = 0;
}

function resetWave() {
  clearAll();
  wave--; // la vague recommence avec le même numéro
  startWave();
}

function onPlayerHit() {
  sfx.hurt();
  flashT = 1;
  deaths++;
  resetWave();
}

function killEnemy(e) {
  const idx = enemies.indexOf(e);
  if (idx >= 0) enemies.splice(idx, 1);
  scene.remove(e.group);

  const center = new THREE.Vector3(e.pos.x, e.pos.y + 0.3, e.pos.z);
  for (let i = 0; i < 14; i++) {
    const mesh = new THREE.Mesh(geoDebris, matRed);
    mesh.castShadow = true;
    mesh.position.copy(center).add(new THREE.Vector3((Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.4));
    scene.add(mesh);
    debris.push({
      mesh,
      vel: new THREE.Vector3((Math.random() - 0.5) * 5, Math.random() * 4 + 1, (Math.random() - 0.5) * 5),
      spin: new THREE.Vector3(Math.random() * 8 - 4, Math.random() * 8 - 4, Math.random() * 8 - 4),
      life: 6,
      resting: false,
    });
  }
  score += 100;
  sfx.hit();
  sfx.explode();
}

function shoot(i) {
  const c = controllers[i];
  c.updateMatrixWorld(true);
  const origin = GUN_MUZZLE.clone().applyMatrix4(c.matrixWorld);
  const dir = new THREE.Vector3(0, 0, -1).transformDirection(c.matrixWorld);

  const b = makeBullet('player');
  b.position.copy(origin);
  b.lookAt(tmp.copy(origin).add(dir));
  scene.add(b);
  playerBullets.push({ group: b, pos: b.position, vel: dir.multiplyScalar(PLAYER_BULLET_SPEED), life: 3 });
  sfx.shoot();
}

function fireEnemy(e) {
  const origin = new THREE.Vector3(e.pos.x, e.pos.y + 0.6, e.pos.z);
  const dir = headPos.clone().sub(origin).normalize();
  const b = makeBullet('enemy');
  b.position.copy(origin);
  scene.add(b);
  enemyBullets.push({ group: b, pos: b.position, vel: dir.multiplyScalar(ENEMY_BULLET_SPEED), life: 12 });
  sfx.enemyShot();
}

// ============================================================
// Mesure de la vitesse réelle (casque + 2 manettes) -> temps du jeu
// ============================================================
const prevHead = new THREE.Vector3();
const prevCtrl = [new THREE.Vector3(), new THREE.Vector3()];
let warmupFrames = 5;

function measureMaxSpeed(dt) {
  if (warmupFrames > 0) {
    warmupFrames--;
    camera.getWorldPosition(prevHead);
    controllers.forEach((c, i) => c.getWorldPosition(prevCtrl[i]));
    return 0;
  }
  let max = 0;
  camera.getWorldPosition(tmp);
  max = Math.max(max, tmp.distanceTo(prevHead) / dt);
  prevHead.copy(tmp);
  controllers.forEach((c, i) => {
    c.getWorldPosition(tmp);
    max = Math.max(max, tmp.distanceTo(prevCtrl[i]) / dt);
    prevCtrl[i].copy(tmp);
  });
  return Math.min(max, 5); // plafond : évite les pics au moment de la connexion
}

// ============================================================
// Mise à jour (temps du jeu = temps réel * timeScale)
// ============================================================
function updateEnemies(gdt) {
  camera.getWorldPosition(headPos);
  for (const e of enemies) {
    const dx = headPos.x - e.pos.x;
    const dz = headPos.z - e.pos.z;
    const dist = Math.hypot(dx, dz);
    if (dist > ENEMY_STOP_DISTANCE) {
      const s = (ENEMY_SPEED * gdt) / dist;
      e.pos.x += dx * s;
      e.pos.z += dz * s;
    }
    e.group.rotation.y = Math.atan2(dx, dz);
    e.group.children[0].rotation.y += gdt * 2;

    e.shootT -= gdt;
    if (e.shootT <= 0 && dist <= ENEMY_FIRE_RANGE) {
      e.shootT = 2.2 + Math.random() * 1.8;
      fireEnemy(e);
    }
  }
}

function updateEnemyBullets(gdt) {
  for (let i = enemyBullets.length - 1; i >= 0; i--) {
    const b = enemyBullets[i];
    b.pos.addScaledVector(b.vel, gdt);
    b.life -= gdt;
    b.group.lookAt(tmp.copy(b.pos).add(b.vel));

    if (b.pos.distanceTo(headPos) < PLAYER_HIT_RADIUS) {
      scene.remove(b.group);
      enemyBullets.splice(i, 1);
      onPlayerHit();
      return; // la vague a été réinitialisée
    }
    if (b.life <= 0 || b.pos.length() > 80) {
      scene.remove(b.group);
      enemyBullets.splice(i, 1);
    }
  }
}

function updatePlayerBullets(gdt) {
  for (let i = playerBullets.length - 1; i >= 0; i--) {
    const b = playerBullets[i];
    b.pos.addScaledVector(b.vel, gdt);
    b.life -= gdt;
    b.group.lookAt(tmp.copy(b.pos).add(b.vel));

    let hit = false;
    for (const e of enemies) {
      tmpC.set(e.pos.x, e.pos.y + 0.3, e.pos.z);
      if (b.pos.distanceTo(tmpC) < ENEMY_HIT_RADIUS) {
        killEnemy(e);
        hit = true;
        break;
      }
    }
    if (hit || b.life <= 0 || b.pos.length() > 80) {
      scene.remove(b.group);
      playerBullets.splice(i, 1);
    }
  }
}

function updateDebris(gdt) {
  for (let i = debris.length - 1; i >= 0; i--) {
    const d = debris[i];
    d.life -= gdt;
    if (!d.resting) {
      d.vel.y -= 9.8 * gdt;
      d.mesh.position.addScaledVector(d.vel, gdt);
      if (d.mesh.position.y < 0.07) {
        d.mesh.position.y = 0.07;
        d.vel.y *= -0.35;
        d.vel.x *= 0.6;
        d.vel.z *= 0.6;
        if (Math.abs(d.vel.y) < 0.4) {
          d.vel.set(0, 0, 0);
          d.resting = true;
        }
      }
      d.mesh.rotation.x += d.spin.x * gdt;
      d.mesh.rotation.y += d.spin.y * gdt;
    }
    if (d.life <= 0) {
      scene.remove(d.mesh);
      debris.splice(i, 1);
    }
  }
}

function update(realDt) {
  const dt = Math.max(realDt, 1e-4);

  // 1) Temps du jeu selon le mouvement réel du joueur
  const speed = measureMaxSpeed(dt);
  const t = THREE.MathUtils.clamp((speed - SPEED_LOW) / (SPEED_HIGH - SPEED_LOW), 0, 1);
  const target = MIN_TIME_SCALE + (MAX_TIME_SCALE - MIN_TIME_SCALE) * t;
  timeScale += (target - timeScale) * (1 - Math.exp(-dt * 10));
  const gdt = dt * timeScale;

  // 2) Entités au temps du jeu
  updateEnemies(gdt);
  updateEnemyBullets(gdt);
  updatePlayerBullets(gdt);
  updateDebris(gdt);

  // 3) Apparitions et vagues (temps réel)
  for (let i = pendingSpawns.length - 1; i >= 0; i--) {
    pendingSpawns[i].delay -= dt;
    if (pendingSpawns[i].delay <= 0) {
      spawnEnemy();
      pendingSpawns.splice(i, 1);
    }
  }
  if (pendingSpawns.length === 0 && enemies.length === 0) {
    waveCooldown -= dt;
    if (waveCooldown <= 0) startWave();
  }

  // 4) Retour visuel de dégât
  flash.material.opacity = flashT * 0.55;
  flashT = Math.max(0, flashT - dt * 2.5);

  // 5) HUD (10 Hz)
  hudTimer -= dt;
  if (hudTimer <= 0) {
    drawHUD();
    hudTimer = 0.1;
  }
}

// ============================================================
// Boucle de rendu + démarrage
// ============================================================
const clock = new THREE.Clock();
startWave();
drawHUD();

document.addEventListener('pointerdown', ensureAudio);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);
  update(dt);
  renderer.render(scene, camera);
});
