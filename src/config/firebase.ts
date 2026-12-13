import AsyncStorage from "@react-native-async-storage/async-storage";
import { getApp, getApps, initializeApp } from "firebase/app";
import * as firebaseAuth from "firebase/auth";
import { getFirestore } from "firebase/firestore";
import { Platform } from "react-native";

const firebaseConfig = {
  apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY ?? "AIzaSyDJlukfTQB0o5EvxS77RS9FQdBmw5MZ-Yg",
  authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN ?? "adaptive-learning-16402.firebaseapp.com",
  projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID ?? "adaptive-learning-16402",
  storageBucket: process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET ?? "adaptive-learning-16402.firebasestorage.app",
  messagingSenderId: process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID ?? "528567094285",
  appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID ?? "1:528567094285:web:9caaa636e7d7a4b0e05944",
};

const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();

function createAuth() {
  if (Platform.OS === "web") {
    return firebaseAuth.getAuth(app);
  }
  try {
    const getRnPersistence = (
      firebaseAuth as unknown as {
        getReactNativePersistence?: (storage: typeof AsyncStorage) => firebaseAuth.Persistence;
      }
    ).getReactNativePersistence;

    if (typeof getRnPersistence === "function") {
      return firebaseAuth.initializeAuth(app, {
        persistence: getRnPersistence(AsyncStorage),
      });
    }
  } catch {
    // Already initialized during Fast Refresh; fall back to getAuth(app)
  }
  return firebaseAuth.getAuth(app);
}

export const auth = createAuth();
export const db = getFirestore(app);
export default app;
