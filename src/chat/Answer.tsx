// An answer is plain text. Links come from the corpus, never from the model, and only https ones are links.
import type { Citation } from "../../vendor/contracts/api";
import type { Translate } from "../i18n";

const isHttps = (url: string): boolean => {
  try {
    return new URL(url).protocol === "https:";
  } catch {
    return false;
  }
};

function pages(t: Translate, { pageStart, pageEnd }: Citation): string {
  if (pageStart == null) return "";
  return `, ${t("chat.page", { page: pageEnd != null && pageEnd !== pageStart ? `${pageStart}-${pageEnd}` : String(pageStart) })}`;
}

export function Answer({ t, text, citations }: { t: Translate; text: string; citations: Citation[] }) {
  return (
    <div className="answer">
      <p className="answer__text">{text}</p>
      {citations.length > 0 && (
        <ul className="answer__sources" aria-label={t("chat.sources")}>
          {citations.map((c) => (
            <li key={c.n}>
              [{c.n}]{" "}
              {isHttps(c.url) ? (
                <a href={c.url} rel="noopener noreferrer" target="_blank">
                  {c.title}
                </a>
              ) : (
                c.title
              )}
              {pages(t, c)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
