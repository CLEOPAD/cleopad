import { Component, type ErrorInfo, type ReactNode } from 'react';

type Props = { children: ReactNode };
type State = { error: Error | null };

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('CLEOPAD error', error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="grid min-h-[100dvh] place-items-center bg-[#0A0B0D] p-6 text-center">
        <div className="max-w-sm">
          <h1 className="text-xl font-bold text-zinc-100">Algo salió mal</h1>
          <p className="mt-2 text-sm text-zinc-500">{this.state.error.message}</p>
          <button onClick={() => window.location.reload()} className="mt-5 rounded-xl bg-lime-300 px-5 py-3 text-sm font-bold text-zinc-950">Recargar</button>
        </div>
      </div>
    );
  }
}
