import AsyncStorage from "@react-native-async-storage/async-storage";
import { NativeModules, Platform } from "react-native";

export interface OverlayWordItem {
  word: string;
  pinyin: string;
  meaning: string;
}

export interface WrongWordNote {
  word: string;
  pinyin: string;
  meaning: string;
  wrongCount: number;
  lastWrongAt: number;
}

export interface OverlayConfig {
  lessonTitle: string;
  intervalMs: number;
  opacity: number;
  fontSizeSp: number;
  columns: 1 | 2;
  position: "top" | "center" | "bottom";
  touchThrough: boolean;
  showWallpaperWords?: boolean;
  unlockQuizEnabled?: boolean;
  unlockQuizTarget?: number;
  wordsJson?: string;
  poolWordsJson?: string;
  quizWordsJson?: string;
  resetIndex?: boolean;
}

export interface OverlayStatus {
  isRunning: boolean;
  currentIndex: number;
  lessonTitle: string;
  showWallpaperWords: boolean;
  unlockQuizEnabled: boolean;
}

const WRONG_WORDS_FALLBACK_KEY = "wallpaper_wrong_words_v1";

const NativeOverlay = NativeModules.HomeWordOverlay as
  | {
      hasOverlayPermission(): Promise<boolean>;
      requestOverlayPermission(): Promise<boolean>;
      hasUsageStatsPermission(): Promise<boolean>;
      requestUsageStatsPermission(): Promise<boolean>;
      startOverlay(wordsJson: string, config: OverlayConfig): Promise<boolean>;
      updateConfig(config: Partial<OverlayConfig>): Promise<boolean>;
      testUnlockQuiz(wordsJson: string, config: OverlayConfig): Promise<boolean>;
      resetPosition(): Promise<boolean>;
      stopOverlay(): Promise<boolean>;
      getStatus(): Promise<OverlayStatus>;
      getWrongWords(): Promise<string>;
      addWrongWord(word: string, pinyin: string, meaning: string): Promise<boolean>;
      removeWrongWord(word: string): Promise<boolean>;
      clearWrongWords(): Promise<boolean>;
    }
  | undefined;

export function isOverlaySupported(): boolean {
  return Platform.OS === "android" && Boolean(NativeOverlay);
}

export async function hasOverlayPermission(): Promise<boolean> {
  if (!isOverlaySupported()) return false;
  return NativeOverlay!.hasOverlayPermission();
}

export async function requestOverlayPermission(): Promise<void> {
  if (!isOverlaySupported()) return;
  await NativeOverlay!.requestOverlayPermission();
}

export async function hasUsageStatsPermission(): Promise<boolean> {
  if (!isOverlaySupported()) return false;
  return NativeOverlay!.hasUsageStatsPermission();
}

export async function requestUsageStatsPermission(): Promise<void> {
  if (!isOverlaySupported()) return;
  await NativeOverlay!.requestUsageStatsPermission();
}

function normalizeWords(words: OverlayWordItem[]): OverlayWordItem[] {
  return words
    .map((w) => ({
      word: String(w.word || "").trim(),
      pinyin: String(w.pinyin || "").trim(),
      meaning: String(w.meaning || "").trim(),
    }))
    .filter((w) => w.word.length > 0);
}

export async function startHomeWordOverlay(
  words: OverlayWordItem[],
  config: OverlayConfig
): Promise<boolean> {
  if (!isOverlaySupported()) {
    throw new Error("Tính năng này chỉ hỗ trợ trên bản app Android.");
  }
  const cleanWords = normalizeWords(words);
  if (cleanWords.length === 0) {
    throw new Error("Bài học này chưa có từ vựng nào.");
  }
  return NativeOverlay!.startOverlay(JSON.stringify(cleanWords), config);
}

export async function updateHomeWordOverlayConfig(
  config: Partial<OverlayConfig>
): Promise<boolean> {
  if (!isOverlaySupported()) return false;
  return NativeOverlay!.updateConfig(config);
}

export async function testUnlockQuizOverlay(
  words: OverlayWordItem[],
  config: OverlayConfig
): Promise<boolean> {
  if (!isOverlaySupported()) {
    throw new Error("Tính năng này chỉ hỗ trợ trên bản app Android.");
  }
  const cleanWords = normalizeWords(words);
  if (cleanWords.length === 0) {
    throw new Error("Bài học này chưa có từ vựng nào.");
  }
  return NativeOverlay!.testUnlockQuiz(JSON.stringify(cleanWords), config);
}

export async function stopHomeWordOverlay(): Promise<boolean> {
  if (!isOverlaySupported()) return false;
  return NativeOverlay!.stopOverlay();
}

export async function resetHomeWordOverlayPosition(): Promise<boolean> {
  if (!isOverlaySupported()) return false;
  return NativeOverlay!.resetPosition();
}

export async function getHomeWordOverlayStatus(): Promise<OverlayStatus> {
  if (!isOverlaySupported()) {
    return {
      isRunning: false,
      currentIndex: 0,
      lessonTitle: "",
      showWallpaperWords: true,
      unlockQuizEnabled: false,
    };
  }
  return NativeOverlay!.getStatus();
}

export async function getWrongWordNotes(): Promise<WrongWordNote[]> {
  if (isOverlaySupported()) {
    try {
      const raw = await NativeOverlay!.getWrongWords();
      const parsed = JSON.parse(raw || "[]");
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  try {
    const raw = await AsyncStorage.getItem(WRONG_WORDS_FALLBACK_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function addWrongWordNote(
  word: string,
  pinyin: string,
  meaning: string
): Promise<void> {
  const cleanWord = word.trim();
  if (!cleanWord) return;
  if (isOverlaySupported()) {
    await NativeOverlay!.addWrongWord(cleanWord, pinyin.trim(), meaning.trim());
    return;
  }
  const list = await getWrongWordNotes();
  const now = Date.now();
  const idx = list.findIndex((x) => x.word === cleanWord);
  if (idx >= 0) {
    list[idx] = {
      ...list[idx],
      pinyin: pinyin.trim() || list[idx].pinyin,
      meaning: meaning.trim() || list[idx].meaning,
      wrongCount: (list[idx].wrongCount || 1) + 1,
      lastWrongAt: now,
    };
  } else {
    list.unshift({
      word: cleanWord,
      pinyin: pinyin.trim(),
      meaning: meaning.trim(),
      wrongCount: 1,
      lastWrongAt: now,
    });
  }
  await AsyncStorage.setItem(WRONG_WORDS_FALLBACK_KEY, JSON.stringify(list));
}

export async function removeWrongWordNote(word: string): Promise<void> {
  const cleanWord = word.trim();
  if (isOverlaySupported()) {
    await NativeOverlay!.removeWrongWord(cleanWord);
    return;
  }
  const list = await getWrongWordNotes();
  await AsyncStorage.setItem(
    WRONG_WORDS_FALLBACK_KEY,
    JSON.stringify(list.filter((x) => x.word !== cleanWord))
  );
}

export async function clearWrongWordNotes(): Promise<void> {
  if (isOverlaySupported()) {
    await NativeOverlay!.clearWrongWords();
    return;
  }
  await AsyncStorage.setItem(WRONG_WORDS_FALLBACK_KEY, "[]");
}
