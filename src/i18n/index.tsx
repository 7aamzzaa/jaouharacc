import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

import {
  DEFAULT_LANG,
  isLang,
  readLangFromSearch,
  withLangParam,
  type Lang,
} from './languageUrl';

export type { Lang } from './languageUrl';

export type TranslationDict = Record<string, any>;

interface TranslationContextValue {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: (key: string, params?: Record<string, string | number>) => any;
  dir: 'ltr' | 'rtl';
}

const TranslationContext = createContext<TranslationContextValue | null>(null);

function getNestedValue(obj: TranslationDict, path: string): string | undefined {
  return path.split('.').reduce<any>((acc, part) => {
    if (acc && typeof acc === 'object' && part in acc) return acc[part];
    return undefined;
  }, obj);
}

const STORAGE_KEY = 'ccjaouhara_lang_v2';

try { localStorage.removeItem('ccjaouhara_lang'); } catch {}

function loadInitialLang(): Lang {
  if (typeof window !== 'undefined') {
    const urlLang = readLangFromSearch(window.location.search);
    if (urlLang) {
      try { localStorage.setItem(STORAGE_KEY, urlLang); } catch {}
      return urlLang;
    }
  }

  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (isLang(stored)) return stored;
  } catch {}

  return DEFAULT_LANG;
}

const loaders: Record<Lang, () => Promise<TranslationDict>> = {
  en: () => import('./en').then(m => m.en),
  fr: () => import('./fr').then(m => m.fr),
  ar: () => import('./ar').then(m => m.ar),
};

const initialLang = loadInitialLang();

// Kick off initial dictionary load without blocking module evaluation
const initialLoadPromise = loaders[initialLang]();

const dictCache: Record<Lang, TranslationDict | null> = {
  en: null,
  fr: null,
  ar: null,
};

export function TranslationProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(initialLang);
  const [dict, setDict] = useState<TranslationDict | null>(null);
  const location = useLocation();
  const navigate = useNavigate();
  const requestedLangRef = useRef<Lang>(initialLang);

  useEffect(() => {
    initialLoadPromise.then(d => {
      dictCache[initialLang] = d;
      if (requestedLangRef.current === initialLang) setDict(d);
    }).catch(() => {
      dictCache[initialLang] = {};
      if (requestedLangRef.current === initialLang) setDict({});
    });
  }, []);

  const applyLang = useCallback((newLang: Lang) => {
    requestedLangRef.current = newLang;
    try { localStorage.setItem(STORAGE_KEY, newLang); } catch {}

    const cached = dictCache[newLang];
    if (cached) {
      setLangState(newLang);
      setDict(cached);
      return;
    }

    loaders[newLang]().then(d => {
      dictCache[newLang] = d;
      if (requestedLangRef.current !== newLang) return;
      setLangState(newLang);
      setDict(d);
    }).catch(() => {
      dictCache[newLang] = {};
      if (requestedLangRef.current !== newLang) return;
      setLangState(newLang);
      setDict({});
    });
  }, []);

  const setLang = useCallback((newLang: Lang) => {
    applyLang(newLang);

    const nextUrl = withLangParam(location.pathname, location.search, location.hash, newLang);
    const currentUrl = `${location.pathname}${location.search}${location.hash}`;
    if (nextUrl !== currentUrl) {
      navigate(nextUrl, { replace: true });
    }
  }, [applyLang, location.hash, location.pathname, location.search, navigate]);

  // URL is authoritative. A missing lang keeps the requested language and
  // normalizes non-default languages back into the URL so refresh/share works.
  useEffect(() => {
    const urlLang = readLangFromSearch(location.search);
    const currentUrl = `${location.pathname}${location.search}${location.hash}`;

    if (urlLang) {
      if (urlLang !== requestedLangRef.current) applyLang(urlLang);
      if (urlLang !== lang) return;

      const nextUrl = withLangParam(location.pathname, location.search, location.hash, urlLang);
      if (nextUrl !== currentUrl) navigate(nextUrl, { replace: true });
      return;
    }

    const nextUrl = withLangParam(
      location.pathname,
      location.search,
      location.hash,
      requestedLangRef.current,
    );
    if (nextUrl !== currentUrl) navigate(nextUrl, { replace: true });
  }, [applyLang, lang, location.hash, location.pathname, location.search, navigate]);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    document.title = document.title.replace(/^(.+?)(\s*[—-]\s*.+)?$/, (_, m) =>
      lang === 'ar' ? 'مجوهرات ccjaouhara | مجوهرات راقية' :
      lang === 'fr' ? 'ccjaouhara | Bijouterie Fine de Luxe' :
      'ccjaouhara | Fine Jewelry'
    );
  }, [lang]);

  const t = (key: string, params?: Record<string, string | number>): any => {
    let val = getNestedValue(dict, key);
    if (val === undefined) {
      val = dictCache.en ? getNestedValue(dictCache.en, key) : undefined;
    }
    if (params && typeof val === 'string') {
      return Object.entries(params).reduce(
        (str, [k, v]) => str.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v)),
        val
      );
    }
    return val;
  };

  return (
    <TranslationContext.Provider value={{ lang, setLang, t, dir: lang === 'ar' ? 'rtl' : 'ltr' }}>
      {dict === null ? null : children}
    </TranslationContext.Provider>
  );
}

export function useTranslation() {
  const ctx = useContext(TranslationContext);
  if (!ctx) throw new Error('useTranslation must be used within TranslationProvider');
  return ctx;
}
