// Ajoute au AndroidManifest généré par Capacitor ce qu'exige un casque Meta Quest :
// head tracking, OpenGL ES 3, catégorie VR de lancement et orientation paysage.
// Script idempotent : relancer ne duplique rien.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const MANIFEST = 'android/app/src/main/AndroidManifest.xml';

if (!existsSync(MANIFEST)) {
  console.error(`Introuvable : ${MANIFEST}. Lance d'abord "npx cap add android".`);
  process.exit(1);
}

let xml = readFileSync(MANIFEST, 'utf8');

if (xml.includes('android.hardware.vr.headtracking')) {
  console.log('AndroidManifest déjà patché pour Meta Quest.');
  process.exit(0);
}

const features = [
  '    <uses-feature android:name="android.hardware.vr.headtracking" android:version="1" android:required="true" />',
  '    <uses-feature android:glEsVersion="0x00030000" android:required="true" />',
].join('\n');

if (!xml.includes('<application')) {
  throw new Error('Balise <application> introuvable dans le manifest.');
}
xml = xml.replace('<application', `${features}\n\n    <application`);

// Métadonnée Meta : appareils supportés
xml = xml.replace(
  /(<application\b[^>]*>)/,
  '$1\n        <meta-data android:name="com.oculus.supportedDevices" android:value="quest|quest2" />'
);

// Catégorie VR pour que l'application apparaisse dans la bibliothèque du casque
const launcher = '<category android:name="android.intent.category.LAUNCHER" />';
if (!xml.includes(launcher)) {
  throw new Error('Catégorie LAUNCHER introuvable dans le manifest.');
}
xml = xml.replace(
  launcher,
  `${launcher}\n                <category android:name="com.oculus.intent.category.VR" />`
);

// Orientation paysage sur l'activité principale
const before = xml;
xml = xml.replace(
  /(<activity\b[^>]*android:name="\.MainActivity")/,
  '$1 android:screenOrientation="landscape"'
);
if (xml === before) {
  console.warn('Avertissement : activité .MainActivity non trouvée, orientation non forcée.');
}

writeFileSync(MANIFEST, xml, 'utf8');
console.log('AndroidManifest patché : headtracking, GLES 3.0, catégorie VR, paysage.');
