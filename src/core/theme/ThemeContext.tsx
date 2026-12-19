import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { storageService } from '../storage/StorageService.ts';

export type Theme = 'dark' | 'light';

export const THEME_STORAGE_KEY = 'typst-presenter-theme';
export const COLORBLIND_STORAGE_KEY = 'typst-presenter-colorblind';

export function detectInitialColorblindSafe(): boolean {
  try {
    const saved =
      typeof localStorage !== 'undefined' ? localStorage.getItem(COLORBLIND_STORAGE_KEY) : null;
    if (saved === 'true' || saved === '1') {
      return true;
    }
    if (saved === 'false' || saved === '0') {
      return false;
    }
  } catch {
    // Ignore storage access errors
  }
  return false;
}

export function applyColorblindToDocument(enabled: boolean): void {
  if (typeof document === 'undefined') return;
  if (enabled) {
    document.documentElement.dataset.colorblind = 'true';
  } else {
    delete document.documentElement.dataset.colorblind;
  }
}

export function detectInitialTheme(): Theme {
  try {
    const saved =
      typeof localStorage !== 'undefined' ? localStorage.getItem(THEME_STORAGE_KEY) : null;
    if (saved === 'dark' || saved === 'light') {
      return saved;
    }
  } catch {
    // Ignore storage access errors
  }

  try {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      if (window.matchMedia('(prefers-color-scheme: light)').matches) {
        return 'light';
      }
    }
  } catch {
    // Ignore matchMedia access errors
  }

  return 'dark';
}

export function applyThemeToDocument(theme: Theme): void {
  if (typeof document === 'undefined') return;
  document.documentElement.classList.toggle('dark', theme === 'dark');
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', theme === 'dark' ? '#0B0C0E' : '#E8EAEE');
  }
}

export interface ThemeContextValue {
  theme: Theme;
  setTheme: (next: Theme) => void;
  toggleTheme: () => void;
  colorblindSafe: boolean;
  setColorblindSafe: (next: boolean) => void;
  toggleColorblindSafe: () => void;
}

const DEFAULT_THEME: Theme = detectInitialTheme();
const DEFAULT_COLORBLIND_SAFE: boolean = detectInitialColorblindSafe();

const ThemeContext = createContext<ThemeContextValue>({
  theme: DEFAULT_THEME,
  setTheme: () => {},
  toggleTheme: () => {},
  colorblindSafe: DEFAULT_COLORBLIND_SAFE,
  setColorblindSafe: () => {},
  toggleColorblindSafe: () => {},
});

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>(() => detectInitialTheme());
  const [colorblindSafe, setColorblindSafeState] = useState<boolean>(() =>
    detectInitialColorblindSafe(),
  );
  const themeDirtyRef = useRef(false);
  const colorblindDirtyRef = useRef(false);

  useEffect(() => {
    applyThemeToDocument(theme);
  }, [theme]);

  useEffect(() => {
    applyColorblindToDocument(colorblindSafe);
  }, [colorblindSafe]);

  useEffect(() => {
    let active = true;
    void storageService.getPrefs().then((prefs) => {
      if (!active) return;
      if (!themeDirtyRef.current && (prefs.theme === 'dark' || prefs.theme === 'light')) {
        setThemeState(prefs.theme);
        try {
          localStorage.setItem(THEME_STORAGE_KEY, prefs.theme);
        } catch {
          // Ignore storage error
        }
      }
      if (!colorblindDirtyRef.current && typeof prefs.colorblindSafe === 'boolean') {
        setColorblindSafeState(prefs.colorblindSafe);
        try {
          localStorage.setItem(COLORBLIND_STORAGE_KEY, String(prefs.colorblindSafe));
        } catch {
          // Ignore storage error
        }
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const setTheme = useCallback((next: Theme) => {
    themeDirtyRef.current = true;
    setThemeState(next);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Ignore storage error
    }
    void storageService.savePrefs({ theme: next });
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme(theme === 'dark' ? 'light' : 'dark');
  }, [theme, setTheme]);

  const setColorblindSafe = useCallback((next: boolean) => {
    colorblindDirtyRef.current = true;
    setColorblindSafeState(next);
    try {
      localStorage.setItem(COLORBLIND_STORAGE_KEY, String(next));
    } catch {
      // Ignore storage error
    }
    void storageService.savePrefs({ colorblindSafe: next });
  }, []);

  const toggleColorblindSafe = useCallback(() => {
    setColorblindSafe(!colorblindSafe);
  }, [colorblindSafe, setColorblindSafe]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme,
      setTheme,
      toggleTheme,
      colorblindSafe,
      setColorblindSafe,
      toggleColorblindSafe,
    }),
    [theme, setTheme, toggleTheme, colorblindSafe, setColorblindSafe, toggleColorblindSafe],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
