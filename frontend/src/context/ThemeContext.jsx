import { createContext, useCallback, useContext, useEffect, useState } from 'react';

const ThemeContext = createContext(null);

function getSystemScheme() {
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function getStoredOverride() {
  try {
    const val = localStorage.getItem('color-scheme');
    return val === 'light' || val === 'dark' ? val : null;
  } catch {
    return null;
  }
}

function applyMetaScheme(override) {
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) {
    meta.content = override ?? 'light dark';
  }
}

export function ThemeProvider({ children }) {
  const [override, setOverride] = useState(() => getStoredOverride());
  const [systemScheme, setSystemScheme] = useState(() => getSystemScheme());

  const resolvedScheme = override ?? systemScheme;

  useEffect(() => {
    applyMetaScheme(override);
  }, [override]);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onSystemChange = (e) => setSystemScheme(e.matches ? 'dark' : 'light');
    mq.addEventListener('change', onSystemChange);

    const onStorageChange = (e) => {
      if (e.key === 'color-scheme') {
        setOverride(e.newValue === 'light' || e.newValue === 'dark' ? e.newValue : null);
      }
    };
    window.addEventListener('storage', onStorageChange);

    return () => {
      mq.removeEventListener('change', onSystemChange);
      window.removeEventListener('storage', onStorageChange);
    };
  }, []);

  const toggleTheme = useCallback(() => {
    const target = resolvedScheme === 'dark' ? 'light' : 'dark';
    const currentSystem = getSystemScheme();

    if (target === currentSystem) {
      try {
        localStorage.removeItem('color-scheme');
      } catch {}
      setOverride(null);
    } else {
      try {
        localStorage.setItem('color-scheme', target);
      } catch {}
      setOverride(target);
    }
  }, [resolvedScheme]);

  return (
    <ThemeContext.Provider value={{ resolvedScheme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
