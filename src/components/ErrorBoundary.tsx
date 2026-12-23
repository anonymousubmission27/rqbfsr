import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
  /** what failed, in the message ("the discussion", "the graph") */
  what: string;
  /** a new key (other paper, other view) clears the error and shows the content again */
  resetKey: string;
  children: ReactNode;
}

interface State {
  error: Error | null;
}

/** A part of the code that could not be downloaded (a new version of the site was published meanwhile). */
const isChunkError = (e: Error) =>
  /dynamically imported module|Importing a module script failed|error loading dynamically imported module|ChunkLoadError/i.test(e.message);

/**
 * Keeps an error in a view from blanking the whole page: the message and a way out (try again, reload), while the
 * list of the papers and the bar above keep working.
 */
export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(error, info.componentStack);
  }

  componentDidUpdate(prev: Props): void {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null });
  }

  render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;
    const chunk = isChunkError(error);
    return (
      <div className="view-error" role="alert">
        <b>Could not show {this.props.what}.</b>
        <p className="muted">
          {chunk
            ? "The site was updated while it was open: reload the page to use the new version."
            : "Something unexpected went wrong. Try again, choose another paper or reload the page."}
        </p>
        <code className="view-error-msg">{error.message}</code>
        <div className="btns">
          {!chunk && <button className="btn" onClick={() => this.setState({ error: null })}>Try again</button>}
          <button className="btn" onClick={() => location.reload()}>Reload the page</button>
        </div>
      </div>
    );
  }
}
