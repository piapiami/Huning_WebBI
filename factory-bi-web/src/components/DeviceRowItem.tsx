import React, { useMemo, useState, useEffect } from 'react';
import { Device } from '../types';
import { DeviceStatusModal } from './DeviceStatusModal';
import { useStore } from '../store/useStore';

interface DeviceRowItemProps {
  device: Device;
}

/**
 * 横向紧凑模式下的单个设备显示组件
 * 显示：状态灯 + 设备名 + 持续时间
 * 点击弹出详情弹窗（与列表模式交互一致，支持时间过滤和按日统计）
 */
export const DeviceRowItem: React.FC<DeviceRowItemProps> = ({ device }) => {
  const [showDetail, setShowDetail] = useState(false);
  const { schedule, filters } = useStore();
  const [nowTick, setNowTick] = useState<number>(Date.now());

  const { todayStart, todayEnd } = useMemo(() => {
    const now = new Date();
    const [sh, sm] = schedule.start.split(':').map(n => parseInt(n, 10));
    const [eh, em] = schedule.end.split(':').map(n => parseInt(n, 10));
    const start = new Date(now); start.setHours(sh, sm, 0, 0);
    const end = new Date(now); end.setHours(eh, em, 0, 0);
    return { todayStart: start, todayEnd: end };
  }, [schedule.start, schedule.end]);

  // 每秒更新
  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const formatHMS = (s: number): string => {
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(sec).padStart(2,'0')}`;
  };

  const displayDuration = useMemo(() => {
    const now = new Date(nowTick);
    if (now < todayStart || now > todayEnd) return '--:--:--';

    const ts = Date.parse(device.statusSince);
    if (isNaN(ts)) return '--:--:--';
    if (ts > now.getTime()) return '--:--:--';
    if (ts > todayEnd.getTime()) return '--:--:--';

    const start = new Date(Math.max(ts, todayStart.getTime()));
    const end = new Date(Math.min(now.getTime(), todayEnd.getTime()));
    const seconds = Math.max(0, Math.floor((end.getTime() - start.getTime()) / 1000));
    return formatHMS(seconds);
  }, [nowTick, todayStart, todayEnd, device.statusSince]);

  // 状态灯样式类
  const statusClass = ['running', 'waiting', 'alarm'].includes(device.statusText)
    ? `status-${device.statusText}`
    : 'status-waiting';

  return (
    <>
      <div className={`device-row-item ${statusClass}`} onClick={() => setShowDetail(true)}>
        <div className={`row-status-light ${statusClass}`}></div>
        <div className="row-device-info">
          <span className="row-device-name">{device.deviceName}</span>
          <span className="row-device-duration">{displayDuration}</span>
        </div>
      </div>

      {showDetail && (
        <DeviceStatusModal
          deviceId={device.deviceId}
          deviceName={device.deviceName}
          from={filters.from}
          to={filters.to}
          onClose={() => setShowDetail(false)}
        />
      )}
    </>
  );
};
