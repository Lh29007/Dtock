# SUPER-BLOCK VR

Shooter WebXR inspiré de Superhot pour Meta Quest 2. Zéro asset externe : tout est généré en code
(géométrie Three.js primitive, audio procédural Web Audio API).

## Contrôles
- Pistolet dans la main droite (détecté automatiquement).
- Gâchette : tirer. Le rayon rouge indique la visée.
- Le temps ne s'écoule que si tu bouges : immobile, le jeu est quasi figé (x0.05).
- Esquive les balles rouges des ennemis en bougeant la tête.

## Développement
    npm install
    npm run dev

## Build APK (GitHub Actions)
Le workflow `.github/workflows/build-super-block-vr.yml` compile l'APK à chaque push sur `main`.
L'APK est disponible dans les artifacts : `super-block-vr-debug-apk`.
