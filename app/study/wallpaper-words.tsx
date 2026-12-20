import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  AppState,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { MaterialIcons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import * as Speech from "expo-speech";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import api from "../../services/api";
import { useTheme } from "@/src/context/ThemeContext";
import { parseWord } from "../../src/utils/wordParser";
import masterData from "@/assets/data/vocab_master.json";
import {
  clearWrongWordNotes,
  getHomeWordOverlayStatus,
  getWrongWordNotes,
  hasOverlayPermission,
  hasUsageStatsPermission,
  isOverlaySupported,
  OverlayWordItem,
  removeWrongWordNote,
  requestOverlayPermission,
  requestUsageStatsPermission,
  resetHomeWordOverlayPosition,
  startHomeWordOverlay,
  stopHomeWordOverlay,
  testUnlockQuizOverlay,
  updateHomeWordOverlayConfig,
  WrongWordNote,
} from "../../src/services/homeOverlay";

interface LessonOption {
  id: string;
  title: string;
  words: OverlayWordItem[];
}

type TabKey = "wallpaper" | "unlock_quiz" | "wrong_notes";

const CONFIG_STORAGE_KEY = "wallpaper_words_config_v2";

const INTERVAL_OPTIONS = [
  { label: "3s", value: 3000 },
  { label: "5s", value: 5000 },
  { label: "8s", value: 8000 },
  { label: "12s", value: 12000 },
  { label: "20s", value: 20000 },
  { label: "Mở khóa", value: 0 },
];

const OPACITY_OPTIONS = [
  { label: "60%", value: 0.6 },
  { label: "80%", value: 0.8 },
  { label: "100% (Trắng rõ)", value: 1.0 },
];

const FONT_SIZE_OPTIONS = [
  { label: "Nhỏ", value: 18 },
  { label: "Vừa", value: 22 },
  { label: "Lớn", value: 28 },
];

const POSITION_OPTIONS: { label: string; value: "top" | "center" | "bottom" }[] = [
  { label: "Trên", value: "top" },
  { label: "Giữa", value: "center" },
  { label: "Dưới", value: "bottom" },
];

export default function WallpaperWordsScreen() {
  const { colors, isDark } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { topicId: paramTopicId, tab: paramTab } = useLocalSearchParams<{
    topicId?: string;
    tab?: string;
  }>();

  const [activeTab, setActiveTab] = useState<TabKey>(
    paramTab === "wrong_notes"
      ? "wrong_notes"
      : paramTab === "unlock_quiz"
      ? "unlock_quiz"
      : "wallpaper"
  );

  const [lessons, setLessons] = useState<LessonOption[]>([]);
  const [selectedWallpaperIds, setSelectedWallpaperIds] = useState<string[]>([]);
  const [selectedQuizIds, setSelectedQuizIds] = useState<string[]>([]);
  const [loadingLessons, setLoadingLessons] = useState(true);
  const [lessonSearch, setLessonSearch] = useState("");

  const [overlayPerm, setOverlayPerm] = useState(false);
  const [usagePerm, setUsagePerm] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [busy, setBusy] = useState(false);

  const [showWallpaperWords, setShowWallpaperWords] = useState(true);
  const [unlockQuizEnabled, setUnlockQuizEnabled] = useState(false);
  const [wrongWords, setWrongWords] = useState<WrongWordNote[]>([]);

  const [intervalMs, setIntervalMs] = useState(6000);
  const [opacity, setOpacity] = useState(1.0);
  const [fontSizeSp, setFontSizeSp] = useState(22);
  const [columns, setColumns] = useState<1 | 2>(2);
  const [position, setPosition] = useState<"top" | "center" | "bottom">("top");
  const [touchThrough, setTouchThrough] = useState(false);

  const masterPoolJson = useMemo(() => {
    const arr = ((masterData as any)?.words || []).slice(0, 120).map((w: any) => ({
      word: String(w.word || "").trim(),
      pinyin: String(w.pinyin || "").trim(),
      meaning: String(w.meaning || "").trim(),
    }));
    return JSON.stringify(arr);
  }, []);

  const refreshNativeStatus = useCallback(async () => {
    try {
      const [ov, us, st, wrongList] = await Promise.all([
        hasOverlayPermission(),
        hasUsageStatsPermission(),
        getHomeWordOverlayStatus(),
        getWrongWordNotes(),
      ]);
      setOverlayPerm(ov);
      setUsagePerm(us);
      setIsRunning(st.isRunning);
      setCurrentIndex(st.currentIndex || 0);
      setWrongWords(wrongList);
    } catch {}
  }, []);

  useEffect(() => {
    refreshNativeStatus();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        refreshNativeStatus();
      }
    });
    return () => sub.remove();
  }, [refreshNativeStatus]);

  useEffect(() => {
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(CONFIG_STORAGE_KEY);
        if (raw) {
          const saved = JSON.parse(raw);
          if (typeof saved.intervalMs === "number") setIntervalMs(saved.intervalMs);
          if (typeof saved.opacity === "number") setOpacity(saved.opacity);
          if (typeof saved.fontSizeSp === "number") setFontSizeSp(saved.fontSizeSp);
          if (saved.columns === 1 || saved.columns === 2) setColumns(saved.columns);
          if (saved.position === "top" || saved.position === "center" || saved.position === "bottom") {
            setPosition(saved.position);
          }
          if (typeof saved.touchThrough === "boolean") setTouchThrough(saved.touchThrough);
          if (typeof saved.showWallpaperWords === "boolean") {
            setShowWallpaperWords(saved.showWallpaperWords);
          }
          if (typeof saved.unlockQuizEnabled === "boolean") {
            setUnlockQuizEnabled(saved.unlockQuizEnabled);
          }
          if (Array.isArray(saved.selectedWallpaperIds) && !paramTopicId) {
            setSelectedWallpaperIds(saved.selectedWallpaperIds.map(String));
          }
          if (Array.isArray(saved.selectedQuizIds)) {
            setSelectedQuizIds(saved.selectedQuizIds.map(String));
          }
        }
      } catch {}
    })();
  }, [paramTopicId]);

  const mergeWordsByIds = useCallback(
    (ids: string[]): { words: OverlayWordItem[]; label: string; selectedCount: number } => {
      const idSet = new Set(ids);
      const chosen = lessons.filter((l) => idSet.has(l.id));
      const seen = new Set<string>();
      const merged: OverlayWordItem[] = [];
      for (const l of chosen) {
        for (const w of l.words) {
          const key = w.word.trim().toLowerCase();
          if (key && !seen.has(key)) {
            seen.add(key);
            merged.push(w);
          }
        }
      }
      const label =
        chosen.length === 0
          ? "Chưa chọn bài"
          : chosen.length === 1
          ? chosen[0].title
          : `${chosen.length} bài (${merged.length} từ)`;
      return { words: merged, label, selectedCount: chosen.length };
    },
    [lessons]
  );

  const wallpaperSelection = useMemo(
    () => mergeWordsByIds(selectedWallpaperIds),
    [mergeWordsByIds, selectedWallpaperIds]
  );
  const quizSelection = useMemo(
    () => mergeWordsByIds(selectedQuizIds),
    [mergeWordsByIds, selectedQuizIds]
  );
  const wallpaperWordsJson = useMemo(
    () => JSON.stringify(wallpaperSelection.words),
    [wallpaperSelection.words]
  );
  const quizWordsJson = useMemo(
    () => JSON.stringify(quizSelection.words),
    [quizSelection.words]
  );

  useEffect(() => {
    AsyncStorage.setItem(
      CONFIG_STORAGE_KEY,
      JSON.stringify({
        intervalMs,
        opacity,
        fontSizeSp,
        columns,
        position,
        touchThrough,
        showWallpaperWords,
        unlockQuizEnabled,
        selectedWallpaperIds,
        selectedQuizIds,
      })
    ).catch(() => {});

    if (isRunning) {
      updateHomeWordOverlayConfig({
        lessonTitle: wallpaperSelection.label,
        wordsJson: wallpaperWordsJson,
        intervalMs,
        opacity,
        fontSizeSp,
        columns,
        position,
        touchThrough,
        showWallpaperWords,
        unlockQuizEnabled,
        unlockQuizTarget: 5,
        poolWordsJson: masterPoolJson,
        quizWordsJson,
      }).catch(() => {});
    }
  }, [
    intervalMs,
    opacity,
    fontSizeSp,
    columns,
    position,
    touchThrough,
    showWallpaperWords,
    unlockQuizEnabled,
    selectedWallpaperIds,
    selectedQuizIds,
    wallpaperSelection.label,
    wallpaperWordsJson,
    quizWordsJson,
    isRunning,
    masterPoolJson,
  ]);

  useEffect(() => {
    let active = true;
    (async () => {
      const built: LessonOption[] = [];
      try {
        const res = await api.get("/api/vocab/lists");
        if (res.data?.success && Array.isArray(res.data.data)) {
          for (const list of res.data.data) {
            const parsedWords: OverlayWordItem[] = (list.words || [])
              .map((w: any) => {
                const p = parseWord(w.term || w.word || "", w.def || w.meaning || "");
                return {
                  word: p.word,
                  pinyin: p.pinyin || p.reading || "",
                  meaning: p.meaning || "",
                };
              })
              .filter((item: OverlayWordItem) => item.word);

            if (parsedWords.length > 0) {
              built.push({
                id: String(list._id),
                title: list.title || "Bài học",
                words: [...parsedWords].reverse(),
              });
            }
          }
        }
      } catch {}

      const masterWords: OverlayWordItem[] = ((masterData as any)?.words || [])
        .slice(0, 120)
        .map((w: any) => ({
          word: String(w.word || "").trim(),
          pinyin: String(w.pinyin || "").trim(),
          meaning: String(w.meaning || "").trim(),
        }))
        .filter((w: OverlayWordItem) => w.word);

      if (masterWords.length > 0) {
        built.push({
          id: "master_tocfl",
          title: "Kho từ vựng TOCFL Master (Offline)",
          words: masterWords,
        });
      }

      if (!active) return;
      setLessons(built);
      const validIds = new Set(built.map((l) => l.id));
      if (paramTopicId && validIds.has(String(paramTopicId))) {
        const pid = String(paramTopicId);
        setSelectedWallpaperIds([pid]);
        setSelectedQuizIds((prev) => (prev.length > 0 ? prev : [pid]));
      } else if (built.length > 0) {
        setSelectedWallpaperIds((prev) => {
          const kept = prev.filter((id) => validIds.has(id));
          return kept.length > 0 ? kept : [built[0].id];
        });
        setSelectedQuizIds((prev) => {
          const kept = prev.filter((id) => validIds.has(id));
          return kept.length > 0 ? kept : [built[0].id];
        });
      }
      setLoadingLessons(false);
    })();
    return () => {
      active = false;
    };
  }, [paramTopicId]);

  const filteredLessons = useMemo(() => {
    const q = lessonSearch.trim().toLowerCase();
    if (!q) return lessons;
    return lessons.filter((l) => l.title.toLowerCase().includes(q));
  }, [lessons, lessonSearch]);

  const previewWords = useMemo(() => {
    const list = wallpaperSelection.words;
    if (list.length === 0) {
      return [
        { word: "個", pinyin: "gè", meaning: "cái, chiếc (lượng từ)" },
        { word: "學習", pinyin: "xué xí", meaning: "học tập" },
      ];
    }
    const first = list[currentIndex % list.length];
    const second = list[(currentIndex + 1) % list.length];
    return columns === 2 && list.length > 1 ? [first, second] : [first];
  }, [wallpaperSelection.words, currentIndex, columns]);

  const speak = (text: string) => {
    if (!text) return;
    Speech.stop();
    Speech.speak(text, { language: "zh-TW", rate: 0.85 });
  };

  const ensurePermissions = (needUsage: boolean): boolean => {
    if (!isOverlaySupported()) {
      Alert.alert(
        "Chỉ hỗ trợ Android",
        "Tính năng này sử dụng lớp phủ hệ thống Android, vui lòng dùng trên app Android đã cài đặt."
      );
      return false;
    }
    if (!overlayPerm) {
      Alert.alert(
        "Cần quyền Hiển thị trên ứng dụng khác",
        "Hãy bật quyền này để app hiển thị chữ mờ / bảng ôn tập trên màn hình điện thoại.",
        [
          { text: "Để sau", style: "cancel" },
          { text: "Mở cài đặt", onPress: () => requestOverlayPermission() },
        ]
      );
      return false;
    }
    if (needUsage && !usagePerm) {
      Alert.alert(
        "Cần quyền Truy cập sử dụng",
        "App dùng quyền này để nhận biết khi bạn rời màn hình chính và tự động dừng nhằm tiết kiệm pin.",
        [
          { text: "Để sau", style: "cancel" },
          { text: "Mở cài đặt", onPress: () => requestUsageStatsPermission() },
        ]
      );
      return false;
    }
    return true;
  };

  const syncServiceState = async (nextShowWallpaper: boolean, nextUnlockQuiz: boolean) => {
    if (!nextShowWallpaper && !nextUnlockQuiz) {
      setBusy(true);
      try {
        await stopHomeWordOverlay();
        setIsRunning(false);
      } finally {
        setBusy(false);
      }
      return;
    }

    if (!ensurePermissions(nextShowWallpaper)) return;
    if (nextShowWallpaper && wallpaperSelection.words.length === 0) {
      Alert.alert("Chưa chọn bài học", "Vui lòng tích chọn ít nhất 1 bài học để hiển thị ngoài màn hình nền.");
      return;
    }
    if (nextUnlockQuiz && quizSelection.words.length === 0 && wallpaperSelection.words.length === 0) {
      Alert.alert("Chưa chọn bài học", "Vui lòng tích chọn ít nhất 1 bài học.");
      return;
    }

    const baseWords =
      wallpaperSelection.words.length > 0 ? wallpaperSelection.words : quizSelection.words;

    setBusy(true);
    try {
      await startHomeWordOverlay(baseWords, {
        lessonTitle: wallpaperSelection.words.length > 0 ? wallpaperSelection.label : quizSelection.label,
        intervalMs,
        opacity,
        fontSizeSp,
        columns,
        position,
        touchThrough,
        showWallpaperWords: nextShowWallpaper,
        unlockQuizEnabled: nextUnlockQuiz,
        unlockQuizTarget: 5,
        poolWordsJson: masterPoolJson,
        quizWordsJson,
        resetIndex: !isRunning,
      });
      setIsRunning(true);
    } catch (e: any) {
      Alert.alert("Không thể bật", e?.message || "Đã có lỗi xảy ra.");
    } finally {
      setBusy(false);
    }
  };

  const handleToggleWallpaperService = async () => {
    if (isRunning && showWallpaperWords) {
      const nextShow = false;
      setShowWallpaperWords(nextShow);
      await syncServiceState(nextShow, unlockQuizEnabled);
    } else {
      const nextShow = true;
      setShowWallpaperWords(nextShow);
      await syncServiceState(nextShow, unlockQuizEnabled);
      if (overlayPerm && usagePerm) {
        Alert.alert(
          "Đã bật chữ màn hình nền",
          "Thoát ra Home Screen: bạn có thể giữ để kéo di chuyển chữ, bấm loa 🔊 để nghe, hoặc bấm vào chữ để mở Ô luyện viết & Phân tách Hán tự!"
        );
      }
    }
  };

  const handleToggleUnlockQuiz = async (nextVal: boolean) => {
    setUnlockQuizEnabled(nextVal);
    if (nextVal) {
      await syncServiceState(showWallpaperWords, true);
    } else if (isRunning) {
      await syncServiceState(showWallpaperWords, false);
    }
  };

  const handleTestQuizNow = async () => {
    if (!ensurePermissions(false)) return;
    const quizWordsList =
      quizSelection.words.length > 0 ? quizSelection.words : wallpaperSelection.words;
    if (quizWordsList.length === 0) {
      Alert.alert("Chưa chọn bài học", "Vui lòng tích chọn ít nhất 1 bài học để làm câu hỏi.");
      return;
    }
    try {
      await testUnlockQuizOverlay(
        wallpaperSelection.words.length > 0 ? wallpaperSelection.words : quizWordsList,
        {
          lessonTitle: quizSelection.words.length > 0 ? quizSelection.label : wallpaperSelection.label,
          intervalMs,
          opacity,
          fontSizeSp,
          columns,
          position,
          touchThrough,
          showWallpaperWords,
          unlockQuizEnabled,
          unlockQuizTarget: 5,
          poolWordsJson: masterPoolJson,
          quizWordsJson: JSON.stringify(quizWordsList),
        }
      );
    } catch (e: any) {
      Alert.alert("Lỗi", e?.message || "Không thể mở bảng test.");
    }
  };

  const handleRemoveWrong = async (w: string) => {
    await removeWrongWordNote(w);
    setWrongWords((prev) => prev.filter((item) => item.word !== w));
  };

  const handleClearAllWrong = () => {
    Alert.alert("Xóa toàn bộ câu sai?", "Danh sách note câu hay sai sẽ được làm trống.", [
      { text: "Hủy", style: "cancel" },
      {
        text: "Xóa hết",
        style: "destructive",
        onPress: async () => {
          await clearWrongWordNotes();
          setWrongWords([]);
        },
      },
    ]);
  };

  const renderPermissionCard = () => (
    <>
      <Text style={[styles.sectionTitle, { color: colors.textMuted }]}>
        QUYỀN ANDROID (CẤP 1 LẦN)
      </Text>
      <View
        style={[
          styles.card,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
      >
        <TouchableOpacity
          style={styles.permRow}
          onPress={() => requestOverlayPermission()}
        >
          <MaterialIcons
            name={overlayPerm ? "check-circle" : "error-outline"}
            size={22}
            color={overlayPerm ? "#10B981" : "#F59E0B"}
          />
          <View style={{ flex: 1 }}>
            <Text style={[styles.permTitle, { color: colors.text }]}>
              Hiển thị trên ứng dụng khác
            </Text>
            <Text style={[styles.permDesc, { color: colors.textMuted }]}>
              {overlayPerm ? "Đã cấp quyền" : "Bấm để mở Cài đặt và bật cho AI_JSMobile"}
            </Text>
          </View>
          {!overlayPerm ? (
            <Text style={[styles.permAction, { color: colors.blue }]}>Cấp quyền</Text>
          ) : null}
        </TouchableOpacity>

        <View style={[styles.divider, { backgroundColor: colors.border }]} />

        <TouchableOpacity
          style={styles.permRow}
          onPress={() => requestUsageStatsPermission()}
        >
          <MaterialIcons
            name={usagePerm ? "check-circle" : "error-outline"}
            size={22}
            color={usagePerm ? "#10B981" : "#F59E0B"}
          />
          <View style={{ flex: 1 }}>
            <Text style={[styles.permTitle, { color: colors.text }]}>
              Truy cập dữ liệu sử dụng
            </Text>
            <Text style={[styles.permDesc, { color: colors.textMuted }]}>
              {usagePerm
                ? "Đã cấp quyền (tự dừng khi rời màn hình nền)"
                : "Bấm để bật nhằm tự ẩn khi bạn mở app khác"}
            </Text>
          </View>
          {!usagePerm ? (
            <Text style={[styles.permAction, { color: colors.blue }]}>Cấp quyền</Text>
          ) : null}
        </TouchableOpacity>
      </View>
    </>
  );

  const toggleLessonSelection = (mode: "wallpaper" | "quiz", lessonId: string) => {
    const setter = mode === "wallpaper" ? setSelectedWallpaperIds : setSelectedQuizIds;
    setter((prev) =>
      prev.includes(lessonId) ? prev.filter((id) => id !== lessonId) : [...prev, lessonId]
    );
  };

  const toggleSelectAllLessons = (mode: "wallpaper" | "quiz") => {
    const current = mode === "wallpaper" ? selectedWallpaperIds : selectedQuizIds;
    const setter = mode === "wallpaper" ? setSelectedWallpaperIds : setSelectedQuizIds;
    if (current.length === lessons.length) {
      setter([]);
    } else {
      setter(lessons.map((l) => l.id));
    }
  };

  const renderLessonPicker = (mode: "wallpaper" | "quiz") => {
    const selectedIds = mode === "wallpaper" ? selectedWallpaperIds : selectedQuizIds;
    const info = mode === "wallpaper" ? wallpaperSelection : quizSelection;
    const allSelected = lessons.length > 0 && selectedIds.length === lessons.length;

    return (
      <>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            marginTop: 14,
            marginBottom: 8,
          }}
        >
          <Text style={[styles.sectionTitle, { color: colors.textMuted, marginTop: 0, marginBottom: 0 }]}>
            {mode === "wallpaper" ? "TÍCH BÀI HIỆN MÀN HÌNH NỀN" : "TÍCH BÀI LÀM CÂU HỎI MỞ KHÓA"} ({info.selectedCount} bài • {info.words.length} từ)
          </Text>
          {lessons.length > 0 ? (
            <TouchableOpacity onPress={() => toggleSelectAllLessons(mode)}>
              <Text style={{ color: colors.blue, fontSize: 12, fontWeight: "700" }}>
                {allSelected ? "Bỏ chọn hết" : "Chọn tất cả"}
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>
        <View
          style={[
            styles.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          {loadingLessons ? (
            <ActivityIndicator color={colors.blue} style={{ paddingVertical: 18 }} />
          ) : (
            <>
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  paddingHorizontal: 12,
                  paddingVertical: 8,
                  borderBottomWidth: 1,
                  borderBottomColor: colors.border,
                  gap: 8,
                }}
              >
                <MaterialIcons name="search" size={18} color={colors.textMuted} />
                <TextInput
                  value={lessonSearch}
                  onChangeText={setLessonSearch}
                  placeholder="Tìm tên bài học..."
                  placeholderTextColor={colors.textMuted}
                  style={{ flex: 1, color: colors.text, fontSize: 14, paddingVertical: 2 }}
                />
              </View>
              <ScrollView style={{ maxHeight: 240 }} nestedScrollEnabled>
                {filteredLessons.map((lesson, idx) => {
                  const active = selectedIds.includes(lesson.id);
                  return (
                    <React.Fragment key={`${mode}_${lesson.id}`}>
                      {idx > 0 ? (
                        <View style={[styles.divider, { backgroundColor: colors.border }]} />
                      ) : null}
                      <TouchableOpacity
                        style={styles.lessonRow}
                        onPress={() => toggleLessonSelection(mode, lesson.id)}
                      >
                        <MaterialIcons
                          name={active ? "check-box" : "check-box-outline-blank"}
                          size={21}
                          color={active ? colors.blue : colors.textMuted}
                        />
                        <View style={{ flex: 1 }}>
                          <Text
                            style={[
                              styles.lessonTitle,
                              { color: active ? colors.blue : colors.text },
                            ]}
                            numberOfLines={1}
                          >
                            {lesson.title}
                          </Text>
                          <Text style={[styles.lessonCount, { color: colors.textMuted }]}>
                            {lesson.words.length} từ vựng
                          </Text>
                        </View>
                      </TouchableOpacity>
                    </React.Fragment>
                  );
                })}
              </ScrollView>
            </>
          )}
        </View>
      </>
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: false }} />

      {/* Header */}
      <View
        style={[
          styles.header,
          {
            paddingTop: insets.top + 8,
            backgroundColor: colors.surface,
            borderBottomColor: colors.border,
          },
        ]}
      >
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <MaterialIcons name="arrow-back-ios" size={20} color={colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={[styles.headerTitle, { color: colors.text }]}>
            Từ vựng màn hình nền
          </Text>
          <Text style={[styles.headerSub, { color: colors.textMuted }]}>
            Widget nổi kéo thả • Nghe loa • Luyện viết • Khóa ôn 5 câu
          </Text>
        </View>
      </View>

      {/* Top 3 Optional Tabs */}
      <View
        style={[
          styles.tabBar,
          { backgroundColor: colors.surface, borderBottomColor: colors.border },
        ]}
      >
        {[
          { key: "wallpaper" as TabKey, label: "Màn hình nền" },
          { key: "unlock_quiz" as TabKey, label: "Khóa ôn 5 câu" },
          {
            key: "wrong_notes" as TabKey,
            label: `Câu sai (${wrongWords.length})`,
          },
        ].map((t) => {
          const active = activeTab === t.key;
          return (
            <TouchableOpacity
              key={t.key}
              onPress={() => setActiveTab(t.key)}
              style={[
                styles.tabItem,
                active && { borderBottomColor: colors.blue, borderBottomWidth: 2.5 },
              ]}
            >
              <Text
                style={[
                  styles.tabText,
                  { color: active ? colors.blue : colors.textMuted },
                ]}
              >
                {t.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 36 }]}
        showsVerticalScrollIndicator={false}
      >
        {activeTab === "wallpaper" ? (
          <>
            {/* Live Preview */}
            <Text style={[styles.sectionTitle, { color: colors.textMuted }]}>
              XEM TRƯỚC TRÊN HÌNH NỀN
            </Text>
            <LinearGradient
              colors={["#38BDF8", "#60A5FA", "#93C5FD"]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.previewBox}
            >
              <View
                style={[
                  styles.previewRow,
                  {
                    opacity,
                    alignItems: columns === 1 ? "center" : "flex-start",
                  },
                ]}
              >
                {previewWords.map((w, idx) => (
                  <View
                    key={`${w.word}_${idx}`}
                    style={[styles.previewCol, columns === 1 && { alignItems: "center" }]}
                  >
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                      <Text
                        style={[
                          styles.previewWord,
                          { fontSize: Math.min(26, fontSizeSp * 0.95) },
                        ]}
                        numberOfLines={1}
                      >
                        {w.word}
                      </Text>
                      <TouchableOpacity onPress={() => speak(w.word)}>
                        <Text style={{ fontSize: 16 }}>🔊</Text>
                      </TouchableOpacity>
                    </View>
                    {w.pinyin ? (
                      <Text style={styles.previewPinyin} numberOfLines={1}>
                        {w.pinyin}
                      </Text>
                    ) : null}
                    {w.meaning ? (
                      <Text
                        style={[
                          styles.previewMeaning,
                          columns === 1 && { textAlign: "center" },
                        ]}
                        numberOfLines={2}
                      >
                        {w.meaning}
                      </Text>
                    ) : null}
                  </View>
                ))}
              </View>
              <Text style={styles.previewHint}>
                {isRunning && showWallpaperWords
                  ? `Đang chạy • Từ ${(currentIndex % (wallpaperSelection.words.length || 1)) + 1}/${wallpaperSelection.words.length} • Kéo thả & bấm chữ để luyện viết`
                  : "Chữ trắng rõ, nền trong suốt • bấm loa 🔊 để nghe ngay trên hình nền"}
              </Text>
            </LinearGradient>

            {renderPermissionCard()}
            {renderLessonPicker("wallpaper")}

            {/* Customization */}
            <Text style={[styles.sectionTitle, { color: colors.textMuted }]}>
              TÙY CHỈNH HIỂN THỊ
            </Text>
            <View
              style={[
                styles.card,
                { backgroundColor: colors.surface, borderColor: colors.border, padding: 14, gap: 14 },
              ]}
            >
              <View>
                <Text style={[styles.optLabel, { color: colors.text }]}>Kiểu hiển thị</Text>
                <View style={styles.chipRow}>
                  {[
                    { label: "2 từ song song", value: 2 as const },
                    { label: "1 từ ở giữa", value: 1 as const },
                  ].map((opt) => (
                    <TouchableOpacity
                      key={opt.value}
                      style={[
                        styles.chip,
                        {
                          backgroundColor:
                            columns === opt.value
                              ? colors.blue
                              : isDark
                              ? colors.surfaceAlt
                              : "#F1F5F9",
                        },
                      ]}
                      onPress={() => setColumns(opt.value)}
                    >
                      <Text
                        style={{
                          color: columns === opt.value ? "#FFF" : colors.text,
                          fontWeight: "600",
                          fontSize: 13,
                        }}
                      >
                        {opt.label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              <View>
                <Text style={[styles.optLabel, { color: colors.text }]}>
                  Tốc độ đổi từ tuần tự
                </Text>
                <View style={styles.chipRow}>
                  {INTERVAL_OPTIONS.map((opt) => (
                    <TouchableOpacity
                      key={opt.value}
                      style={[
                        styles.chip,
                        {
                          backgroundColor:
                            intervalMs === opt.value
                              ? colors.blue
                              : isDark
                              ? colors.surfaceAlt
                              : "#F1F5F9",
                        },
                      ]}
                      onPress={() => setIntervalMs(opt.value)}
                    >
                      <Text
                        style={{
                          color: intervalMs === opt.value ? "#FFF" : colors.text,
                          fontWeight: "600",
                          fontSize: 13,
                        }}
                      >
                        {opt.label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              <View>
                <Text style={[styles.optLabel, { color: colors.text }]}>Độ mờ chữ</Text>
                <View style={styles.chipRow}>
                  {OPACITY_OPTIONS.map((opt) => (
                    <TouchableOpacity
                      key={opt.value}
                      style={[
                        styles.chip,
                        {
                          backgroundColor:
                            opacity === opt.value
                              ? colors.blue
                              : isDark
                              ? colors.surfaceAlt
                              : "#F1F5F9",
                        },
                      ]}
                      onPress={() => setOpacity(opt.value)}
                    >
                      <Text
                        style={{
                          color: opacity === opt.value ? "#FFF" : colors.text,
                          fontWeight: "600",
                          fontSize: 13,
                        }}
                      >
                        {opt.label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              <View>
                <Text style={[styles.optLabel, { color: colors.text }]}>Cỡ chữ & Vị trí</Text>
                <View style={[styles.chipRow, { marginBottom: 8 }]}>
                  {FONT_SIZE_OPTIONS.map((opt) => (
                    <TouchableOpacity
                      key={opt.value}
                      style={[
                        styles.chip,
                        {
                          backgroundColor:
                            fontSizeSp === opt.value
                              ? colors.blue
                              : isDark
                              ? colors.surfaceAlt
                              : "#F1F5F9",
                        },
                      ]}
                      onPress={() => setFontSizeSp(opt.value)}
                    >
                      <Text
                        style={{
                          color: fontSizeSp === opt.value ? "#FFF" : colors.text,
                          fontWeight: "600",
                          fontSize: 13,
                        }}
                      >
                        {opt.label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <View style={styles.chipRow}>
                  {POSITION_OPTIONS.map((opt) => (
                    <TouchableOpacity
                      key={opt.value}
                      style={[
                        styles.chip,
                        {
                          backgroundColor:
                            position === opt.value
                              ? colors.blue
                              : isDark
                              ? colors.surfaceAlt
                              : "#F1F5F9",
                        },
                      ]}
                      onPress={() => {
                        setPosition(opt.value);
                        resetHomeWordOverlayPosition().catch(() => {});
                      }}
                    >
                      <Text
                        style={{
                          color: position === opt.value ? "#FFF" : colors.text,
                          fontWeight: "600",
                          fontSize: 13,
                        }}
                      >
                        {opt.label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              <View style={styles.switchRow}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.optLabel, { color: colors.text, marginBottom: 2 }]}>
                    Kéo di chuyển, nghe loa & chạm luyện viết
                  </Text>
                  <Text style={[styles.permDesc, { color: colors.textMuted }]}>
                    Giữ để kéo vị trí; bấm 🔊 để nghe; bấm vào chữ để luyện viết & tách bộ thủ
                  </Text>
                </View>
                <Switch value={!touchThrough} onValueChange={(val) => setTouchThrough(!val)} />
              </View>
            </View>

            <TouchableOpacity
              style={[
                styles.mainBtn,
                {
                  backgroundColor:
                    isRunning && showWallpaperWords ? "#EF4444" : colors.blue,
                },
              ]}
              onPress={handleToggleWallpaperService}
              disabled={busy}
              activeOpacity={0.85}
            >
              {busy ? (
                <ActivityIndicator color="#FFF" />
              ) : (
                <>
                  <MaterialIcons
                    name={
                      isRunning && showWallpaperWords
                        ? "stop-circle"
                        : "play-circle-filled"
                    }
                    size={22}
                    color="#FFF"
                  />
                  <Text style={styles.mainBtnText}>
                    {isRunning && showWallpaperWords
                      ? "Tắt hiển thị màn hình nền"
                      : "Bật hiển thị ngoài màn hình nền"}
                  </Text>
                </>
              )}
            </TouchableOpacity>
          </>
        ) : activeTab === "unlock_quiz" ? (
          <>
            <View
              style={[
                styles.card,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                  padding: 16,
                  marginTop: 14,
                  gap: 12,
                },
              ]}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                <MaterialIcons name="lock-open" size={24} color={colors.blue} />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.permTitle, { color: colors.text, fontSize: 16 }]}>
                    Tab tùy chọn: Ôn 5 câu khi mở khóa
                  </Text>
                  <Text style={[styles.permDesc, { color: colors.textMuted }]}>
                    Giữ nguyên vân tay & hình vẽ mở khóa của máy
                  </Text>
                </View>
                <Switch value={unlockQuizEnabled} onValueChange={handleToggleUnlockQuiz} />
              </View>

              <Text style={[styles.permDesc, { color: colors.textMuted, lineHeight: 19 }]}>
                • Sau khi bạn mở vân tay hoặc vẽ hình vào máy, bảng câu hỏi "Nhìn nghĩa chọn Hán tự" sẽ hiện lên.{"\n"}
                • Chọn đáp án → báo Đúng/Sai ngay lập tức rồi tự qua câu tiếp theo.{"\n"}
                • Trả lời đúng đủ <Text style={{ fontWeight: "700", color: colors.text }}>5 câu</Text> thì tự đóng vào màn hình chính (luôn có nút <Text style={{ fontWeight: "700" }}>Bỏ qua ✕</Text> nếu đang vội).{"\n"}
                • Câu trả lời sai được tự động note lại vào tab <Text style={{ fontWeight: "700", color: colors.text }}>Câu sai</Text>.
              </Text>
            </View>

            {renderPermissionCard()}
            {renderLessonPicker("quiz")}

            <TouchableOpacity
              style={[styles.mainBtn, { backgroundColor: colors.blue }]}
              onPress={handleTestQuizNow}
              activeOpacity={0.85}
            >
              <MaterialIcons name="quiz" size={20} color="#FFF" />
              <Text style={styles.mainBtnText}>Test thử bảng 5 câu ngay</Text>
            </TouchableOpacity>
          </>
        ) : (
          <>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                marginTop: 14,
                marginBottom: 8,
              }}
            >
              <Text style={[styles.sectionTitle, { color: colors.textMuted, marginTop: 0, marginBottom: 0 }]}>
                CÂU HAY SAI ĐÃ NOTE ({wrongWords.length})
              </Text>
              {wrongWords.length > 0 ? (
                <TouchableOpacity onPress={handleClearAllWrong}>
                  <Text style={{ color: "#EF4444", fontSize: 12, fontWeight: "700" }}>
                    Xóa tất cả
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>

            {wrongWords.length === 0 ? (
              <View
                style={[
                  styles.card,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                    padding: 24,
                    alignItems: "center",
                    gap: 8,
                  },
                ]}
              >
                <MaterialIcons name="check-circle-outline" size={36} color="#10B981" />
                <Text style={[styles.permTitle, { color: colors.text }]}>
                  Chưa có câu sai nào được note
                </Text>
                <Text style={[styles.permDesc, { color: colors.textMuted, textAlign: "center" }]}>
                  Khi bạn chọn sai ở Khóa ôn 5 câu hoặc bài Trắc nghiệm nghĩa, từ đó sẽ tự động lưu vào đây để ôn lại.
                </Text>
              </View>
            ) : (
              <View
                style={[
                  styles.card,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                ]}
              >
                {wrongWords.map((item, idx) => (
                  <React.Fragment key={`${item.word}_${idx}`}>
                    {idx > 0 ? (
                      <View style={[styles.divider, { backgroundColor: colors.border }]} />
                    ) : null}
                    <View style={styles.wrongRow}>
                      <View style={{ flex: 1 }}>
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                          <Text style={[styles.wrongWord, { color: colors.text }]}>
                            {item.word}
                          </Text>
                          <View
                            style={{
                              backgroundColor: isDark ? "#7F1D1D" : "#FEE2E2",
                              paddingHorizontal: 7,
                              paddingVertical: 2,
                              borderRadius: 999,
                            }}
                          >
                            <Text
                              style={{
                                fontSize: 11,
                                fontWeight: "700",
                                color: isDark ? "#FCA5A5" : "#DC2626",
                              }}
                            >
                              Sai {item.wrongCount || 1} lần
                            </Text>
                          </View>
                        </View>
                        {item.pinyin ? (
                          <Text style={[styles.wrongPinyin, { color: colors.blue }]}>
                            {item.pinyin}
                          </Text>
                        ) : null}
                        {item.meaning ? (
                          <Text style={[styles.wrongMeaning, { color: colors.textMuted }]}>
                            {item.meaning}
                          </Text>
                        ) : null}
                      </View>

                      <View style={{ flexDirection: "row", gap: 6 }}>
                        <TouchableOpacity
                          onPress={() => speak(item.word)}
                          style={[
                            styles.smallIconBtn,
                            { backgroundColor: isDark ? colors.surfaceAlt : "#DBEAFE" },
                          ]}
                        >
                          <MaterialIcons name="volume-up" size={18} color={colors.blue} />
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() =>
                            router.push({
                              pathname: "/study/quick-practice" as any,
                              params: {
                                word: item.word,
                                pinyin: item.pinyin,
                                meaning: item.meaning,
                              },
                            })
                          }
                          style={[
                            styles.smallIconBtn,
                            { backgroundColor: isDark ? "#064E3B" : "#ECFDF5" },
                          ]}
                        >
                          <MaterialIcons name="draw" size={18} color="#10B981" />
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => handleRemoveWrong(item.word)}
                          style={[
                            styles.smallIconBtn,
                            { backgroundColor: isDark ? colors.surfaceAlt : "#F1F5F9" },
                          ]}
                        >
                          <MaterialIcons name="done" size={18} color={colors.textMuted} />
                        </TouchableOpacity>
                      </View>
                    </View>
                  </React.Fragment>
                ))}
              </View>
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    gap: 8,
  },
  backBtn: { padding: 6 },
  headerTitle: { fontSize: 18, fontWeight: "700" },
  headerSub: { fontSize: 12, marginTop: 2 },
  tabBar: {
    flexDirection: "row",
    borderBottomWidth: 1,
  },
  tabItem: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 12,
  },
  tabText: {
    fontSize: 13,
    fontWeight: "700",
  },
  content: { padding: 16 },
  sectionTitle: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.6,
    marginTop: 14,
    marginBottom: 8,
  },
  previewBox: {
    borderRadius: 16,
    padding: 18,
    minHeight: 132,
    justifyContent: "space-between",
  },
  previewRow: {
    flexDirection: "row",
    gap: 16,
  },
  previewCol: {
    flex: 1,
  },
  previewWord: {
    color: "#FFFFFF",
    fontWeight: "700",
    textShadowColor: "rgba(0,0,0,0.45)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  previewPinyin: {
    color: "#FFFFFF",
    fontSize: 13,
    marginTop: 2,
    textShadowColor: "rgba(0,0,0,0.4)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  previewMeaning: {
    color: "#FFFFFF",
    fontSize: 13,
    marginTop: 2,
    textShadowColor: "rgba(0,0,0,0.4)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  previewHint: {
    color: "rgba(255,255,255,0.85)",
    fontSize: 11,
    marginTop: 14,
  },
  card: {
    borderRadius: 14,
    borderWidth: 1,
    overflow: "hidden",
  },
  permRow: {
    flexDirection: "row",
    alignItems: "center",
    padding: 14,
    gap: 12,
  },
  permTitle: { fontSize: 14, fontWeight: "600" },
  permDesc: { fontSize: 12, marginTop: 2 },
  permAction: { fontSize: 13, fontWeight: "700" },
  divider: { height: 1 },
  lessonRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 12,
  },
  lessonTitle: { fontSize: 14, fontWeight: "600" },
  lessonCount: { fontSize: 12, marginTop: 1 },
  optLabel: { fontSize: 13, fontWeight: "700", marginBottom: 8 },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
  },
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingTop: 4,
  },
  mainBtn: {
    marginTop: 20,
    borderRadius: 14,
    paddingVertical: 15,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  mainBtnText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "700",
  },
  wrongRow: {
    flexDirection: "row",
    alignItems: "center",
    padding: 14,
    gap: 10,
  },
  wrongWord: { fontSize: 20, fontWeight: "800" },
  wrongPinyin: { fontSize: 13, fontWeight: "600", marginTop: 2 },
  wrongMeaning: { fontSize: 13, marginTop: 2 },
  smallIconBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
});
