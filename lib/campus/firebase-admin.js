import { getApps, initializeApp, cert, applicationDefault } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { CampusError } from './domain.js';

export function firebaseServices() {
  if (!process.env.FIREBASE_PROJECT_ID) throw new CampusError('Falta configurar Firebase en el servidor.', 503);
  const name = 'campus-server';
  let app = getApps().find(a => a.name === name);
  if (!app) {
    let privateKey = process.env.FIREBASE_PRIVATE_KEY;
    if (privateKey) {
      // Quitar comillas externas si Vercel las agrega
      if (privateKey.startsWith('"') && privateKey.endsWith('"')) privateKey = privateKey.slice(1, -1);
      // Normalizar: si la clave tiene \n literales (escapados), convertirlos en saltos de línea reales.
      // Si ya tiene saltos reales (tipo Secret de Vercel), este replace no hace nada.
      if (!privateKey.includes('\n')) privateKey = privateKey.replace(/\\n/g, '\n');
    }
    const credential = process.env.FIREBASE_CLIENT_EMAIL && privateKey ? cert({ projectId: process.env.FIREBASE_PROJECT_ID, clientEmail: process.env.FIREBASE_CLIENT_EMAIL, privateKey }) : applicationDefault();
    app = initializeApp({ projectId: process.env.FIREBASE_PROJECT_ID, credential }, name);
  }
  return { auth: getAuth(app), db: getFirestore(app) };
}
