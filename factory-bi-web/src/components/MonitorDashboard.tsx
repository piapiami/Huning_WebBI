import React, { useState, useMemo, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import { useOverviewStats, useDevices, useMultipleDeviceTimelines, useStatusCalendar } from '../hooks/useDevices';
import { useStore } from '../store/useStore';
import { Device, DeviceStatus, IslandSummary, DeviceTimeline, TimelineSegment } from '../types';
import { settingsApi, productionApi } from '../services/api';
import { DeviceStatusModal } from './DeviceStatusModal';
import '../styles/monitor-dashboard.css';

interface MonitorDashboardProps {
  onThemeToggle?: () => void;
  isDarkTheme?: boolean;
  fullscreen?: boolean;
}

// Helper: format minutes to HH:mm
const formatDuration = (minutes: number): string => {
  if (minutes <= 0) return '0 分钟';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h > 0 && m > 0) return `${h} 小时 ${m} 分钟`;
  if (h > 0) return `${h} 小时`;
  return `${m} 分钟`;
};

const getDisplayDurationMinutes = (
  statusDurationMinutes: number | undefined,
  statusSince: string | undefined,
  rangeFromMs: number,
  rangeToMs: number,
): number => {
  const backendMinutes = Math.max(0, Number(statusDurationMinutes ?? 0));
  if (!statusSince) return backendMinutes;

  const sinceMs = Date.parse(statusSince);
  if (!Number.isFinite(sinceMs)) return backendMinutes;
  if (new Date(sinceMs).getFullYear() < 2000) return backendMinutes;

  const startMs = Math.max(sinceMs, rangeFromMs);
  const endMs = Math.max(startMs, rangeToMs);
  const derivedMinutes = Math.max(0, Math.floor((endMs - startMs) / 60000));
  const maxWindowMinutes = Math.max(0, Math.floor((rangeToMs - rangeFromMs) / 60000));
  return Math.min(maxWindowMinutes, Math.max(backendMinutes, derivedMinutes));
};

// Helper: get status text - 未知状态默认使用无有效数据
const getStatusText = (status: DeviceStatus | string | undefined): string => {
  if (!status) return '无有效数据';
  const map: Record<string, string> = {
    running: '运行',
    waiting: '待机',
    alarm: '报警',
    no_data: '无有效数据',
  };
  return map[status] || '无有效数据';
};

// Helper: normalize status - 未知状态统一标记为 no_data
const normalizeStatus = (status: DeviceStatus | string | undefined): DeviceStatus => {
  if (!status) return 'no_data';
  const validStatuses: DeviceStatus[] = ['running', 'waiting', 'alarm', 'no_data'];
  if (validStatuses.includes(status as DeviceStatus)) {
    return status as DeviceStatus;
  }
  return 'no_data';
};

// Helper: get pill class - 使用 normalizeStatus 确保未知状态使用 waiting 样式
const getPillClass = (status: DeviceStatus | string | undefined): string => {
  const normalized = normalizeStatus(status);
  const map: Record<DeviceStatus, string> = {
    running: 'md-pill-running',
    waiting: 'md-pill-waiting',
    alarm: 'md-pill-alarm',
    no_data: 'md-pill-no-data',
  };
  return map[normalized];
};

const isCountableStatus = (status: DeviceStatus | string | undefined): boolean => {
  const normalized = normalizeStatus(status);
  return normalized === 'running' || normalized === 'waiting' || normalized === 'alarm';
};

const HistoryTrendIcon: React.FC = () => (
  <svg className="md-history-icon" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false">
    <path
      d="M3 3.5v13h14"
      fill="none"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M4.5 13.5L8.2 9.8l2.4 2.4L15.7 7"
      fill="none"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <circle cx="15.7" cy="7" r="1.2" />
  </svg>
);

const formatLocalDate = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

export const MonitorDashboard: React.FC<MonitorDashboardProps> = ({
  onThemeToggle,
  isDarkTheme = true,
  fullscreen = false,
}) => {
  const { filters } = useStore();
  const { data: overview, isLoading: overviewLoading } = useOverviewStats();
  const { data: devices, isLoading: devicesLoading } = useDevices(false);
  const loadingOverview = overviewLoading && !overview;
  const loadingDevices = devicesLoading && !devices;
  const monitorDate = useMemo(() => formatLocalDate(filters.to), [filters.to]);

  const { data: islandConfigs } = useQuery({
    queryKey: ['island-configs'],
    queryFn: () => settingsApi.getIslandConfigurations(),
    staleTime: 300000,
  });

  const { data: productionPlans } = useQuery({
    queryKey: ['production', monitorDate],
    queryFn: () => productionApi.getByDate(monitorDate),
    staleTime: 60000,
    keepPreviousData: true,
  });

  const [expandedIslands, setExpandedIslands] = useState<Set<string>>(new Set());

  // Group devices by island
  const devicesByIsland = useMemo(() => {
    if (!devices) return new Map<string, Device[]>();
    const map = new Map<string, Device[]>();
    devices.forEach((d) => {
      const island = d.islandName || '未分组';
      if (!map.has(island)) map.set(island, []);
      map.get(island)!.push(d);
    });
    return map;
  }, [devices]);

  // Ensure island overview order follows configuration sortOrder when available
  const sortedOverviewIslands = useMemo(() => {
    const list = overview?.islands ?? [];
    const hasSort = list.some((i: any) => typeof i?.sortOrder === 'number');
    if (!hasSort) return list;
    return [...list].sort((a: any, b: any) => {
      const ao = typeof a.sortOrder === 'number' ? a.sortOrder : Number.MAX_SAFE_INTEGER;
      const bo = typeof b.sortOrder === 'number' ? b.sortOrder : Number.MAX_SAFE_INTEGER;
      return ao === bo ? String(a.islandName || '').localeCompare(String(b.islandName || '')) : ao - bo;
    });
  }, [overview?.islands]);

  const deviceIdToIslandId = useMemo(() => {
    const map = new Map<number, number>();
    (islandConfigs || []).forEach((cfg: any) => {
      (cfg.devices || []).forEach((d: any) => {
        if (d?.isActive !== false && d?.deviceId !== undefined && d?.deviceId !== null) {
          map.set(d.deviceId, cfg.id);
        }
      });
    });
    return map;
  }, [islandConfigs]);

  const islandNameToId = useMemo(() => {
    const map = new Map<string, number>();
    (islandConfigs || []).forEach((cfg: any) => {
      if (cfg?.name !== undefined && cfg?.name !== null) {
        map.set(String(cfg.name), cfg.id);
      }
    });
    return map;
  }, [islandConfigs]);

  const plannedByIslandId = useMemo(() => {
    const map = new Map<number, number>();
    (productionPlans || []).forEach((p: any) => {
      const key = p?.islandID ?? p?.islandId;
      if (key !== undefined && key !== null) {
        map.set(Number(key), Number(p?.number));
      }
    });
    return map;
  }, [productionPlans]);

  // Format current time
  const now = new Date();
  const timeStr = `${now.toLocaleDateString('zh-CN')} ${now.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`;
  const scheduleStr = `${filters.from.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}-${filters.to.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`;

  const toggleIsland = (name: string) => {
    setExpandedIslands((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  const themeClass = isDarkTheme ? '' : 'light-theme';
  const fullscreenClass = fullscreen ? 'fullscreen' : '';

  return (
    <div className={`monitor-dashboard ${themeClass} ${fullscreenClass}`}>
      <div className="md-page">
        {/* 主布局 - 移除重复头部，直接显示内容 */}
        <section className="md-layout">
          {/* Left Column */}
          <div className="md-stack">
            {/* KPI Card */}
            <KPICard
              loading={loadingOverview}
              running={overview?.kpi.running ?? 0}
              waiting={overview?.kpi.waiting ?? 0}
              alarm={overview?.kpi.alarm ?? 0}
              oeeAvg={overview?.kpi.oeeAvg ?? 0}
            />

            {/* Islands Overview */}
            <IslandsCard
              loading={loadingOverview}
              islands={sortedOverviewIslands}
              devicesByIsland={devicesByIsland}
              expandedIslands={expandedIslands}
              onToggle={toggleIsland}
              isFullscreen={fullscreen}
            />

            {/* Device Table */}
            <DeviceTableCard
              loading={loadingDevices}
              devices={devices ?? []}
              plannedByIslandId={plannedByIslandId}
              deviceIdToIslandId={deviceIdToIslandId}
              islandNameToId={islandNameToId}
            />
          </div>

          {/* Right Column - Status Distribution - 显示所有设备 */}
          <div className="md-stack">
            <StatusDistributionCard
              loading={loadingDevices}
              devices={devices ?? []}
            />
          </div>
        </section>
      </div>
    </div>
  );
};

// KPI Card Component
interface KPICardProps {
  loading: boolean;
  running: number;
  waiting: number;
  alarm: number;
  oeeAvg: number;
}

const KPICard: React.FC<KPICardProps> = ({ loading, running, waiting, alarm, oeeAvg }) => {
  if (loading) {
    return (
      <div className="md-card md-card-kpi">
        <h2>核心指标</h2>
        <div className="md-loading">加载中...</div>
      </div>
    );
  }

  return (
    <div className="md-card md-card-kpi">
      <h2>核心指标</h2>
      <div className="md-kpi-grid">
        <div className="md-kpi">
          <div className="label">运行设备</div>
          <div className="value accent-running">{running}</div>
        </div>
        <div className="md-kpi">
          <div className="label">待机设备</div>
          <div className="value accent-waiting">{waiting}</div>
        </div>
        <div className="md-kpi">
          <div className="label">报警设备</div>
          <div className="value accent-alarm">{alarm}</div>
        </div>
        <div className="md-kpi">
          <div className="label">平均 OEE</div>
          <div className="value accent-oee">{(oeeAvg * 100).toFixed(1)}%</div>
        </div>
      </div>
    </div>
  );
};

// Islands Card Component
interface IslandsCardProps {
  loading: boolean;
  islands: IslandSummary[];
  devicesByIsland: Map<string, Device[]>;
  expandedIslands: Set<string>;
  onToggle: (name: string) => void;
  isFullscreen?: boolean;
  carouselIntervalMs?: number;
}

const IslandsCard: React.FC<IslandsCardProps> = ({
  loading,
  islands,
  devicesByIsland,
  expandedIslands,
  onToggle,
  isFullscreen = false,
  carouselIntervalMs = 30000,
}) => {
  const { filters } = useStore();
  const rangeFromMs = filters.from.getTime();
  const rangeToMs = Math.min(filters.to.getTime(), Date.now());
  const islandGridRef = useRef<HTMLDivElement>(null);
  const [islandPaused, setIslandPaused] = useState(false);

  // 全屏模式下工艺岛自动垂直轮播
  useEffect(() => {
    if (!isFullscreen || loading || islands.length === 0 || islandPaused) return;
    const container = islandGridRef.current;
    if (!container) return;
    // 只在内容溢出时才轮播
    if (container.scrollHeight <= container.clientHeight) return;
    const step = 1; // 每次滚动1px
    const intervalMs = 30; // 30ms一帧，约33fps平滑滚动
    const timer = setInterval(() => {
      if (!container) return;
      container.scrollTop += step;
      // 到底后回到顶部
      if (container.scrollTop + container.clientHeight >= container.scrollHeight) {
        setTimeout(() => { if (container) container.scrollTop = 0; }, carouselIntervalMs / 2);
        clearInterval(timer);
      }
    }, intervalMs);
    return () => clearInterval(timer);
  }, [isFullscreen, loading, islands.length, islandPaused, carouselIntervalMs]);

  if (loading) {
    return (
      <div className="md-card md-card-islands">
        <h2>工艺岛概览</h2>
        <div className="md-loading">加载中...</div>
      </div>
    );
  }

  return (
    <div
      className="md-card md-card-islands"
      onMouseEnter={() => isFullscreen && setIslandPaused(true)}
      onMouseLeave={() => isFullscreen && setIslandPaused(false)}
    >
      <h2>工艺岛概览</h2>
      <div className={`md-island-grid ${isFullscreen ? 'md-island-grid-carousel' : ''}`} ref={islandGridRef}>
        {islands.map((island) => {
          const isOpen = expandedIslands.has(island.islandName);
          const islandDevices = devicesByIsland.get(island.islandName) ?? [];
          const validIslandDevices = islandDevices.filter((dev) => isCountableStatus(dev.status));
          const hasDeviceDetails = islandDevices.length > 0;
          const runningCount = hasDeviceDetails
            ? validIslandDevices.filter((dev) => normalizeStatus(dev.status) === 'running').length
            : island.running;
          const waitingCount = hasDeviceDetails
            ? validIslandDevices.filter((dev) => normalizeStatus(dev.status) === 'waiting').length
            : island.waiting;
          const alarmCount = hasDeviceDetails
            ? validIslandDevices.filter((dev) => normalizeStatus(dev.status) === 'alarm').length
            : island.alarm;
          const totalCount = hasDeviceDetails ? islandDevices.length : island.devices;
          const totalForPct = hasDeviceDetails ? validIslandDevices.length : island.devices;
          const total = Math.max(totalForPct, 1);
          const runningPct = Math.round((runningCount / total) * 100);
          const waitingPct = Math.round((waitingCount / total) * 100);
          const alarmPct = Math.round((alarmCount / total) * 100);

          return (
            <div
              key={island.islandName}
              className={`md-island-group ${isOpen ? 'expanded' : ''}`}
            >
              <div
                className="md-island-toggle"
                onClick={() => onToggle(island.islandName)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') onToggle(island.islandName); }}
              >
                <div className="md-island">
                  <div>
                    <div className="name">{island.islandName}</div>
                    <div className="meta">设备 {totalCount} · OEE {(island.avgOEE * 100).toFixed(0)}%</div>
                  </div>
                  {/* 状态分布条 - 显示三种状态 */}
                  <div className="md-bars">
                    <div className="md-bar md-bar-stacked">
                      <span style={{ width: `${runningPct}%`, background: 'var(--md-accent-1)' }} title={`运行 ${runningCount}`} />
                      <span style={{ width: `${waitingPct}%`, background: 'var(--md-accent-2)' }} title={`待机 ${waitingCount}`} />
                      <span style={{ width: `${alarmPct}%`, background: 'var(--md-accent-3)' }} title={`报警 ${alarmCount}`} />
                    </div>
                    <div className="meta md-island-status-row" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                      <span className="md-status-label running" style={{ color: '#16fa24', background: 'rgba(22,250,36,0.15)' }}>运行 {runningCount}</span>
                      <span className="md-status-label waiting" style={{ color: '#fabe23', background: 'rgba(250,190,35,0.15)' }}>待机 {waitingCount}</span>
                      <span className="md-status-label alarm" style={{ color: '#fa2518', background: 'rgba(250,37,24,0.15)' }}>报警 {alarmCount}</span>
                      <span className="md-chevron" style={{ marginLeft: 'auto', color: 'var(--md-ink-2)', borderColor: 'var(--md-stroke)' }}>{isOpen ? '−' : '+'}</span>
                    </div>
                  </div>
                </div>
              </div>
              {isOpen && (
                <div className="md-island-devices">
                  {islandDevices.map((dev) => (
                    <div key={dev.deviceId} className="md-device-row">
                      <div>
                        {dev.deviceName} <small>{getStatusText(dev.status)}</small>
                      </div>
                      <span className={`md-status-pill ${getPillClass(dev.status)}`}>
                        {getStatusText(dev.status)}
                      </span>
                      <small>
                        {isCountableStatus(dev.status)
                          ? formatDuration(getDisplayDurationMinutes(dev.statusDurationMinutes, dev.statusSince, rangeFromMs, rangeToMs))
                          : '-'}
                      </small>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};


// Device Table Card Component - 自动滚动轮播
interface DeviceTableCardProps {
  loading: boolean;
  devices: Device[];
  plannedByIslandId: Map<number, number>;
  deviceIdToIslandId: Map<number, number>;
  islandNameToId: Map<string, number>;
}

const SCROLL_INTERVAL_MS = 3000; // 每3秒滚动一行
const VISIBLE_ROWS = 8; // 可见行数

const DeviceTableCard: React.FC<DeviceTableCardProps> = ({
  loading,
  devices,
  plannedByIslandId,
  deviceIdToIslandId,
  islandNameToId,
}) => {
  const { filters } = useStore();
  const [scrollIndex, setScrollIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [selectedDevice, setSelectedDevice] = useState<{ id: number; name: string } | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const scrollIndexRef = useRef(0);
  const prevDeviceIdsRef = useRef<number[]>([]);
  const rangeFromMs = filters.from.getTime();
  const rangeToMs = Math.min(filters.to.getTime(), Date.now());
  const getPlannedNumber = (dev: Device): string => {
    const islandIdFromDevice = deviceIdToIslandId.get(dev.deviceId);
    const islandIdFromName = dev.islandName ? islandNameToId.get(dev.islandName) : undefined;
    const islandId = islandIdFromDevice ?? islandIdFromName;
    if (islandId === undefined) return '';
    const planned = plannedByIslandId.get(islandId);
    if (planned === undefined || planned === null || Number.isNaN(planned)) return '';
    return Number.isInteger(planned) ? `${planned}` : `${planned}`;
  };
  const getDisplayOEE = (dev: Device): string => {
    if (!isCountableStatus(dev.status)) {
      return '-';
    }
    const oee = Number(dev.oee);
    if (!Number.isFinite(oee)) {
      return '-';
    }
    return `${(oee * 100).toFixed(0)}%`;
  };

  useEffect(() => {
    scrollIndexRef.current = scrollIndex;
  }, [scrollIndex]);

  // 当数据刷新导致设备顺序变化时，尽量保持当前顶部设备不变
  useEffect(() => {
    const ids = devices.map((d) => d.deviceId);
    const prevIds = prevDeviceIdsRef.current;
    const maxIndex = Math.max(0, ids.length - VISIBLE_ROWS);

    if (prevIds.length > 0) {
      const sameOrder = ids.length === prevIds.length && ids.every((id, i) => id === prevIds[i]);
      if (!sameOrder) {
        const prevTopId = prevIds[Math.min(scrollIndexRef.current, prevIds.length - 1)];
        const nextIndex = prevTopId != null ? ids.indexOf(prevTopId) : -1;
        if (nextIndex >= 0) {
          if (nextIndex !== scrollIndexRef.current) {
            setScrollIndex(Math.min(nextIndex, maxIndex));
          }
        } else if (scrollIndexRef.current > maxIndex) {
          setScrollIndex(maxIndex);
        }
      } else if (scrollIndexRef.current > maxIndex) {
        setScrollIndex(maxIndex);
      }
    } else if (scrollIndexRef.current > maxIndex) {
      setScrollIndex(maxIndex);
    }

    prevDeviceIdsRef.current = ids;
  }, [devices]);

  // 自动滚动逻辑
  useEffect(() => {
    if (loading || devices.length <= VISIBLE_ROWS || isPaused) return;

    const timer = setInterval(() => {
      setScrollIndex((prev) => {
        const maxIndex = Math.max(0, devices.length - VISIBLE_ROWS);
        return prev >= maxIndex ? 0 : prev + 1;
      });
    }, SCROLL_INTERVAL_MS);

    return () => clearInterval(timer);
  }, [loading, devices.length, isPaused]);

  // 平滑滚动效果
  useEffect(() => {
    if (scrollContainerRef.current) {
      const rowHeight = 44; // 每行高度（与CSS保持一致）
      scrollContainerRef.current.scrollTo({
        top: scrollIndex * rowHeight,
        behavior: 'smooth',
      });
    }
  }, [scrollIndex, devices.length]);

  if (loading && devices.length === 0) {
    return (
      <div className="md-card md-card-devices">
        <h2>设备状态（监控时间范围）</h2>
        <div className="md-loading">加载中...</div>
      </div>
    );
  }

  return (
    <div
      className="md-card md-card-devices"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
    >
      <h2>
        设备状态（监控时间范围）
        {devices.length > VISIBLE_ROWS && (
          <span className="md-scroll-indicator">
            {isPaused ? '暂停' : '自动轮播中'}
          </span>
        )}
      </h2>
      <table className="md-device-table">
        <colgroup>
          <col className="md-col-device" />
          <col className="md-col-island" />
          <col className="md-col-status" />
          <col className="md-col-duration" />
          <col className="md-col-oee" />
          <col className="md-col-plan" />
          <col className="md-col-workorder" />
          <col className="md-col-history" />
        </colgroup>
        <thead>
          <tr>
            <th>设备</th>
            <th>工艺岛</th>
            <th>状态</th>
            <th>持续(分钟)</th>
            <th className="md-col-center">OEE</th>
            <th className="md-col-center">预计投产</th>
            <th className="md-col-center">工单</th>
            <th className="md-col-center md-col-history">历史运行状态</th>
          </tr>
        </thead>
      </table>
      <div
        ref={scrollContainerRef}
        className="md-device-table-scroll"
        style={{ maxHeight: `${VISIBLE_ROWS * 44}px`, overflow: 'hidden' }}
      >
        <table className="md-device-table">
          <colgroup>
            <col className="md-col-device" />
            <col className="md-col-island" />
            <col className="md-col-status" />
            <col className="md-col-duration" />
            <col className="md-col-oee" />
            <col className="md-col-plan" />
            <col className="md-col-workorder" />
            <col className="md-col-history" />
          </colgroup>
          <tbody>
            {devices.map((dev) => (
              <tr key={dev.deviceId}>
                <td>{dev.deviceName}</td>
                <td>{dev.islandName || '-'}</td>
                <td>
                  <span className={`md-status-pill ${getPillClass(normalizeStatus(dev.status))}`}>
                    {getStatusText(dev.status)}
                  </span>
                </td>
                <td>
                  {isCountableStatus(dev.status)
                    ? `${getDisplayDurationMinutes(dev.statusDurationMinutes, dev.statusSince, rangeFromMs, rangeToMs)} 分钟`
                    : '-'}
                </td>
                <td className="md-col-center">{getDisplayOEE(dev)}</td>
                <td className="md-col-center">{getPlannedNumber(dev)}</td>
                <td className="md-col-center">{dev.workOrderCount}</td>
                <td className="md-col-center md-col-history">
                  <button
                    className="md-history-btn"
                    onClick={() => setSelectedDevice({ id: dev.deviceId, name: dev.deviceName })}
                    type="button"
                    title="查看趋势"
                    aria-label={`查看 ${dev.deviceName} 历史运行趋势`}
                  >
                    <HistoryTrendIcon />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {selectedDevice && (
        <DeviceStatusModal
          deviceId={selectedDevice.id}
          deviceName={selectedDevice.name}
          from={filters.from}
          to={filters.to}
          onClose={() => setSelectedDevice(null)}
        />
      )}
    </div>
  );
};

// Status Distribution Card Component - 使用真实时间线数据
interface StatusDistributionCardProps {
  loading: boolean;
  devices: Device[];
}

// 状态颜色映射
const statusColorMap: Record<string, string> = {
  running: 'var(--md-accent-1)',
  waiting: 'var(--md-accent-2)',
  alarm: 'var(--md-accent-3)',
};

// 格式化时间
const formatTimeShort = (dateStr: string): string => {
  const d = new Date(dateStr);
  return d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
};

const TIMELINE_VISIBLE_ROWS = 10; // 可见行数
const PIE_DEVICES_PER_PAGE = 3; // 每页显示3个饼图

const StatusDistributionCard: React.FC<StatusDistributionCardProps> = ({ loading, devices }) => {
  const { filters, schedule } = useStore();
  const deviceIds = useMemo(() => devices.map(d => d.deviceId), [devices]);
  const { data: timelinesData, isLoading: loadingTimelines } = useMultipleDeviceTimelines(deviceIds);

  // 从配置获取轮播周期（秒），默认30秒
  const carouselIntervalMs = (schedule.carouselIntervalSeconds ?? 30) * 1000;

  // 时间线自动滚动状态
  const [scrollIndex, setScrollIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const scrollIndexRef = useRef(0);
  const prevTimelineDeviceIdsRef = useRef<number[]>([]);

  // 饼图翻页状态 - 当前页索引
  const [piePageIndex, setPiePageIndex] = useState(0);
  const [piePaused, setPiePaused] = useState(false);
  const totalPiePages = Math.ceil(devices.length / PIE_DEVICES_PER_PAGE);

  // 状态日历视图状态
  const CALENDAR_VISIBLE_ROWS = 5; // 默认显示5个设备
  const [calendarDays, setCalendarDays] = useState(7);
  const [calendarFromDate, setCalendarFromDate] = useState<string | undefined>(undefined);
  const [calendarToDate, setCalendarToDate] = useState<string | undefined>(undefined);
  const [calendarPaused, setCalendarPaused] = useState(false);
  const [highlightedCell, setHighlightedCell] = useState<{ row: number; col: number }>({ row: 0, col: 0 });
  const [calendarScrollIndex, setCalendarScrollIndex] = useState(0);
  const calendarScrollRef = useRef<HTMLDivElement>(null);
  const { data: calendarData, isLoading: loadingCalendar } = useStatusCalendar({
    fromDate: calendarFromDate,
    toDate: calendarToDate,
    days: calendarDays,
  });

  // 日历详情弹窗状态
  const [calendarDetailModal, setCalendarDetailModal] = useState<{
    visible: boolean;
    deviceId: number;
    deviceName: string;
    date: string;
    data: { running: number; waiting: number; alarm: number };
  }>({ visible: false, deviceId: 0, deviceName: '', date: '', data: { running: 0, waiting: 0, alarm: 0 } });
  const [modalFromDate, setModalFromDate] = useState<string>('');
  const [modalToDate, setModalToDate] = useState<string>('');
  const [modalScrollOffset, setModalScrollOffset] = useState(0);
  const modalChartRef = useRef<HTMLDivElement>(null);

  // 计算时间范围总时长（分钟）
  const totalDurationMinutes = useMemo(() => {
    return (filters.to.getTime() - filters.from.getTime()) / (1000 * 60);
  }, [filters.from, filters.to]);

  // 悬浮提示状态
  const [tooltip, setTooltip] = useState<{
    visible: boolean;
    x: number;
    y: number;
    content: string;
  }>({ visible: false, x: 0, y: 0, content: '' });

  useEffect(() => {
    scrollIndexRef.current = scrollIndex;
  }, [scrollIndex]);

  // 数据刷新时保持时间线滚动位置不跳回首行
  useEffect(() => {
    const ids = devices.map((d) => d.deviceId);
    const prevIds = prevTimelineDeviceIdsRef.current;
    const maxIndex = Math.max(0, ids.length - TIMELINE_VISIBLE_ROWS);

    if (prevIds.length > 0) {
      const sameOrder = ids.length === prevIds.length && ids.every((id, i) => id === prevIds[i]);
      if (!sameOrder) {
        const prevTopId = prevIds[Math.min(scrollIndexRef.current, prevIds.length - 1)];
        const nextIndex = prevTopId != null ? ids.indexOf(prevTopId) : -1;
        if (nextIndex >= 0) {
          if (nextIndex !== scrollIndexRef.current) {
            setScrollIndex(Math.min(nextIndex, maxIndex));
          }
        } else if (scrollIndexRef.current > maxIndex) {
          setScrollIndex(maxIndex);
        }
      } else if (scrollIndexRef.current > maxIndex) {
        setScrollIndex(maxIndex);
      }
    } else if (scrollIndexRef.current > maxIndex) {
      setScrollIndex(maxIndex);
    }

    prevTimelineDeviceIdsRef.current = ids;
  }, [devices]);

  // 当设备数量变化时，保持饼图页码有效范围
  useEffect(() => {
    if (totalPiePages <= 0) {
      if (piePageIndex !== 0) setPiePageIndex(0);
      return;
    }
    if (piePageIndex > totalPiePages - 1) {
      setPiePageIndex(totalPiePages - 1);
    }
  }, [totalPiePages, piePageIndex]);

  // 日历数据变化时，保持高亮位置不越界
  useEffect(() => {
    if (!calendarData) return;
    const maxRow = Math.max(0, (calendarData.devices?.length || 0) - 1);
    const maxCol = Math.max(0, (calendarData.dates?.length || 0) - 1);
    setHighlightedCell((prev) => ({
      row: Math.min(prev.row, maxRow),
      col: Math.min(prev.col, maxCol),
    }));
  }, [calendarData?.devices?.length, calendarData?.dates?.length]);

  // 时间线自动滚动逻辑（使用配置的轮播周期）
  useEffect(() => {
    if (loading || loadingTimelines || devices.length <= TIMELINE_VISIBLE_ROWS || isPaused) return;

    const timer = setInterval(() => {
      setScrollIndex((prev) => {
        const maxIndex = Math.max(0, devices.length - TIMELINE_VISIBLE_ROWS);
        return prev >= maxIndex ? 0 : prev + 1;
      });
    }, carouselIntervalMs);

    return () => clearInterval(timer);
  }, [loading, loadingTimelines, devices.length, isPaused, carouselIntervalMs]);

  // 平滑滚动效果
  useEffect(() => {
    if (scrollContainerRef.current) {
      const rowHeight = 28; // 每行高度
      scrollContainerRef.current.scrollTo({
        top: scrollIndex * rowHeight,
        behavior: 'smooth',
      });
    }
  }, [scrollIndex, devices.length]);

  // 饼图自动轮播逻辑（使用配置的轮播周期）
  // 饼图翻页自动轮播逻辑（使用配置的轮播周期）
  useEffect(() => {
    if (loading || loadingTimelines || totalPiePages <= 1 || piePaused) return;

    const timer = setInterval(() => {
      setPiePageIndex((prev) => {
        return prev >= totalPiePages - 1 ? 0 : prev + 1;
      });
    }, carouselIntervalMs);

    return () => clearInterval(timer);
  }, [loading, loadingTimelines, totalPiePages, piePaused, carouselIntervalMs]);

  // 日历单元格高亮轮播逻辑 + 行滚动轮播
  useEffect(() => {
    if (loading || !calendarData || calendarPaused) return;
    const totalRows = calendarData.devices?.length || 0;
    const totalCols = calendarData.dates?.length || 0;
    if (totalRows === 0 || totalCols === 0) return;

    const timer = setInterval(() => {
      setHighlightedCell((prev) => {
        let nextCol = prev.col + 1;
        let nextRow = prev.row;
        if (nextCol >= totalCols) {
          nextCol = 0;
          nextRow = nextRow + 1;
          if (nextRow >= totalRows) {
            nextRow = 0;
          }
        }
        // 当高亮行超出可见范围时，滚动到该行
        if (nextRow >= calendarScrollIndex + CALENDAR_VISIBLE_ROWS) {
          setCalendarScrollIndex(nextRow - CALENDAR_VISIBLE_ROWS + 1);
        } else if (nextRow < calendarScrollIndex) {
          setCalendarScrollIndex(nextRow);
        }
        return { row: nextRow, col: nextCol };
      });
    }, 2000); // 每2秒切换一个单元格

    return () => clearInterval(timer);
  }, [loading, calendarData, calendarPaused, calendarScrollIndex]);

  // 日历滚动效果
  useEffect(() => {
    if (calendarScrollRef.current) {
      const rowHeight = 46; // 每行高度
      const rowGap = 2; // 行间距
      const scrollOffset = calendarScrollIndex * (rowHeight + rowGap);
      calendarScrollRef.current.scrollTo({
        top: scrollOffset,
        behavior: 'smooth',
      });
    }
  }, [calendarScrollIndex]);

  // 计算每个设备的状态时间分布（用于饼图）
  const devicePieData = useMemo(() => {
    return devices.map(dev => {
      const timeline = timelinesData?.find(tl => tl?.deviceId === dev.deviceId);
      const segments = timeline?.timeline || [];

      let running = 0, waiting = 0, alarm = 0;

      if (segments.length === 0) {
        // 没有时间线数据，不分配任何状态（空状态，不渲染）
      } else {
        segments.forEach(seg => {
          const status = normalizeStatus(seg.status);
          const duration = seg.durationMinutes || 0;
          switch (status) {
            case 'running': running += duration; break;
            case 'waiting': waiting += duration; break;
            case 'alarm': alarm += duration; break;
          }
        });
      }

      const total = running + waiting + alarm || 1;

      // 生成 conic-gradient 和扇形位置信息
      let angle = 0;
      const gradientSegments: string[] = [];
      // 存储每个扇形的角度范围，用于定位百分比文字
      const slices: { status: string; startAngle: number; endAngle: number; pct: number }[] = [];

      if (running > 0) {
        const pct = (running / total) * 100;
        const endAngle = angle + pct * 3.6;
        gradientSegments.push(`var(--md-accent-1) ${angle}deg ${endAngle}deg`);
        slices.push({ status: 'running', startAngle: angle, endAngle, pct });
        angle = endAngle;
      }
      if (waiting > 0) {
        const pct = (waiting / total) * 100;
        const endAngle = angle + pct * 3.6;
        gradientSegments.push(`var(--md-accent-2) ${angle}deg ${endAngle}deg`);
        slices.push({ status: 'waiting', startAngle: angle, endAngle, pct });
        angle = endAngle;
      }
      if (alarm > 0) {
        const pct = (alarm / total) * 100;
        const endAngle = angle + pct * 3.6;
        gradientSegments.push(`var(--md-accent-3) ${angle}deg ${endAngle}deg`);
        slices.push({ status: 'alarm', startAngle: angle, endAngle, pct });
        angle = endAngle;
      }

      return {
        deviceId: dev.deviceId,
        deviceName: dev.deviceName,
        gradient: gradientSegments.length > 0
          ? `conic-gradient(${gradientSegments.join(', ')})`
          : 'var(--md-accent-2)',
        slices, // 扇形位置信息
        stats: {
          running: { minutes: running, pct: (running / total) * 100 },
          waiting: { minutes: waiting, pct: (waiting / total) * 100 },
          alarm: { minutes: alarm, pct: (alarm / total) * 100 },
        }
      };
    });
  }, [devices, timelinesData, totalDurationMinutes]);

  // 建立设备ID到时间线的映射
  const timelineMap = useMemo(() => {
    const map = new Map<number, DeviceTimeline>();
    if (timelinesData) {
      timelinesData.forEach((tl) => {
        if (tl && tl.deviceId) {
          map.set(tl.deviceId, tl);
        }
      });
    }
    return map;
  }, [timelinesData]);

  // 加载状态 - 仅在无可用数据时显示，避免轮播状态重置
  const showLoading = (loading && devices.length === 0) || (loadingTimelines && (!timelinesData || timelinesData.length === 0));
  if (showLoading) {
    return (
      <div className="md-card md-card-status-distribution">
        <h2>状态分布（时间线）</h2>
        <div className="md-loading">加载中...</div>
      </div>
    );
  }

  // 计算 tooltip 位置，确保不超出视口边界
  const calculateTooltipPosition = (clientX: number, clientY: number) => {
    const tooltipWidth = 180; // 估计的 tooltip 宽度
    const tooltipHeight = 120; // 估计的 tooltip 高度
    const offset = 12; // 鼠标偏移量

    let x = clientX + offset;
    let y = clientY + offset;

    // 检查右边界
    if (x + tooltipWidth > window.innerWidth) {
      x = clientX - tooltipWidth - offset;
    }
    // 检查下边界
    if (y + tooltipHeight > window.innerHeight) {
      y = clientY - tooltipHeight - offset;
    }
    // 确保不超出左边界和上边界
    x = Math.max(10, x);
    y = Math.max(10, y);

    return { x, y };
  };

  const handleSegmentHover = (
    e: React.MouseEvent,
    segment: TimelineSegment,
    deviceName: string
  ) => {
    const startStr = formatTimeShort(segment.startTime);
    const endStr = segment.endTime ? formatTimeShort(segment.endTime) : '进行中';
    const statusText = getStatusText(segment.status);
    const { x, y } = calculateTooltipPosition(e.clientX, e.clientY);
    setTooltip({
      visible: true,
      x,
      y,
      content: `${deviceName}\n状态: ${statusText}\n开始: ${startStr}\n结束: ${endStr}\n持续: ${segment.durationMinutes} 分钟`,
    });
  };

  const handleSegmentMove = (e: React.MouseEvent) => {
    if (tooltip.visible) {
      const { x, y } = calculateTooltipPosition(e.clientX, e.clientY);
      setTooltip({ ...tooltip, x, y });
    }
  };

  const handleSegmentLeave = () => {
    setTooltip({ ...tooltip, visible: false });
  };

  // 饼图行高（固定值，确保整行滚动）
  const PIE_ROW_HEIGHT = 90;

  return (
    <div className="md-card md-card-status-distribution">
      <h2>状态分布</h2>

      {/* 状态图例 - 放在顶部 */}
      <div className="md-legend md-legend-top">
        <span><i style={{ background: 'var(--md-accent-1)' }} />运行</span>
        <span><i style={{ background: 'var(--md-accent-2)' }} />待机</span>
        <span><i style={{ background: 'var(--md-accent-3)' }} />报警</span>
      </div>

      {/* 三个区域均分高度的容器 */}
      <div className="md-status-content">
        {/* 设备状态表格区域 */}
        <div
          className="md-status-table-section"
          onMouseEnter={() => setIsPaused(true)}
          onMouseLeave={() => setIsPaused(false)}
        >
          <div className="md-status-table-header">
            <span className="md-status-table-title">设备状态统计</span>
            <span className="md-status-table-info">
              {isPaused ? '暂停' : '轮播中'} | {formatTimeShort(filters.from.toISOString())} - {formatTimeShort(filters.to.toISOString())}
            </span>
          </div>
          <div
            ref={scrollContainerRef}
            className="md-status-table-scroll"
          >
            <table className="md-status-table">
              <tbody>
                {devices.map((dev) => {
                  const pieData = devicePieData.find(p => p.deviceId === dev.deviceId);
                  const stats = pieData?.stats || {
                    running: { minutes: 0, pct: 0 },
                    waiting: { minutes: 0, pct: 0 },
                    alarm: { minutes: 0, pct: 0 },
                  };

                  return (
                    <tr key={dev.deviceId} className="md-status-table-row">
                      {/* 第一列：设备编号 */}
                      <td className="md-status-table-device">
                        <span className="md-device-code">{dev.deviceName}</span>
                      </td>
                      {/* 第二列：状态直方图 */}
                      <td className="md-status-table-bars">
                        <div className="md-horizontal-bars">
                          {/* 运行时长条 */}
                          <div className="md-h-bar-row">
                            <div
                              className="md-h-bar"
                              style={{
                                width: `${Math.max(stats.running.pct, 0)}%`,
                                background: 'var(--md-accent-1)'
                              }}
                            >
                              {stats.running.minutes > 0 && (
                                <span className="md-h-bar-label">{Math.round(stats.running.minutes)}</span>
                              )}
                            </div>
                          </div>
                          {/* 待机时长条 */}
                          <div className="md-h-bar-row">
                            <div
                              className="md-h-bar"
                              style={{
                                width: `${Math.max(stats.waiting.pct, 0)}%`,
                                background: 'var(--md-accent-2)'
                              }}
                            >
                              {stats.waiting.minutes > 0 && (
                                <span className="md-h-bar-label">{Math.round(stats.waiting.minutes)}</span>
                              )}
                            </div>
                          </div>
                          {/* 报警时长条 */}
                          <div className="md-h-bar-row">
                            <div
                              className="md-h-bar"
                              style={{
                                width: `${Math.max(stats.alarm.pct, 0)}%`,
                                background: 'var(--md-accent-3)'
                              }}
                            >
                              {stats.alarm.minutes > 0 && (
                                <span className="md-h-bar-label">{Math.round(stats.alarm.minutes)}</span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* 设备状态饼图 - 每页显示3个设备，左右翻页带动画 */}
        <div
          className="md-device-pies-section"
          onMouseEnter={() => setPiePaused(true)}
          onMouseLeave={() => setPiePaused(false)}
        >
          <div className="md-device-pies-header">
            <div className="md-pies-header-left">
              <span>设备状态分布</span>
              {/* 状态图例 - 与条形图区域一致 */}
              <div className="md-legend md-legend-inline">
                <span><i style={{ background: 'var(--md-accent-1)' }} />运行</span>
                <span><i style={{ background: 'var(--md-accent-2)' }} />待机</span>
                <span><i style={{ background: 'var(--md-accent-3)' }} />报警</span>
              </div>
            </div>
            <span className="md-scroll-indicator">
              ({piePageIndex + 1}/{totalPiePages}) {piePaused ? '暂停' : '轮播中'}
            </span>
          </div>
          <div className="md-device-pies-grid" key={`pie-page-${piePageIndex}`}>
            {devicePieData
              .slice(piePageIndex * PIE_DEVICES_PER_PAGE, (piePageIndex + 1) * PIE_DEVICES_PER_PAGE)
              .map((pie, idx) => {
                // 多层环形进度条参数
                const size = 160;
                const cx = size / 2;
                const cy = size / 2;
                const strokeWidth = 5; // 环的粗细
                const gap = 2; // 环之间的间隙
                const baseRadius = 72; // 最外层环的半径

                // 状态配置（从外到内：运行、待机、报警）- 使用CSS变量保持颜色一致
                const statusConfig = [
                  { key: 'running', label: '运行', color: 'var(--md-accent-1)', pct: pie.stats.running.pct },
                  { key: 'waiting', label: '待机', color: 'var(--md-accent-2)', pct: pie.stats.waiting.pct },
                  { key: 'alarm', label: '报警', color: 'var(--md-accent-3)', pct: pie.stats.alarm.pct },
                ];

                // 计算环形弧路径（从顶部12点钟方向开始，顺时针）
                const getArcPath = (radius: number, pct: number) => {
                  if (pct <= 0) return '';
                  if (pct >= 100) {
                    // 完整圆环
                    return `M ${cx} ${cy - radius} A ${radius} ${radius} 0 1 1 ${cx - 0.001} ${cy - radius}`;
                  }
                  const angle = (pct / 100) * 360;
                  const endRad = ((angle - 90) * Math.PI) / 180;
                  const endX = cx + radius * Math.cos(endRad);
                  const endY = cy + radius * Math.sin(endRad);
                  const largeArc = angle > 180 ? 1 : 0;
                  return `M ${cx} ${cy - radius} A ${radius} ${radius} 0 ${largeArc} 1 ${endX} ${endY}`;
                };

                return (
                  <div
                    key={pie.deviceId}
                    className="md-device-pie-item md-pie-animate"
                    style={{ animationDelay: `${idx * 0.1}s` }}
                    title={`${pie.deviceName}\n运行: ${pie.stats.running.pct.toFixed(1)}%\n待机: ${pie.stats.waiting.pct.toFixed(1)}%\n报警: ${pie.stats.alarm.pct.toFixed(1)}%`}
                  >
                    {/* 设备名称显示在图表上方 */}
                    <div className="md-device-pie-name-top">{pie.deviceName}</div>
                    {/* 环形图 */}
                    <div className="md-ring-chart-center">
                      <svg
                        width="100%"
                        height="100%"
                        viewBox={`0 0 ${size} ${size}`}
                        className="md-pie-svg"
                      >
                        {/* 绘制背景环（浅灰色底环） */}
                        {statusConfig.map((status, i) => {
                          const radius = baseRadius - i * (strokeWidth + gap);
                          return (
                            <circle
                              key={`bg-${status.key}`}
                              cx={cx}
                              cy={cy}
                              r={radius}
                              fill="none"
                              stroke="var(--md-stroke)"
                              strokeWidth={strokeWidth}
                              opacity={0.3}
                            />
                          );
                        })}
                        {/* 绘制进度环 */}
                        {statusConfig.map((status, i) => {
                          const radius = baseRadius - i * (strokeWidth + gap);
                          const path = getArcPath(radius, status.pct);
                          if (!path) return null;
                          return (
                            <path
                              key={`arc-${status.key}`}
                              d={path}
                              fill="none"
                              stroke={status.color}
                              strokeWidth={strokeWidth}
                              strokeLinecap="round"
                            />
                          );
                        })}
                      </svg>
                    </div>
                    {/* 底部水平图例 */}
                    <div className="md-ring-legend-bottom">
                      {statusConfig.map((status) => (
                        <div key={status.key} className="md-ring-legend-item-h">
                          <span className="md-ring-legend-dot" style={{ background: status.color }} />
                          <span className="md-ring-legend-pct">{status.pct.toFixed(0)}%</span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
          </div>
        </div>

        {/* 状态日历视图 - 显示所有设备的多天状态分布 */}
        <div
          className="md-status-calendar-section"
          onMouseEnter={() => setCalendarPaused(true)}
          onMouseLeave={() => setCalendarPaused(false)}
        >
          <div className="md-calendar-header">
            <span className="md-calendar-label">状态趋势（{calendarDays}天）</span>
            <div className="md-calendar-controls">
              <input
                type="date"
                className="md-calendar-date-input"
                value={calendarFromDate || ''}
                onChange={(e) => setCalendarFromDate(e.target.value || undefined)}
                placeholder="开始日期"
              />
              <span className="md-calendar-date-separator">-</span>
              <input
                type="date"
                className="md-calendar-date-input"
                value={calendarToDate || ''}
                onChange={(e) => setCalendarToDate(e.target.value || undefined)}
                placeholder="结束日期"
              />
            </div>
            <span className="md-carousel-indicator">
              {calendarPaused ? '暂停' : '轮播中'}
            </span>
          </div>
          {/* 固定表头 - 日期列 */}
          {calendarData?.devices && calendarData.devices.length > 0 && (
            <div className="md-calendar-header-row">
              <div className="md-calendar-device-header">设备</div>
              {calendarData.dates.map((date, colIdx) => (
                <div key={colIdx} className="md-calendar-date-header">
                  {date.slice(5)}
                </div>
              ))}
            </div>
          )}
          {/* 滚动区域 - 数据行 */}
          <div className="md-calendar-content" ref={calendarScrollRef}>
            {loadingCalendar && !calendarData ? (
              <div className="md-calendar-loading">加载中...</div>
            ) : calendarData?.devices && calendarData.devices.length > 0 ? (
              <div className="md-calendar-grid">
                {/* 数据行 - 每个设备一行 */}
                {calendarData.devices.map((device, rowIdx) => (
                  <div key={device.deviceId} className="md-calendar-row">
                    <div className="md-calendar-device-name">{device.deviceName}</div>
                    {calendarData.dates.map((date, colIdx) => {
                      const cellData = calendarData.data[rowIdx]?.[colIdx];
                      const isHighlighted = highlightedCell.row === rowIdx && highlightedCell.col === colIdx;
                      const running = cellData?.running || 0;
                      const waiting = cellData?.waiting || 0;
                      const alarm = cellData?.alarm || 0;

                      return (
                        <div
                          key={colIdx}
                          className={`md-calendar-cell ${isHighlighted ? 'highlighted' : ''}`}
                          title={`${date}\n${device.deviceName}\n运行: ${running.toFixed(1)}%\n待机: ${waiting.toFixed(1)}%\n报警: ${alarm.toFixed(1)}%`}
                          onClick={() => setCalendarDetailModal({
                            visible: true,
                            deviceId: device.deviceId,
                            deviceName: device.deviceName,
                            date: date,
                            data: cellData || { running: 0, waiting: 0, alarm: 0 }
                          })}
                        >
                          {/* 使用颜色占比填充单元格 */}
                          <div className="md-calendar-cell-fill">
                            {running > 0 && (
                              <div className="md-cell-segment running" style={{ width: `${running}%` }} />
                            )}
                            {waiting > 0 && (
                              <div className="md-cell-segment waiting" style={{ width: `${waiting}%` }} />
                            )}
                            {alarm > 0 && (
                              <div className="md-cell-segment alarm" style={{ width: `${alarm}%` }} />
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            ) : (
              <div className="md-calendar-no-data">暂无状态数据</div>
            )}
          </div>
          {/* 底部图例 */}
          <div className="md-calendar-legend">
            <span><i style={{ background: 'var(--md-accent-1)' }} />运行</span>
            <span><i style={{ background: 'var(--md-accent-2)' }} />待机</span>
            <span><i style={{ background: 'var(--md-accent-3)' }} />报警</span>
          </div>
        </div>
      </div> {/* 关闭 md-status-content */}

      {/* 悬浮提示 - 使用 Portal 渲染到 body，避免受父容器 transform/filter 影响 */}
      {tooltip.visible && createPortal(
        <div
          className="md-timeline-tooltip"
          style={{
            position: 'fixed',
            left: tooltip.x,
            top: tooltip.y,
            zIndex: 9999,
          }}
        >
          {tooltip.content.split('\n').map((line, i) => (
            <div key={i}>{line}</div>
          ))}
        </div>,
        document.body
      )}

      {/* 日历详情弹窗 */}
      {calendarDetailModal.visible && createPortal(
        <div className="md-calendar-modal-overlay" onClick={() => setCalendarDetailModal(prev => ({ ...prev, visible: false }))}>
          <div className="md-calendar-modal" onClick={(e) => e.stopPropagation()}>
            <div className="md-calendar-modal-header">
              <h3>{calendarDetailModal.deviceName} - 运行状态分布</h3>
              <button className="md-calendar-modal-close" onClick={() => setCalendarDetailModal(prev => ({ ...prev, visible: false }))}>×</button>
            </div>
            <div className="md-calendar-modal-body">
              {/* 时间范围和调整按钮 */}
              <div className="md-calendar-modal-time-row">
                <span className="md-calendar-modal-time-label">时间范围：</span>
                <span className="md-calendar-modal-time-value">
                  {modalFromDate || calendarDetailModal.date} 08:30 ~ {modalToDate || calendarDetailModal.date} 18:00
                </span>
                <div className="md-calendar-modal-time-controls">
                  <input
                    type="date"
                    className="md-calendar-modal-date-input"
                    value={modalFromDate || calendarDetailModal.date}
                    onChange={(e) => setModalFromDate(e.target.value)}
                  />
                  <span>~</span>
                  <input
                    type="date"
                    className="md-calendar-modal-date-input"
                    value={modalToDate || calendarDetailModal.date}
                    onChange={(e) => setModalToDate(e.target.value)}
                  />
                  <button className="md-calendar-modal-adjust-btn">调整时间</button>
                </div>
              </div>
              {/* 状态图例 - 使用硬编码颜色（Portal渲染在.monitor-dashboard外，CSS变量不可用） */}
              <div className="md-calendar-modal-legend">
                <span className="md-calendar-modal-legend-label">状态图例：</span>
                <span><i style={{ background: '#4ade80', display: 'inline-block', width: 12, height: 12, borderRadius: 2, verticalAlign: 'middle', marginRight: 4 }} />生产中</span>
                <span><i style={{ background: '#facc15', display: 'inline-block', width: 12, height: 12, borderRadius: 2, verticalAlign: 'middle', marginRight: 4 }} />待机</span>
                <span><i style={{ background: '#f87171', display: 'inline-block', width: 12, height: 12, borderRadius: 2, verticalAlign: 'middle', marginRight: 4 }} />报警</span>
              </div>
              {/* 柱状图区域 */}
              <div
                className="md-calendar-modal-chart"
                ref={modalChartRef}
                onMouseDown={(e) => {
                  const startX = e.clientX;
                  const startOffset = modalScrollOffset;
                  const onMouseMove = (moveEvent: MouseEvent) => {
                    const delta = startX - moveEvent.clientX;
                    setModalScrollOffset(Math.max(0, startOffset + delta));
                  };
                  const onMouseUp = () => {
                    document.removeEventListener('mousemove', onMouseMove);
                    document.removeEventListener('mouseup', onMouseUp);
                  };
                  document.addEventListener('mousemove', onMouseMove);
                  document.addEventListener('mouseup', onMouseUp);
                }}
              >
                {/* Y轴标签 */}
                <div className="md-calendar-modal-yaxis">
                  {[8, 7, 6, 5, 4, 3, 2, 1, 0].map(h => (
                    <div key={h} className="md-calendar-modal-yaxis-label">{h}h</div>
                  ))}
                </div>
                {/* 柱状图内容 */}
                <div className="md-calendar-modal-bars" style={{ transform: `translateX(-${modalScrollOffset}px)` }}>
                  {(() => {
                    // 计算显示的日期范围
                    const startDate = modalFromDate || calendarDetailModal.date;
                    const endDate = modalToDate || calendarDetailModal.date;
                    const dates: string[] = [];
                    const current = new Date(startDate);
                    const end = new Date(endDate);
                    while (current <= end) {
                      dates.push(current.toISOString().slice(0, 10));
                      current.setDate(current.getDate() + 1);
                    }
                    if (dates.length === 0) dates.push(calendarDetailModal.date);

                    // 获取每个日期的数据
                    return dates.map((date, idx) => {
                      // 查找该日期在calendarData中的数据
                      const dateIdx = calendarData?.dates?.indexOf(date) ?? -1;
                      const deviceIdx = calendarData?.devices?.findIndex(d => d.deviceId === calendarDetailModal.deviceId) ?? -1;
                      const dayData = dateIdx >= 0 && deviceIdx >= 0
                        ? calendarData?.data[deviceIdx]?.[dateIdx]
                        : (date === calendarDetailModal.date ? calendarDetailModal.data : null);

                      const running = dayData?.running || 0;
                      const waiting = dayData?.waiting || 0;
                      const alarm = dayData?.alarm || 0;

                      // 计算总高度百分比（所有状态加起来应该是100%）
                      const total = running + waiting + alarm;
                      const scale = total > 0 ? 100 / total : 0;

                      return (
                        <div key={idx} className="md-calendar-modal-bar-group">
                          <div className="md-calendar-modal-bar-stack">
                            {/* 从上往下堆叠：运行、待机、报警 */}
                            {running > 0 && (
                              <div className="md-calendar-modal-bar running" style={{ height: `${running * scale}%` }}>
                                <span className="md-calendar-modal-bar-label">{running.toFixed(0)}%</span>
                              </div>
                            )}
                            {waiting > 0 && (
                              <div className="md-calendar-modal-bar waiting" style={{ height: `${waiting * scale}%` }}>
                                <span className="md-calendar-modal-bar-label">{waiting.toFixed(0)}%</span>
                              </div>
                            )}
                            {alarm > 0 && (
                              <div className="md-calendar-modal-bar alarm" style={{ height: `${alarm * scale}%` }}>
                                <span className="md-calendar-modal-bar-label">{alarm.toFixed(0)}%</span>
                              </div>
                            )}
                          </div>
                          <div className="md-calendar-modal-bar-date">{date.slice(5)}</div>
                        </div>
                      );
                    });
                  })()}
                </div>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};

export default MonitorDashboard;
