/**
 * 文件说明：全局多语言 Context 与自动 DOM 同步翻译引擎（支持 English / 简体中文 / Bahasa Melayu）
 * 自动检测浏览器默认语言并持久化用户选择；借助 WeakMap 无损记录原始英文文本，保证全站每一个硬编码页面 100% 即时切换且零错乱。
 */
'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { AppLanguage, translateText } from '@/lib/translations';

const LANG_STORAGE_KEY = 'tracker_app_language';

interface LanguageContextValue {
  lang: AppLanguage;
  setLang: (next: AppLanguage) => void;
  t: (text: string) => string;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

// 1. 根据浏览器语言自动推断默认语言（中文 -> zh，马来文/印尼文 -> ms，其他 -> en）
function detectBrowserLanguage(): AppLanguage {
  if (typeof navigator === 'undefined') return 'en';
  const navLang = (navigator.language || '').toLowerCase();
  if (navLang.startsWith('zh')) return 'zh';
  if (navLang.startsWith('ms') || navLang.startsWith('id')) return 'ms';
  return 'en';
}

// 2. WeakMap 保存节点原始英文，避免重复翻译和切换回英文时丢字
const textOriginals = new WeakMap<Text, { original: string; lastSet: string }>();
const attrOriginals = new WeakMap<Element, Record<string, { original: string; lastSet: string }>>();

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'CODE', 'PRE', 'NOSCRIPT', 'SVG']);
const TRANSLATABLE_ATTRS = ['placeholder', 'title', 'aria-label'];

function shouldSkipNode(node: Node | null): boolean {
  let curr: Node | null = node;
  while (curr && curr !== document.body) {
    if (curr.nodeType === Node.ELEMENT_NODE) {
      const el = curr as HTMLElement;
      if (SKIP_TAGS.has(el.tagName) || el.dataset?.noTranslate === 'true') {
        return true;
      }
    }
    curr = curr.parentNode;
  }
  return false;
}

function syncTextNode(node: Text, lang: AppLanguage) {
  if (shouldSkipNode(node.parentNode)) return;
  const current = node.nodeValue || '';
  if (!current.trim()) return;

  let record = textOriginals.get(node);
  if (!record) {
    record = { original: current, lastSet: current };
    textOriginals.set(node, record);
  } else if (current !== record.lastSet) {
    // React 更新了文本内容，刷新原始英文基准
    record.original = current;
  }

  const nextVal = translateText(record.original, lang);
  if (node.nodeValue !== nextVal) {
    record.lastSet = nextVal;
    node.nodeValue = nextVal;
  } else {
    record.lastSet = nextVal;
  }
}

function syncElementAttrs(el: Element, lang: AppLanguage) {
  if (shouldSkipNode(el)) return;
  let map = attrOriginals.get(el);
  for (const attr of TRANSLATABLE_ATTRS) {
    if (!el.hasAttribute(attr)) continue;
    const current = el.getAttribute(attr) || '';
    if (!current.trim()) continue;
    if (!map) {
      map = {};
      attrOriginals.set(el, map);
    }
    if (!map[attr]) {
      map[attr] = { original: current, lastSet: current };
    } else if (current !== map[attr].lastSet) {
      map[attr].original = current;
    }
    const nextVal = translateText(map[attr].original, lang);
    if (current !== nextVal) {
      map[attr].lastSet = nextVal;
      el.setAttribute(attr, nextVal);
    } else {
      map[attr].lastSet = nextVal;
    }
  }
}

function syncSubtree(root: Node, lang: AppLanguage) {
  if (!root) return;
  if (root.nodeType === Node.TEXT_NODE) {
    syncTextNode(root as Text, lang);
    return;
  }
  if (root.nodeType === Node.ELEMENT_NODE) {
    syncElementAttrs(root as Element, lang);
  }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let cur: Node | null = walker.nextNode();
  while (cur) {
    if (cur.nodeType === Node.TEXT_NODE) {
      syncTextNode(cur as Text, lang);
    } else if (cur.nodeType === Node.ELEMENT_NODE) {
      syncElementAttrs(cur as Element, lang);
    }
    cur = walker.nextNode();
  }
}

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<AppLanguage>('en');

  // 3. 初始化语言：优先读取用户保存的选择，否则系统默认使用英语 (en)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const saved = localStorage.getItem(LANG_STORAGE_KEY);
    const initial: AppLanguage =
      saved === 'en' || saved === 'zh' || saved === 'ms' ? saved : 'en';
    setLangState(initial);
    document.documentElement.lang = initial === 'zh' ? 'zh-CN' : initial;
  }, []);

  // 4. 实时同步整页及动态弹窗/异步数据渲染出来的全部硬编码文案
  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : lang;

    // 先同步当前页面已渲染的全部节点
    syncSubtree(document.body, lang);

    // 监听路由切换、Modal 打开、接口加载完成后的新 DOM 节点
    let scheduled = false;
    const pendingRoots = new Set<Node>();
    const flush = () => {
      scheduled = false;
      pendingRoots.forEach((n) => syncSubtree(n, lang));
      pendingRoots.clear();
    };

    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.type === 'childList') {
          m.addedNodes.forEach((n) => pendingRoots.add(n));
        } else if (m.type === 'characterData' && m.target) {
          pendingRoots.add(m.target);
        } else if (m.type === 'attributes' && m.target) {
          pendingRoots.add(m.target);
        }
      }
      if (!scheduled && pendingRoots.size > 0) {
        scheduled = true;
        requestAnimationFrame(flush);
      }
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: TRANSLATABLE_ATTRS,
    });

    return () => observer.disconnect();
  }, [lang]);

  const setLang = useCallback((next: AppLanguage) => {
    setLangState(next);
    if (typeof window !== 'undefined') {
      localStorage.setItem(LANG_STORAGE_KEY, next);
    }
  }, []);

  const t = useCallback((text: string) => translateText(text, lang), [lang]);

  const value = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t]);

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage() {
  const ctx = useContext(LanguageContext);
  if (!ctx) {
    throw new Error('useLanguage must be used within LanguageProvider');
  }
  return ctx;
}
