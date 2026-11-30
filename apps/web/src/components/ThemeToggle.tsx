"use client";
import { Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import { useT } from "@/i18n/react";

export function ThemeToggle({ className = "" }: { className?: string }) {
  const t = useT();
  const [dark, setDark] = useState(false);
  useEffect(() => setDark(document.documentElement.classList.contains("dark")), []);
  const toggle = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    try {
      localStorage.setItem("litma:theme", next ? "dark" : "light");
    } catch {}
  };
  return (
    <button type="button" onClick={toggle} className={`btn btn-ghost !p-2 ${className}`} title={dark ? t("theme.day") : t("theme.night")} aria-label={t("theme.toggle")}>
      {dark ? <Sun size={17} /> : <Moon size={17} />}
    </button>
  );
}
