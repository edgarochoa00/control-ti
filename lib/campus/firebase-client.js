import { initializeApp, getApps } from 'firebase/app';
import { getAuth, setPersistence, browserSessionPersistence, signInWithEmailAndPassword, signOut, onAuthStateChanged } from 'firebase/auth';
export function clientAuth(config) { return getAuth(getApps().find(a => a.name === 'campus-client') || initializeApp(config, 'campus-client')); }
export async function login(config, email, password) { const auth = clientAuth(config); await setPersistence(auth, browserSessionPersistence); return signInWithEmailAndPassword(auth, email, password); }
export { signOut, onAuthStateChanged };
