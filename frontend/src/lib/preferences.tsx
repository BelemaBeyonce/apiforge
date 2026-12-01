import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
function read(key: string, fallback: string) {
  try {
    return localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}
const Context = createContext({
  theme: "dark",
  toggle: () => {},
  fontSize: 14,
  setFontSize: (_size: number) => {
    void _size;
  },
});
export function Preferences({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState(() =>
    read("apiforge.theme", "dark") === "light" ? "light" : "dark",
  );
  const [fontSize, updateSize] = useState(() =>
    Math.max(12, Math.min(24, Number(read("apiforge.font", "14")) || 14)),
  );
  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    try {
      localStorage.setItem("apiforge.theme", theme);
    } catch {
      /* private mode */
    }
  }, [theme]);
  function setFontSize(size: number) {
    updateSize(size);
    try {
      localStorage.setItem("apiforge.font", String(size));
    } catch {
      /* private mode */
    }
  }
  return (
    <Context.Provider
      value={{
        theme,
        toggle: () => setTheme(theme === "dark" ? "light" : "dark"),
        fontSize,
        setFontSize,
      }}
    >
      {children}
    </Context.Provider>
  );
}
export const usePreferences = () => useContext(Context);
