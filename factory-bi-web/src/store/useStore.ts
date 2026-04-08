import { create } from 'zustand';
import { Filters, RefreshSchedule, DeviceStatus } from '../types';

interface IslandOverrideDTO {
  from?: string; // ISO
  to?: string;   // ISO
  deviceIds?: number[];
}

type ViewMode = 'cards' | 'table';
type CardStyle = 'v1' | 'v2' | 'horizontal';  // 卡片/响应式/横向模式
type MonitorMode = 'classic' | 'modern';  // 经典模式/新监控面板

interface AppState {
  filters: Filters;
  schedule: RefreshSchedule;
  autoScrollEnabled: boolean;
  showMainFilters: boolean;
  defaultViewMode: ViewMode;
  cardStyle: CardStyle;  // 新增：卡片显示样式
  monitorMode: MonitorMode;  // 新增：监控模式 (classic/modern)
  monitorTheme: 'dark' | 'light';  // 新增：新监控面板主题
  islandOverrides: Record<string, IslandOverrideDTO>;
  setFilters: (filters: Partial<Filters>) => void;
  setSchedule: (schedule: Partial<RefreshSchedule>) => void;
  setAutoScrollEnabled: (enabled: boolean) => void;
  setShowMainFilters: (show: boolean) => void;
  setDefaultViewMode: (mode: ViewMode) => void;
  setCardStyle: (style: CardStyle) => void;  // 新增
  setMonitorMode: (mode: MonitorMode) => void;  // 新增
  setMonitorTheme: (theme: 'dark' | 'light') => void;  // 新增
  setIslandOverride: (island: string, override: { from?: Date; to?: Date; deviceIds?: number[] }) => void;
  resetIslandOverride: (island: string) => void;
}

const loadAutoScroll = (): boolean => {
  try {
    const v = localStorage.getItem('autoScrollEnabled');
    return v === null ? true : v === 'true';
  } catch {
    return true;
  }
};

export const useStore = create<AppState>((set, get) => ({
  filters: (() => {
    // 默认值（备用）- 实际值会在 App.tsx 中从后端 API 加载用户配置的工作时间
    // Default fallback - actual values are loaded from backend API in App.tsx
    const now = new Date();
    const from = new Date(now); from.setHours(8, 30, 0, 0);
    const to = new Date(now); to.setHours(18, 0, 0, 0);
    return {
      from,
      to,
      islandName: undefined,
      status: 'all' as DeviceStatus | 'all',
      query: undefined,
      deviceIds: undefined,
    } as Filters;
  })(),
  schedule: {
    // 默认值（备用）- 实际值会在 App.tsx 中从后端 API 加载
    start: '08:30',
    end: '18:00',
    intervalSeconds: 20,
    enabled: true,
    staleSeconds: 300,
    carouselIntervalSeconds: 30, // 滚动轮播周期（秒）
    statusDistributionDefaultDays: 30, // 运行状态分布默认回溯天数
  },
  autoScrollEnabled: loadAutoScroll(),
  showMainFilters: (() => { try { const v = localStorage.getItem('showMainFilters'); return v ? v === 'true' : false; } catch { return false; } })(),
  defaultViewMode: (() => { try { const v = localStorage.getItem('defaultViewMode') as ViewMode | null; return v === 'cards' || v === 'table' ? v : 'table'; } catch { return 'table'; } })(),
  cardStyle: (() => { try { const v = localStorage.getItem('cardStyle') as CardStyle | null; return v === 'v1' || v === 'v2' || v === 'horizontal' ? v : 'v1'; } catch { return 'v1' as CardStyle; } })(),
  monitorMode: (() => { try { const v = localStorage.getItem('monitorMode') as MonitorMode | null; return v === 'classic' || v === 'modern' ? v : 'classic'; } catch { return 'classic' as MonitorMode; } })(),
  monitorTheme: (() => { try { const v = localStorage.getItem('monitorTheme') as 'dark' | 'light' | null; return v === 'dark' || v === 'light' ? v : 'dark'; } catch { return 'dark' as const; } })(),
  islandOverrides: (() => {
    try {
      const raw = localStorage.getItem('islandOverrides');
      return raw ? (JSON.parse(raw) as Record<string, IslandOverrideDTO>) : {};
    } catch { return {}; }
  })(),
  setFilters: (newFilters) =>
    set((state) => ({
      filters: { ...state.filters, ...newFilters },
    })),
  setSchedule: (newSchedule) =>
    set((state) => ({
      schedule: { ...state.schedule, ...newSchedule },
    })),
  setAutoScrollEnabled: (enabled) =>
    set(() => {
      try { localStorage.setItem('autoScrollEnabled', String(enabled)); } catch {}
      return { autoScrollEnabled: enabled };
    }),
  setShowMainFilters: (show) =>
    set(() => {
      try { localStorage.setItem('showMainFilters', String(show)); } catch {}
      return { showMainFilters: show };
    }),
  setDefaultViewMode: (mode) =>
    set(() => {
      try { localStorage.setItem('defaultViewMode', mode); } catch {}
      return { defaultViewMode: mode };
    }),
  setCardStyle: (style) =>
    set(() => {
      try { localStorage.setItem('cardStyle', style); } catch {}
      return { cardStyle: style };
    }),
  setMonitorMode: (mode) =>
    set(() => {
      try { localStorage.setItem('monitorMode', mode); } catch {}
      return { monitorMode: mode };
    }),
  setMonitorTheme: (theme) =>
    set(() => {
      try { localStorage.setItem('monitorTheme', theme); } catch {}
      return { monitorTheme: theme };
    }),
  setIslandOverride: (island, override) =>
    set((state) => {
      const prev = state.islandOverrides[island] || {};
      const next: IslandOverrideDTO = {
        ...prev,
        ...(override.from ? { from: override.from.toISOString() } : {}),
        ...(override.to ? { to: override.to.toISOString() } : {}),
        ...(override.deviceIds ? { deviceIds: override.deviceIds } : {}),
      };
      const map = { ...state.islandOverrides, [island]: next };
      try { localStorage.setItem('islandOverrides', JSON.stringify(map)); } catch {}
      return { islandOverrides: map };
    }),
  resetIslandOverride: (island) =>
    set((state) => {
      const map = { ...state.islandOverrides };
      delete map[island];
      try { localStorage.setItem('islandOverrides', JSON.stringify(map)); } catch {}
      return { islandOverrides: map };
    }),
}));
