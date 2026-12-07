import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore';
import { getFunctions } from 'firebase/functions';
import { getStorage } from 'firebase/storage';

// --- FIREBASE CONFIG ---
const firebaseConfig = {
  apiKey:            import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain:        import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId:         import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket:     import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId:             import.meta.env.VITE_FIREBASE_APP_ID,
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
// Функции — в Европе рядом с базой (eur3), переезд из us-central1 07.12.2026 (memory: функции в Европе)
export const FUNCTIONS_REGION = 'europe-west1';
export const functions = getFunctions(app, FUNCTIONS_REGION);

// Protection against re-initialization
let db;
try {
  db = initializeFirestore(app, {
    localCache: persistentLocalCache({
      tabManager: persistentMultipleTabManager()
    })
  }, "hostella");
} catch {
  console.log('Firestore already initialized, using existing instance');
  db = getFirestore(app, "hostella");
}

export { db };

export const storage = getStorage(app);

export const APP_ID = 'hostella-multi-v4';
export const PUBLIC_DATA_PATH = ['artifacts', APP_ID, 'public', 'data'];
// Адрес REST для чтения больших коллекций фоновым потоком (utils/collectionStore)
export const REST_DOCUMENTS = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/hostella/documents`;
