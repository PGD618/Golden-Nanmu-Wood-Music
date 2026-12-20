import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  RefreshCw,
} from 'lucide-react';
import logo from '../assets/logo.png';
import {
  checkLatestRelease,
  DEFAULT_RELEASES_URL,
  isTrustedReleaseUrl,
  openExternalUrl,
} from '../services/tauriBridge';
import { APP_VERSION, type CacheStats, type ReleaseUpdateInfo } from '../types/music';
import { formatBytes } from '../utils/format';

interface AboutViewProps {
  trackCount: number;
  folderCount: number;
  cacheStats: CacheStats;
}

export const AboutView: React.FC<AboutViewProps> = ({
  trackCount,
  folderCount,
  cacheStats,
}) => {
  const [checking, setChecking] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<ReleaseUpdateInfo | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);

  const handleCheckUpdate = async () => {
    if (checking) return;
    setChecking(true);
    setErrorText(null);
    try {
      const info = await checkLatestRelease(APP_VERSION);
      setUpdateInfo(info);
    } catch (err) {
      setErrorText(
        `检查更新失败（${err instanceof Error ? err.message : '网络不可用'}），请稍后再试`,
      );
    } finally {
      setChecking(false);
    }
  };

  return (
    <section className="flex-1 overflow-y-auto custom-scrollbar">
      <div className="max-w-xl mx-auto px-7 py-12 flex flex-col items-center text-center">
        {/* 品牌徽标与版本号 */}
        <div className="w-24 h-24 rounded-3xl overflow-hidden ring-1 ring-[var(--border-strong)] shadow-[0_14px_38px_rgba(212,155,56,0.2)] bg-[#152e1d] mb-5">
          <img src={logo} alt="金丝楠音乐" className="w-full h-full object-cover" />
        </div>

        <h2 className="font-display text-3xl font-bold tracking-[0.08em] nanmu-brand-text">
          金丝楠音乐
        </h2>
        <p className="text-xs tracking-[0.22em] text-[var(--text-faint)] uppercase mt-1">
          Golden Nanmu Wood Music
        </p>

        <div className="mt-4 inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-[var(--accent-soft)] border border-[var(--border-medium)] text-xs font-mono font-semibold text-[var(--accent-bright)]">
          <span>v{APP_VERSION}</span>
        </div>

        <p className="text-sm text-[var(--text-muted)] mt-4 leading-relaxed">
          纯粹的本地无损音乐播放器，静享个人精选曲库与逐字歌词体验。
        </p>

        {/* 版本更新检查卡片 */}
        <div className="w-full mt-8 p-5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)] space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="text-left">
              <p className="text-sm font-medium text-[var(--text-primary)]">版本更新</p>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                当前运行版本 v{APP_VERSION}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleCheckUpdate()}
              disabled={checking}
              className="flex items-center gap-1.5 px-4 py-2 rounded-full nanmu-gold-btn text-xs font-bold active:scale-95 transition-transform disabled:opacity-60 cursor-pointer shrink-0"
            >
              <RefreshCw size={13} className={checking ? 'animate-spin' : ''} />
              {checking ? '检查中...' : '检查更新'}
            </button>
          </div>

          {updateInfo && (
            <div
              className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-xs ${
                updateInfo.hasUpdate
                  ? 'bg-[var(--accent-soft)] border-[var(--border-strong)] text-[var(--accent-bright)]'
                  : 'bg-emerald-500/10 border-emerald-500/25 text-emerald-600 dark:text-emerald-300'
              }`}
            >
              <div className="flex items-center gap-2 text-left">
                {updateInfo.hasUpdate ? (
                  <Download size={15} className="shrink-0" />
                ) : (
                  <CheckCircle2 size={15} className="shrink-0" />
                )}
                <span>
                  {updateInfo.hasUpdate
                    ? `发现新版本 v${updateInfo.latestVersion}`
                    : `当前已是最新版本（线上最新 v${updateInfo.latestVersion}）`}
                </span>
              </div>
              {updateInfo.hasUpdate && (
                <button
                  type="button"
                  onClick={() => {
                    const targetUrl = isTrustedReleaseUrl(updateInfo.releaseUrl)
                      ? updateInfo.releaseUrl
                      : DEFAULT_RELEASES_URL;
                    void openExternalUrl(targetUrl);
                  }}
                  className="px-3 py-1 rounded-full nanmu-gold-btn text-[11px] font-bold shrink-0 cursor-pointer"
                >
                  获取新版
                </button>
              )}
            </div>
          )}

          {errorText && (
            <div className="flex items-center gap-2 px-4 py-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-xs text-rose-500 dark:text-rose-300 text-left">
              <AlertCircle size={14} className="shrink-0" />
              <span>{errorText}</span>
            </div>
          )}
        </div>

        {/* 个人本地曲库概览（极简轻量） */}
        <div className="w-full mt-4 grid grid-cols-3 gap-2.5">
          <div className="p-3.5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)]">
            <p className="text-lg font-mono font-bold text-[var(--text-primary)] tabular-nums">
              {trackCount}
            </p>
            <p className="text-[11px] text-[var(--text-muted)] mt-0.5">本地曲目</p>
          </div>
          <div className="p-3.5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)]">
            <p className="text-lg font-mono font-bold text-[var(--text-primary)] tabular-nums">
              {folderCount}
            </p>
            <p className="text-[11px] text-[var(--text-muted)] mt-0.5">关联目录</p>
          </div>
          <div className="p-3.5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)]">
            <p className="text-lg font-mono font-bold text-[var(--text-primary)] tabular-nums">
              {formatBytes(cacheStats.totalBytes)}
            </p>
            <p className="text-[11px] text-[var(--text-muted)] mt-0.5">封面缓存</p>
          </div>
        </div>
      </div>
    </section>
  );
};
