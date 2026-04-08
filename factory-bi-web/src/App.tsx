import { useState, useEffect, useRef } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { IslandsPage } from './components/IslandsPage';
import { MonitorDashboard } from './components/MonitorDashboard';
import { useStore } from './store/useStore';
import { SettingsPage } from './components/SettingsPage';
import { settingsApi } from './services/api';
import './styles/index.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 2,
      staleTime: 15000,
      refetchOnWindowFocus: false,
      cacheTime: 5 * 60 * 1000, // 5分钟后清理缓存，避免内存泄漏
    },
  },
});

type ViewType = 'island' | 'settings';

const buildWorkTimeRange = (now: Date, startTime: string, endTime: string) => {
  const [startHour, startMinute] = startTime.split(':').map(Number);
  const [endHour, endMinute] = endTime.split(':').map(Number);

  const workStart = new Date(now);
  workStart.setHours(startHour, startMinute, 0, 0);

  const workEnd = new Date(now);
  workEnd.setHours(endHour, endMinute, 0, 0);

  // 凌晨到开工前：固定在当天开工时间，避免误用前一天数据
  if (now < workStart) {
    return { from: workStart, to: workStart };
  }

  // 收工后：固定到当天收工时间
  if (now > workEnd) {
    return { from: workStart, to: workEnd };
  }

  // 工作时间内：截止到当前时刻
  return { from: workStart, to: now };
};

function App() {
  const [activeView, setActiveView] = useState<ViewType>('island');
  const [currentTime, setCurrentTime] = useState(new Date());
  const { schedule, setSchedule, monitorMode, setMonitorMode, monitorTheme, setMonitorTheme } = useStore();
  const [fullscreen, setFullscreen] = useState(false);

  const { filters, setFilters } = useStore();

  // Load work time settings from backend on app start and sync to store
  useEffect(() => {
    (async () => {
      try {
        const wt = await settingsApi.getWorkTimeSettings();
        setSchedule({
          start: wt.startTime,
          end: wt.endTime,
          intervalSeconds: wt.refreshIntervalSeconds,
          enabled: wt.enabled,
          carouselIntervalSeconds: wt.carouselIntervalSeconds ?? 30,
          statusDistributionDefaultDays: wt.statusDistributionDefaultDays ?? 30,
        });

        // 根据工作时间生成当天查询窗口（不回退到前一天）
        const now = new Date();
        const nextRange = buildWorkTimeRange(now, wt.startTime, wt.endTime);
        setFilters({ from: nextRange.from, to: nextRange.to });
      } catch (e) {
        console.warn('Failed to load work time settings, using defaults', e);
      }
    })();
  }, [setSchedule, setFilters]);

  // 跟踪当前日期，凌晨跨天时清除所有缓存数据，确保不显示昨日旧数据
  const lastDateRef = useRef<string>(new Date().toISOString().slice(0, 10));

  // 每分钟根据当天工作时间窗口刷新过滤条件
  // 凌晨后会自动重置到"当天开工时间"，并在开工后滚动到当前时刻
  // 注意：不能将 filters.from / filters.to 放入依赖数组，否则 setFilters → 依赖变化 → effect 重跑 → 无限循环
  const filtersRef = useRef(filters);
  filtersRef.current = filters;

  useEffect(() => {
    const syncFiltersByWorkTime = () => {
      if (!schedule.enabled) return;

      const now = new Date();
      const todayStr = now.toISOString().slice(0, 10);

      // 检测日期变化（跨越午夜），清除所有缓存以避免显示昨天的数据
      if (todayStr !== lastDateRef.current) {
        console.log(`[App] 日期切换: ${lastDateRef.current} → ${todayStr}，清除缓存`);
        lastDateRef.current = todayStr;
        queryClient.clear(); // 清除所有缓存数据
      }

      const nextRange = buildWorkTimeRange(now, schedule.start, schedule.end);
      const cur = filtersRef.current;
      const fromChanged = cur.from.getTime() !== nextRange.from.getTime();
      const toChanged = cur.to.getTime() !== nextRange.to.getTime();

      if (fromChanged || toChanged) {
        setFilters({ from: nextRange.from, to: nextRange.to });
      }
    };

    const timer = setInterval(syncFiltersByWorkTime, 60000);
    syncFiltersByWorkTime();

    return () => clearInterval(timer);
  }, [schedule.enabled, schedule.start, schedule.end, setFilters]);

  // Update current time every second
  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Sync fullscreen state with browser events
  useEffect(() => {
    const onChange = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
        setFullscreen(true);
      } else {
        await document.exitFullscreen();
        setFullscreen(false);
      }
    } catch (e) {
      console.error('Fullscreen toggle failed', e);
    }
  };

  // Auto refresh during work hours
  // 注意：不再在这里使用 invalidateQueries() 刷新所有查询
  // 每个 useQuery hook 已经通过 refetchInterval 配置了自动刷新
  // 使用 invalidateQueries() 会导致所有查询同时失效，引起页面闪烁

  const formatTime = (date: Date): string => {
    return date.toLocaleString('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    });
  };

  const isWorkingHours = (): boolean => {
    if (!schedule.enabled) return false;

    const now = new Date();
    const currentTime = now.getHours() * 60 + now.getMinutes();
    const [startHour, startMin] = schedule.start.split(':').map(Number);
    const [endHour, endMin] = schedule.end.split(':').map(Number);
    const startTime = startHour * 60 + startMin;
    const endTime = endHour * 60 + endMin;

    return currentTime >= startTime && currentTime <= endTime;
  };

  // Determine if we should use dark theme for the header
  const useHeaderDarkTheme = activeView === 'island' && monitorMode === 'modern' && monitorTheme === 'dark';

  // 全屏模式下是否显示顶部导航（鼠标悬浮时显示）
  const [headerVisible, setHeaderVisible] = useState(false);

  // 全屏模式下的新监控面板，隐藏顶部导航
  const isFullscreenModern = fullscreen && activeView === 'island' && monitorMode === 'modern';

  return (
    <QueryClientProvider client={queryClient}>
      <div className={`app ${fullscreen ? 'fullscreen' : ''} ${useHeaderDarkTheme ? 'dark-theme' : ''}`}>
        {/* 全屏模式下右上角显示当前时间 */}
        {isFullscreenModern && (
          <div className="fullscreen-time-display" style={{
            position: 'fixed',
            top: 12,
            right: 20,
            zIndex: 100,
            fontSize: 15,
            fontWeight: 600,
            color: monitorTheme === 'dark' ? '#eef7fb' : '#1a2b32',
            background: monitorTheme === 'dark' ? 'rgba(26, 43, 50, 0.95)' : 'rgba(255, 255, 255, 0.95)',
            padding: '8px 16px',
            borderRadius: 8,
            boxShadow: '0 2px 12px rgba(0,0,0,0.2)',
            border: monitorTheme === 'dark' ? '1px solid rgba(96, 138, 255, 0.3)' : '1px solid rgba(0,0,0,0.1)',
          }}>
            {formatTime(currentTime)}
          </div>
        )}

        {/* 全屏模式下顶部悬浮触发区域 - 完全隐藏header时显示 */}
        {isFullscreenModern && !headerVisible && (
          <div
            className="fullscreen-header-trigger"
            onMouseEnter={() => setHeaderVisible(true)}
            style={{
              position: 'fixed',
              top: 0,
              left: 0,
              right: 0,
              height: 20,
              zIndex: 9999,
              cursor: 'pointer',
              background: 'transparent',
            }}
          />
        )}

        {/* 全屏模式下header完全隐藏，悬浮时显示 */}
        {isFullscreenModern && headerVisible && (
          <div
            className="fullscreen-header-overlay"
            style={{
              position: 'fixed',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              zIndex: 9998,
              background: 'rgba(0,0,0,0.3)',
            }}
            onClick={() => setHeaderVisible(false)}
          />
        )}

        <header
          className={`header ${useHeaderDarkTheme ? 'header-dark' : ''}`}
          onMouseLeave={() => isFullscreenModern && setHeaderVisible(false)}
          style={isFullscreenModern ? {
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            zIndex: 10000,
            display: headerVisible ? 'flex' : 'none',
            animation: headerVisible ? 'slideDown 0.2s ease' : 'none',
          } : undefined}
        >
          <div className="logo" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <img src="/leadq.svg" alt="LEADQ" style={{ height: 28 }} onError={(e)=>{ (e.currentTarget as HTMLImageElement).style.display='none'; }} />
            <span style={{ color: useHeaderDarkTheme ? '#eef7fb' : undefined }}>设备状态监控BI</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '24px' }}>
            <nav style={{ display: 'flex', gap: '16px', alignItems: 'center' }}>
              <button
                onClick={() => setActiveView('island')}
                className="nav-button"
                style={{
                  padding: '10px 20px',
                  border: 'none',
                  background: activeView === 'island' ? 'var(--primary)' : 'transparent',
                  color: activeView === 'island' ? 'white' : (useHeaderDarkTheme ? '#c5d6dd' : 'var(--text)'),
                  borderRadius: '6px',
                  cursor: 'pointer',
                  fontSize: '15px',
                  fontWeight: 500,
                }}
              >
                监控
              </button>
              <button
                onClick={() => setActiveView('settings')}
                className="nav-button"
                style={{
                  padding: '10px 20px',
                  border: 'none',
                  background: activeView === 'settings' ? 'var(--primary)' : 'transparent',
                  color: activeView === 'settings' ? 'white' : (useHeaderDarkTheme ? '#c5d6dd' : 'var(--text)'),
                  borderRadius: '6px',
                  cursor: 'pointer',
                  fontSize: '15px',
                  fontWeight: 500,
                }}
              >
                系统配置
              </button>
              {activeView === 'island' && (
                <button
                  onClick={() => setMonitorMode(monitorMode === 'classic' ? 'modern' : 'classic')}
                  className="nav-button"
                  style={{
                    padding: '8px 14px',
                    border: useHeaderDarkTheme ? '1px solid rgba(96, 138, 255, 0.3)' : '1px solid var(--border)',
                    background: monitorMode === 'modern' ? '#3d7bff' : 'transparent',
                    color: monitorMode === 'modern' ? 'white' : (useHeaderDarkTheme ? '#c5d6dd' : 'var(--text)'),
                    borderRadius: '6px',
                    cursor: 'pointer',
                    fontSize: '13px',
                    fontWeight: 500,
                  }}
                  title={monitorMode === 'classic' ? '切换到新监控面板' : '切换到经典视图'}
                >
                  {monitorMode === 'classic' ? '新面板' : '经典'}
                </button>
              )}
            </nav>
            <button
              className="nav-button"
              onClick={toggleFullscreen}
              style={{
                padding: '8px 14px',
                borderRadius: 6,
                color: useHeaderDarkTheme ? '#c5d6dd' : undefined,
                border: useHeaderDarkTheme ? '1px solid rgba(96, 138, 255, 0.3)' : undefined,
              }}
            >
              {fullscreen ? '退出全屏' : '全屏'}
            </button>
            <div className={`status-info`} style={{ color: useHeaderDarkTheme ? '#8ca3ad' : undefined }}>
              <div style={{ fontSize: '14px', fontWeight: '500', color: useHeaderDarkTheme ? '#eef7fb' : undefined }}>
                {formatTime(currentTime)}
              </div>
              <div className={`auto-refresh ${fullscreen ? 'hidden' : ''}`} style={{ fontSize: '12px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span>自动刷新:</span>
                <div style={{
                  width: '8px',
                  height: '8px',
                  borderRadius: '50%',
                  background: isWorkingHours() ? 'var(--green)' : 'var(--gray)',
                  animation: isWorkingHours() ? 'breathe-running 2s ease-in-out infinite' : 'none'
                }}></div>
                <span>{isWorkingHours() ? '已开启' : '已关闭'}</span>
                {isWorkingHours() && (
                  <span>({schedule.intervalSeconds}s)</span>
                )}
              </div>
            </div>
          </div>
        </header>

        {activeView === 'island' && monitorMode === 'modern' ? (
          <MonitorDashboard
            isDarkTheme={monitorTheme === 'dark'}
            onThemeToggle={() => setMonitorTheme(monitorTheme === 'dark' ? 'light' : 'dark')}
            fullscreen={fullscreen}
          />
        ) : (
          <main className="main-content">
            {activeView === 'island' && monitorMode === 'classic' && (
              <IslandsPage hideFilters={fullscreen} fullscreen={fullscreen} />
            )}
            {activeView === 'settings' && <SettingsPage />}
          </main>
        )}
      </div>
    </QueryClientProvider>
  );
}

export default App;
