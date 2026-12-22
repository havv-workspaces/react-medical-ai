import { Segmented, ThemeToggle } from "@workspaces/shared";
import type { Lang, Translate } from "../i18n";

interface Props {
  t: Translate;
  lang: Lang;
  theme: string;
  onLang: (l: Lang) => void;
  onTheme: (theme: string) => void;
}

const LANG_ITEMS = [
  { value: "vi", label: "VI" },
  { value: "en", label: "EN" },
] as const;

export function Header({ t, lang, theme, onLang, onTheme }: Props) {
  return (
    <header>
      <div className="header__bar">
        <p className="brand">{t("app.name")}</p>
        <div className="header__controls">
          <Segmented items={LANG_ITEMS} value={lang} onChange={onLang} label={t("nav.language")} />
          <ThemeToggle theme={theme} onChange={onTheme} labelToLight={t("theme.toLight")} labelToDark={t("theme.toDark")} />
        </div>
      </div>
      <h1 className="tagline">{t("app.tagline")}</h1>
    </header>
  );
}
