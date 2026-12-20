import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const message = error instanceof Error ? error.message : String(error || '未知界面异常');
    return { hasError: true, message };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('[ErrorBoundary] 未捕获的界面异常:', error, info.componentStack);
  }

  private handleReload = () => {
    this.setState({ hasError: false, message: '' });
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="h-screen w-screen nanmu-canvas text-[var(--text-primary)] flex items-center justify-center p-6">
        <div className="max-w-md w-full p-7 rounded-3xl nanmu-panel text-center space-y-4">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-amber-500/15 border border-amber-500/35 flex items-center justify-center text-amber-400">
            <AlertTriangle size={22} />
          </div>
          <div className="space-y-1.5">
            <h1 className="font-display text-xl font-bold text-[var(--accent-bright)]">
              界面出现意外中断
            </h1>
            <p className="text-xs text-[var(--text-muted)] leading-relaxed">
              本地音频文件与设置数据均已安全保存，点击下方按钮即可重新载入播放器界面。
            </p>
          </div>
          {this.state.message && (
            <p className="text-[11px] font-mono text-[var(--text-faint)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] rounded-xl px-3 py-2 break-all">
              {this.state.message}
            </p>
          )}
          <button
            type="button"
            onClick={this.handleReload}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full nanmu-gold-btn text-xs font-bold active:scale-95 transition-transform cursor-pointer"
          >
            <RotateCcw size={14} />
            重新载入界面
          </button>
        </div>
      </div>
    );
  }
}
