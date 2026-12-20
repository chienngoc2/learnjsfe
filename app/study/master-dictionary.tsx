import React, { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { MaterialIcons } from "@expo/vector-icons";
import * as Speech from "expo-speech";
import { Stack, useFocusEffect, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import api from "../../services/api";
import { useTheme } from "@/src/context/ThemeContext";
import { parseWord } from "../../src/utils/wordParser";
import { copyTextToClipboard } from "../../src/utils/clipboard";
import masterData from "@/assets/data/vocab_master.json";

interface DictEntry {
  id: string;
  word: string;
  pinyin: string;
  meaning: string;
  tocfl: string;
  topic: string;
  isUserAdded: boolean;
  orderIndex: number;
}

const TOCFL_RANK: Record<string, number> = {
  "TOCFL A1": 1,
  "TOCFL A2": 2,
  "TOCFL B1": 3,
  "TOCFL B2": 4,
  "TOCFL C1": 5,
  "TOCFL C2": 6,
  Khác: 99,
};

function inferTocfl(rawLevel?: string, topicTitle?: string): string {
  const combined = `${rawLevel || ""} ${topicTitle || ""}`.toUpperCase();
  const match = combined.match(/\b(A1|A2|B1|B2|C1|C2)\b/);
  if (match) return `TOCFL ${match[1]}`;
  return "Khác";
}

export default function MasterDictionaryScreen() {
  const { colors, isDark } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [userEntries, setUserEntries] = useState<DictEntry[]>([]);
  const [loadingUser, setLoadingUser] = useState(true);
  const [search, setSearch] = useState("");
  const [selectedTocfl, setSelectedTocfl] = useState<string>("Tất cả");
  const [selectedTopic, setSelectedTopic] = useState<string>("Tất cả");
  const [sortBy, setSortBy] = useState<"newest" | "tocfl" | "pinyin">("newest");
  const [selectedSet, setSelectedSet] = useState<Record<string, boolean>>({});
  const [notice, setNotice] = useState<string | null>(null);

  const showNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 2200);
  };

  const fetchUserWords = useCallback(async () => {
    setLoadingUser(true);
    try {
      const res = await api.get("/api/vocab/lists");
      if (res.data?.success && Array.isArray(res.data.data)) {
        const built: DictEntry[] = [];
        let idx = 0;
        for (const list of res.data.data) {
          const topicName = String(list.title || "Bài học").trim();
          const rawWords = Array.isArray(list.words) ? [...list.words].reverse() : [];
          for (const w of rawWords) {
            const p = parseWord(w.term || w.word || "", w.def || w.meaning || "");
            if (!p.word) continue;
            built.push({
              id: `user_${list._id}_${idx}`,
              word: p.word,
              pinyin: p.pinyin || p.reading || "",
              meaning: p.meaning || "",
              tocfl: inferTocfl(p.jlpt || p.level, topicName),
              topic: topicName,
              isUserAdded: true,
              orderIndex: idx++,
            });
          }
        }
        setUserEntries(built);
      }
    } catch {
      // Offline vẫn giữ dữ liệu từ điển master có sẵn
    } finally {
      setLoadingUser(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      fetchUserWords();
    }, [fetchUserWords])
  );

  const masterEntries: DictEntry[] = useMemo(() => {
    const raw = (masterData as any)?.words || [];
    return raw
      .map((w: any, idx: number) => ({
        id: `master_${idx}`,
        word: String(w.word || "").trim(),
        pinyin: String(w.pinyin || "").trim(),
        meaning: String(w.meaning || "").trim(),
        tocfl: inferTocfl(w.level),
        topic: "Giáo trình Đương Đại",
        isUserAdded: false,
        orderIndex: 100000 + idx,
      }))
      .filter((e: DictEntry) => e.word);
  }, []);

  const allEntries = useMemo(() => {
    const seen = new Set<string>();
    const merged: DictEntry[] = [];
    for (const item of [...userEntries, ...masterEntries]) {
      const key = item.word.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        merged.push(item);
      }
    }
    return merged;
  }, [userEntries, masterEntries]);

  const tocflOptions = useMemo(() => {
    const present = new Set(allEntries.map((e) => e.tocfl));
    const ordered = Object.keys(TOCFL_RANK)
      .filter((k) => present.has(k))
      .sort((a, b) => (TOCFL_RANK[a] || 99) - (TOCFL_RANK[b] || 99));
    return ["Tất cả", ...ordered];
  }, [allEntries]);

  const topicOptions = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const e of allEntries) {
      if (!seen.has(e.topic)) {
        seen.add(e.topic);
        list.push(e.topic);
      }
    }
    return ["Tất cả", ...list];
  }, [allEntries]);

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = allEntries.filter((e) => {
      if (selectedTocfl !== "Tất cả" && e.tocfl !== selectedTocfl) return false;
      if (selectedTopic !== "Tất cả" && e.topic !== selectedTopic) return false;
      if (!q) return true;
      return (
        e.word.toLowerCase().includes(q) ||
        e.pinyin.toLowerCase().includes(q) ||
        e.meaning.toLowerCase().includes(q) ||
        e.topic.toLowerCase().includes(q)
      );
    });

    if (sortBy === "tocfl") {
      return [...list].sort((a, b) => {
        const diff = (TOCFL_RANK[a.tocfl] || 99) - (TOCFL_RANK[b.tocfl] || 99);
        return diff !== 0 ? diff : a.orderIndex - b.orderIndex;
      });
    }
    if (sortBy === "pinyin") {
      return [...list].sort((a, b) => (a.pinyin || a.word).localeCompare(b.pinyin || b.word));
    }
    return list;
  }, [allEntries, selectedTocfl, selectedTopic, search, sortBy]);

  const selectedCount = useMemo(
    () => filteredEntries.filter((e) => selectedSet[e.id]).length,
    [filteredEntries, selectedSet]
  );

  const toggleSelectAll = () => {
    if (selectedCount > 0) {
      setSelectedSet({});
    } else {
      const next: Record<string, boolean> = {};
      for (const e of filteredEntries) next[e.id] = true;
      setSelectedSet(next);
    }
  };

  const handleCopyHanzi = async () => {
    const targets =
      selectedCount > 0
        ? filteredEntries.filter((e) => selectedSet[e.id])
        : filteredEntries;
    if (targets.length === 0) {
      showNotice("Không có từ nào để copy");
      return;
    }
    const ok = await copyTextToClipboard(targets.map((t) => t.word).join("\n"));
    if (ok) {
      showNotice(`Đã copy ${targets.length} Hán tự`);
    }
  };

  const speak = (text: string) => {
    if (!text) return;
    Speech.stop();
    Speech.speak(text, { language: "zh-TW", rate: 0.85 });
  };

  const gridBorder = isDark ? "#334155" : "#CBD5E1";
  const headerBg = isDark ? "#1E293B" : "#F1F5F9";
  const rowEvenBg = isDark ? "#0F172A" : "#FFFFFF";
  const rowOddBg = isDark ? "#131C2E" : "#F8FAFC";

  const renderRow = ({ item, index }: { item: DictEntry; index: number }) => {
    const checked = Boolean(selectedSet[item.id]);
    return (
      <View
        style={[
          styles.row,
          {
            backgroundColor: index % 2 === 0 ? rowEvenBg : rowOddBg,
            borderBottomColor: gridBorder,
          },
        ]}
      >
        <TouchableOpacity
          onPress={() =>
            setSelectedSet((prev) => ({ ...prev, [item.id]: !prev[item.id] }))
          }
          style={[styles.cell, styles.colCheck, { borderRightColor: gridBorder }]}
        >
          <MaterialIcons
            name={checked ? "check-box" : "check-box-outline-blank"}
            size={17}
            color={checked ? colors.blue : colors.textMuted}
          />
        </TouchableOpacity>

        <View style={[styles.cell, styles.colIdx, { borderRightColor: gridBorder }]}>
          <Text style={[styles.cellMuted, { color: colors.textMuted, fontVariant: ["tabular-nums"] }]}>
            {index + 1}
          </Text>
        </View>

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
          style={[styles.cell, styles.colWord, { borderRightColor: gridBorder }]}
        >
          <Text style={[styles.wordText, { color: colors.text }]} numberOfLines={1}>
            {item.word}
          </Text>
        </TouchableOpacity>

        <View style={[styles.cell, styles.colPinyin, { borderRightColor: gridBorder }]}>
          <Text style={[styles.cellText, { color: colors.textMuted }]} numberOfLines={1}>
            {item.pinyin || "—"}
          </Text>
        </View>

        <View style={[styles.cell, styles.colMeaning, { borderRightColor: gridBorder }]}>
          <Text style={[styles.cellText, { color: colors.text }]} numberOfLines={2}>
            {item.meaning || "—"}
          </Text>
        </View>

        <View style={[styles.cell, styles.colMeta, { borderRightColor: gridBorder }]}>
          <Text style={[styles.metaLevel, { color: colors.blue }]} numberOfLines={1}>
            {item.tocfl}
          </Text>
          <Text style={[styles.metaTopic, { color: colors.textMuted }]} numberOfLines={1}>
            {item.topic}
          </Text>
        </View>

        <TouchableOpacity
          onPress={() => speak(item.word)}
          style={[styles.cell, styles.colSpeak]}
        >
          <MaterialIcons name="volume-up" size={17} color={colors.blue} />
        </TouchableOpacity>
      </View>
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: false }} />

      {/* Top Bar */}
      <View
        style={[
          styles.topBar,
          {
            paddingTop: insets.top + 8,
            backgroundColor: colors.surface,
            borderBottomColor: colors.border,
          },
        ]}
      >
        <TouchableOpacity onPress={() => router.back()} style={styles.iconBtn}>
          <MaterialIcons name="arrow-back-ios" size={19} color={colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: colors.text }]}>Từ điển tổng</Text>
          <Text style={[styles.sub, { color: colors.textMuted }]}>
            {filteredEntries.length} / {allEntries.length} từ
            {loadingUser ? " · Đang đồng bộ từ mới..." : ""}
          </Text>
        </View>

        <TouchableOpacity
          onPress={fetchUserWords}
          style={[styles.iconBtn, { marginRight: 2 }]}
        >
          {loadingUser ? (
            <ActivityIndicator size="small" color={colors.blue} />
          ) : (
            <MaterialIcons name="refresh" size={20} color={colors.textMuted} />
          )}
        </TouchableOpacity>

        <TouchableOpacity
          onPress={handleCopyHanzi}
          style={[styles.copyBtn, { backgroundColor: colors.blue }]}
        >
          <MaterialIcons name="content-copy" size={14} color="#FFF" />
          <Text style={styles.copyBtnText}>
            {selectedCount > 0 ? `Copy (${selectedCount})` : `Copy (${filteredEntries.length})`}
          </Text>
        </TouchableOpacity>
      </View>

      {notice ? (
        <View style={[styles.noticeBar, { backgroundColor: headerBg, borderBottomColor: gridBorder }]}>
          <Text style={{ fontSize: 12, fontWeight: "600", color: colors.blue }}>{notice}</Text>
        </View>
      ) : null}

      {/* Compact Filters */}
      <View style={[styles.filterBox, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <View style={[styles.searchRow, { borderColor: colors.border, backgroundColor: colors.background }]}>
          <MaterialIcons name="search" size={17} color={colors.textMuted} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Tìm Hán tự, Pinyin, nghĩa..."
            placeholderTextColor={colors.textMuted}
            style={[styles.searchInput, { color: colors.text }]}
          />
          {search ? (
            <TouchableOpacity onPress={() => setSearch("")}>
              <MaterialIcons name="close" size={16} color={colors.textMuted} />
            </TouchableOpacity>
          ) : null}
        </View>

        {/* TOCFL Level Chips + Sort */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          {tocflOptions.map((lv) => {
            const active = selectedTocfl === lv;
            return (
              <TouchableOpacity
                key={lv}
                onPress={() => setSelectedTocfl(lv)}
                style={[
                  styles.chip,
                  {
                    borderColor: active ? colors.blue : colors.border,
                    backgroundColor: active ? colors.blue : colors.background,
                  },
                ]}
              >
                <Text style={[styles.chipText, { color: active ? "#FFF" : colors.text }]}>{lv}</Text>
              </TouchableOpacity>
            );
          })}
          <View style={{ width: 1, backgroundColor: colors.border, marginHorizontal: 2 }} />
          {[
            { id: "newest", label: "Mới nhất" },
            { id: "tocfl", label: "Xếp TOCFL" },
            { id: "pinyin", label: "A-Z" },
          ].map((s) => {
            const active = sortBy === s.id;
            return (
              <TouchableOpacity
                key={s.id}
                onPress={() => setSortBy(s.id as any)}
                style={[
                  styles.chip,
                  {
                    borderColor: active ? colors.text : colors.border,
                    backgroundColor: active ? (isDark ? "#334155" : "#E2E8F0") : colors.background,
                  },
                ]}
              >
                <Text style={[styles.chipText, { color: colors.text }]}>{s.label}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* Topic Chips */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          {topicOptions.map((tp) => {
            const active = selectedTopic === tp;
            return (
              <TouchableOpacity
                key={tp}
                onPress={() => setSelectedTopic(tp)}
                style={[
                  styles.chip,
                  {
                    borderColor: active ? colors.blue : colors.border,
                    backgroundColor: active ? (isDark ? "#1E3A5F" : "#EFF6FF") : colors.background,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.chipText,
                    { color: active ? colors.blue : colors.textMuted },
                  ]}
                >
                  {tp}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {/* Excel-style Grid */}
      <ScrollView horizontal showsHorizontalScrollIndicator>
        <View style={{ minWidth: 655, flex: 1 }}>
          {/* Table Header */}
          <View
            style={[
              styles.row,
              styles.headerRow,
              { backgroundColor: headerBg, borderBottomColor: gridBorder, borderTopColor: gridBorder },
            ]}
          >
            <TouchableOpacity
              onPress={toggleSelectAll}
              style={[styles.cell, styles.colCheck, { borderRightColor: gridBorder }]}
            >
              <MaterialIcons
                name={selectedCount > 0 ? "check-box" : "check-box-outline-blank"}
                size={17}
                color={selectedCount > 0 ? colors.blue : colors.textMuted}
              />
            </TouchableOpacity>
            <View style={[styles.cell, styles.colIdx, { borderRightColor: gridBorder }]}>
              <Text style={[styles.thText, { color: colors.textMuted }]}>#</Text>
            </View>
            <View style={[styles.cell, styles.colWord, { borderRightColor: gridBorder }]}>
              <Text style={[styles.thText, { color: colors.text }]}>Hán tự</Text>
            </View>
            <View style={[styles.cell, styles.colPinyin, { borderRightColor: gridBorder }]}>
              <Text style={[styles.thText, { color: colors.text }]}>Pinyin</Text>
            </View>
            <View style={[styles.cell, styles.colMeaning, { borderRightColor: gridBorder }]}>
              <Text style={[styles.thText, { color: colors.text }]}>Nghĩa</Text>
            </View>
            <View style={[styles.cell, styles.colMeta, { borderRightColor: gridBorder }]}>
              <Text style={[styles.thText, { color: colors.text }]}>TOCFL / Chủ đề</Text>
            </View>
            <View style={[styles.cell, styles.colSpeak]}>
              <Text style={[styles.thText, { color: colors.text }]}>Loa</Text>
            </View>
          </View>

          <FlatList
            data={filteredEntries}
            keyExtractor={(item) => item.id}
            renderItem={renderRow}
            initialNumToRender={30}
            maxToRenderPerBatch={30}
            windowSize={10}
            contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
            ListEmptyComponent={
              <View style={{ padding: 28, alignItems: "center" }}>
                <Text style={{ color: colors.textMuted, fontSize: 13 }}>
                  Không tìm thấy từ vựng phù hợp
                </Text>
              </View>
            }
          />
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingBottom: 10,
    borderBottomWidth: 1,
    gap: 6,
  },
  iconBtn: { padding: 6 },
  title: { fontSize: 16, fontWeight: "700" },
  sub: { fontSize: 11, marginTop: 1 },
  copyBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 6,
  },
  copyBtnText: { color: "#FFF", fontSize: 12, fontWeight: "600" },
  noticeBar: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderBottomWidth: 1,
  },
  filterBox: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    gap: 7,
  },
  searchRow: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 10,
    height: 36,
    gap: 6,
  },
  searchInput: { flex: 1, fontSize: 13, paddingVertical: 0 },
  chipRow: { gap: 6, paddingVertical: 1 },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
    borderWidth: 1,
  },
  chipText: { fontSize: 12, fontWeight: "600" },
  headerRow: {
    borderTopWidth: 1,
  },
  row: {
    flexDirection: "row",
    borderBottomWidth: 1,
    minHeight: 40,
  },
  cell: {
    justifyContent: "center",
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRightWidth: 1,
  },
  colCheck: { width: 38, alignItems: "center", paddingHorizontal: 0 },
  colIdx: { width: 42, alignItems: "center", paddingHorizontal: 4 },
  colWord: { width: 96 },
  colPinyin: { width: 115 },
  colMeaning: { width: 185 },
  colMeta: { width: 132 },
  colSpeak: { width: 47, alignItems: "center", borderRightWidth: 0, paddingHorizontal: 0 },
  thText: { fontSize: 12, fontWeight: "700" },
  cellText: { fontSize: 12 },
  cellMuted: { fontSize: 11 },
  wordText: { fontSize: 15, fontWeight: "700" },
  metaLevel: { fontSize: 11, fontWeight: "600" },
  metaTopic: { fontSize: 10 },
});
