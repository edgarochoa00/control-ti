import { createRequire } from 'node:module';
import path from 'node:path';
import { CampusError } from './domain.js';

const require = createRequire(path.join(process.cwd(), 'package.json'));
const { getApps, initializeApp, cert, applicationDefault } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');

export function firebaseServices() {
  if (!process.env.FIREBASE_PROJECT_ID) throw new CampusError('Falta configurar Firebase en el servidor.', 503);
  const name = 'campus-server';
  let app = getApps().find(a => a.name === name);
  if (!app) {
    let privateKey = process.env.FIREBASE_PRIVATE_KEY;
    if (privateKey) {
      if ((privateKey.startsWith('"') && privateKey.endsWith('"')) || (privateKey.startsWith("'") && privateKey.endsWith("'"))) {
        privateKey = privateKey.slice(1, -1);
      }
      privateKey = privateKey.replace(/\r/g, '').replace(/\\n/g, '\n').trim();
    }
    const credential = process.env.FIREBASE_CLIENT_EMAIL && privateKey ? cert({ projectId: process.env.FIREBASE_PROJECT_ID, clientEmail: process.env.FIREBASE_CLIENT_EMAIL, privateKey }) : applicationDefault();
    app = initializeApp({ projectId: process.env.FIREBASE_PROJECT_ID, credential }, name);
  }
  return { auth: getAuth(app), db: getFirestore(app) };
}
