import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  BackHandler,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { MaterialIcons } from "@expo/vector-icons";
import * as Speech from "expo-speech";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import api from "../../services/api";
import { useTheme } from "@/src/context/ThemeContext";
import StrokeOrderPractice from "../../components/StrokeOrderPractice";
import { SINO_VIETNAMESE_DICT } from "./kanji-search";
import masterData from "@/assets/data/vocab_master.json";
import { addWrongWordNote, OverlayWordItem } from "../../src/services/homeOverlay";

interface RadicalBlock {
  radical: string;
  radicalId?: number;
  hanViet?: string;
  pinyin?: string;
  meaning?: string;
  color?: string;
}

interface CharBreakdown {
  char: string;
  pinyin?: string;
  hanViet?: string;
  meaning?: string;
  radicals: RadicalBlock[];
  story?: string;
}

interface WordAnalysisData {
  word: string;
  pinyin?: string;
  hanviet?: string;
  meaning?: string;
  characters?: CharBreakdown[];
  combinedStory?: string;
}

interface QuizQuestion {
  target: OverlayWordItem;
  options: OverlayWordItem[];
}

type PracticeTab = "write" | "quiz";

export default function QuickPracticeScreen() {
  const { colors, isDark } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{
    word?: string;
    pinyin?: string;
    meaning?: string;
  }>();

  const word = String(params.word || "").trim();
  const initialPinyin = String(params.pinyin || "").trim();
  const initialMeaning = String(params.meaning || "").trim();

  const [tab, setTab] = useState<PracticeTab>("write");

  const hanziChars = useMemo(
    () =>
      word
        .split("")
        .filter((ch) => /[\u4e00-\u9fff\u3400-\u4dbf]/.test(ch)),
    [word]
  );

  const [selectedCharIdx, setSelectedCharIdx] = useState(0);
  const [loadingAnalysis, setLoadingAnalysis] = useState(false);
  const [analysis, setAnalysis] = useState<WordAnalysisData | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  // Quiz state (Nhìn nghĩa chọn Hán tự — 5 câu)
  const [quizCorrect, setQuizCorrect] = useState(0);
  const [quizWrongCount, setQuizWrongCount] = useState(0);
  const [quizQuestion, setQuizQuestion] = useState<QuizQuestion | null>(null);
  const [pickedWord, setPickedWord] = useState<string | null>(null);
  const [quizCompleted, setQuizCompleted] = useState(false);

  const quizPool: OverlayWordItem[] = useMemo(() => {
    const base: OverlayWordItem[] = ((masterData as any)?.words || [])
      .slice(0, 120)
      .map((w: any) => ({
        word: String(w.word || "").trim(),
        pinyin: String(w.pinyin || "").trim(),
        meaning: String(w.meaning || "").trim(),
      }))
      .filter((w: OverlayWordItem) => w.word && w.meaning);

    if (word && (initialMeaning || analysis?.meaning)) {
      const targetItem: OverlayWordItem = {
        word,
        pinyin: analysis?.pinyin || initialPinyin,
        meaning: analysis?.meaning || initialMeaning,
      };
      if (!base.some((b) => b.word === word)) {
        return [targetItem, ...base];
      }
    }
    return base;
  }, [word, initialPinyin, initialMeaning, analysis]);

  const buildNextQuestion = useCallback(
    (preferCurrentWord = false) => {
      if (quizPool.length === 0) return;
      const target =
        preferCurrentWord && word && (initialMeaning || analysis?.meaning)
          ? quizPool.find((x) => x.word === word) || quizPool[0]
          : quizPool[Math.floor(Math.random() * quizPool.length)];
      const distractors = quizPool
        .filter((x) => x.word !== target.word)
        .sort(() => Math.random() - 0.5)
        .slice(0, 3);
      const options = [target, ...distractors].sort(() => Math.random() - 0.5);
      setQuizQuestion({ target, options });
      setPickedWord(null);
    },
    [quizPool, word, initialMeaning, analysis]
  );

  const resetQuiz = useCallback(() => {
    setQuizCorrect(0);
    setQuizWrongCount(0);
    setQuizCompleted(false);
    buildNextQuestion(true);
  }, [buildNextQuestion]);

  useEffect(() => {
    if (tab === "quiz" && !quizQuestion) {
      resetQuiz();
    }
  }, [tab, quizQuestion, resetQuiz]);

  useEffect(() => {
    setSelectedCharIdx(0);
  }, [word]);

  useEffect(() => {
    if (!word) return;
    let active = true;
    setLoadingAnalysis(true);
    setAnalysis(null);
    setAnalysisError(null);

    api
      .get(`/api/kanji/word-analysis?word=${encodeURIComponent(word)}`, {
        timeout: 45000,
      })
      .then((res) => {
        if (!active) return;
        if (res.data?.success && res.data?.data) {
          setAnalysis(res.data.data);
        } else {
          setAnalysisError("Chưa có dữ liệu phân tích cho từ này.");
        }
      })
      .catch((err: any) => {
        if (!active) return;
        setAnalysisError(
          err?.response?.data?.error || "Không thể kết nối máy chủ phân tách Hán tự."
        );
      })
      .finally(() => {
        if (active) setLoadingAnalysis(false);
      });

    return () => {
      active = false;
    };
  }, [word]);

  const activeChar = hanziChars[selectedCharIdx] || hanziChars[0] || "";
  const activeDict = activeChar ? SINO_VIETNAMESE_DICT[activeChar] : undefined;
  const activeCharAnalysis = useMemo(() => {
    return (analysis?.characters || []).find((c) => c.char === activeChar);
  }, [analysis, activeChar]);

  const speak = (text: string) => {
    if (!text) return;
    Speech.stop();
    Speech.speak(text, { language: "zh-TW", rate: 0.85 });
  };

  const handleAnswerQuiz = async (chosenWord: string) => {
    if (!quizQuestion || pickedWord !== null) return;
    setPickedWord(chosenWord);
    const { target } = quizQuestion;
    const isCorrect = chosenWord === target.word;
    speak(target.word);

    if (isCorrect) {
      const nextScore = quizCorrect + 1;
      setQuizCorrect(nextScore);
      setTimeout(() => {
        if (nextScore >= 5) {
          setQuizCompleted(true);
        } else {
          buildNextQuestion(false);
        }
      }, 750);
    } else {
      setQuizWrongCount((c) => c + 1);
      addWrongWordNote(target.word, target.pinyin, target.meaning).catch(() => {});
      setTimeout(() => {
        buildNextQuestion(false);
      }, 1200);
    }
  };

  const handleReturnToWallpaper = () => {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    if (Platform.OS === "web") {
      if (typeof window !== "undefined" && window.history.length > 1) {
        window.history.back();
        return;
      }
      router.replace("/study/master-dictionary" as any);
      return;
    }
    BackHandler.exitApp();
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: false }} />

      {/* Top Bar */}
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
        <TouchableOpacity onPress={handleReturnToWallpaper} style={styles.iconBtn}>
          <MaterialIcons name="close" size={22} color={colors.text} />
        </TouchableOpacity>

        <View style={{ flex: 1 }}>
          <Text style={[styles.headerTitle, { color: colors.text }]} numberOfLines={1}>
            Luyện viết & Trắc nghiệm nhanh
          </Text>
          <Text style={[styles.headerSub, { color: colors.textMuted }]} numberOfLines={1}>
            Chạm từ màn hình nền
          </Text>
        </View>

        <TouchableOpacity
          onPress={() => router.replace("/(tabs)" as any)}
          style={[
            styles.homePill,
            { backgroundColor: isDark ? colors.surfaceAlt : "#EEF2FF" },
          ]}
        >
          <MaterialIcons name="apps" size={16} color={colors.blue} />
          <Text style={[styles.homePillText, { color: colors.blue }]}>Vào app</Text>
        </TouchableOpacity>
      </View>

      {/* Mode Switch Tabs */}
      <View
        style={[
          styles.tabBar,
          { backgroundColor: colors.surface, borderBottomColor: colors.border },
        ]}
      >
        <TouchableOpacity
          onPress={() => setTab("write")}
          style={[
            styles.tabItem,
            tab === "write" && { borderBottomColor: colors.blue, borderBottomWidth: 2.5 },
          ]}
        >
          <Text
            style={[
              styles.tabText,
              { color: tab === "write" ? colors.blue : colors.textMuted },
            ]}
          >
            Luyện viết & Phân tách
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => setTab("quiz")}
          style={[
            styles.tabItem,
            tab === "quiz" && { borderBottomColor: colors.blue, borderBottomWidth: 2.5 },
          ]}
        >
          <Text
            style={[
              styles.tabText,
              { color: tab === "quiz" ? colors.blue : colors.textMuted },
            ]}
          >
            Nhìn nghĩa chọn Hán tự (5 câu)
          </Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 32 }]}
        showsVerticalScrollIndicator={false}
      >
        {tab === "write" ? (
          <>
            {/* Word Summary Card */}
            <View
              style={[
                styles.wordCard,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <View style={styles.wordTopRow}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.wordMain, { color: colors.text }]}>{word || "—"}</Text>
                  <Text style={[styles.wordPinyin, { color: colors.blue }]}>
                    {analysis?.pinyin || initialPinyin || ""}
                    {analysis?.hanviet ? `  •  [${analysis.hanviet}]` : ""}
                  </Text>
                  <Text style={[styles.wordMeaning, { color: colors.textMuted }]}>
                    {analysis?.meaning || initialMeaning || ""}
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={() => speak(word)}
                  style={[
                    styles.speakBtn,
                    { backgroundColor: isDark ? colors.surfaceAlt : "#DBEAFE" },
                  ]}
                >
                  <MaterialIcons name="volume-up" size={22} color={colors.blue} />
                </TouchableOpacity>
              </View>
            </View>

            {/* Writing Practice Box */}
            <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
              Ô LUYỆN VIẾT CHỮ HÁN
            </Text>
            <View
              style={[
                styles.card,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              {hanziChars.length === 0 ? (
                <Text style={[styles.emptyNote, { color: colors.textMuted }]}>
                  Từ này không chứa ký tự chữ Hán để luyện viết nét.
                </Text>
              ) : (
                <>
                  {hanziChars.length > 1 ? (
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.charTabRow}
                    >
                      {hanziChars.map((ch, idx) => {
                        const active = idx === selectedCharIdx;
                        return (
                          <TouchableOpacity
                            key={`${ch}_${idx}`}
                            onPress={() => setSelectedCharIdx(idx)}
                            style={[
                              styles.charTab,
                              {
                                backgroundColor: active
                                  ? colors.blue
                                  : isDark
                                  ? colors.surfaceAlt
                                  : "#F1F5F9",
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.charTabText,
                                { color: active ? "#FFF" : colors.text },
                              ]}
                            >
                              {ch}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </ScrollView>
                  ) : null}

                  <View style={{ alignItems: "center", paddingVertical: 8 }}>
                    <StrokeOrderPractice
                      key={`stroke_${activeChar}_${selectedCharIdx}`}
                      character={activeChar}
                      charIndex={selectedCharIdx}
                      pinyin={activeCharAnalysis?.pinyin || activeDict?.pinyin}
                      vietnameseReading={activeCharAnalysis?.hanViet || activeDict?.hanviet}
                      size={185}
                    />
                  </View>
                </>
              )}
            </View>

            {/* Radical Decomposition Section */}
            <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
              PHÂN TÁCH HÁN TỰ & BỘ THỦ
            </Text>
            <View
              style={[
                styles.card,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              {loadingAnalysis ? (
                <View style={styles.loadingBox}>
                  <ActivityIndicator color={colors.blue} />
                  <Text style={[styles.loadingText, { color: colors.textMuted }]}>
                    Đang phân tách bộ thủ Hán tự...
                  </Text>
                </View>
              ) : analysis?.characters && analysis.characters.length > 0 ? (
                <View style={{ gap: 14 }}>
                  {analysis.characters.map((chItem, idx) => (
                    <View
                      key={`${chItem.char}_${idx}`}
                      style={[
                        styles.charDecompBlock,
                        idx > 0 && {
                          borderTopWidth: StyleSheet.hairlineWidth,
                          borderTopColor: colors.border,
                          paddingTop: 14,
                        },
                      ]}
                    >
                      <View style={styles.charDecompHeader}>
                        <TouchableOpacity
                          onPress={() => {
                            const foundIdx = hanziChars.indexOf(chItem.char);
                            if (foundIdx >= 0) setSelectedCharIdx(foundIdx);
                            speak(chItem.char);
                          }}
                          style={[
                            styles.charBadge,
                            { backgroundColor: isDark ? colors.surfaceAlt : "#EEF2FF" },
                          ]}
                        >
                          <Text style={[styles.charBadgeText, { color: colors.blue }]}>
                            {chItem.char}
                          </Text>
                        </TouchableOpacity>
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.charMetaTitle, { color: colors.text }]}>
                            {chItem.hanViet ? `Hán Việt: ${chItem.hanViet}` : chItem.char}
                            {chItem.pinyin ? `  •  ${chItem.pinyin}` : ""}
                          </Text>
                          {chItem.meaning ? (
                            <Text style={[styles.charMetaSub, { color: colors.textMuted }]}>
                              {chItem.meaning}
                            </Text>
                          ) : null}
                        </View>
                      </View>

                      {chItem.radicals && chItem.radicals.length > 0 ? (
                        <View style={styles.radicalsWrap}>
                          {chItem.radicals.map((rad, rIdx) => (
                            <View
                              key={`${rad.radical}_${rIdx}`}
                              style={[
                                styles.radicalChip,
                                {
                                  borderColor: rad.color || colors.blue,
                                  backgroundColor: isDark ? colors.surfaceAlt : "#F8FAFC",
                                },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.radicalGlyph,
                                  { color: rad.color || colors.blue },
                                ]}
                              >
                                {rad.radical}
                              </Text>
                              <View>
                                <Text style={[styles.radicalTitle, { color: colors.text }]}>
                                  {rad.hanViet || rad.pinyin || "Bộ thủ"}
                                </Text>
                                {rad.meaning ? (
                                  <Text
                                    style={[
                                      styles.radicalMeaning,
                                      { color: colors.textMuted },
                                    ]}
                                  >
                                    {rad.meaning}
                                  </Text>
                                ) : null}
                              </View>
                            </View>
                          ))}
                        </View>
                      ) : null}

                      {chItem.story ? (
                        <Text style={[styles.storyText, { color: colors.textMuted }]}>
                          💡 {chItem.story}
                        </Text>
                      ) : null}
                    </View>
                  ))}

                  {analysis.combinedStory ? (
                    <View
                      style={[
                        styles.combinedBox,
                        { backgroundColor: isDark ? colors.surfaceAlt : "#FEF3C7" },
                      ]}
                    >
                      <Text
                        style={[
                          styles.combinedText,
                          { color: isDark ? "#FDE68A" : "#92400E" },
                        ]}
                      >
                        ✨ {analysis.combinedStory}
                      </Text>
                    </View>
                  ) : null}
                </View>
              ) : (
                <View style={{ gap: 6 }}>
                  {activeDict ? (
                    <Text style={[styles.charMetaTitle, { color: colors.text }]}>
                      {activeChar}: Hán Việt "{activeDict.hanviet}" — {activeDict.meaning}
                    </Text>
                  ) : null}
                  <Text style={[styles.emptyNote, { color: colors.textMuted }]}>
                    {analysisError || "Chưa có dữ liệu phân tách bộ thủ."}
                  </Text>
                </View>
              )}
            </View>
          </>
        ) : (
          <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border, gap: 12 }]}>
            {quizCompleted ? (
              <View style={{ alignItems: "center", paddingVertical: 18, gap: 10 }}>
                <MaterialIcons name="emoji-events" size={44} color="#F59E0B" />
                <Text style={[styles.wordMain, { color: colors.text, fontSize: 22 }]}>
                  Hoàn thành 5/5 câu đúng!
                </Text>
                <Text style={[styles.emptyNote, { color: colors.textMuted, textAlign: "center" }]}>
                  {quizWrongCount > 0
                    ? `Bạn sai ${quizWrongCount} lần — các câu sai đã được tự động note vào mục Câu sai.`
                    : "Tuyệt vời! Bạn không sai câu nào."}
                </Text>
                <View style={{ flexDirection: "row", gap: 10, marginTop: 8 }}>
                  <TouchableOpacity
                    onPress={resetQuiz}
                    style={[styles.quizBtn, { backgroundColor: colors.blue }]}
                  >
                    <Text style={styles.doneBtnText}>Làm tiếp 5 câu</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() =>
                      router.push({
                        pathname: "/study/wallpaper-words" as any,
                        params: { tab: "wrong_notes" },
                      })
                    }
                    style={[
                      styles.quizBtn,
                      { backgroundColor: isDark ? colors.surfaceAlt : "#F1F5F9" },
                    ]}
                  >
                    <Text style={{ color: colors.text, fontWeight: "700" }}>Xem câu sai</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : quizQuestion ? (
              <>
                <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                  <Text style={{ color: colors.blue, fontWeight: "700", fontSize: 13 }}>
                    Đúng {quizCorrect} / 5 câu
                  </Text>
                  <TouchableOpacity onPress={() => speak(quizQuestion.target.word)}>
                    <MaterialIcons name="volume-up" size={22} color={colors.blue} />
                  </TouchableOpacity>
                </View>

                <Text style={[styles.wordMain, { color: colors.text, fontSize: 22 }]}>
                  {quizQuestion.target.meaning}
                </Text>

                <View style={{ gap: 10 }}>
                  {quizQuestion.options.map((opt) => {
                    const isPicked = pickedWord === opt.word;
                    const isTarget = opt.word === quizQuestion.target.word;
                    let borderCol = colors.border;
                    let bgCol = isDark ? colors.surfaceAlt : "#F8FAFC";
                    if (pickedWord !== null) {
                      if (isTarget) {
                        borderCol = "#22C55E";
                        bgCol = isDark ? "#14532D" : "#DCFCE7";
                      } else if (isPicked) {
                        borderCol = "#EF4444";
                        bgCol = isDark ? "#7F1D1D" : "#FEE2E2";
                      }
                    }
                    return (
                      <TouchableOpacity
                        key={opt.word}
                        disabled={pickedWord !== null}
                        onPress={() => handleAnswerQuiz(opt.word)}
                        style={[
                          styles.quizOption,
                          { borderColor: borderCol, backgroundColor: bgCol },
                        ]}
                      >
                        <Text style={[styles.quizOptionWord, { color: colors.text }]}>
                          {opt.word}
                        </Text>
                        {pickedWord !== null && opt.pinyin ? (
                          <Text style={{ color: colors.textMuted, fontSize: 13 }}>
                            {opt.pinyin}
                          </Text>
                        ) : null}
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {pickedWord !== null ? (
                  <Text
                    style={{
                      fontWeight: "700",
                      fontSize: 13,
                      color:
                        pickedWord === quizQuestion.target.word ? "#16A34A" : "#DC2626",
                    }}
                  >
                    {pickedWord === quizQuestion.target.word
                      ? `✓ Chính xác! (${quizQuestion.target.pinyin})`
                      : `✕ Sai rồi — Đáp án: ${quizQuestion.target.word} (${quizQuestion.target.pinyin}) • Đã note câu sai`}
                  </Text>
                ) : null}
              </>
            ) : null}
          </View>
        )}

        <TouchableOpacity
          onPress={handleReturnToWallpaper}
          style={[styles.doneBtn, { backgroundColor: colors.blue }]}
        >
          <MaterialIcons name="wallpaper" size={18} color="#FFF" />
          <Text style={styles.doneBtnText}>Quay lại màn hình nền</Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingBottom: 10,
    borderBottomWidth: 1,
    gap: 8,
  },
  iconBtn: { padding: 6 },
  headerTitle: { fontSize: 16, fontWeight: "700" },
  headerSub: { fontSize: 12 },
  homePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  homePillText: { fontSize: 12, fontWeight: "700" },
  tabBar: {
    flexDirection: "row",
    borderBottomWidth: 1,
  },
  tabItem: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 11,
  },
  tabText: {
    fontSize: 13,
    fontWeight: "700",
  },
  scrollContent: { padding: 16 },
  wordCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
  },
  wordTopRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  wordMain: { fontSize: 32, fontWeight: "800" },
  wordPinyin: { fontSize: 15, fontWeight: "600", marginTop: 4 },
  wordMeaning: { fontSize: 14, marginTop: 4, lineHeight: 20 },
  speakBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.6,
    marginTop: 16,
    marginBottom: 8,
  },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
  },
  charTabRow: {
    flexDirection: "row",
    gap: 8,
    paddingBottom: 10,
  },
  charTab: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 10,
  },
  charTabText: { fontSize: 18, fontWeight: "700" },
  loadingBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 12,
  },
  loadingText: { fontSize: 13 },
  emptyNote: { fontSize: 13, lineHeight: 19 },
  charDecompBlock: { gap: 10 },
  charDecompHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  charBadge: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  charBadgeText: { fontSize: 24, fontWeight: "800" },
  charMetaTitle: { fontSize: 14, fontWeight: "700" },
  charMetaSub: { fontSize: 13, marginTop: 2 },
  radicalsWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  radicalChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1.5,
  },
  radicalGlyph: { fontSize: 20, fontWeight: "800" },
  radicalTitle: { fontSize: 12, fontWeight: "700" },
  radicalMeaning: { fontSize: 11 },
  storyText: { fontSize: 13, lineHeight: 19 },
  combinedBox: {
    borderRadius: 12,
    padding: 12,
  },
  combinedText: { fontSize: 13, lineHeight: 19, fontWeight: "500" },
  quizOption: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 14,
    borderWidth: 1.5,
  },
  quizOptionWord: {
    fontSize: 22,
    fontWeight: "800",
  },
  quizBtn: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 12,
  },
  doneBtn: {
    marginTop: 18,
    borderRadius: 14,
    paddingVertical: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  doneBtnText: { color: "#FFF", fontSize: 15, fontWeight: "700" },
});
