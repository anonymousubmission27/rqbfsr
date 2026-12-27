import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import ErrorBoundary from "./components/ErrorBoundary";
import Icon from "./components/Icon";
import PaperPage from "./components/PaperPage";
import PaperPicker from "./components/PaperPicker";
import RolePicker from "./components/RolePicker";
import VenuePage from "./components/VenuePage";
import { loadPaper } from "./lib/data";
import { openReviewUrl } from "./lib/forum";
import { oneOf, usePref } from "./lib/prefs";
import { roleInfo } from "./lib/roles";
import { hrefOf, readRoute, type Route } from "./lib/route";
import type { Paper } from "./lib/types";

export type Theme = "system" | "light" | "dark";
/** Request to show a node in the text view: the counter makes repeated requests for the same node flash again. */
export interface FlashRequest { nid: string; n: number }

/** Loads something for a key; the result of an old key is never shown under a new one. */
export function useLoad<T>(key: string | null, load: () => Promise<T>) {
  const [st, setSt] = useState<{ key: string | null; value?: T; error?: string }>({ key: null });
  const [again, setAgain] = useState(0);
  useEffect(() => {
    if (key == null) return;
    let live = true;
    setSt({ key });
    load().then(value => live && setSt({ key, value }), e => live && setSt({ key, error: e instanceof Error ? e.message : String(e) }));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, again]);
  const now = st.key === key ? st : { value: undefined, error: undefined };
  return { value: now.value, error: now.error, retry: useCallback(() => setAgain(n => n + 1), []) };
}

export function LoadState({ error, retry, what }: { error?: string; retry: () => void; what: string }) {
  return error
    ? <div className="load-state" role="alert"><p><b>Could not load {what}.</b> {error}</p><button className="btn" onClick={retry}>Try again</button></div>
    : <div className="load-state muted" role="status">Loading {what}…</div>;
}

export default function App() {
  const [route, setRoute] = useState<Route>(readRoute);
  useEffect(() => {
    const on = () => setRoute(readRoute());
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  const [theme, setTheme] = usePref<Theme>("theme", "system", oneOf("system", "light", "dark"));
  const [systemDark, setSystemDark] = useState(() => matchMedia("(prefers-color-scheme: dark)").matches);
  useEffect(() => {
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const on = () => setSystemDark(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  const dark = theme === "dark" || (theme === "system" && systemDark);
  // the graph reads its colours from the CSS tokens: it is told about a theme only once this is on <html>
  const [appliedDark, setAppliedDark] = useState(dark);
  useLayoutEffect(() => {
    if (theme === "system") delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = theme;
    setAppliedDark(dark);
  }, [theme, dark]);

  const { year, paper: pid, role } = route;
  const paper = useLoad<Paper>(year && pid ? `${year}/${pid}` : null, () => loadPaper(year!, pid!));
  useEffect(() => {
    document.title = [role && roleInfo(role).name, pid && paper.value?.title, year && `ICLR ${year}`, "Rebuttal Viewer"].filter(Boolean).join(" · ");
  }, [year, pid, role, paper.value]);

  const next: Theme = dark ? "light" : "dark";
  return (
    <div className="shell">
      <header className="topbar">
        <a className="brand" href={hrefOf({})}>Rebuttal Viewer</a>
        <nav className="crumbs" aria-label="Path">
          {year && <a href={hrefOf({ year })} aria-current={!pid ? "page" : undefined}>ICLR {year}</a>}
          {year && pid && <a className="crumb-paper" href={hrefOf({ year, paper: pid })} aria-current={!role ? "page" : undefined}
            title="Change perspective">{paper.value?.title ?? pid}</a>}
        </nav>
        {year && paper.value && <a className="to-openreview" href={openReviewUrl(paper.value.paper_id)} target="_blank" rel="noopener noreferrer"
          title="This paper on OpenReview (new tab)"><span>OpenReview</span><Icon name="link" size={15} /></a>}
        <button className="icon-btn" onClick={() => setTheme(next)} aria-label={next === "dark" ? "Switch to the dark theme" : "Switch to the light theme"}
          title={next === "dark" ? "Dark theme" : "Light theme"}><Icon name={next === "dark" ? "moon" : "sun"} /></button>
      </header>
      <ErrorBoundary what="the page" resetKey={`${year}|${pid}|${role}`}>
        {!year ? <VenuePage />
          : !pid ? <PaperPicker key={year} year={year} />
          : !paper.value ? <main className="screen"><LoadState error={paper.error} retry={paper.retry} what="the paper" /></main>
          : !role ? <RolePicker year={year} paper={paper.value} />
          : <PaperPage key={`${year}/${pid}`} route={route} year={year} role={role} paper={paper.value} dark={appliedDark} />}
      </ErrorBoundary>
    </div>
  );
}
