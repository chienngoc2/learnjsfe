import React, { useCallback, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  PanResponder,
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
import {
  getSynonymGroup,
  getTopicOrderIndex,
  inferTopicFromMeaning,
} from "../../src/utils/topicClassifier";
import { MEASURE_WORDS } from "../../src/data/measureWords";
import HandwritingCanvas from "../../components/HandwritingCanvas";
import masterData from "@/assets/data/vocab_master.json";
import semanticOrderData from "@/assets/data/vocab_semantic_order.json";

const SEMANTIC_TOPICS: string[] = (semanticOrderData as any)?.topics || [];
const SEMANTIC_GROUPS: string[] = (semanticOrderData as any)?.groups || [];
const SEMANTIC_ORDER: Record<string, [number, number, number?]> =
  (semanticOrderData as any)?.order || {};

function getSemanticTopic(word: string): string | undefined {
  const entry = SEMANTIC_ORDER[word.trim()];
  if (!entry) return undefined;
  return SEMANTIC_TOPICS[entry[1]];
}

function getSemanticCluster(word: string): string | undefined {
  const entry = SEMANTIC_ORDER[word.trim()];
  if (!entry || entry[2] === undefined) return undefined;
  return SEMANTIC_GROUPS[entry[2]];
}

function getSemanticRank(word: string): number | undefined {
  const entry = SEMANTIC_ORDER[word.trim()];
  return entry ? entry[0] : undefined;
}

interface DictEntry {
  id: string;
  word: string;
  usageNum?: number;
  usageTotal?: number;
  pinyin: string;
  meaning: string;
  exampleCn: string;
  exampleVn: string;
  tocfl: string;
  topic: string;
  cluster?: string;
  pos?: string;
  isUserAdded: boolean;
  newestRank: number;
  orderIndex: number;
}

type TableRow =
  | { type: "header"; id: string; cluster: string; topic: string; count: number }
  | { type: "entry"; id: string; entry: DictEntry; rowIndex: number };

interface AnalyzedWordItem {
  word: string;
  pinyin: string;
  meaning: string;
  tocfl: string;
  topic: string;
  examples: { meaning?: string; cn: string; vn: string }[];
}

function dedupeUsagesByMeaning(
  list: { meaning?: string; cn: string; vn: string }[],
  fallbackMeaning: string
): { meaning: string; cn: string; vn: string }[] {
  const out: { meaning: string; cn: string; vn: string }[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    const m = String(item.meaning || fallbackMeaning || "").trim();
    const key = m.toLowerCase().replace(/\s+/g, " ");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ meaning: m, cn: item.cn, vn: item.vn });
  }
  return out;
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

function normalizePinyin(str: string): string {
  return str
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ü|v/g, "u")
    .replace(/[^a-z]/g, "");
}

function ColumnResizeHandle({
  onDelta,
  borderColor,
}: {
  onDelta: (dx: number) => void;
  borderColor: string;
}) {
  const startWidthDeltaRef = useRef(0);
  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: () => {
          startWidthDeltaRef.current = 0;
        },
        onPanResponderMove: (_evt, gesture) => {
          const step = gesture.dx - startWidthDeltaRef.current;
          if (Math.abs(step) >= 2) {
            startWidthDeltaRef.current = gesture.dx;
            onDelta(step);
          }
        },
      }),
    [onDelta]
  );

  return (
    <View
      {...panResponder.panHandlers}
      style={[styles.resizeHandle, { borderRightColor: borderColor }]}
    />
  );
}

export default function MasterDictionaryScreen() {
  const { colors, isDark } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [activeTab, setActiveTab] = useState<"all" | "measure">("all");
  const [userEntries, setUserEntries] = useState<DictEntry[]>([]);
  const [loadingUser, setLoadingUser] = useState(true);
  const [search, setSearch] = useState("");
  const [selectedTocfl, setSelectedTocfl] = useState<string>("Tất cả");
  const [selectedTopic, setSelectedTopic] = useState<string>("Tất cả");
  const [selectedCluster, setSelectedCluster] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<"newest" | "similar" | "tocfl" | "pinyin">("newest");
  const [selectedSet, setSelectedSet] = useState<Record<string, boolean>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [topicsExpanded, setTopicsExpanded] = useState(true);
  const [addModalVisible, setAddModalVisible] = useState(false);
  const [showHandwriting, setShowHandwriting] = useState(false);
  const [addInputText, setAddInputText] = useState("");
  const [analyzingWords, setAnalyzingWords] = useState(false);
  const [savingWords, setSavingWords] = useState(false);
  const [previewWords, setPreviewWords] = useState<AnalyzedWordItem[]>([]);
  const [addError, setAddError] = useState<string | null>(null);

  const [zoom, setZoom] = useState(1.0);
  const [colWidths, setColWidths] = useState({
    word: 102,
    pinyin: 112,
    meaning: 165,
    example: 250,
  });

  const resizeCol = useCallback((col: keyof typeof colWidths, delta: number) => {
    setColWidths((prev) => ({
      ...prev,
      [col]: Math.max(64, Math.min(440, Math.round(prev[col] + delta))),
    }));
  }, []);

  const showNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 2200);
  };

  const masterLookupMap = useMemo(() => {
    const map = new Map<string, any>();
    for (const w of (masterData as any)?.words || []) {
      const k = String(w.word || "").trim().toLowerCase();
      if (k && !map.has(k)) map.set(k, w);
    }
    return map;
  }, []);

  const fetchUserWords = useCallback(async () => {
    setLoadingUser(true);
    try {
      const res = await api.get("/api/vocab/lists", {
        params: { _t: Date.now() },
        headers: { "Cache-Control": "no-cache" },
      });
      if (res.data?.success && Array.isArray(res.data.data)) {
        const listPriority = (title: string) => {
          if (/^từ điển cá nhân$/i.test(title.trim())) return 0;
          if (/đọc dịch|dịch|phân tích/i.test(title)) return 1;
          return 2;
        };
        const sortedLists = [...res.data.data].sort((a: any, b: any) => {
          const pA = listPriority(String(a.title || ""));
          const pB = listPriority(String(b.title || ""));
          if (pA !== pB) return pA - pB;
          const timeA = new Date(a.updatedAt || a.createdAt || 0).getTime();
          const timeB = new Date(b.updatedAt || b.createdAt || 0).getTime();
          return timeB - timeA;
        });
        const built: DictEntry[] = [];
        const seenUserWords = new Set<string>();
        let idx = 0;
        for (const list of sortedLists) {
          const lessonTitle = String(list.title || "Bài học").trim();
          const rawWords = Array.isArray(list.words) ? [...list.words].reverse() : [];
          for (const w of rawWords) {
            const p = parseWord(w.term || w.word || "", w.def || w.meaning || "");
            if (!p.word) continue;
            const wordKey = p.word.toLowerCase();
            if (seenUserWords.has(wordKey)) continue;
            seenUserWords.add(wordKey);

            const tocfl = inferTocfl(p.jlpt || p.level, lessonTitle);
            const topic = getSemanticTopic(p.word) || inferTopicFromMeaning(p.meaning || lessonTitle);
            const rawExamples =
              Array.isArray(p.examples) && p.examples.length > 0
                ? p.examples
                : Array.isArray(w.examples)
                ? w.examples
                : [];
            const dbExamples = rawExamples
              .map((ex: any) => ({
                meaning: String(ex?.meaning || p.meaning || "").trim(),
                cn: String(ex?.cn || ex?.zh || ex?.jp || "").trim(),
                vn: String(ex?.vn || ex?.vi || "").trim(),
              }))
              .filter((ex: any) => ex.cn && ex.vn);
            const distinctDbExamples = dedupeUsagesByMeaning(dbExamples, p.meaning || "");
            const fallbackMaster = masterLookupMap.get(wordKey);
            const usages =
              distinctDbExamples.length > 0
                ? distinctDbExamples
                : Array.isArray(fallbackMaster?.usages) && fallbackMaster.usages.length > 0
                ? dedupeUsagesByMeaning(fallbackMaster.usages, p.meaning || "")
                : [{ meaning: p.meaning || "", cn: "", vn: "" }];

            const wordOrderBase = idx++;
            usages.forEach((u: any, uIdx: number) => {
              built.push({
                id: `user_${list._id}_${wordOrderBase}_${uIdx}`,
                word: p.word,
                usageNum: usages.length > 1 ? uIdx + 1 : undefined,
                usageTotal: usages.length > 1 ? usages.length : undefined,
                pinyin: p.pinyin || p.reading || "",
                meaning: String(u.meaning || p.meaning || "").trim(),
                exampleCn: String(u.cn || "").trim(),
                exampleVn: String(u.vn || "").trim(),
                tocfl,
                topic,
                cluster: getSemanticCluster(p.word),
                isUserAdded: true,
                newestRank: wordOrderBase,
                orderIndex: wordOrderBase * 10 + uIdx,
              });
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
  }, [masterLookupMap]);

  useFocusEffect(
    useCallback(() => {
      fetchUserWords();
    }, [fetchUserWords])
  );

  const masterEntries: DictEntry[] = useMemo(() => {
    const raw = (masterData as any)?.words || [];
    const totalRaw = raw.length;
    const built: DictEntry[] = [];
    let order = 100000;
    raw.forEach((w: any, idx: number) => {
      const word = String(w.word || "").trim();
      if (!word) return;
      const baseMeaning = String(w.meaning || "").trim();
      const tocfl = inferTocfl(w.level);
      const topic = getSemanticTopic(word) || String(w.topic || "").trim() || inferTopicFromMeaning(baseMeaning);
      const pos = String(w.pos || "").trim();
      const usages =
        Array.isArray(w.usages) && w.usages.length > 0
          ? w.usages
          : [{ meaning: baseMeaning, cn: "", vn: "" }];

      // Các từ mới thêm ở cuối vocab_master.json có newestRank nhỏ hơn (đứng trước khi sort "Mới nhất")
      const newestRank = 100000 + (totalRaw - idx);
      usages.forEach((u: any, uIdx: number) => {
        built.push({
          id: `master_${idx}_${uIdx}`,
          word,
          usageNum: usages.length > 1 ? uIdx + 1 : undefined,
          usageTotal: usages.length > 1 ? usages.length : undefined,
          pinyin: String(w.pinyin || "").trim(),
          meaning: String(u.meaning || baseMeaning).trim(),
          exampleCn: String(u.cn || "").trim(),
          exampleVn: String(u.vn || "").trim(),
          tocfl,
          topic,
          cluster: getSemanticCluster(word),
          pos,
          isUserAdded: false,
          newestRank,
          orderIndex: order++,
        });
      });
    });
    return built;
  }, []);

  const measureEntries: DictEntry[] = useMemo(() => {
    return MEASURE_WORDS.map((m, idx) => ({
      id: `mw_${idx}`,
      word: m.word,
      pinyin: m.pinyin,
      meaning: m.meaning,
      exampleCn: m.exampleCn,
      exampleVn: m.exampleVn,
      tocfl: m.tocfl,
      topic: "Lượng từ",
      pos: "M",
      isUserAdded: false,
      newestRank: idx,
      orderIndex: idx,
    }));
  }, []);

  const allEntries = useMemo(() => {
    if (activeTab === "measure") return measureEntries;
    const userWordSet = new Set(userEntries.map((u) => u.word.toLowerCase()));
    return [
      ...userEntries,
      ...masterEntries.filter((m) => !userWordSet.has(m.word.toLowerCase())),
    ];
  }, [activeTab, measureEntries, userEntries, masterEntries]);

  const handwritingVocabPool = useMemo(() => {
    const seen = new Set<string>();
    const out: { word: string; pinyin?: string; meaning: string; level?: string }[] = [];
    for (const e of allEntries) {
      const k = e.word.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ word: e.word, pinyin: e.pinyin, meaning: e.meaning, level: e.tocfl });
    }
    return out;
  }, [allEntries]);

  const tocflOptions = useMemo(() => {
    const present = new Set(allEntries.map((e) => e.tocfl));
    const ordered = Object.keys(TOCFL_RANK)
      .filter((k) => present.has(k))
      .sort((a, b) => (TOCFL_RANK[a] || 99) - (TOCFL_RANK[b] || 99));
    return ["Tất cả", ...ordered];
  }, [allEntries]);

  const topicOptions = useMemo(() => {
    const present = new Set(allEntries.map((e) => e.topic));
    const sorted = Array.from(present).sort(
      (a, b) => getTopicOrderIndex(a) - getTopicOrderIndex(b)
    );
    return ["Tất cả", ...sorted];
  }, [allEntries]);

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    const qPy = normalizePinyin(q);

    const list = allEntries.filter((e) => {
      if (selectedTocfl !== "Tất cả" && e.tocfl !== selectedTocfl) return false;
      if (selectedTopic !== "Tất cả" && e.topic !== selectedTopic) return false;
      if (selectedCluster && e.cluster !== selectedCluster) return false;
      if (!q) return true;
      return (
        e.word.toLowerCase().includes(q) ||
        e.pinyin.toLowerCase().includes(q) ||
        (qPy.length > 0 && normalizePinyin(e.pinyin).includes(qPy)) ||
        e.meaning.toLowerCase().includes(q) ||
        e.exampleCn.toLowerCase().includes(q) ||
        e.exampleVn.toLowerCase().includes(q) ||
        (e.cluster ? e.cluster.toLowerCase().includes(q) : false)
      );
    });

    if (sortBy === "similar") {
      // Ưu tiên thứ tự ngữ nghĩa thật đã phân cụm cho toàn bộ từ hiện có trong từ điển
      // Các từ mới thêm sau này chưa có trong map sẽ rơi vào đúng chủ đề + gom theo chữ Hán chung
      const topicCharFreq = new Map<string, Map<string, number>>();
      for (const e of list) {
        let cmap = topicCharFreq.get(e.topic);
        if (!cmap) {
          cmap = new Map();
          topicCharFreq.set(e.topic, cmap);
        }
        const chars = Array.from(new Set(e.word.split("").filter((c) => /[\u4e00-\u9fff]/.test(c))));
        for (const c of chars) cmap.set(c, (cmap.get(c) || 0) + 1);
      }

      const getFallbackKey = (e: DictEntry) => {
        const syn = getSynonymGroup(e.word);
        if (syn) return { key: syn.group, rank: syn.rank };
        const cmap = topicCharFreq.get(e.topic);
        const chars = e.word.split("").filter((c) => /[\u4e00-\u9fff]/.test(c));
        let bestChar = chars[0] || e.word;
        let bestCnt = 0;
        for (const c of chars) {
          const cnt = cmap?.get(c) || 0;
          if (cnt > bestCnt) {
            bestCnt = cnt;
            bestChar = c;
          }
        }
        return {
          key: bestCnt >= 2 ? `char_${bestChar}` : `zzz_${e.pinyin || e.word}`,
          rank: e.word.length,
        };
      };

      return [...list].sort((a, b) => {
        const tpDiff = getTopicOrderIndex(a.topic) - getTopicOrderIndex(b.topic);
        if (tpDiff !== 0) return tpDiff;
        const semA = getSemanticRank(a.word);
        const semB = getSemanticRank(b.word);
        if (semA !== undefined && semB !== undefined) {
          if (semA !== semB) return semA - semB;
          return a.orderIndex - b.orderIndex;
        }
        if (semA !== undefined) return -1;
        if (semB !== undefined) return 1;
        const ca = getFallbackKey(a);
        const cb = getFallbackKey(b);
        if (ca.key !== cb.key) return ca.key.localeCompare(cb.key);
        if (ca.rank !== cb.rank) return ca.rank - cb.rank;
        return a.orderIndex - b.orderIndex;
      });
    }
    if (sortBy === "tocfl") {
      return [...list].sort((a, b) => {
        const diff = (TOCFL_RANK[a.tocfl] || 99) - (TOCFL_RANK[b.tocfl] || 99);
        if (diff !== 0) return diff;
        const topicDiff = a.topic.localeCompare(b.topic);
        return topicDiff !== 0 ? topicDiff : a.orderIndex - b.orderIndex;
      });
    }
    if (sortBy === "pinyin") {
      return [...list].sort((a, b) => {
        const cmp = (a.pinyin || a.word).localeCompare(b.pinyin || b.word);
        return cmp !== 0 ? cmp : a.orderIndex - b.orderIndex;
      });
    }
    if (sortBy === "newest") {
      return [...list].sort((a, b) => {
        if (a.newestRank !== b.newestRank) return a.newestRank - b.newestRank;
        return a.orderIndex - b.orderIndex;
      });
    }
    return list;
  }, [allEntries, selectedTocfl, selectedTopic, selectedCluster, search, sortBy]);

  const showClusterHeaders =
    activeTab === "all" &&
    (sortBy === "similar" || selectedTopic === "Từ nối" || selectedCluster !== null);

  const tableRows: TableRow[] = useMemo(() => {
    if (!showClusterHeaders) {
      return filteredEntries.map((entry, idx) => ({
        type: "entry",
        id: entry.id,
        entry,
        rowIndex: idx,
      }));
    }
    const rows: TableRow[] = [];
    const clusterCounts = new Map<string, number>();
    for (const e of filteredEntries) {
      const cname = e.cluster || e.topic;
      clusterCounts.set(cname, (clusterCounts.get(cname) || 0) + 1);
    }
    let lastCluster: string | null = null;
    filteredEntries.forEach((entry, idx) => {
      const cname = entry.cluster || entry.topic;
      if (cname !== lastCluster) {
        rows.push({
          type: "header",
          id: `hdr_${idx}_${cname}`,
          cluster: cname,
          topic: entry.topic,
          count: clusterCounts.get(cname) || 0,
        });
        lastCluster = cname;
      }
      rows.push({
        type: "entry",
        id: entry.id,
        entry,
        rowIndex: idx,
      });
    });
    return rows;
  }, [filteredEntries, showClusterHeaders]);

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
    const uniqueWords = Array.from(new Set(targets.map((t) => t.word).filter(Boolean)));
    if (uniqueWords.length === 0) {
      showNotice("Không có từ nào để copy");
      return;
    }
    const ok = await copyTextToClipboard(uniqueWords.join("\n"));
    if (ok) {
      showNotice(`Đã copy ${uniqueWords.length} Hán tự`);
    }
  };

  const handleAnalyzeWords = async () => {
    const cleanInput = addInputText.trim();
    if (!cleanInput || analyzingWords || savingWords) return;
    setAnalyzingWords(true);
    setAddError(null);
    try {
      const analyzeRes = await api.post(
        "/api/vocab/ai-analyze-words",
        { input: cleanInput },
        { timeout: 60000 }
      );
      const analyzed: AnalyzedWordItem[] = (analyzeRes.data?.data || []).map((item: any) => {
        const baseMeaning = String(item?.meaning || "").trim();
        const rawEx = Array.isArray(item?.examples)
          ? item.examples
              .map((e: any) => ({
                meaning: String(e?.meaning || baseMeaning).trim(),
                cn: String(e?.cn || e?.zh || "").trim(),
                vn: String(e?.vn || e?.vi || "").trim(),
              }))
              .filter((e: any) => e.cn && e.vn)
          : [];
        return {
          word: String(item?.word || "").trim(),
          pinyin: String(item?.pinyin || "").trim(),
          meaning: baseMeaning,
          tocfl: String(item?.tocfl || "TOCFL A2").trim(),
          topic: String(item?.topic || "Tính chất & Chung").trim(),
          examples: dedupeUsagesByMeaning(rawEx, baseMeaning),
        };
      });
      if (!analyzeRes.data?.success || analyzed.length === 0) {
        setAddError("AI không phân tích được từ nào, vui lòng kiểm tra lại nội dung nhập.");
        return;
      }
      setPreviewWords(analyzed);
    } catch (err: any) {
      setAddError(
        err?.response?.data?.error ||
          err?.message ||
          "Không thể kết nối AI để phân tích từ lúc này."
      );
    } finally {
      setAnalyzingWords(false);
    }
  };

  const handleConfirmAddWords = async () => {
    if (previewWords.length === 0 || savingWords) return;
    setSavingWords(true);
    setAddError(null);
    try {
      const savePayload = previewWords.map((item) => ({
        term: item.word,
        reading: item.pinyin || item.word,
        meaning: item.meaning,
        examples: item.examples,
        def: JSON.stringify({
          reading: item.pinyin || item.word,
          pinyin: item.pinyin || "",
          meaning: item.meaning,
          type: "noun",
          level: item.tocfl || "TOCFL A2",
          jlpt: item.tocfl || "TOCFL A2",
          examples: item.examples,
          notes: item.topic || "",
        }),
      }));

      await api.post("/api/vocab/save", {
        title: "Từ điển cá nhân",
        list: savePayload,
      });

      // Cập nhật ngay vào state để hiện tức thì không cần F5
      const nowStamp = Date.now();
      const addedEntries: DictEntry[] = [];
      const addedKeys = new Set<string>();
      previewWords.forEach((item, idx) => {
        const w = item.word.trim();
        if (!w) return;
        addedKeys.add(w.toLowerCase());
        const tocfl = inferTocfl(item.tocfl);
        const topic =
          getSemanticTopic(w) ||
          item.topic.trim() ||
          inferTopicFromMeaning(item.meaning || "");
        const cluster = getSemanticCluster(w);
        const exList =
          item.examples.length > 0
            ? dedupeUsagesByMeaning(item.examples, item.meaning)
            : [{ meaning: item.meaning, cn: "", vn: "" }];
        exList.forEach((ex, uIdx) => {
          addedEntries.push({
            id: `added_${nowStamp}_${idx}_${uIdx}`,
            word: w,
            usageNum: exList.length > 1 ? uIdx + 1 : undefined,
            usageTotal: exList.length > 1 ? exList.length : undefined,
            pinyin: item.pinyin,
            meaning: ex.meaning || item.meaning,
            exampleCn: ex.cn,
            exampleVn: ex.vn,
            tocfl,
            topic,
            cluster,
            isUserAdded: true,
            newestRank: -nowStamp + idx,
            orderIndex: -10000 + idx * 10 + uIdx,
          });
        });
      });

      setUserEntries((prev) => [
        ...addedEntries,
        ...prev.filter((e) => !addedKeys.has(e.word.toLowerCase())),
      ]);

      if (activeTab !== "all") setActiveTab("all");
      if (search.trim()) setSearch("");
      if (selectedCluster) setSelectedCluster(null);
      if (selectedTocfl !== "Tất cả" && !addedEntries.some((e) => e.tocfl === selectedTocfl)) {
        setSelectedTocfl("Tất cả");
      }
      if (selectedTopic !== "Tất cả" && !addedEntries.some((e) => e.topic === selectedTopic)) {
        setSelectedTopic("Tất cả");
      }

      const count = previewWords.length;
      setAddInputText("");
      setPreviewWords([]);
      showNotice(`Đã thêm ${count} từ mới vào Từ điển`);
      fetchUserWords();
    } catch (err: any) {
      setAddError(
        err?.response?.data?.error ||
          err?.message ||
          "Lưu từ thất bại, vui lòng thử lại."
      );
    } finally {
      setSavingWords(false);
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

  const wCheck = Math.round(36 * zoom);
  const wIdx = Math.round(42 * zoom);
  const wWord = Math.round(colWidths.word * zoom);
  const wPinyin = Math.round(colWidths.pinyin * zoom);
  const wMeaning = Math.round(colWidths.meaning * zoom);
  const wExample = Math.round(colWidths.example * zoom);
  const wSpeak = Math.round(46 * zoom);
  const totalTableWidth = wCheck + wIdx + wWord + wPinyin + wMeaning + wExample + wSpeak;

  const renderRow = ({ item: row }: { item: TableRow }) => {
    if (row.type === "header") {
      const isClusterActive = selectedCluster === row.cluster;
      return (
        <TouchableOpacity
          activeOpacity={0.75}
          onPress={() =>
            setSelectedCluster((prev) => (prev === row.cluster ? null : row.cluster))
          }
          style={[
            styles.row,
            {
              minHeight: Math.round(32 * zoom),
              backgroundColor: isClusterActive
                ? isDark
                  ? "#1E3A5F"
                  : "#DBEAFE"
                : isDark
                ? "#172554"
                : "#EFF6FF",
              borderBottomColor: gridBorder,
              paddingHorizontal: 10,
              alignItems: "center",
              justifyContent: "space-between",
            },
          ]}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <MaterialIcons
              name={isClusterActive ? "filter-alt" : "label-outline"}
              size={Math.round(14 * zoom)}
              color={colors.blue}
            />
            <Text
              style={{
                fontSize: Math.round(12.5 * zoom),
                fontWeight: "700",
                color: colors.blue,
              }}
              numberOfLines={1}
            >
              {row.cluster}
            </Text>
            <Text
              style={{
                fontSize: Math.round(11 * zoom),
                color: colors.textMuted,
                fontWeight: "600",
              }}
            >
              ({row.count} từ)
            </Text>
          </View>
          <Text
            style={{
              fontSize: Math.round(11 * zoom),
              fontWeight: "600",
              color: isClusterActive ? "#DC2626" : colors.blue,
            }}
          >
            {isClusterActive ? "✕ Bỏ lọc cụm" : "Bấm lọc cụm →"}
          </Text>
        </TouchableOpacity>
      );
    }

    const item = row.entry;
    const index = row.rowIndex;
    const checked = Boolean(selectedSet[item.id]);
    return (
      <View
        style={[
          styles.row,
          {
            minHeight: Math.round(42 * zoom),
            backgroundColor: index % 2 === 0 ? rowEvenBg : rowOddBg,
            borderBottomColor: gridBorder,
          },
        ]}
      >
        <TouchableOpacity
          onPress={() =>
            setSelectedSet((prev) => ({ ...prev, [item.id]: !prev[item.id] }))
          }
          style={[styles.cell, { width: wCheck, alignItems: "center", paddingHorizontal: 0, borderRightColor: gridBorder }]}
        >
          <MaterialIcons
            name={checked ? "check-box" : "check-box-outline-blank"}
            size={Math.round(16 * zoom)}
            color={checked ? colors.blue : colors.textMuted}
          />
        </TouchableOpacity>

        <View style={[styles.cell, { width: wIdx, alignItems: "center", paddingHorizontal: 4, borderRightColor: gridBorder }]}>
          <Text
            style={{
              fontSize: Math.round(11 * zoom),
              color: colors.textMuted,
              fontVariant: ["tabular-nums"],
            }}
          >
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
          style={[styles.cell, { width: wWord, borderRightColor: gridBorder }]}
        >
          <Text
            style={{ fontSize: Math.round(15 * zoom), fontWeight: "700", color: colors.text }}
            numberOfLines={1}
          >
            {item.word}
            {item.usageNum ? ` (${item.usageNum})` : ""}
          </Text>
        </TouchableOpacity>

        <View style={[styles.cell, { width: wPinyin, borderRightColor: gridBorder }]}>
          <Text
            style={{ fontSize: Math.round(12 * zoom), color: colors.textMuted }}
            numberOfLines={1}
          >
            {item.pinyin || "—"}
          </Text>
        </View>

        <View style={[styles.cell, { width: wMeaning, borderRightColor: gridBorder }]}>
          <Text
            style={{ fontSize: Math.round(12 * zoom), color: colors.text }}
            numberOfLines={2}
          >
            {item.usageNum ? `${item.usageNum}. ` : ""}
            {item.meaning || "—"}
          </Text>
        </View>

        <TouchableOpacity
          activeOpacity={0.7}
          onPress={() => item.exampleCn && speak(item.exampleCn)}
          style={[styles.cell, { width: wExample, borderRightColor: gridBorder }]}
        >
          {item.exampleCn ? (
            <>
              <Text
                style={{ fontSize: Math.round(12.5 * zoom), fontWeight: "600", color: colors.text }}
                numberOfLines={2}
              >
                {item.exampleCn}
              </Text>
              <Text
                style={{ fontSize: Math.round(11 * zoom), color: colors.textMuted, marginTop: 1 }}
                numberOfLines={2}
              >
                {item.exampleVn}
              </Text>
            </>
          ) : (
            <Text style={{ fontSize: Math.round(11 * zoom), color: colors.textMuted }}>—</Text>
          )}
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => speak(item.word)}
          style={[styles.cell, { width: wSpeak, alignItems: "center", borderRightWidth: 0, paddingHorizontal: 0 }]}
        >
          <MaterialIcons name="volume-up" size={Math.round(17 * zoom)} color={colors.blue} />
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
            {filteredEntries.length} dòng ({allEntries.length} mục)
            {loadingUser ? " · Đang đồng bộ..." : ""}
          </Text>
        </View>

        <View style={[styles.zoomBox, { borderColor: colors.border, backgroundColor: colors.background }]}>
          <TouchableOpacity
            onPress={() => setZoom((z) => Math.max(0.75, +(z - 0.1).toFixed(2)))}
            style={styles.zoomBtn}
          >
            <Text style={{ color: colors.text, fontWeight: "700", fontSize: 14 }}>−</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setZoom(1.0)} style={{ paddingHorizontal: 4 }}>
            <Text style={{ color: colors.textMuted, fontSize: 11, fontWeight: "600", fontVariant: ["tabular-nums"] }}>
              {Math.round(zoom * 100)}%
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setZoom((z) => Math.min(1.5, +(z + 0.1).toFixed(2)))}
            style={styles.zoomBtn}
          >
            <Text style={{ color: colors.text, fontWeight: "700", fontSize: 14 }}>+</Text>
          </TouchableOpacity>
        </View>

        <TouchableOpacity onPress={fetchUserWords} style={styles.iconBtn}>
          {loadingUser ? (
            <ActivityIndicator size="small" color={colors.blue} />
          ) : (
            <MaterialIcons name="refresh" size={19} color={colors.textMuted} />
          )}
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => {
            setAddError(null);
            setAddModalVisible(true);
          }}
          style={[styles.copyBtn, { backgroundColor: "#2563EB" }]}
        >
          <MaterialIcons name="add" size={16} color="#FFF" />
          <Text style={styles.copyBtnText}>Thêm</Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={handleCopyHanzi}
          style={[
            styles.copyBtn,
            {
              backgroundColor: colors.background,
              borderWidth: 1,
              borderColor: colors.border,
            },
          ]}
        >
          <MaterialIcons name="content-copy" size={14} color={colors.text} />
          <Text style={[styles.copyBtnText, { color: colors.text }]}>
            {selectedCount > 0 ? `Copy (${selectedCount})` : `Copy`}
          </Text>
        </TouchableOpacity>
      </View>

      {notice ? (
        <View style={[styles.noticeBar, { backgroundColor: headerBg, borderBottomColor: gridBorder }]}>
          <Text style={{ fontSize: 12, fontWeight: "600", color: colors.blue }}>{notice}</Text>
        </View>
      ) : null}

      {/* Tabs: Từ điển tổng | Lượng từ */}
      <View style={[styles.tabBar, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        {[
          { id: "all" as const, label: "Từ điển tổng" },
          { id: "measure" as const, label: `Lượng từ (${MEASURE_WORDS.length})` },
        ].map((t) => {
          const active = activeTab === t.id;
          return (
            <TouchableOpacity
              key={t.id}
              onPress={() => {
                setActiveTab(t.id);
                setSelectedTopic("Tất cả");
                setSelectedCluster(null);
                setSelectedSet({});
              }}
              style={[
                styles.tabItem,
                active && { borderBottomColor: colors.blue, borderBottomWidth: 2 },
              ]}
            >
              <Text style={[styles.tabText, { color: active ? colors.blue : colors.textMuted }]}>
                {t.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Wrapped Filters */}
      <View style={[styles.filterBox, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <View style={[styles.searchRow, { borderColor: colors.border, backgroundColor: colors.background }]}>
          <MaterialIcons name="search" size={17} color={colors.textMuted} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Tìm Hán tự, Pinyin, nghĩa, tên cụm..."
            placeholderTextColor={colors.textMuted}
            autoCapitalize="none"
            autoCorrect={false}
            style={[styles.searchInput, { color: colors.text }]}
          />
          {search ? (
            <TouchableOpacity onPress={() => setSearch("")}>
              <MaterialIcons name="close" size={16} color={colors.textMuted} />
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity
            onPress={() => setShowHandwriting((v) => !v)}
            style={[
              styles.drawToggleBtn,
              {
                borderColor: showHandwriting ? colors.blue : colors.border,
                backgroundColor: showHandwriting ? colors.blue : colors.surface,
              },
            ]}
          >
            <MaterialIcons
              name="draw"
              size={14}
              color={showHandwriting ? "#FFF" : colors.blue}
            />
            <Text
              style={{
                fontSize: 11,
                fontWeight: "700",
                color: showHandwriting ? "#FFF" : colors.blue,
              }}
            >
              Vẽ nét
            </Text>
          </TouchableOpacity>
        </View>

        {showHandwriting ? (
          <View
            style={[
              styles.handwritingBox,
              { borderColor: colors.border, backgroundColor: colors.background },
            ]}
          >
            <HandwritingCanvas
              width={260}
              height={175}
              vocabList={handwritingVocabPool}
              onSelectCharacter={(selected) => {
                setSearch(selected);
                setShowHandwriting(false);
              }}
            />
          </View>
        ) : null}

        <View style={styles.wrapRow}>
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
          {[
            { id: "newest", label: "Mới nhất" },
            { id: "similar", label: "Gần nghĩa" },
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
          {activeTab === "all" && selectedCluster ? (
            <TouchableOpacity
              onPress={() => setSelectedCluster(null)}
              style={[
                styles.chip,
                {
                  borderColor: colors.blue,
                  backgroundColor: isDark ? "#1E3A5F" : "#DBEAFE",
                },
              ]}
            >
              <Text style={[styles.chipText, { color: colors.blue }]}>
                Cụm: {selectedCluster} ✕
              </Text>
            </TouchableOpacity>
          ) : null}
          {activeTab === "all" ? (
            <TouchableOpacity
              onPress={() => setTopicsExpanded((v) => !v)}
              style={[styles.chip, { borderColor: colors.border, backgroundColor: colors.background }]}
            >
              <Text style={[styles.chipText, { color: colors.blue }]}>
                {topicsExpanded ? "Ẩn chủ đề ▲" : `Chủ đề (${selectedTopic}) ▼`}
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>

        {activeTab === "all" && topicsExpanded ? (
          <View style={styles.wrapRow}>
            {topicOptions.map((tp) => {
              const active = selectedTopic === tp;
              return (
                <TouchableOpacity
                  key={tp}
                  onPress={() => {
                    setSelectedTopic(tp);
                    setSelectedCluster(null);
                    if (tp === "Từ nối") setSortBy("similar");
                  }}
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
          </View>
        ) : null}
      </View>

      {/* Excel-style Grid */}
      <ScrollView horizontal showsHorizontalScrollIndicator>
        <View style={{ minWidth: totalTableWidth, flex: 1 }}>
          <View
            style={[
              styles.row,
              styles.headerRow,
              {
                minHeight: Math.round(36 * zoom),
                backgroundColor: headerBg,
                borderBottomColor: gridBorder,
                borderTopColor: gridBorder,
              },
            ]}
          >
            <TouchableOpacity
              onPress={toggleSelectAll}
              style={[styles.cell, { width: wCheck, alignItems: "center", paddingHorizontal: 0, borderRightColor: gridBorder }]}
            >
              <MaterialIcons
                name={selectedCount > 0 ? "check-box" : "check-box-outline-blank"}
                size={Math.round(16 * zoom)}
                color={selectedCount > 0 ? colors.blue : colors.textMuted}
              />
            </TouchableOpacity>

            <View style={[styles.cell, { width: wIdx, alignItems: "center", paddingHorizontal: 4, borderRightColor: gridBorder }]}>
              <Text style={[styles.thText, { fontSize: Math.round(12 * zoom), color: colors.textMuted }]}>#</Text>
            </View>

            <View style={[styles.cell, styles.headerCellRel, { width: wWord, borderRightWidth: 0 }]}>
              <Text style={[styles.thText, { fontSize: Math.round(12 * zoom), color: colors.text }]} numberOfLines={1}>
                {activeTab === "measure" ? "Lượng từ" : "Hán tự"}
              </Text>
              <ColumnResizeHandle onDelta={(dx) => resizeCol("word", dx)} borderColor={gridBorder} />
            </View>

            <View style={[styles.cell, styles.headerCellRel, { width: wPinyin, borderRightWidth: 0 }]}>
              <Text style={[styles.thText, { fontSize: Math.round(12 * zoom), color: colors.text }]} numberOfLines={1}>
                Pinyin
              </Text>
              <ColumnResizeHandle onDelta={(dx) => resizeCol("pinyin", dx)} borderColor={gridBorder} />
            </View>

            <View style={[styles.cell, styles.headerCellRel, { width: wMeaning, borderRightWidth: 0 }]}>
              <Text style={[styles.thText, { fontSize: Math.round(12 * zoom), color: colors.text }]} numberOfLines={1}>
                {activeTab === "measure" ? "Dùng cho" : "Nghĩa"}
              </Text>
              <ColumnResizeHandle onDelta={(dx) => resizeCol("meaning", dx)} borderColor={gridBorder} />
            </View>

            <View style={[styles.cell, styles.headerCellRel, { width: wExample, borderRightWidth: 0 }]}>
              <Text style={[styles.thText, { fontSize: Math.round(12 * zoom), color: colors.text }]} numberOfLines={1}>
                Ví dụ (Trung · Việt)
              </Text>
              <ColumnResizeHandle onDelta={(dx) => resizeCol("example", dx)} borderColor={gridBorder} />
            </View>

            <View style={[styles.cell, { width: wSpeak, alignItems: "center", borderRightWidth: 0, paddingHorizontal: 0 }]}>
              <Text style={[styles.thText, { fontSize: Math.round(12 * zoom), color: colors.text }]}>Loa</Text>
            </View>
          </View>

          <FlatList
            data={tableRows}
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
      {/* Khung thêm từ nổi góc dưới bên phải (kiểu khung chat Facebook PC) */}
      {!addModalVisible ? (
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => {
            setAddError(null);
            setAddModalVisible(true);
          }}
          style={[
            styles.chatFab,
            { bottom: insets.bottom + 18 },
          ]}
        >
          <MaterialIcons name="add-circle-outline" size={18} color="#FFF" />
          <Text style={styles.chatFabText}>Thêm từ</Text>
        </TouchableOpacity>
      ) : (
        <View
          style={[
            styles.chatBox,
            {
              bottom: insets.bottom + 12,
              backgroundColor: colors.surface,
              borderColor: colors.border,
            },
          ]}
        >
          {/* Header khung chat */}
          <View style={styles.chatHeader}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: 1 }}>
              <MaterialIcons name="auto-awesome" size={16} color="#FFF" />
              <Text style={styles.chatHeaderTitle} numberOfLines={1}>
                Thêm từ mới (AI)
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => !analyzingWords && !savingWords && setAddModalVisible(false)}
              style={{ padding: 4 }}
            >
              <MaterialIcons name="close" size={18} color="#FFF" />
            </TouchableOpacity>
          </View>

          <View style={styles.chatBody}>
            <TextInput
              value={addInputText}
              onChangeText={setAddInputText}
              placeholder={"Nhập 1 hoặc nhiều từ Trung / Việt\n(xuống dòng hoặc cách bằng dấu phẩy)"}
              placeholderTextColor={colors.textMuted}
              multiline
              textAlignVertical="top"
              editable={!analyzingWords && !savingWords}
              style={[
                styles.chatInput,
                {
                  minHeight: previewWords.length > 0 ? 54 : 84,
                  color: colors.text,
                  borderColor: colors.border,
                  backgroundColor: colors.background,
                },
              ]}
            />

            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
              <Text style={{ fontSize: 11, color: colors.textMuted, flex: 1 }}>
                {previewWords.length > 0
                  ? `Xem trước ${previewWords.length} từ · Bấm Lưu để thêm`
                  : "Bấm Phân tích để xem Pinyin, nghĩa & ví dụ"}
              </Text>
              <TouchableOpacity
                disabled={analyzingWords || savingWords || !addInputText.trim()}
                onPress={handleAnalyzeWords}
                style={[
                  styles.chatActionBtn,
                  {
                    backgroundColor:
                      analyzingWords || savingWords || !addInputText.trim()
                        ? "#93C5FD"
                        : "#2563EB",
                  },
                ]}
              >
                {analyzingWords ? (
                  <ActivityIndicator size="small" color="#FFF" />
                ) : (
                  <MaterialIcons name="search" size={14} color="#FFF" />
                )}
                <Text style={styles.chatActionBtnText}>
                  {analyzingWords ? "Đang phân tích..." : "Phân tích"}
                </Text>
              </TouchableOpacity>
            </View>

            {addError ? (
              <Text style={{ fontSize: 12, color: "#EF4444" }}>{addError}</Text>
            ) : null}

            {/* Danh sách xem trước đầy đủ Hán tự · Pinyin · Nghĩa · Ví dụ trước khi bấm Thêm */}
            {previewWords.length > 0 ? (
              <ScrollView
                style={[styles.previewScroll, { borderColor: colors.border }]}
                contentContainerStyle={{ gap: 8, padding: 8 }}
              >
                {previewWords.map((item, idx) => (
                  <View
                    key={`${item.word}_${idx}`}
                    style={[
                      styles.previewCard,
                      {
                        backgroundColor: colors.background,
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                      <View style={{ flexDirection: "row", alignItems: "baseline", gap: 6, flex: 1, flexWrap: "wrap" }}>
                        <Text style={{ fontSize: 16, fontWeight: "800", color: colors.text }}>
                          {item.word}
                        </Text>
                        <Text style={{ fontSize: 12, color: colors.blue, fontWeight: "600" }}>
                          {item.pinyin}
                        </Text>
                        <Text style={{ fontSize: 10, color: colors.textMuted }}>
                          {item.tocfl} · {item.topic}
                        </Text>
                      </View>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                        <TouchableOpacity onPress={() => speak(item.word)}>
                          <MaterialIcons name="volume-up" size={16} color={colors.blue} />
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() =>
                            setPreviewWords((prev) => prev.filter((_, i) => i !== idx))
                          }
                        >
                          <MaterialIcons name="close" size={15} color={colors.textMuted} />
                        </TouchableOpacity>
                      </View>
                    </View>

                    <Text style={{ fontSize: 12.5, fontWeight: "600", color: colors.text, marginTop: 2 }}>
                      {item.meaning}
                    </Text>

                    {item.examples.length > 0 ? (
                      <View style={{ marginTop: 4, gap: 4, borderTopWidth: 1, borderTopColor: gridBorder, paddingTop: 4 }}>
                        {item.examples.map((ex, eIdx) => (
                          <View key={eIdx}>
                            {item.examples.length > 1 && ex.meaning ? (
                              <Text style={{ fontSize: 11.5, fontWeight: "700", color: colors.blue }}>
                                {eIdx + 1}. {ex.meaning}
                              </Text>
                            ) : null}
                            <Text style={{ fontSize: 12, color: colors.text }}>{ex.cn}</Text>
                            <Text style={{ fontSize: 11, color: colors.textMuted }}>{ex.vn}</Text>
                          </View>
                        ))}
                      </View>
                    ) : (
                      <Text style={{ fontSize: 11, color: "#D97706", marginTop: 3 }}>
                        Chưa có ví dụ
                      </Text>
                    )}
                  </View>
                ))}
              </ScrollView>
            ) : null}

            {previewWords.length > 0 ? (
              <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
                <TouchableOpacity
                  disabled={savingWords}
                  onPress={() => setPreviewWords([])}
                  style={[
                    styles.chatActionBtn,
                    {
                      backgroundColor: colors.background,
                      borderWidth: 1,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <Text style={[styles.chatActionBtnText, { color: colors.text }]}>Xóa xem trước</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  disabled={savingWords}
                  onPress={handleConfirmAddWords}
                  style={[
                    styles.chatActionBtn,
                    { backgroundColor: savingWords ? "#93C5FD" : "#16A34A" },
                  ]}
                >
                  {savingWords ? (
                    <ActivityIndicator size="small" color="#FFF" />
                  ) : (
                    <MaterialIcons name="check" size={15} color="#FFF" />
                  )}
                  <Text style={styles.chatActionBtnText}>
                    {savingWords ? "Đang lưu..." : `Thêm vào từ điển (${previewWords.length})`}
                  </Text>
                </TouchableOpacity>
              </View>
            ) : null}
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingBottom: 10,
    borderBottomWidth: 1,
    gap: 6,
  },
  iconBtn: { padding: 5 },
  title: { fontSize: 16, fontWeight: "700" },
  sub: { fontSize: 11, marginTop: 1 },
  zoomBox: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: 6,
    height: 30,
  },
  zoomBtn: {
    paddingHorizontal: 8,
    height: "100%",
    justifyContent: "center",
  },
  copyBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 7,
    borderRadius: 6,
  },
  copyBtnText: { color: "#FFF", fontSize: 12, fontWeight: "600" },
  noticeBar: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderBottomWidth: 1,
  },
  tabBar: {
    flexDirection: "row",
    borderBottomWidth: 1,
  },
  tabItem: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 9,
  },
  tabText: {
    fontSize: 13,
    fontWeight: "700",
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
  drawToggleBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
  },
  handwritingBox: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 8,
    maxHeight: 390,
    overflow: "hidden",
  },
  wrapRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  chip: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
  },
  chipText: { fontSize: 11, fontWeight: "600" },
  headerRow: {
    borderTopWidth: 1,
  },
  headerCellRel: {
    position: "relative",
    paddingRight: 14,
  },
  resizeHandle: {
    position: "absolute",
    right: 0,
    top: 0,
    bottom: 0,
    width: 14,
    borderRightWidth: 2,
    cursor: "col-resize" as any,
  },
  row: {
    flexDirection: "row",
    borderBottomWidth: 1,
  },
  cell: {
    justifyContent: "center",
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRightWidth: 1,
  },
  thText: { fontWeight: "700" },
  chatFab: {
    position: "absolute",
    right: 18,
    zIndex: 50,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#2563EB",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 999,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.22,
    shadowRadius: 6,
    elevation: 6,
  },
  chatFabText: {
    color: "#FFF",
    fontSize: 13,
    fontWeight: "700",
  },
  chatBox: {
    position: "absolute",
    right: 16,
    zIndex: 50,
    width: 390,
    maxWidth: "92%",
    maxHeight: 540,
    borderRadius: 12,
    borderWidth: 1,
    overflow: "hidden",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.22,
    shadowRadius: 12,
    elevation: 10,
  },
  chatHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#2563EB",
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  chatHeaderTitle: {
    color: "#FFF",
    fontSize: 14,
    fontWeight: "700",
  },
  chatBody: {
    padding: 10,
    gap: 8,
  },
  chatInput: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 9,
    fontSize: 13,
  },
  chatActionBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 7,
  },
  chatActionBtnText: {
    color: "#FFF",
    fontSize: 12,
    fontWeight: "700",
  },
  previewScroll: {
    maxHeight: 270,
    borderWidth: 1,
    borderRadius: 8,
  },
  previewCard: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 8,
  },
});
