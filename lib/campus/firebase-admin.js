import { getApps, initializeApp, cert, applicationDefault } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { CampusError } from './domain.js';

export function firebaseServices() {
  if (!process.env.FIREBASE_PROJECT_ID) throw new CampusError('Falta configurar Firebase en el servidor.', 503);
  const name = 'campus-server';
  let app = getApps().find(a => a.name === name);
  if (!app) {
    const credential = process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY ? cert({ projectId: process.env.FIREBASE_PROJECT_ID, clientEmail: process.env.FIREBASE_CLIENT_EMAIL, privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n') }) : applicationDefault();
    app = initializeApp({ projectId: process.env.FIREBASE_PROJECT_ID, credential }, name);
  }
  return { auth: getAuth(app), db: getFirestore(app) };
}
