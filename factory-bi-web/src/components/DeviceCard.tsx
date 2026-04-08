import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Device } from '../types';
import { DeviceDetailModal } from './DeviceDetailModal';
import { useDeviceTimelineByFilters } from '../hooks/useDevices';
import { useStore } from '../store/useStore';

interface DeviceCardProps {
  device: Device;
}

export const DeviceCard: React.FC<DeviceCardProps> = ({ device }) => {
  const [showDetail, setShowDetail] = useState(false);
  const pieRef = useRef<HTMLCanvasElement>(null);
  const { data: timeline } = useDeviceTimelineByFilters(device.deviceId, 'hour');
  const { filters, schedule } = useStore();
  const [nowTick, setNowTick] = useState<number>(Date.now());

  const { todayStart, todayEnd } = useMemo(() => {
    const now = new Date();
    const [sh, sm] = schedule.start.split(':').map(n => parseInt(n, 10));
    const [eh, em] = schedule.end.split(':').map(n => parseInt(n, 10));
    const start = new Date(now); start.setHours(sh, sm, 0, 0);
    const end = new Date(now); end.setHours(eh, em, 0, 0);
    return { todayStart: start, todayEnd: end };
  }, [schedule.start, schedule.end]);
  const formatHMS = (s: number): string => {
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(sec).padStart(2,'0')}`;
  };


  // Always tick per second; rendering逻辑会在非工作时段返回空字符串
  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const formatDuration = (minutes: number): string => {
    const hours = Math.floor(minutes / 60);
    const mins = minutes % 60;
    return `${hours.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}`;
  };

  const displayDuration = useMemo(() => {
    const now = new Date(nowTick);
    // 不在工作时段内，不显示持续时间
    if (now < todayStart || now > todayEnd) return '';

    const ts = Date.parse(device.statusSince);
    if (isNaN(ts)) return '';

    // 严格过滤：拒绝未来时间的数据（超过当前服务器时间）
    if (ts > now.getTime()) return '';

    // 若状态开始时间超过今日工作窗口结束时间，不显示
    if (ts > todayEnd.getTime()) return '';

    // 计算持续时间：从状态开始时间（或今日工作窗口开始时间）到当前时间（或今日工作窗口结束时间）
    const start = new Date(Math.max(ts, todayStart.getTime()));
    const end = new Date(Math.min(now.getTime(), todayEnd.getTime()));
    const seconds = Math.max(0, Math.floor((end.getTime() - start.getTime()) / 1000));
    return formatHMS(seconds);
  }, [nowTick, todayStart, todayEnd, device.statusSince]);

  const getPassRateClass = (rate: number): string => {
    if (rate >= 95) return 'high';
    if (rate >= 85) return 'medium';
    return 'low';
  };

  const shouldScroll = device.parameters.length > 3;

  useEffect(() => {
    const canvas = pieRef.current;
    if (!canvas || !timeline) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const summary = (timeline.summary || {}) as Record<string, number>;
    const minutes = {
      running: summary.running || 0,
      alarm: summary.alarm || 0,
      waiting: summary.waiting || 0,
    };
    const total = Object.values(minutes).reduce((s, v) => s + v, 0);

    // Resolve CSS variables to actual color strings for Canvas
    const styles = getComputedStyle(document.documentElement);
    const getVar = (name: string, fallback: string) => (styles.getPropertyValue(name).trim() || fallback);
    const parts: Array<{ key: keyof typeof minutes; color: string }> = [
      { key: 'running', color: getVar('--green', '#43a047') },
      { key: 'alarm',   color: getVar('--red', '#e53935') },
      { key: 'waiting', color: getVar('--yellow', '#fbc02d') },
    ];

    const dpr = window.devicePixelRatio || 1;
    const size = 84;
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    canvas.style.width = `${size}px`;
    canvas.style.height = `${size}px`;
    ctx.scale(dpr, dpr);

    ctx.clearRect(0, 0, size, size);
    const cx = size / 2, cy = size / 2, r = size / 2 - 4;

    if (total <= 0) {
      // No data: draw a static gray donut with a dash label
      const gray = getVar('--gray', '#9e9e9e');
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.closePath();
      ctx.fillStyle = gray;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.55, 0, Math.PI * 2);
      ctx.fillStyle = '#fff';
      ctx.fill();

      ctx.fillStyle = styles.getPropertyValue('--muted').trim() || '#666';
      ctx.font = '11px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('—', cx, cy);
      return;
    }

    let start = -Math.PI / 2;
    parts.forEach(p => {
      const value = minutes[p.key];
      const angle = (value / total) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, r, start, start + angle);
      ctx.closePath();
      ctx.fillStyle = p.color;
      ctx.fill();
      start += angle;
    });

    // center hole
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.55, 0, Math.PI * 2);
    ctx.fillStyle = '#fff';
    ctx.fill();

    // label
    ctx.fillStyle = styles.getPropertyValue('--muted').trim() || '#666';
    ctx.font = '11px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const runPct = Math.round((minutes.running / total) * 100);
    ctx.fillText(`${runPct}%`, cx, cy);
  }, [timeline]);

  const validStatus = ['running','waiting','alarm'].includes(device.statusText as any);
  const statusSinceTs = Date.parse(device.statusSince);
  const hasParsableSince = !isNaN(statusSinceTs);
  const now = new Date(nowTick);
  const withinWindowNow = now >= todayStart && now <= todayEnd;

  // 严格验证：状态时间必须在今日工作时段内，且不能超过当前服务器时间
  const hasStatusToday = hasParsableSince
    && (statusSinceTs >= todayStart.getTime() && statusSinceTs <= todayEnd.getTime())
    && (statusSinceTs <= now.getTime()); // 拒绝未来时间

  const heartbeatLimitMs = (schedule.staleSeconds ?? 300) * 1000;
  // 若后端未提供 lastUploadAt，则回退使用 statusSince（当前状态记录时间）
  const lastUploadTsSource = device.lastUploadAt ?? device.statusSince;
  const lastUploadTs = lastUploadTsSource ? Date.parse(lastUploadTsSource) : NaN;

  // 严格验证：上传时间不能超过当前服务器时间
  const freshUpload = !isNaN(lastUploadTs)
    && (lastUploadTs <= now.getTime()) // 拒绝未来时间
    && ((now.getTime() - lastUploadTs) <= heartbeatLimitMs);

  // Light behavior rules:
  // - Within work window + (freshUpload OR hasStatusToday) => breathing color
  // - Within work window + otherwise => static last-known color（如不可识别则灰色）
  // - Outside work window => cleared (no light)
  let lightWrapperClass = 'status-cleared';
  if (withinWindowNow) {
    if (validStatus && (freshUpload || hasStatusToday)) {
      lightWrapperClass = `status-${device.statusText}`; // breathing
    } else if (validStatus) {
      lightWrapperClass = `status-static status-${device.statusText}`; // static colored
    } else {
      lightWrapperClass = 'status-unknown'; // static gray
    }
  }
  const cardStatusClass = lightWrapperClass.includes('status-') ? lightWrapperClass : '';

  return (
    <>
      <div
        className={`device-card ${cardStatusClass}`}
        onClick={() => setShowDetail(true)}
      >
        <div className="device-header">
          <div className="device-name">{device.deviceName}</div>
          <div className={`device-status ${lightWrapperClass}`} title={`within=${withinWindowNow} | fresh=${freshUpload} | hasToday=${hasStatusToday} | status=${device.statusText} | since=${device.statusSince}`}>
            <div className="status-light" aria-label={device.statusText} title={device.statusText}></div>
          </div>
        </div>

        <div className="device-metrics">
          <div className="metric" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
            <canvas ref={pieRef} style={{ width: 84, height: 84 }} />
            <div className="metric-label">运行统计</div>
          </div>
          <div className="metric">
            <div className="metric-value" style={{ color: 'var(--green)' }}>
              {device.workOrderCount}
            </div>
            <div className="metric-label">本机工单</div>
          </div>
        </div>

        <div className="metric" style={{ marginBottom: '16px' }}>
          <div className="metric-value" style={{ fontSize: '16px' }}>
            {displayDuration}
          </div>
          <div className="metric-label">持续时长</div>
        </div>

        <div className="parameters-container">
          <div className={`parameters-list ${shouldScroll ? '' : 'paused'}`}>
            {device.parameters.map((param, index) => (
              <div key={index} className="param">
                <span className="param-name">{param.name}</span>
                <span className={`pass-rate ${getPassRateClass(param.passRate)}`}>
                  {Math.round(param.passRate)}%
                </span>
              </div>
            ))}
            {/* Duplicate for seamless scrolling */}
            {shouldScroll && device.parameters.map((param, index) => (
              <div key={`dup-${index}`} className="param">
                <span className="param-name">{param.name}</span>
                <span className={`pass-rate ${getPassRateClass(param.passRate)}`}>
                  {Math.round(param.passRate)}%
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {showDetail && (
        <DeviceDetailModal
          device={device}
          onClose={() => setShowDetail(false)}
        />
      )}
    </>
  );
};
