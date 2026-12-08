'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Play, Pause, SkipForward, SkipBack, Volume2, VolumeX,
  Moon, Sun, BookOpen, Upload, Link2, RotateCcw,
  Timer, Download, Settings2, X, Check, AlertCircle, Loader2,
  List, Lock, ExternalLink, Zap, ClipboardPaste, BookMarked, ListOrdered,
  LogIn, LogOut, Menu, PanelLeft, Crosshair, ArrowUp, MessageSquareWarning
} from 'lucide-react';
import type { User } from 'firebase/auth';
import BookmarkletModal from '@/components/BookmarkletModal';
import PronunciationModal from '@/components/PronunciationModal';
import BookshelfModal from '@/components/BookshelfModal';
import AuthModal from '@/components/AuthModal';
import ReaderSidebar from '@/components/ReaderSidebar';
import FeedbackModal from '@/components/FeedbackModal';
import {
  subscribeAuth,
  signOutUser,
  fetchCloudBookshelf,
  upsertCloudBookshelfEntry,
  deleteCloudBookshelfEntry,
} from '@/lib/firebase';
import {
  splitIntoParagraphs,
  buildParagraphChunks,
  sanitizeNovelText,
  speedToRate,
  pitchToHz,
  estimateMinutes,
  DEFAULT_TTS_CHARS_PER_MIN,
  applyPronunciationRules,
  formatNumbersForTTS,
  detectSubChapters,
  PronunciationRule,
  NumberPronunciationMode,
  SubChapterMarker,
} from '@/lib/textUtils';
import {
  saveSession,
  loadSession,
  clearSession,
  cacheChapter,
  getCachedChapter,
  deriveSeriesKey,
  saveToBookshelf,
  listBookshelf,
  deleteFromBookshelf,
  SessionData,
  CachedChapter,
  BookshelfEntry,
} from '@/lib/db';

type Theme = 'dark' | 'sepia' | 'light';
type FontFamily = 'sans' | 'serif' | 'mono';
type SleepTimerOption = 'none' | '15' | '30' | '60' | 'chapter';

const VOICES = [
  { id: 'vi-VN-HoaiMyNeural', label: '[VI] Hoài My (Nữ)' },
  { id: 'vi-VN-NamMinhNeural', label: '[VI] Nam Minh (Nam)' },
  { id: 'en-US-AriaNeural', label: '[EN] Aria (Nữ)' },
  { id: 'en-US-JennyNeural', label: '[EN] Jenny (Nữ)' },
  { id: 'en-US-GuyNeural', label: '[EN] Guy (Nam)' },
  { id: 'en-US-AndrewNeural', label: '[EN] Andrew (Nam)' },
  { id: 'en-GB-SoniaNeural', label: '[EN-UK] Sonia (Nữ)' },
  { id: 'en-GB-RyanNeural', label: '[EN-UK] Ryan (Nam)' },
];

const SPEED_OPTIONS = [0.75, 1.0, 1.25, 1.5, 1.75, 2.0];
const LOOKAHEAD = 2; // pre-fetch N chunks ahead
const AUTO_NEXT_THRESHOLD = 0.85; // at 85% trigger pre-fetch of next chapter

export default function AudiobookApp() {
  // --- UI State ---
  const [theme, setTheme] = useState<Theme>('dark');
  const [fontSize, setFontSize] = useState(18);
  const [fontFamily, setFontFamily] = useState<FontFamily>('serif');
  const [showSettings, setShowSettings] = useState(false);
  const [showCustomize, setShowCustomize] = useState(false);
  const [showBlacklist, setShowBlacklist] = useState(false);
  const [showBookmarklet, setShowBookmarklet] = useState(false);
  const [showPronunciation, setShowPronunciation] = useState(false);
  const [showBookshelf, setShowBookshelf] = useState(false);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [showFeedback, setShowFeedback] = useState(false);
  const [showMobileMenu, setShowMobileMenu] = useState(false);
  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState(true);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [userScrolledAway, setUserScrolledAway] = useState(false);
  const [lastCloudSyncAt, setLastCloudSyncAt] = useState<number | null>(null);
  const programmaticScrollRef = useRef(false);
  const activeParagraphRef = useRef(-1);
  const [user, setUser] = useState<User | null>(null);
  const userRef = useRef<User | null>(null);
  const [oledSleepMode, setOledSleepMode] = useState(false);
  const [pronunciationRules, setPronunciationRules] = useState<PronunciationRule[]>([]);
  const pronunciationRulesRef = useRef<PronunciationRule[]>([]);
  const [numberMode, setNumberMode] = useState<NumberPronunciationMode>('digits');
  const numberModeRef = useRef<NumberPronunciationMode>('digits');
  numberModeRef.current = numberMode;
  const [pauseMode, setPauseMode] = useState<'paused' | 'continuous'>('paused');
  const pauseModeRef = useRef<'paused' | 'continuous'>('paused');
  pauseModeRef.current = pauseMode;
  const [bookshelfItems, setBookshelfItems] = useState<BookshelfEntry[]>([]);
  const [subChapters, setSubChapters] = useState<SubChapterMarker[]>([]);
  const [blacklistText, setBlacklistText] = useState('');
  const [blacklistEnabled, setBlacklistEnabled] = useState(true);
  const blacklistEnabledRef = useRef(true);
  blacklistEnabledRef.current = blacklistEnabled;
  const [inputMode, setInputMode] = useState<'url' | 'text'>('url');
  const [urlInput, setUrlInput] = useState('');
  const [pastedText, setPastedText] = useState('');
  const [autoScrollEnabled, setAutoScrollEnabled] = useState(true);
  const [showPlaylist, setShowPlaylist] = useState(false);

  // --- Content State ---
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [nextUrl, setNextUrl] = useState<string | null>(null);
  const [prevUrl, setPrevUrl] = useState<string | null>(null);
  const [sourceDomain, setSourceDomain] = useState('');
  const [isLocked, setIsLocked] = useState(false);
  const [lockedReason, setLockedReason] = useState<string | null>(null);
  const [chapterHistory, setChapterHistory] = useState<string[]>([]);
  const chapterCacheRef = useRef<Map<string, Omit<CachedChapter, 'cachedAt'>>>(new Map());
  const [paragraphs, setParagraphs] = useState<string[]>([]);
  const [chunks, setChunks] = useState<string[]>([]);
  const [paragraphToChunkStart, setParagraphToChunkStart] = useState<number[]>([]);
  const [chunkToParagraph, setChunkToParagraph] = useState<number[]>([]);

  // Pre-fetched next chapter
  const nextChapterRef = useRef<{
    url: string;
    title: string;
    content: string;
    nextUrl: string | null;
    prevUrl: string | null;
    sourceDomain: string;
    locked?: boolean;
    reason?: string;
  } | null>(null);
  const prefetchTriggeredRef = useRef(false);

  // --- Playback State ---
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentChunk, setCurrentChunk] = useState(0);
  const [activeParagraph, setActiveParagraph] = useState<number>(-1);
  const [voice, setVoice] = useState('vi-VN-HoaiMyNeural');
  const [speed, setSpeed] = useState(1.0);
  const [pitch, setPitch] = useState(0);
  const voiceRef = useRef('vi-VN-HoaiMyNeural');
  const speedRef = useRef(1.0);
  const pitchRef = useRef(0);
  voiceRef.current = voice;
  speedRef.current = speed;
  pitchRef.current = pitch;
  const [volume, setVolume] = useState(0.9);
  const [autoNext, setAutoNext] = useState(true);

  // Audio queue: blobURL keyed by voice|rate|numberMode|formattedText (LRU bounded)
  const blobCache = useRef<Map<string, string>>(new Map());
  const fetchingRef = useRef<Map<string, Promise<string>>>(new Map());
  const retryCount = useRef<Map<string, number>>(new Map());
  const ttsAbortControllersRef = useRef<Set<AbortController>>(new Set());
  const activePrefetchCountRef = useRef(0);
  const activeTtsInflightRef = useRef(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const chunkDurationsRef = useRef<Map<number, number>>(new Map());
  const [calibratedCharsPerMin, setCalibratedCharsPerMin] = useState<number | null>(null);
  const isPlayingRef = useRef(false);
  const currentChunkRef = useRef(0);
  const activeSegmentIndexRef = useRef(-1);
  const activeChunkIndexRef = useRef(0);
  const paragraphToChunkStartRef = useRef<number[]>([]);
  const chunksRef = useRef<string[]>([]);
  const chunkToParagraphRef = useRef<number[]>([]);
  const chunkOffsetInParagraphRef = useRef<number[]>([]);
  const hasTitleChunkRef = useRef(false);
  const pauseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const playbackWatchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const speechFallbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const watchdogAttemptsRef = useRef<Map<number, number>>(new Map());
  const segmentRetryAttemptsRef = useRef<Map<number, number>>(new Map());
  const playRequestIdRef = useRef(0);
  const activeAudioGenRef = useRef(-1);
  const activeAudioChunkRef = useRef(-1);
  const wordRafRef = useRef<number | null>(null);
  const [activeWordRange, setActiveWordRange] = useState<{
    paragraphIndex: number;
    start: number;
    end: number;
  } | null>(null);
  const playChunkRef = useRef<(index: number, gen?: number) => void>(() => {});
  const persistNowRef = useRef<(overrideChunk?: number) => void>(() => {});
  const cloudSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // --- Sleep Timer ---
  const [sleepTimer, setSleepTimer] = useState<SleepTimerOption>('none');
  const sleepTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // --- Loading/Error State ---
  const [isFetching, setIsFetching] = useState(false);
  const [isSynthesizing, setIsSynthesizing] = useState(false);
  const [playbackStatus, setPlaybackStatus] = useState('');
  const [fetchError, setFetchError] = useState('');
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [clipboardImportReady, setClipboardImportReady] = useState(false);
  const [resumeBanner, setResumeBanner] = useState<{ session: SessionData; totalChunks: number } | null>(null);
  const [playlist, setPlaylist] = useState<{ title: string; url: string }[]>([]);

  // --- Refs for scrolling & inputs ---
  const paragraphRefs = useRef<(HTMLParagraphElement | null)[]>([]);
  const contentRef = useRef<HTMLDivElement>(null);
  const urlInputRef = useRef<HTMLInputElement | null>(null);

  // ========== THEME & SETTINGS MANAGEMENT ==========
  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove('dark', 'sepia', 'light');
    root.classList.add(theme);
  }, [theme]);

  useEffect(() => {
    try {
      const savedVoice = localStorage.getItem('audifox_voice');
      if (savedVoice && VOICES.some((v) => v.id === savedVoice)) {
        setVoice(savedVoice);
        voiceRef.current = savedVoice;
      }
      const savedMode = localStorage.getItem('audifox_number_mode');
      if (savedMode === 'digits' || savedMode === 'vi_scale' || savedMode === 'cn_scale') {
        setNumberMode(savedMode);
        numberModeRef.current = savedMode;
      }
      const savedPause = localStorage.getItem('audifox_pause_mode');
      if (savedPause === 'paused' || savedPause === 'continuous') {
        setPauseMode(savedPause);
        pauseModeRef.current = savedPause;
      }
      const savedFontSize = localStorage.getItem('audifox_font_size');
      if (savedFontSize) {
        const parsedSize = parseInt(savedFontSize, 10);
        if (parsedSize >= 13 && parsedSize <= 28) setFontSize(parsedSize);
      }
      const savedFontFamily = localStorage.getItem('audifox_font_family');
      if (savedFontFamily === 'sans' || savedFontFamily === 'serif' || savedFontFamily === 'mono') {
        setFontFamily(savedFontFamily);
      }
      const savedAutoScroll = localStorage.getItem('audifox_auto_scroll');
      if (savedAutoScroll === '0' || savedAutoScroll === '1') {
        setAutoScrollEnabled(savedAutoScroll === '1');
      }
      const savedBlacklistEnabled = localStorage.getItem('audifox_blacklist_enabled');
      if (savedBlacklistEnabled === '0' || savedBlacklistEnabled === '1') {
        const en = savedBlacklistEnabled === '1';
        setBlacklistEnabled(en);
        blacklistEnabledRef.current = en;
      }
    } catch {}
  }, []);

  function handleFontSizeChange(next: number) {
    const clamped = Math.max(13, Math.min(28, next));
    setFontSize(clamped);
    try {
      localStorage.setItem('audifox_font_size', String(clamped));
    } catch {}
  }

  function handleFontFamilyChange(next: FontFamily) {
    setFontFamily(next);
    try {
      localStorage.setItem('audifox_font_family', next);
    } catch {}
  }

  function handleAutoScrollChange(next: boolean) {
    setAutoScrollEnabled(next);
    try {
      localStorage.setItem('audifox_auto_scroll', next ? '1' : '0');
    } catch {}
  }

  function handleBlacklistEnabledChange(next: boolean) {
    setBlacklistEnabled(next);
    blacklistEnabledRef.current = next;
    try {
      localStorage.setItem('audifox_blacklist_enabled', next ? '1' : '0');
    } catch {}
    if (content) {
      processContent(content, currentChunkRef.current, title, next);
    }
  }

  function handleResetCustomizeDefaults() {
    handleFontSizeChange(18);
    handleFontFamilyChange('serif');
    handleNumberModeChange('digits');
    handlePauseModeChange('paused');
    handleAutoScrollChange(true);
    handleBlacklistEnabledChange(true);
  }

  function handlePauseModeChange(next: 'paused' | 'continuous') {
    setPauseMode(next);
    pauseModeRef.current = next;
    try {
      localStorage.setItem('audifox_pause_mode', next);
    } catch {}
    console.debug(
      `[Audifox PauseMode] ${next} (${next === 'continuous' ? '0ms gap' : '350ms sentence / 700ms paragraph'})`
    );
  }

  function handleNumberModeChange(next: NumberPronunciationMode) {
    setNumberMode(next);
    numberModeRef.current = next;
    try {
      localStorage.setItem('audifox_number_mode', next);
    } catch {}
    blobCache.current.forEach((url) => URL.revokeObjectURL(url));
    blobCache.current.forEach((url) => URL.revokeObjectURL(url));
    blobCache.current.clear();
    fetchingRef.current.clear();
    chunkDurationsRef.current.clear();
    watchdogAttemptsRef.current.clear();
    segmentRetryAttemptsRef.current.clear();
    setCalibratedCharsPerMin(null);
    retryCount.current.clear();

    const newGen = ++playRequestIdRef.current;
    activeAudioGenRef.current = -1;
    activeAudioChunkRef.current = -1;
    stopWordHighlightLoop();
    if (pauseTimerRef.current) {
      clearTimeout(pauseTimerRef.current);
      pauseTimerRef.current = null;
    }
    if (playbackWatchdogRef.current) {
      clearTimeout(playbackWatchdogRef.current);
      playbackWatchdogRef.current = null;
    }
    if (speechFallbackTimerRef.current) {
      clearTimeout(speechFallbackTimerRef.current);
      speechFallbackTimerRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.removeAttribute('src');
      audioRef.current.load();
    }
    setIsSynthesizing(false);

    if (isPlayingRef.current && chunksRef.current.length > 0) {
      playChunkRef.current(currentChunkRef.current, newGen);
    }
  }

  // ========== INDEXEDDB RESUME (Offer Resume Banner Without Auto-Loading URL) ==========
  useEffect(() => {
    loadSession().then((session) => {
      if (!session || !session.content) return;
      // Ignore any invalid 404 gate state
      if (
        session.title?.includes("404. That's an error.") ||
        session.content.includes('The requested URL was not found on this server.')
      ) {
        clearSession().catch(() => {});
        return;
      }

      const ago = Date.now() - session.savedAt;
      if (ago < 30 * 24 * 60 * 60 * 1000) {
        setResumeBanner({
          session,
          totalChunks: session.totalChunks || Math.max(1, session.chunkIndex + 1),
        });
      }
    });
  }, []);

  function restoreSavedSession(session: SessionData, startAtChunk: number) {
    setTitle(session.title.normalize('NFC'));
    setContent(session.content.normalize('NFC'));
    setNextUrl(session.nextUrl);
    setSourceDomain(session.sourceDomain || '');
    setUrlInput(session.url || '');
    setVoice(session.voice);
    setSpeed(session.rate);
    setPitch(session.pitch);
    setTheme(session.theme);
    setFontSize(session.fontSize);
    setFontFamily(session.fontFamily as FontFamily);
    setAutoNext(session.autoNext);
    setVolume(session.volume);

    processContent(session.content, startAtChunk, session.title);
    setResumeBanner(null);
    setTimeout(() => startPlayback(startAtChunk), 100);
  }

  function handleResumeFromSaved() {
    if (!resumeBanner) return;
    restoreSavedSession(resumeBanner.session, resumeBanner.session.chunkIndex);
  }

  function handleRestartChapter() {
    if (!resumeBanner) return;
    restoreSavedSession(resumeBanner.session, 0);
  }

  // Load pronunciation rules, saved voice & bookshelf on mount
  useEffect(() => {
    try {
      const savedVoice = localStorage.getItem('audifox_voice');
      if (savedVoice && VOICES.some((v) => v.id === savedVoice)) {
        setVoice(savedVoice);
        voiceRef.current = savedVoice;
      }
      const raw = localStorage.getItem('audifox_pronunciation_rules');
      if (raw) {
        const parsed = JSON.parse(raw) as PronunciationRule[];
        if (Array.isArray(parsed)) {
          setPronunciationRules(parsed);
          pronunciationRulesRef.current = parsed;
        }
      }
    } catch {}
    listBookshelf().then(setBookshelfItems).catch(() => {});

    // Firebase Auth + Auto-Merge Local <-> Cloud Bookshelf
    const unsubscribe = subscribeAuth(async (authUser) => {
      setUser(authUser);
      userRef.current = authUser;
      if (!authUser) return;

      try {
        const [localItems, cloudItems] = await Promise.all([
          listBookshelf(),
          fetchCloudBookshelf(authUser.uid),
        ]);

        const merged = new Map<string, BookshelfEntry>();
        for (const item of localItems) merged.set(item.seriesKey, item);
        for (const cloudItem of cloudItems) {
          const existing = merged.get(cloudItem.seriesKey);
          if (!existing || cloudItem.updatedAt > existing.updatedAt) {
            merged.set(cloudItem.seriesKey, {
              ...cloudItem,
              content: existing?.url === cloudItem.url ? existing.content : cloudItem.content,
            });
          }
        }

        const mergedList = Array.from(merged.values()).sort((a, b) => b.updatedAt - a.updatedAt);
        setBookshelfItems(mergedList);

        // Push newer local entries to Firestore and persist newer cloud entries to IndexedDB
        await Promise.all(
          mergedList.map(async (item) => {
            await saveToBookshelf(item).catch(() => {});
            const cloudMatch = cloudItems.find((c) => c.seriesKey === item.seriesKey);
            if (!cloudMatch || item.updatedAt > cloudMatch.updatedAt) {
              await upsertCloudBookshelfEntry(authUser.uid, item).catch(() => {});
            }
          })
        );
        setLastCloudSyncAt(Date.now());
      } catch {}
    });

    return () => unsubscribe();
  }, []);

  function handleSavePronunciationRules(next: PronunciationRule[]) {
    setPronunciationRules(next);
    pronunciationRulesRef.current = next;
    try {
      localStorage.setItem('audifox_pronunciation_rules', JSON.stringify(next));
    } catch {}

    blobCache.current.forEach((url) => URL.revokeObjectURL(url));
    blobCache.current.clear(); // clear cached TTS blobs so new rules apply immediately
    fetchingRef.current.clear();
    retryCount.current.clear();
    abortInflightTtsRequests();

    const newGen = ++playRequestIdRef.current;
    activeAudioGenRef.current = -1;
    activeAudioChunkRef.current = -1;
    stopWordHighlightLoop();
    if (pauseTimerRef.current) {
      clearTimeout(pauseTimerRef.current);
      pauseTimerRef.current = null;
    }
    if (playbackWatchdogRef.current) {
      clearTimeout(playbackWatchdogRef.current);
      playbackWatchdogRef.current = null;
    }
    if (speechFallbackTimerRef.current) {
      clearTimeout(speechFallbackTimerRef.current);
      speechFallbackTimerRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.removeAttribute('src');
      audioRef.current.load();
    }
    setIsSynthesizing(false);

    if (isPlayingRef.current && chunksRef.current.length > 0) {
      playChunkRef.current(currentChunkRef.current, newGen);
    }
  }

  async function handleResumeBookshelf(entry: BookshelfEntry) {
    setShowBookshelf(false);
    setResumeBanner(null);
    hardResetAudio();
    setIsLocked(false);
    setLockedReason(null);
    setFetchError('');

    setVoice(entry.voice || 'vi-VN-HoaiMyNeural');
    setSpeed(entry.rate || 1.0);
    setPitch(entry.pitch ?? 0);

    // If synced from Firestore without local content, fetch chapter from URL and jump to saved chunk
    if (!entry.content && entry.url) {
      setUrlInput(entry.url);
      setIsFetching(true);
      try {
        const data = await getOrFetchChapter(entry.url);
        setTitle(data.title);
        setNextUrl(data.nextUrl);
        setPrevUrl(data.prevUrl);
        setSourceDomain(data.sourceDomain);
        if (data.locked) {
          setIsLocked(true);
          setLockedReason(data.reason || 'LOGIN_REQUIRED');
          return;
        }
        setContent(data.content);
        processContent(data.content, entry.chunkIndex, data.title);
        setTimeout(() => startPlayback(entry.chunkIndex), 80);
      } catch (err: unknown) {
        setFetchError(err instanceof Error ? err.message : 'Không thể tải chương từ tủ truyện');
      } finally {
        setIsFetching(false);
      }
      return;
    }

    setTitle(entry.chapterTitle.normalize('NFC'));
    setContent(entry.content.normalize('NFC'));
    setNextUrl(entry.nextUrl);
    setPrevUrl(entry.prevUrl);
    setSourceDomain(entry.sourceDomain || '');
    setUrlInput(entry.url || '');

    processContent(entry.content, entry.chunkIndex, entry.chapterTitle);
    setTimeout(() => startPlayback(entry.chunkIndex), 80);
  }

  async function handleDeleteBookshelf(seriesKey: string) {
    await deleteFromBookshelf(seriesKey).catch(() => {});
    if (userRef.current) {
      await deleteCloudBookshelfEntry(userRef.current.uid, seriesKey).catch(() => {});
    }
    listBookshelf().then(setBookshelfItems).catch(() => {});
  }

  // ========== CONTENT PROCESSING ==========
  function processContent(
    text: string,
    startChunk = 0,
    chapterTitle = '',
    useBlacklist = blacklistEnabledRef.current
  ): number {
    const blacklist = useBlacklist ? blacklistText.split('\n').filter(Boolean) : [];
    const clean = sanitizeNovelText(text, blacklist);
    const newParagraphs = splitIntoParagraphs(clean);
    const {
      chunks: newChunks,
      paragraphToChunkStart: pToC,
      chunkToParagraph: cToP,
      chunkOffsetInParagraph: cOffsets,
      hasTitleChunk,
    } = buildParagraphChunks(newParagraphs, 280, chapterTitle);

    const detectedSubs = detectSubChapters(newParagraphs, pToC);
    const clampedStart = Math.max(0, Math.min(startChunk, Math.max(0, newChunks.length - 1)));

    hasTitleChunkRef.current = hasTitleChunk;
    setParagraphs(newParagraphs);
    setSubChapters(detectedSubs);
    setChunks(newChunks);
    chunksRef.current = newChunks;
    setParagraphToChunkStart(pToC);
    paragraphToChunkStartRef.current = pToC;
    setChunkToParagraph(cToP);
    chunkToParagraphRef.current = cToP;
    chunkOffsetInParagraphRef.current = cOffsets;
    setCurrentChunk(clampedStart);
    currentChunkRef.current = clampedStart;
    const initSegIdx = cToP[clampedStart] ?? -1;
    activeSegmentIndexRef.current = initSegIdx;
    activeChunkIndexRef.current =
      initSegIdx >= 0 ? Math.max(0, clampedStart - (pToC[initSegIdx] ?? clampedStart)) : 0;
    setActiveParagraph(initSegIdx);

    blobCache.current.forEach((url) => URL.revokeObjectURL(url));
    blobCache.current.clear();
    fetchingRef.current.clear();
    chunkDurationsRef.current.clear();
    watchdogAttemptsRef.current.clear();
    segmentRetryAttemptsRef.current.clear();
    setCalibratedCharsPerMin(null);
    retryCount.current.clear();
    nextChapterRef.current = null;
    prefetchTriggeredRef.current = false;

    return newChunks.length;
  }

  // ========== SCRAPE API & CHAPTER CACHE ==========
  type ScrapeResponse = {
    title: string;
    content: string;
    nextUrl: string | null;
    prevUrl: string | null;
    sourceDomain: string;
    locked?: boolean;
    reason?: string;
  };

  async function fetchChapter(url: string): Promise<ScrapeResponse> {
    const res = await fetch('/api/scrape', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || `HTTP ${res.status}`);
    }
    return res.json();
  }

  async function getOrFetchChapter(url: string): Promise<ScrapeResponse> {
    const memCached = chapterCacheRef.current.get(url);
    if (memCached) return { ...memCached, locked: false };

    try {
      const idbCached = await getCachedChapter(url);
      if (idbCached && Date.now() - idbCached.cachedAt < 24 * 60 * 60 * 1000) {
        chapterCacheRef.current.set(url, idbCached);
        return { ...idbCached, locked: false };
      }
    } catch {}

    const fresh = await fetchChapter(url);
    if (!fresh.locked && fresh.content) {
      const entry = { url, ...fresh };
      chapterCacheRef.current.set(url, entry);
      cacheChapter(entry).catch(() => {});
    }
    return fresh;
  }

  async function loadChapterByUrl(targetUrl: string, autoPlay = true, pushHistory = true) {
    const cleanUrl = targetUrl.trim();
    if (!cleanUrl) return;

    try {
      const host = new URL(cleanUrl).hostname.toLowerCase();
      if (host === 'lanagarden.com' || host.endsWith('.lanagarden.com')) {
        stopPlayback();
        setIsLocked(false);
        setLockedReason(null);
        setFetchError(
          'lanagarden.com yêu cầu phiên đăng nhập trên trình duyệt. Hãy mở chương truyện trên tab lanagarden.com đã đăng nhập và bấm Bookmarklet (Nút đọc 1-Click) để gửi nội dung sang Audifox.'
        );
        return;
      }
    } catch {}

    const currentUrl = urlInput.trim();
    if (pushHistory && currentUrl && currentUrl !== cleanUrl && (content || isLocked)) {
      setChapterHistory((prev) =>
        prev[prev.length - 1] === currentUrl ? prev : [...prev, currentUrl]
      );
    }

    setUrlInput(cleanUrl);
    setIsFetching(true);
    setFetchError('');
    setIsLocked(false);
    setLockedReason(null);
    stopPlayback();

    try {
      const data = await getOrFetchChapter(cleanUrl);
      setTitle(data.title);
      setNextUrl(data.nextUrl);
      setPrevUrl(data.prevUrl);
      setSourceDomain(data.sourceDomain);

      if (data.locked) {
        setContent('');
        setParagraphs([]);
        setChunks([]);
        chunksRef.current = [];
        setIsLocked(true);
        setLockedReason(data.reason || 'LOGIN_REQUIRED');
        setAutoNext(false);
        return;
      }

      setContent(data.content);
      processContent(data.content, 0, data.title);
      setPlaylist((prev) =>
        prev.some((p) => p.url === cleanUrl) ? prev : [...prev, { title: data.title, url: cleanUrl }]
      );

      if (autoPlay) {
        setTimeout(() => startPlayback(0), 50);
      }
    } catch (err: unknown) {
      setFetchError(err instanceof Error ? err.message : 'Failed to fetch chapter');
    } finally {
      setIsFetching(false);
    }
  }

  async function handleFetchAndPlay() {
    await loadChapterByUrl(urlInput, true, true);
  }

  async function handleNextChapter() {
    if (isFetching) return;
    if (nextUrl) {
      await loadChapterByUrl(nextUrl, isPlayingRef.current, true);
      return;
    }
    if (bridgeSourceWindowRef.current && !bridgeSourceWindowRef.current.closed) {
      requestBridgeNextChapter();
    }
  }

  async function handlePrevChapter() {
    if (isFetching) return;
    const targetPrev = prevUrl || chapterHistory[chapterHistory.length - 1];
    if (!targetPrev) return;
    if (!prevUrl && chapterHistory.length > 0) {
      setChapterHistory((prev) => prev.slice(0, -1));
    }
    await loadChapterByUrl(targetPrev, isPlayingRef.current, false);
  }

  function handleBrandHomeReset() {
    hardResetAudio();
    setContent('');
    setParagraphs([]);
    setSubChapters([]);
    setChunks([]);
    chunksRef.current = [];
    setParagraphToChunkStart([]);
    setChunkToParagraph([]);
    chunkToParagraphRef.current = [];
    chunkOffsetInParagraphRef.current = [];
    setActiveParagraph(-1);
    activeParagraphRef.current = -1;
    setActiveWordRange(null);
    setTitle('');
    setUrlInput('');
    setNextUrl(null);
    setPrevUrl(null);
    setSourceDomain('');
    setFetchError('');
    setIsLocked(false);
    setLockedReason(null);
    setResumeBanner(null);
    setUserScrolledAway(false);
    setMobileSidebarOpen(false);
    setShowMobileMenu(false);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  function scrollToTop() {
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    if (contentRef.current && contentRef.current.scrollTop > 0) {
      contentRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  function hardResetAudio() {
    playRequestIdRef.current += 1;
    activeAudioGenRef.current = -1;
    activeAudioChunkRef.current = -1;
    isPlayingRef.current = false;
    setIsPlaying(false);
    setIsSynthesizing(false);
    setPlaybackStatus('');
    watchdogAttemptsRef.current.clear();
    segmentRetryAttemptsRef.current.clear();
    setAutoplayBlocked(false);
    if (pauseTimerRef.current) {
      clearTimeout(pauseTimerRef.current);
      pauseTimerRef.current = null;
    }
    if (playbackWatchdogRef.current) {
      clearTimeout(playbackWatchdogRef.current);
      playbackWatchdogRef.current = null;
    }
    if (speechFallbackTimerRef.current) {
      clearTimeout(speechFallbackTimerRef.current);
      speechFallbackTimerRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.removeAttribute('src');
      audioRef.current.load();
    }
    blobCache.current.forEach((url) => URL.revokeObjectURL(url));
    blobCache.current.clear();
    fetchingRef.current.clear();
    chunkDurationsRef.current.clear();
    watchdogAttemptsRef.current.clear();
    segmentRetryAttemptsRef.current.clear();
    setCalibratedCharsPerMin(null);
    retryCount.current.clear();
    currentChunkRef.current = 0;
    setCurrentChunk(0);
  }

  function importAndPlayChapter(rawTitle: string, rawContent: string, sourceUrl = '') {
    hardResetAudio();
    setFetchError('');
    setIsLocked(false);
    setLockedReason(null);
    setResumeBanner(null);

    let cleanTitle = (rawTitle || '').normalize('NFC').replace(/\s*[-|]\s*(?:Đọc online|Lana Garden).*$/i, '').trim();
    let cleanBody = rawContent.normalize('NFC');
    const bodyLines = cleanBody.split(/\r?\n+/);
    const firstBodyLine = (bodyLines[0] || '').trim();
    if (/^Chương\s+\d+[^\n]*/i.test(firstBodyLine)) {
      if (!cleanTitle) {
        cleanTitle = firstBodyLine.slice(0, 240);
      } else if (!/Chương\s+\d+/i.test(cleanTitle)) {
        cleanTitle = `${cleanTitle} - ${firstBodyLine}`.slice(0, 260);
      }
      if (bodyLines.length > 1 && cleanTitle.toLowerCase().includes(firstBodyLine.toLowerCase())) {
        cleanBody = bodyLines.slice(1).join('\n\n');
      }
    }
    if (!cleanTitle) cleanTitle = 'Chương đã nhập';
    let domain = '';
    if (sourceUrl) {
      try {
        domain = new URL(sourceUrl).hostname;
      } catch {}
    }

    setUrlInput(sourceUrl);
    setTitle(cleanTitle);
    setContent(cleanBody);
    setNextUrl(null);
    setPrevUrl(null);
    setSourceDomain(domain);
    processContent(cleanBody, 0, cleanTitle);

    setTimeout(() => startPlayback(0), 60);
  }

  const importChapterRef = useRef(importAndPlayChapter);
  importChapterRef.current = importAndPlayChapter;
  const postMessageReceivedRef = useRef(false);
  const bridgeSourceWindowRef = useRef<Window | null>(null);
  const bridgeAutoNextRef = useRef(false);
  const bridgeNextPendingRef = useRef(false);
  const lastBridgeSigRef = useRef('');

  function requestBridgeNextChapter() {
    if (bridgeNextPendingRef.current) return;
    const srcWin = bridgeSourceWindowRef.current;
    if (!srcWin || srcWin.closed) return;
    bridgeNextPendingRef.current = true;
    setIsSynthesizing(true);
    try {
      srcWin.postMessage({ type: 'AUDIFOX_REQUEST_NEXT_CHAPTER' }, '*');
    } catch {
      bridgeNextPendingRef.current = false;
      setIsSynthesizing(false);
    }
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        const bc = new BroadcastChannel('audifox-bridge');
        bc.postMessage({ type: 'AUDIFOX_REQUEST_NEXT_CHAPTER' });
        bc.close();
      }
    } catch {}
    setTimeout(() => {
      if (bridgeNextPendingRef.current) {
        bridgeNextPendingRef.current = false;
        setIsSynthesizing(false);
      }
    }, 6500);
  }

  function parseClipboardPayload(raw: string): { title: string; content: string; sourceUrl: string } | null {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    if (trimmed.startsWith('{')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (parsed && parsed.__audifox === 1 && typeof parsed.content === 'string') {
          return {
            title: typeof parsed.title === 'string' ? parsed.title : '',
            content: parsed.content,
            sourceUrl: typeof parsed.sourceUrl === 'string' ? parsed.sourceUrl : '',
          };
        }
      } catch {}
    }
    const lines = trimmed.split(/\r?\n\r?\n/);
    const maybeTitle = lines.length > 1 && lines[0].length < 140 ? lines[0].trim() : 'Văn bản từ Clipboard';
    const body = lines.length > 1 && lines[0].length < 140 ? lines.slice(1).join('\n\n') : trimmed;
    return { title: maybeTitle, content: body, sourceUrl: '' };
  }

  // Cross-tab Bookmarklet receiver (postMessage + mobile clipboard fallback)
  useEffect(() => {
    function handleMessage(event: MessageEvent) {
      const data = event.data;
      if (!data) return;

      if (data.type === 'AUDIFOX_BRIDGE_STATE' && typeof data.autoNext === 'boolean') {
        bridgeAutoNextRef.current = data.autoNext;
        return;
      }

      if (data.type !== 'AUDIFOX_IMPORT_CHAPTER' || typeof data.content !== 'string') {
        return;
      }

      const sourceUrl = typeof data.sourceUrl === 'string' ? data.sourceUrl : '';
      const incomingId =
        typeof data.sendId === 'string'
          ? data.sendId
          : `${sourceUrl}::${data.content.slice(0, 180)}`;
      if (incomingId === lastBridgeSigRef.current) {
        try {
          (event.source as Window | null)?.postMessage({ type: 'AUDIFOX_ACK' }, '*');
        } catch {}
        return;
      }
      lastBridgeSigRef.current = incomingId;
      bridgeNextPendingRef.current = false;
      if (event.source && typeof (event.source as Window).postMessage === 'function') {
        bridgeSourceWindowRef.current = event.source as Window;
      }
      if (typeof data.bridgeAutoNext === 'boolean') {
        bridgeAutoNextRef.current = data.bridgeAutoNext;
      }

      postMessageReceivedRef.current = true;
      setClipboardImportReady(false);
      try {
        (event.source as Window | null)?.postMessage({ type: 'AUDIFOX_ACK' }, '*');
      } catch {}

      importChapterRef.current(
        typeof data.title === 'string' ? data.title : '',
        data.content,
        sourceUrl
      );
    }

    window.addEventListener('message', handleMessage);
    let bc: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        bc = new BroadcastChannel('audifox-bridge');
        bc.addEventListener('message', handleMessage);
      }
    } catch {}
    return () => {
      window.removeEventListener('message', handleMessage);
      if (bc) {
        bc.removeEventListener('message', handleMessage);
        bc.close();
      }
    };
  }, []);

  // Mobile bookmarklet fallback: auto-read clipboard when ?from=bookmarklet&clip=1
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('from') !== 'bookmarklet' && params.get('clip') !== '1') return;

    const tryReadClipboard = async () => {
      if (postMessageReceivedRef.current) return;
      try {
        const raw = await navigator.clipboard.readText();
        const parsed = parseClipboardPayload(raw);
        if (parsed && parsed.content.length > 20) {
          setClipboardImportReady(false);
          window.history.replaceState({}, '', '/');
          importChapterRef.current(parsed.title, parsed.content, parsed.sourceUrl);
          return;
        }
      } catch {
        // Mobile Safari/Chrome may require a tap gesture to read clipboard
        if (!postMessageReceivedRef.current) {
          setClipboardImportReady(true);
        }
      }
    };

    const timer = setTimeout(tryReadClipboard, 450);
    const onFocus = () => {
      if (!postMessageReceivedRef.current) tryReadClipboard();
    };
    window.addEventListener('focus', onFocus);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  async function handlePasteClipboardAndPlay() {
    try {
      const clip = await navigator.clipboard.readText();
      const parsed = parseClipboardPayload(clip);
      if (!parsed) {
        setFetchError('Clipboard trống — hãy copy nội dung chương trước.');
        return;
      }
      setClipboardImportReady(false);
      if (window.location.search.includes('bookmarklet')) {
        window.history.replaceState({}, '', '/');
      }
      importAndPlayChapter(parsed.title, parsed.content, parsed.sourceUrl);
    } catch {
      setFetchError('Trình duyệt chặn đọc Clipboard — hãy dùng tab Văn bản để dán thủ công.');
    }
  }

  function handlePasteText() {
    if (!pastedText.trim()) return;
    setTitle('Văn bản đã dán');
    setContent(pastedText);
    setNextUrl(null);
    processContent(pastedText);
    setTimeout(() => startPlayback(0), 100);
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.name.endsWith('.txt')) {
      const text = await file.text();
      setTitle(file.name.replace('.txt', ''));
      setContent(text);
      setNextUrl(null);
      processContent(text);
      setTimeout(() => startPlayback(0), 100);
    } else if (file.name.endsWith('.epub')) {
      try {
        const { default: JSZip } = await import('jszip');
        const zip = await JSZip.loadAsync(file);
        const texts: string[] = [];

        // Extract text from HTML files in EPUB
        for (const filename of Object.keys(zip.files)) {
          if (filename.endsWith('.html') || filename.endsWith('.xhtml')) {
            const html = await zip.files[filename].async('string');
            // Strip tags
            const clean = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
            if (clean.length > 100) texts.push(clean);
          }
        }

        const combined = texts.join('\n\n');
        setTitle(file.name.replace('.epub', ''));
        setContent(combined);
        setNextUrl(null);
        processContent(combined);
        setTimeout(() => startPlayback(0), 100);
      } catch {
        setFetchError('Failed to parse EPUB file');
      }
    }
  }

  // ========== TTS / AUDIO ENGINE ==========
  function buildSpokenSegment(chunkText: string): string {
    return applyPronunciationRules(
      formatNumbersForTTS(chunkText, numberModeRef.current),
      pronunciationRulesRef.current
    );
  }

  function makeTtsCacheKey(
    spokenText: string,
    v = voiceRef.current,
    r = speedToRate(speedRef.current),
    m = numberModeRef.current
  ): string {
    return `${v}|${r}|${m}|${spokenText}`;
  }

  function setBoundedBlobCache(key: string, url: string) {
    if (blobCache.current.has(key)) {
      blobCache.current.delete(key);
    }
    blobCache.current.set(key, url);
    if (blobCache.current.size > 80) {
      const oldestKey = blobCache.current.keys().next().value;
      if (oldestKey !== undefined) {
        const oldUrl = blobCache.current.get(oldestKey);
        if (oldUrl) URL.revokeObjectURL(oldUrl);
        blobCache.current.delete(oldestKey);
      }
    }
  }

  function abortInflightTtsRequests() {
    ttsAbortControllersRef.current.forEach((ctrl) => {
      try {
        ctrl.abort();
      } catch {}
    });
    ttsAbortControllersRef.current.clear();
    fetchingRef.current.clear();
  }

  async function fetchAudioBlob(chunkIndex: number, chunkText: string): Promise<string> {
    const reqVoice = voiceRef.current;
    const reqSpeed = speedRef.current;
    const reqPitch = pitchRef.current;
    const reqMode = numberModeRef.current;
    const reqRate = speedToRate(reqSpeed);
    const spokenText = buildSpokenSegment(chunkText);
    const cacheKey = makeTtsCacheKey(spokenText, reqVoice, reqRate, reqMode);

    const existingUrl = blobCache.current.get(cacheKey);
    if (existingUrl) {
      return existingUrl;
    }
    const inflight = fetchingRef.current.get(cacheKey);
    if (inflight) {
      return inflight;
    }

    const promise = (async () => {
      const retries = retryCount.current.get(cacheKey) || 0;
      const controller = new AbortController();
      ttsAbortControllersRef.current.add(controller);
      activeTtsInflightRef.current += 1;

      try {
        const res = await fetch('/api/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            text: spokenText,
            voice: reqVoice,
            rate: reqRate,
            pitch: pitchToHz(reqPitch),
          }),
        });

        if (!res.ok) {
          let detail = '';
          try {
            const errBody = await res.json();
            if (errBody?.error) detail = `: ${errBody.error}`;
          } catch {}
          throw new Error(`TTS HTTP ${res.status}${detail}`);
        }

        const blob = await res.blob();
        if (blob.size < 256) {
          throw new Error(`Empty or corrupted TTS audio (${blob.size} bytes)`);
        }
        const url = URL.createObjectURL(blob);

        if (reqVoice !== voiceRef.current || reqMode !== numberModeRef.current) {
          URL.revokeObjectURL(url);
          throw new Error('TTS settings switched');
        }

        setBoundedBlobCache(cacheKey, url);
        retryCount.current.delete(cacheKey);
        return url;
      } catch (err) {
        if (controller.signal.aborted || reqVoice !== voiceRef.current || reqMode !== numberModeRef.current) {
          throw err;
        }
        if (retries < 2) {
          const backoffMs = retries === 0 ? 400 : 900;
          retryCount.current.set(cacheKey, retries + 1);
          await new Promise((r) => setTimeout(r, backoffMs));
          if (reqVoice !== voiceRef.current || reqMode !== numberModeRef.current) {
            throw err;
          }
          fetchingRef.current.delete(cacheKey);
          return fetchAudioBlob(chunkIndex, chunkText);
        }
        throw err;
      } finally {
        activeTtsInflightRef.current = Math.max(0, activeTtsInflightRef.current - 1);
        ttsAbortControllersRef.current.delete(controller);
        fetchingRef.current.delete(cacheKey);
      }
    })();

    fetchingRef.current.set(cacheKey, promise);
    return promise;
  }

  function handleVoiceChange(newVoice: string) {
    setVoice(newVoice);
    voiceRef.current = newVoice;
    try {
      localStorage.setItem('audifox_voice', newVoice);
    } catch {}

    const newGen = ++playRequestIdRef.current;
    activeAudioGenRef.current = -1;
    activeAudioChunkRef.current = -1;
    stopWordHighlightLoop();
    abortInflightTtsRequests();
    if (pauseTimerRef.current) {
      clearTimeout(pauseTimerRef.current);
      pauseTimerRef.current = null;
    }
    if (playbackWatchdogRef.current) {
      clearTimeout(playbackWatchdogRef.current);
      playbackWatchdogRef.current = null;
    }
    if (speechFallbackTimerRef.current) {
      clearTimeout(speechFallbackTimerRef.current);
      speechFallbackTimerRef.current = null;
    }
    chunkDurationsRef.current.clear();
    watchdogAttemptsRef.current.clear();
    segmentRetryAttemptsRef.current.clear();
    setCalibratedCharsPerMin(null);
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.removeAttribute('src');
      audioRef.current.load();
    }
    setIsSynthesizing(false);

    if (isPlayingRef.current && chunksRef.current.length > 0) {
      playChunkRef.current(currentChunkRef.current, newGen);
    }
  }

  function handleSpeedChange(newSpeed: number) {
    setSpeed(newSpeed);
    speedRef.current = newSpeed;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }
    if (audioRef.current) {
      audioRef.current.playbackRate = newSpeed;
    }
    if (isPlayingRef.current && chunksRef.current.length > 0) {
      const reqId = ++playRequestIdRef.current;
      abortInflightTtsRequests();
      const audio = audioRef.current;
      if (audio && !audio.paused && audio.src) {
        activeAudioGenRef.current = reqId;
        prefetchChunks(currentChunkRef.current + 1);
      } else {
        playChunkRef.current(currentChunkRef.current, reqId);
      }
    }
  }

  function prefetchChunks(fromIndex: number) {
    const c = chunksRef.current;
    const lookaheadEnd = Math.min(fromIndex + 3, c.length);
    const MAX_PREFETCH_CONCURRENCY = 1;
    const PREFETCH_SPACING_MS = 250;

    const pump = () => {
      if (!isPlayingRef.current) return;
      if (activeTtsInflightRef.current > 0 && activePrefetchCountRef.current === 0) {
        setTimeout(pump, PREFETCH_SPACING_MS);
        return;
      }
      while (activePrefetchCountRef.current < MAX_PREFETCH_CONCURRENCY) {
        let nextIdx: number | null = null;
        for (let i = fromIndex; i < lookaheadEnd; i++) {
          const spoken = buildSpokenSegment(c[i]);
          const key = makeTtsCacheKey(spoken);
          if (!blobCache.current.has(key) && !fetchingRef.current.has(key)) {
            nextIdx = i;
            break;
          }
        }
        if (nextIdx === null) break;
        activePrefetchCountRef.current += 1;
        void fetchAudioBlob(nextIdx, c[nextIdx])
          .catch(() => {})
          .finally(() => {
            activePrefetchCountRef.current = Math.max(0, activePrefetchCountRef.current - 1);
            setTimeout(pump, PREFETCH_SPACING_MS);
          });
      }
    };
    pump();
  }

  async function prefetchNextChapter() {
    if (!nextUrl || prefetchTriggeredRef.current || nextChapterRef.current) return;
    prefetchTriggeredRef.current = true;
    try {
      const target = nextUrl;
      const data = await getOrFetchChapter(target);
      nextChapterRef.current = { url: target, ...data };
    } catch {}
  }

  function waitForAudioReady(audio: HTMLAudioElement, gen: number): Promise<void> {
    if (gen !== playRequestIdRef.current) {
      return Promise.reject(new Error('Stale playback request'));
    }
    if (audio.readyState >= 2) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const cleanup = () => {
        audio.removeEventListener('canplay', onReady);
        audio.removeEventListener('loadeddata', onReady);
        audio.removeEventListener('loadedmetadata', onMetadata);
        audio.removeEventListener('error', onError);
        clearTimeout(timer);
      };
      const onReady = () => {
        cleanup();
        if (gen !== playRequestIdRef.current) {
          reject(new Error('Stale playback request'));
          return;
        }
        resolve();
      };
      const onMetadata = () => {
        if (audio.readyState >= 2 || (Number.isFinite(audio.duration) && audio.duration > 0)) {
          onReady();
        }
      };
      const onError = () => {
        cleanup();
        reject(new Error('Audio failed to load'));
      };
      const timer = setTimeout(() => {
        cleanup();
        if (gen !== playRequestIdRef.current) {
          reject(new Error('Stale playback request'));
          return;
        }
        if (audio.readyState >= 2 || (audio.readyState >= 1 && Number.isFinite(audio.duration) && audio.duration > 0)) {
          resolve();
        } else {
          reject(new Error('Audio load timeout'));
        }
      }, 8000);

      audio.addEventListener('canplay', onReady);
      audio.addEventListener('loadeddata', onReady);
      audio.addEventListener('loadedmetadata', onMetadata);
      audio.addEventListener('error', onError);
    });
  }

  function stopWordHighlightLoop() {
    if (wordRafRef.current !== null) {
      cancelAnimationFrame(wordRafRef.current);
      wordRafRef.current = null;
    }
    setActiveWordRange(null);
  }

  function startWordHighlightLoop(chunkIndex: number, gen: number) {
    stopWordHighlightLoop();
    const pIdx = chunkToParagraphRef.current[chunkIndex] ?? -1;
    const chunkText = chunksRef.current[chunkIndex] || '';
    if (pIdx < 0 || !chunkText) return;

    const baseOffset = chunkOffsetInParagraphRef.current[chunkIndex] ?? 0;

    // Build word tokens weighted by character length for even Vietnamese pacing
    const words: { start: number; end: number; weight: number }[] = [];
    const wordRegex = /\S+/g;
    let m: RegExpExecArray | null;
    while ((m = wordRegex.exec(chunkText)) !== null) {
      words.push({
        start: baseOffset + m.index,
        end: baseOffset + m.index + m[0].length,
        weight: Math.max(1, m[0].length),
      });
    }
    if (words.length === 0) return;

    // Group into 1-2 word phrases
    const phrases: { start: number; end: number; cumEnd: number }[] = [];
    const totalWeight = words.reduce((acc, w) => acc + w.weight, 0);
    let running = 0;
    for (let i = 0; i < words.length; i += 2) {
      const first = words[i];
      const second = words[i + 1];
      running += first.weight + (second ? second.weight : 0);
      phrases.push({
        start: first.start,
        end: second ? second.end : first.end,
        cumEnd: running / totalWeight,
      });
    }

    let lastStart = -1;
    let lastEnd = -1;

    const tick = () => {
      if (!isPlayingRef.current || gen !== playRequestIdRef.current || activeAudioGenRef.current !== gen) {
        wordRafRef.current = null;
        return;
      }
      const audio = audioRef.current;
      // Strict playback lock: only advance when audio is actively playing with valid progress
      if (
        audio &&
        !audio.paused &&
        audio.currentTime > 0 &&
        Number.isFinite(audio.duration) &&
        audio.duration > 0
      ) {
        const progress = Math.max(0, Math.min(1, audio.currentTime / audio.duration));
        const match = phrases.find((p) => progress <= p.cumEnd) || phrases[phrases.length - 1];
        if (match && (match.start !== lastStart || match.end !== lastEnd)) {
          lastStart = match.start;
          lastEnd = match.end;
          setActiveWordRange({ paragraphIndex: pIdx, start: match.start, end: match.end });
        }
      }
      wordRafRef.current = requestAnimationFrame(tick);
    };

    wordRafRef.current = requestAnimationFrame(tick);
  }

  function scheduleNextSegmentAfterEnd(finishedIdx: number, gen: number) {
    if (!isPlayingRef.current || gen !== playRequestIdRef.current) return;
    const nextIdx = finishedIdx + 1;

    if (pauseModeRef.current === 'continuous') {
      console.debug(`[Audifox Transition] mode=continuous delay=0ms (${finishedIdx} -> ${nextIdx})`);
      playChunkRef.current(nextIdx, gen);
      return;
    }
    // 1.5s natural pause after reading the chapter title
    if (finishedIdx === 0 && hasTitleChunkRef.current) {
      console.debug(`[Audifox Transition] mode=paused delay=1500ms (title -> ${nextIdx})`);
      pauseTimerRef.current = setTimeout(() => {
        if (isPlayingRef.current && gen === playRequestIdRef.current) {
          playChunkRef.current(nextIdx, gen);
        }
      }, 1500);
    } else {
      // Clear natural breathing pause: ~350ms between sentences, ~700ms at paragraph breaks
      const isParagraphBreak =
        (chunkToParagraphRef.current[finishedIdx] ?? -1) !==
        (chunkToParagraphRef.current[nextIdx] ?? -1);
      const delayMs = isParagraphBreak ? 700 : 350;
      console.debug(
        `[Audifox Transition] mode=paused delay=${delayMs}ms (${isParagraphBreak ? 'paragraph' : 'sentence'}: ${finishedIdx} -> ${nextIdx})`
      );
      pauseTimerRef.current = setTimeout(() => {
        if (isPlayingRef.current && gen === playRequestIdRef.current) {
          playChunkRef.current(nextIdx, gen);
        }
      }, delayMs);
    }
  }

  function speakWithBrowserFallback(chunkText: string, index: number, gen: number): boolean {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
    try {
      const voices = window.speechSynthesis.getVoices();
      const viVoice =
        voices.find((v) => v.lang.toLowerCase() === 'vi-vn') ||
        voices.find((v) => v.lang.toLowerCase().startsWith('vi'));
      if (!viVoice) {
        // Never fall back to an English or non-Vietnamese voice, and never hang
        return false;
      }

      const spokenText = buildSpokenSegment(chunkText);
      window.speechSynthesis.cancel();
      if (speechFallbackTimerRef.current) {
        clearTimeout(speechFallbackTimerRef.current);
        speechFallbackTimerRef.current = null;
      }

      const utterance = new SpeechSynthesisUtterance(spokenText);
      utterance.voice = viVoice;
      utterance.lang = viVoice.lang || 'vi-VN';
      utterance.rate = Math.max(0.5, Math.min(2, speedRef.current));
      utterance.volume = Math.max(0, Math.min(1, volume));

      let finished = false;
      const finishFallback = () => {
        if (finished) return;
        finished = true;
        if (speechFallbackTimerRef.current) {
          clearTimeout(speechFallbackTimerRef.current);
          speechFallbackTimerRef.current = null;
        }
        if (!isPlayingRef.current || gen !== playRequestIdRef.current) return;
        scheduleNextSegmentAfterEnd(index, gen);
      };

      utterance.onend = finishFallback;
      utterance.onerror = (ev) => {
        if (ev.error === 'canceled' || ev.error === 'interrupted') {
          if (speechFallbackTimerRef.current) {
            clearTimeout(speechFallbackTimerRef.current);
            speechFallbackTimerRef.current = null;
          }
          return;
        }
        finishFallback();
      };

      const maxWaitMs = Math.max(4000, Math.min(20000, Math.round((spokenText.length * 140) / Math.max(0.5, speedRef.current))));
      speechFallbackTimerRef.current = setTimeout(() => {
        if (finished) return;
        try {
          window.speechSynthesis.cancel();
        } catch {}
        finishFallback();
      }, maxWaitMs);

      activeAudioGenRef.current = gen;
      activeAudioChunkRef.current = index;
      window.speechSynthesis.speak(utterance);
      prefetchChunks(index + 1);
      return true;
    } catch {
      return false;
    }
  }

  async function playChunk(index: number, gen = playRequestIdRef.current) {
    if (!isPlayingRef.current || gen !== playRequestIdRef.current) return;
    activeAudioGenRef.current = -1;
    activeAudioChunkRef.current = -1;
    stopWordHighlightLoop();
    const c = chunksRef.current;
    if (index >= c.length) {
      // Chapter finished
      if (autoNext && nextChapterRef.current) {
        loadNextChapter();
      } else if (autoNext && nextUrl) {
        // Wasn't pre-fetched yet
        await prefetchNextChapter();
        if (nextChapterRef.current) loadNextChapter();
        else {
          isPlayingRef.current = false;
          setIsPlaying(false);
        }
      } else if (
        bridgeAutoNextRef.current &&
        bridgeSourceWindowRef.current &&
        !bridgeSourceWindowRef.current.closed
      ) {
        requestBridgeNextChapter();
      } else {
        setIsPlaying(false);
        isPlayingRef.current = false;
      }
      return;
    }

    setCurrentChunk(index);
    currentChunkRef.current = index;
    const pIdx = chunkToParagraphRef.current[index] ?? -1;
    activeSegmentIndexRef.current = pIdx;
    activeChunkIndexRef.current =
      pIdx >= 0 ? Math.max(0, index - (paragraphToChunkStartRef.current[pIdx] ?? index)) : 0;
    persistNowRef.current(index);

    // Exact paragraph highlight & smart auto-scroll (paused if user scrolled away)
    setActiveParagraph(pIdx);
    activeParagraphRef.current = pIdx;
    if (autoScrollEnabled && !userScrolledAway && pIdx >= 0 && paragraphRefs.current[pIdx]) {
      programmaticScrollRef.current = true;
      paragraphRefs.current[pIdx]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setTimeout(() => {
        programmaticScrollRef.current = false;
      }, 650);
    }

    // Trigger pre-fetch for next chapter at 85%
    if (index / c.length >= AUTO_NEXT_THRESHOLD && autoNext) {
      prefetchNextChapter();
    }

    let blobUrl: string;
    setFetchError('');
    setIsSynthesizing(true);
    const slowLoadTimer = setTimeout(() => {
      if (gen === playRequestIdRef.current && isPlayingRef.current) {
        setPlaybackStatus('Đang tạo giọng đọc...');
      }
    }, 1800);
    try {
      blobUrl = await fetchAudioBlob(index, c[index]);
      clearTimeout(slowLoadTimer);
      if (!isPlayingRef.current || gen !== playRequestIdRef.current) {
        setIsSynthesizing(false);
        return;
      }
      prefetchChunks(index + 1);

      // 1.5s natural pause before reading the chapter title (skipped in continuous mode)
      if (index === 0 && hasTitleChunkRef.current && pauseModeRef.current === 'paused') {
        await new Promise<void>((resolve) => {
          pauseTimerRef.current = setTimeout(resolve, 1500);
        });
      }
    } catch (err: unknown) {
      clearTimeout(slowLoadTimer);
      if (gen !== playRequestIdRef.current) return;
      setIsSynthesizing(false);
      const isAborted = err instanceof DOMException && err.name === 'AbortError';
      if (!isAborted && isPlayingRef.current) {
        // fetchAudioBlob already retried up to 2 times; try Vietnamese speechSynthesis fallback or advance cleanly
        if (speakWithBrowserFallback(c[index], index, gen)) {
          setAutoplayBlocked(false);
          setFetchError('');
          setPlaybackStatus('');
          return;
        }
        console.warn('[Audifox TTS] Retries exhausted for chunk, advancing cleanly:', index, err);
        setPlaybackStatus('Đoạn này lỗi TTS — đang chuyển tiếp...');
        setFetchError('');
        scheduleNextSegmentAfterEnd(index, gen);
      }
      return;
    }

    if (!isPlayingRef.current || gen !== playRequestIdRef.current) {
      setIsSynthesizing(false);
      return;
    }

    const audio = audioRef.current;
    if (!audio) {
      setIsSynthesizing(false);
      return;
    }

    if (playbackWatchdogRef.current) {
      clearTimeout(playbackWatchdogRef.current);
      playbackWatchdogRef.current = null;
    }
    if (speechFallbackTimerRef.current) {
      clearTimeout(speechFallbackTimerRef.current);
      speechFallbackTimerRef.current = null;
    }
    activeAudioGenRef.current = gen;
    activeAudioChunkRef.current = index;
    audio.pause();
    audio.src = blobUrl;
    audio.playbackRate = speed;
    audio.volume = volume;
    audio.load();

    try {
      await waitForAudioReady(audio, gen);
      if (!isPlayingRef.current || gen !== playRequestIdRef.current) {
        setIsSynthesizing(false);
        return;
      }
      if (!Number.isFinite(audio.duration) || audio.duration <= 0) {
        const badKey = makeTtsCacheKey(buildSpokenSegment(c[index]));
        const badUrl = blobCache.current.get(badKey);
        blobCache.current.delete(badKey);
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
        if (badUrl) URL.revokeObjectURL(badUrl);
        throw new Error('Audio duration is invalid or zero');
      }
      if (Number.isFinite(audio.duration) && audio.duration > 0 && c[index]) {
        chunkDurationsRef.current.set(index, audio.duration);
        let measuredChars = 0;
        let measuredSec = 0;
        chunkDurationsRef.current.forEach((dur, idx) => {
          const txt = c[idx];
          if (txt && dur > 0) {
            measuredChars += txt.length;
            measuredSec += dur;
          }
        });
        if (measuredSec > 0 && measuredChars > 0) {
          const observedCpm = Math.max(350, Math.min(1200, (measuredChars / measuredSec) * 60));
          const blend = Math.min(1, measuredChars / 600);
          setCalibratedCharsPerMin(
            Math.round(DEFAULT_TTS_CHARS_PER_MIN * (1 - blend) + observedCpm * blend)
          );
        }
      }
      await audio.play();
      if (gen !== playRequestIdRef.current) return;
      setIsSynthesizing(false);
      setAutoplayBlocked(false);
      setFetchError('');
      setPlaybackStatus('');

      // Watchdog: if currentTime stays at 0 for > 2.5s while playing, retry or advance cleanly
      playbackWatchdogRef.current = setTimeout(() => {
        if (gen !== playRequestIdRef.current || !isPlayingRef.current) return;
        if (audio.currentTime <= 0.01 && !audio.ended) {
          const attempts = (watchdogAttemptsRef.current.get(index) || 0) + 1;
          watchdogAttemptsRef.current.set(index, attempts);
          console.warn('[Audifox Watchdog] Audio stuck at 0s (attempt ' + attempts + '), recovering chunk:', index);
          const staleKey = makeTtsCacheKey(buildSpokenSegment(c[index]));
          const staleUrl = blobCache.current.get(staleKey);
          blobCache.current.delete(staleKey);
          audio.pause();
          audio.removeAttribute('src');
          audio.load();
          if (staleUrl) URL.revokeObjectURL(staleUrl);

          if (attempts <= 2) {
            setPlaybackStatus('Âm thanh bị treo — đang thử lại đoạn hiện tại...');
            const retryGen = ++playRequestIdRef.current;
            playChunkRef.current(index, retryGen);
          } else {
            watchdogAttemptsRef.current.delete(index);
            if (speakWithBrowserFallback(c[index], index, gen)) {
              setPlaybackStatus('');
              return;
            }
            setPlaybackStatus('Không thể phát đoạn này — đang chuyển tiếp...');
            scheduleNextSegmentAfterEnd(index, gen);
          }
        }
      }, 2500);
    } catch (playErr: unknown) {
      if (gen !== playRequestIdRef.current) return;
      setIsSynthesizing(false);
      const errName = playErr instanceof DOMException ? playErr.name : '';
      const errMsg = playErr instanceof Error ? playErr.message : String(playErr);
      if (errName === 'NotAllowedError' || errMsg.includes('NotAllowedError')) {
        playRequestIdRef.current += 1;
        isPlayingRef.current = false;
        setIsPlaying(false);
        setAutoplayBlocked(true);
        return;
      }
      if (isPlayingRef.current) {
        const attempts = (segmentRetryAttemptsRef.current.get(index) || 0) + 1;
        segmentRetryAttemptsRef.current.set(index, attempts);
        if (attempts <= 2) {
          setPlaybackStatus(`Âm thanh tải chậm — đang thử lại (${attempts}/2)...`);
          pauseTimerRef.current = setTimeout(() => {
            if (isPlayingRef.current && gen === playRequestIdRef.current) {
              playChunkRef.current(index, gen);
            }
          }, 400 * attempts);
          return;
        }
        segmentRetryAttemptsRef.current.delete(index);
        if (speakWithBrowserFallback(c[index], index, gen)) {
          setAutoplayBlocked(false);
          setFetchError('');
          setPlaybackStatus('');
          return;
        }
        setPlaybackStatus('Không thể phát đoạn này — đang chuyển tiếp...');
        scheduleNextSegmentAfterEnd(index, gen);
      }
    }
  }

  playChunkRef.current = playChunk;

  function loadNextChapter() {
    const next = nextChapterRef.current;
    if (!next) return;

    const currentUrl = urlInput.trim();
    if (currentUrl && currentUrl !== next.url) {
      setChapterHistory((prev) => (prev[prev.length - 1] === currentUrl ? prev : [...prev, currentUrl]));
    }
    setUrlInput(next.url);
    setTitle(next.title);
    setNextUrl(next.nextUrl);
    setPrevUrl(next.prevUrl);
    setSourceDomain(next.sourceDomain);

    if (next.locked) {
      stopPlayback();
      setContent('');
      setParagraphs([]);
      setChunks([]);
      chunksRef.current = [];
      setIsLocked(true);
      setLockedReason(next.reason || 'LOGIN_REQUIRED');
      setAutoNext(false);
      return;
    }

    setIsLocked(false);
    setLockedReason(null);
    setContent(next.content);
    setPlaylist((prev) =>
      prev.some((p) => p.url === next.url) ? prev : [...prev, { title: next.title, url: next.url }]
    );
    processContent(next.content, 0, next.title);

    // Start playing after state settles
    setTimeout(() => {
      if (isPlayingRef.current) playChunkRef.current(0);
    }, 200);
  }

  function startPlayback(fromChunk = currentChunkRef.current) {
    const gen = ++playRequestIdRef.current;
    abortInflightTtsRequests();
    setAutoplayBlocked(false);
    setFetchError('');
    isPlayingRef.current = true;
    setIsPlaying(true);
    playChunk(fromChunk, gen);

    // Media Session API
    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({ title, artist: sourceDomain });
      navigator.mediaSession.setActionHandler('play', () => togglePlayPause());
      navigator.mediaSession.setActionHandler('pause', () => togglePlayPause());
      navigator.mediaSession.setActionHandler('nexttrack', () => skipNext());
    }
  }

  function stopPlayback() {
    playRequestIdRef.current += 1;
    activeAudioGenRef.current = -1;
    activeAudioChunkRef.current = -1;
    abortInflightTtsRequests();
    stopWordHighlightLoop();
    isPlayingRef.current = false;
    setIsPlaying(false);
    setIsSynthesizing(false);
    setPlaybackStatus('');
    watchdogAttemptsRef.current.clear();
    segmentRetryAttemptsRef.current.clear();
    if (pauseTimerRef.current) {
      clearTimeout(pauseTimerRef.current);
      pauseTimerRef.current = null;
    }
    if (playbackWatchdogRef.current) {
      clearTimeout(playbackWatchdogRef.current);
      playbackWatchdogRef.current = null;
    }
    if (speechFallbackTimerRef.current) {
      clearTimeout(speechFallbackTimerRef.current);
      speechFallbackTimerRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.removeAttribute('src');
      audioRef.current.load();
    }
    persistNowRef.current(currentChunkRef.current);
  }

  function togglePlayPause() {
    if (isPlayingRef.current) {
      stopPlayback();
    } else {
      setResumeBanner(null);
      setAutoplayBlocked(false);
      startPlayback(currentChunkRef.current);
    }
  }

  function seekToChunk(targetChunk: number, autoPlay = isPlayingRef.current) {
    const gen = ++playRequestIdRef.current;
    activeAudioGenRef.current = -1;
    activeAudioChunkRef.current = -1;
    stopWordHighlightLoop();
    abortInflightTtsRequests();
    const clamped = Math.max(0, Math.min(targetChunk, Math.max(0, chunksRef.current.length - 1)));
    if (pauseTimerRef.current) {
      clearTimeout(pauseTimerRef.current);
      pauseTimerRef.current = null;
    }
    if (playbackWatchdogRef.current) {
      clearTimeout(playbackWatchdogRef.current);
      playbackWatchdogRef.current = null;
    }
    if (speechFallbackTimerRef.current) {
      clearTimeout(speechFallbackTimerRef.current);
      speechFallbackTimerRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.removeAttribute('src');
      audioRef.current.load();
    }

    setResumeBanner(null);
    setAutoplayBlocked(false);
    setCurrentChunk(clamped);
    currentChunkRef.current = clamped;
    const pIdx = chunkToParagraphRef.current[clamped] ?? -1;
    activeSegmentIndexRef.current = pIdx;
    activeChunkIndexRef.current =
      pIdx >= 0 ? Math.max(0, clamped - (paragraphToChunkStartRef.current[pIdx] ?? clamped)) : 0;
    setActiveParagraph(pIdx);
    persistNowRef.current(clamped);

    if (autoPlay) {
      isPlayingRef.current = true;
      setIsPlaying(true);
      playChunkRef.current(clamped, gen);
    }
  }

  function skipNext() {
    const next = currentChunkRef.current + 1;
    if (next < chunksRef.current.length) {
      seekToChunk(next);
    }
  }

  function skipBack() {
    const prev = Math.max(0, currentChunkRef.current - 1);
    seekToChunk(prev);
  }

  function handleParagraphClick(pIdx: number) {
    setUserScrolledAway(false);
    const targetChunk = paragraphToChunkStart[pIdx] ?? 0;
    seekToChunk(targetChunk, true);
  }

  function scrollToActiveParagraph() {
    const pIdx = activeParagraphRef.current;
    setUserScrolledAway(false);
    if (pIdx >= 0 && paragraphRefs.current[pIdx]) {
      programmaticScrollRef.current = true;
      paragraphRefs.current[pIdx]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setTimeout(() => {
        programmaticScrollRef.current = false;
      }, 650);
    }
  }

  // Detect manual user scrolling away from active spoken paragraph
  useEffect(() => {
    function onScroll() {
      if (programmaticScrollRef.current || !isPlayingRef.current) return;
      const pIdx = activeParagraphRef.current;
      const el = pIdx >= 0 ? paragraphRefs.current[pIdx] : null;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const outOfView = rect.top < 80 || rect.bottom > window.innerHeight - 160;
      if (outOfView) setUserScrolledAway(true);
      else setUserScrolledAway(false);
    }
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Global PC Keyboard Shortcuts (ignoring inputs/textareas/selects)
  const shortcutHandlersRef = useRef({
    togglePlayPause,
    skipBack,
    skipNext,
    handlePrevChapter,
    handleNextChapter,
  });
  shortcutHandlersRef.current = {
    togglePlayPause,
    skipBack,
    skipNext,
    handlePrevChapter,
    handleNextChapter,
  };

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (chunksRef.current.length === 0) return;

      if (e.code === 'Space') {
        e.preventDefault();
        shortcutHandlersRef.current.togglePlayPause();
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        if (e.shiftKey) shortcutHandlersRef.current.handlePrevChapter();
        else shortcutHandlersRef.current.skipBack();
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        if (e.shiftKey) shortcutHandlersRef.current.handleNextChapter();
        else shortcutHandlersRef.current.skipNext();
      }
    }

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Audio element events: tie word highlight strictly to real audio playback
  useEffect(() => {
    const audio = new Audio();
    audioRef.current = audio;

    const onPlaying = () => {
      const gen = playRequestIdRef.current;
      if (
        !isPlayingRef.current ||
        activeAudioGenRef.current !== gen ||
        activeAudioChunkRef.current !== currentChunkRef.current
      ) {
        return;
      }
      setPlaybackStatus('');
      startWordHighlightLoop(currentChunkRef.current, gen);
    };

    const onFreezeOrClear = () => {
      stopWordHighlightLoop();
    };

    const onTimeUpdate = () => {
      if (audio.currentTime > 0.05) {
        if (playbackWatchdogRef.current) {
          clearTimeout(playbackWatchdogRef.current);
          playbackWatchdogRef.current = null;
        }
        if (activeAudioChunkRef.current >= 0) {
          watchdogAttemptsRef.current.delete(activeAudioChunkRef.current);
          segmentRetryAttemptsRef.current.delete(activeAudioChunkRef.current);
        }
        setPlaybackStatus('');
      }
    };

    const onAudioError = () => {
      stopWordHighlightLoop();
      if (playbackWatchdogRef.current) {
        clearTimeout(playbackWatchdogRef.current);
        playbackWatchdogRef.current = null;
      }
      const gen = playRequestIdRef.current;
      if (!isPlayingRef.current || activeAudioGenRef.current !== gen || !audio.src) return;
      setIsSynthesizing(false);
    };

    const onEnded = () => {
      stopWordHighlightLoop();
      if (playbackWatchdogRef.current) {
        clearTimeout(playbackWatchdogRef.current);
        playbackWatchdogRef.current = null;
      }
      const gen = playRequestIdRef.current;
      if (
        !isPlayingRef.current ||
        activeAudioGenRef.current !== gen ||
        activeAudioChunkRef.current !== currentChunkRef.current
      ) {
        return;
      }

      const finishedIdx = activeAudioChunkRef.current;
      scheduleNextSegmentAfterEnd(finishedIdx, gen);
    };

    audio.addEventListener('playing', onPlaying);
    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('pause', onFreezeOrClear);
    audio.addEventListener('waiting', onFreezeOrClear);
    audio.addEventListener('error', onAudioError);
    audio.addEventListener('ended', onEnded);

    return () => {
      if (playbackWatchdogRef.current) {
        clearTimeout(playbackWatchdogRef.current);
        playbackWatchdogRef.current = null;
      }
      audio.removeEventListener('playing', onPlaying);
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('pause', onFreezeOrClear);
      audio.removeEventListener('waiting', onFreezeOrClear);
      audio.removeEventListener('error', onAudioError);
      audio.removeEventListener('ended', onEnded);
      audio.pause();
      audio.src = '';
    };
  }, []);

  // Keep document.title synced with active chapter title
  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.title = title ? `${title} | Audifox` : 'Audifox';
  }, [title]);

  // Keep audio volume/speed in sync
  useEffect(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }
    if (audioRef.current) {
      audioRef.current.volume = volume;
      audioRef.current.playbackRate = speed;
    }
  }, [volume, speed]);

  // ========== AUTO-SAVE SESSION & BOOKSHELF (Immediate + beforeunload) ==========
  const persistSession = useCallback(
    (overrideChunk?: number) => {
      if (!content) return;
      const chunkIdx = overrideChunk ?? currentChunkRef.current;
      const total = chunksRef.current.length;
      saveSession({
        url: urlInput,
        title,
        content,
        nextUrl,
        sourceDomain,
        chunkIndex: chunkIdx,
        totalChunks: total,
        voice,
        rate: speed,
        pitch,
        theme,
        fontSize,
        fontFamily,
        autoNext,
        volume,
      }).catch(() => {});

      const { seriesKey, seriesName } = deriveSeriesKey(urlInput, title);
      const entryData = {
        seriesKey,
        seriesName,
        url: urlInput,
        chapterTitle: title || 'Chương đã lưu',
        content,
        nextUrl,
        prevUrl,
        sourceDomain,
        chunkIndex: chunkIdx,
        totalChunks: total,
        voice,
        rate: speed,
        pitch,
      };
      saveToBookshelf(entryData)
        .then(() => listBookshelf().then(setBookshelfItems).catch(() => {}))
        .catch(() => {});

      if (userRef.current) {
        const uid = userRef.current.uid;
        if (cloudSyncTimerRef.current) clearTimeout(cloudSyncTimerRef.current);
        cloudSyncTimerRef.current = setTimeout(() => {
          upsertCloudBookshelfEntry(uid, { ...entryData, updatedAt: Date.now() }).catch(() => {});
        }, 1200);
      }
    },
    [urlInput, title, content, nextUrl, prevUrl, sourceDomain, voice, speed, pitch, theme, fontSize, fontFamily, autoNext, volume]
  );

  persistNowRef.current = persistSession;

  useEffect(() => {
    persistSession(currentChunk);
  }, [currentChunk, persistSession]);

  useEffect(() => {
    const handleFlush = () => persistNowRef.current(currentChunkRef.current);
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') handleFlush();
    };
    window.addEventListener('beforeunload', handleFlush);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('beforeunload', handleFlush);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  // ========== SLEEP TIMER ==========
  function setSleep(opt: SleepTimerOption) {
    if (sleepTimerRef.current) clearTimeout(sleepTimerRef.current);
    setSleepTimer(opt);
    if (opt === 'none') return;
    if (opt === 'chapter') {
      // Will stop at end naturally when no next chapter
      setAutoNext(false);
      return;
    }
    const mins = parseInt(opt);
    sleepTimerRef.current = setTimeout(() => {
      stopPlayback();
      setSleepTimer('none');
    }, mins * 60 * 1000);
  }

  // ========== MP3 EXPORT ==========
  async function exportMp3() {
    const blobs: Blob[] = [];
    const c = chunksRef.current;
    for (let i = 0; i < c.length; i++) {
      const spokenText = buildSpokenSegment(c[i]);
      const url = blobCache.current.get(makeTtsCacheKey(spokenText));
      if (url) {
        const res = await fetch(url);
        blobs.push(await res.blob());
      } else {
        try {
          const blobUrl = await fetchAudioBlob(i, c[i]);
          const res = await fetch(blobUrl);
          blobs.push(await res.blob());
        } catch {}
      }
    }

    const combined = new Blob(blobs, { type: 'audio/mpeg' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(combined);
    a.download = `${title || 'chapter'}.mp3`;
    a.click();
  }

  // ========== COMPUTED ==========
  const progress = chunks.length > 0 ? currentChunk / chunks.length : 0;
  const totalChars = chunks.reduce((s, c) => s + c.length, 0);
  const doneChars = chunks.slice(0, currentChunk).reduce((s, c) => s + c.length, 0);
  const estLeft = (() => {
    if (chunks.length === 0) return 0;
    const effectiveCpm = calibratedCharsPerMin ?? DEFAULT_TTS_CHARS_PER_MIN;
    let measuredRemainingSec = 0;
    let unmeasuredChars = 0;
    for (let i = currentChunk; i < chunks.length; i++) {
      const measuredDur = chunkDurationsRef.current.get(i);
      if (measuredDur && measuredDur > 0) {
        measuredRemainingSec += measuredDur;
      } else {
        unmeasuredChars += chunks[i].length;
      }
    }
    const measuredMinutes = measuredRemainingSec / (60 * Math.max(0.25, speed));
    const unmeasuredMinutes =
      unmeasuredChars > 0 ? unmeasuredChars / (effectiveCpm * Math.max(0.25, speed)) : 0;
    const total = measuredMinutes + unmeasuredMinutes;
    return total > 0 ? Math.max(1, Math.ceil(total)) : estimateMinutes(totalChars - doneChars, speed, effectiveCpm);
  })();

  const detectedUrlDomain = (() => {
    const raw = urlInput.trim();
    if (!raw) return null;
    try {
      const u = new URL(raw);
      if (u.protocol === 'http:' || u.protocol === 'https:') {
        return u.hostname.replace(/^www\./, '');
      }
    } catch {}
    return null;
  })();

  const themeClasses: Record<Theme, string> = {
    dark: 'bg-[#12100E] text-[#F5EFE6]',
    sepia: 'bg-amber-50 text-amber-900',
    light: 'bg-white text-gray-900',
  };

  const panelClasses: Record<Theme, string> = {
    dark: 'bg-[#1B1714]/90 border-[#FFF5E6]/[0.08] backdrop-blur-xl',
    sepia: 'bg-amber-100 border-amber-300',
    light: 'bg-gray-50 border-gray-200',
  };

  const fontFamilyMap: Record<FontFamily, string> = {
    sans: 'font-sans',
    serif: 'font-serif',
    mono: 'font-mono',
  };

  return (
    <div className={`min-h-screen overflow-x-hidden ${themeClasses[theme]} transition-colors duration-300`}>
      {/* Hidden audio element managed by ref */}

      {/* ===== COMPACT SINGLE-ROW RESUME BANNER ===== */}
      {resumeBanner && (
        <div
          className={`sticky top-0 z-50 border-b backdrop-blur-xl px-3 sm:px-6 lg:px-10 py-1.5 text-xs ${
            theme === 'dark'
              ? 'bg-[#1B1714]/90 border-amber-500/20 text-[#F5EFE6]'
              : theme === 'sepia'
                ? 'bg-amber-200 border-amber-400 text-amber-950'
                : 'bg-amber-50 border-amber-200 text-amber-950'
          }`}
        >
          <div className="max-w-[1440px] mx-auto flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1 truncate">
              <span className="opacity-75 mr-1">📖</span>
              <strong className="font-medium">
                {(resumeBanner.session.title || 'Phiên trước').normalize('NFC')}
              </strong>
              <span className="text-[#9CA3AF] ml-1.5">
                · Đoạn {resumeBanner.session.chunkIndex + 1}/{resumeBanner.totalChunks}
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                onClick={handleResumeFromSaved}
                className="px-2.5 py-1 rounded-full bg-gradient-to-r from-amber-500 to-amber-600 hover:opacity-95 text-[#12100E] text-[11px] font-bold inline-flex items-center gap-1 transition-opacity"
              >
                <Play size={10} /> Tiếp tục
              </button>
              <button
                onClick={handleRestartChapter}
                className="hidden sm:inline-flex px-2.5 py-1 rounded-full border border-current/20 text-[11px] font-medium hover:bg-white/10 items-center gap-1"
              >
                <RotateCcw size={10} /> Từ đầu
              </button>
              <button
                onClick={() => setResumeBanner(null)}
                className="opacity-65 hover:opacity-100 p-1"
                title="Đóng"
                aria-label="Đóng thông báo khôi phục"
              >
                <X size={13} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===== TOP BAR ===== */}
      <header
        className={`sticky top-0 z-40 border-b backdrop-blur-xl ${panelClasses[theme]} ${
          theme === 'dark' ? 'shadow-[0_4px_24px_rgba(12,8,34,0.4)]' : ''
        }`}
      >
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 py-3">
          {/* Row 1: Fox Logo + Desktop Menu + Account */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 mb-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  onClick={() => setShowMobileMenu((v) => !v)}
                  className={`sm:hidden p-2 rounded-xl border ${panelClasses[theme]} shrink-0`}
                  aria-label="Menu"
                >
                  {showMobileMenu ? <X size={18} /> : <Menu size={18} />}
                </button>
                <button
                  type="button"
                  onClick={handleBrandHomeReset}
                  className="flex items-center gap-2.5 cursor-pointer hover:opacity-85 active:scale-[0.98] transition-all text-left"
                  title="Về trang chủ"
                >
                  <img
                    src="/logo.png"
                    alt="Audifox"
                    className="w-7 h-7 rounded-lg object-contain shrink-0"
                  />
                  <span className="font-bold text-lg tracking-tight">
                    <span className={theme === 'dark' ? 'text-[#F5EFE6]' : ''}>Audi</span>
                    <span className="text-[#F59E0B]">fox</span>
                  </span>
                </button>
                {title && (
                  <span className={`hidden lg:inline text-xs truncate max-w-[200px] ${theme === 'dark' ? 'text-gray-400' : 'text-gray-500'}`}>
                    — {title}
                  </span>
                )}
              </div>

              {/* Mobile quick actions right side of logo row */}
              <div className="flex sm:hidden items-center gap-1.5">
                <button
                  onClick={() => setShowBookshelf(true)}
                  className={`px-2.5 py-1.5 rounded-xl border ${panelClasses[theme]} text-xs font-medium flex items-center gap-1 min-h-[40px]`}
                  title="Tủ truyện"
                >
                  <BookMarked size={14} className="text-amber-400" />
                  {bookshelfItems.length > 0 && (
                    <span className="px-1.5 rounded-full bg-amber-500 text-[#12100E] font-bold text-[10px]">
                      {bookshelfItems.length}
                    </span>
                  )}
                </button>
                <button
                  onClick={() => setShowCustomize(true)}
                  className={`p-2 rounded-xl border ${panelClasses[theme]}`}
                  title="Tùy chỉnh đọc"
                >
                  <Settings2 size={16} />
                </button>
              </div>
            </div>

            {/* Desktop Menu Items + Utility Cluster + Account */}
            <div className="flex items-center justify-between sm:justify-end gap-3 flex-wrap">
              {/* Primary Actions Group */}
              <div className="hidden sm:flex items-center gap-2">
                <button
                  onClick={() => setShowBookshelf(true)}
                  className={`min-h-[40px] px-3 py-1.5 rounded-xl ${panelClasses[theme]} border text-xs font-medium flex items-center gap-1.5 hover:border-amber-500/50 transition-colors`}
                  title="Tủ truyện"
                >
                  <BookMarked size={14} className="text-amber-400" />
                  <span>Tủ truyện</span>
                  {bookshelfItems.length > 0 && (
                    <span className="px-1.5 rounded-full bg-amber-500 text-[#12100E] font-bold text-[10px] leading-4">
                      {bookshelfItems.length}
                    </span>
                  )}
                </button>
                <button
                  onClick={() => setShowBookmarklet(true)}
                  className={`min-h-[40px] px-3 py-1.5 rounded-xl ${panelClasses[theme]} border text-xs font-medium flex items-center gap-1.5 hover:border-amber-400/60 transition-colors`}
                  title="Nút đọc 1-Click (Bookmarklet)"
                >
                  <Zap size={14} className="text-amber-400" />
                  <span>Nút đọc 1-Click</span>
                </button>
                <button
                  onClick={handlePasteClipboardAndPlay}
                  className={`min-h-[40px] px-3 py-1.5 rounded-xl ${panelClasses[theme]} border text-xs font-medium flex items-center gap-1.5 hover:border-amber-500/50 transition-colors`}
                  title="Dán & Phát ngay"
                >
                  <ClipboardPaste size={14} className="text-amber-400" />
                  <span>Dán & Phát ngay</span>
                </button>
              </div>

              {/* Secondary Utility Icon Cluster */}
              <div className={`hidden sm:flex items-center gap-1 px-1.5 py-1 rounded-xl border ${panelClasses[theme]}`}>
                {chunks.length > 0 && (
                  <button
                    onClick={() => setOledSleepMode(true)}
                    className="p-1.5 rounded-lg hover:bg-white/10 text-amber-400 transition-colors"
                    title="Chế độ ngủ (OLED)"
                  >
                    <Moon size={15} />
                  </button>
                )}
                <button
                  onClick={() => setTheme(t => t === 'dark' ? 'sepia' : t === 'sepia' ? 'light' : 'dark')}
                  className="p-1.5 rounded-lg hover:bg-white/10 transition-colors"
                  title="Đổi theme"
                >
                  {theme === 'dark' ? <Sun size={15} /> : theme === 'sepia' ? <BookOpen size={15} /> : <Moon size={15} />}
                </button>
                <button
                  onClick={() => setShowCustomize(true)}
                  className={`p-1.5 rounded-lg hover:bg-white/10 transition-colors ${showCustomize ? 'text-amber-400' : ''}`}
                  title="Tùy chỉnh đọc"
                >
                  <Settings2 size={15} />
                </button>
                <button
                  onClick={() => setShowFeedback(true)}
                  className="p-1.5 rounded-lg hover:bg-white/10 text-[#A69B8D] hover:text-[#F5EFE6] transition-colors"
                  title="Báo cáo / Góp ý"
                  aria-label="Báo cáo / Góp ý"
                >
                  <MessageSquareWarning size={15} />
                </button>
                {playlist.length > 0 && (
                  <button
                    onClick={() => setShowPlaylist(!showPlaylist)}
                    className="p-1.5 rounded-lg hover:bg-white/10 transition-colors"
                    title="Danh sách chương"
                  >
                    <List size={15} />
                  </button>
                )}
              </div>

              {/* Account Section (Refined Avatar + Sync Badge / Pill Login) */}
              {user ? (
                <div className={`w-full sm:w-auto min-h-[40px] flex items-center justify-between sm:justify-start gap-2 px-3 py-1.5 rounded-full border text-xs ${panelClasses[theme]}`}>
                  <div className="flex items-center gap-2 min-w-0">
                    {user.photoURL ? (
                      <img src={user.photoURL} alt="" className="w-5 h-5 rounded-full shrink-0 object-cover" />
                    ) : (
                      <span className="w-5 h-5 rounded-full bg-gradient-to-br from-amber-500 to-amber-600 text-[#12100E] text-[10px] font-bold flex items-center justify-center shrink-0">
                        {(user.displayName || user.email || 'U')[0].toUpperCase()}
                      </span>
                    )}
                    <span className="truncate max-w-[180px] sm:max-w-[170px] text-[#F5EFE6] font-medium tracking-tight">
                      {user.displayName || user.email}
                    </span>
                  </div>
                  <button
                    onClick={() => signOutUser()}
                    className="px-2 py-1 rounded-full hover:bg-red-500/15 text-[#9CA3AF] hover:text-red-400 text-[11px] font-medium inline-flex items-center gap-1 shrink-0"
                    title="Đăng xuất"
                  >
                    <LogOut size={11} />
                    <span>Đăng xuất</span>
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => setShowAuthModal(true)}
                  className="w-full sm:w-auto min-h-[40px] px-4 py-1.5 rounded-full bg-gradient-to-r from-amber-500 to-amber-600 hover:opacity-95 text-[#12100E] text-xs font-bold flex items-center justify-center gap-1.5 transition-opacity shadow-md shrink-0"
                  title="Đăng nhập"
                >
                  <LogIn size={13} />
                  <span>Đăng nhập</span>
                </button>
              )}
            </div>
          </div>

          {/* Mobile Hamburger Drawer */}
          {showMobileMenu && (
            <div className={`sm:hidden mb-3 p-2.5 rounded-2xl border grid grid-cols-2 gap-2 ${panelClasses[theme]}`}>
              <button
                onClick={() => { setShowMobileMenu(false); setShowBookmarklet(true); }}
                className="px-3 py-2 rounded-xl border border-current/15 text-xs font-medium flex items-center gap-1.5"
              >
                <Zap size={14} className="text-amber-400 shrink-0" /> Nút đọc 1-Click
              </button>
              <button
                onClick={() => { setShowMobileMenu(false); handlePasteClipboardAndPlay(); }}
                className="px-3 py-2 rounded-xl border border-current/15 text-xs font-medium flex items-center gap-1.5"
              >
                <ClipboardPaste size={14} className="text-amber-400 shrink-0" /> Dán & Phát ngay
              </button>
              <button
                onClick={() => { setShowMobileMenu(false); setShowPronunciation(true); }}
                className="px-3 py-2 rounded-xl border border-current/15 text-xs font-medium flex items-center gap-1.5"
              >
                🗣 Từ điển phát âm
              </button>
              <button
                onClick={() => setTheme(t => t === 'dark' ? 'sepia' : t === 'sepia' ? 'light' : 'dark')}
                className="px-3 py-2 rounded-xl border border-current/15 text-xs font-medium flex items-center gap-1.5"
              >
                {theme === 'dark' ? <Moon size={14} /> : theme === 'sepia' ? <BookOpen size={14} /> : <Sun size={14} />}
                Theme: {theme === 'dark' ? 'Tối' : theme === 'sepia' ? 'Sepia' : 'Sáng'}
              </button>
              <button
                onClick={() => { setShowMobileMenu(false); setShowFeedback(true); }}
                className="col-span-2 px-3 py-2 rounded-xl border border-current/15 text-xs font-medium flex items-center justify-center gap-1.5"
              >
                <MessageSquareWarning size={14} className="text-amber-400 shrink-0" /> Báo cáo / Góp ý
              </button>
              {chunks.length > 0 && (
                <button
                  onClick={() => { setShowMobileMenu(false); setOledSleepMode(true); }}
                  className="col-span-2 px-3 py-2 rounded-xl border border-amber-500/40 bg-amber-500/10 text-xs font-medium flex items-center justify-center gap-1.5"
                >
                  <Moon size={14} className="text-amber-400" /> Chế độ ngủ (OLED)
                </button>
              )}
            </div>
          )}

          {/* Input Mode Tabs */}
          <div className="flex gap-1.5 mb-3">
            <button onClick={() => setInputMode('url')}
              className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs sm:text-sm font-semibold transition-colors ${inputMode === 'url' ? 'bg-amber-500 text-[#12100E] shadow-sm' : (theme === 'dark' ? 'text-[#A69B8D] hover:text-[#F5EFE6] hover:bg-white/[0.05]' : 'text-gray-600 hover:text-gray-900')}`}>
              <Link2 size={14} className="inline mr-1.5" />URL
            </button>
            <button onClick={() => setInputMode('text')}
              className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs sm:text-sm font-semibold transition-colors ${inputMode === 'text' ? 'bg-amber-500 text-[#12100E] shadow-sm' : (theme === 'dark' ? 'text-[#A69B8D] hover:text-[#F5EFE6] hover:bg-white/[0.05]' : 'text-gray-600 hover:text-gray-900')}`}>
              <Upload size={14} className="inline mr-1.5" />Văn bản
            </button>
          </div>

          {/* URL Input (Prominent 48px Bar + Detected Domain Badge) */}
          {inputMode === 'url' && (
            <div className="space-y-1.5">
              <div className="flex flex-wrap sm:flex-nowrap gap-2">
                <input
                  ref={urlInputRef}
                  type="url"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleFetchAndPlay()}
                  placeholder="Dán URL chương truyện... (vd: https://tieuthuyetmang.com/truyen/...)"
                  className={`min-w-0 flex-1 basis-full sm:basis-auto h-12 px-4 rounded-xl border text-sm focus:outline-none focus:ring-2 focus:ring-amber-500/40 focus:border-amber-500 transition-all ${
                    theme === 'dark'
                      ? 'bg-[#25201B] border-[#FFF5E6]/[0.08] text-[#F5EFE6] placeholder-[#A69B8D]/65'
                      : theme === 'sepia'
                        ? 'bg-amber-50 border-amber-300 text-amber-900 placeholder-amber-500'
                        : 'bg-white border-gray-300 text-gray-900 placeholder-gray-500'
                  }`}
                />
                <button
                  onClick={handleFetchAndPlay}
                  disabled={isFetching || !urlInput.trim()}
                  className="h-12 px-5 bg-gradient-to-r from-amber-500 to-amber-600 hover:opacity-95 disabled:opacity-45 text-[#12100E] rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition-opacity shadow-md shadow-amber-950/30 shrink-0"
                >
                  {isFetching ? <Loader2 size={16} className="animate-spin" /> : <Play size={16} />}
                  {isFetching ? 'Đang tải...' : 'Phát'}
                </button>
                {(prevUrl || chapterHistory.length > 0) && (
                  <button
                    onClick={handlePrevChapter}
                    disabled={isFetching}
                    className={`h-12 px-3.5 rounded-xl text-sm font-medium border ${panelClasses[theme]} disabled:opacity-50 flex items-center gap-1 transition-colors shrink-0`}
                    title="Chương trước"
                  >
                    <SkipBack size={16} />
                    Trước
                  </button>
                )}
                {nextUrl && (
                  <button
                    onClick={handleNextChapter}
                    disabled={isFetching}
                    className={`h-12 px-3.5 rounded-xl text-sm font-medium border ${panelClasses[theme]} disabled:opacity-50 flex items-center gap-1 transition-colors shrink-0`}
                    title="Chương tiếp theo"
                  >
                    <SkipForward size={16} />
                    Tiếp
                  </button>
                )}
              </div>

              {detectedUrlDomain && (
                <div className="flex items-center gap-2 text-xs">
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-[#34D399] font-medium">
                    <Check size={12} /> URL hợp lệ
                  </span>
                  <span className="text-[#9CA3AF] truncate">
                    Nguồn: <strong className="text-[#F3F4F6] font-medium">{detectedUrlDomain}</strong>
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Text/File Input */}
          {inputMode === 'text' && (
            <div className="space-y-2.5">
              <textarea
                value={pastedText}
                onChange={(e) => setPastedText(e.target.value)}
                placeholder="Dán văn bản truyện vào đây..."
                rows={4}
                className={`w-full px-4 py-3 rounded-xl border text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-amber-500/40 focus:border-amber-500 resize-y transition-all ${theme === 'dark' ? 'bg-[#25201B] border-[#FFF5E6]/[0.08] text-[#F5EFE6] placeholder-[#A69B8D]/65' : theme === 'sepia' ? 'bg-amber-50 border-amber-300 text-amber-900 placeholder-amber-400' : 'bg-white border-gray-300 text-gray-900 placeholder-gray-400'}`}
              />
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={handlePasteText}
                  disabled={!pastedText.trim()}
                  className="min-h-[44px] px-5 py-2 bg-gradient-to-r from-amber-500 to-amber-600 hover:opacity-95 disabled:opacity-45 text-[#12100E] rounded-xl text-sm font-bold flex items-center gap-2 transition-opacity shadow-md shadow-amber-950/30"
                >
                  <Play size={15} /> Phát văn bản
                </button>
                <label className={`min-h-[44px] px-4 py-2 rounded-xl border ${panelClasses[theme]} text-sm font-medium cursor-pointer flex items-center gap-1.5 hover:border-amber-500/50 transition-colors`}>
                  <Upload size={15} /> Tải file (.txt/.epub)
                  <input type="file" accept=".txt,.epub" onChange={handleFileUpload} className="hidden" />
                </label>
              </div>
            </div>
          )}

          {/* Error */}
          {fetchError && (
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-red-500/10 border border-red-500/30 px-3 py-2 text-red-300 text-xs sm:text-sm">
              <div className="flex items-center gap-2 min-w-0">
                <AlertCircle size={14} className="shrink-0 text-red-400" />
                <span className="break-words">{fetchError}</span>
              </div>
              {chunks.length > 0 && (
                <button
                  type="button"
                  onClick={() => startPlayback(currentChunkRef.current)}
                  className="px-3 py-1 rounded-full bg-amber-500 hover:bg-amber-400 text-[#12100E] text-xs font-bold shrink-0 inline-flex items-center gap-1 transition-colors"
                >
                  <RotateCcw size={12} /> Thử lại
                </button>
              )}
            </div>
          )}

          {/* Mobile Bookmarklet Clipboard Tap Prompt */}
          {clipboardImportReady && (
            <div className="mt-2 flex items-center justify-between gap-2 rounded-xl bg-amber-500/15 border border-amber-500/40 px-3 py-2 text-xs sm:text-sm">
              <span>Đã nhận chương từ Bookmarklet — chạm để đọc ngay:</span>
              <button
                onClick={handlePasteClipboardAndPlay}
                className="px-3 py-1 rounded-full bg-amber-500 hover:bg-amber-400 text-[#12100E] font-bold shrink-0 flex items-center gap-1"
              >
                <ClipboardPaste size={13} /> Dán & Phát ngay
              </button>
            </div>
          )}

          {/* Autoplay Blocked One-Tap Banner */}
          {autoplayBlocked && chunks.length > 0 && (
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-500/15 border border-amber-500/40 px-3 py-2 text-xs sm:text-sm">
              <span>Trình duyệt chặn tự động phát khi chuyển tab.</span>
              <button
                onClick={() => startPlayback(currentChunkRef.current)}
                className="px-3.5 py-1.5 rounded-full bg-amber-500 hover:bg-amber-400 text-[#12100E] font-bold shrink-0 flex items-center gap-1.5 shadow"
              >
                <Volume2 size={14} /> Nhấn để bắt đầu nghe chương mới
              </button>
            </div>
          )}
        </div>
      </header>

      {/* ===== TÙY CHỈNH ĐỌC MODAL (SINGLE UNIFIED POPUP, NO EXTRA STRIP) ===== */}
      {showCustomize && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm p-0 sm:p-4"
          onClick={() => setShowCustomize(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full sm:max-w-md max-h-[88vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border p-4 sm:p-6 shadow-2xl space-y-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:pb-6 ${
              theme === 'dark'
                ? 'bg-[#1B1714] border-[#FFF5E6]/[0.08] text-[#F5EFE6]'
                : theme === 'sepia'
                  ? 'bg-amber-50 border-amber-300 text-amber-950'
                  : 'bg-white border-gray-200 text-gray-900'
            }`}
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b border-current/10 pb-3">
              <div className="flex items-center gap-2">
                <Settings2 size={18} className="text-amber-400" />
                <h3 className="font-bold text-base sm:text-lg tracking-tight">Tùy chỉnh đọc</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowCustomize(false)}
                className="p-2 rounded-full hover:bg-white/10 opacity-75 hover:opacity-100 min-h-[36px] min-w-[36px] flex items-center justify-center"
                aria-label="Đóng tùy chỉnh đọc"
              >
                <X size={18} />
              </button>
            </div>

            {/* Cỡ chữ */}
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-semibold opacity-75">Cỡ chữ</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleFontSizeChange(fontSize - 1)}
                  className="min-h-[36px] min-w-[36px] px-2.5 rounded-lg border border-current/15 text-sm font-semibold hover:border-amber-500/60 transition-colors"
                  aria-label="Giảm cỡ chữ"
                >
                  −
                </button>
                <span className="tabular-nums w-12 text-center text-sm font-semibold">
                  {fontSize}px
                </span>
                <button
                  type="button"
                  onClick={() => handleFontSizeChange(fontSize + 1)}
                  className="min-h-[36px] min-w-[36px] px-2.5 rounded-lg border border-current/15 text-sm font-semibold hover:border-amber-500/60 transition-colors"
                  aria-label="Tăng cỡ chữ"
                >
                  +
                </button>
              </div>
            </div>

            {/* Font chữ */}
            <div className="space-y-1.5">
              <div className="text-xs font-semibold opacity-75">Font chữ</div>
              <div className="grid grid-cols-3 gap-2">
                {(['sans', 'serif', 'mono'] as FontFamily[]).map(f => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => handleFontFamilyChange(f)}
                    className={`min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-semibold transition-colors ${
                      fontFamily === f
                        ? 'bg-amber-500 text-[#12100E] border-amber-500'
                        : 'border-current/15 hover:border-amber-500/50'
                    }`}
                  >
                    {f === 'sans' ? 'Sans' : f === 'serif' ? 'Serif' : 'Mono'}
                  </button>
                ))}
              </div>
            </div>

            {/* Quy tắc đọc số */}
            <div className="space-y-1.5">
              <div className="text-xs font-semibold opacity-75">Quy tắc đọc số</div>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'digits', label: 'Từng số' },
                    { id: 'vi_scale', label: 'Triệu - Tỷ' },
                    { id: 'cn_scale', label: 'Vạn - Ức' },
                  ] as { id: NumberPronunciationMode; label: string }[]
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleNumberModeChange(opt.id)}
                    className={`min-h-[38px] px-2.5 py-1.5 rounded-xl border text-xs font-semibold transition-colors ${
                      numberMode === opt.id
                        ? 'bg-amber-500 text-[#12100E] border-amber-500'
                        : 'border-current/15 hover:border-amber-500/50'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <p className="text-[11px] opacity-65">
                {numberMode === 'digits'
                  ? 'Ví dụ: 150.000 → đọc mặc định từng số'
                  : `Ví dụ: 150.000 → ${formatNumbersForTTS('150.000', numberMode)}`}
              </p>
            </div>

            {/* Ngắt nghỉ */}
            <div className="space-y-1.5">
              <div className="text-xs font-semibold opacity-75">Ngắt nghỉ</div>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { id: 'paused', label: 'Có ngắt quãng' },
                    { id: 'continuous', label: 'Không ngắt quãng' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handlePauseModeChange(opt.id)}
                    className={`min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-semibold transition-colors ${
                      pauseMode === opt.id
                        ? 'bg-amber-500 text-[#12100E] border-amber-500'
                        : 'border-current/15 hover:border-amber-500/50'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Toggles: Cuộn tự động & Bật danh sách đen */}
            <div className="space-y-2 pt-1 border-t border-current/10">
              <label className="flex items-center justify-between gap-3 py-1 cursor-pointer select-none">
                <span className="text-xs font-medium">Cuộn tự động</span>
                <input
                  type="checkbox"
                  checked={autoScrollEnabled}
                  onChange={(e) => handleAutoScrollChange(e.target.checked)}
                  className="w-4 h-4 accent-amber-500"
                />
              </label>
              <label className="flex items-center justify-between gap-3 py-1 cursor-pointer select-none">
                <span className="text-xs font-medium">Bật danh sách đen</span>
                <input
                  type="checkbox"
                  checked={blacklistEnabled}
                  onChange={(e) => handleBlacklistEnabledChange(e.target.checked)}
                  className="w-4 h-4 accent-amber-500"
                />
              </label>
            </div>

            {/* Secondary Modals: Danh sách đen, Từ điển phát âm, Báo cáo / Góp ý */}
            <div className="flex flex-wrap gap-2 pt-1 border-t border-current/10">
              <button
                type="button"
                onClick={() => { setShowCustomize(false); setShowBlacklist(true); }}
                className={`min-h-[40px] px-3 py-1.5 rounded-xl border ${panelClasses[theme]} text-xs font-medium hover:border-amber-500/60`}
              >
                🚫 Danh sách đen
              </button>
              <button
                type="button"
                onClick={() => { setShowCustomize(false); setShowPronunciation(true); }}
                className={`min-h-[40px] px-3 py-1.5 rounded-xl border ${panelClasses[theme]} text-xs font-medium flex items-center gap-1.5 hover:border-amber-500/60`}
              >
                <span>🗣 Từ điển phát âm</span>
                {pronunciationRules.length > 0 && (
                  <span className="px-1.5 rounded-full bg-amber-500 text-[#12100E] font-bold text-[10px]">
                    {pronunciationRules.length}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => { setShowCustomize(false); setShowFeedback(true); }}
                className={`min-h-[40px] px-3 py-1.5 rounded-xl border ${panelClasses[theme]} text-xs font-medium flex items-center gap-1.5 hover:border-amber-500/60`}
              >
                <MessageSquareWarning size={14} className="text-amber-400" /> Báo cáo / Góp ý
              </button>
            </div>

            {/* Footer: Mặc định & Đóng */}
            <div className="flex items-center justify-between gap-2 pt-2 border-t border-current/10">
              <button
                type="button"
                onClick={handleResetCustomizeDefaults}
                className="min-h-[40px] px-3.5 py-2 rounded-xl border border-current/15 text-xs font-medium flex items-center gap-1.5 hover:border-amber-500/60 hover:text-amber-400 transition-colors"
              >
                <RotateCcw size={13} /> Mặc định
              </button>
              <button
                type="button"
                onClick={() => setShowCustomize(false)}
                className="min-h-[40px] px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-[#12100E] text-xs font-bold transition-colors"
              >
                Xong
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===== BLACKLIST MODAL ===== */}
      {showBlacklist && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-3 sm:p-4">
          <div className={`w-full max-w-md max-h-[85vh] overflow-y-auto rounded-3xl p-4 sm:p-6 shadow-2xl border ${theme === 'dark' ? 'bg-[#1B1714] border-[#FFF5E6]/[0.08] text-[#F5EFE6]' : theme === 'sepia' ? 'bg-amber-50 border-amber-300 text-amber-900' : 'bg-white border-gray-200 text-gray-900'}`}>
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-bold">Danh sách đen (watermarks, từ cần lọc)</h3>
              <button onClick={() => setShowBlacklist(false)}><X size={18} /></button>
            </div>
            <p className="text-sm opacity-60 mb-2">Mỗi dòng một từ/regex. Hỗ trợ regex (vd: truyenfull\.vn)</p>
            <textarea
              value={blacklistText}
              onChange={e => setBlacklistText(e.target.value)}
              placeholder={'truyenfull.vn\nwattpad.com\ntangthuvien'}
              rows={8}
              className={`w-full px-3 py-2 rounded-xl border text-sm font-mono focus:outline-none focus:ring-2 focus:ring-amber-500 ${theme === 'dark' ? 'bg-[#25201B] border-[#FFF5E6]/[0.08] text-[#F5EFE6]' : 'bg-white border-gray-300'}`}
            />
            <div className="flex justify-end gap-2 mt-3">
              <button onClick={() => setShowBlacklist(false)}
                className="px-4 py-2 rounded-xl border border-current/15 text-sm">Đóng</button>
              <button onClick={() => { setShowBlacklist(false); if (content) processContent(content); }}
                className="px-4 py-2 bg-amber-500 hover:bg-amber-400 text-[#12100E] font-bold rounded-xl text-sm flex items-center gap-1">
                <Check size={14} /> Áp dụng
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===== MAIN CONTENT (3-ZONE ACTIVE READER / EMPTY STATE) ===== */}
      <main className={`max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 pt-5 sm:pt-7 ${chunks.length > 0 ? 'pb-56 sm:pb-44' : 'pb-16'}`}>
        {paragraphs.length > 0 || isLocked ? (
          <div className="flex flex-col lg:flex-row gap-6 lg:gap-8 items-start">
            {/* Zone 1: Collapsible Desktop Sidebar / Mobile Slide-Over Drawer */}
            <ReaderSidebar
              theme={theme}
              desktopOpen={desktopSidebarOpen}
              onToggleDesktop={() => setDesktopSidebarOpen(false)}
              mobileOpen={mobileSidebarOpen}
              onCloseMobile={() => setMobileSidebarOpen(false)}
              subChapters={subChapters}
              activeParagraph={activeParagraph}
              onJumpToChunk={(cIdx) => {
                setUserScrolledAway(false);
                seekToChunk(cIdx, true);
              }}
              bookshelfItems={bookshelfItems}
              onResumeBookshelf={handleResumeBookshelf}
              onDeleteBookshelf={handleDeleteBookshelf}
              isLoggedIn={Boolean(user)}
              onOpenAuth={() => setShowAuthModal(true)}
              playlist={playlist}
              currentUrl={urlInput}
              onSelectHistoryUrl={(u) => loadChapterByUrl(u, true, true)}
            />

            {/* Zone 2: Centered Reading Column (max-w-3xl) */}
            <div className="min-w-0 flex-1 w-full max-w-3xl mx-auto">
              {/* Reading Toolbar + Chapter Title */}
              <div className="mb-6 pb-4 border-b border-current/10 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  {/* Mobile Drawer Trigger */}
                  <button
                    onClick={() => setMobileSidebarOpen(true)}
                    className={`lg:hidden min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 ${panelClasses[theme]}`}
                  >
                    <PanelLeft size={15} className="text-amber-400" /> Mục lục / Tủ truyện
                  </button>
                  {/* Desktop Expand Sidebar Trigger (when collapsed) */}
                  {!desktopSidebarOpen && (
                    <button
                      onClick={() => setDesktopSidebarOpen(true)}
                      className={`hidden lg:inline-flex min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-medium items-center gap-1.5 ${panelClasses[theme]}`}
                    >
                      <PanelLeft size={15} className="text-amber-400" /> Mở thanh bên
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0 text-xs ml-auto">
                  <button
                    type="button"
                    onClick={() => handleFontSizeChange(fontSize - 1)}
                    className={`min-h-[40px] sm:min-h-[36px] px-2.5 py-1 rounded-xl border ${panelClasses[theme]} hover:border-amber-500/50 transition-colors`}
                    title="Giảm cỡ chữ"
                  >
                    A−
                  </button>
                  <button
                    type="button"
                    onClick={() => handleFontSizeChange(fontSize + 1)}
                    className={`min-h-[40px] sm:min-h-[36px] px-2.5 py-1 rounded-xl border ${panelClasses[theme]} hover:border-amber-500/50 transition-colors`}
                    title="Tăng cỡ chữ"
                  >
                    A+
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowCustomize(true)}
                    className={`min-h-[40px] sm:min-h-[36px] px-3 py-1 rounded-xl border font-semibold inline-flex items-center gap-1.5 transition-colors ${
                      showCustomize
                        ? 'bg-amber-500 text-[#12100E] border-amber-500'
                        : `${panelClasses[theme]} hover:border-amber-500/60`
                    }`}
                    title="Tùy chỉnh đọc"
                  >
                    <Settings2 size={14} className={showCustomize ? 'text-[#12100E]' : 'text-amber-400'} />
                    <span>Tùy chỉnh</span>
                    {pronunciationRules.length > 0 && (
                      <span className="px-1.5 rounded-full bg-amber-500/25 text-amber-300 text-[10px] leading-4">
                        {pronunciationRules.length}
                      </span>
                    )}
                  </button>
                </div>
              </div>

              {title && (
                <h1
                  onClick={() => seekToChunk(0, true)}
                  className={`mb-6 break-words font-bold leading-snug cursor-pointer rounded-lg transition-colors ${fontFamilyMap[fontFamily]} ${
                    activeParagraph === -1 && currentChunk === 0 && isPlaying
                      ? 'text-amber-400'
                      : ''
                  }`}
                  style={{ fontSize: `${fontSize + 6}px` }}
                  title="Nhấn để đọc từ tiêu đề"
                >
                  {title.normalize('NFC')}
                </h1>
              )}

              {/* Locked / Login Required State */}
              {isLocked ? (
                <div className={`rounded-2xl border p-8 text-center space-y-4 ${panelClasses[theme]}`}>
                  <div className="mx-auto w-12 h-12 rounded-full bg-amber-500/15 text-amber-500 flex items-center justify-center">
                    <Lock size={24} />
                  </div>
                  <div className="space-y-1.5">
                    <h2 className="text-lg font-bold">Chương này đang bị khóa</h2>
                    <p className="text-sm opacity-75 max-w-md mx-auto">
                      {lockedReason === 'LOGIN_REQUIRED'
                        ? `Trang ${sourceDomain || 'nguồn'} yêu cầu đăng nhập tài khoản để đọc chương này. Tự động chuyển chương đã được tạm dừng.`
                        : 'Không thể trích xuất nội dung chương này.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                    {urlInput && (
                      <a
                        href={urlInput}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-4 py-2 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-white text-sm font-medium inline-flex items-center gap-1.5 transition-colors"
                      >
                        <ExternalLink size={15} /> Mở trang gốc để đăng nhập
                      </a>
                    )}
                    <button
                      onClick={() => setShowBookmarklet(true)}
                      className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-600 text-black text-sm font-semibold inline-flex items-center gap-1.5 transition-colors"
                    >
                      <Zap size={15} /> Nút đọc 1-Click (Bookmarklet)
                    </button>
                    <button
                      onClick={handlePasteClipboardAndPlay}
                      className={`px-4 py-2 rounded-lg border text-sm font-medium ${panelClasses[theme]} inline-flex items-center gap-1.5`}
                    >
                      <ClipboardPaste size={15} /> Dán & Phát ngay
                    </button>
                    {urlInput && (
                      <button
                        onClick={() => loadChapterByUrl(urlInput, false, false)}
                        className={`px-3 py-2 rounded-lg border text-sm font-medium ${panelClasses[theme]} inline-flex items-center gap-1`}
                      >
                        <RotateCcw size={14} /> Thử lại
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <article
                  ref={contentRef}
                  className={`space-y-5 leading-[1.85] ${fontFamilyMap[fontFamily]}`}
                  style={{ fontSize: `${fontSize}px` }}
                >
                  {paragraphs.map((para, idx) => {
                    const isActive = idx === activeParagraph;
                    const normPara = para.normalize('NFC');
                    const wordRange =
                      isActive && activeWordRange && activeWordRange.paragraphIndex === idx
                        ? activeWordRange
                        : null;
                    return (
                      <p
                        key={idx}
                        ref={(el) => { paragraphRefs.current[idx] = el; }}
                        onClick={() => handleParagraphClick(idx)}
                        className={`group relative cursor-pointer break-words rounded-xl px-3.5 py-2.5 border-l-2 transition-all duration-200 ${
                          isActive
                            ? theme === 'dark'
                              ? 'border-amber-500 bg-amber-500/15 text-[#F5EFE6]'
                              : theme === 'sepia'
                                ? 'border-amber-700 bg-amber-900/10 text-amber-950'
                                : 'border-amber-600 bg-amber-50 text-gray-950'
                            : 'border-transparent hover:border-amber-500/40 hover:bg-[#FFF5E6]/[0.04]'
                        }`}
                      >
                        {wordRange ? (
                          <>
                            {normPara.slice(0, wordRange.start)}
                            <span className="bg-amber-500/30 text-[#F5EFE6] rounded px-0.5 transition-colors duration-75">
                              {normPara.slice(wordRange.start, wordRange.end)}
                            </span>
                            {normPara.slice(wordRange.end)}
                          </>
                        ) : (
                          normPara
                        )}
                        <span className="ml-2 inline-block text-[11px] font-sans font-medium opacity-0 group-hover:opacity-75 text-amber-400 transition-opacity select-none">
                          ▶ Đọc từ đoạn này
                        </span>
                      </p>
                    );
                  })}
                </article>
              )}
            </div>
          </div>
        ) : (
          <div className={`relative overflow-hidden max-w-[1280px] mx-auto my-5 sm:my-10 rounded-3xl border p-6 sm:p-10 lg:p-12 ${panelClasses[theme]} shadow-2xl`}>
            {theme === 'dark' && (
              <div
                className="pointer-events-none absolute -top-24 -left-24 w-72 h-72 rounded-full bg-amber-500/12 blur-3xl"
                aria-hidden="true"
              />
            )}
            <div className="relative grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
              {/* Left Column: Emblem, Waveform, Headline, Description & Primary CTAs */}
              <div className="lg:col-span-7 text-center lg:text-left space-y-6">
                <div className="flex flex-col lg:flex-row items-center gap-4">
                  <div className="w-16 h-16 rounded-2xl bg-amber-500/15 border border-amber-500/25 flex items-center justify-center text-amber-400 shrink-0">
                    <BookOpen size={30} />
                  </div>
                  <div className="flex items-end justify-center gap-1.5 h-6" aria-hidden="true">
                    <span className="audifox-wave-bar w-1.5 h-2.5 rounded-full bg-amber-500/55" style={{ animationDelay: '0ms' }} />
                    <span className="audifox-wave-bar w-1.5 h-4 rounded-full bg-amber-500/75" style={{ animationDelay: '180ms' }} />
                    <span className="audifox-wave-bar w-1.5 h-6 rounded-full bg-gradient-to-t from-amber-600 to-amber-300" style={{ animationDelay: '360ms' }} />
                    <span className="audifox-wave-bar w-1.5 h-3.5 rounded-full bg-amber-500/80" style={{ animationDelay: '540ms' }} />
                    <span className="audifox-wave-bar w-1.5 h-5 rounded-full bg-amber-400/90" style={{ animationDelay: '720ms' }} />
                    <span className="audifox-wave-bar w-1.5 h-3 rounded-full bg-amber-500/60" style={{ animationDelay: '900ms' }} />
                  </div>
                </div>

                <div className="space-y-3">
                  <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">
                    Bắt đầu hành trình nghe truyện
                  </h2>
                  <p className="text-sm sm:text-[15px] text-[#A69B8D] leading-[1.7] max-w-lg mx-auto lg:mx-0">
                    Dán liên kết chương truyện để tự động trích xuất nội dung, dùng nút Bookmarklet 1-Click cho trang cần đăng nhập, hoặc dán trực tiếp văn bản / tải file <code className="px-1.5 py-0.5 rounded bg-black/25 text-xs">.txt</code> / <code className="px-1.5 py-0.5 rounded bg-black/25 text-xs">.epub</code>.
                  </p>
                </div>

                <div className="flex flex-col sm:flex-row items-center lg:items-start justify-center lg:justify-start gap-3 pt-1">
                  <button
                    onClick={() => {
                      setInputMode('url');
                      setTimeout(() => urlInputRef.current?.focus(), 50);
                    }}
                    className="w-full sm:w-auto min-h-[44px] px-6 py-2.5 rounded-full bg-gradient-to-r from-amber-500 to-amber-600 hover:opacity-95 text-[#12100E] text-sm font-bold inline-flex items-center justify-center gap-2 transition-opacity shadow-md shadow-amber-950/30"
                  >
                    <Link2 size={16} /> Dán URL truyện
                  </button>
                  <button
                    onClick={() => setInputMode('text')}
                    className={`w-full sm:w-auto min-h-[44px] px-6 py-2.5 rounded-full border text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors hover:border-amber-500/50 ${panelClasses[theme]}`}
                  >
                    <Upload size={16} /> Nhập văn bản
                  </button>
                </div>
              </div>

              {/* Right Column: Supported Sources & Quick Guide with Keycaps */}
              <div
                className={`lg:col-span-5 rounded-2xl border p-5 sm:p-6 space-y-5 text-left ${
                  theme === 'dark'
                    ? 'bg-[#25201B]/85 border-[#FFF5E6]/[0.08]'
                    : 'bg-black/5 border-current/15'
                }`}
              >
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-amber-400 mb-3">
                    Nguồn truyện hỗ trợ
                  </div>
                  <div className="flex flex-wrap gap-2 text-xs">
                    {['tieuthuyetmang.com', 'lanagarden.com'].map((site) => (
                      <span
                        key={site}
                        className={`px-2.5 py-1 rounded-full border ${
                          theme === 'dark'
                            ? 'bg-[#FFF5E6]/[0.04] border-[#FFF5E6]/[0.08] text-[#F5EFE6]/90'
                            : 'bg-white/60 border-current/15'
                        }`}
                      >
                        {site}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="border-t border-[#FFF5E6]/[0.08] pt-4 space-y-2.5 text-[13px] leading-[1.7] text-[#A69B8D]">
                  <div className="font-semibold text-[#F5EFE6]">Hướng dẫn nhanh</div>
                  <p>
                    <strong className="text-[#F5EFE6]">Nút đọc 1-Click:</strong> Gửi chương đang đăng nhập sang Audifox trong 1 chạm.
                  </p>
                  <p>
                    <strong className="text-[#F5EFE6]">Tủ truyện:</strong> Tự động lưu tiến độ và đồng bộ giữa các thiết bị.
                  </p>
                  <div className="pt-0.5 flex flex-wrap items-center gap-1.5">
                    <strong className="text-[#F5EFE6] mr-1">Phím tắt:</strong>
                    <kbd className="inline-flex items-center bg-[#FFF5E6]/[0.06] border border-[#FFF5E6]/15 border-b-2 rounded-md px-1.5 py-0.5 text-xs font-mono text-[#F5EFE6]">
                      Space
                    </kbd>
                    <span>Phát/Dừng</span>
                    <span className="opacity-40">·</span>
                    <kbd className="inline-flex items-center bg-[#FFF5E6]/[0.06] border border-[#FFF5E6]/15 border-b-2 rounded-md px-1.5 py-0.5 text-xs font-mono text-[#F5EFE6]">
                      ←
                    </kbd>
                    <kbd className="inline-flex items-center bg-[#FFF5E6]/[0.06] border border-[#FFF5E6]/15 border-b-2 rounded-md px-1.5 py-0.5 text-xs font-mono text-[#F5EFE6]">
                      →
                    </kbd>
                    <span>Tua đoạn</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* ===== FLOATING RETURN TO ACTIVE PARAGRAPH ===== */}
      {userScrolledAway && isPlaying && chunks.length > 0 && !oledSleepMode && (
        <button
          onClick={scrollToActiveParagraph}
          className="fixed bottom-44 sm:bottom-36 right-4 sm:right-6 z-40 px-3.5 py-2 rounded-full bg-amber-500 hover:bg-amber-400 text-[#12100E] text-xs font-bold shadow-lg shadow-amber-950/40 flex items-center gap-1.5 transition-all"
        >
          <Crosshair size={14} /> Quay về đoạn đang đọc
        </button>
      )}

      {/* ===== ZONE 3: BOTTOM PLAYER BAR ===== */}
      {chunks.length > 0 && (
        <div
          className={`fixed bottom-0 inset-x-0 z-40 border-t rounded-t-2xl sm:rounded-t-3xl ${
            theme === 'dark'
              ? 'bg-[#1B1714]/92 border-amber-500/20 shadow-[0_-8px_32px_rgba(12,8,4,0.65)]'
              : panelClasses[theme]
          } player-bar pb-[env(safe-area-inset-bottom)]`}
        >
          <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 pt-2.5 pb-2.5 space-y-2.5">
            {/* Centered Chapter Title + Live Waveform Indicator */}
            <div className="flex items-center justify-center gap-2.5 px-2">
              <div className="flex items-end gap-0.5 h-3.5 shrink-0" aria-hidden="true">
                {[0, 140, 280, 420, 560].map((delay, i) => (
                  <span
                    key={i}
                    className={`w-1 rounded-full ${
                      isPlaying && !isSynthesizing
                        ? 'audifox-wave-bar--active h-3.5 bg-gradient-to-t from-amber-600 to-amber-300'
                        : 'audifox-wave-bar--idle h-3.5 bg-amber-500/55'
                    }`}
                    style={isPlaying && !isSynthesizing ? { animationDelay: `${delay}ms` } : undefined}
                  />
                ))}
              </div>
              {title && (
                <div className="text-center text-xs sm:text-sm font-medium text-[#F5EFE6] truncate">
                  {title.normalize('NFC')}
                </div>
              )}
            </div>

            {!fetchError && playbackStatus && (
              <div className="flex items-center justify-center gap-1.5 text-[11px] font-medium text-amber-300/90">
                <Loader2 size={11} className="animate-spin shrink-0" />
                <span className="truncate">{playbackStatus}</span>
              </div>
            )}

            {fetchError && (
              <div className="flex items-center justify-between gap-2 rounded-xl bg-red-500/15 border border-red-500/35 px-3 py-1.5 text-xs text-red-200">
                <span className="truncate">{fetchError}</span>
                <button
                  type="button"
                  onClick={() => startPlayback(currentChunkRef.current)}
                  className="px-2.5 py-1 rounded-full bg-amber-500 hover:bg-amber-400 text-[#12100E] text-[11px] font-bold shrink-0 inline-flex items-center gap-1 transition-colors"
                >
                  <RotateCcw size={11} /> Thử lại
                </button>
              </div>
            )}

            {/* Smooth Amber Progress Slider */}
            <div className="flex items-center gap-2.5">
              <span className="text-[11px] font-medium tabular-nums text-[#A69B8D] whitespace-nowrap">
                {currentChunk + 1}/{chunks.length}
              </span>
              <input
                type="range"
                min={0}
                max={Math.max(0, chunks.length - 1)}
                value={currentChunk}
                onChange={(e) => seekToChunk(parseInt(e.target.value, 10))}
                aria-label="Tua tiến độ đọc"
                className="min-w-0 flex-1 h-1.5 accent-amber-500 cursor-pointer"
              />
              <span className="text-[11px] font-semibold tabular-nums text-amber-400 whitespace-nowrap">
                {Math.round(((currentChunk + 1) / chunks.length) * 100)}% • ~{estLeft}p
              </span>
            </div>

            {/* Centered Transport Row */}
            <div className="flex items-center justify-center gap-2.5 sm:gap-5 py-0.5">
              <button
                onClick={() => seekToChunk(currentChunkRef.current - 3)}
                className="min-h-[44px] sm:min-h-[40px] px-3 py-1.5 rounded-full border border-[#FFF5E6]/10 text-xs font-semibold text-[#A69B8D] hover:border-amber-500/60 hover:text-[#F5EFE6] transition-colors shrink-0"
                title="Lùi 3 đoạn"
              >
                −3
              </button>
              <button
                onClick={skipBack}
                className="min-h-[44px] min-w-[44px] sm:min-h-[40px] sm:min-w-[40px] flex items-center justify-center rounded-full hover:bg-white/10 transition-colors shrink-0"
                aria-label="Đoạn trước"
              >
                <SkipBack size={20} />
              </button>
              <button
                onClick={togglePlayPause}
                className="w-12 h-12 rounded-full bg-gradient-to-br from-amber-400 via-amber-500 to-amber-600 hover:scale-[1.03] text-[#12100E] flex items-center justify-center transition-all duration-200 shadow-md shadow-amber-950/40 shrink-0"
                aria-label={isPlaying ? 'Tạm dừng' : 'Phát'}
              >
                {isSynthesizing ? (
                  <Loader2 size={20} className="animate-spin" />
                ) : isPlaying ? (
                  <Pause size={22} />
                ) : (
                  <Play size={22} className="ml-0.5" />
                )}
              </button>
              <button
                onClick={skipNext}
                className="min-h-[44px] min-w-[44px] sm:min-h-[40px] sm:min-w-[40px] flex items-center justify-center rounded-full hover:bg-white/10 transition-colors shrink-0"
                aria-label="Đoạn tiếp"
              >
                <SkipForward size={20} />
              </button>
              <button
                onClick={() => seekToChunk(currentChunkRef.current + 3)}
                className="min-h-[44px] sm:min-h-[40px] px-3 py-1.5 rounded-full border border-[#FFF5E6]/10 text-xs font-semibold text-[#A69B8D] hover:border-amber-500/60 hover:text-[#F5EFE6] transition-colors shrink-0"
                title="Tiến 3 đoạn"
              >
                +3
              </button>
            </div>

            {/* Compact Responsive Secondary Row (2 clean rows on mobile, single row on desktop) */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pt-1.5 border-t border-current/10">
              <div className="flex items-center gap-2 min-w-0">
                <select
                  value={voice}
                  onChange={e => handleVoiceChange(e.target.value)}
                  className={`min-w-0 flex-1 sm:flex-none sm:max-w-[190px] min-h-[38px] text-xs rounded-lg border px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-amber-500 ${theme === 'dark' ? 'bg-[#25201B] border-[#FFF5E6]/[0.08] text-[#F5EFE6]' : theme === 'sepia' ? 'bg-amber-50 border-amber-300 text-amber-900' : 'bg-white border-gray-300 text-gray-900'}`}
                >
                  {VOICES.map(v => <option key={v.id} value={v.id}>{v.label}</option>)}
                </select>

                <select
                  value={speed}
                  onChange={e => handleSpeedChange(parseFloat(e.target.value))}
                  className={`min-h-[38px] text-xs rounded-lg border px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-amber-500 shrink-0 ${theme === 'dark' ? 'bg-[#25201B] border-[#FFF5E6]/[0.08] text-[#F5EFE6]' : theme === 'sepia' ? 'bg-amber-50 border-amber-300 text-amber-900' : 'bg-white border-gray-300 text-gray-900'}`}
                >
                  {SPEED_OPTIONS.map(s => <option key={s} value={s}>{s}x</option>)}
                </select>

                <div className="hidden sm:flex items-center gap-1.5">
                  <button onClick={() => setVolume(v => v > 0 ? 0 : 0.9)} className="p-1.5">
                    {volume === 0 ? <VolumeX size={15} /> : <Volume2 size={15} />}
                  </button>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    value={volume}
                    onChange={e => setVolume(parseFloat(e.target.value))}
                    className="w-20 accent-amber-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-4 sm:flex items-center gap-1.5 sm:gap-2">
                <div className="flex items-center gap-1 text-xs min-w-0">
                  <Timer size={13} className="opacity-60 hidden sm:inline shrink-0" />
                  <select
                    value={sleepTimer}
                    onChange={e => setSleep(e.target.value as SleepTimerOption)}
                    className={`w-full sm:w-auto min-h-[38px] text-xs rounded-lg border px-1.5 py-1 focus:outline-none ${theme === 'dark' ? 'bg-[#25201B] border-[#FFF5E6]/[0.08] text-[#F5EFE6]' : theme === 'sepia' ? 'bg-amber-50 border-amber-300 text-amber-900' : 'bg-white border-gray-300 text-gray-900'}`}
                  >
                    <option value="none">Hẹn giờ</option>
                    <option value="15">15p</option>
                    <option value="30">30p</option>
                    <option value="60">60p</option>
                    <option value="chapter">Hết chương</option>
                  </select>
                </div>

                <button
                  type="button"
                  data-pause-mode={pauseMode}
                  onClick={() =>
                    handlePauseModeChange(pauseMode === 'paused' ? 'continuous' : 'paused')
                  }
                  className={`min-h-[38px] text-[11px] sm:text-xs px-2 sm:px-2.5 py-1 rounded-lg border truncate transition-colors ${
                    pauseMode === 'continuous'
                      ? 'bg-amber-500/20 border-amber-500/60 text-amber-300'
                      : `${panelClasses[theme]} hover:border-amber-500/60`
                  }`}
                  title={
                    pauseMode === 'paused'
                      ? 'Có ngắt quãng (~350ms câu / ~700ms đoạn) — nhấn để chuyển Không ngắt quãng'
                      : 'Không ngắt quãng (0ms liên tục) — nhấn để chuyển Có ngắt quãng'
                  }
                >
                  {pauseMode === 'paused' ? 'Ngắt quãng' : 'Liên tục'}
                </button>

                <button
                  onClick={() => setShowPronunciation(true)}
                  className={`hidden sm:inline-flex min-h-[38px] items-center text-xs px-2.5 py-1 rounded-lg border ${panelClasses[theme]} hover:border-amber-500/60`}
                  title="Từ điển phát âm"
                >
                  🗣 Từ điển
                </button>

                <button
                  onClick={exportMp3}
                  title="Xuất MP3"
                  className={`min-h-[38px] flex items-center justify-center gap-1 text-xs px-2 sm:px-2.5 py-1 rounded-lg border ${panelClasses[theme]} hover:border-amber-500/60`}
                >
                  <Download size={13} /> <span>MP3</span>
                </button>

                <button
                  type="button"
                  onClick={scrollToTop}
                  title="Lên đầu trang"
                  aria-label="Lên đầu trang"
                  className={`min-h-[38px] flex items-center justify-center gap-1 text-xs px-2 sm:px-2.5 py-1 rounded-lg border ${panelClasses[theme]} hover:border-amber-500/60 transition-colors`}
                >
                  <ArrowUp size={13} className="text-amber-400" />
                  <span className="hidden md:inline">Lên đầu trang</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* ===== OLED NIGHT / MINIMALIST SLEEP MODE ===== */}
      {oledSleepMode && (
        <div className="fixed inset-0 z-50 bg-black text-neutral-300 flex flex-col justify-between p-5 sm:p-8 select-none">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-neutral-400">
              <Timer size={14} />
              <select
                value={sleepTimer}
                onChange={(e) => setSleep(e.target.value as SleepTimerOption)}
                className="bg-neutral-950 border border-neutral-800 text-neutral-300 rounded-lg px-2 py-1 text-xs focus:outline-none"
              >
                <option value="none">Hẹn giờ: Tắt</option>
                <option value="15">Hẹn giờ: 15p</option>
                <option value="30">Hẹn giờ: 30p</option>
                <option value="60">Hẹn giờ: 60p</option>
                <option value="chapter">Hết chương</option>
              </select>
            </div>
            <button
              onClick={() => setOledSleepMode(false)}
              className="px-3 py-1.5 rounded-full border border-neutral-800 text-xs text-neutral-400 hover:text-white hover:border-neutral-600 transition-colors"
            >
              Thoát chế độ ngủ
            </button>
          </div>

          <div className="max-w-xl mx-auto w-full text-center space-y-5 my-auto px-2">
            {title && (
              <div className="text-xs uppercase tracking-wider text-neutral-500 truncate">
                {title.normalize('NFC')}
              </div>
            )}
            <p className="text-base sm:text-xl leading-relaxed text-neutral-200 font-serif">
              {(chunks[currentChunk] || '').normalize('NFC')}
            </p>
            {chunks[currentChunk + 1] && (
              <p className="text-xs sm:text-sm leading-relaxed text-neutral-600 font-serif line-clamp-3">
                {chunks[currentChunk + 1].normalize('NFC')}
              </p>
            )}
            <div className="text-xs text-neutral-500 tabular-nums">
              Đoạn {currentChunk + 1} / {Math.max(1, chunks.length)} · ~{estLeft}p còn lại
            </div>
          </div>

          <div className="flex items-center justify-center gap-5 pb-[env(safe-area-inset-bottom)]">
            <button
              onClick={() => seekToChunk(currentChunkRef.current - 3)}
              className="w-14 h-14 rounded-full border border-neutral-800 text-neutral-300 hover:border-neutral-600 text-sm font-semibold flex items-center justify-center"
              aria-label="Lùi 3 đoạn"
            >
              −3
            </button>
            <button
              onClick={togglePlayPause}
              className="w-20 h-20 rounded-full bg-amber-950/60 border border-amber-600/50 text-amber-300 hover:bg-amber-900/60 flex items-center justify-center shadow-lg"
              aria-label={isPlaying ? 'Tạm dừng' : 'Phát'}
            >
              {isPlaying ? <Pause size={32} /> : <Play size={32} />}
            </button>
            <button
              onClick={() => seekToChunk(currentChunkRef.current + 3)}
              className="w-14 h-14 rounded-full border border-neutral-800 text-neutral-300 hover:border-neutral-600 text-sm font-semibold flex items-center justify-center"
              aria-label="Tiến 3 đoạn"
            >
              +3
            </button>
          </div>
        </div>
      )}

      {/* ===== PRONUNCIATION DICTIONARY MODAL ===== */}
      <PronunciationModal
        isOpen={showPronunciation}
        onClose={() => setShowPronunciation(false)}
        rules={pronunciationRules}
        onSaveRules={handleSavePronunciationRules}
        theme={theme}
      />

      {/* ===== BOOKSHELF MODAL ===== */}
      <BookshelfModal
        isOpen={showBookshelf}
        onClose={() => setShowBookshelf(false)}
        items={bookshelfItems}
        activeSeriesKey={chunks.length > 0 ? deriveSeriesKey(urlInput, title).seriesKey : ''}
        lastSyncAt={lastCloudSyncAt}
        onResumeEntry={handleResumeBookshelf}
        onDeleteEntry={handleDeleteBookshelf}
        isLoggedIn={Boolean(user)}
        userLabel={user?.displayName || user?.email || ''}
        onOpenAuth={() => setShowAuthModal(true)}
        onSignOut={() => {
          signOutUser();
          setShowBookshelf(false);
        }}
        theme={theme}
      />

      {/* ===== AUTH MODAL ===== */}
      <AuthModal
        isOpen={showAuthModal}
        onClose={() => setShowAuthModal(false)}
        theme={theme}
      />

      {/* ===== FEEDBACK / BUG REPORT MODAL ===== */}
      <FeedbackModal
        isOpen={showFeedback}
        onClose={() => setShowFeedback(false)}
        currentTitle={title}
        currentUrl={urlInput}
        defaultEmail={user?.email || ''}
        theme={theme}
      />

      {/* ===== BOOKMARKLET MODAL ===== */}
      <BookmarkletModal
        isOpen={showBookmarklet}
        onClose={() => setShowBookmarklet(false)}
        theme={theme}
      />
    </div>
  );
}