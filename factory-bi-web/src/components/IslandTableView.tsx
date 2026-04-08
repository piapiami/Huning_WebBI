import React, { useEffect, useMemo, useState } from 'react';
import { Device } from '../types';
import { DeviceStatusModal } from './DeviceStatusModal';
import { DeviceParamsModal } from './DeviceParamsModal';
import { useStore } from '../store/useStore';

interface IslandTableViewProps {
  islandName: string;
  devices: Device[];
  plannedNumber?: number;
  showWorkOrders?: boolean;
}

const statusColor: Record<string, string> = {
  running: 'var(--green)',
  waiting: 'var(--yellow)',
  alarm: 'var(--red)',
};

export const IslandTableView: React.FC<IslandTableViewProps> = ({ islandName, devices, plannedNumber, showWorkOrders = true }) => {
  const [selected, setSelected] = useState<Device | null>(null);
  const [detailDevice, setDetailDevice] = useState<Device | null>(null);
  const { filters, schedule, islandOverrides, setIslandOverride, resetIslandOverride } = useStore();
  const [nowTick, setNowTick] = useState<number>(Date.now());
  const [timeOpen, setTimeOpen] = useState(false);
  const [devOpen, setDevOpen] = useState(false);
  const islandOv = islandOverrides[islandName];
  const effectiveFrom = islandOv?.from ? new Date(islandOv.from) : filters.from;
  const effectiveTo = islandOv?.to ? new Date(islandOv.to) : filters.to;
  const [tempFrom, setTempFrom] = useState<Date>(new Date(effectiveFrom));
  const [tempTo, setTempTo] = useState<Date>(new Date(effectiveTo));

  // compute today's work window
  const { todayStart, todayEnd } = useMemo(() => {
    const now = new Date();
    const [sh, sm] = schedule.start.split(':').map(n => parseInt(n, 10));
    const [eh, em] = schedule.end.split(':').map(n => parseInt(n, 10));
    const start = new Date(now); start.setHours(sh, sm, 0, 0);
    const end = new Date(now); end.setHours(eh, em, 0, 0);
    return { todayStart: start, todayEnd: end };
  }, [schedule.start, schedule.end]);

  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const formatHMS = (s: number) => {
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(sec).padStart(2,'0')}`;
  };

  const visibleDevices = useMemo(() => {
    const ids = islandOv?.deviceIds ?? [];
    return ids.length > 0 ? devices.filter(d => ids.includes(d.deviceId)) : devices;
  }, [devices, islandOv]);

  return (
    <div className="island-card">
      <div className="island-card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <div>
          <h3 className="island-title">{islandName}</h3>
        </div>
        <div className="island-meta planned-meta" style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          {typeof plannedNumber === 'number' && (
            <div style={{ fontSize: 18, fontWeight: 700 }}>预计产量：{plannedNumber}</div>
          )}
          {/* 时间筛选（与主页一致的生效逻辑） */}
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
                    <button className="apply-btn" onClick={() => {
                      if (tempFrom >= tempTo) { alert('开始时间必须早于结束时间'); return; }
                      if (tempTo > new Date()) { alert('结束时间不能超过当前时间'); return; }
                      setIslandOverride(islandName, { from: tempFrom, to: tempTo });
                      setTimeOpen(false);
                    }}>确定</button>
                  </div>
                </div>
              </div>
            )}
          </div>
          {/* 设备筛选（仅本岛设备） */}
          <div style={{ position: 'relative' }}>
            <button className="text-button" onClick={() => setDevOpen(v => !v)}>设备</button>
            {devOpen && (() => {
              const islandIds = devices.map(d => d.deviceId);
              const selected = islandOv?.deviceIds ?? [];
              const selectedInIsland = selected.filter((id: number) => islandIds.includes(id));
              const toggleDevice = (id: number) => {
                const base = new Set(selected);
                if (base.has(id)) base.delete(id); else base.add(id);
                setIslandOverride(islandName, { deviceIds: Array.from(base) });
              };
              const selectAllIsland = () => setIslandOverride(islandName, { deviceIds: Array.from(new Set([...(selected||[]), ...islandIds])) });
              const clearIsland = () => setIslandOverride(islandName, { deviceIds: [] });
              return (
                <div style={{ position: 'absolute', right: 0, top: '100%', zIndex: 50, background: '#fff', border: '1px solid var(--border)', borderRadius: 8, padding: 12, boxShadow: '0 6px 20px rgba(0,0,0,0.12)', minWidth: 260 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                    <div style={{ fontSize: 12, color: '#666' }}>仅本岛设备（{selectedInIsland.length}/{islandIds.length}）</div>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button className="text-button" onClick={selectAllIsland}>全选本岛</button>
                      <button className="text-button" onClick={clearIsland}>清空本岛</button>
                    </div>
                  </div>
                  <div style={{ maxHeight: 240, overflow: 'auto', display: 'grid', gap: 6 }}>
                    {devices.map(d => (
                      <label key={d.deviceId} style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                        <input type="checkbox" checked={(selected||[]).includes(d.deviceId)} onChange={()=>toggleDevice(d.deviceId)} />
                        <span>{d.deviceName}</span>
                      </label>
                    ))}
                  </div>
                </div>
              );
            })()}
          </div>
          <button className="text-button" onClick={() => resetIslandOverride(islandName)} title="还原为该工序岛完整设置信息">重置</button>
        </div>
      </div>

      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed', border: '1px solid var(--border)' }}>
          <colgroup>
            <col style={{ width: '36px' }} />
            <col style={{ width: '22%' }} />
            {showWorkOrders && <col style={{ width: '18%' }} />}
            <col style={{ width: showWorkOrders ? '20%' : '30%' }} />
            <col style={{ width: showWorkOrders ? '20%' : '30%' }} />
          </colgroup>
          <thead>
            <tr style={{ background: 'var(--background)' }}>
              <th style={{ textAlign: 'left', padding: '8px 12px', border: '1px solid var(--border)' }}>状态</th>
              <th style={{ textAlign: 'left', padding: '8px 12px', border: '1px solid var(--border)' }}>设备</th>
              {showWorkOrders && (
                <th style={{ textAlign: 'right', padding: '8px 12px', border: '1px solid var(--border)' }}>订单数</th>
              )}
              <th style={{ textAlign: 'center', padding: '8px 12px', border: '1px solid var(--border)' }}>运行统计</th>
              <th style={{ textAlign: 'right', padding: '8px 12px', border: '1px solid var(--border)' }}>持续时长</th>
            </tr>
          </thead>
          <tbody>
            {visibleDevices.map((d) => {
              // compute HH:MM:SS only within today's work window
              let displayDuration = '';
              {
                const now = new Date(nowTick);
                if (now >= todayStart && now <= todayEnd) {
                  const ts = Date.parse(d.statusSince);
                  if (!isNaN(ts) && ts >= todayStart.getTime() && ts <= todayEnd.getTime()) {
                    const start = new Date(Math.max(ts, todayStart.getTime()));
                    const end = new Date(Math.min(now.getTime(), todayEnd.getTime()));
                    const seconds = Math.max(0, Math.floor((end.getTime() - start.getTime()) / 1000));
                    displayDuration = formatHMS(seconds);
                  }
                }
              }
              return (
                <tr key={d.deviceId} style={{ cursor: 'pointer' }} onClick={() => setSelected(d)}>
                  <td style={{ padding: '8px 12px', border: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    {(() => {
                      const statusSinceTs = Date.parse(d.statusSince);
                      const hasParsableSince = !isNaN(statusSinceTs);
                      const now = new Date(nowTick);
                      const withinWindowNow = now >= todayStart && now <= todayEnd;
                      const hasStatusToday = hasParsableSince && (statusSinceTs >= todayStart.getTime() && statusSinceTs <= todayEnd.getTime());
                      const heartbeatLimitMs = (schedule.staleSeconds ?? 300) * 1000;
                      // 若无 lastUploadAt，则回退使用 statusSince（当前状态记录时间）
                      const lastUploadTsSource = (d as any).lastUploadAt ?? d.statusSince;
                      const lastUploadTs = lastUploadTsSource ? Date.parse(lastUploadTsSource) : NaN;
                      const freshUpload = !isNaN(lastUploadTs) ? (now.getTime() - lastUploadTs) <= heartbeatLimitMs : false;
                      const valid = ['running','waiting','alarm'].includes(d.statusText as any);
                      let cls = 'status-cleared';
                      if (withinWindowNow) {
                        if (valid && (freshUpload || hasStatusToday)) cls = `status-${d.statusText}`; // breathing
                        else if (valid) cls = `status-static status-${d.statusText}`; // static colored
                        else cls = 'status-unknown'; // static gray
                      }
                      return (
                        <div className={`device-status ${cls}`} title={`within=${withinWindowNow} | fresh=${freshUpload} | hasToday=${hasStatusToday} | status=${d.statusText} | since=${d.statusSince}`}>
                          <span className="status-light" />
                        </div>
                      );
                    })()}
                  </td>
                  <td style={{ padding: '8px 12px', border: '1px solid var(--border)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={d.deviceName}>{d.deviceName}</td>
                  {showWorkOrders && (
                    <td
                      style={{ padding: '8px 12px', border: '1px solid var(--border)', textAlign: 'right', color: 'var(--green)', fontWeight: 600 }}
                      title="点击查看参数列表与趋势"
                      onClick={(e) => { e.stopPropagation(); setDetailDevice(d); }}
                    >
                      {d.workOrderCount}
                    </td>
                  )}
                  <td style={{ padding: '8px 12px', border: '1px solid var(--border)', textAlign: 'center' }}>
                    <button className="text-button" onClick={(e) => { e.stopPropagation(); setSelected(d); }}>
                      查看
                    </button>
                  </td>
                  <td style={{ padding: '8px 12px', border: '1px solid var(--border)', textAlign: 'right' }}>{displayDuration}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {selected && (
        <DeviceStatusModal
          deviceId={selected.deviceId}
          deviceName={selected.deviceName}
          from={effectiveFrom}
          to={effectiveTo}
          onClose={() => setSelected(null)}
        />
      )}

      {detailDevice && (
        <DeviceParamsModal
          device={detailDevice}
          onClose={() => setDetailDevice(null)}
        />
      )}

    </div>
  );
};