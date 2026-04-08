import React, { useMemo, useEffect, useRef, useState } from 'react';
import { useDevices } from '../hooks/useDevices';
import { DeviceCard } from './DeviceCard';
import { DeviceCardV2 } from './DeviceCardV2';
import { DeviceRowItem } from './DeviceRowItem';
import { TimeFilter } from './TimeFilter';
import { DeviceFilter } from './DeviceFilter';
import { Device } from '../types';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { groupDevicesByProcess } from '../utils/island';
import { settingsApi, productionApi } from '../services/api';
import { useStore } from '../store/useStore';
import { IslandTableView } from './IslandTableView';


type ViewMode = 'cards' | 'table';
type CardStyle = 'v1' | 'v2' | 'horizontal';  // 卡片样式切换，新增横向模式

// Inline per-island filters (time + device) limited to devices in this island
const IslandInlineFilters: React.FC<{
  islandName: string;
  deviceOptions: Device[];
  onTimeChange: (from: Date, to: Date) => void;
}> = ({ islandName, deviceOptions, onTimeChange }) => {
  const { filters, setFilters } = useStore();
  const [timeOpen, setTimeOpen] = useState(false);
  const [devOpen, setDevOpen] = useState(false);
  const [tempFrom, setTempFrom] = useState<Date>(new Date(filters.from));
  const [tempTo, setTempTo] = useState<Date>(new Date(filters.to));
  const selected = filters.deviceIds || [];
  const islandIds = useMemo(() => deviceOptions.map(d => d.deviceId), [deviceOptions]);
  const selectedInIsland = useMemo(() => selected.filter(id => islandIds.includes(id)), [selected, islandIds]);

  const applyTime = () => {
    if (tempFrom >= tempTo) { alert('开始时间必须早于结束时间'); return; }
    if (tempTo > new Date()) { alert('结束时间不能超过当前时间'); return; }
    setFilters({ from: tempFrom, to: tempTo });
    onTimeChange(tempFrom, tempTo);
    setTimeOpen(false);
  };

  const toggleDevice = (id: number) => {
    const base = new Set(selected);
    if (base.has(id)) base.delete(id); else base.add(id);
    const next = Array.from(base);
    setFilters({ deviceIds: next });
  };

  const selectAllIsland = () => setFilters({ deviceIds: Array.from(new Set([...(filters.deviceIds||[]), ...islandIds])) });
  const clearIsland = () => setFilters({ deviceIds: (filters.deviceIds||[]).filter(id => !islandIds.includes(id)) });

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
      {/* Time picker trigger */}
      <div style={{ position: 'relative' }}>
        <button className="text-button" onClick={() => setTimeOpen(v => !v)}>时间</button>
        {timeOpen && (
          <div style={{ position: 'absolute', right: 0, top: '100%', zIndex: 50, background: '#fff', border: '1px solid var(--border)', borderRadius: 8, padding: 12, boxShadow: '0 6px 20px rgba(0,0,0,0.12)' }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 8, minWidth: 260 }}>
              <label style={{ fontSize: 12, color: '#666' }}>开始时间</label>
              <input type="datetime-local" value={new Date(tempFrom.getTime()-tempFrom.getTimezoneOffset()*60000).toISOString().slice(0,16)} onChange={(e)=>setTempFrom(new Date(e.target.value))} />
              <label style={{ fontSize: 12, color: '#666' }}>结束时间</label>
              <input type="datetime-local" value={new Date(tempTo.getTime()-tempTo.getTimezoneOffset()*60000).toISOString().slice(0,16)} onChange={(e)=>setTempTo(new Date(e.target.value))} />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button className="text-button" onClick={()=>setTimeOpen(false)}>取消</button>
                <button className="apply-btn" onClick={applyTime}>确定</button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Device picker trigger (limited to this island) */}
      <div style={{ position: 'relative' }}>
        <button className="text-button" onClick={() => setDevOpen(v => !v)}>设备</button>
        {devOpen && (
          <div style={{ position: 'absolute', right: 0, top: '100%', zIndex: 50, background: '#fff', border: '1px solid var(--border)', borderRadius: 8, padding: 12, boxShadow: '0 6px 20px rgba(0,0,0,0.12)', minWidth: 260 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <div style={{ fontSize: 12, color: '#666' }}>仅本岛设备（{selectedInIsland.length}/{islandIds.length}）</div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="text-button" onClick={selectAllIsland}>全选本岛</button>
                <button className="text-button" onClick={clearIsland}>清空本岛</button>
              </div>
            </div>
            <div style={{ maxHeight: 240, overflow: 'auto', display: 'grid', gap: 6 }}>
              {deviceOptions.map(d => (
                <label key={d.deviceId} style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                  <input type="checkbox" checked={(filters.deviceIds||[]).includes(d.deviceId)} onChange={()=>toggleDevice(d.deviceId)} />
                  <span>{d.deviceName}</span>
                </label>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export const IslandsPage: React.FC<{ hideFilters?: boolean; fullscreen?: boolean }> = ({ hideFilters = false, fullscreen = false }) => {
  const { data: devices, isLoading, error } = useDevices();
  const queryClient = useQueryClient();
  const [expanded, setExpanded] = React.useState<Record<string, boolean>>({});
  const { showMainFilters, defaultViewMode, cardStyle } = useStore();  // cardStyle 从 store 读取
  const toggleExpand = (name: string) => setExpanded(prev => ({ ...prev, [name]: !prev[name] }));

  const handleTimeFilterChange = (from: Date, to: Date) => {
    // Invalidate relevant queries so list and per-device charts pick up new time range
    queryClient.invalidateQueries({ queryKey: ['devices'] });
    queryClient.invalidateQueries({ queryKey: ['device-timeline'] });
  };

  // Load island configurations to map device -> island (if defined by settings)
  const { data: islandConfigs } = useQuery({
    queryKey: ['island-configs'],
    queryFn: () => settingsApi.getIslandConfigurations(),
    staleTime: 300000,
  });

  // Load today's production plans
  const todayStr = useMemo(() => new Date().toISOString().slice(0,10), []);
  const { data: productionPlans } = useQuery({
    queryKey: ['production', todayStr],
    queryFn: () => productionApi.getByDate(todayStr),
    staleTime: 60_000,
  });

  const deviceIdToIsland = useMemo(() => {
    const map = new Map<number, string>();
    if (islandConfigs) {
      islandConfigs.forEach((cfg: any) => {
        const name = cfg.name || '未分配';
        (cfg.devices || []).forEach((d: any) => {
          if (d.isActive !== false) map.set(d.deviceId, name);
        });
      });
    }
    return map;
  }, [islandConfigs]);

  const islandNameToOrder = useMemo(() => {
    const map = new Map<string, number>();
    if (islandConfigs) {
      islandConfigs.forEach((cfg: any) => {
        if (cfg?.name) map.set(cfg.name, cfg.sortOrder ?? 0);
      });
    }
    return map;
  }, [islandConfigs]);

  const islandNameToShowWO = useMemo(() => {
    const map = new Map<string, boolean>();
    if (islandConfigs) {
      islandConfigs.forEach((cfg: any) => {
        if (cfg?.name) map.set(cfg.name, cfg.showWorkOrderCount ?? true);
      });
    }
    return map;
  }, [islandConfigs]);

  const handleDeviceFilterChange = (deviceIds: number[]) => {
    queryClient.invalidateQueries({ queryKey: ['devices'] });
  };
  // Auto-scroll: declared before any early returns to keep hooks order stable
  const { autoScrollEnabled } = useStore();
  const autoScrollRef = useRef<{ timer?: number; pausedUntil: number }>({ pausedUntil: 0 });
  useEffect(() => {
    const stepPx = 1;                    // pixels per tick
    const intervalMs = 50;               // tick interval
    const pauseOnInteractMs = 30000;     // pause 30s after user interaction

    // Clear any previous interval when toggled off
    if (!autoScrollEnabled) {
      if (autoScrollRef.current.timer) window.clearInterval(autoScrollRef.current.timer);
      autoScrollRef.current.timer = undefined;
      return;
    }

    const getScrollEl = () => (document.scrollingElement || document.documentElement) as HTMLElement;
    const isAtBottom = () => {
      const el = getScrollEl();
      return Math.ceil(el.scrollTop + el.clientHeight) >= el.scrollHeight - 1;
    };

    const tick = () => {
      if (Date.now() < autoScrollRef.current.pausedUntil) return;
      const el = getScrollEl();
      if (Math.ceil(el.scrollTop + el.clientHeight) >= el.scrollHeight - 1) {
        // Reached bottom: go back to top and pause a bit to avoid repeated commands
        el.scrollTo({ top: 0, behavior: 'smooth' });
        autoScrollRef.current.pausedUntil = Date.now() + 1500;
        return;
      }
      // Incremental scroll (no smooth to prevent animation queueing)
      el.scrollTop = Math.min(el.scrollTop + stepPx, el.scrollHeight - el.clientHeight);
    };

    autoScrollRef.current.timer = window.setInterval(tick, intervalMs);

    const pause = () => { autoScrollRef.current.pausedUntil = Date.now() + pauseOnInteractMs; };
    window.addEventListener('wheel', pause, { passive: true } as any);
    window.addEventListener('mousemove', pause);
    window.addEventListener('keydown', pause);

    return () => {
      if (autoScrollRef.current.timer) window.clearInterval(autoScrollRef.current.timer);
      window.removeEventListener('wheel', pause as any);
      window.removeEventListener('mousemove', pause as any);
      window.removeEventListener('keydown', pause as any);
    };
  }, [autoScrollEnabled]);


  // Build grouped islands unconditionally to keep hook order stable across renders
  const grouped = useMemo(() => {
    if (!devices) return {} as Record<string, Device[]>;
    const groups: Record<string, Device[]> = {};
    for (const d of devices) {
      const fallback = Object.keys(groupDevicesByProcess([d]))[0];
      const finalKey = d.islandName || deviceIdToIsland.get(d.deviceId) || fallback;
      if (!groups[finalKey]) groups[finalKey] = [];
      groups[finalKey].push(d);
    }
    // sort by configured sortOrder, fallback to locale name
    const entries = Object.entries(groups).sort(([a],[b]) => {
      const ao = islandNameToOrder.get(a) ?? Number.MAX_SAFE_INTEGER;
      const bo = islandNameToOrder.get(b) ?? Number.MAX_SAFE_INTEGER;
      return ao === bo ? a.localeCompare(b) : ao - bo;
    });
    return Object.fromEntries(entries);
  }, [devices, deviceIdToIsland, islandNameToOrder]);

  // Move helper hooks before any early returns to keep hook order stable
  const nameToId = useMemo(() => {
    const map = new Map<string, number>();
    if (islandConfigs) {
      islandConfigs.forEach((cfg: any) => { if (cfg?.name) map.set(cfg.name, cfg.id); });
    }
    return map;
  }, [islandConfigs]);
  const plannedById = useMemo(() => {
    const map = new Map<number, number>();
    (productionPlans || []).forEach((p: any) => map.set(p.islandID ?? p.islandId ?? p.islandid, p.number));
    return map;
  }, [productionPlans]);

  if (isLoading) {
    return (
      <div className="empty-state">正在加载工序数据...</div>
    );
  }

  if (error) {
    return (
      <div className="empty-state error">数据加载失败，请稍后再试</div>
    );
  }

  if (!devices || devices.length === 0) {
    return (
      <div className="empty-state">当前没有可展示的设备</div>
    );
  }

  const entries = Object.entries(grouped);

  return (
    <div className="process-page">
      {showMainFilters && (
        <div className="filters-row" style={{ alignItems: 'center' }}>
          <TimeFilter onFilterChange={handleTimeFilterChange} />
          <DeviceFilter onFilterChange={handleDeviceFilterChange} />
        </div>
      )}

      {defaultViewMode === 'table' ? (
        <div className="islands-grid">
          {entries.map(([islandName, islandDevices]) => {
            const id = nameToId.get(islandName);
            const planned = (id && plannedById.get(id)) || undefined;
            const showWO = islandNameToShowWO.get(islandName) ?? true;
            return (
              <IslandTableView key={islandName} islandName={islandName} devices={islandDevices} plannedNumber={planned} showWorkOrders={showWO} />
            );
          })}
        </div>
      ) : (
        <div className="islands-grid">
          {entries.map(([islandName, islandDevices]) => {
            const totalDevices = islandDevices.length;
            const runningDevices = islandDevices.filter(d => d.status === 'running').length;
            const waitingDevices = islandDevices.filter(d => d.status === 'waiting').length;
            const alarmDevices = islandDevices.filter(d => d.status === 'alarm').length;
            const avgOEE = islandDevices.reduce((sum, d) => sum + d.oee, 0) / Math.max(1, totalDevices);
            const totalWorkOrders = islandDevices.reduce((sum, d) => sum + d.workOrderCount, 0);

            return (
              <div key={islandName} className="island-card">
                <div className="island-card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <h3 className="island-title" style={{ marginBottom: 6 }}>{islandName}</h3>
                    <div className="island-meta" style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                      <span>OEE {Math.round(avgOEE * 100)}%</span>
                      {(islandNameToShowWO.get(islandName) ?? true) && (
                        <span>订单 {totalWorkOrders}</span>
                      )}
                      <span>设备 {totalDevices}</span>
                    </div>
                  </div>
                  <div className="island-status-summary" style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    {/* Status summary only for卡片视图；不在卡片中注入筛选控件 */}
                    {(() => {
                      const id = nameToId.get(islandName);
                      const planned = (id && plannedById.get(id)) || undefined;
                      return typeof planned === 'number' ? (
                        <span className="status-chip planned" style={{ background: 'var(--card)', border: '1px solid var(--border)' }}>
                          计划 {planned}
                        </span>
                      ) : null;
                    })()}
                    <span className="status-chip running">运行 {runningDevices}</span>
                    <span className="status-chip waiting">待机 {waitingDevices}</span>
                    <span className="status-chip alarm">告警 {alarmDevices}</span>
                  </div>
                </div>

                {/* 横向模式仅在全屏时生效 */}
                {fullscreen && cardStyle === 'horizontal' ? (
                  /* 横向紧凑模式 - 全屏下显示所有设备，无需展开/收起 */
                  <div className="island-row-layout">
                    {islandDevices.map((device: Device) => (
                      <DeviceRowItem key={device.deviceId} device={device} />
                    ))}
                  </div>
                ) : (
                  /* 卡片模式 (v1/v2) 或非全屏时的默认显示 */
                  <>
                    <div className={cardStyle === 'v2' ? 'devices-grid-v2' : 'devices-grid'}>
                      {(expanded[islandName] ? islandDevices : islandDevices.slice(0, 8)).map((device: Device) => (
                        cardStyle === 'v2'
                          ? <DeviceCardV2 key={device.deviceId} device={device} />
                          : <DeviceCard key={device.deviceId} device={device} />
                      ))}
                    </div>
                    {islandDevices.length > 8 && (
                      <div className="island-card-footer" style={{ marginTop: 12, display: 'flex', justifyContent: 'flex-end' }}>
                        <button className="text-button" onClick={() => toggleExpand(islandName)}>
                          {expanded[islandName] ? '收起' : `显示全部（共 ${islandDevices.length} 台）`}
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
