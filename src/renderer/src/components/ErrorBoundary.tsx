import { Component, type ReactNode } from 'react'

/** Keeps one broken screen from blanking the whole window. */
export class ErrorBoundary extends Component<{ children: ReactNode; label?: string; reset?: unknown }, { error: Error | null; at: unknown }> {
  state = { error: null as Error | null, at: this.props.reset }
  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error }
  }
  static getDerivedStateFromProps(p: { reset?: unknown }, s: { error: Error | null; at: unknown }): { error: Error | null; at: unknown } | null {
    return p.reset !== s.at ? { error: null, at: p.reset } : null
  }
  componentDidCatch(error: Error): void {
    console.error('screen error', error)
  }
  render(): ReactNode {
    if (!this.state.error) return this.props.children
    return (
      <div className="page" style={{ padding: 32 }}>
        <h1>Something went wrong on this screen</h1>
        <p className="muted">{this.props.label ?? 'This screen'} hit an error. Your files and projects are safe. {this.state.error.message}</p>
        <button className="btn primary" onClick={() => this.setState({ error: null })}>
          Try again
        </button>
      </div>
    )
  }
}
